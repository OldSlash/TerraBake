"""Run the native loopback service from a copy of the package with no Python on PATH."""

import base64
import gzip
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

package, root, release = (Path(p).resolve() for p in sys.argv[1:])
shutil.copytree(package, root)
desktop = (root / "WorldMaps.exe").exists()
exe = root / ("WorldMaps.exe" if desktop else "citybake-rs.exe")
if desktop:
    root = root / "runtime"
env = {
    "PATH": os.environ["SystemRoot"] + r"\System32",
    "SystemRoot": os.environ["SystemRoot"],
    "TEMP": os.environ["TEMP"],
    "TMP": os.environ["TMP"],
}
(root / "catalog.json").write_text(json.dumps({"latest": "2099-01-01.0"}))
(root / "data/runs/20000101-000000-1").mkdir(parents=True)
(root / "data/runs/20000101-000000-1/run.json").write_text(
    '{"state":"running","steps":[{"state":"running"}]}'
)


def call(path, data=None, method="GET", status=200, origin=True):
    headers = {"Content-Type": "application/json"}
    if origin:
        headers["Origin"] = base
    req = Request(
        base + "/api/" + path,
        None if data is None else json.dumps(data).encode(),
        headers,
        method=method,
    )
    try:
        with urlopen(req, timeout=60) as r:
            assert r.status == status
            return json.load(r)
    except HTTPError as e:
        body = e.read()
        assert e.code == status, (path, e.code, body)
        return json.loads(body)


def wait(name):
    for _ in range(500):
        r = call("runs/" + name)
        if r["state"] not in ("waiting", "running"):
            return r
        time.sleep(0.1)
    raise AssertionError("job did not finish")


def check_stop(req, regional=None):
    # Keep the first job inside a live request until both cancellations have
    # completed. A tiny local bake can finish publishing before stop arrives.
    seen, resume = threading.Event(), threading.Event()

    class Catalogue(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.set()
            resume.wait(15)

    with ThreadingHTTPServer(("127.0.0.1", 0), Catalogue) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            options = {"fetch": {"catalog": f"http://127.0.0.1:{server.server_port}/catalog"}}
            job = regional if regional else {**req, "steps": ["fetch"]}
            active = call("runs", {**job, "options": options}, "POST")["run"]
            assert seen.wait(5)
            queued_request = {**req, "steps": ["bake"]}
            if regional:
                # Exercise the whole planet through the real API, without downloading it.
                all_cells = base64.b64encode(b"\xff" * 129600).decode()
                queued_request = {**regional, "mask": all_cells, "omit": []}
            queued = call("runs", queued_request, "POST")["run"]
            assert call("runs/" + queued)["state"] == "waiting"
            call("runs/" + queued + "/stop", {}, "POST")
            assert wait(queued)["state"] == "stopped"
            before = time.monotonic()
            call("runs/" + active + "/stop", {}, "POST")
            assert call("info")["steps"]
            assert wait(active)["state"] == "stopped"
            assert time.monotonic() - before < 3
        finally:
            resume.set()
            server.shutdown()


def check_world(options):
    box = [139.60, 35.60, 139.88, 35.82]
    view = {"box": box}
    cells = call("world/grid", view, "POST")["cells"]
    assert cells and not any(c["done"] for c in cells)
    assert call("world/grid", {"box": [-180, -80, 180, 80]}, "POST")["zoom"]
    across = call("world/grid", {"box": [139.94, 35.6, 140.06, 35.8]}, "POST")
    assert {cell["id"][0] for cell in across["cells"]} == {139, 140}
    west = call("world/grid", {"box": [-71.2, -1.2, -71.1, -1.1]}, "POST")
    assert all(c["id"][0] == -72 and c["id"][2] < 0 for c in west["cells"])
    row = sorted(c["id"] for c in cells if c["id"][2] == cells[len(cells) // 2]["id"][2])
    selected = [row[0], row[2]]
    request = {"world": selected, "size_m": 4000, "options": options}
    for bad in [[], [row[0], row[0]], [[139, 2**31 - 1, 0]], [[180, 0, 1]], [[0, 1, 0], row[0]]]:
        call("runs", {**request, "world": bad}, "POST", 400)
    call("runs", {**request, "size_m": 123}, "POST", 400)
    too_many = [[139, 1, i] for i in range(129)]
    assert "128" in call("runs", {**request, "world": too_many}, "POST", 400)["error"]
    call("world/grid", {**view, "baked_dir": "../outside"}, "POST", 403)
    for replace in [False, True]:
        if replace:
            call("runs", request, "POST", 409)
        run = call("runs", {**request, "replace": replace}, "POST")
        done = wait(run["run"])
        assert done["state"] == "done", done
        assert [s["tile"] for s in done["steps"][1:]] == selected
        assert all(s["outputs"] and s["reports"] for s in done["steps"])
        after = call("world/grid", view, "POST")["cells"]
        assert sorted(c["id"] for c in after if c["done"]) == selected
    with urlopen(base + "/data/baked/grid/139/") as listing:
        html = listing.read().decode()
        for tile in row:
            assert (f"{tile[1]}_{tile[2]}.city.parquet" in html) == (tile in selected)
    with urlopen(base + "/data/baked/test/tiles/") as listing:
        assert listing.read().count(b'.city.parquet"') == 4
    path = root / "data/baked/grid/139" / f"{row[0][1]}_{row[0][2]}.city.parquet"
    retained = path.read_bytes()
    single = {
        **request,
        "world": [row[2]],
        "replace": True,
        "changes": {"bake.buildings.min_area_m2": 12.0},
    }
    run = call("runs", single, "POST")
    done = wait(run["run"])
    assert done["state"] == "done" and len(done["steps"]) == 2
    assert done["steps"][1]["tile"] == row[2] and path.read_bytes() == retained
    path.write_bytes(b"damaged")
    after = call("world/grid", view, "POST")["cells"]
    assert [c["id"] for c in after if c["done"]] == [row[2]]
    print("Sparse selection, published coverage, replacement, corruption and listings passed")


def check_regions(options):
    view = {"box": [139.75, 35.5, 140, 35.75], "size_m": 8000}
    edges = call("info")["world_edges"]
    assert edges == [1000, 2000, 4000, 8000, 12000, 16000, 20000]
    dirs = set()
    for size in edges:
        grid = call("world/grid", {**view, "size_m": size}, "POST")
        assert grid["size_m"] == size and grid["cells"]
        dirs.add(grid["baked_dir"])
    assert len(dirs) == len(edges)
    cells = call("world/grid", view, "POST")["cells"]
    omit = cells[len(cells) // 2]["id"]
    mask = bytearray(129600)
    for lon in [139.75, 141.25]:
        bit = int((35.5 + 90) * 4) * 1440 + int((lon + 180) * 4)
        mask[bit // 8] |= 1 << (bit % 8)
    req = {
        "mask": base64.b64encode(mask).decode(),
        "world": [],
        "omit": [omit],
        "options": options,
        "size_m": 8000,
    }
    call("runs", req, "POST", 409)
    req["replace"] = True
    call("runs", {**req, "mask": "bad"}, "POST", 400)
    call("runs", {**req, "world": [omit]}, "POST", 400)
    folder = root / "data/baked/world-8000m/grid"
    previous = {}
    lost = []
    for repeat in range(4):
        if repeat == 3:
            # A tile of a piece its band marked done, taken away in this disposable copy: the
            # same request skips a marked piece without reading its tiles, so the tile stays
            # missing and no file is written (only `again` or a recheck bakes it again).
            missing = next(iter(previous))
            missing.rename(missing.with_suffix(".partial"))
            lost = [[int(missing.parent.name), *map(int, missing.name.split(".")[0].split("_"))]]
        run = call("runs", {**req, "again": repeat == 2}, "POST")
        done = wait(run["run"])
        assert done["state"] == "done", (done.get("error"), done["steps"])
        progress = done["progress"]
        assert progress["finished"] == progress["bands"] == 2
        assert set(progress["published"]) == {"139", "141"}
        assert len(done["steps"][0]["outputs"]) == 2
        after = call("world/grid", view, "POST")["cells"]
        assert sorted(c["id"] for c in after if not c["done"]) == sorted([omit, *lost])
        files = {f: f.stat().st_mtime_ns for f in folder.glob("*/*.city.parquet")}
        assert len(files) + len(lost) == progress["done"] > 2
        if repeat == 1:
            assert files == previous
        if repeat == 2:
            assert all(files[f] > previous[f] for f in previous)
        if repeat == 3:
            assert files == {f: t for f, t in previous.items() if f != missing}
            missing.with_suffix(".partial").rename(missing)
            files = previous
        previous = files
    assert (root / "data/baked/grid/139").exists()
    print(
        "Regional selection with omission, resume, a marked piece skipped and forced rebake passed",
        len(previous),
    )
    return req


def exercise():
    with urlopen(base + "/viewer/index.html", timeout=10) as page:
        assert b"html" in page.read()
    assert call("runs/20000101-000000-1")["state"] == "interrupted"
    info = call("info")
    assert len(info["steps"]) == 5 and len(info["area_folders"]) == 2
    assert len(call("settings")["files"]["bake"]) > 10
    assert call("basemap")["settings"]["scales"]
    if desktop:
        scales = call("basemap")["basemap"]["scales"]
        assert {scale["scale"] for scale in scales} == {"10m", "50m"}
        for scale in scales:
            with urlopen(base + "/" + scale["files"]["land"]) as response:
                assert json.loads(gzip.decompress(response.read()))["features"]
    assert len(call("areas")["areas"]) >= 5
    assert call("areas/0/kamikochi")["anchor"] == [137.64, 36.26]
    area = {"name": "Test area", "anchor": [139.75, 35.68], "size_m": [2000, 2000]}
    call("areas/0/test", area, "PUT", 403)
    call("areas/1/test", area, "PUT", 403, False)
    assert call("areas/1/test", area, "PUT")["file"] == area
    call("presets/mine", {"changes": {"bake.tiles.chunk": 0}}, "PUT", 400)
    preset = {"changes": {"bake.tiles.chunk": 3}, "options": {"bake": {"ids": True, "workers": 2}}}
    assert call("presets/mine", preset, "PUT")["changes"] == preset["changes"]
    assert call("presets")["presets"][0]["name"] == "mine"
    assert call("presets/mine")["options"] == preset["options"]
    req = {
        "steps": ["fetch", "bake", "join"],
        "areas": [{"key": "test", "folder": "data/areas-extra"}],
        "preset": "mine",
        "options": {"fetch": {"source": str(release), "catalog": "catalog.json"}},
    }
    call("check", {**req, "baked_dir": "data/../other"}, "POST", 403)
    assert call("check", req, "POST")["areas"][0]["tiles"] == 4
    assert call("check", {"areas": [{"inline": area}]}, "POST")["areas"][0]["inline"]
    name = call("runs", req, "POST")["run"]
    done = wait(name)
    assert done["state"] == "done", done
    assert all(step["outputs"] and step["reports"] for step in done["steps"]), done
    assert call("check", req, "POST")["areas"][0]["fetch"]["covers"]
    assert call("runs/" + name + "/log?from=2")["next"] > 2
    assert (root / "data/baked/test.city.parquet").exists()
    assert call("runs")["runs"][0]["name"] == name
    bad = call(
        "runs",
        {**req, "steps": ["fetch"], "options": {"fetch": {"catalog": "missing.json"}}},
        "POST",
    )["run"]
    assert wait(bad)["state"] == "failed"
    check_world(req["options"])
    check_stop(req)
    check_stop(req, check_regions(req["options"]))
    call("presets/mine", {}, "DELETE")
    call("areas/1/test", {}, "DELETE")
    call("areas/1/test", status=404)
    print("Panel API, previews, queue, logs, reports, cancellation, failure and restart passed")
    (root / "checked.json").write_text(json.dumps(done))


with subprocess.Popen(
    [exe, "serve", "--port", "0"],
    creationflags=subprocess.CREATE_NO_WINDOW,
    cwd=exe.parent.parent if desktop else root,
    env=env,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    text=True,
) as server:
    try:
        line = server.stdout.readline()
        assert line, server.stderr.read()
        base = line.split()[-1].split("/viewer/")[0]
        exercise()
    finally:
        server.terminate()
        server.wait(timeout=10)
