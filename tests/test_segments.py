"""The segment layer: keep rules, flags by subtype, spans from rules, boundary placement,
clipping with spans, class tables, and the report figures."""

from __future__ import annotations

import json
import random
import tomllib
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.parquet as pq
import pytest
import shapely
from shapely.geometry import LineString

from area_fixture import corner_projection
from citybake.layers import segments
from citybake.layers.base import RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings, SegmentSettings
from citybake.spans import (
    SPAN_BRIDGE,
    SPAN_COVERED,
    SPAN_INDOOR,
    SPAN_ORDER,
    SPAN_TUNNEL,
    SPAN_WIDTH,
    RuleCounts,
    clip_line,
    cumulative_geodesic,
    edge_lengths,
    exact_position,
    geodesic_lengths,
    place_boundaries,
    rules_of,
    trim_spans,
)
from citybake.timing import StepTimer
from citymap.schema import RAIL_CLASSES, ROAD_CLASSES, SUBCLASSES
from layer_tiles import in_tiles, layer_in
from tile_fixture import rows_of

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 50.0, 10.02, 50.02)
PROJECTION = corner_projection(BOX)
SETTINGS = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
)


def east_line(y_m: float, x0_m: float, x1_m: float, vertices: int = 2) -> LineString:
    """A west-east line in degrees, given in metres from the box's south-west corner."""
    xs = np.linspace(x0_m, x1_m, vertices)
    lon, lat = PROJECTION.inverse(xs, np.full(vertices, y_m))
    return LineString(np.column_stack([lon, lat]))


def flags(*rules: tuple[list[str], list[float] | None]) -> str:
    return json.dumps([{"values": v, "between": b} for v, b in rules])


def values(*rules: tuple[float, list[float] | None]) -> str:
    return json.dumps([{"value": v, "between": b} for v, b in rules])


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    columns = segments.COLUMNS
    data: dict[str, np.ndarray] = {}
    for name in columns:
        if name == "sources":
            continue
        if name == "geometry_wkb":
            data[name] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
        else:
            data[name] = np.array([r.get(name) for r in rows], dtype=object)
    return RawLayer(values=data)


def seg(
    i: int, geometry: LineString, subtype: str = "road", cls: str | None = "primary", **extra: Any
) -> dict[str, Any]:
    return {"id": f"s{i:03d}", "geometry": geometry, "subtype": subtype, "class": cls, **extra}


def bake(rows: list[dict[str, Any]], settings: BakeSettings = SETTINGS) -> Any:
    return segments.bake(raw_of(rows), PROJECTION, settings, StepTimer())


def spans_of_feature(out: Any, feature: int) -> list[tuple[int, int, int, int]]:
    v = out.lists["spans"].of(feature).tolist()
    return [tuple(v[i : i + 4]) for i in range(0, len(v), 4)]


def vertices_of(out: Any, feature: int) -> np.ndarray:
    g = out.geometry
    a = g.vertex_offsets[g.part_offsets[feature]]
    b = g.vertex_offsets[g.part_offsets[feature + 1]]
    return np.column_stack([g.x[a:b], g.y[a:b]]) * SETTINGS.unit_m


# ----------------------------------------------------------------------- keep and flags


def test_ferry_dropped_and_rail_bridge_from_rail_flags() -> None:
    out = bake(
        [
            seg(1, east_line(100, 100, 900), subtype="water", cls=None),
            seg(
                2,
                east_line(200, 100, 900),
                subtype="rail",
                cls="standard_gauge",
                rail_flags_json=flags((["is_bridge"], [0.25, 0.75])),
            ),
            # a bridge flag in road_flags of a rail segment is not read
            seg(
                3,
                east_line(300, 100, 900),
                subtype="rail",
                cls="subway",
                road_flags_json=flags((["is_bridge"], None)),
            ),
        ]
    )
    assert out.dropped["ferry route"] == 1
    assert out.geometry.feature_count == 2
    rail_bridge = spans_of_feature(out, 0)
    assert [s[0] for s in rail_bridge] == [SPAN_BRIDGE]
    first, last = rail_bridge[0][2:]
    xs = vertices_of(out, 0)[:, 0]
    assert abs(xs[first] - 300) < 0.3 and abs(xs[last] - 700) < 0.3
    assert spans_of_feature(out, 1) == []
    assert out.kind.tolist() == [2, 2]


def test_classes_not_baked_are_dropped_and_counted() -> None:
    settings = BakeSettings(
        tolerances_m=SETTINGS.tolerances_m,
        segments=SegmentSettings(road_classes=("primary",), rail_classes=()),
    )
    out = bake(
        [
            seg(1, east_line(100, 100, 900)),
            seg(2, east_line(200, 100, 900), cls="footway"),
            seg(3, east_line(300, 100, 900), subtype="rail", cls="tram"),
        ],
        settings,
    )
    assert out.dropped["class not baked"] == 2
    assert out.read == 3 and out.geometry.feature_count == 1


# --------------------------------------------------------------------------------- spans


def test_overlapping_rules_become_spans_bounded_by_marked_vertices() -> None:
    out = bake(
        [
            seg(
                1,
                east_line(500, 100, 1100),
                road_flags_json=flags((["is_bridge"], [0.2, 0.6])),
                level_rules_json=values((1, [0.4, 0.9])),
            )
        ]
    )
    spans = spans_of_feature(out, 0)
    xs = vertices_of(out, 0)[:, 0]
    # both ends and four boundaries survive simplification; the heights add the start of
    # the ramp onto the low bridge (3 m at 6 %, 50 m before it) and the point where the
    # low bridge starts rising to the level-1 deck (3.5 m at 6 %, 58.3 m before it)
    assert np.round(xs, 1).tolist() == [100, 250, 300, 441.7, 500, 700, 1000, 1100]
    by_kind = {s[0]: s for s in spans}
    assert by_kind[SPAN_BRIDGE][1] == 0 and by_kind[SPAN_ORDER][1] == 1
    expected = {SPAN_BRIDGE: (300, 700), SPAN_ORDER: (500, 1000)}  # a 1000 m line from 100 m
    for kind, (start, end) in expected.items():
        first, last = by_kind[kind][2:]
        assert abs(xs[first] - start) < 0.3 and abs(xs[last] - end) < 0.3


def test_whole_segment_width_and_missing_level() -> None:
    out = bake(
        [
            seg(1, east_line(100, 100, 400, vertices=4), width_rules_json=values((7.5, None))),
            seg(2, east_line(200, 100, 400)),
        ]
    )
    n = len(vertices_of(out, 0))
    assert spans_of_feature(out, 0) == [(SPAN_WIDTH, 75, 0, n - 1)]
    assert spans_of_feature(out, 1) == []  # no level rule: order 0, no span


def test_tunnel_and_negative_order() -> None:
    out = bake(
        [
            seg(
                1,
                east_line(100, 100, 400),
                subtype="rail",
                cls="subway",
                rail_flags_json=flags((["is_tunnel", "is_under_construction"], None)),
                level_rules_json=values((-3, [0.0, 0.5]), (-5, [0.5, 1.0])),
            )
        ]
    )
    spans = spans_of_feature(out, 0)
    assert (SPAN_TUNNEL, 0, 0, 2) in spans
    assert (SPAN_ORDER, -3, 0, 1) in spans and (SPAN_ORDER, -5, 1, 2) in spans


def test_rules_that_cannot_be_used_are_counted() -> None:
    counts = RuleCounts()
    rules = rules_of(
        flags((["is_bridge"], [0.7, 0.2]), (["is_bridge"], [0.3, 0.3]), (["is_link"], None)),
        "not json",
        values((2.5, [0.0, 1.0])),
        counts,
    )
    assert [r.kind for r in rules] == [SPAN_WIDTH]
    assert rules[0].value == 25
    assert counts.malformed == 2 and counts.empty == 1


# ---------------------------------------------------------------------------- placement


def test_boundary_near_a_vertex_takes_it() -> None:
    coords = np.array([[0.0, 0.0], [10.04, 0.0], [20.0, 0.0]])
    cumulative = np.array([0.0, 10.04, 20.0])
    # 10.0 m is 0.04 m from the middle vertex; the unit is 0.1 m
    placement = place_boundaries(coords, cumulative, [10.0 / 20.0], snap=0.1)
    assert placement.inserted == 0 and placement.snapped == 1
    assert placement.vertex[0.5] == 1
    assert len(placement.coords) == 3


def test_boundary_between_vertices_is_inserted_in_order() -> None:
    coords = np.array([[0.0, 0.0], [10.0, 0.0], [20.0, 0.0]])
    cumulative = np.array([0.0, 10.0, 20.0])
    placement = place_boundaries(coords, cumulative, [0.75, 0.25, 0.26], snap=0.1)
    # 0.26 lies 0.2 m from 0.25's point: inserted on its own
    assert placement.inserted == 3
    assert placement.coords[:, 0].tolist() == [0.0, 5.0, 5.2, 10.0, 15.0, 20.0]
    assert placement.vertex == {0.25: 1, 0.26: 2, 0.75: 4}


def test_boundaries_within_a_unit_of_each_other_share_a_vertex() -> None:
    coords = np.array([[0.0, 0.0], [10.0, 0.0]])
    placement = place_boundaries(coords, np.array([0.0, 10.0]), [0.5, 0.504], snap=0.1)
    assert placement.inserted == 1
    assert placement.vertex[0.5] == placement.vertex[0.504] == 1


def test_edge_lengths_match_geodesics() -> None:
    rng = np.random.default_rng(7)
    lon = 139.7 + np.cumsum(rng.uniform(-0.003, 0.003, 50))
    lat = 35.6 + np.cumsum(rng.uniform(-0.003, 0.003, 50))
    approx = edge_lengths(lon, lat)
    exact = geodesic_lengths(lon, lat)
    assert np.max(np.abs(approx - exact) / exact) < 1e-6


def check_placement(
    lon: np.ndarray,
    lat: np.ndarray,
    fractions: list[float],
    projection: AreaProjection,
    unit: float,
) -> list[float]:
    """Distances of placed and rounded boundaries from their exact geodesic positions."""
    coords = projection.forward_coords(np.column_stack([lon, lat]))
    placement = place_boundaries(coords, cumulative_geodesic(lon, lat), fractions, unit)
    exact = np.concatenate([[0.0], np.cumsum(geodesic_lengths(lon, lat))])
    out = []
    for f in fractions:
        px, py = np.round(placement.coords[placement.vertex[f]] / unit) * unit
        ex, ey = projection.forward(*map(np.array, exact_position(lon, lat, exact, f * exact[-1])))
        out.append(float(np.hypot(px - ex, py - ey)))
    return out


@pytest.mark.realdata
@pytest.mark.parametrize("area", ["bangkok", "tokyo", "osaka", "kamikochi", "boston"])
def test_placement_on_real_segments(area: str, raw_area: Callable[[str], Path]) -> None:
    folder = sorted(raw_area(area).glob("*/manifest.json"))[-1].parent
    table = pq.read_table(
        folder / "segment.parquet",
        columns=[
            "geometry_wkb",
            "road_flags_json",
            "rail_flags_json",
            "level_rules_json",
            "width_rules_json",
        ],
    )
    box = tomllib.loads((REPO / "areas" / f"{area}.toml").read_text("utf-8"))["box"]
    projection = corner_projection(box)
    checked = 0
    worst = 0.0
    for row in table.to_pylist():
        rules = rules_of(
            row["road_flags_json"] or row["rail_flags_json"],
            row["level_rules_json"],
            row["width_rules_json"],
            RuleCounts(),
        )
        fractions = sorted({f for r in rules if r.between for f in r.between} - {0.0, 1.0})
        if not fractions:
            continue
        c = shapely.get_coordinates(shapely.from_wkb(row["geometry_wkb"]))
        worst = max(worst, *check_placement(c[:, 0], c[:, 1], fractions, projection, 0.1))
        checked += 1
        if checked == 150:
            break
    if checked == 0:
        pytest.skip(f"{area}: no segment with a ranged rule")
    assert worst <= 0.1 + 0.1, f"{area}: a boundary lies {worst:.3f} m from its exact position"


# ------------------------------------------------------------ no clipping; cut by the tiles


def test_segment_leaving_and_reentering_the_box_stays_one_whole_line() -> None:
    w = PROJECTION.width_m
    lon, lat = PROJECTION.inverse(
        np.array([w - 200, w + 200, w + 200, w - 200]), np.array([100.0, 100.0, 300.0, 300.0])
    )
    out = bake([seg(1, LineString(np.column_stack([lon, lat])))])
    assert out.geometry.feature_count == 1
    assert np.diff(out.geometry.part_offsets).tolist() == [1]
    assert len(vertices_of(out, 0)) == 4
    assert out.figures["with_several_parts"] == 0


def test_bridge_cut_at_a_tile_border_ends_at_the_cut_point() -> None:
    rows = [seg(1, east_line(100, 100, 1100), road_flags_json=flags((["is_bridge"], [0.5, 0.95])))]
    out = bake(rows)
    ((kind, _, first, last),) = spans_of_feature(out, 0)
    xs = vertices_of(out, 0)[:, 0]
    assert kind == SPAN_BRIDGE and abs(xs[first] - 600) < 0.3 and abs(xs[last] - 1050) < 0.3
    west, east = (
        layer_in(tile, 2)
        for tile in in_tiles(out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=[(0, 0), (1, 0)])
    )
    assert west is not None and east is not None
    (piece,) = rows_of(west)
    assert piece.parts[0][-1][0] == 10_000  # the cut point on the border, in units
    ((_, _, start, end),) = piece.spans
    assert abs(piece.parts[0][start][0] - 6_000) < 3
    assert end == len(piece.parts[0]) - 1  # the bridge ends at the cut point
    (rest,) = rows_of(east)
    assert rest.spans == [(SPAN_BRIDGE, 0, 0, 1)]  # starts at the cut


def length_between(coords: np.ndarray, first: int, last: int) -> float:
    return float(np.sum(np.hypot(*np.diff(coords[first : last + 1], axis=0).T)))


@pytest.mark.parametrize("seed", range(30))
def test_clipped_spans_against_an_independent_computation(seed: int) -> None:
    rng = random.Random(seed)
    n = rng.randint(2, 12)
    coords = np.array([[rng.uniform(-50, 150), rng.uniform(-50, 150)] for _ in range(n)])
    spans = []
    for number in range(rng.randint(1, 5)):
        a = rng.randrange(n - 1)
        b = rng.randrange(a + 1, n)
        spans.append((rng.choice([1, 2, 3, 4]), number, a, b))
    width, height = rng.uniform(20, 100), rng.uniform(20, 100)
    parts = clip_line(coords, (0.0, 0.0, width, height))
    trimmed, dropped = trim_spans(spans, [p for _, p in parts])
    joined = np.concatenate([c for c, _ in parts]) if parts else np.zeros((0, 2))
    starts = np.cumsum([0] + [len(c) for c, _ in parts])
    box = shapely.box(0, 0, width, height)
    gone = 0
    for kind, number, a, b in spans:
        expected = shapely.intersection(LineString(coords[a : b + 1]), box).length
        pieces = [s for s in trimmed if s[1] == number]
        for _, _, first, last in pieces:
            assert s_kind(trimmed, number) == kind
            part = int(np.searchsorted(starts, first, side="right") - 1)
            assert starts[part] <= last < starts[part + 1], "a span crosses two parts"
        actual = sum(length_between(joined, first, last) for _, _, first, last in pieces)
        assert actual == pytest.approx(expected, abs=1e-6), f"seed {seed}, span {number}"
        gone += not pieces
        if expected < 1e-9:
            assert not pieces
    assert dropped == gone
    # the parts themselves are the line inside the box
    total = sum(LineString(c).length for c, _ in parts)
    assert total == pytest.approx(shapely.intersection(LineString(coords), box).length, abs=1e-6)


def s_kind(trimmed: list[tuple[int, int, int, int]], number: int) -> int:
    return next(s[0] for s in trimmed if s[1] == number)


# --------------------------------------------------------------------------- class tables


FOUND_ROAD = [
    "bridleway",
    "cycleway",
    "footway",
    "living_street",
    "motorway",
    "path",
    "pedestrian",
    "primary",
    "residential",
    "secondary",
    "service",
    "steps",
    "tertiary",
    "track",
    "trunk",
    "unclassified",
    "unknown",
]
FOUND_RAIL = ["funicular", "light_rail", "monorail", "standard_gauge", "subway", "tram", "unknown"]
FOUND_SUBCLASS = [
    "alley",
    "crosswalk",
    "cycle_crossing",
    "driveway",
    "link",
    "parking_aisle",
    "sidewalk",
]


def test_every_class_found_in_the_five_areas_has_a_code() -> None:
    assert set(FOUND_ROAD) <= set(ROAD_CLASSES.values())
    assert set(FOUND_RAIL) <= set(RAIL_CLASSES.values())
    assert set(FOUND_SUBCLASS) <= set(SUBCLASSES.values())
    assert segments.class_code("footway", segments.KIND_ROAD) == 11
    assert segments.class_code("tram", segments.KIND_RAIL) == 6
    assert segments.class_code(None, segments.KIND_ROAD) == 0
    assert segments.class_code("hyperloop", segments.KIND_RAIL) is None


def test_link_subclass_from_the_flag_when_the_subclass_is_missing() -> None:
    assert segments.subclass_code("sidewalk", None) == (2, "subclass")
    assert segments.subclass_code(None, flags((["is_link"], None))) == (1, "is_link flag")
    assert segments.subclass_code(None, None) == (0, "none")
    out = bake(
        [
            seg(1, east_line(100, 100, 400), cls="hyperway"),
            seg(
                2,
                east_line(200, 100, 400),
                subclass=None,
                road_flags_json=flags((["is_link"], None)),
            ),
        ]
    )
    assert out.columns["class"].tolist() == [0, 3]
    assert out.columns["subclass"].tolist() == [0, 1]
    assert out.figures["class_outside_table"] == 1


# ----------------------------------------------------------------------------- figures


def test_figures_add_up() -> None:
    w = PROJECTION.width_m
    rows = [
        seg(1, east_line(100, 100, 900), subtype="water", cls=None),
        seg(2, east_line(200, 100, 900), road_flags_json=flags((["is_bridge"], [0.2, 0.6]))),
        seg(3, east_line(300, w + 100, w + 900)),  # outside
        seg(4, east_line(400, 100, 100.04)),  # no length after rounding
        seg(5, east_line(500, w - 100, w + 100), level_rules_json=values((1, [0.6, 0.9]))),
    ]
    out = bake(rows)
    # the segment outside the extent is part of the network only: kept, not finished
    kept = sum(1 for r in out.reasons.tolist() if r == "")
    assert kept == 3 and out.geometry.feature_count == 2
    assert kept + sum(out.dropped.values()) == out.read == 5
    assert "outside the map box" not in out.dropped
    assert out.dropped["no length after rounding"] == 1
    f = out.figures
    assert f["spans"]["bridge"] == 1 and f["spans"]["order"] == 1
    assert "outside the map box" not in f["spans_dropped"]
    assert f["boundaries"]["inserted"] + f["boundaries"]["on_vertex"] == 4
    assert f["by_kind_and_class"] == {"road": {"primary": 2}, "rail": {}}
    assert f["placement_error_m"]["max"] <= f["placement_error_m"]["bound"]


# ------------------------------------------------------------------- through the command


def test_fetch_and_bake_carry_rail_flags_through_json(tmp_path: Path) -> None:
    from citybake_cli.areas import load_area
    from citybake_cli.fetch import fetch
    from citybake_cli.main import main
    from citymap import read_city
    from overture_fixture import osm_source, write_release
    from test_fetch import RELEASE, write_areas

    box = corner_projection((10.0, 20.0, 10.01, 20.01))
    lon, lat = box.inverse(np.array([100.0, 900.0]), np.array([500.0, 500.0]))
    line = LineString(np.column_stack([lon, lat]))
    rows = [
        {
            "id": "r1",
            "geometry": line,
            "sources": osm_source("w1@1"),
            "subtype": "rail",
            "class": "standard_gauge",
            "rail_flags": [{"values": ["is_bridge"], "between": [0.25, 0.75]}],
            "level_rules": [{"value": 1, "between": None}],
        },
        {"id": "f1", "geometry": line, "sources": osm_source("w2@1"), "subtype": "water"},
    ]
    source = write_release(tmp_path / "bucket", RELEASE, {"segment": rows})
    areas = write_areas(tmp_path / "areas")
    data = tmp_path / "data"
    fetch([load_area(areas, "one")], RELEASE, data_dir=data, source=str(source), log=lambda _: None)
    args = [
        "bake",
        "one",
        "--data-dir",
        str(data),
        "--areas-dir",
        str(areas),
        "--layers",
        "segments",
    ]
    assert main([*args, "--settings", str(REPO / "bake.toml")]) == 0
    kinds: set[int] = set()
    pieces = 0
    for path in sorted((data / "baked" / "one" / "tiles").glob("*.city.parquet")):
        layer = read_city(path).layers.get("segments")
        if layer is None:
            continue
        for f in range(layer.feature_count):
            pieces += 1
            spans = layer.lists["spans"].of(f).tolist()
            assert SPAN_ORDER in spans[0::4]  # the level of the whole segment, on each piece
            kinds.update(spans[0::4])
    assert pieces == 2  # the rail crosses the tile border at the anchor's meridian
    assert kinds == {SPAN_BRIDGE, SPAN_ORDER}
    report = json.loads((data / "baked" / "one" / "report.json").read_text("utf-8"))
    assert report["layers"]["segments"]["dropped"]["ferry route"] == 1
    assert report["layers"]["segments"]["written"] == 1
    assert report["layers"]["segments"]["adds_up"]


# ------------------------------------------------------------------ heights and one-way


def test_indoor_footway_and_covered_rail() -> None:
    out = bake(
        [
            seg(
                1,
                east_line(100, 100, 300),
                cls="footway",
                road_flags_json=flags((["is_indoor"], None)),
            ),
            seg(
                2,
                east_line(200, 100, 900),
                subtype="rail",
                cls="subway",
                rail_flags_json=flags((["is_covered"], [0.1, 0.3])),
            ),
        ]
    )
    assert spans_of_feature(out, 0) == [(SPAN_INDOOR, 0, 0, len(vertices_of(out, 0)) - 1)]
    (covered,) = spans_of_feature(out, 1)
    xs = vertices_of(out, 1)[:, 0]
    assert covered[0] == SPAN_COVERED
    assert abs(xs[covered[2]] - 180) < 0.3 and abs(xs[covered[3]] - 340) < 0.3
    assert out.figures["spans"]["indoor"] == 1 and out.figures["spans"]["covered"] == 1


def test_one_way_flag_of_roads() -> None:
    backward = '[{"access_type": "denied", "when": {"heading": "backward"}, "between": null}]'
    bicycles = (
        '[{"access_type": "denied", "when": {"heading": "backward", "mode": ["bicycle"]},'
        ' "between": null}]'
    )
    out = bake(
        [
            seg(1, east_line(100, 100, 300), cls="motorway", access_restrictions_json=backward),
            seg(2, east_line(200, 100, 300), access_restrictions_json=bicycles),
            seg(
                3,
                east_line(300, 100, 300),
                subtype="rail",
                cls="tram",
                access_restrictions_json=backward,
            ),
        ]
    )
    assert out.columns["oneway"].tolist() == [True, False, False]
    assert out.figures["heights"]["one_way"] == {"road/motorway": 1}


def test_heights_set_before_clipping() -> None:
    # a bridge inside the box, its approach starting outside the west edge: the ramp is
    # set on the whole segments, and the part inside keeps its heights
    w = PROJECTION.width_m
    rows = [
        seg(1, east_line(500, -200, 40), connectors_json='[{"connector_id": "a", "at": 1.0}]'),
        seg(
            2,
            east_line(500, 40, 400),
            road_flags_json=flags((["is_bridge"], None)),
            level_rules_json=values((1, None)),
            connectors_json='[{"connector_id": "a", "at": 0.0}]',
        ),
    ]
    out = bake(rows)
    assert w > 400
    zs = out.lists["zs"]
    xs = vertices_of(out, 0)[:, 0]
    heights = zs.of(0) / 10
    assert xs[0] == -200  # whole, not clipped at the box edge
    # 6.5 m at 6 % starts 108.3 m before the bridge, at -68.3 m
    assert heights[0] == 0 and heights[-1] == pytest.approx(6.5, abs=0.05)
    assert zs.of(1).tolist() and set((zs.of(1) / 10).tolist()) == {6.5}
    # cut at the tile border x = 0: the piece in the tile keeps the heights of the whole
    # segment, at the border 40 * 6 % below the bridge
    tiles = in_tiles(out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=[(0, 0)])
    layer = layer_in(tiles[0], 2)
    assert layer is not None
    (piece,) = [r for r in rows_of(layer) if r.columns["cut_start"] != 0]
    assert piece.parts[0][0][0] == 0
    assert piece.zs[0] / 10 == pytest.approx(6.5 - 40 * 0.06, abs=0.1)


def test_ramp_end_survives_simplification() -> None:
    rows = [
        seg(1, east_line(500, 100, 1000), connectors_json='[{"connector_id": "a", "at": 1.0}]'),
        seg(
            2,
            east_line(500, 1000, 1300),
            road_flags_json=flags((["is_bridge"], None)),
            level_rules_json=values((1, None)),
            connectors_json='[{"connector_id": "a", "at": 0.0}]',
        ),
    ]
    out = bake(rows)
    xs = vertices_of(out, 0)[:, 0]
    assert np.round(xs, 1).tolist() == [100, round(1000 - 6.5 / 0.06, 1), 1000]
    assert (out.lists["zs"].of(0) / 10).tolist() == [0, 0, 6.5]


@pytest.mark.parametrize("seed", range(10))
def test_simplified_heights_keep_their_grade(seed: int) -> None:
    # random wiggly lines with a bridge, simplified at 1 m: between the vertices kept, the
    # written heights stay within the class's grade (plus the rounding to decimetres)
    rng = random.Random(seed)
    n = rng.randint(5, 40)
    xs = np.cumsum([100.0] + [rng.uniform(5, 40) for _ in range(n - 1)])
    ys = 500 + np.cumsum([0.0] + [rng.uniform(-0.6, 0.6) for _ in range(n - 1)])
    lon, lat = PROJECTION.inverse(xs, ys)
    a = rng.uniform(0.2, 0.5)
    rows = [
        seg(
            1,
            LineString(np.column_stack([lon, lat])),
            road_flags_json=flags((["is_bridge"], [a, a + 0.3])),
            level_rules_json=values((rng.randint(1, 2), [a, a + 0.3])),
        )
    ]
    out = bake(rows)
    written = vertices_of(out, 0)
    heights = out.lists["zs"].of(0) / 10
    run = np.hypot(*np.diff(written, axis=0).T)
    assert len(heights) == len(written)
    assert np.all(np.abs(np.diff(heights)) <= 0.06 * run * 1.02 + 0.1 + 1e-9)


def test_steep_ramps_are_listed() -> None:
    # a road meets a junction of streets 20 m before it goes into a tunnel: the portal lies
    # 6.5 m down, and the 20 m between them are steeper than 6 %, listed with the road's id
    rows = [
        seg(1, east_line(500, 100, 480), connectors_json='[{"connector_id": "j", "at": 1.0}]'),
        seg(
            2,
            east_line(500, 480, 500),
            connectors_json='[{"connector_id": "j", "at": 0.0}, {"connector_id": "t", "at": 1.0}]',
        ),
        seg(3, east_line(400, 480, 480.5), connectors_json='[{"connector_id": "j", "at": 1.0}]'),
        seg(
            4,
            east_line(500, 500, 900),
            road_flags_json=flags((["is_tunnel"], None)),
            level_rules_json=values((-1, None)),
            connectors_json='[{"connector_id": "t", "at": 0.0}]',
        ),
    ]
    out = bake(rows)
    h = out.figures["heights"]
    steep = h["steeper_ramps"]
    assert h["ramps_steeper_than_allowed"] == len(steep) == 1
    assert steep[0]["id"] == "s002" and steep[0]["grade"] == pytest.approx(6.5 / 20, rel=0.01)


# --------------------------------------------------------------------------- road graph

GRAPH = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0},
    segments=SegmentSettings(graph=True),
)


def line_m(points: list[tuple[float, float]]) -> LineString:
    """A line in degrees through points given in metres from the box's south-west corner."""
    xy = np.array(points, dtype=np.float64)
    lon, lat = PROJECTION.inverse(xy[:, 0], xy[:, 1])
    return LineString(np.column_stack([lon, lat]))


def connectors(*entries: tuple[str, float]) -> str:
    return json.dumps([{"connector_id": c, "at": at} for c, at in entries])


def nodes_of(out: Any, feature: int) -> list[tuple[int, int]]:
    return list(
        zip(
            out.lists["node_vertex"].of(feature).tolist(),
            out.lists["node_key"].of(feature).tolist(),
            strict=True,
        )
    )


def middle_and_side() -> list[dict[str, Any]]:
    return [
        seg(
            1,
            east_line(500, 100, 500, vertices=5),
            connectors_json=connectors(("a", 0.0), ("m", 0.5), ("b", 1.0)),
        ),
        seg(
            2,
            line_m([(300, 500), (300, 700)]),
            connectors_json=connectors(("m", 0.0), ("s", 1.0)),
        ),
    ]


def test_connector_on_a_straight_stretch_with_the_graph() -> None:
    out = bake(middle_and_side(), GRAPH)
    assert np.round(vertices_of(out, 0)[:, 0], 1).tolist() == [100, 300, 500]
    road, side = nodes_of(out, 0), nodes_of(out, 1)
    assert [v for v, _ in road] == [0, 1, 2] and [v for v, _ in side] == [0, 1]
    assert road[1][1] == side[0][1]  # one node where the side road joins
    assert len({k for _, k in road + side}) == 4
    graph = out.figures["graph"]
    assert graph["vertices_added_for_nodes"] == 1
    assert graph["node_references_in_segments"] == 5
    assert graph["connectors_off_their_vertex"] == 0


def test_connector_on_a_straight_stretch_without_the_graph() -> None:
    out = bake(middle_and_side())
    assert np.round(vertices_of(out, 0)[:, 0], 1).tolist() == [100, 500]
    assert set(out.lists) == {"spans", "zs"}
    assert "graph" not in out.figures
    assert "connectors_joined_on_a_vertex" not in out.network


def test_connector_at_a_ramp_end() -> None:
    knee = 1000 - 6.5 / 0.06  # where the ramp to the bridge starts
    rows = [
        seg(
            1,
            line_m([(100, 500), (knee, 500), (1000, 500)]),
            connectors_json=connectors(("w", 0.0), ("k", (knee - 100) / 900), ("a", 1.0)),
        ),
        seg(
            2,
            east_line(500, 1000, 1300),
            road_flags_json=flags((["is_bridge"], None)),
            level_rules_json=values((1, None)),
            connectors_json=connectors(("a", 0.0), ("e", 1.0)),
        ),
    ]
    out = bake(rows, GRAPH)
    xs = np.round(vertices_of(out, 0)[:, 0], 1).tolist()
    assert xs == [100, round(knee, 1), 1000]  # one vertex at the knee: the ramp's and the node's
    assert [v for v, _ in nodes_of(out, 0)] == [0, 1, 2]
    assert (out.lists["zs"].of(0) / 10).tolist() == [0, 0, 6.5]


def test_two_connectors_on_one_vertex_are_one_node() -> None:
    rows = [
        seg(1, east_line(500, 100, 500), connectors_json=connectors(("a", 0.0), ("b", 1.0))),
        seg(2, east_line(500, 500, 900), connectors_json=connectors(("c", 0.0), ("d", 1.0))),
        seg(
            3, line_m([(500, 500), (500, 900)]), connectors_json=connectors(("b", 0.0), ("c", 0.0))
        ),
    ]
    out = bake(rows, GRAPH)
    end_of_first = nodes_of(out, 0)[-1][1]
    start_of_second = nodes_of(out, 1)[0][1]
    assert end_of_first == start_of_second == nodes_of(out, 2)[0][1]
    assert len(nodes_of(out, 2)) == 1
    assert out.network["connectors_joined_on_a_vertex"] == 1
