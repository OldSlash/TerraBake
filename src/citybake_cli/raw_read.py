"""The raw rows of a chunk: from the fetched files of an area, the rows whose `bbox`
overlaps a box in degrees, sorted by Overture id.

The fetch writes each type's rows ordered by place in row groups of 16 384 rows whose
statistics give the extremes of `bbox` (`citybake_cli.fetch`). A read first keeps the row
groups whose statistics overlap the box (all of them where a file has no such statistics),
then, reading those groups one at a time, each row whose own `bbox` overlaps it, and sorts
what is left by id, so that the bake never depends on the order of the rows in the file. For
the bake of a set it also gives each row the last chunk whose box the row overlaps, by the
same test, so that what the bake keeps about a row can be released once that chunk is done.

The box of a rectangle in metres is taken as the fetch takes its region: the rectangle's
outline at points at most 100 m apart through the inverse of the grid's system, and the
smallest box in degrees holding them. A chunk's rectangle is widened by `READ_PAD_M` first,
so that a feature whose projected edge reaches a tile by less than the bend of a straight
edge between those points is read too; reading more rows never changes a tile.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from citybake.layers.base import RawLayer
from citybake.tiles import TileGrid
from citybake_cli.areas import Box, ring_in_degrees
from citybake_cli.errors import CliError

READ_PAD_M = 10.0  # metres added around a chunk's rectangle before it is turned into degrees
BBOX_LEAVES = ("bbox.xmin", "bbox.xmax", "bbox.ymin", "bbox.ymax")
LAST_READER = "last_reader"  # the column a read given the chunks' read boxes adds


def region_box(grid: TileGrid, extent_m: Sequence[float], pad_m: float = READ_PAD_M) -> Box:
    """The box in degrees holding a rectangle of the grid's system (west, south, east, north
    in metres) widened by `pad_m`."""
    west, south, east, north = (float(v) for v in extent_m)
    ring = ring_in_degrees(grid.tm, west - pad_m, south - pad_m, east + pad_m, north + pad_m)
    lon_min, lat_min = ring.min(axis=0).tolist()
    lon_max, lat_max = ring.max(axis=0).tolist()
    return Box(lon_min, lat_min, lon_max, lat_max)


@dataclass
class ReadFigures:
    """What one read did: row groups read of all, rows in the groups read, rows kept."""

    groups_read: int = 0
    groups: int = 0
    rows_in_groups: int = 0
    rows: int = 0

    def add(self, other: ReadFigures) -> None:
        self.groups_read += other.groups_read
        self.groups += other.groups
        self.rows_in_groups += other.rows_in_groups
        self.rows += other.rows

    def as_dict(self) -> dict[str, int]:
        return {
            "row_groups_read": self.groups_read,
            "row_groups": self.groups,
            "rows_in_groups_read": self.rows_in_groups,
            "rows": self.rows,
        }


def _overlaps(row_group: Any, leaf: dict[str, int], box: Box) -> bool:
    """Whether a row group's bbox statistics overlap the box; True without statistics."""
    stats = {}
    for name in BBOX_LEAVES:
        if name not in leaf:
            return True
        statistics = row_group.column(leaf[name]).statistics
        if statistics is None or not statistics.has_min_max:
            return True
        stats[name] = statistics
    return not (
        stats["bbox.xmin"].min > box.east
        or stats["bbox.xmax"].max < box.west
        or stats["bbox.ymin"].min > box.north
        or stats["bbox.ymax"].max < box.south
    )


def _bbox_of(table: pa.Table, path: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """xmin, xmax, ymin, ymax of every row of a table, as float64."""
    bbox = table.column("bbox").combine_chunks()
    if not isinstance(bbox, pa.StructArray):
        raise CliError(f"{path.name}: column bbox is not a struct")

    def field(name: str) -> np.ndarray:
        return np.asarray(bbox.field(name).to_numpy(zero_copy_only=False), dtype=np.float64)

    return field("xmin"), field("xmax"), field("ymin"), field("ymax")


def _inside(bbox: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray], box: Box) -> np.ndarray:
    """The rows whose bbox overlaps the box: the one test of the reader."""
    xmin, xmax, ymin, ymax = bbox
    return (xmin <= box.east) & (xmax >= box.west) & (ymin <= box.north) & (ymax >= box.south)


def last_readers(
    bbox: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray],
    readers: Sequence[Box],
    number: int,
) -> np.ndarray:
    """Per row read for chunk `number`, the last chunk in baking order whose read box
    (`readers`, one per chunk) the row's bbox overlaps, by the reader's own test."""
    xmin, xmax, ymin, ymax = bbox
    last = np.full(len(xmin), number, dtype=np.int32)
    if len(xmin) == 0:
        return last
    west, east = float(xmin.min()), float(xmax.max())
    south, north = float(ymin.min()), float(ymax.max())
    for k in range(number + 1, len(readers)):
        box = readers[k]
        if box.east < west or box.west > east or box.north < south or box.south > north:
            continue  # no row reaches this box
        last[_inside(bbox, box)] = k
    return last


def read_region(
    path: Path,
    columns: Sequence[str],
    box: Box,
    readers: Sequence[Box] | None = None,
    number: int = 0,
) -> tuple[pa.Table, ReadFigures]:
    """The given columns of the rows of one fetched file whose `bbox` overlaps the box,
    sorted by id. The overlapping row groups are read one at a time and filtered as each is
    read, so that only one whole group is held at once. Given the read box of every chunk in
    baking order (`readers`) and the number of the chunk this read is for, the table has a
    column `LAST_READER`: per row the last chunk that reads it (`last_readers`)."""
    try:
        handle = pq.ParquetFile(path)
    except (OSError, pa.ArrowException) as error:
        raise CliError(f"cannot read {path}: {error}") from error
    metadata = handle.metadata
    leaf = {metadata.schema.column(k).path: k for k in range(metadata.num_columns)}
    groups = [
        g for g in range(metadata.num_row_groups) if _overlaps(metadata.row_group(g), leaf, box)
    ]
    names = [*columns, "bbox"]
    kept: list[pa.Table] = []
    rows_in_groups = 0
    for g in groups:
        group = handle.read_row_group(g, columns=names)
        rows_in_groups += group.num_rows
        keep = _inside(_bbox_of(group, path), box)
        kept.append(group.filter(pa.array(keep, type=pa.bool_())))
        del group
    if kept:
        table = pa.concat_tables(kept)
    else:
        table = handle.schema_arrow.empty_table().select(names)
    del kept
    figures = ReadFigures(len(groups), metadata.num_row_groups, rows_in_groups)
    if readers is not None:
        last = last_readers(_bbox_of(table, path), readers, number)
        table = table.append_column(LAST_READER, pa.array(last, type=pa.int32()))
    table = table.drop_columns(["bbox"])
    table = table.take(pc.sort_indices(table.column("id")))  # pyright: ignore[reportAttributeAccessIssue]
    figures.rows = table.num_rows
    return table, figures


def raw_from_table(
    table: pa.Table,
    columns: Sequence[str],
    name: str = "",
    last_reader: np.ndarray | None = None,
) -> RawLayer:
    """The columns of one raw type as arrays, and its source datasets; with the last chunk
    that reads each row, when the bake gives it."""
    values = {
        column: table.column(column).to_numpy(zero_copy_only=False)
        for column in columns
        if column != "sources"
    }
    source_rows = np.zeros(0, dtype=np.int64)
    source_datasets = np.zeros(0, dtype=object)
    if "sources" in columns:
        sources = table.column("sources").combine_chunks()
        if not isinstance(sources, pa.ListArray):
            raise CliError(f"{name}: column sources is not a list")
        flat = sources.flatten()
        if isinstance(flat, pa.StructArray):
            source_rows = sources.value_parent_indices().to_numpy().astype(np.int64)
            source_datasets = flat.field("dataset").to_numpy(zero_copy_only=False).astype(object)
    return RawLayer(
        values=values,
        source_rows=source_rows,
        source_datasets=source_datasets,
        last_reader=last_reader,
    )


def joined_raw(parts: Sequence[tuple[str, RawLayer]]) -> RawLayer:
    """Several raw types read by one layer, concatenated in the order given, with a column
    `raw_type` naming each row's type and None where a type lacks a column."""
    if len(parts) == 1:
        return parts[0][1]
    names = sorted({n for _, part in parts for n in part.values})
    values: dict[str, np.ndarray] = {}
    for name in names:
        chunks = []
        for _, part in parts:
            if name in part.values:
                chunks.append(part.values[name].astype(object))
            else:
                chunks.append(np.full(part.rows, None, dtype=object))
        values[name] = np.concatenate(chunks) if chunks else np.zeros(0, dtype=object)
    values["raw_type"] = np.concatenate([np.full(part.rows, t, dtype=object) for t, part in parts])
    offsets = np.cumsum([0] + [part.rows for _, part in parts])
    lasts = [part.last_reader for _, part in parts]
    return RawLayer(
        values=values,
        source_rows=np.concatenate(
            [part.source_rows + offsets[k] for k, (_, part) in enumerate(parts)]
        ).astype(np.int64),
        source_datasets=np.concatenate([part.source_datasets for _, part in parts]),
        last_reader=None
        if any(last is None for last in lasts)
        else np.concatenate([last for last in lasts if last is not None]),
    )
