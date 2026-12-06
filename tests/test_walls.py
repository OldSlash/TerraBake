"""The wall layer: classes kept, polygons as outlines, heights from the data and the kind's
default, the settings and the accounting. Synthetic raw rows only."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Point, Polygon

from area_fixture import corner_projection
from citybake.errors import CitybakeError
from citybake.layers import LAYERS, raw_types
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.walls import bake
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citybake_cli.areas import load_area
from citybake_cli.fetch import fetch
from citybake_cli.main import main
from citymap import read_city
from citymap.schema import HEIGHT_SOURCES
from layer_tiles import in_tiles, layer_in
from overture_fixture import osm_source, write_release

REPO = Path(__file__).resolve().parents[1]
BOX = (10.0, 50.0, 10.05, 50.03)
PROJECTION = corner_projection(BOX)
TOLERANCES = {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
SETTINGS = BakeSettings(tolerances_m=TOLERANCES)
MEASURED, DEFAULT = 1, 3


def degrees(points: list[tuple[float, float]]) -> np.ndarray:
    xs, ys = zip(*points, strict=True)
    lon, lat = PROJECTION.inverse(np.array(xs, dtype=float), np.array(ys, dtype=float))
    return np.column_stack([lon, lat])


def line_m(*points: tuple[float, float]) -> LineString:
    return LineString(degrees(list(points)))


def box_m(x0: float, y0: float, x1: float, y1: float) -> Polygon:
    return Polygon(degrees([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]))


def wall(id: str, geometry: Any, cls: str = "wall", height: float | None = None) -> dict:
    return {
        "raw_type": "infrastructure",
        "id": id,
        "geometry": geometry,
        "subtype": "barrier",
        "class": cls,
        "height": height,
    }


def cliff(id: str, geometry: Any, subtype: str = "physical", cls: str = "cliff") -> dict:
    """A row of `land` (it has no height column)."""
    return {"raw_type": "land", "id": id, "geometry": geometry, "subtype": subtype, "class": cls}


def raw_of(rows: list[dict[str, Any]]) -> RawLayer:
    values = {
        name: np.array([r.get(name) for r in rows], dtype=object)
        for name in ("raw_type", "id", "subtype", "class", "height")
    }
    values["geometry_wkb"] = np.array([shapely.to_wkb(r["geometry"]) for r in rows], dtype=object)
    return RawLayer(values=values)


def baked(rows: list[dict[str, Any]], settings: BakeSettings = SETTINGS) -> LayerOutput:
    return bake(raw_of(rows), PROJECTION, settings, StepTimer())


def by_id(out: LayerOutput, rows: list[dict[str, Any]]) -> dict[str, tuple[int, int, int]]:
    """Per written wall id: kind, height in decimetres, height source."""
    ids = [rows[i]["id"] for i in out.geometry.source_index]
    return {
        id: (
            int(out.kind[n]),
            int(out.columns["height_dm"][n]),
            int(out.columns["height_source"][n]),
        )
        for n, id in enumerate(ids)
    }


def test_the_layer_is_registered_with_code_7_and_reads_infrastructure_and_land() -> None:
    assert LAYERS["walls"].CODE == 7
    assert raw_types(LAYERS["walls"]) == ("infrastructure", "land")


def test_cliff_line_kept_with_height_0_and_source_unknown() -> None:
    rows = [cliff("c1", line_m((500, 500), (600, 520), (700, 500)))]
    out = baked(rows)
    assert by_id(out, rows) == {"c1": (4, 0, 0)}
    assert out.figures["written_by_kind"]["cliff"] == 1
    assert out.figures["height_source"]["unknown"] == 1


def test_cliff_polygon_as_its_outline() -> None:
    rows = [cliff("c1", box_m(500, 500, 540, 520))]
    out = baked(rows)
    assert by_id(out, rows) == {"c1": (4, 0, 0)}
    assert out.geometry.part_count == 1 and out.figures["polygons_as_outlines"] == 1


def test_cliff_point_left_to_the_terrain_points_and_not_counted() -> None:
    rows = [
        cliff("c1", Point(degrees([(500, 500)])[0])),
        wall("p1", Point(degrees([(600, 600)])[0])),
    ]
    out = baked(rows)
    assert out.geometry.feature_count == 0
    assert out.read == 1 and out.dropped["point"] == 1  # the wall point only
    assert out.reasons[0] is None


def test_other_land_skipped_and_a_cliff_height_ignored() -> None:
    edge = line_m((500, 500), (600, 500))
    rows = [
        {**cliff("c1", edge), "height": 25.0},  # a height stated on a cliff: still 0, unknown
        cliff("v1", edge, cls="valley"),
        cliff("r1", edge, subtype="rock", cls="bare_rock"),
        {**wall("x1", edge), "raw_type": "land"},  # a barrier class in `land`: not a wall
    ]
    out = baked(rows)
    assert by_id(out, rows) == {"c1": (4, 0, 0)}
    assert out.read == 1 and sum(out.dropped.values()) == 0


def test_fence_skipped() -> None:
    rows = [
        wall("w1", line_m((500, 500), (600, 500))),
        wall("f1", line_m((500, 520), (600, 520)), "fence"),
    ]
    out = baked(rows)
    assert by_id(out, rows) == {"w1": (1, 20, DEFAULT)}
    assert out.read == 1 and sum(out.dropped.values()) == 0


def test_walled_enclosure_as_a_polygon() -> None:
    rows = [wall("w1", box_m(500, 500, 520, 530))]
    out = baked(rows)
    g = out.geometry
    assert g.feature_count == 1 and g.part_count == 1
    first, last = g.vertex_offsets[0], g.vertex_offsets[1] - 1
    assert (g.x[first], g.y[first]) == (g.x[last], g.y[last])
    assert last - first == 4
    assert out.figures["polygons_as_outlines"] == 1


def test_a_polygon_with_a_hole_gives_two_parts() -> None:
    outer = box_m(500, 500, 600, 600)
    inner = box_m(520, 520, 580, 580)
    rows = [wall("w1", Polygon(outer.exterior.coords, [inner.exterior.coords[::-1]]), "city_wall")]
    out = baked(rows)
    assert out.geometry.part_count == 2
    assert by_id(out, rows) == {"w1": (3, 60, DEFAULT)}


def test_garden_wall_with_a_height() -> None:
    rows = [wall("w1", line_m((500, 500), (600, 500)), height=1.8)]
    assert by_id(baked(rows), rows) == {"w1": (1, 18, MEASURED)}


def test_retaining_wall_without_a_height() -> None:
    # the layer reads no water: a retaining wall along a moat is a retaining wall
    rows = [wall("w1", line_m((110, 152), (290, 152)), "retaining_wall")]
    assert by_id(baked(rows), rows) == {"w1": (2, 10, DEFAULT)}


def test_a_height_of_zero_is_no_height() -> None:
    rows = [wall("w1", line_m((110, 152), (290, 152)), "retaining_wall", height=0.0)]
    assert by_id(baked(rows), rows) == {"w1": (2, 10, DEFAULT)}


def test_a_wall_across_a_tile_border_keeps_its_height_whole() -> None:
    rows = [wall("w1", line_m((-190, 1052), (40, 1052)))]
    out = baked(rows)
    assert by_id(out, rows) == {"w1": (1, 20, DEFAULT)}
    assert out.figures["length_km_by_kind"]["wall"] == pytest.approx(0.23, abs=0.002)
    pieces = [
        layer_in(tile, 7)
        for tile in in_tiles(out, raw_of(rows), PROJECTION, size_m=1000.0, tiles=[(-1, 1), (0, 1)])
    ]
    assert all(p is not None and p.columns["height_dm"].tolist() == [20] for p in pieces)


def test_retaining_wall_height_changed() -> None:
    settings = BakeSettings.from_mapping(
        {"tolerance_m": TOLERANCES, "walls": {"retaining_wall_m": 1.5}}
    )
    rows = [wall("w1", line_m((110, 152), (290, 152)), "retaining_wall")]
    assert by_id(baked(rows, settings), rows) == {"w1": (2, 15, DEFAULT)}
    assert settings.as_dict()["walls"]["retaining_wall_m"] == 1.5
    assert sorted(settings.as_dict()["walls"]) == [
        "city_wall_m",
        "retaining_wall_m",
        "tolerance_m",
        "wall_m",
    ]


@pytest.mark.parametrize(
    "table",
    [
        {"wall_m": -1.0},
        {"retaining_wall_m": 0.0},
        {"tolerance_m": -0.5},
        {"castle_m": 10.0},
        {"city_wall_m": "6"},
    ],
)
def test_bad_wall_settings_are_refused(table: dict[str, object]) -> None:
    with pytest.raises(CitybakeError, match="walls"):
        BakeSettings.from_mapping({"tolerance_m": TOLERANCES, "walls": table})


def test_walls_accounted_for() -> None:
    rows = [
        wall("w1", line_m((500, 500), (600, 500)), height=2.5),
        wall("w2", line_m((110, 152), (290, 152)), "retaining_wall"),
        wall("w3", line_m((700, 700), (800, 700)), "city_wall"),
        wall("p1", Point(degrees([(900, 900)])[0])),
        wall("o1", line_m((-500, -500), (-400, -500))),
        wall("f1", line_m((500, 520), (600, 520)), "fence"),
    ]
    out = baked(rows)
    written = out.geometry.feature_count
    assert written == 4  # the wall far outside the box too: the tiles decide
    assert out.read == 5
    assert out.dropped["point"] == 1 and "outside the map box" not in out.dropped
    assert written + sum(out.dropped.values()) == out.read
    sources = out.figures["height_source"]
    assert sum(sources.values()) == written
    assert sources == {HEIGHT_SOURCES[0]: 0, HEIGHT_SOURCES[1]: 1, HEIGHT_SOURCES[3]: 3}
    assert out.figures["written_by_kind"] == {
        "wall": 2,
        "retaining_wall": 1,
        "city_wall": 1,
        "cliff": 0,
    }
    assert out.figures["read_by_class_and_type"] == {
        "city_wall/line": 1,
        "retaining_wall/line": 1,
        "wall/line": 2,
        "wall/point": 1,
    }


def test_walls_baked_by_the_command_from_fetched_files(tmp_path: Path) -> None:
    """The command writes the wall layer with its heights from fetched files."""
    rows = {
        "infrastructure": [
            {
                "id": "i-wall",
                "subtype": "barrier",
                "class": "wall",
                "geometry": LineString([(10.003, 20.003), (10.005, 20.003)]),
                "sources": osm_source(),
            },
            {
                "id": "i-garden",
                "subtype": "barrier",
                "class": "retaining_wall",
                "height": 1.5,
                "geometry": LineString([(10.007, 20.008), (10.009, 20.008)]),
                "sources": osm_source(),
            },
            {
                "id": "i-fence",
                "subtype": "barrier",
                "class": "fence",
                "geometry": LineString([(10.007, 20.009), (10.009, 20.009)]),
                "sources": osm_source(),
            },
        ],
        "land": [
            {
                "id": "l-cliff",
                "subtype": "physical",
                "class": "cliff",
                "geometry": LineString([(10.002, 20.006), (10.004, 20.007)]),
                "sources": osm_source(),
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
    load = load_area(areas, "one")
    fetch([load], "2099-01-01.0", data_dir=data, source=str(source), log=lambda _: None)
    code = main(
        ["bake", "one", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(REPO / "bake.toml"), "--layers", "walls", "--ids"]
    )
    assert code == 0
    found: dict[str, tuple[int, int, int]] = {}
    tiles = data / "baked" / "one" / "tiles"
    for path in sorted(tiles.glob("*.city.parquet")):
        city = read_city(path)
        assert city.header["settings"]["walls"]["wall_m"] == 2.0
        walls = city.layers.get("walls")
        if walls is None:
            continue
        stem = path.name.removesuffix(".city.parquet")
        ids = (tiles / f"{stem}.ids.tsv").read_text(encoding="utf-8").splitlines()[1:]
        for line in ids:
            layer, index, identifier = line.split("\t")
            if layer == "walls":
                f = int(index)
                found[identifier] = (
                    int(walls.kind[f]),
                    int(walls.columns["height_dm"][f]),
                    int(walls.columns["height_source"][f]),
                )
    assert found == {
        "i-wall": (1, 20, DEFAULT),
        "i-garden": (2, 15, found["i-garden"][2]),
        "l-cliff": (4, 0, 0),
    }
