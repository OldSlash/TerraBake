"""The green layer: sources by kind, the forest source and land cover level, merging per
kind in each tile, the failed merge, the settings, and the land cover credit; and the trees
mapped one by one, which are the `trees` layer and which the green layer skips."""

from __future__ import annotations

import json
import tomllib
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import Point, Polygon

import citybake.tiles.clip as clip_module
from area_fixture import corner_projection
from citybake.errors import CitybakeError
from citybake.layers import green_areas, trees
from citybake.layers.base import RawLayer
from citybake.settings import BakeSettings, GreenSettings
from citybake.timing import StepTimer
from layer_tiles import layer_in, one_tile, polygons

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 50.0, 10.03, 50.02)
PROJECTION = corner_projection(BOX)
SETTINGS = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
)


def box_m(x0: float, y0: float, x1: float, y1: float) -> Polygon:
    """A rectangle given in metres from the box's south-west corner, in degrees: each
    corner converted, since a box straight in degrees is turned slightly in the projection."""
    lon, lat = PROJECTION.inverse(np.array([x0, x1, x1, x0]), np.array([y0, y0, y1, y1]))
    return Polygon(np.column_stack([lon, lat]))


def row(
    i: int,
    raw_type: str,
    geometry: Any,
    subtype: str,
    cls: str | None = None,
    zoom: int | None = None,
) -> dict[str, Any]:
    return {
        "id": f"g{i:03d}",
        "raw_type": raw_type,
        "geometry": geometry,
        "subtype": subtype,
        "class": cls,
        "cartography": None if zoom is None else {"min_zoom": zoom, "max_zoom": zoom + 7},
    }


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    values = {
        name: np.array([r[name] for r in rows], dtype=object)
        for name in ("id", "raw_type", "subtype", "class", "cartography")
    }
    values["geometry_wkb"] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
    return RawLayer(values=values)


def bake(rows: list[dict[str, Any]], green: GreenSettings | None = None) -> Any:
    settings = replace(SETTINGS, green=green or GreenSettings())
    return green_areas.bake(raw_of(rows), PROJECTION, settings, StepTimer())


def merged(rows: list[dict[str, Any]], green: GreenSettings | None = None) -> Any:
    """The green polygons of the rows merged per kind in one tile that holds them all."""
    return one_tile(bake(rows, green), raw_of(rows), PROJECTION)


def sample() -> list[dict[str, Any]]:
    return [
        row(1, "land_use", box_m(0, 0, 400, 400), "park", "park"),
        row(2, "land_use", box_m(500, 0, 700, 200), "managed", "grass"),
        row(3, "land", box_m(800, 0, 900, 100), "grass", "grassland"),
        row(4, "land", box_m(1000, 0, 1400, 400), "forest", "forest"),
        row(5, "land_cover", box_m(1500, 0, 1900, 400), "forest", zoom=8),
        row(6, "land_cover", box_m(1500, 0, 1900, 400), "forest", zoom=0),
        row(7, "land_use", box_m(2000, 0, 2100, 100), "residential", "residential"),
        row(8, "land", Point(10.001, 50.001), "tree", "tree"),
    ]


def test_sources_by_kind_with_land_cover_forest() -> None:
    out = bake(sample())
    assert sorted(out.kind.tolist()) == [1, 2, 2, 3]
    assert out.figures["forest_source"] == "land_cover"
    assert out.dropped["coarser level"] == 1
    assert "single tree" not in out.dropped
    # residential land use, forest of `land`, the mapped tree
    assert out.figures["skipped_not_green"] == 3
    assert out.read == 8 - 3
    assert out.geometry.feature_count + sum(out.dropped.values()) == out.read


def test_forest_source_switched_to_land() -> None:
    out = bake(sample(), GreenSettings(forest_source="land"))
    forest = np.flatnonzero(out.kind == 3)
    assert len(forest) == 1
    assert out.geometry.source_index[forest].tolist() == [3]  # row 4, from `land`
    assert out.figures["forest_source"] == "land"
    assert out.dropped["coarser level"] == 0


def test_both_forest_sources_merge_as_one_kind() -> None:
    rows = sample()
    rows[4] = row(5, "land_cover", box_m(1300, 100, 1900, 400), "forest", zoom=8)  # overlaps row 4
    rows[3] = row(4, "land", box_m(1000, 100, 1400, 400), "forest", "forest")
    out = bake(rows, GreenSettings(forest_source="both"))
    assert int((out.kind == 3).sum()) == 2  # given whole
    layer = layer_in(merged(rows, GreenSettings(forest_source="both")), 5)
    assert layer is not None and int((layer.kind == 3).sum()) == 1


def test_park_containing_forest_keeps_both() -> None:
    rows = [
        row(1, "land_use", box_m(100, 100, 1100, 1100), "park", "park"),
        row(2, "land_cover", box_m(300, 300, 700, 700), "forest", zoom=8),
    ]
    tile = merged(rows)
    layer = layer_in(tile, 5)
    assert layer is not None and sorted(layer.kind.tolist()) == [1, 3]
    park = int(np.flatnonzero(layer.kind == 1)[0])
    # the park keeps its own outline, with no hole where the forest is
    assert int(layer.part_offsets[park + 1] - layer.part_offsets[park]) == 1
    overlap = green_areas.tile_figures(layer, 0.1)["forest_over_park_or_grass_km2"]
    assert overlap == pytest.approx(0.16, abs=1e-4)


def test_failed_merge_keeps_the_polygons(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*_: Any) -> Any:
        return None  # the merge of a tile could not be used

    monkeypatch.setattr(clip_module, "merge_pieces", fail)
    rows = [
        row(1, "land_cover", box_m(100, 100, 300, 300), "forest", zoom=8),
        row(2, "land_cover", box_m(300, 100, 600, 300), "forest", zoom=8),
    ]
    tile = merged(rows)
    # the forest; kinds without polygons do not merge
    assert tile.polygons["green_areas"]["unmerged"] == 1
    assert len(polygons(layer_in(tile, 5))) == 2


def test_mapped_trees_baked() -> None:
    raw = raw_of(sample())
    out = trees.bake(raw, PROJECTION, SETTINGS, StepTimer())
    assert out.geometry.feature_count == 1
    assert np.diff(out.geometry.vertex_offsets).tolist() == [1]
    assert out.read == out.figures["mapped_points"] == 1
    assert out.figures["written"] + sum(out.dropped.values()) == out.read
    green = green_areas.bake(raw, PROJECTION, SETTINGS, StepTimer())
    assert "single tree" not in green.dropped
    assert "single_trees" not in green.figures


def test_layer_left_out_leaves_green_counts_alone() -> None:
    with_tree = bake(sample())
    without_tree = bake(sample()[:-1])
    assert with_tree.read == without_tree.read
    assert with_tree.dropped == without_tree.dropped


def test_tree_outside_the_box_is_given_for_its_tile() -> None:
    rows = [*sample(), row(9, "land", Point(BOX[0] - 0.001, BOX[1] + 0.001), "tree")]
    out = trees.bake(raw_of(rows), PROJECTION, SETTINGS, StepTimer())
    assert out.read == out.figures["mapped_points"] == 2
    assert out.geometry.feature_count == out.figures["written"] == 2
    assert out.dropped == {}
    assert int(out.geometry.x.min()) < 0  # west of the box, in the tile west of it


def test_area_without_mapped_trees() -> None:
    out = trees.bake(raw_of(sample()[:-1]), PROJECTION, SETTINGS, StepTimer())
    assert out.geometry.feature_count == 0
    assert out.read == 0


@pytest.mark.parametrize("key", ["single_trees", "tree_spacing_m", "tree_colour"])
def test_old_settings_file_is_refused(key: str) -> None:
    data = tomllib.loads((REPO / "bake.toml").read_text("utf-8"))
    data["green"][key] = False
    with pytest.raises(CitybakeError, match=f"green.{key}"):
        BakeSettings.from_mapping(data)


def test_settings_in_the_header_hold_only_the_green_keys() -> None:
    data = tomllib.loads((REPO / "bake.toml").read_text("utf-8"))
    green = BakeSettings.from_mapping(data).as_dict()["green"]
    assert set(green) == {"forest_source", "land_cover_level"}


def test_unknown_forest_source_is_refused() -> None:
    data = tomllib.loads((REPO / "bake.toml").read_text("utf-8"))
    data["green"]["forest_source"] = "satellite"
    with pytest.raises(CitybakeError, match="forest_source"):
        BakeSettings.from_mapping(data)
    data["green"]["forest_source"] = "land"
    assert BakeSettings.from_mapping(data).green.forest_source == "land"


@pytest.mark.realdata
def test_land_cover_forest_carries_its_credit(raw_area: Callable[[str], Path]) -> None:
    raw_area("kamikochi")
    report = REPO / "data" / "baked" / "kamikochi" / "report.json"
    if not report.is_file():
        pytest.skip("needs the tile set: citybake bake kamikochi")
    data = json.loads(report.read_text("utf-8"))
    if "green_areas" not in data["layers"]:
        pytest.skip("kamikochi was baked without green_areas")
    notice = (REPO / "data" / "baked" / "kamikochi" / "NOTICE.txt").read_text("utf-8")
    assert "ESA WorldCover" in notice
    assert "ESA WorldCover" in data["sources"]


def test_green_settings_leave_the_format_settings_alone() -> None:
    data = tomllib.loads((REPO / "bake.toml").read_text("utf-8"))
    data["format"]["zstd_level"] = 19
    data["green"]["land_cover_level"] = 8
    settings = BakeSettings.from_mapping(data)
    assert settings.zstd_level == 19
    assert settings.green.land_cover_level == 8


def test_tile_figure_of_a_forest_with_two_outer_rings() -> None:
    from citymap import LayerArrays

    def square(x0: int, y0: int, side: int) -> list[tuple[int, int]]:
        return [(x0, y0), (x0 + side, y0), (x0 + side, y0 + side), (x0, y0 + side)]

    rings = [square(0, 0, 100), square(200, 0, 100), square(250, 0, 100)]
    xs = [x for ring in rings for x, _ in ring]
    ys = [y for ring in rings for _, y in ring]
    layer = LayerArrays(
        code=5,
        block=np.zeros(2, dtype=np.int64),
        kind=np.array([3, 1]),  # a forest of two outer rings, a park over half its second
        part_offsets=np.array([0, 2, 3]),
        vertex_offsets=np.array([0, 4, 8, 12]),
        x=np.array(xs, dtype=np.int64),
        y=np.array(ys, dtype=np.int64),
        roles=np.zeros(3, dtype=np.uint8),
    )
    figures = green_areas.tile_figures(layer, 0.1)
    # the park covers 50 x 100 units of the forest's second ring: 50 m², not a hole
    assert figures["forest_over_park_or_grass_km2"] == pytest.approx(50 * 100 * 0.01 / 1e6)
