"""The settings of the terrain fetch and bake, from `terrain.toml`, checked before any
network access: the grid, the requests and the providers in order."""

from __future__ import annotations

import math
import tomllib
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from citybake.settings import SettingInfo, SettingRule
from citybake_cli.errors import CliError

PROVIDER_NAMES = ("gsi", "mapterhorn")


@dataclass(frozen=True)
class Level:
    """One of GSI's elevation layers at the zoom it is fetched at."""

    layer: str
    zoom: int
    source: str


@dataclass(frozen=True)
class Provider:
    name: str
    boxes: tuple[tuple[float, float, float, float], ...]
    url: str
    levels: tuple[Level, ...] = ()
    zoom: int | None = None  # set by hand; None: the fetch chooses it
    max_zoom: int | None = None  # the finest zoom the provider serves
    min_zoom: int = 0
    coverage_index: str = ""
    version: str = ""

    def holds(self, box: tuple[float, float, float, float]) -> bool:
        """Whether one of the provider's boxes holds the whole of `box`."""
        west, south, east, north = box
        return any(
            w <= west and s <= south and east <= e and north <= n for w, s, e, n in self.boxes
        )

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"name": self.name, "boxes": [list(b) for b in self.boxes]}
        out["url"] = self.url
        if self.name == "gsi":
            out["levels"] = [
                {"layer": v.layer, "zoom": v.zoom, "source": v.source} for v in self.levels
            ]
        else:
            if self.zoom is not None:
                out["zoom"] = self.zoom
            if self.max_zoom is not None:
                out["max_zoom"] = self.max_zoom
            out.update(
                min_zoom=self.min_zoom,
                coverage_index=self.coverage_index,
                version=self.version,
            )
        return out


@dataclass(frozen=True)
class TerrainSettings:
    cell_m: float
    height_unit_m: float
    block_m: float
    zstd_level: int
    at_a_time: int
    timeout_s: float
    providers: tuple[Provider, ...] = field(default_factory=tuple)

    def grid(self) -> dict[str, Any]:
        """The grid settings, as written into the terrain file's header."""
        return {
            "cell_m": self.cell_m,
            "height_unit_m": self.height_unit_m,
            "block_m": self.block_m,
            "zstd_level": self.zstd_level,
        }

    def as_dict(self) -> dict[str, Any]:
        return {
            "grid": self.grid(),
            "requests": {"at_a_time": self.at_a_time, "timeout_s": self.timeout_s},
            "providers": [p.as_dict() for p in self.providers],
        }

    def provider_for(self, box: tuple[float, float, float, float]) -> Provider | None:
        return next((p for p in self.providers if p.holds(box)), None)


def _keys(table: Any, where: str, keys: tuple[str, ...]) -> Mapping[str, Any]:
    if not isinstance(table, dict):
        raise CliError(f"terrain settings: {where} is not a table")
    unknown = sorted(set(table) - set(keys))
    if unknown:
        raise CliError(f"terrain settings: unknown key {where}.{unknown[0]}")
    missing = [k for k in keys if k not in table]
    if missing:
        raise CliError(f"terrain settings: {where}.{missing[0]} is missing")
    return table


def _positive(value: Any, where: str) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise CliError(f"terrain settings: {where} is not a number")
    if value <= 0:
        raise CliError(f"terrain settings: {where} must be above 0")
    return float(value)


def _whole(value: Any, where: str, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise CliError(f"terrain settings: {where} must be a whole number from {low} to {high}")
    return value


def _text(value: Any, where: str) -> str:
    if not isinstance(value, str) or not value:
        raise CliError(f"terrain settings: {where} is not text")
    return value


def _boxes(value: Any, where: str) -> tuple[tuple[float, float, float, float], ...]:
    if not isinstance(value, list) or not value:
        raise CliError(f"terrain settings: {where} is not a list of boxes")
    out = []
    for index, box in enumerate(value):
        here = f"{where}[{index}]"
        if not isinstance(box, list) or len(box) != 4:
            raise CliError(f"terrain settings: {here} is not west, south, east, north")
        west, south, east, north = (float(_number(v, here)) for v in box)
        if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
            raise CliError(f"terrain settings: {here} is empty, inverted or out of range")
        out.append((west, south, east, north))
    return tuple(out)


def _number(value: Any, where: str) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise CliError(f"terrain settings: {where} is not a number")
    return float(value)


def _url(value: Any, where: str, fields: tuple[str, ...]) -> str:
    text = _text(value, where)
    for name in fields:
        if "{" + name + "}" not in text:
            raise CliError(f"terrain settings: {where} lacks {{{name}}}")
    return text


def _provider(table: Any, index: int) -> Provider:
    where = f"providers[{index}]"
    if not isinstance(table, dict) or table.get("name") not in PROVIDER_NAMES:
        raise CliError(f"terrain settings: {where}.name must be one of {', '.join(PROVIDER_NAMES)}")
    if table["name"] == "gsi":
        _keys(table, where, ("name", "boxes", "url", "levels"))
        levels = table["levels"]
        if not isinstance(levels, list) or not levels:
            raise CliError(f"terrain settings: {where}.levels is not a list of levels")
        parsed = []
        for number, level in enumerate(levels):
            here = f"{where}.levels[{number}]"
            _keys(level, here, ("layer", "zoom", "source"))
            parsed.append(
                Level(
                    _text(level["layer"], f"{here}.layer"),
                    _whole(level["zoom"], f"{here}.zoom", 0, 22),
                    _text(level["source"], f"{here}.source"),
                )
            )
        return Provider(
            name="gsi",
            boxes=_boxes(table["boxes"], f"{where}.boxes"),
            url=_url(table["url"], f"{where}.url", ("layer", "z", "x", "y")),
            levels=tuple(parsed),
        )
    required = ("name", "boxes", "url", "min_zoom", "coverage_index", "version")
    unknown = sorted(set(table) - set(required) - {"zoom", "max_zoom"})
    if unknown:
        raise CliError(f"terrain settings: unknown key {where}.{unknown[0]}")
    if "zoom" not in table and "max_zoom" not in table:
        raise CliError(
            f"terrain settings: {where} needs zoom (the zoom to fetch at) or max_zoom "
            "(the finest zoom the provider serves), or both"
        )
    _keys({k: table[k] for k in table if k in required}, where, required)
    min_zoom = _whole(table["min_zoom"], f"{where}.min_zoom", 12, 22)
    zoom = max_zoom = None
    if "zoom" in table:
        zoom = _whole(table["zoom"], f"{where}.zoom", min_zoom, 22)
    if "max_zoom" in table:
        max_zoom = _whole(table["max_zoom"], f"{where}.max_zoom", min_zoom, 22)
    return Provider(
        name="mapterhorn",
        boxes=_boxes(table["boxes"], f"{where}.boxes"),
        url=_url(table["url"], f"{where}.url", ("z", "x", "y")),
        zoom=zoom,
        max_zoom=max_zoom,
        min_zoom=min_zoom,
        coverage_index=_text(table["coverage_index"], f"{where}.coverage_index"),
        version=_text(table["version"], f"{where}.version"),
    )


def terrain_settings_from(data: Mapping[str, Any]) -> TerrainSettings:
    _keys(data, "file", ("grid", "requests", "providers"))
    grid = _keys(data["grid"], "grid", ("cell_m", "height_unit_m", "block_m", "zstd_level"))
    requests = _keys(data["requests"], "requests", ("at_a_time", "timeout_s"))
    cell = _positive(grid["cell_m"], "grid.cell_m")
    block = _positive(grid["block_m"], "grid.block_m")
    ratio = block / cell
    k = round(ratio) if math.isfinite(ratio) else 0  # a spacing too small to divide by
    if k < 1 or abs(k * cell - block) > 1e-9 * block:
        raise CliError(
            f"terrain settings: grid.block_m {block:g} is not a whole multiple of "
            f"grid.cell_m {cell:g}"
        )
    providers = data["providers"]
    if not isinstance(providers, list) or not providers:
        raise CliError("terrain settings: providers is not a list of providers")
    return TerrainSettings(
        cell_m=cell,
        height_unit_m=_positive(grid["height_unit_m"], "grid.height_unit_m"),
        block_m=block,
        zstd_level=_whole(grid["zstd_level"], "grid.zstd_level", 1, 19),
        at_a_time=_whole(requests["at_a_time"], "requests.at_a_time", 1, 32),
        timeout_s=_positive(requests["timeout_s"], "requests.timeout_s"),
        providers=tuple(_provider(p, i) for i, p in enumerate(providers)),
    )


REQUIRED: dict[str, Any] = {"when_left_out": None, "may_be_left_out": False}

# The description of every key of `terrain.toml` (`citybake.settings.SettingInfo`); every key
# is required.
TERRAIN_SETTINGS: tuple[SettingInfo, ...] = (
    SettingInfo(
        "grid.cell_m",
        "number",
        "distance between grid points, counted from the system's origin; the terrain fetch "
        "gives a recommended spacing per area, and a finer spacing is warned about, never "
        "refused",
        "m",
        minimum=0.0,
        minimum_open=True,
        in_header=True,
        **REQUIRED,
    ),
    SettingInfo(
        "grid.height_unit_m",
        "number",
        "heights are stored as whole multiples of this",
        "m",
        minimum=0.0,
        minimum_open=True,
        in_header=True,
        **REQUIRED,
    ),
    SettingInfo(
        "grid.block_m",
        "number",
        "edge of a square block of points of a joined terrain file",
        "m",
        minimum=0.0,
        minimum_open=True,
        in_header=True,
        **REQUIRED,
    ),
    SettingInfo(
        "grid.zstd_level",
        "whole",
        "zstd level of the terrain file",
        minimum=1,
        maximum=19,
        in_header=True,
        **REQUIRED,
    ),
    SettingInfo(
        "requests.at_a_time",
        "whole",
        "tile requests sent at the same time",
        minimum=1,
        maximum=32,
        **REQUIRED,
    ),
    SettingInfo(
        "requests.timeout_s",
        "number",
        "seconds before a request without an answer counts as a network error",
        "s",
        minimum=0.0,
        minimum_open=True,
        **REQUIRED,
    ),
    SettingInfo(
        "providers",
        "providers",
        "elevation providers in order: the first whose boxes hold an area's box is used",
        **REQUIRED,
    ),
)

TERRAIN_RULES: tuple[SettingRule, ...] = (
    SettingRule(
        ("grid.block_m", "grid.cell_m"), "the block edge must be a whole multiple of the spacing"
    ),
)


def load_terrain_settings(path: Path) -> TerrainSettings:
    """The checked settings of `path`, which must exist."""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise CliError(f"cannot read the terrain settings {path}: {error}") from error
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"{path} is not valid TOML: {error}") from error
    return terrain_settings_from(data)
