"""The join of a tile set into one file (`citybake.tiles.join`, `citybake_cli.join` and
`citybake join`), on synthetic layers cut by the tile rules and on synthetic sets baked from
synthetic fetches. No real map data."""

from __future__ import annotations

import json
import shutil
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely

from citybake.tiles import TileGrid, cut_area, line_key
from citybake.tiles.join import JoinedLayer, join_layer
from citybake.tiles.tiling import AreaLayer, TileResult
from citybake_cli.bake import load_attribution
from citybake_cli.main import main
from citybake_cli.tile_set import (
    CITY_PART,
    COMMON_FIELDS,
    SOURCES,
    read_sources,
    set_part,
    write_set,
)
from citymap import LayerArrays, read_city
from seam_checks import canonical, coverage, file_hashes
from set_files import read_set_json, tile_file, tile_files, tiles_of
from tile_bake_fixture import (
    REPO,
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    rich_rows,
    road,
    settings_file,
    shipped_settings,
    source,
    write_area,
)
from tile_fixture import Point, Row, layer_of, rows_of

GRID = TileGrid.point(TOKYO, 1000.0, 0.1)
N = GRID.edge
UNIT = 0.1
SEGMENTS, WATER_AREAS, WATER_LINES, GREEN_AREAS, LAND_USE = 2, 3, 4, 5, 8
PLACE = Place()


# ------------------------------------------------------------------ joins of cut layers


def segment_layer(
    lines: Sequence[Sequence[Point]],
    spans: Sequence[Sequence[tuple[int, int, int, int]]],
    zs: Sequence[Sequence[int]],
) -> LayerArrays:
    n = len(lines)
    return layer_of(
        SEGMENTS,
        [[line] for line in lines],
        kinds=[1] * n,
        columns={
            "class": np.full(n, 6, np.uint8),
            "subclass": np.zeros(n, np.uint8),
            "oneway": np.zeros(n, bool),
        },
        spans=spans,
        zs=zs,
    )


def tiles_around(first: int, last: int) -> list[tuple[int, int]]:
    """The tiles from (first, first) to (last, last), by j, then i, the order of a set's
    tiles."""
    return [(i, j) for j in range(first, last + 1) for i in range(first, last + 1)]


def cut(
    code: int,
    layer: LayerArrays,
    tiles: list[tuple[int, int]],
    tolerance_m: float = 0.0,
) -> list[TileResult]:
    ids = [f"{code}-{n:04d}" for n in range(layer.feature_count)]
    return cut_area(GRID, [AreaLayer(layer, ids, tolerance_m)], tiles)


def joined(results: list[TileResult], code: int) -> JoinedLayer:
    given = [((r.i, r.j), layer) for r in results for layer in r.layers if layer.code == code]
    return join_layer(code, given, N, UNIT)


def pieces_of(results: list[TileResult], code: int) -> dict[tuple[int, int], list[Row]]:
    return {(r.i, r.j): rows_of(layer) for r in results for layer in r.layers if layer.code == code}


def test_road_across_three_tiles() -> None:
    """Scenario: Road across three tiles."""
    line = [(-5000, 2000), (3000, 2000), (13000, 2500)]
    original = segment_layer([line], [[(1, 0, 1, 2)]], [[0, 60, 60]])
    results = cut(SEGMENTS, original, tiles_around(-2, 2))
    pieces = pieces_of(results, SEGMENTS)
    assert sorted(pieces) == [(-1, 0), (0, 0), (1, 0)]
    assert all(
        row.columns["line_key"] == line_key(f"{SEGMENTS}-0000")
        for r in pieces.values()
        for row in r
    )
    out = joined(results, SEGMENTS)
    (row,) = rows_of(out.layer)
    assert row.parts == [line]
    assert row.spans == [(1, 0, 1, 2)]
    assert row.zs == [0, 60, 60]
    assert (row.columns["line_key"], row.columns["piece_start_dm"]) == (None, None)
    assert (row.columns["cut_start"], row.columns["cut_end"]) == (0, 0)
    assert (row.columns["class"], row.kind) == (6, 1)
    assert out.figures["joints_at_cuts"] == 2 and out.figures["joined_at_every_cut"] == 1
    assert len(out.pieces[0]) == 3


def test_bridge_starting_on_a_border() -> None:
    """Scenario: Bridge starting on a border."""
    line = [(-5000, 3000), (0, 3000), (5000, 3500)]
    original = segment_layer([line], [[(1, 0, 1, 2)]], [[0, 40, 40]])
    results = cut(SEGMENTS, original, tiles_around(-2, 2))
    west, east = pieces_of(results, SEGMENTS)[(-1, 0)], pieces_of(results, SEGMENTS)[(0, 0)]
    assert west[0].columns["cut_end"] == east[0].columns["cut_start"] == 2
    assert (1, 0, 1, 1) in west[0].spans and (1, 0, 0, 0) in east[0].spans  # spans of one vertex
    (row,) = rows_of(joined(results, SEGMENTS).layer)
    assert row.parts == [line]  # the vertex on the border once
    assert row.spans == [(1, 0, 1, 2)]  # the bridge from it, no span of one vertex
    assert row.zs == [0, 40, 40]


def test_line_leaving_the_set() -> None:
    """Scenario: Line leaving the set."""
    river = [(-5000, 5000), (-3000, 15000), (3000, 15000), (5000, 5000)]
    original = layer_of(WATER_LINES, [[river]], kinds=[1])
    set_tiles = tiles_around(-1, 0)  # the set's north border is y = 10 000
    results = cut(WATER_LINES, original, set_tiles)
    pieces = [row for rows in pieces_of(results, WATER_LINES).values() for row in rows]
    out = joined(results, WATER_LINES)
    rows = sorted(rows_of(out.layer), key=lambda r: r.columns["piece_start_dm"] or 0)
    assert len(rows) == 2
    key = line_key(f"{WATER_LINES}-0000")
    assert {r.columns["line_key"] for r in rows} == {key}
    first, second = rows
    assert first.parts == [[(-5000, 5000), (-4000, 10000)]]
    assert (first.columns["piece_start_dm"], first.columns["cut_start"]) == (0, 0)
    assert first.columns["cut_end"] == 1  # an added point on the set's border
    assert second.parts == [[(4000, 10000), (5000, 5000)]]
    assert (second.columns["cut_start"], second.columns["cut_end"]) == (1, 0)
    returning = next(p for p in pieces if p.parts[0][0] == (4000, 10000))
    distance = returning.columns["piece_start_dm"]
    assert distance is not None and distance > 0
    assert second.columns["piece_start_dm"] == distance
    assert out.figures["cut_at_the_sets_border"] == 2


def test_water_line_of_two_parts() -> None:
    """Scenario: Water line of two parts."""
    parts = [[(-5000, -5000), (5000, -5000)], [(-5000, 5000), (5000, 5000)]]
    original = layer_of(WATER_LINES, [parts], kinds=[2])
    results = cut(WATER_LINES, original, tiles_around(-1, 0))
    assert sum(len(rows) for rows in pieces_of(results, WATER_LINES).values()) == 4
    out = joined(results, WATER_LINES)
    (row,) = rows_of(out.layer)
    assert row.parts == parts and row.kind == 2
    assert row.columns["line_key"] is None and row.columns["piece_start_dm"] is None
    assert out.figures["joints_of_parts"] == 1 and out.figures["joints_at_cuts"] == 2


def square(x0: int, y0: int, x1: int, y1: int) -> list[Point]:
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def edges_on(row: Row, axis: int, line: int) -> list[tuple[Point, Point]]:
    found: list[tuple[Point, Point]] = []
    for part in row.parts:
        for a, b in zip(part, part[1:] + part[:1], strict=True):
            if a[axis] == b[axis] == line:
                found.append((a, b))
    return found


def test_lake_across_four_tiles() -> None:
    """Scenario: Lake across four tiles."""
    lake = square(-3000, -3000, 3000, 3000)
    original = layer_of(WATER_AREAS, [[lake]], kinds=[0])
    results = cut(WATER_AREAS, original, tiles_around(-1, 0), tolerance_m=1.0)
    assert len(pieces_of(results, WATER_AREAS)) == 4
    out = joined(results, WATER_AREAS)
    (row,) = rows_of(out.layer)
    assert edges_on(row, 0, 0) == [] and edges_on(row, 1, 0) == []  # no inner border edge
    assert shapely.area(shapely.Polygon(row.parts[0])) == 6000 * 6000
    assert set(lake) <= set(row.parts[0])
    assert out.pieces == [[0, 1, 2, 3]]
    assert out.figures["groups_merged"] == 1 and out.figures["pieces_on_shared_borders"] == 4


def test_forest_at_the_sets_border() -> None:
    """Scenario: Forest at the set's border."""
    forest = square(5000, -5000, 15000, 5000)  # past the set's east border x = 10 000
    pond = square(-8000, -8000, -7000, -7000)
    original = layer_of(GREEN_AREAS, [[forest], [pond]], kinds=[3, 1])
    results = cut(GREEN_AREAS, original, tiles_around(-1, 0), tolerance_m=2.0)
    out = joined(results, GREEN_AREAS)
    rows = rows_of(out.layer)
    (joined_forest,) = [r for r in rows if r.kind == 3]
    assert coverage([joined_forest], 0, 10_000) == {3: [(-5000, 5000)]}
    assert edges_on(joined_forest, 1, 0) == []  # the inner border y = 0 merged away
    assert out.figures["copied"] == 1  # the park in one tile, copied as it was


def test_kinds_are_not_merged() -> None:
    """Pieces of two kinds meeting at a border stay apart."""
    homes = square(-5000, -5000, 0, 5000)
    shops = square(0, -5000, 5000, 5000)
    original = layer_of(LAND_USE, [[homes], [shops]], kinds=[1, 2])
    results = cut(LAND_USE, original, tiles_around(-1, 0), tolerance_m=2.0)
    out = joined(results, LAND_USE)
    assert sorted(r.kind for r in rows_of(out.layer)) == [1, 2]
    assert out.figures["groups_merged"] == 2


# ------------------------------------------------------------------- a set and its join


def tokyo_area_files(root: Path) -> Path:
    areas = root / "areas"
    areas.mkdir()
    shutil.copy(REPO / "areas" / "tokyo.toml", areas / "tokyo.toml")
    return areas


@pytest.fixture(scope="module")
def tokyo(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    """Tokyo's area in 1 km tiles baked with the shipped settings and `--ids`, then joined
    with `citybake join tokyo --ids`."""
    root = tmp_path_factory.mktemp("joined")
    areas = tokyo_area_files(root)
    the_area = area("tokyo", TOKYO, 10_000, "Tokyo, around the Imperial Palace")
    data = fetched(root, [the_area], rich_rows(PLACE))
    common = ["--data-dir", str(data), "--areas-dir", str(areas)]
    common += ["--settings", str(REPO / "bake.toml"), "--ids"]
    assert main(["bake", "tokyo", *common]) == 0
    baked = data / "baked"
    folder = baked / "tokyo"
    before = file_hashes(folder, ["*"])
    assert main(["join", "tokyo", *common]) == 0
    return {
        "root": root,
        "data": data,
        "areas": areas,
        "baked": baked,
        "folder": folder,
        "set_before": before,
        "set": read_set_json(folder),
        "city": read_city(baked / "tokyo.city.parquet"),
        "report": json.loads((baked / "tokyo.report.json").read_text(encoding="utf-8")),
        "notice": (baked / "tokyo.NOTICE.txt").read_text(encoding="utf-8"),
        "ids": (baked / "tokyo.ids.tsv").read_text(encoding="utf-8"),
    }


def cities_of(folder: Path) -> list[Any]:
    """Every city tile of a set's or strip's folder, read."""
    return [read_city(path) for path in tile_files(folder)]


def features_in(folder: Path, name: str) -> int:
    """The features of a layer in every city tile of a folder."""
    return sum(c.layers[name].feature_count for c in cities_of(folder) if name in c.layers)


def test_join_after_a_bake(tokyo: dict[str, Any]) -> None:
    """Scenario: Join after a bake."""
    for name in ("tokyo.city.parquet", "tokyo.NOTICE.txt", "tokyo.report.json"):
        assert (tokyo["baked"] / name).is_file()
    assert file_hashes(tokyo["folder"], ["*"]) == tokyo["set_before"]  # the set unchanged


def test_joined_test_area(tokyo: dict[str, Any]) -> None:
    """Scenario: Joined test area."""
    header = tokyo["city"].header
    assert header["extent_m"] == [-5000.0, -5000.0, 5000.0, 5000.0]
    assert header["block_m"] == 2000.0
    assert header["block_min"] == [-3, -3] and header["blocks_x"] == 6
    assert header["tile_grid"] == {"mode": "point", "size_m": 1000.0}
    assert "tile" not in header
    assert header["area"] == {"key": "tokyo", "name": "Tokyo, around the Imperial Palace"}
    assert header["system"] == GRID.system()


def test_buildings_of_a_set(tokyo: dict[str, Any]) -> None:
    """Scenario: Buildings of a set."""
    in_tiles: Counter[Any] = Counter()
    for city in cities_of(tokyo["folder"]):
        if "buildings" in city.layers:
            in_tiles.update(canonical(r) for r in rows_of(city.layers["buildings"]))
    joined_rows = Counter(canonical(r) for r in rows_of(tokyo["city"].layers["buildings"]))
    assert joined_rows == in_tiles and sum(joined_rows.values()) == 6
    # the building 1 277 m long, kept whole: wider than nothing but its own tile
    lengths = [max(x for x, _ in r[1][0]) - min(x for x, _ in r[1][0]) for r in joined_rows]
    assert max(lengths) == 12_770


def first_source_counts(notice: str) -> dict[str, int]:
    counts: dict[str, int] = {}
    for line in notice.splitlines():
        if line.startswith("  first source of: "):
            for item in line.removeprefix("  first source of: ").split(";")[0].split(", "):
                layer, count = item.rsplit(" ", 1)
                counts[layer] = counts.get(layer, 0) + int(count)
    return counts


def test_counts_of_a_joined_file(tokyo: dict[str, Any]) -> None:
    """Scenario: Counts of a joined file."""
    from citybake.pipeline import attribution_line

    city = tokyo["city"]
    features = {name: layer.feature_count for name, layer in city.layers.items()}
    assert first_source_counts(tokyo["notice"]) == features
    table, attribution = load_attribution()
    in_tiles = {
        d
        for i, j in tiles_of(tokyo["folder"])
        for s in read_sources(tile_file(tokyo["folder"], i, j, SOURCES))
        for d in (*s.datasets, *([s.first_dataset] if s.first_dataset else []))
    }
    datasets = [d for d in table if d in in_tiles]
    assert datasets == ["OpenStreetMap", "Microsoft ML Buildings"]
    line = attribution_line(
        city.header["release"], attribution["overture"], [table[d] for d in datasets]
    )
    assert city.header["attribution"] == line
    assert "Credit line (also in the file's header, attribution)" in tokyo["notice"]
    assert line in tokyo["notice"]


def test_pieces_accounted_for(tokyo: dict[str, Any]) -> None:
    """Scenario: Pieces accounted for."""
    report = tokyo["report"]["layers"]
    for name in ("segments", "water_lines", "walls"):
        if name not in report:
            continue
        entry = report[name]
        in_tiles = features_in(tokyo["folder"], name)
        assert entry["features_in_tiles"] == in_tiles, name
        assert entry["features_in_tiles"] - entry["pieces_joined_away"] == entry["written"], name
        assert entry["written"] == tokyo["city"].layers[name].feature_count, name
        assert entry["adds_up"], name
    assert report["segments"]["pieces_joined_away"] > 0
    joined_from = tokyo["report"]["joined_from"]
    assert joined_from["folder"] == "tokyo" and "index_sha256" not in joined_from
    assert joined_from["tiles"] == len(tiles_of(tokyo["folder"]))


def test_joined_ids(tokyo: dict[str, Any]) -> None:
    """Scenario: Joined ids."""
    lines = tokyo["ids"].splitlines()
    assert lines[0] == "layer\tindex\tid"
    by_layer: dict[str, list[str]] = {}
    for line in lines[1:]:
        name, index, identifier = line.split("\t")
        assert int(index) == len(by_layer.setdefault(name, []))
        by_layer[name].append(identifier)
    city = tokyo["city"]
    assert {n: len(v) for n, v in by_layer.items()} == {
        name: layer.feature_count for name, layer in city.layers.items()
    }
    assert by_layer["water_areas"] == ["w-lake"]  # four pieces merged, one id
    assert sorted(by_layer["water_lines"]) == ["w-river"]
    assert len(set(by_layer["segments"])) == len(by_layer["segments"])  # each road once
    assert tokyo["report"]["first_source_rule"].startswith("the first source of its piece of")


def test_lines_of_the_set_joined(tokyo: dict[str, Any]) -> None:
    """The 5 km road across six tiles and two chunks, and the viaduct, come back whole."""
    segments = rows_of(tokyo["city"].layers["segments"])
    # along a parallel, the road bends by about 0.35 m in the anchor's projection, and keeps
    # the vertices of its edges crossing the lattice of `reach_m`
    (road_row,) = [
        r
        for r in segments
        if len(r.parts) == 1
        and r.parts[0][0] == (-25_000, 5_000)
        and r.parts[0][-1] == (25_000, 5_000)
        and all(abs(y - 5_000) <= 5 for _, y in r.parts[0])
    ]
    assert road_row.columns["line_key"] is None and road_row.columns["cut_end"] == 0
    (viaduct,) = [r for r in segments if r.parts == [[(-3_000, 15_000), (3_000, 15_000)]]]
    assert viaduct.zs == [65, 65] and viaduct.spans[0][0] == 1  # a bridge at 6.5 m
    assert all(r.columns["line_key"] is None for r in segments)  # nothing leaves the set
    (lake,) = rows_of(tokyo["city"].layers["water_areas"])
    assert edges_on(lake, 0, 0) == [] and edges_on(lake, 1, 0) == []


def test_stats_agree_with_the_report(
    tokyo: dict[str, Any], capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Stats agree with the report."""
    capsys.readouterr()
    assert main(["stats", str(tokyo["baked"] / "tokyo.city.parquet")]) == 0
    assert json.loads(capsys.readouterr().out) == tokyo["report"]["sizes"]
    size = (tokyo["baked"] / "tokyo.city.parquet").stat().st_size
    assert tokyo["report"]["sizes"]["file_bytes"] == size


def without_run(report: dict[str, Any]) -> dict[str, Any]:
    return {
        k: v for k, v in report.items() if k not in ("steps_seconds", "total_seconds", "memory")
    }


def test_join_twice_gives_the_same_bytes(tokyo: dict[str, Any], tmp_path: Path) -> None:
    """Joined files and the files beside them have the same bytes on every run."""
    data = tmp_path / "data"
    shutil.copytree(tokyo["folder"], data / "baked" / "tokyo")
    common = ["--data-dir", str(data), "--settings", str(REPO / "bake.toml"), "--ids"]
    assert main(["join", "tokyo", *common]) == 0
    for name in ("tokyo.city.parquet", "tokyo.NOTICE.txt", "tokyo.ids.tsv"):
        assert (data / "baked" / name).read_bytes() == (tokyo["baked"] / name).read_bytes()
    report = json.loads((data / "baked" / "tokyo.report.json").read_text(encoding="utf-8"))
    assert without_run(report) == without_run(tokyo["report"])


def test_no_set(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: No set."""
    code = main(
        ["join", "nowhere", "--data-dir", str(tmp_path), "--settings", str(REPO / "bake.toml")]
    )
    assert code == 1
    err = capsys.readouterr().err
    assert "area nowhere" in err and "bake it with `citybake bake nowhere`" in err
    assert not (tmp_path / "baked" / "nowhere.city.parquet").exists()


def test_tile_changed_since_baking(
    tokyo: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Tile changed since baking: a byte of a tile changed, which the checksum of
    its row group catches; the join is refused naming the area and the tile."""
    data = tmp_path / "data"
    shutil.copytree(tokyo["folder"], data / "baked" / "tokyo")
    tile = data / "baked" / "tokyo" / "tiles" / "0_0.city.parquet"
    raw = bytearray(tile.read_bytes())
    raw[100] ^= 0xFF
    tile.write_bytes(bytes(raw))
    capsys.readouterr()
    code = main(["join", "tokyo", "--data-dir", str(data), "--settings", str(REPO / "bake.toml")])
    assert code == 1
    err = capsys.readouterr().err
    assert "area tokyo" in err and "tile 0_0" in err
    assert sorted(p.name for p in (data / "baked").iterdir()) == ["tokyo"]  # nothing written


def test_another_tool_version_refused(
    tokyo: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """A set baked by another tool version is not joined."""
    data = tmp_path / "data"
    folder = data / "baked" / "tokyo"
    shutil.copytree(tokyo["folder"], folder)
    held = read_set_json(folder)
    held["city"]["tool"]["version"] = "0.0.1"
    write_set(folder, held)
    capsys.readouterr()
    code = main(["join", "tokyo", "--data-dir", str(data), "--settings", str(REPO / "bake.toml")])
    assert code == 1
    err = capsys.readouterr().err
    assert "area tokyo" in err and "0.0.1" in err
    assert not (data / "baked" / "tokyo.city.parquet").exists()


def test_move_stopped_halfway(
    tokyo: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Move stopped halfway: the set's city part taken out of `set.json` as the bake
    takes it out before it moves the files, the files left in place, is refused, saying to
    bake again."""
    data = tmp_path / "data"
    folder = data / "baked" / "tokyo"
    shutil.copytree(tokyo["folder"], folder)
    held = read_set_json(folder)
    set_part(folder, {k: v for k, v in held.items() if k in COMMON_FIELDS}, CITY_PART, None)
    assert tile_files(folder)  # the tiles are there
    capsys.readouterr()
    code = main(["join", "tokyo", "--data-dir", str(data), "--settings", str(REPO / "bake.toml")])
    assert code == 1
    err = capsys.readouterr().err
    assert "area tokyo" in err and "bake it with `citybake bake tokyo`" in err
    assert sorted(p.name for p in (data / "baked").iterdir()) == ["tokyo"]  # nothing written


# ------------------------------------------------------------------ the join in the bake


def small_setup(root: Path, **output: bool) -> dict[str, Any]:
    """A 2 x 2 km area at Tokyo's anchor, fetched, with an area file and a settings file of
    the given `[output]`."""
    the_area = area("small", TOKYO, 2000)
    data = fetched(root, [the_area], rich_rows(PLACE))
    areas = write_area(root / "areas", "small", f"anchor = {list(TOKYO)}\nsize_m = [2000, 2000]\n")
    settings = settings_file(root / "bake.toml", output=output)
    return {"data": data, "areas": areas, "settings": settings}


def bake_small(setup: dict[str, Any], key: str = "small", *extra: str) -> int:
    return main(
        ["bake", key, "--data-dir", str(setup["data"]), "--areas-dir", str(setup["areas"])]
        + ["--settings", str(setup["settings"]), *extra]
    )


def test_joined_in_the_bake_traced(tmp_path: Path) -> None:
    """Scenario: Joined in the bake."""
    setup = small_setup(tmp_path, join=True, keep_tiles=True)
    assert bake_small(setup, "small", "--trace-memory") == 0
    report = json.loads((setup["data"] / "baked" / "small.report.json").read_text("utf-8"))
    assert report["memory"]["tracemalloc_peak"] > 0
    assert report["tile_set_report"]["memory"]["tracemalloc_peak"] > 0
    assert report["memory"]["arrow_pool_peak"] >= 0


def test_join_traced_on_request(tokyo: dict[str, Any], tmp_path: Path) -> None:
    """Python's allocations are traced in a join only with --trace-memory; the joined file,
    its notice and its id file have the same bytes either way."""
    data = tmp_path / "data"
    shutil.copytree(tokyo["folder"], data / "baked" / "tokyo")
    common = ["--data-dir", str(data), "--settings", str(REPO / "bake.toml"), "--ids"]
    assert main(["join", "tokyo", *common, "--trace-memory"]) == 0
    for name in ("tokyo.city.parquet", "tokyo.NOTICE.txt", "tokyo.ids.tsv"):
        assert (data / "baked" / name).read_bytes() == (tokyo["baked"] / name).read_bytes()
    traced = json.loads((data / "baked" / "tokyo.report.json").read_text(encoding="utf-8"))
    assert traced["memory"]["tracemalloc_peak"] > 0
    assert "tracemalloc_peak" not in tokyo["report"]["memory"]
    for report in (traced, tokyo["report"]):
        memory = report["memory"]
        if memory["process_peak_resident"] is not None:
            assert memory["process_peak_resident"] > 0


def test_joined_file_with_the_tiles_kept(tmp_path: Path) -> None:
    """Scenario: Joined file with the tiles kept."""
    setup = small_setup(tmp_path, join=True, keep_tiles=True)
    assert bake_small(setup) == 0
    baked = setup["data"] / "baked"
    assert (baked / "small.city.parquet").is_file()
    assert len(list((baked / "small" / "tiles").glob("*.city.parquet"))) == 4
    held = read_set_json(baked / "small")
    assert held["city"]["output"] == {"join": True, "keep_tiles": True}
    report = json.loads((baked / "small.report.json").read_text(encoding="utf-8"))
    assert report["tile_set_report"]["set"]["tiles"] == 4


def test_tiles_not_kept(tmp_path: Path) -> None:
    """Scenario: Tiles not kept."""
    setup = small_setup(tmp_path, join=True, keep_tiles=False)
    assert bake_small(setup) == 0
    baked = setup["data"] / "baked"
    assert (baked / "small.city.parquet").is_file()
    assert not (baked / "small").exists()
    report = json.loads((baked / "small.report.json").read_text(encoding="utf-8"))
    accounting = report["tile_set_report"]["layers"]
    assert (
        accounting["buildings"]["written"]
        == read_city(baked / "small.city.parquet").layers["buildings"].feature_count
    )
    for entry in accounting.values():
        assert entry["adds_up"]


def fake_terrain(folder: Path) -> dict[str, str]:
    """Terrain files and a terrain part of `set.json`, as the terrain bake writes them."""
    tiles = folder / "tiles"
    tiles.mkdir(parents=True, exist_ok=True)
    (tiles / "0_0.terrain.parquet").write_bytes(b"terrain tile")
    (folder / "terrain.NOTICE.txt").write_text("terrain notice\n", encoding="utf-8")
    (folder / "terrain.report.json").write_text("{}\n", encoding="utf-8")
    held = {
        "mode": "point",
        "system": GRID.system(),
        "anchor": list(TOKYO),
        "size_m": 1000.0,
        "unit_m": 0.1,
        "terrain": {"provider": "synthetic"},
    }
    write_set(folder, held)
    return file_hashes(folder, ["*terrain*"])


def test_terrain_tiles_stay(tmp_path: Path) -> None:
    """Scenario: Terrain tiles stay."""
    setup = small_setup(tmp_path, join=True, keep_tiles=False)
    folder = setup["data"] / "baked" / "small"
    terrain = fake_terrain(folder)
    assert bake_small(setup) == 0
    assert file_hashes(folder, ["*terrain*"]) == terrain
    held = read_set_json(folder)
    assert held["terrain"] == {"provider": "synthetic"}
    assert "city" not in held
    assert {k: held[k] for k in COMMON_FIELDS} == {
        "mode": "point",
        "system": GRID.system(),
        "anchor": list(TOKYO),
        "size_m": 1000.0,
        "unit_m": 0.1,
    }
    assert sorted(p.name for p in (folder / "tiles").iterdir()) == ["0_0.terrain.parquet"]
    assert not (folder / "NOTICE.txt").exists() and not (folder / "report.json").exists()
    assert (setup["data"] / "baked" / "small.city.parquet").is_file()


GRID_TILES = {"mode": "grid"}
ACROSS = (140.0, 35.685)  # on the meridian between strips 139 and 140


def test_area_across_a_strip_border(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Area across a strip border."""
    settings = shipped_settings(tiles=GRID_TILES)
    the_area = area("across", ACROSS, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(Place(ACROSS)), settings=settings)
    bake_into(data, "across", the_area, data / "baked", settings)
    strips = sorted(p.name for p in (data / "baked" / "grid").iterdir() if p.is_dir())
    assert strips == ["139", "140"]
    before = file_hashes(data / "baked", ["*"])
    path = settings_file(tmp_path / "bake.toml", tiles=GRID_TILES)
    capsys.readouterr()
    assert main(["join", "across", "--data-dir", str(data), "--settings", str(path)]) == 1
    err = capsys.readouterr().err
    assert "area across" in err and "strips 139 and 140" in err
    assert file_hashes(data / "baked", ["*"]) == before  # nothing written
    # a bake that is to join such an area stops before reading
    areas = write_area(
        tmp_path / "areas", "across", f"anchor = {list(ACROSS)}\nsize_m = [2000, 2000]\n"
    )
    joining = settings_file(tmp_path / "joining.toml", tiles=GRID_TILES, output={"join": True})
    code = main(
        ["bake", "across", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(joining)]
    )
    assert code == 1
    assert "strips 139 and 140" in capsys.readouterr().err
    assert file_hashes(data / "baked", ["*"]) == before


def test_join_of_a_grid_area(tmp_path: Path) -> None:
    """An area in one strip is joined from its tiles there."""
    settings = shipped_settings(tiles=GRID_TILES)
    the_area = area("grid-small", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE), settings=settings)
    bake_into(data, "grid-small", the_area, data / "baked", settings)
    path = settings_file(tmp_path / "bake.toml", tiles=GRID_TILES)
    assert main(["join", "grid-small", "--data-dir", str(data), "--settings", str(path)]) == 0
    city = read_city(data / "baked" / "grid-small.city.parquet")
    assert city.header["tile_grid"] == {"mode": "grid", "strip": 139, "size_m": 1000.0}
    strip = data / "baked" / "grid" / "139"
    places = tiles_of(strip)
    n = 1000.0
    i = [t[0] for t in places]
    j = [t[1] for t in places]
    assert city.header["extent_m"] == [min(i) * n, min(j) * n, (max(i) + 1) * n, (max(j) + 1) * n]
    in_tiles = features_in(strip, "buildings")
    assert city.layers["buildings"].feature_count == in_tiles > 0
    report = json.loads((data / "baked" / "grid-small.report.json").read_text("utf-8"))
    assert report["joined_from"]["folder"] == "grid/139"
    assert report["joined_from"]["tiles"] == len(places)


def test_grid_tile_missing(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Grid tile missing: one tile of the area's outline removed from its strip."""
    settings = shipped_settings(tiles=GRID_TILES)
    the_area = area("grid-small", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE), settings=settings)
    bake_into(data, "grid-small", the_area, data / "baked", settings)
    strip = data / "baked" / "grid" / "139"
    i, j = tiles_of(strip)[0]
    tile_file(strip, i, j).unlink()
    before = file_hashes(data / "baked", ["*"])
    path = settings_file(tmp_path / "bake.toml", tiles=GRID_TILES)
    capsys.readouterr()
    assert main(["join", "grid-small", "--data-dir", str(data), "--settings", str(path)]) == 1
    err = capsys.readouterr().err
    assert "area grid-small" in err and f"tile {i}_{j}" in err and "missing" in err
    assert file_hashes(data / "baked", ["*"]) == before  # nothing written
    assert not (data / "baked" / "grid-small.city.parquet").exists()


WEST = (135.3, 34.7)
EAST = (135.6, 34.7)


def test_tiles_not_kept_in_a_strip(tmp_path: Path) -> None:
    """In grid mode a bake with `join` and without `keep_tiles` removes no tile: the grid's
    tiles are shared by every area. The grid's one `set.json` and notice describe all its
    tiles and list no area; a strip folder holds tiles alone."""
    settings = shipped_settings(tiles=GRID_TILES)
    rows = rich_rows(Place(WEST))
    rows["building"] += [
        {"id": "e-b", "geometry": Place(EAST).rect(100, 100, 120, 120), "sources": source()}
    ]
    data = fetched(
        tmp_path, [area("west", WEST, 2000), area("east", EAST, 2000)], rows, settings=settings
    )
    areas = write_area(
        tmp_path / "areas", "west", f"anchor = {list(WEST)}\nsize_m = [2000, 2000]\n"
    )
    write_area(areas, "east", f"anchor = {list(EAST)}\nsize_m = [2000, 2000]\n")
    keep = settings_file(tmp_path / "grid.toml", tiles=GRID_TILES)
    drop = settings_file(tmp_path / "joining.toml", tiles=GRID_TILES, output={"join": True})
    common = ["--data-dir", str(data), "--areas-dir", str(areas)]
    assert main(["bake", "west", *common, "--settings", str(keep)]) == 0
    strip = data / "baked" / "grid" / "135"
    west_tiles = file_hashes(strip, ["*.city.parquet"])
    assert main(["bake", "east", *common, "--settings", str(drop)]) == 0
    assert (data / "baked" / "east.city.parquet").is_file()
    after = file_hashes(strip, ["*.city.parquet"])
    assert {name: after[name] for name in west_tiles} == west_tiles
    assert len(after) > len(west_tiles)  # the east area's tiles stay too
    assert not (strip / "set.json").exists() and not (strip / "NOTICE.txt").exists()
    grid = data / "baked" / "grid"
    held = read_set_json(strip)
    assert sorted(held) == ["city", "mode", "size_m", "unit_m"]
    assert sorted(held["city"]) == ["datasets", "releases"]
    notice = (grid / "NOTICE.txt").read_text(encoding="utf-8")
    assert "Area west" not in notice and "Area east" not in notice
    assert (grid / "east.report.json").exists() and (grid / "west.report.json").exists()


# --------------------------------------------------------------- credits of merged polygons


def two_lakes(place: Place) -> dict[str, list[dict[str, Any]]]:
    """A lake from OpenStreetMap across the border x = 0, and in the eastern tile a second
    lake from Esri's maps overlapping it, whose id is the smaller."""
    rows = rich_rows(place)
    rows["water"] = [
        {
            "id": "w-z",
            "geometry": place.rect(-300, 200, 300, 600),
            "subtype": "lake",
            "class": "lake",
            "sources": source("OpenStreetMap", "w-z"),
        },
        {
            "id": "w-a",
            "geometry": place.rect(100, 300, 500, 700),
            "subtype": "lake",
            "class": "lake",
            "sources": source("Esri Community Maps", "w-a"),
        },
    ]
    rows["segment"] = [road("s-road", place.line((-500, -500), (500, -500)))]
    return rows


@pytest.mark.parametrize("with_ids", [True, False])
def test_first_source_of_a_merged_polygon(tmp_path: Path, with_ids: bool) -> None:
    """A merged polygon credits the datasets of all its pieces and is counted under the
    first source of its piece of smallest Overture id when the tiles' id files name the ids,
    else under that of its first piece in the order of the tiles."""
    the_area = area("lakes", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], two_lakes(PLACE))
    bake_into(data, "lakes", the_area, data / "baked", write_ids=with_ids)
    table, attribution = load_attribution()
    from citybake_cli.join import FIRST_BY_ID, FIRST_BY_TILE, join_area

    path, report = join_area(
        data / "baked", "lakes", "point", table, attribution, log=lambda _: None
    )
    city = read_city(path)
    assert city.layers["water_areas"].feature_count == 1
    assert "Esri" in city.header["attribution"]
    first = {d: e["first_source"].get("water_areas", 0) for d, e in report["sources"].items()}
    named = {d: e["named"].get("water_areas", 0) for d, e in report["sources"].items()}
    assert named["OpenStreetMap"] == named["Esri Community Maps"] == 1
    if with_ids:  # the piece in tile (0, 0) stands for w-a, the smallest id
        assert report["first_source_rule"] == FIRST_BY_ID
        assert first["Esri Community Maps"] == 1 and first["OpenStreetMap"] == 0
    else:  # the first piece in the order of the tiles lies in tile (-1, 0): w-z
        assert report["first_source_rule"] == FIRST_BY_TILE
        assert first["OpenStreetMap"] == 1 and first["Esri Community Maps"] == 0
