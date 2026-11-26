"""Tiles: the two tile grids and the rules per layer that turn an area's baked features into
tiles meeting exactly at their edges (`grid`, `cut`, `clip`, `tiling`). No file or network
access, like the rest of `citybake`."""

from citybake.tiles.cut import cut_point, line_key
from citybake.tiles.grid import (
    GRID,
    POINT,
    TileGrid,
    edge_units,
    grid_tiles,
    strip_of,
    strip_system,
    tiles_of_outline,
    tiles_of_units,
)
from citybake.tiles.tiling import AreaLayer, TileResult, cut_area, tile_header

__all__ = [
    "GRID",
    "POINT",
    "AreaLayer",
    "TileGrid",
    "TileResult",
    "cut_area",
    "cut_point",
    "edge_units",
    "grid_tiles",
    "line_key",
    "strip_of",
    "strip_system",
    "tile_header",
    "tiles_of_outline",
    "tiles_of_units",
]
