"""Lines at tile borders (`citybake.tiles.cut`): the one cut function, line pieces with their
keys, distances and cut codes, spans and heights at a cut, and a round trip through a joiner."""

from __future__ import annotations

from fractions import Fraction

import numpy as np
import pytest

from citybake import CitybakeError
from citybake.tiles.cut import (
    CUT_ADDED,
    CUT_NONE,
    CUT_VERTEX,
    LinePieces,
    cut_lines,
    cut_point,
    cut_points,
    line_key,
    merge_spans,
)
from citybake.tiles.grid import TileGrid
from citybake.tiles.tiling import AreaLayer, cut_area
from tile_fixture import Point, Row, layer_of, rows_of
from tile_join import join_layers

N = 10_000  # 1 km tiles at 0.1 m
UNIT = 0.1
SEGMENTS, WATER_LINES, WALLS = 2, 4, 7
BRIDGE, TUNNEL, ORDER = 1, 2, 3
ROAD_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"


def pieces_of(
    lines: list[list[list[Point]]],
    spans: list[list[tuple[int, int, int, int]]] | None = None,
    zs: list[list[int]] | None = None,
    ids: list[str] | None = None,
    edge: int = N,
) -> list[dict[str, object]]:
    """Cut segments and give every row as a dict: tile, source, parts, cut, key, distance,
    cut codes, spans, heights."""
    layer = layer_of(SEGMENTS, lines, spans=spans, zs=zs)
    cut: LinePieces = cut_lines(layer, ids or [f"id{n}" for n in range(len(lines))], edge, UNIT)
    out: list[dict[str, object]] = []
    for r in range(cut.row_count):
        parts = []
        for p in range(int(cut.part_offsets[r]), int(cut.part_offsets[r + 1])):
            a, b = int(cut.vertex_offsets[p]), int(cut.vertex_offsets[p + 1])
            parts.append(list(zip(cut.x[a:b].tolist(), cut.y[a:b].tolist(), strict=True)))
        spans_out = cut.lists["spans"].of(r).tolist() if "spans" in cut.lists else []
        out.append(
            {
                "tile": (int(cut.tile_i[r]), int(cut.tile_j[r])),
                "source": int(cut.source[r]),
                "parts": parts,
                "cut": bool(cut.cut[r]),
                "key": int(cut.key[r]),
                "dm": int(cut.start_dm[r]),
                "start": int(cut.cut_start[r]),
                "end": int(cut.cut_end[r]),
                "spans": [tuple(spans_out[k : k + 4]) for k in range(0, len(spans_out), 4)],
                "zs": cut.lists["zs"].of(r).tolist() if "zs" in cut.lists else [],
            }
        )
    return out


# ------------------------------------------------------------------ the cut function


def test_halfway_crossing() -> None:
    """Scenario: Halfway crossing."""
    assert cut_point((0, 0), (2, 1), 0, 1) == (1, 1)
    assert cut_point((2, 1), (0, 0), 0, 1) == (1, 1)


def test_negative_halfway_crossing() -> None:
    """Scenario: Negative halfway crossing."""
    assert cut_point((-2, 0), (0, -1), 0, -1) == (-1, -1)
    assert cut_point((0, -1), (-2, 0), 0, -1) == (-1, -1)


def test_vertex_on_the_border() -> None:
    """Scenario: Vertex on the border."""
    assert cut_point((10_000, 37), (12_345, 99), 0, 10_000) == (10_000, 37)
    assert cut_point((12_345, 99), (10_000, 37), 0, 10_000) == (10_000, 37)
    rows = pieces_of([[[(5_000, 100), (10_000, 2_000), (15_000, 300)]]])
    vertices = {p for row in rows for part in row["parts"] for p in part}  # pyright: ignore[reportGeneralTypeIssues]
    assert vertices == {(5_000, 100), (10_000, 2_000), (15_000, 300)}  # no point added


def _reference(p: Point, q: Point, axis: int, border: int) -> Point:
    """The cut point from exact fractions, rounded with halves away from zero."""
    on = (p[axis], q[axis])
    off = (p[1 - axis], q[1 - axis])
    exact = Fraction(off[0]) + Fraction(off[1] - off[0]) * Fraction(border - on[0], on[1] - on[0])
    rounded = int(abs(exact) + Fraction(1, 2)) * (1 if exact >= 0 else -1)
    return (border, rounded) if axis == 0 else (rounded, border)


def test_cutting_every_edge_from_both_ends_gives_the_same_point() -> None:
    """Randomized on fixed seeds: cutting an edge from either end gives one point, the exact
    crossing rounded with halves away from zero."""
    for seed in range(5):
        rng = np.random.default_rng(seed)
        size = 2_000
        scale = int(rng.choice([10, 1_000, 10**6, 9 * 10**7]))
        px, py, qx, qy = (rng.integers(-scale, scale, size) for _ in range(4))
        for axis in (0, 1):
            p_on, q_on = (px, qx) if axis == 0 else (py, qy)
            ok = np.abs(q_on - p_on) >= 2
            lo, hi = np.minimum(p_on, q_on)[ok], np.maximum(p_on, q_on)[ok]
            border = rng.integers(lo, hi + 1)
            a = cut_points(px[ok], py[ok], qx[ok], qy[ok], axis, border)
            b = cut_points(qx[ok], qy[ok], px[ok], py[ok], axis, border)
            assert np.array_equal(a[0], b[0]) and np.array_equal(a[1], b[1])
            for n in range(0, int(ok.sum()), 97):
                p = (int(px[ok][n]), int(py[ok][n]))
                q = (int(qx[ok][n]), int(qy[ok][n]))
                assert (int(a[0][n]), int(a[1][n])) == _reference(p, q, axis, int(border[n]))


def test_coordinates_too_large_are_refused() -> None:
    with pytest.raises(CitybakeError):
        cut_point((0, 0), (1 << 29, 3), 0, 5)


# ----------------------------------------------------------------------- line pieces


def test_same_end_on_both_sides() -> None:
    """Scenario: Same end on both sides."""
    line = [(2_000, 1_000), (7_000, 2_500), (13_000, 6_123), (16_000, 6_500)]
    rows = pieces_of([[line]])
    assert len(rows) == 2
    first, second = (r["parts"][0] for r in rows)  # pyright: ignore[reportIndexIssue]
    assert first[-1] == second[0]
    assert first[-1][0] == N
    assert all(p in line for p in first[:-1]) and all(p in line for p in second[1:])


def test_line_through_a_tile_corner() -> None:
    """Scenario: Line through a tile corner."""
    rows = pieces_of([[[(-3_000, -3_000), (3_000, 3_000)]]])
    assert [r["tile"] for r in rows] == [(-1, -1), (0, 0)]
    assert rows[0]["parts"] == [[(-3_000, -3_000), (0, 0)]]
    assert rows[1]["parts"] == [[(0, 0), (3_000, 3_000)]]


def test_line_along_an_edge() -> None:
    """Scenario: Line along an edge."""
    line = [(5_000, 1_000), (10_000, 1_000), (10_000, 4_000), (5_000, 4_000)]
    rows = pieces_of([[line]])
    assert [r["tile"] for r in rows] == [(0, 0), (1, 0), (0, 0)]
    assert rows[1]["parts"] == [[(10_000, 1_000), (10_000, 4_000)]]  # 300 m along the border
    assert [(r["start"], r["end"]) for r in rows] == [(0, 2), (2, 2), (2, 0)]


def test_switchback() -> None:
    """Scenario: Switchback."""
    path = [(9_000, 0), (11_000, 100), (9_000, 200), (11_000, 300), (9_000, 400), (11_000, 500)]
    rows = pieces_of([[path]])
    assert len(rows) == 6
    assert [r["tile"] for r in rows].count((0, 0)) == 3
    assert [r["tile"] for r in rows].count((1, 0)) == 3
    assert len({r["key"] for r in rows}) == 1


def test_line_inside_one_tile() -> None:
    """Scenario: Line inside one tile."""
    line = [[(100, 100), (900, 900)], [(1_000, 100), (1_500, 9_999)]]
    rows = pieces_of([line])
    assert len(rows) == 1
    assert rows[0]["parts"] == line
    assert rows[0]["cut"] is False and rows[0]["key"] == 0 and rows[0]["dm"] == 0
    assert (rows[0]["start"], rows[0]["end"]) == (CUT_NONE, CUT_NONE)


def test_key_from_the_id() -> None:
    """Scenario: Key from the id."""
    assert line_key(ROAD_ID) == 4_099_652_992_400_148_496
    rows = pieces_of([[[(5_000, 5_000), (25_000, 5_000)]]], ids=[ROAD_ID])
    assert len(rows) == 3
    assert {r["key"] for r in rows} == {4_099_652_992_400_148_496}


def test_distances_in_order() -> None:
    """Scenario: Distances in order."""
    rows = pieces_of([[[(5_000, 5_000), (30_000, 5_000)]]])
    assert [r["dm"] for r in rows] == [0, 5_000, 15_000]


def test_distances_go_on_across_parts() -> None:
    line = [[(1_000, 0), (4_000, 4_000)], [(15_000, 1_000), (25_000, 1_000)]]
    rows = pieces_of([line])
    # 5 000 units of the first part, then 5 000 to the border at x = 20 000
    assert [r["dm"] for r in rows] == [0, 5_000, 10_000]
    assert [(r["start"], r["end"]) for r in rows] == [(0, 0), (0, 1), (1, 0)]


def _cut_with_positions(points: list[Point], along_m: list[float]) -> dict[tuple, int]:
    """A road cut with given positions per stored vertex: per piece, by its tile and first
    point, its distance in decimetres."""
    layer = layer_of(SEGMENTS, [[points]])
    cut = cut_lines(layer, [ROAD_ID], N, UNIT, np.array(along_m, dtype=np.float64))
    out: dict[tuple, int] = {}
    for r in range(cut.row_count):
        a = int(cut.vertex_offsets[int(cut.part_offsets[r])])
        first = (int(cut.x[a]), int(cut.y[a]))
        out[((int(cut.tile_i[r]), int(cut.tile_j[r])), first)] = int(cut.start_dm[r])
    return out


def test_distance_of_a_simplified_line() -> None:
    """Scenario: Distance of a simplified line: the distance comes from the positions along
    the line before simplification, not from the stored vertices."""
    # stored: a straight road; before simplification it wiggled, 420 m up to x = 900 m
    pieces = _cut_with_positions([(5_000, 5_000), (9_000, 5_000), (15_000, 5_000)], [0, 420, 1020])
    assert pieces == {((0, 0), (5_000, 5_000)): 0, ((1, 0), (10_000, 5_000)): 5_200}
    # without positions the stored vertices are the line
    assert [r["dm"] for r in pieces_of([[[(5_000, 5_000), (9_000, 5_000), (15_000, 5_000)]]])] == [
        0,
        5_000,
    ]


def test_far_end_simplified_otherwise() -> None:
    """Scenario: Far end simplified otherwise: a vertex kept or dropped 18 km before a tile
    changes no distance there."""
    full = [(-200_000, 5_000), (-180_000, 9_000), (-150_000, 5_000), (9_000, 5_000)]
    full += [(12_000, 5_000), (15_000, 5_000)]
    coords = np.array(full, dtype=np.float64) * UNIT
    along = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(coords, axis=0).T))])
    kept = _cut_with_positions(full, along.tolist())
    dropped = _cut_with_positions(full[:1] + full[2:], [along[0], *along[2:].tolist()])
    near = {k: v for k, v in kept.items() if k[0][0] >= -14}
    assert near and near == {k: v for k, v in dropped.items() if k[0][0] >= -14}

    # summed along the stored vertices instead, the two would differ by about 66 m
    def stored(points: list[Point]) -> int:
        for r in pieces_of([[points]]):
            if r["tile"] == (1, 0):
                return int(str(r["dm"]))
        raise AssertionError("no piece in tile (1, 0)")

    assert stored(full) - stored(full[:1] + full[2:]) > 600


def test_uncut_line() -> None:
    """Scenario: Uncut line."""
    layer = layer_of(WATER_LINES, [[[(1_000, 1_000), (2_000, 2_000)]]], kinds=[3])
    (tile,) = cut_area(
        TileGrid.point((0.0, 0.0), 1000.0, UNIT), [AreaLayer(layer, ["w"])], [(0, 0)]
    )
    (row,) = rows_of(tile.layers[0])
    assert row.columns["line_key"] is None and row.columns["piece_start_dm"] is None
    assert row.columns["cut_start"] == row.columns["cut_end"] == CUT_NONE


def test_cut_inside_an_edge() -> None:
    """Scenario: Cut inside an edge."""
    rows = pieces_of([[[(5_000, 5_000), (15_000, 5_500)]]])
    assert (rows[0]["end"], rows[1]["start"]) == (CUT_ADDED, CUT_ADDED)
    assert rows[0]["parts"][0][-1] == (10_000, 5_250)  # pyright: ignore[reportIndexIssue]


def test_cut_at_a_vertex_on_the_border() -> None:
    """Scenario: Cut at a vertex on the border."""
    rows = pieces_of([[[(5_000, 5_000), (10_000, 5_100), (15_000, 5_500)]]])
    assert (rows[0]["end"], rows[1]["start"]) == (CUT_VERTEX, CUT_VERTEX)


def test_line_ending_on_a_border() -> None:
    """Scenario: Line ending on a border."""
    rows = pieces_of([[[(5_000, 5_000), (15_000, 5_000), (20_000, 5_000)]]])
    assert rows[-1]["parts"][0][-1] == (20_000, 5_000)  # pyright: ignore[reportIndexIssue]
    assert rows[-1]["end"] == CUT_NONE
    assert rows[-1]["tile"] == (1, 0)


# -------------------------------------------------------------------- spans and heights


def test_bridge_span_starting_exactly_on_an_edge() -> None:
    """Scenario: Bridge span starting exactly on an edge."""
    rows = pieces_of(
        [[[(5_000, 5_000), (10_000, 5_000), (15_000, 5_000)]]], spans=[[(BRIDGE, 0, 1, 2)]]
    )
    west, east = rows
    assert (west["tile"], east["tile"]) == ((0, 0), (1, 0))
    assert east["spans"] == [(BRIDGE, 0, 0, 0), (BRIDGE, 0, 0, 1)]
    assert west["spans"] == [(BRIDGE, 0, 1, 1)]
    assert (west["end"], east["start"]) == (CUT_VERTEX, CUT_VERTEX)


def test_span_across_a_cut_inside_an_edge() -> None:
    """Scenario: Span across a cut inside an edge."""
    rows = pieces_of(
        [[[(2_000, 5_000), (6_000, 5_000), (14_000, 5_000), (18_000, 5_000)]]],
        spans=[[(TUNNEL, 0, 1, 2)]],
    )
    west, east = rows
    assert west["parts"][0][-1] == (10_000, 5_000)  # pyright: ignore[reportIndexIssue]
    assert west["spans"] == [(TUNNEL, 0, 1, 2)]  # ends at the added point
    assert east["spans"] == [(TUNNEL, 0, 0, 1)]  # begins at it
    assert all(a != b for r in rows for _, _, a, b in r["spans"])  # pyright: ignore[reportGeneralTypeIssues]


def test_two_equal_spans_meeting() -> None:
    """Scenario: Two equal spans meeting."""
    line = [(1_000 + 2_000 * k, 5_000) for k in range(10)]
    spans = [(ORDER, 1, 0, 5), (ORDER, 1, 5, 9)]
    rows = pieces_of([[line]], spans=[spans])
    assert [r["spans"] for r in rows] == [[(ORDER, 1, 0, 5)], [(ORDER, 1, 0, 5)]]
    whole = pieces_of([[[(100 * k, 50) for k in range(10)]]], spans=[spans])
    assert whole[0]["spans"] == [(ORDER, 1, 0, 9)]
    assert merge_spans(np.array([[3, 1, 0, 5], [3, 2, 5, 9], [3, 1, 5, 9]])).tolist() == [
        [3, 1, 0, 9],
        [3, 2, 5, 9],
    ]


def test_deck_across_a_border() -> None:
    """Scenario: Deck across a border."""
    rows = pieces_of([[[(7_500, 5_000), (17_500, 5_000)]]], zs=[[50, 70]])
    assert rows[0]["zs"] == [50, 55] and rows[1]["zs"] == [55, 70]


def test_ramp_ending_before_a_border() -> None:
    """Scenario: Ramp ending before a border."""
    line = [(5_000, 5_000), (9_000, 5_000), (12_000, 5_000), (15_000, 5_000)]
    rows = pieces_of([[line]], zs=[[0, 0, 0, 60]])
    assert rows[0]["zs"] == []
    assert rows[1]["zs"] == [0, 0, 60]


# ------------------------------------------------------------------------- round trip


def _random_walk(rng: np.random.Generator, count: int, reach: int) -> list[Point]:
    points = [(int(rng.integers(-reach, reach)), int(rng.integers(-reach, reach)))]
    while len(points) < count:
        step = rng.integers(-reach // 3, reach // 3 + 1, 2)
        # some steps run along an axis, so that lines run along borders and meet corners
        if rng.random() < 0.3:
            step[int(rng.integers(0, 2))] = 0
        nxt = (points[-1][0] + int(step[0]), points[-1][1] + int(step[1]))
        if nxt != points[-1]:
            points.append(nxt)
    return points


def _random_spans(rng: np.random.Generator, count: int) -> list[tuple[int, int, int, int]]:
    spans = []
    for _ in range(int(rng.integers(0, 5))):
        a, b = sorted(int(v) for v in rng.choice(count, 2, replace=False))
        kind = int(rng.integers(1, 7))
        value = int(rng.integers(-2, 3)) if kind == ORDER else 0
        spans.append((kind, value, a, b))
    return spans


def _original(layer_rows: list[Row], number: int) -> tuple[list[list[Point]], list, list[int]]:
    row = layer_rows[number]
    count = sum(len(p) for p in row.parts)
    spans = merge_spans(np.array(row.spans, dtype=np.int64).reshape(-1, 4)).tolist()
    return row.parts, sorted(tuple(s) for s in spans), list(row.zs) or [0] * count


def _round_trip(code: int, layer, ids: list[str], edge_m: float, rng_name: str) -> int:
    """Cut a layer into every tile its pieces reach, join the pieces back and compare each
    feature with its form before cutting. Returns how many features were cut."""
    grid = TileGrid.point((0.0, 0.0), edge_m, UNIT)
    tiles = cut_lines(layer, ids, grid.edge, UNIT)
    wanted = sorted(set(zip(tiles.tile_i.tolist(), tiles.tile_j.tolist(), strict=True)))
    results = cut_area(grid, [AreaLayer(layer, ids)], wanted)
    joined, uncut = join_layers(t.layers[0] for t in results if t.layers)
    originals = rows_of(layer)
    keys = {line_key(i): n for n, i in enumerate(ids)}
    assert len(joined) + len(uncut) == len(originals), rng_name
    for key, line in joined.items():
        parts, spans, zs = _original(originals, keys[key])
        assert line.parts == parts, rng_name
        assert line.spans == spans, rng_name
        assert line.zs == zs, rng_name
        assert line.kind == originals[keys[key]].kind
        for name, value in originals[keys[key]].columns.items():
            assert line.columns[name] == value
    return len(joined)


def test_round_trip_on_random_lines() -> None:
    """Scenario: Round trip on random lines (segments with spans and heights, multi-part water
    lines, closed wall rings; random grids on fixed seeds)."""
    cut = 0
    for seed in range(12):
        rng = np.random.default_rng(1000 + seed)
        edge_m = float(rng.choice([0.5, 1.0, 2.0, 3.7, 10.0, 25.0]))
        reach = 400
        count = 30
        # segments with spans and heights
        lines = [[_random_walk(rng, int(rng.integers(2, 12)), reach)] for _ in range(count)]
        spans = [_random_spans(rng, len(line[0])) for line in lines]
        zs = [
            [] if rng.random() < 0.3 else [int(v) for v in rng.integers(-80, 80, len(line[0]))]
            for line in lines
        ]
        ids = [f"seg-{seed}-{n}" for n in range(count)]
        segments = layer_of(
            SEGMENTS,
            lines,
            kinds=[1] * count,
            columns={
                "class": rng.integers(0, 17, count).astype(np.uint8),
                "subclass": np.zeros(count, dtype=np.uint8),
                "oneway": rng.random(count) < 0.5,
            },
            spans=spans,
            zs=zs,
        )
        cut += _round_trip(SEGMENTS, segments, ids, edge_m, f"segments seed {seed}")
        # water lines of several parts
        water = [
            [
                _random_walk(rng, int(rng.integers(2, 8)), reach)
                for _ in range(int(rng.integers(1, 4)))
            ]
            for _ in range(count)
        ]
        layer = layer_of(WATER_LINES, water, kinds=rng.integers(0, 7, count).tolist())
        ids = [f"water-{seed}-{n}" for n in range(count)]
        cut += _round_trip(WATER_LINES, layer, ids, edge_m, f"water lines seed {seed}")
        # closed wall rings: the first vertex repeated at the end
        rings = []
        for _ in range(count):
            walk = _random_walk(rng, int(rng.integers(3, 9)), reach)
            if walk[-1] == walk[0]:
                walk = walk[:-1]
            rings.append([[*walk, walk[0]]])
        walls = layer_of(
            WALLS,
            rings,
            kinds=[2] * count,
            columns={
                "height_dm": np.full(count, 10, np.uint16),
                "height_source": np.full(count, 3, np.uint8),
            },
        )
        ids = [f"wall-{seed}-{n}" for n in range(count)]
        cut += _round_trip(WALLS, walls, ids, edge_m, f"walls seed {seed}")
    assert cut > 500  # most random lines cross a border
