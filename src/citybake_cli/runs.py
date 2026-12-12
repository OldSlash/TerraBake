"""Runs: the five steps of the bake for chosen areas and settings, each step the `citybake`
command a person would type, run as a child process, one run at a time.

A run names its areas (each by its area folder and key), the steps it takes (always in the
order fetch, fetch-terrain, bake, bake-terrain, join), a preset or none, changes on top of
it, command options and an output folder under the data folder. Before its first step it is
checked as a whole; then it gets a record, `data/runs/<run>/`: `run.json`, the settings
files and area files it used, `commands.txt`, `log.txt` and the reports each step wrote. A
run that waits or runs can be stopped; the stop ends the step's process and every process it
started.
"""

from __future__ import annotations

import copy
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from collections import deque
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from citybake_cli import __version__
from citybake_cli.areas import Area, area_from_mapping, area_tiles, load_area, ring_in_degrees
from citybake_cli.errors import CliError
from citybake_cli.options import BASEMAP_STEP, STEPS, option_arguments
from citybake_cli.presets import NAME, check_name, load_preset, run_mappings, run_options
from citybake_cli.setting_paths import Checked, SettingsError, ShippedFiles, check_settings
from citybake_cli.tomlwrite import write_toml

RUN_NAME = re.compile(r"^\d{8}-\d{6}-\d+$")
TERRAIN_STEPS = ("fetch-terrain", "bake-terrain")
WAITING, RUNNING, DONE, FAILED, STOPPED, INTERRUPTED = (
    "waiting",
    "running",
    "done",
    "failed",
    "stopped",
    "interrupted",
)
SKIPPED = "skipped"
TAIL_LINES = 20


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def posix(path: Path) -> str:
    return path.as_posix()


@dataclass(frozen=True)
class AreaRef:
    """An area by its folder (as the server lists it) and key, or given inline (checks
    only)."""

    folder: str
    key: str
    inline: Mapping[str, Any] | None = None


@dataclass
class RunRequest:
    areas: list[AreaRef]
    steps: list[str]
    preset: str | None = None
    changes: dict[str, Any] = field(default_factory=dict)
    unset: list[str] = field(default_factory=list)
    options: dict[str, dict[str, Any]] = field(default_factory=dict)
    baked_dir: str = ""

    def as_dict(self) -> dict[str, Any]:
        return {
            "areas": [
                {"folder": a.folder, "key": a.key}
                | ({"inline": dict(a.inline)} if a.inline is not None else {})
                for a in self.areas
            ],
            "steps": list(self.steps),
            "preset": self.preset,
            "changes": copy.deepcopy(self.changes),
            "unset": list(self.unset),
            "options": copy.deepcopy(self.options),
            "baked_dir": self.baked_dir,
        }


def request_from_json(data: Any, *, inline_areas: bool = False) -> RunRequest:
    """A run request from its JSON form, its shape checked. Inline areas are taken only
    by the check of a run."""
    if not isinstance(data, Mapping):
        raise CliError("a run must be an object")
    allowed = {"areas", "steps", "preset", "changes", "unset", "options", "baked_dir"}
    unknown = sorted(set(data) - allowed)  # pyright: ignore[reportUnknownArgumentType]
    if unknown:
        raise CliError(f"a run has no field {', '.join(unknown)}")
    raw_areas = data.get("areas", [])
    if not isinstance(raw_areas, list):
        raise CliError("areas must be a list")
    areas: list[AreaRef] = []
    for item in raw_areas:  # pyright: ignore[reportUnknownVariableType]
        if not isinstance(item, Mapping):
            raise CliError("each area must be an object with folder and key")
        inline = item.get("inline")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        if inline is not None and (not inline_areas or not isinstance(inline, Mapping)):
            raise CliError("an area given inline is taken only by the check of a run")
        folder = item.get("folder", "")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        key = item.get("key", "")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        if not isinstance(folder, str) or not isinstance(key, str):
            raise CliError("an area's folder and key must be text")
        areas.append(AreaRef(folder, key, inline))  # pyright: ignore[reportUnknownArgumentType]
    steps = data.get("steps", [])
    if not isinstance(steps, list) or not all(isinstance(s, str) for s in steps):  # pyright: ignore[reportUnknownVariableType]
        raise CliError("steps must be a list of step names")
    preset = data.get("preset")
    if preset is not None and not isinstance(preset, str):
        raise CliError("preset must be a name or null")
    changes = data.get("changes", {})
    if not isinstance(changes, Mapping):
        raise CliError("changes must be an object of paths and values")
    unset = data.get("unset", [])
    if not isinstance(unset, list) or not all(isinstance(p, str) for p in unset):  # pyright: ignore[reportUnknownVariableType]
        raise CliError("unset must be a list of paths")
    options = data.get("options", {})
    if not isinstance(options, Mapping):
        raise CliError("options must be an object of commands")
    baked = data.get("baked_dir", "")
    if not isinstance(baked, str):
        raise CliError("baked_dir must be text")
    return RunRequest(
        areas,
        list(steps),  # pyright: ignore[reportUnknownArgumentType]
        preset or None,
        dict(changes),  # pyright: ignore[reportUnknownArgumentType]
        list(unset),  # pyright: ignore[reportUnknownArgumentType]
        {k: dict(v) for k, v in options.items()},  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
        baked,
    )


@dataclass(frozen=True)
class Step:
    step: str
    key: str
    folder: str
    argv: tuple[str, ...]  # the arguments after the program

    def command(self) -> str:
        return " ".join(["citybake", *(_quoted(a) for a in self.argv)])


def _quoted(arg: str) -> str:
    return f'"{arg}"' if (not arg or any(c in arg for c in ' \t"&|<>^;')) else arg


@dataclass
class Prepared:
    request: RunRequest
    mappings: dict[str, dict[str, Any]]
    checked: Checked
    options: dict[str, dict[str, Any]]
    areas: list[tuple[AreaRef, Area]]
    baked_dir: Path  # relative to the root


@dataclass
class Record:
    """A run in memory; `run.json` is written from it after every change."""

    name: str
    folder: Path
    data: dict[str, Any]
    steps: list[Step]


def kill_tree(process: subprocess.Popen[bytes]) -> None:
    """End a process and every process it started."""
    if process.poll() is not None:
        return
    if sys.platform == "win32":
        subprocess.run(
            ["taskkill", "/PID", str(process.pid), "/T", "/F"],
            capture_output=True,
            check=False,
        )
    else:
        try:
            os.killpg(os.getpgid(process.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:  # pragma: no cover - the system did not end it
        process.kill()
        process.wait()


def _write_json(path: Path, data: Mapping[str, Any]) -> None:
    partial = path.with_name(f".{path.name}.partial")
    partial.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(partial, path)


class Runner:
    """The runs of one server: checks, records, the queue and the child processes.

    `root` is the folder the commands run in (the repository root), `data_dir` and the
    area folders are relative to it. `python` and `program` are how a step is started:
    `<python> -m citybake_cli` by default; tests replace `program`."""

    def __init__(
        self,
        root: Path,
        data_dir: Path,
        area_folders: Sequence[Path],
        shipped: ShippedFiles,
        *,
        program: Sequence[str] | None = None,
        log: Callable[[str], None] = print,
    ) -> None:
        self.root = root
        self.data_dir = data_dir
        self.area_folders = [Path(p) for p in area_folders]
        self.shipped = shipped
        self.program = (
            list(program) if program is not None else [sys.executable, "-m", "citybake_cli"]
        )
        self.log = log
        self.lock = threading.Condition()
        self.queue: deque[str] = deque()
        self.records: dict[str, Record] = {}
        self.current: str | None = None
        self.process: subprocess.Popen[bytes] | None = None
        self.stopping: set[str] = set()
        self.closed = False
        self.mark_interrupted()
        self.thread = threading.Thread(target=self._work, name="runs", daemon=True)
        self.thread.start()

    # ------------------------------------------------------------------ folders

    def runs_folder(self) -> Path:
        return self.data_dir / "runs"

    def folder_named(self, folder: str) -> Path:
        """An area folder of the server by the path it is listed under."""
        for known in self.area_folders:
            if posix(known) == folder:
                return known
        listed = ", ".join(posix(p) for p in self.area_folders)
        raise CliError(f"no area folder {folder!r}; folders: {listed}")

    def under_data(self, path: Path) -> bool:
        try:
            (self.root / path).resolve().relative_to((self.root / self.data_dir).resolve())
        except ValueError:
            return False
        return True

    # ------------------------------------------------------------------ checks

    def basemap_path(self) -> Path:
        return self.shipped.basemap or (self.root / "basemap.toml")

    def basemap_settings(self) -> Any:
        """The shipped base map settings, checked (a refusal names the key)."""
        from citybake_cli.basemap import load_basemap_settings

        return load_basemap_settings(self.basemap_path())

    def area_of(self, ref: AreaRef, mode: str) -> Area:
        if ref.inline is not None:
            key = check_name(ref.key or "new-area", "area")
            area = area_from_mapping(key, dict(ref.inline), "the area given")
            area.check_mode(mode)
            return area
        folder = self.folder_named(ref.folder)
        check_name(ref.key, "area")
        return load_area(self.root / folder, ref.key, mode=mode)

    def prepare(self, request: RunRequest, *, for_check: bool = False) -> Prepared:
        """Check a run as a whole before its first step: steps, areas, settings, options and
        the output folder; refuse it, naming the cause, before anything is written."""
        unknown = [s for s in request.steps if s not in STEPS and s != BASEMAP_STEP]
        if unknown:
            raise CliError(
                f"no step {', '.join(unknown)}; steps: {', '.join(STEPS)}, or {BASEMAP_STEP} alone"
            )
        if not request.steps and not for_check:
            raise CliError("a run needs at least one step")
        basemap = BASEMAP_STEP in request.steps
        if basemap:
            if request.steps != [BASEMAP_STEP]:
                raise CliError(f"{BASEMAP_STEP} is a run of its own, without other steps")
            if request.areas:
                raise CliError(f"a run of {BASEMAP_STEP} takes no area")
            self.basemap_settings()
        elif not request.areas:
            raise CliError("a run needs at least one area")
        preset = load_preset(self.root / self.data_dir, request.preset) if request.preset else None
        mappings = run_mappings(self.shipped.read(), preset, request.changes, request.unset)
        checked = check_settings(
            mappings, terrain_steps=any(s in TERRAIN_STEPS for s in request.steps)
        )
        options = run_options(preset, request.options)
        baked = Path(request.baked_dir) if request.baked_dir else self.data_dir / "baked"
        if baked.is_absolute() or not self.under_data(baked):
            raise CliError(
                f"the output folder {request.baked_dir} must lie under {posix(self.data_dir)}/"
            )
        areas = [(ref, self.area_of(ref, checked.bake.tiles.mode)) for ref in request.areas]
        keys = [area.key for _, area in areas]
        if len(set(keys)) != len(keys):
            raise CliError("a run names an area twice")
        return Prepared(request, mappings, checked, options, areas, baked)

    # ------------------------------------------------------------------ commands

    def steps_of(self, prepared: Prepared, folder: Path) -> list[Step]:
        """Every command of a run, step by step and area by area."""
        files = {name: posix(folder / f"{name}.toml") for name in ("bake", "fetch", "terrain")}
        if prepared.request.steps == [BASEMAP_STEP]:
            dirs = [] if posix(self.data_dir) == "data" else ["--data-dir", posix(self.data_dir)]
            options = option_arguments(BASEMAP_STEP, prepared.options.get(BASEMAP_STEP, {}))
            argv = (
                BASEMAP_STEP,
                "--settings",
                posix(folder / "basemap.toml"),
                "--fetch-settings",
                files["fetch"],
                *dirs,
                *options,
            )
            return [Step(BASEMAP_STEP, "", "", argv)]
        baked = (
            []
            if prepared.baked_dir == self.data_dir / "baked"
            else ["--baked-dir", posix(prepared.baked_dir)]
        )
        out: list[Step] = []
        for step in STEPS:
            if step not in prepared.request.steps:
                continue
            for ref, area in prepared.areas:
                dirs: list[str] = []
                if ref.folder != "areas":
                    dirs += ["--areas-dir", ref.folder]
                if posix(self.data_dir) != "data":
                    dirs += ["--data-dir", posix(self.data_dir)]
                options = option_arguments(step, prepared.options.get(step, {}))
                if step == "fetch":
                    args = ["--settings", files["fetch"], "--bake-settings", files["bake"]]
                elif step == "fetch-terrain":
                    args = [
                        "--settings",
                        files["terrain"],
                        "--fetch-settings",
                        files["fetch"],
                        "--bake-settings",
                        files["bake"],
                    ]
                elif step == "bake":
                    args = ["--settings", files["bake"], *baked]
                elif step == "bake-terrain":
                    args = [
                        "--settings",
                        files["terrain"],
                        "--bake-settings",
                        files["bake"],
                        *baked,
                    ]
                else:
                    args = [
                        "--settings",
                        files["bake"],
                        "--terrain-settings",
                        files["terrain"],
                        *baked,
                    ]
                out.append(
                    Step(step, area.key, ref.folder, (step, area.key, *dirs, *args, *options))
                )
        return out

    # ------------------------------------------------------------------ records

    def _new_name(self) -> str:
        stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
        n = 1
        while (
            self.root / self.runs_folder() / f"{stamp}-{n}"
        ).exists() or f"{stamp}-{n}" in self.records:
            n += 1
        return f"{stamp}-{n}"

    def _save(self, record: Record) -> None:
        _write_json(self.root / record.folder / "run.json", record.data)

    def submit(self, request: RunRequest) -> str:
        """Check a run, write its record and put it in the queue; return its name."""
        prepared = self.prepare(request)
        with self.lock:
            if self.closed:
                raise CliError("the server is ending")
            name = self._new_name()
            folder = self.runs_folder() / name
            (self.root / folder).mkdir(parents=True)
        header = [f"Settings of run {name}, made from the shipped file with the run's changes."]
        for file in ("bake", "fetch", "terrain"):
            write_toml(self.root / folder / f"{file}.toml", prepared.mappings[file], header)
        for ref, area in prepared.areas:
            source = self.root / self.folder_named(ref.folder) / f"{area.key}.toml"
            target = self.root / folder / "areas" / ref.folder / f"{area.key}.toml"
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        settings_files = ["bake", "fetch", "terrain"]
        if BASEMAP_STEP in request.steps:
            shutil.copyfile(self.basemap_path(), self.root / folder / "basemap.toml")
            settings_files.append("basemap")
        steps = self.steps_of(prepared, folder)
        (self.root / folder / "commands.txt").write_text(
            "".join(s.command() + "\n" for s in steps), encoding="utf-8", newline="\n"
        )
        (self.root / folder / "log.txt").write_bytes(b"")
        data: dict[str, Any] = {
            "name": name,
            "state": WAITING,
            "asked": _now(),
            "started": None,
            "ended": None,
            "tool": f"citybake {__version__}",
            "request": prepared.request.as_dict(),
            "settings_files": {f: posix(folder / f"{f}.toml") for f in settings_files},
            "baked_dir": posix(prepared.baked_dir),
            "steps": [
                {
                    "step": s.step,
                    "area": s.key,
                    "folder": s.folder,
                    "command": s.command(),
                    "argv": list(s.argv),
                    "state": WAITING,
                    "started": None,
                    "ended": None,
                    "seconds": None,
                    "exit_code": None,
                    "outputs": [],
                    "reports": [],
                    "tail": [],
                }
                for s in steps
            ],
        }
        record = Record(name, folder, data, steps)
        with self.lock:
            self.records[name] = record
            self._save(record)
            self.queue.append(name)
            self.lock.notify_all()
        return name

    def mark_interrupted(self) -> None:
        """Runs that their records show as waiting or running when the server starts."""
        folder = self.root / self.runs_folder()
        if not folder.is_dir():
            return
        for path in sorted(folder.glob("*/run.json")):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except OSError, ValueError:
                continue
            if data.get("state") in (WAITING, RUNNING):
                data["state"] = INTERRUPTED
                data["ended"] = data.get("ended") or _now()
                for step in data.get("steps", []):
                    if step.get("state") in (WAITING, RUNNING):
                        step["state"] = INTERRUPTED if step.get("state") == RUNNING else SKIPPED
                _write_json(path, data)

    def run_data(self, name: str) -> dict[str, Any]:
        if not RUN_NAME.match(name):
            raise CliError(f"no run {name}")
        with self.lock:
            if name in self.records:
                return copy.deepcopy(self.records[name].data)
        path = self.root / self.runs_folder() / name / "run.json"
        if not path.is_file():
            raise CliError(f"no run {name}")
        return json.loads(path.read_text(encoding="utf-8"))

    def list_runs(self) -> list[dict[str, Any]]:
        names: set[str] = set()
        folder = self.root / self.runs_folder()
        if folder.is_dir():
            names |= {p.name for p in folder.iterdir() if RUN_NAME.match(p.name)}
        with self.lock:
            names |= set(self.records)
        out: list[dict[str, Any]] = []
        for name in sorted(names, key=_run_order, reverse=True):
            try:
                data = self.run_data(name)
            except CliError, OSError, ValueError:
                continue
            request = data.get("request", {})
            out.append(
                {
                    "name": name,
                    "state": data.get("state"),
                    "asked": data.get("asked"),
                    "started": data.get("started"),
                    "ended": data.get("ended"),
                    "areas": [a.get("key") for a in request.get("areas", [])],
                    "steps": request.get("steps", []),
                    "preset": request.get("preset"),
                }
            )
        return out

    def log_from(self, name: str, offset: int) -> tuple[bytes, int, int]:
        """The run's output from byte `offset`, cut at the last whole UTF-8 character; the
        bytes, the next offset and the log's size."""
        self.run_data(name)
        path = self.root / self.runs_folder() / name / "log.txt"
        size = path.stat().st_size if path.is_file() else 0
        if offset < 0 or offset > size:
            offset = min(max(offset, 0), size)
        with path.open("rb") as handle:
            handle.seek(offset)
            chunk = handle.read(size - offset)
        cut = len(chunk)
        back = 0
        while back < min(4, cut) and (chunk[cut - 1 - back] & 0xC0) == 0x80:
            back += 1
        if back < cut and back < 4:
            lead = chunk[cut - 1 - back]
            need = (
                1 if lead < 0x80 else 2 if lead >> 5 == 0b110 else 3 if lead >> 4 == 0b1110 else 4
            )
            if need > back + 1:
                cut = cut - 1 - back
        return chunk[:cut], offset + cut, size

    # ------------------------------------------------------------------ stop

    def stop(self, name: str) -> str:
        """Stop a waiting or running run; return its state."""
        self.run_data(name)
        with self.lock:
            record = self.records.get(name)
            if record is None:
                raise CliError(f"run {name} is not waiting or running")
            if name in self.queue:
                self.queue.remove(name)
                record.data["state"] = STOPPED
                record.data["ended"] = _now()
                for step in record.data["steps"]:
                    step["state"] = SKIPPED
                self._save(record)
                return STOPPED
            if self.current != name:
                return str(record.data["state"])
            self.stopping.add(name)
            process = self.process
        if process is not None:
            kill_tree(process)
        with self.lock:
            while self.current == name:
                self.lock.wait(0.1)
            return str(self.records[name].data["state"])

    def close(self) -> None:
        """Stop the running run and every waiting one, and end the queue."""
        with self.lock:
            self.closed = True
            waiting = list(self.queue)
            current = self.current
        for name in waiting:
            self.stop(name)
        if current is not None:
            self.stop(current)
        with self.lock:
            self.lock.notify_all()
        self.thread.join(timeout=15)

    # ------------------------------------------------------------------ work

    def _work(self) -> None:
        while True:
            with self.lock:
                while not self.queue and not self.closed:
                    self.lock.wait()
                if self.closed and not self.queue:
                    return
                name = self.queue.popleft()
                self.current = name
                record = self.records[name]
                record.data["state"] = RUNNING
                record.data["started"] = _now()
                self._save(record)
            try:
                state = self._run(record)
            except Exception as error:  # a bug of the runner; the run fails, the queue goes on
                self.log(f"run {name}: {error}")
                state = FAILED
                record.data["error"] = str(error)
            with self.lock:
                record.data["state"] = state
                record.data["ended"] = _now()
                for step in record.data["steps"]:
                    if step["state"] == WAITING:
                        step["state"] = SKIPPED
                self._save(record)
                self.current = None
                self.process = None
                self.stopping.discard(name)
                self.lock.notify_all()

    def _run(self, record: Record) -> str:
        log_path = self.root / record.folder / "log.txt"
        env = dict(os.environ, PYTHONUNBUFFERED="1", PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
        for index, step in enumerate(record.steps):
            entry = record.data["steps"][index]
            with self.lock:
                if record.name in self.stopping:
                    return STOPPED
                entry["state"] = RUNNING
                entry["started"] = _now()
                self._save(record)
            with log_path.open("ab") as handle:
                handle.write(f"$ {step.command()}\n".encode())
                handle.flush()
                start_offset = handle.tell()
                started = time.time()
                t0 = time.perf_counter()
                # its own process group on Windows (Ctrl+C in the server's console does not
                # reach it; the server stops it), its own session elsewhere (killed as a group)
                windows = sys.platform == "win32"
                flags = int(getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)) if windows else 0
                with self.lock:
                    if record.name in self.stopping:
                        return STOPPED
                    process: subprocess.Popen[bytes] = subprocess.Popen(
                        [*self.program, *step.argv],
                        cwd=self.root,
                        stdin=subprocess.DEVNULL,
                        stdout=handle,
                        stderr=subprocess.STDOUT,
                        env=env,
                        creationflags=flags,
                        start_new_session=not windows,
                    )
                    self.process = process
                code = process.wait()
                seconds = time.perf_counter() - t0
                handle.write(f"[exit {code} after {seconds:.1f} s]\n".encode())
            with self.lock:
                self.process = None
                stopped = record.name in self.stopping
            outputs, reports = self._collect(record, step, started)
            with self.lock:
                entry["ended"] = _now()
                entry["seconds"] = round(seconds, 1)
                entry["exit_code"] = code
                entry["outputs"] = outputs
                entry["reports"] = reports
                if stopped:
                    entry["state"] = STOPPED
                elif code != 0:
                    entry["state"] = FAILED
                    entry["tail"] = _tail(log_path, start_offset)
                else:
                    entry["state"] = DONE
                self._save(record)
            if stopped:
                return STOPPED
            if code != 0:
                return FAILED
        return DONE

    def _collect(self, record: Record, step: Step, started: float) -> tuple[list[str], list[str]]:
        """The outputs a step wrote and copies of its reports in the run's record."""
        root = self.root
        baked = Path(record.data["baked_dir"])
        raw = self.data_dir / "raw" / step.key
        key = step.key
        candidates: list[Path]
        if step.step == BASEMAP_STEP:
            candidates = list((root / self.data_dir / "basemap").glob("*/manifest.json"))
        elif step.step == "fetch":
            candidates = list((root / raw).glob("*/manifest.json"))
        elif step.step == "fetch-terrain":
            candidates = list((root / raw / "terrain").glob("*/manifest.json"))
        else:
            folder = root / baked
            names = [
                folder / key / "set.json",
                folder / key / "report.json",
                folder / key / "terrain.report.json",
                folder / f"{key}.city.parquet",
                folder / f"{key}.terrain.parquet",
                folder / f"{key}.report.json",
                folder / f"{key}.terrain.report.json",
                folder / "grid" / f"{key}.report.json",
            ]
            if (folder / "grid").is_dir():
                for strip in (folder / "grid").iterdir():
                    if strip.is_dir():
                        names.append(strip / "terrain.report.json")
            candidates = names
        fresh = [p for p in candidates if p.is_file() and p.stat().st_mtime >= started - 0.5]
        outputs: list[str] = []
        reports: list[str] = []
        for path in sorted(fresh):
            relative = path.relative_to(root)
            if path.name == "set.json" or path.suffix == ".parquet":
                outputs.append(posix(relative))
            for strip in _grid_strips(path):
                output = posix(relative.parent / strip) if path.parent.name == "grid" else None
                output = output or posix(relative.parent)
                if output not in outputs:
                    outputs.append(output)
            if path.name.endswith("report.json") or path.name == "manifest.json":
                target = root / record.folder / "reports" / step.step / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(path, target)
                reports.append(posix(target.relative_to(root)))
            if (
                step.step in ("fetch", "fetch-terrain", BASEMAP_STEP)
                and path.name == "manifest.json"
            ):
                outputs.append(posix(relative.parent))
        return outputs, reports


def _grid_strips(path: Path) -> list[str]:
    """The strips a fresh grid output belongs to: those a grid bake's report names (its
    `set.systems`), or the strip folder a strip's terrain report lies in."""
    if path.name == "terrain.report.json" and path.parent.parent.name == "grid":
        return [path.parent.name]
    if path.parent.name == "grid" and path.name.endswith(".report.json"):
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
            systems = report["set"]["systems"]
            return [str(int(entry["strip"])) for entry in systems if "strip" in entry]
        except OSError, ValueError, KeyError, TypeError:
            return []
    return []


def _run_order(name: str) -> tuple[str, int]:
    stamp, _, n = name.rpartition("-")
    return stamp, int(n) if n.isdigit() else 0


def _tail(path: Path, offset: int) -> list[str]:
    with path.open("rb") as handle:
        handle.seek(offset)
        text = handle.read().decode("utf-8", errors="replace")
    lines = [line for line in text.splitlines() if not line.startswith("[exit ")]
    return lines[-TAIL_LINES:]


def area_geometry(area: Area, checked: Checked) -> dict[str, Any]:
    """What a page draws of an area, in degrees: its outline, its tiles' squares per grid
    and the fetch region per grid."""
    import numpy as np

    from citybake_cli.fetch import fetch_region

    tiles = checked.bake.tiles
    unit = checked.bake.unit_m
    outline = [[float(x), float(y)] for x, y in area.outline().exterior.coords]
    grids: list[dict[str, Any]] = []
    for grid, cells in area_tiles(area, tiles, unit):
        squares: list[list[list[float]]] = []
        for i, j in cells:
            x0, y0, x1, y1 = grid.extent_m(i, j)
            lon, lat = grid.tm.inverse(np.array([x0, x1, x1, x0]), np.array([y0, y0, y1, y1]))
            squares.append([[float(a), float(b)] for a, b in zip(lon, lat, strict=True)])
        entry: dict[str, Any] = {
            "mode": grid.mode,
            "system": grid.system(),
            "tiles": [[int(i), int(j)] for i, j in cells],
            "squares": squares,
        }
        if grid.mode == "grid":
            entry["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
        grids.append(entry)
    region = fetch_region(area, tiles, unit)
    parts: list[dict[str, Any]] = []
    for part, (grid, _) in zip(region.parts, area_tiles(area, tiles, unit), strict=True):
        ring = ring_in_degrees(grid.tm, *part.extent_m)
        parts.append(
            {
                "box": part.box.as_list(),
                "ring": [[float(a), float(b)] for a, b in ring.tolist()],
            }
        )
    return {
        "outline": outline,
        "grids": grids,
        "fetch_region": {"box": region.box.as_list(), "parts": parts},
    }


__all__ = [
    "NAME",
    "AreaRef",
    "Prepared",
    "RunRequest",
    "Runner",
    "SettingsError",
    "Step",
    "area_geometry",
    "kill_tree",
    "request_from_json",
]
