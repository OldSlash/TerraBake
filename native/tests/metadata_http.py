"""Cold and warm execution against a local versioned S3 range fixture."""

import hashlib
import json
import shutil
import subprocess
import sys
import threading
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests"))
import tile_bake_fixture as fixture  # noqa: E402

exe = Path(sys.argv[1]).resolve()
counts = Counter()
tag = '"original"'
retry = True


class Server(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        global retry
        u = urlsplit(self.path)
        if u.path == "/":
            prefix = parse_qs(u.query)["prefix"][0]
            body = "".join(
                f"<Contents><Key>{p.relative_to(root).as_posix()}</Key><Size>{p.stat().st_size}</Size><ETag>{tag}</ETag></Contents>"
                for p in (root / prefix).glob("*.parquet")
            )
            data = f"<ListBucketResult>{body}</ListBucketResult>".encode()
            self.send_response(200)
        else:
            content = (root / u.path[1:]).read_bytes()
            a, b = map(int, self.headers["Range"][6:].split("-"))
            role = (
                "footer"
                if b + 1 == len(content)
                or a + int.from_bytes(content[-8:-4], "little") + 8 == len(content)
                else "groups"
            )
            if retry and role == "groups":
                retry = False
                data = b"retry"
                self.send_response(503)
            else:
                data = content[a : b + 1]
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {a}-{b}/{len(content)}")
            counts[role] += len(data)
            self.send_header("ETag", tag)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def run(*args):
    p = subprocess.run([exe, *args], capture_output=True)
    assert p.returncode == 0, p.stderr.decode()
    return json.loads(p.stdout)


with TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Server) as server:
    root = Path(folder)
    area = fixture.area("demo", fixture.TOKYO, 2000)
    fixture.fetched(root, [area], fixture.rich_rows(fixture.Place()))
    areas = fixture.write_area(
        root / "areas", "demo", f"anchor = {list(fixture.TOKYO)}\nsize_m=[2000,2000]\n"
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        source = f"http://127.0.0.1:{server.server_port}/bucket"
        points = root / "points.txt"
        points.write_text("139.75 35.68\n")
        cfg = root / "world.toml"
        cfg.write_text(
            Path("world.toml")
            .read_text(encoding="utf8")
            .replace("keep_free_gb = 50.0", "keep_free_gb = 0.0"),
            encoding="utf8",
        )
        plan = run(
            "world",
            "plan",
            "cold",
            "--tiles",
            points,
            "--world",
            cfg,
            "--data-dir",
            root / "city",
            "--release",
            fixture.RELEASE,
            "--source",
            source,
        )
        print("plan", plan["tiles"], dict(counts))
        data = root / "city/world"
        hashes = []
        for stage in ("first", "repeat", "replace", "damage", "absent", "retry"):
            counts.clear()
            if stage == "replace":
                tag = '"modified"'
            if stage == "damage":
                for f in data.rglob("*.footer"):
                    f.write_bytes(b"damaged")
            if stage == "absent":
                tag = ""
            m = run(
                "fetch",
                "demo",
                "--areas-dir",
                areas,
                "--data-dir",
                data,
                "--source",
                source,
                "--release",
                fixture.RELEASE,
                "--force",
            )[0]
            run(
                "bake",
                "demo",
                "--areas-dir",
                areas,
                "--data-dir",
                data,
                "--baked-dir",
                root / stage,
            )
            hashes.append(
                [
                    hashlib.sha256(f.read_bytes()).hexdigest()
                    for f in sorted((root / stage).rglob("*.city.parquet"))
                ]
            )
            assert hashes[0] and hashes[-1] == hashes[0]
            report = m["run"].get("transfer")
            print(stage, dict(counts), report, len(m["run"]["retries"]), hashes[-1][0][:12])
            if "--baseline" not in sys.argv:
                assert report["footer_bytes"] == counts["footer"]
                assert report["group_bytes"] == counts["groups"]
                hit = stage in ("first", "repeat")
                assert bool(report["footer_hits"]) == hit and bool(counts["footer"]) != hit
        if "--baseline" not in sys.argv:
            tag = '"original"'
            import pyarrow.parquet as pq

            def replan(name, location=source, release=fixture.RELEASE):
                counts.clear()
                result = run(
                    "world",
                    "plan",
                    name,
                    "--tiles",
                    points,
                    "--world",
                    cfg,
                    "--data-dir",
                    root / "city",
                    "--release",
                    release,
                    "--source",
                    location,
                )
                assert result["tiles"] == plan["tiles"]
                assert result["transfer"]["footer_bytes"] == counts["footer"] > 0
                print(name, result["transfer"])

            # A cached planning summary must not mask a changed key or length.
            for file in (root / "bucket").rglob("*.parquet"):
                file.rename(file.with_name("renamed.parquet"))
            replan("renamed")
            for file in (root / "bucket").rglob("*.parquet"):
                table = pq.ParquetFile(file).read()
                pq.write_table(table.replace_schema_metadata({"b": "extra" * 100}), file)
            replan("resized")
            other = "2025-03-01.0"
            shutil.copytree(root / "bucket" / fixture.RELEASE, root / "bucket" / other)
            replan("another", release=other)
            replan("source", source.replace("127.0.0.1", "localhost"))
    finally:
        server.shutdown()
