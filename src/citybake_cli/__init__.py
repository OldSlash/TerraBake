"""The command `citybake`: a thin layer over the citymap and citybake libraries."""

from importlib.metadata import version as _version

__all__ = ["__version__"]

__version__ = _version("citybake")
