"""`citybake fetch`: raw Overture data of areas, from one release, with a manifest.

The region of an area: its tiles by `[tiles]` of the bake settings (`citybake_cli.areas`),
their rectangle widened on every side by the margin (`[tiles] margin_m`, or `--margin`), its
outline at points at most 100 m apart taken through the inverse of the tiles' system, and the
smallest box in degrees holding those points (one rectangle per strip in grid mode). A
feature is fetched when its `bbox` overlaps that box.

Two steps per type:

1. **Remote read, with pyarrow.** One read per type for all areas of the run: the type's
   files are opened as one dataset, their footers are read in parallel, and only the row
   groups whose `bbox` statistics overlap one of the regions' boxes are fetched, with every
   column. The rows are written batch by batch to a local work file, so that a type is
   never held in memory whole; the peak of Arrow's allocator is recorded.
2. **Per area, with DuckDB.** The type's SQL file (`sql/fetch_<type>.sql`) runs over the
   work file once per area: the box filter, the geometry as plain WKB, the JSON text
   copies of the nested columns, and the order by place (`sql/place_key.sql`: the Morton
   code of the box centre on a fixed world grid), then by id. Each area's file is written
   with `COPY` in row groups of 16 384 rows, whose statistics give the extremes of `bbox`,
   so that a reader of part of the area skips the other row groups. DuckDB sorts beyond
   memory in its spill folder.

An area already fetched from the release counts as done only when its fetched box holds the
new region's box; otherwise the fetch stops before reading any data and asks for `--force`,
since a raw folder is never overwritten silently.

Why not DuckDB for the remote read as well: over the network DuckDB fetches the deeply
nested columns of the segment type in many small requests. Measured on Kamikōchi's six
row groups of segments: 413 s with DuckDB, 138 s with its prefetch setting, 21 s with
pyarrow; the same rows read from a local file take DuckDB well under a second.

Everything goes into a hidden partial folder per area, renamed to the release id when
every type and the manifest are written.

Network drops are retried in two layers: the S3 client retries each request, and when the
read of a type still fails with a network error, the whole read of that type runs again
after a pause (`retries.py`). The types already written stay.
"""

from __future__ import annotations

import functools
import hashlib
import json
import math
import operator
import os
import shutil
import time
import tomllib
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime
from importlib.resources import files
from pathlib import Path
from string import Template
from typing import Any

import duckdb
import pyarrow
import pyarrow.dataset as ds
import pyarrow.fs as pafs
import pyarrow.parquet as pq

from citybake.settings import BakeSettings, TileSettings
from citybake_cli import __version__
from citybake_cli.areas import OUTLINE_STEP_M, Area, Box, area_tiles, ring_in_degrees
from citybake_cli.errors import CliError
from citybake_cli.footercache import Transfer
from citybake_cli.overture import BUCKET, BUCKET_REGION, TYPES, OvertureType
from citybake_cli.retries import FetchSettings, with_retries

AWS_VARIABLES = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN")
FOOTER_THREADS = 32
ROW_GROUP_ROWS = 16_384  # rows per row group of a fetched file; a starting value
# The remote read's batches and how many of them the scanner reads ahead in each file (it
# reads up to 4 files at a time, pyarrow's default): about 65 536 rows ahead per file,
# whatever the area. With pyarrow's defaults (131 072 rows a batch, 16 ahead) the peak grew
# with the type: 48 to 63 MB for a synthetic type of 74 MB, against 14 to 15 MB with these
# (measured on 2026-11-25, 400 000 rows in row groups of 2 048). Starting values; their effect
# on the time of a read from the bucket is not measured.
SCAN_BATCH_ROWS = 16_384
SCAN_READAHEAD_BATCHES = 4


@dataclass
class TypeResult:
    seconds: float
    bytes_read: int
    plan: str
    arrow_bytes: int = 0
    arrow_peak: int = 0
    rows: dict[str, int] = field(default_factory=dict)


@dataclass(frozen=True)
class ReadResult:
    """One type's remote read: the plan text, the bytes read, and the rows written to the
    work file with their size in Arrow memory and the peak of Arrow's allocator."""

    plan: str
    bytes_read: int
    rows: int
    arrow_bytes: int
    arrow_peak: int


# ------------------------------------------------------------------------------ the region


def read_bake_settings(path: Path) -> BakeSettings:
    """The bake settings file, checked; its `[tiles]` and `[format] unit_m` give the tiles
    the fetch covers."""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise CliError(f"cannot read the bake settings {path}: {error}") from error
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError as error:
        raise CliError(f"{path} is not valid TOML: {error}") from error
    return BakeSettings.from_mapping(data)


@dataclass(frozen=True)
class RegionPart:
    """The region in one grid: the strip (None in point mode), the range of the area's
    tiles (first i, first j, last i, last j), their rectangle widened by the margin in
    metres of the grid's system (west, south, east, north), and its box in degrees."""

    strip: int | None
    tiles: tuple[int, int, int, int]
    extent_m: tuple[float, float, float, float]
    box: Box

    def as_dict(self) -> dict[str, Any]:
        i0, j0, i1, j1 = self.tiles
        return {
            "strip": self.strip,
            "tiles": {"i": [i0, i1], "j": [j0, j1]},
            "extent_m": list(self.extent_m),
            "box": self.box.as_list(),
        }


@dataclass(frozen=True)
class FetchRegion:
    """What a fetch takes for one area: the tile settings and margin it was made from, its
    part per grid, and the box in degrees that holds every part."""

    mode: str
    size_m: float
    unit_m: float
    margin_m: float
    parts: tuple[RegionPart, ...]
    box: Box

    def as_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "size_m": self.size_m,
            "unit_m": self.unit_m,
            "margin_m": self.margin_m,
            "outline_step_m": OUTLINE_STEP_M,
            "parts": [part.as_dict() for part in self.parts],
            "box": self.box.as_list(),
        }


def check_margin(margin_m: float, name: str = "the margin") -> float:
    if not (math.isfinite(margin_m) and margin_m >= 0):
        raise CliError(f"{name} must be 0 or more metres, not {margin_m}")
    return float(margin_m)


def fetch_region(
    area: Area, tiles: TileSettings, unit_m: float, margin_m: float | None = None
) -> FetchRegion:
    """The region of an area: per grid the rectangle of its tiles widened by the margin
    (`margin_m`, else `[tiles] margin_m`), its outline at points at most 100 m apart taken
    through the inverse of the grid's system, and the smallest box in degrees holding all
    those points."""
    margin = check_margin(tiles.margin_m if margin_m is None else margin_m)
    parts: list[RegionPart] = []
    for grid, cells in area_tiles(area, tiles, unit_m):
        i0 = min(i for i, _ in cells)
        i1 = max(i for i, _ in cells)
        j0 = min(j for _, j in cells)
        j1 = max(j for _, j in cells)
        n = grid.size_m
        extent = (i0 * n - margin, j0 * n - margin, (i1 + 1) * n + margin, (j1 + 1) * n + margin)
        ring = ring_in_degrees(grid.tm, *extent)
        west, south = ring.min(axis=0).tolist()
        east, north = ring.max(axis=0).tolist()
        parts.append(
            RegionPart(grid.strip, (i0, j0, i1, j1), extent, Box(west, south, east, north))
        )
    box = Box(
        min(p.box.west for p in parts),
        min(p.box.south for p in parts),
        max(p.box.east for p in parts),
        max(p.box.north for p in parts),
    )
    return FetchRegion(tiles.mode, tiles.size_m, unit_m, margin, tuple(parts), box)


def covers(manifest: Mapping[str, Any], region: FetchRegion) -> bool:
    """Whether a fetch's manifest names a fetched box that holds the region's box."""
    fetched = manifest.get("box")
    if not isinstance(fetched, list) or len(fetched) != 4:  # pyright: ignore[reportUnknownArgumentType]
        return False
    return Box(*(float(v) for v in fetched)).holds(region.box)  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]


def outline_record(area: Area) -> dict[str, Any]:
    """The area's outline as the manifest records it: an area of tiles as its tiles."""
    if area.tiles is not None:
        return {"tiles": [list(t) for t in area.tiles], "box": area.box.as_list()}
    polygon = area.polygon
    return {
        "anchor": list(area.anchor) if area.has_anchor else None,
        "size_m": None if polygon is not None else list(area.size_m),
        "polygon": None
        if polygon is None
        else [[float(x), float(y)] for x, y in polygon.exterior.coords],
        "box": area.box.as_list(),
    }


# ------------------------------------------------------------------------------ the reads


def fetch_sql(kind: OvertureType) -> str:
    return files("citybake_cli").joinpath("sql", f"fetch_{kind.name}.sql").read_text("utf-8")


def place_key_sql() -> str:
    return files("citybake_cli").joinpath("sql", "place_key.sql").read_text("utf-8")


def sql_string(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def area_query(kind: OvertureType, work_file: Path, box: Box) -> str:
    """The type's query over the work file for one region's box."""
    return Template(fetch_sql(kind)).substitute(
        files=sql_string(work_file.as_posix()),
        west=repr(box.west),
        south=repr(box.south),
        east=repr(box.east),
        north=repr(box.north),
    )


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def s3_options(settings: FetchSettings) -> dict[str, Any]:
    """The S3 client's attempts per request and, when set, its timeouts."""
    options: dict[str, Any] = {
        "retry_strategy": pafs.AwsStandardS3RetryStrategy(max_attempts=settings.client_attempts)
    }
    if settings.s3_connect_s:
        options["connect_timeout"] = settings.s3_connect_s
    if settings.s3_request_s:
        options["request_timeout"] = settings.s3_request_s
    return options


def filesystem_and_root(
    source: str, settings: FetchSettings | None = None
) -> tuple[pafs.FileSystem, str]:
    """The filesystem of a release root: the public bucket, read without credentials, or a
    local folder of the same layout."""
    if source.startswith("s3://"):
        for name in AWS_VARIABLES:
            os.environ.pop(name, None)
        options = s3_options(settings or FetchSettings())
        filesystem = pafs.S3FileSystem(anonymous=True, region=BUCKET_REGION, **options)
        return filesystem, source.removeprefix("s3://")
    return pafs.LocalFileSystem(), Path(source).resolve().as_posix()


def box_filter(boxes: Sequence[Box]) -> ds.Expression:
    """Rows whose bbox overlaps at least one box on all four sides."""
    parts = [
        (ds.field("bbox", "xmin") <= box.east)
        & (ds.field("bbox", "xmax") >= box.west)
        & (ds.field("bbox", "ymin") <= box.north)
        & (ds.field("bbox", "ymax") >= box.south)
        for box in boxes
    ]
    return functools.reduce(operator.or_, parts)


# Every pool that measures a read stays alive for the life of the process: a buffer it
# allocated may outlive the read (a batch still referenced, a read-ahead task of a scan
# that stopped on an error), and freeing such a buffer after its pool is gone would crash.
_MEASURING_POOLS: list[pyarrow.MemoryPool] = []


def measuring_pool(parent: pyarrow.MemoryPool) -> pyarrow.MemoryPool:
    """A new pool over `parent` whose `max_memory` is the peak of what was allocated
    through it, kept alive for the life of the process."""
    pool = pyarrow.proxy_memory_pool(parent)
    _MEASURING_POOLS.append(pool)
    return pool


def work_schema(schema: pyarrow.Schema) -> pyarrow.Schema:
    """The schema of the work file: the GeoParquet entry kept so that DuckDB reads the
    geometry as its GEOMETRY type, without the source file's bounding box."""
    metadata = dict(schema.metadata or {})
    if b"geo" in metadata:
        geo = json.loads(metadata[b"geo"])
        for column in geo.get("columns", {}).values():
            column.pop("bbox", None)
        metadata[b"geo"] = json.dumps(geo).encode()
    return schema.with_metadata(metadata)


def read_type(
    filesystem: pafs.FileSystem,
    root: str,
    release: str,
    kind: OvertureType,
    boxes: Sequence[Box],
    work_file: Path,
) -> ReadResult:
    """Fetch the rows of one type that overlap the boxes, every column, and write them to
    `work_file` batch by batch, never holding the type whole. Returns the plan text (row
    groups scanned per file), the bytes read (the compressed size of the row groups fetched
    plus the file footers, as the files' own metadata states them), the rows written, their
    size in Arrow memory, and the peak of Arrow's allocator during the read."""
    folder = f"{root.rstrip('/')}/{release}/theme={kind.theme}/type={kind.name}"
    selector = pafs.FileSelector(folder, allow_not_found=True)
    paths = sorted(
        info.path
        for info in filesystem.get_file_info(selector)
        if info.type == pafs.FileType.File and not info.base_name.startswith(("_", "."))
    )
    if not paths:
        raise CliError(f"no files for type {kind.name} under {folder}")
    dataset = ds.dataset(paths, filesystem=filesystem, format="parquet")
    fragments = list(dataset.get_fragments())
    with ThreadPoolExecutor(FOOTER_THREADS) as pool:
        list(pool.map(lambda f: f.ensure_complete_metadata(), fragments))
    condition = box_filter(boxes)
    pieces: list[Any] = []
    lines: list[str] = []
    total_groups = 0
    bytes_read = 0
    for fragment in fragments:
        metadata = fragment.metadata
        total_groups += metadata.num_row_groups
        bytes_read += metadata.serialized_size
        chosen = [
            rg.id
            for piece in fragment.split_by_row_group(filter=condition)
            for rg in piece.row_groups
        ]
        for index in chosen:
            group = metadata.row_group(index)
            bytes_read += sum(
                group.column(i).total_compressed_size for i in range(group.num_columns)
            )
        if chosen:
            pieces.append(fragment.subset(row_group_ids=chosen))
            lines.append(f"{fragment.path}: row groups {chosen} of {metadata.num_row_groups}")
    scanned = sum(len(p.row_groups) for p in pieces)
    header = [
        f"type: {kind.name}",
        f"files: {len(fragments)}",
        f"row groups scanned: {scanned} / {total_groups}",
        f"bytes read (row groups fetched plus footers): {bytes_read}",
        "filter: " + str(condition),
        "",
    ]
    rows = 0
    arrow_bytes = 0
    previous = pyarrow.default_memory_pool()
    pool = measuring_pool(previous)
    pyarrow.set_memory_pool(pool)
    try:
        with pq.ParquetWriter(work_file, work_schema(dataset.schema), compression="zstd") as out:
            if pieces:
                selected = ds.FileSystemDataset(pieces, dataset.schema, dataset.format, filesystem)
                batches = selected.to_batches(
                    filter=condition,
                    batch_size=SCAN_BATCH_ROWS,
                    batch_readahead=SCAN_READAHEAD_BATCHES,
                    memory_pool=pool,
                )
                for batch in batches:
                    if batch.num_rows:
                        out.write_batch(batch)
                        rows += batch.num_rows
                        arrow_bytes += batch.nbytes
        peak = int(pool.max_memory() or 0)
    finally:
        pyarrow.set_memory_pool(previous)
    return ReadResult("\n".join(header + lines) + "\n", bytes_read, rows, arrow_bytes, peak)


def connect(data_dir: Path) -> duckdb.DuckDBPyConnection:
    """A DuckDB connection that keeps its spill files and any extension inside `data_dir`,
    with the place key's macros (`sql/place_key.sql`) defined."""
    work = data_dir / "duckdb"
    (work / "extensions").mkdir(parents=True, exist_ok=True)
    (work / "tmp").mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute(f"SET extension_directory = {sql_string((work / 'extensions').as_posix())}")
    con.execute(f"SET temp_directory = {sql_string((work / 'tmp').as_posix())}")
    con.execute(place_key_sql())
    return con


def fetch(
    areas: Sequence[Area],
    release: str,
    *,
    data_dir: Path,
    source: str = BUCKET,
    force: bool = False,
    catalog: str = "",
    types: Sequence[OvertureType] = TYPES,
    settings: FetchSettings | None = None,
    retries: Sequence[dict[str, Any]] = (),
    sleep: Callable[[float], None] | None = None,
    log: Callable[[str], None] = print,
    tiles: TileSettings | None = None,
    unit_m: float = 0.1,
    margin_m: float | None = None,
) -> list[Path]:
    """Fetch every type of `areas` from `release` over each area's region (`fetch_region`
    by `tiles`, the coordinate unit and `margin_m`, which overrides `tiles.margin_m`);
    return the release folders written. `retries` are those of the catalogue read before;
    the manifest lists them with the retries of the types. An area already fetched from the
    release is skipped when its fetched box holds the region's box; when it does not, the
    fetch stops before reading anything unless `force`."""
    settings = settings or FetchSettings()
    tiles = tiles or TileSettings()
    regions = {area.key: fetch_region(area, tiles, unit_m, margin_m) for area in areas}
    record: list[dict[str, Any]] = list(retries)
    raw = data_dir / "raw"
    todo: list[Area] = []
    short: list[str] = []
    for area in areas:
        final = raw / area.key / release
        if final.is_dir() and not force:
            if covers(read_manifest(final), regions[area.key]):
                log(f"{area.key}: release {release} is already fetched; nothing to do")
            else:
                short.append(
                    f"area {area.key}: the fetch of release {release} in {final} does not hold "
                    f"its tiles with a {regions[area.key].margin_m:g} m margin; run "
                    f"`citybake fetch {area.key} --force` to fetch it again"
                )
        else:
            todo.append(area)
    if short:
        raise CliError("; ".join(short))
    if not todo:
        return []

    partials = {area.key: raw / area.key / f".{release}.partial" for area in todo}
    for path in partials.values():
        if path.exists():
            shutil.rmtree(path)
        (path / "plans").mkdir(parents=True)
    work = raw / f".work-{release}"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)

    remote = source.startswith("s3://")
    started = time.perf_counter()
    started_at = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    results: dict[str, TypeResult] = {}
    current = ""
    try:
        filesystem, root = filesystem_and_root(source, settings)
        transfer = Transfer(data_dir)
        if remote:
            filesystem = transfer.wrap(filesystem)
        con = connect(data_dir)
        boxes = [regions[area.key].box for area in todo]
        for kind in types:
            current = kind.name
            t0 = time.perf_counter()
            work_file = work / f"{kind.name}.parquet"
            read = with_retries(
                functools.partial(read_type, filesystem, root, release, kind, boxes, work_file),
                kind.name,
                settings.type_retries,
                settings,
                record=record,
                sleep=sleep,
                log=log,
            )
            result = TypeResult(
                seconds=0.0,
                bytes_read=read.bytes_read,
                plan=read.plan,
                arrow_bytes=read.arrow_bytes,
                arrow_peak=read.arrow_peak,
            )
            for area in todo:
                target = partials[area.key] / f"{kind.name}.parquet"
                query = area_query(kind, work_file, regions[area.key].box)
                con.execute(
                    f"COPY ({query}) TO {sql_string(target.as_posix())} "
                    f"(FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE {ROW_GROUP_ROWS})"
                )
                (partials[area.key] / "plans" / f"{kind.name}.txt").write_text(
                    read.plan, encoding="utf-8", newline="\n"
                )
                result.rows[area.key] = pq.read_metadata(target).num_rows
            work_file.unlink()
            result.seconds = time.perf_counter() - t0
            results[kind.name] = result
            counts = ", ".join(f"{k} {v}" for k, v in result.rows.items())
            log(
                f"{kind.name}: {result.seconds:.1f} s, {result.bytes_read / 2**20:.1f} MiB read, "
                f"Arrow peak {result.arrow_peak / 2**20:.1f} MiB; rows: {counts}"
            )
        con.close()
    except (duckdb.Error, OSError, pyarrow.ArrowException, CliError) as error:
        for path in [*partials.values(), work]:
            shutil.rmtree(path, ignore_errors=True)
        raise CliError(f"fetch failed at type {current}: {error}") from error
    except BaseException:
        for path in [*partials.values(), work]:
            shutil.rmtree(path, ignore_errors=True)
        raise
    shutil.rmtree(work, ignore_errors=True)

    total_seconds = time.perf_counter() - started
    total_bytes = sum(r.bytes_read for r in results.values())
    arrow_peak = max((r.arrow_peak for r in results.values()), default=0)
    written: list[Path] = []
    for area in todo:
        partial = partials[area.key]
        manifest = {
            "area": area.key,
            "name": area.name,
            "box": regions[area.key].box.as_list(),
            "outline": outline_record(area),
            "region": regions[area.key].as_dict(),
            "release": release,
            "catalog": catalog,
            "source": source,
            "fetched_at": started_at,
            "tool": {"name": "citybake", "version": __version__},
            "duckdb": duckdb.__version__,
            "pyarrow": pyarrow.__version__,
            "spatial_extension": False,
            "access": "anonymous S3, no credentials" if remote else "local files",
            "settings": settings.as_dict(),
            "run": {
                "areas": [a.key for a in todo],
                "seconds": round(total_seconds, 3),
                "bytes_read": total_bytes,
                "transfer": transfer.counts,
                "arrow_peak_bytes": arrow_peak,
                "retries": record,
                "note": (
                    "time and bytes are those of the whole run, shared by its areas; bytes "
                    "are the compressed size of the row groups fetched plus the file footers; "
                    "the seconds of a type include the pauses of its retries; the Arrow peak "
                    "is that of Arrow's allocator during the remote reads, and a type's Arrow "
                    "bytes the size its rows would take in Arrow memory read whole"
                ),
            },
            "types": {
                name: {
                    "file": f"{name}.parquet",
                    "rows": result.rows[area.key],
                    "sha256": sha256_of(partial / f"{name}.parquet"),
                    "file_bytes": (partial / f"{name}.parquet").stat().st_size,
                    "run_seconds": round(result.seconds, 3),
                    "run_bytes_read": result.bytes_read,
                    "run_arrow_bytes": result.arrow_bytes,
                    "run_arrow_peak_bytes": result.arrow_peak,
                    "plan": f"plans/{name}.txt",
                }
                for name, result in results.items()
            },
        }
        (partial / "manifest.json").write_text(
            json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
            newline="\n",
        )
        final = raw / area.key / release
        if final.exists():
            shutil.rmtree(final)
        partial.rename(final)
        written.append(final)
        log(f"{area.key}: written to {final}")
    return written


def latest_fetch(data_dir: Path, area_key: str) -> Path:
    """The release folder of the most recent complete fetch of an area."""
    folder = data_dir / "raw" / area_key
    manifests = sorted(folder.glob("*/manifest.json")) if folder.is_dir() else []
    complete = [m.parent for m in manifests if not m.parent.name.startswith(".")]
    if not complete:
        raise CliError(
            f"area {area_key} has no complete fetch; run `citybake fetch {area_key}` first"
        )
    return max(
        complete,
        key=lambda p: json.loads((p / "manifest.json").read_text("utf-8"))["fetched_at"],
    )


def read_manifest(folder: Path) -> dict[str, Any]:
    """The manifest of a release folder; an empty mapping when it cannot be read, which
    covers no region."""
    try:
        data = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    except OSError, ValueError:
        return {}
    return data if isinstance(data, dict) else {}  # pyright: ignore[reportUnknownVariableType]
