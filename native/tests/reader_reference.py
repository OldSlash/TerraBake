"""Generate the small, reproducible full-read reference for game reader tests, and with
`--testdata` the reader's fixtures in `testdata/reader/` with the reference reader's dumps."""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from citymap import CityFileError, city_bytes, dump, read_city
from citymap.schema import HEADER_KEY

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
from golden_cities import (  # noqa: E402
    GOLDEN,
    handmade_bytes,
    layer,
    listed,
    rewrite_city,
    tile_anchors_city,
    tile_point_city,
    with_pieces,
)
from handmade_parquet import Column, assemble  # noqa: E402

TESTDATA = ROOT / "testdata/reader"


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


def signed_lines_bytes() -> bytes:
    """`anchors_bytes` with `line_key` stored as int64 and `piece_start_dm` as int32, the
    same bits: the rail line's key 2**63 is stored as -2**63."""

    def signed(table: pa.Table) -> pa.Table:
        for name, kind in (("line_key", pa.int64()), ("piece_start_dm", pa.int32())):
            index = table.schema.get_field_index(name)
            column = pc.cast(table.column(name), kind, safe=False)
            table = table.set_column(index, pa.field(name, kind), column)
        return table

    return rewrite_city(anchors_bytes(), table_change=signed)


class _EmptyList(Column):
    """A list column of no rows: one data page of no values and no levels."""

    @property
    def is_list(self) -> bool:
        return True


def empty_group_bytes() -> bytes:
    """The handmade area's two buildings in blocks 0 and 2 with a row group of 0 rows
    (buildings, block 1) between them, assembled without the writer: each column chunk of
    the empty group is one data page of no values. pyarrow writes a group of no rows
    without pages, which the reference reader refuses."""
    header = json.loads(
        pq.ParquetFile(pa.BufferReader(handmade_bytes())).metadata.metadata[HEADER_KEY]
    )
    del header["row_groups"]

    def buildings(rows: list[int]) -> list[Column]:
        def pick(values: list) -> list:
            return [values[r] for r in rows]

        lists = {
            "part_sizes": [[4], [3]],
            "part_roles": [[0], [0]],
            "xs": [[0, 100, 100, 0], [0, 100, 50]],
            "ys": [[0, 0, 100, 100], [0, 0, 80]],
        }
        return [
            Column("layer", pick([1, 1]), "int8"),
            Column("block", [2 * r for r in rows]),
            Column("kind", pick([1, 2]), "int16"),
            Column("x0", pick([-300, -100])),
            Column("y0", pick([-200, -300])),
            *(
                (Column if rows else _EmptyList)(
                    name, pick(values), "int8" if name == "part_roles" else "int32"
                )
                for name, values in lists.items()
            ),
        ]

    return assemble(header, [(1, 0, buildings([0])), (1, 1, buildings([])), (1, 2, buildings([1]))])


def snapshot_tile_bytes() -> bytes:
    """The golden anchor tile (point tile 0, 0 of 10 m) with `unit_m` in its settings, as a
    published tile carries it, for a snapshot built around it."""

    def settings(header: dict) -> None:
        header["settings"]["unit_m"] = header["unit_m"]

    return rewrite_city((GOLDEN / "tile_anchors.city.parquet").read_bytes(), settings)


def testdata(folder: Path = TESTDATA) -> None:
    """Each fixture and its dump by the reference reader, checked against the browser
    reader's dump of the same file."""
    folder.mkdir(exist_ok=True, parents=True)
    cases = {
        "signed_lines": signed_lines_bytes(),
        "empty_group": empty_group_bytes(),
        "snapshot_tile": snapshot_tile_bytes(),
    }
    for name, data in cases.items():
        path = folder / (name + ".city.parquet")
        path.write_bytes(data)
        value = dump(read_city(data))
        node = subprocess.run(
            ["node", str(ROOT / "viewer/tools/dump.mjs"), str(path)], capture_output=True
        )
        same = node.returncode == 0 and node.stdout.decode() == value
        (folder / (name + ".dump")).write_text(value, encoding="utf8", newline="\n")
        print(name, len(data), hashlib.sha256(value.encode()).hexdigest()[:16], "browser", same)
        assert same, node.stderr.decode()


if __name__ == "__main__":
    if sys.argv[1] == "--testdata":
        testdata()
    else:
        reference(Path(sys.argv[1]))
