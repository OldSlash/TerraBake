"""Tile files and line pieces in the city file format: the `tile` header object and the
tile's `extent_m`, the four line piece columns in the writer, the reader and the dump, and
the golden tile files with their damaged variants."""

from __future__ import annotations

import random
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from citymap import CityFile, CityFileError, CitymapError, LayerArrays, city_bytes, dump, read_city
from citymap.schema import PIECE_NAMES, tile_error
from golden_cities import (
    DAMAGED,
    GOLDEN,
    TILE_NAMES,
    TILE_VARIANTS,
    base_header,
    layer,
    rewrite_city,
    tile_grid_city,
    tile_point_city,
    tile_variant_bytes,
    with_pieces,
)


def golden(name: str) -> CityFile:
    return read_city(GOLDEN / f"{name}.city.parquet")


def piece(arrays: LayerArrays, feature: int) -> tuple[int | None, int | None, int, int]:
    """A feature's key, distance (None where null) and cut codes, as Python integers."""
    key = None if arrays.nulls["line_key"][feature] else int(arrays.columns["line_key"][feature])
    distance = arrays.columns["piece_start_dm"][feature]
    null = arrays.nulls["piece_start_dm"][feature]
    return (
        key,
        None if null else int(distance),
        int(arrays.columns["cut_start"][feature]),
        int(arrays.columns["cut_end"][feature]),
    )


def feature_lines(text: str, layer_name: str, feature: int) -> list[str]:
    """The dump lines of one feature, from its `feature` line to the next feature or layer."""
    lines = text.splitlines()
    start = next(n for n, line in enumerate(lines) if line.startswith(f"layer {layer_name} "))
    begin = next(
        n for n in range(start, len(lines)) if lines[n].startswith(f"feature {feature} block ")
    )
    end = next(
        (n for n in range(begin + 1, len(lines)) if lines[n].startswith(("feature ", "layer "))),
        len(lines),
    )
    return lines[begin:end]


def square(header: dict[str, Any]) -> tuple[int, int, int]:
    """The tile's corner and edge in units, from the header alone."""
    tile = header["tile"]
    edge = int(tile["size_m"] * (1.0 / header["unit_m"]))
    return tile["corner"][0], tile["corner"][1], edge


def border_edges(header: dict[str, Any], arrays: LayerArrays) -> list[tuple[tuple[int, int], ...]]:
    """Every edge of a polygon layer whose two ends lie on the same border line of the tile:
    the tile's border, recognised by its coordinates."""
    x0, y0, edge = square(header)
    found = []
    for part in range(arrays.part_count):
        first, last = int(arrays.vertex_offsets[part]), int(arrays.vertex_offsets[part + 1])
        ring = list(zip(arrays.x[first:last].tolist(), arrays.y[first:last].tolist(), strict=True))
        for a, b in zip(ring, ring[1:] + ring[:1], strict=True):
            on_x = a[0] == b[0] and a[0] in (x0, x0 + edge)
            on_y = a[1] == b[1] and a[1] in (y0, y0 + edge)
            if on_x or on_y:
                found.append((a, b))
    return found


# ------------------------------------------------------------------------ the tile header


def test_tile_header_read() -> None:
    # the point-mode tile (−2, 3) of 1 000 m at 0.1 m
    header = golden("tile_handmade").header
    assert header["unit_m"] == 0.1
    assert header["tile"] == {
        "mode": "point",
        "size_m": 1000,
        "i": -2,
        "j": 3,
        "corner": [-20000, 30000],
    }
    assert "area" not in header


def test_grid_tile_header_read() -> None:
    header = golden("tile_grid").header
    assert header["tile"]["mode"] == "grid" and header["tile"]["strip"] == 139
    assert header["system"]["longitude_of_origin"] == 139.5
    assert header["system"]["latitude_of_origin"] == 0
    assert header["box"][3] < 0  # south of the equator


def test_one_block_that_is_the_tile() -> None:
    for name in TILE_NAMES:
        city = golden(name)
        tile = city.header["tile"]
        assert city.header["block_m"] == tile["size_m"]
        assert city.header["block_min"] == [tile["i"], tile["j"]]
        assert city.header["blocks_x"] == 1
        west, south = tile["i"] * tile["size_m"], tile["j"] * tile["size_m"]
        assert city.header["extent_m"] == [
            west,
            south,
            west + tile["size_m"],
            south + tile["size_m"],
        ]
        assert {group.block for group in city.row_groups} == {0}


def test_coordinates_from_the_origin() -> None:
    # a vertex at the south-west corner of tile (−2, 3) of 1 000 m
    water = golden("tile_handmade").layers["water_areas"]
    assert (int(water.x[0]), int(water.y[0])) == (-20000, 30000)


def test_building_wider_than_the_tile() -> None:
    city = golden("tile_point")
    _, _, edge = square(city.header)
    buildings = city.layers["buildings"]
    start, end = int(buildings.vertex_offsets[1]), int(buildings.vertex_offsets[2])
    assert int(np.ptp(buildings.x[start:end])) > edge
    assert int(buildings.block[1]) == 0


def test_tile_error_names_each_damage() -> None:
    header = golden("tile_point").header
    assert tile_error(header) is None
    assert tile_error(base_header()) is None  # no tile object: not a tile file

    def changed(**tile: Any) -> dict[str, Any]:
        return {**header, "tile": {**header["tile"], **tile}}

    assert tile_error(changed(mode="block")) == "tile.mode is neither point nor grid"
    assert tile_error(changed(mode="grid")) == "a grid tile has no integer strip"
    assert tile_error(changed(mode="grid", strip=139.5)) == "a grid tile has no integer strip"
    assert tile_error(changed(mode="grid", strip=139)) is None
    edge = "the tile edge is not a whole number of units"
    assert tile_error(changed(size_m=1000.05)) == edge
    corner = "tile.corner is not i and j times the edge in units"
    assert tile_error(changed(i=2)) == corner
    assert tile_error(changed(corner=[-20000, -30001])) == corner
    assert tile_error(changed(corner=[-20000])) == corner
    assert tile_error({**header, "tile": None}) == "tile is not an object"
    extent = "extent_m is not the tile's square"
    assert tile_error({**header, "extent_m": [-2000.0, -3000.0, 0.0, -2000.0]}) == extent
    assert tile_error({**header, "extent_m": [-2000, -3000, -1000, -2000]}) is None
    assert tile_error({**header, "extent_m": None}) == extent


def test_extent_of_a_tile() -> None:
    # the point-mode tile (−2, 3) of 1 000 m
    header = golden("tile_handmade").header
    assert (header["tile"]["i"], header["tile"]["j"], header["tile"]["size_m"]) == (-2, 3, 1000)
    assert header["extent_m"] == [-2000, 3000, -1000, 4000]


def test_extent_that_disagrees() -> None:
    # tile (0, 0) of 1 000 m with the extent of two tiles
    tile = {"mode": "point", "size_m": 1000.0, "i": 0, "j": 0, "corner": [0, 0]}
    header = {**base_header(), "extent_m": [0.0, 0.0, 2000.0, 1000.0], "tile": tile}
    assert tile_error(header) == "extent_m is not the tile's square"
    assert tile_error({**header, "extent_m": [0.0, 0.0, 1000.0, 1000.0]}) is None
    with pytest.raises(CitymapError, match="extent_m is not the tile's square"):
        city_bytes(header, [])


@pytest.mark.parametrize("name", TILE_NAMES)
def test_stored_extent_that_disagrees(name: str) -> None:
    data = (DAMAGED / f"{name}-extent-disagrees.city.parquet").read_bytes()
    with pytest.raises(CityFileError, match="extent_m is not the tile's square"):
        read_city(data)


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"mode": "block"}, "neither point nor grid"),
        ({"mode": "grid"}, "no integer strip"),
        ({"size_m": 1000.05}, "not a whole number of units"),
        ({"i": 2}, "tile.corner"),
    ],
)
def test_reader_refuses_a_damaged_tile_header(change: dict[str, Any], message: str) -> None:
    data = (GOLDEN / "tile_point.city.parquet").read_bytes()
    damaged = rewrite_city(data, header_change=lambda header: header["tile"].update(change))
    with pytest.raises(CityFileError, match=message):
        read_city(damaged)


# --------------------------------------------------------------------- the piece columns


def test_columns_in_a_tile() -> None:
    city = golden("tile_point")
    for name in ("segments", "water_lines", "walls"):
        assert set(PIECE_NAMES) <= set(city.layers[name].columns), name
    # in the file, every water line row carries the four columns, cut codes never null
    parquet = pq.ParquetFile(GOLDEN / "tile_point.city.parquet")
    index = next(n for n, group in enumerate(city.row_groups) if group.layer == 4)
    table = parquet.read_row_group(index, columns=list(PIECE_NAMES))
    assert table.num_rows == 2
    assert table.column("cut_start").null_count == 0 and table.column("cut_end").null_count == 0
    assert parquet.schema_arrow.field("line_key").type == pa.uint64()
    assert parquet.schema_arrow.field("piece_start_dm").type == pa.uint32()
    assert parquet.schema_arrow.field("cut_start").type == pa.uint8()


def test_area_file_without_the_columns() -> None:
    segments = golden("segments").layers["segments"]
    assert not set(PIECE_NAMES) & set(segments.columns) and segments.nulls == {}
    assert golden("water").layers["water_lines"].columns == {}
    assert golden("walls").layers["walls"].nulls == {}


def test_piece_read_back() -> None:
    segments = golden("tile_point").layers["segments"]
    assert piece(segments, 0) == (15387582661660835866, 5000, 1, 0)
    # and a piece written here and read back
    header, _ = tile_point_city()
    road = with_pieces(
        layer(2, [(0, 1, [(0, [(-20000, -27000), (-18000, -27000)])])]),
        [(15387582661660835866, 5000, 1, 0)],
    )
    read = read_city(city_bytes(header, [road])).layers["segments"]
    assert piece(read, 0) == (15387582661660835866, 5000, 1, 0)
    assert read.columns["line_key"].dtype == np.uint64
    assert read.columns["piece_start_dm"].dtype == np.uint32


def test_uncut_line_in_a_tile_read_back() -> None:
    walls = golden("tile_point").layers["walls"]
    assert piece(walls, 1) == (None, None, 0, 0)
    assert walls.columns["line_key"][1] == 0 and walls.columns["piece_start_dm"][1] == 0


def test_key_above_2_63() -> None:
    segments = golden("tile_point").layers["segments"]
    assert int(segments.columns["line_key"][2]) == 18351268143890333129
    assert int(segments.columns["line_key"][3]) == 2**63
    assert int(golden("tile_grid").layers["segments"].columns["line_key"][2]) == 2**64 - 1
    # stored as a signed 64-bit pattern by the hand-assembled file
    lines = golden("tile_handmade").layers["water_lines"]
    assert int(lines.columns["line_key"][1]) == 12297829382473034410


@pytest.mark.parametrize("name", TILE_NAMES)
def test_key_without_a_distance(name: str) -> None:
    data = (DAMAGED / f"{name}-key-without-distance.city.parquet").read_bytes()
    with pytest.raises(CityFileError, match=r"row group \d+ \(layer \w+, block 0\): a line piece"):
        read_city(data)


@pytest.mark.parametrize("name", TILE_NAMES)
def test_corner_that_disagrees(name: str) -> None:
    data = (DAMAGED / f"{name}-corner-disagrees.city.parquet").read_bytes()
    with pytest.raises(CityFileError, match="tile.corner is not i and j times the edge"):
        read_city(data)


@pytest.mark.parametrize("name", TILE_NAMES)
@pytest.mark.parametrize("variant", TILE_VARIANTS)
def test_stored_tile_variants_are_derived_from_the_golden_files(name: str, variant: str) -> None:
    stored = (DAMAGED / f"{name}-{variant}.city.parquet").read_bytes()
    assert stored == tile_variant_bytes(name, variant)


def test_a_partial_set_of_piece_columns_is_refused() -> None:
    data = (GOLDEN / "tile_point.city.parquet").read_bytes()
    damaged = rewrite_city(data, table_change=lambda table: table.drop_columns(["cut_end"]))
    with pytest.raises(CityFileError, match="line piece columns are not all four"):
        read_city(damaged)


def test_tunnel_beginning_on_the_border() -> None:
    segments = golden("tile_point").layers["segments"]
    road = 2
    vertices = int(
        segments.vertex_offsets[segments.part_offsets[road + 1]]
        - segments.vertex_offsets[segments.part_offsets[road]]
    )
    last = vertices - 1
    assert piece(segments, road)[3] == 2  # a cut at a vertex of the line
    spans = segments.lists["spans"].of(road).reshape(-1, 4).tolist()
    tunnels = [s for s in spans if s[0] == 2]
    assert [2, 0, last, last] in tunnels
    # no longer tunnel span reaches that vertex: the tunnel begins there, in the next tile
    assert not [s for s in tunnels if s[2] < last <= s[3]]


def test_bridge_beginning_on_the_border_inside_the_piece() -> None:
    segments = golden("tile_grid").layers["segments"]
    road = 2
    assert piece(segments, road)[2] == 2
    spans = segments.lists["spans"].of(road).reshape(-1, 4).tolist()
    assert [1, 0, 0, 0] in spans and [1, 0, 0, 2] in spans


def test_border_edge_found() -> None:
    city = golden("tile_point")
    x0, _, edge = square(city.header)
    east = x0 + edge
    assert border_edges(city.header, city.layers["water_areas"]) == [
        ((east, -28000), (east, -26000))
    ]
    handmade = golden("tile_handmade")
    assert border_edges(handmade.header, handmade.layers["water_areas"]) == [
        ((-20000, 30000), (-19000, 30000)),
        ((-20000, 31000), (-20000, 30000)),
    ]
    grid = golden("tile_grid")
    assert len(border_edges(grid.header, grid.layers["green_areas"])) == 4  # the whole tile


# ------------------------------------------------------------------------------ the dump


def test_piece_in_the_dump() -> None:
    text = (GOLDEN / "tile_grid.dump").read_text(encoding="utf-8")
    assert text == dump(golden("tile_grid"))
    lines = feature_lines(text, "segments", 1)
    expected = [
        "attr cut_end 0",
        "attr cut_start 1",
        "attr line_key 4099652992400148496",
        "attr piece_start_dm 5000",
    ]
    assert [line for line in lines if line.split()[1] in PIECE_NAMES] == expected


def test_uncut_line_in_a_tile_dumped() -> None:
    lines = feature_lines(dump(golden("tile_point")), "walls", 1)
    assert "attr line_key null" in lines and "attr piece_start_dm null" in lines


def test_water_dump() -> None:
    # a canal line of a file without the line piece columns
    lines = feature_lines(dump(golden("water")), "water_lines", 3)
    assert lines[0].endswith("kind 3")
    assert not [line for line in lines if line.startswith("attr")]


def test_water_line_in_a_tile_dumped() -> None:
    lines = feature_lines(dump(golden("tile_point")), "water_lines", 1)
    assert lines[0].endswith("kind 3")
    attrs = [line.split()[1] for line in lines if line.startswith("attr")]
    assert attrs == sorted(PIECE_NAMES)


def test_float_in_the_header() -> None:
    assert "header unit_m f64:3fb999999999999a" in dump(golden("tile_point")).splitlines()


def test_key_in_the_dump() -> None:
    lines = dump(golden("tile_point")).splitlines()
    assert "attr line_key 18351268143890333129" in lines
    assert not [line for line in lines if line.startswith("attr line_key f64:")]


# ---------------------------------------------------------------------------- the writer


def test_writer_takes_the_four_columns_together() -> None:
    header, layers = tile_point_city()
    walls = layers[-1]
    del walls.columns["cut_end"]
    with pytest.raises(CitymapError, match="go together"):
        city_bytes(header, layers)


def test_writer_puts_the_columns_in_every_line_layer_or_none() -> None:
    header, layers = tile_point_city()
    walls = layers[-1]
    for name in PIECE_NAMES:
        del walls.columns[name]
    walls.nulls = {}
    with pytest.raises(CitymapError, match="every line layer"):
        city_bytes(header, layers)


def test_writer_refuses_a_key_without_a_distance() -> None:
    header, layers = tile_point_city()
    walls = layers[-1]
    walls.nulls["piece_start_dm"] = np.array([True, True])
    with pytest.raises(CitymapError, match="null together"):
        city_bytes(header, layers)


def test_writer_refuses_nulls_elsewhere_and_a_key_through_floating_point() -> None:
    header, layers = tile_point_city()
    layers[-1].nulls["cut_start"] = np.array([False, False])
    with pytest.raises(CitymapError, match="cannot be null"):
        city_bytes(header, layers)
    header, layers = tile_point_city()
    layers[-1].columns["line_key"] = layers[-1].columns["line_key"].astype(np.float64)
    with pytest.raises(CitymapError, match="np.uint64"):
        city_bytes(header, layers)


def test_columns_of_other_layers_stay_null() -> None:
    # buildings in a tile file have no piece columns: null in their rows, as any layer column
    parquet = pq.ParquetFile(GOLDEN / "tile_point.city.parquet")
    buildings = parquet.read_row_group(0, columns=list(PIECE_NAMES))
    assert all(buildings.column(name).null_count == 2 for name in PIECE_NAMES)
    assert golden("tile_point").layers["buildings"].nulls == {}


@pytest.mark.parametrize("name", TILE_NAMES)
def test_random_damage_to_a_golden_tile_file_gives_a_value_or_the_format_error(name: str) -> None:
    data = (GOLDEN / f"{name}.city.parquet").read_bytes()
    for seed in range(10):
        rng = random.Random(100 + seed)
        for case in range(40):
            damaged = bytearray(data)
            for _ in range(rng.randint(1, 4)):
                damaged[rng.randrange(len(damaged))] = rng.randrange(256)
            if rng.random() < 0.3:
                damaged = damaged[: rng.randrange(len(damaged))]
            try:
                read_city(bytes(damaged))
            except CityFileError:
                pass
            except Exception as error:  # noqa: BLE001 - the test names the case
                pytest.fail(f"{name}, seed {seed}, case {case}: {type(error).__name__}: {error}")


@pytest.mark.parametrize("seed", range(10))
def test_random_pieces_read_back_exactly(seed: int) -> None:
    rng = random.Random(seed)
    header, _ = tile_grid_city()
    layers = []
    for code in rng.sample([2, 4, 7], rng.randint(1, 3)):
        count = rng.randint(1, 12)
        features = [
            (0, rng.randint(0, 3), [(0, [(rng.randint(6000, 8000), -7000) for _ in range(2)])])
            for _ in range(count)
        ]
        pieces: list[tuple[int | None, int | None, int, int]] = []
        for _ in range(count):
            if rng.random() < 0.3:
                pieces.append((None, None, 0, 0))
            else:
                key = rng.choice(
                    [0, 1, 2**53 + 1, 2**63 - 1, 2**63, 2**64 - 1, rng.getrandbits(64)]
                )
                distance = rng.choice([0, 2**32 - 1, rng.getrandbits(32)])
                pieces.append((key, distance, rng.randint(0, 2), rng.randint(0, 2)))
        arrays = with_pieces(layer(code, features), pieces)
        if code == 7:
            arrays.columns["height_dm"] = np.zeros(count, dtype=np.uint16)
            arrays.columns["height_source"] = np.zeros(count, dtype=np.uint8)
        if code == 2:
            arrays.columns["class"] = np.zeros(count, dtype=np.uint8)
        layers.append(arrays)
    city = read_city(city_bytes(header, layers))
    for arrays in layers:
        read = next(lay for lay in city.layers.values() if lay.code == arrays.code)
        for feature in range(arrays.feature_count):
            assert piece(read, feature) == piece(arrays, feature), f"seed {seed}"


# ------------------------------------------------------------------- the golden tile files


def test_everything_a_tile_can_hold() -> None:
    cities = [golden(name) for name in TILE_NAMES]
    found: dict[str, bool] = {}
    for city in cities:
        x0, y0, edge = square(city.header)
        for name in ("segments", "water_lines", "walls"):
            arrays = city.layers.get(name)
            if arrays is None:
                continue
            for feature in range(arrays.feature_count):
                key, _, start, end = piece(arrays, feature)
                found[f"{name} cut"] = found.get(f"{name} cut", False) or key is not None
                found[f"{name} uncut"] = found.get(f"{name} uncut", False) or key is None
                found["code 1"] = found.get("code 1", False) or 1 in (start, end)
                found["code 2"] = found.get("code 2", False) or 2 in (start, end)
                found["key above 2^63"] = found.get("key above 2^63", False) or (key or 0) >= 2**63
            if "spans" in arrays.lists:
                spans = arrays.lists["spans"].values.reshape(-1, 4)
                one = bool(np.any(spans[:, 2] == spans[:, 3]))
                found["span of one vertex"] = found.get("span of one vertex", False) or one
        for name in ("water_areas", "green_areas", "land_use"):
            if name in city.layers and border_edges(city.header, city.layers[name]):
                found["polygon edge on the border"] = True
        if "buildings" in city.layers:
            buildings = city.layers["buildings"]
            for feature in range(buildings.feature_count):
                first = int(buildings.vertex_offsets[buildings.part_offsets[feature]])
                last = int(buildings.vertex_offsets[buildings.part_offsets[feature + 1]])
                xs, ys = buildings.x[first:last], buildings.y[first:last]
                past = (
                    xs.min() < x0 or xs.max() > x0 + edge or ys.min() < y0 or ys.max() > y0 + edge
                )
                found["building past its tile"] = found.get(
                    "building past its tile", False
                ) or bool(past)
    expected = [
        *(
            f"{name} {state}"
            for name in ("segments", "water_lines", "walls")
            for state in ("cut", "uncut")
        ),
        "code 1",
        "code 2",
        "key above 2^63",
        "span of one vertex",
        "polygon edge on the border",
        "building past its tile",
    ]
    assert {name: found.get(name, False) for name in expected} == dict.fromkeys(expected, True)
