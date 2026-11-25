"""The viewer's merge of a tile set against the joined file of the bake (`viewer/tiles.js`
and `citybake.tiles.join`): for every point set in data/baked/ that has its joined file
beside it, `node viewer/tools/dump.mjs --merged` prints the same segment, water line and
wall layers, buildings, road points and trees from the set as from the joined file, feature
by feature ("Same lines as the joined file"). Polygons are left out: the viewer draws them
as the tiles hold them, in pieces. Marked `realdata`; skipped without baked sets. The check
is shown to fail on a copy of a set with one cut point moved."""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from citymap import read_city, write_city

REPO = Path(__file__).resolve().parents[1]
BAKED = REPO / "data" / "baked"
NODE = shutil.which("node") or "node"
COMPARED = ("buildings", "segments", "water_lines", "trees", "walls", "road_points")


def sets_with_joined_files() -> list[Path]:
    """Every point set in data/baked/ with a city part and its joined file beside it."""
    found: list[Path] = []
    if not BAKED.is_dir():
        return found
    for index in sorted(BAKED.glob("*/index.json")):
        data = json.loads(index.read_text(encoding="utf-8"))
        joined = BAKED / f"{index.parent.name}.city.parquet"
        if data.get("mode") == "point" and "city" in data and joined.is_file():
            found.append(index.parent)
    return found


def merged_dump(path: Path) -> dict[str, str]:
    """The viewer's merged dump of a file or a set's index, per layer name."""
    result = subprocess.run(
        [NODE, str(REPO / "viewer" / "tools" / "dump.mjs"), "--merged", str(path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert result.returncode == 0, result.stderr
    layers: dict[str, list[str]] = {}
    current: list[str] | None = None
    for line in result.stdout.splitlines()[1:]:
        if line.startswith("layer "):
            current = layers.setdefault(line.split()[1], [])
        assert current is not None, line
        current.append(line)
    return {name: "\n".join(lines) for name, lines in layers.items()}


def differences(set_dump: dict[str, str], file_dump: dict[str, str]) -> list[str]:
    problems: list[str] = []
    for name in COMPARED:
        a, b = set_dump.get(name, ""), file_dump.get(name, "")
        if a != b:
            lines_a, lines_b = a.splitlines(), b.splitlines()
            first = next(
                (k for k, (x, y) in enumerate(zip(lines_a, lines_b, strict=False)) if x != y),
                min(len(lines_a), len(lines_b)),
            )
            problems.append(
                f"layer {name}: first difference at line {first}: "
                f"{lines_a[first] if first < len(lines_a) else '(end)'} / "
                f"{lines_b[first] if first < len(lines_b) else '(end)'}"
            )
    return problems


@pytest.mark.realdata
@pytest.mark.parametrize("folder", sets_with_joined_files(), ids=lambda p: p.name)
def test_same_lines_as_the_joined_file(folder: Path) -> None:
    """Scenario: Same lines as the joined file."""
    set_dump = merged_dump(folder / "index.json")
    file_dump = merged_dump(BAKED / f"{folder.name}.city.parquet")
    assert differences(set_dump, file_dump) == []


@pytest.mark.realdata
def test_a_moved_cut_point_is_found(tmp_path: Path) -> None:
    """The check fails on a copy of a set with one cut point moved by one unit."""
    folders = sets_with_joined_files()
    if not folders:
        pytest.skip("needs a baked set with its joined file in data/baked/")
    folder = folders[0]
    copy = tmp_path / folder.name
    shutil.copytree(folder, copy)
    index = json.loads((copy / "index.json").read_text(encoding="utf-8"))
    for entry in index["city"]["tiles"]:
        path = copy / entry["file"]
        city = read_city(path)
        layer = city.layers.get("segments")
        if layer is None or "cut_end" not in layer.columns:
            continue
        ends = layer.columns["cut_end"]
        hits = [f for f in range(layer.feature_count) if int(ends[f]) == 1]
        if not hits:
            continue
        last = int(layer.vertex_offsets[layer.part_offsets[hits[0] + 1]]) - 1
        layer.y[last] += 1
        layer.x[last] += 1
        write_city(path, city.header, list(city.layers.values()))
        data = path.read_bytes()
        entry["bytes"] = len(data)
        entry["sha256"] = hashlib.sha256(data).hexdigest()
        break
    (copy / "index.json").write_text(json.dumps(index), encoding="utf-8")
    problems = differences(
        merged_dump(copy / "index.json"), merged_dump(BAKED / f"{folder.name}.city.parquet")
    )
    assert problems and any("segments" in p for p in problems)
