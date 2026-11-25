"""Areas: one TOML file per area in `areas/`, holding a name, the WGS84 box the fetch
takes, and optionally the area's anchor and size.

The area is the rectangle of `size_m` (width, height in metres) centred on `anchor`
(longitude, latitude), in the transverse Mercator of the anchor
(`citybake.projection`). Without them the anchor is the box's centre and the size the
box's width along the anchor's parallel and its height along the anchor's meridian, in
that projection, rounded to whole metres."""

from __future__ import annotations

import math
import tomllib
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from citybake.projection import TransverseMercator
from citybake_cli.errors import CliError

MAX_SIDE_M = 50_000.0  # a guard against typos in a box, not a limit of the format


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


@dataclass(frozen=True)
class Area:
    key: str
    name: str
    box: Box
    anchor: tuple[float, float] = (0.0, 0.0)
    size_m: tuple[float, float] = (0.0, 0.0)

    @classmethod
    def from_box(cls, key: str, name: str, box: Box) -> Area:
        """An area whose anchor and size come from its box."""
        anchor = box.centre()
        width, height = box.side_lengths_m(anchor)
        return cls(key, name, box, anchor, (float(round(width)), float(round(height))))


def check_box(key: str, box: Box) -> None:
    """Refuse an empty, inverted, out-of-range or oversized box, naming the area."""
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
    width, height = box.side_lengths_m()
    if width > MAX_SIDE_M or height > MAX_SIDE_M:
        raise CliError(
            f"area {key}: the box is {width / 1000:.1f} x {height / 1000:.1f} km; "
            f"more than {MAX_SIDE_M / 1000:.0f} km on a side is refused"
        )


def _pair(key: str, field: str, value: object) -> tuple[float, float]:
    if (
        not isinstance(value, list)
        or len(value) != 2  # pyright: ignore[reportUnknownArgumentType]
        or not all(
            isinstance(v, int | float) and not isinstance(v, bool)
            for v in value  # pyright: ignore[reportUnknownVariableType]
        )
    ):
        raise CliError(f"area {key}: {field} must be two numbers")
    a, b = (float(v) for v in value)  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
    if not (math.isfinite(a) and math.isfinite(b)):
        raise CliError(f"area {key}: {field} holds a value that is not a number")
    return a, b


def check_area(key: str, box: Box, anchor: tuple[float, float], size: tuple[float, float]) -> None:
    """Refuse an anchor outside the box and a size not above 0 or over 50 km a side."""
    lon, lat = anchor
    if not (box.west <= lon <= box.east and box.south <= lat <= box.north):
        raise CliError(f"area {key}: the anchor {lon}, {lat} lies outside the box")
    width, height = size
    if not (width > 0 and height > 0):
        raise CliError(f"area {key}: size_m must be above 0 in both directions")
    if width > MAX_SIDE_M or height > MAX_SIDE_M:
        raise CliError(
            f"area {key}: the area is {width / 1000:.1f} x {height / 1000:.1f} km; "
            f"more than {MAX_SIDE_M / 1000:.0f} km on a side is refused"
        )


def load_area(areas_dir: Path, key: str) -> Area:
    """Read and check `areas/<key>.toml`."""
    path = areas_dir / f"{key}.toml"
    if not path.is_file():
        raise CliError(f"area {key}: no area file {path}")
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"area {key}: {path} is not valid TOML: {error}") from error
    name = data.get("name")
    raw = data.get("box")
    if not isinstance(name, str) or not name:
        raise CliError(f"area {key}: {path} needs a name")
    if (
        not isinstance(raw, list)
        or len(raw) != 4
        or not all(isinstance(v, int | float) and not isinstance(v, bool) for v in raw)
    ):
        raise CliError(f"area {key}: box must be four numbers: west, south, east, north")
    box = Box(*(float(v) for v in raw))
    check_box(key, box)
    area = Area.from_box(key, name, box)
    anchor = _pair(key, "anchor", data["anchor"]) if "anchor" in data else area.anchor
    size = _pair(key, "size_m", data["size_m"]) if "size_m" in data else area.size_m
    check_area(key, box, anchor, size)
    return Area(key=key, name=name, box=box, anchor=anchor, size_m=size)


def all_area_keys(areas_dir: Path) -> list[str]:
    """Every area defined in `areas_dir`, sorted."""
    return sorted(p.stem for p in areas_dir.glob("*.toml"))
