"""`citybake serve`: the repository's files as `python -m http.server` serves them, and an
API under `/api/` through which a page reads the settings, the area files and the presets,
checks a run, starts it, follows it and stops it.

The server listens on a loopback address only. Every request whose `Host` is not a loopback
name with the server's port is refused, which keeps a page of another site from reaching it
through a name that resolves to the loopback address; every request that changes anything
needs the server's own `Origin` and JSON as its content type, which a page of another site
cannot send without asking the browser first, and the server never answers that question
(it sends no CORS header). Outside `/api/` the parent class answers, so files, listings
and status codes are those of the standard server.
"""

from __future__ import annotations

import functools
import ipaddress
import json
import socket
import sys
import time
import traceback
from collections.abc import Mapping, Sequence
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

from citybake import CitybakeError
from citybake_cli import __version__
from citybake_cli.areas import Area, area_from_mapping, load_area
from citybake_cli.errors import CliError
from citybake_cli.options import BASEMAP_STEP, STEPS, description
from citybake_cli.presets import (
    Preset,
    check_name,
    list_presets,
    load_preset,
    remove_preset,
    save_preset,
)
from citybake_cli.runs import RUN_NAME, Runner, area_geometry, posix, request_from_json
from citybake_cli.setting_paths import SettingsError, ShippedFiles, all_rules, values
from citybake_cli.tomlwrite import write_toml
from citymap import CitymapError

LOOPBACK_NAMES = ("localhost", "127.0.0.1", "[::1]")
AREA_KEYS = ("name", "box", "anchor", "size_m", "polygon")
MAX_BODY = 2_000_000
# seconds a closing connection reads and drops what the client still sends
LINGER_S = 2.0


class ApiError(Exception):
    def __init__(self, status: int, message: str, paths: Sequence[str] = ()) -> None:
        super().__init__(message)
        self.status = status
        self.paths = tuple(paths)


def is_loopback(address: str) -> bool:
    if address == "localhost":
        return True
    try:
        return ipaddress.ip_address(address.strip("[]")).is_loopback
    except ValueError:
        return False


def allowed_hosts(port: int) -> set[str]:
    hosts = {f"{name}:{port}" for name in LOOPBACK_NAMES}
    if port == 80:
        hosts |= set(LOOPBACK_NAMES)
    return hosts


def refusal(method: str, headers: Mapping[str, str], port: int) -> str | None:
    """Why a request is refused, or None: the checks every request passes."""
    host = headers.get("Host", "")
    if host.lower() not in allowed_hosts(port):
        return f"the host {host!r} is not this server's loopback address"
    if method in ("GET", "HEAD"):
        return None
    origin = headers.get("Origin", "")
    if origin not in {f"http://{h}" for h in allowed_hosts(port)}:
        return f"a change must come from this server's own page, not from {origin or 'no origin'}"
    content = headers.get("Content-Type", "").split(";")[0].strip().lower()
    if content != "application/json":
        return "a change must be sent as JSON (Content-Type: application/json)"
    return None


# ---------------------------------------------------------------------------- the API


class Api:
    """What the API answers, without HTTP: the area folders (relative to `root`), the data
    folder, the shipped settings files and the runner."""

    def __init__(
        self,
        root: Path,
        data_dir: Path,
        area_folders: Sequence[Path],
        shipped: ShippedFiles,
        runner: Runner,
    ) -> None:
        self.root = root
        self.data_dir = data_dir
        self.area_folders = [Path(p) for p in area_folders]
        self.shipped = shipped
        self.runner = runner

    # ----------------------------------------------------------------- info, settings

    def writable(self, folder: Path) -> bool:
        return self.runner.under_data(folder)

    def folders(self) -> list[dict[str, Any]]:
        return [
            {"index": i, "path": posix(p), "writable": self.writable(p)}
            for i, p in enumerate(self.area_folders)
        ]

    def info(self) -> dict[str, Any]:
        return {
            "tool": "citybake",
            "version": __version__,
            "server": "citybake serve",
            "data_dir": posix(self.data_dir),
            "baked_dir": posix(self.data_dir / "baked"),
            "area_folders": self.folders(),
            "settings_files": {
                "bake": posix(self.shipped.bake.relative_to(self.root)),
                "fetch": posix(self.shipped.fetch.relative_to(self.root)),
                "terrain": posix(self.shipped.terrain.relative_to(self.root)),
                "basemap": posix(self.runner.basemap_path().relative_to(self.root)),
            },
            "steps": list(STEPS),
            "basemap_step": BASEMAP_STEP,
        }

    def basemap(self) -> dict[str, Any]:
        """Where the newest complete base map lies and which file holds each kind at each
        scale (coarse first), or None; and the shipped base map settings, or why they are
        refused."""
        from citybake_cli.basemap import basemap_answer

        out: dict[str, Any] = {"basemap": basemap_answer(self.root / self.data_dir, self.root)}
        try:
            out["settings"] = self.runner.basemap_settings().as_dict()
        except CliError as error:
            out["settings"] = None
            out["settings_error"] = str(error)
        return out

    def settings(self) -> dict[str, Any]:
        return {
            "files": values(self.shipped.read()),
            "rules": [r.as_dict() for r in all_rules()],
            "options": description(),
        }

    # ------------------------------------------------------------------------- areas

    def folder_at(self, index: str) -> Path:
        if not index.isdigit() or int(index) >= len(self.area_folders):
            raise ApiError(404, f"no area folder {index}")
        return self.area_folders[int(index)]

    def area_entry(self, index: int, folder: Path, key: str) -> dict[str, Any]:
        import tomllib

        path = self.root / folder / f"{key}.toml"
        entry: dict[str, Any] = {
            "folder": posix(folder),
            "index": index,
            "key": key,
            "writable": self.writable(folder),
        }
        try:
            entry["file"] = tomllib.loads(path.read_text(encoding="utf-8"))
            area = load_area(self.root / folder, key)
            entry["name"] = area.name
            entry["box"] = area.box.as_list()
            entry["anchor"] = list(area.anchor)
            entry["size_m"] = list(area.size_m)
        except (CliError, OSError, ValueError) as error:
            entry["error"] = str(error)
        return entry

    def areas(self) -> dict[str, Any]:
        out: list[dict[str, Any]] = []
        for index, folder in enumerate(self.area_folders):
            where = self.root / folder
            if not where.is_dir():
                continue
            for path in sorted(where.glob("*.toml")):
                out.append(self.area_entry(index, folder, path.stem))
        return {"folders": self.folders(), "areas": out}

    def area(self, index: str, key: str) -> dict[str, Any]:
        folder = self.folder_at(index)
        check_name(key, "area")
        if not (self.root / folder / f"{key}.toml").is_file():
            raise ApiError(404, f"no area {key} in {posix(folder)}")
        return self.area_entry(int(index), folder, key)

    def put_area(self, index: str, key: str, body: Any) -> dict[str, Any]:
        folder = self.folder_at(index)
        if not self.writable(folder):
            raise ApiError(403, f"the area folder {posix(folder)} is read only")
        check_name(key, "area")
        if not isinstance(body, Mapping):
            raise ApiError(400, "an area must be an object")
        unknown = sorted(set(body) - set(AREA_KEYS))  # pyright: ignore[reportUnknownArgumentType]
        if unknown:
            raise ApiError(400, f"an area has no field {', '.join(unknown)}")
        data = {k: body[k] for k in AREA_KEYS if k in body}
        wanted = area_from_mapping(key, data, "the area given")
        path = self.root / folder / f"{key}.toml"
        write_toml(path, data)
        written = load_area(self.root / folder, key)
        if not _same_area(written, wanted):  # pragma: no cover - a bug of the writer
            raise ApiError(500, f"area {key}: the file written reads back to another area")
        return self.area_entry(int(index), folder, key)

    def delete_area(self, index: str, key: str) -> dict[str, Any]:
        folder = self.folder_at(index)
        if not self.writable(folder):
            raise ApiError(403, f"the area folder {posix(folder)} is read only")
        check_name(key, "area")
        path = self.root / folder / f"{key}.toml"
        if not path.is_file():
            raise ApiError(404, f"no area {key} in {posix(folder)}")
        path.unlink()
        return {"removed": f"{posix(folder)}/{key}.toml"}

    # ----------------------------------------------------------------------- presets

    def presets(self) -> dict[str, Any]:
        out: list[dict[str, Any]] = []
        for name in list_presets(self.root / self.data_dir):
            try:
                out.append(load_preset(self.root / self.data_dir, name).as_dict())
            except CliError as error:
                out.append({"name": name, "error": str(error)})
        return {"presets": out}

    def preset(self, name: str) -> dict[str, Any]:
        check_name(name)
        if name not in list_presets(self.root / self.data_dir):
            raise ApiError(404, f"no preset {name}")
        return load_preset(self.root / self.data_dir, name).as_dict()

    def put_preset(self, name: str, body: Any) -> dict[str, Any]:
        check_name(name)
        if not isinstance(body, Mapping):
            raise ApiError(400, "a preset must be an object")
        unknown = sorted(set(body) - {"changes", "unset", "options", "name"})  # pyright: ignore[reportUnknownArgumentType]
        if unknown:
            raise ApiError(400, f"a preset has no field {', '.join(unknown)}")
        changes = body.get("changes", {})
        unset = body.get("unset", [])
        options = body.get("options", {})
        if not isinstance(changes, Mapping) or not isinstance(unset, list):
            raise ApiError(400, "changes must be an object and unset a list")
        if not isinstance(options, Mapping):
            raise ApiError(400, "options must be an object")
        preset = Preset(
            name,
            dict(changes),  # pyright: ignore[reportUnknownArgumentType]
            tuple(str(p) for p in unset),  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
            {k: dict(v) for k, v in options.items()},  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
        )
        save_preset(self.root / self.data_dir, preset, self.shipped.read())
        return self.preset(name)

    def delete_preset(self, name: str) -> dict[str, Any]:
        check_name(name)
        if name not in list_presets(self.root / self.data_dir):
            raise ApiError(404, f"no preset {name}")
        remove_preset(self.root / self.data_dir, name)
        return {"removed": name}

    # ------------------------------------------------------------------- the check

    def check(self, body: Any) -> dict[str, Any]:
        request = request_from_json(body, inline_areas=True)
        prepared = self.runner.prepare(request, for_check=True)
        checked = prepared.checked
        steps = request.steps or list(STEPS)
        out: list[dict[str, Any]] = []
        for ref, area in prepared.areas:
            out.append(
                self._check_area(
                    ref.folder, ref.inline is not None, area, prepared.baked_dir, checked, steps
                )
            )
        return {"areas": out, "baked_dir": posix(prepared.baked_dir), "steps": steps}

    def _check_area(
        self,
        folder: str,
        inline: bool,
        area: Area,
        baked: Path,
        checked: Any,
        steps: Sequence[str],
    ) -> dict[str, Any]:
        from citybake_cli.fetch import covers, fetch_region, latest_fetch, read_manifest
        from citybake_cli.terrain_fetch import covers as terrain_covers
        from citybake_cli.terrain_fetch import fetched_region, latest_terrain
        from citybake_cli.warning import estimate, warning_line

        tiles = checked.bake.tiles
        unit = checked.bake.unit_m
        figures = estimate(area, tiles, unit)
        entry: dict[str, Any] = {
            "folder": folder,
            "key": area.key,
            "inline": inline,
            "name": area.name,
            "km2": figures.km2,
            "tiles": figures.tiles,
            "chunks": figures.chunks,
            "warning": warning_line(figures),
            **area_geometry(area, checked),
        }
        data = self.root / self.data_dir
        try:
            folder_path = latest_fetch(data, area.key)
            manifest = read_manifest(folder_path)
            entry["fetch"] = {
                "release": manifest.get("release"),
                "folder": posix(folder_path.relative_to(self.root)),
                "covers": covers(manifest, fetch_region(area, tiles, unit)),
            }
        except CliError:
            entry["fetch"] = None
        try:
            terrain_folder = latest_terrain(data, area.key)
            manifest = read_manifest(terrain_folder)
            region = fetched_region(area, tiles, unit, checked.terrain)
            sources = _fetched_sources(manifest)
            entry["terrain_fetch"] = {
                "date": terrain_folder.name,
                "folder": posix(terrain_folder.relative_to(self.root)),
                "covers": terrain_covers(manifest, region),
                "sources": sources,
                "uncredited_sources": _uncredited(sources),
                **_terrain_spacing(manifest, checked.terrain, float(tiles.size_m)),
            }
        except CliError as error:
            entry["terrain_fetch"] = (
                None if "no terrain fetched" in str(error) else {"error": str(error)}
            )
        entry["replaces"] = self._replaced(area, baked, checked, steps)
        return entry

    def _replaced(self, area: Area, baked: Path, checked: Any, steps: Sequence[str]) -> list[str]:
        from citybake_cli.areas import area_tiles

        folder = self.root / baked
        key = area.key
        out: list[str] = []

        def add(path: Path, is_folder: bool = False) -> None:
            text = posix(path.relative_to(self.root)) + ("/" if is_folder else "")
            if text not in out:
                out.append(text)

        grid = checked.bake.tiles.mode == "grid"
        join = checked.bake.output.join
        strips: list[Path] = []
        if grid:
            for g, _ in area_tiles(area, checked.bake.tiles, checked.bake.unit_m):
                strips.append(folder / "grid" / str(int(g.strip)))  # pyright: ignore[reportArgumentType]
        if "bake" in steps:
            if grid:
                for strip in strips:
                    if strip.is_dir():
                        add(strip, True)
            elif (folder / key).is_dir():
                add(folder / key, True)
            if join and (folder / f"{key}.city.parquet").is_file():
                add(folder / f"{key}.city.parquet")
        if "bake-terrain" in steps:
            if grid:
                for strip in strips:
                    if strip.is_dir() and any(strip.glob("*.terrain.parquet")):
                        add(strip, True)
            elif any((folder / key / "tiles").glob("*.terrain.parquet")):
                add(folder / key, True)
            if join and (folder / f"{key}.terrain.parquet").is_file():
                add(folder / f"{key}.terrain.parquet")
        if "join" in steps:
            for name in (f"{key}.city.parquet", f"{key}.terrain.parquet"):
                if (folder / name).is_file():
                    add(folder / name)
        return out

    # ------------------------------------------------------------------------ runs

    def start(self, body: Any) -> dict[str, Any]:
        name = self.runner.submit(request_from_json(body))
        return {"run": name, **self.runner.run_data(name)}

    def runs(self) -> dict[str, Any]:
        return {"runs": self.runner.list_runs()}

    def run(self, name: str) -> dict[str, Any]:
        if not RUN_NAME.match(name):
            raise ApiError(404, f"no run {name}")
        try:
            return self.runner.run_data(name)
        except CliError as error:
            raise ApiError(404, str(error)) from error

    def log(self, name: str, offset: str) -> dict[str, Any]:
        data = self.run(name)
        start = int(offset) if offset.isdigit() else 0
        chunk, next_offset, size = self.runner.log_from(name, start)
        return {
            "text": chunk.decode("utf-8", errors="replace"),
            "from": start,
            "next": next_offset,
            "size": size,
            "state": data["state"],
        }

    def stop(self, name: str) -> dict[str, Any]:
        self.run(name)
        try:
            return {"state": self.runner.stop(name)}
        except CliError as error:
            raise ApiError(409, str(error)) from error


def _terrain_spacing(manifest: Mapping[str, Any], terrain: Any, edge_m: float) -> dict[str, Any]:
    """What a terrain fetch says about the run's spacing: the spacing recommended for tiles of
    `edge_m` with its source and resolution and whether `cell_m` is finer (None for a fetch
    that recorded none); for a Mapterhorn fetch the zoom the run's settings would fetch at,
    whether it is set by hand and the rule's zoom, and the zooms when the fetch asked for a
    coarser one than the settings give, so that the fetch step needs `force`."""
    from citybake_cli.terrain_fetch import asked_coarser, spacing_for, zoom_now

    found = spacing_for(manifest, edge_m)
    out: dict[str, Any] = {
        "recommendation": None
        if found is None
        else {
            "spacing_m": found["spacing_m"],
            "source": found["source"],
            "resolution_m": found["data_resolution_m"],
            "tile_edge_m": edge_m,
            "finer": terrain.cell_m < found["spacing_m"],
        }
    }
    now = zoom_now(manifest, terrain)
    if now is not None:
        out["zoom"] = now.as_dict()
        coarser = asked_coarser(manifest, terrain)
        out["needs_force"] = None if coarser is None else {"asked": coarser[0], "now": coarser[1]}
    return out


def _fetched_sources(manifest: Mapping[str, Any]) -> list[str]:
    """The elevation sources a terrain fetch names: the sources Mapterhorn's coverage
    index lists over the region, or the sources of GSI's levels."""
    coverage = manifest.get("coverage")
    if isinstance(coverage, Mapping) and isinstance(coverage.get("sources"), Mapping):
        return sorted(str(k) for k in coverage["sources"])  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    provider = (
        manifest.get("settings", {}).get("providers")
        if isinstance(manifest.get("settings"), Mapping)
        else None
    )
    found: list[str] = []
    if isinstance(provider, list):
        for p in provider:  # pyright: ignore[reportUnknownVariableType]
            if isinstance(p, Mapping) and p.get("name") == manifest.get("provider", {}).get("name"):  # pyright: ignore[reportUnknownMemberType]
                found += [str(level.get("source")) for level in p.get("levels", [])]  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    return sorted(set(found))


def _uncredited(sources: Sequence[str]) -> list[str]:
    """The sources the table of elevation credits lacks: a terrain bake credits them from the
    provider's listing of its sources."""
    from citybake_cli.terrain_bake import load_source_table, table_entry

    table, _ = load_source_table()
    return [key for key in sources if table_entry(table, key)[1].get("listed")]


def _same_area(a: Area, b: Area) -> bool:
    if (a.key, a.name, a.box, a.anchor, a.size_m, a.has_anchor, a.tiles) != (
        b.key,
        b.name,
        b.box,
        b.anchor,
        b.size_m,
        b.has_anchor,
        b.tiles,
    ):
        return False
    if a.polygon is None or b.polygon is None:
        return a.polygon is None and b.polygon is None
    return bool(a.polygon.equals_exact(b.polygon, 0.0))


# ---------------------------------------------------------------------------- HTTP


class Handler(SimpleHTTPRequestHandler):
    """The standard server's handler with the request checks and the API."""

    server: BakeServer  # pyright: ignore[reportIncompatibleVariableOverride]

    def _refused(self) -> bool:
        reason = refusal(self.command, dict(self.headers.items()), self.server.server_port)
        if reason is None:
            return False
        self._send_json(403, {"error": reason})
        return True

    def _send_json(self, status: int, data: Any) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _body(self) -> Any:
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ApiError(413, f"the request is larger than {MAX_BODY} bytes")
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as error:
            raise ApiError(400, f"the request is not JSON: {error}") from error

    def _api(self) -> None:
        parts = urlsplit(self.path)
        segments = [unquote(s) for s in parts.path.split("/")[2:] if s]
        query = parse_qs(parts.query)
        api = self.server.api
        method = self.command if self.command != "HEAD" else "GET"
        try:
            result = self._route(api, method, segments, query)
        except ApiError as error:
            self._send_json(error.status, {"error": str(error), "paths": list(error.paths)})
            return
        except SettingsError as error:
            self._send_json(400, {"error": str(error), "paths": list(error.paths)})
            return
        except (CliError, CitybakeError, CitymapError) as error:
            self._send_json(400, {"error": str(error), "paths": []})
            return
        except Exception as error:  # a bug: shown, and the server goes on
            traceback.print_exc(file=sys.stderr)
            self._send_json(500, {"error": f"{type(error).__name__}: {error}", "paths": []})
            return
        self._send_json(200, result)

    def _route(self, api: Api, method: str, s: list[str], query: dict[str, list[str]]) -> Any:
        n = len(s)
        if method == "GET" and s == ["info"]:
            return api.info()
        if method == "GET" and s == ["settings"]:
            return api.settings()
        if method == "GET" and s == ["basemap"]:
            return api.basemap()
        if s[:1] == ["areas"]:
            if method == "GET" and n == 1:
                return api.areas()
            if n == 3:
                if method == "GET":
                    return api.area(s[1], s[2])
                if method == "PUT":
                    return api.put_area(s[1], s[2], self._body())
                if method == "DELETE":
                    return api.delete_area(s[1], s[2])
        if s[:1] == ["presets"]:
            if method == "GET" and n == 1:
                return api.presets()
            if n == 2:
                if method == "GET":
                    return api.preset(s[1])
                if method == "PUT":
                    return api.put_preset(s[1], self._body())
                if method == "DELETE":
                    return api.delete_preset(s[1])
        if method == "POST" and s == ["check"]:
            return api.check(self._body())
        if s[:1] == ["runs"]:
            if n == 1 and method == "GET":
                return api.runs()
            if n == 1 and method == "POST":
                return api.start(self._body())
            if n == 2 and method == "GET":
                return api.run(s[1])
            if n == 3 and s[2] == "log" and method == "GET":
                return api.log(s[1], query.get("from", ["0"])[0])
            if n == 3 and s[2] == "stop" and method == "POST":
                return api.stop(s[1])
        raise ApiError(404, f"no API {method} /api/{'/'.join(s)}")

    def _is_api(self) -> bool:
        return urlsplit(self.path).path.startswith("/api/") or urlsplit(self.path).path == "/api"

    def do_GET(self) -> None:
        if self._refused():
            return
        if self._is_api():
            self._api()
            return
        super().do_GET()

    def do_HEAD(self) -> None:
        if self._refused():
            return
        if self._is_api():
            self._api()
            return
        super().do_HEAD()

    def _changing(self) -> None:
        if self._refused():
            return
        if self._is_api():
            self._api()
            return
        self.send_error(HTTPStatus.NOT_IMPLEMENTED, f"Unsupported method ({self.command!r})")

    def do_POST(self) -> None:
        self._changing()

    def do_PUT(self) -> None:
        self._changing()

    def do_DELETE(self) -> None:
        self._changing()

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002 - the parent's name
        if self.command == "GET" and self._is_api():
            return  # the page polls; its requests would fill the console
        super().log_message(format, *args)


class BakeServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address: tuple[str, int], api: Api, root: Path) -> None:
        self.api = api
        handler = functools.partial(Handler, directory=str(root))
        super().__init__(address, handler)

    def shutdown_request(self, request: Any) -> None:
        """Close a connection without losing the answer. Closing a socket that still holds
        unread bytes of the request (the body of a refused request, of an unknown route, or
        one larger than allowed) resets the connection, and the client may get the reset
        before the answer. So the sending side is shut first, and what the client still
        sends is read and dropped until it closes the connection, for at most `LINGER_S`."""
        try:
            request.shutdown(socket.SHUT_WR)
            request.settimeout(LINGER_S)
            deadline = time.monotonic() + LINGER_S
            while time.monotonic() < deadline and request.recv(65536):
                pass
        except OSError:
            pass
        self.close_request(request)


def serve(
    port: int = 8000,
    bind: str = "127.0.0.1",
    area_folders: Sequence[Path] | None = None,
    data_dir: Path = Path("data"),
    root: Path | None = None,
) -> int:
    """Run the server at `root` (the current folder) until Ctrl+C; return the exit code."""
    if not is_loopback(bind):
        print(
            f"citybake: error: the server listens on a loopback address only, not {bind}",
            file=sys.stderr,
        )
        return 2
    root = (root or Path.cwd()).resolve()
    if data_dir.is_absolute():
        try:
            data_dir = data_dir.resolve().relative_to(root)
        except ValueError:
            print(
                f"citybake: error: the data folder {data_dir} must lie in {root}", file=sys.stderr
            )
            return 2
    folders = list(area_folders) if area_folders else [Path("areas"), data_dir / "areas-extra"]
    shipped = ShippedFiles.at(root)
    runner = Runner(root, data_dir, folders, shipped)
    api = Api(root, data_dir, folders, shipped, runner)
    server = BakeServer((bind, port), api, root)
    host = f"[{bind}]" if ":" in bind else bind
    print(f"citybake serve: http://{host}:{server.server_port}/viewer/index.html", flush=True)
    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        print("citybake serve: stopping", flush=True)
    finally:
        runner.close()
        server.server_close()
    return 0
