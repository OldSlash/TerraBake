"""`citybake bake`: an area's fetch through the bake into a city file, with the bake report,
the notice file and, on request, the side file of Overture ids.

The command line does all reading and writing: it checks the fetch against its manifest,
reads the raw columns each layer needs with pyarrow, passes arrays to `citybake.bake`,
writes the city file with `citymap`, then the report and the notice.
"""

from __future__ import annotations

import hashlib
import json
import time
import tomllib
import tracemalloc
from importlib.resources import files
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citybake.layers import LAYERS, columns_of, raw_types
from citybake.layers.base import RawLayer
from citybake.pipeline import STEP_ORDER, BakeInput, BakeResult, Credit, bake
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citybake_cli import __version__
from citybake_cli.areas import load_area
from citybake_cli.errors import CliError
from citybake_cli.fetch import latest_fetch, sha256_of
from citymap import city_bytes, read_city
from citymap.schema import SUFFIX, layer_name

ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/"


def load_attribution() -> tuple[dict[str, Credit], dict[str, str]]:
    """The attribution table: dataset -> credit, and the table's own facts."""
    data = tomllib.loads(files("citybake_cli").joinpath("attribution.toml").read_text("utf-8"))
    table = {
        name: Credit(entry["credit"], entry["licence"], entry.get("url", ""))
        for name, entry in data["datasets"].items()
    }
    return table, {"page": data["page"], "read": data["read"], "overture": data["overture"]}


def load_settings(path: Path) -> BakeSettings:
    try:
        return BakeSettings.from_mapping(tomllib.loads(path.read_text(encoding="utf-8")))
    except OSError as error:
        raise CliError(f"cannot read the bake settings {path}: {error}") from error
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"{path} is not valid TOML: {error}") from error


def check_input(folder: Path, manifest: dict[str, Any], layers: list[str]) -> None:
    """Every file of the manifest with its SHA-256, every column the layers read."""
    release = manifest["release"]
    for entry in manifest["types"].values():
        path = folder / entry["file"]
        if not path.is_file():
            raise CliError(f"release {release}: file {entry['file']} is missing")
        if sha256_of(path) != entry["sha256"]:
            raise CliError(f"release {release}: file {entry['file']} differs from its manifest")
    for layer in layers:
        module = LAYERS[layer]
        for raw_type in raw_types(module):
            path = folder / f"{raw_type}.parquet"
            names = set(pq.read_schema(path).names)
            for column in columns_of(module, raw_type):
                if column not in names:
                    raise CliError(f"release {release}: file {path.name} has no column {column}")


def read_raw(path: Path, columns: tuple[str, ...]) -> RawLayer:
    """The columns of one raw type as arrays, and its source datasets."""
    table = pq.read_table(path, columns=list(columns))
    values = {
        name: table.column(name).to_numpy(zero_copy_only=False)
        for name in columns
        if name != "sources"
    }
    source_rows = np.zeros(0, dtype=np.int64)
    source_datasets = np.zeros(0, dtype=object)
    if "sources" in columns:
        sources = table.column("sources").combine_chunks()
        if not isinstance(sources, pa.ListArray):
            raise CliError(f"{path.name}: column sources is not a list")
        flat = sources.flatten()
        if isinstance(flat, pa.StructArray):
            source_rows = sources.value_parent_indices().to_numpy().astype(np.int64)
            source_datasets = flat.field("dataset").to_numpy(zero_copy_only=False).astype(object)
    return RawLayer(values=values, source_rows=source_rows, source_datasets=source_datasets)


def read_layer_input(folder: Path, module: Any) -> RawLayer:
    """The raw rows a layer module reads: one raw type as it is, several concatenated with
    a column `raw_type` naming each row's type and None where a type lacks a column."""
    types = raw_types(module)
    if len(types) == 1:
        return read_raw(folder / f"{types[0]}.parquet", columns_of(module, types[0]))
    parts = [(t, read_raw(folder / f"{t}.parquet", columns_of(module, t))) for t in types]
    names = sorted({n for _, part in parts for n in part.values})
    values: dict[str, np.ndarray] = {}
    for name in names:
        chunks = []
        for _, part in parts:
            if name in part.values:
                chunks.append(part.values[name].astype(object))
            else:
                chunks.append(np.full(part.rows, None, dtype=object))
        values[name] = np.concatenate(chunks) if chunks else np.zeros(0, dtype=object)
    values["raw_type"] = np.concatenate([np.full(part.rows, t, dtype=object) for t, part in parts])
    offsets = np.cumsum([0] + [part.rows for _, part in parts])
    return RawLayer(
        values=values,
        source_rows=np.concatenate(
            [part.source_rows + offsets[k] for k, (_, part) in enumerate(parts)]
        ).astype(np.int64),
        source_datasets=np.concatenate([part.source_datasets for _, part in parts]),
    )


def size_figures(
    data: bytes,
    city_vertices: dict[str, int],
    city_features: dict[str, int],
    header: dict[str, Any],
) -> dict[str, Any]:
    """Bytes per layer and per column, raw and stored, and per feature, vertex and km²."""
    metadata = pq.ParquetFile(pa.BufferReader(data)).metadata
    layers: dict[str, dict[str, Any]] = {}
    stored_total = 0
    for index, group in enumerate(header["row_groups"]):
        name = layer_name(group["layer"])
        row_group = metadata.row_group(index)
        entry = layers.setdefault(name, {"stored": 0, "raw": 0, "columns": {}})
        for c in range(row_group.num_columns):
            column = row_group.column(c)
            path = column.path_in_schema.removesuffix(".list.element")
            cell = entry["columns"].setdefault(path, {"stored": 0, "raw": 0})
            cell["stored"] += column.total_compressed_size
            cell["raw"] += column.total_uncompressed_size
            entry["stored"] += column.total_compressed_size
            entry["raw"] += column.total_uncompressed_size
            stored_total += column.total_compressed_size
    for name, entry in layers.items():
        entry["features"] = city_features.get(name, 0)
        entry["vertices"] = city_vertices.get(name, 0)
        entry["columns"] = dict(sorted(entry["columns"].items()))
    west, south, east, north = header["extent_m"]
    km2 = (east - west) * (north - south) / 1e6

    def per(layer: str, key: str) -> float | None:
        entry = layers.get(layer)
        if not entry or not entry[key]:
            return None
        return round(entry["stored"] / entry[key], 3)

    return {
        "file_bytes": len(data),
        "header_bytes": len(data) - stored_total,
        "layers": layers,
        "bytes_per_building": per("buildings", "features"),
        "bytes_per_building_vertex": per("buildings", "vertices"),
        "bytes_per_line_vertex": per("segments", "vertices"),
        "bytes_per_km2": round(len(data) / km2, 1),
    }


def stats_of(data: bytes) -> dict[str, Any]:
    """The size figures of an existing city file, read through the format's reader."""
    city = read_city(data)
    vertices = {name: len(layer.x) for name, layer in city.layers.items()}
    features = {name: layer.feature_count for name, layer in city.layers.items()}
    return size_figures(data, vertices, features, city.header)


def notice_text(
    result: BakeResult, file_name: str, settings: BakeSettings, attribution: dict[str, str]
) -> str:
    header = result.header
    lines = [
        f"NOTICE for {file_name}",
        "",
        f"This file is a database made from Overture Maps data, release {header['release']}.",
        "It is made available under the Open Database License (ODbL) 1.0:",
        ODBL_URL,
        "Any rights in individual contents of the database are licensed under the Database",
        "Contents License: https://opendatacommons.org/licenses/dbcl/1-0/",
        "",
        "Credit line, as written in the file:",
        header["attribution"],
        "",
        "Sources. Features are counted under the dataset of their first source entry; the",
        "counts of each layer add up to its features in the file. A dataset may also be",
        "named in further source entries, for example for a height.",
    ]
    for dataset, entry in result.sources.items():
        first = ", ".join(f"{layer} {count}" for layer, count in entry["first_source"].items())
        named = ", ".join(f"{layer} {count}" for layer, count in entry["named"].items())
        lines.append(f"- {dataset} ({entry['licence']}): {entry['credit']}")
        lines.append(f"  first source of: {first}; named by: {named}")
        if entry["url"]:
            lines.append(f"  {entry['url']}")
    west, south, east, north = header["box"]
    system = header["system"]
    x0, y0, x1, y1 = header["extent_m"]
    lines += [
        "",
        f"Overture release: {header['release']}",
        f"Box of the fetched data (west, south, east, north, degrees): "
        f"{west}, {south}, {east}, {north}",
        f"Area: {x1 - x0:g} x {y1 - y0:g} m centred on the anchor "
        f"{system['longitude_of_origin']}, {system['latitude_of_origin']} (degrees), in "
        f"the transverse Mercator of the anchor on {system['ellipsoid']}",
        "",
        "How this file was made:",
        f"- tool: {header['tool']['name']} {header['tool']['version']}; its source: "
        f"{settings.tool_source or 'not stated'}",
        f"- settings: {json.dumps(header['settings'], sort_keys=True)}",
        f"- credits worded after {attribution['page']}, read on {attribution['read']}",
        "",
    ]
    return "\n".join(lines)


def run_bake(
    area_key: str,
    data_dir: Path,
    settings_path: Path,
    layers: list[str] | None = None,
    write_ids: bool = False,
    log: Any = print,
    areas_dir: Path | None = None,
) -> Path:
    """Bake one area; return the path of the city file. The anchor and size come from the
    area file in `areas_dir` when it is given and holds the area, else from the box of the
    fetch."""
    folder = latest_fetch(data_dir, area_key)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    settings = load_settings(settings_path)
    wanted = list(LAYERS) if not layers else layers
    unknown = [name for name in wanted if name not in LAYERS]
    if unknown:
        raise CliError(f"no layer named {', '.join(unknown)}; layers: {', '.join(LAYERS)}")
    check_input(folder, manifest, wanted)
    table, attribution = load_attribution()
    started = time.perf_counter()
    previous_pool = pa.default_memory_pool()
    pool = pa.proxy_memory_pool(previous_pool)
    pa.set_memory_pool(pool)
    tracemalloc.start()
    timer = StepTimer()
    try:
        with timer.step("read"):
            raws = {name: read_layer_input(folder, LAYERS[name]) for name in wanted}
        data = BakeInput(area_key, manifest["name"], manifest["box"], manifest["release"], raws)
        if areas_dir is not None and (areas_dir / f"{area_key}.toml").is_file():
            area = load_area(areas_dir, area_key)
            data.anchor, data.size_m = area.anchor, area.size_m
        result = bake(
            data,
            settings,
            table,
            attribution["overture"],
            {"name": "citybake", "version": __version__},
            layers=wanted,
            timer=timer,
        )
        with timer.step("encode"):
            encoded = city_bytes(result.header, result.layers, zstd_level=settings.zstd_level)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
        pa.set_memory_pool(previous_pool)
    total = time.perf_counter() - started
    out_dir = data_dir / "baked"
    out_dir.mkdir(parents=True, exist_ok=True)
    city_path = out_dir / f"{area_key}{SUFFIX}"
    city_path.write_bytes(encoded)
    written_header = json.loads(
        pq.ParquetFile(pa.BufferReader(encoded)).metadata.metadata[b"citymap"]
    )
    vertices = {layer_name(a.code): len(a.x) for a in result.layers}
    features = {layer_name(a.code): a.feature_count for a in result.layers}
    report = {
        "area": area_key,
        "name": manifest["name"],
        "release": manifest["release"],
        "tool": {"name": "citybake", "version": __version__},
        "settings": settings.as_dict(),
        "file": {
            "name": city_path.name,
            "bytes": len(encoded),
            "sha256": hashlib.sha256(encoded).hexdigest(),
        },
        "layers": result.accounting,
        "figures": result.figures,
        "sizes": size_figures(encoded, vertices, features, written_header),
        "steps_seconds": {
            name: round(timer.seconds[name], 4)
            for name in ("read", *STEP_ORDER)
            if name in timer.seconds
        },
        "total_seconds": round(total, 3),
        "memory": {
            "tracemalloc_peak": int(peak),
            "arrow_pool_peak": int(pool.max_memory() or 0),
            "note": "peaks of Python's tracemalloc and of Arrow's allocator, not resident size",
        },
        "sources": result.sources,
    }
    (out_dir / f"{area_key}.report.json").write_text(
        json.dumps(report, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    (out_dir / f"{area_key}.NOTICE.txt").write_text(
        notice_text(result, city_path.name, settings, attribution), encoding="utf-8", newline="\n"
    )
    if write_ids:
        lines = [
            f"{layer}\t{index}\t{identifier}"
            for layer, ids in result.ids.items()
            for index, identifier in enumerate(ids)
        ]
        (out_dir / f"{area_key}.ids.tsv").write_text(
            "layer\tindex\tid\n" + "\n".join(lines) + "\n", encoding="utf-8", newline="\n"
        )
    for name, entry in result.accounting.items():
        log(
            f"{area_key} {name}: read {entry['read']}, written {entry['written']}, "
            f"dropped {sum(entry['dropped'].values())}"
        )
    log(f"{area_key}: {city_path} ({len(encoded)} bytes, {total:.1f} s)")
    return city_path
