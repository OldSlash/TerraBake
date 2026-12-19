"""`citybake world plan` and `citybake world run`: the tiles of the world, chosen, grouped into
pieces of a bounded download, and baked piece by piece into one grid.

Sizes. The tile (`world.toml` `[tiles] size_m`, 4 km) is what is chosen and baked; the cell
(`[cells] size_deg`, 0.25°) is a coarse step of the land rule and of `--cells`, and stands
for every tile that meets it; the piece (a group of tiles) is what is fetched and cleared at
once; the step (`[run] chunks_per_step` chunks of a piece) is what is placed in the grid at
once.

The plan (`data/world/plans/<name>/`):

- Cells: by default every cell whose box, widened by `coast_margin_deg`, meets the land or
  the minor islands of the outline (Natural Earth, `data/world/<source>-<version>/`), unless
  the land it meets lies wholly in excluded countries. `--box` keeps those cells in the
  boxes; `--country` the cells whose widened box meets a country's outline (the excluded
  countries do not apply to it); `--cells` and `--tiles` add exactly what their files list;
  any of these turns the default rule off. `--skip-tiles` removes tiles from any choice.
- Tiles: per strip, the tiles that meet the union of the strip's cells
  (`citybake.tiles.grid.tiles_of_outline`); cells never cross a strip's meridians.
- Pieces: tiles are put in blocks of `block_deg` by the longitude and latitude of their
  centre; a block whose download is over the limit is halved along its longer side, down to
  `smallest_deg`. A piece's download is computed from the release's footers
  (`data/world/footers/<release>/`): the cold metadata cost for the ten types,
  and the row groups whose `bbox` statistics meet one box of the piece's fetch region,
  as the fetch chooses them.
- Written: `plan.json` (release, settings, pieces with their download), `areas/<piece>.toml`
  (the piece's `tiles`), `catalog.json` naming the release (every fetch of the run reads
  it, so a newer release is not taken), the bake settings `bake.toml` and `summary.txt`.

The run skips a piece whose marker names the plan's release without reading its tiles;
`--recheck` checks marked pieces too and removes the marker of one holding a tile that is
not done. In a piece without a marker it verifies each tile, source table and requested
companion before skipping a tile or clearing raw data. When files are missing, it checks
disk space, reuses a complete piece fetch if available and bakes only missing tiles. It
cleans up the active raw release and writes a marker after verification.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import shutil
import time
import tomllib
import urllib.request
from collections.abc import Callable, Iterable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.dataset as ds
import pyarrow.fs as pafs
import pyarrow.parquet as pq
import shapely
from shapely.geometry import shape

from citybake.settings import BakeSettings, check_reference_extras
from citybake.tiles.grid import FIRST_STRIP, LAST_STRIP, TileGrid, strip_of, tiles_of_outline
from citybake_cli import __version__
from citybake_cli.areas import Area, area_from_mapping, area_tiles
from citybake_cli.errors import CliError
from citybake_cli.footercache import Transfer
from citybake_cli.overture import BUCKET, CATALOG_URL, TYPES, OvertureType, latest_release
from citybake_cli.retries import FetchSettings
from citybake_cli.tile_set import strip_folder

WORLD = "world"
PLANS = "plans"
FOOTERS = "footers"
RAW = "raw"
BAKED = "baked"
DONE = "done"
PLAN = "plan.json"
SUMMARY = "summary.txt"
CATALOG = "catalog.json"
BAKE = "bake.toml"
AREAS = "areas"
GB = 1e9
NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")
FOOTER_THREADS = 32
STAT_COLUMNS = ("bbox.xmin", "bbox.xmax", "bbox.ymin", "bbox.ymax")

Tile = tuple[int, int, int]
Cell = tuple[int, int]


# ------------------------------------------------------------------------------ settings


@dataclass(frozen=True)
class WorldSettings:
    """`world.toml`."""

    tile_m: float
    cell_deg: float
    coast_margin_deg: float
    land_name: str
    land_version: str
    land_url: str
    land_file: str
    islands_file: str
    countries_file: str
    country_field: str
    exclude: tuple[str, ...]
    timeout_s: float
    download_gb: float
    block_deg: int
    smallest_deg: int
    chunks_per_step: int
    keep_free_gb: float
    raw_per_download: float
    bytes_per_km2_low: float
    bytes_per_km2_high: float

    def as_dict(self) -> dict[str, Any]:
        out = asdict(self)
        out["exclude"] = list(self.exclude)
        return out

    def outline_folder(self, world: Path) -> Path:
        return world / f"{self.land_name}-{self.land_version}"


TABLES: dict[str, tuple[str, ...]] = {
    "tiles": ("size_m",),
    "cells": ("size_deg", "coast_margin_deg"),
    "land": (
        "name",
        "version",
        "url",
        "land",
        "minor_islands",
        "countries",
        "country_field",
        "exclude",
        "timeout_s",
    ),
    "pieces": ("download_gb", "block_deg", "smallest_deg"),
    "run": ("chunks_per_step", "keep_free_gb", "raw_per_download"),
    "estimate": ("bytes_per_km2_low", "bytes_per_km2_high"),
}


def _number(where: str, value: Any, positive: bool = True) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise CliError(f"{where} must be a number, not {value!r}")
    if positive and value <= 0:
        raise CliError(f"{where} must be above 0, not {value}")
    return float(value)


def _whole(where: str, value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise CliError(f"{where} must be a whole number of at least 1, not {value!r}")
    return int(value)


def _text(where: str, value: Any) -> str:
    if not isinstance(value, str) or not value:
        raise CliError(f"{where} must be text, not {value!r}")
    return value


def world_settings_from(data: Mapping[str, Any], where: str = "world.toml") -> WorldSettings:
    """Check every key of `world.toml`: all are required, none unknown."""
    unknown = sorted(set(data) - set(TABLES))
    if unknown:
        raise CliError(f"{where}: unknown table {', '.join(unknown)}")
    t: dict[str, Mapping[str, Any]] = {}
    for table, keys in TABLES.items():
        value = data.get(table)
        if not isinstance(value, Mapping):
            raise CliError(f"{where}: needs the table [{table}]")
        extra = sorted(set(value) - set(keys))  # pyright: ignore[reportUnknownArgumentType]
        missing = [k for k in keys if k not in value]
        if extra:
            raise CliError(f"{where}: [{table}] has no key {', '.join(extra)}")
        if missing:
            raise CliError(f"{where}: [{table}] needs {', '.join(missing)}")
        t[table] = value  # pyright: ignore[reportUnknownArgumentType]
    exclude = t["land"]["exclude"]
    if not isinstance(exclude, list) or not all(
        isinstance(c, str) and re.fullmatch(r"[A-Z]{3}", c)
        for c in exclude  # pyright: ignore[reportUnknownVariableType]
    ):
        raise CliError(f"{where}: [land] exclude must be a list of ISO 3166-1 alpha-3 codes")
    cell = _number(f"{where}: [cells] size_deg", t["cells"]["size_deg"])
    if round(1.0 / cell) * cell != 1.0:
        raise CliError(f"{where}: [cells] size_deg {cell} must divide a degree")
    settings = WorldSettings(
        tile_m=_number(f"{where}: [tiles] size_m", t["tiles"]["size_m"]),
        cell_deg=cell,
        coast_margin_deg=_number(
            f"{where}: [cells] coast_margin_deg", t["cells"]["coast_margin_deg"], positive=False
        ),
        land_name=_text(f"{where}: [land] name", t["land"]["name"]),
        land_version=_text(f"{where}: [land] version", t["land"]["version"]),
        land_url=_text(f"{where}: [land] url", t["land"]["url"]),
        land_file=_text(f"{where}: [land] land", t["land"]["land"]),
        islands_file=_text(f"{where}: [land] minor_islands", t["land"]["minor_islands"]),
        countries_file=_text(f"{where}: [land] countries", t["land"]["countries"]),
        country_field=_text(f"{where}: [land] country_field", t["land"]["country_field"]),
        exclude=tuple(str(c) for c in exclude),  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
        timeout_s=_number(f"{where}: [land] timeout_s", t["land"]["timeout_s"]),
        download_gb=_number(f"{where}: [pieces] download_gb", t["pieces"]["download_gb"]),
        block_deg=_whole(f"{where}: [pieces] block_deg", t["pieces"]["block_deg"]),
        smallest_deg=_whole(f"{where}: [pieces] smallest_deg", t["pieces"]["smallest_deg"]),
        chunks_per_step=_whole(f"{where}: [run] chunks_per_step", t["run"]["chunks_per_step"]),
        keep_free_gb=_number(f"{where}: [run] keep_free_gb", t["run"]["keep_free_gb"], False),
        raw_per_download=_number(f"{where}: [run] raw_per_download", t["run"]["raw_per_download"]),
        bytes_per_km2_low=_number(
            f"{where}: [estimate] bytes_per_km2_low", t["estimate"]["bytes_per_km2_low"]
        ),
        bytes_per_km2_high=_number(
            f"{where}: [estimate] bytes_per_km2_high", t["estimate"]["bytes_per_km2_high"]
        ),
    )
    if settings.smallest_deg > settings.block_deg:
        raise CliError(f"{where}: [pieces] smallest_deg is larger than block_deg")
    return settings


def load_world_settings(path: Path) -> WorldSettings:
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        raise CliError(f"cannot read the world settings {path}: {error}") from error
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"{path} is not valid TOML: {error}") from error
    return world_settings_from(data, str(path))


def plan_bake_settings(text: str, world: WorldSettings) -> BakeSettings:
    """The bake settings of a plan: the bake file's, in grid mode with the world's tile
    edge, without a join."""
    data = tomllib.loads(text)
    data["tiles"] = {**data.get("tiles", {}), "mode": "grid", "size_m": world.tile_m}
    settings = BakeSettings.from_mapping(data)
    if settings.output.join:
        raise CliError("the bake settings of a world plan must not join ([output] join = false)")
    return settings


# ------------------------------------------------------------------------------ outline


def fetch_outline(world_dir: Path, settings: WorldSettings, log: Callable[[str], None]) -> Path:
    """The outline's three files in `data/world/<source>-<version>/`, downloaded once, with a
    manifest of their SHA-256."""
    folder = settings.outline_folder(world_dir)
    names = [settings.land_file, settings.islands_file, settings.countries_file]
    manifest = folder / "manifest.json"
    if manifest.is_file() and all((folder / n).is_file() for n in names):
        return folder
    folder.mkdir(parents=True, exist_ok=True)
    record: dict[str, Any] = {"source": settings.land_name, "version": settings.land_version}
    files: dict[str, Any] = {}
    for name in names:
        url = settings.land_url.format(version=settings.land_version, file=name)
        target = folder / name
        if not target.is_file():
            log(f"outline: downloading {url}")
            partial = target.with_name(name + ".partial")
            try:
                with urllib.request.urlopen(url, timeout=settings.timeout_s) as response:
                    partial.write_bytes(response.read())
            except OSError as error:
                partial.unlink(missing_ok=True)
                raise CliError(f"cannot download the outline file {url}: {error}") from error
            os.replace(partial, target)
        data = target.read_bytes()
        files[name] = {"url": url, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    record["files"] = files
    record["fetched_at"] = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest.write_text(json.dumps(record, indent=1) + "\n", encoding="utf-8", newline="\n")
    return folder


def _features(path: Path) -> list[dict[str, Any]]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise CliError(f"cannot read the outline file {path}: {error}") from error
    features = data.get("features") if isinstance(data, dict) else None
    if not isinstance(features, list):
        raise CliError(f"{path} is not a GeoJSON FeatureCollection")
    return features  # pyright: ignore[reportUnknownVariableType]


def _parts(geometries: Iterable[Any]) -> np.ndarray:
    """Polygons of the geometries, each multi-part geometry split into its parts, made
    valid."""
    found: list[Any] = []
    for geometry in geometries:
        if geometry is None or shapely.is_empty(geometry):
            continue
        if not shapely.is_valid(geometry):
            geometry = shapely.make_valid(geometry)
        for part in shapely.get_parts(np.array([geometry], dtype=object)):
            if shapely.get_type_id(part) in (3, 6):  # Polygon, MultiPolygon
                found.extend(shapely.get_parts(np.array([part], dtype=object)).tolist())
            elif shapely.get_type_id(part) == 7:  # GeometryCollection
                found.extend(
                    p
                    for p in shapely.get_parts(np.array([part], dtype=object)).tolist()
                    if shapely.get_type_id(p) == 3
                )
    return np.array(found, dtype=object)


@dataclass
class Outline:
    """The land (land and minor islands, as polygons) and the countries (polygons by code)."""

    land: np.ndarray
    countries: dict[str, np.ndarray]
    folder: Path

    def country(self, code: str) -> np.ndarray:
        if code not in self.countries:
            raise CliError(
                f"country {code}: the outline of countries ({self.folder}) has no country "
                "with that code"
            )
        return self.countries[code]


def read_outline(folder: Path, settings: WorldSettings) -> Outline:
    land: list[Any] = []
    for name in (settings.land_file, settings.islands_file):
        land.extend(shape(f["geometry"]) for f in _features(folder / name) if f.get("geometry"))
    countries: dict[str, list[Any]] = {}
    for feature in _features(folder / settings.countries_file):
        code = (feature.get("properties") or {}).get(settings.country_field)
        if isinstance(code, str) and feature.get("geometry"):
            countries.setdefault(code, []).append(shape(feature["geometry"]))
    return Outline(_parts(land), {c: _parts(g) for c, g in countries.items()}, folder)


# ------------------------------------------------------------------------------ cells


def cell_boxes(cells: Sequence[Cell], size: float, margin: float = 0.0) -> np.ndarray:
    a = np.array(cells, dtype=np.float64).reshape(-1, 2)
    return shapely.box(
        a[:, 0] * size - margin,
        a[:, 1] * size - margin,
        (a[:, 0] + 1) * size + margin,
        (a[:, 1] + 1) * size + margin,
    )


def cells_in_boxes(boxes: Sequence[tuple[float, float, float, float]], size: float) -> list[Cell]:
    """Every cell whose box shares area with one of the boxes (west, south, east, north)."""
    found: set[Cell] = set()
    for west, south, east, north in boxes:
        x0, x1 = math.floor(west / size), math.ceil(east / size)
        y0, y1 = math.floor(south / size), math.ceil(north / size)
        for cx in range(x0, x1):
            for cy in range(y0, y1):
                found.add((cx, cy))
    limit_x, limit_y = round(180 / size), round(90 / size)
    return sorted(c for c in found if -limit_x <= c[0] < limit_x and -limit_y <= c[1] < limit_y)


def meeting_cells(
    cells: Sequence[Cell], polygons: np.ndarray, size: float, margin: float
) -> list[Cell]:
    """The cells whose box, widened by `margin` degrees, meets one of the polygons."""
    if not cells or len(polygons) == 0:
        return []
    tree = shapely.STRtree(polygons)
    found: set[int] = set()
    step = 200_000
    for start in range(0, len(cells), step):
        boxes = cell_boxes(cells[start : start + step], size, margin)
        hits = tree.query(boxes, predicate="intersects")
        found.update((hits[0] + start).tolist())
    return [cells[n] for n in sorted(found)]


def land_cells(
    cells: Sequence[Cell], outline: Outline, settings: WorldSettings, exclude: Sequence[str]
) -> list[Cell]:
    """The cells that hold land, widened by the coast margin, and whose land does not lie
    wholly in the excluded countries."""
    size, margin = settings.cell_deg, settings.coast_margin_deg
    land = meeting_cells(cells, outline.land, size, margin)
    if not exclude or not land:
        return land
    excluded = np.concatenate([outline.country(code) for code in exclude])
    near = set(meeting_cells(land, excluded, size, margin))
    if not near:
        return land
    land_tree = shapely.STRtree(outline.land)
    excluded_tree = shapely.STRtree(excluded)
    kept: list[Cell] = []
    for cell in land:
        if cell not in near:
            kept.append(cell)
            continue
        box = cell_boxes([cell], size, margin)[0]
        own = shapely.intersection(
            shapely.union_all(outline.land[land_tree.query(box, predicate="intersects")]), box
        )
        other = shapely.union_all(excluded[excluded_tree.query(box, predicate="intersects")])
        rest = shapely.difference(own, other)
        if not shapely.is_empty(rest) and shapely.area(rest) > 0.0:
            kept.append(cell)
    return kept


def cells_to_tiles(cells: Iterable[Cell], size: float, tile_m: float, unit_m: float) -> set[Tile]:
    """The tiles that meet the cells: per strip, the tiles of the union of its cells."""
    by_strip: dict[int, list[Cell]] = {}
    for cx, cy in cells:
        by_strip.setdefault(int(strip_of(cx * size + size / 2)), []).append((cx, cy))
    found: set[Tile] = set()
    for strip, group in sorted(by_strip.items()):
        union = shapely.union_all(cell_boxes(group, size))
        grid = TileGrid.grid(strip, tile_m, unit_m)
        found.update((strip, i, j) for i, j in tiles_of_outline(grid, union))
    return found


# ------------------------------------------------------------------------------ files of lines


def _lines(path: Path) -> list[tuple[int, str]]:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise CliError(f"cannot read {path}: {error}") from error
    out: list[tuple[int, str]] = []
    for number, line in enumerate(text.splitlines(), start=1):
        stripped = line.split("#", 1)[0].strip()
        if stripped:
            out.append((number, stripped))
    return out


def _point(where: str, a: str, b: str) -> tuple[float, float]:
    try:
        lon, lat = float(a), float(b)
    except ValueError:
        raise CliError(f"{where}: neither `strip i j` nor `longitude latitude`") from None
    if not (math.isfinite(lon) and math.isfinite(lat) and -180 <= lon <= 180 and -90 <= lat <= 90):
        raise CliError(f"{where}: {lon}, {lat} is not a longitude and latitude")
    return lon, lat


def read_tile_file(path: Path, tile_m: float, unit_m: float) -> set[Tile]:
    """A file of tiles: per line `strip i j`, or `longitude latitude` for the tile of the
    strip of that longitude holding the point; `#` starts a comment."""
    found: set[Tile] = set()
    for number, line in _lines(path):
        where = f"{path}, line {number} ({line!r})"
        parts = line.split()
        if len(parts) == 3 and all(re.fullmatch(r"[-+]?\d+", p) for p in parts):
            strip, i, j = (int(p) for p in parts)
            if not FIRST_STRIP <= strip <= LAST_STRIP:
                raise CliError(f"{where}: strip {strip} lies outside {FIRST_STRIP} to {LAST_STRIP}")
            found.add((strip, i, j))
        elif len(parts) == 2:
            lon, lat = _point(where, *parts)
            strip = int(strip_of(lon))
            grid = TileGrid.grid(strip, tile_m, unit_m)
            x, y = grid.units([lon], [lat])
            i, j = grid.tile_of(x, y)
            found.add((strip, int(i[0]), int(j[0])))
        else:
            raise CliError(f"{where}: neither `strip i j` nor `longitude latitude`")
    return found


def read_cell_file(path: Path, size: float) -> set[Cell]:
    """A file of cells: per line the `longitude latitude` of a cell's south-west corner, on
    the cell grid; `#` starts a comment."""
    found: set[Cell] = set()
    for number, line in _lines(path):
        where = f"{path}, line {number} ({line!r})"
        parts = line.split()
        if len(parts) != 2:
            raise CliError(f"{where}: a cell is `longitude latitude` of its south-west corner")
        lon, lat = _point(where, *parts)
        cx, cy = lon / size, lat / size
        if abs(cx - round(cx)) > 1e-9 or abs(cy - round(cy)) > 1e-9:
            raise CliError(f"{where}: {lon}, {lat} is not a corner of the {size}° cell grid")
        if lon >= 180 or lat >= 90:
            raise CliError(f"{where}: no cell has its south-west corner at {lon}, {lat}")
        found.add((round(cx), round(cy)))
    return found


# ------------------------------------------------------------------------------ footers


@dataclass
class Footers:
    """The row groups of a release: per type the bbox statistics and the compressed bytes of
    every row group, and the footer bytes of every file, which every fetch reads."""

    release: str
    groups: dict[str, np.ndarray]  # per type: rows of xmin, xmax, ymin, ymax, bytes
    footer_bytes: dict[str, int]
    transfer: dict[str, int] | None = None

    def download(self, boxes: Sequence[Sequence[float]]) -> int:
        """Bytes a fetch over the boxes reads: every footer and the row groups whose
        statistics may meet one box."""
        total = sum(self.footer_bytes.values())
        for array in self.groups.values():
            if len(array) == 0:
                continue
            hit = np.zeros(len(array), dtype=bool)
            for west, south, east, north in boxes:
                hit |= (
                    (array[:, 0] <= east)
                    & (array[:, 1] >= west)
                    & (array[:, 2] <= north)
                    & (array[:, 3] >= south)
                )
            total += int(array[hit, 4].sum())
        return total


def _group_stats(metadata: pq.FileMetaData) -> np.ndarray:
    """Per row group: the smallest xmin, largest xmax, smallest ymin, largest ymax of `bbox`
    (unbounded where a statistic is missing, as the fetch's filter then keeps the group),
    and its compressed bytes."""
    names = [metadata.schema.column(c).path for c in range(metadata.num_columns)]
    index = {name: names.index(name) for name in STAT_COLUMNS if name in names}
    out = np.empty((metadata.num_row_groups, 5), dtype=np.float64)
    for g in range(metadata.num_row_groups):
        group = metadata.row_group(g)
        values: list[float] = []
        for name, use, fallback in (
            ("bbox.xmin", "min", -math.inf),
            ("bbox.xmax", "max", math.inf),
            ("bbox.ymin", "min", -math.inf),
            ("bbox.ymax", "max", math.inf),
        ):
            value = fallback
            if name in index:
                stats = group.column(index[name]).statistics
                if stats is not None and stats.has_min_max:
                    value = float(stats.min if use == "min" else stats.max)
            values.append(value)
        values.append(
            float(sum(group.column(c).total_compressed_size for c in range(group.num_columns)))
        )
        out[g] = values
    return out


def read_footers(
    world_dir: Path,
    release: str,
    source: str,
    settings: FetchSettings,
    types: Sequence[OvertureType] = TYPES,
    log: Callable[[str], None] = print,
) -> Footers:
    """The release's footers, read once into `data/world/footers/<release>/` and from there
    afterwards."""
    from citybake_cli.fetch import filesystem_and_root

    transfer = Transfer(world_dir)
    s3 = source.startswith("s3://")
    folder = world_dir / FOOTERS / release
    groups: dict[str, np.ndarray] = {}
    footer_bytes: dict[str, int] = {}
    filesystem: pafs.FileSystem | None = None
    root = ""
    for kind in types:
        cached = folder / f"{kind.name}.npz"
        if not s3 and cached.is_file():
            with np.load(cached) as data:
                groups[kind.name] = data["groups"]
                footer_bytes[kind.name] = int(data["footer_bytes"])
            continue
        if filesystem is None:
            filesystem, root = filesystem_and_root(source, settings)
            if s3:
                filesystem = transfer.wrap(filesystem)
        remote: pafs.FileSystem = filesystem
        started = time.perf_counter()
        where = f"{root.rstrip('/')}/{release}/theme={kind.theme}/type={kind.name}"
        selector = pafs.FileSelector(where, allow_not_found=True)
        paths = sorted(
            info.path
            for info in remote.get_file_info(selector)
            if info.type == pafs.FileType.File and not info.base_name.startswith(("_", "."))
        )
        if not paths:
            raise CliError(f"no files for type {kind.name} under {where}")
        dataset = ds.dataset(paths, filesystem=filesystem, format="parquet")
        fragments = list(dataset.get_fragments())
        with ThreadPoolExecutor(FOOTER_THREADS) as pool:
            list(pool.map(lambda f: f.ensure_complete_metadata(), fragments))  # pyright: ignore[reportUnknownLambdaType, reportUnknownMemberType]
        arrays = [_group_stats(f.metadata) for f in fragments]  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
        groups[kind.name] = np.concatenate(arrays) if arrays else np.zeros((0, 5))
        footer_bytes[kind.name] = int(sum(f.metadata.serialized_size for f in fragments))  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
        folder.mkdir(parents=True, exist_ok=True)
        partial = folder / f"{kind.name}.partial.npz"
        np.savez(partial, groups=groups[kind.name], footer_bytes=footer_bytes[kind.name])
        os.replace(partial, cached)
        log(
            f"footers: {kind.name}: {len(fragments)} files, {len(groups[kind.name])} row groups, "
            f"{footer_bytes[kind.name] / 2**20:.1f} MiB of footers, "
            f"{time.perf_counter() - started:.1f} s"
        )
    return Footers(release, groups, footer_bytes, transfer.counts)


# ------------------------------------------------------------------------------ pieces


def tiles_area(key: str, tiles: Iterable[Tile]) -> Area:
    return area_from_mapping(key, {"name": key, "tiles": [list(t) for t in sorted(tiles)]})


def fetch_boxes(tiles: Iterable[Tile], bake: BakeSettings) -> list[list[float]]:
    """The boxes of the fetch region of a group of tiles, one per strip."""
    from citybake_cli.fetch import fetch_region

    region = fetch_region(tiles_area("piece", tiles), bake.tiles, bake.unit_m)
    return [part.box.as_list() for part in region.parts]


def tile_centres(tiles: Sequence[Tile], tile_m: float, unit_m: float) -> np.ndarray:
    """The longitude and latitude of each tile's centre."""
    out = np.zeros((len(tiles), 2), dtype=np.float64)
    by_strip: dict[int, list[int]] = {}
    for n, (strip, _, _) in enumerate(tiles):
        by_strip.setdefault(strip, []).append(n)
    for strip, rows in by_strip.items():
        grid = TileGrid.grid(strip, tile_m, unit_m)
        i = np.array([tiles[n][1] for n in rows], dtype=np.float64)
        j = np.array([tiles[n][2] for n in rows], dtype=np.float64)
        lon, lat = grid.tm.inverse((i + 0.5) * tile_m, (j + 0.5) * tile_m)
        out[rows, 0] = lon
        out[rows, 1] = lat
    return out


@dataclass
class Piece:
    key: str
    block: tuple[int, int, int, int]  # west, south, east, north in whole degrees
    tiles: list[Tile]
    download: int
    over_limit: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "block": list(self.block),
            "tiles": len(self.tiles),
            "download_bytes": self.download,
            "over_limit": self.over_limit,
        }


def make_pieces(
    name: str,
    tiles: Sequence[Tile],
    footers: Footers,
    bake: BakeSettings,
    settings: WorldSettings,
    log: Callable[[str], None] = print,
) -> list[Piece]:
    """The tiles grouped into blocks by their centre, a block over the download limit halved
    along its longer side down to the smallest block."""
    limit = settings.download_gb * GB
    centres = tile_centres(tiles, settings.tile_m, bake.unit_m)
    lon = np.minimum(centres[:, 0], 179.999999)
    lat = centres[:, 1]
    found: list[tuple[tuple[int, int, int, int], list[int], int, bool]] = []

    def visit(block: tuple[int, int, int, int], members: np.ndarray) -> None:
        if len(members) == 0:
            return
        west, south, east, north = block
        chosen = [tiles[int(n)] for n in members]
        download = footers.download(fetch_boxes(chosen, bake))
        width, height = east - west, north - south
        if download <= limit or (
            width <= settings.smallest_deg and height <= settings.smallest_deg
        ):
            found.append((block, members.tolist(), download, download > limit))
            return
        if width >= height and width > settings.smallest_deg:
            middle = west + (width + 1) // 2
            halves = ((west, south, middle, north), (middle, south, east, north))
            sides = lon[members] < middle
        else:
            middle = south + (height + 1) // 2
            halves = ((west, south, east, middle), (west, middle, east, north))
            sides = lat[members] < middle
        visit(halves[0], members[sides])
        visit(halves[1], members[~sides])

    size = settings.block_deg
    bx = np.floor((lon + 180.0) / size).astype(np.int64)
    by = np.floor((lat + 90.0) / size).astype(np.int64)
    for key_x, key_y in sorted(
        set(zip(bx.tolist(), by.tolist(), strict=True)), key=lambda k: (k[1], k[0])
    ):
        members = np.flatnonzero((bx == key_x) & (by == key_y))
        west, south = -180 + key_x * size, -90 + key_y * size
        visit((west, south, west + size, south + size), members)
        log(f"plan: block {west}, {south}: {len(members)} tiles in {len(found)} pieces so far")
    pieces: list[Piece] = []
    for n, (block, members, download, over) in enumerate(found, start=1):
        chosen = sorted(tiles[m] for m in members)
        pieces.append(Piece(f"{name}-{n:04d}", block, chosen, download, over))
    return pieces


# ------------------------------------------------------------------------------ the plan


@dataclass
class Choice:
    """What a plan is asked to take."""

    boxes: list[tuple[float, float, float, float]] = field(default_factory=lambda: [])
    countries: list[str] = field(default_factory=lambda: [])
    cells_file: Path | None = None
    tiles_file: Path | None = None
    skip_file: Path | None = None

    @property
    def default_rule(self) -> bool:
        return not (self.boxes or self.countries or self.cells_file or self.tiles_file)


def plan_folder(world_dir: Path, name: str) -> Path:
    return world_dir / PLANS / name


def check_name(name: str) -> None:
    if not NAME.fullmatch(name):
        raise CliError(f"plan {name!r}: a plan's name is lower-case letters, digits and hyphens")


def choose_tiles(
    choice: Choice,
    world_dir: Path,
    settings: WorldSettings,
    unit_m: float,
    log: Callable[[str], None] = print,
) -> tuple[set[Tile], int, str]:
    """The plan's tiles, the number of cells they come from, and the outline used."""
    size = settings.cell_deg
    tiles: set[Tile] = set()
    cells: set[Cell] = set()
    outline_used = "none (tiles and cells from files)"
    if choice.default_rule or choice.boxes or choice.countries:
        folder = fetch_outline(world_dir, settings, log)
        outline = read_outline(folder, settings)
        outline_used = (
            f"{settings.land_name} {settings.land_version}: {settings.land_file}, "
            f"{settings.islands_file}, {settings.countries_file} (field "
            f"{settings.country_field}), coast margin {settings.coast_margin_deg}°"
        )
        for code in choice.countries:
            outline.country(code)  # refuse an unknown code before any work
        if choice.default_rule or choice.boxes:
            boxes = choice.boxes or [(-180.0, -90.0, 180.0, 90.0)]
            candidates = cells_in_boxes(boxes, size)
            log(f"plan: {len(candidates)} cells to look at")
            cells.update(land_cells(candidates, outline, settings, settings.exclude))
        for code in choice.countries:
            polygons = outline.country(code)
            bounds = shapely.total_bounds(polygons).tolist()
            margin = settings.coast_margin_deg
            box = (bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin)
            found = meeting_cells(cells_in_boxes([box], size), polygons, size, margin)
            log(f"plan: country {code}: {len(found)} cells")
            cells.update(found)
    if choice.cells_file is not None:
        cells.update(read_cell_file(choice.cells_file, size))
    if cells:
        tiles.update(cells_to_tiles(sorted(cells), size, settings.tile_m, unit_m))
    if choice.tiles_file is not None:
        tiles.update(read_tile_file(choice.tiles_file, settings.tile_m, unit_m))
    if choice.skip_file is not None:
        tiles -= read_tile_file(choice.skip_file, settings.tile_m, unit_m)
    return tiles, len(cells), outline_used


def summary_text(plan: Mapping[str, Any]) -> str:
    pieces: list[dict[str, Any]] = plan["pieces"]
    km2 = plan["km2"]
    lines = [
        f"Plan {plan['name']}: release {plan['release']}",
        f"Tiles: {plan['tiles']} of {plan['tile_m']:g} m, {km2:,.0f} km², from {plan['cells']} "
        f"cells of {plan['cell_deg']}°",
        f"Outline: {plan['outline']}",
        f"Pieces: {len(pieces)}; download in total {plan['download_bytes'] / GB:.2f} GB "
        f"(footers of every fetch included: {plan['footer_bytes'] / GB:.3f} GB each)",
        f"Estimated output (an estimate, {plan['estimate']['basis']}): "
        f"{plan['estimate']['low_bytes'] / GB:.1f} to {plan['estimate']['high_bytes'] / GB:.1f} GB",
    ]
    over = [p["key"] for p in pieces if p["over_limit"]]
    if over:
        lines.append(
            f"Pieces over the download limit (blocks of the smallest size): {', '.join(over)}"
        )
    lines.append("")
    lines.append("Piece | block (W S E N) | tiles | download GB")
    for p in pieces:
        w, s, e, n = p["block"]
        lines.append(
            f"{p['key']} | {w} {s} {e} {n} | {p['tiles']} | {p['download_bytes'] / GB:.2f}"
            + (" (over the limit)" if p["over_limit"] else "")
        )
    return "\n".join(lines) + "\n"


def make_plan(
    name: str,
    choice: Choice,
    *,
    world_dir: Path,
    world_settings: WorldSettings,
    bake_settings_path: Path,
    release: str | None = None,
    catalog: str = CATALOG_URL,
    source: str = BUCKET,
    fetch_settings: FetchSettings | None = None,
    force: bool = False,
    log: Callable[[str], None] = print,
) -> Path:
    """Make the plan `name` in `data/world/plans/<name>/`; return its folder. Nothing is
    written before every input is read and checked."""
    check_name(name)
    folder = plan_folder(world_dir, name)
    if folder.exists() and not force:
        raise CliError(f"plan {name} exists in {folder}; give --force to make it again")
    fetch_settings = fetch_settings or FetchSettings()
    bake_text = bake_settings_path.read_text(encoding="utf-8")
    bake = plan_bake_settings(bake_text, world_settings)
    tiles, cells, outline_used = choose_tiles(choice, world_dir, world_settings, bake.unit_m, log)
    if not tiles:
        raise CliError(f"plan {name}: the choice holds no tile")
    release = release or latest_release(catalog, fetch_settings, log=log)
    log(f"plan {name}: {len(tiles)} tiles from release {release}")
    footers = read_footers(world_dir, release, source, fetch_settings, log=log)
    pieces = make_pieces(name, sorted(tiles), footers, bake, world_settings, log)
    km2 = len(tiles) * (world_settings.tile_m / 1000.0) ** 2
    plan: dict[str, Any] = {
        "name": name,
        "release": release,
        "source": source,
        "tile_m": world_settings.tile_m,
        "cell_deg": world_settings.cell_deg,
        "cells": cells,
        "tiles": len(tiles),
        "km2": km2,
        "outline": outline_used,
        "choice": {
            "default_rule": choice.default_rule,
            "boxes": [list(b) for b in choice.boxes],
            "countries": list(choice.countries),
            "cells_file": None if choice.cells_file is None else str(choice.cells_file),
            "tiles_file": None if choice.tiles_file is None else str(choice.tiles_file),
            "skip_file": None if choice.skip_file is None else str(choice.skip_file),
        },
        "footer_bytes": sum(footers.footer_bytes.values()),
        "transfer": footers.transfer,
        "download_bytes": sum(p.download for p in pieces),
        "estimate": {
            "basis": "bytes per km² of 4 km tiles of Kamikōchi and Bangkok",
            "low_bytes": round(km2 * world_settings.bytes_per_km2_low),
            "high_bytes": round(km2 * world_settings.bytes_per_km2_high),
        },
        "world": world_settings.as_dict(),
        "tool": {"name": "citybake", "version": __version__},
        "made_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "pieces": [p.as_dict() for p in pieces],
    }
    partial = folder.with_name(f".{name}.partial")
    shutil.rmtree(partial, ignore_errors=True)
    (partial / AREAS).mkdir(parents=True)
    for piece in pieces:
        text = f'name = "{piece.key}"\ntiles = [\n'
        text += "".join(f"  [{s}, {i}, {j}],\n" for s, i, j in piece.tiles) + "]\n"
        (partial / AREAS / f"{piece.key}.toml").write_text(text, encoding="utf-8", newline="\n")
    (partial / CATALOG).write_text(
        json.dumps({"latest": release}) + "\n", encoding="utf-8", newline="\n"
    )
    (partial / BAKE).write_text(bake_text, encoding="utf-8", newline="\n")
    (partial / PLAN).write_text(
        json.dumps(plan, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    text = summary_text(plan)
    (partial / SUMMARY).write_text(text, encoding="utf-8", newline="\n")
    if folder.exists():
        shutil.rmtree(folder)
    partial.rename(folder)
    log(text.rstrip())
    return folder


# ------------------------------------------------------------------------------ the run


def read_plan(world_dir: Path, name: str) -> dict[str, Any]:
    path = plan_folder(world_dir, name) / PLAN
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        raise CliError(f"plan {name}: cannot read {path}: {error}") from error


def done_tiles(tiles: Iterable[Tile], baked: Path, release: str, bake: BakeSettings) -> set[Tile]:
    """Check the actual files, including marked pieces and enabled companions."""
    from citybake_cli.verify_tile import verify_tile

    found: set[Tile] = set()
    for strip, i, j in tiles:
        try:
            grid = TileGrid.grid(strip, bake.tiles.size_m, bake.unit_m)
            verify_tile(strip_folder(baked, strip), grid, i, j, bake, release)
        except CliError:
            continue
        found.add((strip, i, j))
    return found


def piece_steps(tiles: Sequence[Tile], bake: BakeSettings, per_step: int) -> list[list[Tile]]:
    """The piece's tiles in steps of `per_step` chunks of the bake, in the bake's order."""
    from citybake_cli.warning import area_chunks

    found = area_tiles(tiles_area("piece", tiles), bake.tiles, bake.unit_m)
    chunks = area_chunks(found, bake.tiles.chunk)
    steps: list[list[Tile]] = []
    for start in range(0, len(chunks), per_step):
        step: list[Tile] = []
        for chunk in chunks[start : start + per_step]:
            strip = int(chunk.grid.strip)  # pyright: ignore[reportArgumentType]
            step.extend((strip, i, j) for i, j in chunk.tiles)
        steps.append(step)
    return steps


def complete_fetch(raw_area: Path, release: str) -> Path | None:
    folder = raw_area / release
    return folder if (folder / "manifest.json").is_file() else None


_RUN_LOCKS: dict[Path, Any] = {}


def hold_run_lock(world_dir: Path) -> None:
    """Hold `data/world/run.lock` for the life of the process, so that two runs never share
    the raw folder and the fetch's work folder; the system lets the lock go when the process
    ends, however it ends. A second run stops, saying so."""
    key = world_dir.resolve()
    if key in _RUN_LOCKS:
        return
    world_dir.mkdir(parents=True, exist_ok=True)
    stream = (world_dir / "run.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt

            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        stream.close()
        raise CliError(
            f"another world run is working in {world_dir}; runs of one data folder go one "
            "after the other"
        ) from None
    _RUN_LOCKS[key] = stream


def check_disk(where: Path, need: float, keep: float) -> None:
    where.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(where).free
    if free < need + keep:
        raise CliError(
            f"the disk of {where} has {free / GB:.1f} GB free, and the next piece needs "
            f"{need / GB:.1f} GB with {keep / GB:.1f} GB kept free; free some space and run again"
        )


def run_plan(
    name: str,
    *,
    world_dir: Path,
    baked: Path | None = None,
    pieces: int | None = None,
    keep_raw: bool = False,
    workers: int = 1,
    fetch_settings: FetchSettings | None = None,
    log: Callable[[str], None] = print,
    disk_free: Callable[[Path], int] | None = None,
    again: bool = False,
    recheck: bool = False,
) -> dict[str, Any]:
    """Run the plan `name`; return what was done. A piece whose marker names the plan's
    release counts as done without a tile of it being read. With `recheck` the tiles of
    marked pieces are checked as the others are, and the marker of a piece holding a tile
    that is not done is removed. With `again` every tile of the plan is baked again although
    the grid holds it from the plan's release, settings and tool version, and the plan's
    markers are cleared first; a run with `again` stopped and started again with it bakes its
    tiles from the start."""
    from citybake_cli.bake import load_attribution
    from citybake_cli.fetch import fetch
    from citybake_cli.tile_bake import bake_area

    if workers < 1:
        raise CliError(f"--workers must be 1 or more, not {workers}")
    hold_run_lock(world_dir)
    plan = read_plan(world_dir, name)
    folder = plan_folder(world_dir, name)
    world = world_settings_from(_toml_tables(plan["world"]), f"plan {name}")
    bake = plan_bake_settings((folder / BAKE).read_text(encoding="utf-8"), world)
    check_reference_extras(bake)  # before any piece is fetched
    release = str(plan["release"])
    baked = baked if baked is not None else world_dir / BAKED
    fetch_settings = fetch_settings or FetchSettings()
    table, attribution = load_attribution()
    raw_root = world_dir / RAW
    if again:
        for path in sorted((folder / DONE).glob("*")) if (folder / DONE).is_dir() else []:
            path.unlink()
    worked = 0
    totals = {
        "tiles": int(plan["tiles"]),
        "done": 0,
        "baked": 0,
        "pieces_done": 0,
        "pieces_skipped": 0,
    }
    for entry in plan["pieces"]:
        key = str(entry["key"])
        marker = folder / DONE / key
        if key != f"{name}-{totals['pieces_done'] + 1:04d}":
            raise CliError("invalid piece key")
        area = area_from_mapping(
            key, tomllib.loads((folder / AREAS / f"{key}.toml").read_text(encoding="utf-8"))
        )
        assert area.tiles is not None
        tiles = list(area.tiles)
        # A marker naming the release was written after every tile of the piece passed the
        # full check: the piece counts as done and no tile of it is read.
        marked = marker.is_file() and marker.read_text(encoding="utf-8").strip() == release
        if marked and not recheck:
            totals["done"] += len(tiles)
            totals["pieces_done"] += 1
            totals["pieces_skipped"] += 1
            log(f"{key}: marked done, not read")
            continue
        done = set() if again else done_tiles(tiles, baked, release, bake)
        left = len(tiles) - len(done)
        if marked and left:
            marker.unlink()
            marked = False
        if left and pieces is not None and worked >= pieces:
            break
        log(f"{key}: {len(done)} of {len(tiles)} tiles done")
        raw_area = raw_root / key
        if left:
            worked += 1
            fetched = complete_fetch(raw_area, release)
            if fetched is None:
                need = float(entry["download_bytes"]) * world.raw_per_download
                if disk_free is None:
                    check_disk(raw_root, need, world.keep_free_gb * GB)
                elif disk_free(raw_root) < need + world.keep_free_gb * GB:
                    raise CliError(
                        f"the disk of {raw_root} has {disk_free(raw_root) / GB:.1f} GB free, and "
                        f"the next piece needs {need / GB:.1f} GB with "
                        f"{world.keep_free_gb:.1f} GB kept free; free some space and run again"
                    )
                gigabytes = float(entry["download_bytes"]) / GB
                log(f"{key}: fetching release {release} ({gigabytes:.2f} GB)")
                fetch(
                    [area],
                    release,
                    data_dir=world_dir,
                    source=str(plan["source"]),
                    catalog=str(folder / CATALOG),
                    settings=fetch_settings,
                    log=log,
                    tiles=bake.tiles,
                    unit_m=bake.unit_m,
                )
                fetched = complete_fetch(raw_area, release)
                assert fetched is not None
            steps = piece_steps(tiles, bake, world.chunks_per_step)
            for number, step in enumerate(steps, start=1):
                missing = [t for t in step if t not in done]
                if not missing:
                    continue
                started = time.perf_counter()
                bake_area(
                    tiles_area(f"{key}-s{number:03d}", missing),
                    fetched,
                    baked,
                    bake,
                    table,
                    attribution,
                    log=lambda _: None,
                    workers=workers,
                )
                done.update(missing)
                totals["baked"] += len(missing)
                log(
                    f"{key}: step {number} of {len(steps)}: {len(missing)} tiles in "
                    f"{time.perf_counter() - started:.1f} s; piece {len(done)} of {len(tiles)}"
                )
            left = len(tiles) - len(done_tiles(tiles, baked, release, bake))
            if left:
                raise CliError(f"{key}: {left} tiles are not done after its steps")
        active = raw_area / release
        if not keep_raw and (active / "manifest.json").is_file():
            m = json.loads((active / "manifest.json").read_bytes())
            if (
                active.resolve().parent != raw_area.resolve()
                or raw_area.is_symlink()
                or raw_area.is_junction()
                or active.is_symlink()
                or active.is_junction()
                or m["area"] != key
                or m["release"] != release
            ):
                raise CliError("foreign raw folder")
            shutil.rmtree(active)
            if not any(raw_area.iterdir()):
                raw_area.rmdir()
        if not marked:
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.write_text(release + "\n", encoding="utf-8", newline="\n")
        totals["done"] += len(tiles)
        totals["pieces_done"] += 1
        log(
            f"{key}: done; plan {totals['done']} of {totals['tiles']} tiles done, "
            f"{totals['tiles'] - totals['done']} left"
        )
    log(
        f"plan {name}: {totals['pieces_done']} of {len(plan['pieces'])} pieces done, "
        f"{totals['baked']} tiles baked in this run"
    )
    return totals


def _toml_tables(world: Mapping[str, Any]) -> dict[str, Any]:
    """`WorldSettings.as_dict` back in the tables of `world.toml`."""
    return {
        "tiles": {"size_m": world["tile_m"]},
        "cells": {"size_deg": world["cell_deg"], "coast_margin_deg": world["coast_margin_deg"]},
        "land": {
            "name": world["land_name"],
            "version": world["land_version"],
            "url": world["land_url"],
            "land": world["land_file"],
            "minor_islands": world["islands_file"],
            "countries": world["countries_file"],
            "country_field": world["country_field"],
            "exclude": list(world["exclude"]),
            "timeout_s": world["timeout_s"],
        },
        "pieces": {
            "download_gb": world["download_gb"],
            "block_deg": world["block_deg"],
            "smallest_deg": world["smallest_deg"],
        },
        "run": {
            "chunks_per_step": world["chunks_per_step"],
            "keep_free_gb": world["keep_free_gb"],
            "raw_per_download": world["raw_per_download"],
        },
        "estimate": {
            "bytes_per_km2_low": world["bytes_per_km2_low"],
            "bytes_per_km2_high": world["bytes_per_km2_high"],
        },
    }


__all__ = [
    "Choice",
    "Footers",
    "WorldSettings",
    "load_world_settings",
    "make_plan",
    "read_footers",
    "run_plan",
]
