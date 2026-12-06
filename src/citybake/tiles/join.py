"""Tiles of one system joined back into one layer each, and the joined features put into blocks.

What the join does per layer:

- Buildings, trees, road points and terrain points (codes 1, 6, 9, 10) are copied: each lies
  in one tile.
- Lines (segments, water lines, walls; codes 2, 4, 7). A row without a key is a line that was
  not cut and is copied. The pieces of one key are taken in order of distance. Where a piece
  ends on a cut (code 1 or 2) and the next starts with the same code at the same point and
  height, the two are joined: a point the cut added (code 1) is dropped, a vertex of the line
  lying on the border (code 2) is kept once; of pieces of equal distance, the one that goes
  on from the row is taken first. Where a piece ends at its part's own end (code 0) and the
  next starts at its part's own start (code 0) one part on (its distance at least the
  distance of the piece before plus that piece's drawn length less 1 dm: a distance is the
  position along the line before simplification, which the drawn line does not exceed by
  more than its rounding), the next goes into the same row as a separate part; a part lying
  wholly outside the set between two parts inside it cannot be seen. Anything else begins a
  new row: the line left the set there. The spans of a row are merged
  again (one kind and value, overlapping or meeting), which takes in the spans of one vertex at
  its joints; a span of one vertex at an end of the row stays, as in the tile. Heights follow
  the vertices, and a row whose heights are all 0 stores none. When a key gives one row, and
  that row begins at the line's start (distance 0, code 0) and ends at an own end (code 0), it
  is the line joined at every cut: its key and distance are null and both codes 0, as on a
  line that was never cut. Any other row keeps its key, the distance of its first piece, the
  code at its first vertex and the code at its last.
- Polygons (water areas, green areas, land use; codes 3, 5, 8). Two pieces of one layer and
  kind in two tiles that share a stretch of positive length of the border between those tiles
  (edges of both lying on it) belong together, through any number of tiles; each such group
  is merged by one union on the unit grid. Every vertex is a whole unit and the pieces only
  touch along borders, so the union adds no vertex and moves none. The merged polygons are
  cleaned with every vertex on a tile grid line protected (as each tile protects its border
  vertices), validated and wound like every polygon; a group whose union fails or gives an
  invalid ring is kept as its pieces and counted. A piece without such a stretch is copied.
  No polygon is simplified again: each piece was simplified in its tile, and simplifying the
  merged polygon could move it up to twice the tolerance from the unsimplified one.

Every joined feature lists the input rows it was made from, numbered over the tiles in the
order they are given and then by row, so that the caller can credit it and give its id.

Blocks: the joined features of a layer go into the blocks of the file's block grid by the
centre of their bounding box (terrain points all into the whole-map block), and into the
format's order (`citybake.blocks`); ties, which
the format breaks by Overture id, are broken by the first input row of each feature in the
order of the tiles. A building, tree or road point lies in the tile holding the centre of its
box, so features of equal centres come from one tile, whose order already breaks ties by
Overture id.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import shapely
from shapely.errors import GEOSException

from citybake import ieeemath
from citybake.blocks import BlockGrid, assign_blocks, order_keys, sort_order
from citybake.errors import CitybakeError
from citybake.geometry import (
    POLYGON,
    ROLE_OUTER,
    FlatGeometry,
    clean,
    neighbours,
    offsets_from_counts,
    polygon_rings,
    ranges,
    rings_valid,
    set_winding,
    simple_parts,
)
from citybake.tiles.cut import CUT_ADDED, CUT_NONE, merge_spans
from citybake.tiles.tiling import BUILDING_LAYERS, LINE_LAYERS, POINT_LAYERS, POLYGON_LAYERS
from citymap import LayerArrays, ListValues
from citymap.schema import (
    GRAPH_COLUMNS,
    LAYER_NAMES,
    NULLABLE_COLUMNS,
    PIECE_NAMES,
    SPAN_FIELDS,
    WHOLE_MAP_LAYERS,
)

GRID_SIZE = 1.0  # the unit grid for GEOS
PART_DISTANCE_DM = 1.0  # how far a next part's distance may fall short of the end before

Tile = tuple[int, int]


@dataclass
class JoinedLayer:
    """One layer joined from its tiles: the layer (every feature in block 0, in join order),
    per feature the input rows it holds (in line order for a line, ascending otherwise), and
    the layer's figures."""

    layer: LayerArrays
    pieces: list[list[int]]
    figures: dict[str, Any] = field(default_factory=dict)

    @property
    def first_rows(self) -> np.ndarray:
        """Per feature the first of its input rows in the order of the tiles."""
        return np.array([min(p) for p in self.pieces], dtype=np.int64)


# --------------------------------------------------------------------------- flat layers


def empty_layer(code: int) -> LayerArrays:
    zero = np.zeros(0, dtype=np.int64)
    return LayerArrays(
        code=code,
        block=zero,
        kind=zero,
        part_offsets=np.zeros(1, dtype=np.int64),
        vertex_offsets=np.zeros(1, dtype=np.int64),
        x=zero,
        y=zero,
        roles=np.zeros(0, dtype=np.uint8),
    )


def concat_layers(code: int, layers: Sequence[LayerArrays]) -> LayerArrays:
    """The rows of several layers of one code, one layer after the other. They must hold the
    same columns."""
    if not layers:
        return empty_layer(code)
    name = LAYER_NAMES.get(code, f"layer{code}")
    first = layers[0]
    for layer in layers:
        if layer.code != code:
            raise CitybakeError(f"layer {name}: a layer of code {layer.code} given to join")
        if set(layer.columns) != set(first.columns) or set(layer.lists) != set(first.lists):
            raise CitybakeError(f"layer {name}: the tiles' layers hold different columns")

    def cat(values: list[np.ndarray], dtype: Any) -> np.ndarray:
        return np.concatenate(values).astype(dtype) if values else np.zeros(0, dtype=dtype)

    part_counts = cat([np.diff(layer.part_offsets) for layer in layers], np.int64)
    vertex_counts = cat([np.diff(layer.vertex_offsets) for layer in layers], np.int64)
    lists: dict[str, ListValues] = {}
    for column in first.lists:
        counts = cat([np.diff(layer.lists[column].offsets) for layer in layers], np.int64)
        values = cat([np.asarray(layer.lists[column].values) for layer in layers], np.int64)
        lists[column] = ListValues(offsets_from_counts(counts), values)
    nulls: dict[str, np.ndarray] = {}
    for column in NULLABLE_COLUMNS:
        if column in first.columns:
            nulls[column] = cat(
                [
                    np.asarray(
                        layer.nulls.get(column, np.zeros(layer.feature_count, dtype=bool)),
                        dtype=bool,
                    )
                    for layer in layers
                ],
                bool,
            )
    return LayerArrays(
        code=code,
        block=cat([layer.block for layer in layers], np.int64),
        kind=cat([layer.kind for layer in layers], np.int64),
        part_offsets=offsets_from_counts(part_counts),
        vertex_offsets=offsets_from_counts(vertex_counts),
        x=cat([layer.x for layer in layers], np.int64),
        y=cat([layer.y for layer in layers], np.int64),
        roles=cat([layer.roles for layer in layers], np.uint8),
        columns={
            column: np.concatenate([np.asarray(layer.columns[column]) for layer in layers])
            for column in first.columns
        },
        lists=lists,
        nulls=nulls,
    )


def take_layer(layer: LayerArrays, rows: np.ndarray | Sequence[int]) -> LayerArrays:
    """The rows of a layer at `rows`, in that order."""
    rows = np.asarray(rows, dtype=np.int64)
    part_counts = np.diff(layer.part_offsets)[rows]
    parts = ranges(np.asarray(layer.part_offsets[:-1])[rows], part_counts)
    vertex_counts = np.diff(layer.vertex_offsets)[parts]
    vertices = ranges(np.asarray(layer.vertex_offsets[:-1])[parts], vertex_counts)
    return LayerArrays(
        code=layer.code,
        block=np.asarray(layer.block, dtype=np.int64)[rows],
        kind=np.asarray(layer.kind, dtype=np.int64)[rows],
        part_offsets=offsets_from_counts(part_counts),
        vertex_offsets=offsets_from_counts(vertex_counts),
        x=np.asarray(layer.x, dtype=np.int64)[vertices],
        y=np.asarray(layer.y, dtype=np.int64)[vertices],
        roles=np.asarray(layer.roles, dtype=np.uint8)[parts],
        columns={name: np.asarray(values)[rows] for name, values in layer.columns.items()},
        lists={name: values.take(rows) for name, values in layer.lists.items()},
        nulls={name: np.asarray(values, dtype=bool)[rows] for name, values in layer.nulls.items()},
    )


# ---------------------------------------------------------------------------------- lines


@dataclass
class _Run:
    """One joined line row while it is built: its input rows, its points (x, y, height),
    part sizes and spans in the row's numbering, the points to drop (added points at joints)
    and the joint vertices kept (code 2)."""

    pieces: list[int]
    xs: list[np.ndarray]
    ys: list[np.ndarray]
    zs: list[np.ndarray]
    part_sizes: list[int]
    spans: list[np.ndarray]
    count: int
    dropped: list[int] = field(default_factory=list)
    joints: list[int] = field(default_factory=list)
    # the road graph: rows of (vertex in the row's numbering, node), when the layer has it
    nodes: list[np.ndarray] = field(default_factory=list)

    def last_point(self) -> tuple[int, int, int]:
        return int(self.xs[-1][-1]), int(self.ys[-1][-1]), int(self.zs[-1][-1])


class _Lines:
    """The rows of a line layer joined from its tiles (see the module's description)."""

    def __init__(self, src: LayerArrays, unit_m: float) -> None:
        self.src = src
        self.unit_m = unit_m
        missing = [name for name in PIECE_NAMES if name not in src.columns]
        if missing:
            raise CitybakeError(
                f"layer {LAYER_NAMES.get(src.code, src.code)}: a tile layer to join has no "
                f"{', '.join(missing)}"
            )
        self.key = np.asarray(src.columns["line_key"], dtype=np.uint64)
        self.keyed = ~np.asarray(
            src.nulls.get("line_key", np.zeros(src.feature_count, dtype=bool)), dtype=bool
        )
        self.start_dm = np.asarray(src.columns["piece_start_dm"], dtype=np.int64)
        self.cut_start = np.asarray(src.columns["cut_start"], dtype=np.int64)
        self.cut_end = np.asarray(src.columns["cut_end"], dtype=np.int64)
        self.own = [name for name in src.columns if name not in PIECE_NAMES]
        self.joints = 0
        self.part_joints = 0

    # -- one piece

    def _points(self, row: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        src = self.src
        first, last = int(src.part_offsets[row]), int(src.part_offsets[row + 1])
        if last - first != 1:
            raise CitybakeError(
                f"layer {LAYER_NAMES.get(src.code, src.code)}: a line piece has {last - first} "
                "parts; a cut line's piece has one"
            )
        a, b = int(src.vertex_offsets[first]), int(src.vertex_offsets[last])
        x = np.asarray(src.x[a:b], dtype=np.int64)
        y = np.asarray(src.y[a:b], dtype=np.int64)
        zs = src.lists.get("zs")
        z = np.zeros(b - a, dtype=np.int64)
        if zs is not None:
            stored = np.asarray(zs.of(row), dtype=np.int64)
            if len(stored):
                if len(stored) != b - a:
                    raise CitybakeError("a line piece's heights need one value per vertex, or none")
                z = stored
        return x, y, z

    def _spans(self, row: int) -> np.ndarray:
        spans = self.src.lists.get("spans")
        if spans is None:
            return np.zeros((0, SPAN_FIELDS), dtype=np.int64)
        return np.asarray(spans.of(row), dtype=np.int64).reshape(-1, SPAN_FIELDS)

    def _nodes(self, row: int) -> np.ndarray:
        """A piece's node references as rows of (vertex, node); none without the graph."""
        vertices = self.src.lists.get(GRAPH_COLUMNS[0])
        numbers = self.src.lists.get(GRAPH_COLUMNS[1])
        if vertices is None or numbers is None:
            return np.zeros((0, 2), dtype=np.int64)
        return np.column_stack(
            [
                np.asarray(vertices.of(row), dtype=np.int64),
                np.asarray(numbers.of(row), dtype=np.int64),
            ]
        )

    def _length_dm(self, x: np.ndarray, y: np.ndarray) -> float:
        """A piece's length in decimetres, its edges added one after the other."""
        if len(x) < 2:
            return 0.0
        lengths = ieeemath.norm(np.diff(x).astype(np.float64), np.diff(y).astype(np.float64))
        total = 0.0
        for value in lengths.tolist():
            total += value
        return total * self.unit_m * 10.0

    # -- joining

    def _continues(
        self, run: _Run, last: int, row: int, x: np.ndarray, y: np.ndarray, z: np.ndarray
    ) -> bool:
        """Whether a piece goes on from the run's last piece at a cut."""
        code = int(self.cut_end[last])
        return (
            code != CUT_NONE
            and int(self.cut_start[row]) == code
            and (int(x[0]), int(y[0]), int(z[0])) == run.last_point()
        )

    def _next_part(self, last: int, row: int, length_dm: float) -> bool:
        """Whether a piece begins the next part of the line the run's last piece ends."""
        if int(self.cut_end[last]) != CUT_NONE or int(self.cut_start[row]) != CUT_NONE:
            return False
        expected = float(self.start_dm[last]) + length_dm
        return float(self.start_dm[row]) >= expected - PART_DISTANCE_DM - 1e-6

    def _key_runs(self, rows: list[int]) -> list[_Run]:
        """The pieces of one key joined into rows."""
        order = sorted(rows, key=lambda r: (int(self.start_dm[r]), r))
        runs: list[_Run] = []
        run: _Run | None = None
        last = -1
        last_length = 0.0
        for n in range(len(order)):
            row = order[n]
            x, y, z = self._points(row)
            if run is not None and not self._continues(run, last, row, x, y, z):
                # of pieces of equal distance, one that goes on from the row comes first
                for m in range(n + 1, len(order)):
                    if self.start_dm[order[m]] != self.start_dm[row]:
                        break
                    mx, my, mz = self._points(order[m])
                    if self._continues(run, last, order[m], mx, my, mz):
                        order[n], order[m] = order[m], order[n]
                        row, x, y, z = order[n], mx, my, mz
                        break
            spans = self._spans(row)
            if run is not None and self._continues(run, last, row, x, y, z):
                offset = run.count - 1
                if int(self.cut_start[row]) == CUT_ADDED:
                    run.dropped.append(offset)
                else:
                    run.joints.append(offset)
                run.xs.append(x[1:])
                run.ys.append(y[1:])
                run.zs.append(z[1:])
                run.part_sizes[-1] += len(x) - 1
                run.count += len(x) - 1
                self.joints += 1
            elif run is not None and self._next_part(last, row, last_length):
                offset = run.count
                run.xs.append(x)
                run.ys.append(y)
                run.zs.append(z)
                run.part_sizes.append(len(x))
                run.count += len(x)
                self.part_joints += 1
            else:
                if run is not None:
                    runs.append(run)
                offset = 0
                run = _Run([], [x], [y], [z], [len(x)], [], len(x))
            spans = spans.copy()
            spans[:, 2:] += offset
            run.spans.append(spans)
            nodes = self._nodes(row).copy()
            nodes[:, 0] += offset
            run.nodes.append(nodes)
            run.pieces.append(row)
            last = row
            last_length = self._length_dm(x, y)
        if run is not None:
            runs.append(run)
        return runs

    def built(self, rows: Sequence[int]) -> list[tuple[int, _Run, bool]]:
        """The keyed rows given joined key by key, keys in ascending order: per joined row
        its key, its run and whether it is the line joined at every cut."""
        groups: dict[int, list[int]] = defaultdict(list)
        for row in rows:
            groups[int(self.key[row])].append(int(row))
        built: list[tuple[int, _Run, bool]] = []
        for key in sorted(groups):
            runs = self._key_runs(groups[key])
            for run in runs:
                first, end = run.pieces[0], run.pieces[-1]
                whole = (
                    len(runs) == 1
                    and int(self.start_dm[first]) == 0
                    and int(self.cut_start[first]) == CUT_NONE
                    and int(self.cut_end[end]) == CUT_NONE
                )
                built.append((key, run, whole))
        return built

    def join(self) -> JoinedLayer:
        src = self.src
        uncut = np.flatnonzero(~self.keyed)
        built = self.built(np.flatnonzero(self.keyed).tolist())
        copied = take_layer(src, uncut)
        joined = self._assemble(built)
        layer = concat_layers(src.code, [copied, joined])
        pieces = [[int(r)] for r in uncut.tolist()] + [run.pieces for _, run, _ in built]
        in_tiles = src.feature_count
        figures = {
            "features_in_tiles": in_tiles,
            "cut_pieces_in_tiles": int(self.keyed.sum()),
            "joints_at_cuts": self.joints,
            "joints_of_parts": self.part_joints,
            "pieces_joined_away": self.joints + self.part_joints,
            "written": layer.feature_count,
            "joined_at_every_cut": sum(1 for _, _, whole in built if whole),
            "cut_at_the_sets_border": sum(1 for _, _, whole in built if not whole),
            "adds_up": in_tiles - self.joints - self.part_joints == layer.feature_count,
        }
        return JoinedLayer(layer, pieces, figures)

    def _assemble(self, built: list[tuple[int, _Run, bool]]) -> LayerArrays:
        """The joined rows as a layer with the source layer's columns."""
        src = self.src
        code = src.code
        if not built:
            return take_layer(src, np.zeros(0, dtype=np.int64))
        xs: list[np.ndarray] = []
        ys: list[np.ndarray] = []
        part_counts: list[int] = []
        vertex_counts: list[int] = []
        span_rows: list[np.ndarray] = []
        z_rows: list[np.ndarray] = []
        node_vertex_rows: list[np.ndarray] = []
        node_rows: list[np.ndarray] = []
        firsts: list[int] = []
        lasts: list[int] = []
        keys: list[int] = []
        wholes: list[bool] = []
        for key, run, whole in built:
            x = np.concatenate(run.xs)
            y = np.concatenate(run.ys)
            z = np.concatenate(run.zs)
            keep = np.ones(len(x), dtype=bool)
            keep[run.dropped] = False
            spans = merge_spans(np.concatenate(run.spans).reshape(-1, SPAN_FIELDS))
            if run.joints and len(spans):
                single = (spans[:, 2] == spans[:, 3]) & np.isin(spans[:, 2], run.joints)
                spans = spans[~single]
            if len(spans) and not (keep[spans[:, 2]].all() and keep[spans[:, 3]].all()):
                raise CitybakeError(
                    f"layer {LAYER_NAMES.get(code, code)}: a span ends at a point a cut added"
                )
            new_index = np.cumsum(keep) - 1
            if len(spans):
                spans = spans.copy()
                spans[:, 2] = new_index[spans[:, 2]]
                spans[:, 3] = new_index[spans[:, 3]]
            nodes = np.concatenate(run.nodes) if run.nodes else np.zeros((0, 2), dtype=np.int64)
            if len(nodes):
                if not keep[nodes[:, 0]].all():
                    raise CitybakeError(
                        f"layer {LAYER_NAMES.get(code, code)}: a node lies on a point a cut added"
                    )
                nodes = nodes[np.lexsort((nodes[:, 1], nodes[:, 0]))]
                # a node on a joint vertex comes from both pieces: held once
                once = np.r_[True, np.any(nodes[1:] != nodes[:-1], axis=1)]
                nodes = nodes[once]
                if np.any(nodes[1:, 0] == nodes[:-1, 0]):
                    raise CitybakeError(
                        f"layer {LAYER_NAMES.get(code, code)}: two nodes on one vertex of a "
                        "joined line"
                    )
                nodes = np.column_stack([new_index[nodes[:, 0]], nodes[:, 1]])
            node_vertex_rows.append(nodes[:, 0])
            node_rows.append(nodes[:, 1])
            part_of = np.repeat(np.arange(len(run.part_sizes)), run.part_sizes)
            sizes = np.bincount(part_of[keep], minlength=len(run.part_sizes))
            xs.append(x[keep])
            ys.append(y[keep])
            part_counts.append(len(run.part_sizes))
            vertex_counts += sizes.tolist()
            span_rows.append(spans.reshape(-1))
            heights = z[keep]
            z_rows.append(heights if np.any(heights != 0) else np.zeros(0, dtype=np.int64))
            firsts.append(run.pieces[0])
            lasts.append(run.pieces[-1])
            keys.append(key)
            wholes.append(whole)
        n = len(built)
        first = np.array(firsts, dtype=np.int64)
        last = np.array(lasts, dtype=np.int64)
        whole = np.array(wholes, dtype=bool)
        columns: dict[str, np.ndarray] = {
            name: np.asarray(src.columns[name])[first] for name in self.own
        }
        columns["line_key"] = np.where(whole, 0, np.array(keys, dtype=np.uint64)).astype(np.uint64)
        columns["piece_start_dm"] = np.where(whole, 0, self.start_dm[first]).astype(
            np.asarray(src.columns["piece_start_dm"]).dtype
        )
        columns["cut_start"] = np.where(whole, 0, self.cut_start[first]).astype(
            np.asarray(src.columns["cut_start"]).dtype
        )
        columns["cut_end"] = np.where(whole, 0, self.cut_end[last]).astype(
            np.asarray(src.columns["cut_end"]).dtype
        )
        lists: dict[str, ListValues] = {}
        if "spans" in src.lists:
            lists["spans"] = _list_values(span_rows)
        if "zs" in src.lists:
            lists["zs"] = _list_values(z_rows)
        if GRAPH_COLUMNS[0] in src.lists:
            lists[GRAPH_COLUMNS[0]] = _list_values(node_vertex_rows)
            lists[GRAPH_COLUMNS[1]] = _list_values(node_rows)
        x_all = np.concatenate(xs)
        return LayerArrays(
            code=code,
            block=np.zeros(n, dtype=np.int64),
            kind=np.asarray(src.kind, dtype=np.int64)[first],
            part_offsets=offsets_from_counts(np.array(part_counts, dtype=np.int64)),
            vertex_offsets=offsets_from_counts(np.array(vertex_counts, dtype=np.int64)),
            x=x_all,
            y=np.concatenate(ys),
            roles=np.zeros(int(sum(part_counts)), dtype=np.uint8),
            columns=columns,
            lists=lists,
            nulls={"line_key": whole.copy(), "piece_start_dm": whole.copy()},
        )


@dataclass
class KeysJoined:
    """Line pieces of complete keys joined: the joined rows, per row its pieces (rows of
    the pieces given) and the counts the layer's figures add up."""

    layer: LayerArrays
    pieces: list[list[int]]
    joints: int
    part_joints: int
    whole: int
    cut: int


def join_line_keys(src: LayerArrays, unit_m: float) -> KeysJoined:
    """Every piece of some keys of a line layer (every piece of each key, in the order of the
    tiles) joined as `join_layer` joins them, key by key; the joined rows in key order."""
    lines = _Lines(src, unit_m)
    if not lines.keyed.all():
        raise CitybakeError("a line piece to join has no key")
    built = lines.built(list(range(src.feature_count)))
    whole = sum(1 for _, _, w in built if w)
    return KeysJoined(
        lines._assemble(built),  # pyright: ignore[reportPrivateUsage]
        [run.pieces for _, run, _ in built],
        lines.joints,
        lines.part_joints,
        whole,
        len(built) - whole,
    )


def _list_values(rows: list[np.ndarray]) -> ListValues:
    counts = np.array([len(r) for r in rows], dtype=np.int64)
    values = np.concatenate(rows).astype(np.int64) if rows else np.zeros(0, dtype=np.int64)
    return ListValues(offsets_from_counts(counts), values)


# ------------------------------------------------------------------------------ polygons


class _UnionFind:
    def __init__(self, size: int) -> None:
        self.parent = list(range(size))

    def find(self, item: int) -> int:
        root = item
        while self.parent[root] != root:
            root = self.parent[root]
        while self.parent[item] != root:
            self.parent[item], item = root, self.parent[item]
        return root

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)


def border_edges(
    layer: LayerArrays, tile_i: np.ndarray, tile_j: np.ndarray, edge: int
) -> list[tuple[int, int, int, int, int, int, int]]:
    """Every polygon edge lying on a border line of its row's tile, as (axis, line, kind,
    from, to, side, row): axis 0 a line x = line, 1 a line y = line; from and to along the
    line, from < to; side 1 when the row's tile lies east (north) of the line, 0 when west
    (south)."""
    if layer.feature_count == 0 or len(layer.x) == 0:
        return []
    x = np.asarray(layer.x, dtype=np.int64)
    y = np.asarray(layer.y, dtype=np.int64)
    _, nxt, part = neighbours(np.asarray(layer.vertex_offsets, dtype=np.int64), closed=True)
    row_of_part = np.repeat(
        np.arange(layer.feature_count, dtype=np.int64), np.diff(layer.part_offsets)
    )
    row = row_of_part[part]
    found: list[tuple[int, int, int, int, int, int, int]] = []
    for axis, along, across, tile in ((0, x, y, tile_i), (1, y, x, tile_j)):
        on = (along == along[nxt]) & (across != across[nxt]) & (along % edge == 0)
        for v in np.flatnonzero(on).tolist():
            line = int(along[v])
            r = int(row[v])
            if line == int(tile[r]) * edge:
                side = 1
            elif line == (int(tile[r]) + 1) * edge:
                side = 0
            else:
                continue  # an edge on a grid line that is no border of its tile
            a, b = int(across[v]), int(across[nxt[v]])
            found.append((axis, line, int(layer.kind[r]), min(a, b), max(a, b), side, r))
    return found


def _shape(layer: LayerArrays, row: int) -> Any:
    """One polygon row as a Shapely geometry: each outer ring with the holes after it."""
    polygons: list[Any] = []
    shell: np.ndarray | None = None
    holes: list[np.ndarray] = []
    for p in range(int(layer.part_offsets[row]), int(layer.part_offsets[row + 1])):
        a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
        ring = np.column_stack([layer.x[a:b], layer.y[a:b]]).astype(np.float64)
        if int(layer.roles[p]) == ROLE_OUTER:
            if shell is not None:
                polygons.append(shapely.Polygon(shell, holes))
            shell, holes = ring, []
        else:
            holes.append(ring)
    if shell is not None:
        polygons.append(shapely.Polygon(shell, holes))
    return polygons[0] if len(polygons) == 1 else shapely.MultiPolygon(polygons)


@dataclass
class _Merged:
    """The polygons one group of pieces was merged into: per polygon its rings (x, y, ring
    offsets, roles, ring counts) and the input rows it holds."""

    x: np.ndarray
    y: np.ndarray
    ring_counts: np.ndarray
    vertex_counts: np.ndarray
    roles: np.ndarray
    owners: list[list[int]]


def _merge_group(layer: LayerArrays, rows: list[int], edge: int) -> _Merged | None:
    """One group of pieces merged by a union on the unit grid, split into single polygons,
    cleaned with the vertices on tile grid lines protected, validated and wound; None when the
    union fails or a ring is invalid."""
    shapes = np.array([_shape(layer, r) for r in rows], dtype=object)
    try:
        merged = shapely.union_all(shapes, grid_size=GRID_SIZE)
    except GEOSException:
        return None
    parts, _ = simple_parts(np.array([merged], dtype=object), POLYGON)
    parts = parts[shapely.area(parts) > 0]
    if len(parts) == 0:
        return None
    owners: list[set[int]] = [set() for _ in range(len(parts))]
    tree = shapely.STRtree(parts)
    hit_piece, hit_part = tree.query(shapely.point_on_surface(shapes), predicate="intersects")
    for piece, part in zip(hit_piece.tolist(), hit_part.tolist(), strict=True):
        owners[int(part)].add(rows[int(piece)])
    for n, found in enumerate(owners):
        if not found:
            found.add(rows[int(shapely.STRtree(shapes).nearest(parts[n]))])
    ring_polygon, roles, offsets, coords = polygon_rings(
        parts, np.arange(len(parts), dtype=np.int64)
    )
    x = np.rint(coords[:, 0]).astype(np.int64)
    y = np.rint(coords[:, 1]).astype(np.int64)
    protected = (x % edge == 0) | (y % edge == 0)
    cx, cy, coffsets, _ = clean(x, y, offsets, True, protected)
    if not rings_valid(cx, cy, coffsets).all():
        return None
    cx, cy = set_winding(cx, cy, coffsets, roles)
    return _Merged(
        x=cx,
        y=cy,
        ring_counts=np.bincount(ring_polygon, minlength=len(parts)).astype(np.int64),
        vertex_counts=np.diff(coffsets).astype(np.int64),
        roles=roles.astype(np.uint8),
        owners=[sorted(found) for found in owners],
    )


Edge = tuple[int, int, int, int, int, int, int]


def polygon_roots(found: Sequence[Edge]) -> dict[int, int]:
    """Per polygon piece with an edge on a tile border (`border_edges`, rows numbered over
    the set) the smallest row of its group: two pieces of one kind in two tiles sharing a
    stretch of positive length of the border between them belong together, through any
    number of tiles, as `join_layer` groups them."""
    parent: dict[int, int] = {}

    def find(item: int) -> int:
        root = item
        while parent.setdefault(root, root) != root:
            root = parent[root]
        while parent[item] != root:
            parent[item], item = root, parent[item]
        return root

    by_line: dict[tuple[int, int, int], list[tuple[int, int, int, int]]] = defaultdict(list)
    for axis, line, kind, lo, hi, side, row in found:
        by_line[(axis, line, kind)].append((lo, hi, side, row))
        find(row)
    for key in sorted(by_line):
        active: list[tuple[int, int, int]] = []  # (to, side, row)
        for lo, hi, side, row in sorted(by_line[key]):
            active = [entry for entry in active if entry[0] > lo]
            for _, other_side, other in active:
                if other_side != side:
                    ra, rb = find(other), find(row)
                    if ra != rb:
                        parent[max(ra, rb)] = min(ra, rb)
            active.append((hi, side, row))
    return {row: find(row) for row in parent}


def merge_polygon_group(src: LayerArrays, edge: int) -> tuple[LayerArrays, list[list[int]]] | None:
    """The pieces of one group (rows in the order of the tiles) merged as `join_layer` merges
    a group: the polygons, each of the kind of the group's first piece, and per polygon its
    pieces (rows of `src`); None when the union fails or gives an invalid ring."""
    result = _merge_group(src, list(range(src.feature_count)), edge)
    if result is None:
        return None
    count = len(result.owners)
    layer = LayerArrays(
        code=src.code,
        block=np.zeros(count, dtype=np.int64),
        kind=np.full(count, int(src.kind[0]), dtype=np.int64),
        part_offsets=offsets_from_counts(result.ring_counts),
        vertex_offsets=offsets_from_counts(result.vertex_counts),
        x=result.x,
        y=result.y,
        roles=result.roles,
    )
    return layer, result.owners


def _join_polygons(
    src: LayerArrays, tile_i: np.ndarray, tile_j: np.ndarray, edge: int
) -> JoinedLayer:
    if src.columns or src.lists:
        raise CitybakeError(
            f"layer {LAYER_NAMES.get(src.code, src.code)} has columns the join cannot merge"
        )
    found = border_edges(src, tile_i, tile_j, edge)
    union = _UnionFind(src.feature_count)
    by_line: dict[tuple[int, int, int], list[tuple[int, int, int, int]]] = defaultdict(list)
    for axis, line, kind, lo, hi, side, row in found:
        by_line[(axis, line, kind)].append((lo, hi, side, row))
    for key in sorted(by_line):
        active: list[tuple[int, int, int]] = []  # (to, side, row)
        for lo, hi, side, row in sorted(by_line[key]):
            active = [entry for entry in active if entry[0] > lo]
            for _, other_side, other in active:
                if other_side != side:
                    union.union(other, row)
            active.append((hi, side, row))
    groups: dict[int, list[int]] = defaultdict(list)
    for row in range(src.feature_count):
        groups[union.find(row)].append(row)
    copied: list[int] = []
    merged: list[_Merged] = []
    kinds: list[int] = []
    failed = 0
    pieces_merged = 0
    for root in sorted(groups):
        rows = groups[root]
        if len(rows) == 1:
            copied.append(rows[0])
            continue
        result = _merge_group(src, rows, edge)
        if result is None:
            failed += 1
            copied += rows
            continue
        merged.append(result)
        kinds += [int(src.kind[rows[0]])] * len(result.owners)
        pieces_merged += len(rows)
    copied.sort()
    out = [take_layer(src, np.array(copied, dtype=np.int64))]
    pieces = [[r] for r in copied]
    if merged:
        ring_counts = np.concatenate([m.ring_counts for m in merged])
        out.append(
            LayerArrays(
                code=src.code,
                block=np.zeros(len(kinds), dtype=np.int64),
                kind=np.array(kinds, dtype=np.int64),
                part_offsets=offsets_from_counts(ring_counts),
                vertex_offsets=offsets_from_counts(
                    np.concatenate([m.vertex_counts for m in merged])
                ),
                x=np.concatenate([m.x for m in merged]),
                y=np.concatenate([m.y for m in merged]),
                roles=np.concatenate([m.roles for m in merged]),
            )
        )
        pieces += [owners for m in merged for owners in m.owners]
    layer = concat_layers(src.code, out)
    figures = {
        "features_in_tiles": src.feature_count,
        "pieces_on_shared_borders": pieces_merged,
        "groups_merged": len(merged),
        "polygons_from_merges": sum(len(m.owners) for m in merged),
        "groups_kept_unmerged": failed,
        "copied": len(copied),
        "written": layer.feature_count,
    }
    return JoinedLayer(layer, pieces, figures)


# ------------------------------------------------------------------------------- the join


def join_layer(
    code: int, tile_layers: Sequence[tuple[Tile, LayerArrays]], edge: int, unit_m: float
) -> JoinedLayer:
    """One layer of a set joined from its tiles, given in the set's order with each tile's
    (i, j); the input rows are numbered over the tiles in that order, then by row. `edge` is
    the tile edge in units, `unit_m` the coordinate unit in metres."""
    layers = [layer for _, layer in tile_layers]
    src = concat_layers(code, layers)
    if code in BUILDING_LAYERS or code in POINT_LAYERS:
        figures = {
            "features_in_tiles": src.feature_count,
            "written": src.feature_count,
        }
        return JoinedLayer(src, [[n] for n in range(src.feature_count)], figures)
    if code in LINE_LAYERS:
        return _Lines(src, unit_m).join()
    if code in POLYGON_LAYERS:
        tile_i = np.concatenate(
            [np.full(layer.feature_count, tile[0], dtype=np.int64) for tile, layer in tile_layers]
            or [np.zeros(0, dtype=np.int64)]
        )
        tile_j = np.concatenate(
            [np.full(layer.feature_count, tile[1], dtype=np.int64) for tile, layer in tile_layers]
            or [np.zeros(0, dtype=np.int64)]
        )
        return _join_polygons(src, tile_i, tile_j, edge)
    raise CitybakeError(f"no join rule for layer code {code}")


def block_keys(
    layer: LayerArrays, grid: BlockGrid
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Per feature of a joined layer its block (the whole-map block for one wider or taller
    than a block) and the keys of the format's order, each the feature's own: whether it
    lies in the whole-map block, the block's Morton code, the Morton code inside the block.
    Sorting by these and then by the ties of `in_blocks` gives `in_blocks`' order."""
    geometry = FlatGeometry(
        source_index=np.arange(layer.feature_count, dtype=np.int64),
        part_offsets=np.asarray(layer.part_offsets, dtype=np.int64),
        vertex_offsets=np.asarray(layer.vertex_offsets, dtype=np.int64),
        x=np.asarray(layer.x, dtype=np.int64),
        y=np.asarray(layer.y, dtype=np.int64),
        roles=np.asarray(layer.roles, dtype=np.uint8),
    )
    index, bx, by, cx, cy = assign_blocks(geometry, grid, layer.code in WHOLE_MAP_LAYERS)
    whole, code, local = order_keys(index, bx, by, cx, cy, grid)
    return np.asarray(index, dtype=np.int64), whole, code, local


def in_blocks(
    layer: LayerArrays, grid: BlockGrid, ties: np.ndarray
) -> tuple[LayerArrays, np.ndarray]:
    """A joined layer in the format's order, each feature in its block (the whole-map block
    for one wider or taller than a block), ties broken by `ties`; and the order taken."""
    geometry = FlatGeometry(
        source_index=np.arange(layer.feature_count, dtype=np.int64),
        part_offsets=np.asarray(layer.part_offsets, dtype=np.int64),
        vertex_offsets=np.asarray(layer.vertex_offsets, dtype=np.int64),
        x=np.asarray(layer.x, dtype=np.int64),
        y=np.asarray(layer.y, dtype=np.int64),
        roles=np.asarray(layer.roles, dtype=np.uint8),
    )
    index, bx, by, cx, cy = assign_blocks(geometry, grid, layer.code in WHOLE_MAP_LAYERS)
    order = sort_order(index, bx, by, cx, cy, grid, np.asarray(ties, dtype=np.int64))
    out = take_layer(layer, order)
    out.block = np.asarray(index, dtype=np.int64)[order]
    return out, order


CODES = (*BUILDING_LAYERS, *LINE_LAYERS, *POLYGON_LAYERS, *POINT_LAYERS)
"""Every layer code the join takes."""
