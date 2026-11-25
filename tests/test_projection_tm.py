"""The transverse Mercator around an anchor (`citybake.projection.TransverseMercator`)."""

from __future__ import annotations

import hashlib
import math

import numpy as np
import pytest
from geographiclib.geodesic import Geodesic

from citybake.projection import TransverseMercator

# The anchors of the test areas and of Kobe: the centres of their boxes.
ANCHORS = {
    "bangkok": (100.52, 13.745),
    "tokyo": (139.753, 35.685),
    "osaka": (135.505, 34.686),
    "kamikochi": (137.64, 36.26),
    "boston": (-71.07, 42.355),
    "kobe": (135.205, 34.715),
}
SECOND = 1.0 / 3600.0


def uniform01(seed: int, n: int) -> np.ndarray:
    """n doubles in [0, 1) from PCG64's raw 64-bit stream, the same on every system."""
    raw = np.random.PCG64(seed).random_raw(n)
    return np.ldexp((raw >> np.uint64(11)).astype(np.float64), -53)


def flat(seed: int, n: int, lo: float, hi: float) -> np.ndarray:
    return lo + (hi - lo) * uniform01(seed, n)


def geodesic_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    return Geodesic.WGS84.Inverse(lat1, lon1, lat2, lon2)["s12"]


# The worked example of IOGP Publication 373-7-2, Geomatics Guidance Note number 7, part 2
# (revised September 2019), section 3.2.3.1, method 9807 with the JHS formulas, pages 54 and 55:
# OSGB 1936 / British National Grid on Airy 1830.
def british_national_grid() -> TransverseMercator:
    return TransverseMercator(
        lon0=-2.0,
        lat0=49.0,
        a=6377563.396,
        inv_f=299.3249646,  # printed as 299.32496
        k0=0.9996012717,
        false_easting=400000.0,
        false_northing=-100000.0,
    )


def test_guidance_note_constants() -> None:
    """The constants within the rounding the note prints them with."""
    tm = british_national_grid()
    assert tm.n == pytest.approx(0.00167322, abs=5e-9)
    assert tm.rectifying_radius == pytest.approx(6366914.609, abs=5e-4)
    printed_h = (0.0008347452, 0.0000007554, 1.18487e-09, 2.40864e-12)
    for got, want, half in zip(tm.h, printed_h, (5e-11, 5e-11, 5e-15, 5e-18), strict=True):
        assert got == pytest.approx(want, abs=half)
    printed_h_inverse = (0.0008347455, 0.0000000586, 1.65563e-10, 2.13692e-13)
    for got, want, half in zip(
        tm.h_inverse, printed_h_inverse, (5e-11, 5e-11, 5e-16, 5e-19), strict=True
    ):
        assert got == pytest.approx(want, abs=half)
    assert tm.m0 == pytest.approx(5429228.602, abs=5e-4)


def test_guidance_note_forward() -> None:
    tm = british_national_grid()
    xi, eta = tm._xi_eta(np.array([50.5]), np.array([2.5]))  # 50 30 N, 00 30 E
    # The note's xi and eta, printed to ten decimals.
    assert float(xi[0]) == pytest.approx(0.8793956171, abs=5e-11)
    assert float(eta[0]) == pytest.approx(0.0278542603, abs=5e-11)
    e, n = (float(v) for v in tm.forward(0.5, 50.5))
    # E = FE + k0 B eta and N = FN + k0 (B xi - M0) from the note's own eta, xi and M0 give
    # 577274.984 and 69740.492 m; this code gives the same within 1 mm. The note prints the
    # final values as 577274.99 and 69740.50 m, the figures of its USGS example on the same
    # page, which do not follow from its JHS figures; they hold here within 1 cm only. An
    # independent form of the same projection (the complex series of Karney, 2011) agrees
    # with this code within 1e-7 m.
    b, k0 = tm.rectifying_radius, tm.k0
    assert e == pytest.approx(400000.0 + k0 * b * 0.0278542603, abs=0.001)
    assert n == pytest.approx(-100000.0 + k0 * (b * 0.8793956171 - 5429228.602), abs=0.001)
    assert e == pytest.approx(577274.99, abs=0.01)
    assert n == pytest.approx(69740.50, abs=0.01)


def test_guidance_note_reverse() -> None:
    """The note's reverse example, from its printed E and N, gives 50 30 00.000 N and
    00 30 00.000 E: within half of the printed 0.001 second."""
    lon, lat = (float(v) for v in british_national_grid().inverse(577274.99, 69740.50))
    assert abs(lat - 50.5) < 0.0005 * SECOND
    assert abs(lon - 0.5) < 0.0005 * SECOND


@pytest.mark.parametrize("area", list(ANCHORS))
def test_anchor_at_zero(area: str) -> None:
    lon0, lat0 = ANCHORS[area]
    x, y = TransverseMercator(lon0, lat0).forward(lon0, lat0)
    assert float(x) == 0.0 and float(y) == 0.0


@pytest.mark.parametrize("area", list(ANCHORS))
def test_along_the_central_meridian(area: str) -> None:
    lon0, lat0 = ANCHORS[area]
    point = Geodesic.WGS84.Direct(lat0, lon0, 0.0, 1000.0)
    x, y = TransverseMercator(lon0, lat0).forward(point["lon2"], point["lat2"])
    assert abs(float(x)) < 1e-9
    assert abs(float(y) - 1000.0) < 0.001


@pytest.mark.parametrize("area", list(ANCHORS))
def test_distances_agree_with_the_ellipsoid(area: str) -> None:
    """1 000 seeded pairs inside the 10 x 10 km square around the anchor, placed in metres and
    taken to degrees by the inverse; planar and geodesic distances within 1 um per metre."""
    lon0, lat0 = ANCHORS[area]
    tm = TransverseMercator(lon0, lat0)
    seed = 100 + list(ANCHORS).index(area)
    corners = [flat(seed * 4 + i, 1000, -5000.0, 5000.0) for i in range(4)]
    lon1, lat1 = tm.inverse(corners[0], corners[1])
    lon2, lat2 = tm.inverse(corners[2], corners[3])
    x1, y1 = tm.forward(lon1, lat1)
    x2, y2 = tm.forward(lon2, lat2)
    worst = 0.0
    for k in range(1000):
        planar = math.hypot(float(x2[k] - x1[k]), float(y2[k] - y1[k]))
        geodesic = geodesic_m(float(lon1[k]), float(lat1[k]), float(lon2[k]), float(lat2[k]))
        worst = max(worst, abs(planar - geodesic) / geodesic)
    assert worst < 1e-6


def test_wide_area() -> None:
    lon0, lat0 = ANCHORS["bangkok"]
    tm = TransverseMercator(lon0, lat0)
    # Pairs 1 km apart east to west, centred 50 km east of the anchor, from 5 km south to
    # 5 km north of it: the scale there, 1 + x^2 / 2R^2, stretches them by about 3.1 cm per km.
    for dy in (-5000.0, -2500.0, 0.0, 2500.0, 5000.0):
        lon, lat = tm.inverse(np.array([49500.0, 50500.0]), np.array([dy, dy]))
        excess = 1000.0 - geodesic_m(float(lon[0]), float(lat[0]), float(lon[1]), float(lat[1]))
        assert 0.0 < excess < 0.032
    # Pairs on the anchor's meridian about 250 km north of it: scale 1.
    for y in (249000.0, 250000.0, 251000.0):
        lon, lat = tm.inverse(np.array([0.0, 0.0]), np.array([y - 500.0, y + 500.0]))
        geodesic = geodesic_m(float(lon[0]), float(lat[0]), float(lon[1]), float(lat[1]))
        assert abs(1000.0 - geodesic) < 0.001


@pytest.mark.parametrize("area", list(ANCHORS))
def test_round_trip(area: str) -> None:
    lon0, lat0 = ANCHORS[area]
    tm = TransverseMercator(lon0, lat0)
    seed = 200 + list(ANCHORS).index(area)
    lon = flat(2 * seed, 10_000, lon0 - 1.0, lon0 + 1.0)
    lat = flat(2 * seed + 1, 10_000, lat0 - 1.0, lat0 + 1.0)
    back_lon, back_lat = tm.inverse(*tm.forward(lon, lat))
    assert float(np.max(np.abs(back_lon - lon))) < 1e-9
    assert float(np.max(np.abs(back_lat - lat))) < 1e-9


def test_forward_coords_and_system() -> None:
    lon0, lat0 = ANCHORS["tokyo"]
    tm = TransverseMercator(lon0, lat0)
    coords = np.array([[lon0, lat0], [lon0 + 0.01, lat0 - 0.02]])
    out = tm.forward_coords(coords)
    x, y = tm.forward(coords[:, 0], coords[:, 1])
    assert out.shape == (2, 2) and out.dtype == np.float64
    assert out[:, 0].tolist() == x.tolist() and out[:, 1].tolist() == y.tolist()
    assert tm.system() == {
        "projection": "transverse-mercator",
        "ellipsoid": "WGS84",
        "longitude_of_origin": lon0,
        "latitude_of_origin": lat0,
        "scale_factor": 1.0,
    }
    with pytest.raises(ValueError):
        british_national_grid().system()


# The SHA-256 of the result bits ('<f8': x then y, or longitude then latitude) for Tokyo's
# anchor on 100 000 seeded inputs, recorded once with this code on Windows (2026-11-25).
PINNED_FORWARD = "a5e20aacbd35af4fe956b6ed9aaeaffd7e04b1a071d0f403e66aa49db834b28f"
PINNED_INVERSE = "6f222d070bd24b9067e6a43e5f8af4e20d35d150e792d444d89f37627f48a9a4"


def pinned_forward() -> tuple[np.ndarray, np.ndarray]:
    lon0, lat0 = ANCHORS["tokyo"]
    lon = flat(301, 100_000, lon0 - 0.5, lon0 + 0.5)
    lat = flat(302, 100_000, lat0 - 0.5, lat0 + 0.5)
    return TransverseMercator(lon0, lat0).forward(lon, lat)


def pinned_inverse() -> tuple[np.ndarray, np.ndarray]:
    lon0, lat0 = ANCHORS["tokyo"]
    x = flat(303, 100_000, -50000.0, 50000.0)
    y = flat(304, 100_000, -50000.0, 50000.0)
    return TransverseMercator(lon0, lat0).inverse(x, y)


def bits_sha256(*arrays: np.ndarray) -> str:
    digest = hashlib.sha256()
    for a in arrays:
        digest.update(np.ascontiguousarray(a, dtype="<f8").tobytes())
    return digest.hexdigest()


def test_pinned_bits_forward() -> None:
    assert bits_sha256(*pinned_forward()) == PINNED_FORWARD


def test_pinned_bits_inverse() -> None:
    assert bits_sha256(*pinned_inverse()) == PINNED_INVERSE
