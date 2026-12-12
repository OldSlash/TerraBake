"""Areas: one TOML file per area in `areas/`, holding a name and the area's outline.

An outline is given in one of three ways:

- `anchor` (longitude, latitude) with `size_m` (width, height in metres): the rectangle of
  that size centred on the anchor, in the transverse Mercator of the anchor
  (`citybake.projection`);
- `polygon`: longitude, latitude pairs, its edges straight in degrees, with an optional
  `anchor`; point mode counts the tiles from the anchor and needs one, grid mode does not;
- `box` (west, south, east, north in degrees) alone: the anchor is the box's centre and the
  size the box's width along the anchor's parallel and its height along the anchor's
  meridian, in that projection, rounded to whole metres.

For grid mode an area may instead give `tiles`, a list of `[strip, i, j]` grid tiles: the
area's tiles are exactly those, whatever the tile edge of the settings, and the file holds no
anchor, size, polygon or box. Its box is the strips' longitudes from pole to pole (no fetch
takes it: a fetch region comes from the tiles); its area is the tiles' count times the tile
edge squared.

A file may hold a box beside an anchor and size or a polygon; an anchor must then lie in
it. `Area.box` is the file's box, or else the box of the outline in degrees, so that the
commands that take a box (the terrain fetch, the named views) keep working. No area is
refused for its size: the size warning (`citybake_cli.warning`) says what it costs.
"""

from __future__ import annotations

import math
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import shapely
from shapely.geometry import Polygon

from citybake.geometry import densify
from citybake.projection import TransverseMercator
from citybake.settings import TileSettings
from citybake.tiles.grid import (
    FIRST_STRIP,
    GRID,
    LAST_STRIP,
    POINT,
    TileGrid,
    grid_tiles,
    tiles_of_outline,
)
from citybake_cli.errors import CliError

OUTLINE_STEP_M = 100.0  # the largest distance between two points of an outline made in metres


@dataclass(frozen=True)
class Box:
    """A box in WGS84 degrees."""

    west: float
    south: float
    east: float
    north: float

    def centre(self) -> tuple[float, float]:
        return (self.west + self.east) / 2, (self.south + self.north) / 2

    def side_lengths_m(self, anchor: tuple[float, float] | None = None) -> tuple[float, float]:
        """East-west length along the anchor's parallel and north-south length along its
        meridian, in metres in the transverse Mercator of the anchor (the box's centre
        when none is given)."""
        lon0, lat0 = anchor if anchor is not None else self.centre()
        tm = TransverseMercator(lon0, lat0)
        x, _ = tm.forward(np.array([self.west, self.east]), np.array([lat0, lat0]))
        _, y = tm.forward(np.array([lon0, lon0]), np.array([self.south, self.north]))
        return float(x[1] - x[0]), float(y[1] - y[0])

    def as_list(self) -> list[float]:
        return [self.west, self.south, self.east, self.north]

    def holds(self, other: Box) -> bool:
        """Whether `other` lies inside this box, edges included."""
        return (
            self.west <= other.west
            and self.south <= other.south
            and self.east >= other.east
            and self.north >= other.north
        )


def rectangle_ring(
    west: float, south: float, east: float, north: float, step_m: float = OUTLINE_STEP_M
) -> tuple[np.ndarray, np.ndarray]:
    """The boundary of a rectangle given in metres, counter-clockwise from its south-west
    corner, as points at most `step_m` apart: each edge divided into the fewest equal pieces
    no longer than that, every corner among the points. The ring is not closed."""
    xs: list[np.ndarray] = []
    ys: list[np.ndarray] = []
    corners = [(west, south), (east, south), (east, north), (west, north)]
    for (x0, y0), (x1, y1) in zip(corners, corners[1:] + corners[:1], strict=True):
        length = abs(x1 - x0) + abs(y1 - y0)  # each edge runs along one axis
        pieces = max(1, math.ceil(length / step_m))
        t = np.arange(pieces, dtype=np.float64) / pieces
        xs.append(x0 + (x1 - x0) * t)
        ys.append(y0 + (y1 - y0) * t)
    return np.concatenate(xs), np.concatenate(ys)


def ring_in_degrees(
    tm: TransverseMercator, west: float, south: float, east: float, north: float
) -> np.ndarray:
    """A rectangle given in metres in `tm`, its boundary at points at most 100 m apart taken
    through the inverse projection: an (n, 2) array of longitude, latitude."""
    x, y = rectangle_ring(west, south, east, north)
    lon, lat = tm.inverse(x, y)
    return np.column_stack([lon, lat])


@dataclass(frozen=True)
class Area:
    """One area: its key (the file's name), name, box in degrees, anchor, size and, for a
    polygon area, the polygon in degrees. `has_anchor` is False only for a polygon given
    without an anchor; its `anchor` is then the centre of the polygon's box, which no tile
    is counted from (point mode refuses such an area). For a polygon area `size_m` is the
    smallest rectangle centred on the anchor, in whole metres, that holds the polygon."""

    key: str
    name: str
    box: Box
    anchor: tuple[float, float] = (0.0, 0.0)
    size_m: tuple[float, float] = (0.0, 0.0)
    polygon: Polygon | None = None
    has_anchor: bool = True
    tiles: tuple[tuple[int, int, int], ...] | None = None

    @classmethod
    def from_box(cls, key: str, name: str, box: Box) -> Area:
        """An area whose anchor and size come from its box."""
        anchor = box.centre()
        width, height = box.side_lengths_m(anchor)
        return cls(key, name, box, anchor, (float(round(width)), float(round(height))))

    def outline(self) -> Polygon:
        """The area's outline in degrees: the polygon, or the rectangle of `size_m` centred
        on the anchor with its edges at points at most 100 m apart through the inverse of
        the anchor's transverse Mercator, so that projected again it gives the rectangle. An
        area of tiles gives its box; its tiles do not come from it."""
        if self.tiles is not None:
            b = self.box
            return Polygon(
                [(b.west, b.south), (b.east, b.south), (b.east, b.north), (b.west, b.north)]
            )
        if self.polygon is not None:
            return self.polygon
        width, height = self.size_m
        ring = ring_in_degrees(
            TransverseMercator(*self.anchor), -width / 2, -height / 2, width / 2, height / 2
        )
        return Polygon(ring)

    def km2(self, tile_m: float | None = None) -> float:
        """The area of the outline in square kilometres, in the anchor's transverse
        Mercator: width times height for a rectangle, the projected polygon otherwise; for an
        area of tiles, their count times the tile edge `tile_m` squared."""
        if self.tiles is not None:
            if tile_m is None:
                raise CliError(f"area {self.key}: the area of its tiles needs the tile edge")
            return len(self.tiles) * (float(tile_m) / 1000.0) ** 2
        if self.polygon is None:
            return self.size_m[0] * self.size_m[1] / 1e6
        tm = TransverseMercator(*self.anchor)
        projected = shapely.transform(densify(np.array([self.polygon]))[0], tm.forward_coords)
        return float(shapely.area(projected)) / 1e6

    def check_mode(self, mode: str) -> None:
        """Refuse an area of tiles and a polygon area without an anchor in point mode,
        naming the area."""
        if mode == POINT and self.tiles is not None:
            raise CliError(
                f"area {self.key}: the area file gives tiles, which are tiles of the grid; "
                'bake it in grid mode ([tiles] mode = "grid")'
            )
        if mode == POINT and not self.has_anchor:
            raise CliError(
                f"area {self.key}: point mode counts the tiles from the area's anchor, and the "
                "area file gives a polygon without one; add anchor = [longitude, latitude]"
            )


def area_tiles(
    area: Area, tiles: TileSettings, unit_m: float
) -> list[tuple[TileGrid, list[tuple[int, int]]]]:
    """The tiles of an area by the `[tiles]` settings: in point mode one grid, the anchor's,
    with every tile that meets the outline; in grid mode each strip the outline reaches,
    west to east, with its tiles (`citybake.tiles.grid`); for an area of tiles, each strip
    it lists with exactly its tiles. Tiles are sorted by i, then j."""
    area.check_mode(tiles.mode)
    if area.tiles is not None:
        by_strip: dict[int, list[tuple[int, int]]] = {}
        for strip, i, j in area.tiles:
            by_strip.setdefault(strip, []).append((i, j))
        return [
            (TileGrid.grid(strip, tiles.size_m, unit_m), sorted(cells))
            for strip, cells in sorted(by_strip.items())
        ]
    outline = area.outline()
    if tiles.mode == GRID:
        found = grid_tiles(outline, tiles.size_m, unit_m)
    else:
        grid = TileGrid.point(area.anchor, tiles.size_m, unit_m)
        found = [(grid, tiles_of_outline(grid, outline))]
    found = [(grid, cells) for grid, cells in found if cells]
    if not found:
        raise CliError(f"area {area.key}: its outline meets no tile")
    return found


def check_box(key: str, box: Box) -> None:
    """Refuse an empty, inverted or out-of-range box, naming the area."""
    values = box.as_list()
    if not all(math.isfinite(v) for v in values):
        raise CliError(f"area {key}: the box holds a value that is not a number")
    if not (-180 <= box.west <= 180 and -180 <= box.east <= 180):
        raise CliError(f"area {key}: longitudes must lie between -180 and 180")
    if not (-90 <= box.south <= 90 and -90 <= box.north <= 90):
        raise CliError(f"area {key}: latitudes must lie between -90 and 90")
    if box.west >= box.east:
        raise CliError(f"area {key}: the west edge {box.west} is not west of the east edge")
    if box.south >= box.north:
        raise CliError(f"area {key}: the south edge {box.south} is not south of the north edge")


def _is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _pair(key: str, field: str, value: object) -> tuple[float, float]:
    if (
        not isinstance(value, list)
        or len(value) != 2  # pyright: ignore[reportUnknownArgumentType]
        or not all(_is_number(v) for v in value)  # pyright: ignore[reportUnknownVariableType]
    ):
        raise CliError(f"area {key}: {field} must be two numbers")
    a, b = (float(v) for v in value)  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
    if not (math.isfinite(a) and math.isfinite(b)):
        raise CliError(f"area {key}: {field} holds a value that is not a number")
    return a, b


def check_anchor(key: str, box: Box | None, anchor: tuple[float, float]) -> None:
    """Refuse an anchor out of range or, when the file gives a box, outside it."""
    lon, lat = anchor
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise CliError(f"area {key}: the anchor {lon}, {lat} is not a longitude and latitude")
    if box is not None and not (box.west <= lon <= box.east and box.south <= lat <= box.north):
        raise CliError(f"area {key}: the anchor {lon}, {lat} lies outside the box")


def check_size(key: str, size: tuple[float, float]) -> None:
    """Refuse a size not above 0. No size is too large: the size warning tells its cost."""
    width, height = size
    if not (width > 0 and height > 0):
        raise CliError(f"area {key}: size_m must be above 0 in both directions")


def read_polygon(key: str, value: object) -> Polygon:
    """The `polygon` of an area file, checked: longitude, latitude pairs in range, at least
    three distinct points, less than 180° of longitude across, and a simple polygon (no
    edge crossing another, by Shapely's `is_valid` in degrees). A closing point equal to
    the first may be given or left out."""
    items: list[Any] = list(value) if isinstance(value, list) else []  # pyright: ignore[reportUnknownArgumentType]
    if not items or not all(
        isinstance(p, list) and len(p) == 2 and all(_is_number(v) for v in p)  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        for p in items
    ):
        raise CliError(f"area {key}: polygon must be a list of [longitude, latitude] pairs")
    points = [(float(p[0]), float(p[1])) for p in items]
    if not all(math.isfinite(v) for point in points for v in point):
        raise CliError(f"area {key}: polygon holds a value that is not a number")
    if not all(-180 <= lon <= 180 and -90 <= lat <= 90 for lon, lat in points):
        raise CliError(
            f"area {key}: polygon holds a point out of range; longitudes lie between -180 and "
            "180 and latitudes between -90 and 90"
        )
    if len(points) > 1 and points[0] == points[-1]:
        points = points[:-1]
    if len(set(points)) < 3:
        raise CliError(f"area {key}: polygon needs at least three distinct points")
    lons = [lon for lon, _ in points]
    if max(lons) - min(lons) >= 180:
        raise CliError(f"area {key}: polygon spans 180 degrees of longitude or more")
    polygon = Polygon(points)
    if not shapely.is_valid(polygon):
        reason = shapely.is_valid_reason(polygon)
        raise CliError(f"area {key}: polygon is not a simple polygon ({reason})")
    return polygon


def _holding_size(anchor: tuple[float, float], polygon: Polygon) -> tuple[float, float]:
    """The smallest rectangle centred on the anchor that holds the polygon, in whole
    metres, its edges densified as the bake densifies them."""
    tm = TransverseMercator(*anchor)
    dense = densify(np.array([polygon], dtype=object))[0]
    coords = shapely.get_coordinates(dense)
    x, y = tm.forward(coords[:, 0], coords[:, 1])
    return float(2 * math.ceil(np.abs(x).max())), float(2 * math.ceil(np.abs(y).max()))


def read_tiles(key: str, value: object) -> tuple[tuple[int, int, int], ...]:
    """The `tiles` of an area file, checked: a non-empty list of `[strip, i, j]` whole
    numbers, each strip from −180 to 179, no tile given twice; sorted by strip, i, j."""
    items: list[Any] = list(value) if isinstance(value, list) else []  # pyright: ignore[reportUnknownArgumentType]
    if not items:
        raise CliError(f"area {key}: tiles must be a non-empty list of [strip, i, j]")
    seen: set[tuple[int, int, int]] = set()
    for item in items:
        if not (
            isinstance(item, list)
            and len(item) == 3  # pyright: ignore[reportUnknownArgumentType]
            and all(isinstance(v, int) and not isinstance(v, bool) for v in item)  # pyright: ignore[reportUnknownVariableType]
        ):
            raise CliError(f"area {key}: tiles: {item!r} is not [strip, i, j] of whole numbers")
        strip, i, j = (int(v) for v in item)  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        if not FIRST_STRIP <= strip <= LAST_STRIP:
            raise CliError(
                f"area {key}: tiles: strip {strip} of [{strip}, {i}, {j}] lies outside "
                f"{FIRST_STRIP} to {LAST_STRIP}"
            )
        if (strip, i, j) in seen:
            raise CliError(f"area {key}: tiles: the tile [{strip}, {i}, {j}] is given twice")
        seen.add((strip, i, j))
    return tuple(sorted(seen))


def _area_of_tiles(key: str, name: str, data: dict[str, Any]) -> Area:
    """An area given as grid tiles: no other outline beside them."""
    beside = [f for f in ("anchor", "size_m", "polygon", "box") if f in data]
    if beside:
        raise CliError(
            f"area {key}: tiles names the area's tiles, and the file also gives "
            f"{', '.join(beside)}; give tiles alone"
        )
    tiles = read_tiles(key, data["tiles"])
    strips = [t[0] for t in tiles]
    box = Box(float(min(strips)), -90.0, float(max(strips) + 1), 90.0)
    return Area(key, name, box, box.centre(), (0.0, 0.0), None, False, tiles)


def area_from_mapping(key: str, data: dict[str, Any], where: str = "") -> Area:
    """An area from the parsed contents of its file, checked. `where` names the file in
    messages."""
    where = where or f"areas/{key}.toml"
    name = data.get("name")
    if not isinstance(name, str) or not name:
        raise CliError(f"area {key}: {where} needs a name")
    if "tiles" in data:
        return _area_of_tiles(key, name, data)
    box: Box | None = None
    if "box" in data:
        raw: list[Any] = list(data["box"]) if isinstance(data["box"], list) else []
        if len(raw) != 4 or not all(_is_number(v) for v in raw):
            raise CliError(f"area {key}: box must be four numbers: west, south, east, north")
        box = Box(*(float(v) for v in raw))
        check_box(key, box)
    anchor = _pair(key, "anchor", data["anchor"]) if "anchor" in data else None
    size = _pair(key, "size_m", data["size_m"]) if "size_m" in data else None
    polygon = read_polygon(key, data["polygon"]) if "polygon" in data else None
    if anchor is not None:
        check_anchor(key, box, anchor)
    if polygon is not None:
        if size is not None:
            raise CliError(f"area {key}: give size_m with an anchor or a polygon, not both")
        has_anchor = anchor is not None
        if anchor is None:
            west, south, east, north = shapely.bounds(polygon).tolist()
            anchor = ((west + east) / 2, (south + north) / 2)
        if box is None:
            box = Box(*shapely.bounds(polygon).tolist())
        size = _holding_size(anchor, polygon)
        return Area(key, name, box, anchor, size, polygon, has_anchor)
    if box is None:
        if anchor is None or size is None:
            raise CliError(f"area {key}: {where} needs an anchor with size_m, a polygon, or a box")
        check_size(key, size)
        width, height = size
        ring = ring_in_degrees(
            TransverseMercator(*anchor), -width / 2, -height / 2, width / 2, height / 2
        )
        west, south = ring.min(axis=0).tolist()
        east, north = ring.max(axis=0).tolist()
        return Area(key, name, Box(west, south, east, north), anchor, size)
    defaults = Area.from_box(key, name, box)
    anchor = anchor if anchor is not None else defaults.anchor
    size = size if size is not None else defaults.size_m
    check_size(key, size)
    return Area(key, name, box, anchor, size)


def load_area(areas_dir: Path, key: str, mode: str | None = None) -> Area:
    """Read and check `areas/<key>.toml`. With a tile mode, also refuse what that mode
    cannot take (a polygon without an anchor in point mode)."""
    path = areas_dir / f"{key}.toml"
    if not path.is_file():
        raise CliError(f"area {key}: no area file {path}")
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"area {key}: {path} is not valid TOML: {error}") from error
    area = area_from_mapping(key, data, str(path))
    if mode is not None:
        area.check_mode(mode)
    return area


def all_area_keys(areas_dir: Path) -> list[str]:
    """Every area defined in `areas_dir`, sorted."""
    return sorted(p.stem for p in areas_dir.glob("*.toml"))
