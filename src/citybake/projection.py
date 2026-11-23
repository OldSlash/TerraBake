"""The local projection: metres on a plane fitted at the centre of the map box.

x points east and y north, both counted from the box's south-west corner. The WGS84
meridian radius M and prime-vertical radius N are taken at the latitude of the box centre:

    m_y = M * pi / 180          metres per degree of latitude
    m_x = N * cos(phi0) * pi / 180   metres per degree of longitude
    x = (lon - west) * m_x,  y = (lat - south) * m_y

Trigonometry runs only for these two constants; every vertex then takes one subtraction and
one multiplication per axis, which IEEE 754 makes the same on every platform. A reader
converts back with lon = west + x / m_x and lat = south + y / m_y.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from citybake.errors import CitybakeError

WGS84_A = 6_378_137.0
WGS84_F = 1 / 298.257223563
WGS84_E2 = WGS84_F * (2 - WGS84_F)


@dataclass(frozen=True)
class LocalProjection:
    """The projection of one map box. Build it with `LocalProjection.for_box`."""

    west: float
    south: float
    east: float
    north: float
    m_x: float  # metres per degree of longitude
    m_y: float  # metres per degree of latitude

    @classmethod
    def for_box(cls, west: float, south: float, east: float, north: float) -> LocalProjection:
        if not (west < east and south < north):
            raise CitybakeError(f"empty or inverted map box {west}, {south}, {east}, {north}")
        phi0 = math.radians((south + north) / 2)
        s2 = math.sin(phi0) ** 2
        meridian = WGS84_A * (1 - WGS84_E2) / (1 - WGS84_E2 * s2) ** 1.5
        prime_vertical = WGS84_A / math.sqrt(1 - WGS84_E2 * s2)
        degree = math.pi / 180
        return cls(
            west=west,
            south=south,
            east=east,
            north=north,
            m_x=prime_vertical * math.cos(phi0) * degree,
            m_y=meridian * degree,
        )

    @property
    def width_m(self) -> float:
        return (self.east - self.west) * self.m_x

    @property
    def height_m(self) -> float:
        return (self.north - self.south) * self.m_y

    def forward(self, lon: np.ndarray, lat: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Degrees to metres."""
        return (lon - self.west) * self.m_x, (lat - self.south) * self.m_y

    def inverse(self, x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Metres to degrees."""
        return self.west + x / self.m_x, self.south + y / self.m_y

    def forward_coords(self, coords: np.ndarray) -> np.ndarray:
        """An (n, 2) array of lon, lat to an (n, 2) array of x, y; for `shapely.transform`."""
        out = np.empty_like(coords, dtype=np.float64)
        out[:, 0] = (coords[:, 0] - self.west) * self.m_x
        out[:, 1] = (coords[:, 1] - self.south) * self.m_y
        return out
