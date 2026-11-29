"""Terrain tile files: the `tile` header, the closed square's grid, one block per tile, the
checks, joined files, golden tiles and their damaged variants, and the sampling of points
from their whole indices."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citybake.terrain import LevelSource, sample_points
from citybake.tiles.grid import TileGrid
from citybake_cli.anchors import anchor_cells, cell_units
from citymap import CityFileError, CitymapError, read_terrain, terrain_bytes, terrain_dump
from citymap.terrain import tile_problem
from golden_cities import GOLDEN
from golden_terrains import (
    ANCHOR_VARIANTS,
    TILE_FILES,
    TILE_WEST_HEIGHTS,
    TILE_WEST_SOURCES,
    anchor_variant_bytes,
    anchors_header,
    tile_east_bytes,
    tile_header,
    tile_west_bytes,
)
from handmade_parquet import Column, assemble

TILE_NAMES = list(TILE_FILES)


def tile(i: int, j: int, size: float = 1000.0, cell: float = 5.0, **changes: Any) -> dict[str, Any]:
    header = tile_header(i, j, [0.0, 0.0, 0.0, 0.0])
    header.update(
        tile={"mode": "point", "size_m": size, "i": i, "j": j},
        extent_m=[i * size, j * size, (i + 1) * size, (j + 1) * size],
        cell_m=cell,
        block_m=size,
    )
    header.update(changes)
    return header


def written(header: dict[str, Any], heights: np.ndarray | None = None) -> Any:
    k = round(header["tile"]["size_m"] / header["cell_m"])
    h = heights if heights is not None else np.arange((k + 1) ** 2).reshape(k + 1, k + 1) % 97
    return read_terrain(terrain_bytes(header, h, np.ones_like(h)))


def test_tile_header_read() -> None:
    """Scenario: Tile header read."""
    terrain = written(tile(-2, 3, size=100.0))
    assert terrain.header["tile"] == {"mode": "point", "size_m": 100.0, "i": -2, "j": 3}
    assert terrain.header["extent_m"] == [-200.0, 300.0, -100.0, 400.0]
    assert terrain.header["format"] == "cityterrain" and terrain.header["format_version"] == 0


def test_tile_of_1km_at_5m() -> None:
    """Scenarios: Tile of 1 km at 5 m; Whole tile in one block; Tile file not split."""
    terrain = written(tile(-2, 3))
    assert terrain.header["first_point"] == [-400, 600]
    assert (terrain.points_x, terrain.points_y) == (201, 201)
    assert len(terrain.row_groups) == 1 and terrain.row_groups[0]["block"] == 0
    assert terrain.header["blocks_x"] == 1 and terrain.header["block_min"] == [-2, 3]
    assert terrain.heights.shape == terrain.sources.shape == (201, 201)


def test_grid_tile_header_read() -> None:
    """Scenario: Grid tile header read."""
    terrain = read_terrain(GOLDEN / "tile_grid.terrain.parquet")
    assert terrain.header["tile"]["mode"] == "grid" and terrain.header["tile"]["strip"] == 18
    system = TileGrid.grid(18, 10.0, 0.1).system()
    assert terrain.header["system"] == system
    assert system["longitude_of_origin"] == 18.5 and system["latitude_of_origin"] == 0.0


def test_border_held_twice() -> None:
    """Scenario: Border held twice."""
    west = written(tile(0, 0))
    east = written(tile(1, 0))
    assert west.header["first_point"][0] + west.points_x - 1 == 200 == east.header["first_point"][0]
    assert west.header["extent_m"][2] == 1000.0 == east.header["extent_m"][0]


def test_first_point_that_disagrees() -> None:
    """Scenario: First point that disagrees (the writer and the reader)."""
    header = tile(2, 0, size=10.0)
    header["tile"]["i"] = 3  # the extent says tile 2
    with pytest.raises(CitymapError, match="extent_m is not the square of tile"):
        written(header)
    data = bytearray(tile_west_bytes())
    # the same file with the tile's i changed in its header: the first point disagrees
    text = data.decode("latin-1").replace('"i": 0', '"i": 7', 1)
    with pytest.raises(CityFileError):
        read_terrain(text.encode("latin-1"))


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"tile": {"mode": "strip", "size_m": 10.0, "i": 0, "j": 0}}, "tile.mode"),
        ({"tile": {"mode": "grid", "size_m": 10.0, "i": 0, "j": 0}}, "tile.strip"),
        ({"tile": {"mode": "point", "strip": 3, "size_m": 10.0, "i": 0, "j": 0}}, "tile.strip"),
        ({"tile": {"mode": "point", "size_m": 10.0, "i": 0.5, "j": 0}}, "tile.i"),
        ({"cell_m": 3.0, "block_m": 9.0}, "does not divide"),
        ({"block_m": 5.0}, "block_m"),
    ],
)
def test_tile_header_checked(change: dict[str, Any], message: str) -> None:
    header = {**tile(0, 0, size=10.0), **change}
    header.update(first_point=[0, 0], points_x=3, points_y=3, blocks_x=1, block_min=[0, 0])
    problem = tile_problem(header)
    assert problem is not None and message in problem


def test_joined_file_read() -> None:
    """Scenario: Joined file read."""
    header = tile_header(0, 0, [0.0, 0.0, 0.0, 0.0])
    del header["tile"]
    header.update(
        tile_grid={"mode": "point", "size_m": 10.0},
        extent_m=[-10.0, -10.0, 10.0, 10.0],
        block_m=20.0,
    )
    heights = np.arange(25).reshape(5, 5)
    terrain = read_terrain(terrain_bytes(header, heights, np.ones_like(heights)))
    assert terrain.header["tile_grid"] == {"mode": "point", "size_m": 10.0}
    assert "tile" not in terrain.header
    # blocks of 4 points counted from the origin: i from -2 to 2 touches blocks -1 and 0
    assert terrain.header["block_min"] == [-1, -1] and terrain.header["blocks_x"] == 2
    assert len(terrain.row_groups) == 4


# ---------------------------------------------------------------------------- golden tiles


@pytest.mark.parametrize("name", TILE_NAMES)
def test_golden_terrain_tile_reads_as_written(name: str) -> None:
    """Scenario: Golden terrain tile reads as written."""
    expected = (GOLDEN / f"{name}.terrain.dump").read_bytes().decode("utf-8")
    assert terrain_dump(read_terrain(GOLDEN / f"{name}.terrain.parquet")) == expected


@pytest.mark.parametrize("name", [n for n in TILE_NAMES if n != "tile_west"])
def test_writer_bytes_for_the_golden_tiles_do_not_change(name: str) -> None:
    assert TILE_FILES[name]() == (GOLDEN / f"{name}.terrain.parquet").read_bytes()


def test_handmade_golden_tile_is_assembled_from_the_spec() -> None:
    assert tile_west_bytes() == (GOLDEN / "tile_west.terrain.parquet").read_bytes()


def test_golden_neighbours() -> None:
    """Scenario: Golden neighbours."""
    west = read_terrain(GOLDEN / "tile_west.terrain.parquet")
    east = read_terrain(GOLDEN / "tile_east.terrain.parquet")
    assert west.heights[:, -1].tolist() == east.heights[:, 0].tolist() == [12, 13, 0]

    def keys(terrain: Any, column: int) -> list[str]:
        names = [""] + [s["key"] for s in terrain.header["sources"]]
        return [names[s] for s in terrain.sources[:, column]]

    assert keys(west, -1) == keys(east, 0) == ["fine", "fine", ""]


def _variants(name: str) -> dict[str, bytes]:
    """Damaged variants of a golden tile: a first point that disagrees with the tile, n /
    cell points across instead of n / cell + 1, and (for the grid tile) no strip."""
    terrain = read_terrain(GOLDEN / f"{name}.terrain.parquet")
    sources = [{k: v for k, v in s.items() if k != "points"} for s in terrain.header["sources"]]
    out: dict[str, bytes] = {}
    i0, j0 = terrain.first_point

    def assembled(
        changes: dict[str, Any], heights: list[int], points: list[int], counts: int
    ) -> bytes:
        h = {
            **terrain.header,
            **changes,
        }
        h.pop("row_groups", None)
        h["sources"] = [{**s, "points": counts if n == 0 else 0} for n, s in enumerate(sources)]
        stored = np.diff(np.concatenate([[0], heights])).tolist()
        columns = [
            Column("block", [0]),
            Column("heights", [stored]),
            Column("sources", [points], "int8"),
        ]
        return assemble(h, [(None, 0, columns)], key=b"cityterrain")

    out["first point that disagrees"] = assembled(
        {"first_point": [i0 + 1, j0]}, [1] * 9, [1] * 9, 9
    )
    out["n / cell points across"] = assembled({"points_x": 2}, [1] * 6, [1] * 6, 6)
    if terrain.header["tile"]["mode"] == "grid":
        no_strip = {**terrain.header["tile"]}
        del no_strip["strip"]
        out["grid tile without strip"] = assembled({"tile": no_strip}, [1] * 9, [1] * 9, 9)
    return out


@pytest.mark.parametrize("name", TILE_NAMES)
def test_terrain_tile_variants_rejected(name: str) -> None:
    """Scenario: Terrain tile variants rejected (the Python reader; the viewer's in Node)."""
    variants = _variants(name)
    assert len(variants) == (3 if name == "tile_grid" else 2)
    for data in variants.values():
        with pytest.raises(CityFileError):
            read_terrain(data)


def write_variants(folder: Path) -> list[str]:
    """Write every damaged variant of every golden tile, the anchor point variants among
    them, for the viewer's test."""
    names = []
    for name in TILE_NAMES:
        for what, data in _variants(name).items():
            file = f"{name}-{what.replace(' ', '-').replace('/', '')}.terrain.parquet"
            (folder / file).write_bytes(data)
            names.append(file)
    for variant in ANCHOR_VARIANTS:
        file = f"tile_anchors-{variant}.terrain.parquet"
        (folder / file).write_bytes(anchor_variant_bytes(variant))
        names.append(file)
    return names


# ------------------------------------------------------------------------- anchor points


@pytest.mark.parametrize("variant", list(ANCHOR_VARIANTS))
def test_anchor_point_variants_rejected(variant: str) -> None:
    """Scenario: Anchor point variants rejected (the Python reader; the viewer's in Node)."""
    with pytest.raises(CityFileError, match="anchor_"):
        read_terrain(anchor_variant_bytes(variant))


def test_heights_without_sources() -> None:
    """Scenario: Heights without sources."""
    with pytest.raises(CityFileError, match="without anchor_sources"):
        read_terrain(anchor_variant_bytes("heights-without-sources"))


def test_the_writer_refuses_damaged_anchor_points() -> None:
    heights, sources = np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES)
    for variant in ANCHOR_VARIANTS:
        header = anchors_header()
        ANCHOR_VARIANTS[variant](header)
        with pytest.raises(CitymapError, match="anchor_"):
            terrain_bytes(header, heights, sources)


def test_anchor_points_in_the_dump() -> None:
    """Scenario: Anchor points in the dump."""
    header = anchors_header()
    for name in ("anchor_cells", "anchor_heights", "anchor_sources"):
        header[name] = header[name][: 2 if name == "anchor_cells" else 4]
    text = terrain_dump(
        read_terrain(
            terrain_bytes(header, np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES))
        )
    )
    lines = [line for line in text.splitlines() if line.startswith("header anchor_")]
    assert lines == [
        "header anchor_cells.0 -1",
        "header anchor_cells.1 0",
        *(f"header anchor_heights.{n} {h}" for n, h in enumerate([9, 10, 19, 20])),
        *(f"header anchor_sources.{n} 1" for n in range(4)),
    ]


def test_anchor_where_no_terrain_is_known() -> None:
    """Scenarios: Anchor where no terrain is known; Anchor over the sea; Not baked for one
    point only: an anchor of sources -1 at height 0 is written, read and dumped as written;
    sources 0 stay points without data; -1 for one point only is refused."""
    header = anchors_header()
    header["anchor_heights"] = [0, 0, 0, 0, *header["anchor_heights"][4:]]
    header["anchor_sources"] = [-1, -1, -1, -1, *header["anchor_sources"][4:]]
    data = terrain_bytes(header, np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES))
    terrain = read_terrain(data)
    assert terrain.header["anchor_sources"][:4] == [-1, -1, -1, -1]
    assert "header anchor_sources.0 -1" in terrain_dump(terrain).splitlines()
    header["anchor_sources"] = [0, 0, 0, 0, *header["anchor_sources"][4:]]
    terrain_bytes(header, np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES))
    header["anchor_sources"] = [-1, -1, 0, -1, *header["anchor_sources"][4:]]
    with pytest.raises(CitymapError, match="-1 for some but not all four points"):
        terrain_bytes(header, np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES))


def test_anchor_in_the_neighbouring_tile() -> None:
    """Scenarios: Anchor in the neighbouring tile; Cell of an anchor; Golden tile with
    anchors reads as written (its terrain tile)."""
    beside = read_terrain(GOLDEN / "tile_anchors.terrain.parquet")
    east = read_terrain(GOLDEN / "tile_east.terrain.parquet")
    header = beside.header
    assert header["anchor_cells"][2:4] == [2, 1]  # the deck's landing at (130, 60) units
    i0, j0 = east.first_point
    points = [(2, 1), (3, 1), (2, 2), (3, 2)]
    assert header["anchor_heights"][4:8] == [int(east.heights[j - j0, i - i0]) for i, j in points]
    names = [""] + [s["key"] for s in header["sources"]]
    east_names = [""] + [s["key"] for s in east.header["sources"]]
    assert [names[s] for s in header["anchor_sources"][4:8]] == [
        east_names[int(east.sources[j - j0, i - i0])] for i, j in points
    ]
    # the spec's example: an anchor at x = 1 012.3 m, y = 487.6 m on a grid of 5 m, in units
    # of 0.1 m
    assert anchor_cells([(10_123, 4_876)], cell_units(5.0, 0.1)) == [(202, 97)]


def test_anchor_from_another_source() -> None:
    """Scenarios: Anchor from another source; Point counts add up."""
    terrain = read_terrain(GOLDEN / "tile_anchors.terrain.parquet")
    sources = terrain.header["sources"]
    assert [(s["key"], s["points"]) for s in sources] == [("fine", 8), ("coarse", 0)]
    assert 2 in terrain.header["anchor_sources"]
    assert terrain.header["attribution"] == "Example credit for fine; Example credit for coarse"
    no_source = int(np.count_nonzero(terrain.sources == 0))
    assert sum(s["points"] for s in sources) + no_source == terrain.points_x * terrain.points_y


# ------------------------------------------------------------------------------- sampling


def flat_level(height: float, zoom: int = 15) -> LevelSource:
    tile = np.full((256, 256), height, dtype=np.float32)
    return LevelSource(zoom, 256, lambda keys: {key: tile for key in keys}, 1, "flat")


def test_one_point_in_two_tiles_same_bits() -> None:
    """Scenario: One point in two tiles (the sampling: alone and among other points)."""
    grid = TileGrid.point((139.75, 35.68), 1000.0, 0.1)
    sloped = np.add.outer(np.arange(256, dtype=np.float32), np.arange(256, dtype=np.float32))
    level = LevelSource(15, 256, lambda keys: {key: sloped for key in keys}, 1, "slope")
    alone = sample_points(grid.tm.inverse, np.array([200]), np.array([57]), 5.0, 0.1, [level])
    i = np.arange(0, 201)
    among = sample_points(
        grid.tm.inverse, np.r_[i, 200], np.r_[np.full(201, 57), 57], 5.0, 0.1, [level]
    )
    assert alone.heights[0] == among.heights[200] == among.heights[-1]
    assert alone.sources[0] == among.sources[200] == 1
    x = np.array([200], dtype=np.int64).astype(np.float64) * 5.0
    assert x[0] == 1000.0


def test_tiles_loaded_only_where_points_read() -> None:
    asked: list[tuple[int, int]] = []

    def load(keys):  # noqa: ANN001, ANN202
        asked.extend(keys)
        return {key: np.zeros((256, 256), dtype=np.float32) for key in keys}

    grid = TileGrid.point((139.75, 35.68), 1000.0, 0.1)
    level = LevelSource(17, 256, load, 1, "fine")
    result = sample_points(grid.tm.inverse, np.array([0, 1]), np.array([0, 0]), 5.0, 0.1, [level])
    assert 1 <= len(asked) <= 4
    assert result.figures["tiles_held_at_most"] == len(asked)


def test_dump_of_a_tile() -> None:
    # the dump lists the `tile` object among the header fields and one block
    text = terrain_dump(read_terrain(tile_east_bytes()))
    assert "header tile.i 1" in text and 'header tile.mode "point"' in text
    assert text.count("\nblock ") == 1 and "block 0 points 3 3" in text


def test_statement_covers_terrain() -> None:
    """Scenario: Statement covers terrain."""
    text = (Path(__file__).resolve().parents[1] / "DATA-LICENSE.md").read_text(encoding="utf-8")
    for item in (
        "<i>_<j>.terrain.parquet",
        "<area>.terrain.parquet",
        "terrain.NOTICE.txt",
        "<area>.terrain.NOTICE.txt",
        "src/citybake_cli/terrain_sources.toml",
        "credits the city files' sources and the terrain files' sources",
    ):
        assert item in text, item
