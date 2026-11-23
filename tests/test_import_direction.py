"""The packages import each other in one direction only: citybake_cli -> citybake -> citymap."""

from __future__ import annotations

import ast
from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "src"

# For each package, the project packages it must never import.
FORBIDDEN = {
    "citymap": {"citybake", "citybake_cli"},
    "citybake": {"citybake_cli"},
    "citybake_cli": set(),
}


def imported_top_levels(source: str) -> set[str]:
    """Names of the top-level modules a piece of Python source imports."""
    names: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            names.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names.add(node.module.split(".")[0])
    return names


def violations(src: Path) -> list[str]:
    """Every import in `src` that breaks the direction, as 'file: imports name'."""
    found: list[str] = []
    for package, forbidden in FORBIDDEN.items():
        for path in sorted((src / package).rglob("*.py")):
            bad = imported_top_levels(path.read_text(encoding="utf-8")) & forbidden
            rel = path.relative_to(src).as_posix()
            found.extend(f"{rel}: imports {name}" for name in sorted(bad))
    return found


def test_packages_import_in_one_direction() -> None:
    assert violations(SRC) == []


def test_a_wrong_import_is_found(tmp_path: Path) -> None:
    for package in FORBIDDEN:
        (tmp_path / package).mkdir()
        (tmp_path / package / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "citymap" / "bad.py").write_text("from citybake import x\n", encoding="utf-8")
    (tmp_path / "citybake" / "bad.py").write_text("import citybake_cli.main\n", encoding="utf-8")
    (tmp_path / "citybake_cli" / "ok.py").write_text("import citymap, citybake\n", encoding="utf-8")
    assert violations(tmp_path) == [
        "citymap/bad.py: imports citybake",
        "citybake/bad.py: imports citybake_cli",
    ]
