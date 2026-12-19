"""Exercise the native process against a controlled anonymous S3 and tile server."""

import json
import os
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pyarrow as pa
import pyarrow.parquet as pq
from abi import FAILED, READY, bind
from byte_parity import compare_files

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))
import test_terrain_bake as tiles  # noqa: E402
import tile_bake_fixture as fixture  # noqa: E402

exe = Path(sys.argv[1]).resolve()
root = Path(sys.argv[2]).resolve()
root.mkdir(parents=True, exist_ok=False)
native = root / "native"
native.mkdir()
env = os.environ.copy()
if (exe.parent / "duckdb.dll").exists():
    env["PATH"] = os.environ["SystemRoot"] + r"\System32"
    for key in ("PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV"):
        env.pop(key, None)
timings = {}
measure = "--measure" in sys.argv[3:]


def compare_process(label, *args):
    """Run both fresh processes under the same Windows counter sampler."""
    for code, engine in [("py", sys._base_executable), ("rs", exe)]:
        report = root / f"{label}-{code}.json"
        argv = [str(a).replace("@data", str(root / code)) for a in args]
        if code == "py":
            argv = ["-m", "citybake_cli", *argv]
        child = os.environ.copy()
        child["PYTHONPATH"] = os.pathsep.join(
            str(Path(p).resolve()) for p in (".venv/Lib/site-packages", "src")
        )
        child["PYTHONUTF8"] = "1"
        subprocess.run(
            ["pwsh.exe", "-NoProfile", "-File", "tools/measure-native.ps1", engine, report, *argv],
            env=child,
            check=True,
            stdout=subprocess.DEVNULL,
            timeout=300,
        )
        assert json.loads(report.read_bytes())["seconds"] > 0


def world(base):
    cfg = root / "world.toml"
    text = Path("world.toml").read_text(encoding="utf8")
    text = text.replace(
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v", base + "/v"
    )
    text = text.replace('["ATA", "SYR", "IRN"]', "[]").replace(
        "keep_free_gb = 50.0", "keep_free_gb = 0.0"
    )
    cfg.write_text(text, encoding="utf8")
    points = root / "points.txt"
    points.write_text("139.75 35.68\n-71 0 100\n139 1 980\n")
    skip = root / "skip.txt"
    skip.write_text("139 1 980\n")
    common = ["--world", cfg, "--source", root / "bucket", "--release", fixture.RELEASE]
    choice = ["--tiles", points, "--skip-tiles", skip]
    args = ["world", "plan", "trial", *common, *choice]
    if measure:
        compare_process("plan", *args, "--data-dir", "@data")
        compare_process("run", "world", "run", "trial", "--data-dir", "@data")
        compare_process("reuse", "world", "run", "trial", "--data-dir", "@data")
        py, rs = [
            json.loads((root / engine / "world/plans/trial/plan.json").read_bytes())
            for engine in ("py", "rs")
        ]
        for k in (
            "pieces",
            "tiles",
            "cells",
            "footer_bytes",
            "download_bytes",
            "estimate",
            "world",
        ):
            assert py[k] == rs[k], (k, py[k], rs[k])
        from citymap import read_city

        for f in (root / "py/world/baked").rglob("*.city.parquet"):
            a, b = read_city(f), read_city(root / "rs" / f.relative_to(root / "py"))
            assert list(a.layers) == list(b.layers)
            for name, x in a.layers.items():
                assert (x.x == b.layers[name].x).all() and (x.y == b.layers[name].y).all()
    plan = run(*args, "--data-dir", native)
    assert len(plan["pieces"]) == plan["tiles"] == 2
    job = ["world", "run", "trial", "--data-dir", native]
    assert run(*job, "--pieces", "1", "--keep-raw")["baked"] == 1
    assert run(*job)["baked"] == 1
    assert run(*job)["baked"] == 0
    assert run(*job, "--again", "--workers", "2")["baked"] == 2
    next((native / "world/baked").rglob("*.city.parquet")).unlink()
    # a marked piece is not read again unless asked
    assert run(*job)["baked"] == 0
    assert run(*job, "--recheck")["baked"] == 1
    tile = next(
        p
        for p in (native / "world/baked").rglob("*.city.parquet")
        if pq.read_metadata(p).num_rows > 0
    )
    source = tile.with_name(tile.name.replace(".city.", ".sources."))
    original, companion = tile.read_bytes(), source.read_bytes()
    source.unlink()
    assert run(*job, "--keep-raw", "--recheck")["baked"] == 1
    assert source.read_bytes() == companion
    source.write_bytes(b"invalid parquet")
    assert run(*job, "--keep-raw", "--recheck")["baked"] == 1
    assert source.read_bytes() == companion
    offset = json.loads(pq.read_metadata(tile).metadata[b"citymap"])["row_groups"][0]["start"]
    damaged = bytearray(original)
    damaged[offset] ^= 1
    tile.write_bytes(damaged)
    raw = next((native / "world/raw").glob("trial-*/*/building.parquet"))
    content = raw.read_bytes()
    raw.unlink()
    run(*job, "--recheck", fail=True)
    assert (raw.parent / "manifest.json").exists() and tile.read_bytes() == damaged
    raw.write_bytes(content)
    assert run(*job)["baked"] == 1
    assert tile.read_bytes() == original
    assert run(*job)["baked"] == 0
    cells = root / "cells.txt"
    cells.write_text("139.5 35.5\n")
    for name, options in [
        ("box", ["--box", "139.52,35.52,139.54,35.54"]),
        ("cells", ["--cells", cells]),
        ("country", ["--country", "jpn"]),
        ("default", []),
    ]:
        # The default and country cases use a coarse cell to keep the test small.
        if name == "default":
            cfg.write_text(
                cfg.read_text(encoding="utf8").replace("size_deg = 0.25", "size_deg = 1.0"),
                encoding="utf8",
            )
        geo = run("world", "plan", name, *common, *options, "--data-dir", native)
        assert geo["cells"] > 0 and geo["tiles"] > 0
        if name in ("box", "cells"):
            assert geo["cells"] == 1
    print("World selection, split, resume, reuse, overwrite and repair passed", flush=True)


def run(*args, fail=False):
    start = time.perf_counter()
    p = subprocess.run([exe, *args], env=env, capture_output=True, timeout=180)
    timings.setdefault(args[0], []).append(time.perf_counter() - start)
    if fail:
        assert p.returncode != 0
        return
    assert p.returncode == 0, (args, p.stderr.decode(errors="replace"))
    return json.loads(p.stdout)


class Bucket(BaseHTTPRequestHandler):
    attempts = 0
    ranges = 0
    disconnected = False

    def log_message(self, *args):
        pass

    def do_GET(self):
        u = urlsplit(self.path)
        status = 200
        if u.path == "/catalog":
            Bucket.attempts += 1
            status = 503 if Bucket.attempts == 1 else 200
            data = json.dumps({"latest": fixture.RELEASE}).encode()
        elif u.path == "/":
            prefix = parse_qs(u.query)["prefix"][0]
            body = "".join(
                f"<Contents><Key>{p.relative_to(root).as_posix()}</Key><Size>{p.stat().st_size}</Size></Contents>"
                for p in (root / prefix).glob("*.parquet")
            )
            data = f"<ListBucketResult>{body}</ListBucketResult>".encode()
        elif u.path.startswith("/bucket/"):
            if not Bucket.disconnected:
                Bucket.disconnected = True
                self.close_connection = True
                return
            p = root / u.path[1:]
            a, b = map(int, self.headers["Range"][6:].split("-"))
            data = p.read_bytes()[a : b + 1]
            status = 206
            Bucket.ranges += 1
        elif u.path.endswith(".geojson"):
            if (
                "land" in u.path
                and "boundary" not in u.path
                or "lakes" in u.path
                or "countries" in u.path
                or "islands" in u.path
            ):
                ty, coords = "Polygon", [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]]
            elif "places" in u.path:
                ty, coords = "Point", [139, 35]
            else:
                ty, coords = "LineString", [[139, 35], [140, 36]]
            data = json.dumps(
                {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "properties": {"name": "Town", "ADM0_A3": "JPN"},
                            "geometry": {"type": ty, "coordinates": coords},
                        }
                    ],
                }
            ).encode()
        else:
            self.send_error(404)
            return
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def check_jobs():
    dll = bind(exe.with_name("citybake_native.dll"))

    def start(*args):
        data = b"\0".join(str(a).encode() for a in args)
        job = dll.cb_start(data, len(data))
        assert job
        return job

    def wait(job, expected):
        deadline = time.monotonic() + 2
        while dll.cb_poll(job) == 0:
            assert time.monotonic() < deadline
            time.sleep(0.002)
        assert dll.cb_poll(job) == expected
        assert dll.cb_release(job) == READY

    for suffix, tag in [("city", b"citymap"), ("terrain", b"cityterrain")]:
        sample = pq.ParquetFile(f"testdata/golden/full.{suffix}.parquet")
        header = json.loads(sample.metadata.metadata[tag])
        header["row_groups"] = []
        path = root / f"empty.{suffix}.parquet"
        for schema, h in [
            (pa.schema([("unrelated", pa.int32())]), header),
            (sample.schema_arrow, {**header, "system": None}),
            (sample.schema_arrow, {**header, "extent_m": [0, 0, 0, 0]}),
        ]:
            with pq.ParquetWriter(path, schema.with_metadata({tag: json.dumps(h).encode()})):
                pass
            run("load", path, fail=True)
            wait(start("load", path), FAILED)
        if suffix == "city":
            with pq.ParquetWriter(
                path, sample.schema_arrow.with_metadata({tag: json.dumps(header).encode()})
            ):
                pass
            wait(start("load", path), READY)

    def check_stall(body):
        seen, resume = threading.Event(), threading.Event()

        class Stalled(BaseHTTPRequestHandler):
            def do_GET(self):
                if body:
                    self.send_response(200)
                    self.send_header("Content-Length", "1000")
                    self.end_headers()
                    self.wfile.write(b"<")
                seen.set()
                resume.wait(10)

        with ThreadingHTTPServer(("127.0.0.1", 0), Stalled) as http:
            threading.Thread(target=http.serve_forever, daemon=True).start()
            try:
                job = start(
                    "fetch",
                    "demo",
                    "--areas-dir",
                    root / "areas",
                    "--data-dir",
                    root / "stall",
                    "--release",
                    fixture.RELEASE,
                    "--source",
                    f"http://127.0.0.1:{http.server_port}/bucket",
                )
                assert seen.wait(5)
                before = time.monotonic()
                dll.cb_cancel(job)
                wait(job, 3)
                # A second writer must be admitted while the first server is stalled.
                wait(start("bake", "no-such-area", "--data-dir", root / "stall"), FAILED)
                print(
                    "cancel and reuse (body, seconds)", body, time.monotonic() - before, flush=True
                )
            finally:
                resume.set()
                http.shutdown()

    check_stall(False)
    check_stall(True)


def release(base):
    area = fixture.area("demo", fixture.TOKYO, 2000)
    fixture.fetched(root, [area], fixture.rich_rows(fixture.Place()))
    folder = fixture.write_area(
        root / "areas", "demo", f"anchor = {list(fixture.TOKYO)}\nsize_m=[2000,2000]\n"
    )
    retry = root / "retry.toml"
    retry.write_text(
        "[retries]\npauses_s=[0]\nclient_attempts=1\ntype_retries=1\ncatalog_retries=1\n"
    )
    opts = ["--data-dir", native, "--areas-dir", folder]
    fetch = [
        "fetch",
        "demo",
        *opts,
        "--catalog",
        base + "/catalog",
        "--settings",
        retry,
        "--source",
        base + "/bucket",
    ]
    m = run(*fetch)[0]
    assert len(m["run"]["retries"]) == 2 and Bucket.ranges >= 10
    assert run(*fetch) == []
    dest = Path("raw/demo") / fixture.RELEASE
    for p in (root / "data" / dest).glob("*.parquet"):
        a = pq.ParquetFile(p).read()
        b = pq.ParquetFile(native / dest / p.name).read()
        assert a.column_names == b.column_names and all(
            a[k].equals(b[k]) for k in a.column_names
        ), (p, a.num_rows, b.num_rows)
    print("Overture matched", len(m["types"]), Bucket.ranges, flush=True)
    assert len(m["types"]) == 10
    old = (native / dest / "manifest.json").read_bytes()
    building = native / dest / "building.parquet"
    original = building.read_bytes()
    building.unlink()
    run(*fetch, fail=True)
    assert not building.exists() and (native / dest / "manifest.json").read_bytes() == old
    building.write_bytes(original[:-1])
    run(*fetch, fail=True)
    building.write_bytes(original)
    bad = json.loads(old)
    del bad["types"]["building"]
    (native / dest / "manifest.json").write_text(json.dumps(bad))
    run(*fetch, fail=True)
    (native / dest / "manifest.json").write_bytes(old)
    assert run(*fetch) == []
    run(*fetch[:-1], str(root / "missing"), "--force", fail=True)
    assert (native / dest / "manifest.json").read_bytes() == old
    run("bake", "demo", *opts)
    run("join", "demo", *opts)
    assert (native / "baked/demo.city.parquet").exists()
    txt = Path("basemap.toml").read_text()
    txt = txt.replace(
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v", base + "/v"
    )
    cfg = root / "basemap.toml"
    cfg.write_text(txt)
    cmd = ["fetch-basemap", "--data-dir", native, "--settings", cfg]
    out = run(*cmd)
    assert len(out["files"]) == 10 and run(*cmd) == out
    print("Base map matched", flush=True)
    if measure:
        compare_process(
            "fetch",
            "fetch",
            "demo",
            "--areas-dir",
            folder,
            "--data-dir",
            "@data",
            "--source",
            root / "bucket",
            "--catalog",
            base + "/catalog",
        )
        compare_process("basemap", "fetch-basemap", "--settings", cfg, "--data-dir", "@data")
        for cmd in ("dump", "stats"):
            compare_process(cmd, cmd, native / "baked/demo.city.parquet")
        if Path("data/raw/kamikochi").is_dir():
            for code in ("py", "rs"):
                shutil.copytree("data/raw/kamikochi", root / code / "raw/kamikochi")
            compare_process("inspect", "inspect", "kamikochi", "--data-dir", "@data")
            a, b = [
                json.loads(
                    next((root / code / "raw/kamikochi").glob("*/inspection.json")).read_bytes()
                )
                for code in ("py", "rs")
            ]
            for k in ("geometry", "rows_per_type", "fetch", "infrastructure"):
                assert a[k] == b[k], k
            for k, rows in a["queries"].items():
                assert sorted(map(str, rows)) == sorted(map(str, b["queries"][k])), k
            for k, x in a["range_measure"].items():
                y = b["range_measure"][k]
                if isinstance(x, dict):
                    assert all(abs(x[sub] - y[sub]) < 1e-8 for sub in x)
                else:
                    assert x == y


def elevation():
    server = tiles.TileServer()
    try:
        tiles.serve_japan(server, dem1a_east_of=139.751)
        tiles.serve_boston(server, {"us1zz": 1.0, "glo30": 30.0})
        areas = (tiles.JAPAN, tiles.BOSTON)
        ref = root / "ref"
        ref.mkdir()
        tiles.fetch(server, ref, *areas)
        for a in areas:
            tiles.bake(server, ref, a)
        cfg = root / "terrain.toml"
        cfg.write_text(tiles.settings_text(server.base))
        args = [
            *(a.key for a in areas),
            "--settings",
            cfg,
            "--bake-settings",
            ref / "bake.toml",
            "--data-dir",
            native,
            "--areas-dir",
            ref / "areas",
        ]
        for a in areas:
            shutil.copytree(
                ref / "baked" / a.key,
                native / "baked" / a.key,
                ignore=shutil.ignore_patterns("*.terrain.parquet", "*.json", "*.txt"),
            )
        if measure:
            compare_process(
                "elevation", "fetch-terrain", *["@data" if x == native else x for x in args]
            )
        got = run("fetch-terrain", *args)
        assert got == run("fetch-terrain", *args)
        for a, m in zip(areas, got, strict=True):
            original = json.loads(
                next((ref / "raw" / a.key / "terrain").glob("*/manifest.json")).read_bytes()
            )
            for k in ("provider", "zoom", "coverage", "absent", "recommendation"):
                assert original.get(k) == m.get(k), (k, original.get(k), m.get(k))
            assert [t["sha256"] for t in original["tiles"]] == [t["sha256"] for t in m["tiles"]]
        run("bake-terrain", *args)
        for p in (ref / "baked").rglob("*.terrain.parquet"):
            a = tiles.read_terrain(p)
            b = tiles.read_terrain(native / p.relative_to(ref))
            assert (a.heights == b.heights).all() and (a.sources == b.sources).all()
        for area in areas:
            # The Python fetch fixture fixes its date to 2099. Bake each engine
            # from the actual native fetch, including the same date and credits.
            paired = root / "paired"
            shutil.copytree(native / "raw" / area.key, paired / "raw" / area.key)
            tiles.bake(server, paired, area)
            files = compare_files(paired / "baked" / area.key, native / "baked" / area.key)
            assert files["terrain.parquet"]
        grid = root / "grid-terrain"
        grid.mkdir()
        tiles.fetch(server, grid, tiles.JAPAN, mode="grid")
        tiles.bake(server, grid, tiles.JAPAN, mode="grid")
        tiles.write_city_tiles(
            grid / "candidate", tiles.JAPAN, tiles.TileSettings(mode="grid", size_m=tiles.TILE_M)
        )
        run(
            "bake-terrain",
            tiles.JAPAN.key,
            "--settings",
            cfg,
            "--data-dir",
            grid,
            "--baked-dir",
            grid / "candidate",
            "--bake-settings",
            grid / "bake.toml",
            "--areas-dir",
            grid / "areas",
        )
        assert compare_files(grid / "baked", grid / "candidate")["terrain.parquet"]
        print("Both elevation providers and the terrain grid matched", flush=True)
    finally:
        server.close()


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), Bucket) as http:
        threading.Thread(target=http.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{http.server_port}"
        try:
            release(base)
            check_jobs()
            elevation()
            world(base)
        finally:
            http.shutdown()
    (root / "results.json").write_text(json.dumps(timings))


if __name__ == "__main__":
    main()
