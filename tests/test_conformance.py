"""Both readers print the same canonical dump for every golden file and every baked city
and terrain file present: the Python readers (`citybake dump`) and the viewer's readers
under Node (`node viewer/tools/dump.mjs`)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from citymap import dump, is_terrain, read_city, read_terrain, terrain_dump

REPO = Path(__file__).resolve().parents[1]
GOLDEN = REPO / "testdata" / "golden"
BAKED = REPO / "data" / "baked"
NODE = shutil.which("node")


def city_files() -> list[Path]:
    files = sorted(GOLDEN.glob("*.city.parquet"))
    if BAKED.is_dir():
        files += sorted(BAKED.glob("*.city.parquet"))
    return files


def terrain_files() -> list[Path]:
    files = sorted(GOLDEN.glob("*.terrain.parquet"))
    if BAKED.is_dir():
        files += sorted(BAKED.glob("*.terrain.parquet"))
    return files


def node_dump(path: Path) -> str:
    assert NODE is not None
    result = subprocess.run(
        [NODE, str(REPO / "viewer" / "tools" / "dump.mjs"), str(path)],
        capture_output=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr.decode("utf-8", "replace")
    return result.stdout.decode("utf-8")


def first_difference(a: str, b: str) -> str:
    left, right = a.split("\n"), b.split("\n")
    for number, (x, y) in enumerate(zip(left, right, strict=False), start=1):
        if x != y:
            return f"line {number}: python {x!r} / javascript {y!r}"
    return f"lengths differ: {len(left)} against {len(right)} lines"


def python_dump(path: Path) -> str:
    data = path.read_bytes()
    return terrain_dump(read_terrain(data)) if is_terrain(data) else dump(read_city(data))


def compare(path: Path) -> None:
    python = python_dump(path)
    javascript = node_dump(path)
    assert python == javascript, f"{path.name}: {first_difference(python, javascript)}"


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
@pytest.mark.parametrize("path", city_files(), ids=lambda p: p.name)
def test_both_readers_agree(path: Path) -> None:
    compare(path)


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
@pytest.mark.parametrize("path", terrain_files(), ids=lambda p: p.name)
def test_both_readers_agree_on_terrain(path: Path) -> None:
    compare(path)


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
def test_a_disagreement_names_the_file_and_line(tmp_path: Path) -> None:
    python = dump(read_city(GOLDEN / "full.city.parquet"))
    altered = python.replace("vertex 900 900", "vertex 900 901")
    message = first_difference(python, altered)
    assert message.startswith("line ") and "vertex 900 900" in message
