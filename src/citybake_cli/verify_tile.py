"""Full validation shared by world resume and snapshot staging."""

from pathlib import Path
from typing import Any

import pyarrow as pa

from citybake.settings import BakeSettings
from citybake.tiles.grid import TileGrid
from citybake_cli import __version__
from citybake_cli.errors import CliError
from citybake_cli.tile_set import CITY, SOURCES, read_sources, tile_stem
from citymap import read_city
from citymap.errors import CitymapError
from citymap.extras import SUFFIX, read_extras


def verify_tile(
    folder: Path, grid: TileGrid, i: int, j: int, settings: BakeSettings, release: str | None
) -> tuple[dict[str, Any], list[str]]:
    stem = tile_stem(i, j)
    path = folder / (stem + CITY)
    try:
        h = read_city(path).header
        expected = {
            "tile": grid.tile_entry(i, j),
            "settings": settings.header_dict(),
            "system": grid.system(),
            "unit_m": settings.unit_m,
            "extent_m": grid.extent_m(i, j),
        }
        for key, value in expected.items():
            if h.get(key) != value:
                raise ValueError(f"incompatible {key}")
        if not h.get("release") or release is not None and h["release"] != release:
            raise ValueError("incompatible release")
        if (h.get("tool") or {}).get("version") != __version__:
            raise ValueError("incompatible tool")
        sources = iter(read_sources(folder / (stem + SOURCES)))
        counts: dict[int, int] = {}
        for group in h["row_groups"]:
            layer = group["layer"]
            for _ in range(group["rows"]):
                row = next(sources, None)
                index = counts.get(layer, 0)
                if row is None or (row.layer, row.index) != (layer, index):
                    raise ValueError("missing or misplaced source row")
                counts[layer] = index + 1
        if next(sources, None) is not None:
            raise ValueError("unexpected source row")
        notices = []
        if settings.extras:
            result = read_extras(h, folder / (stem + SUFFIX))
            if tuple(result["available"]) != settings.extras:
                raise ValueError("incompatible extras settings")
            notices = result["notices"]
        return h, notices
    except (
        OSError,
        CitymapError,
        CliError,
        ValueError,
        TypeError,
        IndexError,
        KeyError,
        pa.ArrowException,
    ) as e:
        raise CliError(f"tile {path}: {e}") from e
