"""The city file format: types, writer, reader and canonical dump."""

from importlib.metadata import version as _version

from citymap.errors import CitymapError

__all__ = ["CitymapError", "__version__"]

__version__ = _version("citybake")
