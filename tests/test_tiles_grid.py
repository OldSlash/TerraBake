"""The tile grids (`citybake.tiles.grid`): the tile edge in units, the tiles of an anchor and of
the world's strips, which tile owns a point, and the tiles of an area's outline."""

from __future__ import annotations

import numpy as np
import pytest
import shapely

from citybake import CitybakeError
from citybake.tiles.grid import (
    GRID,
    POINT,
    TileGrid,
    edge_units,
    grid_tiles,
    strip_of,
    strip_system,
    tiles_of_outline,
    tiles_of_units,
)

TOKYO = (139.7528, 35.6852)  # an anchor near the Imperial Palace


def outline_of_extent(grid: TileGrid, extent_m: tuple[float, float, float, float]) -> object:
    """The outline of a rectangle in metres of the grid's system, in degrees, sampled every
    100 m so that projecting it back gives the rectangle."""
    west, south, east, north = extent_m
    steps = 100
    t = np.arange(steps) / steps
    xs = np.concatenate(
        [
            west + (east - west) * t,
            np.full(steps, east),
            east - (east - west) * t,
            np.full(steps, west),
        ]
    )
    ys = np.concatenate(
        [
            np.full(steps, south),
            south + (north - south) * t,
            np.full(steps, north),
            north - (north - south) * t,
        ]
    )
    lon, lat = grid.tm.inverse(xs, ys)
    return shapely.Polygon(np.column_stack([lon, lat]))


# ------------------------------------------------------------------------- the edge


def test_edge_of_1000_m() -> None:
    """Scenario: Edge of 1 000 m."""
    assert edge_units(1000.0, 0.1) == 10_000
    assert TileGrid.point(TOKYO, 1000.0, 0.1).edge == 10_000
    assert edge_units(500.0, 0.25) == 2_000


def test_edge_that_is_not_whole() -> None:
    """Scenario: Edge that is not whole."""
    with pytest.raises(CitybakeError) as caught:
        edge_units(1000.05, 0.1)
    assert "1000.05" in str(caught.value) and "0.1" in str(caught.value)
    with pytest.raises(CitybakeError):
        TileGrid.point(TOKYO, 1000.05, 0.1)
    with pytest.raises(CitybakeError):
        edge_units(0.05, 0.1)


# ---------------------------------------------------------------------- point mode


def test_anchor_at_a_corner() -> None:
    """Scenario: Anchor at a corner."""
    grid = TileGrid.point(TOKYO, 1000.0, 0.1)
    x, y = grid.units(np.array([TOKYO[0]]), np.array([TOKYO[1]]))
    assert (int(x[0]), int(y[0])) == (0, 0)
    assert grid.tile_of(int(x[0]), int(y[0])) == (0, 0)
    assert grid.tile_of(int(x[0]) - 1, int(y[0]) - 1) == (-1, -1)
    ti, tj = grid.tile_of(np.array([0, -1, 9_999, 10_000]), np.array([0, -1, 0, -10_000]))
    assert ti.tolist() == [0, -1, 0, 1]
    assert tj.tolist() == [0, -1, 0, -1]


def test_a_tiles_square_and_corner() -> None:
    grid = TileGrid.point(TOKYO, 1000.0, 0.1)
    assert grid.corner(-2, 3) == (-20_000, 30_000)
    assert grid.square(-2, 3) == (-20_000, 30_000, -10_000, 40_000)
    assert grid.extent_m(-2, 3) == [-2000.0, 3000.0, -1000.0, 4000.0]
    assert grid.mode == POINT and grid.strip is None
    west, south, east, north = grid.box(0, 0)
    assert west == pytest.approx(TOKYO[0]) and south == pytest.approx(TOKYO[1])
    assert east > west and north > south


# ----------------------------------------------------------------------- grid mode


def test_longitude_on_a_strip_border() -> None:
    """Scenario: Longitude on a strip border."""
    assert strip_of(139.0) == 139
    assert strip_of(138.9999999) == 138
    assert strip_of(np.array([139.0, 138.9999999, -0.5])).tolist() == [139, 138, -1]


def test_longitude_180() -> None:
    """Scenario: Longitude 180."""
    assert strip_of(180.0) == -180
    assert strip_of(-180.0) == -180
    assert strip_of(179.999) == 179
    with pytest.raises(CitybakeError):
        strip_of(180.5)


def test_south_of_the_equator() -> None:
    """Scenario: South of the equator."""
    strip = strip_of(151.21)
    assert strip == 151
    grid = TileGrid.grid(strip, 1000.0, 0.1)
    x, y = grid.units(np.array([151.21]), np.array([-33.87]))
    assert int(y[0]) < 0
    _, j = grid.tile_of(int(x[0]), int(y[0]))
    assert j < 0


def test_strip_system() -> None:
    system = TileGrid.grid(139, 1000.0, 0.1).system()
    assert system["longitude_of_origin"] == 139.5
    assert system["latitude_of_origin"] == 0.0
    assert strip_system(-180).lon0 == -179.5
    with pytest.raises(CitybakeError):
        strip_system(180)
    grid = TileGrid.grid(139, 1000.0, 0.1)
    assert grid.mode == GRID and grid.strip == 139
    assert grid.tile_entry(-2, 3) == {
        "mode": "grid",
        "strip": 139,
        "size_m": 1000.0,
        "i": -2,
        "j": 3,
        "corner": [-20_000, 30_000],
    }


def test_same_tile_from_two_areas() -> None:
    """Scenario: Same tile from two areas."""
    first = shapely.box(139.60, 35.60, 139.70, 35.66)
    second = shapely.box(139.68, 35.65, 139.75, 35.72)
    ((grid_a, tiles_a),) = grid_tiles(first, 1000.0, 0.1)
    ((grid_b, tiles_b),) = grid_tiles(second, 1000.0, 0.1)
    common = sorted(set(tiles_a) & set(tiles_b))
    assert common
    assert grid_a == grid_b
    assert grid_a.strip == grid_b.strip == 139
    for tile in common:
        assert grid_a.square(*tile) == grid_b.square(*tile)
        assert grid_a.box(*tile) == grid_b.box(*tile)
        assert grid_a.system() == grid_b.system()


# -------------------------------------------------------------------- tiles of an area


def test_10_km_box_in_1_km_tiles() -> None:
    """Scenario: 10 km box in 1 km tiles."""
    grid = TileGrid.point(TOKYO, 1000.0, 0.1)
    tiles = tiles_of_outline(grid, outline_of_extent(grid, (-5000.0, -5000.0, 5000.0, 5000.0)))
    assert len(tiles) == 100
    assert {i for i, _ in tiles} == set(range(-5, 5))
    assert {j for _, j in tiles} == set(range(-5, 5))


def test_10_km_box_in_2_km_tiles() -> None:
    """Scenario: 10 km box in 2 km tiles."""
    grid = TileGrid.point(TOKYO, 2000.0, 0.1)
    tiles = tiles_of_outline(grid, outline_of_extent(grid, (-5000.0, -5000.0, 5000.0, 5000.0)))
    assert len(tiles) == 36
    assert {i for i, _ in tiles} == set(range(-3, 3))
    assert {j for _, j in tiles} == set(range(-3, 3))


def test_contact_along_an_edge_only() -> None:
    """Scenario: Contact along an edge only."""
    grid = TileGrid.point(TOKYO, 1000.0, 0.1)
    # the outline fills tile (0, 0) exactly: its east, north and north-east neighbours touch
    # it only along an edge or at a corner
    assert tiles_of_units(grid, shapely.box(0, 0, 10_000, 10_000)) == [(0, 0)]
    # one unit more to the east reaches into tile (1, 0)
    assert tiles_of_units(grid, shapely.box(0, 0, 10_001, 10_000)) == [(0, 0), (1, 0)]


def test_area_across_a_strip_border() -> None:
    """Scenario: Area across a strip border."""
    outline = shapely.box(139.9, 35.6, 140.1, 35.7)
    found = grid_tiles(outline, 1000.0, 0.1)
    assert [grid.strip for grid, _ in found] == [139, 140]
    for grid, tiles in found:
        assert tiles
        # the tiles of each strip lie along its border with the other: strip 139 east of its
        # central meridian, strip 140 west of it
        i_values = {i for i, _ in tiles}
        assert all(i > 0 for i in i_values) if grid.strip == 139 else all(i < 0 for i in i_values)
