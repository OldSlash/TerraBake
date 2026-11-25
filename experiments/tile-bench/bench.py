"""Measure what tiles cost: cut each baked area into tiles with the tile library and write
every tile with the city file's writer, against the area's one file.

    python experiments/tile-bench/bench.py tokyo osaka
    python experiments/tile-bench/bench.py --all
    python experiments/tile-bench/bench.py kobe --areas-dir data/areas-extra

Reads `data/baked/<area>.city.parquet` and its id list `<area>.ids.tsv` (bake with `--ids`),
rebuilds the library's inputs from the stored features (lines as stored, already simplified
whole; polygons as stored, clipped and simplified again in each tile with the layer's
tolerance from the file's settings; buildings and points as stored), cuts the area in point
mode from its anchor at each tile edge, writes every tile into
`data/tile-bench/<area>/<edge>/<i>_<j>.city.parquet` and the figures into
`data/tile-bench/<area>/results.json`. A tile's header is the area file's with the tile's
fields (credits per tile come with the tile bake). Not part of the product.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import shapely

from citybake.tiles import AreaLayer, TileGrid, cut_area, tile_header, tiles_of_units
from citymap import LayerArrays, city_bytes, read_city
from citymap.schema import LAYER_NAMES

REPO = Path(__file__).resolve().parents[2]
EDGES_M = (500, 1000, 2000)
POLYGON_LAYERS = ("water_areas", "green_areas", "land_use")
LINE_LAYERS = ("segments", "water_lines", "walls")
PIECE_COLUMNS = ("line_key", "piece_start_dm", "cut_start", "cut_end")
WRITER_FIELDS = ("format", "format_version", "layers", "row_groups")


def read_ids(path: Path) -> dict[str, list[str]]:
    """The Overture id of every feature per layer, from a bake's id list."""
    found: dict[str, dict[int, str]] = defaultdict(dict)
    with path.open(encoding="utf-8", newline="") as handle:
        rows = csv.reader(handle, delimiter="\t")
        next(rows)
        for layer, index, identifier in rows:
            found[layer][int(index)] = identifier
    return {layer: [by_index[k] for k in range(len(by_index))] for layer, by_index in found.items()}


def bytes_per_layer(header: dict[str, Any]) -> dict[str, int]:
    """The bytes of each layer's row groups, from the header's list."""
    out: dict[str, int] = defaultdict(int)
    for group in header["row_groups"]:
        out[LAYER_NAMES.get(group["layer"], f"layer{group['layer']}")] += int(group["length"])
    return dict(out)


def piece_column_bytes(data: bytes) -> int:
    """The stored bytes of the four line piece columns in a file."""
    metadata = pq.ParquetFile(pa.BufferReader(data)).metadata
    total = 0
    for g in range(metadata.num_row_groups):
        group = metadata.row_group(g)
        for c in range(group.num_columns):
            column = group.column(c)
            if column.path_in_schema in PIECE_COLUMNS:
                total += column.total_compressed_size
    return total


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def commit() -> str | None:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=REPO,
            capture_output=True,
            text=True,
            check=True,
        )
    except OSError, subprocess.CalledProcessError:
        return None
    return out.stdout.strip() or None


def machine() -> dict[str, Any]:
    return {
        "system": platform.platform(),
        "processor": platform.processor(),
        "cpus": os.cpu_count(),
        "python": platform.python_version(),
    }


def layer_inputs(city: Any, ids: dict[str, list[str]]) -> list[AreaLayer]:
    tolerances = city.header["settings"].get("tolerance_m", {})
    layers: list[AreaLayer] = []
    for name, layer in city.layers.items():
        if layer.feature_count == 0:
            continue
        tolerance = 0.0
        if name in POLYGON_LAYERS:
            key = "water" if name == "water_areas" else ("green" if name == "green_areas" else name)
            tolerance = float(tolerances.get(key, tolerances.get("water", 0.0)))
        layers.append(AreaLayer(layer, ids[name], tolerance))
    return layers


def overhanging(layer: LayerArrays, square: tuple[int, int, int, int]) -> int:
    """Buildings of a tile whose bounding box reaches past the tile's square."""
    count = 0
    x0, y0, x1, y1 = square
    starts = layer.vertex_offsets[layer.part_offsets[:-1]]
    ends = layer.vertex_offsets[layer.part_offsets[1:]]
    for a, b in zip(starts.tolist(), ends.tolist(), strict=True):
        xs, ys = layer.x[a:b], layer.y[a:b]
        if xs.min() < x0 or ys.min() < y0 or xs.max() > x1 or ys.max() > y1:
            count += 1
    return count


def measure_edge(
    area: str, city: Any, inputs: list[AreaLayer], one_file: dict[str, Any], edge_m: int, out: Path
) -> dict[str, Any]:
    header = city.header
    unit = float(header["unit_m"])
    system = header["system"]
    grid = TileGrid.point(
        (system["longitude_of_origin"], system["latitude_of_origin"]), float(edge_m), unit
    )
    west, south, east, north = header["extent_m"]
    scale = 1.0 / unit
    outline = shapely.box(
        round(west * scale), round(south * scale), round(east * scale), round(north * scale)
    )
    tiles = tiles_of_units(grid, outline)
    started = time.perf_counter()
    results = cut_area(grid, inputs, tiles)
    cut_seconds = time.perf_counter() - started
    folder = out / area / str(edge_m)
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir(parents=True)
    per_layer: dict[str, int] = defaultdict(int)
    total = 0
    piece_bytes = 0
    empty = 0
    pieces: dict[str, int] = defaultdict(int)
    cut_keys: dict[str, set[int]] = defaultdict(set)
    past = 0
    largest = 0
    write_seconds = 0.0
    for result in results:
        if not result.layers:
            empty += 1
        head = tile_header(
            grid,
            result.i,
            result.j,
            release=header["release"],
            license=header["license"],
            attribution=header["attribution"],
            tool=header["tool"],
            settings=header["settings"],
        )
        clock = time.perf_counter()
        data = city_bytes(head, result.layers, zstd_level=int(header["settings"]["zstd_level"]))
        write_seconds += time.perf_counter() - clock
        (folder / f"{result.i}_{result.j}.city.parquet").write_bytes(data)
        total += len(data)
        written = json.loads(pq.ParquetFile(pa.BufferReader(data)).metadata.metadata[b"citymap"])
        for name, size in bytes_per_layer(written).items():
            per_layer[name] += size
        piece_bytes += piece_column_bytes(data)
        square = grid.square(result.i, result.j)
        for layer in result.layers:
            name = LAYER_NAMES[layer.code]
            if name in LINE_LAYERS:
                keys = layer.columns["line_key"]
                null = layer.nulls.get("line_key", np.zeros(len(keys), dtype=bool))
                cut = keys[~null]
                pieces[name] += int(len(cut))
                cut_keys[name].update(int(k) for k in cut.tolist())
            if name == "buildings":
                past += overhanging(layer, square)
        largest = max(largest, result.overhang)
    lines_in = {
        name: city.layers[name].feature_count for name in LINE_LAYERS if name in city.layers
    }
    return {
        "edge_m": edge_m,
        "tiles": len(results),
        "empty_tiles": empty,
        "bytes": total,
        "bytes_against_one_file": round(total / one_file["bytes"], 3),
        "bytes_per_layer": dict(sorted(per_layer.items())),
        "bytes_per_layer_against_one_file": {
            name: round(size / one_file["bytes_per_layer"][name], 3)
            for name, size in sorted(per_layer.items())
            if one_file["bytes_per_layer"].get(name)
        },
        "piece_column_bytes": piece_bytes,
        "pieces": dict(sorted(pieces.items())),
        "lines": lines_in,
        "lines_cut": {name: len(keys) for name, keys in sorted(cut_keys.items())},
        "share_of_lines_cut": {
            name: round(len(cut_keys.get(name, set())) / count, 4)
            for name, count in lines_in.items()
            if count
        },
        "buildings_past_their_tile": past,
        "largest_overhang_m": round(largest * unit, 1),
        "cut_seconds": round(cut_seconds, 2),
        "write_seconds": round(write_seconds, 2),
    }


def measure_area(
    area: str, data_dir: Path, out: Path, edges: tuple[int, ...], log: Any = print
) -> dict[str, Any]:
    path = data_dir / "baked" / f"{area}.city.parquet"
    ids_path = data_dir / "baked" / f"{area}.ids.tsv"
    if not ids_path.is_file():
        raise SystemExit(f"{area}: no id list {ids_path}; bake it with --ids")
    city = read_city(path)
    ids = read_ids(ids_path)
    header = city.header
    keep = {k: v for k, v in header.items() if k not in WRITER_FIELDS}
    clock = time.perf_counter()
    one = city_bytes(
        keep, list(city.layers.values()), zstd_level=int(header["settings"]["zstd_level"])
    )
    one_seconds = time.perf_counter() - clock
    one_file = {
        "bytes": path.stat().st_size,
        "rewritten_bytes": len(one),
        "bytes_per_layer": bytes_per_layer(header),
        "write_seconds": round(one_seconds, 2),
    }
    inputs = layer_inputs(city, ids)
    result: dict[str, Any] = {
        "area": area,
        "inputs": {
            "city_file": path.name,
            "city_sha256": sha256(path),
            "ids_sha256": sha256(ids_path),
            "release": header["release"],
        },
        "machine": machine(),
        "commit": commit(),
        "one_file": one_file,
        "edges": [],
    }
    for edge in edges:
        figures = measure_edge(area, city, inputs, one_file, edge, out)
        result["edges"].append(figures)
        log(
            f"{area} {edge} m: {figures['tiles']} tiles, {figures['bytes']} bytes "
            f"({figures['bytes_against_one_file']}x), cut {figures['cut_seconds']} s, "
            f"write {figures['write_seconds']} s"
        )
    (out / area).mkdir(parents=True, exist_ok=True)
    (out / area / "results.json").write_text(
        json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("areas", nargs="*", help="area names with a city file in data/baked/")
    parser.add_argument("--all", action="store_true", help="every area of the areas folder")
    parser.add_argument("--areas-dir", type=Path, default=REPO / "areas", help="area files")
    parser.add_argument("--data-dir", type=Path, default=REPO / "data", help="data folder")
    parser.add_argument("--out", type=Path, default=None, help="default <data-dir>/tile-bench")
    parser.add_argument(
        "--edges",
        default=",".join(str(e) for e in EDGES_M),
        help="tile edges in metres, comma-separated (default 500,1000,2000)",
    )
    args = parser.parse_args(argv)
    areas = list(args.areas)
    if args.all:
        areas += sorted(p.stem for p in args.areas_dir.glob("*.toml"))
    if not areas:
        parser.error("name an area or give --all")
    edges = tuple(int(e) for e in args.edges.split(",") if e.strip())
    out = args.out or args.data_dir / "tile-bench"
    for area in dict.fromkeys(areas):
        measure_area(area, args.data_dir, out, edges)
    return 0


if __name__ == "__main__":
    sys.exit(main())
