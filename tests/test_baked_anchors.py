"""The anchors of every baked set that holds terrain tiles (`data/baked/`, point sets and grid
strips): each terrain tile's anchor cells are those of its city tile's anchors, in order, the
four points of every anchor lying in a tile of the set equal that tile's grid points, heights
and source keys, and every city tile's `cut_anchors` and `anchorless_rows` are those the
lines through the set's tiles give. Skipped where no such set is baked."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citybake.tiles.seams import Piece, pieces_of, resolve, tile_fields
from citybake_cli.anchors import anchor_cells, anchor_points, cell_units
from citymap import read_city, read_terrain
from citymap.schema import ANCHORLESS_ROWS, CUT_ANCHORS
from test_conformance import BAKED, set_folders, shown

FOUR = ((0, 0), (1, 0), (0, 1), (1, 1))


def tiles_by_place(folder: Path, part: str) -> dict[tuple[int, int], Path]:
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    return {(int(e["i"]), int(e["j"])): folder / str(e["file"]) for e in index[part]["tiles"]}


def keys_of(terrain: Any) -> np.ndarray:
    return np.array([""] + [s["key"] for s in terrain.header["sources"]], dtype=object)


def check_set(folder: Path) -> int:
    """Check a set's anchors; return how many anchors were compared with a tile of the set."""
    terrain_tiles = tiles_by_place(folder, "terrain")
    city_tiles = tiles_by_place(folder, "city")
    read: dict[tuple[int, int], Any] = {}

    def terrain_at(place: tuple[int, int]) -> Any:
        if place not in read:
            read[place] = read_terrain(terrain_tiles[place])
        return read[place]

    compared = 0
    for place, path in sorted(terrain_tiles.items()):
        terrain = terrain_at(place)
        header = terrain.header
        cell = float(header["cell_m"])
        city = read_city(city_tiles[place], layers=["segments"])
        unit = cell_units(cell, float(city.header["unit_m"]))
        want = anchor_cells(anchor_points(city), unit)
        held = header.get("anchor_cells", [])
        got = [(int(held[2 * n]), int(held[2 * n + 1])) for n in range(len(held) // 2)]
        assert got == want, f"{shown(path)}: its anchor cells are not those of its city tile"
        k = round(float(header["tile"]["size_m"]) / cell)
        names = keys_of(terrain)
        for n, (i, j) in enumerate(got):
            owner = (i // k, j // k)
            if owner not in terrain_tiles:
                continue
            other = terrain_at(owner)
            i0, j0 = other.header["first_point"]
            other_names = keys_of(other)
            for m, (di, dj) in enumerate(FOUR):
                r, c = j + dj - j0, i + di - i0
                where = f"{shown(path)}: anchor {n + 1} in cell ({i}, {j}), point {m + 1}"
                assert header["anchor_heights"][4 * n + m] == int(other.heights[r, c]), (
                    f"{where}: its height differs from {shown(terrain_tiles[owner])}"
                )
                own_key = names[header["anchor_sources"][4 * n + m]]
                assert own_key == other_names[int(other.sources[r, c])], (
                    f"{where}: its source differs from {shown(terrain_tiles[owner])}"
                )
            compared += 1
    return compared


def check_seams(folder: Path) -> int:
    """Every city tile's seams against the lines through the set's tiles; return how many
    cut ends were compared."""
    pieces: dict[tuple[int, int], list[Piece]] = {}
    headers: dict[tuple[int, int], dict[str, Any]] = {}
    for place, path in sorted(tiles_by_place(folder, "city").items()):
        city = read_city(path, layers=["segments"])
        headers[place] = city.header
        layer = city.layers.get("segments")
        unit = float(city.header["unit_m"])
        pieces[place] = [] if layer is None else pieces_of(layer, (None, *place), unit)
    result = resolve([p for found in pieces.values() for p in found])
    compared = 0
    for place, found in pieces.items():
        anchors, rows = tile_fields(found, result, (None, *place))
        header = headers[place]
        assert list(header.get(CUT_ANCHORS, [])) == anchors, (
            f"tile {place} of {shown(folder)}: its cut_anchors are not those of its lines"
        )
        assert list(header.get(ANCHORLESS_ROWS, [])) == rows, (
            f"tile {place} of {shown(folder)}: its anchorless_rows are not those of its lines"
        )
        compared += len(anchors) // 3
    return compared


def golden_set(folder: Path, anchors_terrain: bytes | None = None) -> Path:
    """A set of the golden tiles (0, 0) with anchors and (1, 0) east of it."""
    from citymap import city_bytes
    from golden_cities import GOLDEN, tile_anchors_city
    from golden_terrains import tile_anchors_bytes

    tiles = folder / "tiles"
    tiles.mkdir(parents=True)
    (tiles / "0_0.city.parquet").write_bytes((GOLDEN / "tile_anchors.city.parquet").read_bytes())
    header, _ = tile_anchors_city()
    del header["cut_anchors"]
    del header["anchorless_rows"]
    header.update(tile={**header["tile"], "i": 1, "corner": [100, 0]}, block_min=[1, 0])
    header["extent_m"] = [10.0, 0.0, 20.0, 10.0]
    (tiles / "1_0.city.parquet").write_bytes(city_bytes(header, []))
    (tiles / "0_0.terrain.parquet").write_bytes(anchors_terrain or tile_anchors_bytes())
    (tiles / "1_0.terrain.parquet").write_bytes((GOLDEN / "tile_east.terrain.parquet").read_bytes())
    index = {
        part: {"tiles": [{"i": i, "j": 0, "file": f"tiles/{i}_0.{part}.parquet"} for i in (0, 1)]}
        for part in ("city", "terrain")
    }
    (folder / "index.json").write_text(json.dumps(index), encoding="utf-8")
    return folder


def test_a_set_of_golden_tiles_checked(tmp_path: Path) -> None:
    # of its four anchors two lie in the set: in tile (1, 0)
    assert check_set(golden_set(tmp_path / "set")) == 2


def test_a_difference_names_the_tiles_and_the_anchor(tmp_path: Path) -> None:
    from citymap import terrain_bytes
    from golden_terrains import TILE_WEST_HEIGHTS, TILE_WEST_SOURCES, anchors_header

    header = anchors_header()
    header["anchor_heights"] = [*header["anchor_heights"][:5], 43, *header["anchor_heights"][6:]]
    damaged = terrain_bytes(header, np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES))
    folder = golden_set(tmp_path / "set", damaged)
    with pytest.raises(AssertionError) as failure:
        check_set(folder)
    message = str(failure.value)
    assert "0_0.terrain.parquet: anchor 2 in cell (2, 1), point 2" in message
    assert "1_0.terrain.parquet" in message
    # a terrain tile older than its city tile: its cells differ
    header = anchors_header()
    for name, per in (("anchor_cells", 2), ("anchor_heights", 4), ("anchor_sources", 4)):
        header[name] = header[name][:-per]  # its last anchor gone
    older = terrain_bytes(header, np.array(TILE_WEST_HEIGHTS), np.array(TILE_WEST_SOURCES))
    with pytest.raises(AssertionError, match="not those of its city tile"):
        check_set(golden_set(tmp_path / "older", older))


TERRAIN_SETS = [
    folder
    for folder in set_folders(BAKED, "terrain")
    if "city" in json.loads((folder / "index.json").read_text(encoding="utf-8"))
]


@pytest.mark.skipif(not TERRAIN_SETS, reason="no baked set with terrain tiles")
@pytest.mark.parametrize("folder", TERRAIN_SETS, ids=shown)
def test_anchors_of_baked_sets(folder: Path) -> None:
    """Scenario: Baked set checked (every set with terrain tiles under data/baked/)."""
    check_set(folder)


CITY_SETS = set_folders(BAKED, "city")


@pytest.mark.skipif(not CITY_SETS, reason="no baked city set")
@pytest.mark.parametrize("folder", CITY_SETS, ids=shown)
def test_seams_of_baked_sets(folder: Path) -> None:
    """Every baked city set's seams are those of the lines through its tiles; a set baked
    before the fields existed (no tile holds either) is left out."""
    headers = [read_city(p, layers=[]).header for p in tiles_by_place(folder, "city").values()]
    if not any(CUT_ANCHORS in h or ANCHORLESS_ROWS in h for h in headers):
        pytest.skip("baked before the anchors at the seams existed")
    check_seams(folder)
