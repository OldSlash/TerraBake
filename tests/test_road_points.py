"""The road point layer: classes kept, points only, inside the box, and the marking kind
read from OpenStreetMap's tags. Synthetic raw rows only."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Point

from area_fixture import corner_projection
from citybake.layers import LAYERS
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.road_points import bake, marking_of
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citybake_cli.areas import load_area
from citybake_cli.fetch import fetch
from citybake_cli.main import main
from citymap import read_city
from overture_fixture import osm_source, write_release

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 50.0, 10.05, 50.03)
PROJECTION = corner_projection(BOX)
SETTINGS = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
)
CROSSING, STOP, GIVE_WAY = 1, 2, 3


def point_m(x: float, y: float) -> Point:
    lon, lat = PROJECTION.inverse(np.array([x]), np.array([y]))
    return Point(float(lon[0]), float(lat[0]))


def row(
    id: str,
    cls: str,
    tags: dict[str, str] | None = None,
    geometry: Any = None,
    subtype: str = "transportation",
) -> dict:
    return {
        "id": id,
        "subtype": subtype,
        "class": cls,
        "source_tags": list((tags or {}).items()) or None,
        "geometry": geometry if geometry is not None else point_m(100, 100),
    }


def baked(rows: list[dict[str, Any]]) -> LayerOutput:
    values = {
        name: np.array([r[name] for r in rows] + [None], dtype=object)[:-1]
        for name in ("id", "subtype", "class", "source_tags")
    }
    values["geometry_wkb"] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
    return bake(RawLayer(values=values), PROJECTION, SETTINGS, StepTimer())


def written(out: LayerOutput, rows: list[dict[str, Any]]) -> dict[str, tuple[int, int]]:
    ids = [rows[i]["id"] for i in out.geometry.source_index]
    return dict(
        zip(ids, zip(out.kind.tolist(), out.columns["marking"].tolist(), strict=True), strict=True)
    )


def test_registered() -> None:
    assert LAYERS["road_points"].CODE == 9


def test_stop_point_kept() -> None:
    rows = [row("s", "stop", {"highway": "stop"}, point_m(120, 80))]
    out = baked(rows)
    assert written(out, rows) == {"s": (STOP, 0)}
    assert out.geometry.x.tolist() == [1200] and out.geometry.y.tolist() == [800]


def test_point_outside_the_box_is_given_for_its_tile() -> None:
    rows = [row("c", "crossing", geometry=point_m(-50, 100))]
    out = baked(rows)
    assert written(out, rows) == {"c": (CROSSING, 0)}
    assert out.dropped == {"not a point": 0}
    assert out.read == 1 and out.geometry.x.tolist() == [-500]


def test_not_a_point() -> None:
    rows = [row("c", "crossing", geometry=LineString([point_m(1, 1), point_m(5, 5)]))]
    out = baked(rows)
    assert out.dropped["not a point"] == 1 and out.read == 1


def test_other_rows_are_skipped_and_not_counted() -> None:
    rows = [
        row("bus", "bus_stop", subtype="transit"),
        row("lamp", "street_lamp"),
        row("c", "crossing", {"crossing": "marked"}),
        row("g", "give_way"),
    ]
    out = baked(rows)
    assert out.read == 2
    assert written(out, rows) == {"c": (CROSSING, 2), "g": (GIVE_WAY, 0)}


@pytest.mark.parametrize(
    ("tags", "code"),
    [
        ({"crossing:markings": "zebra", "crossing": "uncontrolled"}, 3),  # zebra from markings
        ({"crossing": "unmarked"}, 1),  # unmarked crossing
        ({"crossing": "marked;uncontrolled"}, 2),  # value with two parts
        ({}, 0),  # nothing said
        ({"crossing:markings": "ladder:skewed"}, 4),  # ladder variant
        ({"crossing:markings": "zebra:double"}, 3),
        ({"crossing:markings": "yes"}, 2),
        ({"crossing:markings": "no", "crossing": "marked"}, 1),
        ({"crossing:markings": "lines"}, 5),
        ({"crossing:markings": "dashes"}, 6),
        ({"crossing:markings": "dots"}, 7),
        ({"crossing:markings": "surface"}, 8),
        ({"crossing:markings": "pictograms"}, 9),
        ({"crossing:markings": "half_ladder"}, 9),
        ({"crossing": "traffic_signals"}, 2),
        ({"crossing": "zebra"}, 3),
        ({"crossing": "informal"}, 0),
        ({"crossing_ref": "zebra"}, 3),
        ({"crossing_ref": "pelican"}, 0),
    ],
)
def test_marking_table(tags: dict[str, str], code: int) -> None:
    assert marking_of(tags) == code


def test_markings_of_written_crossings_and_figures() -> None:
    rows = [
        row("z", "crossing", {"crossing:markings": "zebra"}, point_m(10, 10)),
        row("u", "crossing", {"crossing": "unmarked"}, point_m(20, 10)),
        row("h", "crossing", {"crossing:markings": "half_ladder"}, point_m(30, 10)),
        row("s", "stop", {"direction": "forward"}, point_m(40, 10)),
    ]
    out = baked(rows)
    assert written(out, rows) == {
        "z": (CROSSING, 3),
        "u": (CROSSING, 1),
        "h": (CROSSING, 9),
        "s": (STOP, 0),
    }
    figures = out.figures
    assert figures["written_by_kind"] == {"crossing": 3, "stop": 1, "give_way": 0}
    assert sum(figures["crossings_by_marking"].values()) == 3
    assert figures["crossings_by_marking"]["zebra"] == 1
    assert figures["crossing_markings_values_as_other"] == {"half_ladder": 1}


def test_road_points_baked_by_the_command_from_fetched_files(tmp_path: Path) -> None:
    """The command writes the road point layer, its markings and its report figures."""
    rows = {
        "infrastructure": [
            {
                "id": "i-zebra",
                "subtype": "transportation",
                "class": "crossing",
                "source_tags": {"highway": "crossing", "crossing:markings": "zebra"},
                "geometry": Point(10.003, 20.003),
                "sources": osm_source("n1@1"),
            },
            {
                "id": "i-stop",
                "subtype": "transportation",
                "class": "stop",
                "source_tags": {"highway": "stop", "direction": "forward"},
                "geometry": Point(10.004, 20.004),
                "sources": osm_source("n2@1"),
            },
            {
                "id": "i-lamp",
                "subtype": "transportation",
                "class": "street_lamp",
                "geometry": Point(10.005, 20.005),
                "sources": osm_source("n3@1"),
            },
        ],
    }
    source = write_release(tmp_path / "bucket", "2099-01-01.0", rows)
    areas = tmp_path / "areas"
    areas.mkdir()
    (areas / "one.toml").write_text(
        'name = "One"\nbox = [10.0, 20.0, 10.01, 20.01]\n', encoding="utf-8"
    )
    data = tmp_path / "data"
    fetch(
        [load_area(areas, "one")],
        "2099-01-01.0",
        data_dir=data,
        source=str(source),
        log=lambda _: None,
    )
    code = main(
        ["bake", "one", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(REPO / "bake.toml"), "--layers", "road_points"]
    )
    assert code == 0
    found: list[tuple[int, int]] = []
    for path in sorted((data / "baked" / "one" / "tiles").glob("*.city.parquet")):
        points = read_city(path).layers.get("road_points")
        if points is not None:
            found += zip(points.kind.tolist(), points.columns["marking"].tolist(), strict=True)
    assert sorted(found) == [(1, 3), (2, 0)]
    report = json.loads((data / "baked" / "one" / "report.json").read_text(encoding="utf-8"))
    accounting = report["layers"]["road_points"]
    assert accounting["read"] == 2 and accounting["written"] == 2
    figures = report["figures"]["road_points"]
    assert figures["read_by_class"] == {"crossing": 1, "stop": 1}
    assert (
        sum(figures["crossings_by_marking"].values()) == figures["written_by_kind"]["crossing"] == 1
    )
