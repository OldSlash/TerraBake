"""Check native files with the Python and independent browser readers."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))
from test_conformance import compare  # noqa: E402


def main(roots):
    paths = sorted(
        p.resolve()
        for root in roots
        for suffix in ("*.city.parquet", "*.terrain.parquet")
        for p in root.rglob(suffix)
    )
    if not paths:
        raise ValueError("no map files")
    for p in paths:
        compare(p)
    print(f"Python and Node agree on {len(paths)} canonical dumps")


if __name__ == "__main__":
    main(map(Path, sys.argv[1:]))
