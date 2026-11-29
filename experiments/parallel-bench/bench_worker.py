"""The work of one process of the parallel bench: the chunks of one area's bake, each read,
baked and written as tiles into the bench's folder, with the product's functions.

A separate module so that the `spawn` start method can import the task in each process."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from citybake.layers import LAYERS
from citybake.pipeline import ChunkInput, bake_chunk
from citybake_cli.areas import area_tiles
from citybake_cli.bake import load_attribution, load_settings
from citybake_cli.fetch import latest_fetch
from citybake_cli.process_memory import process_memory
from citybake_cli.tile_bake import TOOL, ReadBoxes, area_of_fetch, read_boxes, read_chunk
from citybake_cli.tile_set import CITY, SOURCES, sources_bytes, tile_stem
from citybake_cli.warning import Chunk, area_chunks
from citymap import city_bytes


@dataclass
class Job:
    """What every process needs to bake chunks of one area into a folder."""

    area_key: str
    data_dir: Path
    settings_path: Path
    areas_dir: Path | None
    target: Path


_STATE: dict[str, Any] = {}


def chunks_of(job: Job) -> tuple[list[Chunk], ReadBoxes, dict[str, Any]]:
    """The area's chunks in baking order, their read boxes, and what a chunk's bake takes."""
    import json

    settings = load_settings(job.settings_path)
    folder = latest_fetch(job.data_dir, job.area_key)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    area = area_of_fetch(job.area_key, manifest, job.areas_dir, settings.tiles.mode)
    found = area_tiles(area, settings.tiles, settings.unit_m)
    chunks = area_chunks(found, settings.tiles.chunk)
    boxes = read_boxes(chunks, settings.tiles.margin_m)
    table, attribution = load_attribution()
    context = {
        "settings": settings,
        "folder": folder,
        "release": str(manifest["release"]),
        "table": table,
        "attribution": attribution,
    }
    return chunks, boxes, context


def start(job: Job) -> None:
    """The initialiser of every process: the chunks and what their bake takes."""
    chunks, boxes, context = chunks_of(job)
    _STATE.update(job=job, chunks=chunks, boxes=boxes, **context)


def bake_one(number: int) -> dict[str, Any]:
    """Read, bake and write chunk `number`; its time, tiles and the process's memory."""
    job: Job = _STATE["job"]
    chunk: Chunk = _STATE["chunks"][number]
    settings = _STATE["settings"]
    started = time.perf_counter()
    raws, _ = read_chunk(
        _STATE["folder"],
        chunk,
        list(LAYERS),
        settings.tiles.margin_m,
        _STATE["boxes"],
        number,
    )
    result = bake_chunk(
        ChunkInput(chunk.grid, chunk.tiles, raws, _STATE["release"]),
        settings,
        _STATE["table"],
        _STATE["attribution"]["overture"],
        TOOL,
        layers=list(LAYERS),
    )
    del raws
    tiles = job.target / "tiles"
    tiles.mkdir(parents=True, exist_ok=True)
    for tile in result.tiles:
        stem = tile_stem(tile.i, tile.j)
        data = city_bytes(tile.header, tile.layers, zstd_level=settings.zstd_level)
        (tiles / (stem + CITY)).write_bytes(data)
        (tiles / (stem + SOURCES)).write_bytes(sources_bytes(tile.sources))
    count = len(result.tiles)
    del result
    memory = process_memory()
    import os

    return {
        "number": number,
        "pid": os.getpid(),
        "tiles": count,
        "seconds": round(time.perf_counter() - started, 3),
        "peak_resident": memory["peak_resident"],
        "peak_private": memory["peak_private"],
    }
