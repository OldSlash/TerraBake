"""The terrain grid on the area's system: points through the inverse projection, pixels
through our own Web Mercator."""

from __future__ import annotations

import math

import numpy as np
import pytest

from citybake import terrain
from citybake.projection import AreaProjection
from citybake.terrain import Level, build_grid, pixel_position

TOKYO = AreaProjection.for_area((139.753, 35.685), (10_000.0, 10_000.0))


def test_point_at_the_anchor(monkeypatch: pytest.MonkeyPatch) -> None:
    area = AreaProjection.for_area((139.753, 35.685), (20.0, 10.0))
    seen: dict[str, np.ndarray] = {}

    def sample(lon: np.ndarray, lat: np.ndarray, level: Level) -> np.ndarray:
        seen["lon"], seen["lat"] = lon, lat
        return np.full(len(lon), 1.0)

    monkeypatch.setattr(terrain, "sample_level", sample)
    grid = build_grid(area, 5.0, 0.1, [Level(15, 256, {}, 1, "flat")])
    i0, j0 = grid.figures["first_point"]  # pyright: ignore[reportGeneralTypeIssues]
    assert (i0, j0) == (-2, -1)
    nx = int(grid.figures["points_x"])  # pyright: ignore[reportArgumentType]
    at = (0 - j0) * nx + (0 - i0)
    # the inverse series returns the anchor within a few 1e-13 degree (tens of nanometres)
    assert abs(seen["lon"][at] - 139.753) < 1e-12 and abs(seen["lat"][at] - 35.685) < 1e-12


def test_pixel_position_checked() -> None:
    rng = np.random.default_rng(24)
    x = rng.uniform(-5000.0, 5000.0, 2000)
    y = rng.uniform(-5000.0, 5000.0, 2000)
    lon, lat = TOKYO.inverse(x, y)
    gx, gy = pixel_position(lon, lat, 17, 256)
    scale = float(256 << 17)
    for k in range(len(lon)):
        rx = (lon[k] + 180.0) / 360.0 * scale - 0.5
        phi = math.radians(lat[k])
        ry = (1.0 - math.asinh(math.tan(phi)) / math.pi) / 2.0 * scale - 0.5
        assert abs(gx[k] - rx) < 1e-6 and abs(gy[k] - ry) < 1e-6
