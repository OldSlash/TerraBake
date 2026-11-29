"""The join through disk: the reader of chosen layers and columns, the city file written by
row groups into a file, and the terrain file block by block."""

from __future__ import annotations

import dataclasses
import hashlib
import json
import shutil
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import shapely

from citybake_cli.areas import area_from_mapping
from citybake_cli.bake import load_attribution
from citybake_cli.errors import CliError
from citybake_cli.join import join_area
from citybake_cli.terrain_join import join_terrain
from citybake_cli.tile_set import write_index
from citymap import (
    CityWriter,
    LayerSpec,
    TerrainWriter,
    city_bytes,
    read_city,
    read_terrain,
    terrain_bytes,
    verify_file,
)
from golden_cities import GOLDEN, full_city, segments_city
from join_reference import reference_join, reference_join_terrain
from terrain_fixture import TileServer
from test_terrain_bake import WIDE, serve_japan
from test_terrain_bake import _table as terrain_table  # pyright: ignore[reportPrivateUsage]
from test_terrain_bake import bake as terrain_bake
from test_terrain_bake import fetch as terrain_fetch
from test_terrain_bake import settings as terrain_settings
from test_terrain_fetch import box_of
from tile_bake_fixture import TOKYO, Place, bake_into, fetched, rich_rows, source

CITY_GOLDEN = sorted(p.name for p in GOLDEN.glob("*.city.parquet"))


@pytest.mark.parametrize("name", CITY_GOLDEN)
def test_chosen_layers_and_columns_read_as_in_a_whole_read(name: str) -> None:
    whole = read_city(GOLDEN / name)
    for layer_name, layer in whole.layers.items():
        part = read_city(GOLDEN / name, layers=[layer_name])
        assert list(part.layers) == [layer_name]
        assert part.row_groups == whole.row_groups and part.header == whole.header
        got = part.layers[layer_name]
        for field in ("block", "kind", "part_offsets", "vertex_offsets", "x", "y", "roles"):
            assert np.array_equal(getattr(got, field), getattr(layer, field)), field
        assert set(got.columns) == set(layer.columns) and set(got.lists) == set(layer.lists)
        for column in layer.columns:
            assert np.array_equal(got.columns[column], layer.columns[column])
        some = sorted(layer.columns)[:1]
        narrow = read_city(GOLDEN / name, layers=[layer_name], columns=some).layers[layer_name]
        assert set(narrow.columns) == set(some) and not narrow.lists
        for column in some:
            assert np.array_equal(narrow.columns[column], layer.columns[column])
            if column in layer.nulls:
                assert np.array_equal(narrow.nulls[column], layer.nulls[column])
        assert np.array_equal(narrow.x, layer.x)
    assert read_city(GOLDEN / name, layers=[]).layers == {}


@pytest.mark.parametrize("build", [full_city, segments_city])
def test_city_written_into_a_file_by_blocks(build, tmp_path: Path) -> None:  # noqa: ANN001
    """The writer over a file, a layer given block by block, gives `city_bytes`' bytes."""
    header, layers = build()
    expected = city_bytes(header, layers, zstd_level=19)
    path = tmp_path / "out.city.parquet"
    ordered = sorted(layers, key=lambda layer: layer.code)
    with path.open("wb") as stream:
        writer = CityWriter(stream, [LayerSpec.of(layer) for layer in ordered], 19)
        for layer in ordered:
            from citybake.tiles.join import take_layer

            block = np.asarray(layer.block)
            starts = np.flatnonzero(np.r_[True, block[1:] != block[:-1]])
            ends = np.r_[starts[1:], len(block)]
            for start, end in zip(starts.tolist(), ends.tolist(), strict=True):
                writer.write(take_layer(layer, np.arange(start, end)))
        full = writer.close(header)
    verify_file(path, full["row_groups"])
    assert path.read_bytes() == expected


# ------------------------------------------------------------------- the city join


def water(identifier: str, geometry: object, subtype: str, dataset: str = "OpenStreetMap") -> dict:
    return {
        "id": identifier,
        "geometry": geometry,
        "subtype": subtype,
        "class": subtype,
        "sources": source(dataset, identifier),
    }


def river_and_lake(place: Place) -> dict[str, list[dict[str, object]]]:
    """A river cut into pieces in twenty tiles of one column, and a lake from four tiles."""
    return {
        "water": [
            water("w-river", place.line((200, -9900), (230, -3000), (200, 9900)), "river"),
            water("w-lake", place.rect(-300, -300, 300, 300), "lake"),
        ]
    }


def two_legs(place: Place) -> dict[str, list[dict[str, object]]]:
    """A lake shaped as a U whose bottom lies south of the set: in the set's tile its two
    legs are one row of two parts, and each leg meets another lake north of the border
    y = 0, so that its group merges into two polygons."""
    corners = [(100, -1400), (800, -1400), (800, 0), (600, 0), (600, -1200), (300, -1200)]
    u_shape = shapely.Polygon([place.at(x, y) for x, y in [*corners, (300, 0), (100, 0)]])
    return {
        "water": [
            water("w-legs", u_shape, "lake"),
            water("w-west", place.rect(50, 0, 350, 300), "lake", "Esri Community Maps"),
            water("w-east", place.rect(550, 0, 850, 300), "lake"),
        ]
    }


WATER = ["water_areas", "water_lines"]


def baked_set(root: Path, key: str, size: tuple[float, float], rows: dict) -> Path:  # noqa: ANN001
    the_area = area_from_mapping(key, {"name": key, "anchor": list(TOKYO), "size_m": list(size)})
    data = fetched(root, [the_area], rows)
    bake_into(data, key, the_area, data / "baked", write_ids=True, layers=WATER)
    return data / "baked"


@pytest.mark.parametrize("write_ids", [True, False])
def test_a_river_through_many_tiles(tmp_path: Path, write_ids: bool) -> None:
    """Scenario: A river through many tiles."""
    baked = baked_set(tmp_path, "river", (1000.0, 20000.0), river_and_lake(Place()))
    expected, expected_ids = reference_join(baked, "river", write_ids=write_ids)
    table, attribution = load_attribution()
    path, report = join_area(
        baked, "river", "point", table, attribution, write_ids=write_ids, log=lambda _: None
    )
    assert path.read_bytes() == expected
    ids_path = baked / "river.ids.tsv"
    assert (ids_path.read_text(encoding="utf-8") if write_ids else None) == expected_ids
    assert not ids_path.exists() or write_ids
    lines = report["layers"]["water_lines"]
    assert lines["cut_pieces_in_tiles"] == 20 and lines["written"] == 1
    assert report["layers"]["water_areas"]["pieces_on_shared_borders"] == 4
    most = report["memory"]["most_pieces_waiting"]
    assert 0 < most <= 20 + 4
    assert not any(p.name.endswith(".join-partial") for p in baked.iterdir())


def test_a_polygon_cut_into_two_parts_in_one_tile(tmp_path: Path) -> None:
    """A U-shaped lake whose legs alone lie in a tile: the tile cut gives each leg a row of
    its own (a piece of two parts does not come out of a bake), each leg's group merges, and
    the joined file equals the in-memory join."""
    baked = baked_set(tmp_path, "legs", (2000.0, 2000.0), two_legs(Place()))
    tile = read_city(baked / "legs" / "tiles" / "0_-1.city.parquet").layers["water_areas"]
    assert tile.feature_count == 2 and tile.part_count == 2
    expected, expected_ids = reference_join(baked, "legs", write_ids=True)
    table, attribution = load_attribution()
    path, report = join_area(
        baked, "legs", "point", table, attribution, write_ids=True, log=lambda _: None
    )
    assert path.read_bytes() == expected
    assert (baked / "legs.ids.tsv").read_text(encoding="utf-8") == expected_ids
    areas = report["layers"]["water_areas"]
    assert areas["groups_merged"] == 2 and areas["polygons_from_merges"] == 2


def test_ties_follow_the_join_position(tmp_path: Path) -> None:
    """Two polygons of one merged group equal in every key of the format's order and in
    their first input row come in the order the group's merge gave them."""
    from citybake.blocks import BlockGrid
    from citybake.pipeline import TileSource
    from citybake_cli.join import _Pieces, _Spill  # pyright: ignore[reportPrivateUsage]
    from citymap import LayerArrays

    square = np.array([0, 10, 10, 0]), np.array([0, 0, 10, 10])
    layer = LayerArrays(
        code=3,
        block=np.zeros(2, dtype=np.int64),
        kind=np.array([7, 8], dtype=np.int64),
        part_offsets=np.array([0, 1, 2]),
        vertex_offsets=np.array([0, 4, 8]),
        x=np.concatenate([square[0], square[0]]),
        y=np.concatenate([square[1], square[1]]),
        roles=np.zeros(2, dtype=np.uint8),
    )
    for positions, kinds in (([0, 1], [7, 8]), ([1, 0], [8, 7])):
        folder = tmp_path / str(positions)
        folder.mkdir()
        spill = _Spill(folder, BlockGrid.over((0, 0, 100, 100), 1000), with_ids=False)
        source = TileSource(3, 0, "OpenStreetMap", ("OpenStreetMap",))
        pieces = _Pieces(layer, np.array([5]), [source], None)
        spill.add(3, pieces, [[0], [0]], np.array(positions))
        ((_, out, _),) = list(spill.block_features(3))
        assert out.kind.tolist() == kinds


def test_the_set_s_join_equals_the_in_memory_join(tmp_path: Path) -> None:
    """A set of every layer (the synthetic Tokyo rows) joins as in memory."""
    the_area = area_from_mapping(
        "tokyo", {"name": "Tokyo", "anchor": list(TOKYO), "size_m": [4000, 4000]}
    )
    data = fetched(tmp_path, [the_area], rich_rows(Place()))
    bake_into(data, "tokyo", the_area, data / "baked", write_ids=True)
    for write_ids in (True, False):
        expected, expected_ids = reference_join(data / "baked", "tokyo", write_ids=write_ids)
        table, attribution = load_attribution()
        path, _ = join_area(
            data / "baked",
            "tokyo",
            "point",
            table,
            attribution,
            write_ids=write_ids,
            log=lambda _: None,
        )
        assert path.read_bytes() == expected
        if write_ids:
            assert (data / "baked" / "tokyo.ids.tsv").read_text(encoding="utf-8") == expected_ids


# ------------------------------------------------------------------- the terrain join


@pytest.fixture
def tile_server() -> Iterator[TileServer]:
    served = TileServer()
    yield served
    served.close()


def _terrain_set(server: TileServer, tmp_path: Path) -> Path:
    serve_japan(server, box_of(WIDE), dem1a_east_of=139.7470)
    terrain_fetch(server, tmp_path, WIDE)
    return terrain_bake(server, tmp_path, WIDE)


def _rewrite_tile(folder: Path, i: int, j: int, change: Any) -> None:  # noqa: ANN401
    """Write a terrain tile again with `change` applied to its heights, and its new SHA-256
    into the index."""
    path = folder / "tiles" / f"{i}_{j}.terrain.parquet"
    tile = read_terrain(path)
    heights = np.array(tile.heights, dtype=np.int64)
    change(heights)
    path.write_bytes(terrain_bytes(dict(tile.header), heights, tile.sources, zstd_level=19))
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    for entry in index["terrain"]["tiles"]:
        if (entry["i"], entry["j"]) == (i, j):
            entry["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    write_index(folder, index)


def _drop_tile(folder: Path, i: int, j: int) -> None:
    (folder / "tiles" / f"{i}_{j}.terrain.parquet").unlink()
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    part = index["terrain"]
    part["tiles"] = [e for e in part["tiles"] if (e["i"], e["j"]) != (i, j)]
    write_index(folder, index)


def _both_joins(baked: Path, terrain: Any, tmp_path: Path) -> tuple[Path, Path]:  # noqa: ANN401
    """The area joined by this code and, on a copy of the set, by the join in memory."""
    copy = tmp_path / "copy"
    shutil.copytree(baked, copy)
    table, read = terrain_table()
    new = join_terrain(baked, WIDE.key, "point", terrain, table, read, log=lambda _: None)
    old = reference_join_terrain(copy, WIDE.key, "point", terrain, table, read, log=lambda _: None)
    return new, old


@pytest.mark.parametrize("block_m", [100.0, 300.0, 2000.0])
def test_terrain_with_a_missing_tile_joins_as_before(
    tile_server: TileServer, tmp_path: Path, block_m: float
) -> None:
    """A set with a tile missing in the middle joins to the bytes, notice and report of the
    join in memory, with blocks of one tile, of three and of the whole set."""
    folder = _terrain_set(tile_server, tmp_path)
    _drop_tile(folder, 0, 0)
    terrain = dataclasses.replace(terrain_settings(tile_server), block_m=block_m)
    new, old = _both_joins(tmp_path / "baked", terrain, tmp_path)
    assert new.read_bytes() == old.read_bytes()
    notice = f"{WIDE.key}.terrain.NOTICE.txt"
    assert (new.parent / notice).read_bytes() == (old.parent / notice).read_bytes()
    reports = [
        json.loads((p.parent / f"{WIDE.key}.terrain.report.json").read_text("utf-8"))
        for p in (new, old)
    ]
    for report in reports:
        report.pop("total_seconds")
    assert reports[0] == reports[1]
    assert reports[0]["points"]["in_no_tile"] > 0


def test_terrain_neighbours_still_checked(tile_server: TileServer, tmp_path: Path) -> None:
    """Scenario: Neighbours still checked."""
    folder = _terrain_set(tile_server, tmp_path)

    def raise_one(heights: np.ndarray) -> None:
        heights[3, 0] += 1  # on the border shared with tile (0, 0)

    _rewrite_tile(folder, 1, 0, raise_one)
    terrain = dataclasses.replace(terrain_settings(tile_server), block_m=100.0)
    table, read = terrain_table()
    message = r"terrain tile \(1, 0\) disagrees with a neighbour at point I = 20, J = 3"
    with pytest.raises(CliError, match=message):
        join_terrain(
            tmp_path / "baked", WIDE.key, "point", terrain, table, read, log=lambda _: None
        )
    assert not list((tmp_path / "baked").glob(f"{WIDE.key}.terrain*"))
    with pytest.raises(CliError, match=message):
        reference_join_terrain(
            tmp_path / "baked", WIDE.key, "point", terrain, table, read, log=lambda _: None
        )


def test_terrain_written_block_by_block_as_in_one_piece(tmp_path: Path) -> None:
    from golden_terrains import full_grid

    header, heights, sources = full_grid()
    expected = terrain_bytes(header, heights, sources, zstd_level=19)
    path = tmp_path / "out.terrain.parquet"
    with path.open("wb") as stream:
        writer = TerrainWriter(stream, header, heights.shape[1], heights.shape[0], 19)
        for _, rows, cols in writer.blocks:
            writer.write_block(heights[rows, cols], sources[rows, cols])
        writer.close()
    assert path.read_bytes() == expected
