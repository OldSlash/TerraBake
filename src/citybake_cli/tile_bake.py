"""The bake of an area by tiles: chunk after chunk, into a point set or grid strips.

The area's tiles (`citybake_cli.areas.area_tiles`) are split into balanced chunks
(`citybake_cli.warning.area_chunks`) baked one after the other: for each chunk the segment
rows whose box overlaps the chunk's tiles widened by the margin are read, and the rows of
every other type whose box overlaps the tiles (`citybake_cli.raw_read`); `citybake.pipeline`
bakes them into the chunk's tiles. Every tile is encoded and written with its side file of
sources (and with `--ids` its id file) into a partial folder; the outcomes, figures, credits
and sizes of the chunks are put together as they come. When every chunk is done the anchors
at the seams are completed over every tile of the output folder (`SetBake.complete_seams`),
only the header of a tile whose anchors change written again; then the set's previous city
files are replaced by the new ones, and then the common fields and the city part of
`index.json`; terrain files and the index's other parts stay. A failure leaves the set or
strip folder as it was and no partial folder behind.

What a tile holds depends on its square, the fetch, the settings and the tiles baked around
it alone; nothing of the run (the margin, the chunk size, the output choice, the layers,
times) goes into a tile. Every order is fixed, so the same fetch, area file and settings give
the same bytes on every run.
"""

from __future__ import annotations

import hashlib
import json
import multiprocessing
import os
import shutil
import time
import tracemalloc
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citybake.errors import CitybakeError
from citybake.figures import combine, finish
from citybake.graph import finish_graph_figures
from citybake.layers import LAYERS, columns_of, default_layers, raw_types
from citybake.layers.base import RawLayer
from citybake.pipeline import (
    OUTSIDE,
    OUTSIDE_CODE,
    SKIPPED,
    STEP_ORDER,
    WRITTEN,
    ChunkInput,
    ChunkLayer,
    Credit,
    TileOutput,
    TileSource,
    attribution_line,
    bake_chunk,
    credit_of,
    credited,
    deduplicated,
    finish_polygon_figures,
    tile_id,
)
from citybake.settings import BakeSettings
from citybake.tiles import TileGrid
from citybake.tiles.seams import (
    Piece,
    TileId,
    header_changes,
    merged_fields,
    open_ends,
    pieces_of,
    resolve,
    tile_fields,
    tiles_across,
)
from citybake.tiles.tiling import POLYGON_LAYERS
from citybake.timing import StepTimer
from citybake_cli import __version__
from citybake_cli.areas import Area, Box, area_tiles
from citybake_cli.errors import CliError
from citybake_cli.fetch import covers, fetch_region, measuring_pool, outline_record
from citybake_cli.figure_store import FigureStore
from citybake_cli.process_memory import process_memory
from citybake_cli.raw_read import (
    LAST_READER,
    ReadFigures,
    joined_raw,
    raw_from_table,
    read_region,
    region_box,
)
from citybake_cli.terrain_bake import (
    TERRAIN_NOTICE,
    TERRAIN_PART,
    answer_city_tiles,
    terrain_part_after_headers,
)
from citybake_cli.tile_set import (
    CITY,
    CITY_PART,
    GRID,
    IDS,
    NOTICE,
    REPORT,
    SOURCES,
    grid_report,
    other_parts,
    read_index,
    read_sources,
    relative_tile,
    set_folder,
    sources_bytes,
    strip_folder,
    tile_stem,
    tiles_folder,
    write_index,
    write_index_streamed,
)
from citybake_cli.warning import Chunk, area_chunks, warn
from citymap import CitymapError, city_bytes, read_city
from citymap.schema import ANCHORLESS_ROWS, CUT_ANCHORS, HEADER_KEY, layer_name
from citymap.writer import file_header, rewrite_header

ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/"
DBCL_URL = "https://opendatacommons.org/licenses/dbcl/1-0/"
NO_LABEL = np.uint32(0xFFFFFFFF)
FIGURES = "figures"  # the folder of figure values in the partial folder
ENTRIES = "index-entries.jsonl"  # the index entries of the tiles written, in the partial folder
TOOL = {"name": "citybake", "version": __version__}


# --------------------------------------------------------------------------- accumulators


def _groups(keys: np.ndarray, codes: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """The order that sorts entries by key (then by code, earlier entries first on a tie)
    and the positions in that order where a key starts."""
    order = np.lexsort((keys,) if codes is None else (codes, keys))
    sorted_keys = keys[order]
    first = np.ones(len(order), dtype=bool)
    first[1:] = sorted_keys[1:] != sorted_keys[:-1]
    return order, np.flatnonzero(first)


class KeySet:
    """A sorted set of 64-bit keys, each kept until the last chunk that reads its row."""

    def __init__(self) -> None:
        self.keys = np.zeros(0, dtype=np.uint64)
        self.last = np.zeros(0, dtype=np.int64)

    def contains(self, keys: np.ndarray) -> np.ndarray:
        if len(self.keys) == 0 or len(keys) == 0:
            return np.zeros(len(keys), dtype=bool)
        position = np.searchsorted(self.keys, keys)
        inside = position < len(self.keys)
        found = np.zeros(len(keys), dtype=bool)
        found[inside] = self.keys[position[inside]] == keys[inside]
        return found

    def add(self, keys: np.ndarray, last: np.ndarray) -> None:
        if len(keys) == 0:
            return
        every = np.concatenate([self.keys, np.asarray(keys, dtype=np.uint64)])
        lasts = np.concatenate([self.last, np.asarray(last, dtype=np.int64)])
        order, starts = _groups(every)
        self.keys = every[order][starts]
        self.last = np.maximum.reduceat(lasts[order], starts)

    def release(self, number: int) -> None:
        """Forget the keys no chunk after `number` reads."""
        keep = self.last > number
        self.keys, self.last = self.keys[keep], self.last[keep]


Entries = tuple[np.ndarray, np.ndarray, dict[str, np.ndarray], np.ndarray]


class Outcomes:
    """The outcome of every raw row of one layer over the chunks of a set, by key: written
    when any chunk wrote it, else its drop reason, else outside the tiles; with its labels
    and tallies, which are the row's own. Of the rows read twice the entry with the smallest
    code counts, the earlier one on a tie.

    A row waits (key, code, label and tally codes, last reading chunk) while a later chunk
    reads it too; after its last reading chunk it is added to the totals (per code, per
    label, per tally) and released."""

    def __init__(self) -> None:
        self.reasons: list[str] = []
        self.tables: dict[str, dict[str, int]] = {}
        self.tally_names: list[str] = []
        self.code_counts = np.zeros(256, dtype=np.int64)
        self.label_counts: dict[str, np.ndarray] = {}
        self.tally_counts: dict[str, int] = {}
        self.waiting: Entries | None = None

    @property
    def waiting_rows(self) -> int:
        return 0 if self.waiting is None else len(self.waiting[0])

    def _code(self, reason: str) -> int:
        if reason not in self.reasons:
            self.reasons.append(reason)
            if len(self.reasons) >= OUTSIDE_CODE - 1:
                raise CliError("too many drop reasons in one layer")
        return self.reasons.index(reason) + 1

    def add(self, layer: ChunkLayer, number: int) -> None:
        """Take the rows of chunk `number`, then count and release every row that no later
        chunk reads."""
        mapping = np.arange(256, dtype=np.uint8)
        for code, reason in enumerate(layer.reasons):
            mapping[code + 1] = self._code(reason)
        codes = mapping[layer.codes]
        columns: dict[str, np.ndarray] = {}
        for name, values in layer.labels.items():
            table = self.tables.setdefault(name, {})
            column = np.full(len(values), NO_LABEL, dtype=np.uint32)
            for n, value in enumerate(values.tolist()):
                if value is not None:
                    column[n] = table.setdefault(str(value), len(table))
            columns["label:" + name] = column
        for name, values in layer.tallies.items():
            if name not in self.tally_names:
                self.tally_names.append(name)
            columns["tally:" + name] = np.asarray(values, dtype=bool).astype(np.uint32)
        last = (
            np.full(len(codes), number, dtype=np.int64)
            if layer.last_reader is None
            else np.asarray(layer.last_reader, dtype=np.int64)
        )
        entries = (np.asarray(layer.keys, dtype=np.uint64), codes, columns, last)
        merged = _merged([*([self.waiting] if self.waiting is not None else []), entries])
        self.waiting = None
        self._settle(merged, merged[3] <= number)

    def _settle(self, entries: Entries, final: np.ndarray) -> None:
        """Count the entries marked final; keep the others waiting."""
        keys, codes, columns, last = entries
        self.code_counts += np.bincount(codes[final], minlength=256).astype(np.int64)
        for name, column in columns.items():
            chosen = column[final]
            if name.startswith("label:"):
                label = name[len("label:") :]
                found = np.bincount(
                    chosen[chosen != NO_LABEL].astype(np.int64),
                    minlength=len(self.tables[label]),
                )
                held = self.label_counts.get(label, np.zeros(0, dtype=np.int64))
                size = max(len(held), len(found))
                total = np.zeros(size, dtype=np.int64)
                total[: len(held)] += held
                total[: len(found)] += found
                self.label_counts[label] = total
            else:
                tally = name[len("tally:") :]
                self.tally_counts[tally] = self.tally_counts.get(tally, 0) + int(
                    (chosen == 1).sum()
                )
        wait = ~final
        if wait.any():
            self.waiting = (
                keys[wait],
                codes[wait],
                {n: v[wait] for n, v in columns.items()},
                last[wait],
            )

    def result(self) -> tuple[dict[str, Any], dict[str, Any]]:
        """The layer's accounting and the figures of its rows."""
        if self.waiting is not None:
            waiting, self.waiting = self.waiting, None
            self._settle(waiting, np.ones(len(waiting[0]), dtype=bool))
        counts = self.code_counts
        read = int(counts.sum() - counts[SKIPPED])
        written = int(counts[WRITTEN])
        dropped = {reason: int(counts[number + 1]) for number, reason in enumerate(self.reasons)}
        dropped[OUTSIDE] = int(counts[OUTSIDE_CODE])
        accounting = {
            "read": read,
            "written": written,
            "dropped": dropped,
            "adds_up": written + sum(dropped.values()) == read,
        }
        figures: dict[str, Any] = {}
        for name, table in self.tables.items():
            found = np.zeros(len(table), dtype=np.int64)
            held = self.label_counts.get(name, np.zeros(0, dtype=np.int64))
            found[: len(held)] = held
            labels = {code: label for label, code in table.items()}
            figures[name] = {
                labels[code]: int(found[code]) for code in sorted(labels, key=lambda c: labels[c])
            }
        for name in self.tally_names:
            figures[name] = self.tally_counts.get(name, 0)
        return accounting, figures


def _merged(parts: Sequence[Entries]) -> Entries:
    """Entries of several chunks, one per key: the smallest code, the earlier entry on a
    tie, with its labels and tallies, and the latest last reading chunk of the key."""
    names = sorted({n for _, _, columns, _ in parts for n in columns})
    keys = np.concatenate([k for k, _, _, _ in parts])
    codes = np.concatenate([c for _, c, _, _ in parts])
    last = np.concatenate([lr for _, _, _, lr in parts])
    columns = {
        n: np.concatenate(
            [c[n] if n in c else np.full(len(k), NO_LABEL, dtype=np.uint32) for k, _, c, _ in parts]
        )
        for n in names
    }
    if len(keys) == 0:
        return keys, codes, columns, last
    order, starts = _groups(keys, codes)
    chosen = order[starts]
    return (
        keys[chosen],
        codes[chosen],
        {n: v[chosen] for n, v in columns.items()},
        np.maximum.reduceat(last[order], starts),
    )


@dataclass
class LayerTotals:
    """What the chunks give for one layer: its outcomes, the figures of the whole features
    each chunk was the first to write, the figures of its tiles, the rows in the tiles, and
    the keys of the whole features written so far that a later chunk reads too. With a
    store, the per-feature values and listed items of the figures wait in its files."""

    outcomes: Outcomes = field(default_factory=Outcomes)
    figures: Any = None
    tiles: Any = None
    rows: int = 0
    seen: KeySet = field(default_factory=KeySet)
    store: FigureStore | None = None

    def add(self, layer: ChunkLayer, dedupe: bool, number: int) -> None:
        """Add chunk `number`; then release what no later chunk reads."""
        self.outcomes.add(layer, number)
        owned = layer.written.copy()
        if dedupe and owned.any():
            owned[owned] = ~self.seen.contains(layer.feature_keys[owned])
            last = (
                np.full(len(owned), number, dtype=np.int64)
                if layer.feature_last_reader is None
                else np.asarray(layer.feature_last_reader, dtype=np.int64)
            )
            self.seen.add(layer.feature_keys[owned], last[owned])
        self.seen.release(number)
        self.figures = combine(self.figures, self._kept(layer.summarise(owned), layer, "figures"))
        self.tiles = combine(self.tiles, self._kept(layer.tiles or None, layer, "tiles"))
        self.rows += layer.rows

    def _kept(self, tree: Any, layer: ChunkLayer, kind: str) -> Any:
        return (
            tree if self.store is None or tree is None else self.store.put(tree, layer.name, kind)
        )


@dataclass
class SizeTotals:
    """Sizes summed over the tiles of a set."""

    file_bytes: int = 0
    header_bytes: int = 0
    sources_bytes: int = 0
    layers: dict[str, dict[str, Any]] = field(default_factory=dict)
    tile_bytes: list[int] = field(default_factory=list)
    empty: int = 0

    def resize(self, before: int, after: int) -> None:
        """A tile whose header was written again: its bytes `before` and `after`."""
        self.file_bytes += after - before
        self.header_bytes += after - before
        self.tile_bytes[self.tile_bytes.index(before)] = after

    def add(self, figures: Mapping[str, Any], sources: int, features: int) -> None:
        self.file_bytes += int(figures["file_bytes"])
        self.header_bytes += int(figures["header_bytes"])
        self.sources_bytes += sources
        self.tile_bytes.append(int(figures["file_bytes"]))
        if features == 0:
            self.empty += 1
        for name, entry in figures["layers"].items():
            total = self.layers.setdefault(
                name, {"stored": 0, "raw": 0, "features": 0, "vertices": 0, "columns": {}}
            )
            for key in ("stored", "raw", "features", "vertices"):
                total[key] += int(entry[key])
            for path, cell in entry["columns"].items():
                into = total["columns"].setdefault(path, {"stored": 0, "raw": 0})
                into["stored"] += int(cell["stored"])
                into["raw"] += int(cell["raw"])

    def result(self, tiles_km2: float) -> dict[str, Any]:
        layers = {
            name: {**entry, "columns": dict(sorted(entry["columns"].items()))}
            for name, entry in sorted(self.layers.items(), key=lambda e: layer_code(e[0]))
        }

        def per(layer: str, key: str) -> float | None:
            entry = layers.get(layer)
            if not entry or not entry[key]:
                return None
            return round(entry["stored"] / entry[key], 3)

        sizes = sorted(self.tile_bytes)
        return {
            "file_bytes": self.file_bytes,
            "header_bytes": self.header_bytes,
            "layers": layers,
            "bytes_per_building": per("buildings", "features"),
            "bytes_per_building_vertex": per("buildings", "vertices"),
            "bytes_per_line_vertex": per("segments", "vertices"),
            "bytes_per_km2": round(self.file_bytes / tiles_km2, 1) if tiles_km2 else None,
            "tiles": {
                "count": len(sizes),
                "smallest_bytes": sizes[0] if sizes else 0,
                "median_bytes": float(np.median(sizes)) if sizes else 0.0,
                "largest_bytes": sizes[-1] if sizes else 0,
                "without_features": self.empty,
            },
            "side_files_bytes": self.sources_bytes,
        }


def layer_code(name: str) -> int:
    return int(LAYERS[name].CODE) if name in LAYERS else 999


class SourceTotals:
    """Per dataset and layer, the tile features whose first source it is and the features
    that name it."""

    def __init__(self) -> None:
        self.first: dict[str, dict[str, int]] = {}
        self.named: dict[str, dict[str, int]] = {}

    def add(self, layer: str, first: str | None, datasets: Sequence[str]) -> None:
        if first is not None:
            entry = self.first.setdefault(first, {})
            entry[layer] = entry.get(layer, 0) + 1
        for dataset in datasets:
            entry = self.named.setdefault(dataset, {})
            entry[layer] = entry.get(layer, 0) + 1

    def result(self, table: Mapping[str, Credit]) -> dict[str, dict[str, Any]]:
        found = set(self.first) | set(self.named)
        out: dict[str, dict[str, Any]] = {}
        for dataset in credited(found, table):
            credit = credit_of(dataset, table)
            first = self.first.get(dataset, {})
            named = self.named.get(dataset, {})
            layers = sorted(set(first) | set(named), key=layer_code)
            out[dataset] = {
                "credit": credit.credit,
                "licence": credit.licence,
                "url": credit.url,
                "first_source": {layer: first.get(layer, 0) for layer in layers},
                "named": {layer: named.get(layer, 0) for layer in layers},
            }
        return out


# ------------------------------------------------------------------------------ reading


@dataclass
class ReadBoxes:
    """The read boxes of every chunk of a bake in baking order: over the chunk's tiles, and
    over the tiles widened by the margin (the segment network)."""

    tiles: list[Box]
    network: list[Box]


def read_boxes(chunks: Sequence[Chunk], margin_m: float) -> ReadBoxes:
    return ReadBoxes(
        [region_box(c.grid, c.region_m(0.0)) for c in chunks],
        [region_box(c.grid, c.region_m(margin_m)) for c in chunks],
    )


def read_chunk(
    folder: Path,
    chunk: Chunk,
    layers: Sequence[str],
    margin_m: float,
    boxes: ReadBoxes | None = None,
    number: int = 0,
) -> tuple[dict[str, RawLayer], dict[str, ReadFigures]]:
    """The raw rows of one chunk for the given layers: segments over the chunk's tiles
    widened by the margin, every other type over the tiles; each type read once. Given the
    read boxes of every chunk and this chunk's number, every raw row carries the last chunk
    that reads it."""
    tiles_box = region_box(chunk.grid, chunk.region_m(0.0))
    network_box = region_box(chunk.grid, chunk.region_m(margin_m))
    network_type = LAYERS["segments"].RAW_TYPE
    needed: dict[str, set[str]] = {}
    for name in layers:
        module = LAYERS[name]
        for raw_type in raw_types(module):
            needed.setdefault(raw_type, {"id"}).update(columns_of(module, raw_type))
    tables: dict[str, pa.Table] = {}
    lasts: dict[str, np.ndarray | None] = {}
    figures: dict[str, ReadFigures] = {}
    for raw_type in sorted(needed):
        network = raw_type == network_type
        box = network_box if network else tiles_box
        readers = None if boxes is None else (boxes.network if network else boxes.tiles)
        table, figures[raw_type] = read_region(
            folder / f"{raw_type}.parquet", sorted(needed[raw_type]), box, readers, number
        )
        lasts[raw_type] = None
        if readers is not None:
            lasts[raw_type] = table.column(LAST_READER).to_numpy().astype(np.int64)
            table = table.drop_columns([LAST_READER])
        tables[raw_type] = table
    raws: dict[str, RawLayer] = {}
    for name in layers:
        module = LAYERS[name]
        parts = [
            (t, raw_from_table(tables[t], columns_of(module, t), f"{t}.parquet", lasts[t]))
            for t in raw_types(module)
        ]
        raws[name] = joined_raw(parts)
    return raws, figures


# ------------------------------------------------------------------------------ checks


def area_of_fetch(key: str, manifest: Mapping[str, Any], areas_dir: Path | None, mode: str) -> Area:
    """The area of a bake: its area file when `areas_dir` holds one, else the outline the
    fetch recorded, else the box of the fetch."""
    from citybake_cli.areas import Box, area_from_mapping, load_area

    if areas_dir is not None and (areas_dir / f"{key}.toml").is_file():
        return load_area(areas_dir, key, mode=mode)
    outline = manifest.get("outline")
    name = str(manifest.get("name", key))
    if isinstance(outline, dict):
        data: dict[str, Any] = {"name": name}
        for field_name in ("anchor", "size_m", "polygon", "box"):
            value = outline.get(field_name)  # pyright: ignore[reportUnknownMemberType]
            if value is not None:
                data[field_name] = value
        if "polygon" in data:
            data.pop("size_m", None)
        area = area_from_mapping(key, data, "the fetch's manifest")
    else:
        area = Area.from_box(key, name, Box(*(float(v) for v in manifest["box"])))
    area.check_mode(mode)
    return area


def check_cover(
    area: Area, folder: Path, manifest: Mapping[str, Any], settings: BakeSettings
) -> None:
    """Stop when the fetch's box does not hold the area's tiles widened by the margin."""
    region = fetch_region(area, settings.tiles, settings.unit_m)
    if not covers(manifest, region):
        raise CliError(
            f"area {area.key}: the fetch of release {manifest.get('release')} in {folder} does "
            f"not hold the area's tiles of {settings.tiles.size_m:g} m with a "
            f"{settings.tiles.margin_m:g} m margin; run `citybake fetch {area.key} --force` "
            "to fetch it again"
        )


def _common(grid: TileGrid, settings: BakeSettings) -> dict[str, Any]:
    """The fields of an index common to every part."""
    fields: dict[str, Any] = {"mode": grid.mode, "system": grid.system()}
    if grid.mode == "point":
        fields["anchor"] = [grid.tm.lon0, grid.tm.lat0]
    else:
        fields["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
    fields["size_m"] = settings.tiles.size_m
    fields["unit_m"] = settings.unit_m
    return fields


FIELD_NAMES = {
    "mode": "the tile mode (mode)",
    "anchor": "the anchor (anchor)",
    "strip": "the strip (strip)",
    "size_m": "the tile edge (size_m)",
    "unit_m": "the coordinate unit (unit_m)",
    "system": "the coordinate system (system)",
}


def check_index(folder: Path, grid: TileGrid, settings: BakeSettings, where: str) -> None:
    """Stop when the folder's index holds another part (terrain) whose tiles differ from
    this bake's in mode, anchor or strip, tile edge or unit."""
    index = read_index(folder)
    if index is None or not other_parts(index):
        return
    common = _common(grid, settings)
    for name in ("mode", "anchor", "strip", "size_m", "unit_m"):
        if name in index and name in common and index[name] != common[name]:
            raise CliError(
                f"{where}: the index {folder / 'index.json'} holds the "
                f"{', '.join(other_parts(index))} part for {FIELD_NAMES[name]} "
                f"{index[name]!r}, and this bake has {common[name]!r}; bake with the same "
                "tiles or move that part away"
            )


def check_strip(
    folder: Path, grid: TileGrid, settings: BakeSettings, release: str, layers: Sequence[str]
) -> None:
    """Stop when a strip folder holds city tiles of another release, other tile header
    settings, other layers, another tile edge or unit, or another tool version."""
    check_index(folder, grid, settings, f"strip {grid.strip}")
    index = read_index(folder)
    if index is None or CITY_PART not in index:
        return
    city: dict[str, Any] = index[CITY_PART]
    pairs = [
        ("release", city.get("release"), release),
        ("tile header settings", city.get("settings"), settings.header_dict()),
        ("layers", city.get("layers"), list(layers)),
        ("tile edge", index.get("size_m"), settings.tiles.size_m),
        ("coordinate unit", index.get("unit_m"), settings.unit_m),
        ("tool version", (city.get("tool") or {}).get("version"), __version__),
    ]
    for what, held, mine in pairs:
        if held != mine:
            raise CliError(
                f"strip {grid.strip}: the folder {folder} holds tiles with the {what} "
                f"{json.dumps(held, sort_keys=True)}, and this bake has "
                f"{json.dumps(mine, sort_keys=True)}; a strip holds one release, one set of "
                "tile settings, one layer list, one tile edge and one tool version"
            )


# ------------------------------------------------------------------------------ the bake

MEMORY_NOTE = (
    "the largest peak of a chunk in Arrow's allocator; the process's peaks as the operating "
    "system counts them (resident: working set on Windows, resident set on Linux; private: "
    "private bytes on Windows), null where the system gives none"
)
TRACED_NOTE = "; with --trace-memory the largest peak of a chunk in Python's tracemalloc"


def _mib(value: int | None) -> str:
    return "unknown" if value is None else f"{value / 2**20:.0f} MiB"


def _footer_start(data: bytes) -> int:
    return len(data) - 8 - int.from_bytes(data[-8:-4], "little")


def same_but_seams(old: bytes, new: bytes) -> bool:
    """Whether two city files are one tile whose seams may differ: the same bytes before
    the footer and the same header but for `cut_anchors` and `anchorless_rows`."""
    if old[: _footer_start(old)] != new[: _footer_start(new)]:
        return False
    a, _ = file_header(old)
    b, _ = file_header(new)
    for header in (a, b):
        header.pop(CUT_ANCHORS, None)
        header.pop(ANCHORLESS_ROWS, None)
    return a == b


@dataclass
class EncodedTile:
    """A tile encoded: its file's and side file's bytes, its id file's text (with ids), and
    what the index and the report take from it."""

    i: int
    j: int
    data: bytes
    side: bytes
    ids: str | None
    vertices: dict[str, int]
    features: dict[str, int]
    overhang: int
    attribution: str
    datasets: list[str]
    sources: list[TileSource]
    infrastructure_overhang: int | None = None


def encode_tile(tile: TileOutput, zstd_level: int, write_ids: bool) -> EncodedTile:
    from citybake_cli.tile_set import ids_text

    return EncodedTile(
        tile.i,
        tile.j,
        city_bytes(tile.header, tile.layers, zstd_level=zstd_level),
        sources_bytes(tile.sources),
        ids_text(tile.ids) if write_ids else None,
        {layer_name(a.code): len(a.x) for a in tile.layers},
        {layer_name(a.code): a.feature_count for a in tile.layers},
        tile.overhang,
        str(tile.header["attribution"]),
        list(tile.datasets),
        list(tile.sources),
        tile.infrastructure_overhang,
    )


@dataclass
class ChunkJob:
    """What the bake of any chunk of a set needs; sent once to every worker process."""

    folder: Path
    layers: list[str]
    settings: BakeSettings
    table: dict[str, Credit]
    attribution: dict[str, str]
    release: str
    boxes: ReadBoxes
    chunks: list[Chunk]
    write_ids: bool
    trace_memory: bool


@dataclass
class ChunkWork:
    """What one chunk's bake gives the bookkeeping: the rows read, the tiles encoded, the
    layers' accounting and figures, the step times and the chunk's own memory figures (with
    the worker process's peaks when a worker baked it)."""

    read: dict[str, ReadFigures]
    tiles: list[EncodedTile]
    layers: dict[str, ChunkLayer]
    steps: dict[str, float]
    seconds: float
    arrow_peak: int
    traced: dict[str, int]
    worker: dict[str, Any] | None
    seams: list[Piece] = field(default_factory=list)


def work_chunk(job: ChunkJob, number: int, timer: StepTimer) -> ChunkWork:
    """Read, bake and encode chunk `number` of the job: everything of a chunk that does not
    depend on the chunks before it."""
    chunk = job.chunks[number]
    previous = pa.default_memory_pool()
    pool = measuring_pool(previous)
    pa.set_memory_pool(pool)
    started = time.perf_counter()
    try:
        with timer.step("read"):
            raws, read = read_chunk(
                job.folder, chunk, job.layers, job.settings.tiles.margin_m, job.boxes, number
            )
        result = bake_chunk(
            ChunkInput(chunk.grid, chunk.tiles, raws, job.release),
            job.settings,
            job.table,
            job.attribution["overture"],
            TOOL,
            layers=job.layers,
            timer=timer,
        )
        del raws
        with timer.step("encode"):
            tiles = [encode_tile(t, job.settings.zstd_level, job.write_ids) for t in result.tiles]
    finally:
        pa.set_memory_pool(previous)
    return ChunkWork(
        read,
        tiles,
        result.layers,
        {},
        time.perf_counter() - started,
        int(pool.max_memory() or 0),
        {},
        None,
        result.seams,
    )


_WORKER: dict[str, ChunkJob] = {}


def start_worker(job: ChunkJob) -> None:
    """The start of a worker process: the job, and the tracer when asked for."""
    _WORKER["job"] = job
    if job.trace_memory:
        tracemalloc.start()


def work_in_worker(number: int) -> ChunkWork:
    """Chunk `number` baked in a worker process, with the worker's step times and memory; an
    error names the chunk."""
    job = _WORKER["job"]
    timer = StepTimer()
    if job.trace_memory:
        tracemalloc.reset_peak()
    try:
        work = work_chunk(job, number, timer)
    except (CitybakeError, CliError) as error:
        raise CliError(f"chunk {number + 1} of {len(job.chunks)}: {error}") from None
    work.steps = dict(timer.seconds)
    if job.trace_memory:
        work.traced = {"tracemalloc_peak": int(tracemalloc.get_traced_memory()[1])}
    memory = process_memory()
    work.worker = {
        "pid": os.getpid(),
        "peak_resident": memory["peak_resident"],
        "peak_private": memory["peak_private"],
    }
    return work


@dataclass
class TileRecord:
    """A written tile: its grid and place, its overhang, and where its index entry starts in
    the partial folder's entry file."""

    grid: TileGrid
    i: int
    j: int
    overhang_m: float
    offset: int
    infrastructure_overhang_m: float | None = None


def infrastructure_overhang_m(overhangs: Iterable[float | None]) -> float | None:
    """The largest infrastructure overhang of the tiles that report one, None when none does
    (the bake has no infrastructure layer)."""
    given = [v for v in overhangs if v is not None]
    return max(given) if given else None


@dataclass
class SetBake:
    """One bake of an area by tiles, from its fetch into a partial folder."""

    area: Area
    folder: Path
    manifest: Mapping[str, Any]
    baked: Path
    settings: BakeSettings
    layers: list[str]
    write_ids: bool
    table: Mapping[str, Credit]
    attribution: Mapping[str, str]
    log: Callable[[str], None] = print
    trace_memory: bool = False
    workers: int = 1
    totals: dict[str, LayerTotals] = field(default_factory=dict)
    sizes: SizeTotals = field(default_factory=SizeTotals)
    sources: SourceTotals = field(default_factory=SourceTotals)
    records: list[TileRecord] = field(default_factory=list)
    chunk_entries: list[dict[str, Any]] = field(default_factory=list)
    networks: list[dict[str, Any]] = field(default_factory=list)
    boxes: ReadBoxes | None = None
    store: FigureStore | None = None
    worker_peaks: dict[int, dict[str, Any]] = field(default_factory=dict)
    # the seams: the pieces of the bake's tiles with a cut end off the ground, each tile's
    # `cut_anchors` and `anchorless_rows` as written, the grid tiles its strip already holds
    # (checked once the seams are complete), and the strip's other tiles the seams rewrote
    pieces: list[Piece] = field(default_factory=list)
    seam_fields: dict[TileId, tuple[list[int], list[int]]] = field(default_factory=dict)
    held: list[tuple[TileGrid, TileId, Path]] = field(default_factory=list)
    others: dict[TileId, dict[str, Any]] = field(default_factory=dict)
    # in a strip, the terrain tiles whose anchors the bake brought up to date: their bytes
    terrain: dict[TileId, bytes] = field(default_factory=dict)

    @property
    def mode(self) -> str:
        return self.settings.tiles.mode

    @property
    def release(self) -> str:
        return str(self.manifest["release"])

    def partial(self) -> Path:
        if self.mode == "point":
            return self.baked / f".{self.area.key}.partial"
        return self.baked / GRID / f".{self.area.key}.partial"

    def tile_dir(self, grid: TileGrid) -> Path:
        """Where a tile goes in the partial folder."""
        if self.mode == "point":
            return self.partial() / "tiles"
        return self.partial() / str(int(grid.strip))  # pyright: ignore[reportArgumentType]

    def final_tile_dir(self, grid: TileGrid) -> Path:
        if self.mode == "point":
            return tiles_folder(set_folder(self.baked, self.area.key), "point")
        return strip_folder(self.baked, int(grid.strip))  # pyright: ignore[reportArgumentType]

    def entries_file(self) -> Path:
        return self.partial() / ENTRIES

    def entries(self, records: Sequence[TileRecord]) -> Iterator[dict[str, Any]]:
        """The index entries of the given tiles, read one at a time from the entry file."""
        with self.entries_file().open("rb") as lines:
            for record in records:
                lines.seek(record.offset)
                yield json.loads(lines.readline().decode("utf-8"))

    def write_tile(self, grid: TileGrid, tile: TileOutput, timer: StepTimer) -> None:
        """Encode one tile and write it, its side file and its id file into the partial
        folder; in grid mode, stop when the strip already holds the tile with other bytes."""
        with timer.step("encode"):
            encoded = encode_tile(tile, self.settings.zstd_level, self.write_ids)
        self.place_tile(grid, encoded)

    def place_tile(self, grid: TileGrid, tile: EncodedTile) -> None:
        """Write an encoded tile, its side file and its id file into the partial folder and
        account for it; in grid mode, note a tile the strip already holds, to check once the
        seams are complete."""
        from citybake_cli.bake import size_figures

        data, side = tile.data, tile.side
        digest = hashlib.sha256(data).hexdigest()
        stem = tile_stem(tile.i, tile.j)
        if self.mode == "grid":
            held = self.final_tile_dir(grid) / (stem + CITY)
            if held.is_file():
                self.held.append((grid, tile_id(grid, tile.i, tile.j), held))
        target = self.tile_dir(grid)
        target.mkdir(parents=True, exist_ok=True)
        (target / (stem + CITY)).write_bytes(data)
        (target / (stem + SOURCES)).write_bytes(side)
        if tile.ids is not None:
            (target / (stem + IDS)).write_text(tile.ids, encoding="utf-8", newline="\n")
        vertices, features = tile.vertices, tile.features
        metadata = pq.ParquetFile(pa.BufferReader(data)).metadata.metadata or {}
        written_header = json.loads(metadata[HEADER_KEY])
        self.seam_fields[tile_id(grid, tile.i, tile.j)] = (
            list(written_header.get(CUT_ANCHORS, [])),
            list(written_header.get(ANCHORLESS_ROWS, [])),
        )
        self.sizes.add(
            size_figures(data, vertices, features, written_header),
            len(side),
            sum(features.values()),
        )
        names = {int(LAYERS[n].CODE): n for n in LAYERS}
        for source in tile.sources:
            self.sources.add(names[source.layer], source.first_dataset, source.datasets)
        overhang = round(tile.overhang * self.settings.unit_m, 4)
        infrastructure = (
            None
            if tile.infrastructure_overhang is None
            else round(tile.infrastructure_overhang * self.settings.unit_m, 4)
        )
        entry = {
            "i": tile.i,
            "j": tile.j,
            "file": relative_tile(self.mode, tile.i, tile.j),
            "bytes": len(data),
            "sha256": digest,
            "features": dict(sorted(features.items(), key=lambda e: layer_code(e[0]))),
            "overhang_m": overhang,
            "credit": tile.attribution,
            "datasets": list(tile.datasets),
            "sources": {
                "file": relative_tile(self.mode, tile.i, tile.j, SOURCES),
                "bytes": len(side),
                "sha256": hashlib.sha256(side).hexdigest(),
            },
        }
        if infrastructure is not None:
            entry["infrastructure_overhang_m"] = infrastructure
        # the entry waits in the partial folder until the index is written
        line = (json.dumps(entry, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
        with self.entries_file().open("ab") as out:
            offset = out.tell()
            out.write(line)
        self.records.append(TileRecord(grid, tile.i, tile.j, overhang, offset, infrastructure))

    def job(self, chunks: Sequence[Chunk]) -> ChunkJob:
        """What the bake of a chunk needs, the same in every process."""
        assert self.boxes is not None
        return ChunkJob(
            self.folder,
            list(self.layers),
            self.settings,
            dict(self.table),
            dict(self.attribution),
            self.release,
            self.boxes,
            list(chunks),
            self.write_ids,
            self.trace_memory,
        )

    def run(self, chunks: Sequence[Chunk], estimates: Mapping[str, Any]) -> dict[str, Any]:
        """Bake every chunk into the partial folder; return the report. Python's allocations
        are traced only with `trace_memory`: the tracer slows the bake several times. With
        more than one worker, the chunks are baked in that many processes at once and their
        results taken in baking order."""
        timer = StepTimer()
        started = time.perf_counter()
        previous = pa.default_memory_pool()
        self.boxes = read_boxes(chunks, self.settings.tiles.margin_m)
        self.store = FigureStore(self.partial() / FIGURES)
        job = self.job(chunks)
        if self.workers > 1:
            self._in_workers(job, chunks, timer)
            self.complete_seams(timer)
            return self._report(chunks, timer, time.perf_counter() - started, estimates)
        tracing = self.trace_memory and not tracemalloc.is_tracing()
        if tracing:
            tracemalloc.start()
        try:
            for number, chunk in enumerate(chunks):
                if self.trace_memory:
                    tracemalloc.reset_peak()
                t0 = time.perf_counter()
                work = work_chunk(job, number, timer)
                self._account(number, chunk, work, t0)
        finally:
            if tracing:
                tracemalloc.stop()
            pa.set_memory_pool(previous)
        self.complete_seams(timer)
        return self._report(chunks, timer, time.perf_counter() - started, estimates)

    # --------------------------------------------------------------------- the seams

    def complete_seams(self, timer: StepTimer) -> None:
        """Give every cut end off the ground of the bake's tiles its anchor on the line
        through every tile of the output folder, rewriting only the header of a tile whose
        `cut_anchors` or `anchorless_rows` change; in grid mode the strips' other tiles that
        those lines enter are read (their segment layer), and rewritten through the partial
        folder when their anchors change. Then a tile a strip already holds is checked."""
        with timer.step("seams_after"):
            mine = {tile_id(r.grid, r.i, r.j): r for r in self.records}
            pieces = list(self.pieces)
            loaded: dict[TileId, tuple[Path, list[Piece], tuple[list[int], list[int]]]] = {}
            if self.mode == "grid":
                self._load_others(set(mine), pieces, loaded)
            final = resolve(pieces, set(mine))
            by_tile: dict[TileId, list[Piece]] = {}
            for piece in pieces:
                by_tile.setdefault(piece.tile, []).append(piece)
            for tile, record in mine.items():
                fields = tile_fields(by_tile.get(tile, []), final, tile)
                if fields != self.seam_fields.get(tile, ([], [])):
                    self._rewrite_mine(record, tile, fields)
            for tile, (path, found, held) in sorted(loaded.items()):
                fields = merged_fields(found, final, tile, held)
                if fields != held:
                    self._rewrite_other(tile, path, fields)
        if self.mode == "grid":
            self._check_held()
            with timer.step("seams_after"):
                self._answer_terrain()

    def _answer_terrain(self) -> None:
        """The last step in a strip: the terrain tile beside every city tile the bake wrote or
        rewrote, where the strip holds one that no longer answers that tile's anchors, its
        header alone written again into the partial folder (`terrain_bake.answer_city_tiles`),
        to replace it when the bake is placed."""
        by_strip: dict[int, dict[tuple[int, int], Path]] = {}
        for record in self.records:
            strip = int(record.grid.strip)  # pyright: ignore[reportArgumentType]
            path = self.tile_dir(record.grid) / (tile_stem(record.i, record.j) + CITY)
            by_strip.setdefault(strip, {})[(record.i, record.j)] = path
        for strip, i, j in self.others:
            path = self.partial() / str(int(strip)) / (tile_stem(i, j) + CITY)  # pyright: ignore[reportArgumentType]
            by_strip.setdefault(int(strip), {})[(i, j)] = path  # pyright: ignore[reportArgumentType]
        for strip, tiles in sorted(by_strip.items()):
            written = answer_city_tiles(
                strip_folder(self.baked, strip),
                GRID,
                tiles,
                self.settings.unit_m,
                self.partial() / str(strip),
            )
            for (i, j), data in written.items():
                self.terrain[(strip, i, j)] = data
        if self.terrain:
            self.log(
                f"{self.area.key}: the anchors of {len(self.terrain)} terrain tiles of the strip "
                "updated to their city tiles"
            )

    def _load_others(
        self,
        mine: set[TileId],
        pieces: list[Piece],
        loaded: dict[TileId, tuple[Path, list[Piece], tuple[list[int], list[int]]]],
    ) -> None:
        """The strips' tiles, not baked now, that the lines through the bake's tiles enter:
        read one after another, as long as such a line leaves the tiles read off the
        ground into a tile the strip holds."""
        grids = {r.grid.strip: r.grid for r in self.records}
        while True:
            wanted: set[TileId] = set()
            for piece, side in open_ends(pieces, mine):
                grid = grids[piece.tile[0]]
                for tile in tiles_across(grid, piece, side):
                    if tile not in mine and tile not in loaded:
                        wanted.add(tile)
            found_any = False
            for tile in sorted(wanted):
                strip, i, j = tile
                path = strip_folder(self.baked, int(strip)) / (tile_stem(i, j) + CITY)  # pyright: ignore[reportArgumentType]
                if not path.is_file():
                    loaded[tile] = (path, [], ([], []))  # nothing there: not asked again
                    continue
                try:
                    city = read_city(path.read_bytes(), layers=["segments"])
                except (OSError, CitymapError) as error:
                    raise CliError(f"cannot read the seams of {path}: {error}") from error
                segments = city.layers.get("segments")
                found = [] if segments is None else pieces_of(segments, tile, grids[strip].unit_m)
                held = (
                    list(city.header.get(CUT_ANCHORS, [])),
                    list(city.header.get(ANCHORLESS_ROWS, [])),
                )
                loaded[tile] = (path, found, held)
                pieces += found
                found_any = True
            if not found_any:
                for tile in [t for t, (p, _, _) in loaded.items() if not p.is_file()]:
                    del loaded[tile]
                return

    def _rewrite_mine(
        self, record: TileRecord, tile: TileId, fields: tuple[list[int], list[int]]
    ) -> None:
        """A tile of the bake with its seams completed: its header written again in the
        partial folder, its index entry and the sizes brought up to date."""
        path = self.tile_dir(record.grid) / (tile_stem(record.i, record.j) + CITY)
        data = path.read_bytes()
        try:
            new = rewrite_header(data, header_changes(*fields))
        except CitymapError as error:
            raise CliError(f"tile {path.name}: the seams cannot be written: {error}") from error
        path.write_bytes(new)
        (entry,) = list(self.entries([record]))
        entry["bytes"] = len(new)
        entry["sha256"] = hashlib.sha256(new).hexdigest()
        line = (json.dumps(entry, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")
        with self.entries_file().open("ab") as out:
            record.offset = out.tell()
            out.write(line)
        self.sizes.resize(len(data), len(new))
        self.seam_fields[tile] = fields

    def _rewrite_other(self, tile: TileId, path: Path, fields: tuple[list[int], list[int]]) -> None:
        """A tile of a strip that another bake wrote, with its seams completed: written with
        its new header into the partial folder, to replace it when the bake is placed."""
        data = path.read_bytes()
        try:
            new = rewrite_header(data, header_changes(*fields))
        except CitymapError as error:
            raise CliError(f"tile {path}: the seams cannot be written: {error}") from error
        strip, i, j = tile
        target = self.partial() / str(int(strip))  # pyright: ignore[reportArgumentType]
        target.mkdir(parents=True, exist_ok=True)
        (target / (tile_stem(i, j) + CITY)).write_bytes(new)
        self.others[tile] = {"bytes": len(new), "sha256": hashlib.sha256(new).hexdigest()}

    def _check_held(self) -> None:
        """Every tile of the bake that its strip already holds: the same bytes before the
        footer and the same header but for the seams, or the bake stops."""
        for grid, tile, held in self.held:
            stem = tile_stem(tile[1], tile[2])
            new = (self.tile_dir(grid) / (stem + CITY)).read_bytes()
            old = held.read_bytes()
            if not same_but_seams(old, new):
                raise CliError(
                    f"strip {grid.strip}: tile {stem} baked for area {self.area.key} has "
                    f"SHA-256 {hashlib.sha256(new).hexdigest()}, and the strip holds it with "
                    f"SHA-256 {hashlib.sha256(old).hexdigest()} in {held}; a grid tile must have "
                    "the same bytes from every area but for the anchors at its seams"
                )

    def _in_workers(self, job: ChunkJob, chunks: Sequence[Chunk], timer: StepTimer) -> None:
        """The chunks baked by a pool of `spawn` processes, handed out in baking order; the
        results taken in that order, so that the bookkeeping sees the sequence of one
        process. On any failure the pool is stopped."""
        context = multiprocessing.get_context("spawn")
        with context.Pool(self.workers, initializer=start_worker, initargs=(job,)) as pool:
            results = pool.imap(work_in_worker, range(len(chunks)))
            for number, chunk in enumerate(chunks):
                work = next(results)
                for name, seconds in work.steps.items():
                    timer.seconds[name] = timer.seconds.get(name, 0.0) + seconds
                self._account(number, chunk, work, time.perf_counter() - work.seconds)
                if work.worker is not None:
                    self.worker_peaks[work.worker["pid"]] = work.worker

    def _account(self, number: int, chunk: Chunk, work: ChunkWork, t0: float) -> None:
        """A chunk's tiles written and its layers added to the totals, in baking order; its
        entry in the report."""
        for tile in work.tiles:
            self.place_tile(chunk.grid, tile)
        self.pieces += work.seams
        for name, layer in work.layers.items():
            totals = self.totals.setdefault(name, LayerTotals(store=self.store))
            totals.add(layer, deduplicated(name), number)
        seconds = time.perf_counter() - t0
        traced: dict[str, int] = dict(work.traced)
        if self.trace_memory and work.worker is None:
            traced["tracemalloc_peak"] = int(tracemalloc.get_traced_memory()[1])
        margin = self.settings.tiles.margin_m
        memory, estimated_seconds = chunk.estimate(margin)
        entry: dict[str, Any] = {
            "number": number,
            "strip": chunk.grid.strip,
            "columns": list(chunk.columns),
            "rows": list(chunk.rows),
            "tiles": len(chunk.tiles),
            "read": {raw_type: figures.as_dict() for raw_type, figures in work.read.items()},
            "written": {
                name: int((layer.codes == WRITTEN).sum()) for name, layer in work.layers.items()
            },
            "network": {
                name: layer.network for name, layer in work.layers.items() if layer.network
            },
            "estimate": {"memory_bytes": round(memory), "seconds": round(estimated_seconds, 1)},
            "total_seconds": round(seconds, 3),
        }
        worker = work.worker
        arrow = work.arrow_peak
        del work
        # after the chunk's own objects are gone: what the bake keeps between chunks
        process = process_memory()
        entry["memory"] = {
            **traced,
            "arrow_pool_peak": arrow,
            "resident_after": process["resident"],
            "peak_resident_so_far": process["peak_resident"],
            # kept for a later chunk that reads them too (all layers)
            "waiting_rows": sum(t.outcomes.waiting_rows for t in self.totals.values()),
            "waiting_features": sum(len(t.seen.keys) for t in self.totals.values()),
        }
        if worker is not None:
            entry["memory"]["worker_peak_resident"] = worker["peak_resident"]
            entry["memory"]["worker_peak_private"] = worker["peak_private"]
        self.chunk_entries.append(entry)
        self.log(
            f"{self.area.key}: chunk {number + 1}, {len(chunk.tiles)} tiles, {seconds:.1f} s, "
            f"resident {_mib(process['resident'])}, peak so far {_mib(process['peak_resident'])}"
            + (f", tracemalloc peak {_mib(traced['tracemalloc_peak'])}" if traced else "")
        )

    # -------------------------------------------------------------------- the report

    def tiles_km2(self) -> float:
        n = self.settings.tiles.size_m / 1000.0
        return len(self.records) * n * n

    def layer_figures(self) -> tuple[dict[str, Any], dict[str, Any]]:
        accounting: dict[str, Any] = {}
        figures: dict[str, Any] = {}
        for name in self.layers:
            totals = self.totals.get(name, LayerTotals())
            entry, rows = totals.outcomes.result()
            entry["rows_in_tiles"] = totals.rows
            accounting[name] = entry
            tree = combine(combine(totals.figures, rows), {"in_tiles": totals.tiles or {}})
            done = finish(tree)
            if LAYERS[name].CODE in POLYGON_LAYERS:
                tolerance = self.settings.tolerance(LAYERS[name].TOLERANCE_KEY)
                done = finish_polygon_figures(done, tolerance)
            in_tiles = done.get("in_tiles", {})
            if isinstance(in_tiles, dict) and "graph" in in_tiles:
                done["in_tiles"] = {**in_tiles, "graph": finish_graph_figures(in_tiles["graph"])}
            figures[name] = done
        return accounting, figures

    def _report(
        self,
        chunks: Sequence[Chunk],
        timer: StepTimer,
        total: float,
        estimates: Mapping[str, Any],
    ) -> dict[str, Any]:
        accounting, figures = self.layer_figures()
        arrow = [c["memory"]["arrow_pool_peak"] for c in self.chunk_entries]
        process = process_memory()
        memory: dict[str, Any] = {}
        measured: dict[str, Any] = {"process_peak_resident": process["peak_resident"]}
        if self.trace_memory:
            peak = max((c["memory"]["tracemalloc_peak"] for c in self.chunk_entries), default=0)
            memory["tracemalloc_peak"] = peak
            measured["largest_chunk_tracemalloc_peak"] = peak
        memory.update(
            {
                "arrow_pool_peak": max(arrow, default=0),
                "process_peak_resident": process["peak_resident"],
                "process_peak_private": process["peak_private"],
                "note": MEMORY_NOTE + (TRACED_NOTE if self.trace_memory else ""),
            }
        )
        if self.workers > 1:
            memory["workers"] = self.workers
            memory["worker_peaks"] = [
                {k: v for k, v in peak.items() if k != "pid"}
                for _, peak in sorted(self.worker_peaks.items())
            ]
            memory["note"] += (
                "; with workers, the process's figures are the main process's and each "
                "worker's peaks are listed apart"
            )
        grids = {c.grid.strip: c.grid for c in chunks}
        overhangs = [r.overhang_m for r in self.records]
        infrastructure = infrastructure_overhang_m(
            r.infrastructure_overhang_m for r in self.records
        )
        set_figures: dict[str, Any] = {}
        if infrastructure is not None:
            set_figures["infrastructure_overhang_m"] = infrastructure
        return {
            "area": self.area.key,
            "name": self.area.name,
            "release": self.release,
            "tool": dict(TOOL),
            "settings": self.settings.as_dict(),
            "layers_baked": list(self.layers),
            "set": {
                "mode": self.mode,
                "systems": [_common(g, self.settings) for g in grids.values()],
                "size_m": self.settings.tiles.size_m,
                "unit_m": self.settings.unit_m,
                "margin_m": self.settings.tiles.margin_m,
                "chunk": self.settings.tiles.chunk,
                "tiles": len(self.records),
                "tiles_km2": round(self.tiles_km2(), 4),
                "chunks": len(chunks),
                "fetched_box": list(self.manifest["box"]),
                "outline": outline_record(self.area),
                "km2": round(self.area.km2(), 4),
                "overhang_m": max(overhangs, default=0.0),
                **set_figures,
            },
            "layers": accounting,
            "figures": figures,
            "sizes": self.sizes.result(self.tiles_km2()),
            "chunks": self.chunk_entries,
            "estimate": dict(estimates),
            "measured": {"memory": measured, "total_seconds": round(total, 3)},
            "steps_seconds": {
                name: round(timer.seconds[name], 4)
                for name in ("read", *STEP_ORDER)
                if name in timer.seconds
            },
            "total_seconds": round(total, 3),
            "memory": memory,
            "sources": self.sources.result(self.table),
        }


# ------------------------------------------------------------------------- the notice


def notice_text(
    title: str,
    release: str,
    sources: Mapping[str, Mapping[str, Any]],
    table: Mapping[str, Credit],
    overture: str,
    areas: Sequence[Mapping[str, Any]],
    description: str,
    settings: Mapping[str, Any],
    tool_source: str,
    attribution: Mapping[str, str],
) -> str:
    """The notice of a set or strip folder over every tile it holds."""
    line = attribution_line(release, overture, [credit_of(d, table) for d in sources])
    lines = [
        f"NOTICE for {title}",
        "",
        f"These files are databases made from Overture Maps data, release {release}. Each tile",
        "(<i>_<j>.city.parquet) is a database made available under the Open Database License",
        "(ODbL) 1.0:",
        ODBL_URL,
        "Any rights in individual contents of the database are licensed under the Database",
        f"Contents License: {DBCL_URL}",
        "",
        "Each tile carries its own credit line, built from the sources of its own features, in",
        "its header (attribution) and in index.json beside this notice. Hand the tiles on with",
        "this notice and index.json; a tile handed on alone goes with this notice.",
        "",
        "Credit line over every tile:",
        line,
        "",
        "Sources. Tile features are counted under the dataset of their first source entry; the",
        "counts of each layer add up to its features in the tiles. A dataset may also be named",
        "in further source entries, for example for a height.",
    ]
    for dataset, entry in sources.items():
        first = ", ".join(f"{layer} {count}" for layer, count in entry["first_source"].items())
        named = ", ".join(f"{layer} {count}" for layer, count in entry["named"].items())
        lines.append(f"- {dataset} ({entry['licence']}): {entry['credit']}")
        lines.append(f"  first source of: {first}; named by: {named}")
        if entry["url"]:
            lines.append(f"  {entry['url']}")
    lines += ["", f"Overture release: {release}"]
    for area in areas:
        west, south, east, north = area["box"]
        lines.append(
            f"Area {area['key']} ({area['name']}); box of the fetched data (west, south, east, "
            f"north, degrees): {west}, {south}, {east}, {north}"
        )
    lines += [
        description,
        "",
        "How these files were made:",
        f"- tool: {TOOL['name']} {TOOL['version']}; its source: {tool_source or 'not stated'}",
        f"- settings: {json.dumps(settings, sort_keys=True)}",
        f"- credits worded after {attribution['page']}, read on {attribution['read']}",
        "",
    ]
    return "\n".join(lines)


def _sources_of_folder(folder: Path, entries: Sequence[Mapping[str, Any]]) -> SourceTotals:
    """The credits of every tile a strip index lists, from their side files."""
    names = {int(LAYERS[n].CODE): n for n in LAYERS}
    totals = SourceTotals()
    for entry in entries:
        for source in read_sources(folder / str(entry["sources"]["file"])):
            totals.add(names[source.layer], source.first_dataset, source.datasets)
    return totals


# ------------------------------------------------------------------------- into place


def _city_part(bake: SetBake, entries: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """The city part of an index over the given tile entries, sorted by (j, i)."""
    part: dict[str, Any] = {
        "release": bake.release,
        "settings": bake.settings.header_dict(),
        "layers": list(bake.layers),
        "tool": dict(TOOL),
        "overhang_m": max((e["overhang_m"] for e in entries), default=0.0),
        "tiles": sorted(entries, key=lambda e: (e["j"], e["i"])),
    }
    infrastructure = infrastructure_overhang_m(e.get("infrastructure_overhang_m") for e in entries)
    if infrastructure is not None:
        part["infrastructure_overhang_m"] = infrastructure
    return part


def place_point_set(bake: SetBake) -> Path:
    """Move a point set from its partial folder into `data/baked/<area>/`: the previous
    city files out, the new ones in, then the index's common fields and city part."""
    partial = bake.partial()
    folder = set_folder(bake.baked, bake.area.key)
    grid = bake.records[0].grid
    tiles = folder / "tiles"
    tiles.mkdir(parents=True, exist_ok=True)
    for suffix in (CITY, SOURCES, IDS):
        for path in sorted(tiles.glob("*" + suffix)):
            path.unlink()
    for name in (NOTICE, REPORT):
        (folder / name).unlink(missing_ok=True)
    for path in sorted((partial / "tiles").iterdir()):
        path.replace(tiles / path.name)
    for name in (NOTICE, REPORT):
        (partial / name).replace(folder / name)
    index = read_index(folder) or {}
    kept = {k: v for k, v in index.items() if k in other_parts(index)}
    # the tile list is streamed from the entry file, one entry at a time, sorted by (j, i)
    records = sorted(bake.records, key=lambda r: (r.j, r.i))
    city = _city_part(bake, [])
    city.update(
        {
            "overhang_m": max((r.overhang_m for r in records), default=0.0),
            "area": {"key": bake.area.key, "name": bake.area.name},
            "margin_m": bake.settings.tiles.margin_m,
            "chunk": bake.settings.tiles.chunk,
            "output": bake.settings.output.as_dict(),
            "box": list(bake.manifest["box"]),
        }
    )
    infrastructure = infrastructure_overhang_m(r.infrastructure_overhang_m for r in records)
    if infrastructure is not None:
        city["infrastructure_overhang_m"] = infrastructure
    write_index_streamed(
        folder,
        {**kept, **_common(grid, bake.settings), CITY_PART: city},
        CITY_PART,
        bake.entries(records),
    )
    shutil.rmtree(partial, ignore_errors=True)
    return folder


def place_strips(bake: SetBake) -> list[Path]:
    """Move grid tiles from the partial folder into their strip folders, adding to each
    strip's index and rebuilding its notice from every tile it holds."""
    partial = bake.partial()
    by_strip: dict[int, list[TileRecord]] = {}
    for record in bake.records:
        by_strip.setdefault(int(record.grid.strip), []).append(record)  # pyright: ignore[reportArgumentType]
    folders: list[Path] = []
    for strip, records in sorted(by_strip.items()):
        grid = records[0].grid
        folder = strip_folder(bake.baked, strip)
        folder.mkdir(parents=True, exist_ok=True)
        source = partial / str(strip)
        for path in sorted(source.iterdir()):
            # a tile the strip holds is replaced: the same tile, its seams completed (checked)
            path.replace(folder / path.name)
        index = read_index(folder) or {}
        kept = {k: v for k, v in index.items() if k in other_parts(index)}
        written = {(i, j): data for (s, i, j), data in bake.terrain.items() if s == strip}
        if written and TERRAIN_PART in kept:
            # the terrain tiles whose anchors the bake brought up to date: their entries
            kept[TERRAIN_PART], terrain_notice = terrain_part_after_headers(
                folder, index, written, bake.settings.tool_source
            )
            if terrain_notice is not None:
                (folder / TERRAIN_NOTICE).write_text(terrain_notice, encoding="utf-8", newline="\n")
        old: dict[str, Any] = index.get(CITY_PART) or {}
        entries = {(int(e["i"]), int(e["j"])): e for e in old.get("tiles", [])}
        for (other_strip, i, j), figures in bake.others.items():
            if other_strip == strip and (i, j) in entries:
                entries[(i, j)] = {**entries[(i, j)], **figures}
        for entry in bake.entries(records):
            entries[(int(entry["i"]), int(entry["j"]))] = entry
        city = _city_part(bake, list(entries.values()))
        areas: dict[str, Any] = dict(old.get("areas", {}))
        areas[bake.area.key] = {
            "name": bake.area.name,
            "box": list(bake.manifest["box"]),
            "margin_m": bake.settings.tiles.margin_m,
            "chunk": bake.settings.tiles.chunk,
            "output": bake.settings.output.as_dict(),
            "tiles": sorted([[r.i, r.j] for r in records], key=lambda t: (t[1], t[0])),
        }
        city["areas"] = dict(sorted(areas.items()))
        index = {**kept, **_common(grid, bake.settings), CITY_PART: city}
        text = strip_notice(
            folder,
            strip,
            city,
            grid,
            bake.release,
            bake.table,
            bake.attribution,
            bake.settings,
        )
        (folder / NOTICE).write_text(text, encoding="utf-8", newline="\n")
        write_index(folder, index)
        folders.append(folder)
    shutil.rmtree(partial, ignore_errors=True)
    return folders


def strip_notice(
    folder: Path,
    strip: int,
    city: Mapping[str, Any],
    grid: TileGrid,
    release: str,
    table: Mapping[str, Credit],
    attribution: Mapping[str, str],
    settings: BakeSettings,
) -> str:
    """The notice of a strip folder, built from every tile its index's city part lists and
    naming every area baked into it."""
    totals = _sources_of_folder(folder, city["tiles"])
    sources = totals.result(table)
    area_list = [{"key": k, **v} for k, v in city["areas"].items()]
    return notice_text(
        f"the grid tiles of strip {strip} in {folder.name}",
        release,
        sources,
        table,
        attribution["overture"],
        area_list,
        f"Tiles: {len(city['tiles'])} of {settings.tiles.size_m:g} m on the world's "
        f"strip {strip} (longitudes {strip} to {strip + 1} degrees), in the transverse "
        f"Mercator of the strip on {grid.system()['ellipsoid']}",
        settings.as_dict(),
        settings.tool_source,
        attribution,
    )


# ----------------------------------------------------------------------------- entry


def bake_area(
    area: Area,
    folder: Path,
    baked: Path,
    settings: BakeSettings,
    table: Mapping[str, Credit],
    attribution: Mapping[str, str],
    layers: Sequence[str] | None = None,
    write_ids: bool = False,
    log: Callable[[str], None] = print,
    trace_memory: bool = False,
    workers: int = 1,
) -> tuple[Path, dict[str, Any]]:
    """Bake an area from a fetch folder (a release folder with its manifest) into tiles
    under `baked` (`data/baked/`); return the set folder (point mode) or the grid folder,
    and the report. Checks the fetch's cover and the set's index before reading any raw
    row, prints the size warning, and leaves the set or strips as they were on a failure.
    With `trace_memory` the report also gives Python's allocation peaks."""
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    wanted = list(layers) if layers else default_layers(settings)
    tiles = settings.tiles
    found = area_tiles(area, tiles, settings.unit_m)
    check_cover(area, folder, manifest, settings)
    bake = SetBake(
        area,
        folder,
        manifest,
        baked,
        settings,
        wanted,
        write_ids,
        table,
        attribution,
        log,
        trace_memory,
        workers,
    )
    if tiles.mode == "point":
        check_index(set_folder(baked, area.key), found[0][0], settings, f"area {area.key}")
    else:
        for grid, _ in found:
            check_strip(
                strip_folder(baked, int(grid.strip)),  # pyright: ignore[reportArgumentType]
                grid,
                settings,
                bake.release,
                wanted,
            )
    estimate = warn(area, tiles, settings.unit_m)
    chunks = area_chunks(found, tiles.chunk)
    partial = bake.partial()
    shutil.rmtree(partial, ignore_errors=True)
    partial.mkdir(parents=True)
    try:
        report = bake.run(chunks, {**asdict(estimate), "source": "the size warning"})
        # in the order it was built, as the step times run; the index sorts its keys
        report_text = json.dumps(report, indent=1, ensure_ascii=False) + "\n"
        if tiles.mode == "point":
            sources = report["sources"]
            notice = notice_text(
                f"the tile set of area {area.key} ({area.name})",
                bake.release,
                sources,
                table,
                attribution["overture"],
                [{"key": area.key, "name": area.name, "box": manifest["box"]}],
                _point_description(bake, found[0][0]),
                settings.as_dict(),
                settings.tool_source,
                attribution,
            )
            (partial / NOTICE).write_text(notice, encoding="utf-8", newline="\n")
            (partial / REPORT).write_text(report_text, encoding="utf-8", newline="\n")
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    if tiles.mode == "point":
        return place_point_set(bake), report
    place_strips(bake)
    path = grid_report(baked, area.key)
    path.write_text(report_text, encoding="utf-8", newline="\n")
    return baked / GRID, report


def _point_description(bake: SetBake, grid: TileGrid) -> str:
    system = grid.system()
    return (
        f"Tiles: {len(bake.records)} of {bake.settings.tiles.size_m:g} m counted from the "
        f"anchor {system['longitude_of_origin']}, {system['latitude_of_origin']} (degrees), "
        f"in the transverse Mercator of the anchor on {system['ellipsoid']}"
    )
