"""Coordinates from the anchor: where a vertex is stored in the file's system, how it goes
back to degrees, and when two files share a system."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
import shapely
from geographiclib.geodesic import Geodesic
from shapely.geometry import Point

from citybake.layers import trees
from citybake.layers.base import RawLayer
from citybake.projection import AreaProjection, TransverseMercator
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citybake_cli.areas import load_area
from citymap import read_city, read_terrain

REPO = Path(__file__).resolve().parents[1]
ANCHOR = (139.753, 35.685)
AREA = AreaProjection.for_area(ANCHOR, (10_000.0, 10_000.0))
SETTINGS = BakeSettings(tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0})


def stored(*points: tuple[float, float]) -> list[tuple[int, int]]:
    """The units at which the tree layer stores points given in degrees."""
    values = {
        "id": np.array([f"t{i}" for i in range(len(points))], dtype=object),
        "subtype": np.array(["tree"] * len(points), dtype=object),
        "geometry_wkb": np.array([shapely.to_wkb(Point(p)) for p in points], dtype=object),
    }
    out = trees.bake(RawLayer(values=values), AREA, SETTINGS, StepTimer())
    return list(zip(out.geometry.x.tolist(), out.geometry.y.tolist(), strict=True))


def test_vertex_at_the_anchor() -> None:
    assert stored(ANCHOR) == [(0, 0)]


def test_vertex_south_west_of_the_anchor() -> None:
    lon, lat = AREA.inverse(np.array([-120.0]), np.array([-35.5]))
    assert stored((float(lon[0]), float(lat[0]))) == [(-1200, -355)]


def test_point_on_the_central_meridian() -> None:
    north = Geodesic.WGS84.Direct(ANCHOR[1], ANCHOR[0], 0.0, 1000.0)  # pyright: ignore[reportUnknownMemberType]
    assert stored((float(north["lon2"]), float(north["lat2"]))) == [(0, 10_000)]


def test_conversion_to_degrees() -> None:
    rng = np.random.default_rng(5)
    lon = ANCHOR[0] + rng.uniform(-0.05, 0.05, 200)
    lat = ANCHOR[1] + rng.uniform(-0.04, 0.04, 200)
    units = stored(*zip(lon.tolist(), lat.tolist(), strict=True))
    x = np.array([u[0] for u in units]) * SETTINGS.unit_m
    y = np.array([u[1] for u in units]) * SETTINGS.unit_m
    system = AREA.system()
    tm = TransverseMercator(system["longitude_of_origin"], system["latitude_of_origin"])
    back_lon, back_lat = tm.inverse(x, y)
    # rounding to 0.1 m moves a point by at most 0.071 m: below 1e-6 degree
    assert np.abs(back_lon - lon).max() < 1e-6 and np.abs(back_lat - lat).max() < 1e-6


def test_same_system_twice(tmp_path: Path) -> None:
    for key, size in (("a", 10_000), ("b", 4_000)):
        (tmp_path / f"{key}.toml").write_text(
            f'name = "{key}"\nbox = [139.6978, 35.6399, 139.8082, 35.7301]\n'
            f"anchor = [139.753, 35.685]\nsize_m = [{size}, {size}]\n",
            encoding="utf-8",
        )
    a, b = (load_area(tmp_path, k) for k in ("a", "b"))
    system_a = AreaProjection.for_area(a.anchor, a.size_m).system()
    system_b = AreaProjection.for_area(b.anchor, b.size_m).system()
    assert system_a == system_b


@pytest.mark.realdata
def test_files_of_one_area_and_of_two() -> None:
    baked = REPO / "data" / "baked"
    paths = [
        baked / n for n in ("tokyo.city.parquet", "tokyo.terrain.parquet", "osaka.terrain.parquet")
    ]
    if not all(p.is_file() for p in paths):
        pytest.skip("needs the city and terrain files of Tokyo and Osaka in data/baked/")
    city = read_city(paths[0]).header
    terrain = read_terrain(paths[1]).header
    other = read_terrain(paths[2]).header
    assert city["system"] == terrain["system"] and city["extent_m"] == terrain["extent_m"]
    assert city["extent_m"] == [-5000.0, -5000.0, 5000.0, 5000.0]
    assert (city["system"]["longitude_of_origin"], city["system"]["latitude_of_origin"]) == ANCHOR
    assert city["system"] != other["system"]
