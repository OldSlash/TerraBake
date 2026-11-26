"""Synthetic fetches for the tile bake: features given in metres from an anchor (Tokyo's by
default), written as a release, fetched into a temporary folder and baked through the
command or the library entry `citybake_cli.tile_bake.bake_area`. No real map data."""

from __future__ import annotations

import hashlib
import json
import tomllib
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import numpy as np
from shapely.geometry import LineString, Point, Polygon

from citybake.projection import TransverseMercator
from citybake.settings import BakeSettings
from citybake_cli.areas import Area, area_from_mapping
from citybake_cli.bake import load_attribution
from citybake_cli.fetch import fetch, latest_fetch
from citybake_cli.tile_bake import bake_area
from overture_fixture import osm_source, write_release

REPO = Path(__file__).resolve().parents[1]
RELEASE = "2099-01-01.0"
TOKYO = (139.753, 35.685)


class Place:
    """Shapes given in metres from an anchor, in degrees."""

    def __init__(self, anchor: tuple[float, float] = TOKYO) -> None:
        self.anchor = anchor
        self.tm = TransverseMercator(*anchor)

    def at(self, x: float, y: float) -> tuple[float, float]:
        lon, lat = self.tm.inverse(np.array([x]), np.array([y]))
        return float(lon[0]), float(lat[0])

    def line(self, *points: tuple[float, float]) -> LineString:
        return LineString([self.at(x, y) for x, y in points])

    def rect(self, x0: float, y0: float, x1: float, y1: float) -> Polygon:
        return Polygon([self.at(x0, y0), self.at(x1, y0), self.at(x1, y1), self.at(x0, y1)])

    def point(self, x: float, y: float) -> Point:
        return Point(self.at(x, y))


def source(dataset: str = "OpenStreetMap", record: str = "w1@1") -> list[dict[str, Any]]:
    entry = osm_source(record)
    entry[0]["dataset"] = dataset
    return entry


def connectors(*pairs: tuple[str, float]) -> list[dict[str, Any]]:
    return [{"connector_id": c, "at": a} for c, a in pairs]


def road(
    identifier: str,
    geometry: LineString,
    cls: str = "primary",
    links: Sequence[tuple[str, float]] = (),
    **extra: Any,
) -> dict[str, Any]:
    return {
        "id": identifier,
        "geometry": geometry,
        "subtype": "road",
        "class": cls,
        "connectors": connectors(*links) if links else None,
        "sources": source(record=identifier),
        **extra,
    }


def rich_rows(place: Place) -> dict[str, list[dict[str, Any]]]:
    """Roads, a viaduct, a steep ramp, a lake, a river, a park, land use, a wall, a crossing,
    a tree and buildings around the anchor, across tile and chunk borders of 1 km tiles."""
    p = place
    bridge = [{"values": ["is_bridge"], "between": None}]
    tunnel = [{"values": ["is_tunnel"], "between": None}]
    return {
        "building": [
            {"id": "b-osm-1", "geometry": p.rect(100, 100, 120, 120), "sources": source()},
            {
                "id": "b-ms-1",
                "geometry": p.rect(300, 100, 320, 120),
                "sources": source("Microsoft ML Buildings"),
            },
            {"id": "b-osm-2", "geometry": p.rect(-900, 100, -880, 120), "sources": source()},
            # 1 277 m long, its box centre in tile (1, 2), reaching 377 m past its east border
            {"id": "b-long", "geometry": p.rect(1100, 2100, 2377, 2110), "sources": source()},
            # 12 m² across the border x = -2000: kept whole, in the tile of its box centre
            {"id": "b-split", "geometry": p.rect(-2002, 3000, -1998, 3003), "sources": source()},
            # 6 m²: below the minimum area
            {"id": "b-tiny", "geometry": p.rect(-1500, 3000, -1497, 3002), "sources": source()},
            # across the chunk border x = 0
            {"id": "b-chunk", "geometry": p.rect(-15, 2500, 25, 2540), "sources": source()},
        ],
        "segment": [
            road("s-road", p.line((-2500, 500), (2500, 500))),
            road("s-app-w", p.line((-1500, 1500), (-300, 1500)), links=[("v1", 1.0)]),
            road(
                "s-viaduct",
                p.line((-300, 1500), (300, 1500)),
                links=[("v1", 0.0), ("v2", 1.0)],
                road_flags=bridge,
                level_rules=[{"value": 1, "between": None}],
            ),
            road("s-app-e", p.line((300, 1500), (1500, 1500)), links=[("v2", 0.0)]),
            # a junction 20 m before a tunnel portal: a ramp steeper than allowed, across x = 0
            road("s-r1", p.line((-390, -1500), (-10, -1500)), links=[("j", 1.0)]),
            road("s-r2", p.line((-10, -1500), (10, -1500)), links=[("j", 0.0), ("t", 1.0)]),
            road("s-r3", p.line((-10, -1600), (-9.5, -1600)), links=[("j", 1.0)]),
            road(
                "s-r4",
                p.line((10, -1500), (410, -1500)),
                links=[("t", 0.0)],
                road_flags=tunnel,
                level_rules=[{"value": -1, "between": None}],
            ),
            {
                "id": "s-ferry",
                "geometry": p.line((-3000, -3000), (-2000, -3000)),
                "subtype": "water",
                "sources": source(),
            },
        ],
        "water": [
            # a lake on the corner of four tiles and of four chunks
            {
                "id": "w-lake",
                "geometry": p.rect(-300, -300, 300, 300),
                "subtype": "lake",
                "class": "lake",
                "sources": source(),
            },
            {
                "id": "w-river",
                "geometry": p.line(
                    (-2500, -2500), (-2000, -2450), (-1500, -2520), (-500, -2430), (500, -2400)
                ),
                "subtype": "river",
                "class": "river",
                "sources": source(),
            },
            {
                "id": "w-label",
                "geometry": p.point(0, -2000),
                "subtype": "physical",
                "sources": source(),
            },
        ],
        "land_use": [
            {
                "id": "lu-park",
                "geometry": p.rect(1800, -800, 2600, -200),
                "subtype": "park",
                "class": "park",
                "sources": source(),
            },
            {
                "id": "lu-homes",
                "geometry": p.rect(-2600, 1800, -1800, 2600),
                "subtype": "residential",
                "class": "residential",
                "sources": source(),
            },
        ],
        "land": [
            {"id": "t-1", "geometry": p.point(-1200, -700), "subtype": "tree", "sources": source()},
        ],
        "infrastructure": [
            {
                "id": "i-wall",
                "geometry": p.line((-100, -3500), (100, -3500)),
                "subtype": "barrier",
                "class": "wall",
                "sources": source(),
            },
            {
                "id": "i-crossing",
                "geometry": p.point(700, 500),
                "subtype": "transportation",
                "class": "crossing",
                "source_tags": {"crossing:markings": "zebra"},
                "sources": source(),
            },
        ],
    }


def shipped_settings(**tables: dict[str, Any]) -> BakeSettings:
    """The shipped `bake.toml` with the given tables merged over it."""
    data = tomllib.loads((REPO / "bake.toml").read_text(encoding="utf-8"))
    for name, values in tables.items():
        data[name] = {**data.get(name, {}), **values}
    return BakeSettings.from_mapping(data)


def settings_file(path: Path, **tables: dict[str, Any]) -> Path:
    """The shipped `bake.toml` with the given keys of its tables replaced, as a file; every
    key given must be in the shipped file."""
    out: list[str] = []
    table = ""
    for line in (REPO / "bake.toml").read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped.startswith("["):
            table = stripped.strip("[]")
        elif "=" in stripped and not stripped.startswith("#"):
            key = stripped.split("=", 1)[0].strip()
            if key in tables.get(table, {}):
                line = f"{key} = {json.dumps(tables[table][key])}"
        out.append(line)
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    return path


def area(key: str, anchor: tuple[float, float], size_m: float, name: str = "") -> Area:
    return area_from_mapping(
        key, {"name": name or key, "anchor": list(anchor), "size_m": [size_m, size_m]}
    )


def write_area(folder: Path, key: str, text: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{key}.toml").write_text(f'name = "{key}"\n' + text, encoding="utf-8")
    return folder


def fetched(
    root: Path,
    areas: Sequence[Area],
    rows: dict[str, list[dict[str, Any]]],
    settings: BakeSettings | None = None,
    margin_m: float | None = None,
    release: str = RELEASE,
) -> Path:
    """Write a release of the rows, fetch the areas from it into `root/data`, return the
    data folder."""
    settings = settings or shipped_settings()
    source = write_release(root / "bucket", release, rows)
    data = root / "data"
    fetch(
        list(areas),
        release,
        data_dir=data,
        source=str(source),
        log=lambda _: None,
        tiles=settings.tiles,
        unit_m=settings.unit_m,
        margin_m=margin_m,
    )
    return data


def bake_into(
    data: Path,
    fetch_key: str,
    the_area: Area,
    baked: Path,
    settings: BakeSettings | None = None,
    write_ids: bool = False,
    layers: Sequence[str] | None = None,
) -> tuple[Path, dict[str, Any]]:
    """Bake an area from the fetch of `fetch_key` into `baked` through the library entry."""
    table, attribution = load_attribution()
    return bake_area(
        the_area,
        latest_fetch(data, fetch_key),
        baked,
        settings or shipped_settings(),
        table,
        attribution,
        layers=layers,
        write_ids=write_ids,
        log=lambda _: None,
    )


def hashes(folder: Path, pattern: str = "*") -> dict[str, str]:
    """The SHA-256 of every file under a folder matching the pattern, by relative path."""
    return {
        p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(folder.rglob(pattern))
        if p.is_file()
    }
