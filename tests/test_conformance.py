"""Both readers print the same canonical dump for every golden file and every baked city
and terrain file present: the Python readers (`citybake dump`) and the viewer's readers
under Node (`node viewer/tools/dump.mjs`).

The baked files are every city and terrain file in data/baked/ (the joined files among them)
and the city and terrain tiles of every tile set there: of a point set (`data/baked/<area>/`)
or a grid strip (`data/baked/grid/<strip>/`) whose index has a city or terrain part, every
tile when it lists at most 100, otherwise 100 drawn with a fixed seed, the same on every
run."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from citymap import dump, is_terrain, read_city, read_terrain, terrain_dump

REPO = Path(__file__).resolve().parents[1]
GOLDEN = REPO / "testdata" / "golden"
BAKED = REPO / "data" / "baked"
NODE = shutil.which("node")
TILES_PER_SET = 100
SEED = 26


def set_folders(baked: Path, part: str = "city") -> list[Path]:
    """The point sets and grid strip folders under `baked` whose index has the part."""
    found: list[Path] = []
    if not baked.is_dir():
        return found
    for path in [*sorted(baked.glob("*/index.json")), *sorted(baked.glob("grid/*/index.json"))]:
        index = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(index, dict) and part in index:
            found.append(path.parent)
    return found


def set_tiles(folder: Path, part: str = "city") -> list[Path]:
    """The city (or terrain) tiles of a set to dump: every tile of a set of up to 100
    tiles, else 100 drawn with a fixed seed, in the index's order."""
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    files = [folder / str(entry["file"]) for entry in index[part].get("tiles", [])]
    if len(files) <= TILES_PER_SET:
        return files
    drawn = np.random.default_rng(SEED).choice(len(files), TILES_PER_SET, replace=False)
    return [files[n] for n in sorted(drawn.tolist())]


def city_files(baked: Path = BAKED) -> list[Path]:
    files = sorted(GOLDEN.glob("*.city.parquet"))
    if baked.is_dir():
        files += sorted(baked.glob("*.city.parquet"))
        for folder in set_folders(baked):
            files += set_tiles(folder)
    return files


def terrain_files(baked: Path = BAKED) -> list[Path]:
    files = sorted(GOLDEN.glob("*.terrain.parquet"))
    if baked.is_dir():
        files += sorted(baked.glob("*.terrain.parquet"))
        for folder in set_folders(baked, "terrain"):
            files += set_tiles(folder, "terrain")
    return files


def shown(path: Path) -> str:
    """A file's name as a test shows it: its path from the repository's root."""
    return path.relative_to(REPO).as_posix() if path.is_relative_to(REPO) else path.as_posix()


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
    assert python == javascript, f"{shown(path)}: {first_difference(python, javascript)}"


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
@pytest.mark.parametrize("path", city_files(), ids=shown)
def test_both_readers_agree(path: Path) -> None:
    compare(path)


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
@pytest.mark.parametrize("path", terrain_files(), ids=shown)
def test_both_readers_agree_on_terrain(path: Path) -> None:
    """Scenarios: Baked terrain files checked; Terrain tiles checked."""
    compare(path)


def test_terrain_tiles_listed(tmp_path: Path) -> None:
    """The terrain tiles of a set are among the files both readers dump."""
    baked = tmp_path / "baked"
    folder = baked / "kamikochi"
    (folder / "tiles").mkdir(parents=True)
    entries = []
    for i, j in [(0, 0), (1, 0)]:
        name = f"tiles/{i}_{j}.terrain.parquet"
        shutil.copy(GOLDEN / "tile_west.terrain.parquet", folder / name)
        entries.append({"i": i, "j": j, "file": name})
    (folder / "index.json").write_text(
        json.dumps({"terrain": {"tiles": entries}}), encoding="utf-8"
    )
    files = terrain_files(baked)
    assert [f for f in files if f.is_relative_to(folder)] == [
        folder / "tiles" / "0_0.terrain.parquet",
        folder / "tiles" / "1_0.terrain.parquet",
    ]


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
def test_terrain_tile_variants_rejected_by_the_viewer(tmp_path: Path) -> None:
    """Scenario: Terrain tile variants rejected (the viewer's reader)."""
    from test_terrain_tiles import write_variants

    for name in write_variants(tmp_path):
        result = subprocess.run(
            [NODE, str(REPO / "viewer" / "tools" / "dump.mjs"), str(tmp_path / name)],  # type: ignore[list-item]
            capture_output=True,
            check=False,
            timeout=60,
        )
        assert result.returncode == 1, name
        assert b"CityFileError" in result.stderr or b"error" in result.stderr, name


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
def test_a_disagreement_names_the_file_and_line(tmp_path: Path) -> None:
    python = dump(read_city(GOLDEN / "full.city.parquet"))
    altered = python.replace("vertex 900 900", "vertex 900 901")
    message = first_difference(python, altered)
    assert message.startswith("line ") and "vertex 900 900" in message


def fake_set(
    folder: Path, tiles: list[tuple[int, int]], source: Path | None, mode: str = "point"
) -> None:
    """A point set's or grid strip's folder whose index lists the given tiles, each a copy
    of `source` when one is given."""
    (folder / "tiles").mkdir(parents=True)
    entries = []
    for i, j in tiles:
        name = f"tiles/{i}_{j}.city.parquet" if mode == "point" else f"{i}_{j}.city.parquet"
        if source is not None:
            shutil.copy(source, folder / name)
        entries.append({"i": i, "j": j, "file": name})
    index = {"mode": mode, "city": {"tiles": entries}}
    (folder / "index.json").write_text(json.dumps(index), encoding="utf-8")


def test_tile_sets_checked(tmp_path: Path) -> None:
    """Scenario: Tile sets checked."""
    baked = tmp_path / "baked"
    tokyo = [(i, j) for j in range(-5, 5) for i in range(-5, 5)]
    large = [(i, j) for j in range(-50, 50) for i in range(-50, 50)]
    fake_set(baked / "tokyo", tokyo, GOLDEN / "tile_point.city.parquet")
    fake_set(baked / "bangkok-100km", large, None)
    fake_set(baked / "grid" / "139", [(3, -4)], GOLDEN / "tile_grid.city.parquet", "grid")
    (baked / "kamikochi").mkdir()  # a folder of terrain tiles only: no city part
    (baked / "kamikochi" / "index.json").write_text('{"terrain": {}}', encoding="utf-8")
    shutil.copy(GOLDEN / "joined.city.parquet", baked / "tokyo.city.parquet")
    files = city_files(baked)
    assert files == city_files(baked)  # the same tiles on every run
    in_set = {
        name: [f for f in files if f.is_relative_to(baked / name)]
        for name in ("tokyo", "bangkok-100km", "grid", "kamikochi")
    }
    assert len(in_set["tokyo"]) == 100 and len(set(in_set["tokyo"])) == 100
    assert len(in_set["bangkok-100km"]) == 100 and len(set(in_set["bangkok-100km"])) == 100
    assert in_set["grid"] == [baked / "grid" / "139" / "3_-4.city.parquet"]
    assert in_set["kamikochi"] == []
    assert baked / "tokyo.city.parquet" in files  # the joined file
    order = {
        baked / "bangkok-100km" / f"tiles/{i}_{j}.city.parquet": n for n, (i, j) in enumerate(large)
    }
    drawn = [order[p] for p in in_set["bangkok-100km"]]
    assert drawn == sorted(drawn)  # in the index's order
    if NODE is not None:  # the tiles are dumped by both readers and compared
        for path in [*in_set["tokyo"][:2], *in_set["grid"], baked / "tokyo.city.parquet"]:
            compare(path)


@pytest.mark.skipif(NODE is None, reason="needs Node to run the viewer's reader")
def test_disagreement_found(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenario: Disagreement found."""
    folder = tmp_path / "set" / "tiles"
    folder.mkdir(parents=True)
    path = folder / "-2_-3.city.parquet"
    shutil.copy(GOLDEN / "tile_point.city.parquet", path)
    real = python_dump(path)
    vertex = next(line for line in real.split("\n") if line.startswith("vertex "))
    x, y = vertex.split()[1:3]
    altered = real.replace(vertex, f"vertex {x} {int(y) + 1}", 1)
    monkeypatch.setattr(f"{__name__}.node_dump", lambda _: altered)
    with pytest.raises(AssertionError) as failure:
        compare(path)
    message = str(failure.value)
    number = real.split("\n").index(vertex) + 1
    assert path.as_posix() in message and f"line {number}:" in message
    assert repr(vertex) in message
