"""The reading bench: the raw files' row groups (item 1) and the chunk size (item 2).

    .venv\\Scripts\\python.exe experiments\\reading-bench\\bench.py --item 1 tokyo
    .venv\\Scripts\\python.exe experiments\\reading-bench\\bench.py --item 1 bangkok-100km `
        --areas-dir data/areas-extra
    .venv\\Scripts\\python.exe experiments\\reading-bench\\bench.py --item 2 --all
    .venv\\Scripts\\python.exe experiments\\reading-bench\\bench.py --item 2 kobe bangkok-100km `
        --areas-dir data/areas-extra

Item 1 rewrites a local copy of an area's newest fetch for each row group size (16 384,
8 192 and 4 096 rows) and order (today's Morton key of the box centre, `place_key`, and a
Hilbert key on the same 2^24 x 2^24 grid), with DuckDB's `COPY` as the fetch writes (zstd,
the rows ordered by the key, then by id), into `data/reading-bench/1/<area>/<order>-<rows>/`
(the files the bake does not read are hard links, the manifest gives the new SHA-256). For
the fetch itself and each copy it reads every chunk of the area's bake as the bake reads it
(`read_chunk`, without baking), timing the reads and counting the rows decoded and kept, and
hashes every raw layer read: a copy whose layers have the hashes of the fetch gives the bake
the same input, so the same set.

Item 2 bakes each area with `[tiles] chunk` 8, 12 and 16 (the shipped settings otherwise),
each bake in a process of its own, into `data/reading-bench/2/<chunk>/<area>/`, and compares
every tile and side file with those of chunk 8; it records the time, the resident memory
after each chunk and the process's peaks from the report.

Each item's figures go to `data/reading-bench/<item>/results.json`.
"""

from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

REPO = Path(__file__).resolve().parents[2]

from citybake.layers import LAYERS, raw_types  # noqa: E402
from citybake.timing import StepTimer  # noqa: E402
from citybake_cli.areas import area_tiles  # noqa: E402
from citybake_cli.bake import load_attribution, load_settings  # noqa: E402
from citybake_cli.fetch import latest_fetch, place_key_sql, sha256_of  # noqa: E402
from citybake_cli.tile_bake import area_of_fetch, bake_area, read_boxes, read_chunk  # noqa: E402
from citybake_cli.warning import area_chunks  # noqa: E402

SIZES = (16_384, 8_192, 4_096)
ORDERS = ("morton", "hilbert")
CHUNKS = (8, 12, 16)
GRID = 1 << 24


def bake_types() -> list[str]:
    """The raw types the bake reads."""
    return sorted({t for name in LAYERS for t in raw_types(LAYERS[name])})


# ------------------------------------------------------------------------------ item 1


def _cells(values: np.ndarray, low: float, span: float) -> np.ndarray:
    """The column or row of a centre on the 2^24 grid, as `place_cell` takes it."""
    cell = np.floor((values - low) * GRID / span).astype(np.int64)
    return np.clip(cell, 0, GRID - 1)


def hilbert_key(
    xmin: np.ndarray, xmax: np.ndarray, ymin: np.ndarray, ymax: np.ndarray
) -> np.ndarray:
    """The Hilbert index of each box centre's cell on the 2^24 x 2^24 grid."""
    x = _cells((xmin + xmax) / 2, -180.0, 360.0)
    y = _cells((ymin + ymax) / 2, -90.0, 180.0)
    d = np.zeros(len(x), dtype=np.int64)
    s = GRID // 2
    while s > 0:
        rx = (x & s) > 0
        ry = (y & s) > 0
        d += s * s * ((3 * rx.astype(np.int64)) ^ ry.astype(np.int64))
        flip = ~ry & rx
        x = np.where(flip, GRID - 1 - x, x)
        y = np.where(flip, GRID - 1 - y, y)
        x, y = np.where(~ry, y, x), np.where(~ry, x, y)
        s //= 2
    return d


def rewrite(source: Path, target: Path, order: str, rows: int) -> None:
    """A fetched file written again with DuckDB's `COPY`, ordered by the key, then by id,
    in row groups of `rows` rows."""
    import duckdb

    target.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    try:
        src = source.as_posix().replace("'", "''")
        dst = target.as_posix().replace("'", "''")
        copy = f"(FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE {rows})"
        if order == "morton":
            con.execute(place_key_sql())
            query = f"SELECT * FROM read_parquet('{src}') ORDER BY place_key(bbox), id"
        else:
            boxes = pq.read_table(source, columns=["id", "bbox"])
            bbox = boxes.column("bbox").combine_chunks()
            parts = [
                np.asarray(bbox.field(n).to_numpy(zero_copy_only=False), dtype=np.float64)  # pyright: ignore[reportAttributeAccessIssue]
                for n in ("xmin", "xmax", "ymin", "ymax")
            ]
            keys = pa.table({"key_id": boxes.column("id"), "hkey": hilbert_key(*parts)})
            con.register("keys", keys)
            query = (
                f"SELECT f.* FROM read_parquet('{src}') f JOIN keys k ON f.id = k.key_id "
                "ORDER BY k.hkey, f.id"
            )
        con.execute(f"COPY ({query}) TO '{dst}' {copy}")
    finally:
        con.close()


def copy_fetch(folder: Path, out: Path, order: str, rows: int) -> Path:
    """A copy of a fetch folder with the bake's types rewritten; the others hard links."""
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    wanted = set(bake_types())
    for raw_type, entry in manifest["types"].items():
        source, target = folder / entry["file"], out / entry["file"]
        if raw_type in wanted:
            rewrite(source, target, order, rows)
            entry["sha256"] = sha256_of(target)
            entry["file_bytes"] = target.stat().st_size
        else:
            os.link(source, target)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    return out


def _layer_hash(raw: Any) -> str:  # noqa: ANN401
    digest = hashlib.sha256()
    for name in sorted(raw.values):
        digest.update(name.encode())
        digest.update(repr(raw.values[name].tolist()).encode())
    digest.update(np.asarray(raw.source_rows).tobytes())
    digest.update(repr(np.asarray(raw.source_datasets).tolist()).encode())
    digest.update(np.asarray(raw.last_reader).tobytes())
    return digest.hexdigest()


def read_all(folder: Path, key: str, areas_dir: Path | None, settings_path: Path) -> dict[str, Any]:
    """Every chunk of the area read from a fetch folder as the bake reads it: the time, the
    rows decoded and kept per type, and a hash of every raw layer of every chunk."""
    settings = load_settings(settings_path)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    area = area_of_fetch(key, manifest, areas_dir, settings.tiles.mode)
    chunks = area_chunks(area_tiles(area, settings.tiles, settings.unit_m), settings.tiles.chunk)
    boxes = read_boxes(chunks, settings.tiles.margin_m)
    timer = StepTimer()
    decoded: dict[str, int] = {}
    kept: dict[str, int] = {}
    hashes = hashlib.sha256()
    for number, chunk in enumerate(chunks):
        with timer.step("read"):
            raws, read = read_chunk(
                folder, chunk, list(LAYERS), settings.tiles.margin_m, boxes, number
            )
        for raw_type, figures in read.items():
            decoded[raw_type] = decoded.get(raw_type, 0) + figures.rows_in_groups
            kept[raw_type] = kept.get(raw_type, 0) + figures.rows
        for name in sorted(raws):
            hashes.update(f"{number}:{name}:{_layer_hash(raws[name])}".encode())
    sizes = {t: (folder / f"{t}.parquet").stat().st_size for t in bake_types()}
    return {
        "read_seconds": round(timer.seconds["read"], 3),
        "rows_decoded": decoded,
        "rows_kept": kept,
        "file_bytes": sizes,
        "chunks": len(chunks),
        "layers_sha256": hashes.hexdigest(),
    }


def item_1(args: argparse.Namespace, keys: list[str]) -> int:
    out_root = args.data_dir / "reading-bench" / "1"
    results: dict[str, Any] = {}
    path = out_root / "results.json"
    if path.is_file():
        results = json.loads(path.read_text(encoding="utf-8"))
    for key in keys:
        fetch = latest_fetch(args.data_dir, key)
        runs = [
            {"order": "fetch", "rows": None, **read_all(fetch, key, args.areas_dir, args.settings)}
        ]
        print(f"{key} fetch: {runs[0]['read_seconds']:.1f} s", flush=True)
        for order in args.orders:
            for rows in args.sizes:
                copy = copy_fetch(
                    fetch, out_root / key / f"{order}-{rows}" / fetch.name, order, rows
                )
                figures = read_all(copy, key, args.areas_dir, args.settings)
                figures["same_layers_as_fetch"] = (
                    figures["layers_sha256"] == runs[0]["layers_sha256"]
                )
                runs.append({"order": order, "rows": rows, **figures})
                print(
                    f"{key} {order} {rows}: {figures['read_seconds']:.1f} s, same layers: "
                    f"{figures['same_layers_as_fetch']}",
                    flush=True,
                )
        results[key] = runs
        out_root.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(results, indent=1) + "\n", encoding="utf-8")
    return 0


# ------------------------------------------------------------------------------ item 2


def bake_one(
    key: str, chunk: int, out: Path, data_dir: Path, areas_dir: Path | None, settings_path: Path
) -> None:
    """One area baked with another chunk size into `out` (run in a process of its own)."""
    settings = load_settings(settings_path)
    settings = dataclasses.replace(settings, tiles=dataclasses.replace(settings.tiles, chunk=chunk))
    folder = latest_fetch(data_dir, key)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    area = area_of_fetch(key, manifest, areas_dir, settings.tiles.mode)
    table, attribution = load_attribution()
    shutil.rmtree(out / key, ignore_errors=True)
    bake_area(area, folder, out, settings, table, attribution, log=lambda _: None)


def _tile_hashes(folder: Path) -> dict[str, str]:
    return {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted((folder / "tiles").glob("*"))
        if p.name.endswith((".city.parquet", ".sources.parquet"))
    }


def item_2(args: argparse.Namespace, keys: list[str]) -> int:
    out_root = args.data_dir / "reading-bench" / "2"
    path = out_root / "results.json"
    results: dict[str, Any] = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    for key in keys:
        runs = []
        first: dict[str, str] = {}
        for chunk in args.chunks:
            out = out_root / str(chunk)
            command = [
                sys.executable,
                str(Path(__file__).resolve()),
                "--bake-one",
                key,
                str(chunk),
                str(out),
                "--data-dir",
                str(args.data_dir),
                "--settings",
                str(args.settings),
            ]
            if args.areas_dir is not None:
                command += ["--areas-dir", str(args.areas_dir)]
            started = time.perf_counter()
            subprocess.run(command, check=True, cwd=REPO)
            seconds = time.perf_counter() - started
            report = json.loads((out / key / "report.json").read_text(encoding="utf-8"))
            if chunk == args.chunks[0]:
                # hashed once: hashing it again for every tile is quadratic in the tiles
                first = _tile_hashes(out / key)
                differ = []
            else:
                differ = sorted(
                    name
                    for name, digest in _tile_hashes(out / key).items()
                    if first.get(name) != digest
                )
            runs.append(
                {
                    "chunk": chunk,
                    "chunks": len(report["chunks"]),
                    "seconds": round(seconds, 3),
                    "bake_seconds": report["total_seconds"],
                    "peak_resident": report["memory"]["process_peak_resident"],
                    "peak_private": report["memory"]["process_peak_private"],
                    "resident_after": [c["memory"]["resident_after"] for c in report["chunks"]],
                    "tiles_differing_from_first": differ,
                }
            )
            print(
                f"{key} chunk {chunk}: {seconds:.1f} s, {len(report['chunks'])} chunks, "
                f"tiles differing from chunk {args.chunks[0]}: {len(differ)}",
                flush=True,
            )
        results[key] = runs
        out_root.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(results, indent=1) + "\n", encoding="utf-8")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="the reading bench of a tile bake")
    parser.add_argument("areas", nargs="*", help="area names, as fetched")
    parser.add_argument("--item", type=int, choices=(1, 2))
    parser.add_argument("--all", action="store_true", help="every area in the areas folder")
    parser.add_argument("--sizes", default=",".join(str(s) for s in SIZES))
    parser.add_argument("--orders", default=",".join(ORDERS))
    parser.add_argument("--chunks", default=",".join(str(c) for c in CHUNKS))
    parser.add_argument("--settings", type=Path, default=REPO / "bake.toml")
    parser.add_argument("--areas-dir", type=Path, default=None)
    parser.add_argument("--data-dir", type=Path, default=REPO / "data")
    parser.add_argument(
        "--bake-one", nargs=3, metavar=("AREA", "CHUNK", "OUT"), help=argparse.SUPPRESS
    )
    args = parser.parse_args(argv)
    if args.bake_one:
        key, chunk, out = args.bake_one
        bake_one(key, int(chunk), Path(out), args.data_dir, args.areas_dir, args.settings)
        return 0
    args.sizes = [int(s) for s in str(args.sizes).split(",") if s.strip()]
    args.orders = [s.strip() for s in str(args.orders).split(",") if s.strip()]
    args.chunks = [int(s) for s in str(args.chunks).split(",") if s.strip()]
    keys = list(args.areas)
    if args.all:
        folder = args.areas_dir or REPO / "areas"
        keys += sorted(p.stem for p in folder.glob("*.toml"))
        if args.areas_dir is None:
            args.areas_dir = folder
    if args.item == 1:
        return item_1(args, keys)
    if args.item == 2:
        return item_2(args, keys)
    parser.error("--item 1 or --item 2")
    return 2


if __name__ == "__main__":
    sys.exit(main())
