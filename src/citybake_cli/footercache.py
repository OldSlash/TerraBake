"""Random access to versioned Parquet objects for the Arrow scanner."""

import hashlib
import io
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from typing import Any

import pyarrow as pa
import pyarrow.fs as fs
import pyarrow.parquet as pq

LIMIT = 128 * 1024**2


class Transfer:
    def __init__(self, root: Path):
        self.folder = root / "source-footers"
        self.counts = dict(footer_hits=0, footer_bytes=0, group_bytes=0)
        self.lock = Lock()

    def add(self, key: str, n: int) -> None:
        with self.lock:
            self.counts[key] += n

    def wrap(self, base: fs.FileSystem) -> fs.FileSystem:
        return fs.PyFileSystem(Handler(base, self))


class Handler(fs.FSSpecHandler):
    """Expose only the input methods used by Arrow datasets."""

    def __init__(self, base: fs.FileSystem, transfer: Transfer):
        super().__init__(base)
        self.transfer = transfer

    def get_type_name(self):
        return "cached-parquet"

    def get_file_info(self, paths):
        return self.fs.get_file_info(paths)

    def get_file_info_selector(self, selector):
        return self.fs.get_file_info(selector)

    def open_input_file(self, path):
        return pa.PythonFile(Source(self.fs.open_input_file(path), path, self.transfer), mode="r")


class Source(io.RawIOBase):
    def __init__(self, stream: Any, path: str, transfer: Transfer):
        super().__init__()
        self.stream = stream
        self.transfer = transfer
        self.pos = 0
        self.size = stream.size()
        self.suffix = b""
        self.cache = None
        meta = stream.metadata() or {}
        tag = next((v for k, v in meta.items() if k in ("ETag", b"ETag", "etag", b"etag")), b"")
        if isinstance(tag, str):
            tag = tag.encode()
        if tag.startswith(b'"') and tag.endswith(b'"') and len(tag) > 2:
            key = hashlib.sha256(f"s3://{path}\0{self.size}\0".encode() + tag).hexdigest()
            self.cache = transfer.folder / f"{key}.suffix"

    def close(self):
        self.stream.close()
        super().close()

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        pos = (0, self.pos, self.size)[whence] + offset
        if pos < 0:
            raise ValueError("negative offset")
        self.pos = pos
        return pos

    def fetch(self, start: int, size: int, kind: str) -> bytes:
        data = self.stream.read_at(size, start)
        self.transfer.add(kind, len(data))
        if len(data) != size:
            raise OSError("short source range")
        return data

    def validate(self, data: bytes):
        length = int.from_bytes(data[-8:-4], "little") + 8
        if (
            len(data) != max(min(self.size, 65536), length)
            or length > self.size - 4
            or data[-4:] != b"PAR1"
        ):
            raise ValueError("invalid footer")
        metadata = pq.read_metadata(pa.BufferReader(data))
        for i in range(metadata.num_row_groups):
            group = metadata.row_group(i)
            for j in range(group.num_columns):
                c = group.column(j)
                start = c.dictionary_page_offset if c.has_dictionary_page else c.data_page_offset
                if (
                    start < 4
                    or c.total_compressed_size < 0
                    or (start + c.total_compressed_size > self.size - length)
                ):
                    raise ValueError("invalid source column range")

    def footer(self) -> bytes:
        p = self.cache
        if p is not None:
            try:
                if p.stat().st_size <= LIMIT + 32:
                    record = p.read_bytes()
                    data = record[32:]
                    if hashlib.sha256(data).digest() == record[:32]:
                        self.validate(data)
                        self.transfer.add("footer_hits", 1)
                        return data
            except ValueError, OSError:
                pass
        n = min(self.size, 65536)
        data = self.fetch(self.size - n, n, "footer_bytes")
        length = int.from_bytes(data[-8:-4], "little") + 8
        if length > self.size - 4 or data[-4:] != b"PAR1":
            raise ValueError("invalid Parquet trailer")
        if length > n:
            data = self.fetch(self.size - length, length - n, "footer_bytes") + data
        self.validate(data)
        if p is not None and len(data) <= LIMIT:
            p.parent.mkdir(parents=True, exist_ok=True)
            with NamedTemporaryFile(dir=p.parent, delete_on_close=False) as f:
                f.write(hashlib.sha256(data).digest())
                f.write(data)
                f.close()
                os.replace(f.name, p)
        return data

    def read(self, size=-1):
        start = self.pos
        end = min(self.size, start + size) if size >= 0 else self.size
        if end <= start:
            return b""
        if not self.suffix and end == self.size:
            self.suffix = self.footer()
        split = max(start, min(end, self.size - len(self.suffix)))
        data = self.fetch(start, split - start, "group_bytes") if split > start else b""
        if split < end:
            base = self.size - len(self.suffix)
            data += self.suffix[split - base : end - base]
        self.pos = end
        return data
