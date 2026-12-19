"""`citybake world run`: the pieces of a plan fetched, baked in steps into one grid and cleared,
stopped and started again, and tiles of a finished grid baked again, on synthetic releases in
a local folder. Six 1 km tiles in strip 135 on both sides of 35° N make two neighbouring
pieces of three steps each (chunks of one tile, one chunk per step)."""

from __future__ import annotations

import json
import shutil
from collections import namedtuple
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

import citybake_cli.fetch as fetch_module
import citybake_cli.tile_bake as tile_bake_module
from citybake.tiles.grid import TileGrid
from citybake_cli.bake import load_attribution
from citybake_cli.errors import CliError
from citybake_cli.fetch import fetch, latest_fetch
from citybake_cli.main import main
from citybake_cli.tile_bake import bake_area, same_but_seams
from citybake_cli.world import (
    CATALOG,
    DONE,
    Choice,
    hold_run_lock,
    make_plan,
    piece_steps,
    plan_bake_settings,
    plan_folder,
    run_plan,
    tile_centres,
    tiles_area,
)
from citymap import read_city
from citymap.schema import CUT_ANCHORS
from overture_fixture import write_release
from tile_bake_fixture import RELEASE, Place, hashes, rich_rows, road, settings_file
from world_fixture import plan_tiles, world_settings

NEWER = "2099-02-01.0"
ANCHOR = (135.3, 35.0)
TILE_M = 1000.0
UNIT_M = 0.1
SETTINGS = world_settings(
    tiles={"size_m": TILE_M},
    pieces={"download_gb": 100.0, "block_deg": 1, "smallest_deg": 1},
    run={"chunks_per_step": 1, "keep_free_gb": 0.0},
)
Tile = tuple[int, int, int]


class Stop(Exception):
    """A run stopped from outside."""


def quiet(_: str) -> None:
    pass


def city_path(baked: Path, tile: Tile) -> Path:
    strip, i, j = tile
    return baked / "grid" / str(strip) / f"{i}_{j}.city.parquet"


def grid_files(baked: Path) -> dict[str, str]:
    """The SHA-256 of the grid's tiles, side files, `set.json` and notice; the reports of
    the bakes, which hold times, are left out."""
    return {
        name: digest
        for name, digest in hashes(baked / "grid").items()
        if not name.endswith(".report.json")
    }


def six_tiles() -> list[Tile]:
    """Three tiles in a row on each side of 35° N, around the anchor."""
    grid = TileGrid.grid(135, TILE_M, UNIT_M)
    x, y = grid.units([ANCHOR[0]], [ANCHOR[1]])
    i0, j0 = (int(v[0]) for v in grid.tile_of(x, y))
    lat = tile_centres([(135, i0, j0)], TILE_M, UNIT_M)[0, 1]
    rows = (j0, j0 + 1) if lat < 35.0 else (j0 - 1, j0)
    return sorted((135, i, j) for i in range(i0 - 1, i0 + 2) for j in rows)


TILES = six_tiles()


def write_tiles(path: Path, tiles: list[Tile]) -> Path:
    path.write_text("".join(f"{s} {i} {j}\n" for s, i, j in tiles), encoding="utf-8")
    return path


@pytest.fixture(scope="module")
def source(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    """Both releases in one local folder, the bake settings, and the grid of an
    uninterrupted run of the six tiles."""
    root = tmp_path_factory.mktemp("world")
    place = Place(ANCHOR)
    rows = rich_rows(place)
    # a bridge from south to north across the border of the two pieces, which lies within
    # 1 km of the anchor
    rows["segment"] += [
        road("n-south", place.line((600, -2500), (600, -1400)), links=[("n1", 1.0)]),
        road(
            "n-bridge",
            place.line((600, -1400), (600, 1400)),
            links=[("n1", 0.0), ("n2", 1.0)],
            road_flags=[{"values": ["is_bridge"], "between": None}],
            level_rules=[{"value": 1, "between": None}],
        ),
        road("n-north", place.line((600, 1400), (600, 2500)), links=[("n2", 0.0)]),
    ]
    bucket = root / "bucket"
    write_release(bucket, RELEASE, rows)
    write_release(bucket, NEWER, rows)
    out: dict[str, Any] = {
        "root": root,
        "bucket": bucket,
        "bake": settings_file(root / "bake.toml", tiles={"chunk": 1}),
        "tiles": write_tiles(root / "tiles.txt", TILES),
    }
    world_dir = make_world(root / "reference", out)
    run_plan("w", world_dir=world_dir, log=quiet)
    out["reference"] = world_dir
    out["files"] = grid_files(world_dir / "baked")
    return out


def make_world(
    data: Path,
    source: dict[str, Any],
    name: str = "w",
    tiles: Path | None = None,
    release: str = RELEASE,
) -> Path:
    """A plan of the tiles in `data/world/`; return the world folder."""
    world_dir = data / "world"
    make_plan(
        name,
        Choice(tiles_file=tiles or source["tiles"]),
        world_dir=world_dir,
        world_settings=SETTINGS,
        bake_settings_path=source["bake"],
        release=release,
        source=str(source["bucket"]),
        log=quiet,
    )
    return world_dir


def counted(
    monkeypatch: pytest.MonkeyPatch, stop_bake_at: int = 0, stop_read_at: int = 0
) -> dict[str, list[Any]]:
    """Record the fetches (area keys) and the bakes (tiles) of a run, and stop the run at
    the given call of the bake or of a type's read in a fetch."""
    calls: dict[str, list[Any]] = {"fetch": [], "bake": [], "read": []}
    real_fetch: Callable[..., Any] = fetch_module.fetch
    real_bake: Callable[..., Any] = tile_bake_module.bake_area
    real_read: Callable[..., Any] = fetch_module.read_type

    def fetch_(areas: Any, *args: Any, **kwargs: Any) -> Any:
        calls["fetch"].append([a.key for a in areas])
        return real_fetch(areas, *args, **kwargs)

    def bake_(area: Any, *args: Any, **kwargs: Any) -> Any:
        calls["bake"].append(sorted(area.tiles))
        if len(calls["bake"]) == stop_bake_at:
            raise Stop("stopped during a step")
        return real_bake(area, *args, **kwargs)

    def read_(*args: Any, **kwargs: Any) -> Any:
        calls["read"].append(1)
        if len(calls["read"]) == stop_read_at:
            raise Stop("stopped during a fetch")
        return real_read(*args, **kwargs)

    monkeypatch.setattr(fetch_module, "fetch", fetch_)
    monkeypatch.setattr(tile_bake_module, "bake_area", bake_)
    monkeypatch.setattr(fetch_module, "read_type", read_)
    return calls


def raw_left(world_dir: Path) -> list[str]:
    raw = world_dir / "raw"
    return sorted(p.relative_to(raw).as_posix() for p in raw.rglob("*")) if raw.is_dir() else []


# ------------------------------------------------------------------------------ the plan run


def test_two_pieces(source: dict[str, Any]) -> None:
    """The plan of the six tiles is two pieces of three tiles, south and north of 35° N, of
    three steps each."""
    folder = plan_folder(source["reference"], "w")
    pieces = plan_tiles(folder)
    assert sorted(pieces) == ["w-0001", "w-0002"]
    assert [len(t) for t in pieces.values()] == [3, 3]
    south = tile_centres(sorted(pieces["w-0001"]), TILE_M, UNIT_M)[:, 1]
    north = tile_centres(sorted(pieces["w-0002"]), TILE_M, UNIT_M)[:, 1]
    assert (south < 35.0).all() and (north > 35.0).all()
    bake = plan_bake_settings(source["bake"].read_text(encoding="utf-8"), SETTINGS)
    for tiles in pieces.values():
        assert len(piece_steps(sorted(tiles), bake, SETTINGS.chunks_per_step)) == 3


def test_two_neighbouring_pieces(source: dict[str, Any], tmp_path: Path) -> None:
    """Scenario: Two neighbouring pieces. The files equal those of one grid bake of the same
    tiles, a road cut at the pieces' border has its anchors in the tiles on both sides, and
    no raw data remains."""
    bake = plan_bake_settings(source["bake"].read_text(encoding="utf-8"), SETTINGS)
    whole = tiles_area("all", TILES)
    data = tmp_path / "data"
    fetch(
        [whole],
        RELEASE,
        data_dir=data,
        source=str(source["bucket"]),
        log=quiet,
        tiles=bake.tiles,
        unit_m=bake.unit_m,
    )
    table, attribution = load_attribution()
    baked = tmp_path / "baked"
    bake_area(whole, latest_fetch(data, "all"), baked, bake, table, attribution, log=quiet)
    assert grid_files(baked) == source["files"]
    assert sum(1 for n in source["files"] if n.endswith(".city.parquet")) == 6
    assert sum(1 for n in source["files"] if n.endswith(".sources.parquet")) == 6
    # the bridge crosses the border between the rows of the two pieces: the tiles on both
    # sides in its column hold the anchors of its cut ends
    grid = TileGrid.grid(135, TILE_M, UNIT_M)
    x, y = grid.units(*([v] for v in Place(ANCHOR).at(600, 0)))
    column = int(grid.tile_of(x, y)[0][0])
    pieces = plan_tiles(plan_folder(source["reference"], "w"))
    for key in ("w-0001", "w-0002"):
        (tile,) = [t for t in pieces[key] if t[1] == column]
        header = read_city(city_path(source["reference"] / "baked", tile)).header
        assert header.get(CUT_ANCHORS), (key, tile)
    assert raw_left(source["reference"]) == []
    for key in ("w-0001", "w-0002"):
        marker = plan_folder(source["reference"], "w") / DONE / key
        assert marker.read_text(encoding="utf-8") == RELEASE + "\n"


def test_progress_printed(source: dict[str, Any], tmp_path: Path) -> None:
    """The run prints the tiles done and left; a finished plan run again fetches and bakes
    nothing."""
    world_dir = make_world(tmp_path / "data", source)
    lines: list[str] = []
    totals = run_plan("w", world_dir=world_dir, pieces=1, log=lines.append)
    assert totals == {"tiles": 6, "done": 3, "baked": 3, "pieces_done": 1, "pieces_skipped": 0}
    assert any("plan 3 of 6 tiles done, 3 left" in line for line in lines)
    lines.clear()
    totals = run_plan("w", world_dir=world_dir, log=lines.append)
    assert totals == {"tiles": 6, "done": 6, "baked": 3, "pieces_done": 2, "pieces_skipped": 1}
    assert any("plan 6 of 6 tiles done, 0 left" in line for line in lines)
    totals = run_plan("w", world_dir=world_dir, log=quiet)
    assert totals == {"tiles": 6, "done": 6, "baked": 0, "pieces_done": 2, "pieces_skipped": 2}
    assert grid_files(world_dir / "baked") == source["files"]


def test_newer_release_in_the_catalogue(
    source: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: A newer release appears. The catalogue names a newer release than the
    plan's, and the run, through the command, still fetches the plan's release."""
    import citybake_cli.commands as commands_module
    import citybake_cli.overture as overture_module
    import citybake_cli.world as world_module

    data = tmp_path / "data"
    world_dir = make_world(data, source)
    folder = plan_folder(world_dir, "w")
    assert json.loads((folder / CATALOG).read_text(encoding="utf-8")) == {"latest": RELEASE}

    def newer(*_: Any, **__: Any) -> Any:
        return NEWER

    monkeypatch.setattr(overture_module, "read_catalog", lambda *_, **__: {"latest": NEWER})
    monkeypatch.setattr(overture_module, "latest_release", newer)
    monkeypatch.setattr(world_module, "latest_release", newer)
    monkeypatch.setattr(commands_module, "latest_release", newer)
    calls = counted(monkeypatch)
    code = main(["world", "run", "w", "--data-dir", str(data), "--pieces", "1", "--keep-raw"])
    assert code == 0
    assert calls["fetch"] == [["w-0001"]]
    manifest = json.loads(
        (world_dir / "raw" / "w-0001" / RELEASE / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["release"] == RELEASE
    assert not (world_dir / "raw" / "w-0001" / NEWER).exists()
    for tile in plan_tiles(folder)["w-0001"]:
        assert read_city(city_path(world_dir / "baked", tile)).header["release"] == RELEASE


# ------------------------------------------------------------------------------ stopped runs


def test_stopped_during_a_step(
    source: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: Stopped during a step. Started again, the run bakes that step's tiles and
    the later ones only, without fetching the piece again, and the grid equals that of an
    uninterrupted run, file by file."""
    world_dir = make_world(tmp_path / "data", source)
    calls = counted(monkeypatch, stop_bake_at=3)
    with pytest.raises(Stop):
        run_plan("w", world_dir=world_dir, log=quiet)
    assert calls["fetch"] == [["w-0001"]]
    first = calls["bake"][:2]
    assert (world_dir / "raw" / "w-0001" / RELEASE / "manifest.json").is_file()
    assert not (plan_folder(world_dir, "w") / DONE / "w-0001").exists()
    calls = counted(monkeypatch)
    run_plan("w", world_dir=world_dir, log=quiet)
    assert calls["fetch"] == [["w-0002"]]
    pieces = plan_tiles(plan_folder(world_dir, "w"))
    third = sorted(pieces["w-0001"] - {t for step in first for t in step})
    assert len(third) == 1
    assert calls["bake"][0] == third
    assert len(calls["bake"]) == 4
    assert {t for step in calls["bake"][1:] for t in step} == pieces["w-0002"]
    assert grid_files(world_dir / "baked") == source["files"]
    assert raw_left(world_dir) == []


def test_stopped_during_a_fetch(
    source: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: Stopped during a fetch. The unfinished fetch is removed, the piece is
    fetched again and baked, and the grid equals that of an uninterrupted run."""
    world_dir = make_world(tmp_path / "data", source)
    calls = counted(monkeypatch, stop_read_at=3)
    with pytest.raises(Stop):
        run_plan("w", world_dir=world_dir, log=quiet)
    assert calls["fetch"] == [["w-0001"]] and calls["bake"] == []
    raw = world_dir / "raw"
    assert not (raw / "w-0001" / RELEASE).exists()
    # what a run killed outright during a fetch leaves behind
    (raw / "w-0001" / f".{RELEASE}.partial").mkdir(parents=True, exist_ok=True)
    (raw / "w-0001" / f".{RELEASE}.partial" / "building.parquet").write_bytes(b"cut short")
    (raw / f".work-{RELEASE}").mkdir(parents=True, exist_ok=True)
    (raw / f".work-{RELEASE}" / "segment.parquet").write_bytes(b"cut short")
    calls = counted(monkeypatch)
    run_plan("w", world_dir=world_dir, log=quiet)
    assert calls["fetch"] == [["w-0001"], ["w-0002"]]
    assert len(calls["bake"]) == 6
    assert grid_files(world_dir / "baked") == source["files"]
    assert raw_left(world_dir) == []


def test_stopped_between_pieces(
    source: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Stopped after one piece (`pieces=1`) and started again: the piece with its marker is
    skipped, the grid equals that of an uninterrupted run, and no file outside the raw
    folder of the piece worked on is removed."""
    data = tmp_path / "data"
    world_dir = make_world(data, source)
    sentinels = [
        data / "raw" / "boston" / "keep.txt",
        world_dir / "raw" / "other" / "keep.txt",
        world_dir / "raw" / "keep.txt",
        world_dir / "keep.txt",
        world_dir / "baked" / "keep.txt",
        world_dir / "baked" / "grid" / "135" / "keep.txt",
        plan_folder(world_dir, "w") / "keep.txt",
    ]
    for path in sentinels:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("kept\n", encoding="utf-8")
    calls = counted(monkeypatch)
    run_plan("w", world_dir=world_dir, pieces=1, log=quiet)
    assert calls["fetch"] == [["w-0001"]] and len(calls["bake"]) == 3
    folder = plan_folder(world_dir, "w")
    assert (folder / DONE / "w-0001").is_file() and not (folder / DONE / "w-0002").exists()
    assert not (world_dir / "raw" / "w-0001").exists()
    pieces = plan_tiles(folder)
    for tile in pieces["w-0002"]:
        assert not city_path(world_dir / "baked", tile).exists()
    calls = counted(monkeypatch)
    run_plan("w", world_dir=world_dir, log=quiet)
    assert calls["fetch"] == [["w-0002"]]
    assert {t for step in calls["bake"] for t in step} == pieces["w-0002"]
    files = grid_files(world_dir / "baked")
    del files["135/keep.txt"]
    assert files == source["files"]
    for path in sentinels:
        assert path.read_text(encoding="utf-8") == "kept\n", path
    assert raw_left(world_dir) == ["keep.txt", "other", "other/keep.txt"]


def test_keep_raw(source: dict[str, Any], tmp_path: Path) -> None:
    """With `keep_raw` the raw data of the pieces stays; a run started again does not fetch
    a piece whose raw fetch is complete."""
    world_dir = make_world(tmp_path / "data", source)
    run_plan("w", world_dir=world_dir, keep_raw=True, log=quiet)
    for key in ("w-0001", "w-0002"):
        assert (world_dir / "raw" / key / RELEASE / "manifest.json").is_file()
    assert grid_files(world_dir / "baked") == source["files"]


def test_disk_nearly_full(
    source: dict[str, Any],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Scenario: Disk nearly full. The run exits with code 1 before fetching the next piece,
    naming both figures, and the earlier piece stays done."""
    data = tmp_path / "data"
    world_dir = make_world(data, source)
    run_plan("w", world_dir=world_dir, pieces=1, log=quiet)
    before = grid_files(world_dir / "baked")
    calls = counted(monkeypatch)
    with pytest.raises(CliError, match="GB free"):
        run_plan("w", world_dir=world_dir, log=quiet, disk_free=lambda _: 0)
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr(shutil, "disk_usage", lambda _: usage(10**12, 10**12, 0))
    code = main(["world", "run", "w", "--data-dir", str(data)])
    assert code == 1
    err = capsys.readouterr().err
    assert "0.0 GB free" in err and "needs" in err and "kept free" in err
    assert calls["fetch"] == [] and calls["bake"] == []
    assert not (world_dir / "raw" / "w-0002").exists()
    folder = plan_folder(world_dir, "w")
    assert (folder / DONE / "w-0001").is_file()
    assert grid_files(world_dir / "baked") == before


# ------------------------------------------------------------------------------ tiles baked again


def copy_reference(source: dict[str, Any], data: Path) -> Path:
    world_dir = data / "world"
    shutil.copytree(source["reference"] / "baked", world_dir / "baked")
    return world_dir


def test_deleted_tile(source: dict[str, Any], tmp_path: Path) -> None:
    """Scenario: Deleted tile. A plan of the deleted tile, run into the grid, puts it back
    with the bytes it had; no other tile has changed but in a header at the seams."""
    data = tmp_path / "data"
    world_dir = copy_reference(source, data)
    baked = world_dir / "baked"
    tile = TILES[1]
    city = city_path(baked, tile)
    side = city.with_name(city.name.replace(".city.", ".sources."))
    before = {p: p.read_bytes() for p in (baked / "grid").rglob("*.parquet")}
    city.unlink()
    side.unlink()
    world_dir = make_world(data, source, "again", write_tiles(tmp_path / "one.txt", [tile]))
    totals = run_plan("again", world_dir=world_dir, log=quiet)
    assert totals["baked"] == 1
    after = {p: p.read_bytes() for p in (baked / "grid").rglob("*.parquet")}
    assert set(after) == set(before)
    assert after[city] == before[city] and after[side] == before[side]
    for path, data_ in after.items():
        if path.name.endswith(".city.parquet") and data_ != before[path]:
            assert same_but_seams(before[path], data_), path
        elif path.name.endswith(".sources.parquet"):
            assert data_ == before[path], path
    assert raw_left(world_dir) == []


def test_marked_piece_skipped(
    source: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: Marked piece skipped. A tile of a marked piece is deleted: a run started
    again reads and writes nothing of the piece; with `recheck` the marker is removed, the
    tile is baked again with the bytes it had and the piece is marked again."""
    import citybake_cli.world as world_module

    world_dir = make_world(tmp_path / "data", source)
    run_plan("w", world_dir=world_dir, log=quiet)
    folder = plan_folder(world_dir, "w")
    markers = {p.name: p.read_bytes() for p in (folder / DONE).iterdir()}
    city = city_path(world_dir / "baked", TILES[0])
    city.unlink()
    read: list[Any] = []
    real = world_module.done_tiles

    def done_(tiles: Any, *args: Any) -> Any:
        read.append(sorted(tiles))
        return real(tiles, *args)

    monkeypatch.setattr(world_module, "done_tiles", done_)
    calls = counted(monkeypatch)
    totals = run_plan("w", world_dir=world_dir, log=quiet)
    assert totals == {"tiles": 6, "done": 6, "baked": 0, "pieces_done": 2, "pieces_skipped": 2}
    assert read == [] and calls["fetch"] == [] and calls["bake"] == []
    assert not city.exists()
    totals = run_plan("w", world_dir=world_dir, log=quiet, recheck=True)
    assert totals["baked"] == 1 and totals["pieces_skipped"] == 0
    assert len(read) == 3  # both pieces read, the repaired one again after its bake
    assert grid_files(world_dir / "baked") == source["files"]
    assert {p.name: p.read_bytes() for p in (folder / DONE).iterdir()} == markers
    assert raw_left(world_dir) == []


def test_recheck_of_a_finished_plan(source: dict[str, Any], tmp_path: Path) -> None:
    """Scenario: Nothing wrong. A finished plan run with `recheck` reads every tile, bakes
    none, and leaves every marker as it was."""
    world_dir = make_world(tmp_path / "data", source)
    run_plan("w", world_dir=world_dir, log=quiet)
    folder = plan_folder(world_dir, "w")
    before = {p.name: (p.read_bytes(), p.stat().st_mtime_ns) for p in (folder / DONE).iterdir()}
    totals = run_plan("w", world_dir=world_dir, log=quiet, recheck=True)
    assert totals == {"tiles": 6, "done": 6, "baked": 0, "pieces_done": 2, "pieces_skipped": 0}
    after = {p.name: (p.read_bytes(), p.stat().st_mtime_ns) for p in (folder / DONE).iterdir()}
    assert after == before and len(after) == 2
    assert grid_files(world_dir / "baked") == source["files"]


def test_baked_again_from_the_same_release(source: dict[str, Any], tmp_path: Path) -> None:
    """A plan of tiles the grid holds from the same release is done at once; run with
    `again` it bakes them anew, with the bytes they had and every other tile unchanged."""
    data = tmp_path / "data"
    world_dir = copy_reference(source, data)
    baked = world_dir / "baked"
    chosen = TILES[1:3]
    before = {p: p.read_bytes() for p in (baked / "grid").rglob("*.parquet")}
    world_dir = make_world(data, source, "same", write_tiles(tmp_path / "two.txt", chosen))
    assert run_plan("same", world_dir=world_dir, log=quiet)["baked"] == 0
    assert run_plan("same", world_dir=world_dir, log=quiet, again=True)["baked"] == 2
    after = {p: p.read_bytes() for p in (baked / "grid").rglob("*.parquet")}
    assert after == before
    assert raw_left(world_dir) == []


def test_newer_release(source: dict[str, Any], tmp_path: Path) -> None:
    """Scenario: Newer release. The four tiles of a plan of a newer release carry it, every
    other tile is unchanged but in a header at the seams, and `set.json` lists both
    releases."""
    data = tmp_path / "data"
    world_dir = copy_reference(source, data)
    baked = world_dir / "baked"
    chosen = TILES[:2] + TILES[3:5]
    before = {p: p.read_bytes() for p in (baked / "grid").rglob("*.city.parquet")}
    path = write_tiles(tmp_path / "four.txt", chosen)
    world_dir = make_world(data, source, "newer", path, release=NEWER)
    totals = run_plan("newer", world_dir=world_dir, log=quiet)
    assert totals["baked"] == 4
    after = {p: p.read_bytes() for p in (baked / "grid").rglob("*.city.parquet")}
    assert set(after) == set(before)
    renewed = {city_path(baked, t) for t in chosen}
    for path, data_ in after.items():
        release = read_city(path).header["release"]
        if path in renewed:
            assert release == NEWER, path
        else:
            assert release == RELEASE, path
            assert data_ == before[path] or same_but_seams(before[path], data_), path
    held = json.loads((baked / "grid" / "set.json").read_text(encoding="utf-8"))
    assert held["city"]["releases"] == [RELEASE, NEWER]
    assert raw_left(world_dir) == []


def test_second_run_of_one_data_folder_refused(tmp_path: Path) -> None:
    """Two runs never share a data folder: while one holds `run.lock`, another stops."""
    import os

    world = tmp_path / "world"
    world.mkdir()
    held = (world / "run.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(held.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(held.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        with pytest.raises(CliError, match="another world run"):
            hold_run_lock(world)
    finally:
        held.close()
    hold_run_lock(world)  # free again once the other lets go


def test_native_only_field_stops_the_run_before_any_fetch(
    source: dict[str, Any], tmp_path: Path
) -> None:
    from citybake.errors import CitybakeError

    w = make_world(tmp_path / "names", source)
    settings_file(plan_folder(w, "w") / "bake.toml", extras={"building_names": True})
    with pytest.raises(CitybakeError, match=r"extras\.building_names.*native baker"):
        run_plan("w", world_dir=w, log=quiet)
    assert not (w / "raw").exists() and not (w / "baked").exists()


def test_marked_extras_resume_and_publish(source: dict[str, Any], tmp_path: Path) -> None:
    from tools.publish import publish

    from citymap.extras import read_extras

    w = make_world(tmp_path / "optional", source)
    folder = plan_folder(w, "w")
    bake = folder / "bake.toml"
    settings_file(bake, tiles={"chunk": 1}, extras={"street_names": True})
    run_plan("w", world_dir=w, keep_raw=True, log=quiet)
    companions = sorted((w / "baked/grid/135").glob("*.extras.parquet"))
    assert len(companions) == 6
    original = companions[0].read_bytes()
    companions[0].write_bytes(original[:-10])
    root = tmp_path / "snapshots"
    with pytest.raises(CliError):
        publish(root, "world1", world=w, plan="w")
    # marked pieces are not read without `recheck`
    assert run_plan("w", world_dir=w, log=quiet)["baked"] == 0
    assert run_plan("w", world_dir=w, log=quiet, recheck=True)["baked"] == 1
    assert companions[0].read_bytes() == original
    settings_file(bake, tiles={"chunk": 1}, extras={"street_names": True, "facade_material": True})
    assert run_plan("w", world_dir=w, log=quiet, recheck=True)["baked"] == 6
    tile = companions[0].with_name(companions[0].name.replace(".extras.", ".city."))
    assert read_extras(read_city(tile).header, companions[0])["available"] == [
        "street_names",
        "facade_material",
    ]
    inventory = (w / "baked/grid/set.json").read_bytes()
    dest = publish(root, "world1", world=w, plan="w")
    assert len(list(dest.rglob("*.city.parquet"))) == 6
    assert (w / "baked/grid/set.json").read_bytes() == inventory
    assert "tiles" not in json.loads(inventory)
    settings_file(bake, tiles={"chunk": 1})
    assert run_plan("w", world_dir=w, log=quiet, recheck=True)["baked"] == 0

    # The outer ends of the bridge are open. Move its shared interior cut.
    from citymap import city_bytes

    grid = TileGrid.grid(135, TILE_M, UNIT_M)
    x, y = grid.units(*([v] for v in Place(ANCHOR).at(600, 0)))
    column = int(grid.tile_of(x, y)[0][0])
    south = min(t for t in TILES if t[1] == column)
    bridge = city_path(w / "baked", south)
    city = read_city(bridge)
    segments = city.layers["segments"]
    border = (south[2] + 1) * grid.edge
    assert (segments.y == border).any()
    segments.x = segments.x.copy()
    segments.x[segments.y == border] += 9
    bridge.write_bytes(city_bytes(city.header, list(city.layers.values())))
    with pytest.raises(CliError, match="seam"):
        publish(root, "bad_seams", world=w, plan="w")
