"""Synthetic elevation tiles and a local tile server for the terrain tests.

Tiles are built in memory from a height function: GSI's PNG encoding and Terrarium in
lossless WebP. The server listens on 127.0.0.1 only, answers what the test gives it, and
records every request with its headers. A small PMTiles writer builds coverage indexes.
"""

from __future__ import annotations

import gzip
import io
import json
import math
import struct
import threading
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, cast

import numpy as np
from PIL import Image

from citybake_cli.pmtiles import tile_id


def write_city_tiles(baked: Any, area: Any, tiles: Any, unit_m: float = 0.1) -> None:
    """City tiles without any feature for every tile of an area (by `tiles`, the `[tiles]`
    settings), where the city bake would put them: the terrain fetch and bake read the anchors
    of the city files, and these hold none. A tile that already exists is kept. In grid mode the
    grid's `set.json` gets the common fields and a city part naming the release, as a city
    bake leaves it; a point set gets none (its `set.json` is the terrain bake's to write)."""
    from pathlib import Path

    from citybake.tiles import tile_header
    from citybake_cli.areas import area_tiles
    from citybake_cli.tile_set import (
        CITY,
        CITY_PART,
        common_fields,
        grid_folder,
        read_set,
        relative_tile,
        set_folder,
        set_part,
        strip_folder,
    )
    from citymap import city_bytes

    for grid, cells in area_tiles(area, tiles, unit_m):
        if grid.mode == "grid":
            root = grid_folder(Path(baked))
            held = (read_set(root) or {}).get(CITY_PART) or {}
            releases = sorted({*held.get("releases", []), "2099-01-01.0"})
            set_part(
                root,
                common_fields(grid, float(grid.size_m), unit_m),
                CITY_PART,
                {"datasets": list(held.get("datasets", [])), "releases": releases},
            )
        folder = (
            set_folder(Path(baked), area.key)
            if grid.mode == "point"
            else strip_folder(Path(baked), int(grid.strip or 0))
        )
        for i, j in cells:
            path = folder / relative_tile(grid.mode, i, j, CITY)
            if path.exists():
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            header = tile_header(
                grid,
                i,
                j,
                release="2099-01-01.0",
                license="ODbL-1.0",
                attribution="test",
                tool={"name": "citybake", "version": "test"},
                settings={},
            )
            path.write_bytes(city_bytes(header, []))


def _deck(grid: Any, i: int, j: int, block: int) -> Any:
    """The segment layer of one deck piece in tile (i, j): from the ground at the tile's
    centre to a cut at 8 m on its east border."""
    from citymap import LayerArrays, ListValues

    x0, y0 = grid.corner(i, j)
    half = grid.edge // 2

    def lists(values: list[int]) -> ListValues:
        return ListValues(np.array([0, len(values)]), np.array(values, dtype=np.int64))

    return LayerArrays(
        code=2,
        block=np.full(1, block, dtype=np.int64),
        kind=np.ones(1, dtype=np.int64),
        part_offsets=np.array([0, 1]),
        vertex_offsets=np.array([0, 2]),
        x=np.array([x0 + half, x0 + grid.edge], dtype=np.int64),
        y=np.array([y0 + half, y0 + half], dtype=np.int64),
        roles=np.zeros(1, dtype=np.uint8),
        columns={
            "class": np.array([3], dtype=np.uint8),
            "subclass": np.zeros(1, dtype=np.uint8),
            "oneway": np.zeros(1, dtype=bool),
            "line_key": np.array([77], dtype=np.uint64),
            "piece_start_dm": np.array([0], dtype=np.uint32),
            "cut_start": np.zeros(1, dtype=np.uint8),
            "cut_end": np.ones(1, dtype=np.uint8),
        },
        lists={"spans": lists([1, 0, 0, 1]), "zs": lists([0, 80])},
        nulls={"line_key": np.zeros(1, dtype=bool), "piece_start_dm": np.zeros(1, dtype=bool)},
    )


def _test_header(grid: Any, i: int, j: int) -> dict[str, Any]:
    from citybake.tiles import tile_header

    return tile_header(
        grid,
        i,
        j,
        release="2099-01-01.0",
        license="ODbL-1.0",
        attribution="test",
        tool={"name": "citybake", "version": "test"},
        settings={},
    )


def deck_tile_bytes(grid: Any, i: int, j: int, beyond: tuple[int, int, int]) -> bytes:
    """A city tile holding one deck piece, from the ground at the tile's centre to a cut at 8 m
    on its east border, and the anchor beyond that cut in `cut_anchors`: `beyond` gives the
    distance in centimetres and the anchor's x and y less the cut point's, in units."""
    from citymap import city_bytes

    header = _test_header(grid, i, j)
    header["cut_anchors"] = list(beyond)
    return city_bytes(header, [_deck(grid, i, j, 0)])


def joined_deck_bytes(
    grid: Any, tiles: list[tuple[int, int]], i: int, j: int, beyond: tuple[int, int, int]
) -> bytes:
    """A joined city file of a point set of `tiles` (blocks of one tile edge), holding the
    deck piece of tile (i, j) (`deck_tile_bytes`) as the join leaves it at the set's border,
    with its anchor in `cut_anchors`."""
    from citymap import city_bytes

    i0, j0 = min(t[0] for t in tiles), min(t[1] for t in tiles)
    i1, j1 = max(t[0] for t in tiles), max(t[1] for t in tiles)
    size = float(grid.size_m)
    header = _test_header(grid, i0, j0)
    del header["tile"]
    header.update(
        tile_grid={"mode": "point", "size_m": size},
        extent_m=[i0 * size, j0 * size, (i1 + 1) * size, (j1 + 1) * size],
        block_min=[i0, j0],
        blocks_x=i1 - i0 + 1,
        cut_anchors=list(beyond),
    )
    block = (j - j0) * (i1 - i0 + 1) + (i - i0)
    return city_bytes(header, [_deck(grid, i, j, block)])


Heights = Callable[[np.ndarray, np.ndarray], np.ndarray]  # (lon, lat) -> metres or NaN


def tile_lonlat(z: int, x: int, y: int, px: int) -> tuple[np.ndarray, np.ndarray]:
    """Longitude and latitude of every pixel centre of a tile, rows from the north."""
    scale = px << z
    i = np.arange(px) + x * px + 0.5
    j = np.arange(px) + y * px + 0.5
    lon = i / scale * 360.0 - 180.0
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * j / scale))))
    return np.meshgrid(lon, lat)


def gsi_png(heights: np.ndarray) -> bytes:
    """GSI's PNG encoding: x = 2^16 R + 2^8 G + B at 0.01 m, (128, 0, 0) for no data."""
    x = np.where(np.isnan(heights), 0, np.round(np.nan_to_num(heights) / 0.01)).astype(np.int64)
    x = np.where(x < 0, x + (1 << 24), x)
    x = np.where(np.isnan(heights), 1 << 23, x)
    rgb = np.stack([(x >> 16) & 255, (x >> 8) & 255, x & 255], axis=-1).astype(np.uint8)
    out = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(out, format="PNG")
    return out.getvalue()


def terrarium_webp(heights: np.ndarray) -> bytes:
    """Terrarium in lossless WebP: h + 32768 = 256 R + G + B / 256."""
    v = np.round((heights + 32768.0) * 256.0).astype(np.int64)
    rgb = np.stack([(v >> 16) & 255, (v >> 8) & 255, v & 255], axis=-1).astype(np.uint8)
    out = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(out, format="WEBP", lossless=True)
    return out.getvalue()


def pmtiles(tiles: dict[tuple[int, int, int], bytes]) -> bytes:
    """A PMTiles v3 archive: a gzip root directory, plain tiles, no metadata."""

    def varint(value: int) -> bytes:
        out = bytearray()
        while True:
            byte = value & 0x7F
            value >>= 7
            if value:
                out.append(byte | 0x80)
            else:
                out.append(byte)
                return bytes(out)

    entries = sorted((tile_id(z, x, y), data) for (z, x, y), data in tiles.items())
    data = b"".join(d for _, d in entries)
    offsets = []
    position = 0
    for _, d in entries:
        offsets.append(position)
        position += len(d)
    directory = varint(len(entries))
    last = 0
    for tid, _ in entries:
        directory += varint(tid - last)
        last = tid
    directory += b"".join(varint(1) for _ in entries)
    directory += b"".join(varint(len(d)) for _, d in entries)
    directory += b"".join(varint(o + 1) for o in offsets)
    root = gzip.compress(directory, mtime=0)
    header_size = 127
    root_offset = header_size
    tile_offset = root_offset + len(root)
    header = struct.pack(
        "<7sB11QBBBBBBiiiiBii",
        b"PMTiles",
        3,
        root_offset,
        len(root),
        tile_offset,
        0,
        tile_offset,
        0,
        tile_offset,
        len(data),
        len(entries),
        len(entries),
        len(entries),
        1,
        2,
        1,
        0,
        12,
        12,
        0,
        0,
        0,
        0,
        12,
        0,
        0,
    )
    return header + root + data


class TileServer:
    """A local HTTP server: `routes` maps a path to bytes, or to a function of the request
    count of that path returning (status, bytes)."""

    def __init__(self) -> None:
        self.routes: dict[str, Any] = {}
        self.requests: list[tuple[str, dict[str, str]]] = []
        self.counts: dict[str, int] = {}
        server = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802
                server.requests.append((self.path, dict(self.headers)))
                count = server.counts.get(self.path, 0) + 1
                server.counts[self.path] = count
                route = server.routes.get(self.path)
                if callable(route):
                    status, body = cast(tuple[int, bytes], route(count))
                elif route is None:
                    status, body = 404, b"not found"
                else:
                    status, body = 200, route
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                if status == 200:
                    self.send_header("ETag", f'"{len(body)}"')
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                pass

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base = f"http://127.0.0.1:{self.http.server_address[1]}"
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()

    def close(self) -> None:
        self.http.shutdown()
        self.http.server_close()


def tiles_over(
    box: tuple[float, float, float, float], zoom: int, margin_deg: float = 0.002
) -> list[tuple[int, int]]:
    def xy(lon: float, lat: float) -> tuple[int, int]:
        n = 1 << zoom
        return (
            math.floor((lon + 180) / 360 * n),
            math.floor((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n),
        )

    west, south, east, north = box
    x0, y0 = xy(west - margin_deg, north + margin_deg)
    x1, y1 = xy(east + margin_deg, south - margin_deg)
    return [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]


def coverage_json(sources: dict[str, float]) -> bytes:
    return json.dumps(
        {
            key: {
                "name": f"Example {key}",
                "website": "https://example.org",
                "license": "Example licence",
                "producer": "Example producer",
                "producer_short": "Example",
                "resolution": resolution,
                "access_year": 2099,
            }
            for key, resolution in sources.items()
        }
    ).encode()
