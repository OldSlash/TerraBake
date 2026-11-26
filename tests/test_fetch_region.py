"""The fetch of an area's tiles plus a margin, the cover of an existing fetch, the raw rows
ordered by place in small row groups, and the streamed remote read, on synthetic releases
around Tokyo's anchor written to a temporary folder."""

from __future__ import annotations

import hashlib
import json
import math
import shutil
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.dataset as ds
import pyarrow.fs as pafs
import pyarrow.parquet as pq
import pytest
import shapely
from shapely.geometry import LineString, Polygon

from citybake.projection import TransverseMercator
from citybake.settings import TileSettings
from citybake_cli.areas import Box, load_area
from citybake_cli.fetch import (
    ROW_GROUP_ROWS,
    SCAN_BATCH_ROWS,
    SCAN_READAHEAD_BATCHES,
    box_filter,
    fetch_region,
    read_type,
)
from citybake_cli.main import main
from citybake_cli.overture import TYPES
from overture_fixture import osm_source, write_release

REPO = Path(__file__).resolve().parents[1]
RELEASE = "2099-01-01.0"
TOKYO = (139.753, 35.685)
TM = TransverseMercator(*TOKYO)


def at(x_m: float, y_m: float) -> tuple[float, float]:
    """A point given in metres from Tokyo's anchor, in degrees."""
    lon, lat = TM.inverse(np.array([x_m]), np.array([y_m]))
    return float(lon[0]), float(lat[0])


def square_at(x_m: float, y_m: float, side_m: float = 10.0) -> Polygon:
    return Polygon(
        [at(x_m, y_m), at(x_m + side_m, y_m), at(x_m + side_m, y_m + side_m), at(x_m, y_m + side_m)]
    )


def tokyo_rows() -> dict[str, list[dict[str, Any]]]:
    return {
        "building": [
            {"id": "b-in", "geometry": square_at(100, 100), "sources": osm_source()},
            # outside the 10 km area, inside the 3 km margin
            {"id": "b-margin", "geometry": square_at(6_500, -7_000), "sources": osm_source()},
            # inside a 6 km margin only
            {"id": "b-wide", "geometry": square_at(10_000, 0), "sources": osm_source()},
            # entirely west of every region's box
            {"id": "b-west", "geometry": square_at(-14_000, 0), "sources": osm_source()},
        ],
        "segment": [
            {
                "id": "s-out",
                "subtype": "road",
                "class": "primary",
                "geometry": LineString([at(0, 0), at(10_000, 0), at(20_000, 0)]),
                "sources": osm_source(),
            }
        ],
    }


@pytest.fixture
def tokyo(tmp_path: Path) -> dict[str, Path]:
    areas = tmp_path / "areas"
    areas.mkdir()
    shutil.copy(REPO / "areas" / "tokyo.toml", areas / "tokyo.toml")
    catalog = tmp_path / "catalog.json"
    catalog.write_text(json.dumps({"latest": RELEASE}), encoding="utf-8")
    return {
        "source": write_release(tmp_path / "bucket", RELEASE, tokyo_rows()),
        "areas": areas,
        "data": tmp_path / "data",
        "catalog": catalog,
    }


def run_fetch(setup: dict[str, Path], *extra: str) -> int:
    settings = [] if "--bake-settings" in extra else ["--bake-settings", str(REPO / "bake.toml")]
    return main(
        [
            "fetch",
            "tokyo",
            *extra,
            *settings,
            "--source",
            str(setup["source"]),
            "--catalog",
            str(setup["catalog"]),
            "--areas-dir",
            str(setup["areas"]),
            "--data-dir",
            str(setup["data"]),
        ]
    )


def folder(setup: dict[str, Path]) -> Path:
    return setup["data"] / "raw" / "tokyo" / RELEASE


def manifest_of(setup: dict[str, Path]) -> dict[str, Any]:
    return json.loads((folder(setup) / "manifest.json").read_text(encoding="utf-8"))


def ids(setup: dict[str, Path], type_name: str) -> list[str]:
    return pq.read_table(folder(setup) / f"{type_name}.parquet").column("id").to_pylist()


def boundary_m(half: float, step: float) -> np.ndarray:
    """The boundary of the square [-half, half]² in metres at points `step` apart."""
    t = np.arange(-half, half, step)
    ones = np.ones_like(t)
    return np.concatenate(
        [
            np.column_stack([t, -half * ones]),
            np.column_stack([half * ones, t]),
            np.column_stack([-t, half * ones]),
            np.column_stack([-half * ones, -t]),
        ]
    )


def box_holds_square(box: list[float], half: float) -> None:
    """The box in degrees holds the square [-half, half]² of Tokyo's system (its boundary
    sampled every 10 m, to well under a millimetre), and no point of the box lies more than
    100 m outside the square."""
    west, south, east, north = box
    points = boundary_m(half, 10.0)
    lon, lat = TM.inverse(points[:, 0], points[:, 1])
    tolerance = 1e-8  # degrees, about a millimetre
    assert lon.min() >= west - tolerance and lon.max() <= east + tolerance
    assert lat.min() >= south - tolerance and lat.max() <= north + tolerance
    t = np.linspace(0.0, 1.0, 2001)
    edges = [
        (west + (east - west) * t, np.full_like(t, south)),
        (np.full_like(t, east), south + (north - south) * t),
        (west + (east - west) * t, np.full_like(t, north)),
        (np.full_like(t, west), south + (north - south) * t),
    ]
    for lons, lats in edges:
        x, y = TM.forward(lons, lats)
        assert np.abs(x).max() <= half + 100.0 and np.abs(y).max() <= half + 100.0


def tree_hashes(path: Path) -> dict[str, str]:
    return {
        p.relative_to(path).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(path.rglob("*"))
        if p.is_file()
    }


# ----------------------------------------------------------------------------- the region


def test_tokyo_with_the_defaults(tokyo: dict[str, Path]) -> None:
    assert run_fetch(tokyo) == 0
    box_holds_square(manifest_of(tokyo)["box"], 8_000.0)
    assert sorted(ids(tokyo, "building")) == ["b-in", "b-margin"]


def test_wider_margin(tokyo: dict[str, Path]) -> None:
    assert run_fetch(tokyo, "--margin", "6000") == 0
    box_holds_square(manifest_of(tokyo)["box"], 11_000.0)
    assert sorted(ids(tokyo, "building")) == ["b-in", "b-margin", "b-wide"]


def test_region_recorded(tokyo: dict[str, Path]) -> None:
    assert run_fetch(tokyo, "--margin", "6000") == 0
    manifest = manifest_of(tokyo)
    assert manifest["outline"]["anchor"] == list(TOKYO)
    assert manifest["outline"]["size_m"] == [10_000.0, 10_000.0]
    assert manifest["outline"]["polygon"] is None
    region = manifest["region"]
    assert (region["mode"], region["size_m"], region["margin_m"]) == ("point", 1000.0, 6000.0)
    assert region["parts"][0]["tiles"] == {"i": [-5, 4], "j": [-5, 4]}
    assert region["parts"][0]["extent_m"] == [-11_000.0, -11_000.0, 11_000.0, 11_000.0]
    area = load_area(tokyo["areas"], "tokyo")
    expected = fetch_region(area, TileSettings(), 0.1, 6000.0)
    assert manifest["box"] == region["box"] == expected.box.as_list()


def test_feature_crossing_the_edge(tokyo: dict[str, Path]) -> None:
    assert run_fetch(tokyo) == 0
    table = pq.read_table(folder(tokyo) / "segment.parquet")
    assert table.column("id").to_pylist() == ["s-out"]
    line = shapely.from_wkb(table.column("geometry_wkb")[0].as_py())
    east = Box(*manifest_of(tokyo)["box"]).east
    assert line.coords[-1] == pytest.approx(at(20_000, 0), abs=1e-12)
    assert line.coords[-1][0] > east  # the part beyond the region's box is still there


def test_feature_outside(tokyo: dict[str, Path]) -> None:
    assert run_fetch(tokyo, "--margin", "6000") == 0
    west = Box(*manifest_of(tokyo)["box"]).west
    assert shapely.bounds(square_at(-14_000, 0))[2] < west
    assert "b-west" not in ids(tokyo, "building")


# ------------------------------------------------------------------------------ the cover


def test_margin_widened(tokyo: dict[str, Path], capsys: pytest.CaptureFixture[str]) -> None:
    assert run_fetch(tokyo) == 0
    before = tree_hashes(folder(tokyo))
    capsys.readouterr()
    assert run_fetch(tokyo, "--margin", "6000") == 1
    err = capsys.readouterr().err
    assert "area tokyo" in err and "--force" in err
    assert tree_hashes(folder(tokyo)) == before
    assert run_fetch(tokyo, "--margin", "6000", "--force") == 0
    assert manifest_of(tokyo)["region"]["margin_m"] == 6000.0


def test_release_already_fetched(
    tokyo: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    assert run_fetch(tokyo, "--margin", "6000") == 0
    manifest = folder(tokyo) / "manifest.json"
    stamp = manifest.stat().st_mtime_ns
    before = tree_hashes(folder(tokyo))
    capsys.readouterr()
    assert run_fetch(tokyo, "--margin", "6000") == 0
    assert "already fetched" in capsys.readouterr().out
    assert run_fetch(tokyo) == 0  # a smaller margin is covered too
    assert manifest.stat().st_mtime_ns == stamp
    assert tree_hashes(folder(tokyo)) == before


def test_cover_is_checked_before_any_read(tokyo: dict[str, Path]) -> None:
    assert run_fetch(tokyo) == 0
    shutil.rmtree(tokyo["source"])  # any read of the release would now fail
    assert run_fetch(tokyo, "--margin", "6000") == 1
    assert not (tokyo["data"] / "raw" / "tokyo" / f".{RELEASE}.partial").exists()


# ----------------------------------------------------------------------- rows by place


def spread(value: int) -> int:
    out = 0
    for bit in range(24):
        out |= ((value >> bit) & 1) << (2 * bit)
    return out


def cell(value: float, low: float, span: float) -> int:
    return min(max(math.floor((value - low) * 16777216 / span), 0), 16777215)


def place_key(xmin: float, xmax: float, ymin: float, ymax: float) -> int:
    """The place key as `sql/place_key.sql` computes it, with the same operations."""
    column = cell((xmin + xmax) / 2, -180, 360)
    row = cell((ymin + ymax) / 2, -90, 180)
    return spread(column) | (spread(row) << 1)


def many_buildings(count: int, seed: int) -> list[dict[str, Any]]:
    """`count` small squares spread over Tokyo's 10 km area, with ids in random order of
    place."""
    rng = np.random.default_rng(seed)
    xs = rng.uniform(-5_000, 4_990, count)
    ys = rng.uniform(-5_000, 4_990, count)
    order = rng.permutation(count)
    corners_x = np.stack([xs, xs + 10, xs + 10, xs], axis=1)
    corners_y = np.stack([ys, ys, ys + 10, ys + 10], axis=1)
    lon, lat = TM.inverse(corners_x.ravel(), corners_y.ravel())
    squares = np.asarray(
        shapely.polygons(np.stack([lon, lat], axis=1).reshape(count, 4, 2)), dtype=object
    )
    return [{"id": f"b{order[k]:06d}", "geometry": squares[k]} for k in range(count)]


def test_place_key_of_the_world_grid() -> None:
    assert place_key(-180.0, -180.0, -90.0, -90.0) == 0
    assert place_key(180.0, 180.0, 90.0, 90.0) == (1 << 48) - 1
    assert place_key(0.0, 0.0, -90.0, -90.0) == spread(1 << 23)  # the column's bits even
    assert place_key(-180.0, -180.0, 0.0, 0.0) == spread(1 << 23) << 1  # the row's odd


def test_building_file_of_tokyo(tmp_path: Path) -> None:
    rows = many_buildings(20_000, seed=26)
    areas = tmp_path / "areas"
    areas.mkdir()
    shutil.copy(REPO / "areas" / "tokyo.toml", areas / "tokyo.toml")
    catalog = tmp_path / "catalog.json"
    catalog.write_text(json.dumps({"latest": RELEASE}), encoding="utf-8")
    setup = {
        "source": write_release(tmp_path / "bucket", RELEASE, {"building": rows}),
        "areas": areas,
        "data": tmp_path / "data",
        "catalog": catalog,
    }
    assert run_fetch(setup) == 0
    path = folder(setup) / "building.parquet"
    table = pq.read_table(path)
    assert table.num_rows == 20_000
    bbox = table.column("bbox").combine_chunks()
    columns = {name: bbox.field(name).to_numpy() for name in ("xmin", "xmax", "ymin", "ymax")}
    keys = [
        (place_key(*(float(columns[n][k]) for n in ("xmin", "xmax", "ymin", "ymax"))), i)
        for k, i in enumerate(table.column("id").to_pylist())
    ]
    assert keys == sorted(keys)
    assert len({key for key, _ in keys}) > 19_000  # the order is by place, not by id alone
    metadata = pq.read_metadata(path)
    assert metadata.num_row_groups >= 2
    paths = [metadata.schema.column(c).path for c in range(metadata.num_columns)]
    start = 0
    for g in range(metadata.num_row_groups):
        group = metadata.row_group(g)
        assert group.num_rows <= ROW_GROUP_ROWS
        for name in ("xmin", "xmax", "ymin", "ymax"):
            statistics = group.column(paths.index(f"bbox.{name}")).statistics
            assert statistics is not None and statistics.has_min_max
            values = columns[name][start : start + group.num_rows]
            assert (statistics.min, statistics.max) == (values.min(), values.max())
        start += group.num_rows
    manifest = manifest_of(setup)
    building = manifest["types"]["building"]
    assert building["run_arrow_peak_bytes"] <= manifest["run"]["arrow_peak_bytes"]
    assert building["run_arrow_bytes"] > 0


# ------------------------------------------------------------------------- streamed read


def test_read_streamed_to_the_work_file(tmp_path: Path) -> None:
    # Many more rows than the scanner reads ahead (SCAN_READAHEAD_BATCHES batches of
    # SCAN_BATCH_ROWS rows); DuckDB writes row groups of at least 2 048 rows.
    count = 200_000
    assert count > 3 * SCAN_BATCH_ROWS * SCAN_READAHEAD_BATCHES
    rows = many_buildings(count, seed=4)
    source = write_release(tmp_path / "bucket", RELEASE, {"building": rows}, row_group_size=2048)
    kind = next(t for t in TYPES if t.name == "building")
    root = source.resolve().as_posix()
    part = f"{root}/{RELEASE}/theme=buildings/type=building/part-0.parquet"
    assert pq.read_metadata(part).num_row_groups == 98
    region = fetch_region(load_area(REPO / "areas", "tokyo"), TileSettings(), 0.1)
    work = tmp_path / "work.parquet"
    result = read_type(pafs.LocalFileSystem(), root, RELEASE, kind, [region.box], work)
    whole = ds.dataset([part], format="parquet").to_table(filter=box_filter([region.box]))
    written = pq.read_table(work)
    assert written.equals(whole, check_metadata=False)
    assert result.rows == whole.num_rows == count
    assert pq.read_metadata(work).num_row_groups > 1
    assert 0 < result.arrow_peak < whole.nbytes / 2
    assert result.arrow_bytes == pytest.approx(whole.nbytes, rel=0.01)
