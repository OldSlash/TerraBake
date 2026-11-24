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
