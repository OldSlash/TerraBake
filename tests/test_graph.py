"""The road graph (`citybake.graph`): node keys and numbers, the check of nodes on tile
borders, the nodes of a synthetic set of four tiles baked with the graph on (pieces, numbers,
the border, chunks, the report's figures), and the refusal of two nodes in one place."""

from __future__ import annotations

import json
import math
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citybake.errors import CitybakeError
from citybake.graph import (
    finish_graph_figures,
    node_keys,
    number_nodes,
    signed,
)
from citybake.tiles.cut import line_key
from citybake_cli.bake import load_attribution
from citybake_cli.join import join_area
from citymap import ListValues, read_city
from set_files import is_strip, read_set_json, stored_folders, tile_files
from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    road,
    shipped_settings,
)
from tile_fixture import rows_of

PLACE = Place()
GRAPH = shipped_settings(segments={"graph": True})
UNIT = 10  # units per metre at 0.1 m


# --------------------------------------------------------------------------- the module


def test_numbers_by_first_appearance() -> None:
    """Scenario: First appearance."""
    keys = ListValues(np.array([0, 2, 4]), np.array([70, -5, -5, 12]))
    numbers = number_nodes(keys)
    assert numbers.values.tolist() == [0, 1, 1, 2]
    assert numbers.offsets.tolist() == [0, 2, 4]


def test_connectors_on_one_vertex_take_the_smallest_key() -> None:
    lines = [
        [("a", 0, 0.0), ("b", 4, 0.0)],
        [("c", 0, 0.0), ("b", 0, 0.0)],  # b and c on one vertex: one node
        [("c", 3, 0.0), ("d", 3, 0.0)],  # and d with them, through c
    ]
    found = node_keys(lines, line_key)
    joined = {found.of_id[c] for c in "bcd"}
    assert len(joined) == 1
    assert joined == {min(signed(line_key(c)) for c in "bcd")}
    assert found.of_id["a"] == signed(line_key("a"))
    assert found.joined == 2
    assert sorted(found.ids[next(iter(joined))]) == ["b", "c", "d"]


def test_two_ids_with_one_key_are_refused() -> None:
    with pytest.raises(CitybakeError, match="same 64-bit key"):
        node_keys([[("a", 0, 0.0), ("b", 1, 0.0)]], lambda _: 7)


def test_border_points_counted_once() -> None:
    finished = {
        "nodes_in_tiles": 10,
        "node_references": 14,
        "edges": 9,
        "border_points": [{"x": 0, "y": 5}, {"x": 0, "y": 5}, {"x": 0, "y": 9}],
    }
    out = finish_graph_figures(finished)
    assert out["nodes"] == 9 and out["nodes_on_grid_lines"] == 2
    assert "border_points" not in out


# ------------------------------------------------------------------------- a small set


def graph_rows(place: Place) -> dict[str, list[dict[str, Any]]]:
    """Roads of a 2 x 2 km area at Tokyo's anchor, four tiles of 1 km, the grid lines x = 0
    and y = 0: a junction on the border x = 0 (one road west of it, two east), a road with a
    vertex and a connector on that border, a road crossing y = 0 inside an edge with a
    connector in its middle, and a one-way road."""
    p = place
    return {
        "segment": [
            road("west", p.line((-600, 500), (0, 500)), links=[("w", 0.0), ("j", 1.0)]),
            road("east", p.line((0, 500), (600, 500)), links=[("j", 0.0), ("e", 1.0)]),
            road("north-east", p.line((0, 500), (300, 800)), links=[("j", 0.0), ("ne", 1.0)]),
            road(
                "across",
                p.line((-500, -500), (0, -500), (500, -500)),
                links=[("m0", 0.0), ("mb", 0.5), ("m1", 1.0)],
            ),
            road(
                "north",
                p.line((300, -600), (300, -300), (300, 200), (300, 600)),
                links=[("n0", 0.0), ("nm", 300 / 1200), ("n1", 1.0)],
            ),
            road(
                "one-way",
                p.line((-800, -200), (-200, -200)),
                links=[("o0", 0.0), ("o1", 1.0)],
                access_restrictions=[{"access_type": "denied", "when": {"heading": "backward"}}],
            ),
        ]
    }


@pytest.fixture(scope="module")
def small_set(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    root = tmp_path_factory.mktemp("graph")
    the_area = area("g", TOKYO, 2000)
    data = fetched(root, [the_area], graph_rows(PLACE))
    folder, _ = bake_into(data, "g", the_area, root / "on", GRAPH, write_ids=True)
    chunked = shipped_settings(segments={"graph": True}, tiles={"chunk": 1})
    one_by_one, _ = bake_into(data, "g", the_area, root / "chunk1", chunked, write_ids=True)
    off, _ = bake_into(data, "g", the_area, root / "off", write_ids=True)
    table, attribution = load_attribution()
    joined, _ = join_area(root / "on", "g", "point", table, attribution, log=lambda _: None)
    off_joined, _ = join_area(root / "off", "g", "point", table, attribution, log=lambda _: None)
    return {
        "on": folder,
        "chunk1": one_by_one,
        "off": off,
        "joined": joined,
        "off_joined": off_joined,
        "data": data,
        "area": the_area,
        "root": root,
    }


def segment_rows(folder: Path, i: int, j: int) -> list[Any]:
    city = read_city(folder / "tiles" / f"{i}_{j}.city.parquet")
    layer = city.layers.get("segments")
    return [] if layer is None else rows_of(layer)


def ids_of(folder: Path, i: int, j: int) -> list[str]:
    lines = (folder / "tiles" / f"{i}_{j}.ids.tsv").read_text(encoding="utf-8").splitlines()[1:]
    return [line.split("\t")[2] for line in lines if line.startswith("segments\t")]


def by_id(folder: Path, i: int, j: int) -> dict[str, Any]:
    return dict(zip(ids_of(folder, i, j), segment_rows(folder, i, j), strict=True))


def node_points(row: Any) -> list[tuple[int, int, int, int]]:
    """(x, y, z, number) of each node of a row."""
    xs = [x for part in row.parts for x, _ in part]
    ys = [y for part in row.parts for _, y in part]
    zs = row.zs or [0] * len(xs)
    vertices = row.nodes["node_vertex"]
    numbers = row.nodes["node"]
    return [(xs[v], ys[v], zs[v], n) for v, n in zip(vertices, numbers, strict=True)]


def test_columns_and_header(small_set: dict[str, Any]) -> None:
    """Scenario: On."""
    for path in sorted((small_set["on"] / "tiles").glob("*.city.parquet")):
        city = read_city(path)
        assert city.header["settings"]["segments"]["graph"] is True
        layer = city.layers["segments"]
        assert "node_vertex" in layer.lists and "node" in layer.lists
        numbers = layer.lists["node"].values.tolist()
        first = list(dict.fromkeys(numbers))
        assert first == list(range(len(first)))


def test_off_has_no_graph(small_set: dict[str, Any]) -> None:
    for path in sorted((small_set["off"] / "tiles").glob("*.city.parquet")):
        city = read_city(path)
        assert "graph" not in city.header["settings"]["segments"]
        layer = city.layers["segments"]
        assert "node_vertex" not in layer.lists and "node" not in layer.lists
    report = json.loads((small_set["off"] / "report.json").read_text(encoding="utf-8"))
    assert "graph" not in json.dumps(report["layers"]["segments"])


def test_junction_on_a_border(small_set: dict[str, Any]) -> None:
    """Scenario: Junction on a border."""
    west = by_id(small_set["on"], -1, 0)["west"]
    east_tile = by_id(small_set["on"], 0, 0)
    (wx, wy, wz, _) = node_points(west)[-1]
    assert (wx, wy, wz) == (0, 500 * UNIT, 0)
    east = node_points(east_tile["east"])[0]
    north_east = node_points(east_tile["north-east"])[0]
    assert east[:3] == north_east[:3] == (wx, wy, wz)
    assert east[3] == north_east[3]  # one number in the east tile


def test_node_on_a_border_vertex(small_set: dict[str, Any]) -> None:
    """Scenario: Node on a border vertex."""
    west_piece = by_id(small_set["on"], -1, -1)["across"]
    east_piece = by_id(small_set["on"], 0, -1)["across"]
    assert west_piece.columns["cut_end"] == 2 and east_piece.columns["cut_start"] == 2
    last = len(west_piece.parts[0]) - 1
    assert west_piece.nodes["node_vertex"][-1] == last
    assert east_piece.nodes["node_vertex"][0] == 0
    assert node_points(west_piece)[-1][:3] == node_points(east_piece)[0][:3] == (0, -500 * UNIT, 0)


def test_border_inside_an_edge(small_set: dict[str, Any]) -> None:
    """Scenario: Border inside an edge."""
    south = by_id(small_set["on"], 0, -1)["north"]
    north = by_id(small_set["on"], 0, 0)["north"]
    assert south.columns["cut_end"] == 1 and north.columns["cut_start"] == 1
    assert [p[1] for p in node_points(south)] == [-600 * UNIT, -300 * UNIT]
    assert [p[1] for p in node_points(north)] == [600 * UNIT]
    assert north.nodes["node_vertex"][0] != 0  # no node on the added point


def test_same_tiles_whatever_the_chunks(small_set: dict[str, Any]) -> None:
    on = hashes(small_set["on"] / "tiles", "*.city.parquet")
    chunk1 = hashes(small_set["chunk1"] / "tiles", "*.city.parquet")
    assert on == chunk1 and len(on) == 4


@pytest.mark.parametrize("bake", ["on", "chunk1"])
def test_figures(small_set: dict[str, Any], bake: str) -> None:
    """Scenario: Nodes on a border counted once (one chunk, and a chunk per tile)."""
    report = json.loads((small_set[bake] / "report.json").read_text(encoding="utf-8"))
    segments = report["figures"]["segments"]
    tiles = segments["in_tiles"]["graph"]
    # w j e ne m0 mb m1 n0 nm n1 o0 o1: twelve nodes, j and mb on the border x = 0, each
    # held by two tiles
    assert tiles["nodes"] == 12
    assert tiles["nodes_on_grid_lines"] == 2
    assert tiles["nodes_in_tiles"] == 14
    assert tiles["node_references"] == 15  # mb in both pieces of "across"
    # edges: west, east, north-east, across (2), north (2), one-way
    assert tiles["edges"] == 8
    whole = segments["graph"]
    assert whole["node_references_in_segments"] == 14
    assert whole["connectors_off_their_vertex"] == 0
    # nm and mb lie on straight stretches, but at vertices of edges crossing the lattice of
    # `reach_m` (x = 0 is one of its lines), which simplification keeps anyway
    assert whole["vertices_added_for_nodes"] == 0


def test_two_nodes_in_one_place_on_a_border(tmp_path: Path) -> None:
    """Scenario: Two nodes in one place on a border."""
    rows = graph_rows(PLACE)
    rows["segment"] += [
        road("p", PLACE.line((-300, 700), (0, 700)), links=[("p0", 0.0), ("p1", 1.0)]),
        road("q", PLACE.line((0, 700), (300, 700)), links=[("q0", 0.0), ("q1", 1.0)]),
    ]
    the_area = area("g", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rows)
    with pytest.raises(CitybakeError, match=r"same point of a tile border.*p1.*q0|q0.*p1"):
        bake_into(data, "g", the_area, tmp_path / "baked", GRAPH)
    assert not (tmp_path / "baked" / "g" / "set.json").exists()


# ------------------------------------------------------------- the graph a reader builds

Point = tuple[int, int, int]  # a vertex: x, y and height
Spot = tuple[int, int]  # x and y (the rows meeting at a node may differ in height)
# a node as the spots of its references: nearly always one; a connector the data puts on
# slightly different points of two segments has two
Signature = tuple[Spot, ...]


@dataclass
class Graph:
    """A graph as a reader builds it: every node by its signature, and every edge by its two
    ends' signatures and direction (undirected ends sorted), with its lengths in units and the
    cuts each crossed."""

    nodes: Counter[Signature] = field(default_factory=Counter)
    edges: dict[tuple[Signature, Signature, bool], list[tuple[float, int]]] = field(
        default_factory=dict
    )

    def edge(self, a: Signature, b: Signature, one_way: bool, length: float, cuts: int) -> None:
        key = (a, b, True) if one_way else (min(a, b), max(a, b), False)
        self.edges.setdefault(key, []).append((length, cuts))


class Builder:
    """Nodes by any identity, with the places of their references, and edges between them;
    `graph` turns the identities into signatures."""

    def __init__(self) -> None:
        self.places: dict[Any, set[Spot]] = {}
        self.raw: list[tuple[Any, Any, bool, float, int]] = []

    def ref(self, identity: Any, place: Spot) -> None:
        self.places.setdefault(identity, set()).add(place)

    def edge(self, a: Any, b: Any, one_way: bool, length: float, cuts: int) -> None:
        self.raw.append((a, b, one_way, length, cuts))

    def graph(self) -> Graph:
        signature = {i: tuple(sorted(p)) for i, p in self.places.items()}
        out = Graph(nodes=Counter(signature.values()))
        for a, b, one_way, length, cuts in self.raw:
            out.edge(signature[a], signature[b], one_way, length, cuts)
        return out


@dataclass
class Row:
    xs: list[int]
    ys: list[int]
    zs: list[int]
    part_starts: list[int]  # first vertex of each part
    node_vertex: list[int]
    node: list[int]
    one_way: bool
    key: int | None
    start: int
    cut_start: int
    cut_end: int

    def point(self, v: int) -> Point:
        return (self.xs[v], self.ys[v], self.zs[v] if self.zs else 0)

    def length(self, a: int, b: int) -> float:
        return sum(
            math.hypot(self.xs[k + 1] - self.xs[k], self.ys[k + 1] - self.ys[k])
            for k in range(a, b)
        )

    def part_of(self, v: int) -> int:
        return max(n for n, s in enumerate(self.part_starts) if s <= v)


def segment_file_rows(path: Path) -> list[Row]:
    layer = read_city(path).layers.get("segments")
    if layer is None:
        return []
    out: list[Row] = []
    for f in range(layer.feature_count):
        p0, p1 = int(layer.part_offsets[f]), int(layer.part_offsets[f + 1])
        a, b = int(layer.vertex_offsets[p0]), int(layer.vertex_offsets[p1])
        key = None if layer.nulls["line_key"][f] else int(layer.columns["line_key"][f])
        out.append(
            Row(
                xs=layer.x[a:b].tolist(),
                ys=layer.y[a:b].tolist(),
                zs=layer.lists["zs"].of(f).tolist(),
                part_starts=[int(layer.vertex_offsets[p]) - a for p in range(p0, p1)],
                node_vertex=layer.lists["node_vertex"].of(f).tolist(),
                node=layer.lists["node"].of(f).tolist(),
                one_way=bool(layer.columns["oneway"][f]),
                key=key,
                start=0 if key is None else int(layer.columns["piece_start_dm"][f]),
                cut_start=int(layer.columns["cut_start"][f]),
                cut_end=int(layer.columns["cut_end"][f]),
            )
        )
    return out


def file_graph(path: Path) -> Graph:
    """The graph of one file: nodes by number, edges between consecutive nodes of a part."""
    built = Builder()
    for row in segment_file_rows(path):
        for v, n in zip(row.node_vertex, row.node, strict=True):
            built.ref(n, row.point(v)[:2])
        for (va, na), (vb, nb) in zip(
            zip(row.node_vertex, row.node, strict=True),
            zip(row.node_vertex[1:], row.node[1:], strict=True),
            strict=False,
        ):
            if row.part_of(va) == row.part_of(vb):
                built.edge(na, nb, row.one_way, row.length(va, vb), 0)
    return built.graph()


def set_graph(folder: Path) -> Graph:
    """The graph of a tile set as a reader of the tiles builds it, without the join: a node on
    a tile grid line known by its position, any other by its tile and number; edges inside a
    piece, and edges across cuts stitched along the pieces of one key in order of distance."""
    data = read_set_json(folder)
    edge = round(float(data["size_m"]) / float(data["unit_m"]))
    built = Builder()
    keyed: dict[int, list[tuple[Row, list[tuple[Any, ...]]]]] = {}
    for t, path in enumerate(tile_files(folder)):
        for row in segment_file_rows(path):
            ids: list[tuple[Any, ...]] = []
            for v, n in zip(row.node_vertex, row.node, strict=True):
                x, y, _ = row.point(v)
                identity = ("p", x, y) if x % edge == 0 or y % edge == 0 else ("t", t, n)
                built.ref(identity, (x, y))
                ids.append(identity)
            for k in range(len(ids) - 1):
                a, b = row.node_vertex[k], row.node_vertex[k + 1]
                built.edge(ids[k], ids[k + 1], row.one_way, row.length(a, b), 0)
            if row.key is not None:
                keyed.setdefault(row.key, []).append((row, ids))
    for pieces in keyed.values():
        order = sorted(pieces, key=lambda p: p[0].start)
        open_edge: tuple[Any, float, int] | None = None
        previous: Row | None = None
        n = 0
        while n < len(order):
            row, ids = order[n]
            continues = (
                previous is not None
                and previous.cut_end != 0
                and row.cut_start == previous.cut_end
                and row.point(0) == previous.point(len(previous.xs) - 1)
            )
            if not continues and previous is not None:
                for m in range(n + 1, len(order)):
                    if order[m][0].start != row.start:
                        break
                    other = order[m][0]
                    if (
                        previous.cut_end != 0
                        and other.cut_start == previous.cut_end
                        and other.point(0) == previous.point(len(previous.xs) - 1)
                    ):
                        order[n], order[m] = order[m], order[n]
                        row, ids = order[n]
                        continues = True
                        break
            last = len(row.xs) - 1
            if not continues:
                open_edge = None
            if open_edge is not None:
                start, length, cuts = open_edge
                if ids:
                    stub = row.length(0, row.node_vertex[0])
                    built.edge(start, ids[0], row.one_way, length + stub, cuts + 1)
                    open_edge = None
                else:
                    open_edge = (start, length + row.length(0, last), cuts + 1)
            if row.cut_end != 0 and ids:
                # an edge leaves through the cut, unless the last node is the cut's vertex
                at_cut = row.node_vertex[-1] == last
                stub = row.length(row.node_vertex[-1], last)
                open_edge = None if at_cut else (ids[-1], stub, 0)
            elif row.cut_end == 0:
                open_edge = None
            previous = row
            n += 1
    return built.graph()


def assert_same_graph(tiles: Graph, joined: Graph) -> None:
    """Scenario: Joined Tokyo (the graph of the tiles is the graph of the joined file)."""
    assert tiles.nodes == joined.nodes
    assert {k: len(v) for k, v in tiles.edges.items()} == {
        k: len(v) for k, v in joined.edges.items()
    }
    for key, found in tiles.edges.items():
        mine = sorted(found)
        theirs = sorted(joined.edges[key])
        for (a, cuts), (b, _) in zip(mine, theirs, strict=True):
            assert abs(a - b) <= cuts + 1e-6, (key, a, b, cuts)


def test_same_graph_from_the_tiles_and_the_joined_file(small_set: dict[str, Any]) -> None:
    tiles = set_graph(small_set["on"])
    joined = file_graph(small_set["joined"])
    assert sum(tiles.nodes.values()) == 12
    assert_same_graph(tiles, joined)
    city = read_city(small_set["joined"])
    numbers = city.layers["segments"].lists["node"].values.tolist()
    assert list(dict.fromkeys(numbers)) == list(range(12))


def test_road_across_tiles_with_a_junction_on_a_border(small_set: dict[str, Any]) -> None:
    """Scenario: Road across three tiles with a junction on a border."""
    rows = segment_file_rows(small_set["joined"])
    across = next(r for r in rows if [r.point(v)[:2] for v in r.node_vertex][1:2] == [(0, -5000)])
    assert len(across.node_vertex) == 3  # the border node once
    junction = [r for r in rows if (0, 5000, 0) in [r.point(v) for v in r.node_vertex]]
    numbers = {r.node[[r.point(v) for v in r.node_vertex].index((0, 5000, 0))] for r in junction}
    assert len(junction) == 3 and len(numbers) == 1


def test_node_at_two_heights_on_a_border(tmp_path: Path) -> None:
    """Scenario: Footway beside a ramp on a border: a footbridge and a footway on the ground
    share a connector on the border x = 0, the bridge holding it at its deck's height and the
    footway at 0; it is one node in the tiles and in the joined file."""
    bridge = [{"values": ["is_bridge"], "between": None}]
    rows = {
        "segment": [
            road(
                "fb",
                PLACE.line((-100, 300), (0, 300), (100, 300)),
                cls="footway",
                links=[("fa", 0.0), ("v", 0.5), ("fe", 1.0)],
                road_flags=bridge,
                level_rules=[{"value": 1, "between": None}],
            ),
            road(
                "fw",
                PLACE.line((0, 200), (0, 300), (0, 400)),
                cls="footway",
                links=[("w0", 0.0), ("v", 0.5), ("w1", 1.0)],
            ),
        ]
    }
    the_area = area("h", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rows)
    folder, _ = bake_into(data, "h", the_area, tmp_path / "baked", GRAPH, write_ids=True)
    heights = set()
    for i in (-1, 0):
        for row in by_id(folder, i, 0).values():
            heights |= {p[2] for p in node_points(row) if p[:2] == (0, 300 * UNIT)}
    assert len(heights) == 2 and 0 in heights  # one node, two heights
    table, attribution = load_attribution()
    joined, _ = join_area(tmp_path / "baked", "h", "point", table, attribution, log=lambda _: None)
    numbers = {
        r.node[k]
        for r in segment_file_rows(joined)
        for k, v in enumerate(r.node_vertex)
        if r.point(v)[:2] == (0, 300 * UNIT)
    }
    assert len(numbers) == 1
    assert_same_graph(set_graph(folder), file_graph(joined))


def test_set_without_a_graph_joins_without_one(small_set: dict[str, Any]) -> None:
    """Scenario: Set without a graph."""
    segments = read_city(small_set["off_joined"]).layers["segments"]
    assert "node" not in segments.lists and "node_vertex" not in segments.lists


REPO = Path(__file__).resolve().parents[1]


def graph_sets() -> list[Path]:
    baked = REPO / "data" / "baked"
    found: list[Path] = []
    for folder in stored_folders(baked):
        if is_strip(folder):
            continue
        joined = baked / f"{folder.name}.city.parquet"
        tiles = sorted((folder / "tiles").glob("*.city.parquet"))
        if not tiles or not joined.is_file():
            continue
        layer = read_city(tiles[0], layers=["segments"]).layers.get("segments")
        if layer is not None and "node" in layer.lists:
            found.append(folder)
    return found


@pytest.mark.realdata
@pytest.mark.parametrize("folder", graph_sets(), ids=lambda p: p.name)
def test_baked_sets_have_the_graph_of_their_joined_file(folder: Path) -> None:
    joined = folder.parent / f"{folder.name}.city.parquet"
    assert_same_graph(set_graph(folder), file_graph(joined))
