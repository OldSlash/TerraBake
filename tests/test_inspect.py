"""`citybake inspect` on a synthetic release with known counts."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import shapely
from geographiclib.geodesic import Geodesic
from shapely.geometry import LineString, MultiPolygon, Point, Polygon

from citybake.terrain import metres_per_degree
from citybake_cli.fetch import fetch
from citybake_cli.inspect_data import AreaPlane, inspect_folder
from citybake_cli.main import main
from overture_fixture import osm_source, write_release
from test_fetch import RELEASE, write_areas, write_catalog

BOX = (10.0, 20.0, 10.01, 20.01)  # area "one" of the fetch tests


def square(x: float, y: float, d: float = 0.0005) -> Polygon:
    return Polygon([(x, y), (x + d, y), (x + d, y + d), (x, y + d)])


def building(i: int, geometry: Any, **extra: Any) -> dict[str, Any]:
    return {"id": f"b{i}", "geometry": geometry, "sources": osm_source(f"w{i}@1"), **extra}


MOAT = Polygon([(10.006, 20.001), (10.007, 20.001), (10.007, 20.002), (10.006, 20.002)])


def wall_above_moat(metres: float) -> LineString:
    """A wall along the moat's north edge, `metres` north of it."""
    y = 20.002 + metres / metres_per_degree(20.002)[1]
    return LineString([(10.0062, y), (10.0068, y)])


def corner_line() -> LineString:
    return LineString([(10.002, 20.002), (10.008, 20.002), (10.008, 20.008)])


def geodesic_fraction_at_corner() -> float:
    g = Geodesic.WGS84
    first = g.Inverse(20.002, 10.002, 20.002, 10.008)["s12"]
    second = g.Inverse(20.002, 10.008, 20.008, 10.008)["s12"]
    return first / (first + second)


def rows() -> dict[str, list[dict[str, Any]]]:
    holed = Polygon(
        [(10.001, 20.001), (10.002, 20.001), (10.002, 20.002), (10.001, 20.002)],
        [[(10.0013, 20.0013), (10.0017, 20.0013), (10.0017, 20.0017), (10.0013, 20.0017)]],
    )
    multi = MultiPolygon([square(10.003, 20.003), square(10.004, 20.004)])
    at = geodesic_fraction_at_corner()
    return {
        "building": [
            building(1, holed, height=10.0, roof_shape="flat"),
            building(2, multi, height=20.0, has_parts=True),
            building(3, square(10.005, 20.005), height=5.0, num_floors=2),
            building(4, square(10.006, 20.005), num_floors=3),
            building(5, square(10.007, 20.005), num_floors=4, roof_shape="gabled"),
            building(6, square(10.008, 20.005)),
        ],
        "building_part": [
            {"id": "p1", "building_id": "b2", "geometry": square(10.003, 20.003)},
            {"id": "p2", "building_id": "b2", "geometry": square(10.004, 20.004)},
        ],
        "segment": [
            {
                "id": "s-road",
                "subtype": "road",
                "class": "primary",
                "geometry": corner_line(),
                "road_flags": [{"values": ["is_bridge"], "between": [0.1, 0.3]}],
                "level_rules": [{"value": 1, "between": [0.1, 0.3]}],
                "width_rules": [{"value": 12.5, "between": None}],
                "connectors": [
                    {"connector_id": "c0", "at": 0.0},
                    {"connector_id": "c1", "at": at},
                    {"connector_id": "c2", "at": 1.0},
                ],
                "sources": osm_source(),
            },
            {
                "id": "s-rail",
                "subtype": "rail",
                "class": "standard_gauge",
                "geometry": LineString([(10.001, 20.009), (10.009, 20.009)]),
                "rail_flags": [{"values": ["is_bridge", "is_tunnel"], "between": None}],
                "sources": osm_source(),
            },
            {
                "id": "s-ferry",
                "subtype": "water",
                "geometry": LineString([(10.001, 20.0095), (10.009, 20.0095)]),
            },
            {
                "id": "s-oneway",
                "subtype": "road",
                "class": "residential",
                "geometry": LineString([(10.001, 20.0091), (10.002, 20.0091)]),
                "access_restrictions": [
                    {"access_type": "denied", "when": {"heading": "backward"}, "between": None}
                ],
            },
            {
                "id": "s-bicycles",
                "subtype": "road",
                "class": "residential",
                "geometry": LineString([(10.001, 20.0092), (10.002, 20.0092)]),
                "access_restrictions": [
                    {
                        "access_type": "denied",
                        "when": {"heading": "backward", "mode": ["bicycle"]},
                        "between": None,
                    }
                ],
            },
            {
                "id": "s-indoor",
                "subtype": "road",
                "class": "footway",
                "geometry": LineString([(10.001, 20.0093), (10.002, 20.0093)]),
                "road_flags": [{"values": ["is_indoor"], "between": None}],
            },
            {
                "id": "s-covered",
                "subtype": "rail",
                "class": "subway",
                "geometry": LineString([(10.001, 20.0094), (10.002, 20.0094)]),
                "rail_flags": [{"values": ["is_covered", "is_bridge"], "between": None}],
            },
        ],
        "connector": [
            {"id": "c0", "geometry": Point(10.002, 20.002)},
            {"id": "c1", "geometry": Point(10.008, 20.002)},
            {"id": "c2", "geometry": Point(10.008, 20.008)},
        ],
        "water": [
            {"id": "w1", "subtype": "lake", "geometry": square(10.001, 20.006, 0.002)},
            {"id": "w-moat", "subtype": "canal", "class": "moat", "geometry": MOAT},
            {"id": "w2", "subtype": "physical", "geometry": square(10.002, 20.007, 0.002)},
            {
                "id": "w3",
                "subtype": "river",
                "geometry": LineString([(10.0, 20.0), (10.01, 20.01)]),
            },
        ],
        "land": [
            {
                "id": "l1",
                "subtype": "forest",
                "class": "forest",
                "geometry": square(10.0, 20.0, 0.004),
            },
            {"id": "l2", "subtype": "tree", "class": "tree", "geometry": Point(10.005, 20.005)},
            {"id": "l3", "subtype": "tree", "class": "tree", "geometry": Point(10.006, 20.005)},
        ],
        "land_cover": [
            {
                "id": "c-fine",
                "subtype": "forest",
                "cartography": {"prominence": None, "min_zoom": 13, "max_zoom": 15, "sort_key": 1},
                "geometry": square(10.002, 20.0, 0.004),
            },
            {
                "id": "c-coarse",
                "subtype": "forest",
                "cartography": {"prominence": None, "min_zoom": 8, "max_zoom": 12, "sort_key": 1},
                "geometry": square(10.0, 20.0, 0.01),
            },
        ],
        "land_use": [
            {"id": "u1", "subtype": "park", "class": "park", "geometry": square(10.0, 20.0, 0.002)},
            {
                "id": "u2",
                "subtype": "residential",
                "class": "residential",
                "names": {"primary": "Castle grounds"},
                "source_tags": {"historic": "castle"},
                "geometry": square(10.006, 20.003, 0.001),
            },
        ],
        "infrastructure": [
            {
                "id": "i-near",
                "subtype": "barrier",
                "class": "retaining_wall",
                "height": 3.0,
                "geometry": wall_above_moat(2.0),
            },
            {
                "id": "i-far",
                "subtype": "barrier",
                "class": "wall",
                "geometry": wall_above_moat(6.0),
            },
            {
                "id": "i-gate",
                "subtype": "barrier",
                "class": "gate",
                "geometry": Point(10.005, 20.004),
            },
            {
                "id": "i-parking",
                "subtype": "transit",
                "class": "parking",
                "geometry": square(10.003, 20.0005, 0.001),
            },
            {
                "id": "i-bridge",
                "subtype": "bridge",
                "class": "bridge",
                "geometry": square(10.008, 20.0005, 0.0005),
            },
        ],
        "place": [
            {
                "id": "pl1",
                "geometry": Point(10.005, 20.005),
                "taxonomy": {
                    "primary": "cafe",
                    "hierarchy": ["food_and_drink", "cafe"],
                    "alternates": None,
                },
            },
        ],
    }


@pytest.fixture
def fetched(tmp_path: Path) -> Path:
    source = write_release(tmp_path / "bucket", RELEASE, rows())
    areas = write_areas(tmp_path / "areas")
    from citybake_cli.areas import load_area

    (folder,) = fetch(
        [load_area(areas, "one")],
        RELEASE,
        data_dir=tmp_path / "data",
        source=str(source),
        log=lambda _: None,
    )
    return folder


def table(result: dict[str, Any], name: str) -> dict[str, Any]:
    return {row[0]: row[1] for row in result["queries"][name]}


def test_building_counts(fetched: Path) -> None:
    result = inspect_folder(fetched)
    assert table(result, "building_total") == {"buildings": 6}
    sources = table(result, "building_height_source")
    assert sources == {"height": 3, "floors only": 2, "neither": 1}
    assert sum(sources.values()) == 6
    flags = table(result, "building_flags")
    assert flags["has_parts"] == 1
    assert flags["height and num_floors both set"] == 1
    assert table(result, "building_roof_shape") == {"(none)": 4, "flat": 1, "gabled": 1}
    assert table(result, "building_dataset") == {"OpenStreetMap": 6}
    geometry = result["geometry"]
    assert geometry["building_geometry_types"] == {"Polygon": 5, "MultiPolygon": 1}
    assert geometry["buildings_with_holes"] == 1
    assert geometry["building_vertices"]["max"] == 10  # two rings of five stored coordinates
    parts = table(result, "building_part_counts")
    assert parts == {"parts": 2, "distinct parent ids": 1, "parents fetched with this area": 1}


def test_segment_counts(fetched: Path) -> None:
    result = inspect_folder(fetched)
    flags = {(r[0], r[1], r[2]): r[3] for r in result["queries"]["segment_flags_by_list"]}
    assert flags == {
        ("rail", "rail_flags", "is_bridge"): 2,
        ("rail", "rail_flags", "is_covered"): 1,
        ("rail", "rail_flags", "is_tunnel"): 1,
        ("road", "road_flags", "is_bridge"): 1,
        ("road", "road_flags", "is_indoor"): 1,
    }
    rules = {(r[0], r[1]): r[2] for r in result["queries"]["segment_rules"]}
    assert rules == {
        ("level_rules", "range"): 1,
        ("rail_flags", "whole"): 2,
        ("road_flags", "range"): 1,
        ("road_flags", "whole"): 1,
        ("width_rules", "whole"): 1,
    }
    segments = table(result, "segment_rule_segments")
    assert segments["with width_rules"] == 1
    classes = {(r[0], r[1]): r[2] for r in result["queries"]["segment_subtype_class"]}
    assert classes[("water", "(null)")] == 1


def test_range_measure_on_a_known_segment(fetched: Path) -> None:
    measure = inspect_folder(fetched)["range_measure"]
    assert measure["connectors_compared"] == 1
    assert measure["connectors_on_a_vertex"] == 1
    assert measure["geodesic"]["max"] < 1e-9
    # The corner sits at half the planar length in degrees, not at half the distance.
    planar = abs(geodesic_fraction_at_corner() - 0.5)
    assert measure["planar"]["max"] == pytest.approx(planar, rel=1e-6)
    assert planar > 0.01
    assert measure["area_projection"]["max"] < 1e-4


def test_water_land_and_places(fetched: Path) -> None:
    result = inspect_folder(fetched)
    geometry = result["geometry"]
    assert geometry["water_subtype_geometry"] == [
        ["canal", "Polygon", 1],
        ["lake", "Polygon", 1],
        ["physical", "Polygon", 1],
        ["river", "LineString", 1],
    ]
    plane = AreaPlane(BOX)
    lake = plane.project(square(10.001, 20.006, 0.002))
    physical = plane.project(square(10.002, 20.007, 0.002))
    overlap = shapely.area(shapely.intersection(lake, physical)) / 1e6
    assert geometry["physical_overlapping_other_water_km2"] == pytest.approx(overlap, abs=1e-4)
    assert geometry["single_trees"] == {"Point": 2}
    assert geometry["land_cover_finest_level"] == [13, 15]
    forest = shapely.area(plane.project(square(10.0, 20.0, 0.004))) / 1e6
    assert geometry["forest_land_km2"] == pytest.approx(forest, abs=1e-4)
    both = shapely.area(plane.project(shapely.box(10.002, 20.0, 10.004, 20.004))) / 1e6
    assert geometry["forest_overlap_km2"] == pytest.approx(both, abs=1e-4)
    assert geometry["park_km2"] == pytest.approx(
        shapely.area(plane.project(square(10.0, 20.0, 0.002))) / 1e6, abs=1e-4
    )
    assert table(result, "place_category") == {"food_and_drink": 1}


def test_one_way_and_indoor_counts(fetched: Path) -> None:
    result = inspect_folder(fetched)
    one_way = {r[0]: (r[1], r[2]) for r in result["queries"]["road_one_way_by_class"]}
    # the backward restriction for bicycles only does not make a road one-way
    assert one_way["residential"] == (1, 2)
    assert one_way["primary"] == (0, 1)
    indoor = {(r[0], r[1], r[2]): r[3] for r in result["queries"]["segment_indoor_covered"]}
    assert indoor == {("road", "is_indoor", False): 1, ("rail", "is_covered", True): 1}


def test_barriers_and_walls_along_moats(fetched: Path) -> None:
    infrastructure = inspect_folder(fetched)["infrastructure"]
    barriers = infrastructure["barriers"]
    assert barriers["retaining_wall"]["geometry"] == {"LineString": 1}
    assert barriers["retaining_wall"]["heights"] == {
        "with_height": 1,
        "p25": 3.0,
        "median": 3.0,
        "p75": 3.0,
    }
    assert barriers["wall"]["heights"] == {"with_height": 0}
    assert barriers["gate"] == {
        "count": 1,
        "geometry": {"Point": 1},
        "km_in_box": 0.0,
        "heights": {"with_height": 0},
    }
    plane = AreaPlane(BOX)
    length = shapely.length(plane.project(wall_above_moat(2.0))) / 1e3
    assert barriers["retaining_wall"]["km_in_box"] == pytest.approx(length, abs=1e-3)
    along = infrastructure["walls_along_moats"]
    assert along["moat_polygons"] == 1
    near = along["by_class"]["retaining_wall"]  # 2 m from the moat: counted
    assert near["km_within_distance_of_a_moat"] == pytest.approx(near["km_in_box"], abs=1e-3)
    far = along["by_class"]["wall"]  # 6 m from the moat: not counted
    assert far["km_within_distance_of_a_moat"] == 0.0
    assert far["km_in_box"] == pytest.approx(length, abs=1e-3)


def test_parking_bridges_and_castle_areas(fetched: Path) -> None:
    infrastructure = inspect_folder(fetched)["infrastructure"]
    plane = AreaPlane(BOX)
    parking = shapely.area(plane.project(square(10.003, 20.0005, 0.001))) / 1e6
    assert infrastructure["parking"]["polygons"] == 1
    assert infrastructure["parking"]["km2_in_box"] == pytest.approx(parking, abs=1e-4)
    assert infrastructure["bridge_outlines"]["polygons"] == 1
    (castle,) = infrastructure["castle_areas"]
    assert castle["name"] == "Castle grounds"
    assert (castle["subtype"], castle["class"]) == ("residential", "residential")
    assert castle["km2_in_box"] > 0


def test_inspect_writes_json_naming_the_release(tmp_path: Path, fetched: Path) -> None:
    data = fetched.parents[2]
    areas = write_areas(tmp_path / "areas2")
    assert main(["inspect", "one", "--areas-dir", str(areas), "--data-dir", str(data)]) == 0
    result = json.loads((fetched / "inspection.json").read_text(encoding="utf-8"))
    assert result["release"] == RELEASE
    assert result["fetch"]["file_bytes"] > 0


def test_inspect_without_fetch_exits_1(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    areas = write_areas(tmp_path / "areas")
    write_catalog(tmp_path / "catalog.json")
    code = main(["inspect", "one", "--areas-dir", str(areas), "--data-dir", str(tmp_path / "d")])
    assert code == 1
    assert "fetch" in capsys.readouterr().err
