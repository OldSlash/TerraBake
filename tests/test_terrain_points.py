"""The terrain point layer: the points of `land` physical and rock by class, the stated
elevation in `zs`, lines and polygons left to other layers, points in the tile that owns
them, and the join that puts every terrain point into the whole-map block. Synthetic raw rows
and synthetic fetches only."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Point, Polygon

from area_fixture import corner_projection
from citybake.blocks import BlockGrid
from citybake.layers import LAYERS
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.terrain_points import bake, elevation_dm
from citybake.settings import BakeSettings
from citybake.tiles.join import block_keys, in_blocks, join_layer
from citybake.timing import StepTimer
from citybake_cli.bake import load_attribution
from citybake_cli.main import main
from citymap import read_city
from citymap.schema import TERRAIN_POINT_KINDS
from layer_tiles import in_tiles, layer_in
from tile_bake_fixture import REPO, TOKYO, Place, area, bake_into, fetched, source
from tile_fixture import layer_of

BOX = (10.0, 50.0, 10.05, 50.03)
PROJECTION = corner_projection(BOX)
SETTINGS = BakeSettings(
    tolerances_m={"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
)
K = {name: code for code, name in TERRAIN_POINT_KINDS.items()}
CODE = 10


def degrees(x: float, y: float) -> tuple[float, float]:
    lon, lat = PROJECTION.inverse(np.array([x]), np.array([y]))
    return float(lon[0]), float(lat[0])


def point_m(x: float, y: float) -> Point:
    return Point(degrees(x, y))


def row(
    id: str,
    cls: str | None,
    geometry: Any = None,
    subtype: str = "physical",
    elevation: int | None = None,
) -> dict[str, Any]:
    return {
        "id": id,
        "subtype": subtype,
        "class": cls,
        "elevation": elevation,
        "geometry": geometry if geometry is not None else point_m(100, 100),
    }


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    values = {
        name: np.array([r[name] for r in rows] + [None], dtype=object)[:-1]
        for name in ("id", "subtype", "class", "elevation")
    }
    values["geometry_wkb"] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
    return RawLayer(values=values)


def baked(rows: list[dict[str, Any]]) -> LayerOutput:
    return bake(raw_of(rows), PROJECTION, SETTINGS, StepTimer())


def written(out: LayerOutput, rows: list[dict[str, Any]]) -> dict[str, tuple[int, list[int]]]:
    """Per written point id: its kind and its `zs`."""
    ids = [rows[i]["id"] for i in out.geometry.source_index]
    zs = out.lists["zs"]
    return {id: (int(out.kind[n]), zs.of(n).tolist()) for n, id in enumerate(ids)}


def test_registered_with_code_10_reading_land() -> None:
    module = LAYERS["terrain_points"]
    assert module.CODE == 10 and module.RAW_TYPE == "land"
    assert "elevation" in module.COLUMNS


@pytest.mark.parametrize(
    ("subtype", "cls", "kind"),
    [
        ("physical", "peak", "peak"),
        ("physical", "saddle", "saddle"),
        ("physical", "volcano", "volcano"),
        ("physical", "hill", "hill"),
        ("physical", "cliff", "cliff"),
        ("physical", "cave_entrance", "cave_entrance"),
        ("rock", "stone", "rock"),
        ("rock", "rock", "rock"),
        ("rock", None, "rock"),
        ("physical", "spring", "other"),
    ],
)
def test_kind_by_class(subtype: str, cls: str | None, kind: str) -> None:
    rows = [row("p", cls, subtype=subtype)]
    assert written(baked(rows), rows) == {"p": (K[kind], [])}


def test_unknown_class_kind_0_and_counted() -> None:
    rows = [row("a", "spring", point_m(10, 10)), row("b", "spring", point_m(20, 10))]
    out = baked(rows)
    assert out.figures["kind_0_by_class"] == {"spring": 2}
    assert out.figures["written_by_kind"]["other"] == 2


def test_summit_with_an_elevation() -> None:
    rows = [row("okuhotaka", "peak", elevation=3190)]
    assert written(baked(rows), rows) == {"okuhotaka": (K["peak"], [31900])}


def test_summit_without_an_elevation() -> None:
    rows = [row("p", "peak")]
    out = baked(rows)
    assert written(out, rows) == {"p": (K["peak"], [])}
    assert out.figures["with_elevation"] == 0


def test_elevation_in_decimetres_halves_away_from_zero() -> None:
    metres = np.array([3190.0, 0.05, -0.05, 12.34, -2.0])
    assert elevation_dm(metres).tolist() == [31900, 1, -1, 123, -20]


def test_lines_polygons_and_other_land_not_taken_nor_counted() -> None:
    line = LineString([degrees(10, 10), degrees(50, 10)])
    polygon = Polygon([degrees(10, 10), degrees(50, 10), degrees(50, 50)])
    rows = [
        row("valley", "valley", line),
        row("cliff", "cliff", line),
        row("scree", "scree", polygon, subtype="rock"),
        row("tree", None, point_m(60, 60), subtype="tree"),
        row("peak", "peak", point_m(70, 70), elevation=120),
    ]
    out = baked(rows)
    assert written(out, rows) == {"peak": (K["peak"], [1200])}
    assert out.read == 1 and out.dropped == {}
    assert out.figures["read_by_subtype_and_class"] == {"physical/peak": 1}


def test_figures_per_kind_and_elevation() -> None:
    rows = [
        row("p1", "peak", point_m(10, 10), elevation=3190),
        row("p2", "peak", point_m(20, 10)),
        row("s1", "saddle", point_m(30, 10), elevation=2996),
        row("r1", "stone", point_m(40, 10), subtype="rock"),
    ]
    figures = baked(rows).figures
    assert figures["written_by_kind"]["peak"] == 2
    assert figures["with_elevation_by_kind"]["peak"] == 1
    assert figures["with_elevation_by_kind"]["saddle"] == 1
    assert figures["written_by_kind"]["rock"] == 1
    assert figures["with_elevation"] == 2


def test_a_point_outside_the_extent_is_not_written() -> None:
    rows = [row("in", "peak", point_m(500, 500)), row("out", "peak", point_m(-50, 500))]
    out = baked(rows)
    assert out.geometry.feature_count == 2  # the layer gives both: the tiles decide
    (tile,) = in_tiles(out, raw_of(rows), PROJECTION, size_m=10_000.0, tiles=[(0, 0)])
    layer = layer_in(tile, CODE)
    assert layer is not None and layer.feature_count == 1
    assert tile.ids["terrain_points"] == ["in"]


def test_a_point_on_a_tile_corner_lies_in_one_tile_at_its_own_coordinates() -> None:
    rows = [row("corner", "peak", point_m(1000, 1000), elevation=2500)]
    out = baked(rows)
    x, y = int(out.geometry.x[0]), int(out.geometry.y[0])
    tiles = [(0, 0), (1, 0), (0, 1), (1, 1)]
    found = []
    for tile in in_tiles(out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=tiles):
        layer = layer_in(tile, CODE)
        if layer is not None:
            found.append(((tile.i, tile.j), int(layer.x[0]), int(layer.y[0])))
            assert layer.lists["zs"].of(0).tolist() == [25000]
            assert layer.block.tolist() == [0]
    assert found == [((x // 10_000, y // 10_000), x, y)]


def test_join_puts_terrain_points_of_several_tiles_into_the_whole_map_block() -> None:
    a = layer_of(CODE, [[[(5_000, 5_000)]]], kinds=[1], zs=[[31900]])
    b = layer_of(CODE, [[[(25_000, 35_000)]]], kinds=[2], zs=[[]])
    joined = join_layer(CODE, [((0, 0), a), ((2, 3), b)], 10_000, 0.1)
    assert joined.layer.feature_count == 2
    grid = BlockGrid.over((-50_000, -50_000, 50_000, 50_000), 20_000)
    ordered, _ = in_blocks(joined.layer, grid, np.arange(2))
    assert ordered.block.tolist() == [-1, -1]
    assert sorted(ordered.lists["zs"].of(n).tolist() for n in range(2)) == [[], [31900]]
    index, whole, _, _ = block_keys(joined.layer, grid)
    assert index.tolist() == [-1, -1] and whole.tolist() == [True, True]
    # trees in the same places go into their own blocks
    trees = join_layer(6, [((0, 0), layer_of(6, [[[(5_000, 5_000)]]]))], 10_000, 0.1)
    assert in_blocks(trees.layer, grid, np.arange(1))[0].block.tolist() != [-1]


def test_terrain_points_baked_alone_and_joined(tmp_path: Path) -> None:
    """`citybake bake --layers terrain_points` bakes that layer alone; the join copies the
    points of several tiles into the whole-map block of the joined file, one row group."""
    place = Place(TOKYO)
    rows = {
        "land": [
            {
                "id": "l-peak",
                "geometry": place.point(-1500, -1500),
                "subtype": "physical",
                "class": "peak",
                "elevation": 3190,
                "sources": source(),
            },
            {
                "id": "l-saddle",
                "geometry": place.point(1500, 1500),
                "subtype": "physical",
                "class": "saddle",
                "sources": source(),
            },
            {
                "id": "l-tree",
                "geometry": place.point(500, 500),
                "subtype": "tree",
                "sources": source(),
            },
        ],
    }
    the_area = area("peaks", TOKYO, 4000)
    data = fetched(tmp_path, [the_area], rows)
    folder, report = bake_into(data, "peaks", the_area, data / "baked", layers=["terrain_points"])
    tiles = sorted((folder / "tiles").glob("*.city.parquet"))
    held = [read_city(path) for path in tiles]
    assert {name for city in held for name in city.layers} == {"terrain_points"}
    assert sum(c.layers["terrain_points"].feature_count for c in held if c.layers) == 2
    assert report["layers"]["terrain_points"]["written"] == 2
    table, attribution = load_attribution()
    from citybake_cli.join import join_area

    path, joined_report = join_area(
        data / "baked", "peaks", "point", table, attribution, log=lambda _: None
    )
    city = read_city(path)
    points = city.layers["terrain_points"]
    assert points.block.tolist() == [-1, -1]
    assert [g.block for g in city.row_groups if g.layer == CODE] == [-1]
    by_kind = {int(k): points.lists["zs"].of(n).tolist() for n, k in enumerate(points.kind)}
    assert by_kind == {1: [31900], 2: []}
    assert joined_report["layers"]["terrain_points"]["written"] == 2


def test_command_bakes_the_layer_alone(tmp_path: Path) -> None:
    place = Place(TOKYO)
    rows = {
        "land": [
            {
                "id": "l-peak",
                "geometry": place.point(100, 100),
                "subtype": "physical",
                "class": "peak",
                "elevation": 120,
                "sources": source(),
            },
        ],
    }
    the_area = area("one", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rows)
    areas = tmp_path / "areas"
    areas.mkdir()
    (areas / "one.toml").write_text(
        f'name = "one"\nanchor = [{TOKYO[0]}, {TOKYO[1]}]\nsize_m = [2000, 2000]\n',
        encoding="utf-8",
    )
    code = main(
        ["bake", "one", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(REPO / "bake.toml"), "--layers", "terrain_points"]
    )
    assert code == 0
    set_report = json.loads((data / "baked" / "one" / "report.json").read_text(encoding="utf-8"))
    assert list(set_report["layers"]) == ["terrain_points"]
    figures = set_report["figures"]["terrain_points"]
    assert figures["written_by_kind"]["peak"] == 1 and figures["with_elevation"] == 1
