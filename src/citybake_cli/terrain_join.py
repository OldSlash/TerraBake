"""The joined terrain file of an area, from its baked terrain tiles alone, and the removal of
terrain tiles after a join without `keep_tiles`.

The joined grid covers the smallest rectangle of whole tiles holding the area's tiles, the
`extent_m` of its joined city file, in the set's system, with the blocks of `[grid] block_m`
(a whole multiple of the tile edge) counted from the origin, and the set's `tile_grid` in
its header. Every point comes from the tiles that hold it, which must all agree; a point no
tile holds gets height 0 and source 0 and is counted apart. Sources are those the tiles
list, in the table's order; credits and counts are recomputed from the joined points. The
anchors of the joined city file beside it (the cut ends left at the set's border) take the
four grid points of a terrain tile holding an anchor in the same cell, or, after a bake that
removed the city tiles, the points the terrain bake samples from its fetch; an anchor neither
gives takes four points of source −1, as a terrain tile does where no terrain is baked.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.parquet as pq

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
    CITY,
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
from citymap import TerrainFile, TerrainWriter, read_city, read_terrain
from citymap.errors import CitymapError
from citymap.terrain import NOT_BAKED, SUFFIX, check_ranges, tile_points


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


def _read_tile(
    folder: Path,
    mode: str,
    i: int,
    j: int,
    entry: Mapping[str, Any] | None,
    index: Mapping[str, Any],
    where: str,
) -> TerrainFile:
    """A terrain tile read and checked against its SHA-256 in the index and the set's
    system."""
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
    return terrain


AnchorPoints = tuple[list[int], list[str | None], list[dict[str, Any]]]
"""The four grid points of an anchor cell: their heights in height units, their source keys
('' for a point without data, None where no terrain is baked) and the header entries of those
sources ({} for none)."""

Sampler = Callable[[Sequence[tuple[int, int]]], list[AnchorPoints]]
"""The terrain bake's sampling of anchor cells from its fetch."""


NO_POINTS: AnchorPoints = ([0, 0, 0, 0], [None, None, None, None], [{}, {}, {}, {}])
"""An anchor cell whose four points no terrain tile holds: written with the source −1."""


def _keep_anchor_points(
    header: Mapping[str, Any], held: dict[tuple[int, int], AnchorPoints]
) -> None:
    """The anchor points a terrain tile holds, by cell, its sources as keys; a cell's points
    from baked terrain before those where none is baked."""
    cells = header.get("anchor_cells") or []
    heights = header.get("anchor_heights") or []
    local = header.get("anchor_sources") or []
    listed = header.get("sources") or []
    for n in range(len(cells) // 2):
        cell = (int(cells[2 * n]), int(cells[2 * n + 1]))
        four = [int(s) for s in local[4 * n : 4 * n + 4]]
        if four[0] == NOT_BAKED:
            held.setdefault(cell, NO_POINTS)
            continue
        keys: list[str | None] = [str(listed[s - 1]["key"]) if s else "" for s in four]
        entries = [
            {f: v for f, v in listed[s - 1].items() if f != "points"} if s else {} for s in four
        ]
        if cell not in held or held[cell][1][0] is None:
            held[cell] = ([int(v) for v in heights[4 * n : 4 * n + 4]], keys, entries)


def _joined_anchor_points(
    baked: Path,
    key: str,
    cell_m: float,
    held: Mapping[tuple[int, int], AnchorPoints],
    sampler: Sampler | None,
    where: str,
) -> tuple[list[tuple[int, int]], list[AnchorPoints]]:
    """The cells and points of the joined city file's anchors, in the order of its
    `cut_anchors`: from the terrain tiles, else from `sampler`, else as not baked."""
    from citybake_cli.anchors import anchor_cells, anchor_points, cell_units

    path = baked / f"{key}{CITY}"
    if not path.is_file():
        return [], []
    try:
        city = read_city(path.read_bytes(), layers=["segments"])
    except (OSError, CitymapError) as error:
        raise CliError(f"{where}: cannot read the anchors of {path}: {error}") from error
    unit = float(city.header["unit_m"])
    cells = anchor_cells(anchor_points(city), cell_units(cell_m, unit))
    missing = sorted({c for c in cells if c not in held})
    found: dict[tuple[int, int], AnchorPoints] = {c: held[c] for c in cells if c in held}
    if missing:
        if sampler is None:
            found.update((c, NO_POINTS) for c in missing)
        else:
            found.update(zip(missing, sampler(missing), strict=True))
    return cells, [found[c] for c in cells]


def join_terrain(
    baked: Path,
    key: str,
    mode: str,
    settings: TerrainSettings,
    table: dict[str, dict[str, Any]],
    table_read: str,
    tool_source: str = "",
    log: Callable[[str], None] = print,
    sampler: Sampler | None = None,
) -> Path:
    """Join an area's terrain tiles into `<area>.terrain.parquet` with its notice and
    report; return the joined file's path. The joined file holds the anchor points of the
    joined city file beside it, each from a terrain tile holding an anchor in the same cell,
    or from `sampler` (the terrain bake's own sampling of the fetch) when no tile holds one,
    else as not baked (source −1).

    Two passes over the tiles in (j, i) order. The first checks every tile, takes its
    sources (the keys in order of first appearance) and checks every point it shares with a
    tile read before, keeping only the north edge row of each tile of the tile row before
    and the east edge column of each tile of the current row. The second builds the joined
    grid one row of blocks at a time from the tiles that touch it and writes each block, so
    that one row of blocks is held at a time."""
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
    in_order = sorted(tiles, key=lambda t: (t[1], t[0]))
    i0 = min(i for i, _ in tiles)
    i1 = max(i for i, _ in tiles)
    j0 = min(j for _, j in tiles)
    j1 = max(j for _, j in tiles)
    nx = (i1 - i0 + 1) * k + 1
    ny = (j1 - j0 + 1) * k + 1
    names: list[str] = []
    sources: dict[str, dict[str, Any]] = {}
    unit: float | None = None
    held_anchors: dict[tuple[int, int], AnchorPoints] = {}

    def local_of(terrain: TerrainFile) -> np.ndarray:
        local = np.zeros(len(terrain.header["sources"]) + 1, dtype=np.int64)
        for position, source in enumerate(terrain.header["sources"], start=1):
            local[position] = names.index(source["key"]) + 1
        return local

    # pass 1: checks, sources, shared points against the edges of the tiles read before
    edges_before: dict[int, tuple[np.ndarray, np.ndarray]] = {}  # north rows, row before
    edges_north: dict[int, tuple[np.ndarray, np.ndarray]] = {}  # north rows, this row
    edges_east: dict[int, tuple[np.ndarray, np.ndarray]] = {}  # east columns, this row
    current: int | None = None
    for i, j in in_order:
        if j != current:
            edges_before = edges_north if current is not None and j == current + 1 else {}
            edges_north, edges_east, current = {}, {}, j
        terrain = _read_tile(folder, mode, i, j, listed.get((i, j)), index, where)
        header = terrain.header
        unit = float(header["height_unit_m"]) if unit is None else unit
        for source in header["sources"]:
            if source["key"] not in names:
                names.append(source["key"])
                sources[source["key"]] = {f: v for f, v in source.items() if f != "points"}
        h = np.asarray(terrain.heights, dtype=np.int64)
        s = local_of(terrain)[terrain.sources]
        before = np.zeros(h.shape, dtype=bool)
        held_h = np.zeros(h.shape, dtype=np.int64)
        held_s = np.zeros(h.shape, dtype=np.int64)
        for neighbour, cols, take in (
            (edges_before.get(i - 1), slice(0, 1), slice(k, k + 1)),
            (edges_before.get(i + 1), slice(k, k + 1), slice(0, 1)),
            (edges_before.get(i), slice(0, k + 1), slice(0, k + 1)),
        ):
            if neighbour is not None:
                held_h[0, cols] = neighbour[0][take]
                held_s[0, cols] = neighbour[1][take]
                before[0, cols] = True
        if (i - 1) in edges_east:
            held_h[:, 0] = edges_east[i - 1][0]
            held_s[:, 0] = edges_east[i - 1][1]
            before[:, 0] = True
        differ = before & ((held_h != h) | (held_s != s))
        if differ.any():
            r, c = (int(v[0]) for v in np.nonzero(differ))
            raise CliError(
                f"{where}: terrain tile ({i}, {j}) disagrees with a neighbour at point "
                f"I = {i * k + c}, J = {j * k + r}; "
                "bake the terrain again"
            )
        edges_north[i] = (h[k].copy(), s[k].copy())
        edges_east[i] = (h[:, k].copy(), s[:, k].copy())
        _keep_anchor_points(header, held_anchors)
    # the anchors of the joined city file: from the tiles, else sampled
    anchor_cells_, anchor_points_ = _joined_anchor_points(
        baked, key, cell, held_anchors, sampler, where
    )
    for _, keys_, entries in anchor_points_:
        for source_key, entry in zip(keys_, entries, strict=True):
            if source_key and source_key not in names:
                names.append(source_key)
                sources[source_key] = dict(entry)
    listed_sources = ordered_sources(table, sources)
    order = [str(s["key"]) for s in listed_sources]
    remap = np.zeros(len(names) + 1, dtype=np.int64)
    for position, source_key in enumerate(names, start=1):
        remap[position] = order.index(source_key) + 1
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
    if anchor_cells_:
        position = {source_key: n for n, source_key in enumerate(order, start=1)}
        header["anchor_cells"] = [int(v) for c in anchor_cells_ for v in c]
        header["anchor_heights"] = [int(v) for h, _, _ in anchor_points_ for v in h]
        header["anchor_sources"] = [
            position[k_] if k_ else (0 if k_ == "" else NOT_BAKED)
            for _, keys_, _ in anchor_points_
            for k_ in keys_
        ]
    path = baked / f"{key}{SUFFIX}"
    written = path.with_name(path.name + ".tmp")
    # pass 2: one row of blocks at a time
    by_source = np.zeros(len(order) + 1, dtype=np.int64)
    without_data = 0
    total = 0
    outside = 0
    lowest: int | None = None
    highest: int | None = None
    try:
        with written.open("wb") as stream:
            try:
                writer = TerrainWriter(stream, header, nx, ny, settings.zstd_level)
                bands: list[tuple[slice, list[slice]]] = []
                for _, rows, cols in writer.blocks:
                    if bands and bands[-1][0] == rows:
                        bands[-1][1].append(cols)
                    else:
                        bands.append((rows, [cols]))
                for rows, columns in bands:
                    shape = (rows.stop - rows.start, nx)
                    heights = np.zeros(shape, dtype=np.int64)
                    keys = np.zeros(shape, dtype=np.int64)
                    held = np.zeros(shape, dtype=bool)
                    for i, j in in_order:
                        first = (j - j0) * k
                        a, b = max(first, rows.start), min(first + k + 1, rows.stop)
                        if a >= b:
                            continue
                        terrain = _read_tile(folder, mode, i, j, listed.get((i, j)), index, where)
                        s = local_of(terrain)[terrain.sources]
                        target = (
                            slice(a - rows.start, b - rows.start),
                            slice((i - i0) * k, (i - i0) * k + k + 1),
                        )
                        heights[target] = terrain.heights[a - first : b - first]
                        keys[target] = s[a - first : b - first]
                        held[target] = True
                    joined_sources = remap[keys]
                    for cols in columns:
                        writer.write_block(heights[:, cols], joined_sources[:, cols])
                    by_source += np.bincount(joined_sources.ravel(), minlength=len(order) + 1)
                    without_data += int(((joined_sources == 0) & held).sum())
                    total += int(held.sum())
                    outside += int((~held).sum())
                    with_data = heights[joined_sources > 0]
                    if with_data.size:
                        low, high = int(with_data.min()), int(with_data.max())
                        lowest = low if lowest is None else min(lowest, low)
                        highest = high if highest is None else max(highest, high)
                full = writer.close()
            except CitymapError as error:
                raise CliError(
                    f"{where}: the joined terrain file cannot be written: {error}"
                ) from error
        check_ranges(pq.ParquetFile(written).metadata, full["row_groups"])
    except BaseException:
        written.unlink(missing_ok=True)
        raise
    counts = SetCounts(
        by_source={key_: int(by_source[n]) for n, key_ in enumerate(order, start=1)},
        without_data=without_data,
        total=total,
    )
    if lowest is not None and highest is not None and unit is not None:
        counts.lowest = float(lowest) * unit
        counts.highest = float(highest) * unit
    common = {name_: index[name_] for name_ in COMMON_FIELDS if name_ in index}
    boxes: dict[str, list[float]] = {}
    if mode == "point":
        boxes[key] = list((part.get("area") or {}).get("box", []))
    else:
        boxes[key] = list(part["areas"][key].get("box", []))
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
    digest = hashlib.sha256()
    with written.open("rb") as stream:
        for piece in iter(lambda: stream.read(1 << 20), b""):
            digest.update(piece)
    file_bytes = written.stat().st_size
    # the sources coarser than the spacing, from the set's report, with the joined file's counts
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
            "index_sha256": hashlib.sha256((folder / INDEX).read_bytes()).hexdigest(),
            "tiles": len(tiles),
        },
        "file": {"name": path.name, "bytes": file_bytes, "sha256": digest.hexdigest()},
        "extent_m": extent_m,
        "points": {
            "total": nx * ny,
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
        baked / f"{key}.{TERRAIN_NOTICE}": notice.encode("utf-8"),
        baked / f"{key}.{TERRAIN_REPORT}": json_text(report).encode("utf-8"),
    }
    temporary = {target: target.with_name(target.name + ".tmp") for target in texts}
    try:
        for target, content in texts.items():
            temporary[target].write_bytes(content)
        os.replace(written, path)
        for target in texts:
            os.replace(temporary[target], target)
    finally:
        written.unlink(missing_ok=True)
        for name_ in temporary.values():
            name_.unlink(missing_ok=True)
    log(f"{key}: {len(tiles)} terrain tiles joined into {path} ({file_bytes} bytes)")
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
