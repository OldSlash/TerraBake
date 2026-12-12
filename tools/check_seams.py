"""Check the seams of a grid folder of tiles: every border between two tiles of the same strip
that the grid holds.

    .venv\\Scripts\\python.exe tools\\check_seams.py <grid folder> [--json <path>]

The grid folder is `grid/` of a baked folder (`data/baked/grid`): its `set.json` gives the
tile edge and the unit, its strip folders (`<strip>/<i>_<j>.city.parquet`) the tiles. Tile
(i, j) of a strip covers x from i to i + 1 tile edges and y from j to j + 1 in the strip's
coordinates. Two checks, strip by strip:

- Cut ends meet. A cut end of a line piece (layers `segments`, `water_lines`, `walls`) in one
  tile meets, in a tile across the border it lies on, a cut start of the same line (key) at
  the same point, with the same cut code, height and spans of one vertex and a distance along
  the line not smaller than the ending piece's; and every cut start is met by such an end.
- Anchors. The `cut_anchors` and `anchorless_rows` in each tile's header equal those computed
  (`citybake.tiles.seams.resolve`) from the segment pieces with a cut end off the ground of
  all the strip's tiles, joined at their cut points.

A border whose neighbour tile is not in the grid is open: a cut end on it that nothing meets is
counted apart, not as a failure, and so is an anchor difference on a line with a cut end off
the ground beside a missing tile (that line may go on in the missing tile). Strips are separate
systems and no line is joined across a strip border, so what lies at strip borders is not
checked.

Only the line layers' geometry and piece columns are read. Tiles are read row after row (by j,
then i); a meeting point is checked once every tile touching it has been read, and the pieces
of one line are resolved once no cut end of them waits for a tile not yet read, so that a
strip of tens of thousands of tiles is never held whole.

Prints the counts per strip and in all, then every failure with both tiles, the layer, the
line key and the point (in units of the strip's coordinates). Exits 1 when anything fails,
0 otherwise.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from citybake.tiles import edge_units
from citybake.tiles.seams import Piece, pieces_of, resolve
from citybake_cli.tile_set import CITY, SET, relative_tile, tile_places
from citymap import CitymapError, LayerArrays, read_city
from citymap.schema import ANCHORLESS_ROWS, CUT_ANCHORS, NO_ANCHOR

LINE_LAYERS = ("segments", "water_lines", "walls")
COLUMNS = ("line_key", "piece_start_dm", "cut_start", "cut_end", "zs", "spans")
STRIP_BORDERS = "not checked: strips are separate systems and no line is joined across them"

Tile = tuple[int, int]
Point = tuple[int, int]
EndId = tuple[tuple[int | None, int, int], int, int]


@dataclass(frozen=True)
class Cut:
    """A cut end or start of a line piece: its tile, layer, key, point, cut code, height, the
    piece's distance along its line in decimetres and its spans of one vertex there."""

    tile: Tile
    layer: str
    key: int
    point: Point
    code: int
    height: int
    distance: int
    singles: tuple[tuple[int, int], ...]


@dataclass
class Counts:
    tiles: int = 0
    borders_checked: int = 0
    borders_open: int = 0
    cut_ends_checked: int = 0
    cut_ends_open: int = 0
    cut_ends_off_ground: int = 0
    anchors_compared: int = 0
    anchors_open: int = 0
    failing_borders: int = 0
    failures: int = 0

    def add(self, other: Counts) -> None:
        for name, value in asdict(other).items():
            setattr(self, name, getattr(self, name) + value)


@dataclass
class Failure:
    strip: int
    tiles: list[str]
    layer: str
    key: int | None
    point: list[int] | None
    problem: str


@dataclass
class Result:
    grid: str
    edge: int
    unit_m: float
    strips: dict[int, Counts] = field(default_factory=dict)
    total: Counts = field(default_factory=Counts)
    failures: list[Failure] = field(default_factory=list)
    open_differences: list[Failure] = field(default_factory=list)
    strip_borders: str = STRIP_BORDERS

    def as_json(self) -> dict[str, Any]:
        return {
            "grid": self.grid,
            "edge_units": self.edge,
            "unit_m": self.unit_m,
            "strips": {str(s): asdict(c) for s, c in self.strips.items()},
            "total": asdict(self.total),
            "failures": [asdict(f) for f in self.failures],
            "open_differences": [asdict(f) for f in self.open_differences],
            "strip_borders": self.strip_borders,
        }


def touching(point: Point, edge: int) -> list[Tile]:
    """The tiles whose closed square holds a point."""
    x, y = point
    columns = [x // edge] + ([x // edge - 1] if x % edge == 0 else [])
    rows = [y // edge] + ([y // edge - 1] if y % edge == 0 else [])
    return [(i, j) for i in columns for j in rows]


def tile_name(strip: int, tile: Tile) -> str:
    return f"{strip}/{tile[0]}_{tile[1]}"


def cuts_of(tile: Tile, name: str, layer: LayerArrays) -> tuple[list[Cut], list[Cut]]:
    """The cut ends and the cut starts of a line layer's keyed pieces."""
    ends: list[Cut] = []
    starts: list[Cut] = []
    if layer.feature_count == 0 or "cut_start" not in layer.columns:
        return ends, starts
    cut_start = np.asarray(layer.columns["cut_start"], dtype=np.int64)
    cut_end = np.asarray(layer.columns["cut_end"], dtype=np.int64)
    keyless = np.asarray(
        layer.nulls.get("line_key", np.zeros(layer.feature_count, dtype=bool)), dtype=bool
    )
    keys = np.asarray(layer.columns["line_key"], dtype=np.uint64)
    distances = np.asarray(layer.columns["piece_start_dm"], dtype=np.int64)
    zs, spans = layer.lists.get("zs"), layer.lists.get("spans")
    for f in np.flatnonzero(((cut_start != 0) | (cut_end != 0)) & ~keyless).tolist():
        p = int(layer.part_offsets[f])
        a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
        heights = np.asarray(zs.of(f), dtype=np.int64) if zs is not None else np.zeros(0)
        if len(heights) == 0:
            heights = np.zeros(b - a, dtype=np.int64)
        rows = (
            np.asarray(spans.of(f), dtype=np.int64).reshape(-1, 4).tolist()
            if spans is not None
            else []
        )
        last = b - a - 1
        key, distance = int(keys[f]), int(distances[f])
        if cut_start[f]:
            singles = tuple(sorted((k, v) for k, v, s, e in rows if s == e == 0))
            point = (int(layer.x[a]), int(layer.y[a]))
            code, height = int(cut_start[f]), int(heights[0])
            starts.append(Cut(tile, name, key, point, code, height, distance, singles))
        if cut_end[f]:
            singles = tuple(sorted((k, v) for k, v, s, e in rows if s == e == last))
            point = (int(layer.x[b - 1]), int(layer.y[b - 1]))
            code, height = int(cut_end[f]), int(heights[-1])
            ends.append(Cut(tile, name, key, point, code, height, distance, singles))
    return ends, starts


class StripCheck:
    """The check of one strip, fed its tiles row after row."""

    def __init__(self, strip: int, present: set[Tile], edge: int, unit_m: float) -> None:
        self.strip = strip
        self.present = present
        self.edge = edge
        self.unit_m = unit_m
        self.counts = Counts(tiles=len(present))
        self.failures: list[Failure] = []
        self.open_differences: list[Failure] = []
        # the meeting check: cut ends and starts by (layer, key, point, code)
        self.ends: dict[tuple[str, int, Point, int], list[Cut]] = defaultdict(list)
        self.starts: dict[tuple[str, int, Point, int], list[Cut]] = defaultdict(list)
        # the anchors: pieces by line key, the last row a key waits for, stored values
        self.pieces: dict[int, list[Piece]] = defaultdict(list)
        self.wait: dict[int, int] = {}
        self.open_keys: set[int] = set()
        self.stored: dict[EndId, tuple[int, int, int]] = {}
        self.stored_rows: dict[Tile, set[int]] = {}
        self.left: dict[Tile, int] = {}  # pieces of a tile not yet resolved
        for i, j in present:
            for di, dj in ((1, 0), (0, 1)):
                if (i + di, j + dj) in present:
                    self.counts.borders_checked += 1
            for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if (i + di, j + dj) not in present:
                    self.counts.borders_open += 1

    def fail(
        self, tiles: Sequence[Tile], layer: str, key: int | None, point: Point | None, problem: str
    ) -> None:
        names = [tile_name(self.strip, t) for t in tiles]
        where = None if point is None else [point[0], point[1]]
        self.failures.append(Failure(self.strip, names, layer, key, where, problem))

    def across(self, tile: Tile, point: Point) -> list[Tile]:
        return [t for t in touching(point, self.edge) if t != tile]

    # ------------------------------------------------------------------------ one tile

    def add_tile(self, tile: Tile, path: Path) -> None:
        try:
            city = read_city(path, layers=LINE_LAYERS, columns=COLUMNS)
        except CitymapError as error:
            self.fail([tile], "", None, None, f"the tile cannot be read: {error}")
            return
        for name in LINE_LAYERS:
            layer = city.layers.get(name)
            if layer is None:
                continue
            ends, starts = cuts_of(tile, name, layer)
            for cut in ends:
                self.ends[(cut.layer, cut.key, cut.point, cut.code)].append(cut)
            for cut in starts:
                self.starts[(cut.layer, cut.key, cut.point, cut.code)].append(cut)
        segments = city.layers.get("segments")
        tile_id = (self.strip, tile[0], tile[1])
        found = [] if segments is None else pieces_of(segments, tile_id, self.unit_m)
        self.add_pieces(tile, found, city.header)

    def add_pieces(self, tile: Tile, found: list[Piece], header: dict[str, Any]) -> None:
        anchors = [int(v) for v in header.get(CUT_ANCHORS) or []]
        rows = {int(r) for r in header.get(ANCHORLESS_ROWS) or []}
        needed = sum(int(p.needs_start) + int(p.needs_end) for p in found)
        if len(anchors) != 3 * needed:
            self.fail(
                [tile],
                "segments",
                None,
                None,
                f"{CUT_ANCHORS} holds {len(anchors)} integers for {needed} cut ends off the ground",
            )
            return
        stray = sorted(rows - {p.row for p in found})
        if stray:
            self.fail(
                [tile],
                "segments",
                None,
                None,
                f"{ANCHORLESS_ROWS} lists rows {stray} that hold no cut end off the ground",
            )
        n = 0
        for p in sorted(found, key=lambda p: p.row):
            for side, need in ((0, p.needs_start), (1, p.needs_end)):
                if not need:
                    continue
                self.stored[(p.tile, p.row, side)] = (
                    anchors[3 * n],
                    anchors[3 * n + 1],
                    anchors[3 * n + 2],
                )
                n += 1
                point = (p.start if side == 0 else p.end)[:2]
                others = self.across(tile, point)
                if any(t not in self.present for t in others):
                    self.open_keys.add(p.key)
                waits = [t[1] for t in others if t in self.present] + [tile[1]]
                self.wait[p.key] = max(self.wait.get(p.key, tile[1]), *waits)
            self.pieces[p.key].append(p)
        if found:
            self.stored_rows[tile] = rows
            self.left[tile] = len(found)
        self.counts.cut_ends_off_ground += needed

    # ---------------------------------------------------------------------- after a row

    def row_done(self, row: int | None) -> None:
        """Check what no tile still to be read can change: after row `row`, or all."""
        self.meet(row)
        self.anchor(row)

    def meet(self, row: int | None) -> None:
        for found in sorted(set(self.ends) | set(self.starts)):
            point = found[2]
            if row is not None and point[1] // self.edge > row:
                continue
            ends = self.ends.pop(found, [])
            open_starts = list(self.starts.pop(found, []))
            lone: list[tuple[str, Cut]] = []
            for end in sorted(ends, key=lambda c: (c.distance, c.tile)):
                match = next(
                    (
                        s
                        for s in sorted(open_starts, key=lambda c: (c.distance, c.tile))
                        if s.tile != end.tile
                        and s.height == end.height
                        and s.distance >= end.distance
                        and s.singles == end.singles
                    ),
                    None,
                )
                if match is None:
                    lone.append(("ends", end))
                else:
                    open_starts.remove(match)
                    self.counts.cut_ends_checked += 2
            lone += [("starts", s) for s in open_starts]
            for how, cut in lone:
                others = self.across(cut.tile, cut.point)
                if all(t in self.present for t in others):
                    self.counts.cut_ends_checked += 1
                    self.fail(
                        [cut.tile, *others],
                        cut.layer,
                        cut.key,
                        cut.point,
                        f"a piece {how} there (cut code {cut.code}, height {cut.height}, "
                        f"distance {cut.distance} dm, spans of one vertex {list(cut.singles)}) "
                        "and no piece of another tile meets it alike",
                    )
                else:
                    self.counts.cut_ends_open += 1

    def anchor(self, row: int | None) -> None:
        for key in sorted(self.wait):
            if row is not None and self.wait[key] > row:
                continue
            del self.wait[key]
            group = self.pieces.pop(key)
            is_open = key in self.open_keys
            self.open_keys.discard(key)
            self.compare(group, is_open)

    def compare(self, group: list[Piece], is_open: bool) -> None:
        result = resolve(group)
        for p in group:
            tile = (p.tile[1], p.tile[2])
            for side, need in ((0, p.needs_start), (1, p.needs_end)):
                if not need:
                    continue
                stored = self.stored.pop((p.tile, p.row, side))
                computed = result.anchors[(p.tile, p.row, side)]
                point = (p.start if side == 0 else p.end)[:2]
                if stored == computed:
                    self.counts.anchors_compared += 1
                    continue
                problem = (
                    f"row {p.row}, cut {'start' if side == 0 else 'end'}: {CUT_ANCHORS} holds "
                    f"{list(stored)}, the joined line gives {list(computed)}"
                    + (" (no anchor)" if computed == NO_ANCHOR else "")
                )
                self.difference([tile, *self.across(tile, point)], p, point, problem, is_open)
            stored_listed = p.row in self.stored_rows[tile]
            listed = p.row in result.listed.get(p.tile, set())
            if stored_listed != listed:
                problem = (
                    f"row {p.row}: {ANCHORLESS_ROWS} "
                    f"{'lists' if stored_listed else 'does not list'} it, the joined line "
                    f"{'has no' if listed else 'has a'} ground anchor"
                )
                self.difference([tile], p, p.start[:2], problem, is_open)
            self.left[tile] -= 1
            if not self.left[tile]:
                del self.left[tile]
                del self.stored_rows[tile]

    def difference(
        self, tiles: list[Tile], piece: Piece, point: Point, problem: str, is_open: bool
    ) -> None:
        if is_open:
            self.counts.anchors_open += 1
            names = [tile_name(self.strip, t) for t in tiles]
            self.open_differences.append(
                Failure(self.strip, names, "segments", piece.key, [*point], problem)
            )
        else:
            self.fail(tiles, "segments", piece.key, point, problem)

    def finish(self) -> Counts:
        self.row_done(None)
        borders = {tuple(sorted(f.tiles[:2])) for f in self.failures}
        self.counts.failing_borders = len(borders)
        self.counts.failures = len(self.failures)
        return self.counts


def grid_fields(grid: Path) -> tuple[int, float]:
    """The tile edge in units and the unit of a grid folder, from its `set.json`."""
    data = json.loads((grid / SET).read_text(encoding="utf-8"))
    if data.get("mode") != "grid":
        raise ValueError(f"{grid / SET} is not the set file of a grid")
    unit = float(data["unit_m"])
    return edge_units(float(data["size_m"]), unit), unit


def strips_of(grid: Path) -> list[tuple[int, Path]]:
    """The strip folders of a grid folder, by strip number."""
    found = [
        (int(p.name), p) for p in grid.iterdir() if p.is_dir() and p.name.lstrip("-").isdigit()
    ]
    return sorted(found)


def check_grid(grid: Path, log: Any = None) -> Result:
    """The seams of every strip of a grid folder."""
    edge, unit = grid_fields(grid)
    result = Result(str(grid), edge, unit)
    for strip, folder in strips_of(grid):
        places = tile_places(folder, "grid", CITY)
        if not places:
            continue
        check = StripCheck(strip, set(places), edge, unit)
        row: int | None = None
        for i, j in places:
            if row is not None and j != row:
                check.row_done(row)
            row = j
            check.add_tile((i, j), folder / relative_tile("grid", i, j, CITY))
        counts = check.finish()
        result.strips[strip] = counts
        result.total.add(counts)
        result.failures += check.failures
        result.open_differences += check.open_differences
        if log is not None:
            log(f"strip {strip}: {counts_text(counts)}")
    return result


def counts_text(c: Counts) -> str:
    return (
        f"{c.tiles} tiles; borders checked {c.borders_checked}, open {c.borders_open}, "
        f"failing {c.failing_borders}; cut ends checked {c.cut_ends_checked}, at open borders "
        f"{c.cut_ends_open}; cut ends off the ground {c.cut_ends_off_ground}, anchors equal "
        f"{c.anchors_compared}, differing beside a missing tile {c.anchors_open}; "
        f"failures {c.failures}"
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("grid", type=Path, help="the grid folder, e.g. data/baked/grid")
    parser.add_argument("--json", type=Path, help="also write the result to this file")
    args = parser.parse_args(argv)
    grid: Path = args.grid
    if not (grid / SET).is_file():
        print(f"{grid} holds no {SET}: not a grid folder", file=sys.stderr)
        return 2
    result = check_grid(grid, log=print)
    print(f"all {len(result.strips)} strips: {counts_text(result.total)}")
    print(f"strip borders: {result.strip_borders}")
    for f in result.failures:
        print(
            f"FAIL tiles {', '.join(f.tiles)}, layer {f.layer or '-'}, key {f.key}, "
            f"point {f.point}: {f.problem}"
        )
    if args.json is not None:
        args.json.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(result.as_json(), indent=1, ensure_ascii=False) + "\n"
        args.json.write_text(text, encoding="utf-8")
    return 1 if result.failures else 0


if __name__ == "__main__":
    sys.exit(main())
