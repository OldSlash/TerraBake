"""What the bake panel sends, as the server takes it (`bake-panel`): the run's settings files
written from the form's changes, presets saved from the form, and areas saved and copied."""

from __future__ import annotations

import shutil
import tomllib
from pathlib import Path

from citybake_cli.runs import DONE, AreaRef, RunRequest
from test_runs import fake_runner, make_root, wait_for
from test_serve import REPO, serving


def run_bake_toml(tmp_path: Path, request: RunRequest) -> dict:
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, "pass")
    try:
        name = runner.submit(request)
        assert wait_for(runner, name, (DONE,))["state"] == DONE
        return tomllib.loads(
            (root / "data" / "runs" / name / "bake.toml").read_text(encoding="utf-8")
        )
    finally:
        runner.close()


def test_class_heights(tmp_path: Path) -> None:
    """Scenario: Class heights (the form sends the row as JSON's 60)."""
    request = RunRequest(
        [AreaRef("areas", "one")],
        ["bake"],
        changes={"bake.buildings.class_height_m.tower": 60},
    )
    bake = run_bake_toml(tmp_path, request)
    shipped = tomllib.loads((REPO / "bake.toml").read_text(encoding="utf-8"))
    heights = bake["buildings"]["class_height_m"]
    assert heights["tower"] == 60.0 and isinstance(heights["tower"], float)
    assert heights == {**shipped["buildings"]["class_height_m"], "tower": 60.0}
    text = (tmp_path / "root" / "data" / "runs").glob("*/bake.toml")
    assert "tower = 60.0" in next(text).read_text(encoding="utf-8")


def test_every_road_class(tmp_path: Path) -> None:
    """Scenario: Every road class."""
    bake = run_bake_toml(
        tmp_path,
        RunRequest([AreaRef("areas", "one")], ["bake"], unset=["bake.segments.road_classes"]),
    )
    assert "road_classes" not in bake["segments"]
    assert "rail_classes" in bake["segments"]


def test_margin_sent_as_a_whole_number(tmp_path: Path) -> None:
    bake = run_bake_toml(
        tmp_path,
        RunRequest([AreaRef("areas", "one")], ["bake"], changes={"bake.tiles.margin_m": 6000}),
    )
    assert bake["tiles"]["margin_m"] == 6000.0 and isinstance(bake["tiles"]["margin_m"], float)
    assert bake["tiles"]["chunk"] == 8 and isinstance(bake["tiles"]["chunk"], int)


def test_preset_saved_from_the_form(tmp_path: Path) -> None:
    """Scenario: Preset applied and changed (the preset the form saves)."""
    root = make_root(tmp_path / "root")
    for client in serving(root):
        status, _ = client.json(
            "PUT", "/api/presets/grid", {"changes": {"bake.tiles.mode": "grid"}}
        )
        assert status == 200
        body = {"changes": {"bake.tiles.mode": "grid", "bake.tiles.chunk": 4}, "unset": []}
        status, saved = client.json("PUT", "/api/presets/grid-small", body)
        assert status == 200, saved
        assert saved["changes"] == {"bake.tiles.mode": "grid", "bake.tiles.chunk": 4}
    written = tomllib.loads((root / "data" / "presets" / "grid-small.toml").read_text("utf-8"))
    assert written == {"bake": {"tiles": {"mode": "grid", "chunk": 4}}}


def test_test_area_copied(tmp_path: Path) -> None:
    """Scenario: Test area copied (the panel sends Tokyo's outline under the new key)."""
    root = make_root(tmp_path / "root")
    shutil.copy(REPO / "areas" / "tokyo.toml", root / "areas" / "tokyo.toml")
    before = (root / "areas" / "tokyo.toml").read_bytes()
    for client in serving(root):
        status, tokyo = client.json("GET", "/api/areas/0/tokyo")
        assert status == 200 and tokyo["writable"] is False
        copied = {**tokyo["file"], "name": "Tokyo wide"}
        status, written = client.json("PUT", "/api/areas/1/tokyo-wide", copied)
        assert status == 200, written
        status, refused = client.json("PUT", "/api/areas/0/tokyo-wide", copied)
        assert status == 403
        status, refused = client.json("PUT", "/api/areas/1/Tokyo%20Wide", copied)
        assert status == 400 and "lower-case" in refused["error"]
    data = tomllib.loads((root / "data" / "areas-extra" / "tokyo-wide.toml").read_text("utf-8"))
    original = tomllib.loads(before.decode("utf-8"))
    assert data == {**original, "name": "Tokyo wide"}
    assert (root / "areas" / "tokyo.toml").read_bytes() == before


def test_recommendation_taken_is_written_as_a_float(tmp_path: Path) -> None:
    """Scenario: Recommendation taken (the form sends 1; the run's terrain.toml holds 1.0)."""
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, "pass")
    try:
        name = runner.submit(
            RunRequest(
                [AreaRef("areas", "one")], ["bake-terrain"], changes={"terrain.grid.cell_m": 1}
            )
        )
        assert wait_for(runner, name, (DONE,))["state"] == DONE
        text = (root / "data" / "runs" / name / "terrain.toml").read_text(encoding="utf-8")
    finally:
        runner.close()
    assert "cell_m = 1.0" in text
    assert tomllib.loads(text)["grid"]["cell_m"] == 1.0


def test_hand_zoom_in_the_providers_reaches_the_run(tmp_path: Path) -> None:
    """Scenario: Hand zoom coarser than the rule (the providers' text with zoom = 15)."""
    root = make_root(tmp_path / "root")
    providers = tomllib.loads((REPO / "terrain.toml").read_text(encoding="utf-8"))["providers"]
    providers[1]["zoom"] = 15
    runner = fake_runner(root, "pass")
    try:
        name = runner.submit(
            RunRequest(
                [AreaRef("areas", "one")],
                ["fetch-terrain"],
                changes={"terrain.providers": providers},
            )
        )
        assert wait_for(runner, name, (DONE,))["state"] == DONE
        written = tomllib.loads(
            (root / "data" / "runs" / name / "terrain.toml").read_text(encoding="utf-8")
        )
    finally:
        runner.close()
    mapterhorn = written["providers"][1]
    assert (mapterhorn["zoom"], mapterhorn["max_zoom"], mapterhorn["min_zoom"]) == (15, 16, 12)
