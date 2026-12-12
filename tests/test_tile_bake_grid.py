"""Grid tiles: areas baked on the world's strips of 1 degree into strip folders shared by
every area, on synthetic fetches."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from citybake.tiles.grid import strip_system
from citybake_cli.areas import area_from_mapping
from citybake_cli.errors import CliError
from citybake_cli.main import main
from citybake_cli.tile_bake import same_but_seams
from citybake_cli.tile_set import tile_places
from citymap import read_city
from tile_bake_fixture import (
    RELEASE,
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    rich_rows,
    settings_file,
    shipped_settings,
    write_area,
)

GRID = {"mode": "grid"}
WEST = (135.3, 34.7)
EAST = (135.6, 34.7)
NEWER = "2099-02-01.0"


def renamed(rows: dict[str, list[dict[str, Any]]], prefix: str) -> dict[str, list[dict[str, Any]]]:
    """The rows with every id prefixed, so that two places do not share an id."""
    out: dict[str, list[dict[str, Any]]] = {}
    for name, entries in rows.items():
        out[name] = []
        for entry in entries:
            row = {**entry, "id": f"{prefix}{entry['id']}"}
            if row.get("connectors"):
                row["connectors"] = [
                    {**c, "connector_id": f"{prefix}{c['connector_id']}"} for c in row["connectors"]
                ]
            out[name].append(row)
    return out


@pytest.fixture
def strip135(tmp_path: Path) -> dict[str, Any]:
    """Two areas of 2 km in strip 135, fetched together for grid tiles."""
    settings = shipped_settings(tiles=GRID)
    rows = renamed(rich_rows(Place(WEST)), "w-")
    # only the east area's buildings name a second dataset
    rows["building"] = [b for b in rows["building"] if b["id"] != "w-b-ms-1"]
    for name, entries in renamed(rich_rows(Place(EAST)), "e-").items():
        rows.setdefault(name, []).extend(entries)
    areas = tmp_path / "areas"
    write_area(areas, "west", f"anchor = {list(WEST)}\nsize_m = [2000, 2000]\n")
    write_area(areas, "east", f"anchor = {list(EAST)}\nsize_m = [2000, 2000]\n")
    data = fetched(
        tmp_path, [area("west", WEST, 2000), area("east", EAST, 2000)], rows, settings=settings
    )
    path = settings_file(tmp_path / "bake.toml", tiles=GRID)
    return {"data": data, "areas": areas, "settings": path}


def run(setup: dict[str, Any], key: str) -> int:
    return main(
        ["bake", key, "--data-dir", str(setup["data"]), "--areas-dir", str(setup["areas"])]
        + ["--settings", str(setup["settings"])]
    )


def grid_dir(setup: dict[str, Any]) -> Path:
    return setup["data"] / "baked" / "grid"


def read_grid_set(folder: Path) -> dict[str, Any]:
    return json.loads((folder / "set.json").read_text(encoding="utf-8"))


def test_two_areas_in_one_strip(strip135: dict[str, Any]) -> None:
    """Scenario: Two areas in one strip."""
    root = grid_dir(strip135)
    folder = root / "135"
    assert run(strip135, "west") == 0
    west_tiles = set(tile_places(folder, "grid"))
    assert run(strip135, "east") == 0
    both = set(tile_places(folder, "grid"))
    assert west_tiles and west_tiles < both and len(both) > 2 * len(west_tiles) - 1
    for i, j in both:
        assert (folder / f"{i}_{j}.city.parquet").is_file()
        assert (folder / f"{i}_{j}.sources.parquet").is_file()
    # one set.json and one notice for all strips, none in a strip folder, no list of tiles
    assert (root / "set.json").is_file() and (root / "NOTICE.txt").is_file()
    assert sorted(p.name for p in folder.iterdir() if not p.name.endswith(".parquet")) == []
    assert not list((strip135["data"] / "baked").rglob("index.json"))
    held = read_grid_set(root)
    assert set(held) == {"mode", "size_m", "unit_m", "city"}
    assert (held["mode"], held["size_m"], held["unit_m"]) == ("grid", 1000.0, 0.1)
    assert set(held["city"]) == {"releases", "datasets"}
    assert held["city"]["releases"] == [RELEASE]
    assert set(held["city"]["datasets"]) == {"OpenStreetMap", "Microsoft ML Buildings"}
    text = (root / "set.json").read_text(encoding="utf-8")
    assert text == json.dumps(held, indent=1, ensure_ascii=False, sort_keys=True) + "\n"
    for word in ("system", "strip", "areas", "west", "east", "tiles", "sha256", "time"):
        assert word not in text, word
    for key in ("west", "east"):
        report = json.loads((root / f"{key}.report.json").read_text("utf-8"))
        assert report["set"]["mode"] == "grid" and report["area"] == key
    assert not (root / ".east.partial").exists()


def test_no_index_in_grid_mode(strip135: dict[str, Any]) -> None:
    """Scenario: No index. A grid bake writes no list of tiles, and no strip holds a notice."""
    assert run(strip135, "west") == 0
    baked = strip135["data"] / "baked"
    assert not list(baked.rglob("index*"))
    assert sorted(p.name for p in (baked / "grid").iterdir() if p.is_file()) == [
        "NOTICE.txt",
        "set.json",
        "west.report.json",
    ]


def test_notice_of_the_grid(strip135: dict[str, Any]) -> None:
    """Scenario: Second area; Notice of a strip. A dataset only the second area names joins
    the one notice beside the earlier ones, and the notice holds no count."""
    root = grid_dir(strip135)
    assert run(strip135, "west") == 0
    first = (root / "NOTICE.txt").read_text(encoding="utf-8")
    assert "OpenStreetMap (ODbL-1.0)" in first and "Microsoft ML Buildings" not in first
    assert run(strip135, "east") == 0
    text = (root / "NOTICE.txt").read_text(encoding="utf-8")
    assert "OpenStreetMap (ODbL-1.0)" in text and "Microsoft ML Buildings" in text
    assert f"release {RELEASE}" in text
    assert "https://opendatacommons.org/licenses/odbl/1-0/" in text
    assert not (root / "135" / "NOTICE.txt").exists()
    for word in ("first source of", "named by", "Tiles:", "Area west", "Area east", "tiles of"):
        assert word not in text, word
    held = read_grid_set(root)
    assert set(held["city"]["datasets"]) == {"OpenStreetMap", "Microsoft ML Buildings"}


def overlapping(tmp_path: Path) -> dict[str, Any]:
    """Two overlapping areas of 2 km in strip 135, 1 km apart, fetched for grid tiles."""
    settings = shipped_settings(tiles=GRID)
    place = Place(WEST)
    rows = renamed(rich_rows(place), "o-")
    other = place.at(1000, 0)
    first, second = area("first", WEST, 2000), area("second", other, 2000)
    data = fetched(tmp_path, [first, second], rows, settings=settings)
    return {"data": data, "settings": settings, "first": first, "second": second}


def test_two_areas_in_either_order(tmp_path: Path) -> None:
    """Scenario: Two areas in either order; Either order. The same tiles with the same
    SHA-256, and the same `set.json` and notice."""
    setup = overlapping(tmp_path)
    one, two = tmp_path / "one", tmp_path / "two"
    for baked, order in ((one, ("first", "second")), (two, ("second", "first"))):
        for key in order:
            bake_into(setup["data"], key, setup[key], baked, setup["settings"])
    left, right = hashes(one / "grid"), hashes(two / "grid")
    for name in list(left):
        if name.endswith(".report.json"):
            del left[name]
            del right[name]
    assert left == right
    assert {"set.json", "NOTICE.txt"} <= set(left)
    assert sum(1 for n in left if n.endswith(".city.parquet")) > 4


def tile_releases(folder: Path) -> dict[tuple[int, int], str]:
    return {
        (i, j): read_city(folder / f"{i}_{j}.city.parquet").header["release"]
        for i, j in tile_places(folder, "grid")
    }


def test_newer_release_replaces(strip135: dict[str, Any]) -> None:
    """Scenario: Newer release replaces. Every tile of the area carries the newer release,
    `set.json` lists both, and the bake does not stop."""
    assert run(strip135, "west") == 0
    root = grid_dir(strip135)
    folder = root / "135"
    before = tile_releases(folder)
    assert set(before.values()) == {RELEASE}
    rows = renamed(rich_rows(Place(WEST)), "w-")
    fetched(
        strip135["data"].parent,
        [area("west", WEST, 2000)],
        rows,
        settings=shipped_settings(tiles=GRID),
        release=NEWER,
    )
    assert run(strip135, "west") == 0
    after = tile_releases(folder)
    assert set(after) == set(before) and set(after.values()) == {NEWER}
    assert read_grid_set(root)["city"]["releases"] == [RELEASE, NEWER]
    assert f"releases {RELEASE}, {NEWER}" in (root / "NOTICE.txt").read_text(encoding="utf-8")


def test_a_tile_beside_an_older_one(strip135: dict[str, Any]) -> None:
    """Scenario: A tile beside an older one. A small area baked again from a newer release
    changes only its own tiles, but for the seams of their neighbours' headers."""
    assert run(strip135, "west") == 0
    folder = grid_dir(strip135) / "135"
    before = {p.name: p.read_bytes() for p in folder.glob("*.city.parquet")}
    small = area_from_mapping(
        "dot", {"name": "Dot", "anchor": list(WEST), "size_m": [300.0, 300.0]}
    )
    settings = shipped_settings(tiles=GRID)
    data = fetched(
        strip135["data"].parent,
        [small],
        renamed(rich_rows(Place(WEST)), "w-"),
        settings=settings,
        release=NEWER,
    )
    bake_into(data, "dot", small, strip135["data"] / "baked", settings)
    after = {p.name: p.read_bytes() for p in folder.glob("*.city.parquet")}
    assert set(after) == set(before)
    changed = [name for name in after if after[name] != before[name]]
    renewed = [n for n in after if read_city(folder / n).header["release"] == NEWER]
    assert 1 <= len(renewed) <= 4
    for name in changed:
        if name not in renewed:
            assert same_but_seams(before[name], after[name]), name
    assert set(renewed) <= set(changed)
    assert read_grid_set(grid_dir(strip135))["city"]["releases"] == [RELEASE, NEWER]


def test_same_inputs_other_bytes_stop(
    strip135: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Same tile from two bakes. A tile of the same release, settings and tool
    with other bytes stops the bake, naming the tile and both SHA-256, and writes nothing."""
    assert run(strip135, "west") == 0
    rows = renamed(rich_rows(Place(WEST)), "w-")
    for row in rows["building"]:
        if row["id"] == "w-b-osm-1":  # the same release, another outline
            row["geometry"] = Place(WEST).rect(100, 100, 150, 150)
    settings = shipped_settings(tiles=GRID)
    other = fetched(tmp_path / "other", [area("west", WEST, 2000)], rows, settings=settings)
    baked = strip135["data"] / "baked"
    before = hashes(baked)
    with pytest.raises(CliError) as caught:
        bake_into(other, "west", area("west", WEST, 2000), baked, settings)
    message = str(caught.value)
    assert "strip 135" in message and "SHA-256" in message and "same release" in message
    assert len(re.findall(r"[0-9a-f]{64}", message)) == 2
    assert hashes(baked) == before
    assert not (baked / "grid" / ".west.partial").exists()
    capsys.readouterr()


def test_strips_without_set_json_refused(
    strip135: dict[str, Any], capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Strips baked before. A grid folder whose strips hold tiles and has no
    `set.json` is refused before a raw row is read, and nothing is written."""
    assert run(strip135, "west") == 0
    root = grid_dir(strip135)
    (root / "set.json").unlink()
    baked = strip135["data"] / "baked"
    before = hashes(baked)
    capsys.readouterr()
    assert run(strip135, "east") == 1
    err = capsys.readouterr().err
    assert "empty folder" in err and "set.json" in err
    assert hashes(baked) == before
    assert not (root / ".east.partial").exists()


def test_another_tile_edge_refused(
    strip135: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: another tile edge than the grid's is refused naming both, writing nothing."""
    assert run(strip135, "west") == 0
    baked = strip135["data"] / "baked"
    before = hashes(baked)
    settings = settings_file(tmp_path / "half.toml", tiles={**GRID, "size_m": 500.0})
    capsys.readouterr()
    code = main(
        ["bake", "east", "--data-dir", str(strip135["data"]), "--areas-dir", str(strip135["areas"])]
        + ["--settings", str(settings)]
    )
    assert code == 1
    err = capsys.readouterr().err
    assert "tile edge" in err and "1000" in err and "500" in err
    assert hashes(baked) == before


def test_same_tiles_from_two_areas(tmp_path: Path) -> None:
    """Scenario: Same tiles from two areas."""
    settings = shipped_settings(tiles=GRID)
    large = area("six", TOKYO, 6000)
    place = Place()
    corners = [place.at(x, y) for x, y in ((0, -2500), (2500, 0), (0, 2500), (-2500, 0))]
    diamond = area_from_mapping(
        "diamond", {"name": "Diamond", "polygon": [list(c) for c in corners]}
    )
    data = fetched(tmp_path, [large], rich_rows(place), settings=settings)
    bake_into(data, "six", large, tmp_path / "large", settings)
    bake_into(data, "six", diamond, tmp_path / "diamond", settings)
    big = hashes(tmp_path / "large" / "grid", "*_*.*.parquet")
    small = hashes(tmp_path / "diamond" / "grid", "*_*.*.parquet")
    assert small and set(small) < set(big)
    assert all(big[name] == digest for name, digest in small.items())
    # baked into the same strip folder, the diamond finds its tiles there with equal bytes
    bake_into(data, "six", diamond, tmp_path / "large", settings)
    assert hashes(tmp_path / "large" / "grid", "*_*.*.parquet") == big


def test_same_graph_tiles_from_two_areas_and_chunks(tmp_path: Path) -> None:
    """Scenario: Same tile from two bakes (node numbers per tile)."""
    whole = shipped_settings(tiles=GRID, segments={"graph": True})
    one_by_one = shipped_settings(tiles={**GRID, "chunk": 1}, segments={"graph": True})
    large = area("six", TOKYO, 6000)
    place = Place()
    corners = [place.at(x, y) for x, y in ((0, -2500), (2500, 0), (0, 2500), (-2500, 0))]
    diamond = area_from_mapping(
        "diamond", {"name": "Diamond", "polygon": [list(c) for c in corners]}
    )
    data = fetched(tmp_path, [large], rich_rows(place), settings=whole)
    bake_into(data, "six", large, tmp_path / "large", whole)
    bake_into(data, "six", diamond, tmp_path / "diamond", one_by_one)
    big = hashes(tmp_path / "large" / "grid", "*_*.city.parquet")
    small = hashes(tmp_path / "diamond" / "grid", "*_*.city.parquet")
    assert small and set(small) < set(big)
    assert all(big[name] == digest for name, digest in small.items())
    with_nodes = 0
    for name in small:
        layer = read_city(tmp_path / "diamond" / "grid" / name).layers.get("segments")
        with_nodes += layer is not None and len(layer.lists["node"].values) > 0
    assert with_nodes > 0


def test_grid_area(tmp_path: Path) -> None:
    """Scenario: Grid area."""
    settings = shipped_settings(tiles=GRID)
    tokyo = area("tokyo", TOKYO, 10_000)
    data = fetched(tmp_path, [tokyo], rich_rows(Place()), settings=settings)
    baked, report = bake_into(data, "tokyo", tokyo, tmp_path / "baked", settings)
    assert sorted(p.name for p in baked.iterdir() if p.is_dir()) == ["139"]
    system = strip_system(139).system()
    files = sorted((baked / "139").glob("*.city.parquet"))
    assert len(files) == report["set"]["tiles"] > 100
    for path in files:
        header = read_city(path).header
        tile = header["tile"]
        assert (tile["mode"], tile["strip"], tile["size_m"]) == ("grid", 139, 1000.0)
        i, j = tile["i"], tile["j"]
        assert header["extent_m"] == [i * 1000.0, j * 1000.0, (i + 1) * 1000.0, (j + 1) * 1000.0]
        assert header["system"] == system
        assert "area" not in header
    assert (baked / "tokyo.report.json").is_file()
