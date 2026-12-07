"""`citybake bake-terrain`: the fetched elevation tiles of an area into terrain tiles beside
the city tiles of its set, with the set's terrain notice, report and index part, and on
request the joined terrain file; and the size figures of an existing terrain file.

The terrain bake finds the area's tiles itself, by the city bake's rule and the `[tiles]`
settings of `bake.toml`, and neither reads nor changes a city file or the city part of an
index. It goes through the tiles in the city bake's chunks; per chunk it samples every grid
point of the chunk's tiles once, loading per level only the elevation tiles those points
read, and writes each tile's closed square, (n / cell + 1)² points from their whole indices
from the system's origin, into a partial folder. Every shared border is compared as the
tiles come; the tiles are moved into place and the index part, notice and report written
only when every border agrees. The command line does the reading and writing: it checks the
tiles against the manifest, decodes them with Pillow into arrays of metres, passes them to
`citybake.terrain`, and writes the files with `citymap`.
"""

from __future__ import annotations

import fnmatch
import hashlib
import io
import json
import os
import shutil
import statistics
import sys
import time
import tomllib
from collections import OrderedDict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from importlib.resources import files
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from PIL import Image

from citybake.errors import CitybakeError
from citybake.settings import BakeSettings
from citybake.terrain import FetchTooSmall, LevelSource, sample_points, zoom12_tiles
from citybake.terrain_spacing import nearest_equator, pixel_m
from citybake.tiles.grid import TileGrid
from citybake_cli import __version__
from citybake_cli.areas import Area, area_tiles, load_area
from citybake_cli.errors import CliError
from citybake_cli.terrain_fetch import held_zoom, latest_terrain, zoom_now
from citybake_cli.terrain_settings import TerrainSettings
from citybake_cli.tile_set import (
    CITY,
    COMMON_FIELDS,
    GRID,
    INDEX,
    TILES,
    json_text,
    read_index,
    relative_tile,
    set_folder,
    strip_folder,
    tile_stem,
    tiles_folder,
    write_index,
)
from citybake_cli.warning import chunks_of
from citymap import read_terrain, terrain_bytes
from citymap.errors import CitymapError
from citymap.terrain import NOT_BAKED, SUFFIX, tile_points
from citymap.writer import file_header, rewrite_header

GSI_TILE_PX = 256
MAPTERHORN_TILE_PX = 512
TERRAIN_PART = "terrain"
TERRAIN_NOTICE = "terrain.NOTICE.txt"
TERRAIN_REPORT = "terrain.report.json"
PARTIAL = ".terrain.partial"


# ------------------------------------------------------------------------- source table


def load_source_table() -> tuple[dict[str, dict[str, Any]], str]:
    """The table of elevation sources, in its order, and the date it was read."""
    text = files("citybake_cli").joinpath("terrain_sources.toml").read_text("utf-8")
    data = tomllib.loads(text)
    return dict(data["sources"]), data["read"]


def table_entry(table: dict[str, dict[str, Any]], key: str) -> tuple[int, dict[str, Any]]:
    """The position and entry of a source: its own key, else the first pattern it matches.
    A source the table lacks never stops the bake: it comes after the table's sources and is
    credited from the provider's own listing of it (`listed_source`)."""
    for position, (name, entry) in enumerate(table.items()):
        if name == key or (name.endswith("*") and fnmatch.fnmatchcase(key, name)):
            return position, entry
    return len(table), {"listed": True}


LISTED_DATUM = "not stated by the provider"


def listed_source(manifest: Mapping[str, Any], key: str) -> dict[str, Any]:
    """A source the table of credits lacks, as the provider lists it: Mapterhorn's coverage
    index gives its name, producer, licence, resolution and website; for a GSI level only
    the provider is known. Its kind is taken as bare earth, the provider's terrain."""
    coverage = manifest.get("coverage")
    listing: Mapping[str, Any] = {}
    if isinstance(coverage, Mapping):
        found = coverage.get("sources", {}).get(key)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        if isinstance(found, Mapping):
            listing = found  # pyright: ignore[reportUnknownVariableType]
    provider = str(manifest.get("provider", {}).get("name", "the provider"))
    name = str(listing.get("name") or key)
    producer = str(listing.get("producer") or provider)
    licence = str(listing.get("license") or "") or "not stated by the provider"
    credit = f"{name} by {producer}" + (f", {listing['license']}" if listing.get("license") else "")
    resolution = listing.get("resolution")
    return {
        "name": name,
        "producer": producer,
        "kind": "bare-earth",
        "resolution_m": float(resolution) if isinstance(resolution, int | float) else 0.0,
        "datum": LISTED_DATUM,
        "licence": licence,
        "credit": credit,
    }


# ---------------------------------------------------------------------------- decoding


def _rgb(data: bytes, size: int, where: str) -> np.ndarray:
    try:
        with Image.open(io.BytesIO(data)) as image:
            image.load()
            if image.size != (size, size):
                raise CliError(f"{where}: tile is {image.size}, not {size} x {size} pixels")
            return np.asarray(image.convert("RGB"), dtype=np.int64)
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise CliError(f"{where}: not an image Pillow can read: {error}") from error


def decode_gsi(data: bytes, where: str = "tile") -> np.ndarray:
    """A GSI elevation tile in metres, NaN for no data: x = 2^16 R + 2^8 G + B; x * 0.01 m
    below 2^23, (x - 2^24) * 0.01 m above, no data at 2^23."""
    rgb = _rgb(data, GSI_TILE_PX, where)
    x = (rgb[..., 0] << 16) | (rgb[..., 1] << 8) | rgb[..., 2]
    metres = np.where(x < (1 << 23), x, x - (1 << 24)).astype(np.float64) * 0.01
    metres[x == (1 << 23)] = np.nan
    return metres.astype(np.float32)


def decode_terrarium(data: bytes, where: str = "tile") -> np.ndarray:
    """A Terrarium tile in metres: h = 256 R + G + B / 256 - 32768."""
    rgb = _rgb(data, MAPTERHORN_TILE_PX, where).astype(np.float64)
    return (rgb[..., 0] * 256.0 + rgb[..., 1] + rgb[..., 2] / 256.0 - 32768.0).astype(np.float32)


# ------------------------------------------------------------------------ the fetch


def check_tiles(folder: Path, manifest: dict[str, Any]) -> None:
    """Every stored tile with its SHA-256; nothing is written when one differs."""
    for tile in manifest["tiles"]:
        path = folder / tile["file"]
        try:
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError as error:
            raise CliError(f"tile {tile['file']} cannot be read: {error}") from error
        if digest != tile["sha256"]:
            raise CliError(f"tile {tile['file']} differs from its SHA-256 in the manifest")


def plan_sources(
    manifest: dict[str, Any], table: dict[str, dict[str, Any]]
) -> tuple[list[str], dict[str, Any]]:
    """The source keys the fetch may credit, in the table's order, and the provider's
    settings from the manifest. GSI: its levels' sources; Mapterhorn: every source the
    coverage index lists over the fetched region."""
    provider_name = manifest["provider"]["name"]
    provider = next(p for p in manifest["settings"]["providers"] if p["name"] == provider_name)
    if provider_name == "gsi":
        keys = [level["source"] for level in provider["levels"]]
    else:
        keys = list(manifest["coverage"]["sources"])
    ordered = sorted(set(keys), key=lambda k: (table_entry(table, k)[0], k))
    return ordered, provider


def _asked(
    manifest: dict[str, Any],
    tiles: list[dict[str, Any]],
    here: Callable[[dict[str, Any]], bool],
) -> frozenset[tuple[int, int]]:
    """The tiles of one level the fetch asked for: those it stored and those it recorded as
    absent."""
    absent = [a for a in manifest.get("absent", []) if here(a)]
    return frozenset((int(t["x"]), int(t["y"])) for t in [*tiles, *absent])


class TileStore:
    """The stored elevation tiles of one level, decoded on demand; counts what it gave."""

    def __init__(
        self,
        folder: Path,
        tiles: list[dict[str, Any]],
        decode: Callable[[bytes, str], np.ndarray],
    ) -> None:
        self.folder = folder
        self.files = {(int(t["x"]), int(t["y"])): str(t["file"]) for t in tiles}
        self.decode = decode
        self.decoded = 0

    def load(self, keys: Sequence[tuple[int, int]]) -> dict[tuple[int, int], np.ndarray]:
        out: dict[tuple[int, int], np.ndarray] = {}
        for key in keys:
            name = self.files.get(key)
            if name is not None:
                out[key] = self.decode((self.folder / name).read_bytes(), name)
                self.decoded += 1
        return out


@dataclass
class Fetch:
    """A terrain fetch ready to sample: its folder and manifest, the source keys it may
    credit (in the table's order; a point's source is its position plus one), the levels
    finest first, the zoom-12 coverage (Mapterhorn) and the keys each zoom-12 tile lists."""

    folder: Path
    manifest: dict[str, Any]
    keys: list[str]
    levels: list[LevelSource]
    stores: dict[str, TileStore]
    coverage: dict[tuple[int, int], int] | None
    listed: dict[tuple[int, int], list[str]]

    @property
    def gsi(self) -> bool:
        return self.manifest["provider"]["name"] == "gsi"


def open_fetch(folder: Path, table: dict[str, dict[str, Any]]) -> Fetch:
    """Read and check a terrain fetch and prepare its levels."""
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    check_tiles(folder, manifest)
    keys, provider = plan_sources(manifest, table)
    index_of = {key: i + 1 for i, key in enumerate(keys)}
    levels: list[LevelSource] = []
    stores: dict[str, TileStore] = {}
    coverage: dict[tuple[int, int], int] | None = None
    listed: dict[tuple[int, int], list[str]] = {}
    if manifest["provider"]["name"] == "gsi":
        for level in provider["levels"]:
            tiles = [t for t in manifest["tiles"] if t["level"] == level["layer"]]
            store = TileStore(folder, tiles, decode_gsi)
            name = f"{level['layer']} z{level['zoom']}"
            stores[name] = store
            asked = _asked(manifest, tiles, lambda t, layer=level["layer"]: t["level"] == layer)
            levels.append(
                LevelSource(
                    level["zoom"], GSI_TILE_PX, store.load, index_of[level["source"]], name, asked
                )
            )
    else:
        zooms = sorted({t["zoom"] for t in manifest["tiles"]}, reverse=True)
        for zoom in zooms:
            tiles = [t for t in manifest["tiles"] if t["zoom"] == zoom]
            store = TileStore(folder, tiles, decode_terrarium)
            name = f"mapterhorn z{zoom}"
            stores[name] = store
            # the fetch asks the finest zoom over the whole region and a coarser one only
            # under an absent tile, so only the finest is checked for cover
            asked = (
                _asked(manifest, tiles, lambda t, zoom=zoom: t["zoom"] == zoom)
                if zoom == zooms[0]
                else None
            )
            levels.append(LevelSource(zoom, MAPTERHORN_TILE_PX, store.load, None, name, asked))
        sources: dict[str, Any] = manifest["coverage"]["sources"]
        coverage = {}
        for tile, names in manifest["coverage"]["tiles"].items():
            _, x, y = (int(v) for v in tile.split("/"))
            finest = min(names, key=lambda k: (float(sources[k]["resolution"]), k))
            coverage[(x, y)] = index_of[finest]
            listed[(x, y)] = list(names)
    return Fetch(folder, manifest, keys, levels, stores, coverage, listed)


def source_entry(
    table: dict[str, dict[str, Any]], manifest: Mapping[str, Any], key: str
) -> dict[str, Any]:
    """A source as a terrain header lists it, without its point count."""
    _, entry = table_entry(table, key)
    if entry.get("listed"):
        return {"key": key, **listed_source(manifest, key)}
    resolution = entry.get("resolution_m")
    if resolution is None:
        resolution = float(manifest["coverage"]["sources"][key]["resolution"])
    return {
        "key": key,
        "name": entry["name"],
        "producer": entry["producer"],
        "kind": entry["kind"],
        "resolution_m": float(resolution),
        "datum": entry["datum"],
        "licence": entry["licence"],
        "credit": entry["credit"],
    }


def attribution_of(entries: Sequence[Mapping[str, Any]]) -> str:
    """The credit line: each source's credit once, in the order given."""
    return "; ".join(dict.fromkeys(str(e["credit"]) for e in entries))


# ------------------------------------------------------------------- counting once


def _candidates(c: int, n: int, at: str) -> list[int]:
    """The tiles (one axis) whose closed square holds a point at the start, inside or end
    of tile c's span, highest first."""
    if at == "start":
        return [c, c - 1]
    if at == "end":
        return [c + 1, c]
    return [c]


def owned_mask(i: int, j: int, k: int, present: set[tuple[int, int]]) -> np.ndarray:
    """Which points of tile (i, j)'s closed square it counts when every point of a set is
    counted once: a point belongs to the first present tile holding it, taking tiles by
    i, then j, highest first. Rows from the south, (k + 1) x (k + 1)."""
    mask = np.zeros((k + 1, k + 1), dtype=bool)
    spans = {"start": slice(0, 1), "inside": slice(1, k), "end": slice(k, k + 1)}
    for a in ("start", "inside", "end"):
        for b in ("start", "inside", "end"):
            owner = next(
                (
                    (ti, tj)
                    for ti in _candidates(i, k, a)
                    for tj in _candidates(j, k, b)
                    if (ti, tj) in present
                ),
                None,
            )
            if owner == (i, j):
                mask[spans[b], spans[a]] = True
    return mask


# ----------------------------------------------------------------------- the tiles


@dataclass
class TileTerrain:
    """A terrain tile as baked: its header, file bytes, and the heights and source keys of
    its four borders (source keys as positions in the fetch's key list plus one)."""

    i: int
    j: int
    data: bytes
    header: dict[str, Any]
    borders: dict[str, tuple[np.ndarray, np.ndarray]]


SIDES = ("west", "east", "south", "north")


def _borders(heights: np.ndarray, keys: np.ndarray) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    return {
        "west": (heights[:, 0].copy(), keys[:, 0].copy()),
        "east": (heights[:, -1].copy(), keys[:, -1].copy()),
        "south": (heights[0, :].copy(), keys[0, :].copy()),
        "north": (heights[-1, :].copy(), keys[-1, :].copy()),
    }


def compare_border(a: TileTerrain, b: TileTerrain, k: int) -> str | None:
    """The first point where tile `a` and its east or north neighbour `b` disagree on their
    shared border, or None."""
    if (b.i, b.j) == (a.i + 1, a.j):
        mine, theirs = a.borders["east"], b.borders["west"]
        points = [((a.i + 1) * k, a.j * k + n) for n in range(k + 1)]
    elif (b.i, b.j) == (a.i, a.j + 1):
        mine, theirs = a.borders["north"], b.borders["south"]
        points = [(a.i * k + n, (a.j + 1) * k) for n in range(k + 1)]
    else:
        raise CitybakeError(f"tiles ({a.i}, {a.j}) and ({b.i}, {b.j}) share no border")
    differ = np.flatnonzero((mine[0] != theirs[0]) | (mine[1] != theirs[1]))
    if not len(differ):
        return None
    n = int(differ[0])
    return (
        f"point I = {points[n][0]}, J = {points[n][1]}: height {int(mine[0][n])} and "
        f"{int(theirs[0][n])}, source {int(mine[1][n])} and {int(theirs[1][n])}"
    )


def tile_header(
    grid: TileGrid,
    i: int,
    j: int,
    settings: TerrainSettings,
    entries: list[dict[str, Any]],
    manifest: Mapping[str, Any],
) -> dict[str, Any]:
    """A terrain tile's header: nothing in it depends on the area it is baked for."""
    tile: dict[str, Any] = {"mode": grid.mode}
    if grid.mode == GRID:
        tile["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
    tile.update({"size_m": float(grid.size_m), "i": int(i), "j": int(j)})
    return {
        "system": grid.system(),
        "tile": tile,
        "extent_m": grid.extent_m(i, j),
        "box": grid.box(i, j),
        "cell_m": settings.cell_m,
        "height_unit_m": settings.height_unit_m,
        "block_m": float(grid.size_m),
        "sources": entries,
        "attribution": attribution_of(entries),
        "provider": {
            "name": manifest["provider"]["name"],
            "version": manifest["provider"]["version"],
            "fetched": manifest["date"],
        },
        "tool": {"name": "citybake", "version": __version__},
        "settings": {"cell_m": settings.cell_m, "height_unit_m": settings.height_unit_m},
    }


CellPoints = tuple[list[int], list[dict[str, Any] | None]]
"""The four grid points of an anchor cell, in the order (i, j), (i + 1, j), (i, j + 1),
(i + 1, j + 1): their heights in height units and their sources' header entries without
`points` (None for a point without data)."""

NO_TERRAIN: CellPoints = ([0, 0, 0, 0], [None, None, None, None])
"""The points of an anchor cell that no terrain tile holds and no fetch covers (that area's
terrain is not baked), told apart by identity: written as height 0 and source −1
(`citymap.terrain.NOT_BAKED`), which a reader takes as no anchor beyond; the terrain bake of
the tile that holds the cell fills them in."""


def without_terrain(points: CellPoints) -> bool:
    """Whether an anchor cell's points are those of a tile whose terrain is not baked."""
    return points is NO_TERRAIN


class HeldTerrain:
    """The grid points around anchor cells as the terrain tiles of a set or strip folder hold
    them: those of the tile whose closed square holds the cell, from `fresh` when this bake
    wrote it, else the folder's file. A tile is read when a cell asks for it; the last few
    read are kept."""

    KEEP = 16

    def __init__(
        self,
        folder: Path,
        mode: str,
        k: int,
        fresh: Mapping[tuple[int, int], Path] | None = None,
    ) -> None:
        self.folder = folder
        self.mode = mode
        self.k = k
        self.fresh = dict(fresh or {})
        self._read: OrderedDict[tuple[int, int], Any] = OrderedDict()

    def holder(self, cell: tuple[int, int]) -> tuple[int, int]:
        """The tile whose closed square holds a cell's four points."""
        return (cell[0] // self.k, cell[1] // self.k)

    def _tile(self, tile: tuple[int, int]) -> Any:
        if tile in self._read:
            self._read.move_to_end(tile)
            return self._read[tile]
        path = self.fresh.get(tile) or self.folder / relative_tile(
            self.mode, tile[0], tile[1], SUFFIX
        )
        terrain = None
        if path.is_file():
            try:
                terrain = read_terrain(path.read_bytes())
            except (OSError, CitymapError) as error:
                raise CliError(f"cannot read the terrain tile {path}: {error}") from error
        self._read[tile] = terrain
        if len(self._read) > self.KEEP:
            self._read.popitem(last=False)
        return terrain

    def points(self, cell: tuple[int, int]) -> CellPoints | None:
        """A cell's four points, or None when no terrain tile holds them."""
        terrain = self._tile(self.holder(cell))
        if terrain is None:
            return None
        i, j = cell
        i0, j0 = (int(v) for v in terrain.header["first_point"])
        listed = terrain.header["sources"]
        heights: list[int] = []
        entries: list[dict[str, Any] | None] = []
        for di, dj in ((0, 0), (1, 0), (0, 1), (1, 1)):
            heights.append(int(terrain.heights[j + dj - j0, i + di - i0]))
            source = int(terrain.sources[j + dj - j0, i + di - i0])
            entries.append(
                None
                if source == 0
                else {f: v for f, v in listed[source - 1].items() if f != "points"}
            )
        return heights, entries


@dataclass
class AnchorSample:
    """The four grid points of each anchor cell, four per cell in the order of
    `cell_points`: their heights, their sources as positions plus one in `keys` (the fetch's
    keys, then the keys that only points taken from other terrain tiles name, whose header
    entries are `entries`; −1 where no terrain is baked), for a Mapterhorn fetch the zoom-12
    tile of each point, and the cells that neither the fetch nor a terrain tile holds."""

    heights: np.ndarray
    sources: np.ndarray
    keys: list[str]
    entries: dict[str, dict[str, Any]]
    z12: np.ndarray | None
    without: list[tuple[int, int]]


def sample_anchor_points(
    fetch: Fetch,
    grid: TileGrid,
    cells: Sequence[tuple[int, int]],
    settings: TerrainSettings,
    held: HeldTerrain | None = None,
) -> AnchorSample:
    """The four grid points of each anchor cell, sampled as grid points are. A cell the fetch
    does not cover takes its points, with their sources, from the terrain tile that holds
    them (`held`); without one its points are those of a tile whose terrain is not baked
    (source −1, height 0), and the bake goes on."""
    from citybake_cli.anchors import cell_points

    keys = list(fetch.keys)
    entries: dict[str, dict[str, Any]] = {}
    without: list[tuple[int, int]] = []
    if not cells:
        empty = np.zeros(0, dtype=np.int64)
        return AnchorSample(empty, empty, keys, entries, None, without)
    pi, pj = cell_points(cells)

    def sampled(i: np.ndarray, j: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        result = sample_points(
            grid.tm.inverse,
            i,
            j,
            settings.cell_m,
            settings.height_unit_m,
            fetch.levels,
            fetch.coverage,
        )
        return np.asarray(result.heights, dtype=np.int64), np.asarray(result.sources, np.int64)

    try:
        heights, sources = sampled(pi, pj)
    except FetchTooSmall:
        parts_h: list[np.ndarray] = []
        parts_s: list[np.ndarray] = []
        for n, cell in enumerate(cells):
            try:
                h, s = sampled(pi[4 * n : 4 * n + 4], pj[4 * n : 4 * n + 4])
            except FetchTooSmall:
                copied = held.points(cell) if held is not None else None
                if copied is None:
                    without.append(cell)
                    h = np.zeros(4, dtype=np.int64)
                    s = np.full(4, NOT_BAKED, dtype=np.int64)
                    parts_h.append(h)
                    parts_s.append(s)
                    continue
                numbers: list[int] = []
                for entry in copied[1]:
                    if entry is None:
                        numbers.append(0)
                        continue
                    key = str(entry["key"])
                    if key not in keys:
                        # a source the fetch does not list: credited from the tile's header
                        keys.append(key)
                        entries[key] = entry
                    numbers.append(keys.index(key) + 1)
                h = np.array(copied[0], dtype=np.int64)
                s = np.array(numbers, dtype=np.int64)
            parts_h.append(h)
            parts_s.append(s)
        heights, sources = np.concatenate(parts_h), np.concatenate(parts_s)
    z12: np.ndarray | None = None
    if not fetch.gsi:
        lon, lat = grid.tm.inverse(
            pi.astype(np.float64) * settings.cell_m, pj.astype(np.float64) * settings.cell_m
        )
        z12 = zoom12_tiles(lon, lat).reshape(-1, 2)
    return AnchorSample(heights, sources, keys, entries, z12, without)


def anchor_fields(
    cells: Sequence[tuple[int, int]], heights: np.ndarray, local: np.ndarray
) -> dict[str, list[int]]:
    """The terrain header's `anchor_cells`, `anchor_heights` and `anchor_sources`, or none
    without an anchor."""
    if not cells:
        return {}
    return {
        "anchor_cells": [int(v) for c in cells for v in c],
        "anchor_heights": [int(v) for v in heights.tolist()],
        "anchor_sources": [int(v) for v in local.tolist()],
    }


def bake_chunk_tiles(
    fetch: Fetch,
    grid: TileGrid,
    tiles: Sequence[tuple[int, int]],
    settings: TerrainSettings,
    table: dict[str, dict[str, Any]],
    figures: dict[str, Any],
    anchors: Mapping[tuple[int, int], Sequence[tuple[int, int]]] | None = None,
    held: HeldTerrain | None = None,
) -> list[TileTerrain]:
    """The terrain tiles of one chunk: every grid point of the chunk's tiles sampled once,
    then each tile's closed square cut out, credited and encoded; with the four grid points
    around each anchor of the city tile beside it (`anchors`, its cells per tile in the
    order of its `cut_anchors`), sampled as grid points are, or taken with their sources from
    the terrain tile that holds them where the fetch does not cover them (`held`), or without
    data where neither does."""
    anchors = anchors or {}
    k = tile_points(float(grid.size_m), settings.cell_m)
    i0 = min(i for i, _ in tiles)
    i1 = max(i for i, _ in tiles)
    j0 = min(j for _, j in tiles)
    j1 = max(j for _, j in tiles)
    nx = (i1 - i0 + 1) * k + 1
    ny = (j1 - j0 + 1) * k + 1
    big_i = np.tile(np.arange(i0 * k, i0 * k + nx, dtype=np.int64), ny)
    big_j = np.repeat(np.arange(j0 * k, j0 * k + ny, dtype=np.int64), nx)
    try:
        result = sample_points(
            grid.tm.inverse,
            big_i,
            big_j,
            settings.cell_m,
            settings.height_unit_m,
            fetch.levels,
            fetch.coverage,
        )
    except FetchTooSmall as error:
        raise CliError(
            f"the tiles reach past the terrain fetch in {fetch.folder} ({error}); run "
            "`citybake fetch-terrain <area> --force`"
        ) from error
    level_points: dict[str, int] = result.figures["points_by_level"]  # pyright: ignore[reportAssignmentType]
    level_tiles: dict[str, int] = result.figures["tiles_loaded"]  # pyright: ignore[reportAssignmentType]
    for name, count in level_points.items():
        by_level = figures.setdefault("points_by_level", {})
        by_level[name] = by_level.get(name, 0) + count
    for name, count in level_tiles.items():
        loaded = figures.setdefault("tiles_loaded", {})
        loaded[name] = loaded.get(name, 0) + count
    by_source: dict[str, dict[int, int]] = result.figures["points_by_level_and_source"]  # pyright: ignore[reportAssignmentType]
    for name, found in by_source.items():
        for number, count in found.items():
            mine = figures.setdefault("source_levels", {}).setdefault(fetch.keys[number - 1], {})
            mine[name] = mine.get(name, 0) + count
    figures["tiles_held_at_most"] = max(
        figures.get("tiles_held_at_most", 0), result.figures["tiles_held_at_most"]
    )
    heights = result.heights.reshape(ny, nx)
    sources = result.sources.reshape(ny, nx)
    z12: np.ndarray | None = None
    if not fetch.gsi:
        lon, lat = grid.tm.inverse(
            big_i.astype(np.float64) * settings.cell_m, big_j.astype(np.float64) * settings.cell_m
        )
        z12 = zoom12_tiles(lon, lat).reshape(ny, nx, 2)
    # the anchors of the chunk's city tiles: their four grid points each, sampled once
    order = [(i, j) for i, j in tiles if anchors.get((i, j))]
    all_cells = [c for tile in order for c in anchors[tile]]
    sample = sample_anchor_points(fetch, grid, all_cells, settings, held)
    a_heights, a_sources, a_z12 = sample.heights, sample.sources, sample.z12
    all_keys = sample.keys  # the fetch's keys, then those only copied anchor points name
    if sample.without:
        figures.setdefault("anchors_without_terrain", []).extend(sample.without)
    first_of: dict[tuple[int, int], int] = {}
    start = 0
    for tile in order:
        first_of[tile] = start
        start += 4 * len(anchors[tile])
    if all_cells:
        figures["anchor_points"] = figures.get("anchor_points", 0) + 4 * len(all_cells)
    out: list[TileTerrain] = []
    for i, j in tiles:
        rows = slice((j - j0) * k, (j - j0) * k + k + 1)
        cols = slice((i - i0) * k, (i - i0) * k + k + 1)
        h = heights[rows, cols]
        s = sources[rows, cols]
        tile_cells = list(anchors.get((i, j), []))
        span = slice(first_of.get((i, j), 0), first_of.get((i, j), 0) + 4 * len(tile_cells))
        ah, asrc = a_heights[span], a_sources[span]
        if fetch.gsi:
            used = sorted({int(v) for v in np.unique(s) if v > 0} | {int(v) for v in asrc if v > 0})
            keys = [all_keys[v - 1] for v in used]
        else:
            assert z12 is not None
            cells = np.unique(z12[rows, cols].reshape(-1, 2), axis=0)
            named = {key for x, y in cells for key in fetch.listed.get((int(x), int(y)), [])}
            if tile_cells and a_z12 is not None:
                for x, y in np.unique(a_z12[span], axis=0).tolist():
                    named.update(fetch.listed.get((int(x), int(y)), []))
            # an anchor's points taken from another terrain tile name their own sources
            named.update(all_keys[int(v) - 1] for v in asrc.tolist() if v > 0)
            keys = [key for key in all_keys if key in named]
        remap = np.zeros(len(all_keys) + 1, dtype=np.int64)
        for position, key in enumerate(keys, start=1):
            remap[all_keys.index(key) + 1] = position
        local = remap[s]
        entries = [
            dict(sample.entries[key])
            if key in sample.entries
            else source_entry(table, fetch.manifest, key)
            for key in keys
        ]
        header = tile_header(grid, i, j, settings, entries, fetch.manifest)
        # an anchor where no terrain is baked keeps its source −1
        header.update(
            anchor_fields(tile_cells, ah, np.where(asrc < 0, asrc, remap[np.maximum(asrc, 0)]))
        )
        try:
            data = terrain_bytes(header, h, local, zstd_level=settings.zstd_level)
        except CitymapError as error:
            raise CliError(f"terrain tile ({i}, {j}): {error}") from error
        out.append(TileTerrain(i, j, data, header, _borders(h, s)))
    return out


# ------------------------------------------------------------- spacing finer than the data

SOURCE_RULE = (
    "a Mapterhorn point takes the finest source its zoom-12 tile lists, so where a fine "
    "source covers only part of such a tile the coarse part is not named"
)


def finer_than_data(
    fetch: Fetch,
    settings: TerrainSettings,
    table: dict[str, dict[str, Any]],
    points: Mapping[str, int],
    source_levels: Mapping[str, Mapping[str, int]],
) -> list[dict[str, Any]]:
    """The sources that gave grid points and are coarser than `cell_m`: a source whose
    resolution is, or whose coarsest fetched tile a point of it was sampled from has a pixel
    (at the latitude of the fetched region nearest the equator) that is. Per source its
    resolution, that pixel (None where no tile is known), its points, whether a terrain fetch
    made now would ask for a finer zoom than the stored tiles hold and would give finer tiles
    than the source's own resolution, and whether the current settings set the zoom by hand;
    for Mapterhorn also the zoom held, the zoom the settings give now and the rule's."""
    manifest = fetch.manifest
    region = manifest.get("region")
    lat = nearest_equator(float(region[1]), float(region[3])) if region else 0.0
    level_of = {level.name: level for level in fetch.levels}
    held = None if fetch.gsi else held_zoom(manifest)
    now = None if fetch.gsi else zoom_now(manifest, settings)
    found: list[dict[str, Any]] = []
    for key in sorted(points):
        count = int(points[key])
        if count <= 0:
            continue
        resolution = float(source_entry(table, manifest, key).get("resolution_m") or 0.0)
        pixels = [
            pixel_m(level_of[name].zoom, lat, level_of[name].tile_px)
            for name in source_levels.get(key, {})
            if name in level_of
        ]
        pixel = max(pixels) if pixels else None
        if not (resolution > settings.cell_m or (pixel is not None and pixel > settings.cell_m)):
            continue
        finer = (
            now is not None
            and held is not None
            and now.asked > held
            and pixel is not None
            and pixel > resolution
        )
        entry: dict[str, Any] = {
            "source": key,
            "resolution_m": resolution,
            "pixel_m": pixel,
            "points": count,
            "new_fetch_finer": finer,
            "zoom_by_hand": bool(now is not None and now.by_hand),
        }
        if now is not None:
            entry.update(
                zoom_held=held, zoom_now=now.asked, zoom_rule=now.rule, source_rule=SOURCE_RULE
            )
        found.append(entry)
    return found


def finer_than_data_lines(
    area_key: str, cell_m: float, entries: Sequence[Mapping[str, Any]]
) -> list[str]:
    """One warning line per source of `finer_than_data`."""
    lines: list[str] = []
    for entry in entries:
        pixel = entry["pixel_m"]
        tiles = "" if pixel is None else f", tiles of {pixel:.2f} m"
        line = (
            f"{area_key}: {entry['points']} points from {entry['source']} "
            f"({entry['resolution_m']:g} m{tiles}) are coarser than grid.cell_m {cell_m:g} m"
        )
        if entry["new_fetch_finer"]:
            hand = " (set by hand)" if entry["zoom_by_hand"] else ""
            line += (
                f"; `citybake fetch-terrain {area_key} --force` would fetch zoom "
                f"{entry['zoom_now']}{hand}"
            )
        elif (
            entry["zoom_by_hand"]
            and entry.get("zoom_rule") is not None
            and entry.get("zoom_held") is not None
            and entry["zoom_rule"] > entry["zoom_held"]
            and pixel is not None
            and pixel > entry["resolution_m"]
        ):
            line += (
                f"; zoom {entry['zoom_held']} is set by hand, the rule gives {entry['zoom_rule']}"
            )
        lines.append(line)
    return lines


def warn(line: str) -> None:
    """A warning on standard error; the bake goes on."""
    print(f"citybake: warning: {line}", file=sys.stderr, flush=True)


# --------------------------------------------------------------------- set and index


def common_fields(grid: TileGrid, bake: BakeSettings) -> dict[str, Any]:
    """The fields of an index common to every part (as the city bake writes them)."""
    fields: dict[str, Any] = {"mode": grid.mode, "system": grid.system()}
    if grid.mode == "point":
        fields["anchor"] = [grid.tm.lon0, grid.tm.lat0]
    else:
        fields["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
    fields["size_m"] = bake.tiles.size_m
    fields["unit_m"] = bake.unit_m
    return fields


FIELD_NAMES = {
    "mode": "the tile mode (mode)",
    "anchor": "the anchor (anchor)",
    "strip": "the strip (strip)",
    "size_m": "the tile edge (size_m)",
    "unit_m": "the coordinate unit (unit_m)",
    "system": "the coordinate system (system)",
}


def check_common(folder: Path, index: Mapping[str, Any] | None, common: Mapping[str, Any]) -> None:
    """Stop when the folder's index was written for other tiles, naming the field."""
    if index is None:
        return
    for name in COMMON_FIELDS:
        if name in index and name in common and index[name] != common[name]:
            raise CliError(
                f"the index {folder / INDEX} was written for {FIELD_NAMES[name]} "
                f"{json.dumps(index[name], sort_keys=True)}, and this terrain bake has "
                f"{json.dumps(common[name], sort_keys=True)}; bake with the same [tiles] "
                "settings or move the set away"
            )


def part_identity(manifest: Mapping[str, Any], settings: TerrainSettings) -> dict[str, Any]:
    """What every terrain tile of one strip must share."""
    return {
        "provider": {
            "name": manifest["provider"]["name"],
            "version": manifest["provider"]["version"],
            "fetched": manifest["date"],
        },
        "cell_m": settings.cell_m,
        "height_unit_m": settings.height_unit_m,
        "settings": settings.grid(),
        "tool": {"name": "citybake", "version": __version__},
    }


IDENTITY_NAMES = {
    "provider": "provider, provider version or fetch date",
    "cell_m": "spacing (cell_m)",
    "height_unit_m": "height unit (height_unit_m)",
    "settings": "terrain settings",
    "tool": "tool version",
}


def check_identity(folder: Path, part: Mapping[str, Any], mine: Mapping[str, Any]) -> None:
    """Stop when a strip already holds terrain tiles made otherwise, naming the field."""
    for name, value in mine.items():
        if part.get(name) != value:
            if name == "provider" and isinstance(part.get(name), dict):
                for sub, what in (
                    ("fetched", "fetch date"),
                    ("version", "provider version"),
                    ("name", "provider"),
                ):
                    if part[name].get(sub) != value.get(sub):
                        raise CliError(
                            f"the folder {folder} holds terrain tiles with the {what} "
                            f"{part[name].get(sub)!r}, and this bake has {value.get(sub)!r}; a "
                            "strip holds terrain tiles of one fetch, settings and tool only"
                        )
            raise CliError(
                f"the folder {folder} holds terrain tiles with another {IDENTITY_NAMES[name]} "
                f"({json.dumps(part.get(name), sort_keys=True)}, this bake "
                f"{json.dumps(value, sort_keys=True)}); a strip holds terrain tiles of one "
                "fetch, settings and tool only"
            )


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@dataclass
class SetCounts:
    """Points of a set's terrain tiles, each counted once."""

    by_source: dict[str, int] = field(default_factory=dict)
    without_data: int = 0
    total: int = 0
    lowest: float | None = None
    highest: float | None = None


def count_tiles(
    folder: Path, mode: str, tiles: Sequence[tuple[int, int]], k: int
) -> tuple[SetCounts, dict[tuple[int, int], dict[str, Any]], dict[str, dict[str, Any]]]:
    """Read the terrain tiles of a set or strip back and count every point once; per tile
    its own figures for the index (points it counts per source key, without data), and the
    header entry of every source the tiles list."""
    present = set(tiles)
    counts = SetCounts()
    per_tile: dict[tuple[int, int], dict[str, Any]] = {}
    sources: dict[str, dict[str, Any]] = {}
    for i, j in sorted(tiles, key=lambda t: (t[1], t[0])):
        terrain = read_terrain(folder / relative_tile(mode, i, j, SUFFIX))
        mask = owned_mask(i, j, k, present)
        own_sources = terrain.sources[mask]
        keys = [s["key"] for s in terrain.header["sources"]]
        figures: dict[str, Any] = {"points": {}, "without_data": int((own_sources == 0).sum())}
        for position, key in enumerate(keys, start=1):
            n = int((own_sources == position).sum())
            figures["points"][key] = n
            counts.by_source[key] = counts.by_source.get(key, 0) + n
        for source in terrain.header["sources"]:
            sources.setdefault(source["key"], {f: v for f, v in source.items() if f != "points"})
        counts.without_data += figures["without_data"]
        counts.total += int(mask.sum())
        unit = float(terrain.header["height_unit_m"])
        held = terrain.heights[mask & (terrain.sources > 0)]
        if held.size:
            low, high = float(held.min()) * unit, float(held.max()) * unit
            counts.lowest = low if counts.lowest is None else min(counts.lowest, low)
            counts.highest = high if counts.highest is None else max(counts.highest, high)
        per_tile[(i, j)] = figures
    return counts, per_tile, sources


def ordered_sources(
    table: dict[str, dict[str, Any]], sources: Mapping[str, Mapping[str, Any]]
) -> list[dict[str, Any]]:
    """Sources in the table's order."""
    keys = sorted(sources, key=lambda k: (table_entry(table, k)[0], k))
    return [dict(sources[k]) for k in keys]


def set_notice_text(
    folder_name: str,
    part: Mapping[str, Any],
    counts: SetCounts,
    sources: Sequence[Mapping[str, Any]],
    common: Mapping[str, Any],
    boxes: Mapping[str, Sequence[float]],
    tool_source: str,
    table: dict[str, dict[str, Any]],
    table_read: str,
    joined_file: str | None = None,
    outside: int = 0,
) -> str:
    """The terrain notice of a set or strip (or, with `joined_file`, of a joined file)."""
    title = joined_file or f"the terrain tiles of {folder_name}"
    system = common["system"]
    lines = [
        f"NOTICE for {title}",
        "",
        "These files hold ground heights only, taken from the elevation sources below; they",
        "hold no Overture or OpenStreetMap data. Each source keeps its own licence. Hand them",
        "on with this notice next to them.",
        "",
        "Credit line:",
        str(part["attribution"]),
        "",
        "Sources, with the grid points each one gave (each point counted once):",
    ]
    for source in sources:
        _, entry = table_entry(table, str(source["key"]))
        lines.append(f"- {source['key']}: {source['name']} ({source['producer']})")
        lines.append(f"  licence: {source['licence']}")
        lines.append(
            f"  kind: {source['kind']}; datum: {source['datum']}; "
            f"points: {counts.by_source.get(str(source['key']), 0)}"
        )
        lines.append(f"  credit: {source['credit']}")
        if entry.get("duties"):
            lines.append(f"  also: {entry['duties']}")
        if entry.get("listed"):
            lines.append(
                "  credited from the provider's listing of its sources; the table of credits "
                "has no entry for it"
            )
            continue
        own_date = f" (read on {entry['read']})" if entry.get("read") else ""
        lines.append(f"  worded after: {entry['page']}{own_date}")
    provider = part["provider"]
    lines += [
        f"- points without data (height 0): {counts.without_data}",
        f"- points in all: {counts.total}",
    ]
    if outside:
        lines.append(
            f"- points of the joined grid that no tile holds (height 0, no source): {outside}"
        )
    lines += [
        "",
        f"Provider: {provider['name']}"
        + (f" {provider['version']}" if provider["version"] else ""),
        f"Fetched: {provider['fetched']}",
    ]
    if common["mode"] == "point":
        lines.append(
            f"Tiles: point mode, edge {float(common['size_m']):g} m, counted from the anchor "
            f"{system['longitude_of_origin']}, {system['latitude_of_origin']} (degrees) in its "
            f"transverse Mercator on {system['ellipsoid']}"
        )
    else:
        lines.append(
            f"Tiles: grid mode, strip {common['strip']}, edge {float(common['size_m']):g} m, in "
            f"the transverse Mercator of central meridian {system['longitude_of_origin']} "
            f"(degrees) on {system['ellipsoid']}"
        )
    lines.append(f"Grid: every {float(part['cell_m']):g} m from the system's origin")
    for key, box in sorted(boxes.items()):
        lines.append(
            f"Box of area {key} (west, south, east, north, degrees): "
            + ", ".join(f"{float(v)}" for v in box)
        )
    dated = any(table_entry(table, str(s["key"]))[1].get("read") for s in sources)
    lines += [
        "",
        "How these files were made:",
        f"- tool: citybake {part['tool']['version']}; its source: {tool_source or 'not stated'}",
        f"- settings: {json.dumps(part['settings'], sort_keys=True)}",
        f"- credits worded after the pages above, read on {table_read}"
        + (", or on the date a source gives" if dated else ""),
        "",
    ]
    return "\n".join(lines)


def _area_box(area: Area) -> list[float]:
    return [float(v) for v in area.box.as_list()]


def city_tile_anchors(
    folder: Path,
    mode: str,
    tiles: Sequence[tuple[int, int]],
    settings: TerrainSettings,
    bake: BakeSettings,
) -> dict[tuple[int, int], list[tuple[int, int]]]:
    """The anchor cells of each city tile of `tiles` that lies in the set or strip folder,
    in the order of its `cut_anchors`; a tile without a city file (removed after a join)
    holds none."""
    from citybake_cli.anchors import anchor_cells, cell_units, read_anchor_points

    cell = cell_units(settings.cell_m, bake.unit_m)
    out: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for i, j in tiles:
        path = folder / relative_tile(mode, i, j, CITY)
        if path.is_file():
            cells = anchor_cells(read_anchor_points(path), cell)
            if cells:
                out[(i, j)] = cells
    return out


def header_anchor_points(header: Mapping[str, Any]) -> dict[tuple[int, int], CellPoints]:
    """The anchor points a terrain header holds, by cell, their sources as header entries;
    `NO_TERRAIN` for an anchor whose terrain is not baked (sources −1)."""
    cells = header.get("anchor_cells") or []
    heights = header.get("anchor_heights") or []
    local = header.get("anchor_sources") or []
    listed = header.get("sources") or []
    out: dict[tuple[int, int], CellPoints] = {}
    for n in range(len(cells) // 2):
        cell = (int(cells[2 * n]), int(cells[2 * n + 1]))
        if int(local[4 * n]) == NOT_BAKED:
            out.setdefault(cell, NO_TERRAIN)
            continue
        entries: list[dict[str, Any] | None] = [
            None if int(s) == 0 else {f: v for f, v in listed[int(s) - 1].items() if f != "points"}
            for s in local[4 * n : 4 * n + 4]
        ]
        out.setdefault(cell, ([int(v) for v in heights[4 * n : 4 * n + 4]], entries))
    return out


def anchor_header_changes(
    header: Mapping[str, Any],
    cells: Sequence[tuple[int, int]],
    held: HeldTerrain,
    retake: Callable[[tuple[int, int]], bool] = lambda _: False,
) -> tuple[dict[str, Any] | None, list[tuple[int, int]]]:
    """The header fields that make a terrain tile answer its city tile's anchor cells
    (`cells`, in the order of its `cut_anchors`), None when it already does; and the cells
    that no terrain tile holds. A cell keeps the points the header holds for it, unless
    `retake` asks for it or its terrain was not baked; else it takes those of the terrain
    tile holding it (`held`), else four points of source −1 at height 0. A source only the
    new points name is listed after the header's, with `points` 0, so that the grid's
    sources keep their numbers and the bytes before the footer stay."""
    old = header_anchor_points(header)
    sources: list[dict[str, Any]] = [dict(s) for s in header["sources"]]
    keys = [str(s["key"]) for s in sources]
    taken: dict[tuple[int, int], CellPoints] = {}
    missing: list[tuple[int, int]] = []
    heights: list[int] = []
    numbers: list[int] = []
    for cell in cells:
        if cell not in taken:
            got = old.get(cell)
            if got is None or retake(cell) or without_terrain(got):
                got = held.points(cell)
                if got is None:
                    got = NO_TERRAIN
                    missing.append(cell)
            taken[cell] = got
        if without_terrain(taken[cell]):
            heights += [0, 0, 0, 0]
            numbers += [NOT_BAKED] * 4
            continue
        for height, entry in zip(*taken[cell], strict=True):
            heights.append(height)
            if entry is None:
                numbers.append(0)
                continue
            key = str(entry["key"])
            if key not in keys:
                sources.append({**entry, "points": 0})
                keys.append(key)
            numbers.append(keys.index(key) + 1)
    new: dict[str, Any] = {
        "anchor_cells": [int(v) for c in cells for v in c] or None,
        "anchor_heights": heights or None,
        "anchor_sources": numbers or None,
    }
    if len(sources) == len(header["sources"]) and all(
        header.get(name) == value for name, value in new.items()
    ):
        return None, missing
    return {**new, "sources": sources, "attribution": attribution_of(sources)}, missing


def _rewritten(path: Path, data: bytes, changes: Mapping[str, Any]) -> bytes:
    """A terrain tile's bytes with its header's anchors changed, read back."""
    from citymap.terrain import HEADER_KEY as TERRAIN_KEY

    try:
        new = rewrite_header(data, changes, TERRAIN_KEY)
        read_terrain(new)
    except CitymapError as error:
        raise CliError(f"terrain tile {path}: its anchors cannot be written: {error}") from error
    return new


def refresh_other_tiles(
    folder: Path,
    partial: Path,
    mode: str,
    k: int,
    tiles: Sequence[tuple[int, int]],
    settings: TerrainSettings,
    bake: BakeSettings,
) -> tuple[list[tuple[int, int]], list[tuple[int, int]]]:
    """The last step of a terrain bake in a strip: the terrain tiles of other areas whose city
    tile's anchors they no longer answer (a neighbour's city bake completed those tiles'
    seams), or which hold an anchor in a tile this bake wrote (`tiles`, in `partial`), whose
    points they take again from it; their header alone written again into `partial`.
    Returns the tiles written and the anchor cells of the strip that no terrain tile holds."""
    from citybake_cli.anchors import anchor_cells, cell_units, read_anchor_points
    from citymap.terrain import HEADER_KEY as TERRAIN_KEY

    unit = cell_units(settings.cell_m, bake.unit_m)
    mine = set(tiles)
    held = HeldTerrain(
        folder, mode, k, {(i, j): partial / relative_tile(mode, i, j, SUFFIX) for i, j in mine}
    )
    out: list[tuple[int, int]] = []
    without: list[tuple[int, int]] = []
    for path in sorted(tiles_folder(folder, mode).glob("*" + SUFFIX)):
        i, j = (int(v) for v in path.name.removesuffix(SUFFIX).split("_"))
        if (i, j) in mine:
            continue
        city = folder / relative_tile(mode, i, j, CITY)
        cells = anchor_cells(read_anchor_points(city), unit) if city.is_file() else []
        data = path.read_bytes()
        header, _ = file_header(data, TERRAIN_KEY)
        changes, missing = anchor_header_changes(
            header, cells, held, lambda cell: held.holder(cell) in mine
        )
        without += missing
        if changes is None:
            continue
        (partial / relative_tile(mode, i, j, SUFFIX)).write_bytes(_rewritten(path, data, changes))
        out.append((i, j))
    return out, without


def answer_city_tiles(
    folder: Path, mode: str, city_tiles: Mapping[tuple[int, int], Path], unit_m: float, out: Path
) -> dict[tuple[int, int], bytes]:
    """The last step of a city bake: the terrain tile beside each of `city_tiles` (the new
    city file of each tile), where the folder holds one that no longer answers that city
    file's anchors, its header alone written again into `out`, the anchors' points taken from
    the folder's terrain tiles, or as not baked (source −1) where none holds them. Returns
    the new bytes
    by tile."""
    from citybake_cli.anchors import anchor_cells, cell_units, read_anchor_points
    from citymap.terrain import HEADER_KEY as TERRAIN_KEY

    written: dict[tuple[int, int], bytes] = {}
    held: HeldTerrain | None = None
    for (i, j), city in sorted(city_tiles.items(), key=lambda t: (t[0][1], t[0][0])):
        path = folder / relative_tile(mode, i, j, SUFFIX)
        if not path.is_file():
            continue
        data = path.read_bytes()
        header, _ = file_header(data, TERRAIN_KEY)
        cell_m = float(header["cell_m"])
        if held is None:
            held = HeldTerrain(folder, mode, tile_points(float(header["tile"]["size_m"]), cell_m))
        cells = anchor_cells(read_anchor_points(city), cell_units(cell_m, unit_m))
        changes, _ = anchor_header_changes(header, cells, held)
        if changes is None:
            continue
        new = _rewritten(path, data, changes)
        target = out / relative_tile(mode, i, j, SUFFIX)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(new)
        written[(i, j)] = new
    return written


def terrain_part_after_headers(
    folder: Path,
    index: Mapping[str, Any],
    written: Mapping[tuple[int, int], bytes],
    tool_source: str,
) -> tuple[dict[str, Any], str | None]:
    """The terrain part of a folder's index once the headers of some of its tiles were
    written again (`written`, their new bytes): their entries' size, SHA-256 and credit; and
    when one of them lists a source more, that source in its entry's point counts with 0, the
    part's credit line from the sources of every tile, and the terrain notice's new text
    (else None)."""
    from citymap.terrain import HEADER_KEY as TERRAIN_KEY

    part: dict[str, Any] = dict(index[TERRAIN_PART])
    entries = [dict(e) for e in part.get("tiles", [])]
    grew = False
    for entry in entries:
        data = written.get((int(entry["i"]), int(entry["j"])))
        if data is None:
            continue
        header, _ = file_header(data, TERRAIN_KEY)
        entry["bytes"] = len(data)
        entry["sha256"] = _sha256(data)
        entry["credit"] = header["attribution"]
        points = dict(entry["points"])
        for source in header["sources"]:
            if source["key"] not in points:
                points[source["key"]] = 0
                grew = True
        entry["points"] = points
    part["tiles"] = entries
    if not grew:
        return part, None
    table, table_read = load_source_table()
    sources: dict[str, dict[str, Any]] = {}
    counts = SetCounts()
    for entry in entries:
        data = written.get((int(entry["i"]), int(entry["j"])))
        header, _ = file_header(
            data if data is not None else (folder / entry["file"]).read_bytes(), TERRAIN_KEY
        )
        for source in header["sources"]:
            sources.setdefault(source["key"], {f: v for f, v in source.items() if f != "points"})
        for key, n in entry["points"].items():
            counts.by_source[key] = counts.by_source.get(key, 0) + int(n)
        counts.without_data += int(entry["without_data"])
        counts.total += sum(int(n) for n in entry["points"].values()) + int(entry["without_data"])
    listed = ordered_sources(table, sources)
    part["attribution"] = attribution_of(listed)
    common = {
        name: index[name]
        for name in ("mode", "system", "strip", "anchor", "size_m")
        if name in index
    }
    if common["mode"] == "point":
        name, boxes = folder.name, {part["area"]["key"]: part["area"]["box"]}
    else:
        name = f"strip {common['strip']}"
        boxes = {key: area["box"] for key, area in part.get("areas", {}).items()}
    notice = set_notice_text(
        name, part, counts, listed, common, boxes, tool_source, table, table_read
    )
    return part, notice


def has_city_files(
    baked: Path, key: str, found: Sequence[tuple[TileGrid, Sequence[tuple[int, int]]]]
) -> bool:
    """Whether an area has city tiles or its joined city file in the output folder."""
    if (baked / f"{key}{CITY}").is_file():
        return True
    for grid, tiles in found:
        mode = grid.mode
        folder = (
            set_folder(baked, key) if mode == "point" else strip_folder(baked, int(grid.strip))  # pyright: ignore[reportArgumentType]
        )
        if any((folder / relative_tile(mode, i, j, CITY)).is_file() for i, j in tiles):
            return True
    return False


def bake_grid_tiles(
    area: Area,
    grid: TileGrid,
    tiles: Sequence[tuple[int, int]],
    fetch: Fetch,
    settings: TerrainSettings,
    bake: BakeSettings,
    table: dict[str, dict[str, Any]],
    table_read: str,
    baked: Path,
    log: Callable[[str], None],
    chunk: int | None = None,
) -> dict[str, Any]:
    """Bake the terrain tiles of one grid (the point set or one strip) of an area into its
    folder; return the report."""
    started = time.perf_counter()
    k = tile_points(float(grid.size_m), settings.cell_m)
    mode = grid.mode
    strip = int(grid.strip) if grid.strip is not None else 0
    folder = set_folder(baked, area.key) if mode == "point" else strip_folder(baked, strip)
    common = common_fields(grid, bake)
    index = read_index(folder)
    check_common(folder, index, common)
    identity = part_identity(fetch.manifest, settings)
    old_part: dict[str, Any] = dict((index or {}).get(TERRAIN_PART) or {})
    if mode == GRID and old_part:
        check_identity(folder, old_part, identity)
    partial = folder / PARTIAL
    if partial.exists():
        shutil.rmtree(partial)
    target = tiles_folder(folder, mode)
    (partial / TILES if mode == "point" else partial).mkdir(parents=True)
    figures: dict[str, Any] = {}
    steps = {"sample and encode": 0.0, "write": 0.0, "compare borders": 0.0}
    done: dict[tuple[int, int], TileTerrain] = {}
    seen: set[tuple[tuple[int, int], tuple[int, int]]] = set()
    compared = 0
    chunks = chunks_of(grid, list(tiles), chunk or bake.tiles.chunk)
    anchors = city_tile_anchors(folder, mode, tiles, settings, bake)
    # an anchor the fetch does not cover (in a strip, in another area's tile): its points
    # from the terrain tile of the strip that holds them, else as not baked (source −1)
    around = HeldTerrain(folder, mode, k) if mode == GRID else None
    without: list[tuple[int, int]] = []

    try:
        for number, piece in enumerate(chunks):
            clock = time.perf_counter()
            baked_tiles = bake_chunk_tiles(
                fetch,
                grid,
                piece.tiles,
                settings,
                table,
                figures,
                anchors,
                around,
            )
            steps["sample and encode"] += time.perf_counter() - clock
            clock = time.perf_counter()
            for tile in baked_tiles:
                path = partial / relative_tile(mode, tile.i, tile.j, SUFFIX)
                path.write_bytes(tile.data)
            steps["write"] += time.perf_counter() - clock
            clock = time.perf_counter()
            for tile in baked_tiles:
                done[(tile.i, tile.j)] = tile
            for tile in baked_tiles:
                for di, dj in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    other = done.get((tile.i + di, tile.j + dj))
                    if other is None:
                        continue
                    a, b = (other, tile) if di < 0 or dj < 0 else (tile, other)
                    pair = ((a.i, a.j), (b.i, b.j))
                    if pair in seen:
                        continue
                    seen.add(pair)
                    problem = compare_border(a, b, k)
                    compared += 1
                    if problem is not None:
                        raise CliError(
                            f"terrain tiles ({a.i}, {a.j}) and ({b.i}, {b.j}) disagree on "
                            f"their shared border at {problem}; nothing was written"
                        )
            # the borders of a tile are kept; its bytes are not
            for tile in baked_tiles:
                tile.data = b""
            steps["compare borders"] += time.perf_counter() - clock
            log(
                f"{area.key}: terrain chunk {number + 1} of {len(chunks)}, {len(piece.tiles)} tiles"
            )
        without += figures.get("anchors_without_terrain", [])
        # the last step, in a strip: the terrain tiles of other areas whose city tiles' seams
        # changed, or whose anchors lie in this bake's tiles
        refreshed: list[tuple[int, int]] = []
        if mode == GRID:
            refreshed, others_without = refresh_other_tiles(
                folder, partial, mode, k, tiles, settings, bake
            )
            without += others_without
        # into place: the area's terrain tiles replace those of an earlier bake
        target.mkdir(parents=True, exist_ok=True)
        if mode == "point":
            for old in sorted(target.glob("*" + SUFFIX)):
                old.unlink()
        for i, j in [*tiles, *refreshed]:
            name = tile_stem(i, j) + SUFFIX
            os.replace(
                (partial / TILES / name) if mode == "point" else (partial / name), target / name
            )
    finally:
        shutil.rmtree(partial, ignore_errors=True)
    # the tiles the folder now holds: in grid mode those of other areas too
    held: dict[tuple[int, int], dict[str, Any]] = {}
    areas_part: dict[str, Any] = {}
    if mode == GRID and old_part:
        for entry in old_part.get("tiles", []):
            held[(int(entry["i"]), int(entry["j"]))] = dict(entry)
        areas_part = dict(old_part.get("areas") or {})
    for i, j in tiles:
        held[(i, j)] = {"i": i, "j": j}
    clock = time.perf_counter()
    counts, per_tile, sources = count_tiles(folder, mode, list(held), k)
    steps["count"] = time.perf_counter() - clock
    entries: list[dict[str, Any]] = []
    sizes: list[int] = []
    for i, j in sorted(held, key=lambda t: (t[1], t[0])):
        path = folder / relative_tile(mode, i, j, SUFFIX)
        data = path.read_bytes()
        header = read_terrain(data).header
        sizes.append(len(data))
        entries.append(
            {
                "i": i,
                "j": j,
                "file": relative_tile(mode, i, j, SUFFIX),
                "bytes": len(data),
                "sha256": _sha256(data),
                "points": per_tile[(i, j)]["points"],
                "without_data": per_tile[(i, j)]["without_data"],
                "credit": header["attribution"],
            }
        )
    listed = ordered_sources(table, sources)
    part: dict[str, Any] = {
        **identity,
        "attribution": attribution_of(listed),
        "tiles": entries,
    }
    own = {"name": area.name, "box": _area_box(area), "tiles": [[i, j] for i, j in tiles]}
    if mode == "point":
        part["area"] = {"key": area.key, **own}
        boxes = {area.key: own["box"]}
    else:
        areas_part[area.key] = own
        part["areas"] = dict(sorted(areas_part.items()))
        boxes = {key: entry["box"] for key, entry in part["areas"].items()}
    new_index = {**{k: v for k, v in (index or {}).items()}, **common, TERRAIN_PART: part}
    tool_source = bake.tool_source
    notice = set_notice_text(
        folder.name if mode == "point" else f"strip {grid.strip}",
        part,
        counts,
        listed,
        common,
        boxes,
        tool_source,
        table,
        table_read,
    )
    finer = finer_than_data(
        fetch, settings, table, counts.by_source, figures.get("source_levels", {})
    )
    report: dict[str, Any] = {
        "area": area.key,
        "mode": mode,
        "provider": identity["provider"],
        "tool": identity["tool"],
        "settings": {"terrain": settings.as_dict(), "tiles": bake.tiles.as_dict()},
        "tiles": len(tiles),
        "tiles_in_folder": len(held),
        "chunks": len(chunks),
        "points": {
            "total": counts.total,
            "by_source": dict(sorted(counts.by_source.items())),
            "without_data": counts.without_data,
            "by_level": figures.get("points_by_level", {}),
            # the four grid points sampled for each anchor beyond a cut of the city tiles
            "around_anchors": figures.get("anchor_points", 0),
        },
        # the anchor cells of the folder's tiles that lie where no terrain is baked: their
        # points of source −1 until the terrain bake of the area holding them
        "anchor_cells_without_terrain": len(set(without)),
        "tiles_brought_up_to_date": len(refreshed),
        "heights_m": {
            "lowest": None if counts.lowest is None else round(counts.lowest, 2),
            "highest": None if counts.highest is None else round(counts.highest, 2),
        },
        "finer_than_data": finer,
        "elevation_tiles": {
            "decoded": {name: store.decoded for name, store in fetch.stores.items()},
            "held_at_most": figures.get("tiles_held_at_most", 0),
        },
        "bytes": {
            "total": sum(sizes),
            "smallest": min(sizes),
            "median": statistics.median(sizes),
            "largest": max(sizes),
        },
        "borders_compared": compared,
        "steps_seconds": {name: round(value, 3) for name, value in steps.items()},
        "total_seconds": round(time.perf_counter() - started, 3),
    }
    write_index(folder, new_index)
    (folder / TERRAIN_NOTICE).write_text(notice, encoding="utf-8", newline="\n")
    (folder / TERRAIN_REPORT).write_text(json_text(report), encoding="utf-8", newline="\n")
    log(
        f"{area.key}: {len(tiles)} terrain tiles in {target} ({sum(sizes)} bytes, "
        f"{compared} borders compared, {report['total_seconds']:.1f} s)"
    )
    for line in finer_than_data_lines(area.key, settings.cell_m, finer):
        warn(line)
    if refreshed:
        log(f"{area.key}: the anchors of {len(refreshed)} terrain tiles of other areas updated")
    if without:
        holders = sorted({(i // k, j // k) for i, j in without}, key=lambda t: (t[1], t[0]))
        log(
            f"{area.key}: {len(set(without))} anchor cells lie in tiles without terrain "
            f"({', '.join(f'{i}_{j}' for i, j in holders[:5])}"
            f"{', ...' if len(holders) > 5 else ''}); they stay without ground until "
            "the terrain of the area holding them is baked"
        )
    return report


def run_terrain_bake(
    area_key: str,
    data_dir: Path,
    settings: TerrainSettings,
    bake_settings: Path = Path("bake.toml"),
    log: Callable[[str], None] = print,
    areas_dir: Path | None = None,
    chunk: int | None = None,
    baked_dir: Path | None = None,
) -> Path:
    """Bake the terrain of one area as tiles beside its city tiles; with `[output] join`
    also the joined terrain file. Return the set folder, the strip folder, or the joined
    file. `baked_dir` is the output folder, `<data_dir>/baked` by default; the terrain
    fetch stays in `<data_dir>/raw`."""
    from citybake_cli.bake import load_settings

    bake = load_settings(bake_settings)
    try:
        tile_points(float(bake.tiles.size_m), settings.cell_m)
    except CitymapError as error:
        raise CliError(
            f"terrain settings: grid.cell_m {settings.cell_m:g} m does not divide the tile "
            f"edge tiles.size_m {bake.tiles.size_m:g} m of {bake_settings}; choose a spacing "
            "that divides it"
        ) from error
    area = load_area(areas_dir or Path("areas"), area_key, bake.tiles.mode)
    found = area_tiles(area, bake.tiles, bake.unit_m)
    if bake.output.join and len(found) > 1:
        strips = " and ".join(str(grid.strip) for grid, _ in found)
        raise CliError(
            f"area {area_key}: in grid mode its tiles lie in strips {strips}, and output.join "
            "joins the tiles of one strip only"
        )
    baked = baked_dir if baked_dir is not None else data_dir / "baked"
    if not has_city_files(baked, area_key, found):
        raise CliError(
            f"area {area_key}: no city tiles and no joined city file in {baked}; the terrain "
            f"bake takes the anchors of the city files: run `citybake bake {area_key}` first"
        )
    folder = latest_terrain(data_dir, area_key)
    table, table_read = load_source_table()
    fetch = open_fetch(folder, table)
    last: Path = baked
    for grid, tiles in found:
        bake_grid_tiles(
            area, grid, tiles, fetch, settings, bake, table, table_read, baked, log, chunk
        )
        last = (
            set_folder(baked, area_key)
            if grid.mode == "point"
            else strip_folder(baked, int(grid.strip))  # pyright: ignore[reportArgumentType]
        )
    if not bake.output.join:
        return last
    from citybake_cli.terrain_join import AnchorPoints, join_terrain, remove_terrain_tiles

    grid = found[0][0]
    held = (
        HeldTerrain(
            strip_folder(baked, int(grid.strip)),  # pyright: ignore[reportArgumentType]
            grid.mode,
            tile_points(float(grid.size_m), settings.cell_m),
        )
        if grid.mode == GRID
        else None
    )

    def sampler(cells: Sequence[tuple[int, int]]) -> list[AnchorPoints]:
        sample = sample_anchor_points(fetch, grid, cells, settings, held)
        out: list[AnchorPoints] = []
        for n in range(len(cells)):
            points = [int(s) for s in sample.sources[4 * n : 4 * n + 4].tolist()]
            # '' for a point without data, None where no terrain is baked (source −1)
            keys: list[str | None] = [
                sample.keys[s - 1] if s > 0 else ("" if s == 0 else None) for s in points
            ]
            entries = [
                (
                    dict(sample.entries[k])
                    if k in sample.entries
                    else source_entry(table, fetch.manifest, k)
                )
                if k
                else {}
                for k in keys
            ]
            out.append(([int(v) for v in sample.heights[4 * n : 4 * n + 4]], keys, entries))
        return out

    joined = join_terrain(
        baked,
        area_key,
        bake.tiles.mode,
        settings,
        table,
        table_read,
        bake.tool_source,
        log,
        sampler=sampler,
    )
    if not bake.output.keep_tiles:
        remove_terrain_tiles(
            baked, area_key, bake.tiles.mode, settings, table, table_read, bake.tool_source
        )
        log(f"{area_key}: the set's terrain tiles removed (output.keep_tiles is false)")
    return joined


# ------------------------------------------------------------------------------ stats


def terrain_stats_of(data: bytes) -> dict[str, Any]:
    """The size figures of an existing terrain file, read through the format's reader."""
    return _terrain_stats(data)[0]


def _terrain_stats(data: bytes) -> tuple[dict[str, Any], dict[str, Any]]:
    terrain = read_terrain(data)
    metadata = pq.ParquetFile(pa.BufferReader(data)).metadata
    stored: dict[str, int] = {}
    for index in range(metadata.num_row_groups):
        group = metadata.row_group(index)
        for column in range(group.num_columns):
            chunk = group.column(column)
            name = chunk.path_in_schema.split(".")[0]
            stored[name] = stored.get(name, 0) + chunk.total_compressed_size
    header = terrain.header
    counts = np.bincount(terrain.sources.ravel(), minlength=len(header["sources"]) + 1)
    points = terrain.points_x * terrain.points_y
    figures = {
        "file_bytes": len(data),
        "header_bytes": len(metadata.metadata[b"cityterrain"]),
        "stored_bytes": stored,
        "points": {"x": terrain.points_x, "y": terrain.points_y, "total": points},
        "blocks": metadata.num_row_groups,
        "cell_m": header["cell_m"],
        "bytes_per_point": round(stored.get("heights", 0) / points, 4),
        "points_by_source": {
            "none": int(counts[0]),
            **{s["key"]: int(counts[i + 1]) for i, s in enumerate(header["sources"])},
        },
        "heights_m": {
            "lowest": round(float(terrain.heights.min()) * header["height_unit_m"], 2),
            "highest": round(float(terrain.heights.max()) * header["height_unit_m"], 2),
        },
    }
    return figures, header


__all__ = [
    "TERRAIN_NOTICE",
    "TERRAIN_PART",
    "TERRAIN_REPORT",
    "bake_chunk_tiles",
    "compare_border",
    "decode_gsi",
    "decode_terrarium",
    "owned_mask",
    "run_terrain_bake",
    "terrain_stats_of",
]
