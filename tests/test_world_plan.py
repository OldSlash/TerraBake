"""`citybake world plan`: the tiles chosen by the land rule, boxes, countries and files, grouped
into pieces whose download is computed from the release's footers, on a synthetic outline and
synthetic releases. Nothing is downloaded: the outline is written where the plan looks for it,
the release is a local folder and is always named."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from shapely.geometry import box

from citybake.tiles.grid import TileGrid
from citybake_cli.errors import CliError
from citybake_cli.fetch import fetch
from citybake_cli.main import main
from citybake_cli.retries import FetchSettings
from citybake_cli.world import (
    AREAS,
    PLAN,
    SUMMARY,
    Cell,
    Choice,
    WorldSettings,
    cells_to_tiles,
    fetch_boxes,
    make_plan,
    plan_bake_settings,
    read_footers,
    tile_centres,
    tiles_area,
)
from overture_fixture import write_release, write_type
from tile_bake_fixture import RELEASE, settings_file
from world_fixture import (
    ISLAND,
    XEX_ALONE,
    all_tiles,
    plan_tiles,
    world_file,
    world_settings,
    write_outline,
)

CELL = 0.25
TILE_M = 4000.0
UNIT_M = 0.1
SETTINGS = world_settings(tiles={"size_m": TILE_M}, land={"exclude": ["XEX"]})
OPEN = world_settings(tiles={"size_m": TILE_M}, land={"exclude": []})
WEST = (135.3, 34.7)
EAST = (139.7, 35.7)


def quiet(_: str) -> None:
    pass


@pytest.fixture(scope="module")
def bucket(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A release with no rows near the test boxes."""
    return write_release(tmp_path_factory.mktemp("bucket"), RELEASE, {})


@pytest.fixture
def setup(tmp_path: Path, bucket: Path) -> dict[str, Any]:
    world_dir = tmp_path / "data" / "world"
    write_outline(world_dir, SETTINGS)
    return {
        "root": tmp_path,
        "data": tmp_path / "data",
        "world": world_dir,
        "bake": settings_file(tmp_path / "bake.toml"),
        "bucket": bucket,
    }


def plan(
    setup: dict[str, Any],
    choice: Choice,
    settings: WorldSettings = SETTINGS,
    name: str = "p",
    **more: Any,
) -> Path:
    return make_plan(
        name,
        choice,
        world_dir=setup["world"],
        world_settings=settings,
        bake_settings_path=setup["bake"],
        release=more.pop("release", RELEASE),
        source=str(more.pop("source", setup["bucket"])),
        log=more.pop("log", quiet),
        **more,
    )


def tiles_of(cells: set[Cell], tile_m: float = TILE_M) -> set[tuple[int, int, int]]:
    return cells_to_tiles(sorted(cells), CELL, tile_m, UNIT_M)


def grid_cells(xs: range, ys: range) -> set[Cell]:
    return {(x, y) for x in xs for y in ys}


def write_lines(path: Path, *lines: str) -> Path:
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def tile_of_point(lon: float, lat: float, tile_m: float = TILE_M) -> tuple[int, int, int]:
    strip = int(lon // 1)
    grid = TileGrid.grid(strip, tile_m, UNIT_M)
    x, y = grid.units([lon], [lat])
    i, j = grid.tile_of(x, y)
    return strip, int(i[0]), int(j[0])


def command(setup: dict[str, Any], *args: str) -> int:
    world = world_file(
        setup["root"] / "world.toml", tiles={"size_m": TILE_M}, land={"exclude": ["XEX"]}
    )
    return main(
        ["world", "plan", *args, "--world", str(world), "--settings", str(setup["bake"])]
        + ["--data-dir", str(setup["data"]), "--release", RELEASE, "--source", str(setup["bucket"])]
    )


# ------------------------------------------------------------------------------ the land rule

# Cells of the land box (135-135.75 E, 34.5-35 N) widened by the 0.05° coast margin: columns
# 539 to 543, rows 137 to 140. Column 543 holds only coast of XEX, the excluded country.
MIXED = grid_cells(range(539, 543), range(137, 141))
ISLAND_CELL = (546, 138)


def test_default_rule_excluded_country(setup: dict[str, Any]) -> None:
    """Scenario: Excluded country. No piece holds a tile of a cell whose land lies in the
    excluded country alone; a cell with land of another country as well is taken whole, and
    the minor island is land."""
    folder = plan(setup, Choice())
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    assert held["cells"] == len(MIXED) + 1
    assert all_tiles(folder) == tiles_of(MIXED | {ISLAND_CELL})
    centres = tile_centres(sorted(all_tiles(folder)), TILE_M, UNIT_M)
    west, _, east, _ = XEX_ALONE
    assert not ((centres[:, 0] > west - 0.2) & (centres[:, 0] < east + 0.3)).any()
    # the island's cell is in, the cells around it are not
    assert tiles_of({ISLAND_CELL}) <= all_tiles(folder)
    around = tiles_of({(545, 138), (547, 138), (546, 137)}) - tiles_of({ISLAND_CELL})
    assert around and not around & all_tiles(folder)


def test_open_sea(setup: dict[str, Any]) -> None:
    """Scenario: Open sea. In a box of coast and sea, only the cells within the coast margin
    of land are taken: column 543 lies in the sea within 0.05° of the coast, 544 and 545
    farther."""
    folder = plan(setup, Choice(boxes=[(135.5, 34.5, 136.5, 35.0)]), settings=OPEN)
    near = tiles_of(grid_cells(range(542, 544), range(138, 140)))
    assert all_tiles(folder) == near
    far = tiles_of(grid_cells(range(544, 546), range(138, 140))) - near
    assert far and not far & all_tiles(folder)


def test_island_and_excluded_in_a_box(setup: dict[str, Any]) -> None:
    """A box over the island and the excluded country's coast takes the island's cell only;
    without the exclusion the excluded country's coast comes in."""
    box_ = (136.5, 34.5, 137.0, 35.0)
    folder = plan(setup, Choice(boxes=[box_]))
    assert all_tiles(folder) == tiles_of({ISLAND_CELL})
    folder = plan(setup, Choice(boxes=[box_]), settings=OPEN, name="open")
    assert all_tiles(folder) == tiles_of({ISLAND_CELL, (547, 138), (547, 139)})
    assert box(*ISLAND).within(box(*box_))


# ------------------------------------------------------------------------------ files and boxes


def test_tiles_from_a_file(setup: dict[str, Any]) -> None:
    """Scenario: Tiles from a file. Exactly the three tiles, though none holds land."""
    tiles = {(-150, 10, 20), (-150, 11, 20), (10, -5, -100)}
    path = write_lines(setup["root"] / "tiles.txt", *(f"{s} {i} {j}" for s, i, j in tiles))
    folder = plan(setup, Choice(tiles_file=path))
    assert all_tiles(folder) == tiles
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    assert held["tiles"] == 3 and held["cells"] == 0
    assert held["outline"].startswith("none")


def test_skipped_tiles(setup: dict[str, Any]) -> None:
    """Scenario: Skipped tiles. The box's other tiles."""
    box_ = (135.5, 34.5, 136.5, 35.0)
    full = tiles_of(grid_cells(range(542, 544), range(138, 140)))
    skipped = sorted(full)[:2]
    path = write_lines(setup["root"] / "skip.txt", *(f"{s} {i} {j}" for s, i, j in skipped))
    folder = plan(setup, Choice(boxes=[box_], skip_file=path), settings=OPEN)
    assert all_tiles(folder) == full - set(skipped)


def test_cells_from_a_file(setup: dict[str, Any]) -> None:
    """`--cells` adds exactly the cells it lists, land or sea."""
    path = write_lines(setup["root"] / "cells.txt", "135.25 34.5  # land", "-150.0 10.0")
    folder = plan(setup, Choice(cells_file=path))
    assert all_tiles(folder) == tiles_of({(541, 138), (-600, 40)})


def test_a_point(setup: dict[str, Any]) -> None:
    """Scenario: A point. The tile of the strip of the longitude holding the point; comments
    and blank lines are left out."""
    path = write_lines(
        setup["root"] / "tiles.txt", "# a point", "", f"{WEST[0]} {WEST[1]}  # the point"
    )
    folder = plan(setup, Choice(tiles_file=path))
    tile = tile_of_point(*WEST)
    assert all_tiles(folder) == {tile}
    assert tile[0] == 135


@pytest.mark.parametrize("line", ["135 1 x", "135 1 2 3", "135", "east 34.7", "135 1.5 2"])
def test_bad_line(setup: dict[str, Any], line: str, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Bad line. Exit code 1 naming the line, and no plan."""
    path = write_lines(setup["root"] / "tiles.txt", "135 1 2", line)
    assert command(setup, "p", "--tiles", str(path)) == 1
    err = capsys.readouterr().err
    assert "line 2" in err and repr(line) in err
    assert not (setup["world"] / "plans").exists()


def test_cell_off_the_grid(setup: dict[str, Any], capsys: pytest.CaptureFixture[str]) -> None:
    """A cell's corner off the cell grid is refused, naming the line."""
    path = write_lines(setup["root"] / "cells.txt", "135.25 34.5", "135.1 34.5")
    assert command(setup, "p", "--cells", str(path)) == 1
    err = capsys.readouterr().err
    assert "line 2" in err and "135.1" in err and "cell grid" in err
    assert not (setup["world"] / "plans").exists()


# ------------------------------------------------------------------------------ countries


def test_one_country(setup: dict[str, Any]) -> None:
    """Scenario: One country. Every cell of the plan holds land of KEP within the margin, and
    every such cell is in the plan."""
    folder = plan(setup, Choice(countries=["KEP"]))
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    assert held["cells"] == len(MIXED)
    assert all_tiles(folder) == tiles_of(MIXED)


def test_excluded_country_named(setup: dict[str, Any]) -> None:
    """With `--country` the excluded countries do not apply to the countries named."""
    folder = plan(setup, Choice(countries=["XEX"]))
    cells = grid_cells(range(541, 544), range(137, 141)) | grid_cells(
        range(547, 551), range(137, 141)
    )
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    assert held["cells"] == len(cells)
    assert all_tiles(folder) == tiles_of(cells)


def test_unknown_code(setup: dict[str, Any], capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Unknown code. Exit code 1 naming the code, and no plan."""
    assert command(setup, "p", "--country", "KEP", "--country", "zzz") == 1
    err = capsys.readouterr().err
    assert "ZZZ" in err
    assert not (setup["world"] / "plans").exists()
    assert not (setup["world"] / "footers").exists()
    with pytest.raises(CliError, match="ZZZ"):
        plan(setup, Choice(countries=["ZZZ"]))


def test_existing_plan_needs_force(setup: dict[str, Any]) -> None:
    path = write_lines(setup["root"] / "tiles.txt", "135 1 2")
    plan(setup, Choice(tiles_file=path))
    with pytest.raises(CliError, match="--force"):
        plan(setup, Choice(tiles_file=path))
    path = write_lines(setup["root"] / "tiles.txt", "135 1 3")
    folder = plan(setup, Choice(tiles_file=path), force=True)
    assert all_tiles(folder) == {(135, 1, 3)}


def test_release_from_a_local_catalogue(setup: dict[str, Any]) -> None:
    """Without `--release` the plan takes the catalogue's latest, and writes a catalogue
    naming it for the run."""
    catalog = setup["root"] / "catalog.json"
    catalog.write_text(json.dumps({"latest": RELEASE}), encoding="utf-8")
    path = write_lines(setup["root"] / "tiles.txt", "135 1 2")
    folder = make_plan(
        "p",
        Choice(tiles_file=path),
        world_dir=setup["world"],
        world_settings=SETTINGS,
        bake_settings_path=setup["bake"],
        catalog=str(catalog),
        source=str(setup["bucket"]),
        log=quiet,
    )
    assert json.loads((folder / PLAN).read_text(encoding="utf-8"))["release"] == RELEASE
    assert json.loads((folder / "catalog.json").read_text(encoding="utf-8")) == {"latest": RELEASE}


# ------------------------------------------------------------------------------ summary


def test_summary(setup: dict[str, Any], capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Summary read before running. The release, pieces, cells, tiles, km², the
    download per piece and in total, the outline and the estimated output, marked as an
    estimate, written and printed; no raw data."""
    folder = plan(setup, Choice(boxes=[(135.0, 34.5, 135.75, 35.0)], countries=[]), log=print)
    printed = capsys.readouterr().out
    text = (folder / SUMMARY).read_text(encoding="utf-8")
    assert text.rstrip() in printed
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    tiles = len(all_tiles(folder))
    assert held["tiles"] == tiles and held["cells"] == 6
    km2 = tiles * (TILE_M / 1000) ** 2
    assert held["km2"] == km2
    assert f"release {RELEASE}" in text
    assert f"Tiles: {tiles} of 4000 m, {km2:,.0f} km², from 6 cells" in text
    assert f"Pieces: {len(held['pieces'])};" in text
    assert f"download in total {held['download_bytes'] / 1e9:.2f} GB" in text
    assert "Outline: natural-earth 5.1.2" in text and "coast margin 0.05°" in text
    assert "Estimated output (an estimate" in text
    low, high = held["estimate"]["low_bytes"], held["estimate"]["high_bytes"]
    assert low == round(km2 * SETTINGS.bytes_per_km2_low) and high > low
    for piece in held["pieces"]:
        assert f"{piece['key']} | " in text
        assert piece["download_bytes"] > 0
    assert held["download_bytes"] == sum(p["download_bytes"] for p in held["pieces"])
    assert sorted(p.name for p in folder.iterdir()) == sorted(
        [AREAS, PLAN, SUMMARY, "bake.toml", "catalog.json"]
    )
    assert not (setup["world"] / "raw").exists()
    assert not (setup["data"] / "raw").exists()
    assert not (setup["world"] / "baked").exists()


# ------------------------------------------------------------------------------ pieces


@pytest.fixture(scope="module")
def dense(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A release with buildings at two places 4.4° apart in one 10° block, each place in a
    file of its own, so that each place's download is its own row groups."""
    places: dict[str, list[dict[str, Any]]] = {}
    for name, (lon, lat) in (("w", WEST), ("e", EAST)):
        for n in range(40):
            x = lon + (n % 8) * 0.001
            y = lat + (n // 8) * 0.001
            places.setdefault(name, []).append(
                {"id": f"{name}-{n:03d}", "geometry": box(x, y, x + 0.0002, y + 0.0002)}
            )
    root = write_release(tmp_path_factory.mktemp("dense"), RELEASE, {"building": places["w"]})
    folder = root / RELEASE / "theme=buildings" / "type=building"
    write_type(folder / "part-1.parquet", "building", places["e"])
    return root


def test_dense_block_split(setup: dict[str, Any], dense: Path) -> None:
    """Scenario: Dense block split. A 10° block over the limit is planned as several pieces,
    together holding the same tiles, each within the limit; the computed download of each
    piece equals the bytes its fetch reads (row groups and footers)."""
    tiles = {tile_of_point(*WEST), tile_of_point(*EAST)}
    path = write_lines(setup["root"] / "tiles.txt", *(f"{s} {i} {j}" for s, i, j in tiles))
    bake = plan_bake_settings(setup["bake"].read_text(encoding="utf-8"), SETTINGS)
    footers = read_footers(setup["world"], RELEASE, str(dense), FetchSettings(), log=quiet)
    whole = footers.download(fetch_boxes(tiles, bake))
    halves = [footers.download(fetch_boxes([t], bake)) for t in tiles]
    assert max(halves) < whole
    limit = (max(halves) + whole) / 2
    settings = world_settings(
        tiles={"size_m": TILE_M}, land={"exclude": ["XEX"]}, pieces={"download_gb": limit / 1e9}
    )
    folder = plan(setup, Choice(tiles_file=path), settings=settings, source=dense)
    pieces = plan_tiles(folder)
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    assert len(pieces) >= 2
    assert set().union(*pieces.values()) == tiles
    assert sum(len(t) for t in pieces.values()) == len(tiles)
    for entry in held["pieces"]:
        assert entry["download_bytes"] <= limit and not entry["over_limit"]
        west, south, east, north = entry["block"]
        assert 130 <= west < east <= 140 and 30 <= south < north <= 40
    assert "over the download limit" not in (folder / SUMMARY).read_text(encoding="utf-8")
    # the computed download is what a fetch of the piece reads
    for entry in held["pieces"]:
        key = entry["key"]
        written = fetch(
            [tiles_area(key, pieces[key])],
            RELEASE,
            data_dir=setup["root"] / "fetched",
            source=str(dense),
            log=quiet,
            tiles=bake.tiles,
            unit_m=bake.unit_m,
        )
        manifest = json.loads((written[0] / "manifest.json").read_text(encoding="utf-8"))
        assert manifest["run"]["bytes_read"] == entry["download_bytes"], key


def test_smallest_block_over_the_limit(setup: dict[str, Any], dense: Path) -> None:
    """A 1° block still over the limit is kept and named in the summary."""
    tiles = {tile_of_point(*WEST), tile_of_point(*EAST)}
    path = write_lines(setup["root"] / "tiles.txt", *(f"{s} {i} {j}" for s, i, j in tiles))
    settings = world_settings(
        tiles={"size_m": TILE_M}, land={"exclude": ["XEX"]}, pieces={"download_gb": 1e-9}
    )
    folder = plan(setup, Choice(tiles_file=path), settings=settings, source=dense)
    held = json.loads((folder / PLAN).read_text(encoding="utf-8"))
    assert len(held["pieces"]) == 2
    text = (folder / SUMMARY).read_text(encoding="utf-8")
    assert "Pieces over the download limit" in text
    for entry in held["pieces"]:
        west, south, east, north = entry["block"]
        assert entry["over_limit"] and (east - west, north - south) == (1, 1)
        assert entry["key"] in text.split("Pieces over the download limit")[1].splitlines()[0]
