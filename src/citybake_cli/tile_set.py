"""The files of a tile set and how to read them back.

A point set of an area lives in `data/baked/<area>/`: `tiles/<i>_<j>.city.parquet` per tile,
`tiles/<i>_<j>.sources.parquet` beside it (the side file of sources), with `--ids`
`tiles/<i>_<j>.ids.tsv`, and `set.json`, `NOTICE.txt` and `report.json` in the set folder.
Grid tiles of every area live in `data/baked/grid/<strip>/`: `<i>_<j>.city.parquet` with the
same side files; `data/baked/grid/` holds one `set.json` and one `NOTICE.txt` for all strips,
and the report of a run is `data/baked/grid/<area>.report.json`. Terrain tiles
(`<i>_<j>.terrain.parquet`, `terrain.NOTICE.txt`, `terrain.report.json`) may live in the same
folders; the city bake never removes them.

No file lists the tiles. The tiles of a point set are the city files of its `tiles/` folder,
those of a strip the city files of its folder, and a tile's i and j are its file name.

`set.json` holds what does not grow with the number of tiles: the fields common to every
part (`mode`, `size_m` the tile edge and `unit_m`; for a point set also `system` and
`anchor`) and one part per kind of tile, `city` and `terrain`. The city part of a point set
names the release, the tile header settings, the layers, the tool, the margin, the chunk, the
output choice and the datasets credited; that of the grid names the releases and the datasets
of its tiles. The city bake rewrites only the common fields and its own part, the terrain
bake only the common fields and its own part, each through a temporary file and a rename.
It is written with sorted keys, an indent of one and a final newline, and holds no time, so
that it can be compared byte for byte.

The side file of a tile is a Parquet file with one row per feature of the tile, in file
order (layers by code, then by index): `layer` (the layer code, uint8), `index` (the
feature's index in its layer, uint32), `first_dataset` (the dataset of its first source; for
a polygon merged in the tile, that of its input of smallest Overture id) and `datasets`
(every dataset its credited rows name, sorted). Credits can be recomputed from these files
alone.
"""

from __future__ import annotations

import json
import os
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

from citybake.pipeline import TileSource
from citybake.tiles import TileGrid
from citybake_cli.errors import CliError

SET = "set.json"
NOTICE = "NOTICE.txt"
REPORT = "report.json"
TILES = "tiles"
GRID = "grid"
CITY = ".city.parquet"
SOURCES = ".sources.parquet"
IDS = ".ids.tsv"
COMMON_FIELDS = ("mode", "system", "anchor", "size_m", "unit_m")
CITY_PART = "city"
TERRAIN_PART = "terrain"
SOURCES_SCHEMA = pa.schema(
    [
        ("layer", pa.uint8()),
        ("index", pa.uint32()),
        ("first_dataset", pa.string()),
        ("datasets", pa.list_(pa.string())),
    ]
)

FIELD_NAMES = {
    "mode": "the tile mode (mode)",
    "anchor": "the anchor (anchor)",
    "size_m": "the tile edge (size_m)",
    "unit_m": "the coordinate unit (unit_m)",
    "system": "the coordinate system (system)",
}


def tile_stem(i: int, j: int) -> str:
    return f"{int(i)}_{int(j)}"


def set_folder(baked: Path, area_key: str) -> Path:
    """The folder of an area's point set."""
    return baked / area_key


def strip_folder(baked: Path, strip: int) -> Path:
    """The folder of one strip's grid tiles, shared by every area."""
    return baked / GRID / str(int(strip))


def grid_folder(baked: Path) -> Path:
    """The grid folder: the strips, and the one `set.json` and notice of all of them."""
    return baked / GRID


def set_home(baked: Path, mode: str, area_key: str) -> Path:
    """The folder that holds a set's `set.json`: the point set's folder, or the grid folder."""
    return set_folder(baked, area_key) if mode == "point" else grid_folder(baked)


def grid_report(baked: Path, area_key: str) -> Path:
    """The report of a grid bake of one area."""
    return baked / GRID / f"{area_key}.report.json"


def tiles_folder(folder: Path, mode: str) -> Path:
    """Where the tiles of a set or strip folder lie: `tiles/` of a point set, the strip
    folder itself in grid mode."""
    return folder / TILES if mode == "point" else folder


def relative_tile(mode: str, i: int, j: int, suffix: str = CITY) -> str:
    """A tile file's path relative to its set or strip folder."""
    name = tile_stem(i, j) + suffix
    return f"{TILES}/{name}" if mode == "point" else name


def tile_places(folder: Path, mode: str, suffix: str = CITY) -> list[tuple[int, int]]:
    """The (i, j) of every tile file with `suffix` that a set or strip folder holds, sorted
    by j, then i; a file whose name is not a tile's is left out."""
    where = tiles_folder(folder, mode)
    found: list[tuple[int, int]] = []
    if where.is_dir():
        for path in where.glob("*" + suffix):
            parts = path.name.removesuffix(suffix).split("_")
            if len(parts) != 2:
                continue
            try:
                found.append((int(parts[0]), int(parts[1])))
            except ValueError:
                continue
    return sorted(found, key=lambda t: (t[1], t[0]))


def strip_folders(baked: Path) -> list[tuple[int, Path]]:
    """The strip folders of the grid, by strip number."""
    root = grid_folder(baked)
    found: list[tuple[int, Path]] = []
    if root.is_dir():
        for path in root.iterdir():
            name = path.name
            if path.is_dir() and name.lstrip("-").isdigit():
                found.append((int(name), path))
    return sorted(found)


def json_text(data: Any) -> str:
    """JSON as the set files and reports are written: sorted keys, an indent of one."""
    return json.dumps(data, indent=1, ensure_ascii=False, sort_keys=True) + "\n"


def read_set(folder: Path) -> dict[str, Any] | None:
    """A set's `set.json`, or None when the folder has none."""
    path = folder / SET
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise CliError(f"cannot read {path}: {error}") from error
    if not isinstance(data, dict):
        raise CliError(f"{path} is not a JSON object")
    return data  # pyright: ignore[reportUnknownVariableType]


def write_set(folder: Path, data: Mapping[str, Any]) -> Path:
    """Write a `set.json` through a temporary file and a rename."""
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / SET
    temporary = folder / (SET + ".tmp")
    temporary.write_text(json_text(dict(data)), encoding="utf-8", newline="\n")
    os.replace(temporary, path)
    return path


def common_fields(grid: TileGrid, size_m: float, unit_m: float) -> dict[str, Any]:
    """The fields every part of a `set.json` holds. A point set has one system and anchor;
    the grid has one system per strip, which its tiles' headers give."""
    if grid.mode == "point":
        return {
            "mode": "point",
            "system": grid.system(),
            "anchor": [grid.tm.lon0, grid.tm.lat0],
            "size_m": size_m,
            "unit_m": unit_m,
        }
    return {"mode": "grid", "size_m": size_m, "unit_m": unit_m}


def check_common(folder: Path, held: Mapping[str, Any] | None, common: Mapping[str, Any]) -> None:
    """Stop when a folder's `set.json` was written for other tiles than `common` names, naming
    the field."""
    if held is None:
        return
    for name in COMMON_FIELDS:
        if name in held and name in common and held[name] != common[name]:
            raise CliError(
                f"{folder / SET} was written for {FIELD_NAMES[name]} "
                f"{json.dumps(held[name], sort_keys=True)}, and this bake has "
                f"{json.dumps(common[name], sort_keys=True)}; bake with the same [tiles] "
                "settings or move the set away"
            )


def has_parts(data: Mapping[str, Any]) -> bool:
    """Whether a `set.json` holds a part (city, terrain) besides the common fields."""
    return any(name not in COMMON_FIELDS for name in data)


def set_part(
    folder: Path, common: Mapping[str, Any], name: str, part: Mapping[str, Any] | None
) -> None:
    """Rewrite a folder's `set.json` with `common` and with the part `name` replaced by
    `part` (removed for None), keeping every other part; no file is left when nothing but
    the common fields remains."""
    data = read_set(folder) or {}
    data.update(common)
    if part is None:
        data.pop(name, None)
    else:
        data[name] = dict(part)
    if has_parts(data):
        write_set(folder, data)
    else:
        (folder / SET).unlink(missing_ok=True)


def check_grid_folder(baked: Path, common: Mapping[str, Any]) -> dict[str, Any] | None:
    """Stop, before any raw row is read, when the grid folder's strips hold city tiles and it
    has no `set.json`, or when its `set.json` has another tile edge or unit than `common`;
    return the `set.json`."""
    folder = grid_folder(baked)
    data = read_set(folder)
    if data is None:
        for strip, path in strip_folders(baked):
            if tile_places(path, "grid"):
                raise CliError(
                    f"strip {strip}: {path} holds city tiles and {folder} has no {SET}; the "
                    "tiles were baked before the grid had one: bake into an empty folder"
                )
        return None
    for name in ("size_m", "unit_m"):
        if data.get(name) != common[name]:
            raise CliError(
                f"{folder / SET} was written for {FIELD_NAMES[name]} "
                f"{json.dumps(data.get(name))}, and this bake has {json.dumps(common[name])}; "
                "the tiles of the grid have one tile edge and one coordinate unit"
            )
    return data


def sources_bytes(sources: Sequence[TileSource]) -> bytes:
    """The side file of a tile's sources."""
    table = pa.table(
        {
            "layer": pa.array([s.layer for s in sources], type=pa.uint8()),
            "index": pa.array([s.index for s in sources], type=pa.uint32()),
            "first_dataset": pa.array([s.first_dataset for s in sources], type=pa.string()),
            "datasets": pa.array([list(s.datasets) for s in sources], type=pa.list_(pa.string())),
        },
        schema=SOURCES_SCHEMA,
    )
    sink = pa.BufferOutputStream()
    pq.write_table(table, sink, compression="zstd")
    return sink.getvalue().to_pybytes()


def read_sources(path: Path | bytes) -> list[TileSource]:
    """A tile's side file of sources, one entry per feature in file order."""
    source = pa.BufferReader(path) if isinstance(path, bytes) else path
    try:
        table = pq.read_table(source)
    except (OSError, pa.ArrowException) as error:
        raise CliError(f"cannot read the side file {path}: {error}") from error
    layers = table.column("layer").to_pylist()
    indexes = table.column("index").to_pylist()
    firsts = table.column("first_dataset").to_pylist()
    datasets = table.column("datasets").to_pylist()
    return [
        TileSource(int(layer), int(index), first, tuple(named or ()))
        for layer, index, first, named in zip(layers, indexes, firsts, datasets, strict=True)
    ]


def ids_text(ids: Mapping[str, Sequence[str]]) -> str:
    """A tile's id file: per layer in file order, the Overture id of every feature."""
    lines = [
        f"{layer}\t{index}\t{identifier}"
        for layer, values in ids.items()
        for index, identifier in enumerate(values)
    ]
    return "layer\tindex\tid\n" + "".join(line + "\n" for line in lines)
