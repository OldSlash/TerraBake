"""What spacing an area's elevation data carries and which Mapterhorn zoom fits it: the pixel
of a zoom at a latitude, the zoom the terrain fetch chooses, and the spacing it recommends.
No file or network access.

The cosine of a pixel's size comes from `citybake.ieeemath`, so the choice is the same on
every system even where a pixel lies exactly on the bound.
"""

from __future__ import annotations

import math

from citybake import ieeemath
from citybake.spans import DEGREE, WGS84_A

TWO_PI = 6.283185307179586  # the double nearest to 2 pi
MAPTERHORN_TILE_PX = 512
GSI_TILE_PX = 256
STEP_M = 0.5  # a recommended spacing is a whole multiple of this


def pixel_m(zoom: int, lat: float, tile_px: int = MAPTERHORN_TILE_PX) -> float:
    """The edge of a pixel of a zoom at a latitude in degrees, in metres: the circumference
    2 pi R times cos(lat) over the pixels of the world, `tile_px` times 2^zoom."""
    return TWO_PI * WGS84_A * float(ieeemath.cos(lat * DEGREE)) / float(tile_px << zoom)


def nearest_equator(south: float, north: float) -> float:
    """The latitude of a box between `south` and `north` nearest the equator, where a pixel is
    largest: 0 when the box crosses it."""
    if south <= 0.0 <= north:
        return 0.0
    return min(abs(south), abs(north))


def chosen_zoom(
    cell_m: float,
    finest_m: float,
    lat: float,
    min_zoom: int,
    max_zoom: int,
    tile_px: int = MAPTERHORN_TILE_PX,
) -> int:
    """The coarsest zoom from `min_zoom` to `max_zoom` whose pixel at `lat` is at most half of
    the larger of the spacing and the finest source's resolution; `max_zoom` if none is."""
    bound = max(cell_m, finest_m) / 2.0
    for zoom in range(min_zoom, max_zoom + 1):
        if pixel_m(zoom, lat, tile_px) <= bound:
            return zoom
    return max_zoom


def data_resolution_m(resolution_m: float, pixel: float) -> float:
    """The finest spacing a source carries through tiles of a given pixel: the larger of its
    own resolution and the pixel."""
    return max(resolution_m, pixel)


def divides(edge_m: float, spacing_m: float) -> bool:
    """Whether a spacing divides the tile edge into a whole number of cells."""
    k = round(edge_m / spacing_m)
    return k >= 1 and abs(k * spacing_m - edge_m) <= 1e-9 * edge_m


def recommended_spacing_m(resolution_m: float, edge_m: float) -> float:
    """The smallest whole multiple of 0.5 m at or above a data resolution that divides the
    tile edge; the edge itself where no multiple does."""
    n = max(1, math.ceil(resolution_m / STEP_M - 1e-9))
    while n * STEP_M < edge_m:
        spacing = n * STEP_M
        if divides(edge_m, spacing):
            return spacing
        n += 1
    return edge_m
