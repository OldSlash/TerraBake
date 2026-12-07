"""The zoom the terrain fetch chooses and the spacing it recommends: pure functions."""

from __future__ import annotations

import math

import numpy as np
import pytest

from citybake.terrain_spacing import (
    GSI_TILE_PX,
    chosen_zoom,
    data_resolution_m,
    divides,
    nearest_equator,
    pixel_m,
    recommended_spacing_m,
)

# The latitudes of the fetched regions nearest the equator (design table)
BOSTON, LONDON, LISBON, BANGKOK = 42.299, 51.4, 38.6, 13.548


def test_pixel_of_a_zoom() -> None:
    assert pixel_m(15, 42.3) == pytest.approx(1.77, abs=0.01)
    assert pixel_m(14, 42.3) == pytest.approx(3.54, abs=0.01)
    assert pixel_m(16, BANGKOK) == pytest.approx(1.16, abs=0.01)
    assert pixel_m(12, 0.0, 512) == pytest.approx(2 * math.pi * 6378137.0 / (512 * 4096))
    assert pixel_m(15, 34.5, GSI_TILE_PX) == pytest.approx(3.94, abs=0.01)


def test_latitude_nearest_the_equator() -> None:
    assert nearest_equator(42.299, 42.405) == 42.299
    assert nearest_equator(-34.0, -33.0) == 33.0
    assert nearest_equator(-1.0, 2.0) == 0.0
    assert nearest_equator(0.0, 2.0) == 0.0


def test_shipped_spacing_in_boston() -> None:
    assert chosen_zoom(5.0, 1.0, BOSTON, 12, 16) == 15


def test_one_metre_in_boston() -> None:
    assert chosen_zoom(1.0, 1.0, BOSTON, 12, 16) == 16


def test_coarse_source_in_bangkok() -> None:
    assert chosen_zoom(5.0, 30.0, BANGKOK, 12, 16) == 13


def test_shipped_spacing_in_london_and_lisbon() -> None:
    assert chosen_zoom(5.0, 1.0, LONDON, 12, 16) == 15
    assert chosen_zoom(5.0, 0.5, LISBON, 12, 16) == 15


def test_zoom_stays_within_min_and_max() -> None:
    assert chosen_zoom(1000.0, 1000.0, BOSTON, 12, 16) == 12
    assert chosen_zoom(0.01, 0.01, BOSTON, 12, 16) == 16
    assert chosen_zoom(0.01, 0.01, BOSTON, 12, 14) == 14


def test_a_pixel_exactly_at_the_bound_is_accepted(monkeypatch: pytest.MonkeyPatch) -> None:
    """At the equator a pixel of zoom 15 is exactly half of twice its own size; the choice
    must not move with the platform's cosine."""
    cell = 2.0 * pixel_m(15, 0.0)
    before = chosen_zoom(cell, 1.0, 0.0, 12, 16)
    assert before == 15

    def broken(*_: object) -> float:
        raise AssertionError("the platform's cosine was used")

    monkeypatch.setattr(math, "cos", broken)
    monkeypatch.setattr(np, "cos", broken)
    assert chosen_zoom(cell, 1.0, 0.0, 12, 16) == before
    assert pixel_m(15, BOSTON) > 0


def test_data_resolution_is_the_larger() -> None:
    assert data_resolution_m(1.0, 0.88) == 1.0
    assert data_resolution_m(0.5, 0.93) == 0.93
    assert data_resolution_m(30.0, 18.6) == 30.0


def test_recommendations_over_1000_m_tiles() -> None:
    assert recommended_spacing_m(0.88, 1000.0) == 1.0  # Boston, us1lb
    assert recommended_spacing_m(0.93, 1000.0) == 1.0  # Lisbon, finer than the tiles
    assert recommended_spacing_m(30.0, 1000.0) == 40.0  # Bangkok
    assert recommended_spacing_m(5.0, 1000.0) == 5.0  # Osaka, DEM5A
    assert recommended_spacing_m(0.1, 1000.0) == 0.5


def test_the_list_of_spacings_over_1000_m() -> None:
    found = []
    last = 0.0
    while last < 50.0:
        last = recommended_spacing_m(last + 0.01, 1000.0)
        found.append(last)
    assert found == [0.5, 1.0, 2.0, 2.5, 4.0, 5.0, 8.0, 10.0, 12.5, 20.0, 25.0, 40.0, 50.0]


def test_a_resolution_on_a_spacing_is_kept() -> None:
    assert recommended_spacing_m(2.5, 1000.0) == 2.5
    assert recommended_spacing_m(2.5000000001, 1000.0) == 2.5


def test_tiles_of_100_m() -> None:
    assert recommended_spacing_m(3.0, 100.0) == 4.0
    assert recommended_spacing_m(0.6, 100.0) == 1.0


def test_no_multiple_divides_the_edge() -> None:
    assert recommended_spacing_m(30.0, 997.0) == 498.5  # 997 is prime
    assert recommended_spacing_m(2.0, 0.7) == 0.7  # no whole multiple of 0.5 m fits
    assert recommended_spacing_m(2000.0, 1000.0) == 1000.0


def test_divides() -> None:
    assert divides(1000.0, 5.0)
    assert divides(1000.0, 12.5)
    assert not divides(1000.0, 30.0)
