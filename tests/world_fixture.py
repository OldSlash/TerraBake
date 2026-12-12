"""A synthetic outline of land, minor islands and countries, written where `citybake world plan`
looks for Natural Earth's files so that nothing is downloaded, and test copies of the shipped
`world.toml`. No real map data."""

from __future__ import annotations

import json
import tomllib
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from shapely.geometry import box, mapping

from citybake_cli.world import AREAS, PLAN, WorldSettings, world_settings_from
from tile_bake_fixture import REPO

# Land with a coast on its east and north sides, held by two countries: KEP in the west,
# XEX (excluded by the test settings) in the east.
LAND = (135.0, 34.5, 135.75, 35.0)
KEP = (135.0, 34.5, 135.5, 35.0)
XEX_WEST = (135.5, 34.5, 135.75, 35.0)
# Land of XEX alone, far from any other land.
XEX_ALONE = (137.0, 34.5, 137.5, 35.0)
# A minor island in open sea, of no country.
ISLAND = (136.6, 34.6, 136.62, 34.62)


def world_data(**tables: dict[str, Any]) -> dict[str, Any]:
    """The shipped `world.toml` with the given keys of its tables replaced."""
    data = tomllib.loads((REPO / "world.toml").read_text(encoding="utf-8"))
    for name, values in tables.items():
        unknown = set(values) - set(data[name])
        assert not unknown, unknown
        data[name] = {**data[name], **values}
    return data


def world_settings(**tables: dict[str, Any]) -> WorldSettings:
    return world_settings_from(world_data(**tables))


def world_file(path: Path, **tables: dict[str, Any]) -> Path:
    """The shipped `world.toml` with the given keys of its tables replaced, as a file."""
    out: list[str] = []
    table = ""
    for line in (REPO / "world.toml").read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped.startswith("["):
            table = stripped.strip("[]")
        elif "=" in stripped and not stripped.startswith("#"):
            key = stripped.split("=", 1)[0].strip()
            if key in tables.get(table, {}):
                line = f"{key} = {json.dumps(tables[table][key])}"
        out.append(line)
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    return path


def _collection(
    features: Iterable[tuple[tuple[float, float, float, float], dict[str, Any]]],
) -> str:
    return json.dumps(
        {
            "type": "FeatureCollection",
            "features": [
                {"type": "Feature", "properties": props, "geometry": mapping(box(*bounds))}
                for bounds, props in features
            ],
        }
    )


def write_outline(world_dir: Path, settings: WorldSettings) -> Path:
    """The synthetic outline in `<world_dir>/<name>-<version>/` with a manifest, so that the
    plan reads it and downloads nothing."""
    folder = settings.outline_folder(world_dir)
    folder.mkdir(parents=True, exist_ok=True)
    field = settings.country_field
    (folder / settings.land_file).write_text(
        _collection([(LAND, {}), (XEX_ALONE, {})]), encoding="utf-8"
    )
    (folder / settings.islands_file).write_text(_collection([(ISLAND, {})]), encoding="utf-8")
    (folder / settings.countries_file).write_text(
        _collection(
            [(KEP, {field: "KEP"}), (XEX_WEST, {field: "XEX"}), (XEX_ALONE, {field: "XEX"})]
        ),
        encoding="utf-8",
    )
    (folder / "manifest.json").write_text(
        json.dumps({"source": "synthetic", "files": {}}), encoding="utf-8"
    )
    return folder


def plan_tiles(folder: Path) -> dict[str, set[tuple[int, int, int]]]:
    """The tiles of each piece of a plan, read from its area files."""
    plan = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    out: dict[str, set[tuple[int, int, int]]] = {}
    for entry in plan["pieces"]:
        data = tomllib.loads((folder / AREAS / f"{entry['key']}.toml").read_text("utf-8"))
        out[entry["key"]] = {(int(s), int(i), int(j)) for s, i, j in data["tiles"]}
    return out


def all_tiles(folder: Path) -> set[tuple[int, int, int]]:
    return set().union(*plan_tiles(folder).values())
