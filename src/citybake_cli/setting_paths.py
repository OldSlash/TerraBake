"""The settings of a run as paths over the three settings files.

A path names a key of one file with the file in front: `bake.tiles.margin_m`,
`fetch.retries.pauses_s`, `terrain.grid.cell_m`; a name in a table of numbers by name goes
one step further (`bake.buildings.class_height_m.tower`). Every path must be one the
descriptions know (`citybake.settings`, `citybake_cli.retries`,
`citybake_cli.terrain_settings`); the libraries' own checks then judge the values.
"""

from __future__ import annotations

import copy
import math
import tomllib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from citybake import CitybakeError
from citybake.settings import BAKE_RULES, BAKE_SETTINGS, BakeSettings, SettingInfo, SettingRule
from citybake_cli.errors import CliError
from citybake_cli.retries import FETCH_RULES, FETCH_SETTINGS, FetchSettings, fetch_settings_from
from citybake_cli.terrain_settings import (
    TERRAIN_RULES,
    TERRAIN_SETTINGS,
    TerrainSettings,
    terrain_settings_from,
)
from citymap import CitymapError

FILES = ("bake", "fetch", "terrain")
DESCRIPTIONS: dict[str, tuple[SettingInfo, ...]] = {
    "bake": BAKE_SETTINGS,
    "fetch": FETCH_SETTINGS,
    "terrain": TERRAIN_SETTINGS,
}
BY_PATH: dict[str, tuple[str, SettingInfo]] = {
    f"{file}.{info.path}": (file, info) for file, infos in DESCRIPTIONS.items() for info in infos
}
# rules that tie settings of two files together, checked when the steps need both
CROSS_RULES = (
    SettingRule(
        ("terrain.grid.cell_m", "bake.tiles.size_m"),
        "the terrain grid's spacing must divide the tile edge",
    ),
    SettingRule(
        ("terrain.grid.block_m", "bake.tiles.size_m"),
        "a joined terrain file's block edge must be a whole multiple of the tile edge",
    ),
)


class SettingsError(CliError):
    """A refusal of settings, with the paths it concerns."""

    def __init__(self, message: str, paths: Sequence[str] = ()) -> None:
        super().__init__(message)
        self.paths = tuple(paths)


@dataclass(frozen=True)
class ShippedFiles:
    """The settings files a run starts from: `bake.toml`, `fetch.toml` (which may be
    missing: its defaults then hold) and `terrain.toml`; and `basemap.toml`, which only the
    run of the base map's fetch reads, as shipped."""

    bake: Path
    fetch: Path
    terrain: Path
    basemap: Path | None = None

    @classmethod
    def at(cls, root: Path) -> ShippedFiles:
        return cls(
            root / "bake.toml", root / "fetch.toml", root / "terrain.toml", root / "basemap.toml"
        )

    def read(self) -> dict[str, dict[str, Any]]:
        out: dict[str, dict[str, Any]] = {}
        for name, path in (("bake", self.bake), ("fetch", self.fetch), ("terrain", self.terrain)):
            if name == "fetch" and not path.is_file():
                out[name] = {}
                continue
            try:
                out[name] = tomllib.loads(path.read_text(encoding="utf-8"))
            except OSError as error:
                raise CliError(f"cannot read the settings file {path}: {error}") from error
            except tomllib.TOMLDecodeError as error:
                raise CliError(f"{path} is not valid TOML: {error}") from error
        return out


def all_rules() -> list[SettingRule]:
    prefixed = [
        SettingRule(tuple(f"{file}.{p}" for p in rule.paths), rule.text)
        for file, rules in (
            ("bake", BAKE_RULES),
            ("fetch", FETCH_RULES),
            ("terrain", TERRAIN_RULES),
        )
        for rule in rules
    ]
    return prefixed + list(CROSS_RULES)


def find(path: str) -> tuple[str, SettingInfo, str | None]:
    """The file, the description and, for a name in a table of numbers, the name."""
    if path in BY_PATH:
        file, info = BY_PATH[path]
        return file, info, None
    head, _, name = path.rpartition(".")
    if head in BY_PATH and BY_PATH[head][1].kind == "number_table" and name:
        file, info = BY_PATH[head]
        return file, info, name
    raise SettingsError(f"no setting {path}", [path])


def _get(mapping: Mapping[str, Any], dotted: str) -> tuple[bool, Any]:
    node: Any = mapping
    for part in dotted.split("."):
        if not isinstance(node, Mapping) or part not in node:
            return False, None
        node = node[part]  # pyright: ignore[reportUnknownVariableType]
    return True, node  # pyright: ignore[reportUnknownVariableType]


def _set(mapping: dict[str, Any], dotted: str, value: Any) -> None:
    parts = dotted.split(".")
    node = mapping
    for part in parts[:-1]:
        child = node.get(part)
        if not isinstance(child, dict):
            child = {}
            node[part] = child
        node = child  # pyright: ignore[reportUnknownVariableType]
    node[parts[-1]] = copy.deepcopy(value)


def _remove(mapping: dict[str, Any], dotted: str) -> None:
    parts = dotted.split(".")
    node: Any = mapping
    for part in parts[:-1]:
        if not isinstance(node, dict) or part not in node:
            return
        node = node[part]  # pyright: ignore[reportUnknownVariableType]
    if isinstance(node, dict):
        node.pop(parts[-1], None)  # pyright: ignore[reportUnknownMemberType]


def _is_number(value: object) -> bool:
    return (
        isinstance(value, int | float)
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def check_kind(info: SettingInfo, value: Any, path: str, name: str | None = None) -> None:
    """Refuse a value of the wrong kind for its description, naming the path. Bounds are
    left to the libraries' checks."""
    kind = "number" if name is not None else info.kind
    ok: bool
    if kind == "number":
        ok = _is_number(value)
    elif kind == "whole":
        ok = isinstance(value, int) and not isinstance(value, bool)
    elif kind == "bool":
        ok = isinstance(value, bool)
    elif kind == "choice":
        ok = isinstance(value, str) and value in info.choices
    elif kind == "names":
        ok = isinstance(value, list) and all(
            isinstance(v, str) and v in info.choices
            for v in value  # pyright: ignore[reportUnknownVariableType]
        )
    elif kind == "number_table":
        ok = isinstance(value, Mapping) and all(
            isinstance(k, str) and _is_number(v)
            for k, v in value.items()  # pyright: ignore[reportUnknownVariableType]
        )
    elif kind == "text":
        ok = isinstance(value, str)
    elif kind == "numbers":
        ok = isinstance(value, list) and all(_is_number(v) for v in value)  # pyright: ignore[reportUnknownVariableType]
    else:  # providers: the terrain checks judge them
        ok = isinstance(value, list) and all(isinstance(v, Mapping) for v in value)  # pyright: ignore[reportUnknownVariableType]
    if not ok:
        what = {
            "number": "a number",
            "whole": "a whole number",
            "bool": "true or false",
            "choice": "one of " + ", ".join(info.choices),
            "names": "a list of names out of " + ", ".join(info.choices),
            "number_table": "a table of numbers by name",
            "text": "text",
            "numbers": "a list of numbers",
            "providers": "a list of provider tables",
        }[kind]
        raise SettingsError(f"{path} must be {what}, not {value!r}", [path])


def _as_written(info: SettingInfo, value: Any, name: str | None) -> Any:
    """A number of a `number` kind as a float, as the shipped files write it: JSON gives a
    page's 60.0 as 60, which TOML would write as a whole number."""
    kind = "number" if name is not None else info.kind
    if kind == "number":
        return float(value)
    if kind == "number_table":
        return {k: float(v) for k, v in value.items()}
    return value


def apply(
    mappings: Mapping[str, Mapping[str, Any]],
    changes: Mapping[str, Any],
    unset: Sequence[str] = (),
    where: str = "",
) -> dict[str, dict[str, Any]]:
    """The mappings of the three files with `changes` set and `unset` removed, after every
    path and the kind of every value is checked. `where` names the source in messages."""
    prefix = f"{where}: " if where else ""
    both = sorted(set(changes) & set(unset))
    if both:
        raise SettingsError(f"{prefix}{both[0]} is both set and left out", both)
    for path, value in changes.items():
        _, info, name = find(path)
        try:
            check_kind(info, value, path, name)
        except SettingsError as error:
            raise SettingsError(prefix + str(error), error.paths) from error
    for path in unset:
        _, info, _ = find(path)
        if not info.may_be_left_out:
            raise SettingsError(f"{prefix}{path} may not be left out", [path])
    out = {file: copy.deepcopy(dict(mappings.get(file, {}))) for file in FILES}
    for path, value in changes.items():
        file, rest = path.split(".", 1)
        _, info, name = find(path)
        _set(out[file], rest, _as_written(info, value, name))
    for path in unset:
        file, rest = path.split(".", 1)
        _remove(out[file], rest)
    return out


def values(mappings: Mapping[str, Mapping[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """Every described setting with its value in `mappings`: whether the file gives it,
    and its value, the description's value for a key left out."""
    out: dict[str, list[dict[str, Any]]] = {}
    for file, infos in DESCRIPTIONS.items():
        items: list[dict[str, Any]] = []
        for info in infos:
            given, value = _get(mappings.get(file, {}), info.path)
            entry = info.as_dict()
            entry["path"] = f"{file}.{info.path}"
            entry["given"] = given
            entry["value"] = value if given else info.when_left_out
            items.append(entry)
        out[file] = items
    return out


def _paths_in(message: str, file: str) -> list[str]:
    return [f"{file}.{info.path}" for info in DESCRIPTIONS[file] if info.path in message]


@dataclass(frozen=True)
class Checked:
    bake: BakeSettings
    fetch: FetchSettings
    terrain: TerrainSettings


def check_settings(
    mappings: Mapping[str, Mapping[str, Any]], *, terrain_steps: bool = False
) -> Checked:
    """The three files' settings through the libraries' checks; with `terrain_steps` also
    the rules that tie the terrain grid to the tiles. A refusal names the paths its message
    names."""
    try:
        bake = BakeSettings.from_mapping(mappings.get("bake", {}))
    except CitybakeError as error:
        raise SettingsError(str(error), _paths_in(str(error), "bake")) from error
    try:
        fetch = fetch_settings_from(mappings.get("fetch", {}))
    except CliError as error:
        raise SettingsError(str(error), _paths_in(str(error), "fetch")) from error
    try:
        terrain = terrain_settings_from(mappings.get("terrain", {}))
    except CliError as error:
        raise SettingsError(str(error), _paths_in(str(error), "terrain")) from error
    if terrain_steps:
        from citymap.terrain import tile_points

        try:
            tile_points(float(bake.tiles.size_m), terrain.cell_m)
        except CitymapError as error:
            raise SettingsError(
                f"terrain settings: grid.cell_m {terrain.cell_m:g} m does not divide the tile "
                f"edge tiles.size_m {bake.tiles.size_m:g} m",
                ["terrain.grid.cell_m", "bake.tiles.size_m"],
            ) from error
    return Checked(bake, fetch, terrain)
