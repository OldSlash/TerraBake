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
from citybake_cli.areas import Area, area_tiles
from citybake_cli.errors import CliError
from citybake_cli.terrain_bake import (
    TERRAIN_NOTICE,
    TERRAIN_REPORT,
    SetCounts,
    attribution_of,
    ordered_sources,
    set_notice_text,
)
from citybake_cli.terrain_settings import TerrainSettings
from citybake_cli.tile_set import (
    CITY,
    GRID,
    TERRAIN_PART,
    TILES,
    grid_folder,
    json_text,
    read_set,
    relative_tile,
    set_folder,
    set_part,
    strip_folder,
    tile_places,
)
from citymap import TerrainFile, TerrainWriter, read_city, read_terrain
from citymap.errors import CitymapError
from citymap.terrain import NOT_BAKED, SUFFIX, check_ranges, tile_points


def find_terrain(
    baked: Path, key: str, mode: str, area: Area | None = None
) -> tuple[Path, dict[str, Any], list[tuple[int, int]], TileGrid]:
    """The tile folder, the `set.json`, the terrain tiles and the grid of an area's terrain.
    A point set's terrain tiles are the terrain files of its folder; a grid area's are those
    of its outline (`area`), in the one strip it lies in, and one missing stops the join,
    naming it. Refuses an area without terrain tiles, and grid tiles in more than one strip."""
    if mode == "point":
        folder = set_folder(baked, key)
        data = read_set(folder)
        tiles = tile_places(folder, "point", SUFFIX)
        if data is None or TERRAIN_PART not in data or not tiles:
            raise CliError(
                f"area {key} has no terrain tiles in {folder}; bake them with "
                f"`citybake bake-terrain {key}`"
            )
        try:
            grid = TileGrid.point(data["anchor"], data["size_m"], data["unit_m"])
        except (KeyError, TypeError, ValueError, CitybakeError) as error:
            raise CliError(
                f"area {key}: {folder / 'set.json'} does not describe its tiles: {error}"
            ) from error
        if grid.system() != data.get("system"):
            raise CliError(
                f"area {key}: the system of {folder / 'set.json'} differs from the system of "
                "its tiles"
            )
        return folder, data, tiles, grid
    root = grid_folder(baked)
    data = read_set(root)
    if data is None or TERRAIN_PART not in data:
        raise CliError(
            f"area {key} has no terrain tiles in {root}; bake them with "
            f"`citybake bake-terrain {key}`"
        )
    if area is None:
        raise CliError(f"area {key}: a grid join takes the area's tiles from its outline")
    from citybake.settings import TileSettings

    found = area_tiles(
        area, TileSettings(mode="grid", size_m=float(data["size_m"])), float(data["unit_m"])
    )
    if len(found) > 1:
        strips = " and ".join(str(g.strip) for g, _ in found)
        raise CliError(
            f"area {key}: its terrain tiles lie in strips {strips}; a join takes the tiles of "
            "one strip only"
        )
    grid, tiles = found[0]
    folder = strip_folder(baked, int(grid.strip))  # pyright: ignore[reportArgumentType]
    for i, j in tiles:
        if not (folder / relative_tile("grid", i, j, SUFFIX)).is_file():
            raise CliError(
                f"area {key}: terrain tile {i}_{j} of the area's outline is missing "
                f"({folder / relative_tile('grid', i, j, SUFFIX)}); bake the terrain of the area"
            )
    return folder, data, sorted(tiles, key=lambda t: (t[1], t[0])), grid


def _box(grid: TileGrid, extent_m: list[float]) -> list[float]:
    west, south, east, north = extent_m
    lon, lat = grid.tm.inverse(
        np.array([west, east, east, west]), np.array([south, south, north, north])
    )
    return [float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())]


def _read_tile(folder: Path, mode: str, i: int, j: int, grid: TileGrid, where: str) -> TerrainFile:
    """A terrain tile read and checked against the set's system and its own place."""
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
    area: Area | None = None,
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
    that one row of blocks is held at a time.

    The tiles are those of the point set's folder or, in grid mode, of the area's outline
    (`area`); the area also gives the name and the box of the joined file's notice."""
    started = time.perf_counter()
    folder, index, tiles, grid = find_terrain(baked, key, mode, area)
    part: dict[str, Any] = index[TERRAIN_PART]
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
        terrain = _read_tile(folder, mode, i, j, grid, where)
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
                        terrain = _read_tile(folder, mode, i, j, grid, where)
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
    common: dict[str, Any] = {
        "mode": mode,
        "system": grid.system(),
        "size_m": index["size_m"],
        "unit_m": index["unit_m"],
    }
    if mode == "point":
        common["anchor"] = index["anchor"]
    else:
        common["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
    boxes: dict[str, list[float]] = {}
    if area is not None:
        boxes[key] = [float(v) for v in area.box.as_list()]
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


def remove_terrain_tiles(baked: Path, key: str, mode: str) -> None:
    """After a join without `keep_tiles`: remove a point set's terrain tiles, its terrain
    notice and report and the terrain part of its `set.json`, keeping every other file and
    part; a folder left empty goes too. The grid's tiles are shared by every area and stay."""
    if mode != "point":
        return
    folder, index, _, _ = find_terrain(baked, key, mode)
    tiles_dir = folder / TILES
    for path in sorted(tiles_dir.glob("*" + SUFFIX)) if tiles_dir.is_dir() else []:
        path.unlink()
    for name in (TERRAIN_NOTICE, TERRAIN_REPORT):
        (folder / name).unlink(missing_ok=True)
    set_part(
        folder, {k: index[k] for k in index if k not in (TERRAIN_PART, "city")}, TERRAIN_PART, None
    )
    for empty in (tiles_dir, folder):
        if empty.is_dir() and not any(empty.iterdir()):
            empty.rmdir()


def _name_of(folder: Path, mode: str, key: str) -> str:
    """The area's name from the city report beside its set, else its key."""
    path = (
        folder / "report.json"
        if mode == "point"
        else grid_folder(folder.parent) / f"{key}.report.json"
    )
    try:
        return str(json.loads(path.read_text(encoding="utf-8")).get("name", key))
    except OSError, ValueError:
        return key


def has_terrain(baked: Path, key: str, mode: str, area: Area | None = None) -> bool:
    """Whether an area has terrain tiles to join."""
    try:
        find_terrain(baked, key, mode, area)
    except CliError:
        return False
    return True


__all__ = ["find_terrain", "has_terrain", "join_terrain", "remove_terrain_tiles"]
