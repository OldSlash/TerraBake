"""A native run killed while it writes leaves nothing once it is run again, and a second run
started meanwhile stops naming what is being written: a fetch and a world run from a slow
local bucket, a forced fetch over an earlier one killed in the renames of its publication, a
terrain fetch from a slow local tile server, a base map fetch from a slow local server, a
bake, a terrain bake, a join and a publication of Kamikochi from its fetch in data/raw (read
only), and a bake over an earlier one killed while it moves its staged files into place. Each
result is compared with that of an undisturbed run.

Run after building the release CLI, from the repository root, with the native libraries on
the path: `.venv/Scripts/python.exe native/tests/leftovers.py
target/release/citybake-rs.exe <folder>`, where `<folder>` must not exist."""

import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests"))
from overture_fixture import write_release  # noqa: E402
from terrain_fixture import TileServer  # noqa: E402
from test_terrain_bake import serve_japan  # noqa: E402
from test_terrain_fetch import JAPAN, settings_text  # noqa: E402
from tile_bake_fixture import RELEASE, TOKYO, Place, rich_rows, settings_file  # noqa: E402
from world_fixture import world_file  # noqa: E402

slow = threading.Event()
DELAY_S = 0.25


def tree(folder: Path) -> dict[str, str]:
    """Every file under `folder` with its SHA-256; folders as `/`."""
    out = {}
    for p in sorted(folder.rglob("*")):
        rel = p.relative_to(folder).as_posix()
        out[rel] = hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else "/"
    return out


def steady(manifest: Path) -> dict:
    """A fetch manifest without what changes from run to run."""
    m = json.loads(manifest.read_bytes())
    for k in ("fetched_at", "run"):
        m.pop(k, None)
    for t in (m.get("types") or {}).values():
        for k in ("run_seconds",):
            t.pop(k, None)
    return m


def same(left: Path, right: Path, manifests: bool = True) -> int:
    """The trees under two folders hold the same paths and bytes, reports and manifests
    compared without their times; return the number of files."""
    a, b = tree(left), tree(right)
    assert sorted(a) == sorted(b), (sorted(set(a) - set(b)), sorted(set(b) - set(a)))
    for k, v in a.items():
        if k.endswith("report.json"):
            continue
        if manifests and k.endswith("manifest.json"):
            assert steady(left / k) == steady(right / k), k
        else:
            assert v == b[k], k
    return sum(1 for v in a.values() if v != "/")


class Bucket(BaseHTTPRequestHandler):
    """An S3-like listing and range reads of `bucket`; each range read waits while `slow`."""

    root = Path()

    def log_message(self, *args):
        pass

    def do_GET(self):
        u = urlsplit(self.path)
        if u.path == "/":
            prefix = parse_qs(u.query)["prefix"][0]
            body = "".join(
                f"<Contents><Key>{p.relative_to(self.root).as_posix()}</Key>"
                f"<Size>{p.stat().st_size}</Size></Contents>"
                for p in (self.root / prefix).glob("*.parquet")
            )
            data, status = f"<ListBucketResult>{body}</ListBucketResult>".encode(), 200
        else:
            if slow.is_set():
                time.sleep(DELAY_S)
            a, b = map(int, self.headers["Range"][6:].split("-"))
            data, status = (self.root / u.path[1:]).read_bytes()[a : b + 1], 206
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class BaseMap(BaseHTTPRequestHandler):
    """A GeoJSON file of one feature of the kind its name gives; each answer waits while
    `slow`."""

    def log_message(self, *args):
        pass

    def do_GET(self):
        if slow.is_set():
            time.sleep(DELAY_S)
        name = self.path.rsplit("/", 1)[-1]
        if "places" in name:
            geometry = {"type": "Point", "coordinates": [139, 35]}
        elif "land" in name and "boundary" not in name or "lakes" in name:
            ring = [[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]
            geometry = {"type": "Polygon", "coordinates": [ring]}
        else:
            geometry = {"type": "LineString", "coordinates": [[139, 35], [140, 36]]}
        feature = {
            "type": "Feature",
            "properties": {"name": "Town", "ADM0_A3": "JPN"},
            "geometry": geometry,
        }
        data = json.dumps({"type": "FeatureCollection", "features": [feature]}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def suspend(p: subprocess.Popen) -> None:
    """Stop `p` where it is, still holding its locks, until it is killed."""
    if sys.platform == "win32":
        import ctypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.restype = ctypes.c_void_p
        kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
        ntdll = ctypes.WinDLL("ntdll")
        ntdll.NtSuspendProcess.argtypes = [ctypes.c_void_p]
        handle = kernel32.OpenProcess(0x0800, False, p.pid)  # PROCESS_SUSPEND_RESUME
        assert handle, ctypes.WinError(ctypes.get_last_error())
        try:
            assert ntdll.NtSuspendProcess(handle) == 0
        finally:
            kernel32.CloseHandle(handle)
    else:
        os.kill(p.pid, signal.SIGSTOP)


def killed(argv: list[str], ready: Callable[[], bool], busy: str, pause: bool = False) -> None:
    """Start `argv`, wait until `ready`, start the same command again and check that it stops
    naming `busy`, then kill the first. With `pause` the first is watched without a break and
    suspended once ready, for a moment that passes too fast for the second run to start."""
    first = subprocess.Popen(argv, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    deadline = time.monotonic() + 60
    while not ready():
        assert first.poll() is None, ("finished before it was killed", argv, first.stderr.read())
        assert time.monotonic() < deadline, argv
        if not pause:
            time.sleep(0.002)
    if pause:
        suspend(first)
    second = subprocess.run(argv, cwd=ROOT, capture_output=True)
    assert first.poll() is None, ("finished before the second run", argv)
    stopped = second.stderr.decode(errors="replace")
    assert second.returncode != 0 and busy in stopped, (busy, stopped)
    first.kill()
    first.wait()
    print(f"  second run: {stopped.strip().splitlines()[-1]}", flush=True)


def check(
    name: str,
    argv: list[str],
    held: Path,
    busy: str,
    quiet: Path,
    loud: Path,
    result: str,
    renames: str = "",
) -> None:
    """Run `argv` (with `@` for the data folder) undisturbed in `quiet`, then in `loud`
    killed while it writes and run again; compare what each leaves under `result`. With
    `renames` the kill comes during the run's final renames: for "backup" once a bake has
    moved an earlier file into the backup of its staged folder, for "old" once a publication
    (`web::publish`) has moved the earlier destination aside to `.<name>.old`."""
    print(name, flush=True)

    def at(data: Path) -> list[str]:
        return [a.replace("@", str(data)) for a in argv]

    subprocess.run(at(quiet), cwd=ROOT, check=True, capture_output=True)
    slow.set()
    lock = Path(str(held).replace("@", str(loud)))
    stem = lock.name.removesuffix(".lock")
    backup = lock.with_name(stem + ".partial") / ".backup"
    old = lock.with_name(stem + ".old")
    dest = lock.with_name(stem.removeprefix("."))

    def moving() -> bool:
        if renames == "old":
            return old.exists()
        return backup.is_dir() and any(backup.iterdir())

    killed(at(loud), moving if renames else lock.exists, busy, pause=bool(renames))
    if renames == "old":
        state = {p.name: p.exists() for p in (old, dest)}
        print(f"  at the kill, present: {state}", flush=True)
    left = sorted(p.relative_to(loud).as_posix() for p in (loud / result).rglob("*"))
    print(f"  left by the killed run: {[p for p in left if '/.' in '/' + p]}", flush=True)
    slow.clear()
    subprocess.run(at(loud), cwd=ROOT, check=True, capture_output=True)
    files = same(quiet / result, loud / result)
    print(f"  run again: {files} files equal to the undisturbed run's, nothing else", flush=True)


def main(exe: Path, out: Path) -> None:
    out.mkdir(parents=True)
    rs = str(exe)
    # a fetch from a slow bucket
    bucket = out / "bucket"
    write_release(bucket / "bucket", RELEASE, rich_rows(Place(TOKYO)))
    Bucket.root = bucket
    areas = out / "areas"
    areas.mkdir()
    (areas / "demo.toml").write_text(
        f'name = "demo"\nanchor = {list(TOKYO)}\nsize_m = [2000, 2000]\n', encoding="utf-8"
    )
    http = ThreadingHTTPServer(("127.0.0.1", 0), Bucket)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    source = f"http://127.0.0.1:{http.server_port}/bucket"
    common = ["--data-dir", "@", "--areas-dir", str(areas), "--source", source]
    fetch = [rs, "fetch", "demo", "--release", RELEASE, *common]
    held = Path("@") / "raw/demo" / f".{RELEASE}.lock"
    check("fetch", fetch, held, "fetch of demo", out / "f1", out / "f2", ".")
    # the same fetch forced over the earlier one, killed in the renames of its publication:
    # once the earlier fetch is moved aside. Small files added to the earlier one lengthen
    # its removal, the last step before the lock is let go, so that the run is stopped there.
    for data in (out / "f1", out / "f2"):
        pad = data / "raw/demo" / RELEASE / "pad"
        pad.mkdir()
        for k in range(500):
            (pad / f"{k}.txt").write_bytes(b"")
    force = [*fetch, "--force"]
    busy = "fetch of demo"
    check("publication, final renames", force, held, busy, out / "f1", out / "f2", ".", "old")
    # a world run from the same bucket, killed in its first piece's fetch
    world = world_file(
        out / "world.toml",
        tiles={"size_m": 1000.0},
        pieces={"download_gb": 100.0, "block_deg": 1, "smallest_deg": 1},
        run={"chunks_per_step": 1, "keep_free_gb": 0.0},
    )
    bake = settings_file(out / "bake.toml", tiles={"chunk": 1})
    tiles = out / "tiles.txt"
    tiles.write_text(f"{TOKYO[0]} {TOKYO[1]}\n{TOKYO[0] + 0.012} {TOKYO[1]}\n", encoding="utf-8")
    for data in (out / "w1", out / "w2"):
        plan = [rs, "world", "plan", "w", "--tiles", str(tiles), "--world", str(world)]
        plan += ["--settings", str(bake), "--source", source, "--release", RELEASE]
        subprocess.run([*plan, "--data-dir", str(data)], cwd=ROOT, check=True, capture_output=True)
    run = [rs, "world", "run", "w", "--data-dir", "@"]
    held = Path("@") / "world/raw/w-0001" / f".{RELEASE}.lock"
    check("world run", run, held, "another world operation", out / "w1", out / "w2", "world")
    http.shutdown()
    # a terrain fetch from a slow tile server
    server = TileServer()
    serve_japan(server)

    def delayed(body: bytes):  # noqa: ANN202
        def answer(_: int) -> tuple[int, bytes]:
            if slow.is_set():
                time.sleep(DELAY_S)
            return 200, body

        return answer

    for path, body in list(server.routes.items()):
        server.routes[path] = delayed(body)
    terrain = out / "terrain.toml"
    terrain.write_text(settings_text(server.base), encoding="utf-8")
    tiny = settings_file(out / "bake-100.toml", tiles={"size_m": 100.0})
    w, s, e, n = JAPAN.box.as_list()
    (areas / f"{JAPAN.key}.toml").write_text(
        f'name = "{JAPAN.key}"\nanchor = {list(JAPAN.anchor)}\nsize_m = {list(JAPAN.size_m)}\n'
        f"box = [{w}, {s}, {e}, {n}]\n",
        encoding="utf-8",
    )
    dem = [rs, "fetch-terrain", JAPAN.key, "--data-dir", "@", "--areas-dir", str(areas)]
    dem += ["--settings", str(terrain), "--bake-settings", str(tiny)]
    date = time.strftime("%Y-%m-%d", time.gmtime())
    held = Path("@") / "raw" / JAPAN.key / "terrain" / f".{date}.lock"
    check("fetch-terrain", dem, held, "terrain fetch of", out / "t1", out / "t2", ".")
    server.close()
    # a base map fetch from a slow server
    http = ThreadingHTTPServer(("127.0.0.1", 0), BaseMap)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    text = (ROOT / "basemap.toml").read_text(encoding="utf-8")
    text = text.replace(
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v",
        f"http://127.0.0.1:{http.server_port}/v",
    )
    basemap = out / "basemap.toml"
    basemap.write_text(text, encoding="utf-8")
    base = [rs, "fetch-basemap", "--data-dir", "@", "--settings", str(basemap)]
    held = Path("@") / "basemap" / ".natural-earth-5.1.2.lock"
    check("fetch-basemap", base, held, "another process is writing", out / "m1", out / "m2", ".")
    http.shutdown()
    # a bake and a publication of Kamikochi from its fetch
    data = str(ROOT / "data")
    city = [rs, "bake", "kamikochi", "--ids", "--data-dir", data, "--baked-dir", "@"]
    held = Path("@") / ".kamikochi.lock"
    check("bake", city, held, "bake of kamikochi", out / "b1", out / "b2", ".")
    publish = [rs, "publish", "@", "set1", "--area", "kamikochi", "--data-dir", data]
    publish += ["--baked-dir", str(out / "b1"), "--workers", "1"]
    held = Path("@") / ".set1.lock"
    check("publish", publish, held, "publication of set1", out / "p1", out / "p2", ".")
    # a terrain bake of Kamikochi from its elevation fetch
    dem = [rs, "bake-terrain", "kamikochi", "--data-dir", data, "--baked-dir", "@"]
    held = Path("@") / ".kamikochi.terrain.lock"
    check("bake-terrain", dem, held, "terrain bake of kamikochi", out / "e1", out / "e2", ".")
    # a join of the tiles of the undisturbed bake, each in its own copy
    for copy in (out / "j1", out / "j2"):
        shutil.copytree(out / "b1", copy)
    join = [rs, "join", "kamikochi", "--data-dir", data, "--baked-dir", "@"]
    held = Path("@") / ".kamikochi.join.lock"
    check("join", join, held, "join of kamikochi", out / "j1", out / "j2", ".")
    # the same bake over the earlier one, killed while it moves its files into place
    held = Path("@") / ".kamikochi.lock"
    busy = "bake of kamikochi"
    check("bake, final renames", city, held, busy, out / "b1", out / "b2", ".", renames="backup")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
