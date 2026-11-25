"""Joined files in the city file format: the `tile_grid` header object and its checks in the
writer and the reader, border edges on the set's border, line pieces kept for lines cut at
the set's border, and the golden joined file with its damaged variants."""

from __future__ import annotations

import json
import random
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from citybake_cli.main import main
from citymap import CityFile, CityFileError, CitymapError, LayerArrays, city_bytes, dump, read_city
from citymap.schema import HEADER_KEY, WHOLE_MAP_BLOCK, tile_grid_error
from golden_cities import (
    DAMAGED,
    GOLDEN,
    JOINED_VARIANTS,
    base_header,
    joined_city,
    joined_variant_bytes,
)

POLYGON_LAYERS = ("water_areas", "green_areas", "land_use")
LINE_LAYERS = ("segments", "water_lines", "walls")

# each damaged variant and the format error both readers give for it
VARIANT_ERRORS = {
    "both-objects": "the header holds both tile and tile_grid",
    "extent-off-tiles": "extent_m does not lie on tile borders",
    "blocks-across-tiles": "block_m is not a whole number of tile edges",
}


def joined() -> CityFile:
    return read_city(GOLDEN / "joined.city.parquet")


def edge_units(header: dict[str, Any]) -> int:
    """The tile edge in units, from the header alone."""
    return int(header["tile_grid"]["size_m"] * (1.0 / header["unit_m"]))


def extent_units(header: dict[str, Any]) -> list[int]:
    """The extent in units: whole tiles, so whole multiples of the edge in units."""
    n = edge_units(header)
    return [round(value / header["tile_grid"]["size_m"]) * n for value in header["extent_m"]]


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


def vertices(arrays: LayerArrays, feature: int) -> list[tuple[int, int]]:
    first = int(arrays.vertex_offsets[arrays.part_offsets[feature]])
    last = int(arrays.vertex_offsets[arrays.part_offsets[feature + 1]])
    return list(zip(arrays.x[first:last].tolist(), arrays.y[first:last].tolist(), strict=True))


def grid_line_edges(
    header: dict[str, Any], arrays: LayerArrays
) -> list[tuple[tuple[int, int], tuple[int, int]]]:
    """Every edge of a polygon layer whose two ends lie on the same tile grid line (x or y a
    whole multiple of the tile edge in units): the set's border, by the reader's rule."""
    n = edge_units(header)
    found = []
    for part in range(arrays.part_count):
        first, last = int(arrays.vertex_offsets[part]), int(arrays.vertex_offsets[part + 1])
        ring = list(zip(arrays.x[first:last].tolist(), arrays.y[first:last].tolist(), strict=True))
        for a, b in zip(ring, ring[1:] + ring[:1], strict=True):
            if (a[0] == b[0] and a[0] % n == 0) or (a[1] == b[1] and a[1] % n == 0):
                found.append((a, b))
    return found


def header_of(data: bytes) -> dict[str, Any]:
    """The header of a file, read without the city reader."""
    parquet = pq.ParquetFile(pa.BufferReader(data))
    return json.loads(parquet.metadata.metadata[HEADER_KEY])


# ------------------------------------------------------------------------ the joined header


def test_joined_header_read() -> None:
    header = joined().header
    assert header["tile_grid"] == {"mode": "point", "size_m": 1000}
    assert "tile" not in header
    assert header["extent_m"] == [-5000, -5000, 5000, 5000]
    assert header["unit_m"] == 0.1 and edge_units(header) == 10000


def test_blocks_of_the_joined_file() -> None:
    # blocks of 2 000 m, two tile edges, counted from the system's origin and lined up with
    # the tiles; every feature in the block of its box centre, or in the whole-map block
    header = joined().header
    assert header["block_m"] == 2 * header["tile_grid"]["size_m"]
    assert header["block_min"] == [-3, -3] and header["blocks_x"] == 6
    b = int(header["block_m"] * (1.0 / header["unit_m"]))
    west, south, east, _ = extent_units(header)
    assert header["block_min"] == [west // b, south // b]
    assert header["blocks_x"] == east // b - west // b + 1
    city = joined()
    for name, arrays in city.layers.items():
        for feature in range(arrays.feature_count):
            xs, ys = zip(*vertices(arrays, feature), strict=True)  # every part of the feature
            cx, cy = (min(xs) + max(xs)) // 2, (min(ys) + max(ys)) // 2
            whole = max(xs) - min(xs) > b or max(ys) - min(ys) > b
            c, r = cx // b - header["block_min"][0], cy // b - header["block_min"][1]
            expected = WHOLE_MAP_BLOCK if whole else r * header["blocks_x"] + c
            assert int(arrays.block[feature]) == expected, (name, feature)


def test_tile_grid_error_names_each_damage() -> None:
    header = joined().header
    assert tile_grid_error(header) is None
    assert tile_grid_error(base_header()) is None  # no tile_grid object: not a joined file

    def changed(**grid: Any) -> dict[str, Any]:
        return {**header, "tile_grid": {**header["tile_grid"], **grid}}

    tile = {"mode": "point", "size_m": 1000.0, "i": 0, "j": 0, "corner": [0, 0]}
    assert tile_grid_error({**header, "tile": tile}) == "the header holds both tile and tile_grid"
    assert tile_grid_error({**header, "tile_grid": None}) == "tile_grid is not an object"
    assert tile_grid_error(changed(mode="tile")) == "tile_grid.mode is neither point nor grid"
    assert tile_grid_error(changed(mode="grid")) == "a grid tile_grid has no integer strip"
    strip = "a grid tile_grid has no integer strip"
    assert tile_grid_error(changed(mode="grid", strip=139.5)) == strip
    assert tile_grid_error(changed(mode="grid", strip=139)) is None
    assert tile_grid_error(changed(size_m=0)) == "tile_grid.size_m is not a number above 0"
    edge = "the tile edge is not a whole number of units"
    assert tile_grid_error(changed(size_m=1000.05)) == edge
    extent = "extent_m does not lie on tile borders"
    assert tile_grid_error({**header, "extent_m": [-5000, -5000, 5500, 5000]}) == extent
    assert tile_grid_error({**header, "extent_m": [-5000, -5000, 5000]}) == extent
    assert tile_grid_error({**header, "extent_m": [-3000, -1000, 7000, 2000]}) is None
    blocks = "block_m is not a whole number of tile edges"
    assert tile_grid_error({**header, "block_m": 1500.0}) == blocks
    assert tile_grid_error({**header, "block_m": 500.0}) == blocks
    assert tile_grid_error({**header, "block_m": 0.0}) == blocks
    assert tile_grid_error({**header, "block_m": "2000"}) == blocks
    assert tile_grid_error({**header, "block_m": 1000.0}) is None
    assert tile_grid_error({**header, "block_m": 3000}) is None


def test_grid_mode_joined_header() -> None:
    # a strip's tiles of 500 m at a unit of 0.25 m, blocks of four tiles
    header = {
        **base_header(),
        "unit_m": 0.25,
        "block_m": 2000.0,
        "extent_m": [1500.0, -2000.0, 3000.0, -1500.0],
        "tile_grid": {"mode": "grid", "strip": 139, "size_m": 500.0},
    }
    assert tile_grid_error(header) is None
    assert tile_grid_error({**header, "extent_m": [1500.0, -2000.0, 3100.0, -1500.0]}) == (
        "extent_m does not lie on tile borders"
    )


def test_both_objects() -> None:
    data = (DAMAGED / "joined-both-objects.city.parquet").read_bytes()
    header = header_of(data)
    assert "tile" in header and "tile_grid" in header
    with pytest.raises(CityFileError, match="the header holds both tile and tile_grid"):
        read_city(data)


def test_blocks_across_tiles() -> None:
    # a joined file whose tile edge is 1 500 m and whose block edge is 2 000 m
    data = (DAMAGED / "joined-blocks-across-tiles.city.parquet").read_bytes()
    header = header_of(data)
    assert (header["tile_grid"]["size_m"], header["block_m"]) == (1500, 2000)
    assert tile_grid_error({**header, "block_m": 3000.0}) is None  # its extent is whole tiles
    with pytest.raises(CityFileError, match="block_m is not a whole number of tile edges"):
        read_city(data)


def test_extent_off_the_tile_borders() -> None:
    data = (DAMAGED / "joined-extent-off-tiles.city.parquet").read_bytes()
    assert header_of(data)["extent_m"] == [-5000, -5000, 5500, 5000]
    with pytest.raises(CityFileError, match="extent_m does not lie on tile borders"):
        read_city(data)


@pytest.mark.parametrize("variant", list(JOINED_VARIANTS))
def test_joined_variants_rejected(variant: str) -> None:
    data = (DAMAGED / f"joined-{variant}.city.parquet").read_bytes()
    with pytest.raises(CityFileError) as caught:
        read_city(data)
    assert str(caught.value) == VARIANT_ERRORS[variant]


@pytest.mark.parametrize("variant", list(JOINED_VARIANTS))
def test_stored_joined_variants_are_derived_from_the_golden_file(variant: str) -> None:
    stored = (DAMAGED / f"joined-{variant}.city.parquet").read_bytes()
    assert stored == joined_variant_bytes(variant)


@pytest.mark.parametrize("variant", list(JOINED_VARIANTS))
def test_writer_refuses_a_joined_header_the_readers_refuse(variant: str) -> None:
    header, layers = joined_city()
    JOINED_VARIANTS[variant](header)
    with pytest.raises(CitymapError) as caught:
        city_bytes(header, layers)
    assert str(caught.value) == VARIANT_ERRORS[variant]


# ----------------------------------------------------------- border edges and line pieces


def test_forest_at_the_sets_border() -> None:
    city = joined()
    header = city.header
    assert edge_units(header) == 10000
    forest = city.layers["green_areas"]
    assert int(forest.kind[0]) == 3  # forest
    assert grid_line_edges(header, forest) == [((50000, 11000), (50000, 25000))]
    # the lake on the south-west corner: its edges along the south and the west border
    assert grid_line_edges(header, city.layers["water_areas"]) == [
        ((-50000, -50000), (-25000, -50000)),
        ((-50000, -36000), (-50000, -50000)),
    ]
    # in this file every edge on a tile grid line lies on the set's outer border
    west, south, east, north = extent_units(header)
    for name in POLYGON_LAYERS:
        if name in city.layers:
            for a, b in grid_line_edges(header, city.layers[name]):
                assert a[0] == b[0] in (west, east) or a[1] == b[1] in (south, north)


def test_line_cut_at_the_sets_border() -> None:
    city = joined()
    segments = city.layers["segments"]
    road = 2
    key, distance, start, end = piece(segments, road)
    assert (key, distance, start) == (16045690984503098046, 0, 0)
    assert end in (1, 2)
    east = extent_units(city.header)[2]
    assert vertices(segments, road)[-1][0] == east
    # a rail line entering at the south border keeps its key and the distance of its first
    # vertex, 2.5 km from its start
    assert piece(segments, 0) == (9223372036854775809, 25000, 1, 0)
    assert vertices(segments, 0)[0][1] == extent_units(city.header)[1]


def test_line_joined_at_every_cut() -> None:
    city = joined()
    n = edge_units(city.header)
    for name, feature in (("segments", 1), ("water_lines", 0)):
        arrays = city.layers[name]
        assert piece(arrays, feature) == (None, None, 0, 0), name
        assert arrays.columns["line_key"][feature] == 0  # 0 under the null
        # it crossed two inner tile borders of the set
        xs, ys = zip(*vertices(arrays, feature), strict=True)
        lines = [x for x in range(min(xs) // n * n + n, max(xs), n)]
        lines += [y for y in range(min(ys) // n * n + n, max(ys), n)]
        assert len(lines) == 2, name
    # the joined road keeps its bridge and heights
    segments = city.layers["segments"]
    assert segments.lists["spans"].of(1).tolist() == [1, 0, 1, 2]
    assert segments.lists["zs"].of(1).tolist() == [0, 60, 60]


def test_line_leaving_the_set_and_coming_back() -> None:
    lines = joined().layers["water_lines"]
    assert piece(lines, 1) == (11400714819323198485, 0, 0, 1)
    assert piece(lines, 2) == (11400714819323198485, 11810, 1, 0)
    assert vertices(lines, 1)[-1][1] == 50000 and vertices(lines, 2)[0][1] == 50000


def test_line_layers_hold_the_piece_columns() -> None:
    city = joined()
    for name in LINE_LAYERS:
        if name in city.layers:
            columns = city.layers[name].columns
            assert {"line_key", "piece_start_dm", "cut_start", "cut_end"} <= set(columns), name
            assert city.layers[name].columns["line_key"].dtype == np.uint64


# --------------------------------------------------------------------- the golden joined file


def test_everything_a_joined_file_holds() -> None:
    city = joined()
    header = city.header
    n = edge_units(header)
    west, south, east, north = extent_units(header)
    found: dict[str, bool] = {
        "tile_grid": "tile_grid" in header and "tile" not in header,
        "negative block_min": all(v < 0 for v in header["block_min"]),
        "blocks of two tiles": header["block_m"] == 2 * header["tile_grid"]["size_m"],
    }
    for name in LINE_LAYERS:
        arrays = city.layers.get(name)
        if arrays is None:
            continue
        for feature in range(arrays.feature_count):
            key, _, start, end = piece(arrays, feature)
            points = vertices(arrays, feature)
            on_border = [
                p[0] in (west, east) or p[1] in (south, north) for p in (points[0], points[-1])
            ]
            cut_at_border = (start != 0 and on_border[0]) or (end != 0 and on_border[1])
            found["line cut at the set's border"] = found.get(
                "line cut at the set's border", False
            ) or (key is not None and cut_at_border)
            found["line joined at every cut"] = found.get("line joined at every cut", False) or (
                key is None and min(p[0] for p in points) // n != max(p[0] for p in points) // n
            )
    for name in POLYGON_LAYERS:
        if name in city.layers and grid_line_edges(header, city.layers[name]):
            found["polygon edge on the set's border"] = True
    found["whole-map block"] = any(
        bool(np.any(arrays.block == WHOLE_MAP_BLOCK)) for arrays in city.layers.values()
    )
    buildings = city.layers["buildings"]
    found["building across a tile border"] = any(
        min(p[0] for p in vertices(buildings, f)) // n
        != max(p[0] for p in vertices(buildings, f)) // n
        for f in range(buildings.feature_count)
    )
    expected = [
        "tile_grid",
        "negative block_min",
        "blocks of two tiles",
        "line cut at the set's border",
        "line joined at every cut",
        "polygon edge on the set's border",
        "whole-map block",
        "building across a tile border",
    ]
    assert {name: found.get(name, False) for name in expected} == dict.fromkeys(expected, True)


def test_golden_joined_file_reads_as_written() -> None:
    expected = (GOLDEN / "joined.dump").read_bytes().decode("utf-8")
    assert dump(joined()) == expected


def test_citybake_dump_of_the_joined_file(capsysbinary: pytest.CaptureFixture[bytes]) -> None:
    assert main(["dump", str(GOLDEN / "joined.city.parquet")]) == 0
    assert capsysbinary.readouterr().out == (GOLDEN / "joined.dump").read_bytes()


def test_random_damage_to_the_golden_joined_file_gives_a_value_or_the_format_error() -> None:
    data = (GOLDEN / "joined.city.parquet").read_bytes()
    for seed in range(10):
        rng = random.Random(200 + seed)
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
                pytest.fail(f"seed {seed}, case {case}: {type(error).__name__}: {error}")
