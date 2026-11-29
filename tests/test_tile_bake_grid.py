"""Grid tiles: areas baked on the world's strips of 1 degree into strip folders shared by
every area, on synthetic fetches."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from citybake.tiles.grid import strip_system
from citybake_cli.areas import area_from_mapping
from citybake_cli.main import main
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


def test_two_areas_in_one_strip(strip135: dict[str, Any]) -> None:
    """Scenario: Two areas in one strip."""
    assert run(strip135, "west") == 0
    assert run(strip135, "east") == 0
    folder = strip135["data"] / "baked" / "grid" / "135"
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    assert (index["mode"], index["strip"], index["size_m"]) == ("grid", 135, 1000.0)
    areas = index["city"]["areas"]
    assert sorted(areas) == ["east", "west"]
    listed = {(e["i"], e["j"]) for e in index["city"]["tiles"]}
    for key in ("west", "east"):
        own = {(i, j) for i, j in areas[key]["tiles"]}
        assert own and own <= listed
    assert len(listed) == len(areas["west"]["tiles"]) + len(areas["east"]["tiles"])
    for entry in index["city"]["tiles"]:
        assert (folder / entry["file"]).is_file() and (folder / entry["sources"]["file"]).is_file()
    for key in ("west", "east"):
        report = json.loads(
            (strip135["data"] / "baked" / "grid" / f"{key}.report.json").read_text("utf-8")
        )
        assert report["set"]["mode"] == "grid" and report["area"] == key
    assert not (strip135["data"] / "baked" / "grid" / ".east.partial").exists()


def test_notice_of_a_strip(strip135: dict[str, Any]) -> None:
    """Scenario: Notice of a strip."""
    assert run(strip135, "west") == 0
    folder = strip135["data"] / "baked" / "grid" / "135"
    first = (folder / "NOTICE.txt").read_text(encoding="utf-8")
    assert "Area west" in first and "Area east" not in first
    assert run(strip135, "east") == 0
    text = (folder / "NOTICE.txt").read_text(encoding="utf-8")
    assert "Area west" in text and "Area east" in text
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    features = 0
    for entry in index["city"]["tiles"]:
        city = read_city(folder / entry["file"])
        features += sum(layer.feature_count for layer in city.layers.values())
    counted = 0
    for line in text.splitlines():
        if line.startswith("  first source of: "):
            first_part = line.removeprefix("  first source of: ").split(";")[0]
            counted += sum(int(item.rsplit(" ", 1)[1]) for item in first_part.split(", "))
    assert counted == features > 0


def test_another_release_refused(
    strip135: dict[str, Any], capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Another release refused."""
    assert run(strip135, "west") == 0
    folder = strip135["data"] / "baked" / "grid" / "135"
    index_path = folder / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    index["city"]["release"] = "2026-11-18.0"  # as if the strip had been baked from it
    index_path.write_text(json.dumps(index), encoding="utf-8")
    before = hashes(strip135["data"] / "baked")
    capsys.readouterr()
    assert run(strip135, "east") == 1
    err = capsys.readouterr().err
    assert "strip 135" in err and "2026-11-18.0" in err and RELEASE in err
    assert str(folder) in err
    assert hashes(strip135["data"] / "baked") == before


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
