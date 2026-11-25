"""Areas at tile borders (`citybake.tiles.clip`): rings clipped in integers with the one cut
function, repaired, merged per kind and simplified on the unit grid with the border kept."""

from __future__ import annotations

import numpy as np
import shapely

from citybake.tiles.clip import AreaPolygons, border_runs, clip_ring, clip_tile, merge_pieces
from citybake.tiles.grid import TileGrid
from citybake.tiles.tiling import AreaLayer, TileResult, cut_area
from tile_fixture import Point, Row, layer_of, rows_of

N = 10_000
UNIT = 0.1
WATER_AREAS, GREEN_AREAS, LAND_USE = 3, 5, 8
PARK, FOREST = 1, 3
GRID = TileGrid.point((139.7528, 35.6852), 1000.0, UNIT)


def tiles_of(
    code: int,
    polygons: list[list[list[Point]]],
    tiles: list[tuple[int, int]],
    kinds: list[int] | None = None,
    tolerance_m: float = 0.0,
) -> dict[tuple[int, int], list[Row]]:
    """The rows of one polygon layer in each tile; each polygon is its outer ring followed by
    its holes."""
    roles = [[0] + [1] * (len(p) - 1) for p in polygons]
    layer = layer_of(code, polygons, kinds=kinds, roles=roles)
    ids = [f"p{n}" for n in range(len(polygons))]
    results: list[TileResult] = cut_area(GRID, [AreaLayer(layer, ids, tolerance_m)], tiles)
    return {(t.i, t.j): rows_of(t.layers[0]) if t.layers else [] for t in results}


def area(row: Row) -> float:
    shell, *holes = row.parts
    return float(shapely.area(shapely.Polygon(shell, holes)))


def border_points(rows: list[Row], x: int) -> set[Point]:
    return {p for row in rows for part in row.parts for p in part if p[0] == x}


def border_edges(rows: list[Row], x: int) -> list[tuple[Point, Point]]:
    """Edges with both ends on the border line x."""
    found = []
    for row in rows:
        for part in row.parts:
            for a, b in zip(part, part[1:] + part[:1], strict=True):
                if a[0] == b[0] == x:
                    found.append((a, b))
    return found


def test_clip_ring_inside_is_unchanged() -> None:
    x, y = np.array([1, 5, 5, 1]), np.array([1, 1, 5, 5])
    cx, cy = clip_ring(x, y, (0, 0, 10, 10))
    assert cx.tolist() == x.tolist() and cy.tolist() == y.tolist()
    cx, _ = clip_ring(x + 20, y, (0, 0, 10, 10))
    assert len(cx) == 0


def test_crossings_come_from_the_rings_own_edges() -> None:
    """An edge crossing two border lines of a tile is cut at the second from its own ends,
    not from the end the first cut moved: the same point the next tile computes."""
    # the edge (-17, -4)-(23, 9) crosses x = -10 at y = -1.725 (rounded -2) and x = 0 at
    # y = 1.525 (rounded 2); from the shortened edge (-10, -2)-(23, 9) it would be 1.33, so 1
    ring = (np.array([-17, 23, 23, -17]), np.array([-4, 9, 30, 30]))
    west = clip_ring(*ring, (-10, -10, 0, 40))
    east = clip_ring(*ring, (0, -10, 10, 40))
    on_west = {p for p in zip(*(a.tolist() for a in west), strict=True) if p[0] == 0}
    on_east = {p for p in zip(*(a.tolist() for a in east), strict=True) if p[0] == 0}
    assert on_west == on_east == {(0, 2), (0, 30)}
    assert (-10, -2) in set(zip(*(a.tolist() for a in west), strict=True))


def test_polygon_covering_a_whole_tile() -> None:
    """Scenario: Polygon covering a whole tile."""
    forest = [[(-5_000, -5_000), (25_000, -5_000), (25_000, 25_000), (-5_000, 25_000)]]
    found = tiles_of(GREEN_AREAS, [forest], [(0, 0)], kinds=[FOREST])
    (row,) = found[(0, 0)]
    assert row.kind == FOREST
    assert sorted(row.parts[0]) == [(0, 0), (0, N), (N, 0), (N, N)]
    assert len(row.parts) == 1


def test_ring_touching_an_edge_at_one_vertex() -> None:
    """Scenario: Ring touching an edge at one vertex."""
    pond = [[(6_000, 4_000), (10_000, 5_000), (6_000, 6_000)]]
    found = tiles_of(WATER_AREAS, [pond], [(0, 0), (1, 0)])
    (row,) = found[(0, 0)]
    assert (10_000, 5_000) in row.parts[0]
    assert found[(1, 0)] == []


def test_hole_across_an_edge() -> None:
    """Scenario: Hole across an edge."""
    shell = [(4_000, 1_000), (16_000, 1_000), (16_000, 9_000), (4_000, 9_000)]
    hole = [(8_001, 3_000), (12_003, 4_001), (11_997, 6_002), (7_999, 7_003)]
    found = tiles_of(GREEN_AREAS, [[shell, hole]], [(0, 0), (1, 0)], kinds=[PARK])
    (west,) = found[(0, 0)]
    (east,) = found[(1, 0)]
    # each tile holds the park with a notch open to the border, not a hole
    assert len(west.parts) == 1 and len(east.parts) == 1
    on_west, on_east = border_points([west], N), border_points([east], N)
    assert on_west == on_east
    assert len(on_west) == 4  # the outline's two crossings and the notch's two border points
    shell_shape = shapely.Polygon(shell, [hole])
    assert abs(area(west) + area(east) - shell_shape.area) < 20


def test_polygon_leaving_and_coming_back() -> None:
    """Scenario: Polygon leaving and coming back."""
    lake = [(2_000, 2_000), (15_000, 2_000), (15_000, 8_000), (2_000, 8_000), (2_000, 6_000)]
    lake += [(12_000, 6_000), (12_000, 4_000), (2_000, 4_000)]
    found = tiles_of(WATER_AREAS, [[lake]], [(0, 0), (1, 0)])
    west = found[(0, 0)]
    assert len(west) == 2
    for row in west:
        shape = shapely.Polygon(row.parts[0])
        assert shape.is_valid and shape.area > 0
    # no edge runs along the border and back: the border edges do not overlap
    edges = border_edges(west, N)
    spans = sorted(tuple(sorted((a[1], b[1]))) for a, b in edges)
    assert all(s[1] <= t[0] for s, t in zip(spans, spans[1:], strict=False))
    (east,) = found[(1, 0)]
    assert border_points(west, N) == border_points([east], N)


def test_two_lakes_meeting() -> None:
    """Scenario: Two lakes meeting."""
    first = [(1_000, 1_000), (5_000, 1_000), (5_000, 5_000), (1_000, 5_000)]
    second = [(5_000, 1_000), (9_000, 1_000), (9_000, 5_000), (5_000, 5_000)]
    found = tiles_of(WATER_AREAS, [[first], [second]], [(0, 0)])
    (row,) = found[(0, 0)]
    assert area(row) == 8_000 * 4_000


def test_kinds_are_merged_apart() -> None:
    first = [(1_000, 1_000), (5_000, 1_000), (5_000, 5_000), (1_000, 5_000)]
    second = [(5_000, 1_000), (9_000, 1_000), (9_000, 5_000), (5_000, 5_000)]
    found = tiles_of(LAND_USE, [[first], [second], [second]], [(0, 0)], kinds=[1, 2, 2])
    assert sorted(r.kind for r in found[(0, 0)]) == [1, 2]


def test_border_points_kept() -> None:
    """Scenario: Border points kept."""
    # a lake whose shore is almost straight where the border crosses it: a tolerance of 50 m
    # would take the crossing points out
    lake = [(2_000, 2_000), (18_000, 2_010), (18_000, 7_990), (2_000, 8_000)]
    found = tiles_of(WATER_AREAS, [[lake]], [(0, 0), (1, 0)], tolerance_m=50.0)
    (west,) = found[(0, 0)]
    (east,) = found[(1, 0)]
    crossing = border_points([west], N)
    assert crossing == border_points([east], N)
    assert {y for _, y in crossing} == {2_005, 7_995}


def test_lake_cut_by_a_border() -> None:
    """Scenario: Lake cut by a border."""
    lake = [(3_000, 1_000), (14_000, 2_000), (17_000, 9_000), (6_000, 8_000)]
    found = tiles_of(WATER_AREAS, [[lake]], [(0, 0), (1, 0)])
    for tile in ((0, 0), (1, 0)):
        (row,) = found[tile]
        edges = border_edges([row], N)
        assert len(edges) == 1
        (a, b) = edges[0]
        assert a[0] == b[0] == N


def test_tile_with_a_piece_of_no_area_holds_nothing() -> None:
    sliver = [(9_000, 1_000), (10_000, 1_000), (10_000, 5_000)]
    found = tiles_of(WATER_AREAS, [[sliver]], [(1, 0)])
    assert found[(1, 0)] == []


# ------------------------------------------------------------- seams the steps must keep


def test_a_union_that_moves_the_border_keeps_the_pieces() -> None:
    """GEOS's union at grid 1 snaps the point where these two pieces cross, half a unit from
    the border, onto it, and the merged polygon would cover two units less of the border than
    the pieces: the pieces stay unmerged, and the border is covered as they cover it."""
    square = (-200, -300, -100, -200)
    first = shapely.Polygon([(-132, -200), (-155, -207), (-165, -200)])
    second = shapely.Polygon([(-134, -200), (-133, -202), (-200, -205), (-200, -200)])
    pieces = np.array([first, second], dtype=object)
    assert border_runs(pieces, square)[3] == ((-200, -132),)
    merged = shapely.union_all(pieces, grid_size=1.0)
    assert border_runs(np.array([merged], dtype=object), square)[3] == ((-200, -134),)
    assert merge_pieces(pieces, square) is None
    layer = AreaPolygons(
        kind=np.array([2, 2]),
        part_offsets=np.array([0, 1, 2]),
        vertex_offsets=np.array([0, 3, 7]),
        x=np.array([-132, -155, -165, -134, -133, -200, -200]),
        y=np.array([-200, -207, -200, -200, -202, -205, -200]),
        roles=np.zeros(2, dtype=np.uint8),
        ids=["a", "b"],
    )
    clipped = clip_tile(layer, square, 0.0, by_kind=True)
    assert clipped.unmerged == 1 and clipped.feature_count == 2
    rings = [
        shapely.Polygon(np.column_stack([clipped.x[a:b], clipped.y[a:b]]))
        for a, b in zip(clipped.vertex_offsets[:-1], clipped.vertex_offsets[1:], strict=True)
    ]
    assert border_runs(np.array(rings, dtype=object), square)[3] == ((-200, -132),)


def test_simplification_never_lays_an_outline_along_the_border() -> None:
    """A dip of two units between two border points would be simplified away at 0.5 m, leaving
    an edge along the border on one side of the seam only: its deepest vertex stays."""
    ring = [(0, 0), (N, 0), (N, N), (6_000, N), (5_000, N - 2), (4_000, N), (0, N)]
    found = tiles_of(GREEN_AREAS, [[ring]], [(0, 0)], kinds=[PARK], tolerance_m=0.5)
    (row,) = found[(0, 0)]
    assert (5_000, N - 2) in row.parts[0]
    north = sorted(
        tuple(sorted((a[0], b[0])))
        for a, b in zip(row.parts[0], row.parts[0][1:] + row.parts[0][:1], strict=True)
        if a[1] == b[1] == N
    )
    assert north == [(0, 4_000), (6_000, N)]


def _random_shapes(rng: np.random.Generator, edge: int) -> list[list[list[Point]]]:
    """Star-shaped polygons, some with a hole, none with an edge lying on a border line (such
    an edge is taken for the border, as the rules accept)."""

    def on_line(ring: list[Point]) -> bool:
        return any(
            (a[0] == b[0] and a[0] % edge == 0) or (a[1] == b[1] and a[1] % edge == 0)
            for a, b in zip(ring, ring[1:] + ring[:1], strict=True)
        )

    shapes: list[list[list[Point]]] = []
    while len(shapes) < 15:
        cx, cy = (int(v) for v in rng.integers(-300, 300, 2))
        count = int(rng.integers(3, 12))
        angles = np.sort(rng.random(count)) * 2 * np.pi
        radii = rng.integers(20, 200, count)
        shell = [
            (int(cx + r * np.cos(a)), int(cy + r * np.sin(a)))
            for a, r in zip(angles.tolist(), radii.tolist(), strict=True)
        ]
        polygon = shapely.Polygon(shell)
        if not polygon.is_valid or polygon.area == 0 or on_line(shell):
            continue
        rings = [shell]
        hole = polygon.buffer(-15)
        if rng.random() < 0.4 and hole.geom_type == "Polygon" and not hole.is_empty:
            inner = [
                (int(round(x)), int(round(y)))
                for x, y in shapely.get_coordinates(hole.simplify(3))[:-1].tolist()
            ]
            if shapely.Polygon(shell, [inner]).is_valid and not on_line(inner):
                rings.append(inner)
        shapes.append(rings)
    return shapes


def _coverage(rows: list[Row], axis: int, line: int) -> dict[int, list[tuple[int, int]]]:
    """Per kind, the merged stretches of a border line that polygon edges lying on it cover."""
    found: dict[int, list[tuple[int, int]]] = {}
    for row in rows:
        for part in row.parts:
            for a, b in zip(part, part[1:] + part[:1], strict=True):
                if a[axis] == b[axis] == line:
                    lo, hi = sorted((a[1 - axis], b[1 - axis]))
                    found.setdefault(row.kind, []).append((lo, hi))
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


def _differences(
    mine: list[tuple[int, int]], theirs: list[tuple[int, int]], lo: int, hi: int
) -> list[tuple[float, float]]:
    """The stretches of the border segment [lo, hi] covered on one side only, found at steps
    of half a unit."""

    def covers(intervals: list[tuple[int, int]], v: float) -> bool:
        return any(a <= v <= b for a, b in intervals)

    runs: list[tuple[float, float]] = []
    for k in range(2 * (hi - lo) + 1):
        v = lo + 0.5 * k
        if covers(mine, v) == covers(theirs, v):
            continue
        if runs and runs[-1][1] == v - 0.5:
            runs[-1] = (runs[-1][0], v)
        else:
            runs.append((v, v))
    return runs


def test_polygon_seams_on_random_polygons() -> None:
    """Randomized on fixed seeds: along every border two tiles share, the polygons of each kind
    cover the same stretches from both sides, except where rounding to whole units leaves a
    piece of no area on one side: a crossing rounded onto a tile corner (the difference reaches
    the corner), or an outline or hole crossing the border by less than half a unit (a
    difference of one unit at most)."""
    compared = corner = small = 0
    for seed in range(8):
        rng = np.random.default_rng(2_500 + seed)
        edge_m = float(rng.choice([2.0, 2.5, 5.0, 10.0]))
        grid = TileGrid.point((0.0, 0.0), edge_m, UNIT)
        n = grid.edge
        shapes = _random_shapes(rng, n)
        roles = [[0] + [1] * (len(s) - 1) for s in shapes]
        kinds = rng.integers(0, 3, len(shapes)).tolist()
        layer = layer_of(LAND_USE, shapes, kinds=kinds, roles=roles)
        tiles = [
            (i, j)
            for i in range(int(layer.x.min()) // n, int(layer.x.max()) // n + 1)
            for j in range(int(layer.y.min()) // n, int(layer.y.max()) // n + 1)
        ]
        tolerance_m = float(rng.choice([0.0, 0.5, 2.0]))
        ids = [f"p{k}" for k in range(len(shapes))]
        results = cut_area(grid, [AreaLayer(layer, ids, tolerance_m)], tiles)
        rows = {(t.i, t.j): rows_of(t.layers[0]) if t.layers else [] for t in results}
        for i, j in tiles:
            for di, dj, axis in ((1, 0, 0), (0, 1, 1)):
                other = (i + di, j + dj)
                if other not in rows:
                    continue
                line = (i + 1) * n if axis == 0 else (j + 1) * n
                lo = (j if axis == 0 else i) * n
                mine = _coverage(rows[(i, j)], axis, line)
                theirs = _coverage(rows[other], axis, line)
                compared += 1
                for kind in set(mine) | set(theirs):
                    for a, b in _differences(mine.get(kind, []), theirs.get(kind, []), lo, lo + n):
                        if a <= lo + 0.5 or b >= lo + n - 0.5:
                            corner += 1
                        else:
                            assert b - a <= 1.0, (seed, (i, j), other, kind, mine, theirs)
                            small += 1
    assert compared > 7_000
    assert corner + small < compared // 100
