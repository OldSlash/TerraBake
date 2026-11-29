"""Presets: named sets of changes on top of the shipped settings files.

A preset is `data/presets/<name>.toml`. It holds only what differs from the shipped files:
keys set, under the tables `bake`, `fetch` and `terrain` with the paths of the description
below them (`[bake.tiles] mode = "grid"`; a name in a table of numbers by name is a key of
that table); `unset`, a list of paths of keys left out; and command options under
`options.<command>`. A copy of a settings file goes out of date when the shipped file gains
a key; a set of changes does not. Presets live under `data/`, which git ignores.
"""

from __future__ import annotations

import re
import tomllib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from citybake_cli.errors import CliError
from citybake_cli.options import check_options
from citybake_cli.setting_paths import (
    BY_PATH,
    FILES,
    SettingsError,
    apply,
    check_settings,
    find,
)
from citybake_cli.tomlwrite import write_toml

NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")
PRESET_KEYS = (*FILES, "unset", "options")


def check_name(name: str, what: str = "preset") -> str:
    if not isinstance(name, str) or not NAME.match(name):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise CliError(
            f"{what} name {name!r}: lower-case letters, digits and hyphens, starting with a "
            "letter or digit"
        )
    return name


@dataclass(frozen=True)
class Preset:
    name: str
    changes: Mapping[str, Any] = field(default_factory=dict)
    unset: tuple[str, ...] = ()
    options: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "changes": dict(self.changes),
            "unset": list(self.unset),
            "options": {k: dict(v) for k, v in self.options.items()},
        }


def _flatten(node: Mapping[str, Any], prefix: str, out: dict[str, Any]) -> None:
    for key, value in node.items():
        path = f"{prefix}.{key}"
        described = BY_PATH.get(path)
        if described is not None:
            info = described[1]
            if info.kind == "number_table" and isinstance(value, Mapping):
                for name, number in value.items():  # pyright: ignore[reportUnknownVariableType]
                    out[f"{path}.{name}"] = number
            else:
                out[path] = value
        elif isinstance(value, Mapping):
            _flatten(value, path, out)  # pyright: ignore[reportUnknownArgumentType]
        else:
            out[path] = value  # unknown: refused by `find`


def preset_from_mapping(name: str, data: Mapping[str, Any]) -> Preset:
    """A preset from its parsed file, its paths and kinds checked (not yet the values
    against the shipped files: `check_preset`)."""
    check_name(name)
    unknown = sorted(set(data) - set(PRESET_KEYS))
    if unknown:
        raise SettingsError(
            f"preset {name}: unknown key {', '.join(unknown)}; keys: {', '.join(PRESET_KEYS)}"
        )
    changes: dict[str, Any] = {}
    for file in FILES:
        table = data.get(file, {})
        if not isinstance(table, Mapping):
            raise SettingsError(f"preset {name}: {file} must be a table", [file])
        _flatten(table, file, changes)  # pyright: ignore[reportUnknownArgumentType]
    raw_unset = data.get("unset", [])
    if not isinstance(raw_unset, list) or not all(isinstance(p, str) for p in raw_unset):  # pyright: ignore[reportUnknownVariableType]
        raise SettingsError(f"preset {name}: unset must be a list of paths")
    unset = tuple(str(p) for p in raw_unset)  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    for path in (*changes, *unset):
        find(path)
    options = data.get("options", {})
    if not isinstance(options, Mapping):
        raise SettingsError(f"preset {name}: options must be a table")
    try:
        check_options(options)  # pyright: ignore[reportUnknownArgumentType]
    except CliError as error:
        raise SettingsError(f"preset {name}: {error}") from error
    return Preset(
        name,
        changes,
        unset,
        {k: dict(v) for k, v in options.items()},  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    )


def preset_mapping(preset: Preset) -> dict[str, Any]:
    """The preset in the form of its file."""
    out: dict[str, Any] = {}
    if preset.unset:
        out["unset"] = list(preset.unset)
    for path, value in preset.changes.items():
        file, info, name = find(path)
        rest = path.split(".", 1)[1].split(".")
        node = out.setdefault(file, {})
        if name is not None:
            rest = rest[:-1]
        for part in rest[:-1]:
            node = node.setdefault(part, {})
        if name is not None:
            node = node.setdefault(rest[-1], {})
            node[name] = value
        else:
            node[rest[-1]] = value
        del info
    options = {k: dict(v) for k, v in preset.options.items() if v}
    if options:
        out["options"] = options
    return out


def run_mappings(
    shipped: Mapping[str, Mapping[str, Any]],
    preset: Preset | None,
    changes: Mapping[str, Any],
    unset: Sequence[str],
) -> dict[str, dict[str, Any]]:
    """The settings of a run: the shipped files, then the preset's changes, then the run's
    own, each later one replacing what it names."""
    mappings = {file: dict(shipped.get(file, {})) for file in FILES}
    if preset is not None:
        mappings = apply(mappings, preset.changes, preset.unset, f"preset {preset.name}")
    return apply(mappings, changes, unset)


def run_options(
    preset: Preset | None, options: Mapping[str, Mapping[str, Any]]
) -> dict[str, dict[str, Any]]:
    """The command options of a run: the preset's, then the run's own, checked."""
    merged: dict[str, dict[str, Any]] = {}
    for source in ((preset.options if preset else {}), options):
        for command, values in source.items():
            merged.setdefault(command, {}).update(values)
    return check_options(merged)


def check_preset(preset: Preset, shipped: Mapping[str, Mapping[str, Any]]) -> None:
    """Refuse a preset whose settings the libraries' checks refuse on top of the shipped
    files."""
    try:
        check_settings(run_mappings(shipped, preset, {}, ()))
    except SettingsError as error:
        raise SettingsError(f"preset {preset.name}: {error}", error.paths) from error


def presets_folder(data_dir: Path) -> Path:
    return data_dir / "presets"


def list_presets(data_dir: Path) -> list[str]:
    folder = presets_folder(data_dir)
    if not folder.is_dir():
        return []
    return sorted(p.stem for p in folder.glob("*.toml") if NAME.match(p.stem))


def load_preset(data_dir: Path, name: str) -> Preset:
    check_name(name)
    path = presets_folder(data_dir) / f"{name}.toml"
    if not path.is_file():
        raise CliError(f"no preset {name} ({path})")
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"preset {name}: {path} is not valid TOML: {error}") from error
    return preset_from_mapping(name, data)


def save_preset(data_dir: Path, preset: Preset, shipped: Mapping[str, Mapping[str, Any]]) -> Path:
    """Check the preset against the shipped files and write it."""
    check_name(preset.name)
    preset = preset_from_mapping(preset.name, preset_mapping(preset))
    check_preset(preset, shipped)
    path = presets_folder(data_dir) / f"{preset.name}.toml"
    write_toml(
        path,
        preset_mapping(preset),
        [f"Preset {preset.name}: changes on top of the shipped settings files."],
    )
    return path


def remove_preset(data_dir: Path, name: str) -> None:
    check_name(name)
    path = presets_folder(data_dir) / f"{name}.toml"
    if not path.is_file():
        raise CliError(f"no preset {name} ({path})")
    path.unlink()
