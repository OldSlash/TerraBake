"""Candidate B: a Parquet file with our schema. A prototype that writes and reads back.

One row per feature, one row group per block, written by pyarrow:
  x0, y0       int32    the feature's first vertex, absolute units
  part_sizes   list<int32>   vertices per part (ring or line part)
  roles        list<int8>    per part: 0 outer, 1 hole
  xs, ys       list<int32>   every vertex, relative to (x0, y0)
  <attribute>  int32    one column per attribute
The header facts are one JSON value under the key "citymap" in the file's metadata.
Variants: "plain" (no dictionary, PLAIN encoding) and "delta" (DELTA_BINARY_PACKED for
every integer column and list element); zstd at the grid's level.
"""

from __future__ import annotations

import json

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from layers import Block, LayerArrays

VARIANTS = ("plain", "delta")
LIST_COLUMNS = ("part_sizes", "roles", "xs", "ys")


def schema(attribute_names: list[str]) -> pa.Schema:
    fields = [
        pa.field("x0", pa.int32(), nullable=False),
        pa.field("y0", pa.int32(), nullable=False),
        pa.field(
            "part_sizes", pa.list_(pa.field("element", pa.int32(), nullable=False)), nullable=False
        ),
        pa.field("roles", pa.list_(pa.field("element", pa.int8(), nullable=False)), nullable=False),
        pa.field("xs", pa.list_(pa.field("element", pa.int32(), nullable=False)), nullable=False),
        pa.field("ys", pa.list_(pa.field("element", pa.int32(), nullable=False)), nullable=False),
    ]
    fields += [pa.field(name, pa.int32(), nullable=False) for name in sorted(attribute_names)]
    return pa.schema(fields)


def to_table(arrays: LayerArrays, attribute_names: list[str]) -> pa.Table:
    a = arrays
    feature_vertex = a.vertex_offsets[a.part_offsets]  # first vertex of each feature, and end
    counts = np.diff(feature_vertex)
    x0 = a.x[feature_vertex[:-1]] if len(a.x) else np.zeros(0, dtype=np.int64)
    y0 = a.y[feature_vertex[:-1]] if len(a.y) else np.zeros(0, dtype=np.int64)
    xs = a.x - np.repeat(x0, counts)
    ys = a.y - np.repeat(y0, counts)
    part_offsets = pa.array(a.part_offsets.astype(np.int32))
    vertex_offsets = pa.array(feature_vertex.astype(np.int32))
    columns = [
        pa.array(x0.astype(np.int32)),
        pa.array(y0.astype(np.int32)),
        pa.ListArray.from_arrays(
            part_offsets, pa.array(np.diff(a.vertex_offsets).astype(np.int32))
        ),
        pa.ListArray.from_arrays(part_offsets, pa.array(a.roles.astype(np.int8))),
        pa.ListArray.from_arrays(vertex_offsets, pa.array(xs.astype(np.int32))),
        pa.ListArray.from_arrays(vertex_offsets, pa.array(ys.astype(np.int32))),
    ]
    columns += [pa.array(a.attributes[name].astype(np.int32)) for name in sorted(attribute_names)]
    return pa.Table.from_arrays(columns, schema=schema(attribute_names))


def write(
    path, header: dict, blocks: list[Block], variant: str, level: int, attribute_names: list[str]
) -> None:
    # pyarrow takes the leaf path for list columns ("xs.list.element"); with the bare name
    # it silently keeps PLAIN for the list values (probed with pyarrow 26.0.1).
    names = ["x0", "y0", *(f"{n}.list.element" for n in LIST_COLUMNS), *sorted(attribute_names)]
    encoding = "DELTA_BINARY_PACKED" if variant == "delta" else "PLAIN"
    meta = {b"citymap": json.dumps(header, sort_keys=True).encode()}
    sch = schema(attribute_names).with_metadata(meta)
    with pq.ParquetWriter(
        path,
        sch,
        compression="zstd",
        compression_level=level,
        use_dictionary=False,
        column_encoding={name: encoding for name in names},
        write_statistics=False,
    ) as writer:
        for block in blocks:
            table = to_table(block.arrays, attribute_names).replace_schema_metadata(meta)
            writer.write_table(table, row_group_size=max(1, table.num_rows))


def read(path, attribute_names: list[str]) -> tuple[dict, LayerArrays]:
    """The whole file as one set of flat arrays (blocks in file order)."""
    table = pq.read_table(path)
    header = json.loads(table.schema.metadata[b"citymap"])

    def list_parts(name: str) -> tuple[np.ndarray, np.ndarray]:
        column = table.column(name).combine_chunks()
        return (
            column.offsets.to_numpy().astype(np.int64),
            column.values.to_numpy().astype(np.int64),
        )

    part_offsets, part_sizes = list_parts("part_sizes")
    _, roles = list_parts("roles")
    feature_vertex, xs = list_parts("xs")
    _, ys = list_parts("ys")
    counts = np.diff(feature_vertex)
    x = xs + np.repeat(table.column("x0").to_numpy().astype(np.int64), counts)
    y = ys + np.repeat(table.column("y0").to_numpy().astype(np.int64), counts)
    vertex_offsets = np.concatenate([[0], np.cumsum(part_sizes)])
    attributes = {name: table.column(name).to_numpy().astype(np.int64) for name in attribute_names}
    return header, LayerArrays(
        part_offsets, vertex_offsets, x, y, roles.astype(np.uint8), attributes
    )
