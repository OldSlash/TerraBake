"""The join of a set with every tile in memory, as `citybake join` did before it joined
through disk; kept as the reference the join through disk is compared with."""

from __future__ import annotations

import hashlib
import json
import os
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from citybake.blocks import BlockGrid
from citybake.errors import CitybakeError
from citybake.pipeline import LICENSE, Credit, TileSource, attribution_line, credited
from citybake.tiles import TileGrid, edge_units
from citybake.tiles.join import JoinedLayer, in_blocks, join_layer
from citybake.timing import StepTimer
from citybake_cli import __version__
from citybake_cli.areas import Area
from citybake_cli.bake import load_attribution
from citybake_cli.errors import CliError
from citybake_cli.join import TileSet, check_set, find_set
from citybake_cli.terrain_bake import (
    TERRAIN_NOTICE,
    TERRAIN_PART,
    TERRAIN_REPORT,
    SetCounts,
    attribution_of,
    ordered_sources,
    set_notice_text,
)
from citybake_cli.terrain_join import _box as _terrain_box  # pyright: ignore[reportPrivateUsage]
from citybake_cli.terrain_join import _name_of, find_terrain  # pyright: ignore[reportPrivateUsage]
from citybake_cli.terrain_settings import TerrainSettings
from citybake_cli.tile_bake import TOOL, SourceTotals
from citybake_cli.tile_set import (
    GRID,
    IDS,
    SOURCES,
    ids_text,
    json_text,
    read_sources,
    relative_tile,
    tile_stem,
)
from citymap import CityFile, LayerArrays, city_bytes, read_city, read_terrain, terrain_bytes
from citymap.errors import CitymapError
from citymap.schema import LAYER_CODES, layer_name
from citymap.terrain import SUFFIX, tile_points


@dataclass
class ReadTile:
    """One tile as read: its place (`i`, `j`), the file, its sources per layer code in row
    order, and its ids per layer name when it has an id file."""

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
    """Every tile of the set read and checked against the set; and whether every tile has
    its id file (required with `need_ids`)."""
    release = tiles.city.get("release")
    settings = tiles.city.get("settings")
    system = tiles.grid.system()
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
                    f"and the set {json.dumps(wanted, sort_keys=True)}; bake the area again"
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
    unit = float(tiles.data["unit_m"])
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


def reference_join(
    baked: Path,
    key: str,
    mode: str = "point",
    write_ids: bool = False,
    area: Area | None = None,
) -> tuple[bytes, str | None]:
    """The joined file's bytes and id file of an area's set, joined in memory; in grid mode
    the tiles are those of the area's outline (`area`)."""
    table, attribution = load_attribution()
    tiles = find_set(baked, key, mode, area)
    check_set(tiles)
    read, with_ids = read_tiles(tiles, write_ids)
    header, layers, _, _, ids = join_set(tiles, read, with_ids, table, attribution, StepTimer())
    data = city_bytes(header, layers, zstd_level=int(header["settings"]["zstd_level"]))
    return data, ids_text(ids) if write_ids else None


# ------------------------------------------------------------------ the terrain join


def reference_join_terrain(
    baked: Path,
    key: str,
    mode: str,
    settings: TerrainSettings,
    table: dict[str, dict[str, Any]],
    table_read: str,
    tool_source: str = "",
    log: Callable[[str], None] = print,
    area: Area | None = None,
) -> Path:
    """Join an area's terrain tiles into `<area>.terrain.parquet` with its notice and
    report; return the joined file's path."""
    started = time.perf_counter()
    folder, held_set, tiles, grid = find_terrain(baked, key, mode, area)
    part: dict[str, Any] = held_set[TERRAIN_PART]
    where = f"area {key}"
    name = area.name if area is not None else _name_of(folder, mode, key)
    size = float(grid.size_m)
    cell = float(part["cell_m"])
    k = tile_points(size, cell)
    ratio = settings.block_m / size
    if round(ratio) < 1 or abs(round(ratio) * size - settings.block_m) > 1e-9 * settings.block_m:
        raise CliError(
            f"terrain settings: grid.block_m {settings.block_m:g} m is not a whole multiple of "
            f"the tile edge {size:g} m; a joined terrain file's blocks hold whole tiles"
        )
    if cell != settings.cell_m:
        raise CliError(
            f"{where}: the terrain tiles have the spacing {cell:g} m and the settings "
            f"{settings.cell_m:g} m"
        )
    i0 = min(i for i, _ in tiles)
    i1 = max(i for i, _ in tiles)
    j0 = min(j for _, j in tiles)
    j1 = max(j for _, j in tiles)
    nx = (i1 - i0 + 1) * k + 1
    ny = (j1 - j0 + 1) * k + 1
    heights = np.zeros((ny, nx), dtype=np.int64)
    keys = np.zeros((ny, nx), dtype=np.int64)  # position in `names` plus one
    held = np.zeros((ny, nx), dtype=bool)
    names: list[str] = []
    sources: dict[str, dict[str, Any]] = {}
    unit: float | None = None
    for i, j in sorted(tiles, key=lambda t: (t[1], t[0])):
        path = folder / relative_tile(mode, i, j, SUFFIX)
        try:
            data = path.read_bytes()
        except OSError as error:
            raise CliError(f"{where}: terrain tile {path} cannot be read: {error}") from error
        terrain = read_terrain(data)
        header = terrain.header
        tile = header.get("tile") or {}
        if (
            header.get("system") != grid.system()
            or tile.get("i") != i
            or tile.get("j") != j
            or tile.get("mode") != grid.mode
        ):
            raise CliError(f"{where}: terrain tile {path} belongs to another set")
        unit = float(header["height_unit_m"]) if unit is None else unit
        local = np.zeros(len(header["sources"]) + 1, dtype=np.int64)
        for position, source in enumerate(header["sources"], start=1):
            if source["key"] not in names:
                names.append(source["key"])
                sources[source["key"]] = {f: v for f, v in source.items() if f != "points"}
            local[position] = names.index(source["key"]) + 1
        rows = slice((j - j0) * k, (j - j0) * k + k + 1)
        cols = slice((i - i0) * k, (i - i0) * k + k + 1)
        h = terrain.heights
        s = local[terrain.sources]
        before = held[rows, cols]
        differ = before & ((heights[rows, cols] != h) | (keys[rows, cols] != s))
        if differ.any():
            r, c = (int(v[0]) for v in np.nonzero(differ))
            raise CliError(
                f"{where}: terrain tile ({i}, {j}) disagrees with a neighbour at point "
                f"I = {i * k + c}, J = {j * k + r}; "
                "bake the terrain again"
            )
        heights[rows, cols] = h
        keys[rows, cols] = s
        held[rows, cols] = True
    listed_sources = ordered_sources(table, sources)
    order = [str(s["key"]) for s in listed_sources]
    remap = np.zeros(len(names) + 1, dtype=np.int64)
    for position, source_key in enumerate(names, start=1):
        remap[position] = order.index(source_key) + 1
    joined_sources = remap[keys]
    extent_m = [i0 * size, j0 * size, (i1 + 1) * size, (j1 + 1) * size]
    tile_grid: dict[str, Any] = {"mode": grid.mode}
    if grid.mode == GRID:
        tile_grid["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
    tile_grid["size_m"] = size
    header = {
        "area": {"key": key, "name": name},
        "system": grid.system(),
        "tile_grid": tile_grid,
        "extent_m": extent_m,
        "box": _terrain_box(grid, extent_m),
        "cell_m": cell,
        "height_unit_m": unit if unit is not None else settings.height_unit_m,
        "block_m": settings.block_m,
        "sources": listed_sources,
        "attribution": attribution_of(listed_sources),
        "provider": part["provider"],
        "tool": {"name": "citybake", "version": __version__},
        "settings": {
            "cell_m": cell,
            "height_unit_m": unit if unit is not None else settings.height_unit_m,
            "block_m": settings.block_m,
        },
    }
    try:
        data = terrain_bytes(header, heights, joined_sources, zstd_level=settings.zstd_level)
    except CitymapError as error:
        raise CliError(f"{where}: the joined terrain file cannot be written: {error}") from error
    outside = int((~held).sum())
    counts = SetCounts(
        by_source={key_: int((joined_sources == n).sum()) for n, key_ in enumerate(order, start=1)},
        without_data=int(((joined_sources == 0) & held).sum()),
        total=int(held.sum()),
    )
    with_data = heights[joined_sources > 0]
    if with_data.size and unit is not None:
        counts.lowest = float(with_data.min()) * unit
        counts.highest = float(with_data.max()) * unit
    common: dict[str, Any] = {
        "mode": mode,
        "system": grid.system(),
        "size_m": held_set["size_m"],
        "unit_m": held_set["unit_m"],
    }
    if mode == "point":
        common["anchor"] = held_set["anchor"]
    else:
        common["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
    boxes: dict[str, list[float]] = {}
    if area is not None:
        boxes[key] = [float(v) for v in area.box.as_list()]
    path = baked / f"{key}{SUFFIX}"
    notice = set_notice_text(
        folder.name,
        {
            **part,
            "attribution": header["attribution"],
            "tool": header["tool"],
            "settings": header["settings"],
        },
        counts,
        listed_sources,
        common,
        boxes,
        tool_source,
        table,
        table_read,
        joined_file=path.name,
        outside=outside,
    )
    try:
        set_report = json.loads((folder / TERRAIN_REPORT).read_text(encoding="utf-8"))
    except OSError, ValueError:
        set_report = {}
    finer = [
        {**entry, "points": counts.by_source[entry["source"]]}
        for entry in set_report.get("finer_than_data", [])
        if counts.by_source.get(entry["source"], 0) > 0
    ]
    report = {
        "area": key,
        "from": {
            "folder": folder.relative_to(baked).as_posix()
            if folder.is_relative_to(baked)
            else str(folder),
            "tiles": len(tiles),
        },
        "file": {"name": path.name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()},
        "extent_m": extent_m,
        "points": {
            "total": int(heights.size),
            "by_source": counts.by_source,
            "without_data": counts.without_data,
            "in_no_tile": outside,
        },
        "heights_m": {
            "lowest": None if counts.lowest is None else round(counts.lowest, 2),
            "highest": None if counts.highest is None else round(counts.highest, 2),
        },
        "finer_than_data": finer,
        "total_seconds": round(time.perf_counter() - started, 3),
    }
    texts = {
        path: data,
        baked / f"{key}.{TERRAIN_NOTICE}": notice.encode("utf-8"),
        baked / f"{key}.{TERRAIN_REPORT}": json_text(report).encode("utf-8"),
    }
    temporary = {target: target.with_name(target.name + ".tmp") for target in texts}
    try:
        for target, content in texts.items():
            temporary[target].write_bytes(content)
        for target in texts:
            os.replace(temporary[target], target)
    finally:
        for name_ in temporary.values():
            name_.unlink(missing_ok=True)
    log(f"{key}: {len(tiles)} terrain tiles joined into {path} ({len(data)} bytes)")
    return path
