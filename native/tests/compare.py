"""Require identical files and compare decoded rows, retaining multiplicity and order."""

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pyarrow.parquet as pq
from byte_parity import compare_files

from citymap.reader import read_city


def groups(path):
    file = pq.ParquetFile(path)
    return {
        (g["layer"], g["block"]): file.read_row_group(i)
        for i, g in enumerate(json.loads(file.metadata.metadata[b"citymap"])["row_groups"])
    }


def rows(table):
    if table is None:
        return Counter()
    return Counter(
        tuple(
            (k, tuple(v) if isinstance(v, list) else v)
            for k, v in sorted(row.items())
            if v is not None
        )
        for row in table.to_pylist()
    )


def compare(a, b):
    hashes = compare_files(a, b)
    paths = {p.relative_to(a) for p in a.rglob("*.city.parquet")}
    if not paths or paths != {p.relative_to(b) for p in b.rglob("*.city.parquet")}:
        raise ValueError("different or empty tile sets")
    stats = defaultdict(Counter)
    headers = Counter()
    sidecars = Counter()
    for path in sorted(paths):
        x, y = read_city(a / path), read_city(b / path)
        for k in x.header.keys() | y.header.keys():
            if x.header.get(k) != y.header.get(k):
                headers[k] += 1
        for ext in ("ids.tsv", "sources.parquet"):
            side = path.with_name(path.name.removesuffix("city.parquet") + ext)
            first, second = a / side, b / side
            if first.exists() != second.exists():
                sidecars[ext] += 1
            elif first.exists():
                if ext == "ids.tsv":
                    if first.read_text(encoding="utf8") != second.read_text(encoding="utf8"):
                        sidecars[ext] += 1
                elif not pq.read_table(first).equals(pq.read_table(second)):
                    sidecars[ext] += 1
        left, right = groups(a / path), groups(b / path)
        for key in left.keys() | right.keys():
            c = stats[key[0]]
            p, q = left.get(key), right.get(key)
            c["python"] += 0 if p is None else p.num_rows
            c["rust"] += 0 if q is None else q.num_rows
            if p is not None and q is not None and p.equals(q):
                continue
            xrows, yrows = rows(p), rows(q)
            c["python_only"] += (xrows - yrows).total()
            c["rust_only"] += (yrows - xrows).total()
            c["different_groups"] += 1
    return {
        "tiles": len(paths),
        "sha256_matches": hashes,
        "header_differences": headers,
        "sidecar_differences": sidecars,
        "layers": stats,
    }


if __name__ == "__main__":
    result = compare(Path(sys.argv[1]), Path(sys.argv[2]))
    print(json.dumps(result, sort_keys=True))
    if len(sys.argv) == 4:
        Path(sys.argv[3]).write_text(json.dumps(result, indent=2), encoding="utf-8")
