"""A layer's whole features through the tile rules, for the layer tests: the merge of polygons
and the cut of lines happen in the tiles (`citybake.tiles`), so a test of a layer that merges
or cuts bakes it into tiles of the layer's own projection."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import shapely
from shapely.geometry import Polygon

from citybake.layers.base import LayerOutput, RawLayer
from citybake.pipeline import area_layer
from citybake.projection import AreaProjection
from citybake.tiles import TileGrid, TileResult, cut_area
from citymap import LayerArrays

UNIT = 0.1


def grid_of(projection: AreaProjection, size_m: float = 10_000.0) -> TileGrid:
    """The tile grid of a projection's system: tiles of `size_m` counted from its origin."""
    return TileGrid(projection.tm, size_m, UNIT)


def in_tiles(
    out: LayerOutput,
    raw: RawLayer,
    projection: AreaProjection,
    size_m: float = 10_000.0,
    tiles: Sequence[tuple[int, int]] = ((0, 0),),
) -> list[TileResult]:
    """The layer's features in the given tiles (by default the one tile of 10 km at the
    projection's origin, which holds a test box)."""
    layer, _ = area_layer(out, raw)
    if layer.layer.feature_count == 0:
        return cut_area(grid_of(projection, size_m), [], tiles)
    return cut_area(grid_of(projection, size_m), [layer], tiles)


def one_tile(out: LayerOutput, raw: RawLayer, projection: AreaProjection) -> TileResult:
    (tile,) = in_tiles(out, raw, projection)
    return tile


def layer_in(tile: TileResult, code: int) -> LayerArrays | None:
    return next((layer for layer in tile.layers if layer.code == code), None)


def polygons(layer: LayerArrays | None) -> list[Polygon]:
    """A polygon layer of a tile as Shapely polygons in metres."""
    if layer is None:
        return []
    out: list[Polygon] = []
    for f in range(layer.feature_count):
        rings = []
        for p in range(int(layer.part_offsets[f]), int(layer.part_offsets[f + 1])):
            a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
            rings.append(np.column_stack([layer.x[a:b], layer.y[a:b]]) * UNIT)
        out.append(Polygon(rings[0], rings[1:]))
    return out


def area_of(layer: LayerArrays | None) -> float:
    return float(sum(shapely.area(p) for p in polygons(layer)))
