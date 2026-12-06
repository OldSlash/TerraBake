"""The `[infrastructure]` settings (`bake-infrastructure`): the types chosen, the tolerance,
and what the header holds."""

from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Any

import pytest

from citybake import CitybakeError
from citybake.layers import LAYERS, default_layers
from citybake.settings import BAKE_SETTINGS, BakeSettings
from citymap.schema import INFRASTRUCTURE_TYPES

REPO = Path(__file__).resolve().parents[1]


def shipped() -> dict[str, Any]:
    return tomllib.loads((REPO / "bake.toml").read_text(encoding="utf-8"))


def with_table(table: dict[str, Any] | None) -> BakeSettings:
    data = shipped()
    data.pop("infrastructure", None)
    if table is not None:
        data["infrastructure"] = table
    return BakeSettings.from_mapping(data)


def test_left_out_means_no_types_and_no_trace_in_the_header() -> None:
    settings = with_table(None)
    assert settings.infrastructure.types == ()
    assert "infrastructure" not in settings.header_dict()
    assert "infrastructure" not in settings.as_dict()
    assert "infrastructure" not in default_layers(settings)
    assert "infrastructure" in LAYERS


def test_empty_list_is_the_same_as_left_out() -> None:
    settings = with_table({"types": []})
    assert settings.infrastructure.types == ()
    assert settings.header_dict() == with_table(None).header_dict()
    # a tolerance without types is accepted and not written
    assert "infrastructure" not in with_table({"tolerance_m": 2.0}).header_dict()


def test_two_types_are_held_in_the_order_of_the_names() -> None:
    settings = with_table({"types": ["power", "pier"]})
    assert settings.infrastructure.types == ("pier", "power")
    assert settings.header_dict()["infrastructure"] == {
        "types": ["pier", "power"],
        "tolerance_m": 0.5,
    }
    assert "infrastructure" in default_layers(settings)


def test_tolerance_goes_with_the_types() -> None:
    settings = with_table({"types": ["bridge"], "tolerance_m": 1.5})
    assert settings.header_dict()["infrastructure"] == {"types": ["bridge"], "tolerance_m": 1.5}
    # the other tolerances are not touched by it
    assert settings.header_dict()["tolerance_m"] == with_table(None).header_dict()["tolerance_m"]


def test_unknown_type_is_refused_naming_it_and_the_setting() -> None:
    with pytest.raises(CitybakeError, match="infrastructure.types") as error:
        with_table({"types": ["bridges"]})
    assert "'bridges'" in str(error.value)


def test_tolerance_below_zero_is_refused() -> None:
    with pytest.raises(CitybakeError, match="infrastructure.tolerance_m"):
        with_table({"types": ["bridge"], "tolerance_m": -0.1})
    assert with_table({"types": ["bridge"], "tolerance_m": 0.0}).infrastructure.tolerance_m == 0.0


def test_wrong_shapes_are_refused() -> None:
    with pytest.raises(CitybakeError, match="list of type names"):
        with_table({"types": "bridge"})
    with pytest.raises(CitybakeError, match="list of type names"):
        with_table({"types": [3]})
    with pytest.raises(CitybakeError, match="unknown keys in infrastructure"):
        with_table({"type": ["bridge"]})


def test_every_type_is_accepted_and_described_as_a_box() -> None:
    assert len(INFRASTRUCTURE_TYPES) == 18
    assert with_table({"types": list(INFRASTRUCTURE_TYPES)}).infrastructure.types == (
        INFRASTRUCTURE_TYPES
    )
    info = next(i for i in BAKE_SETTINGS if i.path == "infrastructure.types")
    assert info.kind == "names" and info.choices == INFRASTRUCTURE_TYPES
    assert info.when_left_out == [] and info.in_header


def test_the_shipped_file_names_every_type_in_a_comment_and_chooses_none() -> None:
    text = (REPO / "bake.toml").read_text(encoding="utf-8")
    assert "# [infrastructure]" in text
    assert all(f'"{name}"' in text for name in INFRASTRUCTURE_TYPES)
    assert "infrastructure" not in shipped()
