"""The road graph: nodes on the vertices of the segment layer's rows.

A node is a connector of the data, on the vertex the height rules join it to; connectors
that one row holds on the same vertex are one node. Inside the bake a node reference carries
the node's 64-bit key (the smallest key of its connectors, a key being `line_key` of the
connector's id, kept as a signed 64-bit integer with the same bits); a tile file holds the
node's number instead, from 0 in the order the nodes first appear in the file. Edges are not
stored: an edge is the stretch of a row's part between two consecutive nodes.

A node lying on a tile grid line (x or y a whole multiple of the tile edge in units) may be
held by the tiles on both sides; across tiles it is known by its x and y, which the bake checks
to be unique (`check_nodes`). Not by its height: the rows meeting at a node may hold it at
different heights (a footway on the ground beside a deck's ramp, a portal).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from citybake.errors import CitybakeError
from citybake.figures import Items
from citymap import LayerArrays, ListValues

NODE_VERTEX = "node_vertex"
NODE_KEY = "node_key"  # inside the bake only
NODE = "node"  # in the files


def signed(key: int) -> int:
    """A 64-bit key as the signed integer with the same bits."""
    return key - (1 << 64) if key >= 1 << 63 else key


@dataclass
class NodeKeys:
    """The canonical key of every connector id of a chunk's network, and the id behind each
    key (for messages)."""

    of_id: dict[str, int] = field(default_factory=dict)
    ids: dict[int, list[str]] = field(default_factory=dict)  # canonical key -> its ids
    joined: int = 0  # connectors joined to another one on a shared vertex


def node_keys(connectors: Sequence[Sequence[tuple[str, int, float]]], key: Any) -> NodeKeys:
    """Canonical keys of the connectors of every line (id, vertex, distance) given with the
    function `key` (id to its unsigned 64-bit key). Connectors a line holds on one vertex are
    joined, through any number of lines; a component takes its smallest key. Refused when two
    ids have one key."""
    raw: dict[str, int] = {}
    owner: dict[int, str] = {}
    for line in connectors:
        for cid, _, _ in line:
            if cid in raw:
                continue
            k = int(key(cid))
            other = owner.get(k)
            if other is not None and other != cid:
                raise CitybakeError(
                    f"the connectors {other} and {cid} have the same 64-bit key {k}; "
                    "the road graph cannot tell them apart"
                )
            owner[k] = cid
            raw[cid] = k
    parent: dict[str, str] = {}

    def find(a: str) -> str:
        root = a
        while parent.get(root, root) != root:
            root = parent[root]
        while parent.get(a, a) != root:
            parent[a], a = root, parent[a]
        return root

    joined = 0
    for line in connectors:
        at: dict[int, str] = {}
        for cid, vertex, _ in line:
            first = at.setdefault(vertex, cid)
            if first == cid:
                continue
            ra, rb = find(first), find(cid)
            if ra != rb:
                low, high = (ra, rb) if raw[ra] <= raw[rb] else (rb, ra)
                parent[high] = low
                joined += 1
    out = NodeKeys(joined=joined)
    for cid in raw:
        canonical = signed(raw[find(cid)])
        out.of_id[cid] = canonical
        out.ids.setdefault(canonical, []).append(cid)
    for ids in out.ids.values():
        ids.sort()
    return out


def number_nodes(keys: ListValues) -> ListValues:
    """Node numbers from 0 in the order the keys first appear, row by row."""
    values = np.asarray(keys.values, dtype=np.int64)
    if len(values) == 0:
        return ListValues(np.asarray(keys.offsets, dtype=np.int64), np.zeros(0, dtype=np.int64))
    _, first, inverse = np.unique(values, return_index=True, return_inverse=True)
    rank = np.empty(len(first), dtype=np.int64)
    rank[np.argsort(first, kind="stable")] = np.arange(len(first), dtype=np.int64)
    return ListValues(np.asarray(keys.offsets, dtype=np.int64), rank[inverse])


def on_grid_line(x: np.ndarray, y: np.ndarray, edge: int) -> np.ndarray:
    """Whether each point lies on a tile grid line of `edge` units."""
    return (np.asarray(x) % edge == 0) | (np.asarray(y) % edge == 0)


def _node_points(
    layer: LayerArrays, keys_name: str
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """x, y, height in decimetres and the key or number of every node reference."""
    vertices = layer.lists[NODE_VERTEX]
    refs = layer.lists[keys_name]
    counts = np.diff(np.asarray(vertices.offsets, dtype=np.int64))
    rows = np.repeat(np.arange(layer.feature_count), counts)
    first = np.asarray(layer.vertex_offsets, dtype=np.int64)[
        np.asarray(layer.part_offsets, dtype=np.int64)[rows]
    ]
    at = first + np.asarray(vertices.values, dtype=np.int64)
    x = np.asarray(layer.x, dtype=np.int64)[at]
    y = np.asarray(layer.y, dtype=np.int64)[at]
    z = np.zeros(len(at), dtype=np.int64)
    zs = layer.lists.get("zs")
    if zs is not None:
        z_offsets = np.asarray(zs.offsets, dtype=np.int64)
        has = np.diff(z_offsets)[rows] > 0
        z[has] = np.asarray(zs.values, dtype=np.int64)[
            z_offsets[rows[has]] + np.asarray(vertices.values, dtype=np.int64)[has]
        ]
    return x, y, z, np.asarray(refs.values, dtype=np.int64)


def check_nodes(
    layer: LayerArrays, edge: int, ids: Mapping[int, Sequence[str]], unit_m: float
) -> int:
    """Refuse two distinct nodes at one x and y on a tile grid line; return how many distinct
    node points lie on grid lines. `layer` holds whole rows with node keys."""
    if NODE_KEY not in layer.lists:
        return 0
    x, y, _, keys = _node_points(layer, NODE_KEY)
    border = on_grid_line(x, y, edge)
    seen: dict[tuple[int, int], int] = {}
    for px, py, k in zip(
        x[border].tolist(), y[border].tolist(), keys[border].tolist(), strict=True
    ):
        other = seen.setdefault((px, py), k)
        if other != k:
            names = ", ".join([*ids.get(other, [str(other)]), *ids.get(k, [str(k)])])
            raise CitybakeError(
                "two road graph nodes lie at the same point of a tile border, "
                f"x {px * unit_m:g} m, y {py * unit_m:g} m: connectors {names}"
            )
    return len(seen)


def with_identities(
    layer: LayerArrays, edge: int, tile: int, known: dict[tuple[int, ...], int]
) -> LayerArrays:
    """A tile's segment layer with its node numbers replaced by ids shared over a set: a node
    on a tile grid line is known by its x and y, any other by its tile (`tile`, a number over
    the set) and its number there; `known` maps each to its id and grows."""
    if NODE not in layer.lists:
        return layer
    x, y, _, numbers = _node_points(layer, NODE)
    border = on_grid_line(x, y, edge)
    ids = np.empty(len(numbers), dtype=np.int64)
    for n, (b, px, py, number) in enumerate(
        zip(border.tolist(), x.tolist(), y.tolist(), numbers.tolist(), strict=True)
    ):
        identity = (0, px, py) if b else (1, tile, number)
        ids[n] = known.setdefault(identity, len(known))
    lists = dict(layer.lists)
    lists[NODE] = ListValues(np.asarray(layer.lists[NODE].offsets, dtype=np.int64), ids)
    return LayerArrays(
        code=layer.code,
        block=layer.block,
        kind=layer.kind,
        part_offsets=layer.part_offsets,
        vertex_offsets=layer.vertex_offsets,
        x=layer.x,
        y=layer.y,
        roles=layer.roles,
        columns=layer.columns,
        lists=lists,
        nulls=layer.nulls,
    )


def renumbered(layer: LayerArrays, numbers: dict[int, int]) -> LayerArrays:
    """A layer of rows in file order (one block of several, given in order) with its node
    ids replaced by the file's node numbers, by first appearance; `numbers` maps each id to
    its number and grows from block to block."""
    if NODE not in layer.lists:
        return layer
    values = np.asarray(layer.lists[NODE].values, dtype=np.int64)
    out = np.array([numbers.setdefault(v, len(numbers)) for v in values.tolist()], dtype=np.int64)
    lists = dict(layer.lists)
    lists[NODE] = ListValues(np.asarray(layer.lists[NODE].offsets, dtype=np.int64), out)
    return LayerArrays(
        code=layer.code,
        block=layer.block,
        kind=layer.kind,
        part_offsets=layer.part_offsets,
        vertex_offsets=layer.vertex_offsets,
        x=layer.x,
        y=layer.y,
        roles=layer.roles,
        columns=layer.columns,
        lists=lists,
        nulls=layer.nulls,
    )


def edges_of(layer: LayerArrays) -> int:
    """Edges a tile's rows hold: consecutive nodes of one part, and the stretch from a row's
    last node to a cut at its end (an edge leaving the tile, counted where it leaves)."""
    if NODE_VERTEX not in layer.lists:
        return 0
    vertices = layer.lists[NODE_VERTEX]
    offsets = np.asarray(vertices.offsets, dtype=np.int64)
    values = np.asarray(vertices.values, dtype=np.int64)
    cut_end = layer.columns.get("cut_end")
    total = 0
    for f in range(layer.feature_count):
        own = values[offsets[f] : offsets[f + 1]]
        if len(own) == 0:
            continue
        p0, p1 = int(layer.part_offsets[f]), int(layer.part_offsets[f + 1])
        bounds = np.asarray(layer.vertex_offsets[p0 : p1 + 1], dtype=np.int64) - int(
            layer.vertex_offsets[p0]
        )
        part = np.searchsorted(bounds, own, side="right") - 1
        total += int(np.sum(part[1:] == part[:-1]))
        if cut_end is not None and int(cut_end[f]) != 0 and int(own[-1]) < int(bounds[-1]) - 1:
            total += 1
    return total


def tile_graph_figures(layer: LayerArrays, edge: int) -> dict[str, Any]:
    """The graph figures of one tile's segment layer (numbered nodes): its nodes, references
    and edges, and its nodes on grid lines listed by point, so that a set counts a node two
    tiles hold once (`finish_graph_figures`)."""
    if NODE not in layer.lists:
        return {}
    x, y, _, numbers = _node_points(layer, NODE)
    border = on_grid_line(x, y, edge)
    points = sorted({(int(a), int(b)) for a, b in zip(x[border], y[border], strict=True)})
    return {
        "nodes_in_tiles": len(np.unique(numbers)),
        "node_references": len(numbers),
        "edges": edges_of(layer),
        "border_points": Items([{"x": a, "y": b} for a, b in points]),
    }


def finish_graph_figures(figures: Mapping[str, Any]) -> dict[str, Any]:
    """Finished tile figures of the segment layer with the border points counted: `nodes`
    counts a node held by two tiles once, and `nodes_on_grid_lines` each point once."""
    out = dict(figures)
    points: Iterable[Mapping[str, Any]] = out.pop("border_points", None) or []
    listed = [(int(p["x"]), int(p["y"])) for p in points]
    distinct = len(set(listed))
    if "nodes_in_tiles" in out:
        out["nodes"] = int(out["nodes_in_tiles"]) - (len(listed) - distinct)
        out["nodes_on_grid_lines"] = distinct
    return out
