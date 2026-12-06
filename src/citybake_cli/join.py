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

The join goes through disk in three passes over the tiles in the set's order (by j, then i),
one tile at a time. Pass 1 checks every tile and decodes only its line and polygon layers to
learn which pieces belong together: every line key with the last tile holding a piece of it,
and every group of polygon pieces sharing border stretches with its root (its smallest row)
and last tile. Pass 2 reads the tiles again, whole: a feature that needs no join is final at
once, the pieces of a key or group wait in memory until the group's last tile is read and
are then joined by the rules of `citybake.tiles.join`; every final feature goes, with its
block, the keys of the format's order, its credit and its id, into a spill file per layer
in the join's partial folder (`data/baked/.<area>.join-partial/`, removed on success and on
failure). Pass 3 writes the joined file layer by layer and block by block in the file's
order, each block's features read back and sorted as the join in memory sorted them (by the
keys of the format's order, then the first input row, then the position inside a merged
group), and the header last. Held at once: one tile, the pieces still waiting and one block.
Nothing runs in parallel and every order is fixed, so the same set gives the same bytes on
every run, the bytes of the join with every tile in memory.
"""

from __future__ import annotations

import hashlib
import json
import os
import pickle
import shutil
import time
import tracemalloc
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citybake.blocks import BlockGrid
from citybake.errors import CitybakeError
from citybake.graph import renumbered, with_identities
from citybake.pipeline import (
    LICENSE,
    Credit,
    TileSource,
    attribution_line,
    credit_of,
    credited,
)
from citybake.settings import BakeSettings
from citybake.tiles import TileGrid, edge_units
from citybake.tiles.join import (
    Edge,
    block_keys,
    border_edges,
    concat_layers,
    join_line_keys,
    merge_polygon_group,
    polygon_roots,
    take_layer,
)
from citybake.tiles.tiling import LINE_LAYERS, POLYGON_LAYERS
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
    other_parts,
    read_index,
    read_sources,
    relative_tile,
    set_folder,
    tile_stem,
    write_index,
)
from citymap import (
    CityFile,
    CitymapError,
    CityWriter,
    LayerArrays,
    LayerSpec,
    read_city,
    verify_file,
)
from citymap.schema import (
    ANCHORLESS_ROWS,
    CUT_ANCHORS,
    LAYER_CODES,
    PIECE_NAMES,
    layer_name,
    off_ground_cut_ends,
)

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


def _read_ids(path: Path, counts: Mapping[str, int], where: str) -> dict[str, list[str]]:
    """A tile's id file, checked against its features per layer name."""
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
    if {name: len(values) for name, values in ids.items()} != {
        n: c for n, c in counts.items() if c
    }:
        raise CliError(f"{where}: the id file {path} does not list every feature of the tile")
    return ids


def _layer_rows(city: CityFile) -> dict[int, int]:
    """Rows per layer code in the file's order, from its row groups (every layer, read or
    not)."""
    rows: dict[int, int] = {}
    for group in city.row_groups:
        rows[group.layer] = rows.get(group.layer, 0) + group.rows
    return rows


@dataclass
class ReadTile:
    """One tile as read and checked: its index entry, the file (whole or the layers asked
    for), its rows per layer code, its sources per layer code in row order, and its ids per
    layer name when it has an id file."""

    entry: dict[str, Any]
    city: CityFile
    rows: dict[int, int]
    sources: dict[int, list[TileSource]]
    ids: dict[str, list[str]] | None


def read_tile(
    tiles: TileSet,
    entry: dict[str, Any],
    with_ids: bool,
    layers: Collection[str] | None = None,
    columns: Collection[str] | None = None,
) -> ReadTile:
    """One tile read (all layers, or the given layers and columns) and checked against the
    index: its tile, system, release, tile header settings and tool version, its side file
    of sources against its features, and its id file."""
    release = tiles.city.get("release")
    settings = tiles.city.get("settings")
    system = tiles.index.get("system")
    i, j = int(entry["i"]), int(entry["j"])
    where = f"area {tiles.key}, tile {tile_stem(i, j)}"
    city = read_city(tiles.tile_path(entry), layers=layers, columns=columns)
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
    rows = _layer_rows(city)
    listed = read_sources(tiles.tile_path(entry, SOURCES))
    expected_rows = [(code, n) for code, count in rows.items() for n in range(count)]
    if [(s.layer, s.index) for s in listed] != expected_rows:
        raise CliError(f"{where}: its side file of sources does not list its features")
    sources: dict[int, list[TileSource]] = {}
    for source in listed:
        sources.setdefault(source.layer, []).append(source)
    counts = {layer_name(code): count for code, count in rows.items()}
    ids = _read_ids(tiles.tile_path(entry, IDS), counts, where) if with_ids else None
    return ReadTile(entry, city, rows, sources, ids)


def _with_ids(tiles: TileSet, need_ids: bool) -> bool:
    """Whether every tile has its id file; required with `need_ids`."""
    with_ids = all(tiles.tile_path(e, IDS).is_file() for e in tiles.entries)
    if need_ids and not with_ids:
        missing = next(e for e in tiles.entries if not tiles.tile_path(e, IDS).is_file())
        raise CliError(
            f"area {tiles.key}: tile {tile_stem(int(missing['i']), int(missing['j']))} has no id "
            f"file ({tiles.tile_path(missing, IDS)}); bake the area with --ids to join it with "
            "--ids"
        )
    return with_ids


def _layer_error(tiles: TileSet, code: int, error: CitybakeError) -> CliError:
    return CliError(f"area {tiles.key}: layer {layer_name(code)}: {error}")


# ------------------------------------------------------------------- pass 1: the groups


@dataclass
class Plan:
    """What decides which pieces belong together, from a light pass over the tiles: per
    line layer every key with the last tile holding a piece of it, per polygon layer every
    piece of a group of two or more with its group's root (its smallest row) and every such
    group's last tile and pieces, and per layer its rows over the set."""

    with_ids: bool
    rows: dict[int, int]
    keys: dict[int, tuple[np.ndarray, np.ndarray]]
    roots: dict[int, dict[int, int]]
    group_last: dict[int, dict[int, int]]
    group_pieces: dict[int, dict[int, int]]

    def last_of(self, code: int, keys: np.ndarray) -> np.ndarray:
        """The last tile holding a piece of each key."""
        known, last = self.keys[code]
        return last[np.searchsorted(known, keys)]


def plan_join(tiles: TileSet, need_ids: bool) -> Plan:
    """Pass 1: every tile read in the set's order and checked as the join checks it, only
    its line and polygon layers decoded (the lines' piece columns alone)."""
    with_ids = _with_ids(tiles, need_ids)
    names = [layer_name(c) for c in (*LINE_LAYERS, *POLYGON_LAYERS)]
    edge = tiles.grid.edge
    offset: dict[int, int] = {}
    keys: dict[int, list[np.ndarray]] = {}
    keyed_tiles: dict[int, list[np.ndarray]] = {}
    edges: dict[int, list[Edge]] = {}
    starts: dict[int, list[int]] = {}
    numbers: dict[int, list[int]] = {}
    for number, entry in enumerate(tiles.entries):
        tile = read_tile(tiles, entry, with_ids, layers=names, columns=PIECE_NAMES)
        i, j = int(entry["i"]), int(entry["j"])
        for code, count in tile.rows.items():
            name = layer_name(code)
            if name not in LAYER_CODES:
                raise CliError(
                    f"area {tiles.key}: the tiles hold layer {name}, which no join knows"
                )
            start = offset.get(code, 0)
            offset[code] = start + count
            layer = tile.city.layers.get(name)
            if layer is None:
                continue
            if code in LINE_LAYERS:
                missing = [c for c in PIECE_NAMES if c not in layer.columns]
                if missing:
                    raise _layer_error(
                        tiles,
                        code,
                        CitybakeError(
                            f"layer {name}: a tile layer to join has no {', '.join(missing)}"
                        ),
                    )
                keyed = ~np.asarray(
                    layer.nulls.get("line_key", np.zeros(count, dtype=bool)), dtype=bool
                )
                found = np.asarray(layer.columns["line_key"], dtype=np.uint64)[keyed]
                keys.setdefault(code, []).append(found)
                keyed_tiles.setdefault(code, []).append(np.full(len(found), number, np.int64))
            else:
                n = layer.feature_count
                found_edges = border_edges(
                    layer, np.full(n, i, dtype=np.int64), np.full(n, j, dtype=np.int64), edge
                )
                edges.setdefault(code, []).extend(
                    (a, b, c, d, e, f, row + start) for a, b, c, d, e, f, row in found_edges
                )
                starts.setdefault(code, []).append(start)
                numbers.setdefault(code, []).append(number)
    by_key: dict[int, tuple[np.ndarray, np.ndarray]] = {}
    for code, found in keys.items():
        every = np.concatenate(found)
        tile_of = np.concatenate(keyed_tiles[code])
        if len(every) == 0:
            by_key[code] = (every, tile_of)
            continue
        order = np.argsort(every, kind="stable")
        sorted_keys = every[order]
        first = np.flatnonzero(np.r_[True, sorted_keys[1:] != sorted_keys[:-1]])
        by_key[code] = (sorted_keys[first], np.maximum.reduceat(tile_of[order], first))
    roots: dict[int, dict[int, int]] = {}
    group_last: dict[int, dict[int, int]] = {}
    group_pieces: dict[int, dict[int, int]] = {}
    for code, found_edges in edges.items():
        root_of = polygon_roots(found_edges)
        pieces: dict[int, int] = {}
        for root in root_of.values():
            pieces[root] = pieces.get(root, 0) + 1
        first_rows = np.asarray(starts[code], dtype=np.int64)
        tile_numbers = np.asarray(numbers[code], dtype=np.int64)
        last: dict[int, int] = {}
        for row, root in root_of.items():
            if pieces[root] < 2:
                continue
            held = int(tile_numbers[np.searchsorted(first_rows, row, side="right") - 1])
            last[root] = max(last.get(root, held), held)
        roots[code] = {row: root for row, root in root_of.items() if pieces[root] >= 2}
        group_last[code] = last
        group_pieces[code] = {root: n for root, n in pieces.items() if n >= 2}
    return Plan(with_ids, offset, by_key, roots, group_last, group_pieces)


# ------------------------------------------------------------- pass 2: joined when complete


@dataclass
class _Pieces:
    """Rows of one layer waiting to be joined, with what credits them: the rows (a layer),
    their rows over the set, their sources and their ids."""

    layer: LayerArrays
    rows: np.ndarray
    sources: list[TileSource]
    ids: list[str] | None

    def take(self, which: np.ndarray) -> _Pieces:
        which = np.asarray(which, dtype=np.int64)
        return _Pieces(
            take_layer(self.layer, which),
            self.rows[which],
            [self.sources[n] for n in which.tolist()],
            None if self.ids is None else [self.ids[n] for n in which.tolist()],
        )


def _joined_pieces(code: int, parts: Sequence[_Pieces]) -> _Pieces:
    return _Pieces(
        concat_layers(code, [p.layer for p in parts]),
        np.concatenate([p.rows for p in parts]) if parts else np.zeros(0, dtype=np.int64),
        [s for p in parts for s in p.sources],
        None if any(p.ids is None for p in parts) else [i for p in parts for i in p.ids or []],
    )


@dataclass
class _Block:
    """Where a block's features of one layer wait in the layer's spill file."""

    whole: bool
    code: int
    records: list[tuple[int, int]] = field(default_factory=list)


class _Spill:
    """The final features of the join, per layer in a spill file in the join's partial
    folder, by block: per feature its block's rows, its first input row, its join position
    and its Morton code inside the block, its credit and its id."""

    def __init__(self, folder: Path, blocks: BlockGrid, with_ids: bool) -> None:
        self.folder = folder
        self.blocks = blocks
        self.with_ids = with_ids
        self.files: dict[int, Path] = {}
        self.index: dict[int, dict[int, _Block]] = {}
        self.totals = SourceTotals()
        self.named: set[str] = set()

    def add(
        self, code: int, pieces: _Pieces, owners: Sequence[Sequence[int]], positions: np.ndarray
    ) -> None:
        """Final features of a layer: `pieces.layer` holds them, `owners` gives per feature
        the input rows (positions in `pieces`) it was made from."""
        layer = pieces.layer
        if layer.feature_count == 0:
            return
        name = layer_name(code)
        first_rows = np.empty(layer.feature_count, dtype=np.int64)
        ids: list[str] | None = [] if self.with_ids else None
        for n, own in enumerate(owners):
            rows = [int(pieces.rows[p]) for p in own]
            first_rows[n] = min(rows)
            if pieces.ids is not None:
                standing = min(own, key=lambda p: (pieces.ids[p], int(pieces.rows[p])))  # pyright: ignore[reportOptionalSubscript]
            else:
                standing = min(own, key=lambda p: int(pieces.rows[p]))
            named = sorted({d for p in own for d in pieces.sources[p].datasets})
            first = pieces.sources[standing].first_dataset
            self.totals.add(name, first, named)
            self.named.update(named)
            if first is not None:
                self.named.add(first)
            if ids is not None and pieces.ids is not None:
                ids.append(pieces.ids[standing])
        index, whole, block_code, local = block_keys(layer, self.blocks)
        order = np.argsort(index, kind="stable")
        bounds = np.flatnonzero(np.r_[True, index[order][1:] != index[order][:-1], True])
        path = self.files.setdefault(code, self.folder / f"{code}.spill")
        blocks = self.index.setdefault(code, {})
        with path.open("ab") as out:
            for a, b in zip(bounds[:-1].tolist(), bounds[1:].tolist(), strict=True):
                rows = order[a:b]
                block = int(index[rows[0]])
                record = (
                    take_layer(layer, rows),
                    first_rows[rows],
                    np.asarray(positions, dtype=np.int64)[rows],
                    local[rows],
                    None if ids is None else [ids[r] for r in rows.tolist()],
                )
                start = out.tell()
                pickle.dump(record, out, protocol=pickle.HIGHEST_PROTOCOL)
                entry = blocks.setdefault(
                    block, _Block(bool(whole[rows[0]]), int(block_code[rows[0]]))
                )
                entry.records.append((start, out.tell() - start))

    def layers(self) -> list[int]:
        return sorted(self.index)

    def block_features(self, code: int) -> Iterator[tuple[int, LayerArrays, list[str] | None]]:
        """Per block of a layer in the file's order (the whole-map block last): the block's
        features in the format's order, and their ids."""
        blocks = self.index[code]
        with self.files[code].open("rb") as stream:
            for block in sorted(blocks, key=lambda b: (blocks[b].whole, blocks[b].code)):
                records = []
                for start, length in blocks[block].records:
                    stream.seek(start)
                    records.append(pickle.loads(stream.read(length)))
                layer = concat_layers(code, [r[0] for r in records])
                first = np.concatenate([r[1] for r in records])
                positions = np.concatenate([r[2] for r in records])
                local = np.concatenate([r[3] for r in records])
                order = np.lexsort((positions, first, local))
                out = take_layer(layer, order)
                out.block = np.full(out.feature_count, block, dtype=np.int64)
                ids: list[str] | None = None
                if self.with_ids:
                    every = [i for r in records for i in r[4] or []]
                    ids = [every[n] for n in order.tolist()]
                yield block, out, ids


@dataclass
class _LayerJoin:
    """The figures of one layer's join, counted as its features are made final."""

    code: int
    rows: int = 0
    keyed: int = 0
    joints: int = 0
    part_joints: int = 0
    written: int = 0
    whole: int = 0
    cut: int = 0
    merged_pieces: int = 0
    groups_merged: int = 0
    polygons: int = 0
    failed: int = 0
    copied: int = 0

    def figures(self) -> dict[str, Any]:
        if self.code in LINE_LAYERS:
            return {
                "features_in_tiles": self.rows,
                "cut_pieces_in_tiles": self.keyed,
                "joints_at_cuts": self.joints,
                "joints_of_parts": self.part_joints,
                "pieces_joined_away": self.joints + self.part_joints,
                "written": self.written,
                "joined_at_every_cut": self.whole,
                "cut_at_the_sets_border": self.cut,
                "adds_up": self.rows - self.joints - self.part_joints == self.written,
            }
        if self.code in POLYGON_LAYERS:
            return {
                "features_in_tiles": self.rows,
                "pieces_on_shared_borders": self.merged_pieces,
                "groups_merged": self.groups_merged,
                "polygons_from_merges": self.polygons,
                "groups_kept_unmerged": self.failed,
                "copied": self.copied,
                "written": self.written,
            }
        return {"features_in_tiles": self.rows, "written": self.written}


def _alone(count: int) -> list[list[int]]:
    return [[n] for n in range(count)]


SEGMENT_CODE = 2


def _cut_end_rows(layer: LayerArrays) -> list[tuple[int, int]]:
    """The cut ends off the ground of a segment layer, (row, side), in file order."""
    if "cut_start" not in layer.columns:
        return []
    zs = layer.lists.get("zs")
    return off_ground_cut_ends(
        layer.columns["cut_start"],
        layer.columns["cut_end"],
        None if zs is None else zs.offsets,
        None if zs is None else zs.values,
    )


def _cut_end_identity(layer: LayerArrays, row: int, side: int) -> tuple[int, int, int, int]:
    """A cut end by its line's key, its cut point and its side: the same in a tile and in the
    joined file, whose rows keep their end points."""
    first = int(layer.vertex_offsets[int(layer.part_offsets[row])])
    last = int(layer.vertex_offsets[int(layer.part_offsets[row + 1])]) - 1
    v = first if side == 0 else last
    key = int(np.asarray(layer.columns["line_key"], dtype=np.uint64)[row])
    return key, int(layer.x[v]), int(layer.y[v]), side


def joined_cut_anchors(
    layer: LayerArrays, anchors: Mapping[tuple[int, int, int, int], Sequence[int]]
) -> list[int]:
    """The `cut_anchors` of rows of a joined segment layer in file order: each cut end left
    at the set's border with the integers of the tile piece whose cut end it is. A set whose
    tiles hold no `cut_anchors` (baked before the field existed) gives none, as its join did
    then."""
    out: list[int] = []
    if not anchors:
        return out
    for row, side in _cut_end_rows(layer):
        identity = _cut_end_identity(layer, row, side)
        found = anchors.get(identity)
        if found is None:
            raise CitybakeError(
                f"a cut end off the ground of the joined segments (key {identity[0]}) has no "
                "anchor in the tiles"
            )
        out += [int(v) for v in found]
    return out


def _own_end_identities(layer: LayerArrays, row: int) -> list[tuple[int, int, int, int]]:
    """The ends of a row that are its line's own (cut code 0), by `_cut_end_identity`."""
    out: list[tuple[int, int, int, int]] = []
    if int(layer.columns["cut_start"][row]) == 0:
        out.append(_cut_end_identity(layer, row, 0))
    if int(layer.columns["cut_end"][row]) == 0:
        out.append(_cut_end_identity(layer, row, 1))
    return out


def joined_anchorless_rows(
    layer: LayerArrays, ends: set[tuple[int, int, int, int]], offset: int
) -> list[int]:
    """The rows of a block of a joined segment layer, numbered from `offset`, that have a cut
    end and an end of their own that a tile's listed row of a line without a ground anchor
    has: the joined file's `anchorless_rows`."""
    out: list[int] = []
    if not ends or "cut_start" not in layer.columns:
        return out
    for row in range(layer.feature_count):
        start = int(layer.columns["cut_start"][row])
        end = int(layer.columns["cut_end"][row])
        if bool(start) == bool(end):
            continue
        if any(identity in ends for identity in _own_end_identities(layer, row)):
            out.append(offset + row)
    return out


class _Join:
    """Pass 2: the tiles read again in the set's order, whole; features that need no join
    are final at once, the pieces of a group wait until the group's last tile is read and
    are then joined by the rules of `citybake.tiles.join`."""

    def __init__(self, tiles: TileSet, plan: Plan, spill: _Spill, timer: StepTimer) -> None:
        self.tiles = tiles
        self.plan = plan
        self.spill = spill
        self.timer = timer
        self.unit = float(tiles.index["unit_m"])
        self.edge = tiles.grid.edge
        self.offset: dict[int, int] = {}
        self.specs: dict[int, LayerSpec] = {}
        self.figures: dict[int, _LayerJoin] = {}
        self.lines: dict[int, list[tuple[int, _Pieces]]] = {}
        self.groups: dict[int, dict[int, list[_Pieces]]] = {}
        self.waiting = 0
        self.most_waiting = 0
        # the road graph: every node of the set by its identity (x and y on a tile
        # grid line, else its tile and number there), to the id the join carries
        self.node_ids: dict[tuple[int, ...], int] = {}
        # the anchor beyond every cut end off the ground of the tiles, by its line's key,
        # its cut point and its side (0 start, 1 end): the joined file takes those of the
        # cut ends left at the set's border
        self.anchors: dict[tuple[int, int, int, int], list[int]] = {}
        # the own ends of the tiles' listed rows of lines without a ground anchor
        self.anchorless: set[tuple[int, int, int, int]] = set()

    def run(self) -> None:
        for number, entry in enumerate(self.tiles.entries):
            with self.timer.step("read"):
                tile = read_tile(self.tiles, entry, self.plan.with_ids)
            self._keep_anchors(tile.city)
            for code, count in tile.rows.items():
                name = layer_name(code)
                start = self.offset.get(code, 0)
                self.offset[code] = start + count
                layer = with_identities(tile.city.layers[name], self.edge, number, self.node_ids)
                self._spec(code, layer)
                ids = None if tile.ids is None else tile.ids.get(name, [])
                pieces = _Pieces(
                    layer, np.arange(start, start + count, dtype=np.int64), tile.sources[code], ids
                )
                self._take(code, number, pieces)
            self.most_waiting = max(self.most_waiting, self.waiting)
            self._complete(number)

    def _keep_anchors(self, city: CityFile) -> None:
        values = city.header.get(CUT_ANCHORS)
        segments = city.layers.get(layer_name(SEGMENT_CODE))
        if segments is None:
            return
        for row in city.header.get(ANCHORLESS_ROWS) or []:
            self.anchorless.update(_own_end_identities(segments, int(row)))
        if not values:
            return
        for n, (row, side) in enumerate(_cut_end_rows(segments)):
            self.anchors.setdefault(
                _cut_end_identity(segments, row, side), values[3 * n : 3 * n + 3]
            )

    def _spec(self, code: int, layer: LayerArrays) -> None:
        spec = LayerSpec.of(layer)
        held = self.specs.setdefault(code, spec)
        if set(held.columns) != set(spec.columns) or set(held.lists) != set(spec.lists):
            name = layer_name(code)
            raise _layer_error(
                self.tiles,
                code,
                CitybakeError(f"layer {name}: the tiles' layers hold different columns"),
            )
        if code in POLYGON_LAYERS and (spec.columns or spec.lists):
            raise _layer_error(
                self.tiles,
                code,
                CitybakeError(f"layer {layer_name(code)} has columns the join cannot merge"),
            )

    def _final(self, code: int, pieces: _Pieces, owners: Sequence[Sequence[int]]) -> None:
        with self.timer.step("blocks"):
            self.spill.add(code, pieces, owners, np.zeros(pieces.layer.feature_count, np.int64))
        self.figures.setdefault(code, _LayerJoin(code)).written += pieces.layer.feature_count

    def _take(self, code: int, number: int, pieces: _Pieces) -> None:
        figures = self.figures.setdefault(code, _LayerJoin(code))
        count = pieces.layer.feature_count
        figures.rows += count
        if code in LINE_LAYERS:
            keyed = ~np.asarray(
                pieces.layer.nulls.get("line_key", np.zeros(count, dtype=bool)), dtype=bool
            )
            uncut = np.flatnonzero(~keyed)
            if len(uncut):
                self._final(code, pieces.take(uncut), _alone(len(uncut)))
            if keyed.any():
                figures.keyed += int(keyed.sum())
                self.lines.setdefault(code, []).append((number, pieces.take(np.flatnonzero(keyed))))
                self.waiting += int(keyed.sum())
            return
        if code in POLYGON_LAYERS:
            root_of = self.plan.roots.get(code, {})
            roots = np.array([root_of.get(int(r), -1) for r in pieces.rows.tolist()], np.int64)
            alone = np.flatnonzero(roots < 0)
            if len(alone):
                figures.copied += len(alone)
                self._final(code, pieces.take(alone), _alone(len(alone)))
            waiting = self.groups.setdefault(code, {})
            for root in sorted(set(roots[roots >= 0].tolist())):
                waiting.setdefault(root, []).append(pieces.take(np.flatnonzero(roots == root)))
                self.waiting += int((roots == root).sum())
            return
        self._final(code, pieces, _alone(count))

    def _complete(self, number: int) -> None:
        for code in sorted(self.lines):
            self._complete_lines(code, number)
        for code in sorted(self.groups):
            self._complete_groups(code, number)

    def _complete_lines(self, code: int, number: int) -> None:
        slots = self.lines[code]
        done: list[_Pieces] = []
        kept: list[tuple[int, _Pieces]] = []
        for held, pieces in slots:
            keys = np.asarray(pieces.layer.columns["line_key"], dtype=np.uint64)
            complete = self.plan.last_of(code, keys) == number
            if complete.any():
                done.append(pieces.take(np.flatnonzero(complete)))
            if not complete.all():
                kept.append(
                    (held, pieces if not complete.any() else pieces.take(np.flatnonzero(~complete)))
                )
        self.lines[code] = kept
        if not done:
            return
        group = _joined_pieces(code, done)
        self.waiting -= group.layer.feature_count
        with self.timer.step("join"):
            try:
                joined = join_line_keys(group.layer, self.unit)
            except CitybakeError as error:
                raise _layer_error(self.tiles, code, error) from error
        figures = self.figures.setdefault(code, _LayerJoin(code))
        figures.joints += joined.joints
        figures.part_joints += joined.part_joints
        figures.whole += joined.whole
        figures.cut += joined.cut
        self._final(
            code, _Pieces(joined.layer, group.rows, group.sources, group.ids), joined.pieces
        )

    def _complete_groups(self, code: int, number: int) -> None:
        waiting = self.groups[code]
        last = self.plan.group_last[code]
        figures = self.figures.setdefault(code, _LayerJoin(code))
        for root in sorted(r for r in waiting if last[r] == number):
            group = _joined_pieces(code, waiting.pop(root))
            self.waiting -= group.layer.feature_count
            with self.timer.step("join"):
                merged = merge_polygon_group(group.layer, self.edge)
            if merged is None:
                figures.failed += 1
                figures.copied += group.layer.feature_count
                self._final(code, group, _alone(group.layer.feature_count))
                continue
            layer, owners = merged
            figures.groups_merged += 1
            figures.merged_pieces += group.layer.feature_count
            figures.polygons += layer.feature_count
            with self.timer.step("blocks"):
                self.spill.add(
                    code,
                    _Pieces(layer, group.rows, group.sources, group.ids),
                    owners,
                    np.arange(layer.feature_count, dtype=np.int64),
                )
            figures.written += layer.feature_count

    def check_done(self) -> None:
        left = sum(len(p) for p in self.lines.values()) + sum(len(g) for g in self.groups.values())
        if left:
            raise CliError(f"area {self.tiles.key}: pieces were left unjoined after the last tile")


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


def _header(
    tiles: TileSet, blocks: BlockGrid, named: set[str], table: Mapping[str, Credit], overture: str
) -> dict[str, Any]:
    """The joined file's header (without what the writer adds)."""
    settings: dict[str, Any] = dict(tiles.city["settings"])
    unit = float(tiles.index["unit_m"])
    grid = tiles.grid
    extent_m, _ = _extent(tiles)
    release = str(tiles.city["release"])
    datasets = credited(named, table)
    line = attribution_line(release, overture, [credit_of(d, table) for d in datasets])
    tile_grid: dict[str, Any] = {"mode": tiles.mode}
    if tiles.strip is not None:
        tile_grid["strip"] = tiles.strip
    tile_grid["size_m"] = grid.size_m
    return {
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


@dataclass
class Joined:
    """A joined file written into the join's partial folder, and what goes beside it."""

    path: Path
    size: int
    header: dict[str, Any]
    report: dict[str, Any]
    notice: str
    ids: Path | None


def partial_folder(baked: Path, key: str) -> Path:
    """The join's partial folder: its spill files and the joined file and id file until
    they are moved into place."""
    return baked / f".{key}.join-partial"


def _write_file(
    tiles: TileSet,
    spill: _Spill,
    specs: Mapping[int, LayerSpec],
    header: Mapping[str, Any],
    path: Path,
    ids_path: Path | None,
    anchors: Mapping[tuple[int, int, int, int], Sequence[int]] | None = None,
    anchorless: set[tuple[int, int, int, int]] | None = None,
) -> tuple[dict[str, Any], dict[str, int], dict[str, int]]:
    """Pass 3: per layer in code order, per block in the file's order, the block's features
    read back from the spill, put in the format's order and written as one row group; the
    header last, with the anchors of the segments' cut ends left at the set's border and the
    rows of lines without a ground anchor. Returns the header as written and the vertices and
    features per layer."""
    zstd_level = int(header["settings"]["zstd_level"])
    vertices: dict[str, int] = {}
    features: dict[str, int] = {}
    cut_anchors: list[int] = []
    anchorless_rows: list[int] = []
    ids_out = None if ids_path is None else ids_path.open("w", encoding="utf-8", newline="\n")
    try:
        if ids_out is not None:
            ids_out.write("layer\tindex\tid\n")
        with path.open("wb") as stream:
            writer = CityWriter(stream, [specs[code] for code in spill.layers()], zstd_level)
            for code in spill.layers():
                name = layer_name(code)
                count = 0
                node_numbers: dict[int, int] = {}
                rows = 0
                for _, layer, ids in spill.block_features(code):
                    writer.write(renumbered(layer, node_numbers))
                    if code == SEGMENT_CODE:
                        cut_anchors += joined_cut_anchors(layer, anchors or {})
                        anchorless_rows += joined_anchorless_rows(layer, anchorless or set(), rows)
                    rows += layer.feature_count
                    vertices[name] = vertices.get(name, 0) + len(layer.x)
                    if ids_out is not None and ids is not None:
                        for identifier in ids:
                            ids_out.write(f"{name}\t{count}\t{identifier}\n")
                            count += 1
                    else:
                        count += layer.feature_count
                features[name] = count
            if cut_anchors:
                header = {**header, CUT_ANCHORS: cut_anchors}
            if anchorless_rows:
                header = {**header, ANCHORLESS_ROWS: anchorless_rows}
            full = writer.close(header)
    except (CitymapError, CitybakeError) as error:
        raise CliError(f"area {tiles.key}: the joined file cannot be written: {error}") from error
    finally:
        if ids_out is not None:
            ids_out.close()
    verify_file(path, full["row_groups"])
    return full, vertices, features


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
    """Check the set and join its tiles through disk: the joined file and, with `write_ids`,
    its id file written into the join's partial folder (`partial_folder`), with the report
    and the notice. One tile, the pieces of the groups not yet complete and one block are
    held at a time. Python's allocations are traced only with `trace_memory`."""
    from citybake_cli.bake import size_figures_of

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
    partial = partial_folder(baked, tiles.key)
    try:
        with timer.step("read"):
            check_set(tiles)
            plan = plan_join(tiles, write_ids)
        shutil.rmtree(partial, ignore_errors=True)
        partial.mkdir(parents=True)
        settings: dict[str, Any] = dict(tiles.city["settings"])
        unit = float(tiles.index["unit_m"])
        _, extent_units = _extent(tiles)
        blocks = BlockGrid.over(extent_units, edge_units(float(settings["block_m"]), unit))
        spill = _Spill(partial, blocks, plan.with_ids)
        join = _Join(tiles, plan, spill, timer)
        join.run()
        join.check_done()
        header = _header(tiles, blocks, spill.named, table, attribution["overture"])
        path = partial / f"{tiles.key}{CITY}"
        ids_path = partial / f"{tiles.key}{IDS}" if write_ids else None
        with timer.step("encode"):
            full, vertices, features = _write_file(
                tiles, spill, join.specs, header, path, ids_path, join.anchors, join.anchorless
            )
        for spilled in spill.files.values():
            spilled.unlink()
        if trace_memory:
            traced["tracemalloc_peak"] = int(tracemalloc.get_traced_memory()[1])
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    finally:
        pa.set_memory_pool(previous)
        if tracing:
            tracemalloc.stop()
    total = time.perf_counter() - started
    process = process_memory()
    size = path.stat().st_size
    sources = spill.totals.result(table)
    rule = FIRST_BY_ID if plan.with_ids else FIRST_BY_TILE
    figures = {layer_name(code): join.figures[code].figures() for code in spill.layers()}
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
        "sizes": size_figures_of(pq.ParquetFile(path).metadata, size, vertices, features, full),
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
            "most_pieces_waiting": join.most_waiting,
            "note": (
                "the join's peak in Arrow's allocator; the process's peaks as the operating "
                "system counts them (resident: working set on Windows, resident set on Linux; "
                "private: private bytes on Windows), null where the system gives none, a join "
                "inside a bake counting the bake; the most line and polygon pieces kept "
                "waiting for their group's last tile at once"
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
    return Joined(path, size, header, report, notice, ids_path)


def joined_paths(baked: Path, key: str) -> dict[str, Path]:
    return {
        "city": baked / f"{key}{CITY}",
        "notice": baked / f"{key}.{NOTICE}",
        "report": baked / f"{key}.{REPORT}",
        "ids": baked / f"{key}{IDS}",
    }


def write_joined(baked: Path, key: str, joined: Joined) -> Path:
    """Move the joined file and its id file from the join's partial folder into place and
    write the notice and the report beside them, each text through a temporary file and a
    rename; an id file of an earlier join is removed when no ids are written. The partial
    folder is removed."""
    paths = joined_paths(baked, key)
    sources: dict[str, Path] = {"city": joined.path}
    texts: dict[str, bytes] = {
        "notice": joined.notice.encode("utf-8"),
        "report": (json.dumps(joined.report, indent=1, ensure_ascii=False) + "\n").encode(),
    }
    if joined.ids is not None:
        sources["ids"] = joined.ids
    baked.mkdir(parents=True, exist_ok=True)
    temporary = {name: paths[name].with_name(paths[name].name + ".tmp") for name in texts}
    try:
        for name, data in texts.items():
            temporary[name].write_bytes(data)
        for name in ("city", "notice", "report", "ids"):
            if name in sources:
                os.replace(sources[name], paths[name])
            elif name in temporary:
                os.replace(temporary[name], paths[name])
    finally:
        for path in temporary.values():
            path.unlink(missing_ok=True)
        shutil.rmtree(joined.path.parent, ignore_errors=True)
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
        f"{key}: {len(tiles.entries)} tiles joined into {path} ({joined.size} bytes, "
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
    baked_dir: Path | None = None,
) -> Path:
    """`citybake join <area>`: the tiles of the area in the bake settings' tile mode, the
    city tiles into the joined city file and, when the set holds terrain tiles, those into
    the joined terrain file. A set with terrain tiles and no city tiles joins its terrain.
    `baked_dir` is the folder of the tiles and the joined files, `<data_dir>/baked` by
    default."""
    from citybake_cli.bake import load_attribution, load_settings
    from citybake_cli.terrain_join import has_terrain, join_terrain

    settings = load_settings(settings_path)
    baked = baked_dir if baked_dir is not None else data_dir / "baked"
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
    given = [
        float(e["infrastructure_overhang_m"])
        for e in entries
        if e.get("infrastructure_overhang_m") is not None
    ]
    if given:
        city["infrastructure_overhang_m"] = max(given)
    else:
        city.pop("infrastructure_overhang_m", None)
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
    "plan_join",
    "read_tile",
    "remove_city_tiles",
    "run_join",
    "write_joined",
]
