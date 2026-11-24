"""The ground grid of an area from elevation tiles: Web Mercator tile arithmetic and the
sampling of the grid's points. No file or network access: tiles arrive as arrays.

Each grid point (i, j) lies at x = i * cell, y = j * cell on the area's local plane and is
mapped back to longitude and latitude by the plane's affine inverse, then to a pixel
position in Web Mercator at a level's zoom. Its height is the bilinear mix of the four
pixel centres around it; a level with no data at any of the four leaves the point to the
next level. A point no level covers gets height 0 and source 0.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np

from citybake.errors import CitybakeError
from citybake.projection import LocalProjection

MAX_LATITUDE = 85.0511287798066


def tile_xy(lon: float, lat: float, zoom: int) -> tuple[int, int]:
    """The tile of zoom `zoom` holding a point."""
    n = 1 << zoom
    x = math.floor((lon + 180.0) / 360.0 * n)
    lat = max(-MAX_LATITUDE, min(MAX_LATITUDE, lat))
    y = math.floor((1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n)
    return min(max(x, 0), n - 1), min(max(y, 0), n - 1)


def tile_range(
    box: tuple[float, float, float, float], zoom: int, margin_m: float
) -> tuple[int, int, int, int]:
    """First and last tile x and y of zoom `zoom` covering a box widened by `margin_m`."""
    west, south, east, north = box
    projection = LocalProjection.for_box(west, south, east, north)
    dlon = margin_m / projection.m_x
    dlat = margin_m / projection.m_y
    x0, y0 = tile_xy(west - dlon, north + dlat, zoom)
    x1, y1 = tile_xy(east + dlon, south - dlat, zoom)
    return x0, x1, y0, y1


def pixel_position(
    lon: np.ndarray, lat: np.ndarray, zoom: int, tile_px: int
) -> tuple[np.ndarray, np.ndarray]:
    """Global pixel coordinates at a zoom, measured so that pixel (i, j) has its centre at
    (i, j): x grows east, y grows south."""
    scale = float(tile_px << zoom)
    gx = (lon + 180.0) / 360.0 * scale - 0.5
    lat = np.clip(lat, -MAX_LATITUDE, MAX_LATITUDE)
    gy = (1.0 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2.0 * scale - 0.5
    return gx, gy


@dataclass
class Level:
    """The tiles of one zoom of one source: `tiles` maps (x, y) to a square array of
    heights in metres, NaN where the tile has no data. `source` is the point's source
    index for the whole level, or None when `coverage` gives it per zoom-12 tile."""

    zoom: int
    tile_px: int
    tiles: Mapping[tuple[int, int], np.ndarray]
    source: int | None = None
    name: str = ""


@dataclass
class GridResult:
    heights: np.ndarray  # height units, points_y rows of points_x points, south row first
    sources: np.ndarray  # 0 for none, else source index
    figures: dict[str, object] = field(default_factory=dict)


def sample_level(lon: np.ndarray, lat: np.ndarray, level: Level) -> np.ndarray:
    """Bilinear heights of the points from one level; NaN where any of the four pixels
    around a point is missing or holds no data."""
    px = level.tile_px
    gx, gy = pixel_position(lon, lat, level.zoom, px)
    ix = np.floor(gx).astype(np.int64)
    iy = np.floor(gy).astype(np.int64)
    fx = gx - ix
    fy = gy - iy
    corners = np.empty((4, len(lon)), dtype=np.float64)
    for corner, (dx, dy) in enumerate(((0, 0), (1, 0), (0, 1), (1, 1))):
        cx = ix + dx
        cy = iy + dy
        tx = cx // px
        ty = cy // px
        values = np.full(len(lon), np.nan)
        keys = tx * (1 << 31) + ty
        order = np.argsort(keys, kind="stable")
        sorted_keys = keys[order]
        starts = np.flatnonzero(np.r_[True, sorted_keys[1:] != sorted_keys[:-1]])
        ends = np.r_[starts[1:], len(order)]
        for start, end in zip(starts.tolist(), ends.tolist(), strict=True):
            which = order[start:end]
            tile = level.tiles.get((int(tx[which[0]]), int(ty[which[0]])))
            if tile is None:
                continue
            values[which] = tile[cy[which] - ty[which[0]] * px, cx[which] - tx[which[0]] * px]
        corners[corner] = values
    top = corners[0] * (1 - fx) + corners[1] * fx
    bottom = corners[2] * (1 - fx) + corners[3] * fx
    return top * (1 - fy) + bottom * fy


def round_units(metres: np.ndarray, unit_m: float) -> np.ndarray:
    """Metres to whole units, halves away from zero."""
    scaled = metres / unit_m
    return (np.sign(scaled) * np.floor(np.abs(scaled) + 0.5)).astype(np.int64)


def grid_points(width_m: float, height_m: float, cell_m: float) -> tuple[int, int]:
    """Points across and up: enough to reach the box's east and north edges."""
    return math.ceil(width_m / cell_m - 1e-9) + 1, math.ceil(height_m / cell_m - 1e-9) + 1


def build_grid(
    projection: LocalProjection,
    cell_m: float,
    unit_m: float,
    levels: Sequence[Level | Callable[[], Level]],
    coverage: Mapping[tuple[int, int], int] | None = None,
) -> GridResult:
    """The grid of an area from its levels, finest first; a level may be given as a
    function that loads it, so that only one level's tiles are held at a time. `coverage`
    maps zoom-12 tiles to the source index of points in them, for levels whose `source`
    is None."""
    if not levels:
        raise CitybakeError("no elevation level to build the grid from")
    points_x, points_y = grid_points(projection.width_m, projection.height_m, cell_m)
    xs = np.arange(points_x, dtype=np.float64) * cell_m
    ys = np.arange(points_y, dtype=np.float64) * cell_m
    lon_row = projection.west + xs / projection.m_x
    lat_col = projection.south + ys / projection.m_y
    lon = np.tile(lon_row, points_y)
    lat = np.repeat(lat_col, points_x)
    heights = np.full(lon.shape, np.nan)
    sources = np.zeros(lon.shape, dtype=np.int64)
    per_level: dict[str, int] = {}
    open_points = np.arange(len(lon))
    for item in levels:
        if not len(open_points):
            break
        level = item() if callable(item) else item
        values = sample_level(lon[open_points], lat[open_points], level)
        found = np.isfinite(values)
        taken = open_points[found]
        heights[taken] = values[found]
        if level.source is not None:
            sources[taken] = level.source
        else:
            if coverage is None:
                raise CitybakeError(f"level {level.name} needs the coverage of its sources")
            gx, gy = pixel_position(lon[taken], lat[taken], 12, 1)
            tx = np.floor(gx + 0.5).astype(np.int64)
            ty = np.floor(gy + 0.5).astype(np.int64)
            keys = tx * (1 << 31) + ty
            unique, inverse = np.unique(keys, return_inverse=True)
            index = np.array(
                [coverage.get((int(k >> 31), int(k & ((1 << 31) - 1))), 0) for k in unique],
                dtype=np.int64,
            )
            sources[taken] = index[inverse] if len(unique) else 0
        per_level[level.name or f"z{level.zoom}"] = int(found.sum())
        open_points = open_points[~found]
    # a height whose zoom-12 tile lists no source cannot be credited: it counts as no data
    unlisted = (sources == 0) & ~np.isnan(heights)
    missing = np.isnan(heights) | unlisted
    heights[missing] = 0.0
    units = round_units(heights, unit_m)
    units[missing] = 0
    sources[missing] = 0
    return GridResult(
        heights=units.reshape(points_y, points_x),
        sources=sources.reshape(points_y, points_x),
        figures={
            "points_x": points_x,
            "points_y": points_y,
            "points_by_level": per_level,
            "points_without_data": int(missing.sum()),
            "points_with_data_but_no_listed_source": int(unlisted.sum()),
        },
    )
