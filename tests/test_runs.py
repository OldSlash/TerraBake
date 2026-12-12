"""Runs of the five steps as child processes, their records, the queue and the stop
(`bake-runs`)."""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
import time
from collections.abc import Iterator
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from citybake_cli.errors import CliError
from citybake_cli.main import main
from citybake_cli.runs import (
    DONE,
    FAILED,
    INTERRUPTED,
    RUNNING,
    SKIPPED,
    STOPPED,
    WAITING,
    AreaRef,
    Runner,
    RunRequest,
)
from citybake_cli.setting_paths import SettingsError, ShippedFiles
from overture_fixture import write_release
from tile_bake_fixture import RELEASE, Place, rich_rows

REPO = Path(__file__).resolve().parents[1]
FOLDERS = [Path("areas"), Path("data/areas-extra")]


def compare_tool() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "compare_bakes", REPO / "tools" / "compare_bakes.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make_root(root: Path) -> Path:
    """A repository-like folder: the shipped settings files and two area folders."""
    root.mkdir(parents=True, exist_ok=True)
    for name in ("bake.toml", "fetch.toml", "terrain.toml"):
        shutil.copy(REPO / name, root / name)
    (root / "areas").mkdir(exist_ok=True)
    (root / "areas" / "one.toml").write_text(
        'name = "One"\nanchor = [139.753, 35.685]\nsize_m = [2000, 2000]\n', encoding="utf-8"
    )
    extra = root / "data" / "areas-extra"
    extra.mkdir(parents=True, exist_ok=True)
    (extra / "two.toml").write_text(
        'name = "Two"\nanchor = [139.753, 35.685]\nsize_m = [1000, 1000]\n', encoding="utf-8"
    )
    return root


@pytest.fixture(scope="module")
def release(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    base = tmp_path_factory.mktemp("release")
    source = write_release(base / "bucket", RELEASE, rich_rows(Place()))
    catalog = base / "catalog.json"
    catalog.write_text(json.dumps({"latest": RELEASE}), encoding="utf-8")
    return {"source": source, "catalog": catalog}


def fetch_options(release: dict[str, Path]) -> dict[str, dict[str, Any]]:
    return {"fetch": {"source": str(release["source"]), "catalog": str(release["catalog"])}}


@pytest.fixture
def runner(tmp_path: Path) -> Iterator[Runner]:
    root = make_root(tmp_path / "root")
    r = Runner(root, Path("data"), FOLDERS, ShippedFiles.at(root), log=lambda _: None)
    yield r
    r.close()


def wait_for(
    runner: Runner, name: str, states: tuple[str, ...], seconds: float = 120
) -> dict[str, Any]:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        data = runner.run_data(name)
        if data["state"] in states:
            return data
        time.sleep(0.05)
    raise AssertionError(f"run {name} did not reach {states}: {runner.run_data(name)['state']}")


BOTH = [AreaRef("areas", "one"), AreaRef("data/areas-extra", "two")]


def test_run_equals_the_typed_commands(
    runner: Runner, release: dict[str, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenarios: Two folders in one run; Same bytes as typed by hand; Record of a run."""
    request = RunRequest(
        BOTH, ["join", "fetch", "bake"], options={**fetch_options(release), "bake": {"ids": True}}
    )
    name = runner.submit(request)
    data = wait_for(runner, name, (DONE, FAILED, STOPPED))
    assert data["state"] == DONE, data
    order = [(s["step"], s["area"]) for s in data["steps"]]
    assert order == [
        ("fetch", "one"),
        ("fetch", "two"),
        ("bake", "one"),
        ("bake", "two"),
        ("join", "one"),
        ("join", "two"),
    ]
    assert all(s["exit_code"] == 0 and s["state"] == DONE for s in data["steps"])
    root = runner.root
    record = root / "data" / "runs" / name
    for file in ("run.json", "bake.toml", "fetch.toml", "terrain.toml", "commands.txt", "log.txt"):
        assert (record / file).is_file(), file
    assert (record / "areas" / "data" / "areas-extra" / "two.toml").is_file()
    bake_two = data["steps"][3]
    assert "data/baked/two/set.json" in bake_two["outputs"]
    assert not any(o.endswith("index.json") for s in data["steps"] for o in s["outputs"])
    assert any(r.endswith("two/report.json") for r in bake_two["reports"])
    for report in bake_two["reports"]:
        assert (root / report).is_file()
    assert "data/baked/one.city.parquet" in data["steps"][4]["outputs"]
    commands = (record / "commands.txt").read_text(encoding="utf-8").splitlines()
    assert commands[3] == (
        "citybake bake two --areas-dir data/areas-extra "
        f"--settings data/runs/{name}/bake.toml --ids"
    )
    log = (record / "log.txt").read_text(encoding="utf-8")
    assert f"$ {commands[0]}" in log and "[exit 0 after" in log
    # the same commands typed by hand in a copy of the folder
    other = make_root(tmp_path / "typed")
    shutil.copytree(
        record, other / "data" / "runs" / name, ignore=shutil.ignore_patterns("reports")
    )
    monkeypatch.chdir(other)
    for step in data["steps"]:
        assert main(step["argv"]) == 0, step["command"]
    assert compare_tool().compare(root / "data" / "baked", other / "data" / "baked") == []


def test_grid_run_outputs_are_strip_folders(runner: Runner, release: dict[str, Path]) -> None:
    """Scenario: Record of a run. A grid bake lists the strip folders it wrote, with no
    extension, and no `set.json` or index."""
    request = RunRequest(
        [AreaRef("areas", "one")],
        ["fetch", "bake"],
        changes={"bake.tiles.mode": "grid"},
        options=fetch_options(release),
    )
    name = runner.submit(request)
    data = wait_for(runner, name, (DONE, FAILED, STOPPED))
    assert data["state"] == DONE, data
    bake = data["steps"][1]
    assert bake["outputs"] == ["data/baked/grid/139"]
    assert any(r.endswith("grid/one.report.json") for r in bake["reports"])
    assert (runner.root / "data" / "baked" / "grid" / "139").is_dir()
    assert (runner.root / "data" / "baked" / "grid" / "set.json").is_file()


def test_fetch_does_not_cover_the_area(runner: Runner, release: dict[str, Path]) -> None:
    """Scenario: Fetch does not cover the area."""
    first = runner.submit(
        RunRequest([AreaRef("areas", "one")], ["fetch"], options=fetch_options(release))
    )
    assert wait_for(runner, first, (DONE, FAILED))["state"] == DONE
    name = runner.submit(
        RunRequest(
            [AreaRef("areas", "one")], ["bake", "join"], changes={"bake.tiles.margin_m": 6000.0}
        )
    )
    data = wait_for(runner, name, (DONE, FAILED, STOPPED))
    assert data["state"] == FAILED
    bake, join = data["steps"]
    assert (bake["state"], bake["exit_code"]) == (FAILED, 1)
    assert any("citybake fetch one --force" in line for line in bake["tail"])
    assert join["state"] == SKIPPED and join["started"] is None


@pytest.mark.parametrize(
    ("request_", "message"),
    [
        (RunRequest([AreaRef("areas", "none")], ["bake"]), "no area file"),
        (RunRequest([AreaRef("nowhere", "one")], ["bake"]), "no area folder"),
        (RunRequest([AreaRef("areas", "poly")], ["bake"]), "anchor"),
        (RunRequest(BOTH, ["bake"], changes={"bake.tiles.chunk": 0}), "tiles.chunk"),
        (RunRequest(BOTH, ["bake", "cook"]), "no step cook"),
        (RunRequest(BOTH, ["bake"], baked_dir="baked"), "must lie under data/"),
        (RunRequest(BOTH, ["bake"], baked_dir="data/../out"), "must lie under data/"),
        (RunRequest(BOTH, ["bake"], options={"bake": {"workers": 0}}), "workers"),
        (RunRequest([], ["bake"]), "at least one area"),
    ],
)
def test_checked_before_anything_runs(runner: Runner, request_: RunRequest, message: str) -> None:
    """Scenario: Polygon without an anchor in point mode, and the other refusals."""
    (runner.root / "areas" / "poly.toml").write_text(
        'name = "Poly"\npolygon = [[139.75, 35.68], [139.76, 35.68], [139.755, 35.69]]\n',
        encoding="utf-8",
    )
    with pytest.raises(CliError, match=message):
        runner.submit(request_)
    assert not (runner.root / "data" / "runs").exists()


def test_refused_setting_names_its_path(runner: Runner) -> None:
    with pytest.raises(SettingsError) as caught:
        runner.submit(RunRequest(BOTH, ["bake"], changes={"bake.tiles.chunk": 0}))
    assert caught.value.paths == ("bake.tiles.chunk",)


# ------------------------------------------------------------- the queue and the stop

SLEEP = "import sys, time; time.sleep(float(sys.argv[1]) if sys.argv[1:] else 0)"
# a step that starts a grandchild, writes its process id and waits
TREE = (
    "import pathlib, subprocess, sys, time; "
    "child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)']); "
    "pathlib.Path('grandchild.pid').write_text(str(child.pid)); time.sleep(120)"
)


def fake_runner(root: Path, script: str) -> Runner:
    """A runner whose steps are a Python script instead of the command line; the step's
    arguments (`bake one ...`) follow the script."""
    return Runner(
        root,
        Path("data"),
        FOLDERS,
        ShippedFiles.at(root),
        program=[sys.executable, "-c", script],
        log=lambda _: None,
    )


def alive(pid: int) -> bool:
    if sys.platform == "win32":
        out = subprocess.run(
            ["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True
        ).stdout
        return str(pid) in out
    try:
        import os

        os.kill(pid, 0)
    except OSError:
        return False
    return True


def test_two_runs_asked_for(tmp_path: Path) -> None:
    """Scenario: Two runs asked for."""
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, "import time; time.sleep(1.0)")
    try:
        first = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))
        second = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))
        wait_for(runner, first, (RUNNING,))
        assert runner.run_data(second)["state"] == WAITING
        a = wait_for(runner, first, (DONE,))
        b = wait_for(runner, second, (DONE,))
        assert a["ended"] <= b["started"]
        assert [r["name"] for r in runner.list_runs()] == [second, first]
    finally:
        runner.close()


def test_server_killed_during_a_bake(tmp_path: Path) -> None:
    """Scenario: Server killed during a bake."""
    root = make_root(tmp_path / "root")
    folder = root / "data" / "runs" / "20261127-153012-1"
    folder.mkdir(parents=True)
    (folder / "run.json").write_text(
        json.dumps(
            {
                "name": "20261127-153012-1",
                "state": RUNNING,
                "steps": [{"step": "bake", "state": RUNNING}, {"step": "join", "state": WAITING}],
            }
        ),
        encoding="utf-8",
    )
    runner = fake_runner(root, SLEEP)
    try:
        data = runner.run_data("20261127-153012-1")
        assert data["state"] == INTERRUPTED
        assert [s["state"] for s in data["steps"]] == [INTERRUPTED, SKIPPED]
        assert not runner.queue
    finally:
        runner.close()


def test_stop_ends_the_process_tree(tmp_path: Path) -> None:
    """Scenario: Bake with workers stopped (a step with a grandchild)."""
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, TREE)
    try:
        name = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake", "join"]))
        pid_file = root / "grandchild.pid"
        end = time.monotonic() + 30
        while not pid_file.is_file() or not pid_file.read_text():
            assert time.monotonic() < end, "the step did not start its grandchild"
            time.sleep(0.05)
        grandchild = int(pid_file.read_text())
        assert alive(grandchild)
        started = time.monotonic()
        assert runner.stop(name) == STOPPED
        while alive(grandchild) and time.monotonic() - started < 10:
            time.sleep(0.1)
        assert not alive(grandchild)
        data = runner.run_data(name)
        assert data["state"] == STOPPED
        assert [s["state"] for s in data["steps"]] == [STOPPED, SKIPPED]
        assert data["steps"][1]["started"] is None
    finally:
        runner.close()


def test_stopped_waiting_run_never_starts(tmp_path: Path) -> None:
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, "import time; time.sleep(60)")
    try:
        first = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))
        second = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))
        wait_for(runner, first, (RUNNING,))
        assert runner.stop(second) == STOPPED
        assert runner.stop(first) == STOPPED
        time.sleep(0.3)
        data = runner.run_data(second)
        assert data["state"] == STOPPED
        assert data["started"] is None
        assert [s["state"] for s in data["steps"]] == [SKIPPED]
    finally:
        runner.close()


def test_close_stops_the_running_run(tmp_path: Path) -> None:
    """Scenario: Server ended with Ctrl+C during a bake (the server calls `close`)."""
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, "import time; time.sleep(60)")
    name = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))
    wait_for(runner, name, (RUNNING,))
    runner.close()
    assert runner.run_data(name)["state"] == STOPPED
    with pytest.raises(CliError, match="ending"):
        runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))


def test_log_from_an_offset(tmp_path: Path) -> None:
    root = make_root(tmp_path / "root")
    runner = fake_runner(root, "print('Kamikōchi first'); print('second')")
    try:
        name = runner.submit(RunRequest([AreaRef("areas", "one")], ["bake"]))
        wait_for(runner, name, (DONE,))
        text, offset, size = runner.log_from(name, 0)
        assert offset == size
        assert "Kamikōchi first" in text.decode("utf-8")
        cut = text.index("ō".encode()) + 1  # inside the two bytes of ō
        part, after, _ = runner.log_from(name, 0)
        assert after == size
        head, next_offset, _ = runner.log_from(name, cut)
        assert next_offset == size and head
        assert runner.log_from(name, size)[0] == b""
        del part
    finally:
        runner.close()
