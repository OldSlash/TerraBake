"""The city file format: types, writer, reader and canonical dump."""

from importlib.metadata import version as _version

from citymap.dump import dump
from citymap.errors import CityFileError, CitymapError
from citymap.reader import read_city
from citymap.terrain import (
    TerrainFile,
    is_terrain,
    read_terrain,
    terrain_bytes,
    terrain_dump,
    write_terrain,
)
from citymap.types import CityFile, LayerArrays, ListValues, RowGroupInfo
from citymap.writer import city_bytes, write_city

__all__ = [
    "CityFile",
    "CityFileError",
    "CitymapError",
    "LayerArrays",
    "ListValues",
    "RowGroupInfo",
    "TerrainFile",
    "__version__",
    "city_bytes",
    "dump",
    "is_terrain",
    "read_city",
    "read_terrain",
    "terrain_bytes",
    "terrain_dump",
    "write_city",
    "write_terrain",
]

__version__ = _version("citybake")
