"""The viewer's named views: each target lies in its area's box and names a landmark found
in the fetched data."""

from __future__ import annotations

import json
import tomllib
from collections.abc import Callable
from pathlib import Path
from typing import Any

import duckdb
import pytest

REPO = Path(__file__).resolve().parents[1]
VIEWS: dict[str, Any] = json.loads((REPO / "viewer" / "views.json").read_text("utf-8"))


def area_box(area: str) -> list[float]:
    return tomllib.loads((REPO / "areas" / f"{area}.toml").read_text("utf-8"))["box"]


def test_every_area_has_views() -> None:
    areas = sorted(p.stem for p in (REPO / "areas").glob("*.toml"))
    assert sorted(VIEWS) == areas
    for area, entry in VIEWS.items():
        assert entry["file"] == f"/data/baked/{area}.city.parquet"
        assert entry["box"] == area_box(area)
        assert "overview" in entry["views"]
        assert len(entry["views"]) >= 2


@pytest.mark.parametrize("area", sorted(VIEWS))
def test_targets_lie_in_the_box(area: str) -> None:
    west, south, east, north = area_box(area)
    for name, view in VIEWS[area]["views"].items():
        cam = view["cam"]
        assert west <= cam["lon"] <= east and south <= cam["lat"] <= north, name
        assert cam["distance"] > 0 and 0 <= cam["tilt"] < 90, name
        if name == "overview":
            assert view["landmark"] is None
            assert (cam["heading"], cam["tilt"]) == (315, 45)
        else:
            landmark = view["landmark"]
            assert landmark["id"] and landmark["name"] and landmark["type"], name


@pytest.mark.realdata
@pytest.mark.parametrize("area", sorted(VIEWS))
def test_landmarks_are_in_the_data(area: str, raw_area: Callable[[str], Path]) -> None:
    folder = sorted(raw_area(area).glob("*/manifest.json"))[-1].parent
    con = duckdb.connect()
    for name, view in VIEWS[area]["views"].items():
        landmark = view["landmark"]
        if landmark is None:
            continue
        path = (folder / f"{landmark['type']}.parquet").as_posix()
        row = con.execute(
            f"SELECT names.primary FROM read_parquet('{path}') WHERE id = ?", [landmark["id"]]
        ).fetchone()
        assert row is not None, f"{area} {name}: {landmark['id']} not in {landmark['type']}"
        assert row[0] == landmark["name"], name


def test_close_views_of_markings_exist() -> None:
    """Tokyo, Osaka, Boston and Bangkok have a view `markings` 200 to 300 m from its target."""
    views = json.loads((REPO / "viewer" / "views.json").read_text(encoding="utf-8"))
    for area in ("tokyo", "osaka", "boston", "bangkok"):
        cam = views[area]["views"]["markings"]["cam"]
        assert 200 <= cam["distance"] <= 300, area
    assert "markings" not in views["kamikochi"]["views"]


def test_close_view_of_a_road_on_a_slope_exists() -> None:
    """Kamikōchi has a view `slope-road` 250 to 350 m from a point of 上高地公園線."""
    views = json.loads((REPO / "viewer" / "views.json").read_text(encoding="utf-8"))
    view = views["kamikochi"]["views"]["slope-road"]
    assert 250 <= view["cam"]["distance"] <= 350
    assert view["landmark"]["type"] == "segment"
    assert view["landmark"]["name"] == "上高地公園線"
