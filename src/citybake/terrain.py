"""The ground grid of an area from elevation tiles: Web Mercator tile arithmetic and the
sampling of the grid's points. No file or network access: tiles arrive as arrays.

Each grid point (i, j) lies at x = i * cell, y = j * cell metres from the origin of the
area's coordinate system, from the first point on or before the extent's south-west corner
to the first on or beyond its north-east corner. It is mapped to longitude and latitude by
the inverse transverse Mercator of the area, then to a pixel position in Web Mercator at a
level's zoom, with the project's own functions (`citybake.ieeemath`). Its height is the
bilinear mix of the four pixel centres around it; a level with no data at any of the four
leaves the point to the next level. A point no level covers gets height 0 and source 0.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np

from citybake import ieeemath
from citybake.errors import CitybakeError
from citybake.projection import AreaProjection
from citybake.spans import DEGREE, WGS84_A, WGS84_E2
from citymap.terrain import grid_over

MAX_LATITUDE = 85.0511287798066
TWO_PI = 6.283185307179586  # the double nearest to 2 pi


def mercator_fraction(lat: np.ndarray) -> np.ndarray:
    """The Web Mercator y of a latitude as a fraction of the world from the north edge:
    1/2 - atanh(sin phi) / (2 pi), which is 1/2 - asinh(tan phi) / (2 pi), on our math."""
    phi = np.clip(np.asarray(lat, dtype=np.float64), -MAX_LATITUDE, MAX_LATITUDE) * DEGREE
    return 0.5 - ieeemath.atanh(ieeemath.sin(phi)) / TWO_PI


def tile_xy(lon: float, lat: float, zoom: int) -> tuple[int, int]:
    """The tile of zoom `zoom` holding a point."""
    n = 1 << zoom
    x = math.floor((lon + 180.0) / 360.0 * n)
    y = math.floor(float(mercator_fraction(np.array(lat))) * n)
    return min(max(x, 0), n - 1), min(max(y, 0), n - 1)


def metres_per_degree(lat: float) -> tuple[float, float]:
    """Metres per degree of longitude and of latitude at a latitude, from the WGS84 radii of
    curvature there, on our math."""
    phi = np.array(lat) * DEGREE
    sin = ieeemath.sin(phi)
    w = np.sqrt(1.0 - WGS84_E2 * sin * sin)
    prime = WGS84_A / w
    meridian = WGS84_A * (1.0 - WGS84_E2) / (w * w * w)
    return float(prime * ieeemath.cos(phi) * DEGREE), float(meridian * DEGREE)


def tile_range(
    box: tuple[float, float, float, float], zoom: int, margin_m: float
) -> tuple[int, int, int, int]:
    """First and last tile x and y of zoom `zoom` covering a box widened by `margin_m`."""
    west, south, east, north = box
    m_x, m_y = metres_per_degree((south + north) / 2)
    dlon = margin_m / m_x
    dlat = margin_m / m_y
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
    gy = mercator_fraction(lat) * scale - 0.5
    return gx, gy


class FetchTooSmall(CitybakeError):
    """A grid point needs a tile that the fetch neither stored nor recorded as absent."""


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
    asked: frozenset[tuple[int, int]] | None = None  # tiles the fetch asked for; None: unchecked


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
            key = (int(tx[which[0]]), int(ty[which[0]]))
            if level.asked is not None and key not in level.asked:
                raise FetchTooSmall(
                    f"level {level.name or level.zoom} needs tile {level.zoom}/{key[0]}/{key[1]}, "
                    "which the fetch did not ask for"
                )
            tile = level.tiles.get(key)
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


@dataclass
class LevelSource:
    """One level whose tiles are loaded on demand: `load(keys)` gives the arrays of the
    tiles asked for that exist (a missing key means the fetch recorded it as absent)."""

    zoom: int
    tile_px: int
    load: Callable[[Sequence[tuple[int, int]]], Mapping[tuple[int, int], np.ndarray]]
    source: int | None = None
    name: str = ""
    asked: frozenset[tuple[int, int]] | None = None


def needed_tiles(
    lon: np.ndarray, lat: np.ndarray, zoom: int, tile_px: int
) -> list[tuple[int, int]]:
    """The tiles of a zoom that the bilinear sampling of the points reads (the four pixels
    around each point), sorted."""
    if not len(lon):
        return []
    gx, gy = pixel_position(lon, lat, zoom, tile_px)
    ix = np.floor(gx).astype(np.int64)
    iy = np.floor(gy).astype(np.int64)
    keys: set[tuple[int, int]] = set()
    for dx in (0, 1):
        for dy in (0, 1):
            tx = (ix + dx) // tile_px
            ty = (iy + dy) // tile_px
            pairs = np.unique(np.stack([tx, ty], axis=1), axis=0)
            keys.update((int(a), int(b)) for a, b in pairs)
    return sorted(keys)


def sample_points(
    inverse: Callable[[np.ndarray, np.ndarray], tuple[np.ndarray, np.ndarray]],
    points_i: np.ndarray,
    points_j: np.ndarray,
    cell_m: float,
    unit_m: float,
    levels: Sequence[LevelSource],
    coverage: Mapping[tuple[int, int], int] | None = None,
) -> GridResult:
    """Heights and sources of grid points given by their whole indices (I, J) from the
    system's origin: each point at x = I * cell, y = J * cell, mapped by `inverse` to degrees
    and sampled from the levels, finest first, as `build_grid` does. Every step works on each
    point alone, so a point gets the same bits whichever other points are sampled with it.
    Each level loads only the tiles its open points read. `figures` holds the points per
    level and the most elevation tiles held at once."""
    if not levels:
        raise CitybakeError("no elevation level to sample the points from")
    xs = np.asarray(points_i, dtype=np.int64).astype(np.float64) * cell_m
    ys = np.asarray(points_j, dtype=np.int64).astype(np.float64) * cell_m
    lon, lat = inverse(xs, ys)
    heights = np.full(lon.shape, np.nan)
    sources = np.zeros(lon.shape, dtype=np.int64)
    per_level: dict[str, int] = {}
    source_levels: dict[str, dict[int, int]] = {}
    tiles_loaded: dict[str, int] = {}
    held = 0
    open_points = np.arange(len(lon))
    for spec in levels:
        if not len(open_points):
            break
        keys = needed_tiles(lon[open_points], lat[open_points], spec.zoom, spec.tile_px)
        if spec.asked is not None:
            for key in keys:
                if key not in spec.asked:
                    raise FetchTooSmall(
                        f"level {spec.name or spec.zoom} needs tile {spec.zoom}/{key[0]}/{key[1]}, "
                        "which the fetch did not ask for"
                    )
        tiles = spec.load(keys)
        held = max(held, len(tiles))
        tiles_loaded[spec.name or f"z{spec.zoom}"] = len(tiles)
        level = Level(spec.zoom, spec.tile_px, tiles, spec.source, spec.name, None)
        values = sample_level(lon[open_points], lat[open_points], level)
        del tiles, level
        found = np.isfinite(values)
        taken = open_points[found]
        heights[taken] = values[found]
        if spec.source is not None:
            sources[taken] = spec.source
        else:
            if coverage is None:
                raise CitybakeError(f"level {spec.name} needs the coverage of its sources")
            sources[taken] = coverage_sources(lon[taken], lat[taken], coverage)
        per_level[spec.name or f"z{spec.zoom}"] = int(found.sum())
        listed, counted = np.unique(sources[taken], return_counts=True)
        source_levels[spec.name or f"z{spec.zoom}"] = {
            int(s): int(n) for s, n in zip(listed.tolist(), counted.tolist(), strict=True) if s > 0
        }
        open_points = open_points[~found]
    unlisted = (sources == 0) & ~np.isnan(heights)
    missing = np.isnan(heights) | unlisted
    heights[missing] = 0.0
    units = round_units(heights, unit_m)
    units[missing] = 0
    sources[missing] = 0
    return GridResult(
        heights=units,
        sources=sources,
        figures={
            "points_by_level": per_level,
            "points_by_level_and_source": source_levels,
            "points_without_data": int(missing.sum()),
            "points_with_data_but_no_listed_source": int(unlisted.sum()),
            "tiles_loaded": tiles_loaded,
            "tiles_held_at_most": held,
        },
    )


def zoom12_tiles(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """The zoom-12 tile (x, y) of every point, as rows of an int64 array."""
    gx, gy = pixel_position(lon, lat, 12, 1)
    return np.stack(
        [np.floor(gx + 0.5).astype(np.int64), np.floor(gy + 0.5).astype(np.int64)], axis=1
    )


def coverage_sources(
    lon: np.ndarray, lat: np.ndarray, coverage: Mapping[tuple[int, int], int]
) -> np.ndarray:
    """The source index each point's zoom-12 tile gives (0 where it lists none)."""
    if not len(lon):
        return np.zeros(0, dtype=np.int64)
    tiles = zoom12_tiles(lon, lat)
    unique, inverse = np.unique(tiles, axis=0, return_inverse=True)
    index = np.array([coverage.get((int(x), int(y)), 0) for x, y in unique], dtype=np.int64)
    return index[inverse.reshape(-1)]


def build_grid(
    projection: AreaProjection,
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
    i0, j0, points_x, points_y = grid_over(projection.extent, cell_m)
    xs = (i0 + np.arange(points_x, dtype=np.float64)) * cell_m
    ys = (j0 + np.arange(points_y, dtype=np.float64)) * cell_m
    lon, lat = projection.inverse(np.tile(xs, points_y), np.repeat(ys, points_x))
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
            "first_point": [i0, j0],
            "points_x": points_x,
            "points_y": points_y,
            "points_by_level": per_level,
            "points_without_data": int(missing.sum()),
            "points_with_data_but_no_listed_source": int(unlisted.sum()),
        },
    )
