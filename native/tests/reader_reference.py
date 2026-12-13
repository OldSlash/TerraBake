"""Generate the small, reproducible full-read reference for game reader tests."""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

from citymap import CityFileError, city_bytes, dump, read_city

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
from golden_cities import GOLDEN, tile_point_city  # noqa: E402


def reference(folder: Path) -> None:
    folder.mkdir(exist_ok=True, parents=True)
    cases = {
        "empty": city_bytes(tile_point_city()[0], []),
        "mixed": (GOLDEN / "tile_point.city.parquet").read_bytes(),
        "graph": (GOLDEN / "tile_graph.city.parquet").read_bytes(),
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
