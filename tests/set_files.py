"""The tiles and `set.json` of a point set or grid strip folder, found as the bake leaves them:
no file lists the tiles. A point set's `set.json` lies in its folder, a strip's in the grid
folder above it; a tile's i and j are its file name."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from citybake_cli.tile_set import CITY, GRID, SET, relative_tile, strip_folders, tile_places
from citymap.terrain import SUFFIX as TERRAIN

Tile = tuple[int, int]

SUFFIXES = {"city": CITY, "terrain": TERRAIN}


def is_strip(folder: Path) -> bool:
    """Whether a folder is a grid strip (`grid/<strip>/`)."""
    return folder.parent.name == GRID and folder.name.lstrip("-").isdigit()


def mode_of(folder: Path) -> str:
    return "grid" if is_strip(folder) else "point"


def set_json_path(folder: Path) -> Path:
    """The `set.json` a point set or strip folder is described by."""
    return (folder.parent if is_strip(folder) else folder) / SET


def read_set_json(folder: Path) -> dict[str, Any]:
    return json.loads(set_json_path(folder).read_text(encoding="utf-8"))


def tiles_of(folder: Path, suffix: str = CITY) -> list[Tile]:
    """The (i, j) of every tile file with `suffix` in the folder, by j, then i."""
    return tile_places(folder, mode_of(folder), suffix)


def tile_file(folder: Path, i: int, j: int, suffix: str = CITY) -> Path:
    return folder / relative_tile(mode_of(folder), i, j, suffix)


def tile_files(folder: Path, suffix: str = CITY) -> list[Path]:
    return [tile_file(folder, i, j, suffix) for i, j in tiles_of(folder, suffix)]


def stored_folders(baked: Path, part: str = "city") -> list[Path]:
    """The point sets whose `set.json` has the part, then the strips of a grid whose
    `set.json` has it that hold tiles of that kind."""
    found: list[Path] = []
    if not baked.is_dir():
        return found
    for path in sorted(baked.glob("*/" + SET)):
        if path.parent.name == GRID:
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and part in data:
            found.append(path.parent)
    grid = baked / GRID / SET
    if grid.is_file() and part in json.loads(grid.read_text(encoding="utf-8")):
        suffix = SUFFIXES[part]
        found += [p for _, p in strip_folders(baked) if tile_places(p, "grid", suffix)]
    return found
