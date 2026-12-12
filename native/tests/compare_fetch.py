"""Compare two releases in batches, including nested values, in stored order."""

import json
import sys
from pathlib import Path

import pyarrow.parquet as pq


def compare(reference, candidate):
    rows, tables = 0, 0
    manifests = list(candidate.glob("*/*/manifest.json"))
    assert manifests
    for path in sorted(manifests):
        actual = json.loads(path.read_bytes())
        other = reference / path.relative_to(candidate)
        expected = json.loads(other.read_bytes())
        for k in ("area", "release", "box"):
            assert actual[k] == expected[k], (path, k)
        assert actual["types"].keys() == expected["types"].keys()
        for name, spec in actual["types"].items():
            p = path.parent / spec["file"]
            a = pq.ParquetFile(other.parent / expected["types"][name]["file"])
            b = pq.ParquetFile(p)
            assert a.schema_arrow.names == b.schema_arrow.names, p
            assert a.metadata.num_rows == b.metadata.num_rows == spec["rows"], p
            for i, (x, y) in enumerate(
                zip(a.iter_batches(8192), b.iter_batches(8192), strict=True)
            ):
                for col in x.schema.names:
                    assert x[col].equals(y[col]), (p, i, col)
            tables += 1
            rows += spec["rows"]
            print(actual["area"], name, spec["rows"], flush=True)
    print(tables, "tables,", rows, "rows")


if __name__ == "__main__":
    compare(*map(Path, sys.argv[1:]))
