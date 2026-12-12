"""The size warning, and the chunks it counts.

Before a fetch's first request and before a bake reads its first raw row, the command prints
one line per area to standard error, starting `citybake: warning:`, and goes on; no area is
refused for its size. The line gives the area's km², its tiles and chunks, an estimate of
the memory one chunk needs and of the bake's time, and the scale distortion at the tile
corner farthest east or west of the central meridian.

Chunks: on each axis the range of an area's tiles (per strip in grid mode) is split into the
fewest runs of at most `chunk` tiles, longer runs first and differing by at most one tile; a
chunk is a run of columns by a run of rows and holds the area's tiles in it. Chunks are
baked one after the other, strip by strip from west to east, in each the rows of chunks from
south to north and each row from west to east.

The estimates are per km², from the bake of the densest test area, Osaka (100 km²), measured
on 2026-11-24 and 2026-11-25 on an Intel Core Ultra 9 275HX with 31.4 GB of memory, Overture
release 2026-11-18.0: the whole bake took 26.9 s with peaks of 0.68 GB in Python's
tracemalloc and 0.13 GB in Arrow's allocator; its segment layer alone took 12.3 s and
0.18 GB. Segments are counted per km² of the chunk's tiles widened by the margin, the network
a chunk reads; every other layer per km² of the chunk's tiles. They are upper bounds where an
area is less dense than central Osaka.
"""

from __future__ import annotations

import sys
from collections.abc import Sequence
from dataclasses import dataclass
from typing import TextIO

from citybake.settings import TileSettings
from citybake.tiles.grid import TileGrid
from citybake_cli.areas import Area, area_tiles

MB = 1e6
GB = 1e9

SEGMENT_BYTES_PER_KM2 = 1.79 * MB  # per km² of a chunk's tiles widened by the margin
SEGMENT_SECONDS_PER_KM2 = 0.123
OTHER_BYTES_PER_KM2 = 6.29 * MB  # every layer but segments, per km² of a chunk's tiles
OTHER_SECONDS_PER_KM2 = 0.146
ESTIMATE_SOURCE = "Osaka's measured bake of 100 km² on 2026-11-24 and 2026-11-25"

EARTH_RADIUS_M = 6_371_000.0  # R of the distortion x² / (2R²)


def runs(first: int, last: int, size: int) -> list[tuple[int, int]]:
    """`first` to `last` (inclusive) split into the fewest runs of at most `size`, longer
    runs first, their lengths differing by at most one; each run as (first, last)."""
    count = last - first + 1
    if count <= 0 or size <= 0:
        return []
    pieces = -(-count // size)
    base, longer = divmod(count, pieces)
    found: list[tuple[int, int]] = []
    start = first
    for k in range(pieces):
        length = base + (1 if k < longer else 0)
        found.append((start, start + length - 1))
        start += length
    return found


@dataclass(frozen=True)
class Chunk:
    """One chunk: its grid, its run of columns (first and last i), its run of rows (first
    and last j), and the area's tiles in it, sorted by j, then i."""

    grid: TileGrid
    columns: tuple[int, int]
    rows: tuple[int, int]
    tiles: tuple[tuple[int, int], ...]

    def tiles_km2(self) -> float:
        """The area of the chunk's tiles in km²."""
        return len(self.tiles) * (self.grid.size_m / 1000.0) ** 2

    def region_m(self, margin_m: float) -> tuple[float, float, float, float]:
        """The rectangle of the chunk's tiles widened by the margin on every side, in metres
        of the grid's system (west, south, east, north)."""
        n = self.grid.size_m
        i0 = min(i for i, _ in self.tiles)
        i1 = max(i for i, _ in self.tiles)
        j0 = min(j for _, j in self.tiles)
        j1 = max(j for _, j in self.tiles)
        return (
            i0 * n - margin_m,
            j0 * n - margin_m,
            (i1 + 1) * n + margin_m,
            (j1 + 1) * n + margin_m,
        )

    def region_km2(self, margin_m: float) -> float:
        west, south, east, north = self.region_m(margin_m)
        return (east - west) * (north - south) / 1e6

    def estimate(self, margin_m: float) -> tuple[float, float]:
        """The estimated memory peak in bytes and time in seconds of baking this chunk."""
        tiles = self.tiles_km2()
        network = self.region_km2(margin_m)
        memory = OTHER_BYTES_PER_KM2 * tiles + SEGMENT_BYTES_PER_KM2 * network
        seconds = OTHER_SECONDS_PER_KM2 * tiles + SEGMENT_SECONDS_PER_KM2 * network
        return memory, seconds


def chunks_of(grid: TileGrid, tiles: Sequence[tuple[int, int]], chunk: int) -> list[Chunk]:
    """The chunks of one grid's tiles, in baking order: rows of chunks from south to north,
    each row from west to east; a run of columns by a run of rows that holds none of the
    tiles is no chunk."""
    if not tiles:
        return []
    column_runs = runs(min(i for i, _ in tiles), max(i for i, _ in tiles), chunk)
    row_runs = runs(min(j for _, j in tiles), max(j for _, j in tiles), chunk)
    ordered = sorted(tiles, key=lambda t: (t[1], t[0]))
    found: list[Chunk] = []
    for j0, j1 in row_runs:
        for i0, i1 in column_runs:
            inside = tuple(t for t in ordered if i0 <= t[0] <= i1 and j0 <= t[1] <= j1)
            if inside:
                found.append(Chunk(grid, (i0, i1), (j0, j1), inside))
    return found


def area_chunks(
    found: Sequence[tuple[TileGrid, Sequence[tuple[int, int]]]], chunk: int
) -> list[Chunk]:
    """The chunks of an area's tiles (`citybake_cli.areas.area_tiles`), grid by grid in the
    order given (strips from west to east), in baking order."""
    return [c for grid, tiles in found for c in chunks_of(grid, tiles, chunk)]


def distortion_cm_per_km(x_m: float) -> float:
    """The scale distortion x² / (2R²) of the transverse Mercator at a distance x from the
    central meridian, R = 6 371 km, as centimetres per kilometre."""
    return x_m * x_m / (2.0 * EARTH_RADIUS_M * EARTH_RADIUS_M) * 1e5


def farthest_corner_m(found: Sequence[tuple[TileGrid, Sequence[tuple[int, int]]]]) -> float:
    """The largest east-west distance of a tile corner from its grid's central meridian,
    in metres."""
    farthest = 0.0
    for grid, tiles in found:
        if tiles:
            i0 = min(i for i, _ in tiles)
            i1 = max(i for i, _ in tiles)
            farthest = max(farthest, abs(i0 * grid.size_m), abs((i1 + 1) * grid.size_m))
    return farthest


@dataclass(frozen=True)
class SizeEstimate:
    """What the warning says about one area."""

    key: str
    km2: float
    tiles: int
    chunks: int
    size_m: float
    chunk: int
    margin_m: float
    unit_m: float
    chunk_bytes: float  # the largest chunk's estimated memory peak
    seconds: float  # every chunk, one after the other
    farthest_m: float
    distortion_cm_per_km: float

    @property
    def exceeds_half_unit(self) -> bool:
        """Whether the distortion exceeds half the coordinate unit per kilometre."""
        return self.distortion_cm_per_km > self.unit_m * 100.0 / 2.0


def estimate(
    area: Area, tiles: TileSettings, unit_m: float, margin_m: float | None = None
) -> SizeEstimate:
    """The size estimate of an area by the `[tiles]` settings; `margin_m` overrides the
    settings' margin."""
    margin = tiles.margin_m if margin_m is None else margin_m
    found = area_tiles(area, tiles, unit_m)
    chunks = area_chunks(found, tiles.chunk)
    figures = [c.estimate(margin) for c in chunks]
    farthest = farthest_corner_m(found)
    return SizeEstimate(
        key=area.key,
        km2=area.km2(tiles.size_m),
        tiles=sum(len(cells) for _, cells in found),
        chunks=len(chunks),
        size_m=tiles.size_m,
        chunk=tiles.chunk,
        margin_m=margin,
        unit_m=unit_m,
        chunk_bytes=max(memory for memory, _ in figures),
        seconds=sum(seconds for _, seconds in figures),
        farthest_m=farthest,
        distortion_cm_per_km=distortion_cm_per_km(farthest),
    )


def _count(n: int, noun: str) -> str:
    return f"{n:,}".replace(",", " ") + f" {noun}" + ("" if n == 1 else "s")


def _duration(seconds: float) -> str:
    if seconds < 120:
        return f"{seconds:.0f} s"
    minutes = seconds / 60
    if minutes < 120:
        return f"{minutes:.0f} minutes"
    return f"{minutes / 60:.1f} hours"


def _distortion(value: float) -> str:
    return f"{value:.1f}" if value >= 1 else f"{value:.2f}"


def warning_line(e: SizeEstimate) -> str:
    """The warning's one line for an area."""
    line = (
        f"citybake: warning: area {e.key}: {e.km2:.1f} km², {_count(e.tiles, 'tile')} of "
        f"{e.size_m:g} m in {_count(e.chunks, 'chunk')} of at most {e.chunk} x {e.chunk} tiles; "
        f"estimated memory about {e.chunk_bytes / GB:.2f} GB per chunk with a "
        f"{e.margin_m:g} m margin and time about {_duration(e.seconds)} (estimates from "
        f"{ESTIMATE_SOURCE}); distortion {_distortion(e.distortion_cm_per_km)} cm per km at "
        f"{e.farthest_m / 1000:.1f} km from the central meridian"
    )
    if e.exceeds_half_unit:
        line += (
            f", which exceeds half the coordinate unit per kilometre "
            f"({e.unit_m * 100 / 2:g} cm at {e.unit_m:g} m)"
        )
    return line


def warn(
    area: Area,
    tiles: TileSettings,
    unit_m: float,
    margin_m: float | None = None,
    stream: TextIO | None = None,
) -> SizeEstimate:
    """Print the warning for an area to standard error (or `stream`) and return what it
    says; the caller goes on."""
    figures = estimate(area, tiles, unit_m, margin_m)
    print(warning_line(figures), file=stream if stream is not None else sys.stderr, flush=True)
    return figures
