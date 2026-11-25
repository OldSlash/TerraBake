"""The joined terrain file of an area, from its baked terrain tiles alone, and the removal of
terrain tiles after a join without `keep_tiles`.

The joined grid covers the smallest rectangle of whole tiles holding the area's tiles, the
`extent_m` of its joined city file, in the set's system, with the blocks of `[grid] block_m`
(a whole multiple of the tile edge) counted from the origin, and the set's `tile_grid` in
its header. Every point comes from the tiles that hold it, which must all agree; a point no
tile holds gets height 0 and source 0 and is counted apart. Sources are those the tiles
list, in the table's order; credits and counts are recomputed from the joined points.
"""

from __future__ import annotations

import hashlib
import os
import time
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import numpy as np

from citybake.errors import CitybakeError
from citybake.tiles.grid import TileGrid
from citybake_cli import __version__
from citybake_cli.errors import CliError
from citybake_cli.terrain_bake import (
    TERRAIN_NOTICE,
    TERRAIN_PART,
    TERRAIN_REPORT,
    SetCounts,
    attribution_of,
    count_tiles,
    ordered_sources,
    set_notice_text,
)
from citybake_cli.terrain_settings import TerrainSettings
from citybake_cli.tile_set import (
    COMMON_FIELDS,
    GRID,
    INDEX,
    TILES,
    json_text,
    read_index,
    relative_tile,
    set_folder,
    write_index,
)
from citymap import read_terrain, terrain_bytes
from citymap.errors import CitymapError
from citymap.terrain import SUFFIX, tile_points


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


def find_terrain(
    baked: Path, key: str, mode: str
) -> tuple[Path, dict[str, Any], list[tuple[int, int]], str]:
    """The folder, index and terrain tiles of an area, and the area's name. Refuses an area
    without terrain tiles and grid tiles in more than one strip."""
    if mode == "point":
        folder = set_folder(baked, key)
        index = read_index(folder)
        if index is None or TERRAIN_PART not in index:
            raise CliError(
                f"area {key} has no terrain tiles in {folder}; bake them with "
                f"`citybake bake-terrain {key}`"
            )
        part = index[TERRAIN_PART]
        tiles = [(int(e["i"]), int(e["j"])) for e in part.get("tiles", [])]
        name = str((part.get("area") or {}).get("name", key))
        return folder, index, tiles, name
    root = baked / GRID
    found: list[tuple[int, Path, dict[str, Any]]] = []
    if root.is_dir():
        for path in sorted(root.glob("*/" + INDEX)):
            index = read_index(path.parent)
            if index is None:
                continue
            part = index.get(TERRAIN_PART) or {}
            if key in (part.get("areas") or {}):
                found.append((int(index["strip"]), path.parent, index))
    if not found:
        raise CliError(
            f"area {key} has no terrain tiles in {root}; bake them with "
            f"`citybake bake-terrain {key}`"
        )
    if len(found) > 1:
        found.sort(key=lambda f: f[0])
        strips = " and ".join(str(strip) for strip, _, _ in found)
        raise CliError(
            f"area {key}: its terrain tiles lie in strips {strips}; a join takes the tiles of "
            "one strip only"
        )
    _, folder, index = found[0]
    entry = index[TERRAIN_PART]["areas"][key]
    tiles = [(int(i), int(j)) for i, j in entry.get("tiles", [])]
    return folder, index, tiles, str(entry.get("name", key))


def _box(grid: TileGrid, extent_m: list[float]) -> list[float]:
    west, south, east, north = extent_m
    lon, lat = grid.tm.inverse(
        np.array([west, east, east, west]), np.array([south, south, north, north])
    )
    return [float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())]


def join_terrain(
    baked: Path,
    key: str,
    mode: str,
    settings: TerrainSettings,
    table: dict[str, dict[str, Any]],
    table_read: str,
    tool_source: str = "",
    log: Callable[[str], None] = print,
) -> Path:
    """Join an area's terrain tiles into `<area>.terrain.parquet` with its notice and
    report; return the joined file's path."""
    started = time.perf_counter()
    folder, index, tiles, name = find_terrain(baked, key, mode)
    part: dict[str, Any] = index[TERRAIN_PART]
    where = f"area {key}"
    grid = _grid_of(index, where)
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
    listed = {(int(e["i"]), int(e["j"])): e for e in part.get("tiles", [])}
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
        entry = listed.get((i, j))
        path = folder / relative_tile(mode, i, j, SUFFIX)
        try:
            data = path.read_bytes()
        except OSError as error:
            raise CliError(f"{where}: terrain tile {path} cannot be read: {error}") from error
        if entry is None or hashlib.sha256(data).hexdigest() != entry.get("sha256"):
            raise CliError(
                f"{where}: terrain tile {path} differs from its SHA-256 in {folder / INDEX}; "
                "bake the terrain again"
            )
        terrain = read_terrain(data)
        header = terrain.header
        if header.get("system") != index.get("system") or (header.get("tile") or {}).get("i") != i:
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
        "box": _box(grid, extent_m),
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
    common = {name_: index[name_] for name_ in COMMON_FIELDS if name_ in index}
    boxes: dict[str, list[float]] = {}
    if mode == "point":
        boxes[key] = list((part.get("area") or {}).get("box", []))
    else:
        boxes[key] = list(part["areas"][key].get("box", []))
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
    report = {
        "area": key,
        "from": {
            "folder": folder.relative_to(baked).as_posix()
            if folder.is_relative_to(baked)
            else str(folder),
            "index_sha256": hashlib.sha256((folder / INDEX).read_bytes()).hexdigest(),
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


def remove_terrain_tiles(
    baked: Path,
    key: str,
    mode: str,
    settings: TerrainSettings,
    table: dict[str, dict[str, Any]],
    table_read: str,
    tool_source: str = "",
) -> None:
    """After a join without `keep_tiles`: remove the area's terrain tiles, the set's terrain
    notice and report and the index's terrain part, keeping every other file and part. In
    grid mode the strip keeps the terrain tiles other areas list, and its notice is rebuilt
    from them."""
    folder, index, tiles, _ = find_terrain(baked, key, mode)
    if mode == "point":
        tiles_dir = folder / TILES
        for path in sorted(tiles_dir.glob("*" + SUFFIX)) if tiles_dir.is_dir() else []:
            path.unlink()
        for name in (TERRAIN_NOTICE, TERRAIN_REPORT):
            (folder / name).unlink(missing_ok=True)
        _drop_part(folder, index)
        for empty in (tiles_dir, folder):
            if empty.is_dir() and not any(empty.iterdir()):
                empty.rmdir()
        return
    part = dict(index[TERRAIN_PART])
    areas = dict(part.get("areas") or {})
    areas.pop(key, None)
    kept = {(int(i), int(j)) for entry in areas.values() for i, j in entry.get("tiles", [])}
    for i, j in sorted(set(tiles) - kept):
        (folder / relative_tile("grid", i, j, SUFFIX)).unlink(missing_ok=True)
    if not areas:
        for name in (TERRAIN_NOTICE, TERRAIN_REPORT):
            (folder / name).unlink(missing_ok=True)
        _drop_part(folder, index)
        return
    k = tile_points(float(index["size_m"]), float(part["cell_m"]))
    counts, per_tile, sources = count_tiles(folder, "grid", sorted(kept), k)
    entries = []
    for entry in part.get("tiles", []):
        at = (int(entry["i"]), int(entry["j"]))
        if at in kept:
            entries.append({**entry, **per_tile[at]})
    listed = ordered_sources(table, sources)
    part.update(
        tiles=entries, areas=dict(sorted(areas.items())), attribution=attribution_of(listed)
    )
    common = {name: index[name] for name in COMMON_FIELDS if name in index}
    boxes = {area: entry["box"] for area, entry in areas.items()}
    notice = set_notice_text(
        f"strip {index['strip']}",
        part,
        counts,
        listed,
        common,
        boxes,
        tool_source,
        table,
        table_read,
    )
    (folder / TERRAIN_NOTICE).write_text(notice, encoding="utf-8", newline="\n")
    write_index(folder, {**index, TERRAIN_PART: part})


def _drop_part(folder: Path, index: Mapping[str, Any]) -> None:
    rest = {k: v for k, v in index.items() if k != TERRAIN_PART}
    if any(k not in COMMON_FIELDS for k in rest):
        write_index(folder, rest)
    else:
        (folder / INDEX).unlink(missing_ok=True)


def has_terrain(baked: Path, key: str, mode: str) -> bool:
    """Whether an area has terrain tiles to join."""
    try:
        find_terrain(baked, key, mode)
    except CliError:
        return False
    return True


__all__ = ["find_terrain", "has_terrain", "join_terrain", "remove_terrain_tiles"]
