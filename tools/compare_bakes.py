"""Compare two folders of baked files, as written on two systems from the same fetch, area
file and settings: every file must be byte-identical, except the reports, which must be
equal once the run's own figures are left out.

    .venv\\Scripts\\python.exe tools\\compare_bakes.py <folder A> <folder B>

Both folders are walked recursively, so a whole `data/baked/` with its tile sets
(`<area>/tiles/...`) and grid strips (`grid/<strip>/...`) compares at once; files are matched
by their path relative to the folder. For each file in either folder: the SHA-256 of both. A
report (`report.json` of a set, `*.report.json` beside a file) is compared as JSON without
`steps_seconds`, `total_seconds`, `memory` and `placement_error_m` at any depth (the run's
times, memory peaks and the geodesic check of span boundaries, which uses the system's math
library). For the first city or terrain file that differs, the first line of the two
canonical dumps that differs is printed. Exits 0 when everything is equal, 1 otherwise.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path
from typing import Any

from citymap import CitymapError, read_city
from citymap.dump import dump
from citymap.terrain import read_terrain, terrain_dump

LEFT_OUT = ("steps_seconds", "total_seconds", "memory", "placement_error_m")


def without_run_figures(value: Any) -> Any:
    """A report's JSON without the keys of LEFT_OUT, at any depth."""
    if isinstance(value, dict):
        return {k: without_run_figures(v) for k, v in value.items() if k not in LEFT_OUT}  # pyright: ignore[reportUnknownVariableType]
    if isinstance(value, list):
        return [without_run_figures(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    return value


def is_report(name: str) -> bool:
    return name == "report.json" or name.endswith(".report.json")


def is_dumped(name: str) -> bool:
    return name.endswith((".city.parquet", ".terrain.parquet"))


def first_dump_difference(a: Path, b: Path) -> str | None:
    """The first line of the canonical dumps of two city or terrain files that differs."""
    if a.name.endswith(".terrain.parquet"):
        lines_a = terrain_dump(read_terrain(a)).splitlines()
        lines_b = terrain_dump(read_terrain(b)).splitlines()
    else:
        lines_a = dump(read_city(a)).splitlines()
        lines_b = dump(read_city(b)).splitlines()
    for number, (x, y) in enumerate(zip(lines_a, lines_b, strict=False), start=1):
        if x != y:
            return f"line {number}:\n  {x}\n  {y}"
    if len(lines_a) != len(lines_b):
        return f"the dumps have {len(lines_a)} and {len(lines_b)} lines"
    return None


def files_of(folder: Path) -> set[str]:
    """Every file under a folder, as a path relative to it with forward slashes."""
    return {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}


def compare(folder_a: Path, folder_b: Path) -> list[str]:
    """Every difference between the two folders, one message each; empty when equal."""
    problems: list[str] = []
    names = sorted(files_of(folder_a) | files_of(folder_b))
    dumped = False
    for name in names:
        a, b = folder_a / name, folder_b / name
        if not a.is_file() or not b.is_file():
            problems.append(f"{name}: only in {folder_a if a.is_file() else folder_b}")
            continue
        if is_report(a.name):
            left = without_run_figures(json.loads(a.read_text(encoding="utf-8")))
            right = without_run_figures(json.loads(b.read_text(encoding="utf-8")))
            if left != right:
                problems.append(f"{name}: the reports differ beyond the run's own figures")
            continue
        hash_a = hashlib.sha256(a.read_bytes()).hexdigest()
        hash_b = hashlib.sha256(b.read_bytes()).hexdigest()
        if hash_a == hash_b:
            continue
        message = f"{name}: SHA-256 {hash_a} and {hash_b}"
        if not dumped and is_dumped(a.name):
            dumped = True
            try:
                where = first_dump_difference(a, b)
            except (CitymapError, OSError, ValueError) as error:
                message += f"; the dumps cannot be compared: {error}"
            else:
                if where:
                    message += f"; first difference of the dumps at {where}"
        problems.append(message)
    return problems


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: compare_bakes.py <folder A> <folder B>", file=sys.stderr)
        return 2
    problems = compare(Path(argv[0]), Path(argv[1]))
    for problem in problems:
        print(problem)
    print("equal" if not problems else f"{len(problems)} difference(s)")
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
