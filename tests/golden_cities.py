"""The golden cities: small synthetic city files kept in testdata/golden/ with their dumps
written by hand. No map data is in them.

- `handmade`: assembled byte by byte from the spec by `handmade_parquet`, without the
  writer: one layer, one row group, two buildings.
- `full`: written by the writer: every header field and a field no reader knows, an
  empty object and an empty list in the header, a building with a hole, one with two
  outer rings, one in the whole-map block, a code no table holds, two blocks, a lines
  layer with a two-part line, and a layer whose code no reader knows.
- `buildings`: one building of each height source, with and without parts and a lower
  height.
- `segments`: roads and rail with overlapping spans, a negative order, a width, a rail
  bridge, a two-part segment, a span kind no reader knows, and a segment without spans.
- `water`: a moat (a square ring of water around an island) and a pond in the water
  polygon layer, and one water line of every kind in the line layer.
- `green`: a forest with a clearing, a park and a grass area, two mapped trees in the
  tree point layer, and the tree spacing in the header.
- `walls`: a garden wall with a measured height, a retaining wall in two parts and a
  closed city wall with their class defaults, and a retaining wall with a measured height.
- `land_use`: a park with forest over part of it and a park inside school grounds in the
  green layer; in the land use layer a pitch in the park, a playground in the forest, the
  school, a cemetery with a hole, a parking lot and a polygon of kind 0; trees on a 10 m
  grid.
- `road_points`: a residential road and, in the road point layer, crossings marked zebra,
  none and ladder, a crossing whose marking code no table holds, a stop, a give-way and a
  point of unknown kind.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np

from citymap import LayerArrays, ListValues, city_bytes
from handmade_parquet import Column, assemble

GOLDEN = Path(__file__).resolve().parents[1] / "testdata" / "golden"
DAMAGED = Path(__file__).resolve().parents[1] / "testdata" / "damaged"


def base_header() -> dict[str, Any]:
    return {
        "unit_m": 0.1,
        "block_m": 2000.0,
        "system": {
            "projection": "transverse-mercator",
            "ellipsoid": "WGS84",
            "longitude_of_origin": 10.0,
            "latitude_of_origin": 50.0,
            "scale_factor": 1.0,
        },
        "extent_m": [0.0, 0.0, 2000.0, 2000.0],
        "box": [10.0, 50.0, 10.1, 50.1],
        "block_min": [0, 0],
        "blocks_x": 1,
        "release": "2099-01-01.0",
        "license": "ODbL-1.0",
        "attribution": "© Example contributors",
        "tool": {"name": "citybake", "version": "0.1.0"},
        "settings": {"zstd_level": 19},
    }


def handmade_bytes() -> bytes:
    # an area around its anchor: coordinates west and south of it are negative, and both
    # buildings lie in the block of column -1, row -1, the grid's first
    header = {
        **base_header(),
        "extent_m": [-1000.0, -1000.0, 1000.0, 1000.0],
        "block_min": [-1, -1],
        "blocks_x": 2,
        "format": "citymap",
        "format_version": 0,
        "layers": {"buildings": 1},
    }
    columns = [
        Column("layer", [1, 1], "int8"),
        Column("block", [0, 0]),
        Column("kind", [1, 2], "int16"),
        Column("x0", [-300, -100]),
        Column("y0", [-200, -300]),
        Column("part_sizes", [[4], [3]]),
        Column("part_roles", [[0], [0]], "int8"),
        Column("xs", [[0, 100, 100, 0], [0, 100, 50]]),
        Column("ys", [[0, 0, 100, 100], [0, 0, 80]]),
    ]
    return assemble(header, [(1, 0, columns)])


def layer(
    code: int, features: list[tuple[int, int, list[tuple[int, list[tuple[int, int]]]]]]
) -> LayerArrays:
    """A layer from (block, kind, [(role, [(x, y), ...]), ...]) per feature."""
    part_counts, sizes, roles, xs, ys, blocks, kinds = [], [], [], [], [], [], []
    for block, kind, parts in features:
        blocks.append(block)
        kinds.append(kind)
        part_counts.append(len(parts))
        for role, vertices in parts:
            roles.append(role)
            sizes.append(len(vertices))
            xs += [v[0] for v in vertices]
            ys += [v[1] for v in vertices]
    return LayerArrays(
        code=code,
        block=np.array(blocks, dtype=np.int64),
        kind=np.array(kinds, dtype=np.int64),
        part_offsets=np.concatenate([[0], np.cumsum(part_counts)]).astype(np.int64),
        vertex_offsets=np.concatenate([[0], np.cumsum(sizes)]).astype(np.int64),
        x=np.array(xs, dtype=np.int64),
        y=np.array(ys, dtype=np.int64),
        roles=np.array(roles, dtype=np.uint8),
    )


def full_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    header = base_header()
    header["blocks_x"] = 20
    header["attribution"] = 'Line one\n"quoted" \\ tab\there'
    header["settings"] = {"tolerance_m": {}, "zstd_level": 19}
    header["lod"] = {"levels": []}
    buildings = layer(
        1,
        [
            (
                0,
                1,
                [
                    (0, [(0, 0), (1000, 0), (1000, 1000), (0, 1000)]),
                    (1, [(200, 200), (200, 800), (800, 800), (800, 200)]),
                ],
            ),
            (0, 999, [(0, [(1200, 0), (1300, 0), (1300, 100), (1200, 100)])]),
            (
                1,
                3,
                [
                    (0, [(20500, 0), (20600, 0), (20600, 100), (20500, 100)]),
                    (0, [(20700, 0), (20800, 0), (20800, 100), (20700, 100)]),
                ],
            ),
            (-1, 4, [(0, [(0, 0), (40000, 0), (40000, 30000), (0, 30000)])]),
        ],
    )
    roads = layer(
        2,
        [
            (0, 5, [(0, [(0, 500), (500, 500), (900, 900)])]),
            (0, 6, [(0, [(100, 0), (200, 0)]), (0, [(300, 0), (400, -20)])]),
        ],
    )
    unknown = layer(10, [(0, 0, [(0, [(5, 5), (6, 6)])])])
    return header, [buildings, roads, unknown]


def full_bytes() -> bytes:
    header, layers = full_city()
    return city_bytes(header, layers, zstd_level=19)


def buildings_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """One building of each height source, with and without parts and a lower height."""
    header = base_header()
    square = [(0, 0), (100, 0), (100, 100), (0, 100)]
    shifted = [[(x + 200 * i, y) for x, y in square] for i in range(5)]
    buildings = layer(1, [(0, kind, [(0, shifted[i])]) for i, kind in enumerate((1, 2, 0, 8, 9))])
    buildings.columns = {
        "height_dm": np.array([125, 120, 200, 60, 30], dtype=np.uint16),
        "min_height_dm": np.array([40, 0, 0, 0, 0], dtype=np.uint16),
        "height_source": np.array([1, 2, 3, 4, 0], dtype=np.uint8),
        "has_parts": np.array([True, False, False, False, False]),
    }
    return header, [buildings]


def buildings_bytes() -> bytes:
    header, layers = buildings_city()
    return city_bytes(header, layers, zstd_level=19)


def segments_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    header = base_header()
    line = [(100 * i, 0) for i in range(6)]
    rail = [(100 * i, 100 + 50 * i) for i in range(4)]
    bridge = [(100 * i, 600 + 10 * (i % 2)) for i in range(7)]
    features = [
        # block, kind (1 road, 2 rail), parts; with class, subclass, spans
        (0, 1, [(0, line)]),
        (0, 2, [(0, rail)]),
        (0, 1, [(0, [(0, 300), (50, 300)]), (0, [(150, 300), (250, 320), (300, 300)])]),
        (0, 1, [(0, [(0, 400), (90, 410)])]),
        (0, 2, [(0, bridge)]),
    ]
    segments = layer(2, features)
    segments.columns = {
        "class": np.array([1, 3, 11, 0, 1], dtype=np.uint8),
        "subclass": np.array([1, 0, 2, 0, 0], dtype=np.uint8),
        "oneway": np.array([True, False, True, False, False]),
    }
    spans = [
        [1, 0, 1, 3, 3, 1, 2, 5, 4, 75, 0, 5],  # bridge 1-3, order 1 over 2-5, width 7.5 m
        [2, 0, 0, 3, 3, -2, 0, 3, 6, 0, 0, 3],  # tunnel, order -2, covered
        [1, 0, 2, 4, 9, 7, 0, 1],  # bridge on the second part, a kind no reader knows
        [5, 0, 0, 1],  # indoor
        [1, 0, 2, 5],  # a rail bridge over vertices 2 to 5
    ]
    # heights in decimetres: a ramp and a deck, a tunnel below a portal, none (on the
    # ground), none, a rail deck with its ramps
    heights = [[0, 33, 65, 65, 65, 0], [-65, -80, -80, -65], [], [], [0, 0, 35, 70, 70, 70, 0]]

    def listed(rows: list[list[int]]) -> ListValues:
        return ListValues(
            offsets=np.concatenate([[0], np.cumsum([len(r) for r in rows])]).astype(np.int64),
            values=np.array([v for r in rows for v in r], dtype=np.int64),
        )

    segments.lists = {"spans": listed(spans), "zs": listed(heights)}
    return header, [segments]


def segments_bytes() -> bytes:
    header, layers = segments_city()
    return city_bytes(header, layers, zstd_level=19)


def water_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    header = base_header()
    moat = [
        (0, [(0, 0), (1000, 0), (1000, 1000), (0, 1000)]),
        (1, [(200, 200), (200, 800), (800, 800), (800, 200)]),
    ]
    pond = [(0, [(1200, 0), (1400, 0), (1300, 150)])]
    areas = layer(3, [(0, 0, moat), (0, 0, pond)])
    lines = layer(
        4,
        [(0, kind, [(0, [(100 * kind, 2000), (100 * kind + 50, 2600)])]) for kind in range(7)],
    )
    return header, [areas, lines]


def water_bytes() -> bytes:
    header, layers = water_city()
    return city_bytes(header, layers, zstd_level=19)


def green_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    header = base_header()
    forest = [
        (0, [(0, 0), (2000, 0), (2000, 2000), (0, 2000)]),
        (1, [(600, 600), (600, 1400), (1400, 1400), (1400, 600)]),
    ]
    park = [(0, [(2500, 0), (3500, 0), (3500, 800), (2500, 800)])]
    grass = [(0, [(2500, 1000), (3000, 1000), (2750, 1400)])]
    areas = layer(5, [(0, 3, forest), (0, 1, park), (0, 2, grass)])
    trees = layer(6, [(0, 0, [(0, [(2600, 100)])]), (0, 0, [(0, [(2700, 150)])])])
    return header, [areas, trees]


def green_bytes() -> bytes:
    header, layers = green_city()
    return city_bytes(header, layers, zstd_level=19)


def walls_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    header = base_header()
    features = [
        # block, kind (1 wall, 2 retaining wall, 3 city wall), parts
        (0, 1, [(0, [(0, 0), (100, 0), (100, 50)])]),
        (0, 2, [(0, [(200, 0), (300, 0)]), (0, [(200, 100), (300, 100)])]),
        (0, 3, [(0, [(400, 0), (500, 0), (500, 100), (400, 100), (400, 0)])]),
        (0, 2, [(0, [(600, 0), (650, 80)])]),
    ]
    walls = layer(7, features)
    walls.columns = {
        "height_dm": np.array([18, 10, 60, 25], dtype=np.uint16),
        "height_source": np.array([1, 3, 3, 1], dtype=np.uint8),
    }
    return header, [walls]


def walls_bytes() -> bytes:
    header, layers = walls_city()
    return city_bytes(header, layers, zstd_level=19)


def land_use_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    header = base_header()

    def square(x0: int, y0: int, x1: int, y1: int) -> list[tuple[int, int]]:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]

    green = layer(
        5,
        [
            (0, 1, [(0, square(0, 0, 1000, 1000))]),  # park
            (0, 3, [(0, square(0, 0, 600, 600))]),  # forest over part of it
            (0, 1, [(0, square(1400, 200, 1600, 400))]),  # park inside the school
        ],
    )
    cemetery_hole = [(200, 1400), (200, 1800), (800, 1800), (800, 1400)]
    land_use = layer(
        8,
        [
            (0, 8, [(0, square(100, 100, 300, 300))]),  # pitch in the park and forest
            (0, 9, [(0, square(320, 320, 560, 560))]),  # playground in the forest
            (0, 4, [(0, square(1200, 0, 2200, 1000))]),  # school
            (0, 7, [(0, square(0, 1200, 1000, 2200)), (1, cemetery_hole)]),
            (0, 11, [(0, [(1200, 1200), (1500, 1200), (1350, 1400)])]),  # parking
            (0, 0, [(0, square(1600, 1200, 1800, 1400))]),  # other
        ],
    )
    return header, [green, land_use]


def land_use_bytes() -> bytes:
    header, layers = land_use_city()
    return city_bytes(header, layers, zstd_level=19)


def road_points_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """A road with crossings of three markings, a crossing whose marking code no table
    holds, a stop, a give-way and a point of unknown kind, in the road point layer."""
    header = base_header()
    roads = layer(2, [(0, 6, [(0, [(0, 500), (2000, 500)])])])
    roads.columns = {"class": np.array([6]), "subclass": np.array([0]), "oneway": np.array([False])}
    points = layer(
        9,
        [
            (0, 1, [(0, [(100, 500)])]),  # zebra crossing
            (0, 1, [(0, [(300, 500)])]),  # unmarked crossing
            (0, 1, [(0, [(500, 500)])]),  # ladder crossing
            (0, 1, [(0, [(700, 500)])]),  # crossing, marking code 12
            (0, 2, [(0, [(900, 500)])]),  # stop
            (0, 3, [(0, [(1100, 500)])]),  # give way
            (0, 0, [(0, [(1300, 500)])]),  # unknown kind
        ],
    )
    points.columns = {"marking": np.array([3, 1, 4, 12, 0, 0, 0])}
    return header, [roads, points]


def road_points_bytes() -> bytes:
    header, layers = road_points_city()
    return city_bytes(header, layers, zstd_level=19)


def spans_outside_bytes() -> bytes:
    """The segments city with a span that ends past its feature's last vertex: the writer
    takes it, both readers refuse it."""
    header, layers = segments_city()
    spans = layers[0].lists["spans"]
    values = spans.values.copy()
    values[3] = 6  # feature 0 has six vertices, 0 to 5
    layers[0].lists["spans"] = ListValues(spans.offsets, values)
    return city_bytes(header, layers, zstd_level=19)


def heights_wrong_bytes() -> bytes:
    """The segments city with five heights for a feature of six vertices: the writer takes
    it, both readers refuse it."""
    header, layers = segments_city()
    zs = layers[0].lists["zs"]
    layers[0].lists["zs"] = ListValues(
        np.array([0, 5, 9, 9, 9, 16]), np.concatenate([zs.values[:5], zs.values[6:]])
    )
    return city_bytes(header, layers, zstd_level=19)


def write_golden_files() -> None:
    """Write the golden city files (their dumps are written by hand)."""
    GOLDEN.mkdir(parents=True, exist_ok=True)
    (GOLDEN / "handmade.city.parquet").write_bytes(handmade_bytes())
    (GOLDEN / "full.city.parquet").write_bytes(full_bytes())
    (GOLDEN / "buildings.city.parquet").write_bytes(buildings_bytes())
    (GOLDEN / "segments.city.parquet").write_bytes(segments_bytes())
    (GOLDEN / "water.city.parquet").write_bytes(water_bytes())
    (GOLDEN / "green.city.parquet").write_bytes(green_bytes())
    (GOLDEN / "walls.city.parquet").write_bytes(walls_bytes())
    (GOLDEN / "land_use.city.parquet").write_bytes(land_use_bytes())
    (GOLDEN / "road_points.city.parquet").write_bytes(road_points_bytes())
    DAMAGED.mkdir(parents=True, exist_ok=True)
    (DAMAGED / "spans-outside.city.parquet").write_bytes(spans_outside_bytes())
    (DAMAGED / "heights-wrong.city.parquet").write_bytes(heights_wrong_bytes())


if __name__ == "__main__":
    write_golden_files()
