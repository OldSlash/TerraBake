"""Degrees to metres: the transverse Mercator around an area's anchor.

`TransverseMercator` is the transverse Mercator of EPSG method 9807: natural origin and
central meridian at an anchor, in the fourth-order series of Krueger as IOGP Guidance Note 7-2
gives it (the "JHS formulas"). Every function in it comes from `citybake.ieeemath`, so its
results are the same to the last bit on every system. The bake uses it on WGS84 with scale 1
and no false easting or northing: x is the easting and y the northing from the anchor, in
metres.

`AreaProjection` is the projection of one area: the transverse Mercator of its anchor and the
area's extent in metres from the anchor (west, south, east, north).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import numpy.typing as npt

from citybake import ieeemath as im
from citybake.errors import CitybakeError

WGS84_A = 6_378_137.0
WGS84_INV_F = 298.257223563

_DEGREE = 0.017453292519943295  # pi / 180, the nearest double
_RADIAN = 57.29577951308232  # 180 / pi, the nearest double
_Q_ITERATIONS = 8


def _multiple_angle_sums(
    h: tuple[float, float, float, float], s1: Any, c1: Any, sh1: Any, ch1: Any
) -> tuple[Any, Any]:
    """sum h_k sin(2k xi) cosh(2k eta) and sum h_k cos(2k xi) sinh(2k eta), k = 1..4, from
    sin 2xi, cos 2xi, sinh 2eta and cosh 2eta by the angle-addition recurrence."""
    s, c, sh, ch = [s1], [c1], [sh1], [ch1]
    for _ in range(3):
        sk, ck, shk, chk = s[-1], c[-1], sh[-1], ch[-1]
        s.append(sk * c1 + ck * s1)
        c.append(ck * c1 - sk * s1)
        sh.append(shk * ch1 + chk * sh1)
        ch.append(chk * ch1 + shk * sh1)
    sum_xi = h[3] * s[3] * ch[3]
    sum_eta = h[3] * c[3] * sh[3]
    for k in (2, 1, 0):
        sum_xi = h[k] * s[k] * ch[k] + sum_xi
        sum_eta = h[k] * c[k] * sh[k] + sum_eta
    return sum_xi, sum_eta


@dataclass(frozen=True)
class TransverseMercator:
    """The transverse Mercator of EPSG method 9807: natural origin at (`lon0`, `lat0`) in
    degrees, central meridian through it, scale `k0` on that meridian, and a false easting and
    northing in metres. Forward and inverse follow the JHS formulas of IOGP Guidance Note 7-2
    (Krueger's series to the fourth power of n), with every function from `citybake.ieeemath`
    and the order of operations fixed in the code. The bake uses WGS84, k0 = 1 and no false
    origin; the other arguments exist so that the note's worked example can be checked.

    The constants (n, B, e, h1..h4, h1'..h4', M0) are computed when the projection is built,
    M0 by the same code path as `forward`, so the natural origin maps to exactly (FE, FN).
    """

    lon0: float
    lat0: float
    a: float = WGS84_A
    inv_f: float = WGS84_INV_F
    k0: float = 1.0
    false_easting: float = 0.0
    false_northing: float = 0.0
    n: float = field(init=False, repr=False)
    rectifying_radius: float = field(init=False, repr=False)  # B of the guidance note
    e: float = field(init=False, repr=False)
    h: tuple[float, float, float, float] = field(init=False, repr=False)
    h_inverse: tuple[float, float, float, float] = field(init=False, repr=False)
    m0: float = field(init=False, repr=False)

    def __post_init__(self) -> None:
        f = 1.0 / self.inv_f
        n = f / (2.0 - f)
        n2 = n * n
        n3 = n2 * n
        n4 = n3 * n
        h = (
            n / 2.0 - (2.0 / 3.0) * n2 + (5.0 / 16.0) * n3 + (41.0 / 180.0) * n4,
            (13.0 / 48.0) * n2 - (3.0 / 5.0) * n3 + (557.0 / 1440.0) * n4,
            (61.0 / 240.0) * n3 - (103.0 / 140.0) * n4,
            (49561.0 / 161280.0) * n4,
        )
        h_inverse = (
            n / 2.0 - (2.0 / 3.0) * n2 + (37.0 / 96.0) * n3 - (1.0 / 360.0) * n4,
            (1.0 / 48.0) * n2 + (1.0 / 15.0) * n3 - (437.0 / 1440.0) * n4,
            (17.0 / 480.0) * n3 - (37.0 / 840.0) * n4,
            (4397.0 / 161280.0) * n4,
        )
        b = self.a / (1.0 + n) * (1.0 + n2 / 4.0 + n4 / 64.0)
        e = float(np.sqrt(2.0 * f - f * f))
        object.__setattr__(self, "n", n)
        object.__setattr__(self, "rectifying_radius", b)
        object.__setattr__(self, "e", e)
        object.__setattr__(self, "h", h)
        object.__setattr__(self, "h_inverse", h_inverse)
        xi, _ = self._xi_eta(np.asarray([self.lat0], dtype=np.float64), np.zeros(1))
        object.__setattr__(self, "m0", float(b * xi[0]))

    def _xi_eta(self, lat: np.ndarray, dlon: np.ndarray) -> tuple[Any, Any]:
        """xi and eta of the guidance note for latitudes and longitudes from the central
        meridian, in degrees."""
        phi = lat * _DEGREE
        e = self.e
        q = im.asinh(im.tan(phi)) - e * im.atanh(e * im.sin(phi))
        beta = im.atan(im.sinh(q))
        eta0 = im.atanh(im.cos(beta) * im.sin(dlon * _DEGREE))
        xi0 = im.asin(im.sin(beta) * im.cosh(eta0))
        sum_xi, sum_eta = _multiple_angle_sums(
            self.h, im.sin(2.0 * xi0), im.cos(2.0 * xi0), im.sinh(2.0 * eta0), im.cosh(2.0 * eta0)
        )
        return xi0 + sum_xi, eta0 + sum_eta

    def forward(self, lon: npt.ArrayLike, lat: npt.ArrayLike) -> tuple[np.ndarray, np.ndarray]:
        """Degrees to metres: easting and northing."""
        lon_a = np.asarray(lon, dtype=np.float64)
        lat_a = np.asarray(lat, dtype=np.float64)
        xi, eta = self._xi_eta(lat_a, lon_a - self.lon0)
        b = self.rectifying_radius
        x = self.false_easting + self.k0 * (b * eta)
        y = self.false_northing + self.k0 * (b * xi - self.m0)
        return np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)

    def inverse(self, x: npt.ArrayLike, y: npt.ArrayLike) -> tuple[np.ndarray, np.ndarray]:
        """Metres to degrees: longitude and latitude."""
        x_a = np.asarray(x, dtype=np.float64)
        y_a = np.asarray(y, dtype=np.float64)
        bk = self.rectifying_radius * self.k0
        eta1 = (x_a - self.false_easting) / bk
        xi1 = ((y_a - self.false_northing) + self.k0 * self.m0) / bk
        sum_xi, sum_eta = _multiple_angle_sums(
            self.h_inverse,
            im.sin(2.0 * xi1),
            im.cos(2.0 * xi1),
            im.sinh(2.0 * eta1),
            im.cosh(2.0 * eta1),
        )
        xi0 = xi1 - sum_xi
        eta0 = eta1 - sum_eta
        beta = im.asin(im.sin(xi0) / im.cosh(eta0))
        e = self.e
        q1 = im.asinh(im.tan(beta))
        q2 = q1
        for _ in range(_Q_ITERATIONS):
            q2 = q1 + e * im.atanh(e * im.tanh(q2))
        phi = im.atan(im.sinh(q2))
        dlon = im.asin(im.tanh(eta0) / im.cos(beta))
        lon = self.lon0 + dlon * _RADIAN
        lat = phi * _RADIAN
        return np.asarray(lon, dtype=np.float64), np.asarray(lat, dtype=np.float64)

    def forward_coords(self, coords: npt.ArrayLike) -> np.ndarray:
        """An (n, 2) array of lon, lat to an (n, 2) array of x, y; for `shapely.transform`."""
        c = np.asarray(coords, dtype=np.float64)
        x, y = self.forward(c[:, 0], c[:, 1])
        out = np.empty((c.shape[0], 2), dtype=np.float64)
        out[:, 0] = x
        out[:, 1] = y
        return out

    def system(self) -> dict[str, Any]:
        """The header's description of this system; only for WGS84, k0 = 1 and no false
        origin."""
        if (
            self.a != WGS84_A
            or self.inv_f != WGS84_INV_F
            or self.k0 != 1.0
            or self.false_easting != 0.0
            or self.false_northing != 0.0
        ):
            raise ValueError("only WGS84 with scale 1 and no false origin has a system entry")
        return {
            "projection": "transverse-mercator",
            "ellipsoid": "WGS84",
            "longitude_of_origin": self.lon0,
            "latitude_of_origin": self.lat0,
            "scale_factor": self.k0,
        }


@dataclass(frozen=True)
class AreaProjection:
    """The projection of one area: the transverse Mercator of its anchor (WGS84, scale 1, no
    false easting or northing), and the area's extent in metres from the anchor (west,
    south, east, north). Build it with `for_area` (the extent centred on the anchor) or
    `for_box` (the anchor and size a box gives)."""

    tm: TransverseMercator
    extent: tuple[float, float, float, float]

    def __post_init__(self) -> None:
        west, south, east, north = self.extent
        if not (west < east and south < north):
            raise CitybakeError(f"empty or inverted extent {self.extent}")

    @classmethod
    def for_area(cls, anchor: Sequence[float], size_m: Sequence[float]) -> AreaProjection:
        """The area of `size_m` (width, height) centred on `anchor` (longitude, latitude)."""
        lon, lat = (float(v) for v in anchor)
        width, height = (float(v) for v in size_m)
        if not (width > 0 and height > 0):
            raise CitybakeError(f"the size of an area must be above 0, not {width} x {height}")
        return cls(TransverseMercator(lon, lat), (-width / 2, -height / 2, width / 2, height / 2))

    @classmethod
    def for_box(cls, box: Sequence[float]) -> AreaProjection:
        """The area a box gives: anchored at its centre, as wide as the box along the anchor's
        parallel and as high as it along the anchor's meridian, in whole metres."""
        west, south, east, north = (float(v) for v in box)
        if not (west < east and south < north):
            raise CitybakeError(f"empty or inverted map box {west}, {south}, {east}, {north}")
        lon0, lat0 = (west + east) / 2, (south + north) / 2
        tm = TransverseMercator(lon0, lat0)
        x, _ = tm.forward(np.array([west, east]), np.array([lat0, lat0]))
        _, y = tm.forward(np.array([lon0, lon0]), np.array([south, north]))
        return cls.for_area((lon0, lat0), (float(round(x[1] - x[0])), float(round(y[1] - y[0]))))

    @property
    def anchor(self) -> tuple[float, float]:
        return self.tm.lon0, self.tm.lat0

    @property
    def size_m(self) -> tuple[float, float]:
        west, south, east, north = self.extent
        return east - west, north - south

    @property
    def width_m(self) -> float:
        return self.extent[2] - self.extent[0]

    @property
    def height_m(self) -> float:
        return self.extent[3] - self.extent[1]

    def forward(self, lon: npt.ArrayLike, lat: npt.ArrayLike) -> tuple[np.ndarray, np.ndarray]:
        """Degrees to metres from the anchor."""
        return self.tm.forward(lon, lat)

    def inverse(self, x: npt.ArrayLike, y: npt.ArrayLike) -> tuple[np.ndarray, np.ndarray]:
        """Metres from the anchor to degrees."""
        return self.tm.inverse(x, y)

    def forward_coords(self, coords: npt.ArrayLike) -> np.ndarray:
        """An (n, 2) array of lon, lat to an (n, 2) array of x, y; for `shapely.transform`."""
        return self.tm.forward_coords(coords)

    def system(self) -> dict[str, Any]:
        """The coordinate system for a file header."""
        return self.tm.system()
