"""`citybake fetch`: raw Overture data of the test areas, from one release, with a manifest.

Two steps per type:

1. **Remote read, with pyarrow.** One read per type for all areas of the run: the type's
   files are opened as one dataset, their footers are read in parallel, and only the row
   groups whose `bbox` statistics overlap one of the areas' boxes are fetched, with every
   column. The result goes to a local work file.
2. **Per area, with DuckDB.** The type's SQL file (`sql/fetch_<type>.sql`) runs over the
   work file once per area: the box filter, the geometry as plain WKB and the JSON text
   copies of the nested columns. Each area's file is written with `COPY`.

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
import operator
import os
import shutil
import time
from collections.abc import Callable, Sequence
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

from citybake_cli import __version__
from citybake_cli.areas import Area
from citybake_cli.errors import CliError
from citybake_cli.overture import BUCKET, BUCKET_REGION, TYPES, OvertureType
from citybake_cli.retries import FetchSettings, with_retries

AWS_VARIABLES = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN")
FOOTER_THREADS = 32


@dataclass
class TypeResult:
    seconds: float
    bytes_read: int
    plan: str
    rows: dict[str, int] = field(default_factory=dict)


def fetch_sql(kind: OvertureType) -> str:
    return files("citybake_cli").joinpath("sql", f"fetch_{kind.name}.sql").read_text("utf-8")


def sql_string(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def area_query(kind: OvertureType, work_file: Path, area: Area) -> str:
    box = area.box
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


def box_filter(areas: Sequence[Area]) -> ds.Expression:
    """Rows whose bbox overlaps at least one area's box on all four sides."""
    parts = [
        (ds.field("bbox", "xmin") <= a.box.east)
        & (ds.field("bbox", "xmax") >= a.box.west)
        & (ds.field("bbox", "ymin") <= a.box.north)
        & (ds.field("bbox", "ymax") >= a.box.south)
        for a in areas
    ]
    return functools.reduce(operator.or_, parts)


def read_type(
    filesystem: pafs.FileSystem, root: str, release: str, kind: OvertureType, areas: Sequence[Area]
) -> tuple[pyarrow.Table, str, int]:
    """Fetch the rows of one type that overlap the areas, every column. Returns the table,
    the plan text (row groups scanned per file) and the bytes read: the compressed size of
    the row groups fetched plus the file footers, as the files' own metadata states them."""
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
    condition = box_filter(areas)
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
    if pieces:
        selected = ds.FileSystemDataset(pieces, dataset.schema, dataset.format, filesystem)
        table = selected.to_table(filter=condition)
    else:
        table = dataset.schema.empty_table()
    return table, "\n".join(header + lines) + "\n", bytes_read


def write_work_file(table: pyarrow.Table, path: Path) -> None:
    """The fetched rows as a local Parquet file, the GeoParquet entry kept so that DuckDB
    reads the geometry as its GEOMETRY type, without the source file's bounding box."""
    metadata = dict(table.schema.metadata or {})
    if b"geo" in metadata:
        geo = json.loads(metadata[b"geo"])
        for column in geo.get("columns", {}).values():
            column.pop("bbox", None)
        metadata[b"geo"] = json.dumps(geo).encode()
    pq.write_table(table.replace_schema_metadata(metadata), path, compression="zstd")


def connect(data_dir: Path) -> duckdb.DuckDBPyConnection:
    """A DuckDB connection that keeps its spill files and any extension inside `data_dir`."""
    work = data_dir / "duckdb"
    (work / "extensions").mkdir(parents=True, exist_ok=True)
    (work / "tmp").mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute(f"SET extension_directory = {sql_string((work / 'extensions').as_posix())}")
    con.execute(f"SET temp_directory = {sql_string((work / 'tmp').as_posix())}")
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
) -> list[Path]:
    """Fetch every type of `areas` from `release`; return the release folders written.
    `retries` are those of the catalogue read before; the manifest lists them with the
    retries of the types."""
    settings = settings or FetchSettings()
    record: list[dict[str, Any]] = list(retries)
    raw = data_dir / "raw"
    todo: list[Area] = []
    for area in areas:
        final = raw / area.key / release
        if final.is_dir() and not force:
            log(f"{area.key}: release {release} is already fetched; nothing to do")
        else:
            todo.append(area)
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
        con = connect(data_dir)
        for kind in types:
            current = kind.name
            t0 = time.perf_counter()
            table, plan, bytes_read = with_retries(
                functools.partial(read_type, filesystem, root, release, kind, todo),
                kind.name,
                settings.type_retries,
                settings,
                record=record,
                sleep=sleep,
                log=log,
            )
            work_file = work / f"{kind.name}.parquet"
            write_work_file(table, work_file)
            del table
            result = TypeResult(seconds=0.0, bytes_read=bytes_read, plan=plan)
            for area in todo:
                target = partials[area.key] / f"{kind.name}.parquet"
                con.execute(
                    f"COPY (SELECT * FROM ({area_query(kind, work_file, area)}) ORDER BY id) "
                    f"TO {sql_string(target.as_posix())} (FORMAT parquet, COMPRESSION zstd)"
                )
                (partials[area.key] / "plans" / f"{kind.name}.txt").write_text(
                    plan, encoding="utf-8", newline="\n"
                )
                result.rows[area.key] = pq.read_metadata(target).num_rows
            work_file.unlink()
            result.seconds = time.perf_counter() - t0
            results[kind.name] = result
            counts = ", ".join(f"{k} {v}" for k, v in result.rows.items())
            log(
                f"{kind.name}: {result.seconds:.1f} s, {result.bytes_read / 2**20:.1f} MiB read; "
                f"rows: {counts}"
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
    written: list[Path] = []
    for area in todo:
        partial = partials[area.key]
        manifest = {
            "area": area.key,
            "name": area.name,
            "box": area.box.as_list(),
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
                "retries": record,
                "note": (
                    "time and bytes are those of the whole run, shared by its areas; bytes "
                    "are the compressed size of the row groups fetched plus the file footers; "
                    "the seconds of a type include the pauses of its retries"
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
