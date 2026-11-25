"""The bake: building rules, the pipeline, the report, the notice and the command."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.parquet as pq
import pytest
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon

from citybake.blocks import BlockGrid, assign_blocks, sort_order
from citybake.geometry import FlatGeometry
from citybake.layers import buildings
from citybake.pipeline import STEP_ORDER
from citybake.settings import BakeSettings
from citybake_cli.areas import load_area
from citybake_cli.bake import stats_of
from citybake_cli.fetch import fetch, latest_fetch
from citybake_cli.main import main
from citymap import read_city
from citymap.dump import dump
from overture_fixture import osm_source, write_release
from test_fetch import RELEASE, write_areas

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 20.0, 10.01, 20.01)
M_X = 111_320.0 * np.cos(np.radians(20.005))  # rough metres per degree, for test shapes
M_Y = 110_600.0


def square_m(x_m: float, y_m: float, side_m: float) -> Polygon:
    """A square given in metres from the box's south-west corner, in degrees."""
    x0, y0 = BOX[0] + x_m / M_X, BOX[1] + y_m / M_Y
    return Polygon(
        [
            (x0, y0),
            (x0 + side_m / M_X, y0),
            (x0 + side_m / M_X, y0 + side_m / M_Y),
            (x0, y0 + side_m / M_Y),
        ]
    )


def with_hole(x_m: float, y_m: float, side_m: float, hole_m: float) -> Polygon:
    outer = square_m(x_m, y_m, side_m)
    inner = square_m(x_m + (side_m - hole_m) / 2, y_m + (side_m - hole_m) / 2, hole_m)
    return Polygon(outer.exterior.coords, [inner.exterior.coords[::-1]])


def b(i: int, geometry: Any, dataset: str = "OpenStreetMap", **extra: Any) -> dict[str, Any]:
    source = osm_source(f"w{i}@1")
    source[0]["dataset"] = dataset
    return {"id": f"b{i:03d}", "geometry": geometry, "sources": source, **extra}


def building_rows() -> list[dict[str, Any]]:
    return [
        b(1, square_m(100, 100, 20), height=12.5, min_height=4.0, subtype="commercial"),
        b(2, square_m(150, 100, 20), num_floors=4, **{"class": "house"}),
        b(3, square_m(200, 100, 20), **{"class": "office"}),
        b(4, square_m(250, 100, 20), **{"class": "bunker_of_unknown_kind"}),
        b(5, square_m(300, 100, 20), is_underground=True),
        b(6, square_m(350, 100, 2.45)),  # 6 m², below the minimum area
        b(7, with_hole(400, 100, 30, 3)),  # a 9 m² light well, closed
        b(8, with_hole(450, 100, 40, 10)),  # a 100 m² courtyard, kept
        b(9, MultiPolygon([square_m(500, 100, 10), square_m(520, 100, 10)]), has_parts=True),
        b(10, square_m(-15, 100, 20)),  # crosses the west edge, centre outside the box
    ]


@pytest.fixture
def fetched(tmp_path: Path) -> dict[str, Path]:
    source = write_release(tmp_path / "bucket", RELEASE, {"building": building_rows()})
    areas = write_areas(tmp_path / "areas")
    data = tmp_path / "data"
    fetch([load_area(areas, "one")], RELEASE, data_dir=data, source=str(source), log=lambda _: None)
    return {"areas": areas, "data": data, "source": source}


def run(fetched: dict[str, Path], *extra: str) -> int:
    return main(
        [
            "bake",
            "one",
            "--data-dir",
            str(fetched["data"]),
            "--areas-dir",
            str(fetched["areas"]),
            "--settings",
            str(REPO / "bake.toml"),
            *extra,
        ]
    )


def outputs(fetched: dict[str, Path]) -> dict[str, Path]:
    baked = fetched["data"] / "baked"
    return {
        "city": baked / "one.city.parquet",
        "report": baked / "one.report.json",
        "notice": baked / "one.NOTICE.txt",
        "ids": baked / "one.ids.tsv",
    }


def report(fetched: dict[str, Path]) -> dict[str, Any]:
    return json.loads(outputs(fetched)["report"].read_text(encoding="utf-8"))


# ---------------------------------------------------------------------- command, outputs


def test_bake_writes_the_three_outputs_and_ids(fetched: dict[str, Path]) -> None:
    assert run(fetched, "--ids") == 0
    paths = outputs(fetched)
    assert all(p.is_file() for p in paths.values())
    city = read_city(paths["city"])
    assert city.header["release"] == RELEASE
    ids = paths["ids"].read_text(encoding="utf-8").splitlines()[1:]
    assert len(ids) == city.layers["buildings"].feature_count
    assert "b010" not in "\n".join(ids)


def test_no_fetch_exits_1(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    code = main(["bake", "one", "--data-dir", str(tmp_path), "--settings", str(REPO / "bake.toml")])
    assert code == 1
    assert "fetch" in capsys.readouterr().err


def test_wrong_hash_stops_before_writing(
    fetched: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    folder = latest_fetch(fetched["data"], "one")
    path = folder / "water.parquet"
    path.write_bytes(path.read_bytes() + b"x")
    assert run(fetched) == 1
    err = capsys.readouterr().err
    assert RELEASE in err and "water.parquet" in err
    assert not (fetched["data"] / "baked").exists()


def test_missing_column_stops_naming_release_file_and_column(
    fetched: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    folder = latest_fetch(fetched["data"], "one")
    path = folder / "building.parquet"
    table = pq.read_table(path)
    pq.write_table(table.drop_columns(["num_floors"]), path)
    manifest_path = folder / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["types"]["building"]["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    assert run(fetched) == 1
    err = capsys.readouterr().err
    assert RELEASE in err and "building.parquet" in err and "num_floors" in err
    assert not (fetched["data"] / "baked").exists()


def test_unknown_dataset_stops_the_bake(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    rows = [b(1, square_m(100, 100, 20), dataset="Example Survey 2099")]
    source = write_release(tmp_path / "bucket", RELEASE, {"building": rows})
    areas = write_areas(tmp_path / "areas")
    fetch(
        [load_area(areas, "one")],
        RELEASE,
        data_dir=tmp_path / "data",
        source=str(source),
        log=lambda _: None,
    )
    code = main(
        ["bake", "one", "--data-dir", str(tmp_path / "data"), "--settings", str(REPO / "bake.toml")]
    )
    assert code == 1
    assert "Example Survey 2099" in capsys.readouterr().err
    assert not (tmp_path / "data" / "baked" / "one.city.parquet").exists()


def test_header_without_tree_spacing_and_only_green_keys(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    city = read_city(outputs(fetched)["city"])
    assert "tree_spacing" not in city.header
    assert not any(line.startswith("header tree_spacing") for line in dump(city).splitlines())
    assert set(city.header["settings"]["green"]) == {"forest_source", "land_cover_level"}


@pytest.mark.parametrize("key", ["single_trees", "tree_spacing_m", "tree_colour"])
def test_old_settings_file_stops_the_bake(
    fetched: dict[str, Path], tmp_path: Path, key: str, capsys: pytest.CaptureFixture[str]
) -> None:
    text = (REPO / "bake.toml").read_text(encoding="utf-8")
    settings = tmp_path / "old.toml"
    settings.write_text(text.replace("[green]\n", f"[green]\n{key} = false\n"), encoding="utf-8")
    code = main(
        ["bake", "one", "--data-dir", str(fetched["data"]), "--areas-dir", str(fetched["areas"])]
        + ["--settings", str(settings)]
    )
    assert code == 1
    assert f"green.{key}" in capsys.readouterr().err
    assert not (fetched["data"] / "baked").exists()


def test_trees_accounted_for(tmp_path: Path) -> None:
    def tree(i: int, x_m: float, y_m: float) -> dict[str, Any]:
        point = Point(BOX[0] + x_m / M_X, BOX[1] + y_m / M_Y)
        return {"id": f"t{i}", "geometry": point, "subtype": "tree", "sources": osm_source()}

    land = [tree(1, 100, 100), tree(2, 300, 400)]
    land.append({**tree(4, 500, 500), "subtype": "forest", "geometry": square_m(500, 500, 100)})
    source = write_release(
        tmp_path / "bucket", RELEASE, {"building": building_rows(), "land": land}
    )
    areas = write_areas(tmp_path / "areas")
    data = tmp_path / "data"
    fetch([load_area(areas, "one")], RELEASE, data_dir=data, source=str(source), log=lambda _: None)
    assert run({"areas": areas, "data": data, "source": source}) == 0
    r = json.loads((data / "baked" / "one.report.json").read_text(encoding="utf-8"))
    accounting = r["layers"]["trees"]
    assert accounting["read"] == r["figures"]["trees"]["mapped_points"] == 2
    assert accounting["written"] == r["figures"]["trees"]["written"] == 2
    assert accounting["written"] + sum(accounting["dropped"].values()) == accounting["read"]
    assert "single_trees" not in r["figures"]["green_areas"]
    assert read_city(data / "baked" / "one.city.parquet").layers["trees"].feature_count == 2


def test_bake_twice_gives_the_same_file(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    first = hashlib.sha256(outputs(fetched)["city"].read_bytes()).hexdigest()
    assert run(fetched) == 0
    assert hashlib.sha256(outputs(fetched)["city"].read_bytes()).hexdigest() == first


# ---------------------------------------------------------------------------- the rules


def by_id(fetched: dict[str, Path]) -> dict[str, dict[str, Any]]:
    assert run(fetched, "--ids") == 0
    paths = outputs(fetched)
    city = read_city(paths["city"])
    layer = city.layers["buildings"]
    ids = [line.split("\t")[2] for line in paths["ids"].read_text("utf-8").splitlines()[1:]]
    out: dict[str, dict[str, Any]] = {}
    for f, identifier in enumerate(ids):
        parts = range(layer.part_offsets[f], layer.part_offsets[f + 1])
        out[identifier] = {
            "kind": int(layer.kind[f]),
            "roles": [int(layer.roles[p]) for p in parts],
            **{k: v[f].item() for k, v in layer.columns.items()},
        }
    return out


def test_keep_and_drop_rules_with_reasons(fetched: dict[str, Path]) -> None:
    found = by_id(fetched)
    assert "b005" not in found and "b006" not in found and "b010" not in found
    dropped = report(fetched)["layers"]["buildings"]["dropped"]
    assert dropped["underground"] == 1
    assert dropped["below minimum area"] == 1
    assert dropped["outside the map box"] == 1


def test_small_hole_closed_and_courtyard_kept(fetched: dict[str, Path]) -> None:
    found = by_id(fetched)
    assert found["b007"]["roles"] == [0]
    assert found["b008"]["roles"] == [0, 1]
    assert report(fetched)["figures"]["buildings"]["holes_closed"] == 1


def test_multipolygon_is_one_feature_with_two_outer_rings(fetched: dict[str, Path]) -> None:
    found = by_id(fetched)
    assert found["b009"]["roles"] == [0, 0]
    assert found["b009"]["has_parts"] is True


def test_height_chain_and_sources(fetched: dict[str, Path]) -> None:
    found = by_id(fetched)
    assert (found["b001"]["height_dm"], found["b001"]["height_source"]) == (125, 1)
    assert found["b001"]["min_height_dm"] == 40
    assert (found["b002"]["height_dm"], found["b002"]["height_source"]) == (120, 2)
    assert (found["b003"]["height_dm"], found["b003"]["height_source"]) == (200, 3)
    assert (found["b004"]["height_dm"], found["b004"]["height_source"]) == (60, 4)
    sources = report(fetched)["figures"]["buildings"]["height_source"]
    assert sum(sources.values()) == report(fetched)["layers"]["buildings"]["written"]


def test_group_codes(fetched: dict[str, Path]) -> None:
    found = by_id(fetched)
    assert found["b001"]["kind"] == buildings.COMMERCIAL
    assert found["b002"]["kind"] == buildings.RESIDENTIAL
    assert found["b004"]["kind"] == buildings.GROUP_UNKNOWN


@pytest.mark.parametrize(("subtype", "code"), sorted(buildings.GROUP_BY_SUBTYPE.items()))
def test_group_by_subtype(subtype: str, code: int) -> None:
    assert buildings.group_code(subtype, "house") == code


@pytest.mark.parametrize(("name", "code"), sorted(buildings.GROUP_BY_CLASS.items()))
def test_group_by_class(name: str, code: int) -> None:
    assert buildings.group_code(None, name) == code


def test_unmapped_class_is_unknown() -> None:
    assert buildings.group_code(None, "bunker_of_unknown_kind") == 0
    assert buildings.group_code(None, None) == 0


def test_class_heights_come_from_bake_toml() -> None:
    import tomllib

    settings = BakeSettings.from_mapping(tomllib.loads((REPO / "bake.toml").read_text("utf-8")))
    assert settings.buildings.class_height_m["office"] == 20.0
    assert settings.buildings.fallback_height_m == 6.0


# ------------------------------------------------------------------ pipeline and report


def test_steps_run_in_the_fixed_order(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    steps = list(report(fetched)["steps_seconds"])
    assert steps[0] == "read"
    ran = [s for s in STEP_ORDER if s in steps]
    assert steps[1:] == ran
    assert ran == list(STEP_ORDER)  # the segment layer runs too, with no rows


def test_equal_morton_codes_are_ordered_by_id() -> None:
    index = np.array([0, 0], dtype=np.int64)
    zero = np.zeros(2, dtype=np.int64)
    centre = np.array([50, 50], dtype=np.int64)
    grid = BlockGrid(1000, (0, 0), 1, 1)
    order = sort_order(index, zero, zero, centre, centre, grid, np.array(["b2", "b1"]))
    assert order.tolist() == [1, 0]


def square_units(cx: int, cy: int, half: int) -> FlatGeometry:
    x = np.array([cx - half, cx + half, cx + half, cx - half], dtype=np.int64)
    y = np.array([cy - half, cy - half, cy + half, cy + half], dtype=np.int64)
    return FlatGeometry(
        source_index=np.array([0]),
        part_offsets=np.array([0, 1]),
        vertex_offsets=np.array([0, 4]),
        x=x,
        y=y,
        roles=np.zeros(1, dtype=np.uint8),
    )


def test_blocks_of_a_10_km_area() -> None:
    grid = BlockGrid.over((-50_000, -50_000, 50_000, 50_000), 20_000)
    assert grid.first == (-3, -3) and grid.columns == 6 and grid.rows == 6
    assert grid.header() == {"block_min": [-3, -3], "blocks_x": 6}
    index, bx, by, *_ = assign_blocks(square_units(-49_990, 49_990, 50), grid)
    assert (int(bx[0]) + grid.first[0], int(by[0]) + grid.first[1]) == (-3, 2)
    assert index.tolist() == [30]


def test_row_groups_follow_the_morton_curve_from_the_first_block() -> None:
    grid = BlockGrid.over((-50_000, -50_000, 50_000, 50_000), 20_000)
    centres = [(30_000, -10_000), (-45_000, -45_000), (-5_000, -45_000), (-45_000, -5_000)]
    index = np.array([int(assign_blocks(square_units(x, y, 10), grid)[0][0]) for x, y in centres])
    bx = (np.array([x for x, _ in centres]) // 20_000) - grid.first[0]
    by = (np.array([y for _, y in centres]) // 20_000) - grid.first[1]
    cx = np.array([x for x, _ in centres])
    cy = np.array([y for _, y in centres])
    order = sort_order(index, bx, by, cx, cy, grid, np.array(["a", "b", "c", "d"]))
    # Morton of (column, row) from the first block: (0, 0), (2, 0), (0, 2), then (4, 2)
    assert order.tolist() == [1, 2, 3, 0]


@pytest.mark.parametrize(("size", "inside"), [(1000, True), (1200, False)])
def test_area_figures(tmp_path: Path, size: int, inside: bool) -> None:
    source = write_release(tmp_path / "bucket", RELEASE, {"building": building_rows()})
    areas = write_areas(tmp_path / "areas")
    (areas / "one.toml").write_text(
        'name = "One"\nbox = [10.0, 20.0, 10.01, 20.01]\n'
        f"anchor = [10.005, 20.005]\nsize_m = [{size}, {size}]\n",
        encoding="utf-8",
    )
    data = tmp_path / "data"
    fetch([load_area(areas, "one")], RELEASE, data_dir=data, source=str(source), log=lambda _: None)
    assert run({"areas": areas, "data": data, "source": source}) == 0
    r = json.loads((data / "baked" / "one.report.json").read_text(encoding="utf-8"))
    area = r["figures"]["area"]
    assert area["anchor"] == [10.005, 20.005]
    assert area["size_m"] == [size, size]
    half = size / 2
    assert area["extent_m"] == [-half, -half, half, half]
    if inside:
        assert area["reach_past_box_m"] == 0
    else:
        # the box is about 1 046 m wide and 1 106 m high through its centre
        assert 70 < area["reach_past_box_m"] < 90
    city = read_city(data / "baked" / "one.city.parquet")
    assert city.header["extent_m"] == [-half, -half, half, half]
    assert city.header["system"]["longitude_of_origin"] == 10.005
    notice = (data / "baked" / "one.NOTICE.txt").read_text(encoding="utf-8")
    assert f"Area: {size} x {size} m centred on the anchor 10.005, 20.005" in notice


def test_report_counts_and_sizes_add_up(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    r = report(fetched)
    layer = r["layers"]["buildings"]
    assert layer["written"] + sum(layer["dropped"].values()) == layer["read"]
    sizes = r["sizes"]
    stored = sum(entry["stored"] for entry in sizes["layers"].values())
    assert stored + sizes["header_bytes"] == sizes["file_bytes"] == r["file"]["bytes"]
    for name in (
        "read",
        "decode",
        "project",
        "clip",
        "filter",
        "simplify",
        "round",
        "clean",
        "validate",
        "wind",
        "assign",
        "sort",
        "encode",
    ):
        assert name in r["steps_seconds"]
    assert r["memory"]["tracemalloc_peak"] > 0


def test_stats_agree_with_the_report(
    fetched: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    assert run(fetched) == 0
    capsys.readouterr()
    city = outputs(fetched)["city"]
    assert main(["stats", str(city)]) == 0
    assert json.loads(capsys.readouterr().out) == report(fetched)["sizes"]
    assert stats_of(city.read_bytes()) == report(fetched)["sizes"]


def test_notice_holds_every_item_and_counts_add_up(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    text = outputs(fetched)["notice"].read_text(encoding="utf-8")
    for item in (
        "Open Database License",
        "https://opendatacommons.org/licenses/odbl/1-0/",
        "OpenStreetMap (ODbL-1.0)",
        f"Overture release: {RELEASE}",
        "Box of the fetched data",
        "centred on the anchor",
        "citybake 0.1.0",
        "settings:",
        "its source:",
    ):
        assert item in text, item
    # how the file was made: the tool, the settings and the credits page, no summary in words
    made = text.split("How this file was made:\n", 1)[1].strip().splitlines()
    assert [line.split(":", 1)[0] for line in made] == [
        "- tool",
        "- settings",
        "- credits worded after https",
    ]
    r = report(fetched)
    first = sum(entry["first_source"]["buildings"] for entry in r["sources"].values())
    assert first == r["layers"]["buildings"]["written"]


def test_attribution_line_credits_each_dataset(tmp_path: Path) -> None:
    rows = [
        b(1, square_m(100, 100, 20)),
        b(2, square_m(150, 100, 20), dataset="Microsoft ML Buildings"),
    ]
    source = write_release(tmp_path / "bucket", RELEASE, {"building": rows})
    areas = write_areas(tmp_path / "areas")
    fetch(
        [load_area(areas, "one")],
        RELEASE,
        data_dir=tmp_path / "data",
        source=str(source),
        log=lambda _: None,
    )
    assert (
        main(
            [
                "bake",
                "one",
                "--data-dir",
                str(tmp_path / "data"),
                "--settings",
                str(REPO / "bake.toml"),
            ]
        )
        == 0
    )
    city = read_city(tmp_path / "data" / "baked" / "one.city.parquet")
    line = city.header["attribution"]
    assert line.startswith(f"© Overture Maps Foundation (release {RELEASE}); ")
    assert "© OpenStreetMap contributors" in line and "Microsoft" in line
    assert city.header["license"] == "ODbL-1.0"


# ------------------------------------------------------------------------- real areas


@pytest.mark.realdata
@pytest.mark.parametrize("area", ["bangkok", "tokyo", "osaka", "kamikochi", "boston"])
def test_baked_area_report_adds_up(raw_area: Callable[[str], Path], area: str) -> None:
    raw_area(area)
    path = REPO / "data" / "baked" / f"{area}.report.json"
    if not path.is_file():
        pytest.skip(f"needs a bake in data/baked/ (run `citybake bake {area}`)")
    r = json.loads(path.read_text(encoding="utf-8"))
    for layer in r["layers"].values():
        # a merging layer states the inputs that went into its written features
        into = layer.get("into_written", layer["written"])
        assert into + sum(layer["dropped"].values()) == layer["read"]
        assert layer["adds_up"]
    city = REPO / "data" / "baked" / f"{area}.city.parquet"
    assert hashlib.sha256(city.read_bytes()).hexdigest() == r["file"]["sha256"]


def test_shapes_are_squares() -> None:
    assert shapely.area(square_m(0, 0, 20)) > 0
