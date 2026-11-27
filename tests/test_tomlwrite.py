"""The writer of the TOML subset the project's files use (`citybake_cli.tomlwrite`)."""

from __future__ import annotations

import math
import tomllib
from pathlib import Path
from typing import Any

import pytest

from citybake_cli.errors import CliError
from citybake_cli.tomlwrite import checked_text, dumps, same, write_toml

REPO = Path(__file__).resolve().parents[1]


def round_trip(data: dict[str, Any]) -> dict[str, Any]:
    return tomllib.loads(checked_text(data))


@pytest.mark.parametrize("name", ["bake.toml", "fetch.toml", "terrain.toml"])
def test_shipped_settings_files(name: str) -> None:
    data = tomllib.loads((REPO / name).read_text(encoding="utf-8"))
    assert round_trip(data) == data
    assert tomllib.loads(dumps(data)) == data


@pytest.mark.parametrize("path", sorted((REPO / "areas").glob("*.toml")), ids=lambda p: p.stem)
def test_area_files(path: Path) -> None:
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    assert tomllib.loads(checked_text(data)) == data


def test_polygon_and_box_area() -> None:
    data = {
        "name": "Lisbon, the river front",
        "box": [-9.15, 38.70, -9.12, 38.72],
        "anchor": [-9.139, 38.722],
        "polygon": [[-9.15, 38.70], [-9.12, 38.70], [-9.135, 38.72], [-9.15, 38.70]],
    }
    assert tomllib.loads(checked_text(data)) == data


EVERY_KIND: dict[str, Any] = {
    "unset": ["bake.segments.road_classes"],
    "bake": {
        "format": {"unit_m": 0.1, "zstd_level": 19},
        "tiles": {"mode": "grid", "margin_m": 3000.0},
        "output": {"join": True},
        "segments": {"rail_classes": ["tram", "subway"]},
        "buildings": {"class_height_m": {"tower": 60.0, "living_street": 3.5}},
        "tool": {"source": 'a "quoted"\\ path\twith tab\nnewline \x01 Kamikōchi'},
    },
    "fetch": {"retries": {"pauses_s": [10, 30.5, 90]}},
    "terrain": {
        "providers": [
            {
                "name": "gsi",
                "boxes": [[122.0, 20.0, 154.0, 46.0]],
                "url": "https://example.test/{layer}/{z}/{x}/{y}.png",
                "levels": [
                    {"layer": "dem5a_png", "zoom": 15, "source": "gsi-dem5a"},
                    {"layer": "dem_png", "zoom": 14, "source": "gsi-dem10b"},
                ],
            },
            {"name": "mapterhorn", "boxes": [[-180.0, -85.0511, 180.0, 85.0511]], "zoom": 15},
        ]
    },
    "options": {"bake": {"workers": 8, "layers": ["buildings", "segments"]}},
    "odd key": {"with space": 1},
}


def test_every_kind() -> None:
    back = round_trip(EVERY_KIND)
    assert back == EVERY_KIND
    assert isinstance(back["fetch"]["retries"]["pauses_s"][0], int)
    assert isinstance(back["fetch"]["retries"]["pauses_s"][1], float)


@pytest.mark.parametrize(
    "number", [0.1, 1e-300, 5e-324, 1e16, -0.0, 2.5e-7, 123456789.123456, 3000.0, -71.06]
)
def test_floats_bit_for_bit(number: float) -> None:
    back = round_trip({"x": number})["x"]
    assert isinstance(back, float)
    assert back.hex() == number.hex()
    assert math.copysign(1.0, back) == math.copysign(1.0, number)


def test_kinds_kept_apart() -> None:
    assert not same(1, 1.0)
    assert not same(True, 1)
    assert not same(0.0, -0.0)
    assert same({"a": [1, 2.0]}, {"a": [1, 2.0]})


@pytest.mark.parametrize("value", [math.nan, math.inf, {1, 2}, object()])
def test_value_refused_before_anything_is_replaced(tmp_path: Path, value: Any) -> None:
    path = tmp_path / "kept.toml"
    path.write_text('name = "kept"\n', encoding="utf-8")
    with pytest.raises(CliError):
        write_toml(path, {"name": "new", "x": value})
    assert path.read_text(encoding="utf-8") == 'name = "kept"\n'
    assert sorted(p.name for p in tmp_path.iterdir()) == ["kept.toml"]


def test_written_with_a_header(tmp_path: Path) -> None:
    path = tmp_path / "sub" / "out.toml"
    write_toml(path, {"a": 1, "t": {"b": "c"}}, ["Written by a test."])
    text = path.read_text(encoding="utf-8")
    assert text.startswith("# Written by a test.\n")
    assert tomllib.loads(text) == {"a": 1, "t": {"b": "c"}}
    assert "\r" not in text
