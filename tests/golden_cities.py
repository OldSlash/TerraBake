"""The golden cities: small synthetic city files kept in testdata/golden/ with their dumps
written by hand. No map data is in them.

- `handmade`: assembled byte by byte from the spec by `handmade_parquet`, without the
  writer: one layer, one row group, two buildings.
- `full`: written by the writer: every header field and a field no reader knows, an
  empty object and an empty list in the header, a building with a hole, one with two
  outer rings, one in the whole-map block, a code no table holds, two blocks, a lines
  layer with a two-part line, and a layer whose code no reader knows (99).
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
- `terrain`: a cliff in the wall layer (kind 4, height 0, source unknown), a land use
  polygon of each of the kinds rock, scree and glacier, and in the terrain point layer a
  peak at 3 190 m and a saddle without an elevation, both in the whole-map block of a file
  of four blocks. Its damaged variant, kept in testdata/damaged/, gives the peak two
  elevations.
- `infrastructure`: in the infrastructure layer a power tower of 42.0 m (a point), a power
  line of two parts, a bridge outline with a hole, a bus stop (a point) and a line of a
  class code past the table. Its damaged variants, kept in testdata/damaged/, give the tower
  a part of role line as well, and put a part of role line in a land use feature.

The golden tile files hold one tile each, with the `tile` header object and the line piece
columns in every line layer:

- `tile_point`: the point-mode tile (−2, −3) of 1 000 m at a unit of 0.1 m. A building
  wider than the tile; road pieces cut at an added point (code 1) and ending at a vertex
  on the east border (code 2) with a tunnel span of that vertex alone, an uncut road with
  a bridge and heights, a rail piece cut at both ends with a deck; a lake cut by the east
  border; a canal piece cut at a vertex on the west border (code 2) and at an added point,
  an uncut stream of two parts; an uncut wall and a piece of a city wall ring. Keys above
  2^63, 2^63 itself among them.
- `tile_grid`: the grid-mode tile (3, −4) of 500 m in strip 139, south of the equator, at
  a unit of 0.25 m. A road piece cut at an added point, a road piece beginning at a vertex
  on the west border (code 2) where a bridge begins (a span of that vertex alone and a
  longer one), key 2^64 − 1, an uncut tram line; a canal piece; an uncut retaining wall;
  a forest covering the whole tile with a clearing; a tree on the tile's south-west corner.
- `tile_handmade`: assembled byte by byte by `handmade_parquet`, without the writer: the
  point-mode tile (−2, 3) of 1 000 m; a water polygon on the tile's south-west corner with
  edges on the west and south borders; an uncut drain and a canal piece whose key, above
  2^63, is stored as a signed 64-bit pattern.

- `tile_anchors`: the point-mode tile (0, 0) of 10 m at a unit of 0.1 m beside the golden
  terrain tiles: a deck cut off the ground at both ends, its end's anchor in the tile east of
  it; a road whose end at a vertex on the north border (code 2) lies off the ground; a rail
  line cut inside a tunnel with no anchor beyond; a road cut on the ground; and
  `cut_anchors` for the four cut ends off the ground.

Their damaged variants, kept in testdata/damaged/: a row with a key and no distance, a
header whose `tile.i` is 2 while the corner stays, and a header whose `extent_m` reaches one
tile edge past the tile's east border. Of `tile_anchors` also: `cut_anchors` with three
integers too few, with a distance of −2, with −1 and a point other than 0, 0, and the field
in a file without a cut end off the ground.

The golden joined file holds what a set of tiles joined into one file holds, with the
`tile_grid` header object and the line piece columns in every line layer:

- `joined`: the point-mode set of 1 000 m tiles around the anchor (10°, 50°) at a unit of
  0.1 m, `extent_m` [−5000, −5000, 5000, 5000], blocks of 2 000 m (two tiles a side) counted
  from the system's origin: `block_min` [−3, −3], `blocks_x` 6. Buildings, one across the
  tile border x = 0; a road joined at every cut (it crossed the inner borders x = 0 and
  x = 10 000) with a bridge, a road leaving the set at its east border (cut at an added
  point, code 1), a rail line entering it at its south border; a lake on the set's
  south-west corner in the whole-map block, with edges on the west and south borders, and a
  pond; a stream joined at every cut and a river leaving the set at its north border and
  coming back, two rows of one key; a forest with a clearing and an edge on the east border
  x = 50 000.

Its damaged variants, kept in testdata/damaged/: a header with both `tile` and `tile_grid`,
an `extent_m` whose east edge is not on a tile border, and a tile edge of 1 500 m with
blocks of 2 000 m.
"""

from __future__ import annotations

import io
import json
import zlib
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citymap import LayerArrays, ListValues, city_bytes
from citymap.schema import HEADER_KEY, LIST_COLUMNS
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
    unknown = layer(99, [(0, 0, [(0, [(5, 5), (6, 6)])])])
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


def terrain_city(two_elevations: bool = False) -> tuple[dict[str, Any], list[LayerArrays]]:
    """Terrain features: a cliff in the wall layer, a land use polygon of each of the kinds
    rock, scree and glacier, and in the terrain point layer a peak with an elevation and a
    saddle without one, both in the whole-map block of a file of four blocks. With
    `two_elevations` the peak holds two (the damaged variant)."""
    header = {
        **base_header(),
        "extent_m": [-200.0, -200.0, 200.0, 200.0],
        "block_m": 200.0,
        "block_min": [-1, -1],
        "blocks_x": 2,
    }
    walls = layer(7, [(3, 4, [(0, [(100, 1500), (900, 1600), (1500, 1400)])])])
    walls.columns = {
        "height_dm": np.array([0], dtype=np.uint16),
        "height_source": np.array([0], dtype=np.uint8),
    }

    def square(x0: int, y0: int, x1: int, y1: int) -> list[tuple[int, int]]:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]

    land_use = layer(
        8,
        [
            (0, 21, [(0, square(-1800, -1800, -1200, -1200))]),  # bare rock
            (1, 22, [(0, square(200, -1800, 900, -1000))]),  # scree
            (2, 23, [(0, square(-1700, 300, -300, 1700))]),  # glacier
        ],
    )
    points = layer(
        10,
        [
            (-1, 1, [(0, [(1200, -300)])]),  # peak, 3 190 m
            (-1, 2, [(0, [(-400, 800)])]),  # saddle, no elevation
        ],
    )
    peak = [31900, 31800] if two_elevations else [31900]
    points.lists = {
        "zs": ListValues(
            offsets=np.array([0, len(peak), len(peak)], dtype=np.int64),
            values=np.array(peak, dtype=np.int64),
        )
    }
    return header, [walls, land_use, points]


def terrain_bytes() -> bytes:
    header, layers = terrain_city()
    return city_bytes(header, layers, zstd_level=19)


def two_elevations_bytes() -> bytes:
    """The terrain city with a peak holding two elevations: the writer takes it, both
    readers refuse it."""
    header, layers = terrain_city(two_elevations=True)
    return city_bytes(header, layers, zstd_level=19)


INFRASTRUCTURE_VARIANTS = ("point-and-line", "line-in-land-use")


def infrastructure_city(variant: str | None = None) -> tuple[dict[str, Any], list[LayerArrays]]:
    """Infrastructure: a power tower (kind 88) of 42.0 m as a point, a power line (86) of
    two parts, a bridge outline (48) with a hole, a bus stop (110) as a point, and a line
    of a class code past the table (200). The damaged variants: `point-and-line` gives the
    tower a second part of role line; `line-in-land-use` adds a land use feature whose part
    has the role line."""
    header = base_header()
    outer = [(1000, 1000), (3000, 1000), (3000, 2500), (1000, 2500)]
    hole = [(1500, 1500), (1500, 2000), (2500, 2000), (2500, 1500)]
    tower = [(3, [(500, 700)])]
    if variant == "point-and-line":
        tower.append((2, [(500, 700), (600, 800)]))
    infrastructure = layer(
        11,
        [
            (0, 88, tower),
            (0, 86, [(2, [(0, 0), (300, 0), (300, 200)]), (2, [(600, 200), (900, 250)])]),
            (0, 48, [(0, outer), (1, hole)]),
            (0, 110, [(3, [(4000, 4000)])]),
            (0, 200, [(2, [(5000, 5000), (5200, 5100)])]),
        ],
    )
    infrastructure.columns = {"height_dm": np.array([420, 0, 0, 0, 0], dtype=np.uint16)}
    layers = [infrastructure]
    if variant == "line-in-land-use":
        land_use = layer(8, [(0, 11, [(2, [(6000, 6000), (6100, 6100)])])])
        layers = [land_use, infrastructure]
    return header, layers


def infrastructure_bytes(variant: str | None = None) -> bytes:
    header, layers = infrastructure_city(variant)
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


# --------------------------------------------------------------------------- tile files

# A piece: (key or None, distance in decimetres or None, cut code at the start, at the end)
Piece = tuple[int | None, int | None, int, int]


def with_pieces(arrays: LayerArrays, pieces: list[Piece]) -> LayerArrays:
    """The line piece columns set on a line layer, one piece per feature; a null key and
    distance (an uncut line) stored as 0 under its null mask."""
    keys = [piece[0] for piece in pieces]
    distances = [piece[1] for piece in pieces]
    arrays.columns.update(
        {
            "line_key": np.array([0 if k is None else k for k in keys], dtype=np.uint64),
            "piece_start_dm": np.array([0 if d is None else d for d in distances], np.uint32),
            "cut_start": np.array([piece[2] for piece in pieces], dtype=np.uint8),
            "cut_end": np.array([piece[3] for piece in pieces], dtype=np.uint8),
        }
    )
    arrays.nulls = {
        "line_key": np.array([k is None for k in keys]),
        "piece_start_dm": np.array([d is None for d in distances]),
    }
    return arrays


def listed(rows: list[list[int]]) -> ListValues:
    return ListValues(
        offsets=np.concatenate([[0], np.cumsum([len(r) for r in rows])]).astype(np.int64),
        values=np.array([v for r in rows for v in r], dtype=np.int64),
    )


def tile_header(
    system: tuple[float, float],
    unit_m: float,
    tile: dict[str, Any],
    extent_m: list[float],
    box: list[float],
) -> dict[str, Any]:
    """A tile file's header: one block that is the tile, no area. The box is the box of the
    tile's four corners in degrees, from the inverse of the file's system (computed once
    with `citybake.projection.TransverseMercator` and written here as numbers)."""
    header = base_header()
    header.update(
        {
            "unit_m": unit_m,
            "block_m": tile["size_m"],
            "system": {**header["system"], "longitude_of_origin": system[0]},
            "extent_m": extent_m,
            "box": box,
            "block_min": [tile["i"], tile["j"]],
            "blocks_x": 1,
            "tile": tile,
        }
    )
    header["system"]["latitude_of_origin"] = system[1]
    return header


def tile_point_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """The point-mode tile (−2, −3) of 1 000 m: x from −20 000 to −10 000 and y from
    −30 000 to −20 000 units of 0.1 m. Features in Morton order of their box centres from
    the tile's corner."""
    tile = {"mode": "point", "size_m": 1000.0, "i": -2, "j": -3, "corner": [-20000, -30000]}
    header = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [-2000.0, -3000.0, -1000.0, -2000.0],
        [9.97211474570771, 49.97302521918507, 9.986059969944266, 49.98201822234083],
    )
    buildings = layer(
        1,
        [
            (0, 1, [(0, [(-19000, -29000), (-18900, -29000), (-18900, -28900), (-19000, -28900)])]),
            # wider than the tile: 1 100 m, its box centre (−15 000, −23 950) in the tile
            (0, 6, [(0, [(-20500, -24000), (-9500, -24000), (-9500, -23900), (-20500, -23900)])]),
        ],
    )
    buildings.columns = {
        "height_dm": np.array([120, 150], dtype=np.uint16),
        "min_height_dm": np.array([0, 0], dtype=np.uint16),
        "height_source": np.array([2, 1], dtype=np.uint8),
        "has_parts": np.array([False, False]),
    }
    segments = layer(
        2,
        [
            # a road from (−25 000, −27 000), cut at an added point on the west border
            (0, 1, [(0, [(-20000, -27000), (-18000, -27000), (-17000, -26000)])]),
            # an uncut road with a bridge over vertices 1 to 2
            (0, 1, [(0, [(-16000, -29000), (-15500, -29000), (-15000, -29000), (-14500, -29000)])]),
            # a road ending at its vertex on the east border, where a tunnel begins in the
            # next tile: a tunnel span of that vertex alone
            (0, 1, [(0, [(-14000, -22000), (-12000, -22000), (-10000, -22000)])]),
            # a rail line from (−11 000, −32 000), cut at added points on the south border
            # and on the east border, on a deck
            (0, 2, [(0, [(-11000, -30000), (-11000, -25000), (-10000, -24000)])]),
        ],
    )
    segments.columns = {
        "class": np.array([5, 6, 3, 1], dtype=np.uint8),
        "subclass": np.array([0, 0, 0, 0], dtype=np.uint8),
        "oneway": np.array([False, False, True, False]),
    }
    segments.lists = {
        "spans": listed([[], [1, 0, 1, 2], [2, 0, 2, 2], [1, 0, 0, 2]]),
        "zs": listed([[], [0, 50, 50, 0], [], [70, 70, 70]]),
    }
    with_pieces(
        segments,
        [
            (15387582661660835866, 5000, 1, 0),
            (None, None, 0, 0),
            (18351268143890333129, 0, 0, 2),
            (9223372036854775808, 2000, 1, 1),
        ],
    )
    # a lake cut by the east border: its edge from (−10 000, −28 000) to (−10 000, −26 000)
    # is the border
    lake = [
        (-12000, -28000),
        (-10000, -28000),
        (-10000, -26000),
        (-11000, -25500),
        (-12000, -26000),
    ]
    water_areas = layer(3, [(0, 0, [(0, lake)])])
    water_lines = layer(
        4,
        [
            # an uncut stream of two parts
            (
                0,
                2,
                [
                    (0, [(-16000, -27500), (-15000, -27000)]),
                    (0, [(-14800, -26900), (-14000, -26000)]),
                ],
            ),
            # a canal from (−23 000, −21 500), cut at its vertex on the west border and at
            # an added point on the north border
            (0, 3, [(0, [(-20000, -21500), (-19000, -21000), (-18500, -20000)])]),
        ],
    )
    with_pieces(water_lines, [(None, None, 0, 0), (17695834645784290224, 3000, 2, 1)])
    walls = layer(
        7,
        [
            # a city wall ring around (−20 000, −30 000), starting at (−20 200, −29 500): the
            # piece between its added points on the west and the south border
            (0, 3, [(0, [(-20000, -29500), (-19800, -29500), (-19800, -30000)])]),
            # an uncut garden wall
            (0, 1, [(0, [(-19500, -25000), (-19000, -25000), (-19000, -24500)])]),
        ],
    )
    walls.columns = {
        "height_dm": np.array([60, 18], dtype=np.uint16),
        "height_source": np.array([3, 1], dtype=np.uint8),
    }
    with_pieces(walls, [(12563782365452746335, 200, 1, 1), (None, None, 0, 0)])
    return header, [buildings, segments, water_areas, water_lines, walls]


def tile_point_bytes() -> bytes:
    header, layers = tile_point_city()
    return city_bytes(header, layers, zstd_level=19)


def tile_grid_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """The grid-mode tile (3, −4) of 500 m in strip 139: the system of the anchor at 139.5°,
    0°; x from 6 000 to 8 000 and y from −8 000 to −6 000 units of 0.25 m."""
    tile = {
        "mode": "grid",
        "strip": 139,
        "size_m": 500.0,
        "i": 3,
        "j": -4,
        "corner": [6000, -8000],
    }
    header = tile_header(
        (139.5, 0.0),
        0.25,
        tile,
        [1500.0, -2000.0, 2000.0, -1500.0],
        [139.5134747295119, -0.01808738903140687, 139.5179663062752, -0.01356554148178708],
    )
    segments = layer(
        2,
        [
            # an uncut tram line
            (0, 2, [(0, [(6200, -7800), (7800, -7800)])]),
            # a road from (4 000, −7 000), 500 m before the west border, cut there
            (0, 1, [(0, [(6000, -7000), (7000, -7000), (7200, -6800)])]),
            # a road from (5 000, −6 500), cut at its vertex on the west border, where a
            # bridge begins: a bridge span of that vertex alone and one over vertices 0 to 2
            (0, 1, [(0, [(6000, -6500), (6400, -6500), (6800, -6500), (7000, -6300)])]),
        ],
    )
    segments.columns = {
        "class": np.array([6, 3, 6], dtype=np.uint8),
        "subclass": np.array([0, 0, 0], dtype=np.uint8),
        "oneway": np.array([False, False, False]),
    }
    segments.lists = {
        "spans": listed([[], [], [1, 0, 0, 0, 1, 0, 0, 2]]),
        "zs": listed([[], [], [0, 40, 40, 0]]),
    }
    with_pieces(
        segments,
        [
            (None, None, 0, 0),
            (4099652992400148496, 5000, 1, 0),
            (18446744073709551615, 2500, 2, 0),
        ],
    )
    # a canal from its start in the tile to an added point on the north border
    water_lines = layer(4, [(0, 3, [(0, [(7500, -6400), (7550, -6000)])])])
    with_pieces(water_lines, [(14181597971018027890, 0, 0, 1)])
    # a forest covering the whole tile, every edge of its outer ring on the border
    forest = [
        (0, [(6000, -8000), (8000, -8000), (8000, -6000), (6000, -6000)]),
        (1, [(6500, -7500), (6500, -7000), (7000, -7000), (7000, -7500)]),
    ]
    green = layer(5, [(0, 3, forest)])
    # a tree on the tile's south-west corner, which the tile owns
    trees = layer(6, [(0, 0, [(0, [(6000, -8000)])])])
    walls = layer(7, [(0, 2, [(0, [(6100, -6100), (6300, -6100)])])])
    walls.columns = {
        "height_dm": np.array([10], dtype=np.uint16),
        "height_source": np.array([3], dtype=np.uint8),
    }
    with_pieces(walls, [(None, None, 0, 0)])
    return header, [segments, water_lines, green, trees, walls]


def tile_grid_bytes() -> bytes:
    header, layers = tile_grid_city()
    return city_bytes(header, layers, zstd_level=19)


def tile_anchors_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """The point-mode tile (0, 0) of 10 m at a unit of 0.1 m, beside the golden terrain tile
    with anchors and the terrain tiles `tile_west` (the same tile) and `tile_east` (1, 0):
    x and y from 0 to 100 units. Its segment rows, in this order, `cut_anchors`, three
    integers per cut end off the ground, and `anchorless_rows`:

    - a deck at height 50 cut at added points on the west and on the east border; its line
      runs from the ground at (−30, 20) up to (−10, 20) and from (110, 20) down to the
      ground at (130, 60). Beyond its start: 300 cm, (−30, 0); beyond its end: 10 units to
      (110, 20) and √2000 units to (130, 60), 547.2 cm rounded to 547, (30, 40), a point in
      the east tile whose four grid points are those of `tile_east`.
    - a road from the ground at its own start rising to height 30 at its vertex on the north
      border (code 2), going on down to the ground at (60, 130): 300 cm, (0, 30).
    - a rail line from the ground into a tunnel at its vertex (20, 30), cut inside the tunnel
      at an added point on the south border at height −40, ending inside the tunnel: no
      anchor beyond, −1, 0, 0.
    - a road on the ground cut at the west border: a cut end on the ground holds no anchor.
    - a rail line in a tunnel all the way from its own start at (80, 50) to its own end at
      (140, 50) in the east tile, cut at the east border: its line holds no ground anchor,
      so it is anchored at its two ends; row 4 is listed, and its cut end's anchor is the
      line's last vertex, 400 cm, (40, 0), in the cell of the deck's end anchor.
    """
    tile = {"mode": "point", "size_m": 10.0, "i": 0, "j": 0, "corner": [0, 0]}
    header = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [0.0, 0.0, 10.0, 10.0],
        [10.0, 49.99999999991709, 10.000139478534557, 50.000089904559694],
    )
    header["cut_anchors"] = ANCHORS
    header["anchorless_rows"] = [4]
    segments = layer(
        2,
        [
            (0, 1, [(0, [(0, 20), (50, 20), (100, 20)])]),
            (0, 1, [(0, [(60, 60), (60, 80), (60, 100)])]),
            (0, 2, [(0, [(20, 60), (20, 30), (20, 0)])]),
            (0, 1, [(0, [(0, 90), (40, 90)])]),
            (0, 2, [(0, [(80, 50), (100, 50)])]),
        ],
    )
    segments.columns = {
        "class": np.array([3, 6, 1, 6, 1], dtype=np.uint8),
        "subclass": np.array([0, 0, 0, 0, 0], dtype=np.uint8),
        "oneway": np.array([False, False, False, True, False]),
    }
    segments.lists = {
        "spans": listed([[1, 0, 0, 2], [1, 0, 1, 2], [2, 0, 1, 2], [], [2, 0, 0, 1]]),
        "zs": listed([[50, 50, 50], [0, 15, 30], [0, 0, -40], [], [-60, -60]]),
    }
    with_pieces(
        segments,
        [
            (11068046444225730969, 30, 1, 1),
            (5764607523034234880, 0, 0, 2),
            (13835058055282163712, 0, 0, 1),
            (3074457345618258602, 120, 1, 0),
            (9223372036854775808, 0, 0, 1),
        ],
    )
    return header, [segments]


# the golden tile's `cut_anchors`: the deck's start and end, the road's end, the rail line's
# end and the tunnel's end
ANCHORS = [300, -30, 0, 547, 30, 40, 300, 0, 30, -1, 0, 0, 400, 40, 0]


def tile_anchors_bytes() -> bytes:
    header, layers = tile_anchors_city()
    return city_bytes(header, layers, zstd_level=19)


def _no_cut_end_off_the_ground(table: pa.Table) -> pa.Table:
    """Every height of the segment rows taken away: the cut ends lie on the ground."""
    index = table.schema.get_field_index("zs")
    empty = pa.array([[] for _ in range(table.num_rows)], type=table.schema.field(index).type)
    return table.set_column(index, table.schema.field(index), empty)


def _set_header(name: str, values: list[int]) -> Callable[[dict[str, Any]], None]:
    def change(header: dict[str, Any]) -> None:
        header[name] = values

    return change


ANCHOR_VARIANTS = [
    "anchors-too-few",
    "distance-below",
    "none-with-a-point",
    "field-without-end",
    "rows-out-of-order",
    "row-past-the-layer",
    "row-cut-at-both-ends",
]


def anchor_variant_bytes(variant: str) -> bytes:
    """A damaged variant of the golden tile with anchors, its header or rows changed after
    writing: `anchors-too-few` (three integers too few: four cut ends for the five off the
    ground), `distance-below` (a distance of −2), `none-with-a-point` (−1 with the point
    5, 0), `field-without-end` (the fields kept while every height is gone, so that no cut
    end lies off the ground), `rows-out-of-order` (`anchorless_rows` 4, 2),
    `row-past-the-layer` (row 9 of five) and `row-cut-at-both-ends` (row 0, the deck)."""
    data = tile_anchors_bytes()
    values = list(ANCHORS)
    if variant == "anchors-too-few":
        return rewrite_city(data, header_change=_set_header("cut_anchors", values[:12]))
    if variant == "distance-below":
        return rewrite_city(data, header_change=_set_header("cut_anchors", [-2, *values[1:]]))
    if variant == "none-with-a-point":
        none = [*values[:9], -1, 5, 0, *values[12:]]
        return rewrite_city(data, header_change=_set_header("cut_anchors", none))
    if variant == "rows-out-of-order":
        return rewrite_city(data, header_change=_set_header("anchorless_rows", [4, 2]))
    if variant == "row-past-the-layer":
        return rewrite_city(data, header_change=_set_header("anchorless_rows", [9]))
    if variant == "row-cut-at-both-ends":
        return rewrite_city(data, header_change=_set_header("anchorless_rows", [0]))
    return rewrite_city(data, table_change=_no_cut_end_off_the_ground)


def tile_handmade_bytes(
    tile_i: int = -2, canal_distance: int | None = 800, east_m: float = -1000.0
) -> bytes:
    """The point-mode tile (−2, 3) of 1 000 m, assembled without the writer. `tile_i`,
    `canal_distance` and `east_m` give the damaged variants: a corner that disagrees, a key
    without a distance, an extent that disagrees."""
    tile = {"mode": "point", "size_m": 1000.0, "i": tile_i, "j": 3, "corner": [-20000, 30000]}
    header = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [-2000.0, 3000.0, east_m, 4000.0],
        [9.972083517647594, 50.02696794851486, 9.986044363789551, 50.0359608724156],
    )
    header.update(format="citymap", format_version=0, layers={"water_areas": 3, "water_lines": 4})

    def pieces(rows: list[list[int | None]]) -> list[Column]:
        # the line piece columns in name order, optional, null in other layers' rows
        return [
            Column("cut_end", rows[3], "uint8", optional=True),
            Column("cut_start", rows[2], "uint8", optional=True),
            Column("line_key", rows[0], "uint64", optional=True),
            Column("piece_start_dm", rows[1], "uint32", optional=True),
        ]

    # a water polygon on the tile's south-west corner (−20 000, 30 000): its edges along
    # the west and the south border are the border
    areas = [
        Column("layer", [3], "int8"),
        Column("block", [0]),
        Column("kind", [0], "int16"),
        Column("x0", [-20000]),
        Column("y0", [30000]),
        Column("part_sizes", [[4]]),
        Column("part_roles", [[0]], "int8"),
        Column("xs", [[0, 1000, 500, 0]]),
        Column("ys", [[0, 0, 800, 1000]]),
        *pieces([[None], [None], [None], [None]]),
    ]
    # an uncut drain, and a canal from (−20 800, 35 000) cut at an added point on the west
    # border, its key above 2^63
    lines = [
        Column("layer", [4, 4], "int8"),
        Column("block", [0, 0]),
        Column("kind", [4, 3], "int16"),
        Column("x0", [-15000, -20000]),
        Column("y0", [32000, 35000]),
        Column("part_sizes", [[2], [2]]),
        Column("part_roles", [[0], [0]], "int8"),
        Column("xs", [[0, 1000], [0, 1000]]),
        Column("ys", [[0, 500], [0, 500]]),
        *pieces([[None, 12297829382473034410], [None, canal_distance], [0, 1], [0, 0]]),
    ]
    return assemble(header, [(3, 0, areas), (4, 0, lines)])


def rewrite_city(
    data: bytes,
    header_change: Callable[[dict[str, Any]], None] | None = None,
    table_change: Callable[[pa.Table], pa.Table] | None = None,
) -> bytes:
    """A city file written again row group by row group as the writer writes, with its
    header and its row groups' tables changed, and the header's byte ranges and checksums
    taken anew: damage the writer itself refuses to write."""
    parquet = pq.ParquetFile(pa.BufferReader(data))
    header = json.loads(parquet.metadata.metadata[HEADER_KEY])
    if header_change is not None:
        header_change(header)
    schema = parquet.schema_arrow.remove_metadata()
    tables = [parquet.read_row_group(n).cast(schema) for n in range(len(header["row_groups"]))]
    if table_change is not None:
        tables = [table_change(table) for table in tables]
        schema = tables[0].schema
    leaves = [
        f"{f.name}.list.element" if f.name in LIST_COLUMNS or pa.types.is_list(f.type) else f.name
        for f in schema
    ]
    sink = io.BytesIO()
    writer = pq.ParquetWriter(
        sink,
        schema,
        compression="zstd",
        compression_level=19,
        use_dictionary=False,
        column_encoding=dict.fromkeys(leaves, "PLAIN"),
        write_page_checksum=True,
    )
    for entry, table in zip(header["row_groups"], tables, strict=True):
        before = sink.tell()
        writer.write_table(table, row_group_size=table.num_rows)
        after = sink.tell()
        entry.update(start=before, length=after - before)
        entry["crc32"] = zlib.crc32(sink.getbuffer()[before:after])
    writer.add_key_value_metadata({HEADER_KEY: json.dumps(header, sort_keys=True).encode()})
    writer.close()
    return sink.getvalue()


def _corner_disagrees(header: dict[str, Any]) -> None:
    header["tile"]["i"] = 2  # the corner's x stays, and is not twice the edge in units


def _first_key_without_distance(state: dict[str, bool]) -> Callable[[pa.Table], pa.Table]:
    def change(table: pa.Table) -> pa.Table:
        keys = table.column("line_key").to_pylist()
        if state["done"] or all(key is None for key in keys):
            return table
        state["done"] = True
        row = next(n for n, key in enumerate(keys) if key is not None)
        distances = table.column("piece_start_dm").to_pylist()
        distances[row] = None
        index = table.schema.get_field_index("piece_start_dm")
        return table.set_column(
            index, table.schema.field(index), pa.array(distances, type=pa.uint32())
        )

    return change


def _extent_disagrees(header: dict[str, Any]) -> None:
    # the east edge one tile edge further: the extent of two tiles, not the tile's square
    header["extent_m"][2] += header["tile"]["size_m"]


TILE_WRITTEN = {
    "tile_point": tile_point_bytes,
    "tile_grid": tile_grid_bytes,
    "tile_anchors": tile_anchors_bytes,
}
TILE_NAMES = ["tile_point", "tile_grid", "tile_handmade", "tile_anchors"]
TILE_VARIANTS = ["key-without-distance", "corner-disagrees", "extent-disagrees"]


def tile_variant_bytes(name: str, variant: str) -> bytes:
    """A damaged variant of a golden tile file: `key-without-distance` (the first row with
    a key loses its distance), `corner-disagrees` (`tile.i` is 2, the corner stays) or
    `extent-disagrees` (`extent_m` reaches one tile edge past the tile's east border)."""
    if name == "tile_handmade":
        if variant == "key-without-distance":
            return tile_handmade_bytes(canal_distance=None)
        if variant == "extent-disagrees":
            return tile_handmade_bytes(east_m=0.0)
        return tile_handmade_bytes(tile_i=2)
    data = TILE_WRITTEN[name]()
    if variant == "key-without-distance":
        return rewrite_city(data, table_change=_first_key_without_distance({"done": False}))
    if variant == "extent-disagrees":
        return rewrite_city(data, header_change=_extent_disagrees)
    return rewrite_city(data, header_change=_corner_disagrees)


# -------------------------------------------------------------------------- joined files


def joined_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """The point-mode set of 1 000 m tiles around the anchor (10°, 50°), joined: x and y
    from −50 000 to 50 000 units of 0.1 m, the tile grid lines at every multiple of 10 000
    units, blocks of 20 000 units counted from the origin (columns and rows −3 to 2, the
    block of column c and row r has index (r + 3) · 6 + (c + 3)). Features in file order:
    blocks along the Morton curve of (c + 3, r + 3), the whole-map block last, and inside a
    block the Morton curve of the box centres' offsets from the block's corner."""
    header = base_header()
    header.update(
        {
            "extent_m": [-5000.0, -5000.0, 5000.0, 5000.0],
            # the box of the extent's four corners in degrees, from the inverse of the
            # system (computed once with `citybake.projection.TransverseMercator`)
            "box": [9.93019578246757, 49.95502662129834, 10.06980421753243, 50.044931114470536],
            "block_min": [-3, -3],
            "blocks_x": 6,
            "tile_grid": {"mode": "point", "size_m": 1000.0},
        }
    )
    buildings = layer(
        1,
        [
            # box centre (−41 900, −41 925): column −3, row −3, block 0
            (0, 1, [(0, [(-42000, -42000), (-41800, -42000), (-41800, -41850), (-42000, -41850)])]),
            # across the tile border x = 0, kept whole in the tile of its box centre (0, 1 350):
            # column 0, row 0, block 21
            (21, 2, [(0, [(-300, 1200), (300, 1200), (300, 1500), (-300, 1500)])]),
            # box centre (25 100, −11 900): column 1, row −1, block 16
            (16, 6, [(0, [(25000, -12000), (25200, -12000), (25200, -11800), (25000, -11800)])]),
        ],
    )
    buildings.columns = {
        "height_dm": np.array([90, 250, 120], dtype=np.uint16),
        "min_height_dm": np.array([0, 0, 0], dtype=np.uint16),
        "height_source": np.array([2, 1, 3], dtype=np.uint8),
        "has_parts": np.array([False, False, False]),
    }
    segments = layer(
        2,
        [
            # a rail line entering the set at an added point on its south border y = −50 000,
            # 2.5 km from its start; box centre (−7 000, −45 000), block 2
            (2, 2, [(0, [(-8000, -50000), (-8000, -44000), (-6000, -40000)])]),
            # a road joined at every cut: it crossed the inner borders x = 0 and x = 10 000;
            # a bridge over vertices 1 to 2; box centre (4 000, 2 250), block 21
            (21, 1, [(0, [(-5000, 2000), (3000, 2000), (13000, 2500)])]),
            # a road leaving the set at an added point on its east border x = 50 000, joined
            # at the inner border x = 40 000; box centre (43 000, −2 500), block 17
            (17, 1, [(0, [(36000, -3000), (44000, -2000), (50000, -2000)])]),
        ],
    )
    segments.columns = {
        "class": np.array([1, 4, 6], dtype=np.uint8),
        "subclass": np.array([0, 0, 0], dtype=np.uint8),
        "oneway": np.array([False, False, True]),
    }
    segments.lists = {
        "spans": listed([[], [1, 0, 1, 2], []]),
        "zs": listed([[], [0, 60, 60], []]),
    }
    with_pieces(
        segments,
        [
            (9223372036854775809, 25000, 1, 0),
            (None, None, 0, 0),
            (16045690984503098046, 0, 0, 1),
        ],
    )
    water_areas = layer(
        3,
        [
            # a pond; box centre (22 000, 31 750), block 28
            (28, 0, [(0, [(21000, 31000), (23000, 31000), (22000, 32500)])]),
            # a lake on the set's south-west corner, 2.5 km wide: the whole-map block; its
            # edges along x = −50 000 and y = −50 000 are the set's border
            (
                -1,
                0,
                [(0, [(-50000, -50000), (-25000, -50000), (-28000, -38000), (-50000, -36000)])],
            ),
        ],
    )
    water_lines = layer(
        4,
        [
            # a stream joined at every cut: it crossed the inner borders x = 10 000 and
            # y = −10 000; box centre (10 500, −10 000), block 15
            (15, 2, [(0, [(5000, -15000), (12000, -12000), (16000, -5000)])]),
            # a river from its source, leaving the set at an added point on its north border
            # y = 50 000; box centre (−17 500, 47 000), block 32
            (32, 1, [(0, [(-20000, 44000), (-15000, 50000)])]),
            # the same river coming back at an added point on that border; box centre
            # (−8 000, 47 500), block 32
            (32, 1, [(0, [(-12000, 50000), (-9000, 46000), (-4000, 45000)])]),
        ],
    )
    with_pieces(
        water_lines,
        [
            (None, None, 0, 0),
            (11400714819323198485, 0, 0, 1),
            (11400714819323198485, 11810, 1, 0),
        ],
    )
    # a forest with a clearing going on past the set's east border: its edge along
    # x = 50 000 is the set's border; box centre (42 500, 18 000), block 23
    forest = [
        (0, [(35000, 11000), (50000, 11000), (50000, 25000), (38000, 22000)]),
        (1, [(41000, 14000), (41000, 18000), (45000, 18000), (45000, 14000)]),
    ]
    green_areas = layer(5, [(23, 3, forest)])
    return header, [buildings, segments, water_areas, water_lines, green_areas]


def joined_bytes() -> bytes:
    header, layers = joined_city()
    return city_bytes(header, layers, zstd_level=19)


def _both_objects(header: dict[str, Any]) -> None:
    header["tile"] = {"mode": "point", "size_m": 1000.0, "i": 0, "j": 0, "corner": [0, 0]}


def _extent_off_tiles(header: dict[str, Any]) -> None:
    header["extent_m"][2] = 5500.0  # five and a half tile edges east of the origin


def _blocks_across_tiles(header: dict[str, Any]) -> None:
    # tiles of 1 500 m on an extent of whole tiles, blocks of 2 000 m: a block edge that is
    # not a whole number of tile edges
    header["tile_grid"]["size_m"] = 1500.0
    header["extent_m"] = [-4500.0, -4500.0, 4500.0, 4500.0]


JOINED_VARIANTS = {
    "both-objects": _both_objects,
    "extent-off-tiles": _extent_off_tiles,
    "blocks-across-tiles": _blocks_across_tiles,
}


def graph_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """Segments with the road graph: a road with a node in its middle ending at a junction
    of three segments, a one-way road from that junction, a loop whose first and last vertex
    are one node, a rail line, and a row of two parts."""
    header = base_header()
    features = [
        (0, 1, [(0, [(0, 0), (100, 0), (200, 0)])]),  # nodes 0, 1, 2; 2 the junction
        (0, 1, [(0, [(200, 0), (300, 0)])]),  # from the junction to node 3
        (0, 1, [(0, [(200, 0), (200, 100)])]),  # one way, from the junction to node 4
        (0, 1, [(0, [(400, 0), (500, 0), (500, 100), (400, 0)])]),  # a loop: node 5 twice
        (0, 2, [(0, [(0, 200), (300, 200)])]),  # rail, nodes 6 and 7
        (0, 1, [(0, [(0, 400), (100, 400)]), (0, [(200, 400), (300, 400)])]),  # two parts
    ]
    segments = layer(2, features)
    segments.columns = {
        "class": np.array([6, 6, 6, 9, 1, 6], dtype=np.uint8),
        "subclass": np.array([0, 0, 0, 0, 0, 0], dtype=np.uint8),
        "oneway": np.array([False, False, True, False, False, False]),
    }
    segments.lists = {
        "spans": listed([[], [], [], [], [], []]),
        "zs": listed([[], [], [], [], [], []]),
        "node_vertex": listed([[0, 1, 2], [0, 1], [0, 1], [0, 3], [0, 1], [0, 1, 2, 3]]),
        "node": listed([[0, 1, 2], [2, 3], [2, 4], [5, 5], [6, 7], [8, 9, 10, 11]]),
    }
    return header, [segments]


def graph_bytes() -> bytes:
    header, layers = graph_city()
    return city_bytes(header, layers, zstd_level=19)


def tile_graph_city() -> tuple[dict[str, Any], list[LayerArrays]]:
    """The point-mode tile (0, 0) of 1 000 m with the road graph: a road cut at its vertex on
    the west border, its first node there; an uncut road from that same point, holding the
    same node by its first vertex; and a road cut at an added point on the east border, with
    no node there."""
    tile = {"mode": "point", "size_m": 1000.0, "i": 0, "j": 0, "corner": [0, 0]}
    header = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [0.0, 0.0, 1000.0, 1000.0],
        [10.0, 49.99999916171993, 10.013950428907501, 50.008990448946875],
    )
    segments = layer(
        2,
        [
            (0, 1, [(0, [(0, 5000), (3000, 5000)])]),
            (0, 1, [(0, [(0, 5000), (2000, 7000)])]),
            (0, 1, [(0, [(6000, 2000), (10000, 2000)])]),
        ],
    )
    segments.columns = {
        "class": np.array([5, 6, 5], dtype=np.uint8),
        "subclass": np.array([0, 0, 0], dtype=np.uint8),
        "oneway": np.array([False, False, False]),
    }
    segments.lists = {
        "spans": listed([[], [], []]),
        "zs": listed([[], [], []]),
        "node_vertex": listed([[0, 1], [0, 1], [0]]),
        "node": listed([[0, 1], [0, 2], [3]]),
    }
    with_pieces(
        segments,
        [(1234567890123456789, 2500, 2, 0), (None, None, 0, 0), (987654321098765432, 0, 0, 1)],
    )
    return header, [segments]


def tile_graph_bytes() -> bytes:
    header, layers = tile_graph_city()
    return city_bytes(header, layers, zstd_level=19)


def _graph_variant(variant: str) -> tuple[dict[str, Any], list[LayerArrays]]:
    header, layers = graph_city()
    lists = layers[0].lists
    rows = {
        "node_vertex": [[0, 1, 2], [0, 1], [0, 1], [0, 3], [0, 1], [0, 1, 2, 3]],
        "node": [[0, 1, 2], [2, 3], [2, 4], [5, 5], [6, 7], [8, 9, 10, 11]],
    }
    if variant == "node-outside":
        rows["node_vertex"][0] = [0, 1, 3]  # the road has three vertices, 0 to 2
    elif variant == "node-order":
        rows["node_vertex"][0] = [0, 2, 1]
    elif variant == "node-lengths":
        rows["node"][0] = [0, 1]
    elif variant == "node-negative":
        rows["node"][0] = [0, 1, -2]
    elif variant == "node-gap":
        rows["node"][0] = [0, 2, 1]
    if variant == "node-alone":
        del lists["node"]
        lists["node_vertex"] = listed(rows["node_vertex"])
    else:
        lists["node_vertex"] = listed(rows["node_vertex"])
        lists["node"] = listed(rows["node"])
    return header, layers


GRAPH_VARIANTS = (
    "node-outside",
    "node-order",
    "node-lengths",
    "node-alone",
    "node-negative",
    "node-gap",
)


def graph_variant_bytes(variant: str) -> bytes:
    """A damaged variant of the golden file with a graph, as the writer writes it: a node
    past its row's last vertex (`node-outside`), node vertices out of order (`node-order`),
    fewer numbers than vertices in a row (`node-lengths`), `node_vertex` without `node`
    (`node-alone`), a negative number (`node-negative`), numbers that do not first appear as
    0, 1, 2 (`node-gap`)."""
    header, layers = _graph_variant(variant)
    return city_bytes(header, layers, zstd_level=19)


def joined_variant_bytes(variant: str) -> bytes:
    """A damaged variant of the golden joined file, its header changed after writing:
    `both-objects` (a `tile` object beside `tile_grid`), `extent-off-tiles` (the east edge
    of `extent_m` at 5 500 m) or `blocks-across-tiles` (a tile edge of 1 500 m on an extent
    of whole tiles, blocks of 2 000 m)."""
    return rewrite_city(joined_bytes(), header_change=JOINED_VARIANTS[variant])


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
    (GOLDEN / "terrain.city.parquet").write_bytes(terrain_bytes())
    (GOLDEN / "infrastructure.city.parquet").write_bytes(infrastructure_bytes())
    (GOLDEN / "tile_point.city.parquet").write_bytes(tile_point_bytes())
    (GOLDEN / "tile_grid.city.parquet").write_bytes(tile_grid_bytes())
    (GOLDEN / "tile_handmade.city.parquet").write_bytes(tile_handmade_bytes())
    (GOLDEN / "joined.city.parquet").write_bytes(joined_bytes())
    (GOLDEN / "graph.city.parquet").write_bytes(graph_bytes())
    (GOLDEN / "tile_graph.city.parquet").write_bytes(tile_graph_bytes())
    (GOLDEN / "tile_anchors.city.parquet").write_bytes(tile_anchors_bytes())
    DAMAGED.mkdir(parents=True, exist_ok=True)
    for variant in ANCHOR_VARIANTS:
        path = DAMAGED / f"tile_anchors-{variant}.city.parquet"
        path.write_bytes(anchor_variant_bytes(variant))
    for variant in GRAPH_VARIANTS:
        (DAMAGED / f"graph-{variant}.city.parquet").write_bytes(graph_variant_bytes(variant))
    (DAMAGED / "spans-outside.city.parquet").write_bytes(spans_outside_bytes())
    (DAMAGED / "heights-wrong.city.parquet").write_bytes(heights_wrong_bytes())
    (DAMAGED / "terrain-two-elevations.city.parquet").write_bytes(two_elevations_bytes())
    for variant in INFRASTRUCTURE_VARIANTS:
        path = DAMAGED / f"infrastructure-{variant}.city.parquet"
        path.write_bytes(infrastructure_bytes(variant))
    for name in TILE_NAMES:
        for variant in TILE_VARIANTS:
            path = DAMAGED / f"{name}-{variant}.city.parquet"
            path.write_bytes(tile_variant_bytes(name, variant))
    for variant in JOINED_VARIANTS:
        (DAMAGED / f"joined-{variant}.city.parquet").write_bytes(joined_variant_bytes(variant))


if __name__ == "__main__":
    write_golden_files()
