"""The description of every setting and command option, checked against the libraries'
checks and the commands' parsers (`bake-settings-description`)."""

from __future__ import annotations

import copy
import math
import re
import tomllib
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import pytest

from citybake import CitybakeError
from citybake.layers import LAYERS as BAKED_LAYERS
from citybake.settings import (
    BAKE_RULES,
    BAKE_SETTINGS,
    EXTRAS,
    GREEN_KEYS,
    HEIGHT_KEYS,
    INFRASTRUCTURE_KEYS,
    LAYERS,
    OPTIONAL_TOLERANCES,
    OUTPUT_KEYS,
    TILE_KEYS,
    WALL_KEYS,
    BakeSettings,
    BuildingSettings,
    SegmentSettings,
    SettingInfo,
    SettingRule,
)
from citybake_cli.errors import CliError
from citybake_cli.main import main
from citybake_cli.options import OPTIONS, STEPS
from citybake_cli.retries import (
    FETCH_RULES,
    FETCH_SETTINGS,
    RETRY_KEYS,
    TIMEOUT_KEYS,
    fetch_settings_from,
)
from citybake_cli.setting_paths import SettingsError, ShippedFiles, apply, values
from citybake_cli.terrain_settings import TERRAIN_RULES, TERRAIN_SETTINGS, terrain_settings_from

REPO = Path(__file__).resolve().parents[1]
SHIPPED = ShippedFiles.at(REPO).read()
# keys the runs set themselves, not options of a run
RUN_FLAGS = {
    "--settings",
    "--bake-settings",
    "--fetch-settings",
    "--terrain-settings",
    "--areas-dir",
    "--data-dir",
    "--baked-dir",
    "--all",
    "--help",
}


def accepted_bake_keys() -> set[str]:
    keys = {f"format.{k}" for k in ("unit_m", "block_m", "zstd_level")}
    keys |= {f"tiles.{k}" for k in TILE_KEYS}
    keys |= {f"output.{k}" for k in OUTPUT_KEYS}
    keys |= {f"extras.{k}" for k in EXTRAS}
    keys |= {f"tolerance_m.{k}" for k in (*LAYERS, *OPTIONAL_TOLERANCES)}
    keys |= {f"buildings.{k}" for k in BuildingSettings.__dataclass_fields__}
    keys |= {f"segments.{k}" for k in SegmentSettings.__dataclass_fields__}
    keys |= {f"green.{k}" for k in GREEN_KEYS}
    keys |= {f"heights.{k}" for k in HEIGHT_KEYS}
    keys |= {f"walls.{k}" for k in WALL_KEYS}
    keys |= {f"infrastructure.{k}" for k in INFRASTRUCTURE_KEYS}
    return keys | {"tool.source"}


def leaves(data: Mapping[str, Any], tables: set[str], prefix: str = "") -> set[str]:
    out: set[str] = set()
    for key, value in data.items():
        path = f"{prefix}{key}"
        if isinstance(value, Mapping) and path not in tables:
            out |= leaves(value, tables, path + ".")  # pyright: ignore[reportUnknownArgumentType]
        else:
            out.add(path)
    return out


def test_every_bake_key_described() -> None:
    """Scenario: Every key accepted by the checks is described."""
    described = {i.path for i in BAKE_SETTINGS}
    assert described == accepted_bake_keys()
    tables = {i.path for i in BAKE_SETTINGS if i.kind == "number_table"}
    assert leaves(SHIPPED["bake"], tables) <= described


def test_every_fetch_and_terrain_key_described() -> None:
    assert {i.path for i in FETCH_SETTINGS} == {
        *(f"retries.{k}" for k in RETRY_KEYS),
        *(f"timeouts.{k}" for k in TIMEOUT_KEYS),
    }
    assert {i.path for i in TERRAIN_SETTINGS} == {
        "grid.cell_m",
        "grid.height_unit_m",
        "grid.block_m",
        "grid.zstd_level",
        "requests.at_a_time",
        "requests.timeout_s",
        "providers",
    }
    assert leaves(SHIPPED["terrain"], {"providers"}) == {i.path for i in TERRAIN_SETTINGS}


def test_margin_described() -> None:
    """Scenario: A number with a bound."""
    info = next(i for i in BAKE_SETTINGS if i.path == "tiles.margin_m")
    assert (info.kind, info.unit, info.minimum, info.minimum_open) == ("number", "m", 0.0, False)
    assert info.when_left_out == 3000.0
    assert not info.in_header
    assert info.help


def with_value(data: Mapping[str, Any], path: str, value: Any) -> dict[str, Any]:
    out = copy.deepcopy(dict(data))
    node = out
    parts = path.split(".")
    for part in parts[:-1]:
        node = node.setdefault(part, {})
    node[parts[-1]] = value
    return out


def refusal(check: Callable[[Mapping[str, Any]], Any], data: Mapping[str, Any]) -> str | None:
    try:
        check(data)
    except (CitybakeError, CliError) as error:
        return str(error)
    return None


CHECKS: list[tuple[str, tuple[SettingInfo, ...], tuple[SettingRule, ...], Any]] = [
    ("bake", BAKE_SETTINGS, BAKE_RULES, BakeSettings.from_mapping),
    ("fetch", FETCH_SETTINGS, FETCH_RULES, fetch_settings_from),
    ("terrain", TERRAIN_SETTINGS, TERRAIN_RULES, terrain_settings_from),
]


def bounded() -> list[tuple[str, SettingInfo, tuple[SettingRule, ...], Any]]:
    return [
        (file, info, rules, check)
        for file, infos, rules, check in CHECKS
        for info in infos
        if info.kind in ("number", "whole", "numbers", "number_table")
        and (info.minimum is not None or info.maximum is not None)
    ]


def sample(info: SettingInfo, number: float) -> Any:
    if info.kind == "numbers":
        return [number]
    if info.kind == "number_table":
        return {"house": number}
    return int(number) if info.kind == "whole" else float(number)


@pytest.mark.parametrize(
    ("file", "info", "rules", "check"), bounded(), ids=lambda v: getattr(v, "path", "")
)
def test_bounds_agree_with_the_checks(
    file: str, info: SettingInfo, rules: tuple[SettingRule, ...], check: Any
) -> None:
    """Scenario: Grade above 0, for every bound of the three files."""
    tied = {p for rule in rules for p in rule.paths}
    base = SHIPPED[file]
    if info.minimum is not None:
        if info.kind == "whole":
            below, on = info.minimum - 1, info.minimum
        elif info.minimum_open:
            below, on = info.minimum, math.nextafter(info.minimum, math.inf)
        else:
            below, on = math.nextafter(info.minimum, -math.inf), info.minimum
        message = refusal(check, with_value(base, info.path, sample(info, below)))
        assert message is not None, f"{info.path} = {below} was accepted"
        assert info.path.split(".")[-1] in message or info.path in message
        message = refusal(check, with_value(base, info.path, sample(info, on)))
        assert message is None or info.path in tied, f"{info.path} = {on}: {message}"
    if info.maximum is not None:
        assert refusal(check, with_value(base, info.path, sample(info, info.maximum))) is None
        assert refusal(check, with_value(base, info.path, sample(info, info.maximum + 1)))


@pytest.mark.parametrize(
    ("file", "info", "check"),
    [
        (file, info, check)
        for file, infos, _, check in CHECKS
        for info in infos
        if info.kind in ("choice", "names")
    ],
    ids=lambda v: getattr(v, "path", ""),
)
def test_choices_agree_with_the_checks(file: str, info: SettingInfo, check: Any) -> None:
    base = SHIPPED[file]
    for choice in info.choices:
        value = [choice] if info.kind == "names" else choice
        assert refusal(check, with_value(base, info.path, value)) is None
    wrong = ["nosuchclass"] if info.kind == "names" else "nosuchchoice"
    assert refusal(check, with_value(base, info.path, wrong)) is not None


def test_rules_name_their_paths() -> None:
    """Scenario: Margin and reach."""
    rule = next(r for r in BAKE_RULES if "tiles.margin_m" in r.paths)
    assert set(rule.paths) == {"tiles.margin_m", "heights.reach_m"}
    assert "twice" in rule.text
    described = {
        "bake": {i.path for i in BAKE_SETTINGS},
        "fetch": {i.path for i in FETCH_SETTINGS},
        "terrain": {i.path for i in TERRAIN_SETTINGS},
    }
    for file, _, rules, _ in CHECKS:
        for r in rules:
            assert set(r.paths) <= described[file]


def flags_of(command: str, capsys: pytest.CaptureFixture[str]) -> set[str]:
    assert main([command, "--help"]) == 0
    return set(re.findall(r"(--[a-z][a-z-]*)", capsys.readouterr().out)) - RUN_FLAGS


@pytest.mark.parametrize("command", [*STEPS, "fetch-basemap"])
def test_options_are_the_commands_own(command: str, capsys: pytest.CaptureFixture[str]) -> None:
    """Every option a run can set is described, with the parser's own default."""
    import argparse

    from citybake_cli.commands import COMMANDS

    assert {o.flag for o in OPTIONS[command]} == flags_of(command, capsys)
    parser = argparse.ArgumentParser()
    next(c for c in COMMANDS if c.name == command).configure(parser)
    defaults = parser.parse_args([])
    for option in OPTIONS[command]:
        assert getattr(defaults, option.name) == option.default, option.name


def test_layers_and_workers_of_the_bake() -> None:
    """Scenario: Layers and workers of the bake."""
    layers = next(o for o in OPTIONS["bake"] if o.name == "layers")
    workers = next(o for o in OPTIONS["bake"] if o.name == "workers")
    assert layers.choices == tuple(BAKED_LAYERS)
    assert len(layers.choices) == 11
    assert layers.choices[-2:] == ("terrain_points", "infrastructure")
    assert layers.default is None
    assert (workers.kind, workers.minimum, workers.default) == ("whole", 1, 1)


def test_classes_given_in_the_file() -> None:
    """Scenario: Classes given in the file."""
    found = {v["path"]: v for v in values(SHIPPED)["bake"]}
    roads = found["bake.segments.road_classes"]
    assert roads["given"] is True
    assert len(roads["value"]) == 17
    graph = found["bake.segments.graph"]
    assert (graph["given"], graph["value"]) == (False, False)
    land_use = found["bake.tolerance_m.land_use"]
    assert land_use["given"] is True


def test_misspelt_key_refused() -> None:
    """Scenario: Misspelt key in the format table."""
    with pytest.raises(SettingsError, match=r"bake\.format\.zstd_levle") as caught:
        apply(SHIPPED, {"bake.format.zstd_levle": 9})
    assert caught.value.paths == ("bake.format.zstd_levle",)
    # the check of the format table alone passes over it
    data = tomllib.loads((REPO / "bake.toml").read_text(encoding="utf-8"))
    data["format"]["zstd_levle"] = 9
    BakeSettings.from_mapping(data)


def test_wrong_kind_refused() -> None:
    with pytest.raises(SettingsError, match="whole number"):
        apply(SHIPPED, {"bake.tiles.chunk": 4.5})
    with pytest.raises(SettingsError, match="may not be left out"):
        apply(SHIPPED, {}, ["bake.tolerance_m.buildings"])
    out = apply(
        SHIPPED, {"bake.buildings.class_height_m.tower": 60.0}, ["bake.segments.road_classes"]
    )
    assert out["bake"]["buildings"]["class_height_m"]["tower"] == 60.0
    assert "road_classes" not in out["bake"]["segments"]
    assert "road_classes" in SHIPPED["bake"]["segments"]
