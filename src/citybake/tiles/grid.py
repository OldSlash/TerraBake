"""The two tile grids: tiles of an anchor point, and tiles of the world's strips of 1°.

A tile grid is one transverse Mercator system (`citybake.projection.TransverseMercator`) and a
tile edge of n metres that is a whole number N of coordinate units. Tile (i, j) covers x from
i·N inclusive to (i+1)·N exclusive and y likewise, in units from the system's origin, x east
and y north; i and j may be negative. A point belongs to tile (⌊x / N⌋, ⌊y / N⌋), computed by
integer floor division, so a tile's west and south edges belong to it, its east and north edges
to its neighbours, and every corner to exactly one tile.

- Point mode: the system of an area's anchor (central meridian and origin at the anchor); the
  anchor is the corner shared by four tiles.
- Grid mode: strip k covers longitudes [k, k + 1) for k = −180 … 179, longitude 180 counting as
  −180. Its system is the anchor system at (k + 0.5°, 0°): central meridian k + 0.5°, origin on
  the equator. A strip's tiles are whole squares of its system and reach past its meridians;
  nothing is cut, joined or converted at a strip border.

The tiles of an area are the tiles whose square's interior meets the interior of the area's
outline (DE-9IM `T********`), found on the outline densified as the bake densifies (edges over
1 km divided in degrees), projected and rounded to units; in grid mode only the part of the
outline between the strip's meridians counts. Every tile is baked whole: which tiles exist
depends on the outline, what a tile holds does not.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, overload

import numpy as np
import numpy.typing as npt
import shapely

from citybake.errors import CitybakeError
from citybake.geometry import densify, round_half_away
from citybake.projection import TransverseMercator

POINT = "point"
GRID = "grid"
MODES = (POINT, GRID)

FIRST_STRIP = -180
LAST_STRIP = 179


def edge_units(size_m: float, unit_m: float) -> int:
    """The tile edge in coordinate units. The edge in metres is multiplied by 1 / unit, as
    `citybake.geometry.round_half_away` scales metres (1 / unit is an exact integer for 0.1,
    0.2 and 0.25 m), and must give a whole number of at least one unit; any other edge is
    refused, so that every tile border lies on the integer grid of the coordinates."""
    if not (isinstance(unit_m, int | float) and math.isfinite(unit_m) and unit_m > 0):
        raise CitybakeError(
            f"the coordinate unit must be a positive number of metres, not {unit_m}"
        )
    scaled = float(size_m) * (1.0 / float(unit_m))
    if not (math.isfinite(scaled) and scaled >= 1.0 and scaled == math.floor(scaled)):
        raise CitybakeError(
            f"the tile edge of {size_m} m is not a whole number of coordinate units of {unit_m} m"
        )
    return int(scaled)


@overload
def strip_of(lon: float) -> int: ...


@overload
def strip_of(lon: np.ndarray) -> np.ndarray: ...


def strip_of(lon: float | np.ndarray) -> int | np.ndarray:
    """The strip of a longitude in degrees: ⌊λ⌋, with 180 taken as −180. A number gives an
    int, an array an int64 array. Longitudes outside [−180, 180] are refused."""
    values = np.asarray(lon, dtype=np.float64)
    if not np.all(np.isfinite(values) & (values >= -180.0) & (values <= 180.0)):
        raise CitybakeError("a longitude for a strip must lie between -180 and 180 degrees")
    strips = np.floor(values).astype(np.int64)
    strips = np.where(strips == 180, FIRST_STRIP, strips)
    if isinstance(lon, int | float):
        return int(strips)
    return strips


def strip_system(strip: int) -> TransverseMercator:
    """The system of strip k: the transverse Mercator with central meridian k + 0.5° and
    origin on the equator on that meridian (WGS84, scale 1, no false origin)."""
    _check_strip(strip)
    return TransverseMercator(strip + 0.5, 0.0)


def _check_strip(strip: Any) -> None:
    if not (
        isinstance(strip, int | np.integer)
        and not isinstance(strip, bool)
        and FIRST_STRIP <= strip <= LAST_STRIP
    ):
        raise CitybakeError(
            f"a strip is a whole number from {FIRST_STRIP} to {LAST_STRIP}, not {strip!r}"
        )


@dataclass(frozen=True)
class TileGrid:
    """One tile grid: its system, the tile edge in metres and the coordinate unit, the mode
    (`point` or `grid`) and, in grid mode, the strip. `edge` is the tile edge in units.
    Build it with `TileGrid.point` or `TileGrid.grid`."""

    tm: TransverseMercator
    size_m: float
    unit_m: float
    mode: str = POINT
    strip: int | None = None
    edge: int = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "edge", edge_units(self.size_m, self.unit_m))
        if self.mode not in MODES:
            raise CitybakeError(f"a tile grid's mode is point or grid, not {self.mode!r}")
        if self.mode == GRID:
            _check_strip(self.strip)
            assert self.strip is not None
            if self.tm != strip_system(int(self.strip)):
                raise CitybakeError(f"a grid tile of strip {self.strip} needs the strip's system")
        elif self.strip is not None:
            raise CitybakeError("a point-mode tile grid has no strip")

    @classmethod
    def point(cls, anchor: Sequence[float], size_m: float, unit_m: float) -> TileGrid:
        """The grid of an anchor (longitude, latitude in degrees): tiles counted from the
        anchor in its transverse Mercator."""
        lon, lat = (float(v) for v in anchor)
        return cls(TransverseMercator(lon, lat), float(size_m), float(unit_m), POINT, None)

    @classmethod
    def grid(cls, strip: int, size_m: float, unit_m: float) -> TileGrid:
        """The world grid's tiles of strip k."""
        return cls(strip_system(strip), float(size_m), float(unit_m), GRID, int(strip))

    # ---------------------------------------------------------------- tiles and points

    def tile_of(self, x: npt.ArrayLike, y: npt.ArrayLike) -> tuple[Any, Any]:
        """The tile (i, j) of points given in units: (⌊x / N⌋, ⌊y / N⌋) by integer floor
        division. Python integers give integers, arrays int64 arrays."""
        if isinstance(x, int) and isinstance(y, int):
            return x // self.edge, y // self.edge
        xs = np.asarray(x)
        ys = np.asarray(y)
        if not (np.issubdtype(xs.dtype, np.integer) and np.issubdtype(ys.dtype, np.integer)):
            raise CitybakeError("tile ownership is computed on integer coordinates in units")
        return xs.astype(np.int64) // self.edge, ys.astype(np.int64) // self.edge

    def corner(self, i: int, j: int) -> tuple[int, int]:
        """The tile's south-west corner in units: i and j times the edge."""
        return int(i) * self.edge, int(j) * self.edge

    def square(self, i: int, j: int) -> tuple[int, int, int, int]:
        """The tile's square in units (west, south, east, north); it holds x from west
        inclusive to east exclusive, and y likewise."""
        x0, y0 = self.corner(i, j)
        return x0, y0, x0 + self.edge, y0 + self.edge

    def extent_m(self, i: int, j: int) -> list[float]:
        """The tile's square in metres from the system's origin (west, south, east, north)."""
        n = float(self.size_m)
        return [int(i) * n, int(j) * n, (int(i) + 1) * n, (int(j) + 1) * n]

    def box(self, i: int, j: int) -> list[float]:
        """The smallest box in degrees (west, south, east, north) that holds the tile's four
        corners, from the inverse of the grid's system."""
        west, south, east, north = self.extent_m(i, j)
        lon, lat = self.tm.inverse(
            np.array([west, east, east, west]), np.array([south, south, north, north])
        )
        return [float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())]

    def units(self, lon: npt.ArrayLike, lat: npt.ArrayLike) -> tuple[np.ndarray, np.ndarray]:
        """Degrees to whole units in the grid's system, halves away from zero."""
        x, y = self.tm.forward(lon, lat)
        return round_half_away(x, self.unit_m), round_half_away(y, self.unit_m)

    def system(self) -> dict[str, Any]:
        """The header's description of the grid's coordinate system."""
        return self.tm.system()

    def tile_entry(self, i: int, j: int) -> dict[str, Any]:
        """The header's `tile` object: mode, strip (grid mode only), the edge in metres, i,
        j and the south-west corner in units."""
        entry: dict[str, Any] = {"mode": self.mode}
        if self.mode == GRID:
            entry["strip"] = int(self.strip)  # pyright: ignore[reportArgumentType]
        x0, y0 = self.corner(i, j)
        entry.update({"size_m": self.size_m, "i": int(i), "j": int(j), "corner": [x0, y0]})
        return entry


# ------------------------------------------------------------------------ tiles of an area


def _to_units(geometry: Any, grid: TileGrid) -> Any:
    """A geometry in degrees, densified, projected into the grid's system and rounded to
    units (as floats holding whole numbers)."""
    dense = densify(np.array([geometry], dtype=object))[0]
    projected = shapely.transform(dense, grid.tm.forward_coords)
    rounded = shapely.transform(
        projected, lambda c: round_half_away(c, grid.unit_m).astype(np.float64)
    )
    if not shapely.is_valid(rounded):
        rounded = shapely.make_valid(rounded)
    return rounded


def tiles_of_units(grid: TileGrid, outline: Any) -> list[tuple[int, int]]:
    """The tiles whose square's interior meets the interior of an outline given in units of
    the grid's system (DE-9IM `T********` between square and outline), sorted by i, then j.
    A tile that touches the outline only along an edge or at a corner is not among them."""
    if shapely.is_empty(outline):
        return []
    xmin, ymin, xmax, ymax = (int(math.floor(v)) for v in shapely.bounds(outline).tolist())
    n = grid.edge
    i = np.arange(xmin // n, (xmax - 1) // n + 1, dtype=np.int64)
    j = np.arange(ymin // n, (ymax - 1) // n + 1, dtype=np.int64)
    if len(i) == 0 or len(j) == 0:
        return []
    ii, jj = (a.reshape(-1) for a in np.meshgrid(i, j, indexing="ij"))
    squares = shapely.box(ii * n, jj * n, (ii + 1) * n, (jj + 1) * n)
    shapely.prepare(outline)
    meets = np.asarray(shapely.relate_pattern(outline, squares, "T********"), dtype=bool)
    return [(int(a), int(b)) for a, b in zip(ii[meets], jj[meets], strict=True)]


def tiles_of_outline(grid: TileGrid, outline: Any) -> list[tuple[int, int]]:
    """The tiles of an area whose outline (a Polygon or MultiPolygon) is given in degrees:
    densified (edges over 1 km divided in degrees), in grid mode first cut in degrees at the
    strip's meridians k and k + 1 (straight lines in degrees), projected into the grid's
    system, rounded to units, and then `tiles_of_units`. Sorted by i, then j."""
    if grid.mode == GRID:
        k = int(grid.strip)  # pyright: ignore[reportArgumentType]
        outline = shapely.intersection(outline, shapely.box(k, -90.0, k + 1, 90.0))
        if shapely.is_empty(outline) or shapely.area(outline) == 0.0:
            return []
    return tiles_of_units(grid, _to_units(outline, grid))


def strips_of_outline(outline: Any) -> list[int]:
    """The strips whose longitudes share area with an outline in degrees, west to east. An
    outline reaching past the 180th meridian is refused."""
    west, _, east, _ = shapely.bounds(outline).tolist()
    if not (-180.0 <= west <= east <= 180.0):
        raise CitybakeError("an outline must lie between -180 and 180 degrees of longitude")
    first = min(int(math.floor(west)), LAST_STRIP)
    last = min(int(math.floor(east)), LAST_STRIP)
    return list(range(first, last + 1))


def grid_tiles(
    outline: Any, size_m: float, unit_m: float
) -> list[tuple[TileGrid, list[tuple[int, int]]]]:
    """The tiles of an area in grid mode: per strip the outline touches, west to east, the
    strip's grid and its tiles (`tiles_of_outline`); strips without a tile are left out."""
    found: list[tuple[TileGrid, list[tuple[int, int]]]] = []
    for strip in strips_of_outline(outline):
        grid = TileGrid.grid(strip, size_m, unit_m)
        tiles = tiles_of_outline(grid, outline)
        if tiles:
            found.append((grid, tiles))
    return found
