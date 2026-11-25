"""The water layers: drops, whole polygons merged in each tile with islands and seams, the
failed merge, line kinds and lines cut at tile borders, the whole-map block, and the report
figures."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, MultiPolygon, Point, Polygon

import citybake.tiles.clip as clip_module
from area_fixture import corner_projection
from citybake.blocks import WHOLE_MAP, BlockGrid, assign_blocks
from citybake.layers import water, water_areas, water_lines
from citybake.layers.base import RawLayer
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap.schema import WATER_LINE_KINDS
from layer_tiles import in_tiles, layer_in, one_tile, polygons

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 50.0, 10.05, 50.03)
PROJECTION = corner_projection(BOX)
SETTINGS = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
)


def box_m(x0: float, y0: float, x1: float, y1: float) -> Polygon:
    """A rectangle given in metres from the box's south-west corner, in degrees: each
    corner converted, since a box straight in degrees is turned slightly in the projection."""
    lon, lat = PROJECTION.inverse(np.array([x0, x1, x1, x0]), np.array([y0, y0, y1, y1]))
    return Polygon(np.column_stack([lon, lat]))


def ring_m(
    x0: float, y0: float, x1: float, y1: float, hole: tuple[float, float, float, float]
) -> Polygon:
    outer = box_m(x0, y0, x1, y1)
    inner = box_m(*hole)
    return Polygon(outer.exterior.coords, [inner.exterior.coords[::-1]])


def line_m(*points: tuple[float, float]) -> LineString:
    xs, ys = zip(*points, strict=True)
    lon, lat = PROJECTION.inverse(np.array(xs, dtype=float), np.array(ys, dtype=float))
    return LineString(np.column_stack([lon, lat]))


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    data: dict[str, np.ndarray] = {
        "id": np.array([r["id"] for r in rows], dtype=object),
        "geometry_wkb": np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object),
        "subtype": np.array([r.get("subtype", "water") for r in rows], dtype=object),
        "class": np.array([r.get("class") for r in rows], dtype=object),
    }
    return RawLayer(values=data)


def w(i: int, geometry: Any, subtype: str = "water", cls: str | None = "water") -> dict[str, Any]:
    return {"id": f"w{i:03d}", "geometry": geometry, "subtype": subtype, "class": cls}


def areas(rows: list[dict[str, Any]]) -> Any:
    return water_areas.bake(raw_of(rows), PROJECTION, SETTINGS, StepTimer())


def merged(rows: list[dict[str, Any]]) -> Any:
    """The water polygons of the rows merged in one tile that holds them all."""
    return one_tile(areas(rows), raw_of(rows), PROJECTION)


def lines(rows: list[dict[str, Any]]) -> Any:
    return water_lines.bake(raw_of(rows), PROJECTION, SETTINGS, StepTimer())


def polygons_of(out: Any) -> list[Polygon]:
    g = out.geometry
    result = []
    for f in range(g.feature_count):
        rings = []
        for p in range(g.part_offsets[f], g.part_offsets[f + 1]):
            a, b = g.vertex_offsets[p], g.vertex_offsets[p + 1]
            rings.append(np.column_stack([g.x[a:b], g.y[a:b]]) * SETTINGS.unit_m)
        result.append(Polygon(rings[0], rings[1:]))
    return result


# ----------------------------------------------------------------------------- drops


def test_label_features_and_points_are_dropped() -> None:
    rows = [
        w(1, box_m(100, 100, 300, 300), subtype="physical", cls="bay"),
        w(2, Point(10.01, 50.01), subtype="spring", cls="spring"),
        w(3, box_m(400, 100, 600, 300), subtype="pond", cls="pond"),
        w(4, line_m((100, 500), (900, 500)), subtype="stream", cls="stream"),
        w(5, Point(10.02, 50.01), subtype="physical", cls="waterfall"),
    ]
    a = areas(rows)
    assert a.dropped["label only"] == 2 and a.dropped["point"] == 1
    assert a.dropped["line (in water_lines)"] == 1
    assert a.geometry.feature_count == 1
    assert a.geometry.feature_count + sum(a.dropped.values()) == a.read == 5
    lo = lines(rows)
    assert lo.dropped["label only"] == 2 and lo.dropped["polygon (in water_areas)"] == 1
    assert lo.geometry.feature_count == 1
    assert lo.geometry.feature_count + sum(lo.dropped.values()) == lo.read


# ----------------------------------------------------------------------------- merge


def test_polygons_are_given_whole_and_unmerged() -> None:
    out = areas([w(1, box_m(0, 0, 600, 600)), w(2, box_m(300, 300, 900, 900))])
    assert out.geometry.feature_count == 2
    assert out.geometry.source_index.tolist() == [0, 1]
    (a, b) = polygons_of(out)
    assert a.area == pytest.approx(600 * 600, rel=1e-6)
    assert b.area == pytest.approx(600 * 600, rel=1e-6)


def test_tiled_sea_becomes_one_polygon() -> None:
    # off the tile's own border at y = 0, where a vertex is kept as a cut point
    tiles = [
        w(i, box_m(1000 * i + 100, 100, 1000 * (i + 1) + 100, 900), subtype="ocean", cls="ocean")
        for i in range(3)
    ]
    tile = merged(tiles)
    (sea,) = polygons(layer_in(tile, 3))
    assert sea.area == pytest.approx(3000 * 800, rel=1e-6)
    assert len(sea.exterior.coords) - 1 == 4  # no vertices left on the seams
    assert tile.sources["water_areas"] == [[0, 1, 2]]  # three polygons into the merge, one out


def test_overlapping_pieces_merge() -> None:
    rows = [w(1, box_m(0, 0, 600, 600)), w(2, box_m(300, 300, 900, 900))]
    (polygon,) = polygons(layer_in(merged(rows), 3))
    assert polygon.area < 2 * 600 * 600


def test_moat_keeps_its_island() -> None:
    moat = ring_m(100, 100, 700, 700, (250, 250, 550, 550))
    out = areas([w(1, moat, subtype="canal", cls="moat")])
    (polygon,) = polygons_of(out)
    assert len(polygon.interiors) == 1
    assert polygon.area == pytest.approx(600 * 600 - 300 * 300, rel=1e-6)
    (in_tile,) = polygons(layer_in(merged([w(1, moat, subtype="canal", cls="moat")]), 3))
    assert len(in_tile.interiors) == 1


def test_moat_drawn_in_two_halves_keeps_its_island() -> None:
    def polygon_m(*points: tuple[float, float]) -> Polygon:
        xs, ys = zip(*points, strict=True)
        lon, lat = PROJECTION.inverse(np.array(xs, dtype=float), np.array(ys, dtype=float))
        return Polygon(np.column_stack([lon, lat]))

    # two U shapes that meet along y = 400 m, sharing their vertices there
    north = polygon_m(
        (100, 400),
        (250, 400),
        (250, 550),
        (550, 550),
        (550, 400),
        (700, 400),
        (700, 700),
        (100, 700),
    )
    south = polygon_m(
        (100, 100),
        (700, 100),
        (700, 400),
        (550, 400),
        (550, 250),
        (250, 250),
        (250, 400),
        (100, 400),
    )
    tile = merged(
        [w(1, north, subtype="canal", cls="moat"), w(2, south, subtype="canal", cls="moat")]
    )
    (polygon,) = polygons(layer_in(tile, 3))
    assert len(polygon.interiors) == 1


def test_failed_merge_keeps_the_polygons_and_counts(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*_: Any) -> Any:
        return None  # the merge of a tile could not be used

    monkeypatch.setattr(clip_module, "merge_pieces", fail)
    tile = merged([w(1, box_m(0, 0, 500, 500)), w(2, box_m(500, 0, 1000, 500))])
    assert tile.polygons["water_areas"]["unmerged"] == 1
    assert len(polygons(layer_in(tile, 3))) == 2


def test_invalid_input_is_repaired_before_the_merge() -> None:
    bow = Polygon(
        box_m(0, 0, 400, 400).exterior.coords[:1]
        + box_m(0, 0, 400, 400).exterior.coords[2:3]
        + box_m(0, 0, 400, 400).exterior.coords[1:2]
        + box_m(0, 0, 400, 400).exterior.coords[3:4]
    )
    assert not bow.is_valid
    out = areas([w(1, bow)])
    assert out.figures["repaired_before_merge"] == 1
    assert out.geometry.feature_count >= 1


def test_polygon_clipped_to_its_tile_not_to_the_box() -> None:
    w_m = PROJECTION.width_m
    rows = [w(1, box_m(w_m + 100, 0, w_m + 400, 300)), w(2, box_m(900, 0, 1300, 300))]
    out = areas(rows)
    assert out.geometry.feature_count == 2  # nothing is dropped for lying past the box
    (tile,) = in_tiles(out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=[(0, 0)])
    (polygon,) = polygons(layer_in(tile, 3))
    assert polygon.bounds[2] == pytest.approx(1000.0, abs=0.05)  # the tile's east border
    assert tile.sources["water_areas"] == [[1]]


def test_merged_polygon_credits_every_input_and_takes_the_first_id() -> None:
    tile = merged([w(1, box_m(0, 0, 500, 500)), w(2, box_m(500, 0, 1000, 500))])
    assert tile.ids["water_areas"] == ["w001"]
    assert tile.sources["water_areas"] == [[0, 1]]


def test_river_across_the_map_goes_into_the_whole_map_block() -> None:
    river = box_m(0, 1300, PROJECTION.width_m, 1500)
    out = areas([w(1, river, subtype="river", cls="river")])
    block_units = round(SETTINGS.block_m / SETTINGS.unit_m)
    west, south, east, north = (round(v / SETTINGS.unit_m) for v in PROJECTION.extent)
    index, *_ = assign_blocks(out.geometry, BlockGrid.over((west, south, east, north), block_units))
    assert index.tolist() == [WHOLE_MAP]


# ------------------------------------------------------------------------------- lines


FOUND_LINE_CLASSES = ["canal", "ditch", "drain", "fish_pass", "river", "stream", "tidal_channel"]


def test_every_line_class_found_maps_to_a_code() -> None:
    assert all(water.line_kind(c) != 0 for c in FOUND_LINE_CLASSES)
    assert water.line_kind("river") == 1 and water.line_kind("stream") == 2
    assert water.line_kind("canal") == 3 and water.line_kind("drain") == 4
    assert water.line_kind("ditch") == 5 and water.line_kind("fish_pass") == 6
    assert water.line_kind("lava_flow") == 0 and water.line_kind(None) == 0
    assert set(WATER_LINE_KINDS.values()) == {
        "unknown",
        "river",
        "stream",
        "canal",
        "drain",
        "ditch",
        "other",
    }


def test_stream_line_is_whole_and_cut_by_the_tiles_with_its_kind() -> None:
    w_m = PROJECTION.width_m
    rows = [w(1, line_m((w_m - 300, 100), (w_m + 300, 100)), subtype="stream", cls="stream")]
    out = lines(rows)
    assert out.kind.tolist() == [2]
    xs = out.geometry.x * SETTINGS.unit_m
    assert xs.max() == pytest.approx(w_m + 300, abs=0.05)  # not clipped at the box
    assert out.figures["by_kind"]["stream"] == 1
    edge = 500.0
    border = (w_m // edge) * edge  # the tile border the stream crosses
    i = int(border // edge)
    tiles = in_tiles(out, raw_of(rows), PROJECTION, size_m=edge, tiles=[(i - 1, 0), (i, 0)])
    pieces = [layer_in(tile, 4) for tile in tiles]
    assert all(p is not None and p.kind.tolist() == [2] for p in pieces)
    west = pieces[0]
    assert west is not None and west.x.max() * SETTINGS.unit_m == pytest.approx(border)


# ----------------------------------------------------------------------------- real data


@pytest.mark.realdata
@pytest.mark.parametrize("area", ["bangkok", "tokyo", "osaka", "kamikochi", "boston"])
def test_water_report_adds_up(area: str, raw_area: Callable[[str], Path]) -> None:
    raw_area(area)
    report_path = REPO / "data" / "baked" / area / "report.json"
    if not report_path.is_file():
        pytest.skip(f"needs the tile set: citybake bake {area}")
    report = json.loads(report_path.read_text("utf-8"))
    for name in ("water_areas", "water_lines"):
        if name not in report["layers"]:
            pytest.skip(f"{area} was baked without {name}")
        assert report["layers"][name]["adds_up"], name
    assert report["figures"]["water_areas"]["areas_consistent"]


def test_multipolygon_input_is_one_feature_and_two_polygons_in_a_tile() -> None:
    two = MultiPolygon([box_m(0, 0, 100, 100), box_m(300, 0, 400, 100)])
    out = areas([w(1, two)])
    assert out.geometry.feature_count == 1
    assert np.diff(out.geometry.part_offsets).tolist() == [2]
    assert len(polygons(layer_in(merged([w(1, two)]), 3))) == 2
