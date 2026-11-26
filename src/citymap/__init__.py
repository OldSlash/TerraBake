"""The city file format: types, writer, reader and canonical dump."""

from importlib.metadata import version as _version

from citymap.dump import dump
from citymap.errors import CityFileError, CitymapError
from citymap.reader import read_city
from citymap.terrain import (
    TerrainFile,
    TerrainWriter,
    is_terrain,
    read_terrain,
    terrain_bytes,
    terrain_dump,
    write_terrain,
)
from citymap.types import CityFile, LayerArrays, ListValues, RowGroupInfo
from citymap.writer import CityWriter, LayerSpec, city_bytes, verify_file, write_city

__all__ = [
    "CityFile",
    "CityFileError",
    "CityWriter",
    "CitymapError",
    "LayerArrays",
    "LayerSpec",
    "ListValues",
    "RowGroupInfo",
    "TerrainFile",
    "TerrainWriter",
    "__version__",
    "city_bytes",
    "dump",
    "is_terrain",
    "read_city",
    "read_terrain",
    "terrain_bytes",
    "terrain_dump",
    "verify_file",
    "write_city",
    "write_terrain",
]

__version__ = _version("citybake")
