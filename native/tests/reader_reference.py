"""Generate the small, reproducible full-read reference for game reader tests."""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from citymap import CityFileError, city_bytes, dump, read_city

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
from golden_cities import (  # noqa: E402
    GOLDEN,
    layer,
    listed,
    tile_anchors_city,
    tile_point_city,
    with_pieces,
)


def anchors_bytes() -> bytes:
    """The golden anchor tile's place with eight segment rows: seven uncut roads on the
    ground and, as row 7, a rail line in a tunnel all the way, cut at an added point on the
    east border: its one cut end off the ground has the anchor 42000, 3000, 2939, and its row
    is listed in `anchorless_rows`."""
    header, _ = tile_anchors_city()
    header["cut_anchors"] = [42000, 3000, 2939]
    header["anchorless_rows"] = [7]
    roads = [(0, 1, [(0, [(10 * k, 10), (10 * k, 90)])]) for k in range(7)]
    segments = layer(2, [*roads, (0, 2, [(0, [(80, 50), (100, 50)])])])
    segments.columns = {
        "class": np.array([6] * 7 + [1], dtype=np.uint8),
        "subclass": np.zeros(8, dtype=np.uint8),
        "oneway": np.zeros(8, dtype=bool),
    }
    segments.lists = {
        "spans": listed([[]] * 7 + [[2, 0, 0, 1]]),
        "zs": listed([[]] * 7 + [[-60, -60]]),
    }
    with_pieces(segments, [(None, None, 0, 0)] * 7 + [(9223372036854775808, 0, 0, 1)])
    return city_bytes(header, [segments])


def reference(folder: Path) -> None:
    folder.mkdir(exist_ok=True, parents=True)
    cases = {
        "empty": city_bytes(tile_point_city()[0], []),
        "mixed": (GOLDEN / "tile_point.city.parquet").read_bytes(),
        "graph": (GOLDEN / "tile_graph.city.parquet").read_bytes(),
        "anchors": anchors_bytes(),
    }
    bad = bytearray(cases["mixed"])
    city = read_city(bytes(bad))
    bad[city.header["row_groups"][0]["start"]] ^= 1
    cases["damaged"] = bytes(bad)
    for name, data in cases.items():
        path = folder / (name + ".city.parquet")
        path.write_bytes(data)
        node = subprocess.run(
            ["node", str(ROOT / "viewer/tools/dump.mjs"), str(path)], capture_output=True
        )
        try:
            doc = read_city(data)
        except CityFileError:
            assert name == "damaged" and node.returncode != 0
            print(name, len(data), "rejected")
            continue
        value = dump(doc)
        assert name != "damaged" and node.returncode == 0 and node.stdout.decode() == value
        (folder / (name + ".txt")).write_text(value, encoding="utf8")
        print(
            name,
            len(data),
            hashlib.sha256(value.encode()).hexdigest(),
            json.dumps(doc.header["layers"]),
        )


if __name__ == "__main__":
    reference(Path(sys.argv[1]))
