"""Run the native loopback service from a copy of the package with no Python on PATH."""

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


def check_stop(req):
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
            active = call("runs", {**req, "steps": ["fetch"], "options": options}, "POST")["run"]
            assert seen.wait(5)
            queued = call("runs", {**req, "steps": ["bake"]}, "POST")["run"]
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


def exercise():
    with urlopen(base + "/viewer/index.html", timeout=10) as page:
        assert b"html" in page.read()
    assert call("runs/20000101-000000-1")["state"] == "interrupted"
    info = call("info")
    assert len(info["steps"]) == 5 and len(info["area_folders"]) == 2
    assert len(call("settings")["files"]["bake"]) > 10
    assert call("basemap")["settings"]["scales"]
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
    check_stop(req)
    call("presets/mine", {}, "DELETE")
    call("areas/1/test", {}, "DELETE")
    call("areas/1/test", status=404)
    print("Panel API, previews, queue, logs, reports, cancellation, failure and restart passed")
    (root / "checked.json").write_text(json.dumps(done))


with subprocess.Popen(
    [root / "citybake-rs.exe", "serve", "--port", "0"],
    cwd=root,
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
