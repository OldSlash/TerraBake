"""Ground anchors of road and rail lines and the anchors beyond cut ends off the ground: the
anchor rule on the fixture both the bake's and the viewer's tests read, the anchors the seams
give the pieces of a set of tiles, the height of a point the cut adds at the ground,
`cut_anchors` and `anchorless_rows` in the writer, the reader and the dump, and the golden
tile with anchors and its damaged variants."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citybake.tiles.cut import heights_at
from citybake.tiles.grid import TileGrid
from citybake.tiles.seams import (
    Piece,
    TileId,
    ground_anchors,
    header_changes,
    pieces_of,
    resolve,
    tile_fields,
    tunnel_edges,
)
from citybake.tiles.tiling import AreaLayer, TileResult, cut_area, tile_header
from citymap import CityFileError, CitymapError, city_bytes, dump, read_city
from citymap.schema import ANCHORLESS_ROWS, CUT_ANCHORS
from golden_cities import (
    ANCHOR_VARIANTS,
    ANCHORS,
    DAMAGED,
    GOLDEN,
    anchor_variant_bytes,
    rewrite_city,
    tile_anchors_bytes,
    tile_anchors_city,
)
from tile_fixture import Point, layer_of

REPO = Path(__file__).resolve().parents[1]
LINES = json.loads((REPO / "testdata" / "anchors" / "lines.json").read_text(encoding="utf-8"))
UNIT = 0.1
GRID = TileGrid.point((139.7528, 35.6852), 1000.0, UNIT)  # tiles of 10 000 units
BRIDGE, TUNNEL = 1, 2
PROVENANCE = {
    "release": "2026-11-18.0",
    "license": "ODbL-1.0",
    "attribution": "Overture Maps Foundation (release 2026-11-18.0)",
    "tool": {"name": "citybake", "version": "0.0.0"},
    "settings": {"unit_m": UNIT},
}


# ------------------------------------------------------------------------ the anchor rule


@pytest.mark.parametrize("line", LINES["lines"], ids=[line["name"] for line in LINES["lines"]])
def test_ground_anchors_of_the_fixture(line: dict[str, Any]) -> None:
    """Scenarios: Bridge between two roads on the ground; Line ending inside a tunnel; a part
    without any anchor (the fixture's lines; the viewer's test reads the same file)."""
    z = np.array(line["z"], dtype=np.int64)
    spans = np.array([v for span in line["spans"] for v in span], dtype=np.int64)
    tunnel = tunnel_edges(spans, len(z))
    assert ground_anchors(z, tunnel).tolist() == line["anchors"]


def test_fixture_holds_the_scenarios() -> None:
    names = [line["name"] for line in LINES["lines"]]
    for name in (
        "Bridge between two roads on the ground",
        "Line ending inside a tunnel",
        "Part without any anchor",
        "Tunnel all the way",
    ):
        assert name in names
    bridge = LINES["lines"][names.index("Bridge between two roads on the ground")]
    on_the_deck = [v for v, h in enumerate(bridge["z"]) if h != 0]
    assert on_the_deck and not set(on_the_deck) & set(bridge["anchors"])
    tunnel = LINES["lines"][names.index("Line ending inside a tunnel")]
    assert 4 in tunnel["anchors"] and 9 not in tunnel["anchors"]


# -------------------------------------------------------------------------- at the cut


def segments(
    lines: list[list[Point]], zs: list[list[int]], spans: list[list[tuple[int, int, int, int]]]
) -> list[AreaLayer]:
    n = len(lines)
    layer = layer_of(
        2,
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
    return [AreaLayer(layer, [f"line-{k}" for k in range(n)])]


class Baked:
    """The tiles of an area holding the given segments, by tile, and their seams over all of
    them: per tile its `cut_anchors` and `anchorless_rows`."""

    def __init__(self, tiles: list[TileResult]) -> None:
        self.tiles = {(t.i, t.j): t for t in tiles}
        self.pieces: dict[tuple[int, int], list[Piece]] = {}
        for t in tiles:
            layer = next((a for a in t.layers if a.code == 2), None)
            self.pieces[(t.i, t.j)] = [] if layer is None else pieces_of(layer, tile(t), UNIT)
        self.result = resolve([p for found in self.pieces.values() for p in found])

    def anchors(self, i: int, j: int) -> list[int]:
        return tile_fields(self.pieces[(i, j)], self.result, (None, i, j))[0]

    def rows(self, i: int, j: int) -> list[int]:
        return tile_fields(self.pieces[(i, j)], self.result, (None, i, j))[1]

    def written(self, i: int, j: int) -> bytes:
        """The tile's bytes as the bake writes them: its header with the seams' fields."""
        t = self.tiles[(i, j)]
        header = tile_header(GRID, t.i, t.j, **PROVENANCE)
        for name, value in header_changes(self.anchors(i, j), self.rows(i, j)).items():
            if value is not None:
                header[name] = value
        return city_bytes(header, t.layers)


def tile(t: TileResult) -> tuple[None, int, int]:
    return (None, t.i, t.j)


def baked(
    lines: list[list[Point]],
    zs: list[list[int]],
    spans: list[list[tuple[int, int, int, int]]] | None = None,
    tiles: list[tuple[int, int]] | None = None,
) -> Baked:
    """The tiles of an area holding the given segments and their seams."""
    wanted = tiles or [(i, j) for i in range(-1, 4) for j in range(-1, 2)]
    spans = spans or [[] for _ in lines]
    return Baked(cut_area(GRID, segments(lines, zs, spans), wanted))


def test_deck_crossing_a_border() -> None:
    """Scenario: Deck crossing a border."""
    # the deck's edge from (7 000, 2 061) at 8 m to the landing (13 000, 7 939) on the ground
    # crosses x = 10 000 at its middle (10 000, 5 000), √(3 000² + 2 939²) = 4 199.73 units
    # from the landing
    line = [(3_000, 2_061), (7_000, 2_061), (13_000, 7_939), (15_000, 7_939)]
    tiles = baked([line], [[0, 80, 0, 0]])
    assert tiles.anchors(0, 0) == [41997, 3000, 2939]
    # the east piece's start looks back past the deck's top to the ground at (3 000, 2 061)
    assert tiles.anchors(1, 0) == [81997, -7000, -2939]
    for i, j in tiles.tiles:
        read_city(tiles.written(i, j))  # the reader takes what the bake writes


def test_line_running_into_a_tunnel_to_its_end() -> None:
    """Scenario: Line running into a tunnel to its end."""
    line = [(5_000, 5_000), (8_000, 5_000), (12_000, 5_000), (16_000, 5_000)]
    tiles = baked([line], [[0, 0, -100, -150]], [[(TUNNEL, 0, 1, 3)]])
    assert tiles.anchors(0, 0) == [-1, 0, 0]
    assert tiles.anchors(1, 0) == [20000, -2000, 0]  # back to the tunnel's mouth
    assert tiles.rows(1, 0) == []  # the line has an anchor: no row listed


def test_two_pieces_off_the_ground() -> None:
    """Scenario: Two pieces off the ground."""
    bridge = [(2_000, 1_000), (8_000, 1_000), (22_000, 1_000), (28_000, 1_000)]
    ramp = [(16_000, -4_000), (16_000, 4_000)]
    tiles = baked([bridge, ramp], [[0, 65, 65, 0], [0, 40]], [[(BRIDGE, 0, 0, 3)], []])
    assert tiles.anchors(1, 0) == [80000, -8000, 0, 80000, 8000, 0, 40000, 0, -4000]
    segments_layer = read_city(tiles.written(1, 0)).layers["segments"]
    assert segments_layer.columns["cut_start"].tolist() == [1, 1]
    assert segments_layer.lists["zs"].of(1).tolist() == [20, 40]  # the ramp, cut at 2 m


def test_deck_across_three_tiles() -> None:
    """Scenario: Deck across three tiles."""
    line = [(5_000, 5_000), (8_000, 5_000), (22_000, 5_000), (25_000, 5_000)]
    tiles = baked([line], [[0, 60, 60, 0]])
    assert tiles.anchors(0, 0) == [150000, 15000, 0]  # the landing in (2, 0)
    assert tiles.anchors(1, 0) == [50000, -5000, 0, 50000, 5000, 0]
    assert tiles.anchors(2, 0) == [150000, -15000, 0]  # the landing in (0, 0)


def test_ramp_leaving_the_area() -> None:
    """Scenario: Ramp leaving the area (the tiles beyond not baked)."""
    line = [(5_000, 5_000), (9_000, 5_000), (21_000, 5_000), (22_000, 5_000)]
    tiles = baked([line], [[0, 50, 50, 0]], tiles=[(0, 0)])
    assert list(tiles.tiles) == [(0, 0)]
    assert tiles.anchors(0, 0) == [-1, 0, 0]


def test_cut_ends_on_the_ground_only() -> None:
    """Scenario: Cut ends on the ground only (no field, no byte of it)."""
    line = [(5_000, 5_000), (7_000, 5_000), (13_000, 5_000), (15_000, 5_000), (16_000, 5_000)]
    tiles = baked([line], [[0, 0, 0, 30, 0]])
    for i, j in tiles.tiles:
        assert tiles.anchors(i, j) == [] and tiles.rows(i, j) == []
        data = tiles.written(i, j)
        assert CUT_ANCHORS not in read_city(data).header
        assert b"cut_anchors" not in data and b"anchorless_rows" not in data


def test_a_line_end_off_the_ground_outside_a_tunnel_is_an_anchor() -> None:
    # a ramp ending on its own at 5 m: its last vertex, outside a tunnel, is an anchor, and
    # the line's own end is no cut, so the east piece holds only its start's anchor
    line = [(5_000, 5_000), (15_000, 5_000)]
    tiles = baked([line], [[0, 50]])
    assert tiles.anchors(0, 0) == [50000, 5000, 0]
    assert tiles.anchors(1, 0) == [50000, -5000, 0]


def test_tunnel_all_the_way() -> None:
    """Scenarios: Tunnel all the way; Tunnel piece with its own end; Middle piece of a
    tunnel."""
    line = [(5_000, 5_000), (12_000, 5_000), (18_000, 5_000), (25_000, 5_000)]
    tiles = baked([line], [[-80, -80, -80, -80]], [[(TUNNEL, 0, 0, 3)]])
    # no anchor anywhere: the line's first vertex (5 000) and its last (25 000) are its anchors
    assert tiles.anchors(0, 0) == [150000, 15000, 0]  # its end looks ahead to (25 000, 5 000)
    assert tiles.rows(0, 0) == [0]
    assert tiles.anchors(1, 0) == [50000, -5000, 0, 50000, 5000, 0]
    assert tiles.rows(1, 0) == []  # cut at both ends: its cut ends hold the line's ends
    assert tiles.anchors(2, 0) == [150000, -15000, 0]
    assert tiles.rows(2, 0) == [0]
    for i, j in tiles.tiles:
        read_city(tiles.written(i, j))


def test_deck_across_a_chunk_border() -> None:
    """Scenario: Deck across a chunk border: the pieces of one chunk give the anchors of the
    lines through its own tiles, all of them give the same anchors whatever the chunks."""
    line = [(5_000, 5_000), (8_000, 5_000), (42_000, 5_000), (45_000, 5_000)]
    tiles = baked([line], [[0, 60, 60, 0]], tiles=[(i, 0) for i in range(5)])
    west = [p for i in (0, 1) for p in tiles.pieces[(i, 0)]]
    alone = resolve(west)
    assert tile_fields(tiles.pieces[(1, 0)], alone, (None, 1, 0))[0] == [50000, -5000, 0, -1, 0, 0]
    assert tiles.anchors(1, 0) == [50000, -5000, 0, 250000, 25000, 0]
    # every split of the tiles into two groups, each resolved with only lines touching it,
    # gives the anchors of the whole
    every = [p for found in tiles.pieces.values() for p in found]
    for cut in range(1, 5):
        mine: set[TileId] = {(None, i, 0) for i in range(cut)}
        part = resolve(every, mine)
        for i in range(cut):
            whole = tile_fields(tiles.pieces[(i, 0)], tiles.result, (None, i, 0))
            assert tile_fields(tiles.pieces[(i, 0)], part, (None, i, 0)) == whole


# ------------------------------------------------------------------ the height at a cut


def test_line_leaving_the_ground_at_a_border() -> None:
    """Scenarios: Deck across a border (55 dm); Line leaving the ground at a border (an
    interpolated height of 0.24 dm takes 1 dm)."""
    assert (
        heights_at(np.array([0]), np.array([4]), np.array([50]), np.array([70]), np.array([1]))[0]
        == 55
    )
    # 0.2 % of the way from 0 to 120 dm: 0.24 dm, which rounds to 0
    p, q, border = np.array([0]), np.array([1000]), np.array([2])
    assert heights_at(p, q, np.array([0]), np.array([120]), border)[0] == 1
    assert heights_at(q, p, np.array([120]), np.array([0]), border)[0] == 1  # either way
    assert heights_at(p, q, np.array([0]), np.array([-120]), border)[0] == -1
    # an edge on the ground keeps 0; an edge crossing the ground exactly at the border takes
    # the nearer end's sign, 1 when both are as near
    assert heights_at(p, q, np.array([0]), np.array([0]), border)[0] == 0
    assert (
        heights_at(np.array([0]), np.array([10]), np.array([-30]), np.array([20]), np.array([6]))[0]
        == 1
    )
    assert (
        heights_at(np.array([0]), np.array([10]), np.array([30]), np.array([-30]), np.array([5]))[0]
        == 1
    )
    assert (
        heights_at(np.array([0]), np.array([10]), np.array([30]), np.array([-30]), np.array([4]))[0]
        == 6
    )
    # in the bake: the cut point takes 1, so both pieces' cut ends need an anchor
    line = [(5_000, 5_000), (9_990, 5_000), (19_990, 5_000), (25_000, 5_000)]
    tiles = baked([line], [[0, 0, 120, 0]])
    west = read_city(tiles.written(0, 0)).layers["segments"]
    assert west.lists["zs"].of(0).tolist()[-1] == 1
    # the west piece's end looks ahead to the line's end on the ground, 1.5 km on; the east
    # piece's start looks back to the vertex at (9 990, 5 000), 1 m back
    assert tiles.anchors(0, 0) == [150000, 15000, 0]
    assert tiles.anchors(1, 0) == [100, -10, 0, 50000, 5000, 0]


# ------------------------------------------------------------------ the format and readers


def golden() -> Any:
    return read_city(GOLDEN / "tile_anchors.city.parquet")


def test_golden_tile_with_anchors_reads_as_written() -> None:
    """Scenario: Golden tile with anchors reads as written (the Python reader; both readers
    in test_conformance)."""
    expected = (GOLDEN / "tile_anchors.dump").read_bytes().decode("utf-8")
    assert dump(golden()) == expected
    assert tile_anchors_bytes() == (GOLDEN / "tile_anchors.city.parquet").read_bytes()


def test_golden_tile_holds_what_the_spec_asks() -> None:
    city = golden()
    header, _ = tile_anchors_city()
    assert city.header[CUT_ANCHORS] == header[CUT_ANCHORS]
    layer = city.layers["segments"]
    starts = layer.columns["cut_start"].tolist()
    ends = layer.columns["cut_end"].tolist()
    assert starts[0] == ends[0] == 1  # a deck cut off the ground at both ends
    assert ends[1] == 2 and layer.lists["zs"].of(1).tolist()[-1] != 0  # code 2 off the ground
    assert header[CUT_ANCHORS][9:12] == [-1, 0, 0]  # a cut end with no anchor beyond
    # the deck's end anchor lies in the tile east of it, cell (2, 1) of 5 m
    end_x, end_y = int(layer.x[2]) + 30, int(layer.y[2]) + 40
    assert (end_x // 50, end_y // 50) == (2, 1) and end_x > 100
    # a listed row of a line without a ground anchor: its own start and its cut end
    assert header[ANCHORLESS_ROWS] == [4]
    assert (starts[4], ends[4]) == (0, 1)
    assert header[CUT_ANCHORS][12:] == [400, 40, 0]


ROW_VARIANTS = {"rows-out-of-order", "row-past-the-layer", "row-cut-at-both-ends"}


@pytest.mark.parametrize("variant", ANCHOR_VARIANTS)
def test_cut_anchor_variants_rejected(variant: str) -> None:
    """Scenarios: Cut anchor variants rejected (the Python reader); One cut end too few;
    Field without a cut end; Listed row cut at both ends; Rows out of order."""
    stored = (DAMAGED / f"tile_anchors-{variant}.city.parquet").read_bytes()
    assert stored == anchor_variant_bytes(variant)
    field = "anchorless_rows" if variant in ROW_VARIANTS else "cut_anchors"
    with pytest.raises(CityFileError, match=field):
        read_city(stored)


@pytest.mark.parametrize(
    ("name", "values", "message"),
    [
        (CUT_ANCHORS, "30", "not a list of integers"),
        (CUT_ANCHORS, [], "not a list of integers"),
        (CUT_ANCHORS, [30.5, -30, 0], "not a list of integers"),
        (CUT_ANCHORS, ANCHORS[:-1], "three integers per cut end"),
        (CUT_ANCHORS, ANCHORS[:12], "holds 4 cut ends, the segment layer 5"),
        (CUT_ANCHORS, [*ANCHORS, 1, 1, 1], "holds 6 cut ends"),
        (CUT_ANCHORS, [-2, *ANCHORS[1:]], "below -1"),
        (CUT_ANCHORS, [*ANCHORS[:9], -1, 0, 7, *ANCHORS[12:]], "-1 \\(no anchor beyond\\)"),
        (ANCHORLESS_ROWS, "4", "not a list of integers"),
        (ANCHORLESS_ROWS, [], "not a list of integers"),
        (ANCHORLESS_ROWS, [-1], "below 0"),
        (ANCHORLESS_ROWS, [4, 4], "ascending order without repeats"),
        (ANCHORLESS_ROWS, [4, 2], "ascending order without repeats"),
        (ANCHORLESS_ROWS, [5], "names row 5, and the segment layer holds 5"),
        (ANCHORLESS_ROWS, [0], "row 0, which is cut at both ends"),
    ],
)
def test_every_refusal_of_the_reader(name: str, values: Any, message: str) -> None:
    data = (GOLDEN / "tile_anchors.city.parquet").read_bytes()

    def change(header: dict[str, Any]) -> None:
        header[name] = values

    with pytest.raises(CityFileError, match=message):
        read_city(rewrite_city(data, header_change=change))


def test_the_writer_refuses_what_the_reader_refuses() -> None:
    header, layers = tile_anchors_city()
    for name, values, message in (
        (CUT_ANCHORS, [30, -30, 0], "holds 1 cut ends, the segment layer 5"),
        (CUT_ANCHORS, [-2, *ANCHORS[1:]], "below -1"),
        (CUT_ANCHORS, "x", "not a list of integers"),
        (ANCHORLESS_ROWS, [4, 2], "ascending order"),
        (ANCHORLESS_ROWS, [7], "names row 7"),
        (ANCHORLESS_ROWS, [0], "cut at both ends"),
    ):
        with pytest.raises(CitymapError, match=message):
            city_bytes({**header, name: values}, layers)
    header, layers = tile_anchors_city()
    layers[0].lists["zs"].values[:] = 0  # every cut end on the ground
    with pytest.raises(CitymapError, match="without a cut end off the ground"):
        city_bytes(header, layers)


def test_a_header_written_again_gives_the_bytes_of_the_whole_file() -> None:
    header, layers = tile_anchors_city()
    data = city_bytes(header, layers)
    others = {CUT_ANCHORS: [*ANCHORS[:12], 900, 40, 0], ANCHORLESS_ROWS: None}
    fresh = {k: v for k, v in {**header, **others}.items() if v is not None}
    from citymap.writer import rewrite_header

    rewritten = rewrite_header(data, others)
    assert rewritten == city_bytes(fresh, layers)
    assert (
        rewritten[: len(data) - 8 - int.from_bytes(data[-8:-4], "little")]
        == data[: len(data) - 8 - int.from_bytes(data[-8:-4], "little")]
    )
    assert rewrite_header(data, {CUT_ANCHORS: ANCHORS}) == data  # no change, the same bytes


def test_a_file_without_the_field_reads_as_before() -> None:
    # the golden point tile holds a rail deck cut off the ground at both ends and no field:
    # a file baked before the field existed, read as it was
    city = read_city(GOLDEN / "tile_point.city.parquet")
    assert CUT_ANCHORS not in city.header
    rail = city.layers["segments"]
    assert rail.lists["zs"].of(3).tolist() == [70, 70, 70]


def test_anchors_in_the_dump() -> None:
    """Scenario: Anchors in the dump."""
    line = [(3_000, 2_061), (7_000, 2_061), (13_000, 7_939), (15_000, 7_939)]
    tiles = baked([line], [[0, 80, 0, 0]])
    lines = dump(read_city(tiles.written(0, 0))).splitlines()
    assert [line for line in lines if line.startswith("header cut_anchors")] == [
        "header cut_anchors.0 41997",
        "header cut_anchors.1 3000",
        "header cut_anchors.2 2939",
    ]
    golden_lines = dump(golden()).splitlines()
    assert "header anchorless_rows.0 4" in golden_lines


def test_a_layer_read_alone_skips_the_count() -> None:
    # the count needs the segment layer's cut codes and heights; a read of other layers or
    # columns takes the header's shape only
    data = anchor_variant_bytes("anchors-too-few")
    city = read_city(data, layers=["buildings"])
    assert city.layers == {}
