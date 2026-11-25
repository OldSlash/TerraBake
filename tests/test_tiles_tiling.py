"""An area's features to tiles (`citybake.tiles.tiling`): buildings by the centre of their box,
points by their vertex, strip borders that cut nothing, every tile's layers in the writer's form
with its header, and one synthetic area holding every edge case, cut in point and grid mode and
compared along every border two of its tiles share."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence

import numpy as np
import shapely

from citybake.tiles.cut import CUT_NONE, line_key, merge_spans
from citybake.tiles.grid import TileGrid, grid_tiles, strip_of
from citybake.tiles.tiling import AreaLayer, TileResult, cut_area, tile_header
from citymap import LayerArrays, city_bytes, read_city
from tile_fixture import Point, Row, layer_of, rows_of
from tile_join import join_layers

N = 10_000
UNIT = 0.1
BUILDINGS, SEGMENTS, WATER_AREAS, WATER_LINES = 1, 2, 3, 4
GREEN_AREAS, TREES, WALLS, LAND_USE, ROAD_POINTS = 5, 6, 7, 8, 9
POINT_GRID = TileGrid.point((139.7528, 35.6852), 1000.0, UNIT)
STRIP_GRID = TileGrid.grid(139, 1000.0, UNIT)
PROVENANCE = {
    "release": "2026-11-18.0",
    "license": "ODbL-1.0",
    "attribution": "Overture Maps Foundation (release 2026-11-18.0)",
    "tool": {"name": "citybake", "version": "0.0.0"},
    "settings": {"unit_m": UNIT},
}


def box(x0: int, y0: int, x1: int, y1: int) -> list[Point]:
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def buildings(features: Sequence[Sequence[Sequence[Point]]]) -> LayerArrays:
    n = len(features)
    return layer_of(
        BUILDINGS,
        features,
        kinds=[1] * n,
        columns={
            "height_dm": np.full(n, 90, np.uint16),
            "min_height_dm": np.zeros(n, np.uint16),
            "height_source": np.full(n, 1, np.uint8),
            "has_parts": np.zeros(n, bool),
        },
    )


def points(code: int, coords: Sequence[Point]) -> LayerArrays:
    columns = {"marking": np.full(len(coords), 2, np.uint8)} if code == ROAD_POINTS else {}
    kinds = [1] * len(coords) if code == ROAD_POINTS else [0] * len(coords)
    return layer_of(code, [[[p]] for p in coords], kinds=kinds, columns=columns)


def segments(
    lines: Sequence[Sequence[Point]],
    spans: Sequence[Sequence[tuple[int, int, int, int]]] | None = None,
    zs: Sequence[Sequence[int]] | None = None,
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
        spans=spans if spans is not None else [[] for _ in range(n)],
        zs=zs if zs is not None else [[] for _ in range(n)],
    )


def polygons(
    code: int, shapes: Sequence[Sequence[Sequence[Point]]], kinds: Sequence[int]
) -> LayerArrays:
    roles = [[0] + [1] * (len(rings) - 1) for rings in shapes]
    return layer_of(code, shapes, kinds=kinds, roles=roles)


def area(layers: dict[int, LayerArrays], tolerance_m: float = 0.0) -> list[AreaLayer]:
    return [
        AreaLayer(layer, [f"{code}-{n:04d}" for n in range(layer.feature_count)], tolerance_m)
        for code, layer in sorted(layers.items())
    ]


def rows_in(results: list[TileResult], code: int) -> dict[tuple[int, int], list[Row]]:
    out: dict[tuple[int, int], list[Row]] = {}
    for tile in results:
        for layer in tile.layers:
            if layer.code == code:
                out[(tile.i, tile.j)] = rows_of(layer)
    return out


ALL_TILES = [(i, j) for i in range(-2, 3) for j in range(-2, 3)]


# ---------------------------------------------------------------------- buildings


def test_multipolygon_building_with_parts_in_two_tiles() -> None:
    """Scenario: MultiPolygon building with parts in two tiles."""
    building = [box(7_000, 1_000, 9_000, 3_000), box(12_000, 1_000, 15_000, 3_000)]
    results = cut_area(POINT_GRID, area({BUILDINGS: buildings([building])}), [(0, 0), (1, 0)])
    found = rows_in(results, BUILDINGS)
    assert (0, 0) not in found
    (row,) = found[(1, 0)]
    assert row.parts == building


def test_centre_on_a_west_edge() -> None:
    """Scenario: Centre on a west edge."""
    building = [box(9_000, 5_000, 11_000, 6_000)]  # centre x = 10 000
    results = cut_area(POINT_GRID, area({BUILDINGS: buildings([building])}), [(0, 0), (1, 0)])
    assert list(rows_in(results, BUILDINGS)) == [(1, 0)]


def test_overhang_to_the_east() -> None:
    """Scenario: Overhang to the east."""
    shapes = [[box(8_000, 5_000, 10_120, 6_000)], [box(2_000, 2_000, 10_050, 3_000)]]
    results = cut_area(POINT_GRID, area({BUILDINGS: buildings(shapes)}), [(0, 0), (1, 0)])
    overhang = {(t.i, t.j): t.overhang for t in results}
    assert overhang == {(0, 0): 120, (1, 0): 0}


def test_building_wider_than_the_tile_is_in_block_0() -> None:
    shapes = [[box(-5_000, 1_000, 16_000, 2_000)]]
    (tile,) = cut_area(POINT_GRID, area({BUILDINGS: buildings(shapes)}), [(0, 0)])
    assert tile.layers[0].block.tolist() == [0]
    assert tile.overhang == 6_000


# ------------------------------------------------------------------------- points


def test_crossing_on_an_east_edge() -> None:
    """Scenario: Crossing on an east edge."""
    layer = points(ROAD_POINTS, [(3 * N, 4_000)])
    results = cut_area(POINT_GRID, area({ROAD_POINTS: layer}), [(2, 0), (3, 0)])
    found = rows_in(results, ROAD_POINTS)
    assert list(found) == [(3, 0)]
    assert found[(3, 0)][0].parts == [[(3 * N, 4_000)]]


def test_tree_on_a_corner() -> None:
    """Scenario: Tree on a corner."""
    layer = points(TREES, [(0, 0)])
    tiles = [(-1, -1), (0, -1), (-1, 0), (0, 0)]
    found = rows_in(cut_area(POINT_GRID, area({TREES: layer}), tiles), TREES)
    assert list(found) == [(0, 0)]


def test_every_point_once() -> None:
    """Scenario: Every point once."""
    rng = np.random.default_rng(7)
    coords = [(int(x), int(y)) for x, y in rng.integers(-20_000, 30_000, (400, 2))]
    coords += [(k * N, m * N) for k in range(-2, 3) for m in range(-2, 3)]  # every corner
    layers = {TREES: points(TREES, coords), ROAD_POINTS: points(ROAD_POINTS, coords)}
    results = cut_area(POINT_GRID, area(layers), ALL_TILES)
    for code in (TREES, ROAD_POINTS):
        seen: list[Point] = []
        for tile, rows in rows_in(results, code).items():
            for row in rows:
                (part,) = row.parts
                (point,) = part
                assert (point[0] // N, point[1] // N) == tile
                seen.append(point)
        inside = [p for p in coords if -20_000 <= p[0] < 30_000 and -20_000 <= p[1] < 30_000]
        assert sorted(seen) == sorted(inside)


# ------------------------------------------------------------------- strip borders


def _strip_layers(grid: TileGrid, lon: np.ndarray, lat: np.ndarray, code: int) -> LayerArrays:
    x, y = grid.units(lon, lat)
    feature = [list(zip(x.tolist(), y.tolist(), strict=True))]
    if code == BUILDINGS:
        return buildings([feature])
    return segments(feature)


def test_building_across_a_strip_border() -> None:
    """Scenario: Building across a strip border."""
    outline = shapely.box(139.95, 35.65, 140.05, 35.72)
    lat0 = 35.68
    metre = 1.0 / 90_000.0  # about a metre of longitude at this latitude, in degrees
    lon = 140.0 - 30.0 * metre + np.array([-8, 8, 8, -8]) * metre
    lat = lat0 + np.array([-5, -5, 5, 5]) * metre / 1.23
    found = grid_tiles(outline, 1000.0, UNIT)
    assert [g.strip for g, _ in found] == [139, 140]
    for grid, tiles in found:
        layer = _strip_layers(grid, lon, lat, BUILDINGS)
        rows = rows_in(cut_area(grid, area({BUILDINGS: layer}), tiles), BUILDINGS)
        assert sum(len(r) for r in rows.values()) == 1
        ((tile, (row,)),) = rows.items()
        x, y = grid.units(lon, lat)
        assert row.parts == [list(zip(x.tolist(), y.tolist(), strict=True))]
        assert strip_of(float(np.mean(lon))) == 139


def test_road_across_a_strip_border() -> None:
    """Scenario: Road across a strip border."""
    outline = shapely.box(139.95, 35.65, 140.05, 35.72)
    lon = np.linspace(139.98, 140.02, 41)
    lat = np.linspace(35.67, 35.69, 41)
    for grid, tiles in grid_tiles(outline, 1000.0, UNIT):
        layer = _strip_layers(grid, lon, lat, SEGMENTS)
        meridian_x, _ = grid.units(np.array([140.0]), np.array([35.68]))
        rows = [
            r
            for rs in rows_in(cut_area(grid, area({SEGMENTS: layer}), tiles), SEGMENTS).values()
            for r in rs
        ]
        assert len(rows) > 2
        xs = [p[0] for r in rows for p in r.parts[0]]
        assert min(xs) < int(meridian_x[0]) < max(xs)  # the strip holds the road across
        for row in rows:
            part = row.parts[0]
            for code, point in (
                (row.columns["cut_start"], part[0]),
                (row.columns["cut_end"], part[-1]),
            ):
                if code != CUT_NONE:  # every cut lies on a border line of the strip's tiles
                    assert point[0] % N == 0 or point[1] % N == 0


# -------------------------------------------------------------- tiles for the writer


def _synthetic() -> dict[int, LayerArrays]:
    """One area in units holding every edge case of the tile rules, over tiles -2..2."""
    rng = np.random.default_rng(25)
    scattered = [(int(x), int(y)) for x, y in rng.integers(-20_000, 30_000, (60, 2))]
    lines = [
        [(-3_000, -3_000), (3_000, 3_000)],  # through a tile corner
        [(5_000, 1_000), (10_000, 1_000), (10_000, 4_000), (5_000, 4_000)],  # along an edge
        [(-11_000, 2_000), (-9_000, 2_100), (-11_000, 2_200), (-9_000, 2_300), (-11_000, 2_400)]
        + [(-9_000, 2_500)],  # a switchback
        [(-15_000, -15_000), (-12_000, -13_000)],  # inside one tile
        [(5_000, -5_000), (25_000, -5_000)],  # distances in order, cuts inside edges
        [(-5_000, 15_000), (0, 15_100), (5_000, 15_500)],  # a vertex on the border
        [(-5_000, -15_000), (5_000, -15_000), (10_000, -15_000)],  # ending on a border
        [(15_000, 15_000), (20_000, 15_000), (25_000, 15_000)],  # a bridge from the border
        [(12_000, -12_000), (16_000, -12_000), (24_000, -12_000), (28_000, -12_000)],  # tunnel
        [(-19_000 + 2_000 * k, -8_000) for k in range(10)],  # two equal spans meeting
        [(-2_500, 8_000), (7_500, 8_000)],  # a deck across a border
        [(-15_000, 18_000), (-11_000, 18_000), (-8_000, 18_000), (-5_000, 18_000)],  # a ramp
        [(7_001, 6_999), (13_000, 13_004)],  # passes within a unit of a corner
    ]
    spans: list[list[tuple[int, int, int, int]]] = [[] for _ in lines]
    zs: list[list[int]] = [[] for _ in lines]
    spans[7] = [(1, 0, 1, 2)]
    spans[8] = [(2, 0, 1, 2)]
    spans[9] = [(3, 1, 0, 5), (3, 1, 5, 9)]
    zs[10] = [50, 70]
    zs[11] = [0, 0, 0, 60]
    water_lines = layer_of(
        WATER_LINES,
        [
            [[(-5_000, -5_000), (5_000, -4_000)], [(-18_000, 25_000), (-12_000, 25_000)]],
            [[(1_000, 22_000), (8_000, 28_000)]],
        ],
        kinds=[1, 3],
    )
    walls = layer_of(
        WALLS,
        [
            [
                [
                    (-3_000, 21_000),
                    (3_000, 21_000),
                    (3_000, 27_000),
                    (-3_000, 27_000),
                    (-3_000, 21_000),
                ]
            ]
        ],
        kinds=[2],
        columns={"height_dm": np.array([10], np.uint16), "height_source": np.array([3], np.uint8)},
    )
    u_shape = [(-18_000, -9_000), (-5_000, -9_000), (-5_000, -3_000), (-18_000, -3_000)]
    u_shape += [(-18_000, -5_000), (-8_000, -5_000), (-8_000, -7_000), (-18_000, -7_000)]
    water = polygons(
        WATER_AREAS,
        [
            [[(3_000, -19_000), (14_000, -18_000), (17_000, -11_000), (6_000, -12_000)]],
            [box(-19_000, 1_000, -15_000, 5_000)],  # two lakes meeting
            [box(-15_000, 1_000, -11_000, 5_000)],
            [u_shape],  # leaves a tile and comes back
            [[(16_000, 14_000), (20_000, 15_000), (16_000, 16_000)]],  # touches an edge
            [[(12_000, 22_000), (28_000, 22_010), (28_000, 27_990), (12_000, 28_000)]],
        ],
        [0] * 6,
    )
    park_hole = [(-11_999, 13_000), (-7_997, 14_001), (-8_003, 16_002), (-12_001, 17_003)]
    green = polygons(
        GREEN_AREAS,
        [
            [box(19_000, 19_000, 31_000, 31_000)],  # a forest covering tile (2, 2)
            [box(-16_000, 11_000, -4_000, 19_000), park_hole],  # a hole across an edge
            [box(-4_000, 11_000, 1_000, 19_000)],  # a forest beside the park
        ],
        [3, 1, 3],
    )
    land_use = polygons(
        LAND_USE,
        [[box(-4_000, -4_000, 4_000, 4_000)], [box(4_000, -4_000, 8_000, 4_000)]],
        [1, 2],
    )
    return {
        BUILDINGS: buildings(
            [
                [box(7_000, 1_000, 9_000, 3_000), box(12_000, 1_000, 15_000, 3_000)],
                [box(9_000, 5_000, 11_000, 6_000)],
                [box(8_000, 15_000, 10_120, 16_000)],
                [box(-5_000, -15_000, 16_000, -14_000)],
            ]
        ),
        SEGMENTS: segments(lines, spans, zs),
        WATER_AREAS: water,
        WATER_LINES: water_lines,
        GREEN_AREAS: green,
        TREES: points(TREES, [(0, 0), *scattered]),
        WALLS: walls,
        LAND_USE: land_use,
        ROAD_POINTS: points(ROAD_POINTS, [(2 * N, 4_000), *scattered]),
    }


def _shifted(layers: dict[int, LayerArrays], dx: int, dy: int) -> dict[int, LayerArrays]:
    out = {}
    for code, layer in layers.items():
        out[code] = LayerArrays(
            code=layer.code,
            block=layer.block,
            kind=layer.kind,
            part_offsets=layer.part_offsets,
            vertex_offsets=layer.vertex_offsets,
            x=layer.x + dx,
            y=layer.y + dy,
            roles=layer.roles,
            columns=layer.columns,
            lists=layer.lists,
        )
    return out


def _bytes(grid: TileGrid, results: list[TileResult]) -> dict[tuple[int, int], bytes]:
    return {
        (t.i, t.j): city_bytes(tile_header(grid, t.i, t.j, **PROVENANCE), t.layers) for t in results
    }


def test_same_tile_twice() -> None:
    """Scenario: Same tile twice."""
    first = _bytes(POINT_GRID, cut_area(POINT_GRID, area(_synthetic(), 2.0), ALL_TILES))
    second = _bytes(POINT_GRID, cut_area(POINT_GRID, area(_synthetic(), 2.0), ALL_TILES))
    assert first == second
    assert len(first) == 25


def test_empty_tile() -> None:
    """Scenario: Empty tile."""
    (tile,) = cut_area(POINT_GRID, area(_synthetic()), [(40, 40)])
    assert tile.layers == [] and tile.ids == {} and tile.overhang == 0
    header = tile_header(POINT_GRID, 40, 40, **PROVENANCE)
    city = read_city(city_bytes(header, tile.layers))
    assert city.layers == {}
    assert city.header["tile"]["corner"] == [400_000, 400_000]


def test_same_header_from_two_areas() -> None:
    """Scenario: Same header from two areas."""
    first = shapely.box(139.60, 35.60, 139.70, 35.66)
    second = shapely.box(139.68, 35.65, 139.75, 35.72)
    ((grid_a, tiles_a),) = grid_tiles(first, 1000.0, UNIT)
    ((grid_b, tiles_b),) = grid_tiles(second, 1000.0, UNIT)
    common = sorted(set(tiles_a) & set(tiles_b))
    assert common
    for i, j in common:
        header_a = tile_header(grid_a, i, j, **PROVENANCE)
        header_b = tile_header(grid_b, i, j, **PROVENANCE)
        assert header_a == header_b
        assert "area" not in header_a
        assert city_bytes(header_a, []) == city_bytes(header_b, [])


def test_tile_header_fields() -> None:
    header = tile_header(STRIP_GRID, -2, 3, **PROVENANCE)
    assert header["block_m"] == 1000.0 and header["blocks_x"] == 1
    assert header["block_min"] == [-2, 3]
    assert header["extent_m"] == [-2000.0, 3000.0, -1000.0, 4000.0]
    assert header["tile"] == {
        "mode": "grid",
        "strip": 139,
        "size_m": 1000.0,
        "i": -2,
        "j": 3,
        "corner": [-20_000, 30_000],
    }
    assert header["system"]["longitude_of_origin"] == 139.5
    west, south, east, north = header["box"]
    # 1 to 2 km west of the central meridian, 3 to 4 km north of the equator
    assert 139.48 < west < east < 139.5 and 0.02 < south < north < 0.04


def test_a_tile_written_and_read_back() -> None:
    results = cut_area(POINT_GRID, area(_synthetic()), ALL_TILES)
    written = 0
    for tile in results:
        city = read_city(
            city_bytes(tile_header(POINT_GRID, tile.i, tile.j, **PROVENANCE), tile.layers)
        )
        for layer in tile.layers:
            read = city.layers[next(n for n, v in city.layers.items() if v.code == layer.code)]
            if "line_key" not in layer.columns:
                continue
            assert read.columns["line_key"].dtype == np.uint64
            for name in ("line_key", "piece_start_dm", "cut_start", "cut_end"):
                assert read.columns[name].tolist() == layer.columns[name].tolist()
            for name in ("line_key", "piece_start_dm"):
                assert read.nulls[name].tolist() == layer.nulls[name].tolist()
            written += 1
    assert written > 10


def test_features_in_morton_order_from_the_corner() -> None:
    from citybake.blocks import morton

    results = cut_area(POINT_GRID, area(_synthetic()), ALL_TILES)
    for tile in results:
        x0, y0 = POINT_GRID.corner(tile.i, tile.j)
        for layer in tile.layers:
            starts = layer.vertex_offsets[layer.part_offsets[:-1]]
            cx = (np.minimum.reduceat(layer.x, starts) + np.maximum.reduceat(layer.x, starts)) // 2
            cy = (np.minimum.reduceat(layer.y, starts) + np.maximum.reduceat(layer.y, starts)) // 2
            codes = morton(np.maximum(cx - x0, 0), np.maximum(cy - y0, 0))
            assert np.all(np.diff(codes.astype(np.float64)) >= 0)
            assert set(layer.block.tolist()) == {0}


# ------------------------------------------------------------- every edge case at once


def _line_seams(results: list[TileResult], grid: TileGrid, code: int) -> int:
    """Every cut end of a piece meets one cut start of the same key at the same point, with
    the same code, in another tile that shares that point. Returns the matches."""
    ends: dict[tuple[int, Point, int], list[tuple[int, int]]] = defaultdict(list)
    starts: dict[tuple[int, Point, int], list[tuple[int, int]]] = defaultdict(list)
    for tile, rows in rows_in(results, code).items():
        west, south, east, north = grid.square(*tile)
        for row in rows:
            key = row.columns["line_key"]
            if key is None:
                continue
            (part,) = row.parts
            for code_at, point, bucket in (
                (row.columns["cut_start"], part[0], starts),
                (row.columns["cut_end"], part[-1], ends),
            ):
                if code_at is None or code_at == CUT_NONE:
                    continue
                assert point[0] in (west, east) or point[1] in (south, north)
                bucket[(key, point, code_at)].append(tile)
    assert sorted(ends) == sorted(starts)
    for found, tiles in ends.items():
        # a line may pass one border point more than once (a loop into the next tile)
        assert len(tiles) == len(starts[found])
        if len(tiles) == 1:
            assert tiles != starts[found]
        for tile in tiles + starts[found]:
            west, south, east, north = grid.square(*tile)
            point = found[1]
            assert west <= point[0] <= east and south <= point[1] <= north
    return sum(len(tiles) for tiles in ends.values())


def _coverage(rows: list[Row], axis: int, line: int) -> dict[int, list[tuple[int, int]]]:
    """Per kind, the intervals of a border line that polygon edges lying on it cover."""
    found: dict[int, list[tuple[int, int]]] = defaultdict(list)
    for row in rows:
        for part in row.parts:
            for a, b in zip(part, part[1:] + part[:1], strict=True):
                if a[axis] == b[axis] == line:
                    lo, hi = sorted((a[1 - axis], b[1 - axis]))
                    found[row.kind].append((lo, hi))
    merged: dict[int, list[tuple[int, int]]] = {}
    for kind, intervals in found.items():
        out: list[list[int]] = []
        for lo, hi in sorted(intervals):
            if out and lo <= out[-1][1]:
                out[-1][1] = max(out[-1][1], hi)
            else:
                out.append([lo, hi])
        merged[kind] = [(lo, hi) for lo, hi in out]
    return merged


def _polygon_seams(results: list[TileResult], grid: TileGrid, code: int) -> int:
    """Along every border two tiles share, the polygons of each kind cover the same intervals
    from both sides. Returns the borders with polygons on them."""
    rows = rows_in(results, code)
    tiles = {(t.i, t.j) for t in results}
    compared = 0
    for i, j in tiles:
        for di, dj, axis in ((1, 0, 0), (0, 1, 1)):
            other = (i + di, j + dj)
            if other not in tiles:
                continue
            _, _, east, north = grid.square(i, j)
            line = east if axis == 0 else north
            mine = _coverage(rows.get((i, j), []), axis, line)
            theirs = _coverage(rows.get(other, []), axis, line)
            assert mine == theirs, ((i, j), other, mine, theirs)
            compared += int(bool(mine))
    return compared


def _check_every_edge_case(
    grid: TileGrid, layers: dict[int, LayerArrays], tiles: list[tuple[int, int]]
) -> None:
    results = cut_area(grid, area(layers, 5.0), tiles)
    assert _line_seams(results, grid, SEGMENTS) == 19
    assert _line_seams(results, grid, WATER_LINES) == 1
    assert _line_seams(results, grid, WALLS) == 2
    assert _polygon_seams(results, grid, WATER_AREAS) == 3
    assert _polygon_seams(results, grid, GREEN_AREAS) == 6
    assert _polygon_seams(results, grid, LAND_USE) == 4
    # the pieces carry what joining needs
    for code in (SEGMENTS, WATER_LINES, WALLS):
        joined, _ = join_layers(
            t.layers[k] for t in results for k in range(len(t.layers)) if t.layers[k].code == code
        )
        originals = rows_of(layers[code])
        ids = {line_key(f"{code}-{n:04d}"): n for n in range(len(originals))}
        for key, line in joined.items():
            original = originals[ids[key]]
            assert line.parts == original.parts
            assert line.spans == sorted(
                tuple(s)
                for s in merge_spans(
                    np.array(original.spans, dtype=np.int64).reshape(-1, 4)
                ).tolist()
            )
    # every tile written and read back
    for tile in results:
        city_bytes(tile_header(grid, tile.i, tile.j, **PROVENANCE), tile.layers)


def test_every_edge_case_at_once() -> None:
    """Scenario: Every edge case at once (point mode and grid mode)."""
    layers = _synthetic()
    _check_every_edge_case(POINT_GRID, layers, ALL_TILES)
    dx, dy = 30 * N, 3_950 * N  # into strip 139 at about 35.7 degrees north
    shifted_tiles = [(i + 30, j + 3_950) for i, j in ALL_TILES]
    _check_every_edge_case(STRIP_GRID, _shifted(layers, dx, dy), shifted_tiles)
