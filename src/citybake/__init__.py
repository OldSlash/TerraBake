"""The bake rules as a library: arrays in, arrays out, no file or network access."""

from importlib.metadata import version as _version

from citybake.errors import CitybakeError

__all__ = ["CitybakeError", "__version__"]

__version__ = _version("citybake")
