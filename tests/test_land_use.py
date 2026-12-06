"""The land use layer: kinds from land use, land and infrastructure, green left to the green
layer, merging per kind in each tile, the accounting. Synthetic raw rows only."""

from __future__ import annotations

from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Point, Polygon

import citybake.tiles.clip as clip_module
from area_fixture import corner_projection
from citybake.errors import CitybakeError
from citybake.layers import LAYERS
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.land_use import bake, land_use_kind
from citybake.settings import BakeSettings
from citybake.tiles import TileResult
from citybake.timing import StepTimer
from citymap.schema import LAND_USE_KINDS
from layer_tiles import layer_in, one_tile, polygons

BOX = (10.0, 50.0, 10.05, 50.03)
PROJECTION = corner_projection(BOX)
TOLERANCES = {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
SETTINGS = BakeSettings(tolerances_m=TOLERANCES)
K = {name: code for code, name in LAND_USE_KINDS.items()}


def box_m(x0: float, y0: float, x1: float, y1: float) -> Polygon:
    """A rectangle given in metres from the box's south-west corner, in degrees: each
    corner converted, since a box straight in degrees is turned slightly in the projection."""
    lon, lat = PROJECTION.inverse(np.array([x0, x1, x1, x0]), np.array([y0, y0, y1, y1]))
    return Polygon(np.column_stack([lon, lat]))


def point_m(x: float, y: float) -> Point:
    lon, lat = PROJECTION.inverse(np.array([x]), np.array([y]))
    return Point(lon[0], lat[0])


def row(raw_type: str, id: str, geometry: Any, subtype: str | None, cls: str | None) -> dict:
    return {"raw_type": raw_type, "id": id, "geometry": geometry, "subtype": subtype, "class": cls}


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    values = {
        name: np.array([r[name] for r in rows], dtype=object)
        for name in ("raw_type", "id", "subtype", "class")
    }
    values["geometry_wkb"] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
    return RawLayer(values=values)


def baked(rows: list[dict[str, Any]]) -> LayerOutput:
    return bake(raw_of(rows), PROJECTION, SETTINGS, StepTimer())


def merged(rows: list[dict[str, Any]]) -> TileResult:
    """The land use of the rows merged per kind in one tile that holds them all."""
    return one_tile(baked(rows), raw_of(rows), PROJECTION)


def kinds_by_id(out: LayerOutput, rows: list[dict[str, Any]]) -> dict[str, str]:
    """Per written feature, the id of the input standing for it and its kind name."""
    return {
        rows[i]["id"]: LAND_USE_KINDS[int(k)]
        for i, k in zip(out.geometry.source_index.tolist(), out.kind.tolist(), strict=True)
    }


def test_the_layer_is_registered_with_code_8() -> None:
    assert LAYERS["land_use"].CODE == 8


def test_pitch_in_a_school() -> None:
    rows = [
        row("land_use", "school", box_m(100, 100, 300, 300), "education", "school"),
        row("land_use", "pitch", box_m(150, 150, 200, 200), "recreation", "pitch"),
    ]
    out = baked(rows)
    assert kinds_by_id(out, rows) == {"school": "education", "pitch": "sport"}


@pytest.mark.parametrize(
    ("subtype", "cls", "kind"),
    [
        ("residential", "garages", "residential"),
        ("developed", "retail", "commercial"),
        ("developed", "institutional", "commercial"),
        ("developed", "industrial", "industrial"),
        ("developed", "brownfield", "construction"),
        ("resource_extraction", "quarry", "industrial"),
        ("medical", "hospital", "medical"),
        ("religious", "religious", "religious"),
        ("cemetery", "grave_yard", "cemetery"),
        ("recreation", "playground", "playground"),
        ("recreation", "stadium", "sport"),
        ("golf", "bunker", "sport"),
        ("winter_sports", "piste", "sport"),
        ("pedestrian", "plaza", "plaza"),
        ("construction", "greenfield", "construction"),
        ("landfill", "landfill", "construction"),
        ("horticulture", "garden", "garden"),
        ("transportation", "traffic_island", "transport"),
        ("military", "base", "military"),
        ("entertainment", "zoo", "entertainment"),
        ("campground", "camp_site", "entertainment"),
        ("agriculture", "farmland", "agriculture"),
        ("aquaculture", "fish_farm", "agriculture"),
        ("protected", "nature_reserve", "other"),
    ],
)
def test_kind_table(subtype: str, cls: str, kind: str) -> None:
    assert LAND_USE_KINDS[land_use_kind(subtype, cls)] == kind


def test_unknown_subtype() -> None:
    rows = [row("land_use", "nr", box_m(100, 100, 300, 300), "protected", "nature_reserve")]
    out = baked(rows)
    assert kinds_by_id(out, rows) == {"nr": "other"}
    assert out.figures["kind_0_by_subtype_and_class"] == {"protected/nature_reserve": 1}


def test_park_skipped() -> None:
    rows = [
        row("land_use", "park", box_m(100, 100, 300, 300), "park", "park"),
        row("land_use", "lawn", box_m(400, 100, 600, 300), "managed", "grass"),
    ]
    out = baked(rows)
    assert out.geometry.feature_count == 0
    assert out.read == 0 and sum(out.dropped.values()) == 0
    assert out.figures["skipped"] == {"as green": 2}


def test_parking_lot() -> None:
    rows = [
        row("infrastructure", "lot", box_m(100, 100, 150, 140), "transit", "parking"),
        row("infrastructure", "bikes", box_m(200, 100, 210, 105), "transit", "bicycle_parking"),
        row("infrastructure", "sign", point_m(300, 300), "transit", "parking"),
        row("infrastructure", "wall", box_m(400, 400, 401, 450), "barrier", "wall"),
    ]
    out = baked(rows)
    assert kinds_by_id(out, rows) == {"lot": "parking"}
    assert out.read == 2 and out.dropped["point"] == 1
    assert out.figures["skipped"] == {"not land use": 2}


def test_open_land_from_land() -> None:
    rows = [
        row("land", "shrub", box_m(100, 100, 200, 200), "shrub", "scrub"),
        row("land", "rock", box_m(300, 100, 400, 200), "rock", "bare_rock"),
        row("land", "beach", box_m(500, 100, 600, 200), "sand", "beach"),
        row("land", "marsh", box_m(700, 100, 800, 200), "wetland", "marsh"),
        row("land", "wood", box_m(900, 100, 1000, 200), "forest", "wood"),
    ]
    out = baked(rows)
    assert kinds_by_id(out, rows) == {
        "shrub": "shrub",
        "rock": "rock",
        "beach": "sand",
        "marsh": "wetland",
    }
    assert out.figures["skipped"] == {"not land use": 1}


@pytest.mark.parametrize(
    ("subtype", "cls", "kind"),
    [
        ("rock", "bare_rock", "rock"),
        ("rock", "rock", "rock"),
        ("rock", "stone", "rock"),
        ("rock", "scree", "scree"),
        ("rock", "shingle", "scree"),
        ("rock", "boulder_field", "rock"),  # a class the table does not name
        ("glacier", "glacier", "glacier"),
        ("sand", "beach", "sand"),
    ],
)
def test_rock_scree_and_glacier_by_class(subtype: str, cls: str, kind: str) -> None:
    rows = [row("land", "a", box_m(100, 100, 300, 300), subtype, cls)]
    assert kinds_by_id(baked(rows), rows) == {"a": kind}


def test_terrain_points_and_lines_are_not_drops_of_land_use() -> None:
    lon, lat = PROJECTION.inverse(np.array([100.0, 300.0]), np.array([100.0, 100.0]))
    edge = LineString(zip(lon, lat, strict=True))
    rows = [
        row("land", "peak", point_m(50, 50), "physical", "peak"),
        row("land", "stone", point_m(60, 60), "rock", "stone"),
        row("land", "cliff", edge, "physical", "cliff"),
        row("land", "rock-line", edge, "rock", "bare_rock"),
        row("land", "ice-line", edge, "glacier", "glacier"),  # not a terrain subtype: dropped
    ]
    out = baked(rows)
    assert out.geometry.feature_count == 0
    assert out.read == 1 and out.dropped["line"] == 1 and out.dropped["point"] == 0
    assert out.figures["skipped"] == {"as terrain points and walls": 4}


def test_a_track_given_as_a_line_is_dropped_and_counted() -> None:
    lon, lat = PROJECTION.inverse(np.array([100.0, 300.0]), np.array([100.0, 100.0]))
    rows = [row("land_use", "track", LineString(zip(lon, lat, strict=True)), "recreation", "track")]
    out = baked(rows)
    assert out.geometry.feature_count == 0 and out.dropped["line"] == 1 and out.read == 1


def test_two_touching_schools() -> None:
    rows = [
        row("land_use", "s1", box_m(100, 100, 200, 200), "education", "school"),
        row("land_use", "s2", box_m(200, 100, 300, 200), "education", "school"),
    ]
    out = baked(rows)
    assert out.geometry.feature_count == 2  # given whole
    tile = merged(rows)
    layer = layer_in(tile, 8)
    assert layer is not None and layer.kind.tolist() == [K["education"]]
    # both schools are credited with the merged feature
    assert tile.sources["land_use"] == [[0, 1]]


def test_kinds_are_not_merged_with_each_other() -> None:
    rows = [
        row("land_use", "s1", box_m(100, 100, 200, 200), "education", "school"),
        row("land_use", "h1", box_m(200, 100, 300, 200), "medical", "hospital"),
    ]
    assert len(polygons(layer_in(merged(rows), 8))) == 2


def test_merge_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*_: object) -> object:
        return None  # the merge of a tile could not be used

    monkeypatch.setattr(clip_module, "merge_pieces", fail)
    rows = [
        row("infrastructure", "p1", box_m(100, 100, 200, 200), "transit", "parking"),
        row("infrastructure", "p2", box_m(200, 100, 300, 200), "transit", "parking"),
    ]
    tile = merged(rows)
    assert len(polygons(layer_in(tile, 8))) == 2
    assert tile.polygons["land_use"]["unmerged"] == 1


def test_land_use_accounted_for() -> None:
    rows = [
        row("land_use", "s1", box_m(100, 100, 200, 200), "education", "school"),
        row("land_use", "s2", box_m(200, 100, 300, 200), "education", "school"),
        row("land_use", "c1", box_m(400, 100, 500, 200), "cemetery", "cemetery"),
        row("land_use", "far", box_m(-900, -900, -800, -800), "cemetery", "cemetery"),
        row("land_use", "pt", point_m(50, 50), "pedestrian", "plaza"),
        row("infrastructure", "lot", box_m(600, 100, 650, 140), "transit", "parking"),
        row("land_use", "park", box_m(700, 100, 800, 200), "park", "park"),
    ]
    out = baked(rows)
    assert out.geometry.feature_count + sum(out.dropped.values()) == out.read == 6
    assert out.dropped["point"] == 1
    assert out.figures["read_by_kind"] == {"cemetery": 2, "education": 2, "parking": 1, "plaza": 1}
    assert out.figures["written_by_kind"] == {"cemetery": 2, "education": 2, "parking": 1}
    tile = merged(rows)
    # the far cemetery lies outside the tile: no piece of it is in it
    assert sorted(i for inputs in tile.sources["land_use"] for i in inputs) == [0, 1, 2, 4]
    assert len(tile.sources["land_use"]) == 3  # the two schools merged


def test_land_use_tolerance_from_the_settings() -> None:
    settings = BakeSettings.from_mapping({"tolerance_m": {**TOLERANCES, "land_use": 3.0}})
    assert settings.tolerance("land_use") == 3.0
    assert SETTINGS.tolerance("land_use") == 2.0
    assert SETTINGS.as_dict()["tolerance_m"]["land_use"] == 2.0
    with pytest.raises(CitybakeError, match="land_use"):
        BakeSettings.from_mapping({"tolerance_m": {**TOLERANCES, "land_use": -1.0}})
