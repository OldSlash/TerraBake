"""The city file format: writer, reader, dump, golden files and damaged input."""

from __future__ import annotations

import io
import json
import random
import struct
import sys
import zlib
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from citybake_cli.main import main
from citymap import (
    CityFileError,
    CitymapError,
    LayerArrays,
    ListValues,
    city_bytes,
    dump,
    read_city,
)
from citymap.dump import dump_value
from citymap.schema import (
    HEADER_KEY,
    HEIGHT_SOURCES,
    INFRASTRUCTURE_CLASSES,
    INFRASTRUCTURE_TYPES,
    LAND_USE_KINDS,
    LAYER_COLUMNS,
    LAYER_NAMES,
    ROLE_NAMES,
    TERRAIN_POINT_KINDS,
    WALL_KINDS,
)
from golden_cities import (
    DAMAGED,
    GOLDEN,
    GRAPH_VARIANTS,
    buildings_bytes,
    full_bytes,
    full_city,
    graph_bytes,
    graph_variant_bytes,
    green_bytes,
    handmade_bytes,
    heights_wrong_bytes,
    infrastructure_bytes,
    joined_bytes,
    land_use_bytes,
    layer,
    road_points_bytes,
    segments_bytes,
    segments_city,
    spans_outside_bytes,
    terrain_bytes,
    tile_graph_bytes,
    tile_grid_bytes,
    tile_handmade_bytes,
    tile_point_bytes,
    two_elevations_bytes,
    walls_bytes,
    water_bytes,
)

GOLDEN_NAMES = [
    "handmade",
    "full",
    "buildings",
    "segments",
    "water",
    "green",
    "walls",
    "land_use",
    "road_points",
    "terrain",
    "infrastructure",
    "tile_point",
    "tile_grid",
    "tile_handmade",
    "joined",
    "graph",
    "tile_graph",
]


def same_layer(a: LayerArrays, b: LayerArrays) -> bool:
    return (
        a.code == b.code
        and np.array_equal(a.block, b.block)
        and np.array_equal(a.kind, b.kind)
        and np.array_equal(a.part_offsets, b.part_offsets)
        and np.array_equal(a.vertex_offsets, b.vertex_offsets)
        and np.array_equal(a.x, b.x)
        and np.array_equal(a.y, b.y)
        and np.array_equal(a.roles, b.roles)
    )


# ------------------------------------------------------------------------ writer, reader


def test_hand_built_city_reads_back_with_every_header_fact() -> None:
    header, layers = full_city()
    city = read_city(city_bytes(header, layers))
    for key in (
        "unit_m",
        "block_m",
        "system",
        "extent_m",
        "box",
        "block_min",
        "blocks_x",
        "release",
        "license",
        "attribution",
        "tool",
        "settings",
        "format",
        "format_version",
    ):
        assert key in city.header
    assert city.header["license"] == "ODbL-1.0"
    assert list(city.layers) == ["buildings", "segments", "layer99"]
    for written in layers:
        name = {1: "buildings", 2: "segments", 99: "layer99"}[written.code]
        assert same_layer(city.layers[name], written)


def test_offsets_of_a_block() -> None:
    header, layers = full_city()
    city = read_city(city_bytes(header, layers))
    buildings = city.layers["buildings"]
    assert buildings.feature_count == 4
    assert len(buildings.part_offsets) == 5 and buildings.part_offsets[-1] == 6


def test_writer_refuses_a_block_split_in_two() -> None:
    header, _ = full_city()
    split = layer(
        1,
        [
            (0, 1, [(0, [(0, 0), (1, 0), (0, 1)])]),
            (1, 1, [(0, [(5, 0), (6, 0), (5, 1)])]),
            (0, 1, [(0, [(9, 0), (10, 0), (9, 1)])]),
        ],
    )
    with pytest.raises(CitymapError, match="one block"):
        city_bytes(header, [split])


# ----------------------------------------------------------------------- dump and golden


def test_dump_values() -> None:
    assert dump_value(0.1) == "f64:3fb999999999999a"
    assert dump_value(2000.0) == "2000"
    assert dump_value(-0.0) == "0"
    assert dump_value(2**53) == "f64:4340000000000000"
    assert dump_value(True) == "true" and dump_value(None) == "null"
    assert dump_value('a"\\\n\x01é') == '"a\\"\\\\\\n\\u0001é"'


@pytest.mark.parametrize("name", GOLDEN_NAMES)
def test_golden_file_dumps_as_written_by_hand(name: str) -> None:
    expected = (GOLDEN / f"{name}.dump").read_bytes().decode("utf-8")
    assert dump(read_city(GOLDEN / f"{name}.city.parquet")) == expected


def test_handmade_golden_file_is_assembled_from_the_spec() -> None:
    assert handmade_bytes() == (GOLDEN / "handmade.city.parquet").read_bytes()
    assert tile_handmade_bytes() == (GOLDEN / "tile_handmade.city.parquet").read_bytes()


def test_writer_bytes_for_the_golden_cities_do_not_change() -> None:
    # A change in these bytes is a change of the format: it goes through the spec.
    assert full_bytes() == (GOLDEN / "full.city.parquet").read_bytes()
    assert buildings_bytes() == (GOLDEN / "buildings.city.parquet").read_bytes()
    assert segments_bytes() == (GOLDEN / "segments.city.parquet").read_bytes()
    assert water_bytes() == (GOLDEN / "water.city.parquet").read_bytes()
    assert green_bytes() == (GOLDEN / "green.city.parquet").read_bytes()
    assert walls_bytes() == (GOLDEN / "walls.city.parquet").read_bytes()
    assert land_use_bytes() == (GOLDEN / "land_use.city.parquet").read_bytes()
    assert road_points_bytes() == (GOLDEN / "road_points.city.parquet").read_bytes()
    assert terrain_bytes() == (GOLDEN / "terrain.city.parquet").read_bytes()
    assert infrastructure_bytes() == (GOLDEN / "infrastructure.city.parquet").read_bytes()
    assert tile_point_bytes() == (GOLDEN / "tile_point.city.parquet").read_bytes()
    assert tile_grid_bytes() == (GOLDEN / "tile_grid.city.parquet").read_bytes()
    assert joined_bytes() == (GOLDEN / "joined.city.parquet").read_bytes()
    assert graph_bytes() == (GOLDEN / "graph.city.parquet").read_bytes()
    assert tile_graph_bytes() == (GOLDEN / "tile_graph.city.parquet").read_bytes()


def test_green_clearing_and_trees_read_back() -> None:
    city = read_city(GOLDEN / "green.city.parquet")
    green = city.layers["green_areas"]
    assert green.kind.tolist() == [3, 1, 2]
    assert green.roles[green.part_offsets[0] : green.part_offsets[1]].tolist() == [0, 1]
    trees = city.layers["trees"]
    assert trees.feature_count == 2
    assert np.diff(trees.part_offsets).tolist() == [1, 1]
    assert np.diff(trees.vertex_offsets).tolist() == [1, 1]
    assert trees.kind.tolist() == [0, 0]
    assert "tree_spacing" not in city.header
    assert "trees" not in read_city(GOLDEN / "water.city.parquet").layers


def test_tree_in_the_dump() -> None:
    lines = (GOLDEN / "green.dump").read_text(encoding="utf-8").splitlines()
    start = lines.index("layer trees 6 2")
    block = lines[start + 1 : start + 4]
    assert block == ["feature 0 block 0 kind 0", "part outer 1", "vertex 2600 100"]
    following = lines[start + 1 :]
    end = next((n for n, line in enumerate(following) if line.startswith("layer ")), None)
    assert not any(line.startswith("attr") for line in following[:end])
    assert not any(line.startswith("header tree_spacing") for line in lines)


def test_wall_kinds_heights_and_sources_read_back() -> None:
    city = read_city(GOLDEN / "walls.city.parquet")
    walls = city.layers["walls"]
    assert LAYER_NAMES[7] == "walls" and walls.code == 7
    assert [WALL_KINDS[k] for k in walls.kind.tolist()] == [
        "wall",
        "retaining_wall",
        "city_wall",
        "retaining_wall",
    ]
    # a retaining wall with its class default: kind 2, 1.0 m, source 3, two parts
    assert (walls.kind[1], walls.columns["height_dm"][1], walls.columns["height_source"][1]) == (
        2,
        10,
        3,
    )
    assert sorted(HEIGHT_SOURCES) == [0, 1, 2, 3, 4]
    assert walls.part_offsets[2] - walls.part_offsets[1] == 2


def test_wall_in_the_dump() -> None:
    text = dump(read_city(GOLDEN / "walls.city.parquet"))
    city_wall = text.split("feature 2 ")[1].split("feature 3 ")[0].splitlines()
    assert city_wall[0].endswith("kind 3")
    assert "attr height_dm 60" in city_wall and "attr height_source 3" in city_wall


def test_road_points_read_back_and_layer_absent() -> None:
    city = read_city(GOLDEN / "road_points.city.parquet")
    points = city.layers["road_points"]
    assert points.code == 9 and points.feature_count == 7
    assert points.kind.tolist() == [1, 1, 1, 1, 2, 3, 0]
    assert points.columns["marking"].tolist() == [3, 1, 4, 12, 0, 0, 0]
    assert "road_points" not in read_city(GOLDEN / "water.city.parquet").layers


def test_zebra_and_unknown_marking_in_the_dump() -> None:
    lines = dump(read_city(GOLDEN / "road_points.city.parquet")).splitlines()
    first = lines.index("layer road_points 9 7")
    assert lines[first + 1 : first + 3] == ["feature 0 block 0 kind 1", "attr marking 3"]
    assert "attr marking 12" in lines


def test_terrain_tables_match_the_spec() -> None:
    assert LAYER_NAMES[10] == "terrain_points"
    # the elevation in the segment layer's list column `zs`, and no other column
    segment_zs = next(c for c in LAYER_COLUMNS[2] if c.name == "zs")
    assert LAYER_COLUMNS[10] == (segment_zs,)
    assert TERRAIN_POINT_KINDS == {
        0: "other",
        1: "peak",
        2: "saddle",
        3: "volcano",
        4: "hill",
        5: "cliff",
        6: "cave_entrance",
        7: "rock",
    }
    assert {k: LAND_USE_KINDS[k] for k in (19, 20, 21, 22, 23)} == {
        19: "sand",
        20: "wetland",
        21: "rock",
        22: "scree",
        23: "glacier",
    }
    assert sorted(LAND_USE_KINDS) == list(range(24))
    assert WALL_KINDS == {0: "unknown", 1: "wall", 2: "retaining_wall", 3: "city_wall", 4: "cliff"}


def test_terrain_points_read_back_and_layer_absent() -> None:
    city = read_city(GOLDEN / "terrain.city.parquet")
    points = city.layers["terrain_points"]
    assert points.code == 10 and points.kind.tolist() == [1, 2]
    assert np.diff(points.part_offsets).tolist() == [1, 1]
    assert (int(points.x[0]), int(points.y[0])) == (1200, -300)
    assert points.lists["zs"].of(0).tolist() == [31900]  # 3 190 m
    assert points.lists["zs"].of(1).tolist() == []  # no elevation stated
    # both in the whole-map block, one row group, whatever block holds their vertex
    assert points.block.tolist() == [-1, -1]
    assert [(g.layer, g.block) for g in city.row_groups if g.layer == 10] == [(10, -1)]
    assert "terrain_points" not in read_city(GOLDEN / "walls.city.parquet").layers


def test_saddle_without_an_elevation_in_the_dump() -> None:
    lines = dump(read_city(GOLDEN / "terrain.city.parquet")).splitlines()
    first = lines.index("layer terrain_points 10 2")
    assert lines[first + 5 : first + 7] == ["feature 1 block -1 kind 2", "attr zs"]


def test_cliff_and_rock_kinds_read_back() -> None:
    city = read_city(GOLDEN / "terrain.city.parquet")
    walls = city.layers["walls"]
    assert walls.kind.tolist() == [4]
    assert walls.columns["height_dm"].tolist() == [0]
    assert walls.columns["height_source"].tolist() == [0]
    names = [LAND_USE_KINDS[k] for k in city.layers["land_use"].kind.tolist()]
    assert names == ["rock", "scree", "glacier"]


def test_terrain_point_with_two_elevations_is_refused() -> None:
    data = (DAMAGED / "terrain-two-elevations.city.parquet").read_bytes()
    assert data == two_elevations_bytes()
    with pytest.raises(CityFileError, match="more than one elevation") as error:
        read_city(data)
    assert "row group 4 (layer terrain_points, block -1)" in str(error.value)


def test_cemetery_read_back() -> None:
    city = read_city(GOLDEN / "land_use.city.parquet")
    land_use = city.layers["land_use"]
    assert LAYER_NAMES[8] == "land_use" and land_use.code == 8
    assert not land_use.columns and not land_use.lists
    cemetery = [LAND_USE_KINDS[k] for k in land_use.kind.tolist()].index("cemetery")
    assert land_use.kind[cemetery] == 7
    roles = land_use.roles[land_use.part_offsets[cemetery] : land_use.part_offsets[cemetery + 1]]
    assert roles.tolist() == [0, 1]
    assert land_use.kind.tolist() == [8, 9, 4, 7, 11, 0]


def test_land_use_in_the_dump() -> None:
    text = dump(read_city(GOLDEN / "land_use.city.parquet"))
    body = text.split("layer land_use 8 6\n")[1]
    parking = body.split("feature 4 ")[1].split("feature 5 ")[0].splitlines()
    assert parking[0].endswith("kind 11")
    assert not any(line.startswith("attr") for line in body.splitlines())


def test_water_island_and_line_kinds_read_back() -> None:
    city = read_city(GOLDEN / "water.city.parquet")
    areas = city.layers["water_areas"]
    assert areas.roles[areas.part_offsets[0] : areas.part_offsets[1]].tolist() == [0, 1]
    assert city.layers["water_lines"].kind.tolist() == [0, 1, 2, 3, 4, 5, 6]


def test_segment_read_back_with_spans() -> None:
    city = read_city(GOLDEN / "segments.city.parquet")
    segments = city.layers["segments"]
    rail = 4
    assert segments.kind[rail] == 2
    assert segments.columns["class"][rail] == 1
    assert segments.lists["spans"].of(rail).tolist() == [1, 0, 2, 5]
    # a negative order and a span kind no reader knows are kept as written
    assert segments.lists["spans"].of(1).tolist() == [2, 0, 0, 3, 3, -2, 0, 3, 6, 0, 0, 3]
    assert segments.lists["spans"].of(2).tolist()[4:] == [9, 7, 0, 1]
    assert segments.lists["spans"].of(3).tolist() == [5, 0, 0, 1]  # an indoor span


def test_segment_heights_and_one_way_read_back() -> None:
    segments = read_city(GOLDEN / "segments.city.parquet").layers["segments"]
    assert segments.lists["zs"].of(0).tolist() == [0, 33, 65, 65, 65, 0]
    assert segments.lists["zs"].of(1).tolist() == [-65, -80, -80, -65]
    assert segments.lists["zs"].of(2).tolist() == []  # every vertex on the ground
    assert segments.columns["oneway"].tolist() == [True, False, True, False, False]


def test_heights_of_the_wrong_length_are_refused() -> None:
    data = (DAMAGED / "heights-wrong.city.parquet").read_bytes()
    assert data == heights_wrong_bytes()  # feature 0 has six vertices and five heights
    with pytest.raises(CityFileError, match="heights are neither empty nor one per vertex"):
        read_city(data)


def spans_city(spans: list[list[int]]) -> bytes:
    header, layers = segments_city()
    layers[0].lists["spans"] = ListValues(
        offsets=np.concatenate([[0], np.cumsum([len(s) for s in spans])]).astype(np.int64),
        values=np.array([v for s in spans for v in s], dtype=np.int64),
    )
    return city_bytes(header, layers)


def test_spans_outside_their_feature_are_refused() -> None:
    good = [[], [], [], [], []]
    assert read_city(spans_city(good)).layers["segments"].lists["spans"].values.size == 0
    with pytest.raises(CityFileError, match="not whole"):
        read_city(spans_city([[1, 0, 1], [], [], [], []]))
    with pytest.raises(CityFileError, match="outside its feature"):
        read_city(spans_city([[1, 0, 2, 6], [], [], [], []]))  # feature 0 has six vertices
    with pytest.raises(CityFileError, match="outside its feature"):
        read_city(spans_city([[1, 0, 3, 2], [], [], [], []]))


def test_stored_file_with_a_span_outside_is_refused() -> None:
    data = (DAMAGED / "spans-outside.city.parquet").read_bytes()
    assert data == spans_outside_bytes()
    with pytest.raises(CityFileError, match="a span lies outside its feature's vertices"):
        read_city(data)


def test_graph_read_back() -> None:
    """Scenario: Graph read back; Scenario: Nodes in the dump."""
    segments = read_city(GOLDEN / "graph.city.parquet").layers["segments"]
    assert segments.lists["node_vertex"].of(0).tolist() == [0, 1, 2]
    assert segments.lists["node"].of(0).tolist() == [0, 1, 2]
    assert segments.lists["node"].of(3).tolist() == [5, 5]  # the loop's one node
    lines = dump(read_city(GOLDEN / "graph.city.parquet")).splitlines()
    assert "attr node 0 1 2" in lines and "attr node_vertex 0 1 2" in lines


def test_file_without_a_graph() -> None:
    """Scenario: File without a graph."""
    segments = read_city(GOLDEN / "segments.city.parquet").layers["segments"]
    assert "node_vertex" not in segments.lists and "node" not in segments.lists


GRAPH_REFUSALS = {
    "node-outside": "a node lies outside its feature's vertices",
    "node-order": "node vertices are not in increasing order",
    "node-lengths": "node vertices and node numbers differ in length",
    "node-alone": "columns are not both there",
    "node-negative": "a node number is negative",
    "node-gap": "do not first appear as 0, 1, 2",
}


@pytest.mark.parametrize("variant", GRAPH_VARIANTS)
def test_damaged_graph_variants_are_refused(variant: str) -> None:
    """Scenario: Node off its row; One column alone; Gap in the numbers; Both readers
    reject a gap."""
    data = (DAMAGED / f"graph-{variant}.city.parquet").read_bytes()
    assert data == graph_variant_bytes(variant)
    with pytest.raises(CityFileError, match=GRAPH_REFUSALS[variant]) as raised:
        read_city(data)
    if variant != "node-gap":
        assert "row group 0" in str(raised.value)


def test_writer_refuses_inconsistent_list_columns() -> None:
    header, layers = segments_city()
    layers[0].lists["spans"] = ListValues(np.array([0, 4, 4, 4, 4]), np.zeros(4, np.int64))
    with pytest.raises(CitymapError, match="inconsistent offsets"):
        city_bytes(header, layers)
    header, layers = segments_city()
    layers[0].columns["spans"] = np.zeros(5, np.int64)
    with pytest.raises(CitymapError, match="given as values"):
        city_bytes(header, layers)


def test_same_file_same_dump() -> None:
    data = (GOLDEN / "full.city.parquet").read_bytes()
    assert dump(read_city(data)) == dump(read_city(data))


def test_citybake_dump_writes_the_dump(capsysbinary: pytest.CaptureFixture[bytes]) -> None:
    assert main(["dump", str(GOLDEN / "full.city.parquet")]) == 0
    assert capsysbinary.readouterr().out == (GOLDEN / "full.dump").read_bytes()


def test_citybake_dump_of_a_damaged_file_exits_1(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    data = bytearray((GOLDEN / "full.city.parquet").read_bytes())
    data[710] ^= 0xFF  # inside the second row group
    path = tmp_path / "bad.city.parquet"
    path.write_bytes(bytes(data))
    assert main(["dump", str(path)]) == 1
    err = capsys.readouterr().err
    assert err.count("\n") == 1 and "row group 1 (layer buildings, block 1)" in err


# ------------------------------------------------------------------------- damaged input


def read_or_format_error(data: bytes) -> str:
    """Read; return 'ok' or 'error'. Any exception other than CityFileError fails the test."""
    try:
        read_city(data)
    except CityFileError:
        return "error"
    return "ok"


@pytest.mark.parametrize("name", GOLDEN_NAMES)
def test_truncated_at_every_byte(name: str) -> None:
    data = (GOLDEN / f"{name}.city.parquet").read_bytes()
    for cut in range(len(data)):
        assert read_or_format_error(data[:cut]) == "error", cut


@pytest.mark.parametrize("name", GOLDEN_NAMES)
def test_one_changed_byte_per_row_group_names_it(name: str) -> None:
    data = (GOLDEN / f"{name}.city.parquet").read_bytes()
    city = read_city(data)
    for index, group in enumerate(city.row_groups):
        for offset in (
            group.start,
            group.start + group.length // 2,
            group.start + group.length - 1,
        ):
            damaged = bytearray(data)
            damaged[offset] ^= 0x01
            with pytest.raises(CityFileError, match=f"row group {index} "):
                read_city(bytes(damaged))


def rewrite_header(data: bytes, change: Callable[[dict], None]) -> bytes:
    """The same file with its header changed (the row groups are copied as they are)."""
    parquet = pq.ParquetFile(pa.BufferReader(data))
    header = json.loads(parquet.metadata.metadata[HEADER_KEY])
    change(header)
    table = parquet.read()
    sink = io.BytesIO()
    writer = pq.ParquetWriter(
        sink,
        table.schema,
        compression="zstd",
        compression_level=19,
        use_dictionary=False,
        write_page_checksum=True,
    )
    for index in range(parquet.metadata.num_row_groups):
        writer.write_table(parquet.read_row_group(index))
    writer.add_key_value_metadata({HEADER_KEY: json.dumps(header).encode()})
    writer.close()
    return sink.getvalue()


def test_absurd_row_count_fails_before_reading() -> None:
    data = (GOLDEN / "full.city.parquet").read_bytes()

    def change(header: dict) -> None:
        header["row_groups"][0]["rows"] = 4_000_000_000

    with pytest.raises(CityFileError, match="row count"):
        read_city(rewrite_header(data, change))


def test_oversized_header_fails_before_parsing() -> None:
    data = (GOLDEN / "full.city.parquet").read_bytes()

    def change(header: dict) -> None:
        header["padding"] = "x" * (2 << 20)

    with pytest.raises(CityFileError, match="over the limit"):
        read_city(rewrite_header(data, change))


def test_other_format_version_is_refused() -> None:
    data = (GOLDEN / "full.city.parquet").read_bytes()
    with pytest.raises(CityFileError, match="version"):
        read_city(rewrite_header(data, lambda h: h.update(format_version=1)))


def test_sizes_that_do_not_add_up_are_refused() -> None:
    header, layers = full_city()
    data = city_bytes(header, layers)
    parquet = pq.ParquetFile(pa.BufferReader(data))
    table = parquet.read_row_group(0)
    sizes = table.column("part_sizes").to_pylist()
    sizes[0][0] += 1
    broken = table.set_column(5, "part_sizes", pa.array(sizes, type=table.schema.field(5).type))
    sink = io.BytesIO()
    writer = pq.ParquetWriter(sink, broken.schema, compression="zstd")
    writer.write_table(broken)
    meta = json.loads(parquet.metadata.metadata[HEADER_KEY])
    writer.close()
    first = pq.ParquetFile(pa.BufferReader(sink.getvalue())).metadata.row_group(0)
    from citymap.writer import chunk_range

    start, length = chunk_range(first)
    meta["row_groups"] = [
        {
            "layer": 1,
            "block": 0,
            "rows": 2,
            "start": start,
            "length": length,
            "crc32": zlib.crc32(sink.getvalue()[start : start + length]),
        }
    ]
    sink2 = io.BytesIO()
    writer = pq.ParquetWriter(sink2, broken.schema, compression="zstd")
    writer.write_table(broken)
    writer.add_key_value_metadata({HEADER_KEY: json.dumps(meta).encode()})
    writer.close()
    with pytest.raises(CityFileError, match="do not add up"):
        read_city(sink2.getvalue())


# -------------------------------------------------------------------- randomized, seeded


def random_city(rng: random.Random) -> tuple[dict, list[LayerArrays]]:
    header, _ = full_city()
    layers = []
    for code in rng.sample([1, 2, 3, 4, 5, 7], rng.randint(1, 3)):
        features = []
        blocks = sorted(rng.sample(range(-1, 40), rng.randint(1, 4)), key=lambda b: (b < 0, b))
        for block in blocks:
            for _ in range(rng.randint(1, 6)):
                parts = []
                for p in range(rng.randint(1, 3)):
                    n = rng.randint(1, 8)
                    x0, y0 = rng.randint(-5000, 100_000), rng.randint(-5000, 100_000)
                    parts.append(
                        (
                            0 if p == 0 else rng.randint(0, 1),
                            [
                                (x0 + rng.randint(-900, 900), y0 + rng.randint(-900, 900))
                                for _ in range(n)
                            ],
                        )
                    )
                features.append((block, rng.randint(0, 2000), parts))
        layers.append(layer(code, features))
    return header, layers


SEEDS = list(range(20))


@pytest.mark.parametrize("seed", SEEDS)
def test_random_city_reads_back(seed: int) -> None:
    rng = random.Random(seed)
    header, layers = random_city(rng)
    try:
        city = read_city(city_bytes(header, layers, zstd_level=rng.choice([1, 3, 19])))
    except Exception:
        print(f"failing seed: {seed}", file=sys.stderr)
        raise
    by_code = {lay.code: lay for lay in city.layers.values()}
    for written in layers:
        assert same_layer(by_code[written.code], written), f"seed {seed}"


@pytest.mark.parametrize("seed", SEEDS)
def test_random_damage_gives_a_value_or_the_format_error(seed: int) -> None:
    rng = random.Random(1000 + seed)
    header, layers = random_city(random.Random(seed))
    data = city_bytes(header, layers)
    for _ in range(40):
        damaged = bytearray(data)
        for _ in range(rng.randint(1, 4)):
            damaged[rng.randrange(len(damaged))] = rng.randrange(256)
        if rng.random() < 0.3:
            damaged = damaged[: rng.randrange(len(damaged))]
        try:
            read_or_format_error(bytes(damaged))
        except Exception:
            print(f"failing seed: {seed}", file=sys.stderr)
            raise


@pytest.mark.parametrize("seed", SEEDS[:5])
def test_arbitrary_bytes_give_the_format_error(seed: int) -> None:
    rng = random.Random(seed)
    for _ in range(50):
        length = rng.randrange(0, 400)
        blob = bytes(rng.randrange(256) for _ in range(length))
        if rng.random() < 0.5:
            blob = b"PAR1" + blob + struct.pack("<I", rng.randrange(1 << 32)) + b"PAR1"
        assert read_or_format_error(blob) == "error"


# ------------------------------------------------------------------ infrastructure


def test_infrastructure_tables_match_the_spec() -> None:
    assert LAYER_NAMES[11] == "infrastructure"
    assert ROLE_NAMES == {0: "outer", 1: "hole", 2: "line", 3: "point"}
    # the height of the building layer's column, and no other column
    building_height = next(c for c in LAYER_COLUMNS[1] if c.name == "height_dm")
    assert LAYER_COLUMNS[11] == (building_height,)
    assert len(INFRASTRUCTURE_TYPES) == 18 and list(INFRASTRUCTURE_TYPES) == sorted(
        INFRASTRUCTURE_TYPES
    )
    assert sorted(INFRASTRUCTURE_CLASSES) == list(range(1, 146))
    spec = {
        1: ("aerialway", "other"),
        3: ("aerialway", "cable_car"),
        5: ("aerialway", "pylon"),
        7: ("airport", "other"),
        14: ("airport", "runway"),
        19: ("barrier", "other"),
        29: ("barrier", "fence"),
        44: ("barrier", "toll_booth"),
        45: ("bridge", "other"),
        48: ("bridge", "bridge"),
        49: ("bridge", "bridge_support"),
        54: ("bridge", "viaduct"),
        57: ("communication", "communication_tower"),
        60: ("emergency", "fire_hydrant"),
        63: ("manhole", "manhole"),
        68: ("pedestrian", "bench"),
        76: ("pier", "pier"),
        86: ("power", "power_line"),
        88: ("power", "power_tower"),
        92: ("power", "transformer"),
        94: ("quay", "quay"),
        97: ("recreation", "roller_coaster"),
        99: ("tower", "bell_tower"),
        110: ("transit", "bus_stop"),
        116: ("transit", "platform"),
        126: ("transportation", "street_lamp"),
        135: ("utility", "water_tower"),
        139: ("waste_management", "waste_disposal"),
        140: ("water", "other"),
        145: ("water", "weir"),
    }
    for code, pair in spec.items():
        assert INFRASTRUCTURE_CLASSES[code] == pair
    # every type's first code is its "other"
    firsts = {
        t: min(c for c, (t2, _) in INFRASTRUCTURE_CLASSES.items() if t2 == t)
        for t in INFRASTRUCTURE_TYPES
    }
    assert all(INFRASTRUCTURE_CLASSES[c] == (t, "other") for t, c in firsts.items())


def test_infrastructure_read_back_and_layer_absent() -> None:
    city = read_city(GOLDEN / "infrastructure.city.parquet")
    layer = city.layers["infrastructure"]
    assert layer.code == 11 and layer.kind.tolist() == [88, 86, 48, 110, 200]
    assert list(layer.columns) == ["height_dm"] and layer.columns["height_dm"].tolist() == [
        420,
        0,
        0,
        0,
        0,
    ]
    assert np.diff(layer.part_offsets).tolist() == [1, 2, 2, 1, 1]
    assert layer.roles.tolist() == [3, 2, 2, 0, 1, 3, 2]
    # the power tower at (500, 700), 42.0 m
    assert (int(layer.x[0]), int(layer.y[0])) == (500, 700)
    # a kind past the table is returned as it is
    assert 200 not in INFRASTRUCTURE_CLASSES
    assert "infrastructure" not in read_city(GOLDEN / "walls.city.parquet").layers


def test_infrastructure_parts_in_the_dump() -> None:
    lines = dump(read_city(GOLDEN / "infrastructure.city.parquet")).splitlines()
    first = lines.index("layer infrastructure 11 5")
    assert lines[first + 1 : first + 5] == [
        "feature 0 block 0 kind 88",
        "attr height_dm 420",
        "part point 1",
        "vertex 500 700",
    ]
    assert lines.count("part line 3") == 1 and lines.count("part hole 4") == 1


@pytest.mark.parametrize(
    ("variant", "where", "message"),
    [
        ("point-and-line", "row group 0 (layer infrastructure, block 0)", "mixes point, line"),
        ("line-in-land-use", "row group 0 (layer land_use, block 0)", "role other than 0 or 1"),
    ],
)
def test_infrastructure_damage_is_refused(variant: str, where: str, message: str) -> None:
    data = (DAMAGED / f"infrastructure-{variant}.city.parquet").read_bytes()
    assert data == infrastructure_bytes(variant)
    with pytest.raises(CityFileError, match=message) as error:
        read_city(data)
    assert where in str(error.value)
