"""The green layer: sources by kind, the forest source and land cover level, merging per
kind, the failed merge, single trees, the settings, and the land cover credit."""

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
from shapely.errors import GEOSException
from shapely.geometry import Point, Polygon

from citybake.errors import CitybakeError
from citybake.layers import green_areas, trees, water
from citybake.layers.base import RawLayer
from citybake.projection import LocalProjection
from citybake.settings import BakeSettings, GreenSettings
from citybake.timing import StepTimer

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 50.0, 10.03, 50.02)
PROJECTION = LocalProjection.for_box(*BOX)
SETTINGS = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
)


def box_m(x0: float, y0: float, x1: float, y1: float) -> Polygon:
    lon, lat = PROJECTION.inverse(np.array([x0, x1]), np.array([y0, y1]))
    return shapely.box(lon[0], lat[0], lon[1], lat[1])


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
    assert out.dropped["single tree"] == 1
    assert out.figures["skipped_not_green"] == 2  # residential land use, forest of `land`
    assert out.read == 7 - 1  # every row but the residential one and the unused forest
    assert out.accounted + sum(out.dropped.values()) == out.read


def test_forest_source_switched_to_land() -> None:
    out = bake(sample(), GreenSettings(forest_source="land"))
    forest = np.flatnonzero(out.kind == 3)
    assert len(forest) == 1
    assert out.geometry.source_index[forest].tolist() == [3]  # row 4, from `land`
    assert out.figures["forest_source"] == "land"
    assert out.dropped["coarser level"] == 0


def test_both_forest_sources_merge_as_one_kind() -> None:
    rows = sample()
    rows[4] = row(5, "land_cover", box_m(1300, 0, 1900, 400), "forest", zoom=8)  # overlaps row 4
    out = bake(rows, GreenSettings(forest_source="both"))
    assert int((out.kind == 3).sum()) == 1


def test_park_containing_forest_keeps_both() -> None:
    rows = [
        row(1, "land_use", box_m(0, 0, 1000, 1000), "park", "park"),
        row(2, "land_cover", box_m(200, 200, 600, 600), "forest", zoom=8),
    ]
    out = bake(rows)
    assert sorted(out.kind.tolist()) == [1, 3]
    park = np.flatnonzero(out.kind == 1)[0]
    g = out.geometry
    # the park keeps its own outline, with no hole where the forest is
    assert int(g.part_offsets[park + 1] - g.part_offsets[park]) == 1
    assert out.figures["forest_over_park_or_grass_km2"] == pytest.approx(0.16, abs=1e-4)


def test_failed_merge_keeps_the_polygons(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(_: Any) -> Any:
        raise GEOSException("forced")

    monkeypatch.setattr(water, "_union_all", fail)
    rows = [
        row(1, "land_cover", box_m(0, 0, 300, 300), "forest", zoom=8),
        row(2, "land_cover", box_m(300, 0, 600, 300), "forest", zoom=8),
    ]
    out = bake(rows)
    assert out.figures["failed_merges"] == 1  # the forest; kinds without polygons do not merge
    assert int((out.kind == 3).sum()) == 2


def test_single_trees_as_a_layer_when_enabled() -> None:
    settings = replace(SETTINGS, green=GreenSettings(single_trees=True))
    raw = raw_of(sample())
    assert trees.enabled(settings) and not trees.enabled(SETTINGS)
    out = trees.bake(raw, PROJECTION, settings, StepTimer())
    assert out.geometry.feature_count == 1
    assert np.diff(out.geometry.vertex_offsets).tolist() == [1]
    green = green_areas.bake(raw, PROJECTION, settings, StepTimer())
    assert green.dropped["single tree"] == 0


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
    report = REPO / "data" / "baked" / "kamikochi.report.json"
    if not report.is_file():
        pytest.skip("needs a bake: citybake bake kamikochi")
    data = json.loads(report.read_text("utf-8"))
    if "green_areas" not in data["layers"]:
        pytest.skip("kamikochi was baked without green_areas")
    notice = (REPO / "data" / "baked" / "kamikochi.NOTICE.txt").read_text("utf-8")
    assert "ESA WorldCover" in notice
    assert "ESA WorldCover" in data["sources"]


def test_green_settings_leave_the_format_settings_alone() -> None:
    data = tomllib.loads((REPO / "bake.toml").read_text("utf-8"))
    data["format"]["zstd_level"] = 19
    data["green"]["land_cover_level"] = 8
    settings = BakeSettings.from_mapping(data)
    assert settings.zstd_level == 19
    assert settings.green.land_cover_level == 8
