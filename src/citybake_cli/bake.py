"""`citybake bake`: an area's fetch baked by tiles into its tile set (point mode) or into the
grid strips it reaches (grid mode), with the set's index, notice and report and, on request,
an id file per tile (`citybake_cli.tile_bake`).

The command line does all reading and writing: it checks the fetch against its manifest
(every file with its SHA-256, every column the layers read, a fetched box that holds the
area's tiles widened by the margin), reads the raw rows of each chunk with pyarrow, passes
arrays to `citybake.pipeline.bake_chunk`, writes every tile with `citymap`, then the index,
the notice and the report. With `[output] join` it then joins the set into the area's joined
file (`citybake_cli.join`, as `citybake join` does), whose report holds the set's, and without
`keep_tiles` removes the set's city files and the index's city part, keeping every other file.
"""

from __future__ import annotations

import json
import tomllib
from importlib.resources import files
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

from citybake.layers import LAYERS, columns_of, default_layers, raw_types
from citybake.pipeline import Credit
from citybake.settings import BakeSettings, check_reference_extras
from citybake_cli.errors import CliError
from citybake_cli.fetch import latest_fetch, sha256_of
from citymap import read_city
from citymap.schema import layer_name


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
            for column in (*columns_of(module, raw_type), "bbox"):
                if column not in names:
                    raise CliError(f"release {release}: file {path.name} has no column {column}")


def size_figures(
    data: bytes,
    city_vertices: dict[str, int],
    city_features: dict[str, int],
    header: dict[str, Any],
) -> dict[str, Any]:
    """Bytes per layer and per column, raw and stored, and per feature, vertex and km² of the
    file's extent (a tile's own square)."""
    metadata = pq.ParquetFile(pa.BufferReader(data)).metadata
    return size_figures_of(metadata, len(data), city_vertices, city_features, header)


def size_figures_of(
    metadata: Any,
    size: int,
    city_vertices: dict[str, int],
    city_features: dict[str, int],
    header: dict[str, Any],
) -> dict[str, Any]:
    """`size_figures` of a file of `size` bytes from its Parquet metadata, without its
    bytes."""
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
        "file_bytes": size,
        "header_bytes": size - stored_total,
        "layers": layers,
        "bytes_per_building": per("buildings", "features"),
        "bytes_per_building_vertex": per("buildings", "vertices"),
        "bytes_per_line_vertex": per("segments", "vertices"),
        "bytes_per_km2": round(size / km2, 1),
    }


def stats_of(data: bytes) -> dict[str, Any]:
    """The size figures of an existing city file, a tile included, read through the
    format's reader."""
    city = read_city(data)
    vertices = {name: len(layer.x) for name, layer in city.layers.items()}
    features = {name: layer.feature_count for name, layer in city.layers.items()}
    return size_figures(data, vertices, features, city.header)


def run_bake(
    area_key: str,
    data_dir: Path,
    settings_path: Path,
    layers: list[str] | None = None,
    write_ids: bool = False,
    log: Any = print,
    areas_dir: Path | None = None,
    trace_memory: bool = False,
    workers: int = 1,
    baked_dir: Path | None = None,
) -> Path:
    """Bake one area by tiles; return its set folder (point mode) or `data/baked/grid/`
    (grid mode), or with `[output] join` the joined file. The outline comes from the area
    file in `areas_dir` when it holds the area, else from the outline the fetch recorded,
    else from the fetch's box. With `trace_memory` the bake, and its join with `[output]
    join`, trace Python's allocations for their reports. With `workers` above 1 that many
    chunks are baked at once in separate processes; the files do not change. `baked_dir`
    is the output folder, `<data_dir>/baked` by default; the raw data stays in
    `<data_dir>/raw`."""
    if workers < 1:
        raise CliError(f"--workers must be 1 or more, not {workers}")
    from citybake_cli.areas import area_tiles
    from citybake_cli.tile_bake import area_of_fetch, bake_area

    settings = load_settings(settings_path)
    check_reference_extras(settings)
    folder = latest_fetch(data_dir, area_key)
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    wanted = list(layers) if layers else default_layers(settings)
    unknown = [name for name in wanted if name not in LAYERS]
    if unknown:
        raise CliError(f"no layer named {', '.join(unknown)}; layers: {', '.join(LAYERS)}")
    area = area_of_fetch(area_key, manifest, areas_dir, settings.tiles.mode)
    if settings.output.join and settings.tiles.mode == "grid":
        strips = [int(grid.strip) for grid, _ in area_tiles(area, settings.tiles, settings.unit_m)]  # pyright: ignore[reportArgumentType]
        if len(strips) > 1:
            raise CliError(
                f"area {area_key}: in grid mode its tiles lie in strips "
                f"{' and '.join(str(s) for s in strips)}, and output.join joins the tiles of "
                "one strip only"
            )
    check_input(folder, manifest, wanted)
    table, attribution = load_attribution()
    baked = baked_dir if baked_dir is not None else data_dir / "baked"
    path, report = bake_area(
        area,
        folder,
        baked,
        settings,
        table,
        attribution,
        layers=wanted,
        write_ids=write_ids,
        log=log,
        trace_memory=trace_memory,
        workers=workers,
    )
    for name, entry in report["layers"].items():
        log(
            f"{area_key} {name}: read {entry['read']}, written {entry['written']}, "
            f"dropped {sum(entry['dropped'].values())}, rows in tiles {entry['rows_in_tiles']}"
        )
    log(
        f"{area_key}: {report['set']['tiles']} tiles in {path} "
        f"({report['sizes']['file_bytes']} bytes, {report['total_seconds']:.1f} s)"
    )
    if not settings.output.join:
        return path
    from citybake_cli.join import join_area, remove_city_tiles

    joined, _ = join_area(
        baked,
        area_key,
        settings.tiles.mode,
        table,
        attribution,
        settings.tool_source,
        write_ids=write_ids,
        log=log,
        set_report=report,
        trace_memory=trace_memory,
        area=area,
    )
    if not settings.output.keep_tiles:
        if remove_city_tiles(baked, area_key, settings):
            log(f"{area_key}: the set's city files removed (output.keep_tiles is false)")
        else:
            log(f"{area_key}: the grid's tiles are shared by every area and stay")
    return joined
