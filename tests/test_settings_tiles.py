"""`[tiles]` and `[output]` of the bake settings: defaults, checks, the block edge when
joining, and the header form of the settings without the two tables."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path
from typing import Any

import pytest

from citybake.errors import CitybakeError
from citybake.settings import BakeSettings, OutputSettings, TileSettings
from citybake_cli.main import main

REPO = Path(__file__).resolve().parents[1]
MINIMAL: dict[str, Any] = {
    "tolerance_m": {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}
}


def shipped() -> dict[str, Any]:
    return tomllib.loads((REPO / "bake.toml").read_text(encoding="utf-8"))


def with_tables(**tables: dict[str, Any]) -> dict[str, Any]:
    data = shipped()
    for name, values in tables.items():
        data[name] = {**data.get(name, {}), **values}
    return data


def write_toml(path: Path, data: dict[str, Any]) -> Path:
    """A settings file: the shipped one with its tables replaced by `data`'s, written as
    TOML (the values here are numbers, strings, booleans and flat lists or tables)."""

    def value(v: Any) -> str:
        if isinstance(v, dict):
            return "{" + ", ".join(f"{k} = {value(x)}" for k, x in v.items()) + "}"  # pyright: ignore[reportUnknownVariableType]
        return json.dumps(v)

    lines: list[str] = []
    for table, entries in data.items():
        lines.append(f"[{table}]")
        lines += [f"{key} = {value(v)}" for key, v in entries.items()]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def fetch_with(tmp_path: Path, settings: Path) -> int:
    """`citybake fetch` with the given bake settings and an area file, where any network
    access would fail: the settings are checked first."""
    areas = tmp_path / "areas"
    areas.mkdir(exist_ok=True)
    (areas / "x.toml").write_text(
        'name = "X"\nanchor = [10.0, 20.0]\nsize_m = [1000, 1000]\n', encoding="utf-8"
    )
    return main(
        ["fetch", "x", "--bake-settings", str(settings)]
        + ["--catalog", str(tmp_path / "no-catalog.json"), "--source", str(tmp_path / "none")]
        + ["--areas-dir", str(areas), "--data-dir", str(tmp_path / "data")]
    )


def test_defaults() -> None:
    settings = BakeSettings.from_mapping(MINIMAL)
    assert settings.tiles == TileSettings()
    assert (settings.tiles.mode, settings.tiles.size_m) == ("point", 1000.0)
    assert (settings.tiles.margin_m, settings.tiles.chunk) == (3000.0, 8)
    assert settings.output == OutputSettings(join=False, keep_tiles=False)


def test_shipped_settings_hold_the_defaults() -> None:
    settings = BakeSettings.from_mapping(shipped())
    assert settings.tiles == TileSettings() and settings.output == OutputSettings()


def test_unknown_key(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    data = with_tables(tiles={"overlap_m": 50})
    with pytest.raises(CitybakeError, match=r"tiles\.overlap_m"):
        BakeSettings.from_mapping(data)
    assert fetch_with(tmp_path, write_toml(tmp_path / "bake.toml", data)) == 1
    assert "tiles.overlap_m" in capsys.readouterr().err
    assert not (tmp_path / "data").exists()


def test_chunk_not_whole(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    data = with_tables(tiles={"chunk": 2.5})
    with pytest.raises(CitybakeError, match=r"tiles\.chunk"):
        BakeSettings.from_mapping(data)
    assert fetch_with(tmp_path, write_toml(tmp_path / "bake.toml", data)) == 1
    assert "tiles.chunk" in capsys.readouterr().err
    assert not (tmp_path / "data").exists()


def test_tiles_by_default() -> None:
    # The bake writes the tile set and no joined file unless [output] join says so.
    output = BakeSettings.from_mapping(shipped()).output
    assert output.join is False and output.keep_tiles is False


def test_block_edge_not_a_whole_number_of_tiles(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    data = with_tables(output={"join": True}, format={"block_m": 2000.0}, tiles={"size_m": 1500.0})
    with pytest.raises(CitybakeError, match=r"format\.block_m.*tiles\.size_m"):
        BakeSettings.from_mapping(data)
    assert fetch_with(tmp_path, write_toml(tmp_path / "bake.toml", data)) == 1
    err = capsys.readouterr().err
    assert "format.block_m" in err and "tiles.size_m" in err
    # without joining the same edges are accepted, and a whole number of tiles always
    BakeSettings.from_mapping(with_tables(format={"block_m": 2000.0}, tiles={"size_m": 1500.0}))
    BakeSettings.from_mapping(
        with_tables(output={"join": True}, format={"block_m": 3000.0}, tiles={"size_m": 1500.0})
    )


@pytest.mark.parametrize(
    ("tables", "key"),
    [
        ({"tiles": {"mode": "strip"}}, "tiles.mode"),
        ({"tiles": {"size_m": 0}}, "tiles.size_m"),
        ({"tiles": {"size_m": -1000}}, "tiles.size_m"),
        ({"tiles": {"size_m": 1000.05}}, "tiles.size_m"),
        ({"tiles": {"size_m": "1000"}}, "tiles.size_m"),
        ({"tiles": {"margin_m": -1}}, "tiles.margin_m"),
        ({"tiles": {"chunk": 0}}, "tiles.chunk"),
        ({"tiles": {"chunk": True}}, "tiles.chunk"),
        ({"output": {"join": "yes"}}, "output.join"),
        ({"output": {"keep_tiles": 1}}, "output.keep_tiles"),
        ({"output": {"joined": True}}, "output.joined"),
    ],
)
def test_bad_tile_or_output_setting_names_the_key(tables: dict[str, Any], key: str) -> None:
    with pytest.raises(CitybakeError, match=key.replace(".", r"\.")):
        BakeSettings.from_mapping(with_tables(**tables))


def test_graph_named_in_the_header_only_when_on() -> None:
    off = BakeSettings.from_mapping(shipped())
    assert off.segments.graph is False
    assert "graph" not in off.header_dict()["segments"]
    assert set(off.header_dict()["segments"]) == {"road_classes", "rail_classes"}
    on = BakeSettings.from_mapping(with_tables(segments={"graph": True}))
    assert on.segments.graph is True
    assert on.header_dict()["segments"]["graph"] is True
    unchanged = {k: v for k, v in on.header_dict()["segments"].items() if k != "graph"}
    assert unchanged == off.header_dict()["segments"]
    explicit_off = BakeSettings.from_mapping(with_tables(segments={"graph": False}))
    assert explicit_off.header_dict() == off.header_dict()


@pytest.mark.parametrize("value", ["yes", 1, 0])
def test_graph_must_be_a_boolean(value: Any) -> None:
    with pytest.raises(CitybakeError, match=r"segments\.graph"):
        BakeSettings.from_mapping(with_tables(segments={"graph": value}))


def test_header_settings_without_tiles_and_output() -> None:
    settings = BakeSettings.from_mapping(
        with_tables(tiles={"margin_m": 6000.0, "chunk": 2}, output={"join": True})
    )
    full = settings.as_dict()
    assert full["tiles"] == {"mode": "point", "size_m": 1000.0, "margin_m": 6000.0, "chunk": 2}
    assert full["output"] == {"join": True, "keep_tiles": False}
    header = settings.header_dict()
    assert "tiles" not in header and "output" not in header
    assert header == {k: v for k, v in full.items() if k not in ("tiles", "output", "extras")}
    text = json.dumps(header)
    assert "margin" not in text and "chunk" not in text and "join" not in text


def test_extras_are_independent() -> None:
    from citybake.settings import EXTRAS

    base = BakeSettings.from_mapping(with_tables())
    assert not base.extras
    for key in EXTRAS:
        s = BakeSettings.from_mapping(with_tables(extras={key: True}))
        assert s.extras == (key,) and s.header_dict() == base.header_dict()
        assert BakeSettings.from_mapping(with_tables(extras=s.as_dict()["extras"])) == s
        with pytest.raises(CitybakeError, match=key):
            BakeSettings.from_mapping(with_tables(extras={key: 1}))


def test_shipped_settings_load_with_the_native_only_keys() -> None:
    from citybake.settings import EXTRAS, NATIVE_EXTRAS, check_reference_extras

    data = shipped()
    assert list(data["extras"]) == list(EXTRAS)
    assert set(NATIVE_EXTRAS) < set(EXTRAS)
    settings = BakeSettings.from_mapping(data)
    assert settings.extras == ()
    check_reference_extras(settings)
    # off, a field only the native baker bakes is not named in the notice's settings
    assert list(settings.as_dict()["extras"]) == [k for k in EXTRAS if k not in NATIVE_EXTRAS]
    with_one = BakeSettings.from_mapping(with_tables(extras={"street_names": True}))
    assert with_one.as_dict()["extras"] == {
        "street_names": True,
        "places": False,
        "roof_shape": False,
        "facade_material": False,
        "num_floors": False,
    }


def test_native_only_key_on_is_read_and_refused_for_a_bake() -> None:
    from citybake.settings import NATIVE_EXTRAS, check_reference_extras

    for key in NATIVE_EXTRAS:
        settings = BakeSettings.from_mapping(with_tables(extras={key: True}))
        assert settings.extras == (key,)
        assert settings.as_dict()["extras"][key] is True
        with pytest.raises(CitybakeError, match=rf"extras\.{key} is on.*native baker"):
            check_reference_extras(settings)
    both = BakeSettings.from_mapping(with_tables(extras=dict.fromkeys(NATIVE_EXTRAS[:2], True)))
    with pytest.raises(
        CitybakeError, match=r"extras\.building_names and extras\.speed_limits are on"
    ):
        check_reference_extras(both)
