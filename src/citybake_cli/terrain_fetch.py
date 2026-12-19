"""`citybake fetch-terrain`: the elevation tiles over each area's fetched region from the
provider the region falls in, kept as received with a manifest, so that the terrain bake
needs no network.

The fetched region covers the terrain tiles the bake bakes: the area's tiles by the city
bake's rule and the `[tiles]` settings of `bake.toml`, per tile the box in degrees of its
border points at the grid spacing, widened by the sampling margin; the manifest names the
tiles it covers. A fetch of the same day is skipped only when it covers them.

Each area is written into `data/raw/<area>/terrain/.<date>.partial/` and renamed to
`<date>/` (the day of the fetch in UTC) when every tile and the manifest are written; on
any error the partial folder is removed. A tile the server answers with 404 is recorded
as absent. Requests that fail with a timeout, a reset connection, HTTP 429 or 5xx are
retried after the pauses of `[retries]` in fetch.toml.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import shutil
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from citybake.settings import TileSettings
from citybake.terrain import metres_per_degree, tile_range
from citybake.terrain_spacing import (
    GSI_TILE_PX,
    MAPTERHORN_TILE_PX,
    chosen_zoom,
    data_resolution_m,
    nearest_equator,
    pixel_m,
    recommended_spacing_m,
)
from citybake.tiles.grid import TileGrid
from citybake_cli import __version__ as tool_version
from citybake_cli.areas import Area, area_tiles
from citybake_cli.errors import CliError
from citybake_cli.pmtiles import PMTiles
from citybake_cli.retries import FetchSettings, with_retries
from citybake_cli.terrain_settings import Provider, TerrainSettings
from citymap.errors import CitymapError
from citymap.terrain import tile_points

USER_AGENT = f"citybake/{tool_version}"


@dataclass(frozen=True)
class Reply:
    status: int  # 200 or 404
    body: bytes
    etag: str | None
    last_modified: str | None


Getter = Callable[[str, float], Reply]


def http_get(url: str, timeout_s: float) -> Reply:
    """One GET with the tool's User-Agent and nothing else that identifies anyone. A 404
    comes back as a reply; any other HTTP error is raised."""
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(request, timeout=timeout_s) as response:  # noqa: S310
            return Reply(
                response.status,
                response.read(),
                response.headers.get("ETag"),
                response.headers.get("Last-Modified"),
            )
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return Reply(404, b"", None, None)
        raise


def margin_m(settings: TerrainSettings) -> float:
    """How far past the box tiles are fetched: the grid's last points lie up to one
    spacing past the box, and bilinear sampling needs the pixel beyond them."""
    return max(50.0, 3 * settings.cell_m)


@dataclass(frozen=True)
class Wanted:
    level: str  # GSI layer, or "mapterhorn"
    zoom: int
    x: int
    y: int
    url: str

    @property
    def file(self) -> str:
        suffix = self.url.rsplit(".", 1)[-1]
        return f"tiles/{self.level}/{self.zoom}/{self.x}/{self.y}.{suffix}"


class _Run:
    """The requests of one area: sent a few at a time, each retried on network errors."""

    def __init__(
        self,
        folder: Path,
        settings: TerrainSettings,
        fetch_settings: FetchSettings,
        get: Getter,
        sleep: Callable[[float], None] | None,
        log: Callable[[str], None],
    ) -> None:
        self.folder = folder
        self.settings = settings
        self.fetch_settings = fetch_settings
        self.get = get
        self.sleep = sleep
        self.log = log
        self.retries: list[dict[str, Any]] = []
        self.requests = 0

    def one(self, url: str, what: str) -> Reply:
        self.requests += 1
        try:
            return with_retries(
                lambda: self.get(url, self.settings.timeout_s),
                what,
                self.fetch_settings.type_retries,
                self.fetch_settings,
                record=self.retries,
                sleep=self.sleep,
                log=self.log,
            )
        except urllib.error.HTTPError as error:
            raise CliError(f"{what}: HTTP {error.code} from {url}") from error
        except OSError as error:
            raise CliError(f"{what}: {error} ({url})") from error

    def tiles(self, wanted: Iterable[Wanted]) -> tuple[list[dict[str, Any]], list[Wanted]]:
        """Fetch tiles; return the stored ones as manifest entries and the absent ones."""
        items = sorted(set(wanted), key=lambda w: (w.level, w.zoom, w.x, w.y))

        def fetch(item: Wanted) -> tuple[Wanted, Reply]:
            what = f"tile {item.level} {item.zoom}/{item.x}/{item.y}"
            return item, self.one(item.url, what)

        stored: list[dict[str, Any]] = []
        absent: list[Wanted] = []
        with ThreadPoolExecutor(max_workers=self.settings.at_a_time) as pool:
            for item, reply in pool.map(fetch, items):
                if reply.status == 404:
                    absent.append(item)
                    continue
                path = self.folder / item.file
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(reply.body)
                stored.append(
                    {
                        "level": item.level,
                        "zoom": item.zoom,
                        "x": item.x,
                        "y": item.y,
                        "file": item.file,
                        "bytes": len(reply.body),
                        "sha256": hashlib.sha256(reply.body).hexdigest(),
                        "etag": reply.etag,
                        "last_modified": reply.last_modified,
                    }
                )
        return stored, absent


def area_box(area: Area) -> tuple[float, float, float, float]:
    west, south, east, north = area.box.as_list()
    return west, south, east, north


Box4 = tuple[float, float, float, float]


@dataclass(frozen=True)
class Region:
    """The fetched region of an area: per terrain tile the box in degrees of its border
    points at the grid spacing (not yet widened by the sampling margin), the tiles as the
    manifest names them, and the box of the whole region with the margin."""

    boxes: tuple[Box4, ...]
    tiles: dict[str, Any]
    margin_m: float

    def box(self) -> Box4:
        """The box of the region widened by the sampling margin."""
        west = min(b[0] for b in self.boxes)
        south = min(b[1] for b in self.boxes)
        east = max(b[2] for b in self.boxes)
        north = max(b[3] for b in self.boxes)
        m_x, m_y = metres_per_degree((south + north) / 2)
        return (
            west - self.margin_m / m_x,
            south - self.margin_m / m_y,
            east + self.margin_m / m_x,
            north + self.margin_m / m_y,
        )

    def tiles_at(self, zoom: int) -> list[tuple[int, int]]:
        """The elevation tiles of a zoom over the region: the union over the terrain tiles."""
        found: set[tuple[int, int]] = set()
        for box in self.boxes:
            x0, x1, y0, y1 = tile_range(box, zoom, self.margin_m)
            found.update((x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1))
        return sorted(found, key=lambda t: (t[1], t[0]))


def tile_border_box(grid: TileGrid, i: int, j: int, cell_m: float) -> Box4:
    """The box in degrees of a tile's border points at the grid spacing."""
    k = tile_points(float(grid.size_m), cell_m)
    steps = np.arange(k + 1, dtype=np.int64)
    ii = np.concatenate(
        [i * k + steps, np.full(k + 1, (i + 1) * k), i * k + steps, np.full(k + 1, i * k)]
    )
    jj = np.concatenate(
        [np.full(k + 1, j * k), j * k + steps, np.full(k + 1, (j + 1) * k), j * k + steps]
    )
    lon, lat = grid.tm.inverse(ii.astype(np.float64) * cell_m, jj.astype(np.float64) * cell_m)
    return float(lon.min()), float(lat.min()), float(lon.max()), float(lat.max())


def fetched_region(
    area: Area, tiles: TileSettings, unit_m: float, settings: TerrainSettings
) -> Region:
    """The region a terrain fetch covers for an area: its tiles by the city bake's rule."""
    try:
        tile_points(float(tiles.size_m), settings.cell_m)
    except CitymapError as error:
        raise CliError(
            f"terrain settings: grid.cell_m {settings.cell_m:g} m does not divide the tile edge "
            f"tiles.size_m {tiles.size_m:g} m"
        ) from error
    found = area_tiles(area, tiles, unit_m)
    boxes: list[Box4] = []
    grids: list[dict[str, Any]] = []
    for grid, cells in found:
        boxes += [tile_border_box(grid, i, j, settings.cell_m) for i, j in cells]
        entry: dict[str, Any] = {"system": grid.system()}
        if grid.mode == "grid":
            entry["strip"] = int(grid.strip)  # pyright: ignore[reportArgumentType]
        entry["tiles"] = [[int(i), int(j)] for i, j in cells]
        grids.append(entry)
    named = {"mode": tiles.mode, "size_m": float(tiles.size_m), "grids": grids}
    return Region(tuple(boxes), named, margin_m(settings))


def covers(manifest: dict[str, Any], region: Region) -> bool:
    """Whether a fetch's manifest names every tile of the region."""
    held = manifest.get("area_tiles")
    if not isinstance(held, dict):
        return False
    if held.get("mode") != region.tiles["mode"] or held.get("size_m") != region.tiles["size_m"]:
        return False
    have = {
        (json.dumps(g.get("system"), sort_keys=True), g.get("strip"), int(i), int(j))
        for g in held.get("grids", [])
        for i, j in g.get("tiles", [])
    }
    return all(
        (json.dumps(g["system"], sort_keys=True), g.get("strip"), i, j) in have
        for g in region.tiles["grids"]
        for i, j in g["tiles"]
    )


@dataclass(frozen=True)
class ZoomChoice:
    """The zoom a Mapterhorn fetch asks for, whether `zoom` of the settings set it by hand,
    and the zoom the rule gives (None where the provider gives no `max_zoom`)."""

    asked: int
    by_hand: bool
    rule: int | None

    def as_dict(self) -> dict[str, Any]:
        return {"asked": self.asked, "set_by_hand": self.by_hand, "rule": self.rule}

    def line(self) -> str:
        how = "set by hand" if self.by_hand else "chosen"
        rule = "" if self.rule is None else f", the rule gives {self.rule}"
        return f"zoom {self.asked} {how}{rule}"


def finest_resolution_m(sources: Mapping[str, Mapping[str, Any]]) -> float:
    """The finest resolution a coverage index lists, in metres; 0 where it lists none."""
    found = [
        float(s["resolution"])
        for s in sources.values()
        if isinstance(s.get("resolution"), int | float) and not isinstance(s["resolution"], bool)
    ]
    return min(found) if found else 0.0


def choose_zoom(provider: Provider, cell_m: float, finest_m: float, lat: float) -> ZoomChoice:
    """The zoom a fetch with these settings asks for over a region whose finest source has
    `finest_m` and whose latitude nearest the equator is `lat`."""
    rule = (
        None
        if provider.max_zoom is None
        else chosen_zoom(cell_m, finest_m, lat, provider.min_zoom, provider.max_zoom)
    )
    if provider.zoom is not None:
        return ZoomChoice(provider.zoom, True, rule)
    assert rule is not None  # the settings hold zoom or max_zoom
    return ZoomChoice(rule, False, rule)


def held_zoom(manifest: Mapping[str, Any]) -> int | None:
    """The zoom a Mapterhorn fetch asked for, from its manifest: the recorded one, else the
    finest zoom of its stored tiles."""
    recorded = manifest.get("zoom")
    if isinstance(recorded, Mapping) and isinstance(recorded.get("asked"), int):
        return int(recorded["asked"])  # pyright: ignore[reportUnknownArgumentType]
    zooms = [int(t["zoom"]) for t in manifest.get("tiles", []) if isinstance(t, Mapping)]
    return max(zooms) if zooms else None


def zoom_now(manifest: Mapping[str, Any], settings: TerrainSettings) -> ZoomChoice | None:
    """The zoom a fetch with the current settings would ask for over the region of a
    Mapterhorn manifest, from the coverage it recorded; None for any other manifest."""
    provider = next((p for p in settings.providers if p.name == "mapterhorn"), None)
    coverage = manifest.get("coverage")
    region = manifest.get("region")
    if (
        provider is None
        or manifest.get("provider", {}).get("name") != "mapterhorn"
        or not isinstance(coverage, Mapping)
        or not isinstance(region, list)
        or len(region) != 4  # pyright: ignore[reportUnknownArgumentType]
    ):
        return None
    lat = nearest_equator(float(region[1]), float(region[3]))  # pyright: ignore[reportUnknownArgumentType]
    finest = finest_resolution_m(coverage.get("sources", {}))  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    return choose_zoom(provider, settings.cell_m, finest, lat)


def asked_coarser(manifest: Mapping[str, Any], settings: TerrainSettings) -> tuple[int, int] | None:
    """(the zoom the manifest's fetch asked for, the zoom the current settings give) where the
    first is the coarser, else None."""
    now = zoom_now(manifest, settings)
    held = held_zoom(manifest)
    if now is None or held is None or held >= now.asked:
        return None
    return held, now.asked


def recommendation(
    sources: Mapping[str, tuple[float, float]], edge_m: float
) -> dict[str, Any] | None:
    """The data resolution of an area and the spacing recommended for tiles of `edge_m`, from
    `sources` (key: resolution, pixel of the provider's finest tiles for it): per source the
    larger of the two, the finest of those with its source, None where no source is known."""
    if not sources:
        return None
    per_source = {
        key: {
            "resolution_m": resolution,
            "pixel_m": pixel,
            "data_resolution_m": data_resolution_m(resolution, pixel),
        }
        for key, (resolution, pixel) in sorted(sources.items())
    }
    finest = min(per_source, key=lambda k: (per_source[k]["data_resolution_m"], k))
    data = per_source[finest]["data_resolution_m"]
    return {
        "source": finest,
        "data_resolution_m": data,
        "tile_edge_m": edge_m,
        "spacing_m": recommended_spacing_m(data, edge_m),
        "sources": per_source,
    }


def spacing_for(manifest: Mapping[str, Any], edge_m: float) -> dict[str, Any] | None:
    """The recommendation a manifest holds, with the rounding worked out again for tiles of
    `edge_m`; None for a manifest without one."""
    held = manifest.get("recommendation")
    if not isinstance(held, Mapping) or not isinstance(held.get("sources"), Mapping):
        return None
    sources = {
        str(k): (float(v["resolution_m"]), float(v["pixel_m"]))  # pyright: ignore[reportUnknownArgumentType]
        for k, v in held["sources"].items()  # pyright: ignore[reportUnknownVariableType, reportUnknownMemberType]
    }
    return recommendation(sources, edge_m)


def _fetch_gsi(run: _Run, area: Area, region: Region, provider: Provider) -> dict[str, Any]:
    wanted = [
        Wanted(
            level.layer,
            level.zoom,
            x,
            y,
            provider.url.format(layer=level.layer, z=level.zoom, x=x, y=y),
        )
        for level in provider.levels
        for x, y in region.tiles_at(level.zoom)
    ]
    stored, absent = run.tiles(wanted)
    for level in provider.levels:
        here = [t for t in stored if t["level"] == level.layer]
        missing = [a for a in absent if a.level == level.layer]
        run.log(
            f"{area.key}: GSI {level.layer} z{level.zoom}: {len(here)} tiles, {len(missing)} absent"
        )
    from citybake_cli.terrain_bake import load_source_table, table_entry  # noqa: PLC0415

    table, _ = load_source_table()
    box = region.box()
    lat = nearest_equator(box[1], box[3])
    found: dict[str, tuple[float, float]] = {}
    for level in provider.levels:  # a level counts only where a tile of it was stored
        if any(t["level"] == level.layer for t in stored):
            resolution = float(table_entry(table, level.source)[1].get("resolution_m", 0.0))
            found[level.source] = (resolution, pixel_m(level.zoom, lat, GSI_TILE_PX))
    return {
        "version": None,
        "tiles": stored,
        "absent": absent,
        "recommendation": recommendation(found, float(region.tiles["size_m"])),
    }


def _fetch_mapterhorn(run: _Run, area: Area, region: Region, provider: Provider) -> dict[str, Any]:
    version_reply = run.one(provider.version, "Mapterhorn version")
    if version_reply.status != 200:
        raise CliError(f"Mapterhorn's version list {provider.version} answered 404")
    try:
        version = json.loads(version_reply.body)["version"]
    except (ValueError, KeyError, TypeError) as error:
        raise CliError(f"Mapterhorn's version list holds no version: {error}") from error
    index_reply = run.one(provider.coverage_index, "Mapterhorn coverage index")
    if index_reply.status != 200:
        raise CliError(f"Mapterhorn's coverage index {provider.coverage_index} answered 404")
    index = PMTiles(index_reply.body)
    sources: dict[str, dict[str, Any]] = {}
    per_tile: dict[str, list[str]] = {}
    for x, y in region.tiles_at(12):
        raw = index.tile(12, x, y)
        if raw is None:
            continue
        try:
            listed = json.loads(raw)
        except ValueError as error:
            raise CliError(f"Mapterhorn's coverage index: tile 12/{x}/{y} is not JSON") from error
        per_tile[f"12/{x}/{y}"] = sorted(listed)
        for key, meta in listed.items():
            sources.setdefault(
                key,
                {
                    "name": meta.get("name"),
                    "producer": meta.get("producer"),
                    "license": meta.get("license"),
                    "resolution": meta.get("resolution"),
                    "website": meta.get("website"),
                },
            )
    box = region.box()
    lat = nearest_equator(box[1], box[3])
    choice = choose_zoom(provider, run.settings.cell_m, finest_resolution_m(sources), lat)
    run.log(f"{area.key}: Mapterhorn {choice.line()}")
    stored: list[dict[str, Any]] = []
    absent: list[Wanted] = []
    zoom = choice.asked
    wanted = [
        Wanted("mapterhorn", zoom, x, y, provider.url.format(z=zoom, x=x, y=y))
        for x, y in region.tiles_at(zoom)
    ]
    while wanted:
        got, missing = run.tiles(wanted)
        stored += got
        absent += missing
        run.log(
            f"{area.key}: Mapterhorn z{wanted[0].zoom}: {len(got)} tiles, {len(missing)} absent"
        )
        parents = {(m.zoom - 1, m.x // 2, m.y // 2) for m in missing if m.zoom > provider.min_zoom}
        # the coarser tiles under the stored tiles that share an edge or a corner with an
        # absent one, so that a point of a stored tile within half a pixel of the absent one
        # finds its four pixels at the coarser zoom
        gaps = {(m.x, m.y) for m in missing}
        parents |= {
            (t["zoom"] - 1, t["x"] // 2, t["y"] // 2)
            for t in got
            if t["zoom"] > provider.min_zoom
            and any((t["x"] + dx, t["y"] + dy) in gaps for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        }
        if any(m.zoom == provider.min_zoom for m in missing):
            first = next(m for m in missing if m.zoom == provider.min_zoom)
            raise CliError(
                f"Mapterhorn has no tile {first.zoom}/{first.x}/{first.y} over {area.key}"
            )
        wanted = [
            Wanted("mapterhorn", z, x, y, provider.url.format(z=z, x=x, y=y))
            for z, x, y in sorted(parents)
        ]
    tile_zoom = zoom if provider.max_zoom is None else provider.max_zoom
    found = {
        key: (
            float(meta["resolution"]) if isinstance(meta.get("resolution"), int | float) else 0.0,
            pixel_m(tile_zoom, lat, MAPTERHORN_TILE_PX),
        )
        for key, meta in sources.items()
    }
    return {
        "version": version,
        "tiles": stored,
        "absent": absent,
        "zoom": choice.as_dict(),
        "recommendation": recommendation(found, float(region.tiles["size_m"])),
        "coverage": {
            "index": provider.coverage_index,
            "etag": index_reply.etag,
            "last_modified": index_reply.last_modified,
            "sources": dict(sorted(sources.items())),
            "tiles": per_tile,
        },
    }


def latest_terrain(data_dir: Path, key: str) -> Path:
    """The newest terrain fetch of an area."""
    root = data_dir / "raw" / key / "terrain"
    folders = sorted(p for p in root.glob("*") if p.is_dir() and not p.name.startswith("."))
    if not folders:
        raise CliError(f"no terrain fetched for {key}: run `citybake fetch-terrain {key}`")
    return folders[-1]


def fetch_terrain(
    areas: list[Area],
    *,
    data_dir: Path,
    settings: TerrainSettings,
    fetch_settings: FetchSettings,
    force: bool = False,
    tiles: TileSettings | None = None,
    unit_m: float = 0.1,
    get: Getter = http_get,
    now: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC),
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
) -> list[Path]:
    """Fetch the terrain of every area over its fetched region (its tiles by `tiles`, the
    `[tiles]` settings of bake.toml); return the folders written."""
    tiles = tiles or TileSettings()
    chosen: list[tuple[Area, Region, Provider]] = []
    for area in areas:
        region = fetched_region(area, tiles, unit_m, settings)
        provider = settings.provider_for(region.box())
        if provider is None:
            raise CliError(
                f"no terrain provider in the settings covers the fetched region of {area.key}"
            )
        chosen.append((area, region, provider))
    written: list[Path] = []
    for area, region, provider in chosen:
        started = now()
        date = started.strftime("%Y-%m-%d")
        root = data_dir / "raw" / area.key / "terrain"
        final = root / date
        if final.exists() and not force:
            try:
                held = json.loads((final / "manifest.json").read_text(encoding="utf-8"))
            except OSError, ValueError:
                held = {}
            coarser = asked_coarser(held, settings) if covers(held, region) else None
            if covers(held, region) and coarser is None:
                log(f"{area.key}: terrain of {date} already fetched; --force fetches it again")
                continue
            if coarser is None:
                log(
                    f"{area.key}: the terrain of {date} does not cover the area's tiles; "
                    "fetching again"
                )
            else:
                log(
                    f"{area.key}: the terrain of {date} asked for zoom {coarser[0]}, the settings "
                    f"give zoom {coarser[1]}; fetching again"
                )
        partial = root / f".{date}.partial"
        if partial.exists():
            shutil.rmtree(partial)
        partial.mkdir(parents=True)
        clock = time.monotonic()
        run = _Run(partial, settings, fetch_settings, get, sleep, log)
        log(f"{area.key}: terrain from {provider.name}")
        try:
            result = (_fetch_gsi if provider.name == "gsi" else _fetch_mapterhorn)(
                run, area, region, provider
            )
            manifest: dict[str, Any] = {
                "area": area.key,
                "name": area.name,
                "box": area.box.as_list(),
                "region": list(region.box()),
                "area_tiles": region.tiles,
                "provider": {"name": provider.name, "version": result["version"]},
                "date": date,
                "fetched_at": started.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "tool": {"name": "citybake", "version": tool_version},
                "settings": settings.as_dict(),
                "fetch_settings": fetch_settings.as_dict(),
                "margin_m": margin_m(settings),
                "tiles": result["tiles"],
                "absent": [
                    {"level": a.level, "zoom": a.zoom, "x": a.x, "y": a.y} for a in result["absent"]
                ],
                "run": {
                    "requests": run.requests,
                    "seconds": round(time.monotonic() - clock, 1),
                    "retries": sorted(run.retries, key=lambda r: (r["type"], r["attempt"])),
                },
            }
            if "zoom" in result:
                manifest["zoom"] = result["zoom"]
            manifest["recommendation"] = result["recommendation"]
            if "coverage" in result:
                manifest["coverage"] = result["coverage"]
            (partial / "manifest.json").write_text(
                json.dumps(manifest, indent=1, ensure_ascii=False) + "\n", encoding="utf-8"
            )
            if final.exists():
                shutil.rmtree(final)
            partial.rename(final)
        except BaseException:
            shutil.rmtree(partial, ignore_errors=True)
            raise
        log(f"{area.key}: {len(result['tiles'])} tiles in {final}")
        advice = result["recommendation"]
        if advice is None:
            log(f"{area.key}: no source found, no spacing recommended")
        else:
            log(
                f"{area.key}: recommended spacing {advice['spacing_m']:g} m from "
                f"{advice['source']} ({advice['data_resolution_m']:g} m) for tiles of "
                f"{advice['tile_edge_m']:g} m"
            )
        written.append(final)
    return written
