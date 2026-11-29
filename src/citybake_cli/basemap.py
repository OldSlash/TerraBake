"""`citybake fetch-basemap`: the coarse map of the world on which the bake panel of the
viewer shows where an area lies, fetched once and kept as received with a manifest.

The settings (`basemap.toml`) name the source, its version, the address template of its
files and per scale the file of each kind; every key is required and checked before any
network access. The files go into `data/basemap/.<source>-<version>.partial/`, each checked
as a GeoJSON feature collection of its kind, and the folder is renamed to
`<source>-<version>/` when every file and the manifest are written; on any error the partial
folder is removed and no folder of that version is left. A folder whose manifest lists every
file the settings name, with a SHA-256 its file still has, is kept unless `--force`.
Requests carry the tool's User-Agent and nothing else that identifies anyone, and are
retried after the pauses of `[retries]` in fetch.toml.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import re
import shutil
import time
import tomllib
import urllib.error
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from citybake_cli import __version__ as tool_version
from citybake_cli.errors import CliError
from citybake_cli.retries import FetchSettings, with_retries
from citybake_cli.terrain_fetch import Getter, Reply, http_get

SCALES = ("50m", "10m")  # coarse first: 1:50 million, then 1:10 million
KINDS = ("land", "lakes", "rivers", "borders", "places")
GEOMETRIES: dict[str, tuple[str, ...]] = {
    "land": ("Polygon", "MultiPolygon"),
    "lakes": ("Polygon", "MultiPolygon"),
    "rivers": ("LineString", "MultiLineString"),
    "borders": ("LineString", "MultiLineString"),
    "places": ("Point",),
}
SOURCE_NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")
VERSION = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
FILE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


@dataclass(frozen=True)
class BasemapFile:
    scale: str
    kind: str
    name: str


@dataclass(frozen=True)
class BasemapSettings:
    source: str
    version: str
    url: str
    timeout_s: float
    files: tuple[BasemapFile, ...]

    def folder_name(self) -> str:
        return f"{self.source}-{self.version}"

    def url_of(self, file: BasemapFile) -> str:
        return self.url.replace("{version}", self.version).replace("{file}", file.name)

    def as_dict(self) -> dict[str, Any]:
        scales: dict[str, dict[str, str]] = {}
        for f in self.files:
            scales.setdefault(f.scale, {})[f.kind] = f.name
        return {
            "source": {"name": self.source, "version": self.version, "url": self.url},
            "requests": {"timeout_s": self.timeout_s},
            "scales": scales,
        }


def _table(value: Any, where: str, keys: tuple[str, ...]) -> Mapping[str, Any]:
    if not isinstance(value, Mapping):
        raise CliError(f"base map settings: {where} is not a table")
    unknown = sorted(str(k) for k in value if k not in keys)  # pyright: ignore[reportUnknownVariableType]
    if unknown:
        raise CliError(f"base map settings: unknown key {where}.{unknown[0]}")
    missing = [k for k in keys if k not in value]
    if missing:
        raise CliError(f"base map settings: {where}.{missing[0]} is missing")
    return value  # pyright: ignore[reportUnknownVariableType]


def _text(value: Any, where: str, pattern: re.Pattern[str] | None = None) -> str:
    if not isinstance(value, str) or not value:
        raise CliError(f"base map settings: {where} is not text")
    if pattern is not None and not pattern.match(value):
        raise CliError(f"base map settings: {where} {value!r} holds characters a name may not")
    return value


def basemap_settings_from(data: Mapping[str, Any]) -> BasemapSettings:
    """The checked settings of a parsed `basemap.toml`; a refusal names the key."""
    unknown = sorted(str(k) for k in data if k not in ("source", "requests", "scales"))
    if unknown:
        raise CliError(f"base map settings: unknown key {unknown[0]}")
    for key in ("source", "requests", "scales"):
        if key not in data:
            raise CliError(f"base map settings: {key} is missing")
    source = _table(data["source"], "source", ("name", "version", "url"))
    name = _text(source["name"], "source.name", SOURCE_NAME)
    version = _text(source["version"], "source.version", VERSION)
    url = _text(source["url"], "source.url")
    if not url.startswith(("http://", "https://")):
        raise CliError("base map settings: source.url must start with http:// or https://")
    if "{file}" not in url:
        raise CliError("base map settings: source.url lacks {file}")
    requests = _table(data["requests"], "requests", ("timeout_s",))
    timeout = requests["timeout_s"]
    if (
        isinstance(timeout, bool)
        or not isinstance(timeout, int | float)
        or not math.isfinite(timeout)
        or timeout <= 0
    ):
        raise CliError("base map settings: requests.timeout_s must be seconds above 0")
    scales = data["scales"]
    if not isinstance(scales, Mapping):
        raise CliError("base map settings: scales is not a table")
    for scale in scales:  # pyright: ignore[reportUnknownVariableType]
        if scale not in SCALES:
            raise CliError(
                f"base map settings: unknown scale scales.{scale}; scales: {', '.join(SCALES)}"
            )
    files: list[BasemapFile] = []
    names: set[str] = set()
    for scale in SCALES:
        if scale not in scales:
            raise CliError(f"base map settings: scales.{scale} is missing")
        table = _table(scales[scale], f"scales.{scale}", KINDS)
        for kind in KINDS:
            file = _text(table[kind], f"scales.{scale}.{kind}", FILE_NAME)
            if file in names:
                raise CliError(f"base map settings: scales.{scale}.{kind} names {file} twice")
            names.add(file)
            files.append(BasemapFile(scale, kind, file))
    return BasemapSettings(name, version, url, float(timeout), tuple(files))


def load_basemap_settings(path: Path) -> BasemapSettings:
    """The checked settings of `path`, which must exist."""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise CliError(f"cannot read the base map settings {path}: {error}") from error
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"{path} is not valid TOML: {error}") from error
    return basemap_settings_from(data)


# ------------------------------------------------------------------------ the checks


def _positions(coordinates: Any, depth: int) -> list[Any]:
    """The positions of a geometry's coordinates nested `depth` lists deep (0: one)."""
    out: list[Any] = [coordinates]
    for _ in range(depth):
        nxt: list[Any] = []
        for item in out:
            if not isinstance(item, list):
                raise ValueError("coordinates are not nested lists")
            nxt.extend(item)  # pyright: ignore[reportUnknownArgumentType]
        out = nxt
    return out


DEPTH = {
    "Point": 0,
    "LineString": 1,
    "MultiPoint": 1,
    "Polygon": 2,
    "MultiLineString": 2,
    "MultiPolygon": 3,
}


def check_geojson(body: bytes, kind: str, name: str) -> int:
    """Refuse a file that is not a GeoJSON feature collection of its kind with longitude and
    latitude in range, naming the file; return its number of features."""
    try:
        data = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise CliError(f"base map file {name} is not JSON: {error}") from error
    if not isinstance(data, Mapping) or data.get("type") != "FeatureCollection":  # pyright: ignore[reportUnknownMemberType]
        raise CliError(f"base map file {name} is not a GeoJSON feature collection")
    features = data.get("features")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    if not isinstance(features, list) or not features:
        raise CliError(f"base map file {name} holds no features")
    allowed = GEOMETRIES[kind]
    for index, feature in enumerate(features):  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
        where = f"base map file {name}, feature {index}"
        if not isinstance(feature, Mapping):
            raise CliError(f"{where} is not an object")
        geometry = feature.get("geometry")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        if not isinstance(geometry, Mapping) or geometry.get("type") not in allowed:  # pyright: ignore[reportUnknownMemberType]
            got = geometry.get("type") if isinstance(geometry, Mapping) else geometry  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
            raise CliError(f"{where}: a {kind} file holds {' or '.join(allowed)}, not {got}")
        try:
            positions = _positions(geometry.get("coordinates"), DEPTH[str(geometry["type"])])  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
        except ValueError as error:
            raise CliError(f"{where}: {error}") from error
        for p in positions:
            if (
                not isinstance(p, list)
                or len(p) < 2  # pyright: ignore[reportUnknownArgumentType]
                or not all(
                    isinstance(v, int | float) and not isinstance(v, bool)
                    for v in p[:2]  # pyright: ignore[reportUnknownVariableType]
                )
            ):
                raise CliError(f"{where}: a position is not longitude and latitude")
            lon, lat = float(p[0]), float(p[1])  # pyright: ignore[reportUnknownArgumentType]
            if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
                raise CliError(
                    f"{where}: the position {lon}, {lat} is not a longitude and latitude in range"
                )
        if kind == "places":
            properties = feature.get("properties")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
            label = properties.get("name") if isinstance(properties, Mapping) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
            if not isinstance(label, str) or not label:
                raise CliError(f"{where}: a place has no name")
    return len(features)  # pyright: ignore[reportUnknownArgumentType]


# ------------------------------------------------------------------------ the folders


def basemap_root(data_dir: Path) -> Path:
    return data_dir / "basemap"


def _manifest(folder: Path) -> dict[str, Any] | None:
    try:
        data = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    except OSError, ValueError:
        return None
    return data if isinstance(data, dict) else None  # pyright: ignore[reportUnknownVariableType]


def is_complete(folder: Path, settings: BasemapSettings) -> bool:
    """Whether a folder's manifest lists every file the settings name, each with the SHA-256
    its file still has."""
    manifest = _manifest(folder)
    if manifest is None:
        return False
    listed = {
        (f.get("scale"), f.get("kind"), f.get("name")): f
        for f in manifest.get("files", [])
        if isinstance(f, dict)
    }
    for wanted in settings.files:
        entry = listed.get((wanted.scale, wanted.kind, wanted.name))
        if entry is None:
            return False
        path = folder / wanted.name
        try:
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError:
            return False
        if digest != entry.get("sha256"):
            return False
    return True


def newest_basemap(data_dir: Path) -> tuple[Path, dict[str, Any]] | None:
    """The newest base map whose manifest is written and whose files all have the bytes it
    lists, with that manifest; None when there is none."""
    root = basemap_root(data_dir)
    if not root.is_dir():
        return None
    found: list[tuple[str, Path, dict[str, Any]]] = []
    for folder in root.iterdir():
        if not folder.is_dir() or folder.name.startswith("."):
            continue
        manifest = _manifest(folder)
        if manifest is None:
            continue
        files = manifest.get("files")
        if not isinstance(files, list) or not files:
            continue
        ok = True
        for entry in files:  # pyright: ignore[reportUnknownVariableType]
            name = entry.get("name") if isinstance(entry, dict) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
            if not isinstance(name, str) or not FILE_NAME.match(name):
                ok = False
                break
            path = folder / name
            if not path.is_file() or path.stat().st_size != entry.get("bytes"):  # pyright: ignore[reportUnknownMemberType]
                ok = False
                break
        if ok:
            found.append((str(manifest.get("fetched_at", "")), folder, manifest))
    if not found:
        return None
    found.sort(key=lambda item: (item[0], item[1].name))
    _, folder, manifest = found[-1]
    return folder, manifest


# ------------------------------------------------------------------------ the fetch


def fetch_basemap(
    settings: BasemapSettings,
    fetch_settings: FetchSettings,
    *,
    data_dir: Path,
    force: bool = False,
    get: Getter = http_get,
    now: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC),
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
) -> Path:
    """Fetch every file the settings name into the base map's folder; return the folder."""
    root = basemap_root(data_dir)
    final = root / settings.folder_name()
    if final.exists() and not force and is_complete(final, settings):
        log(f"base map {settings.folder_name()} is complete in {final}; --force fetches it again")
        return final
    partial = root / f".{settings.folder_name()}.partial"
    if partial.exists():
        shutil.rmtree(partial)
    partial.mkdir(parents=True)
    started = now()
    clock = time.monotonic()
    retries: list[dict[str, Any]] = []
    requests = 0
    entries: list[dict[str, Any]] = []
    try:
        for file in settings.files:
            url = settings.url_of(file)
            what = f"base map file {file.name}"
            requests += 1
            try:
                reply: Reply = with_retries(
                    lambda url=url: get(url, settings.timeout_s),
                    what,
                    fetch_settings.type_retries,
                    fetch_settings,
                    record=retries,
                    sleep=sleep,
                    log=log,
                )
            except urllib.error.HTTPError as error:
                raise CliError(f"{what}: HTTP {error.code} from {url}") from error
            except (OSError, CliError) as error:
                raise CliError(f"{what}: {error} ({url})") from error
            if reply.status != 200:
                raise CliError(f"{what}: HTTP {reply.status} from {url}")
            features = check_geojson(reply.body, file.kind, file.name)
            (partial / file.name).write_bytes(reply.body)
            entries.append(
                {
                    "scale": file.scale,
                    "kind": file.kind,
                    "name": file.name,
                    "url": url,
                    "bytes": len(reply.body),
                    "sha256": hashlib.sha256(reply.body).hexdigest(),
                    "etag": reply.etag,
                    "last_modified": reply.last_modified,
                    "features": features,
                }
            )
            size = len(reply.body)
            log(f"{file.scale} {file.kind}: {file.name}, {size} bytes, {features} features")
        manifest: dict[str, Any] = {
            "source": settings.source,
            "version": settings.version,
            "url": settings.url,
            "fetched_at": started.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "tool": {"name": "citybake", "version": tool_version},
            "settings": settings.as_dict(),
            "fetch_settings": fetch_settings.as_dict(),
            "files": entries,
            "run": {
                "requests": requests,
                "seconds": round(time.monotonic() - clock, 1),
                "retries": sorted(retries, key=lambda r: (r["type"], r["attempt"])),
            },
        }
        (partial / "manifest.json").write_text(
            json.dumps(manifest, indent=1, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        if final.exists():
            shutil.rmtree(final)
        partial.rename(final)
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    total = sum(int(e["bytes"]) for e in entries)
    log(f"base map {settings.folder_name()}: {len(entries)} files, {total} bytes in {final}")
    return final


def basemap_answer(data_dir: Path, relative_to: Path) -> dict[str, Any] | None:
    """Where the newest complete base map lies and which file holds each kind at each scale,
    coarse scale first, paths relative to `relative_to` (the served root)."""
    newest = newest_basemap(data_dir)
    if newest is None:
        return None
    folder, manifest = newest
    scales: dict[str, dict[str, Any]] = {}
    for entry in manifest.get("files", []):
        scale = str(entry.get("scale"))
        files = scales.setdefault(scale, {"scale": scale, "files": {}, "bytes": 0})
        files["files"][str(entry.get("kind"))] = (
            (folder / str(entry["name"])).relative_to(relative_to).as_posix()
        )
        files["bytes"] += int(entry.get("bytes", 0))
    ordered = [scales[s] for s in SCALES if s in scales] + [
        v for k, v in scales.items() if k not in SCALES
    ]
    return {
        "folder": folder.relative_to(relative_to).as_posix(),
        "source": manifest.get("source"),
        "version": manifest.get("version"),
        "fetched_at": manifest.get("fetched_at"),
        "scales": ordered,
    }
