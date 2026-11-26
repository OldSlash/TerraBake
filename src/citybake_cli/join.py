"""`citybake join`: the tiles of an area's set joined into one city file,
`data/baked/<area>.city.parquet`, with `<area>.NOTICE.txt`, `<area>.report.json` and, with
`--ids`, `<area>.ids.tsv`. `citybake.tiles.join` joins the layers; this module reads the set,
checks it, credits the joined features, writes the files, and after a bake with
`[output] join` and without `keep_tiles` removes the set's city files.

Where the tiles are: in point mode the area's set `data/baked/<area>/`; in grid mode the strip
folder whose index lists the area (`data/baked/grid/<strip>/`), and only the area's own tiles
there. The mode is `[tiles] mode` of the bake settings.

Before anything is written the join refuses, naming the area and the cause: an area without a
set; grid tiles of the area in more than one strip; a set baked by another tool version; a
tile or side file that is missing or whose SHA-256 differs from the index; a tile whose header
names another tile, system, release, tile header settings or tool version than the index; a
block edge that is not a whole number of tile edges; and with `--ids` a tile without its id
file. The join changes and removes no tile.

The joined file's header: no `tile`; `tile_grid` (mode, strip in grid mode, tile edge);
`extent_m` the smallest rectangle of whole tiles holding the set's tiles; `box` the smallest box
in degrees holding its four corners; `block_m` the set's `[format] block_m`, with blocks counted
from the system's origin (`block_min`, `blocks_x`); `area` (key and name); the release, licence
and settings of the tiles; the tool that joins; and an attribution line built from the joined
features.

Credits come from the tiles' side files of sources: a joined feature credits every dataset its
pieces credit and is counted under the first source of its piece of smallest Overture id. The
side files hold no ids, so that piece is known only from the tiles' id files (a set baked with
`--ids`); without them the first piece in the order of the tiles (by j, then i) and of the rows
in a tile stands for it, and the report and the notice say which rule was used. The rule
changes only the counts of the notice: the attribution line names every dataset of every piece
either way, and nothing else in the city file depends on the id files. The id file gives per
layer, in file order, the Overture id of every joined feature: a joined line's id (the id of
each of its pieces), a merged polygon's smallest id.

Everything is held in memory; nothing runs in parallel and every order is fixed, so the same
set gives the same bytes on every run.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
import tracemalloc
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa

from citybake.blocks import BlockGrid
from citybake.errors import CitybakeError
from citybake.pipeline import LICENSE, Credit, TileSource, attribution_line, credited
from citybake.settings import BakeSettings
from citybake.tiles import TileGrid, edge_units
from citybake.tiles.join import JoinedLayer, in_blocks, join_layer
from citybake.timing import StepTimer
from citybake_cli import __version__
from citybake_cli.errors import CliError
from citybake_cli.fetch import measuring_pool
from citybake_cli.process_memory import process_memory
from citybake_cli.tile_bake import (
    DBCL_URL,
    ODBL_URL,
    TOOL,
    SourceTotals,
    layer_code,
    strip_notice,
)
from citybake_cli.tile_set import (
    CITY,
    CITY_PART,
    GRID,
    IDS,
    INDEX,
    NOTICE,
    REPORT,
    SOURCES,
    TILES,
    grid_report,
    ids_text,
    other_parts,
    read_index,
    read_sources,
    relative_tile,
    set_folder,
    tile_stem,
    write_index,
)
from citymap import CityFile, LayerArrays, city_bytes, read_city
from citymap.schema import LAYER_CODES, layer_name

FIRST_BY_ID = "the first source of its piece of smallest Overture id, from the tiles' id files"
FIRST_BY_TILE = (
    "the first source of its first piece in the order of the tiles (by j, then i) and of the "
    "rows in a tile; the set has no id files, which alone name the Overture ids"
)


# ------------------------------------------------------------------------------ the set


@dataclass
class TileSet:
    """The tiles of one area as its set's or strip's index lists them."""

    key: str
    name: str
    mode: str
    folder: Path
    index: dict[str, Any]
    index_sha256: str
    city: dict[str, Any]
    entries: list[dict[str, Any]]
    grid: TileGrid
    box: list[float]
    margin_m: float
    chunk: int

    @property
    def strip(self) -> int | None:
        return None if self.mode == "point" else int(self.index["strip"])

    def tile_path(self, entry: Mapping[str, Any], suffix: str = CITY) -> Path:
        return self.folder / relative_tile(self.mode, int(entry["i"]), int(entry["j"]), suffix)

    def where(self, baked: Path) -> str:
        """The set's or strip's folder relative to `data/baked/`, with forward slashes."""
        try:
            return self.folder.relative_to(baked).as_posix()
        except ValueError:
            return self.folder.name


def _grid_of(index: Mapping[str, Any], where: str) -> TileGrid:
    try:
        if index["mode"] == "point":
            grid = TileGrid.point(index["anchor"], index["size_m"], index["unit_m"])
        else:
            grid = TileGrid.grid(int(index["strip"]), index["size_m"], index["unit_m"])
    except (KeyError, TypeError, ValueError, CitybakeError) as error:
        raise CliError(f"{where}: the index does not describe its tiles: {error}") from error
    if grid.system() != index.get("system"):
        raise CliError(f"{where}: the index's system differs from the system of its tiles")
    return grid


def _index_sha256(folder: Path) -> str:
    return hashlib.sha256((folder / INDEX).read_bytes()).hexdigest()


def _by_tile(entries: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    return sorted((dict(e) for e in entries), key=lambda e: (int(e["j"]), int(e["i"])))


def find_set(baked: Path, key: str, mode: str) -> TileSet:
    """The tiles of an area: its point set, or its tiles in the one strip folder that lists
    it. Refuses an area without them, and grid tiles in more than one strip."""
    if mode == "point":
        folder = set_folder(baked, key)
        index = read_index(folder)
        if index is None or CITY_PART not in index:
            raise CliError(
                f"area {key} has no tile set in {folder}; bake it first with `citybake bake {key}`"
            )
        city: dict[str, Any] = index[CITY_PART]
        area: dict[str, Any] = city.get("area") or {}
        return TileSet(
            key=key,
            name=str(area.get("name", key)),
            mode="point",
            folder=folder,
            index=index,
            index_sha256=_index_sha256(folder),
            city=city,
            entries=_by_tile(city.get("tiles", [])),
            grid=_grid_of(index, f"area {key}"),
            box=list(city.get("box", [])),
            margin_m=float(city.get("margin_m", 0.0)),
            chunk=int(city.get("chunk", 0)),
        )
    root = baked / GRID
    found: list[tuple[int, Path, dict[str, Any]]] = []
    if root.is_dir():
        for path in sorted(root.glob("*/" + INDEX)):
            index = read_index(path.parent)
            if index is None:
                continue
            part: dict[str, Any] = index.get(CITY_PART) or {}
            if key in (part.get("areas") or {}):
                found.append((int(index["strip"]), path.parent, index))
    if not found:
        raise CliError(
            f"area {key} has no grid tiles in {root}; bake it first with `citybake bake {key}`"
        )
    if len(found) > 1:
        found.sort(key=lambda f: f[0])
        strips = " and ".join(str(strip) for strip, _, _ in found)
        folders = ", ".join(str(folder) for _, folder, _ in found)
        raise CliError(
            f"area {key}: its grid tiles lie in strips {strips} ({folders}); a join takes the "
            "tiles of one strip only"
        )
    strip, folder, index = found[0]
    city = index[CITY_PART]
    entry: dict[str, Any] = city["areas"][key]
    own = {(int(i), int(j)) for i, j in entry.get("tiles", [])}
    entries = [e for e in city.get("tiles", []) if (int(e["i"]), int(e["j"])) in own]
    if len(entries) != len(own):
        raise CliError(
            f"area {key}: the index of strip {strip} in {folder} lists tiles of the area that "
            "it does not describe; bake the area again"
        )
    return TileSet(
        key=key,
        name=str(entry.get("name", key)),
        mode="grid",
        folder=folder,
        index=index,
        index_sha256=_index_sha256(folder),
        city=city,
        entries=_by_tile(entries),
        grid=_grid_of(index, f"area {key}, strip {strip}"),
        box=list(entry.get("box", [])),
        margin_m=float(entry.get("margin_m", 0.0)),
        chunk=int(entry.get("chunk", 0)),
    )


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_set(tiles: TileSet) -> None:
    """Refuse a set of another tool version, a missing tile or side file and one whose
    SHA-256 differs from the index, and a block edge that is not a whole number of tiles."""
    tool: dict[str, Any] = tiles.city.get("tool") or {}
    if tool.get("version") != __version__:
        raise CliError(
            f"area {tiles.key}: the tiles in {tiles.folder} were baked by "
            f"{tool.get('name', 'another tool')} {tool.get('version')}, and this is "
            f"citybake {__version__}; bake the area again"
        )
    if not tiles.entries:
        raise CliError(f"area {tiles.key}: the index in {tiles.folder} lists no tile")
    for entry in tiles.entries:
        stem = tile_stem(int(entry["i"]), int(entry["j"]))
        for path, digest, what in (
            (tiles.tile_path(entry), entry["sha256"], "tile"),
            (tiles.tile_path(entry, SOURCES), entry["sources"]["sha256"], "the side file of tile"),
        ):
            if not path.is_file():
                raise CliError(
                    f"area {tiles.key}: {what} {stem} is missing ({path}); bake the area again"
                )
            if _sha256(path) != digest:
                raise CliError(
                    f"area {tiles.key}: {what} {stem} ({path}) has changed since the bake: its "
                    f"SHA-256 differs from the index in {tiles.folder}; bake the area again"
                )
    settings: dict[str, Any] = tiles.city.get("settings") or {}
    unit = float(tiles.index["unit_m"])
    size = float(tiles.index["size_m"])
    block = settings.get("block_m")
    try:
        whole = edge_units(float(block), unit) % edge_units(size, unit) == 0  # pyright: ignore[reportArgumentType]
    except CitybakeError, TypeError, ValueError:
        whole = False
    if not whole:
        raise CliError(
            f"area {tiles.key}: a joined file's blocks must be a whole number of tiles, and the "
            f"set has format.block_m {block} and tiles.size_m {size:g}"
        )


@dataclass
class ReadTile:
    """One tile as read: its index entry, the file, its sources per layer code in row order,
    and its ids per layer name when it has an id file."""

    entry: dict[str, Any]
    city: CityFile
    sources: dict[int, list[TileSource]]
    ids: dict[str, list[str]] | None


def _read_ids(path: Path, city: CityFile, where: str) -> dict[str, list[str]]:
    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines or lines[0] != "layer\tindex\tid":
        raise CliError(f"{where}: the id file {path} has no header line")
    ids: dict[str, list[str]] = {}
    for line in lines[1:]:
        parts = line.split("\t")
        if len(parts) != 3:
            raise CliError(f"{where}: the id file {path} has a line of {len(parts)} fields")
        name, number, identifier = parts
        values = ids.setdefault(name, [])
        if int(number) != len(values):
            raise CliError(f"{where}: the id file {path} lists its rows out of order")
        values.append(identifier)
    counts = {name: layer.feature_count for name, layer in city.layers.items()}
    if {name: len(values) for name, values in ids.items()} != {
        n: c for n, c in counts.items() if c
    }:
        raise CliError(f"{where}: the id file {path} does not list every feature of the tile")
    return ids


def read_tiles(tiles: TileSet, need_ids: bool) -> tuple[list[ReadTile], bool]:
    """Every tile of the set read and checked against the index; and whether every tile has
    its id file (required with `need_ids`)."""
    release = tiles.city.get("release")
    settings = tiles.city.get("settings")
    system = tiles.index.get("system")
    with_ids = all(tiles.tile_path(e, IDS).is_file() for e in tiles.entries)
    if need_ids and not with_ids:
        missing = next(e for e in tiles.entries if not tiles.tile_path(e, IDS).is_file())
        raise CliError(
            f"area {tiles.key}: tile {tile_stem(int(missing['i']), int(missing['j']))} has no id "
            f"file ({tiles.tile_path(missing, IDS)}); bake the area with --ids to join it with "
            "--ids"
        )
    out: list[ReadTile] = []
    for entry in tiles.entries:
        i, j = int(entry["i"]), int(entry["j"])
        where = f"area {tiles.key}, tile {tile_stem(i, j)}"
        city = read_city(tiles.tile_path(entry))
        header = city.header
        tile: dict[str, Any] = header.get("tile") or {}
        expected = tiles.grid.tile_entry(i, j)
        problems = [
            ("tile", tile, expected),
            ("system", header.get("system"), system),
            ("release", header.get("release"), release),
            ("tile header settings", header.get("settings"), settings),
            ("tool version", (header.get("tool") or {}).get("version"), __version__),
        ]
        for what, held, wanted in problems:
            if held != wanted:
                raise CliError(
                    f"{where}: its header gives the {what} {json.dumps(held, sort_keys=True)}, "
                    f"and the index {json.dumps(wanted, sort_keys=True)}; bake the area again"
                )
        listed = read_sources(tiles.tile_path(entry, SOURCES))
        expected_rows = [
            (layer.code, n) for layer in city.layers.values() for n in range(layer.feature_count)
        ]
        if [(s.layer, s.index) for s in listed] != expected_rows:
            raise CliError(f"{where}: its side file of sources does not list its features")
        sources: dict[int, list[TileSource]] = {}
        for source in listed:
            sources.setdefault(source.layer, []).append(source)
        ids = _read_ids(tiles.tile_path(entry, IDS), city, where) if with_ids else None
        out.append(ReadTile(entry, city, sources, ids))
    return out, with_ids


# ------------------------------------------------------------------------------ the join


@dataclass
class Joined:
    """A joined file and what goes beside it."""

    data: bytes
    header: dict[str, Any]
    report: dict[str, Any]
    notice: str
    ids: str | None


@dataclass
class _Feature:
    first: str | None
    datasets: tuple[str, ...]
    identifier: str | None


def _credits(
    joined: JoinedLayer,
    sources: Sequence[TileSource],
    ids: Sequence[str] | None,
) -> list[_Feature]:
    """Per joined feature: the first source it is counted under, the datasets its pieces
    credit and, with ids, its Overture id (the smallest of its pieces')."""
    out: list[_Feature] = []
    for pieces in joined.pieces:
        if ids is not None:
            standing = min(pieces, key=lambda p: (ids[p], p))
            identifier: str | None = ids[standing]
        else:
            standing = min(pieces)
            identifier = None
        named = sorted({d for p in pieces for d in sources[p].datasets})
        out.append(_Feature(sources[standing].first_dataset, tuple(named), identifier))
    return out


def _extent(tiles: TileSet) -> tuple[list[float], tuple[int, int, int, int]]:
    """The smallest rectangle of whole tiles holding the set, in metres and in units."""
    i0 = min(int(e["i"]) for e in tiles.entries)
    i1 = max(int(e["i"]) for e in tiles.entries)
    j0 = min(int(e["j"]) for e in tiles.entries)
    j1 = max(int(e["j"]) for e in tiles.entries)
    n = float(tiles.grid.size_m)
    edge = tiles.grid.edge
    metres = [i0 * n, j0 * n, (i1 + 1) * n, (j1 + 1) * n]
    units = (i0 * edge, j0 * edge, (i1 + 1) * edge, (j1 + 1) * edge)
    return metres, units


def _box(grid: TileGrid, extent_m: Sequence[float]) -> list[float]:
    west, south, east, north = extent_m
    lon, lat = grid.tm.inverse(
        np.array([west, east, east, west]), np.array([south, south, north, north])
    )
    return [float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())]


def join_set(
    tiles: TileSet,
    read: Sequence[ReadTile],
    with_ids: bool,
    table: Mapping[str, Credit],
    attribution: Mapping[str, str],
    timer: StepTimer,
) -> tuple[dict[str, Any], list[LayerArrays], dict[str, Any], SourceTotals, dict[str, list[str]]]:
    """The joined header and layers, the layers' figures, the credits and the ids."""
    settings: dict[str, Any] = dict(tiles.city["settings"])
    unit = float(tiles.index["unit_m"])
    grid = tiles.grid
    extent_m, extent_units = _extent(tiles)
    block_units = edge_units(float(settings["block_m"]), unit)
    blocks = BlockGrid.over(extent_units, block_units)
    release = str(tiles.city["release"])
    codes = sorted({layer.code for tile in read for layer in tile.city.layers.values()})
    layers: list[LayerArrays] = []
    figures: dict[str, Any] = {}
    totals = SourceTotals()
    named: set[str] = set()
    ids_out: dict[str, list[str]] = {}
    for code in codes:
        name = layer_name(code)
        if name not in LAYER_CODES:
            raise CliError(f"area {tiles.key}: the tiles hold layer {name}, which no join knows")
        given: list[tuple[tuple[int, int], LayerArrays]] = []
        sources: list[TileSource] = []
        ids: list[str] | None = [] if with_ids else None
        for tile in read:
            layer = tile.city.layers.get(name)
            if layer is None or layer.feature_count == 0:
                continue
            given.append(((int(tile.entry["i"]), int(tile.entry["j"])), layer))
            sources += tile.sources.get(code, [])
            if ids is not None and tile.ids is not None:
                ids += tile.ids.get(name, [])
        if not given:
            continue
        with timer.step("join"):
            try:
                joined = join_layer(code, given, grid.edge, unit)
            except CitybakeError as error:
                raise CliError(f"area {tiles.key}: layer {name}: {error}") from error
        with timer.step("blocks"):
            ordered, order = in_blocks(joined.layer, blocks, joined.first_rows)
        features = _credits(joined, sources, ids)
        features = [features[n] for n in order.tolist()]
        for feature in features:
            totals.add(name, feature.first, feature.datasets)
            named.update(feature.datasets)
            if feature.first is not None:
                named.add(feature.first)
        if with_ids:
            ids_out[name] = [str(f.identifier) for f in features]
        layers.append(ordered)
        figures[name] = joined.figures
    datasets = credited(named, table)
    line = attribution_line(release, attribution["overture"], [table[d] for d in datasets])
    tile_grid: dict[str, Any] = {"mode": tiles.mode}
    if tiles.strip is not None:
        tile_grid["strip"] = tiles.strip
    tile_grid["size_m"] = grid.size_m
    header: dict[str, Any] = {
        "unit_m": unit,
        "block_m": float(settings["block_m"]),
        "system": grid.system(),
        "extent_m": extent_m,
        "box": _box(grid, extent_m),
        **blocks.header(),
        "tile_grid": tile_grid,
        "area": {"key": tiles.key, "name": tiles.name},
        "release": release,
        "license": LICENSE,
        "attribution": line,
        "tool": dict(TOOL),
        "settings": settings,
    }
    return header, layers, figures, totals, ids_out


def joined_notice_text(
    tiles: TileSet,
    baked: Path,
    header: Mapping[str, Any],
    sources: Mapping[str, Mapping[str, Any]],
    rule: str,
    attribution: Mapping[str, str],
    tool_source: str,
) -> str:
    """The notice beside a joined file."""
    release = header["release"]
    system = header["system"]
    if tiles.mode == "point":
        place = (
            f"counted from the anchor {system['longitude_of_origin']}, "
            f"{system['latitude_of_origin']} (degrees), in the transverse Mercator of the anchor"
        )
    else:
        place = (
            f"of the world's strip {tiles.strip} (longitudes {tiles.strip} to "
            f"{int(tiles.strip or 0) + 1} degrees), in the transverse Mercator of the strip"
        )
    settings = {
        **header["settings"],
        "tiles": {
            "mode": tiles.mode,
            "size_m": tiles.grid.size_m,
            "margin_m": tiles.margin_m,
            "chunk": tiles.chunk,
        },
    }
    lines = [
        f"NOTICE for {tiles.key}.city.parquet, the joined city file of area {tiles.key} "
        f"({tiles.name})",
        "",
        f"This file is a database made from Overture Maps data, release {release}. It is made",
        "available under the Open Database License (ODbL) 1.0:",
        ODBL_URL,
        "Any rights in individual contents of the database are licensed under the Database",
        f"Contents License: {DBCL_URL}",
        "",
        "Credit line (also in the file's header, attribution), built from the sources of the",
        "joined features:",
        header["attribution"],
        "",
        "Sources. Each feature is counted under the dataset of its first source entry; a line",
        "or polygon joined from pieces of several tiles credits every dataset its pieces credit",
        f"and is counted under {rule}. The counts of each layer add up to its features in the",
        "file. A dataset may also be named in further source entries, for example for a height.",
    ]
    for dataset, entry in sources.items():
        first = ", ".join(f"{layer} {count}" for layer, count in entry["first_source"].items())
        named = ", ".join(f"{layer} {count}" for layer, count in entry["named"].items())
        lines.append(f"- {dataset} ({entry['licence']}): {entry['credit']}")
        lines.append(f"  first source of: {first}; named by: {named}")
        if entry["url"]:
            lines.append(f"  {entry['url']}")
    west, south, east, north = tiles.box or ["?"] * 4
    lines += [
        "",
        f"Overture release: {release}",
        f"Area {tiles.key} ({tiles.name}); box of the fetched data (west, south, east, north, "
        f"degrees): {west}, {south}, {east}, {north}",
        f"Joined from {len(tiles.entries)} tiles of {tiles.grid.size_m:g} m {place} on "
        f"{system['ellipsoid']}, listed in {tiles.where(baked)}/{INDEX} (SHA-256 "
        f"{tiles.index_sha256}); extent (west, south, east, north, metres): "
        + ", ".join(f"{v:g}" for v in header["extent_m"]),
        "",
        "How this file was made:",
        f"- tool: {TOOL['name']} {TOOL['version']}; its source: {tool_source or 'not stated'}",
        f"- settings: {json.dumps(settings, sort_keys=True)}",
        f"- credits worded after {attribution['page']}, read on {attribution['read']}",
        "",
    ]
    return "\n".join(lines)


def build_joined(
    tiles: TileSet,
    baked: Path,
    table: Mapping[str, Credit],
    attribution: Mapping[str, str],
    tool_source: str,
    write_ids: bool,
    set_report: Mapping[str, Any] | None = None,
    trace_memory: bool = False,
) -> Joined:
    """Read, check and join an area's tiles; the joined file's bytes, report, notice and ids.
    Writes nothing. Python's allocations are traced only with `trace_memory`."""
    from citybake_cli.bake import stats_of

    timer = StepTimer()
    started = time.perf_counter()
    tracing = trace_memory and not tracemalloc.is_tracing()
    if tracing:
        tracemalloc.start()
    if trace_memory:
        tracemalloc.reset_peak()
    traced: dict[str, int] = {}
    previous = pa.default_memory_pool()
    pool = measuring_pool(previous)
    pa.set_memory_pool(pool)
    try:
        with timer.step("read"):
            check_set(tiles)
            read, with_ids = read_tiles(tiles, write_ids)
        header, layers, figures, totals, ids = join_set(
            tiles, read, with_ids, table, attribution, timer
        )
        del read
        with timer.step("encode"):
            data = city_bytes(header, layers, zstd_level=int(header["settings"]["zstd_level"]))
        if trace_memory:
            traced["tracemalloc_peak"] = int(tracemalloc.get_traced_memory()[1])
    finally:
        pa.set_memory_pool(previous)
        if tracing:
            tracemalloc.stop()
    total = time.perf_counter() - started
    process = process_memory()
    sources = totals.result(table)
    rule = FIRST_BY_ID if with_ids else FIRST_BY_TILE
    report: dict[str, Any] = {
        "area": tiles.key,
        "name": tiles.name,
        "release": header["release"],
        "tool": dict(TOOL),
        "settings": header["settings"],
        "joined_from": {
            "mode": tiles.mode,
            **({"strip": tiles.strip} if tiles.strip is not None else {}),
            "index": f"{tiles.where(baked)}/{INDEX}",
            "index_sha256": tiles.index_sha256,
            "tiles": len(tiles.entries),
            "size_m": tiles.grid.size_m,
            "unit_m": tiles.grid.unit_m,
            "margin_m": tiles.margin_m,
            "chunk": tiles.chunk,
            "box": tiles.box,
        },
        "extent_m": header["extent_m"],
        "block_m": header["block_m"],
        "block_min": header["block_min"],
        "blocks_x": header["blocks_x"],
        "first_source_rule": rule,
        "layers": dict(sorted(figures.items(), key=lambda e: layer_code(e[0]))),
        "sizes": stats_of(data),
        "sources": sources,
        "steps_seconds": {
            name: round(timer.seconds[name], 4)
            for name in ("read", "join", "blocks", "encode")
            if name in timer.seconds
        },
        "total_seconds": round(total, 3),
        "memory": {
            **traced,
            "arrow_pool_peak": int(pool.max_memory() or 0),
            "process_peak_resident": process["peak_resident"],
            "process_peak_private": process["peak_private"],
            "note": (
                "the join's peak in Arrow's allocator; the process's peaks as the operating "
                "system counts them (resident: working set on Windows, resident set on Linux; "
                "private: private bytes on Windows), null where the system gives none, a join "
                "inside a bake counting the bake"
                + (
                    "; with --trace-memory the join's peak in Python's tracemalloc"
                    if traced
                    else ""
                )
            ),
        },
    }
    if set_report is not None:
        report["tile_set_report"] = dict(set_report)
    notice = joined_notice_text(tiles, baked, header, sources, rule, attribution, tool_source)
    return Joined(data, header, report, notice, ids_text(ids) if write_ids else None)


def joined_paths(baked: Path, key: str) -> dict[str, Path]:
    return {
        "city": baked / f"{key}{CITY}",
        "notice": baked / f"{key}.{NOTICE}",
        "report": baked / f"{key}.{REPORT}",
        "ids": baked / f"{key}{IDS}",
    }


def write_joined(baked: Path, key: str, joined: Joined) -> Path:
    """Write the joined file and the files beside it, each through a temporary file and a
    rename; an id file of an earlier join is removed when no ids are written."""
    paths = joined_paths(baked, key)
    texts: dict[str, bytes] = {
        "city": joined.data,
        "notice": joined.notice.encode("utf-8"),
        "report": (json.dumps(joined.report, indent=1, ensure_ascii=False) + "\n").encode(),
    }
    if joined.ids is not None:
        texts["ids"] = joined.ids.encode("utf-8")
    baked.mkdir(parents=True, exist_ok=True)
    temporary = {name: paths[name].with_name(paths[name].name + ".tmp") for name in texts}
    try:
        for name, data in texts.items():
            temporary[name].write_bytes(data)
        for name in texts:
            os.replace(temporary[name], paths[name])
    finally:
        for path in temporary.values():
            path.unlink(missing_ok=True)
    if joined.ids is None:
        paths["ids"].unlink(missing_ok=True)
    return paths["city"]


def join_area(
    baked: Path,
    key: str,
    mode: str,
    table: Mapping[str, Credit],
    attribution: Mapping[str, str],
    tool_source: str = "",
    write_ids: bool = False,
    log: Callable[[str], None] = print,
    set_report: Mapping[str, Any] | None = None,
    trace_memory: bool = False,
) -> tuple[Path, dict[str, Any]]:
    """Join an area's tiles under `baked` (`data/baked/`) into its joined file; return the
    file's path and the join's report."""
    tiles = find_set(baked, key, mode)
    joined = build_joined(
        tiles, baked, table, attribution, tool_source, write_ids, set_report, trace_memory
    )
    path = write_joined(baked, key, joined)
    for name, entry in joined.report["layers"].items():
        log(f"{key} {name}: {entry['features_in_tiles']} in the tiles, {entry['written']} written")
    log(
        f"{key}: {len(tiles.entries)} tiles joined into {path} ({len(joined.data)} bytes, "
        f"{joined.report['total_seconds']:.1f} s)"
    )
    return path, joined.report


def run_join(
    area_key: str,
    data_dir: Path,
    settings_path: Path,
    write_ids: bool = False,
    log: Callable[[str], None] = print,
    terrain_settings_path: Path | None = None,
    trace_memory: bool = False,
) -> Path:
    """`citybake join <area>`: the tiles of the area in the bake settings' tile mode, the
    city tiles into the joined city file and, when the set holds terrain tiles, those into
    the joined terrain file. A set with terrain tiles and no city tiles joins its terrain."""
    from citybake_cli.bake import load_attribution, load_settings
    from citybake_cli.terrain_join import has_terrain, join_terrain

    settings = load_settings(settings_path)
    baked = data_dir / "baked"
    terrain = has_terrain(baked, area_key, settings.tiles.mode)
    path: Path | None = None
    if not terrain or _has_city(baked, area_key, settings.tiles.mode):
        table, attribution = load_attribution()
        path, _ = join_area(
            baked,
            area_key,
            settings.tiles.mode,
            table,
            attribution,
            settings.tool_source,
            write_ids,
            log,
            trace_memory=trace_memory,
        )
    if terrain:
        from citybake_cli.terrain_bake import load_source_table
        from citybake_cli.terrain_settings import load_terrain_settings

        terrain_settings = load_terrain_settings(terrain_settings_path or Path("terrain.toml"))
        terrain_table, table_read = load_source_table()
        joined = join_terrain(
            baked,
            area_key,
            settings.tiles.mode,
            terrain_settings,
            terrain_table,
            table_read,
            settings.tool_source,
            log,
        )
        path = path or joined
    assert path is not None
    return path


def _has_city(baked: Path, key: str, mode: str) -> bool:
    try:
        find_set(baked, key, mode)
    except CliError:
        return False
    return True


# ----------------------------------------------------------------- tiles not kept


def remove_city_tiles(
    baked: Path,
    key: str,
    settings: BakeSettings,
    table: Mapping[str, Credit],
    attribution: Mapping[str, str],
) -> None:
    """After a join in the bake without `keep_tiles`: remove the set's city files (tiles,
    side files, id files, notice, report) and the index's city part, keeping every other
    file and part; a folder left empty goes too. In grid mode the strip keeps the tiles
    other areas list, and its notice is rebuilt from them."""
    if settings.tiles.mode == "point":
        folder = set_folder(baked, key)
        tiles = folder / TILES
        if tiles.is_dir():
            for suffix in (CITY, SOURCES, IDS):
                for path in sorted(tiles.glob("*" + suffix)):
                    path.unlink()
        for name in (NOTICE, REPORT):
            (folder / name).unlink(missing_ok=True)
        _drop_city_part(folder)
        for empty in (tiles, folder):
            if empty.is_dir() and not any(empty.iterdir()):
                empty.rmdir()
        return
    tile_set = find_set(baked, key, "grid")
    folder = tile_set.folder
    city = dict(tile_set.city)
    areas: dict[str, Any] = dict(city.get("areas") or {})
    mine = {(int(i), int(j)) for i, j in areas.pop(key, {}).get("tiles", [])}
    kept = {(int(i), int(j)) for entry in areas.values() for i, j in entry.get("tiles", [])}
    for i, j in sorted(mine - kept):
        for suffix in (CITY, SOURCES, IDS):
            (folder / relative_tile("grid", i, j, suffix)).unlink(missing_ok=True)
    grid_report(baked, key).unlink(missing_ok=True)
    if not areas:
        (folder / NOTICE).unlink(missing_ok=True)
        _drop_city_part(folder)
        if folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()
        return
    entries = [e for e in city.get("tiles", []) if (int(e["i"]), int(e["j"])) in kept]
    city["tiles"] = entries
    city["areas"] = dict(sorted(areas.items()))
    city["overhang_m"] = max((float(e["overhang_m"]) for e in entries), default=0.0)
    text = strip_notice(
        folder,
        int(tile_set.index["strip"]),
        city,
        tile_set.grid,
        str(city["release"]),
        table,
        attribution,
        settings,
    )
    (folder / NOTICE).write_text(text, encoding="utf-8", newline="\n")
    write_index(folder, {**tile_set.index, CITY_PART: city})


def _drop_city_part(folder: Path) -> None:
    """The index without its city part; no index when no other part is left."""
    index = read_index(folder)
    if index is None:
        return
    if other_parts(index):
        write_index(folder, {k: v for k, v in index.items() if k != CITY_PART})
    else:
        (folder / INDEX).unlink(missing_ok=True)


__all__ = [
    "FIRST_BY_ID",
    "FIRST_BY_TILE",
    "Joined",
    "TileSet",
    "build_joined",
    "check_set",
    "find_set",
    "join_area",
    "read_tiles",
    "remove_city_tiles",
    "run_join",
    "write_joined",
]
