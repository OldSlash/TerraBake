"""Compare distributable files without decoding, normalizing or re-encoding them."""

import hashlib
import json
import sys
from collections import Counter
from pathlib import Path


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def compare_files(reference: Path, native: Path) -> dict[str, int]:
    def files(root: Path) -> set[Path]:
        return {p.relative_to(root) for p in root.rglob("*") if p.is_file()}

    expected = files(reference)
    actual = files(native)
    if not expected or expected != actual:
        raise ValueError(f"missing {sorted(expected - actual)}, extra {sorted(actual - expected)}")
    counts: Counter[str] = Counter()
    for name in sorted(expected):
        # Run diagnostics have a separate, structured comparison in tools/compare_bakes.py.
        if name.name == "report.json" or name.name.endswith(".report.json"):
            continue
        left, right = digest(reference / name), digest(native / name)
        if left != right:
            raise ValueError(f"{name}: SHA-256 {left} != {right}")
        counts[".".join(name.name.split(".")[-2:])] += 1
    if not counts:
        raise ValueError("no distributable files")
    return dict(counts)


if __name__ == "__main__":
    print(json.dumps(compare_files(Path(sys.argv[1]), Path(sys.argv[2])), sort_keys=True))
