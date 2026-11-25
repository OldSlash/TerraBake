"""`citybake bake-terrain`: the fetched elevation tiles of an area into its terrain file,
notice and report; and the size figures of an existing terrain file.

The command line does the reading and writing: it checks the tiles against the manifest,
decodes them with Pillow into arrays of metres, passes them to `citybake.terrain`, and
writes the file with `citymap`. It neither reads nor changes the city file.
"""

from __future__ import annotations

import fnmatch
import hashlib
import io
import json
import time
import tomllib
from collections.abc import Callable
from importlib.resources import files
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from PIL import Image

from citybake.projection import AreaProjection
from citybake.terrain import FetchTooSmall, Level, build_grid
from citybake_cli import __version__
from citybake_cli.areas import load_area
from citybake_cli.errors import CliError
from citybake_cli.terrain_fetch import latest_terrain
from citybake_cli.terrain_settings import TerrainSettings
from citymap import read_terrain, terrain_bytes
from citymap.terrain import SUFFIX

GSI_TILE_PX = 256
MAPTERHORN_TILE_PX = 512


# ------------------------------------------------------------------------- source table


def load_source_table() -> tuple[dict[str, dict[str, Any]], str]:
    """The table of elevation sources, in its order, and the date it was read."""
    text = files("citybake_cli").joinpath("terrain_sources.toml").read_text("utf-8")
    data = tomllib.loads(text)
    return dict(data["sources"]), data["read"]


def table_entry(table: dict[str, dict[str, Any]], key: str) -> tuple[int, dict[str, Any]]:
    """The position and entry of a source: its own key, else the first pattern it matches.
    A source the table lacks stops the bake."""
    for position, (name, entry) in enumerate(table.items()):
        if name == key or (name.endswith("*") and fnmatch.fnmatchcase(key, name)):
            return position, entry
    raise CliError(
        f"elevation source {key!r} is not in terrain_sources.toml; add its credit before baking"
    )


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


# ------------------------------------------------------------------------------ the bake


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


def _loader(
    folder: Path, tiles: list[dict[str, Any]], decode: Callable[[bytes, str], np.ndarray]
) -> Callable[[], dict[tuple[int, int], np.ndarray]]:
    def load() -> dict[tuple[int, int], np.ndarray]:
        return {
            (t["x"], t["y"]): decode((folder / t["file"]).read_bytes(), t["file"]) for t in tiles
        }

    return load


def _tool_source(bake_settings: Path) -> str:
    try:
        data = tomllib.loads(bake_settings.read_text(encoding="utf-8"))
    except OSError, tomllib.TOMLDecodeError:
        return "not stated"
    return str(data.get("tool", {}).get("source", "not stated"))


def plan_sources(
    manifest: dict[str, Any], table: dict[str, dict[str, Any]]
) -> tuple[list[str], dict[str, Any]]:
    """The source keys the file may credit, in the table's order, and the provider's
    settings from the manifest. GSI: its levels' sources; Mapterhorn: every source the
    coverage index lists over the box."""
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


def run_terrain_bake(
    area_key: str,
    data_dir: Path,
    settings: TerrainSettings,
    bake_settings: Path = Path("bake.toml"),
    log: Callable[[str], None] = print,
    areas_dir: Path | None = None,
) -> Path:
    """Bake the terrain of one area; return the path of the terrain file. The grid covers
    the area of the area file in `areas_dir` when it is given and holds the area, else the
    area its fetched box gives."""
    folder = latest_terrain(data_dir, area_key)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    check_tiles(folder, manifest)
    table, table_read = load_source_table()
    keys, provider = plan_sources(manifest, table)
    index_of = {key: i + 1 for i, key in enumerate(keys)}
    west, south, east, north = manifest["box"]
    if areas_dir is not None and (areas_dir / f"{area_key}.toml").is_file():
        area = load_area(areas_dir, area_key)
        projection = AreaProjection.for_area(area.anchor, area.size_m)
    else:
        projection = AreaProjection.for_box((west, south, east, north))
    started = time.perf_counter()
    steps: dict[str, float] = {}
    coverage: dict[tuple[int, int], int] | None = None
    levels: list[Callable[[], Level]] = []
    tiles_read: dict[str, int] = {}
    if manifest["provider"]["name"] == "gsi":
        for level in provider["levels"]:
            tiles = [t for t in manifest["tiles"] if t["level"] == level["layer"]]
            tiles_read[f"{level['layer']} z{level['zoom']}"] = len(tiles)
            load = _loader(folder, tiles, decode_gsi)
            asked = _asked(manifest, tiles, lambda t, layer=level["layer"]: t["level"] == layer)
            levels.append(
                lambda load=load, level=level, asked=asked: Level(
                    level["zoom"],
                    GSI_TILE_PX,
                    load(),
                    index_of[level["source"]],
                    level["source"],
                    asked,
                )
            )
    else:
        zooms = sorted({t["zoom"] for t in manifest["tiles"]}, reverse=True)
        for zoom in zooms:
            tiles = [t for t in manifest["tiles"] if t["zoom"] == zoom]
            tiles_read[f"mapterhorn z{zoom}"] = len(tiles)
            load = _loader(folder, tiles, decode_terrarium)
            # the fetch asks the finest zoom over the whole box and a coarser one only under
            # an absent tile, so only the finest is checked for cover
            asked = (
                _asked(manifest, tiles, lambda t, zoom=zoom: t["zoom"] == zoom)
                if zoom == zooms[0]
                else None
            )
            levels.append(
                lambda load=load, zoom=zoom, asked=asked: Level(
                    zoom, MAPTERHORN_TILE_PX, load(), None, f"mapterhorn z{zoom}", asked
                )
            )
        listed_sources: dict[str, Any] = manifest["coverage"]["sources"]
        coverage = {}
        for tile, listed in manifest["coverage"]["tiles"].items():
            _, x, y = (int(v) for v in tile.split("/"))
            finest = min(listed, key=lambda k: (float(listed_sources[k]["resolution"]), k))
            coverage[(x, y)] = index_of[finest]
    clock = time.perf_counter()
    try:
        grid = build_grid(projection, settings.cell_m, settings.height_unit_m, levels, coverage)
    except FetchTooSmall as error:
        raise CliError(
            f"{area_key}: the area reaches past its terrain fetch ({error}); run "
            f"`citybake fetch-terrain {area_key} --force`"
        ) from error
    steps["decode and sample"] = time.perf_counter() - clock
    counts = np.bincount(grid.sources.ravel(), minlength=len(keys) + 1)
    if manifest["provider"]["name"] == "gsi":
        used = [k for k in keys if counts[index_of[k]] > 0]
    else:
        used = keys
    remap = np.zeros(len(keys) + 1, dtype=np.int64)
    for position, key in enumerate(used, start=1):
        remap[index_of[key]] = position
    sources = remap[grid.sources]
    entries = []
    for key in used:
        _, entry = table_entry(table, key)
        resolution = entry.get("resolution_m")
        if resolution is None:
            resolution = float(manifest["coverage"]["sources"][key]["resolution"])
        entries.append(
            {
                "key": key,
                "name": entry["name"],
                "producer": entry["producer"],
                "kind": entry["kind"],
                "resolution_m": float(resolution),
                "datum": entry["datum"],
                "licence": entry["licence"],
                "credit": entry["credit"],
            }
        )
    credits = list(dict.fromkeys(e["credit"] for e in entries))
    header = {
        "area": {"key": area_key, "name": manifest.get("name", area_key)},
        "system": projection.system(),
        "extent_m": [float(v) for v in projection.extent],
        "box": [west, south, east, north],
        "cell_m": settings.cell_m,
        "height_unit_m": settings.height_unit_m,
        "block_m": settings.block_m,
        "sources": entries,
        "attribution": "; ".join(credits),
        "provider": {
            "name": manifest["provider"]["name"],
            "version": manifest["provider"]["version"],
            "fetched": manifest["date"],
        },
        "tool": {"name": "citybake", "version": __version__},
        "settings": {
            "cell_m": settings.cell_m,
            "height_unit_m": settings.height_unit_m,
            "block_m": settings.block_m,
        },
    }
    clock = time.perf_counter()
    encoded = terrain_bytes(header, grid.heights, sources, zstd_level=settings.zstd_level)
    steps["encode"] = time.perf_counter() - clock
    out_dir = data_dir / "baked"
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{area_key}{SUFFIX}"
    path.write_bytes(encoded)
    stats, written = _terrain_stats(encoded)
    report = {
        "area": area_key,
        "provider": header["provider"],
        "tool": header["tool"],
        "settings": settings.as_dict(),
        "file": {
            "name": path.name,
            "bytes": len(encoded),
            "sha256": hashlib.sha256(encoded).hexdigest(),
        },
        "points": {
            "total": int(grid.heights.size),
            "by_source": {s["key"]: s["points"] for s in written["sources"]},
            "without_data": int((sources == 0).sum()),
            "by_level": grid.figures["points_by_level"],
            "with_data_but_no_listed_source": grid.figures["points_with_data_but_no_listed_source"],
        },
        "heights_m": stats["heights_m"],
        "tiles_read": tiles_read,
        "sizes": {
            k: stats[k] for k in ("file_bytes", "header_bytes", "stored_bytes", "bytes_per_point")
        },
        "steps_seconds": {k: round(v, 3) for k, v in steps.items()},
        "total_seconds": round(time.perf_counter() - started, 3),
    }
    (out_dir / f"{area_key}.terrain.report.json").write_text(
        json.dumps(report, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    notice = notice_text(
        written, path.name, manifest, _tool_source(bake_settings), table, table_read
    )
    (out_dir / f"{area_key}.terrain.NOTICE.txt").write_text(notice, encoding="utf-8", newline="\n")
    log(
        f"{area_key}: {path} ({len(encoded)} bytes, {grid.heights.shape[1]} x "
        f"{grid.heights.shape[0]} points, {report['points']['without_data']} without data, "
        f"{report['total_seconds']:.1f} s)"
    )
    return path


def notice_text(
    header: dict[str, Any],
    file_name: str,
    manifest: dict[str, Any],
    tool_source: str,
    table: dict[str, dict[str, Any]],
    table_read: str,
) -> str:
    west, south, east, north = header["box"]
    system = header["system"]
    x0, y0, x1, y1 = header["extent_m"]
    points = header["points_x"] * header["points_y"]
    without = points - sum(s["points"] for s in header["sources"])
    lines = [
        f"NOTICE for {file_name}",
        "",
        "This file holds ground heights only, taken from the elevation sources below; it",
        "holds no Overture or OpenStreetMap data. Each source keeps its own licence. Hand it",
        "on with this notice next to it.",
        "",
        "Credit line, as written in the file:",
        header["attribution"],
        "",
        "Sources, with the grid points each one gave:",
    ]
    for source in header["sources"]:
        _, entry = table_entry(table, source["key"])
        lines.append(f"- {source['key']}: {source['name']} ({source['producer']})")
        lines.append(f"  licence: {source['licence']}")
        lines.append(
            f"  kind: {source['kind']}; datum: {source['datum']}; points: {source['points']}"
        )
        lines.append(f"  credit: {source['credit']}")
        if entry.get("duties"):
            lines.append(f"  also: {entry['duties']}")
        lines.append(f"  worded after: {entry['page']}")
    lines += [
        f"- points without data (height 0): {without}",
        "",
        f"Provider: {manifest['provider']['name']}"
        + (f" {manifest['provider']['version']}" if manifest["provider"]["version"] else ""),
        f"Fetched: {manifest['date']}",
        f"Box of the fetched tiles (west, south, east, north, degrees): "
        f"{west}, {south}, {east}, {north}",
        f"Grid: every {header['cell_m']:g} m over {x1 - x0:g} x {y1 - y0:g} m centred on the "
        f"anchor {system['longitude_of_origin']}, {system['latitude_of_origin']} (degrees), "
        f"in the transverse Mercator of the anchor on {system['ellipsoid']}",
        "",
        "How this file was made:",
        f"- tool: {header['tool']['name']} {header['tool']['version']}; its source: {tool_source}",
        f"- settings: {json.dumps(header['settings'], sort_keys=True)}",
        f"- credits worded after the pages above, read on {table_read}",
        "",
    ]
    return "\n".join(lines)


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
