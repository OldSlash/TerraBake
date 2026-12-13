"""Optional field failures and atomic snapshots, with no external services."""

import json
from pathlib import Path
from typing import Any

import pytest
from tools.publish import pin, publish

from citybake_cli.bake import load_settings
from citybake_cli.errors import CliError
from citymap.extras import FIELDS, encode, read_extras
from citymap.writer import file_header, rewrite_header
from tile_bake_fixture import (
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    rich_rows,
    settings_file,
    write_area,
)


@pytest.fixture()
def game(tmp_path: Path) -> dict[str, Any]:
    a = area("demo", TOKYO, 2000)
    settings = settings_file(tmp_path / "bake.toml", extras=dict.fromkeys(FIELDS, True))
    rows = rich_rows(Place())
    rows["building"][0]["roof_shape"] = "gable"
    data = fetched(tmp_path, [a], rows)
    areas = write_area(tmp_path / "areas", a.key, f"anchor = {list(TOKYO)}\nsize_m=[2000,2000]\n")
    baked = tmp_path / "baked"
    bake_into(data, "demo", a, baked, load_settings(settings))
    return dict(area="demo", settings=settings, areas=areas, baked=baked)


def test_identity_and_selection(game):
    tiles = game["baked"] / "demo/tiles"
    f = tiles / "0_0.city.parquet"
    base = file_header(f.read_bytes())[0]
    source = tiles / "0_0.extras.parquet"
    data = source.read_bytes()
    result = read_extras(base, data)
    values = result["values"]
    assert values["places"] == []
    assert read_extras(base, data, [])["available"] == list(FIELDS)
    with pytest.raises(ValueError, match="mismatch"):
        read_extras({**base, "release": "stale"}, data)
    with pytest.raises(ValueError, match="mismatch"):
        read_extras({**base, "row_groups": []}, data)
    with pytest.raises(ValueError, match="mismatch"):
        read_extras(base, tiles / "-1_-1.extras.parquet")
    changed = bytearray(data)
    changed[result["groups"][0]["start"]] ^= 1
    read_extras(base, bytes(changed), ["places"])
    with pytest.raises(ValueError, match="checksum"):
        read_extras(base, bytes(changed))
    for bad in [{"street_names": [["a"], [99]]}, {"num_floors": [1] * 10}]:
        with pytest.raises(ValueError):
            read_extras(base, encode(base, bad, set(), 3))
    only = encode(base, {"num_floors": values["num_floors"]}, set(), 3)
    assert read_extras(base, only, ["num_floors", "roof_shape"])["available"] == ["num_floors"]


def test_publish_and_pin(tmp_path, game):
    root = tmp_path / "releases"
    before = hashes(game["baked"])
    first = publish(root, "one", **game)
    previous = hashes(first)
    assert pin(root, "one")["tiles"] == 4
    with pytest.raises(CliError, match="already"):
        publish(root, "one", **game)
    calls = iter([False, False, True])
    with pytest.raises(CliError, match="cancelled"):
        publish(root, "two", cancelled=lambda: next(calls), **game)
    assert list(root.iterdir()) == [first]
    second = publish(root, "two", **game)
    assert hashes(first) == previous and hashes(game["baked"]) == before
    assert pin(root, "one")["id"] == "one"
    manifest = second / "manifest.json"
    m = json.loads(manifest.read_bytes())
    m["optional"].append("unknown")
    manifest.write_text(json.dumps(m))
    assert pin(root, "two")["id"] == "two"
    m["required"].append("unknown")
    manifest.write_text(json.dumps(m))
    with pytest.raises(CliError, match="incompatible"):
        pin(root, "two")
    game["settings"] = settings_file(tmp_path / "off.toml")
    assert not list(publish(root, "base", **game).rglob("*.extras.parquet"))


def test_bad_stage(tmp_path, game):
    root = tmp_path / "releases"
    tiles = game["baked"] / "demo/tiles"

    def refuse():
        with pytest.raises(CliError):
            publish(root, "bad", **game)
        assert not list(root.iterdir())

    for suffix in ["sources.parquet", "extras.parquet", "city.parquet"]:
        f = tiles / ("0_0." + suffix)
        data = f.read_bytes()
        f.unlink()
        refuse()
        f.write_bytes(data[:-8])
        refuse()
        f.write_bytes(data)
    f = tiles / "0_0.city.parquet"
    data = f.read_bytes()
    changed = bytearray(data)
    changed[5] ^= 1
    f.write_bytes(changed)
    refuse()
    f.write_bytes(rewrite_header(data, {"release": "other"}))
    refuse()
    f.write_bytes(data)
    game["settings"] = settings_file(tmp_path / "changed.toml", format={"zstd_level": 1})
    refuse()


def test_place_owned_once_when_baked_separately(tmp_path):
    from citybake_cli.areas import area_from_mapping
    from tile_bake_fixture import source

    cfg = settings_file(tmp_path / "places.toml", tiles={"mode": "grid"}, extras={"places": True})
    settings = load_settings(cfg)
    p = Place((135.5, 0.0))
    rows = rich_rows(p)
    rows["place"] = [
        {"id": "shore", "geometry": p.point(0, 200), "basic_category": "cafe", "sources": source()}
    ]

    def selection(key, columns):
        return area_from_mapping(key, {"name": key, "tiles": [[135, i, 0] for i in columns]})

    both = selection("both", [-1, 0])
    data = fetched(tmp_path, [both], rows, settings)
    together = tmp_path / "joint"
    separate = tmp_path / "separate"
    bake_into(data, "both", both, together, settings)
    for key, i in (("east", 0), ("west", -1)):
        bake_into(data, "both", selection(key, [i]), separate, settings)

    for i in [-1, 0]:
        stem = Path("grid") / "135" / f"{i}_0.extras.parquet"
        assert (together / stem).read_bytes() == (separate / stem).read_bytes()
        h = file_header((together / stem.with_name(f"{i}_0.city.parquet")).read_bytes())[0]
        points = read_extras(h, together / stem)["values"]["places"]
        assert [v[:4] for v in points] == ([["shore", 0, 2000, "cafe"]] if i == 0 else [])
