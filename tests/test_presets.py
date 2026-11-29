"""Presets: changes on top of the shipped settings files (`bake-presets`)."""

from __future__ import annotations

import subprocess
import tomllib
from pathlib import Path
from typing import Any

import pytest

from citybake.settings import BakeSettings
from citybake_cli.errors import CliError
from citybake_cli.presets import (
    Preset,
    list_presets,
    load_preset,
    preset_from_mapping,
    remove_preset,
    run_mappings,
    run_options,
    save_preset,
)
from citybake_cli.setting_paths import SettingsError, ShippedFiles
from citybake_cli.tomlwrite import same

REPO = Path(__file__).resolve().parents[1]
SHIPPED = ShippedFiles.at(REPO).read()


def without(data: dict[str, Any], *paths: str) -> dict[str, Any]:
    out: dict[str, Any] = {k: dict(v) if isinstance(v, dict) else v for k, v in data.items()}  # pyright: ignore[reportUnknownArgumentType]
    for path in paths:
        table, key = path.split(".")
        out[table] = {k: v for k, v in out[table].items() if k != key}
    return out


def test_grid_mode_with_the_road_graph() -> None:
    """Scenario: Grid mode with the road graph."""
    preset = preset_from_mapping(
        "grid-graph", {"bake": {"tiles": {"mode": "grid"}, "segments": {"graph": True}}}
    )
    bake = run_mappings(SHIPPED, preset, {}, ())["bake"]
    assert bake["tiles"]["mode"] == "grid"
    assert bake["segments"]["graph"] is True
    shipped = SHIPPED["bake"]
    assert same(without(bake, "tiles.mode", "segments.graph"), without(shipped, "tiles.mode"))


def test_every_class_by_leaving_the_key_out() -> None:
    """Scenario: Every class by leaving the key out."""
    preset = preset_from_mapping("all-roads", {"unset": ["bake.segments.road_classes"]})
    bake = run_mappings(SHIPPED, preset, {}, ())["bake"]
    assert "road_classes" not in bake["segments"]
    header = BakeSettings.from_mapping(bake).header_dict()
    assert header["segments"]["road_classes"] == "all"
    assert isinstance(header["segments"]["rail_classes"], list)


def test_margin_below_twice_the_reach(tmp_path: Path) -> None:
    """Scenario: Margin below twice the reach."""
    preset = Preset("narrow", {"bake.tiles.margin_m": 2000.0})
    with pytest.raises(SettingsError) as caught:
        save_preset(tmp_path, preset, SHIPPED)
    assert "tiles.margin_m" in str(caught.value) and "heights.reach_m" in str(caught.value)
    assert set(caught.value.paths) == {"bake.tiles.margin_m", "bake.heights.reach_m"}
    assert not (tmp_path / "presets").exists()


def test_no_preset_and_no_change() -> None:
    """Scenario: No preset and no change."""
    mappings = run_mappings(SHIPPED, None, {}, ())
    for file in ("bake", "fetch", "terrain"):
        assert same(mappings[file], SHIPPED[file])
    header = BakeSettings.from_mapping(mappings["bake"]).header_dict()
    assert header == BakeSettings.from_mapping(SHIPPED["bake"]).header_dict()


def test_a_run_changes_what_its_preset_set() -> None:
    """Scenario: A run changes what its preset set."""
    preset = preset_from_mapping("chunks", {"bake": {"tiles": {"chunk": 12}}})
    bake = run_mappings(SHIPPED, preset, {"bake.tiles.chunk": 4}, ())["bake"]
    assert BakeSettings.from_mapping(bake).tiles.chunk == 4


def test_preset_saved_read_listed_and_removed(tmp_path: Path) -> None:
    """Scenario: A preset saved (in a temporary data folder)."""
    preset = Preset(
        "tall",
        {"bake.buildings.class_height_m.tower": 60.0, "bake.tiles.mode": "grid"},
        ("bake.segments.rail_classes",),
        {"bake": {"workers": 8}},
    )
    path = save_preset(tmp_path, preset, SHIPPED)
    assert path == tmp_path / "presets" / "tall.toml"
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    assert data["bake"]["buildings"]["class_height_m"] == {"tower": 60.0}
    assert data["unset"] == ["bake.segments.rail_classes"]
    assert data["options"] == {"bake": {"workers": 8}}
    back = load_preset(tmp_path, "tall")
    assert dict(back.changes) == dict(preset.changes)
    assert back.unset == preset.unset
    assert run_options(back, {})["bake"]["workers"] == 8
    assert list_presets(tmp_path) == ["tall"]
    remove_preset(tmp_path, "tall")
    assert list_presets(tmp_path) == []


def test_presets_folder_is_ignored_by_git() -> None:
    done = subprocess.run(
        ["git", "check-ignore", "-q", "data/presets/any.toml"], cwd=REPO, check=False
    )
    assert done.returncode == 0


@pytest.mark.parametrize(
    ("name", "data", "message"),
    [
        ("both", {"bake": {"tiles": {"chunk": 4}}, "unset": ["bake.tiles.chunk"]}, "both set"),
        ("typo", {"bake": {"tiles": {"chunks": 4}}}, "no setting bake.tiles.chunks"),
        ("kind", {"bake": {"tiles": {"chunk": "four"}}}, "whole number"),
        ("table", {"layers": ["buildings"]}, "unknown key layers"),
        ("option", {"options": {"bake": {"threads": 2}}}, "unknown option threads"),
        ("Upper", {}, "lower-case"),
    ],
)
def test_preset_refused(name: str, data: dict[str, Any], message: str) -> None:
    with pytest.raises(CliError, match=message):
        preset = preset_from_mapping(name, data)
        run_mappings(SHIPPED, preset, {}, ())
