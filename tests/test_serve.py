"""`citybake serve`: the files it serves, the checks of every request and the API
(`bake-server`)."""

from __future__ import annotations

import functools
import http.client
import json
import shutil
import threading
import time
import tomllib
from collections.abc import Iterator
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citybake.tiles.grid import TileGrid
from citybake_cli.areas import load_area
from citybake_cli.main import main
from citybake_cli.runs import DONE, RUNNING, STOPPED, Runner
from citybake_cli.serve import Api, BakeServer
from citybake_cli.setting_paths import ShippedFiles
from test_runs import FOLDERS, fake_runner, make_root
from tile_bake_fixture import Place, area, fetched, rich_rows

REPO = Path(__file__).resolve().parents[1]


class Client:
    def __init__(self, port: int) -> None:
        self.port = port
        self.origin = f"http://127.0.0.1:{port}"

    def request(
        self,
        method: str,
        path: str,
        body: Any = None,
        headers: dict[str, str] | None = None,
        host: str | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        sent = dict(headers or {})
        data = None if body is None else json.dumps(body).encode("utf-8")
        if method not in ("GET", "HEAD") and headers is None:
            sent = {"Origin": self.origin, "Content-Type": "application/json"}
        conn.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        conn.putheader("Host", host or f"127.0.0.1:{self.port}")
        for key, value in sent.items():
            conn.putheader(key, value)
        conn.putheader("Content-Length", str(len(data or b"")))
        conn.endheaders(data)
        response = conn.getresponse()
        out = (response.status, dict(response.getheaders()), response.read())
        conn.close()
        return out

    def json(self, method: str, path: str, body: Any = None) -> tuple[int, Any]:
        status, _, data = self.request(method, path, body)
        return status, json.loads(data)


def start(server: ThreadingHTTPServer) -> threading.Thread:
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return thread


@pytest.fixture
def root(tmp_path: Path) -> Path:
    root = make_root(tmp_path / "root")
    shutil.copy(REPO / "areas" / "tokyo.toml", root / "areas" / "tokyo.toml")
    (root / "viewer").mkdir()
    (root / "viewer" / "index.html").write_text("<!doctype html><p>viewer</p>\n", encoding="utf-8")
    (root / "data" / "baked").mkdir(parents=True)
    (root / "data" / "baked" / "osaka.city.parquet").write_bytes(b"not a real map")
    return root


def serving(root: Path, runner: Runner | None = None) -> Iterator[Client]:
    runner = runner or Runner(
        root, Path("data"), FOLDERS, ShippedFiles.at(root), log=lambda _: None
    )
    api = Api(root, Path("data"), FOLDERS, ShippedFiles.at(root), runner)
    server = BakeServer(("127.0.0.1", 0), api, root)
    start(server)
    try:
        yield Client(server.server_port)
    finally:
        server.shutdown()
        server.server_close()
        runner.close()


@pytest.fixture
def client(root: Path) -> Iterator[Client]:
    yield from serving(root)


# --------------------------------------------------------------------- the files


def test_files_as_the_standard_server_serves_them(root: Path, client: Client) -> None:
    """Scenario: Folder listing (and a file and a missing path)."""
    plain = ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(SimpleHTTPRequestHandler, directory=str(root))
    )
    start(plain)
    try:
        other = Client(plain.server_port)
        for path in ("/viewer/index.html", "/data/baked/", "/data/baked", "/nothing.txt", "/data/"):
            ours = client.request("GET", path)
            theirs = other.request("GET", path)
            assert ours[0] == theirs[0], path
            assert ours[2] == theirs[2], path
            assert ours[1].get("Content-Type") == theirs[1].get("Content-Type"), path
        assert b"osaka.city.parquet" in client.request("GET", "/data/baked/")[2]
        assert client.request("POST", "/viewer/index.html", {})[0] == 501
    finally:
        plain.shutdown()
        plain.server_close()


# --------------------------------------------------------------------- the checks


def test_another_site_posts_a_run(client: Client, root: Path) -> None:
    """Scenario: Another site posts a run."""
    run = {"areas": [{"folder": "areas", "key": "one"}], "steps": ["bake"]}
    for headers in (
        {"Origin": "http://example.test", "Content-Type": "application/json"},
        {"Content-Type": "application/json"},
        {"Origin": client.origin, "Content-Type": "text/plain"},
    ):
        status, _, body = client.request("POST", "/api/runs", run, headers=headers)
        assert status == 403, headers
        assert "error" in json.loads(body)
    assert not (root / "data" / "runs").exists()


def test_a_name_that_points_to_the_loopback_address(client: Client) -> None:
    """Scenario: A name that points to the loopback address."""
    status, _, _ = client.request("GET", "/api/info", host=f"example.test:{client.port}")
    assert status == 403
    status, _, _ = client.request("GET", "/viewer/index.html", host="127.0.0.1:1")
    assert status == 403
    assert client.request("GET", "/api/info", host=f"localhost:{client.port}")[0] == 200


def test_no_header_lets_other_sites_read(client: Client) -> None:
    for path in ("/api/info", "/api/settings", "/viewer/index.html", "/api/nothing"):
        _, headers, _ = client.request("GET", path)
        assert not any(k.lower().startswith("access-control") for k in headers), path


# --------------------------------------------------------------------- the API


def test_settings_read(client: Client) -> None:
    """Scenario: Settings read."""
    status, data = client.json("GET", "/api/settings")
    assert status == 200
    paths = {v["path"] for file in data["files"].values() for v in file}
    assert "bake.tiles.margin_m" in paths and "terrain.grid.cell_m" in paths
    assert len(data["files"]["bake"]) == 54
    assert sorted(data["options"]) == sorted(
        ["fetch", "fetch-terrain", "bake", "bake-terrain", "join"]
    )
    margin = next(v for v in data["files"]["bake"] if v["path"] == "bake.tiles.margin_m")
    assert (margin["value"], margin["given"], margin["unit"]) == (3000.0, True, "m")
    assert any(r["paths"] == ["bake.tiles.margin_m", "bake.heights.reach_m"] for r in data["rules"])


def test_new_area_from_a_point(client: Client, root: Path) -> None:
    """Scenario: New area from a point."""
    body = {"name": "Lisbon, the centre", "anchor": [-9.139, 38.722], "size_m": [6000, 6000]}
    status, data = client.json("PUT", "/api/areas/1/lisbon-centre", body)
    assert status == 200, data
    path = root / "data" / "areas-extra" / "lisbon-centre.toml"
    written = tomllib.loads(path.read_text(encoding="utf-8"))
    assert written == body
    the_area = load_area(root / "data" / "areas-extra", "lisbon-centre")
    assert the_area.anchor == (-9.139, 38.722) and the_area.size_m == (6000.0, 6000.0)
    status, listed = client.json("GET", "/api/areas")
    assert any(a["key"] == "lisbon-centre" and a["writable"] for a in listed["areas"])
    status, _ = client.json("DELETE", "/api/areas/1/lisbon-centre")
    assert status == 200 and not path.exists()


def test_test_area_written(client: Client, root: Path) -> None:
    """Scenario: Test area written."""
    before = (root / "areas" / "tokyo.toml").read_bytes()
    status, data = client.json("PUT", "/api/areas/0/tokyo", {"name": "x", "box": [1, 2, 3, 4]})
    assert status == 403, data
    assert (root / "areas" / "tokyo.toml").read_bytes() == before
    status, data = client.json("PUT", "/api/areas/1/Bad_Key", {"name": "x", "box": [1, 2, 3, 4]})
    assert status == 400 and "lower-case" in data["error"]
    status, data = client.json("PUT", "/api/areas/1/empty", {"name": "x", "box": [3, 2, 1, 4]})
    assert status == 400 and "west edge" in data["error"]
    assert not (root / "data" / "areas-extra" / "empty.toml").exists()


def test_preset_saved_and_listed(client: Client, root: Path) -> None:
    """Scenario: Preset saved and listed."""
    status, data = client.json(
        "PUT", "/api/presets/graph", {"changes": {"bake.segments.graph": True}}
    )
    assert status == 200, data
    assert (root / "data" / "presets" / "graph.toml").is_file()
    status, data = client.json("GET", "/api/presets")
    assert [p["name"] for p in data["presets"]] == ["graph"]
    status, data = client.json(
        "PUT", "/api/presets/narrow", {"changes": {"bake.tiles.margin_m": 2000}}
    )
    assert status == 400
    assert set(data["paths"]) == {"bake.tiles.margin_m", "bake.heights.reach_m"}
    assert client.json("DELETE", "/api/presets/graph")[0] == 200
    assert client.json("GET", "/api/presets/graph")[0] == 404


def test_refused_setting(client: Client) -> None:
    """Scenario: Refused setting."""
    run = {"areas": [{"folder": "areas", "key": "one"}], "changes": {"bake.tiles.chunk": 0}}
    status, data = client.json("POST", "/api/check", run)
    assert status == 400
    assert data["paths"] == ["bake.tiles.chunk"]
    assert "tiles.chunk" in data["error"]


# ------------------------------------------------------------------- the check


@pytest.fixture
def fetched_root(root: Path) -> Path:
    fetched(root, [area("one", (139.753, 35.685), 2000)], rich_rows(Place()))
    return root


def test_wider_margin_than_fetched(fetched_root: Path) -> None:
    """Scenario: Wider margin than fetched."""
    for client in serving(fetched_root):
        one = {"areas": [{"folder": "areas", "key": "one"}], "steps": ["fetch", "bake"]}
        status, data = client.json("POST", "/api/check", one)
        assert status == 200, data
        assert data["areas"][0]["fetch"]["covers"] is True
        wide = {**one, "changes": {"bake.tiles.margin_m": 6000.0}}
        status, data = client.json("POST", "/api/check", wide)
        assert data["areas"][0]["fetch"]["covers"] is False
        assert data["areas"][0]["terrain_fetch"] is None


def test_warning_equals_the_bakes(fetched_root: Path, capsys: pytest.CaptureFixture[str]) -> None:
    for client in serving(fetched_root):
        _, data = client.json("POST", "/api/check", {"areas": [{"folder": "areas", "key": "one"}]})
        common = [
            "--data-dir",
            str(fetched_root / "data"),
            "--areas-dir",
            str(fetched_root / "areas"),
        ]
        capsys.readouterr()
        assert main(["bake", "one", *common, "--settings", str(fetched_root / "bake.toml")]) == 0
        printed = capsys.readouterr().err.splitlines()[0]
        assert data["areas"][0]["warning"] == printed


def test_area_not_yet_written(client: Client, root: Path) -> None:
    """Scenario: Area not yet written."""
    inline = {"name": "Lisbon", "anchor": [-9.139, 38.722], "size_m": [2000, 2000]}
    before = sorted(p.name for p in (root / "data" / "areas-extra").iterdir())
    status, data = client.json(
        "POST", "/api/check", {"areas": [{"folder": "", "key": "lisbon", "inline": inline}]}
    )
    assert status == 200, data
    entry = data["areas"][0]
    assert (entry["tiles"], entry["inline"]) == (4, True)
    assert len(entry["outline"]) > 4
    (grid_entry,) = entry["grids"]
    assert len(grid_entry["squares"]) == 4
    west, south, east, north = entry["fetch_region"]["box"]
    assert west < -9.139 < east and south < 38.722 < north
    grid = TileGrid.point((-9.139, 38.722), 1000.0, 0.1)
    for (i, j), square in zip(grid_entry["tiles"], grid_entry["squares"], strict=True):
        lon, lat = np.array(square).T
        x, y = grid.tm.forward(lon, lat)
        x0, y0, x1, y1 = grid.extent_m(i, j)
        assert np.abs(x - [x0, x1, x1, x0]).max() < 0.001
        assert np.abs(y - [y0, y0, y1, y1]).max() < 0.001
    assert sorted(p.name for p in (root / "data" / "areas-extra").iterdir()) == before


def test_set_that_would_be_replaced(client: Client, root: Path) -> None:
    """Scenario: Set that would be replaced."""
    (root / "data" / "baked" / "one").mkdir()
    (root / "data" / "baked" / "one.city.parquet").write_bytes(b"x")
    run = {"areas": [{"folder": "areas", "key": "one"}], "steps": ["bake"]}
    _, data = client.json("POST", "/api/check", run)
    assert data["areas"][0]["replaces"] == ["data/baked/one/"]
    _, data = client.json("POST", "/api/check", {**run, "steps": ["bake", "join"]})
    assert data["areas"][0]["replaces"] == ["data/baked/one/", "data/baked/one.city.parquet"]


def test_sources_without_credit(client: Client, root: Path) -> None:
    """Scenario: Elevation source without credit."""
    folder = root / "data" / "raw" / "one" / "terrain" / "2026-11-27"
    folder.mkdir(parents=True)
    coverage = {"sources": {"glo30": {}, "ukengland": {}, "xxnowhere": {}}}
    (folder / "manifest.json").write_text(
        json.dumps({"provider": {"name": "mapterhorn"}, "coverage": coverage}), encoding="utf-8"
    )
    run = {"areas": [{"folder": "areas", "key": "one"}], "steps": ["bake-terrain"]}
    status, data = client.json("POST", "/api/check", run)
    assert status == 200, data
    terrain = data["areas"][0]["terrain_fetch"]
    assert terrain["sources"] == ["glo30", "ukengland", "xxnowhere"]
    assert terrain["uncredited_sources"] == ["xxnowhere"]
    assert terrain["covers"] is False


def mapterhorn_manifest(
    root: Path,
    key: str,
    sources: dict[str, float],
    asked: int,
    lat: float = 42.3,
    by_hand: bool = False,
    rule: int | None = None,
) -> None:
    """The manifest of a Mapterhorn terrain fetch as the fetch writes it: its coverage, the
    zoom asked for and the recommendation worked out from the pixel of zoom 16 at `lat`."""
    from citybake.terrain_spacing import pixel_m
    from citybake_cli.terrain_fetch import recommendation

    folder = root / "data" / "raw" / key / "terrain" / "2026-11-27"
    folder.mkdir(parents=True, exist_ok=True)
    found = {k: (r, pixel_m(16, lat)) for k, r in sources.items()}
    manifest = {
        "provider": {"name": "mapterhorn"},
        "region": [-71.1, lat, -71.0, lat + 0.1],
        "tiles": [{"level": "mapterhorn", "zoom": asked}],
        "coverage": {"sources": {k: {"resolution": r} for k, r in sources.items()}, "tiles": {}},
        "zoom": {"asked": asked, "set_by_hand": by_hand, "rule": rule},
        "recommendation": recommendation(found, 1000.0),
    }
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def check_terrain(client: Client, changes: dict[str, Any] | None = None) -> dict[str, Any]:
    run = {"areas": [{"folder": "areas", "key": "one"}], "steps": ["fetch-terrain", "bake-terrain"]}
    status, data = client.json("POST", "/api/check", {**run, "changes": changes or {}})
    assert status == 200, data
    return data["areas"][0]["terrain_fetch"]


def test_boston_at_one_metre(client: Client, root: Path) -> None:
    """Scenario: Boston at one metre."""
    mapterhorn_manifest(root, "one", {"us1lb": 1.0, "glo30": 30.0}, asked=16, rule=16)
    terrain = check_terrain(client, {"terrain.grid.cell_m": 1.0})
    advice = terrain["recommendation"]
    assert (advice["spacing_m"], advice["source"], advice["resolution_m"]) == (1.0, "us1lb", 1.0)
    assert advice["finer"] is False and advice["tile_edge_m"] == 1000.0


def test_bangkok_at_the_shipped_spacing(client: Client, root: Path) -> None:
    """Scenario: Bangkok at the shipped spacing: finer than the data, and the run can start."""
    mapterhorn_manifest(root, "one", {"glo30": 30.0}, asked=13, lat=13.5, rule=13)
    terrain = check_terrain(client)
    advice = terrain["recommendation"]
    assert (advice["spacing_m"], advice["source"], advice["resolution_m"]) == (40.0, "glo30", 30.0)
    assert advice["finer"] is True
    assert terrain["needs_force"] is None


def test_area_without_a_terrain_fetch(client: Client) -> None:
    """Scenario: Area without a terrain fetch."""
    assert check_terrain(client) is None


def test_fetch_without_a_recorded_recommendation(client: Client, root: Path) -> None:
    mapterhorn_manifest(root, "one", {"glo30": 30.0}, asked=13, lat=13.5, rule=13)
    path = root / "data" / "raw" / "one" / "terrain" / "2026-11-27" / "manifest.json"
    held = json.loads(path.read_text(encoding="utf-8"))
    del held["recommendation"], held["zoom"]
    path.write_text(json.dumps(held), encoding="utf-8")
    terrain = check_terrain(client)
    assert terrain["recommendation"] is None


def test_spacing_made_finer_than_the_fetch(client: Client, root: Path) -> None:
    """Scenario: Spacing made finer than the fetch."""
    mapterhorn_manifest(root, "one", {"us1lb": 1.0}, asked=15, rule=15)
    terrain = check_terrain(client, {"terrain.grid.cell_m": 1.0})
    assert terrain["needs_force"] == {"asked": 15, "now": 16}
    assert terrain["zoom"] == {"asked": 16, "set_by_hand": False, "rule": 16}


def test_the_fetch_matches_the_settings(client: Client, root: Path) -> None:
    mapterhorn_manifest(root, "one", {"us1lb": 1.0}, asked=15, rule=15)
    terrain = check_terrain(client)
    assert terrain["needs_force"] is None
    assert terrain["zoom"] == {"asked": 15, "set_by_hand": False, "rule": 15}


def test_zoom_set_by_hand_in_the_check(client: Client, root: Path) -> None:
    """Scenario: Zoom set by hand."""
    mapterhorn_manifest(root, "one", {"us1lb": 1.0}, asked=15, by_hand=True, rule=16)
    providers = tomllib.loads((REPO / "terrain.toml").read_text(encoding="utf-8"))["providers"]
    providers[1]["zoom"] = 15
    terrain = check_terrain(client, {"terrain.grid.cell_m": 1.0, "terrain.providers": providers})
    assert terrain["zoom"] == {"asked": 15, "set_by_hand": True, "rule": 16}
    assert terrain["needs_force"] is None


def test_gsi_fetch_has_no_zoom(client: Client, root: Path) -> None:
    folder = root / "data" / "raw" / "one" / "terrain" / "2026-11-27"
    folder.mkdir(parents=True)
    (folder / "manifest.json").write_text(
        json.dumps({"provider": {"name": "gsi"}, "tiles": []}), encoding="utf-8"
    )
    terrain = check_terrain(client)
    assert "zoom" not in terrain and "needs_force" not in terrain
    assert terrain["recommendation"] is None


# --------------------------------------------------------------------- the runs

PRINTER = (
    "import sys, time\nfor n in range(40):\n    print(f'line {n}', flush=True); time.sleep(0.05)\n"
)


def test_output_followed(root: Path) -> None:
    """Scenario: Output followed."""
    for client in serving(root, fake_runner(root, PRINTER)):
        status, data = client.json(
            "POST", "/api/runs", {"areas": [{"folder": "areas", "key": "one"}], "steps": ["bake"]}
        )
        assert status == 200, data
        name = data["run"]
        time.sleep(0.6)
        _, first = client.json("GET", f"/api/runs/{name}/log?from=0")
        end = time.monotonic() + 30
        while client.json("GET", f"/api/runs/{name}")[1]["state"] != DONE:
            assert time.monotonic() < end
            time.sleep(0.1)
        _, second = client.json("GET", f"/api/runs/{name}/log?from={first['next']}")
        assert first["text"] and second["text"]
        assert (
            first["text"] + second["text"]
            == client.json("GET", f"/api/runs/{name}/log?from=0")[1]["text"]
        )
        assert "line 39" in second["text"] and "line 39" not in first["text"]


def test_run_started_followed_and_stopped(root: Path) -> None:
    for client in serving(root, fake_runner(root, "import time; time.sleep(60)")):
        run = {"areas": [{"folder": "areas", "key": "one"}], "steps": ["bake", "join"]}
        _, data = client.json("POST", "/api/runs", run)
        name = data["run"]
        end = time.monotonic() + 30
        while client.json("GET", f"/api/runs/{name}")[1]["state"] != RUNNING:
            assert time.monotonic() < end
            time.sleep(0.05)
        _, runs = client.json("GET", "/api/runs")
        assert runs["runs"][0]["name"] == name
        status, stopped = client.json("POST", f"/api/runs/{name}/stop", {})
        assert (status, stopped["state"]) == (200, STOPPED)
        _, data = client.json("GET", f"/api/runs/{name}")
        assert [s["state"] for s in data["steps"]] == ["stopped", "skipped"]
        assert client.json("GET", "/api/runs/20991231-000000-1")[0] == 404


def test_address_of_the_network_card(capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Address of the network card."""
    assert main(["serve", "--bind", "0.0.0.0"]) == 2
    assert "loopback address only" in capsys.readouterr().err


def test_default_start_prints_the_viewer(root: Path) -> None:
    """Scenario: Default start (on a free port)."""
    import re
    import subprocess
    import sys

    process = subprocess.Popen(
        [sys.executable, "-m", "citybake_cli", "serve", "--port", "0"],
        cwd=root,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    try:
        assert process.stdout is not None
        line = process.stdout.readline()
        found = re.fullmatch(
            r"citybake serve: http://127\.0\.0\.1:(\d+)/viewer/index\.html\n", line
        )
        assert found, line
        status, _, body = Client(int(found.group(1))).request("GET", "/viewer/index.html")
        assert (status, b"viewer" in body) == (200, True)
    finally:
        process.kill()
        process.wait()
