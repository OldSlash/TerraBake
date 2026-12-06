"""The infrastructure layer (`bake-infrastructure`): the types chosen by the settings, what other
layers take, one test per geometry, kind and height, whole features by the centre of their box
in the tiles and in the join, and a bake that is the same as before with no type chosen.
Synthetic raw rows and synthetic fetches only."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon

from area_fixture import corner_projection
from citybake.blocks import BlockGrid
from citybake.layers import LAYERS, default_layers
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.infrastructure import bake, height_dm, kind_of
from citybake.settings import BakeSettings
from citybake.tiles.join import in_blocks, join_layer
from citybake.timing import StepTimer
from citybake_cli.bake import load_attribution
from citymap import read_city
from citymap.schema import (
    INFRASTRUCTURE_CODES,
    ROLE_HOLE,
    ROLE_LINE,
    ROLE_OUTER,
    ROLE_POINT,
)
from layer_tiles import in_tiles, layer_in
from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    shipped_settings,
    source,
)
from tile_fixture import layer_of

BOX = (10.0, 50.0, 10.05, 50.03)
PROJECTION = corner_projection(BOX)
CODE = 11
TYPES = ("bridge", "pier", "power", "tower", "transit", "pedestrian", "transportation", "barrier")


def settings(types: tuple[str, ...] = TYPES, tolerance_m: float = 0.5) -> BakeSettings:
    return BakeSettings(
        tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0},
        infrastructure=type(BakeSettings(tolerances_m={}).infrastructure)(types, tolerance_m),
    )


def degrees(x: float, y: float) -> tuple[float, float]:
    lon, lat = PROJECTION.inverse(np.array([x]), np.array([y]))
    return float(lon[0]), float(lat[0])


def point_m(x: float, y: float) -> Point:
    return Point(degrees(x, y))


def line_m(*points: tuple[float, float]) -> LineString:
    return LineString([degrees(x, y) for x, y in points])


def box_m(x0: float, y0: float, x1: float, y1: float) -> Polygon:
    return Polygon([degrees(x0, y0), degrees(x1, y0), degrees(x1, y1), degrees(x0, y1)])


def row(
    id: str,
    subtype: str,
    cls: str | None,
    geometry: Any = None,
    height: float | None = None,
) -> dict[str, Any]:
    return {
        "id": id,
        "subtype": subtype,
        "class": cls,
        "height": height,
        "geometry": geometry if geometry is not None else point_m(100, 100),
    }


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    values = {
        name: np.array([r[name] for r in rows] + [None], dtype=object)[:-1]
        for name in ("id", "subtype", "class", "height")
    }
    values["geometry_wkb"] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
    return RawLayer(values=values)


def baked(
    rows: list[dict[str, Any]], types: tuple[str, ...] = TYPES, tolerance_m: float = 0.5
) -> LayerOutput:
    return bake(raw_of(rows), PROJECTION, settings(types, tolerance_m), StepTimer())


def ids_of(out: LayerOutput, rows: list[dict[str, Any]]) -> list[str]:
    return [rows[i]["id"] for i in out.geometry.source_index.tolist()]


def parts_of(out: LayerOutput, feature: int) -> list[tuple[int, list[tuple[int, int]]]]:
    g = out.geometry
    found = []
    for p in range(int(g.part_offsets[feature]), int(g.part_offsets[feature + 1])):
        a, b = int(g.vertex_offsets[p]), int(g.vertex_offsets[p + 1])
        found.append(
            (int(g.roles[p]), list(zip(g.x[a:b].tolist(), g.y[a:b].tolist(), strict=True)))
        )
    return found


def test_registered_with_code_11_and_baked_only_with_types() -> None:
    module = LAYERS["infrastructure"]
    assert module.CODE == CODE and module.RAW_TYPE == "infrastructure"
    assert {"subtype", "class", "height"} <= set(module.COLUMNS)
    assert "infrastructure" in default_layers(settings())
    assert "infrastructure" not in default_layers(settings(()))


# ------------------------------------------------------------------------ which features


def test_only_the_chosen_types_are_taken_and_other_types_are_not_counted() -> None:
    rows = [
        row("pier", "pier", "pier", line_m((10, 10), (60, 10))),
        row("tower", "power", "power_tower", point_m(20, 20)),
        row("bench", "pedestrian", "bench", point_m(30, 30)),
    ]
    out = baked(rows, ("pier", "power"))
    assert ids_of(out, rows) == ["pier", "tower"]
    assert out.read == 2 and out.dropped == {
        "several points": 0,
        "wrong geometry type": 0,
        "invalid geometry": 0,
    }
    assert out.figures["read_by_type_and_geometry"] == {"pier/line": 1, "power/point": 1}


def test_what_other_layers_take_is_left_to_them() -> None:
    rows = [
        row("wall", "barrier", "wall", line_m((10, 10), (60, 10))),
        row("city", "barrier", "city_wall", line_m((10, 20), (60, 20))),
        row("fence", "barrier", "fence", line_m((10, 30), (60, 30))),
        row("crossing", "transportation", "crossing", point_m(10, 40)),
        row("stop", "transportation", "stop", point_m(20, 40)),
        row("giveway", "transportation", "give_way", point_m(30, 40)),
        row("lamp", "transportation", "street_lamp", point_m(40, 40)),
        row("lot", "transit", "parking", box_m(100, 100, 150, 150)),
        row("lot-point", "transit", "parking", point_m(100, 200)),
        row("deck", "bridge", "bridge", line_m((10, 50), (90, 50))),
        row("outline", "bridge", "bridge", box_m(10, 60, 90, 70)),
        row("support", "bridge", "bridge_support", line_m((10, 80), (20, 80))),
    ]
    out = baked(rows)
    assert sorted(ids_of(out, rows)) == ["fence", "lamp", "lot-point", "outline", "support"]
    # none of them is a drop
    assert out.dropped == {"several points": 0, "wrong geometry type": 0, "invalid geometry": 0}
    left = out.figures["left_to_other_layers"]
    assert left == {
        "walls": 2,
        "road_points": 3,
        "land_use (parking areas)": 1,
        "segments (bridge lines)": 1,
    }


def test_bridge_chosen_takes_outline_and_support_not_the_bridge_line() -> None:
    rows = [
        row("outline", "bridge", "bridge", box_m(10, 60, 90, 70)),
        row("support", "bridge", "bridge_support", point_m(50, 65)),
        row("deck", "bridge", "viaduct", line_m((10, 50), (90, 50))),
    ]
    out = baked(rows, ("bridge",))
    assert ids_of(out, rows) == ["outline", "support"]
    assert out.figures["left_to_other_layers"] == {"segments (bridge lines)": 1}


# ---------------------------------------------------------------------------- geometries


def test_a_point_is_one_part_of_one_vertex_of_role_point() -> None:
    rows = [row("t", "power", "power_tower", point_m(500, 700), height=42.0)]
    out = baked(rows)
    ((role, vertices),) = parts_of(out, 0)
    assert role == ROLE_POINT and len(vertices) == 1
    assert np.allclose(vertices[0], (5000, 7000), atol=2)
    assert out.columns["height_dm"].tolist() == [420]


def test_a_line_is_parts_of_role_line_and_a_multiline_one_feature() -> None:
    parts = MultiLineString(
        [
            [degrees(0, 0), degrees(300, 0), degrees(300, 200)],
            [degrees(600, 200), degrees(900, 250)],
        ]
    )
    rows = [row("l", "power", "power_line", parts)]
    out = baked(rows)
    assert out.geometry.feature_count == 1
    assert [role for role, _ in parts_of(out, 0)] == [ROLE_LINE, ROLE_LINE]
    assert [len(v) for _, v in parts_of(out, 0)] == [3, 2]


def test_an_area_is_rings_with_roles_wound_as_the_format_says() -> None:
    outer = [degrees(0, 0), degrees(400, 0), degrees(400, 300), degrees(0, 300)]
    hole = [degrees(100, 100), degrees(100, 200), degrees(300, 200), degrees(300, 100)]
    rows = [row("a", "bridge", "bridge", Polygon(outer, [hole]))]
    out = baked(rows)
    roles = [role for role, _ in parts_of(out, 0)]
    assert roles == [ROLE_OUTER, ROLE_HOLE]
    g = out.geometry
    for p, role in enumerate(roles):
        a, b = int(g.vertex_offsets[p]), int(g.vertex_offsets[p + 1])
        twice = shapely.Polygon(np.column_stack([g.x[a:b], g.y[a:b]])).area
        assert twice > 0
        ring = shapely.LinearRing(np.column_stack([g.x[a:b], g.y[a:b]]))
        assert ring.is_ccw == (role == ROLE_OUTER)


def test_a_multipolygon_is_one_feature_with_several_outer_rings() -> None:
    parts = MultiPolygon([box_m(0, 0, 100, 100), box_m(300, 0, 400, 100)])
    rows = [row("m", "quay", None, parts)]
    out = baked(rows, ("quay",))
    assert out.geometry.feature_count == 1
    assert [role for role, _ in parts_of(out, 0)] == [ROLE_OUTER, ROLE_OUTER]
    # a class the table does not give: the type's "other" code
    assert out.kind.tolist() == [INFRASTRUCTURE_CODES[("quay", "other")]]


def test_a_multipoint_is_dropped_and_counted() -> None:
    rows = [
        row("two", "power", "power_pole", MultiPoint([degrees(10, 10), degrees(20, 20)])),
        row("one", "power", "power_pole", point_m(30, 30)),
    ]
    out = baked(rows)
    assert ids_of(out, rows) == ["one"]
    assert out.dropped["several points"] == 1


def test_mixed_geometries_keep_the_order_of_the_rows() -> None:
    rows = [
        row("a", "bridge", "bridge", box_m(0, 0, 100, 100)),
        row("b", "power", "power_tower", point_m(500, 500)),
        row("c", "power", "power_line", line_m((0, 0), (800, 0))),
        row("d", "pier", "pier", box_m(200, 200, 260, 240)),
    ]
    out = baked(rows)
    assert ids_of(out, rows) == ["a", "b", "c", "d"]
    assert [parts_of(out, f)[0][0] for f in range(4)] == [
        ROLE_OUTER,
        ROLE_POINT,
        ROLE_LINE,
        ROLE_OUTER,
    ]


def test_lines_are_simplified_with_the_tolerance_and_kept_when_it_is_zero() -> None:
    wiggle = line_m((0, 0), (100, 0.2), (200, 0), (300, 0.2), (400, 0))
    rows = [row("l", "power", "power_line", wiggle)]
    assert len(parts_of(baked(rows, tolerance_m=0.5), 0)[0][1]) == 2
    assert len(parts_of(baked(rows, tolerance_m=0.0), 0)[0][1]) == 5


# ------------------------------------------------------------------------ kind and height


def test_kind_from_the_class_table_and_the_other_code_for_a_class_it_lacks() -> None:
    assert kind_of("bridge", "bridge") == 48
    assert kind_of("power", "power_tower") == 88
    assert kind_of("transit", "platform") == 116
    assert kind_of("power", "mystery") == INFRASTRUCTURE_CODES[("power", "other")] == 77
    assert kind_of("power", None) == 77
    rows = [
        row("a", "power", "mystery", point_m(10, 10)),
        row("b", "power", "mystery", point_m(20, 10)),
        row("c", "power", "power_pole", point_m(30, 10)),
        row("d", "tower", "pagoda", point_m(40, 10)),
    ]
    out = baked(rows)
    assert out.kind.tolist() == [77, 77, 87, 98]
    assert out.figures["other_code_by_class"] == {"power/mystery": 2, "tower/pagoda": 1}


def test_height_in_decimetres_where_stated() -> None:
    metres = np.array([42.0, 6.04, 6.05, np.nan, 0.0, -3.0, 9999999.0])
    assert height_dm(metres).tolist() == [420, 60, 61, 0, 0, 0, 65535]
    rows = [
        row("lamp", "transportation", "street_lamp", point_m(10, 10), height=6.0),
        row("bench", "pedestrian", "bench", point_m(20, 10)),
    ]
    out = baked(rows)
    assert out.columns["height_dm"].tolist() == [60, 0]
    assert out.figures["with_height"] == 1


def test_figures_per_type_and_geometry() -> None:
    rows = [
        row("a", "bridge", "bridge", box_m(0, 0, 100, 100)),
        row("b", "power", "power_tower", point_m(500, 500)),
        row("c", "power", "power_line", line_m((0, 0), (800, 0))),
        row("d", "power", "power_line", line_m((0, 50), (800, 50))),
    ]
    figures = baked(rows).figures
    assert figures["written_by_type_and_geometry"] == {
        "bridge": {"point": 0, "line": 0, "area": 1},
        "power": {"point": 1, "line": 2, "area": 0},
    }


# --------------------------------------------------------------------------------- tiles


def test_a_line_across_three_tiles_is_stored_once_whole_in_the_tile_of_its_box_centre() -> None:
    # tiles of 1 000 m: the line runs from x = 200 to x = 2 700, its box centre at 1 450
    rows = [row("long", "power", "power_line", line_m((200, 500), (2700, 520)))]
    out = baked(rows)
    tiles = in_tiles(out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=[(0, 0), (1, 0), (2, 0)])
    holding = [(t.i, t.j) for t in tiles if layer_in(t, CODE) is not None]
    assert holding == [(1, 0)]
    layer = layer_in(tiles[1], CODE)
    assert layer is not None and layer.feature_count == 1
    # whole: the tile's file holds every vertex of the line, none added at a border
    assert layer.roles.tolist() == [ROLE_LINE]
    assert tiles[1].ids["infrastructure"] == ["long"]
    # no line piece columns on this layer
    assert set(layer.columns) == {"height_dm"} and not layer.nulls
    # it reaches past its tile on both sides: the tile records the overhang in units
    middle = tiles[1].infrastructure_overhang
    assert middle is not None and middle > 0
    assert tiles[0].infrastructure_overhang == tiles[2].infrastructure_overhang == 0


def test_a_point_on_a_tile_corner_lies_in_one_tile() -> None:
    rows = [row("corner", "power", "power_tower", point_m(1000, 1000), height=30.0)]
    out = baked(rows)
    tiles = in_tiles(
        out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=[(0, 0), (1, 0), (0, 1), (1, 1)]
    )
    holding = [(t.i, t.j) for t in tiles if layer_in(t, CODE) is not None]
    assert len(holding) == 1
    layer = layer_in(next(t for t in tiles if (t.i, t.j) == holding[0]), CODE)
    assert layer is not None and layer.columns["height_dm"].tolist() == [300]


def test_the_join_copies_the_features_into_their_block_or_the_whole_map_block() -> None:
    small = layer_of(CODE, [[[(5_000, 5_000)]]], kinds=[88], roles=[[ROLE_POINT]])
    small.columns["height_dm"] = np.array([420], dtype=np.uint16)
    long = layer_of(CODE, [[[(25_000, 35_000), (95_000, 36_000)]]], kinds=[86], roles=[[ROLE_LINE]])
    long.columns["height_dm"] = np.array([0], dtype=np.uint16)
    joined = join_layer(CODE, [((0, 0), small), ((2, 3), long)], 10_000, 0.1)
    assert joined.layer.feature_count == 2
    grid = BlockGrid.over((0, 0, 100_000, 100_000), 20_000)
    ordered, _ = in_blocks(joined.layer, grid, np.arange(2))
    # the tower in the block of its vertex, the line wider than a block in the whole-map block
    assert sorted(ordered.block.tolist()) == [-1, 0]
    assert sorted(ordered.kind.tolist()) == [86, 88]
    assert sorted(ordered.roles.tolist()) == [ROLE_LINE, ROLE_POINT]
    assert sorted(ordered.columns["height_dm"].tolist()) == [0, 420]


# ------------------------------------------------------------------------------- baking


def fetch_rows(place: Place) -> dict[str, list[dict[str, Any]]]:
    return {
        "infrastructure": [
            {
                "id": "i-tower",
                "geometry": place.point(-1200, -1200),
                "subtype": "power",
                "class": "power_tower",
                "height": 42.0,
                "sources": source(),
            },
            {
                "id": "i-line",
                "geometry": place.line((-1500, -1400), (1500, 1400)),
                "subtype": "power",
                "class": "power_line",
                "sources": source(),
            },
            {
                "id": "i-outline",
                "geometry": place.rect(100, 100, 400, 300),
                "subtype": "bridge",
                "class": "bridge",
                "sources": source(),
            },
            {
                "id": "i-bench",
                "geometry": place.point(50, 50),
                "subtype": "pedestrian",
                "class": "bench",
                "sources": source(),
            },
            {
                "id": "i-wall",
                "geometry": place.line((-300, 700), (300, 700)),
                "subtype": "barrier",
                "class": "wall",
                "height": 2.0,
                "sources": source(),
            },
        ],
    }


def test_baked_with_types_the_layer_is_in_the_tiles_and_the_report(tmp_path: Path) -> None:
    place = Place(TOKYO)
    the_area = area("infra", TOKYO, 4000)
    data = fetched(tmp_path, [the_area], fetch_rows(place))
    folder, report = bake_into(
        data,
        "infra",
        the_area,
        data / "baked",
        settings=shipped_settings(infrastructure={"types": ["bridge", "power"]}),
    )
    held = [read_city(p) for p in sorted((folder / "tiles").glob("*.city.parquet"))]
    layers = [c.layers["infrastructure"] for c in held if "infrastructure" in c.layers]
    assert sum(layer.feature_count for layer in layers) == 3  # the tower, the line, the outline
    assert sorted(int(k) for layer in layers for k in layer.kind) == [48, 86, 88]
    figures = report["figures"]["infrastructure"]
    assert figures["written_by_type_and_geometry"]["power"] == {"point": 1, "line": 1, "area": 0}
    assert report["layers"]["infrastructure"]["written"] == 3
    # the header names the setting
    assert all(c.header["settings"]["infrastructure"]["types"] == ["bridge", "power"] for c in held)
    # the largest overhang of the layer is reported beside the buildings'
    assert report["set"]["infrastructure_overhang_m"] > 0
    assert any("infrastructure_overhang_m" in t for t in _tile_entries(folder))


def _tile_entries(folder: Path) -> list[dict[str, Any]]:
    import json

    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    return index["city"]["tiles"]


def test_with_no_type_chosen_the_files_are_the_same_as_without_the_setting(tmp_path: Path) -> None:
    place = Place(TOKYO)
    the_area = area("infra", TOKYO, 4000)
    data = fetched(tmp_path, [the_area], fetch_rows(place))
    plain, _ = bake_into(data, "infra", the_area, tmp_path / "plain")
    empty, report = bake_into(
        data,
        "infra",
        the_area,
        tmp_path / "empty",
        settings=shipped_settings(infrastructure={"types": []}),
    )
    assert hashes(plain / "tiles", "*.city.parquet") == hashes(empty / "tiles", "*.city.parquet")
    assert hashes(plain / "tiles", "*.sources.parquet") == hashes(
        empty / "tiles", "*.sources.parquet"
    )
    assert "infrastructure" not in report["layers"]
    held = [read_city(p) for p in sorted((empty / "tiles").glob("*.city.parquet"))]
    assert all("infrastructure" not in c.layers for c in held)
    assert all("infrastructure" not in c.header["settings"] for c in held)


def test_joined_set_holds_every_feature_once(tmp_path: Path) -> None:
    place = Place(TOKYO)
    the_area = area("infra", TOKYO, 4000)
    data = fetched(tmp_path, [the_area], fetch_rows(place))
    settings_with = shipped_settings(infrastructure={"types": ["bridge", "power", "pedestrian"]})
    bake_into(data, "infra", the_area, data / "baked", settings=settings_with)
    table, attribution = load_attribution()
    from citybake_cli.join import join_area

    path, report = join_area(
        data / "baked", "infra", "point", table, attribution, log=lambda _: None
    )
    layer = read_city(path).layers["infrastructure"]
    assert sorted(int(k) for k in layer.kind) == [48, 68, 86, 88]
    assert sorted(set(layer.roles.tolist())) == [ROLE_OUTER, ROLE_LINE, ROLE_POINT]
    assert report["layers"]["infrastructure"]["written"] == 4
    # the long line is whole: one row with its two vertices
    line = next(f for f in range(layer.feature_count) if int(layer.kind[f]) == 86)
    assert int(layer.part_offsets[line + 1] - layer.part_offsets[line]) == 1
    a, b = (
        int(layer.vertex_offsets[layer.part_offsets[line]]),
        int(layer.vertex_offsets[layer.part_offsets[line] + 1]),
    )
    assert b - a == 2


@pytest.mark.parametrize("name", ["infrastructure"])
def test_the_layer_is_a_whole_feature_layer(name: str) -> None:
    from citybake.tiles.tiling import BUILDING_LAYERS, LINE_LAYERS, POINT_LAYERS, POLYGON_LAYERS

    assert LAYERS[name].CODE in BUILDING_LAYERS
    assert LAYERS[name].CODE not in (*LINE_LAYERS, *POINT_LAYERS, *POLYGON_LAYERS)
