"""Small, offline end-to-end test. Run after building the release CLI."""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow.parquet as pq
from byte_parity import compare_files
from compare import compare

from citybake_cli.join import join_area
from citymap import read_city
from citymap.writer import rewrite_header

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
import tile_bake_fixture as fixture  # noqa: E402


def reject_bad_joins(exe, rs, args):
    published = {p: p.read_bytes() for p in rs.glob("synthetic.*")}
    folder = rs / "synthetic"

    def reject(path, data, message):
        original = path.read_bytes()
        try:
            path.write_bytes(data)
            result = subprocess.run([exe, "join", "synthetic", "--ids", *args], capture_output=True)
            assert result.returncode and message in result.stderr, (message, result.stderr)
            assert all(p.read_bytes() == old for p, old in published.items())
        finally:
            path.write_bytes(original)

    descriptor = folder / "set.json"
    for field, wrong in [
        ("release", "2099-02-01.0"),
        ("settings", {}),
        ("tool", {"version": "unknown"}),
    ]:
        meta = json.loads(descriptor.read_bytes())
        meta["city"][field] = wrong
        reject(descriptor, json.dumps(meta).encode(), f"set {field}".encode())

    tile = next((folder / "tiles").glob("*.city.parquet"))
    reject(
        tile,
        rewrite_header(tile.read_bytes(), {"tool": {"version": "unknown"}}),
        b"unsupported tool",
    )
    for ids in (folder / "tiles").glob("*.ids.tsv"):
        lines = ids.read_bytes().splitlines(keepends=True)
        for i in range(1, len(lines) - 1):
            if lines[i].split(b"\t")[0] == lines[i + 1].split(b"\t")[0]:
                break
        else:
            continue
        reject(ids, b"broken\n" + b"".join(lines[1:]), b"header")
        reject(ids, b"".join(lines[:-1]), b"missing id")
        reject(
            ids,
            b"".join(lines).replace(lines[1], lines[1].rstrip() + b"\textra\n"),
            b"extra id fields",
        )
        reject(ids, b"".join(lines) + lines[1], b"extra ids")
        reject(ids, b"".join(lines).replace(lines[1], b"junk\t" + lines[1]), b"id layer")
        lines[i], lines[i + 1] = lines[i + 1], lines[i]
        reject(ids, b"".join(lines), b"id index")
        sources = ids.with_name(ids.name.replace(".ids.tsv", ".sources.parquet"))
        table = pq.read_table(sources)
        order = list(range(len(table)))
        order[i - 1], order[i] = order[i], order[i - 1]
        tmp = rs.parent / "swapped.parquet"
        pq.write_table(table.take(order), tmp, row_group_size=1)
        reject(sources, tmp.read_bytes(), b"source key")
        pq.write_table(table.slice(0, len(table) - 1), tmp)
        reject(sources, tmp.read_bytes(), b"missing sources")
        return
    raise AssertionError("fixture lacks a same-layer pair")


def verify(exe, root):
    for pattern in ("*.city.parquet", "*.terrain.parquet"):
        for p in (ROOT / "testdata/golden").glob(pattern):
            assert subprocess.check_output([exe, "load", p]) == p.read_bytes(), p

    area = fixture.area("synthetic", fixture.TOKYO, 4000.0)
    data = fixture.fetched(root, [area], fixture.rich_rows(fixture.Place()))
    (root / "synthetic.toml").write_text(
        f'name = "synthetic"\nanchor = {json.dumps(fixture.TOKYO)}\nsize_m = [4000, 4000]\n',
        encoding="utf8",
    )
    for size in (500, 1000, 2000):
        options = {"size_m": size, "chunk": 2}
        config = fixture.settings_file(
            root / "bake.toml",
            tiles=options,
            format={"block_m": 2000},
            buildings={"floor_height_m": 3},
            heights={"low_bridge_m": 3},
            walls={"wall_m": 2},
            tolerance_m={"segments": 1},
            **{"buildings.class_height_m": {"house": 6}},
        )
        py, rs = root / f"reference-{size}", root / f"native-{size}"
        fixture.bake_into(
            data, area.key, area, py, fixture.shipped_settings(tiles=options), write_ids=True
        )
        args = ["--data-dir", data, "--areas-dir", root, "--settings", config, "--baked-dir", rs]
        subprocess.run(
            [exe, "bake", area.key, "--ids", "--workers", "2", *args],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        stats = compare(py, rs)
        print(size, stats)
        assert not stats["header_differences"] and not stats["sidecar_differences"]
        assert all(
            not s.get("python_only") and not s.get("rust_only") for s in stats["layers"].values()
        )
        subprocess.run([exe, "join", area.key, "--ids", *args], check=True)
        join_area(
            py,
            area.key,
            "point",
            *fixture.load_attribution(),
            tool_source=fixture.shipped_settings().tool_source,
            write_ids=True,
            log=lambda _: None,
        )
        assert compare_files(py, rs)["city.parquet"] == stats["tiles"] + 1
        assert (rs / "synthetic.ids.tsv").exists()
        joined = rs / "synthetic.city.parquet"
        assert read_city(joined).header["layers"]["segments"] == 2
        if size == 1000:
            reject_bad_joins(exe, rs, args)
        fixture.settings_file(config, tiles=options, output={"join": True, "keep_tiles": False})
        subprocess.run([exe, "bake", area.key, *args], check=True, stdout=subprocess.DEVNULL)
        assert not (rs / "synthetic.ids.tsv").exists()
        assert not list(rs.rglob("*.sources.parquet"))
        no_ids = root / f"no-ids-{size}"
        fixture.bake_into(data, area.key, area, no_ids, fixture.shipped_settings(tiles=options))
        join_area(
            no_ids,
            area.key,
            "point",
            *fixture.load_attribution(),
            tool_source=fixture.shipped_settings().tool_source,
            log=lambda _: None,
        )
        for suffix in ("city.parquet", "NOTICE.txt"):
            path = f"synthetic.{suffix}"
            assert (rs / path).read_bytes() == (no_ids / path).read_bytes(), path
        before = joined.read_bytes()
        manifest = next((data / "raw" / area.key).glob("*/manifest.json"))
        original = manifest.read_bytes()
        bad = json.loads(original)
        bad["types"]["building"]["sha256"] = "0" * 64
        manifest.write_text(json.dumps(bad), encoding="utf8")
        result = subprocess.run([exe, "bake", area.key, *args], capture_output=True, check=False)
        assert result.returncode and b"SHA-256" in result.stderr
        assert before == joined.read_bytes()
        manifest.write_bytes(original)


if __name__ == "__main__":
    with TemporaryDirectory(dir=ROOT / "target") as folder:
        verify(Path(sys.argv[1]).resolve(), Path(folder))
