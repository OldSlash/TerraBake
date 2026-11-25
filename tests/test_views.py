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
        assert entry["set"] == f"/data/baked/{area}/index.json"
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
        elif "starts_from" in view:
            # a view on a tile corner with terrain: the corner nearest another view's target
            assert view["landmark"] is None and view["starts_from"] in VIEWS[area]["views"], name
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


CORNER_VIEWS = {
    "tokyo": ["seam-expressway"],
    "boston": ["seam-river", "seam-harbour"],
    "bangkok": ["seam-river"],
    "osaka": ["seam-river"],
    "kamikochi": ["seam-switchback"],
}


def inner_corners(area: str) -> tuple[Any, set[tuple[int, int]]]:
    """The area's anchor projection and the corners of its 1 000 m tiles shared by four."""
    from citybake.projection import TransverseMercator
    from citybake.settings import TileSettings
    from citybake_cli.areas import area_tiles, load_area

    place = load_area(REPO / "areas", area)
    ((_, tiles),) = area_tiles(place, TileSettings(mode="point", size_m=1000.0), 0.1)
    held = set(tiles)
    corners = {(i, j) for i, j in held if {(i - 1, j - 1), (i, j - 1), (i - 1, j)} <= held}
    return TransverseMercator(*place.anchor), corners


def test_corner_views_exist() -> None:
    """Scenario: Corner views exist."""
    import numpy as np

    for area, names in CORNER_VIEWS.items():
        tm, corners = inner_corners(area)
        for name in names:
            cam = VIEWS[area]["views"][name]["cam"]
            x, y = tm.forward(np.array([cam["lon"]]), np.array([cam["lat"]]))
            k, m = round(float(x[0]) / 1000), round(float(y[0]) / 1000)
            assert (k, m) in corners, f"{area} {name}: ({k}, {m}) is no corner of four tiles"
            assert abs(float(x[0]) - 1000 * k) <= 0.1 and abs(float(y[0]) - 1000 * m) <= 0.1, name
            assert 550 <= cam["distance"] <= 650, name


TERRAIN_CORNER_VIEWS = {"kamikochi": ["slope-corner"], "boston": ["hill-corner"]}


def test_corner_views_with_terrain_exist() -> None:
    """Scenario: Corner views exist (the views with terrain on tile corners)."""
    import numpy as np

    for area, names in TERRAIN_CORNER_VIEWS.items():
        tm, corners = inner_corners(area)
        for name in names:
            cam = VIEWS[area]["views"][name]["cam"]
            x, y = tm.forward(np.array([cam["lon"]]), np.array([cam["lat"]]))
            k, m = round(float(x[0]) / 1000), round(float(y[0]) / 1000)
            assert (k, m) in corners, f"{area} {name}: ({k}, {m}) is no corner of four tiles"
            assert abs(float(x[0]) - 1000 * k) <= 0.1 and abs(float(y[0]) - 1000 * m) <= 0.1, name
            assert 450 <= cam["distance"] <= 550, name


@pytest.mark.realdata
@pytest.mark.parametrize("area", sorted(CORNER_VIEWS))
def test_landmark_across_a_border(area: str, raw_area: Callable[[str], Path]) -> None:
    """Scenario: Landmark across a border: within 500 m of the view's corner."""
    import numpy as np
    import shapely

    from citybake.geometry import project
    from citybake.projection import AreaProjection
    from citybake_cli.areas import load_area

    folder = sorted(raw_area(area).glob("*/manifest.json"))[-1].parent
    place = load_area(REPO / "areas", area)
    projection = AreaProjection.for_area(place.anchor, place.size_m)
    con = duckdb.connect()
    for name in CORNER_VIEWS[area]:
        view = VIEWS[area]["views"][name]
        landmark = view["landmark"]
        path = (folder / f"{landmark['type']}.parquet").as_posix()
        row = con.execute(
            f"SELECT ST_AsWKB(geometry) FROM read_parquet('{path}') WHERE id = ?", [landmark["id"]]
        ).fetchone()
        assert row is not None, f"{area} {name}: {landmark['id']} not in the data"
        local = project(np.array([shapely.from_wkb(bytes(row[0]))], dtype=object), projection)[0]
        line = local.boundary if local.geom_type in ("Polygon", "MultiPolygon") else local
        cx, cy = landmark["corner_m"]
        corner = shapely.Point(cx, cy)
        near = corner.buffer(500.0)
        borders = [
            shapely.LineString([(cx + d, cy - 500), (cx + d, cy + 500)]) for d in (-1000, 0, 1000)
        ]
        borders += [
            shapely.LineString([(cx - 500, cy + d), (cx + 500, cy + d)]) for d in (-1000, 0, 1000)
        ]
        crossings = [line.intersection(b).intersection(near) for b in borders]
        assert any(not c.is_empty for c in crossings), (
            f"{area} {name}: no border crossed within 500 m"
        )
