"""The files of a tile set and how to read them back.

A point set of an area lives in `data/baked/<area>/`: `tiles/<i>_<j>.city.parquet` per tile,
`tiles/<i>_<j>.sources.parquet` beside it (the side file of sources), with `--ids`
`tiles/<i>_<j>.ids.tsv`, and `index.json`, `NOTICE.txt` and `report.json` in the set folder.
Grid tiles of every area live in `data/baked/grid/<strip>/`: `<i>_<j>.city.parquet` with
the same side files, one `index.json` and one `NOTICE.txt` per strip; the report of a run is
`data/baked/grid/<area>.report.json`. Terrain tiles (`<i>_<j>.terrain.parquet`,
`terrain.NOTICE.txt`, `terrain.report.json`) may live in the same folders; the city bake
never removes them.

`index.json` holds the fields common to every part of the set (`mode`, `system`, `anchor` in
point mode or `strip` in grid mode, `size_m` the tile edge and `unit_m`) and one part per kind
of tile, `city` among them; the city bake rewrites only the common fields and its own part,
through a temporary file and a rename. It is written with sorted keys, an indent of one and
a final newline, and holds no time, so that it can be compared byte for byte.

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
from collections.abc import Iterable, Iterator, Mapping, Sequence
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

from citybake.pipeline import TileSource
from citybake_cli.errors import CliError

INDEX = "index.json"
NOTICE = "NOTICE.txt"
REPORT = "report.json"
TILES = "tiles"
GRID = "grid"
CITY = ".city.parquet"
SOURCES = ".sources.parquet"
IDS = ".ids.tsv"
COMMON_FIELDS = ("mode", "system", "anchor", "strip", "size_m", "unit_m")
CITY_PART = "city"
SOURCES_SCHEMA = pa.schema(
    [
        ("layer", pa.uint8()),
        ("index", pa.uint32()),
        ("first_dataset", pa.string()),
        ("datasets", pa.list_(pa.string())),
    ]
)


def tile_stem(i: int, j: int) -> str:
    return f"{int(i)}_{int(j)}"


def set_folder(baked: Path, area_key: str) -> Path:
    """The folder of an area's point set."""
    return baked / area_key


def strip_folder(baked: Path, strip: int) -> Path:
    """The folder of one strip's grid tiles, shared by every area."""
    return baked / GRID / str(int(strip))


def grid_report(baked: Path, area_key: str) -> Path:
    """The report of a grid bake of one area."""
    return baked / GRID / f"{area_key}.report.json"


def tiles_folder(folder: Path, mode: str) -> Path:
    """Where the tiles of a set or strip folder lie: `tiles/` of a point set, the strip
    folder itself in grid mode."""
    return folder / TILES if mode == "point" else folder


def relative_tile(mode: str, i: int, j: int, suffix: str = CITY) -> str:
    """A tile file's path relative to its set or strip folder, as the index names it."""
    name = tile_stem(i, j) + suffix
    return f"{TILES}/{name}" if mode == "point" else name


def json_text(data: Any) -> str:
    """JSON as the indexes and reports are written: sorted keys, an indent of one."""
    return json.dumps(data, indent=1, ensure_ascii=False, sort_keys=True) + "\n"


def read_index(folder: Path) -> dict[str, Any] | None:
    """A set's or strip's index, or None when it has none."""
    path = folder / INDEX
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise CliError(f"cannot read {path}: {error}") from error
    if not isinstance(data, dict):
        raise CliError(f"{path} is not a JSON object")
    return data  # pyright: ignore[reportUnknownVariableType]


def write_index(folder: Path, index: Mapping[str, Any]) -> Path:
    """Write an index through a temporary file and a rename."""
    path = folder / INDEX
    temporary = folder / (INDEX + ".tmp")
    temporary.write_text(json_text(dict(index)), encoding="utf-8", newline="\n")
    os.replace(temporary, path)
    return path


TILES_TOKEN = "\u0000the tile list of the index\u0000"  # never a value of an index


def streamed_index_text(
    index: Mapping[str, Any], part: str, entries: Iterable[Mapping[str, Any]]
) -> Iterator[str]:
    """The text `json_text` gives for the index with `index[part]["tiles"]` the entries, in
    pieces, one entry at a time: everything but the tile list is dumped as `json_text` dumps
    it, and each entry as `json.dumps` with an indent of one at the list's depth, so that
    only one entry is held at once."""
    whole = {**index, part: {**index[part], "tiles": TILES_TOKEN}}
    text = json_text(whole)
    marker = json.dumps(TILES_TOKEN, ensure_ascii=False)
    at = text.index(marker)
    line = text[text.rfind("\n", 0, at) + 1 : at]
    depth = len(line) - len(line.lstrip(" "))
    inner = "\n" + " " * (depth + 1)
    yield text[:at]
    first = True
    for entry in entries:
        dumped = json.dumps(entry, indent=1, ensure_ascii=False, sort_keys=True)
        yield ("[" if first else ",") + inner + dumped.replace("\n", inner)
        first = False
    yield "[]" if first else "\n" + " " * depth + "]"
    yield text[at + len(marker) :]


def write_index_streamed(
    folder: Path, index: Mapping[str, Any], part: str, entries: Iterable[Mapping[str, Any]]
) -> Path:
    """`write_index` of the index with `index[part]["tiles"]` the entries, written one entry
    at a time (`streamed_index_text`); the same bytes."""
    path = folder / INDEX
    temporary = folder / (INDEX + ".tmp")
    with temporary.open("w", encoding="utf-8", newline="\n") as out:
        for piece in streamed_index_text(index, part, entries):
            out.write(piece)
    os.replace(temporary, path)
    return path


def other_parts(index: Mapping[str, Any]) -> list[str]:
    """The parts of an index besides the city part (the terrain part, for one)."""
    return sorted(k for k in index if k not in COMMON_FIELDS and k != CITY_PART)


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


def city_tiles(folder: Path) -> list[dict[str, Any]]:
    """The city tiles a set or strip folder's index lists, each entry with `path`, the tile
    file's path, and `sources_path`, its side file's; sorted by j, then i. An empty list when
    the folder has no index or no city part."""
    index = read_index(folder)
    if index is None or CITY_PART not in index:
        return []
    city: dict[str, Any] = index[CITY_PART]
    out: list[dict[str, Any]] = []
    for entry in city.get("tiles", []):
        tile = dict(entry)
        tile["path"] = folder / str(entry["file"])
        tile["sources_path"] = folder / str(entry["sources"]["file"])
        out.append(tile)
    return sorted(out, key=lambda t: (int(t["j"]), int(t["i"])))
