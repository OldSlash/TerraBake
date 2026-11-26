"""The bake's geometric steps: projection, rounding, clipping, simplification, cleaning,
validation and winding."""

from __future__ import annotations

import tomllib
from pathlib import Path

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Polygon

from area_fixture import corner_projection
from citybake import CitybakeError
from citybake.blocks import morton
from citybake.geometry import (
    DENSIFY_M,
    DROP_INVALID,
    DROP_OUTSIDE,
    ROLE_HOLE,
    ROLE_OUTER,
    bake_lines,
    bake_polygons,
    clean,
    densify,
    densify_coords,
    offsets_from_counts,
    project,
    ring_twice_area,
    round_half_away,
    simplify_protected,
)
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.spans import edge_lengths

REPO = Path(__file__).resolve().parents[1]
AREAS = ("bangkok", "tokyo", "osaka", "kamikochi", "boston")


def area_box(key: str) -> list[float]:
    return tomllib.loads((REPO / "areas" / f"{key}.toml").read_text("utf-8"))["box"]


BOX = (10.0, 50.0, 10.1, 50.1)
PROJECTION = corner_projection(BOX)


def to_degrees(polygon_m: shapely.Geometry) -> bytes:
    """A geometry given in local metres, as WKB in degrees for the pipeline's input."""

    def back(coords: np.ndarray) -> np.ndarray:
        lon, lat = PROJECTION.inverse(coords[:, 0], coords[:, 1])
        return np.column_stack([lon, lat])

    return shapely.to_wkb(shapely.transform(polygon_m, back))


# ------------------------------------------------------------------------ densifying


def test_edge_of_2_5_km_is_projected_as_three_pieces() -> None:
    lon = np.array([10.0, 10.0])
    lat = np.array([50.0, 50.0 + 2500.0 / 111_229.0])  # one meridian edge of about 2.5 km
    length = float(edge_lengths(lon, lat)[0])
    assert 2000 < length < 3000
    line = LineString(np.column_stack([lon, lat]))
    dense = densify(np.array([line], dtype=object))[0]
    coords = shapely.get_coordinates(dense)
    assert len(coords) == 4
    # the new vertices lie on the line that is straight in degrees, at thirds
    assert np.allclose(coords[:, 0], 10.0)
    assert np.allclose(coords[1:3, 1], lat[0] + (lat[1] - lat[0]) * np.array([1 / 3, 2 / 3]))
    assert float(edge_lengths(coords[:, 0], coords[:, 1]).max()) <= DENSIFY_M


def test_short_edges_are_untouched() -> None:
    building = shapely.box(10.0, 50.0, 10.001, 50.001)
    out = densify(np.array([building], dtype=object))
    assert out[0] is building


def test_densified_before_projecting() -> None:
    # a forest polygon with one edge of about 3 km along a parallel
    width = 3000.0 / 71_700.0
    forest = shapely.Polygon([(10.0, 50.0), (10.0 + width, 50.0), (10.0 + width, 50.001)])
    projected = project(np.array([forest], dtype=object), PROJECTION)[0]
    ring = shapely.get_coordinates(shapely.get_exterior_ring(projected))
    # the edge along the parallel in three pieces, the closing diagonal of 3 002 m in four
    assert len(ring) == 4 + 2 + 3
    lon = 10.0 + width * np.array([1 / 3, 2 / 3])
    x, y = PROJECTION.forward(lon, np.array([50.0, 50.0]))
    assert np.array_equal(ring[1:3], np.column_stack([x, y]))


def test_densify_coords_keeps_lines_apart() -> None:
    coords = np.array([[10.0, 50.0], [10.0, 50.02], [11.0, 50.0], [11.0, 50.001]])
    out, offsets = densify_coords(coords, np.array([0, 2, 4]))
    assert offsets.tolist() == [0, 4, 6]  # 2.2 km in three pieces; the gap between lines kept
    assert out[4:].tolist() == coords[2:].tolist()


# --------------------------------------------------------------------------- rounding


def test_halves_away_from_zero() -> None:
    assert round_half_away(np.array([0.05, 0.15]), 0.1).tolist() == [1, 2]
    assert round_half_away(np.array([-0.05, -0.15]), 0.1).tolist() == [-1, -2]
    assert round_half_away(np.array([0.125, 0.375]), 0.25).tolist() == [1, 2]
    assert round_half_away(np.array([0.3, 0.1, 0.04]), 0.2).tolist() == [2, 1, 0]
    with pytest.raises(CitybakeError):
        round_half_away(np.array([1.0]), 0.0)


# --------------------------------------------------------------------------- clipping


def test_building_on_the_edge_is_kept_whole() -> None:
    inside_centre = shapely.box(-4.0, 100.0, 10.0, 110.0)  # centre x = 3 m, inside
    outside_centre = shapely.box(-10.0, 200.0, 4.0, 210.0)  # centre x = -3 m, outside
    result = bake_polygons(
        [to_degrees(inside_centre), to_degrees(outside_centre)], PROJECTION, 0.1, 0.0, whole=True
    )
    assert result.feature_count == 1 and result.source_index.tolist() == [0]
    assert result.x.min() == -40  # the part outside the box is still there, -4 m
    assert result.dropped[DROP_OUTSIDE] == 1


def test_extent_past_the_fetched_box_keeps_a_straddling_building() -> None:
    # the area's extent reaches 6 m past the box's west edge (x = 0 m); a building straddles
    # that edge with the centre of its bounding box 2 m west of it
    wider = AreaProjection(PROJECTION.tm, (-6.0, *PROJECTION.extent[1:]))
    building = shapely.box(-10.0, 100.0, 6.0, 110.0)
    result = bake_polygons([to_degrees(building)], wider, 0.1, 0.0, whole=True)
    assert result.feature_count == 1
    assert result.x.min() == -100 and result.x.max() == 60
    narrow = bake_polygons([to_degrees(building)], PROJECTION, 0.1, 0.0, whole=True)
    assert narrow.feature_count == 0


def test_area_layer_is_intersected_with_the_box() -> None:
    lake = shapely.box(-50.0, 100.0, 50.0, 200.0)
    result = bake_polygons([to_degrees(lake)], PROJECTION, 0.1, 0.0, whole=False)
    assert result.feature_count == 1
    assert result.x.min() == 0 and result.x.max() == 500


def test_line_leaving_the_box_ends_at_the_edge() -> None:
    line = LineString([(100.0, 100.0), (100.0, -100.0)])
    result = bake_lines([to_degrees(line)], PROJECTION, 0.1, 0.0)
    assert result.feature_count == 1
    assert sorted(result.y.tolist()) == [0, 1000]


def test_line_leaving_and_coming_back_is_one_feature_with_two_parts() -> None:
    line = LineString([(100.0, 100.0), (100.0, -100.0), (300.0, -100.0), (300.0, 100.0)])
    result = bake_lines([to_degrees(line)], PROJECTION, 0.1, 0.0)
    assert result.feature_count == 1 and result.part_count == 2


# --------------------------------------------------------------- simplify and clean


def test_protected_vertex_on_a_straight_run_survives() -> None:
    coords = np.array([[0.0, 0.0], [5.0, 0.0], [10.0, 0.0], [10.0, 0.2], [20.0, 0.0]])
    protected = np.array([False, True, False, False, False])
    keep = simplify_protected(coords, protected, 1.0)
    assert keep.tolist() == [True, True, False, False, True]
    x = np.array([0, 50, 200], dtype=np.int64)
    y = np.array([0, 0, 0], dtype=np.int64)
    cx, _cy, offsets, mask = clean(
        x,
        y,
        offsets_from_counts(np.array([3])),
        closed=False,
        protected=np.array([False, True, False]),
    )
    assert cx.tolist() == [0, 50, 200] and mask.tolist() == [False, True, False]


def test_repeated_and_collinear_vertices_are_removed() -> None:
    # a square with a repeated corner and a vertex in the middle of one side
    x = np.array([0, 10, 10, 20, 20, 0], dtype=np.int64)
    y = np.array([0, 0, 0, 0, 20, 20], dtype=np.int64)
    cx, cy, offsets, _ = clean(x, y, offsets_from_counts(np.array([6])), closed=True)
    assert list(zip(cx.tolist(), cy.tolist(), strict=True)) == [(0, 0), (20, 0), (20, 20), (0, 20)]
    assert offsets.tolist() == [0, 4]


def test_line_keeps_ends_and_turns() -> None:
    x = np.array([0, 10, 20, 20, 30], dtype=np.int64)
    y = np.array([0, 0, 0, 0, 10], dtype=np.int64)
    cx, cy, _, _ = clean(x, y, offsets_from_counts(np.array([5])), closed=False)
    assert list(zip(cx.tolist(), cy.tolist(), strict=True)) == [(0, 0), (20, 0), (30, 10)]


# ------------------------------------------------------------------- validation, winding


def test_simplification_that_breaks_a_ring_falls_back() -> None:
    thin = Polygon([(0, 0), (30, 0), (30, 0.4), (15, 0.6), (0, 0.4)])
    result = bake_polygons([to_degrees(thin)], PROJECTION, 0.1, 1.0, whole=True)
    assert result.feature_count == 1 and result.fallbacks == 1
    assert result.vertex_count == 5


def test_simplified_ring_that_crosses_itself_falls_back() -> None:
    # A thin outline (found by a seeded search): simplified at 0.3 m and rounded to 0.1 m,
    # its ring keeps five vertices and a non-zero area but crosses itself.
    points = [(7.95, 0.33), (4.61, 0.23), (1.42, 0.1), (6.4, 0.03), (9.59, 0.37), (8.33, 0.77)]
    points.append((0.88, 0.32))
    outline = Polygon([(x + 100, y + 100) for x, y in points])
    assert outline.is_valid
    simplified = shapely.simplify(
        shapely.transform(shapely.from_wkb(to_degrees(outline)), PROJECTION.forward_coords),
        0.3,
        preserve_topology=False,
    )
    rounded = [
        tuple(round_half_away(np.array(c), 0.1)) for c in shapely.get_coordinates(simplified)
    ]
    assert len(set(rounded)) == 5
    assert not shapely.LinearRing(rounded).is_simple
    result = bake_polygons([to_degrees(outline)], PROJECTION, 0.1, 0.3, whole=True)
    assert result.feature_count == 1 and result.fallbacks == 1
    assert result.vertex_count == 7  # the unsimplified outline, rounded


def test_nothing_valid_remains_is_counted() -> None:
    sliver = Polygon([(100, 100), (110, 100), (110, 100.02), (100, 100.02)])  # 2 cm wide
    result = bake_polygons([to_degrees(sliver)], PROJECTION, 0.1, 0.3, whole=True)
    assert result.feature_count == 0
    assert result.dropped[DROP_INVALID] == 1


def test_courtyard_winding_and_roles() -> None:
    # given clockwise outside and counter-clockwise courtyard: both must be turned
    outer = [(100, 100), (100, 120), (120, 120), (120, 100)]
    hole = [(105, 105), (115, 105), (115, 115), (105, 115)]
    result = bake_polygons([to_degrees(Polygon(outer, [hole]))], PROJECTION, 0.1, 0.0, whole=True)
    assert result.roles.tolist() == [ROLE_OUTER, ROLE_HOLE]
    area = ring_twice_area(result.x, result.y, result.vertex_offsets)
    assert area[0] > 0 and area[1] < 0
    assert result.vertex_offsets.tolist() == [0, 4, 8]  # closing vertices not repeated


def test_multipolygon_stays_one_feature() -> None:
    two = shapely.MultiPolygon([shapely.box(100, 100, 110, 110), shapely.box(120, 100, 130, 110)])
    result = bake_polygons([to_degrees(two)], PROJECTION, 0.1, 0.0, whole=True)
    assert result.feature_count == 1
    assert result.roles.tolist() == [ROLE_OUTER, ROLE_OUTER]


# ----------------------------------------------------------------------------- settings


def test_bake_toml_is_read_and_negative_tolerance_refused() -> None:
    settings = BakeSettings.from_mapping(tomllib.loads((REPO / "bake.toml").read_text("utf-8")))
    assert settings.tolerance("buildings") == 0.3
    assert settings.tolerance("segments") == 1.0
    bad = {"tolerance_m": {"buildings": -0.1, "segments": 1.0, "water": 1.0, "green": 2.0}}
    with pytest.raises(CitybakeError, match="buildings"):
        BakeSettings.from_mapping(bad)


def test_morton_interleaves_bits() -> None:
    assert morton(np.array([1, 0, 3]), np.array([0, 1, 3])).tolist() == [1, 2, 15]
