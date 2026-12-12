"""Measure a sparse 4,801 by 4,801 point join in fresh Windows processes."""

import hashlib
import json
import statistics
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from citybake.tiles.grid import TileGrid
from citymap import read_terrain
from citymap.writer import file_header, rewrite_header


def prepare(root: Path) -> None:
    data = Path("testdata/golden/tile_west.terrain.parquet").read_bytes()
    header, _ = file_header(data, b"cityterrain")
    assert header["points_x"] == header["points_y"] == 3
    folder = root / "sample"
    tiles = folder / "tiles"
    tiles.mkdir(parents=True)
    anchor = [10.0, 50.0]
    grid = TileGrid.point(anchor, 10.0, 0.1)
    descriptor = {
        "mode": "point",
        "anchor": anchor,
        "system": header["system"],
        "size_m": grid.size_m,
        "unit_m": grid.unit_m,
        "terrain": {k: header[k] for k in ("settings", "provider", "tool", "sources")},
    }
    (folder / "set.json").write_text(json.dumps(descriptor), encoding="utf8")
    # Two distant corners leave most of the rectangle without a provider.
    for i in (0, 2399):
        fields = {
            "tile": {**header["tile"], "i": i, "j": i},
            "extent_m": grid.extent_m(i, i),
            "box": grid.box(i, i),
            "block_min": [i, i],
            "first_point": [2 * i, 2 * i],
        }
        tile = rewrite_header(data, fields, b"cityterrain")
        read_terrain(tile)
        (tiles / f"{i}_{i}.terrain.parquet").write_bytes(tile)


def measure(root: Path, exe: str) -> dict[str, float]:
    counters = root / "counters.json"
    subprocess.run(
        [
            "pwsh.exe",
            "-NoProfile",
            "-File",
            "tools/measure-native.ps1",
            exe,
            counters,
            "join",
            "sample",
            "--baked-dir",
            root,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    return json.loads(counters.read_text(encoding="utf8"))


def compare(before: str, after: str) -> None:
    results = {"before": [], "after": []}
    expected = None
    with TemporaryDirectory(dir="target") as temp:
        root = Path(temp)
        prepare(root)
        for _ in range(3):
            for label, exe in (("before", before), ("after", after)):
                # Each process must publish both outputs itself.
                outputs = [root / f"sample.terrain.{ext}" for ext in ("parquet", "NOTICE.txt")]
                for path in outputs:
                    path.unlink(missing_ok=True)
                stats = measure(root, exe)
                results[label].append(stats)
                hashes = [hashlib.sha256(p.read_bytes()).hexdigest() for p in outputs]
                if expected is None:
                    expected = hashes
                assert hashes == expected
    print("SHA-256", expected)
    for label, samples in results.items():
        for key in ("peak_mib", "cpu_seconds", "seconds"):
            values = [r[key] for r in samples]
            print(label, key, values, "median", statistics.median(values))


if __name__ == "__main__":
    compare(sys.argv[1], sys.argv[2])
