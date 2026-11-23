"""Every library copied into viewer/vendor/ sits in its own folder with its licence file
and a record of its name, version and source, under an allowed licence."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
VENDOR = REPO / "viewer" / "vendor"
ALLOWED = set(tomllib.loads((REPO / "licences.toml").read_text("utf-8"))["allowed"])


def problems(folder: Path) -> list[str]:
    found: list[str] = []
    if not any(p.name.upper().startswith(("LICENSE", "LICENCE")) for p in folder.iterdir()):
        found.append(f"{folder.name}: no licence file")
    record = folder / "source.json"
    if not record.is_file():
        found.append(f"{folder.name}: no source.json")
        return found
    data = json.loads(record.read_text("utf-8"))
    for key in ("name", "version", "license", "source"):
        if not data.get(key):
            found.append(f"{folder.name}: source.json has no {key}")
    if data.get("license") and data["license"] not in ALLOWED:
        found.append(f"{folder.name}: licence {data['license']} is not allowed")
    return found


def test_vendored_libraries_have_licence_and_record() -> None:
    folders = [p for p in VENDOR.iterdir() if p.is_dir()]
    assert folders
    assert [p for f in folders for p in problems(f)] == []


def test_a_folder_without_licence_fails(tmp_path: Path) -> None:
    folder = tmp_path / "lib"
    folder.mkdir()
    (folder / "source.json").write_text(
        json.dumps({"name": "lib", "version": "1", "license": "MIT", "source": "x"}), "utf-8"
    )
    assert problems(folder) == ["lib: no licence file"]


@pytest.mark.parametrize("licence", ["MPL-2.0", "GPL-3.0"])
def test_a_disallowed_licence_fails(tmp_path: Path, licence: str) -> None:
    folder = tmp_path / "lib"
    folder.mkdir()
    (folder / "LICENSE").write_text("text", "utf-8")
    (folder / "source.json").write_text(
        json.dumps({"name": "lib", "version": "1", "license": licence, "source": "x"}), "utf-8"
    )
    assert problems(folder) == [f"lib: licence {licence} is not allowed"]
