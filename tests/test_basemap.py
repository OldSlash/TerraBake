"""`citybake fetch-basemap`, its settings, its checks and its run through the server
(`basemap`)."""

from __future__ import annotations

import hashlib
import json
import shutil
import tomllib
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from citybake_cli import __version__
from citybake_cli.basemap import (
    KINDS,
    SCALES,
    basemap_settings_from,
    check_geojson,
    load_basemap_settings,
)
from citybake_cli.errors import CliError
from citybake_cli.main import main
from citybake_cli.runs import DONE, Runner
from citybake_cli.setting_paths import ShippedFiles
from terrain_fixture import TileServer
from test_runs import FOLDERS, make_root, wait_for
from test_serve import serving

REPO = Path(__file__).resolve().parents[1]
SHIPPED = tomllib.loads((REPO / "basemap.toml").read_text(encoding="utf-8"))


def feature(kind: str, n: int) -> dict[str, Any]:
    x, y = 10.0 + n, 40.0 + n / 10
    if kind in ("land", "lakes"):
        geometry = {
            "type": "Polygon",
            "coordinates": [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]],
        }
    elif kind in ("rivers", "borders"):
        geometry = {"type": "LineString", "coordinates": [[x, y], [x + 0.5, y + 0.5]]}
    else:
        geometry = {"type": "Point", "coordinates": [x, y]}
    properties: dict[str, Any] = {"scalerank": n}
    if kind == "places":
        properties |= {"name": f"Place {n}", "pop_max": 1000 * (n + 1)}
    return {"type": "Feature", "properties": properties, "geometry": geometry}


def geojson(kind: str, count: int = 3) -> bytes:
    return json.dumps(
        {"type": "FeatureCollection", "features": [feature(kind, n) for n in range(count)]}
    ).encode("utf-8")


def settings_text(base: str) -> str:
    """The shipped file with its address on the test's server."""
    text = (REPO / "basemap.toml").read_text(encoding="utf-8")
    shipped = SHIPPED["source"]["url"]
    return text.replace(shipped, f"{base}/v{{version}}/{{file}}")


@pytest.fixture
def server() -> Iterator[TileServer]:
    s = TileServer()
    for scale in SCALES:
        for kind in KINDS:
            name = SHIPPED["scales"][scale][kind]
            s.routes[f"/v5.1.2/{name}"] = geojson(kind, 3 if scale == "50m" else 5)
    yield s
    s.close()


@pytest.fixture
def files(tmp_path: Path, server: TileServer) -> dict[str, Path]:
    settings = tmp_path / "basemap.toml"
    settings.write_text(settings_text(server.base), encoding="utf-8")
    fetch = tmp_path / "fetch.toml"
    fetch.write_text("[retries]\ntype_retries = 2\npauses_s = [0]\n", encoding="utf-8")
    return {"settings": settings, "fetch": fetch, "data": tmp_path / "data"}


def run_fetch(files: dict[str, Path], *extra: str) -> int:
    return main(
        [
            "fetch-basemap",
            "--settings",
            str(files["settings"]),
            "--fetch-settings",
            str(files["fetch"]),
            "--data-dir",
            str(files["data"]),
            *extra,
        ]
    )


FOLDER = "natural-earth-5.1.2"


def versions_left(data: Path) -> list[str]:
    root = data / "basemap"
    return sorted(p.name for p in root.iterdir()) if root.is_dir() else []


# ------------------------------------------------------------------------- settings


def test_shipped_settings_accepted() -> None:
    settings = load_basemap_settings(REPO / "basemap.toml")
    assert (settings.source, settings.version) == ("natural-earth", "5.1.2")
    assert len(settings.files) == 10
    assert {f.scale for f in settings.files} == {"50m", "10m"}
    assert {f.kind for f in settings.files} == set(KINDS)
    assert settings.url_of(settings.files[0]) == (
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
        "ne_50m_land.geojson"
    )


def without(path: tuple[str, ...]) -> dict[str, Any]:
    data = json.loads(json.dumps(SHIPPED))
    node = data
    for part in path[:-1]:
        node = node[part]
    del node[path[-1]]
    return data


def with_value(path: tuple[str, ...], value: Any) -> dict[str, Any]:
    data = json.loads(json.dumps(SHIPPED))
    node = data
    for part in path[:-1]:
        node = node.setdefault(part, {})
    node[path[-1]] = value
    return data


@pytest.mark.parametrize(
    ("data", "named"),
    [
        (without(("source", "version")), "source.version"),
        (without(("requests", "timeout_s")), "requests.timeout_s"),
        (without(("scales", "10m", "places")), "scales.10m.places"),
        (without(("scales", "50m")), "scales.50m"),
        (with_value(("source", "mirror"), "x"), "source.mirror"),
        (with_value(("scales", "50m", "roads"), "x.geojson"), "scales.50m.roads"),
        (with_value(("extra",), 1), "extra"),
        (with_value(("scales", "5m"), dict(SHIPPED["scales"]["50m"])), "scales.5m"),
        (with_value(("source", "url"), "ftp://example/{file}"), "source.url"),
        (with_value(("source", "url"), "https://example/x.geojson"), "source.url"),
        (with_value(("source", "name"), "Natural Earth"), "source.name"),
        (with_value(("scales", "10m", "land"), "../land.geojson"), "scales.10m.land"),
        (with_value(("requests", "timeout_s"), 0), "requests.timeout_s"),
    ],
)
def test_wrong_settings_refused(data: dict[str, Any], named: str) -> None:
    with pytest.raises(CliError, match=named.replace(".", r"\.")):
        basemap_settings_from(data)


def test_unknown_scale_stops_before_any_request(
    tmp_path: Path, server: TileServer, files: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Unknown scale."""
    text = files["settings"].read_text(encoding="utf-8").replace("[scales.10m]", "[scales.5m]")
    files["settings"].write_text(text, encoding="utf-8")
    assert run_fetch(files) == 1
    assert "scales.5m" in capsys.readouterr().err
    assert server.requests == []
    assert versions_left(files["data"]) == []


# ---------------------------------------------------------------------------- fetch


def test_first_fetch(server: TileServer, files: dict[str, Path]) -> None:
    """Scenario: First fetch."""
    assert run_fetch(files) == 0
    folder = files["data"] / "basemap" / FOLDER
    names = sorted(p.name for p in folder.iterdir())
    expected = sorted(SHIPPED["scales"][s][k] for s in SCALES for k in KINDS)
    assert names == sorted([*expected, "manifest.json"])
    assert versions_left(files["data"]) == [FOLDER]
    assert len(server.requests) == 10
    for _, headers in server.requests:
        assert headers["User-Agent"] == f"citybake/{__version__}"
        assert not {"Cookie", "Authorization", "Referer", "From"} & set(headers)


def test_manifest_of_a_fetch(server: TileServer, files: dict[str, Path]) -> None:
    """Scenario: Manifest of a fetch."""
    assert run_fetch(files) == 0
    folder = files["data"] / "basemap" / FOLDER
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert (manifest["source"], manifest["version"]) == ("natural-earth", "5.1.2")
    assert manifest["url"] == f"{server.base}/v{{version}}/{{file}}"
    assert manifest["tool"] == {"name": "citybake", "version": __version__}
    assert manifest["fetched_at"].endswith("Z")
    listed = {f["name"]: f for f in manifest["files"]}
    on_disk = {p.name for p in folder.iterdir()} - {"manifest.json"}
    assert set(listed) == on_disk
    for name, entry in listed.items():
        data = (folder / name).read_bytes()
        assert entry["bytes"] == len(data) == (folder / name).stat().st_size
        assert entry["sha256"] == hashlib.sha256(data).hexdigest()
        assert entry["url"] == f"{server.base}/v5.1.2/{name}"
        assert entry["etag"] == f'"{len(data)}"'
        assert "last_modified" in entry
        assert entry["scale"] in SCALES and entry["kind"] in KINDS


def test_second_run(
    server: TileServer, files: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Second run."""
    assert run_fetch(files) == 0
    sent = len(server.requests)
    capsys.readouterr()
    assert run_fetch(files) == 0
    assert "complete" in capsys.readouterr().out
    assert len(server.requests) == sent
    assert run_fetch(files, "--force") == 0
    assert len(server.requests) == 2 * sent


def test_changed_file_fetched_again(server: TileServer, files: dict[str, Path]) -> None:
    assert run_fetch(files) == 0
    sent = len(server.requests)
    folder = files["data"] / "basemap" / FOLDER
    (folder / "ne_10m_lakes.geojson").write_bytes(b"{}")
    assert run_fetch(files) == 0
    assert len(server.requests) == 2 * sent
    assert check_geojson((folder / "ne_10m_lakes.geojson").read_bytes(), "lakes", "x") == 5


def test_network_error_on_the_last_file(
    server: TileServer, files: dict[str, Path], capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Network error on the last file."""
    last = SHIPPED["scales"]["10m"]["places"]
    server.routes[f"/v5.1.2/{last}"] = lambda count: (503, b"busy")
    assert run_fetch(files) == 1
    err = capsys.readouterr()
    assert last in err.err and "gave up after 3 attempts" in err.err
    assert server.counts[f"/v5.1.2/{last}"] == 3
    assert versions_left(files["data"]) == []


def test_busy_once_then_fetched(server: TileServer, files: dict[str, Path]) -> None:
    last = SHIPPED["scales"]["10m"]["places"]
    body = geojson("places", 5)
    server.routes[f"/v5.1.2/{last}"] = lambda count: (503, b"busy") if count == 1 else (200, body)
    assert run_fetch(files) == 0
    folder = files["data"] / "basemap" / FOLDER
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert [r["attempt"] for r in manifest["run"]["retries"]] == [1]


@pytest.mark.parametrize(
    ("body", "message"),
    [
        (b"<!doctype html><html><body>Not here</body></html>", "is not JSON"),
        (json.dumps({"type": "Feature"}).encode(), "not a GeoJSON feature collection"),
        (geojson("rivers"), "a land file holds Polygon or MultiPolygon, not LineString"),
        (
            json.dumps(
                {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "properties": {},
                            "geometry": {
                                "type": "Polygon",
                                "coordinates": [[[139, 35], [139, 95], [140, 35], [139, 35]]],
                            },
                        }
                    ],
                }
            ).encode(),
            "not a longitude and latitude in range",
        ),
    ],
)
def test_wrong_file(
    server: TileServer,
    files: dict[str, Path],
    capsys: pytest.CaptureFixture[str],
    body: bytes,
    message: str,
) -> None:
    """Scenario: Wrong file."""
    name = SHIPPED["scales"]["10m"]["land"]
    server.routes[f"/v5.1.2/{name}"] = body
    assert run_fetch(files) == 1
    err = capsys.readouterr().err
    assert name in err and message in err
    assert versions_left(files["data"]) == []


def test_place_without_a_name() -> None:
    data = json.loads(geojson("places"))
    del data["features"][1]["properties"]["name"]
    with pytest.raises(CliError, match="feature 1: a place has no name"):
        check_geojson(json.dumps(data).encode(), "places", "places.geojson")


def test_missing_file(server: TileServer, files: dict[str, Path]) -> None:
    del server.routes[f"/v5.1.2/{SHIPPED['scales']['50m']['borders']}"]
    assert run_fetch(files) == 1
    assert versions_left(files["data"]) == []


# ------------------------------------------------------------------- through the server


def test_no_base_map_yet(tmp_path: Path, server: TileServer) -> None:
    """Scenario: No base map yet."""
    root = make_root(tmp_path / "root")
    (root / "basemap.toml").write_text(settings_text(server.base), encoding="utf-8")
    runner = Runner(root, Path("data"), FOLDERS, ShippedFiles.at(root), log=lambda _: None)
    for client in serving(root, runner):
        status, data = client.json("GET", "/api/basemap")
        assert status == 200
        assert data["basemap"] is None
        assert data["settings"]["source"]["version"] == "5.1.2"
        status, info = client.json("GET", "/api/info")
        assert info["basemap_step"] == "fetch-basemap"
        assert info["settings_files"]["basemap"] == "basemap.toml"
        status, refused = client.json(
            "POST",
            "/api/runs",
            {"steps": ["fetch-basemap"], "areas": [{"folder": "areas", "key": "one"}]},
        )
        assert status == 400 and "takes no area" in refused["error"]
        status, refused = client.json("POST", "/api/runs", {"steps": ["fetch-basemap", "fetch"]})
        assert status == 400 and "a run of its own" in refused["error"]
        status, started = client.json("POST", "/api/runs", {"steps": ["fetch-basemap"]})
        assert status == 200, started
        name = started["run"]
        record = wait_for(runner, name, (DONE, "failed"))
        assert record["state"] == DONE, record
        (step,) = record["steps"]
        assert step["exit_code"] == 0
        assert step["outputs"] == [f"data/basemap/{FOLDER}"]
        assert step["reports"] == [
            f"data/runs/{name}/reports/fetch-basemap/data/basemap/{FOLDER}/manifest.json"
        ]
        commands = (root / "data" / "runs" / name / "commands.txt").read_text(encoding="utf-8")
        assert commands == (
            f"citybake fetch-basemap --settings data/runs/{name}/basemap.toml "
            f"--fetch-settings data/runs/{name}/fetch.toml\n"
        )
        assert (root / "data" / "runs" / name / "basemap.toml").is_file()
        status, data = client.json("GET", "/api/basemap")
        answer = data["basemap"]
        assert answer["folder"] == f"data/basemap/{FOLDER}"
        assert [s["scale"] for s in answer["scales"]] == ["50m", "10m"]
        coarse = answer["scales"][0]["files"]
        assert coarse["land"] == f"data/basemap/{FOLDER}/ne_50m_land.geojson"
        status, _, body = client.request("GET", "/" + coarse["places"])
        assert status == 200 and check_geojson(body, "places", "x") == 3
        status, runs = client.json("GET", "/api/runs")
        assert runs["runs"][0]["steps"] == ["fetch-basemap"] and runs["runs"][0]["areas"] == []


def test_incomplete_folder_is_no_base_map(tmp_path: Path, server: TileServer) -> None:
    root = make_root(tmp_path / "root")
    (root / "basemap.toml").write_text(settings_text(server.base), encoding="utf-8")
    files = {
        "settings": root / "basemap.toml",
        "fetch": root / "fetch.toml",
        "data": root / "data",
    }
    assert run_fetch(files) == 0
    folder = root / "data" / "basemap" / FOLDER
    for client in serving(root):
        assert client.json("GET", "/api/basemap")[1]["basemap"] is not None
        (folder / "ne_10m_land.geojson").write_bytes(b"cut")
        assert client.json("GET", "/api/basemap")[1]["basemap"] is None
        shutil.rmtree(folder)
        assert client.json("GET", "/api/basemap")[1]["basemap"] is None
