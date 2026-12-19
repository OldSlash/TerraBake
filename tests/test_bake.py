"""The bake: building rules, the pipeline, the report, the notice and the command, on a
synthetic area of four 1 km tiles."""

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
from citybake_cli.tile_set import tile_places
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
        b(10, square_m(-15, 100, 20)),  # crosses the box's west edge, inside the area's tiles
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
    folder = fetched["data"] / "baked" / "one"
    return {
        "set": folder,
        "tiles": folder / "tiles",
        "set_json": folder / "set.json",
        "report": folder / "report.json",
        "notice": folder / "NOTICE.txt",
    }


def report(fetched: dict[str, Path]) -> dict[str, Any]:
    return json.loads(outputs(fetched)["report"].read_text(encoding="utf-8"))


def tile_files(fetched: dict[str, Path]) -> list[Path]:
    return sorted(outputs(fetched)["tiles"].glob("*.city.parquet"))


# ---------------------------------------------------------------------- command, outputs


def test_bake_writes_the_set_and_ids(fetched: dict[str, Path]) -> None:
    assert run(fetched, "--ids") == 0
    paths = outputs(fetched)
    assert all(paths[k].is_file() for k in ("set_json", "report", "notice"))
    assert not (paths["set"] / "index.json").exists()
    tiles = tile_files(fetched)
    assert [p.name for p in tiles] == [
        f"{i}_{j}.city.parquet" for i, j in [(-1, -1), (-1, 0), (0, -1), (0, 0)]
    ]
    ids: list[str] = []
    for path in tiles:
        city = read_city(path)
        assert city.header["release"] == RELEASE
        stem = path.name.removesuffix(".city.parquet")
        lines = (paths["tiles"] / f"{stem}.ids.tsv").read_text(encoding="utf-8").splitlines()
        assert lines[0] == "layer\tindex\tid"
        assert len(lines) - 1 == sum(layer.feature_count for layer in city.layers.values())
        ids += [line.split("\t")[2] for line in lines[1:]]
    assert len(ids) == report(fetched)["layers"]["buildings"]["written"]
    assert "b010" in ids  # nothing is cut at the area's outline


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


def test_unknown_dataset_credited_by_its_name(tmp_path: Path) -> None:
    """Scenario: New source in a release. A dataset the attribution table lacks does not
    stop the bake: it is credited by its name, through Overture, after the table's."""
    rows = [
        b(1, square_m(100, 100, 20), dataset="Example Survey 2099"),
        b(2, square_m(150, 100, 20)),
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
    code = main(
        ["bake", "one", "--data-dir", str(tmp_path / "data"), "--settings", str(REPO / "bake.toml")]
    )
    assert code == 0
    folder = tmp_path / "data" / "baked" / "one"
    credits = [
        read_city(p.read_bytes()).header["attribution"]
        for p in sorted((folder / "tiles").glob("*.city.parquet"))
    ]
    assert any(
        line.endswith("© OpenStreetMap contributors; Example Survey 2099 (through Overture Maps)")
        for line in credits
    ), credits
    notice = (folder / "NOTICE.txt").read_text(encoding="utf-8")
    assert "Example Survey 2099" in notice and "not in the attribution table" in notice


def test_header_without_tree_spacing_and_only_green_keys(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    for path in tile_files(fetched):
        city = read_city(path)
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


def native_only_settings(tmp_path: Path) -> Path:
    """The shipped settings with `building_names`, a field only the native baker bakes, on."""
    text = (REPO / "bake.toml").read_text(encoding="utf-8")
    assert text.count("building_names = false\n") == 1
    settings = tmp_path / "names.toml"
    settings.write_text(
        text.replace("building_names = false\n", "building_names = true\n"), encoding="utf-8"
    )
    return settings


def test_native_only_field_stops_the_bake_before_reading_data(
    fetched: dict[str, Path],
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import citybake_cli.bake as bake_module

    def no_reading(*_: Any, **__: Any) -> Any:
        raise AssertionError("the bake read the fetch")

    monkeypatch.setattr(bake_module, "latest_fetch", no_reading)
    monkeypatch.setattr(bake_module, "check_input", no_reading)
    code = main(
        ["bake", "one", "--data-dir", str(fetched["data"]), "--areas-dir", str(fetched["areas"])]
        + ["--settings", str(native_only_settings(tmp_path))]
    )
    assert code == 1
    err = capsys.readouterr().err
    assert "extras.building_names" in err and "native baker" in err
    assert not (fetched["data"] / "baked").exists()


def test_library_bake_stops_on_a_native_only_field_first(tmp_path: Path) -> None:
    """`bake_area` stops before it opens the fetch's manifest: here there is none."""
    from citybake.errors import CitybakeError
    from citybake_cli.bake import load_attribution, load_settings
    from citybake_cli.tile_bake import bake_area

    settings = load_settings(native_only_settings(tmp_path))
    table, attribution = load_attribution()
    area = load_area(write_areas(tmp_path / "areas"), "one")
    with pytest.raises(CitybakeError, match=r"extras\.building_names.*native baker"):
        bake_area(area, tmp_path / "no fetch", tmp_path / "baked", settings, table, attribution)
    assert not (tmp_path / "baked").exists()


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
    r = json.loads((data / "baked" / "one" / "report.json").read_text(encoding="utf-8"))
    accounting = r["layers"]["trees"]
    assert accounting["read"] == r["figures"]["trees"]["mapped_points"] == 2
    assert accounting["written"] == r["figures"]["trees"]["written"] == 2
    assert accounting["written"] + sum(accounting["dropped"].values()) == accounting["read"]
    assert "single_trees" not in r["figures"]["green_areas"]
    trees = 0
    for path in sorted((data / "baked" / "one" / "tiles").glob("*.city.parquet")):
        layer = read_city(path).layers.get("trees")
        trees += 0 if layer is None else layer.feature_count
    assert trees == 2


def test_bake_twice_gives_the_same_files(fetched: dict[str, Path]) -> None:
    def hashes() -> dict[str, str]:
        folder = outputs(fetched)["set"]
        return {
            p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob("*"))
            if p.is_file() and p.name != "report.json"
        }

    assert run(fetched) == 0
    first = hashes()
    assert run(fetched) == 0
    assert hashes() == first


# ---------------------------------------------------------------------------- the rules


def by_id(fetched: dict[str, Path]) -> dict[str, dict[str, Any]]:
    assert run(fetched, "--ids") == 0
    out: dict[str, dict[str, Any]] = {}
    tiles = outputs(fetched)["tiles"]
    for path in tile_files(fetched):
        layer = read_city(path).layers.get("buildings")
        if layer is None:
            continue
        stem = path.name.removesuffix(".city.parquet")
        lines = (tiles / f"{stem}.ids.tsv").read_text("utf-8").splitlines()[1:]
        ids = [line.split("\t")[2] for line in lines if line.startswith("buildings\t")]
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
    assert "b005" not in found and "b006" not in found
    assert "b010" in found  # past the box, inside the area's tiles
    dropped = report(fetched)["layers"]["buildings"]["dropped"]
    assert dropped["underground"] == 1
    assert dropped["below minimum area"] == 1
    assert dropped["outside the tiles"] == 0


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
    # every step but those of the polygon layers, which have no rows here, and the spans
    # and heights of the segment layer, which has none either
    assert set(STEP_ORDER) - set(ran) <= {"spans", "heights", "repair"}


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


@pytest.mark.parametrize(("size", "tiles"), [(1000, 4), (2200, 16)])
def test_area_figures(tmp_path: Path, size: int, tiles: int) -> None:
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
    r = json.loads((data / "baked" / "one" / "report.json").read_text(encoding="utf-8"))
    area = r["set"]
    assert area["outline"]["anchor"] == [10.005, 20.005]
    assert area["outline"]["size_m"] == [size, size]
    assert area["tiles"] == tiles and area["tiles_km2"] == tiles
    assert "reach_past_box_m" not in json.dumps(r)
    held = json.loads((data / "baked" / "one" / "set.json").read_text(encoding="utf-8"))
    assert held["anchor"] == [10.005, 20.005]
    for path in sorted((data / "baked" / "one" / "tiles").glob("*.city.parquet")):
        city = read_city(path)
        i, j = city.header["tile"]["i"], city.header["tile"]["j"]
        square = [i * 1000.0, j * 1000.0, (i + 1) * 1000.0, (j + 1) * 1000.0]
        assert city.header["extent_m"] == square
        assert city.header["system"]["longitude_of_origin"] == 10.005
    notice = (data / "baked" / "one" / "NOTICE.txt").read_text(encoding="utf-8")
    assert f"Tiles: {tiles} of 1000 m counted from the anchor 10.005, 20.005" in notice


def test_report_counts_and_sizes_add_up(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    r = report(fetched)
    layer = r["layers"]["buildings"]
    assert layer["written"] + sum(layer["dropped"].values()) == layer["read"]
    sizes = r["sizes"]
    stored = sum(entry["stored"] for entry in sizes["layers"].values())
    files = sum(p.stat().st_size for p in tile_files(fetched))
    assert stored + sizes["header_bytes"] == sizes["file_bytes"] == files
    for name in (
        "read",
        "decode",
        "densify",
        "project",
        "filter",
        "simplify",
        "round",
        "clean",
        "validate",
        "wind",
        "cut",
        "encode",
    ):
        assert name in r["steps_seconds"]
    memory = r["memory"]
    assert "tracemalloc_peak" not in memory  # traced only with --trace-memory
    assert {"arrow_pool_peak", "process_peak_resident", "process_peak_private"} <= set(memory)
    assert memory["process_peak_resident"] is None or memory["process_peak_resident"] > 0


def test_stats_of_every_tile_agree_with_the_file(
    fetched: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    assert run(fetched) == 0
    tiles = tile_files(fetched)
    assert len(tiles) == 4
    for path in tiles:
        capsys.readouterr()
        assert main(["stats", str(path)]) == 0
        stats = json.loads(capsys.readouterr().out)
        assert stats == stats_of(path.read_bytes())
        assert stats["file_bytes"] == path.stat().st_size


def test_notice_holds_every_item_and_counts_add_up(fetched: dict[str, Path]) -> None:
    assert run(fetched) == 0
    text = outputs(fetched)["notice"].read_text(encoding="utf-8")
    for item in (
        "Open Database License",
        "https://opendatacommons.org/licenses/odbl/1-0/",
        "OpenStreetMap (ODbL-1.0)",
        f"Overture release: {RELEASE}",
        "box of the fetched data",
        "counted from the anchor",
        "citybake 0.1.0",
        "settings:",
        "its source:",
        "its header (attribution). Hand the tiles on with this notice and set.json",
    ):
        assert item in text, item
    # how the files were made: the tool, the settings and the credits page, no summary in words
    made = text.split("How these files were made:\n", 1)[1].strip().splitlines()
    assert [line.split(":", 1)[0] for line in made] == [
        "- tool",
        "- settings",
        "- credits worded after https",
    ]
    r = report(fetched)
    first = sum(entry["first_source"]["buildings"] for entry in r["sources"].values())
    assert first == r["layers"]["buildings"]["rows_in_tiles"]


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
    city = read_city(tmp_path / "data" / "baked" / "one" / "tiles" / "-1_-1.city.parquet")
    line = city.header["attribution"]
    assert line.startswith(f"© Overture Maps Foundation (release {RELEASE}); ")
    assert "© OpenStreetMap contributors" in line and "Microsoft" in line
    assert city.header["license"] == "ODbL-1.0"


# ------------------------------------------------------------------------- real areas


@pytest.mark.realdata
@pytest.mark.parametrize("area", ["bangkok", "tokyo", "osaka", "kamikochi", "boston"])
def test_baked_area_report_adds_up(raw_area: Callable[[str], Path], area: str) -> None:
    raw_area(area)
    folder = REPO / "data" / "baked" / area
    path = folder / "report.json"
    if not path.is_file():
        pytest.skip(f"needs the tile set in data/baked/{area}/ (run `citybake bake {area}`)")
    r = json.loads(path.read_text(encoding="utf-8"))
    for layer in r["layers"].values():
        assert layer["written"] + sum(layer["dropped"].values()) == layer["read"]
        assert layer["adds_up"]
    held = json.loads((folder / "set.json").read_text(encoding="utf-8"))
    assert held["city"]["release"] == r["release"]
    assert set(held["city"]["datasets"]) == set(r["sources"])
    assert len(tile_places(folder, "point")) == r["set"]["tiles"]


def test_shapes_are_squares() -> None:
    assert shapely.area(square_m(0, 0, 20)) > 0
