"""`citybake fetch-terrain`: the elevation tiles over each area's box from the provider its
box falls in, kept as received with a manifest, so that the terrain bake needs no network.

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
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from citybake.terrain import tile_range
from citybake_cli import __version__ as tool_version
from citybake_cli.areas import Area
from citybake_cli.errors import CliError
from citybake_cli.pmtiles import PMTiles
from citybake_cli.retries import FetchSettings, with_retries
from citybake_cli.terrain_settings import Provider, TerrainSettings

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


def _range(area: Area, zoom: int, settings: TerrainSettings) -> list[tuple[int, int]]:
    x0, x1, y0, y1 = tile_range(area_box(area), zoom, margin_m(settings))
    return [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]


def _fetch_gsi(run: _Run, area: Area, provider: Provider) -> dict[str, Any]:
    wanted = [
        Wanted(
            level.layer,
            level.zoom,
            x,
            y,
            provider.url.format(layer=level.layer, z=level.zoom, x=x, y=y),
        )
        for level in provider.levels
        for x, y in _range(area, level.zoom, run.settings)
    ]
    stored, absent = run.tiles(wanted)
    for level in provider.levels:
        here = [t for t in stored if t["level"] == level.layer]
        missing = [a for a in absent if a.level == level.layer]
        run.log(
            f"{area.key}: GSI {level.layer} z{level.zoom}: {len(here)} tiles, {len(missing)} absent"
        )
    return {"version": None, "tiles": stored, "absent": absent}


def _fetch_mapterhorn(run: _Run, area: Area, provider: Provider) -> dict[str, Any]:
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
    for x, y in _range(area, 12, run.settings):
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
    stored: list[dict[str, Any]] = []
    absent: list[Wanted] = []
    zoom = provider.zoom
    wanted = [
        Wanted("mapterhorn", zoom, x, y, provider.url.format(z=zoom, x=x, y=y))
        for x, y in _range(area, zoom, run.settings)
    ]
    while wanted:
        got, missing = run.tiles(wanted)
        stored += got
        absent += missing
        run.log(
            f"{area.key}: Mapterhorn z{wanted[0].zoom}: {len(got)} tiles, {len(missing)} absent"
        )
        parents = {(m.zoom - 1, m.x // 2, m.y // 2) for m in missing if m.zoom > provider.min_zoom}
        if any(m.zoom == provider.min_zoom for m in missing):
            first = next(m for m in missing if m.zoom == provider.min_zoom)
            raise CliError(
                f"Mapterhorn has no tile {first.zoom}/{first.x}/{first.y} over {area.key}"
            )
        wanted = [
            Wanted("mapterhorn", z, x, y, provider.url.format(z=z, x=x, y=y))
            for z, x, y in sorted(parents)
        ]
    return {
        "version": version,
        "tiles": stored,
        "absent": absent,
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
    get: Getter = http_get,
    now: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC),
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
) -> list[Path]:
    """Fetch the terrain of every area; return the folders written."""
    chosen: list[tuple[Area, Provider]] = []
    for area in areas:
        provider = settings.provider_for(area_box(area))
        if provider is None:
            raise CliError(f"no terrain provider in the settings covers the box of {area.key}")
        chosen.append((area, provider))
    written: list[Path] = []
    for area, provider in chosen:
        started = now()
        date = started.strftime("%Y-%m-%d")
        root = data_dir / "raw" / area.key / "terrain"
        final = root / date
        if final.exists() and not force:
            log(f"{area.key}: terrain of {date} already fetched; --force fetches it again")
            continue
        partial = root / f".{date}.partial"
        if partial.exists():
            shutil.rmtree(partial)
        partial.mkdir(parents=True)
        clock = time.monotonic()
        run = _Run(partial, settings, fetch_settings, get, sleep, log)
        log(f"{area.key}: terrain from {provider.name}")
        try:
            result = (_fetch_gsi if provider.name == "gsi" else _fetch_mapterhorn)(
                run, area, provider
            )
            manifest: dict[str, Any] = {
                "area": area.key,
                "name": area.name,
                "box": area.box.as_list(),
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
        written.append(final)
    return written
