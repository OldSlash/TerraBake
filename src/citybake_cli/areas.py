"""Test areas: one TOML file per area in `areas/`, holding a name and a WGS84 box."""

from __future__ import annotations

import math
import tomllib
from dataclasses import dataclass
from pathlib import Path

from citybake_cli.errors import CliError

MAX_SIDE_M = 50_000.0  # a guard against typos in a box, not a limit of the format

# WGS84 ellipsoid
_A = 6_378_137.0
_F = 1 / 298.257223563
_E2 = _F * (2 - _F)


@dataclass(frozen=True)
class Box:
    """A box in WGS84 degrees."""

    west: float
    south: float
    east: float
    north: float

    def side_lengths_m(self) -> tuple[float, float]:
        """East-west and north-south length in metres, with the radii at the centre latitude."""
        phi = math.radians((self.south + self.north) / 2)
        s2 = math.sin(phi) ** 2
        meridian = _A * (1 - _E2) / (1 - _E2 * s2) ** 1.5
        prime_vertical = _A / math.sqrt(1 - _E2 * s2)
        width = prime_vertical * math.cos(phi) * math.radians(self.east - self.west)
        height = meridian * math.radians(self.north - self.south)
        return width, height

    def as_list(self) -> list[float]:
        return [self.west, self.south, self.east, self.north]


@dataclass(frozen=True)
class Area:
    key: str
    name: str
    box: Box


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
    return Area(key=key, name=name, box=box)


def all_area_keys(areas_dir: Path) -> list[str]:
    """Every area defined in `areas_dir`, sorted."""
    return sorted(p.stem for p in areas_dir.glob("*.toml"))
