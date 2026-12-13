"""Arrow scanner reopens the same versioned object for metadata and data."""

from pathlib import Path

import pyarrow as pa
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

from citybake_cli.footercache import Transfer


def test_versioned_arrow(tmp_path: Path):
    path = tmp_path / "input.parquet"
    tag = b'"v1"'
    table = pa.table({"n": range(60000)})
    pq.write_table(table, path, row_group_size=30000)

    class Stream:
        def __init__(self):
            self.file = pa.OSFile(str(path), "r")
            self.size = self.file.size
            self.read_at = self.file.read_at
            self.close = self.file.close

        def metadata(self):
            return {b"ETag": tag}

    class Versioned:
        get_file_info = fs.LocalFileSystem().get_file_info

        def open_input_file(self, name):
            assert name == path.as_posix()
            return Stream()

    def run():
        t = Transfer(tmp_path)
        dataset = ds.dataset([path.as_posix()], filesystem=t.wrap(Versioned()), format="parquet")
        assert dataset.to_table().equals(table)
        assert t.counts["group_bytes"] > 0
        return t.counts["footer_bytes"]

    assert run() == 65536
    assert run() == 0
    tag = b'"v2"'
    assert run() == 65536
    for f in tmp_path.rglob("*.suffix"):
        f.write_bytes(b"incomplete")
    assert run() == 65536
    tag = b""
    assert run() > 0 and run() > 0


def test_planning_and_fetch_share_arrow_cache(tmp_path, monkeypatch):
    import json

    from citybake_cli import fetch as source
    from citybake_cli.retries import FetchSettings
    from citybake_cli.world import read_footers
    from tile_bake_fixture import RELEASE, TOKYO, Place, area, rich_rows, write_release

    bucket = tmp_path / "bucket"
    write_release(bucket, RELEASE, rich_rows(Place()))
    world = tmp_path / "world"

    class Stream:
        def __init__(self, path):
            file = pa.OSFile(path, "r")
            self.size = file.size
            self.read_at = file.read_at
            self.close = file.close

        def metadata(self):
            return {b"ETag": b'"release-test"'}

    class Mirror:
        get_file_info = fs.LocalFileSystem().get_file_info
        open_input_file = Stream

    monkeypatch.setattr(source, "filesystem_and_root", lambda *_: (Mirror(), bucket.as_posix()))

    def plan():
        return read_footers(world, RELEASE, "s3://fixture", FetchSettings(), log=lambda _: None)

    cold = plan()
    warm = plan()
    assert cold.footer_bytes == warm.footer_bytes
    assert cold.transfer and warm.transfer
    assert cold.transfer["footer_bytes"] > 0 and warm.transfer["footer_bytes"] == 0
    results = []
    for root in [tmp_path / "cold", world, world]:
        (folder,) = source.fetch(
            [area("demo", TOKYO, 2000)],
            RELEASE,
            data_dir=root,
            source="s3://fixture",
            force=True,
            log=lambda _: None,
        )
        m = json.loads((folder / "manifest.json").read_bytes())
        t = m["run"]["transfer"]
        assert (t["footer_bytes"] == 0) == (root == world)
        results.append({k: v["sha256"] for k, v in m["types"].items()})
    assert results[0] == results[1] == results[2]
