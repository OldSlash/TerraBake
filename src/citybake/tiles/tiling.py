"""An area's baked features to tiles, every layer ready for the writer.

What each layer does at a tile's edge:

- buildings (code 1) and infrastructure (code 11): whole and once, in the tile owning the centre
  of their bounding box (half the sum of the extremes rounded down, as for blocks); a feature may
  reach past its tile, and each tile reports the largest such overhang in units, the buildings'
  and, when an infrastructure layer is given, the infrastructure's apart;
- segments, water lines and walls (codes 2, 4, 7): cut at every border (`citybake.tiles.cut`);
- water areas, green areas and land use (codes 3, 5, 8): clipped to the tile, merged (water
  areas all together, green areas and land use per kind) and simplified with the border kept
  (`citybake.tiles.clip`);
- trees, road points and terrain points (codes 6, 9, 10): unchanged, in the tile owning
  their vertex.

A tile holds one block, index 0. Its features follow the Morton curve of their box centre
counted from the tile's corner (`citybake.blocks.morton`), ties broken by Overture id and then
by distance along the line. Every line layer of a tile carries the four line piece columns
(`line_key`, `piece_start_dm`, `cut_start`, `cut_end`); the key and distance are null on a line
that was not cut. A tile of the area that holds no feature has no layer. The header of a tile
holds nothing that depends on the area it was baked for. Strip borders cut nothing: in grid
mode a strip's tiles are cut like any tiles of one system.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from citybake.blocks import box_extents, morton
from citybake.errors import CitybakeError
from citybake.geometry import FlatGeometry, take_features
from citybake.graph import NODE, NODE_KEY, number_nodes
from citybake.tiles.clip import AreaPolygons, clip_tile
from citybake.tiles.cut import LinePieces, check_coordinates, cut_lines
from citybake.tiles.grid import TileGrid
from citymap import LayerArrays, ListValues
from citymap.schema import INFRASTRUCTURE, LAYER_NAMES, PIECE_NAMES

BUILDING_LAYERS = (1, 11)  # whole features by the centre of their box: buildings, infrastructure
LINE_LAYERS = (2, 4, 7)
POLYGON_LAYERS = {3: False, 5: True, 8: True}  # code: merged per kind (else all together)
POINT_LAYERS = (6, 9, 10)

Tile = tuple[int, int]


@dataclass
class AreaLayer:
    """One layer of an area's features as the tile rules take them: the layer in whole units
    of the grid's system (its `block` is not read), the Overture id of every feature, for
    the polygon layers the layer's simplification tolerance in metres, and for the line
    layers each vertex's position in metres along its line before simplification and
    rounding (None: the stored vertices are the line). Lines come simplified, rounded and
    cleaned whole, with their spans and heights; polygons rounded at full detail and
    repaired, unsimplified; buildings and points finished."""

    layer: LayerArrays
    ids: Sequence[str]
    tolerance_m: float = 0.0
    along: np.ndarray | None = None

    @property
    def code(self) -> int:
        return self.layer.code


@dataclass
class TileResult:
    """One tile: its i and j, its layers in the writer's form (by code, only layers holding a
    feature, every feature in block 0), per layer name the Overture id standing for each row
    and the input features each row holds (the rows a polygon was merged from), the largest
    distance in units by which a building reaches past the tile's square, and per polygon
    layer the polygons kept unsimplified, those dropped as invalid and the kinds kept
    unmerged (`citybake.tiles.clip.merge_pieces`)."""

    i: int
    j: int
    layers: list[LayerArrays] = field(default_factory=list)
    ids: dict[str, list[str]] = field(default_factory=dict)
    sources: dict[str, list[list[int]]] = field(default_factory=dict)
    overhang: int = 0
    polygons: dict[str, dict[str, int]] = field(default_factory=dict)
    infrastructure_overhang: int | None = None  # None: no infrastructure layer was given


@dataclass
class _Rows:
    """Rows of one layer bound for one tile, in any order."""

    code: int
    geometry: FlatGeometry
    kind: np.ndarray
    columns: dict[str, np.ndarray]
    lists: dict[str, ListValues]
    nulls: dict[str, np.ndarray]
    ids: np.ndarray  # str
    distance: np.ndarray  # int64, 0 where there is none
    sources: list[list[int]]


def _flat(
    part_offsets: np.ndarray,
    vertex_offsets: np.ndarray,
    x: np.ndarray,
    y: np.ndarray,
    roles: np.ndarray,
) -> FlatGeometry:
    return FlatGeometry(
        source_index=np.arange(len(part_offsets) - 1, dtype=np.int64),
        part_offsets=np.asarray(part_offsets, dtype=np.int64),
        vertex_offsets=np.asarray(vertex_offsets, dtype=np.int64),
        x=np.asarray(x, dtype=np.int64),
        y=np.asarray(y, dtype=np.int64),
        roles=np.asarray(roles, dtype=np.uint8),
    )


def _layer_geometry(layer: LayerArrays) -> FlatGeometry:
    return _flat(layer.part_offsets, layer.vertex_offsets, layer.x, layer.y, layer.roles)


def _by_tile(tile_i: np.ndarray, tile_j: np.ndarray, wanted: set[Tile]) -> dict[Tile, np.ndarray]:
    """The rows of each wanted tile, in row order."""
    found: dict[Tile, np.ndarray] = {}
    if len(tile_i) == 0:
        return found
    order = np.lexsort((np.arange(len(tile_i)), tile_j, tile_i))
    si, sj = tile_i[order], tile_j[order]
    change = np.flatnonzero((si[1:] != si[:-1]) | (sj[1:] != sj[:-1])) + 1
    bounds = [0, *change.tolist(), len(order)]
    for a, b in zip(bounds[:-1], bounds[1:], strict=True):
        tile = (int(si[a]), int(sj[a]))
        if tile in wanted:
            found[tile] = order[a:b]
    return found


def _select(
    code: int,
    geometry: FlatGeometry,
    rows: np.ndarray,
    kind: np.ndarray,
    columns: Mapping[str, np.ndarray],
    lists: Mapping[str, ListValues],
    ids: np.ndarray,
) -> _Rows:
    """Whole features of a layer at `rows`, with their columns and lists."""
    return _Rows(
        code=code,
        geometry=take_features(geometry, rows),
        kind=np.asarray(kind)[rows],
        columns={name: np.asarray(values)[rows] for name, values in columns.items()},
        lists={name: values.take(rows) for name, values in lists.items()},
        nulls={},
        ids=ids[rows],
        distance=np.zeros(len(rows), dtype=np.int64),
        sources=[[int(r)] for r in rows.tolist()],
    )


# ------------------------------------------------------------------------- per layer


def _buildings(
    area: AreaLayer, grid: TileGrid, wanted: set[Tile]
) -> tuple[dict[Tile, _Rows], dict[Tile, int]]:
    """Buildings by the tile owning their box centre; and per tile the largest overhang."""
    layer = area.layer
    geometry = _layer_geometry(layer)
    cx, cy, _, _ = box_extents(geometry)
    ti, tj = grid.tile_of(cx, cy)
    ids = np.array([str(v) for v in area.ids], dtype=str)
    out: dict[Tile, _Rows] = {}
    overhang: dict[Tile, int] = {}
    for tile, rows in _by_tile(ti, tj, wanted).items():
        selected = _select(layer.code, geometry, rows, layer.kind, layer.columns, layer.lists, ids)
        out[tile] = selected
        overhang[tile] = _overhang(selected.geometry, grid.square(*tile))
    return out, overhang


def _overhang(geometry: FlatGeometry, square: tuple[int, int, int, int]) -> int:
    """The largest distance by which any feature reaches past the square, 0 when none does."""
    if geometry.vertex_count == 0:
        return 0
    west, south, east, north = square
    past = max(
        west - int(geometry.x.min()),
        int(geometry.x.max()) - east,
        south - int(geometry.y.min()),
        int(geometry.y.max()) - north,
    )
    return max(past, 0)


def _points(area: AreaLayer, grid: TileGrid, wanted: set[Tile]) -> dict[Tile, _Rows]:
    """Points by the tile owning their vertex."""
    layer = area.layer
    geometry = _layer_geometry(layer)
    first = geometry.vertex_offsets[geometry.part_offsets[:-1]]
    ti, tj = grid.tile_of(geometry.x[first], geometry.y[first])
    ids = np.array([str(v) for v in area.ids], dtype=str)
    return {
        tile: _select(layer.code, geometry, rows, layer.kind, layer.columns, layer.lists, ids)
        for tile, rows in _by_tile(ti, tj, wanted).items()
    }


def _lines(area: AreaLayer, grid: TileGrid, wanted: set[Tile]) -> dict[Tile, _Rows]:
    """Lines cut at every border, one row per piece of a cut line."""
    layer = area.layer
    given = [name for name in PIECE_NAMES if name in layer.columns]
    if given:
        raise CitybakeError(
            f"layer {LAYER_NAMES.get(layer.code, layer.code)} already holds {', '.join(given)}"
        )
    pieces: LinePieces = cut_lines(layer, area.ids, grid.edge, grid.unit_m, area.along)
    geometry = _flat(
        pieces.part_offsets,
        pieces.vertex_offsets,
        pieces.x,
        pieces.y,
        np.zeros(int(pieces.part_offsets[-1]), dtype=np.uint8),
    )
    ids = np.array([str(area.ids[s]) for s in pieces.source.tolist()], dtype=str)
    columns = {name: np.asarray(values)[pieces.source] for name, values in layer.columns.items()}
    columns["line_key"] = pieces.key.astype(np.uint64)
    columns["piece_start_dm"] = pieces.start_dm.astype(np.uint32)
    columns["cut_start"] = pieces.cut_start.astype(np.uint8)
    columns["cut_end"] = pieces.cut_end.astype(np.uint8)
    out: dict[Tile, _Rows] = {}
    for tile, rows in _by_tile(pieces.tile_i, pieces.tile_j, wanted).items():
        selected = _select(
            layer.code,
            geometry,
            rows,
            np.asarray(layer.kind)[pieces.source],
            columns,
            pieces.lists,
            ids,
        )
        uncut = ~pieces.cut[rows]
        selected.nulls = {"line_key": uncut.copy(), "piece_start_dm": uncut.copy()}
        selected.distance = pieces.start_dm[rows].astype(np.int64)
        selected.sources = [[int(s)] for s in pieces.source[rows].tolist()]
        out[tile] = selected
    return out


def _polygons(
    area: AreaLayer, grid: TileGrid, wanted: Iterable[Tile]
) -> tuple[dict[Tile, _Rows], dict[Tile, dict[str, int]]]:
    """Polygons clipped to each tile, merged and simplified there with the border kept."""
    layer = area.layer
    if layer.columns or layer.lists:
        raise CitybakeError(
            f"layer {LAYER_NAMES.get(layer.code, layer.code)} has columns the clip cannot merge"
        )
    polygons = AreaPolygons(
        kind=np.asarray(layer.kind, dtype=np.int64),
        part_offsets=np.asarray(layer.part_offsets, dtype=np.int64),
        vertex_offsets=np.asarray(layer.vertex_offsets, dtype=np.int64),
        x=np.asarray(layer.x, dtype=np.int64),
        y=np.asarray(layer.y, dtype=np.int64),
        roles=np.asarray(layer.roles, dtype=np.uint8),
        ids=[str(v) for v in area.ids],
    )
    tolerance = float(area.tolerance_m) * (1.0 / grid.unit_m)
    out: dict[Tile, _Rows] = {}
    counts: dict[Tile, dict[str, int]] = {}
    for tile in wanted:
        clipped = clip_tile(polygons, grid.square(*tile), tolerance, POLYGON_LAYERS[layer.code])
        counts[tile] = {
            "fallbacks": clipped.fallbacks,
            "dropped": clipped.dropped,
            "unmerged": clipped.unmerged,
        }
        if clipped.feature_count == 0:
            continue
        out[tile] = _Rows(
            code=layer.code,
            geometry=_flat(
                clipped.part_offsets, clipped.vertex_offsets, clipped.x, clipped.y, clipped.roles
            ),
            kind=clipped.kind,
            columns={},
            lists={},
            nulls={},
            ids=np.array(clipped.ids, dtype=str),
            distance=np.zeros(clipped.feature_count, dtype=np.int64),
            sources=clipped.sources,
        )
    return out, counts


# ------------------------------------------------------------------------- one tile


def _ordered(
    rows: _Rows, corner: tuple[int, int]
) -> tuple[LayerArrays, list[str], list[list[int]]]:
    """The rows in the tile's order, as the writer takes them: block 0, the Morton curve of
    the box centres counted from the tile's corner, ties by id, then by distance."""
    cx, cy, _, _ = box_extents(rows.geometry)
    local = morton(np.maximum(cx - corner[0], 0), np.maximum(cy - corner[1], 0))
    order = np.lexsort((rows.distance, rows.ids, local))
    geometry = take_features(rows.geometry, order)
    lists = {name: values.take(order) for name, values in rows.lists.items()}
    if NODE_KEY in lists:
        # the road graph: node keys become the tile's own node numbers, in order of first
        # appearance; the keys stay inside the bake
        lists[NODE] = number_nodes(lists.pop(NODE_KEY))
    layer = LayerArrays(
        code=rows.code,
        block=np.zeros(len(order), dtype=np.int64),
        kind=rows.kind[order],
        part_offsets=geometry.part_offsets,
        vertex_offsets=geometry.vertex_offsets,
        x=geometry.x,
        y=geometry.y,
        roles=geometry.roles,
        columns={name: values[order] for name, values in rows.columns.items()},
        lists=lists,
        nulls={name: values[order] for name, values in rows.nulls.items()},
    )
    return layer, rows.ids[order].tolist(), [rows.sources[n] for n in order.tolist()]


def _check(layers: Sequence[AreaLayer]) -> None:
    codes = [area.code for area in layers]
    if len(set(codes)) != len(codes):
        raise CitybakeError("a layer is given twice")
    known = {*BUILDING_LAYERS, *LINE_LAYERS, *POLYGON_LAYERS, *POINT_LAYERS}
    for area in layers:
        if area.code not in known:
            raise CitybakeError(f"no tile rule for layer code {area.code}")
        if len(area.ids) != area.layer.feature_count:
            raise CitybakeError(f"layer {LAYER_NAMES[area.code]} needs one Overture id per feature")
        check_coordinates(np.asarray(area.layer.x), np.asarray(area.layer.y))


def cut_area(
    grid: TileGrid, layers: Sequence[AreaLayer], tiles: Iterable[Tile]
) -> list[TileResult]:
    """The given tiles of an area (`citybake.tiles.grid.tiles_of_outline`), each with every
    layer in the writer's form, in the order the tiles are given. Each tile is baked whole
    from every feature given, wherever its tile; features in tiles not asked for are left
    out."""
    _check(layers)
    order = [(int(i), int(j)) for i, j in tiles]
    wanted = set(order)
    if len(wanted) != len(order):
        raise CitybakeError("a tile is asked for twice")
    per_layer: list[tuple[int, dict[Tile, _Rows]]] = []
    overhang: dict[Tile, int] = {}
    infrastructure_overhang: dict[Tile, int] | None = None
    polygon_counts: dict[Tile, dict[str, dict[str, int]]] = {tile: {} for tile in order}
    for area in sorted(layers, key=lambda a: a.code):
        code = area.code
        if code in BUILDING_LAYERS:
            rows, found = _buildings(area, grid, wanted)
            if code == INFRASTRUCTURE:
                infrastructure_overhang = found
            else:
                overhang = found
        elif code in LINE_LAYERS:
            rows = _lines(area, grid, wanted)
        elif code in POINT_LAYERS:
            rows = _points(area, grid, wanted)
        else:
            rows, counts = _polygons(area, grid, order)
            for tile, figures in counts.items():
                polygon_counts[tile][LAYER_NAMES[code]] = figures
        per_layer.append((code, rows))
    results: list[TileResult] = []
    for tile in order:
        result = TileResult(
            tile[0],
            tile[1],
            overhang=overhang.get(tile, 0),
            polygons=polygon_counts[tile],
            infrastructure_overhang=(
                None if infrastructure_overhang is None else infrastructure_overhang.get(tile, 0)
            ),
        )
        corner = grid.corner(*tile)
        for code, rows in per_layer:
            if tile not in rows:
                continue
            layer, ids, sources = _ordered(rows[tile], corner)
            result.layers.append(layer)
            result.ids[LAYER_NAMES[code]] = ids
            result.sources[LAYER_NAMES[code]] = sources
        results.append(result)
    return results


def tile_header(
    grid: TileGrid,
    i: int,
    j: int,
    *,
    release: str,
    license: str,
    attribution: str,
    tool: Mapping[str, Any],
    settings: Mapping[str, Any],
) -> dict[str, Any]:
    """The header fields of a tile file the writer needs: the unit, the tile edge as `block_m`,
    the grid's `system`, the tile's square in metres as `extent_m`, as `box` the smallest box in
    degrees holding its four corners, `block_min` [i, j], `blocks_x` 1, the `tile` object, and
    the release, licence, credit line, tool and settings the caller gives. No `area`: a grid
    tile's header is the same whichever area it was baked for."""
    return {
        "unit_m": grid.unit_m,
        "block_m": grid.size_m,
        "system": grid.system(),
        "extent_m": grid.extent_m(i, j),
        "box": grid.box(i, j),
        "block_min": [int(i), int(j)],
        "blocks_x": 1,
        "tile": grid.tile_entry(i, j),
        "release": release,
        "license": license,
        "attribution": attribution,
        "tool": dict(tool),
        "settings": dict(settings),
    }
