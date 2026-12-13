"""Optional per-tile, independently checksummed Parquet row groups."""

import io
import json
import zlib
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pyarrow as pa
import pyarrow.parquet as pq

FIELDS = ("street_names", "places", "roof_shape", "facade_material", "num_floors")
SUFFIX = ".extras.parquet"
KEY = b"cityextras"


def identity(header: Mapping[str, Any]) -> dict[str, Any]:
    return {k: header[k] for k in ("tile", "unit_m", "system", "release", "row_groups")}


def credits(places: Sequence[Any], release: str) -> list[str]:
    return [
        f"Overture Maps Foundation (release {release}) - Places",
        *sorted({f"{d} ({lic or 'license unspecified'})" for p in places for d, lic, _ in p[5]}),
    ]


def encode(header: Mapping[str, Any], data: dict[str, Any], missing: set[str], level: int) -> bytes:
    sink = io.BytesIO()
    groups = []
    schema = pa.schema([pa.field("payload", pa.binary(), nullable=False)])
    with pq.ParquetWriter(
        sink,
        schema,
        compression="zstd",
        compression_level=level,
        use_dictionary=False,
        column_encoding={"payload": "PLAIN"},
        write_page_checksum=True,
    ) as w:
        for field in FIELDS:
            if field not in data:
                continue
            values = data[field]
            payload = json.dumps(values, ensure_ascii=False, separators=(",", ":")).encode()
            rows = values[1] if field == "street_names" else values
            start = max(4, sink.tell())
            w.write_batch(pa.record_batch([[payload]], schema=schema))
            groups.append(
                dict(
                    field=field,
                    missing=field in missing,
                    known=sum(x is not None for x in rows),
                    total=len(rows),
                    start=start,
                    length=sink.tell() - start,
                    crc32=zlib.crc32(sink.getbuffer()[start:]),
                )
            )
        h = dict(version=1, base=identity(header), groups=groups)
        if "places" in data:
            h["notices"] = credits(data["places"], header["release"])
        w.add_key_value_metadata({KEY: json.dumps(h, sort_keys=True)})
    return sink.getvalue()


def check_values(header: Mapping[str, Any], g: dict[str, Any], data: Any) -> None:
    key = g["field"]
    n = sum(
        r["rows"] for r in header["row_groups"] if r["layer"] == (2 if key == "street_names" else 1)
    )
    if key == "street_names":
        names, data = data
        if (
            sorted(set(names)) != names
            or any(not isinstance(v, str) or not v for v in names)
            or any(v is not None and (type(v) is not int or not 0 <= v < len(names)) for v in data)
        ):
            raise ValueError("invalid street name reference")
    elif key == "places":
        ids = []
        x, y = header["tile"]["corner"]
        edge = round(header["tile"]["size_m"] / header["unit_m"])
        for ident, a, b, category, name, sources in data:
            ids.append(ident)
            if (
                not isinstance(ident, str)
                or not ident
                or type(a) is not int
                or type(b) is not int
                or not x <= a < x + edge
                or not y <= b < y + edge
                or any(v is not None and not isinstance(v, str) for v in (category, name))
                or not isinstance(sources, list)
                or any(
                    len(s) != 3 or not s[0] or any(not isinstance(v, str) for v in s)
                    for s in sources
                )
            ):
                raise ValueError("invalid place")
        if ids != sorted(set(ids)):
            raise ValueError("invalid place order")
    else:
        for v in data:
            if v is not None and not (
                type(v) is int and 0 < v <= 2147483647
                if key == "num_floors"
                else isinstance(v, str) and v.strip()
            ):
                raise ValueError("invalid building attribute")
    if (
        not isinstance(data, list)
        or (key != "places" and len(data) != n)
        or len(data) != g["total"]
        or sum(v is not None for v in data) != g["known"]
    ):
        raise ValueError("invalid extra row links or counts")


def read_extras(
    header: Mapping[str, Any], source: Path | bytes, fields: Sequence[str] = FIELDS
) -> dict[str, Any]:
    """Available keys include enabled empty groups. Values include only requested groups."""
    if set(fields) - set(FIELDS):
        raise ValueError("unknown extras field")
    stream = io.BytesIO(source) if isinstance(source, bytes) else source.open("rb")
    with stream:
        size = stream.seek(0, 2)
        stream.seek(-8, 2)
        end = size - 8 - int.from_bytes(stream.read(4), "little")
        f = pq.ParquetFile(stream, page_checksum_verification=True)
        h = json.loads((f.metadata.metadata or {})[KEY])
        if h["version"] != 1 or h["base"] != identity(header):
            raise ValueError("mismatched extras tile, release or row directory")
        groups = h["groups"]
        names = [g["field"] for g in groups]
        if (
            not names
            or names != [k for k in FIELDS if k in names]
            or len(names) != f.num_row_groups
            or f.metadata.num_columns != 1
        ):
            raise ValueError("invalid extras directory")
        pos = 4
        out = {}
        for i, g in enumerate(groups):
            c = f.metadata.row_group(i).column(0)
            if (
                pos != g["start"]
                or c.data_page_offset != pos
                or c.num_values != 1
                or c.total_compressed_size != g["length"]
                or pos + g["length"] > end
            ):
                raise ValueError("invalid extras range")
            pos += g["length"]
            if g["field"] in fields:
                stream.seek(g["start"])
                if zlib.crc32(stream.read(g["length"])) != g["crc32"]:
                    raise ValueError("extras checksum mismatch")
                data = json.loads(f.read_row_group(i)["payload"][0].as_py())
                check_values(header, g, data)
                if g["field"] == "places" and h.get("notices") != credits(data, header["release"]):
                    raise ValueError("incorrect Places credits")
                out[g["field"]] = data
        if pos != end:
            raise ValueError("invalid extras length")
        return dict(available=names, values=out, groups=groups, notices=h.get("notices", []))
