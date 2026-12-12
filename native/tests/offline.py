"""Small, offline end-to-end test. Run after building the release CLI."""

import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from byte_parity import compare_files
from compare import compare

from citybake_cli.join import join_area
from citymap import read_city

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
import tile_bake_fixture as fixture  # noqa: E402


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
        config = fixture.settings_file(root / "bake.toml", tiles=options)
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
