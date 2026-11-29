"""Checks of tile sets and joined files, shared by the seam tests and the join tests.

- `border_problems`: along every border two tiles of a set share, line pieces ending on it
  from one side start on it from the other at the same point, with the same key, cut code,
  height and spans of one vertex and a distance not smaller than the ending piece's (a
  distance is the position along the line before simplification); the polygons of
  each layer and kind cover the same stretches of it from both sides, except within one unit
  of a tile corner (a crossing rounded onto the corner) and where the caller accepts a
  stretch (an outline lying on the border line before the cut). A failure names the two
  tiles, the layer and the point.
- `duplicate_problems`: no building, tree or road point lies in two tiles (compared by
  geometry and columns: a feature's tile holds its box centre or vertex, so the same feature
  in two tiles can only be a fault).
- `file_differences`: tiles and side files of two folders by SHA-256.
- `joined_differences`: two joined files hold the same buildings, trees and road points, and
  the same lines with the same vertices, spans, heights, columns and distances.
- `polygon_distances`: per polygon layer and kind, the Hausdorff distance between the filled
  shapes of a joined file's polygons and of a reference (the polygons rounded and merged but
  not simplified), both ways: how far a point of either lies from the other. Not between
  their outlines: a gap between two polygons narrower than the tolerance may close, which
  moves no area but takes the gap's outline away.

Every check returns its findings instead of asserting, so that a test can show it fails on a
set broken on purpose."""

from __future__ import annotations

import hashlib
import json
import math
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import shapely
from shapely.errors import GEOSException

from citybake.geometry import neighbours
from citybake.tiles import edge_units
from citymap import CityFile, CitymapError, LayerArrays, dump, read_city
from tile_fixture import Point, Row, rows_of

LINE_LAYERS = ("segments", "water_lines", "walls")
POLYGON_LAYERS = ("water_areas", "green_areas", "land_use")
POINT_LAYERS = ("buildings", "trees", "road_points")
PIECE_NAMES = ("line_key", "piece_start_dm", "cut_start", "cut_end")
MERGED_BY_KIND = {"water_areas": False, "green_areas": True, "land_use": True}

Tile = tuple[int, int]


@dataclass
class TileFiles:
    """The tiles of a set or strip folder as read: the tile edge in units, the unit, and
    every tile by (i, j). For small sets, which a test may change in memory."""

    folder: Path
    edge: int
    unit_m: float
    tiles: dict[Tile, CityFile]
    index: dict[str, Any]


def read_index(folder: Path) -> dict[str, Any]:
    return json.loads((folder / "index.json").read_text(encoding="utf-8"))


def _entries(index: Mapping[str, Any], only: Iterable[Tile] | None) -> list[dict[str, Any]]:
    wanted = None if only is None else {(int(i), int(j)) for i, j in only}
    return [
        entry
        for entry in index["city"]["tiles"]
        if wanted is None or (int(entry["i"]), int(entry["j"])) in wanted
    ]


def read_set(folder: Path, only: Iterable[Tile] | None = None) -> TileFiles:
    """The city tiles a set's or strip's index lists, or only the given ones, all in
    memory."""
    index = read_index(folder)
    tiles = {
        (int(e["i"]), int(e["j"])): read_city(folder / e["file"]) for e in _entries(index, only)
    }
    unit = float(index["unit_m"])
    return TileFiles(folder, edge_units(float(index["size_m"]), unit), unit, tiles, index)


def _tile(tile: Tile) -> str:
    return f"({tile[0]}, {tile[1]})"


def _rows(city: CityFile, name: str) -> list[Row]:
    layer = city.layers.get(name)
    return [] if layer is None else rows_of(layer)


def touching(point: Point, edge: int) -> list[Tile]:
    """The tiles whose closed square holds a point."""
    x, y = point
    columns = [x // edge] + ([x // edge - 1] if x % edge == 0 else [])
    rows = [y // edge] + ([y // edge - 1] if y % edge == 0 else [])
    return [(i, j) for i in columns for j in rows]


# ---------------------------------------------------------------- what a tile shows a seam


@dataclass(frozen=True)
class Cut:
    """A cut end of a line piece: its layer, key, point, cut code, height, the piece's
    distance in decimetres and the kinds and values of its spans of one vertex there."""

    layer: str
    key: int
    point: Point
    code: int
    height: int
    distance: float
    singles: tuple[tuple[int, int], ...]


@dataclass
class TileSummary:
    """What the seam checks need of one tile: its cut ends and starts, per polygon layer and
    border line of its square the stretches each kind covers, per building, tree and road
    point layer a fingerprint and the first vertex of every feature, and its feature counts."""

    tile: Tile
    ends: list[Cut] = field(default_factory=list)
    starts: list[Cut] = field(default_factory=list)
    coverage: dict[tuple[str, int, int], dict[int, list[tuple[int, int]]]] = field(
        default_factory=dict
    )
    prints: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = field(default_factory=dict)
    counts: dict[str, int] = field(default_factory=dict)


@dataclass
class SetSummary:
    """A set's tiles summed up for the seam checks, by (i, j)."""

    edge: int
    unit_m: float
    tiles: dict[Tile, TileSummary]


def merged(stretches: Iterable[tuple[int, int]]) -> list[tuple[int, int]]:
    out: list[list[int]] = []
    for lo, hi in sorted(stretches):
        if out and lo <= out[-1][1]:
            out[-1][1] = max(out[-1][1], hi)
        else:
            out.append([lo, hi])
    return [(lo, hi) for lo, hi in out]


def _cuts(summary: TileSummary, name: str, layer: LayerArrays, unit_m: float) -> None:
    if "cut_start" not in layer.columns:
        return
    starts = np.asarray(layer.columns["cut_start"], dtype=np.int64)
    ends = np.asarray(layer.columns["cut_end"], dtype=np.int64)
    keyless = np.asarray(
        layer.nulls.get("line_key", np.zeros(layer.feature_count, dtype=bool)), dtype=bool
    )
    keys = np.asarray(layer.columns["line_key"], dtype=np.uint64)
    distances = np.asarray(layer.columns["piece_start_dm"], dtype=np.int64)
    zs, spans = layer.lists.get("zs"), layer.lists.get("spans")
    for f in np.flatnonzero(((starts != 0) | (ends != 0)) & ~keyless).tolist():
        p = int(layer.part_offsets[f])
        a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
        x = np.asarray(layer.x[a:b], dtype=np.int64)
        y = np.asarray(layer.y[a:b], dtype=np.int64)
        heights = np.asarray(zs.of(f), dtype=np.int64) if zs is not None else np.zeros(0)
        if len(heights) == 0:
            heights = np.zeros(len(x), dtype=np.int64)
        rows = (
            np.asarray(spans.of(f), dtype=np.int64).reshape(-1, 4)
            if spans is not None
            else np.zeros((0, 4), dtype=np.int64)
        )
        last = len(x) - 1
        key, distance = int(keys[f]), float(distances[f])
        if starts[f]:
            singles = tuple(sorted((int(k), int(v)) for k, v, s, e in rows if s == e == 0))
            point = (int(x[0]), int(y[0]))
            cut = Cut(name, key, point, int(starts[f]), int(heights[0]), distance, singles)
            summary.starts.append(cut)
        if ends[f]:
            singles = tuple(sorted((int(k), int(v)) for k, v, s, e in rows if s == e == last))
            point = (int(x[-1]), int(y[-1]))
            summary.ends.append(
                Cut(name, key, point, int(ends[f]), int(heights[-1]), distance, singles)
            )


def _coverage(
    summary: TileSummary, name: str, layer: LayerArrays, square: tuple[int, int, int, int]
) -> None:
    if layer.feature_count == 0:
        return
    x = np.asarray(layer.x, dtype=np.int64)
    y = np.asarray(layer.y, dtype=np.int64)
    _, nxt, part = neighbours(np.asarray(layer.vertex_offsets, dtype=np.int64), closed=True)
    row = np.repeat(np.arange(layer.feature_count), np.diff(layer.part_offsets))[part]
    kind = np.asarray(layer.kind, dtype=np.int64)[row]
    west, south, east, north = square
    for axis, along, across, lines in ((0, x, y, (west, east)), (1, y, x, (south, north))):
        flat = (along == along[nxt]) & (across != across[nxt])
        for line in lines:
            on = np.flatnonzero(flat & (along == line))
            found: dict[int, list[tuple[int, int]]] = defaultdict(list)
            for v in on.tolist():
                a, b = int(across[v]), int(across[nxt[v]])
                found[int(kind[v])].append((min(a, b), max(a, b)))
            if found:
                summary.coverage[(name, axis, line)] = {
                    k: merged(s) for k, s in sorted(found.items())
                }


def fingerprints(layer: LayerArrays) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per feature a 64-bit fingerprint of its kind, columns, parts and vertices, and its
    first vertex."""
    n = layer.feature_count
    x = np.asarray(layer.x, dtype=np.int64)
    y = np.asarray(layer.y, dtype=np.int64)
    po = np.asarray(layer.part_offsets, dtype=np.int64)
    vo = np.asarray(layer.vertex_offsets, dtype=np.int64)
    sizes = np.diff(vo)
    roles = np.asarray(layer.roles, dtype=np.int64)
    values = [np.asarray(layer.kind, dtype=np.int64)]
    values += [np.asarray(layer.columns[c]).astype(np.int64) for c in sorted(layer.columns)]
    columns = np.column_stack(values) if n else np.zeros((0, len(values)), dtype=np.int64)
    out = np.zeros(n, dtype=np.uint64)
    for f in range(n):
        a, b = int(vo[po[f]]), int(vo[po[f + 1]])
        digest = hashlib.blake2b(digest_size=8)
        for chunk in (x[a:b], y[a:b], sizes[po[f] : po[f + 1]], roles[po[f] : po[f + 1]]):
            digest.update(chunk.tobytes())
        digest.update(columns[f].tobytes())
        out[f] = int.from_bytes(digest.digest(), "little")
    first = vo[po[:-1]]
    return out, x[first], y[first]


def summarise(tile: Tile, city: CityFile, edge: int, unit_m: float) -> TileSummary:
    """What the seam checks need of one tile."""
    summary = TileSummary(tile)
    i, j = tile
    square = (i * edge, j * edge, (i + 1) * edge, (j + 1) * edge)
    for name, layer in city.layers.items():
        summary.counts[name] = layer.feature_count
        if name in LINE_LAYERS:
            _cuts(summary, name, layer, unit_m)
        elif name in POLYGON_LAYERS:
            _coverage(summary, name, layer, square)
        elif name in POINT_LAYERS:
            summary.prints[name] = fingerprints(layer)
    return summary


def summary_of(files: TileFiles) -> SetSummary:
    """The summary of tiles held in memory."""
    tiles = {t: summarise(t, c, files.edge, files.unit_m) for t, c in sorted(files.tiles.items())}
    return SetSummary(files.edge, files.unit_m, tiles)


def summarise_set(folder: Path, only: Iterable[Tile] | None = None) -> SetSummary:
    """The summary of a set's or strip's city tiles, read one after the other, so that a set
    of 10 000 tiles is never held whole."""
    index = read_index(folder)
    unit = float(index["unit_m"])
    edge = edge_units(float(index["size_m"]), unit)
    tiles: dict[Tile, TileSummary] = {}
    for entry in _entries(index, only):
        tile = (int(entry["i"]), int(entry["j"]))
        tiles[tile] = summarise(tile, read_city(folder / entry["file"]), edge, unit)
    return SetSummary(edge, unit, tiles)


def _summary(tiles: TileFiles | SetSummary) -> SetSummary:
    return tiles if isinstance(tiles, SetSummary) else summary_of(tiles)


# ------------------------------------------------------------------------------ borders


def _line_problems(summary: SetSummary) -> list[str]:
    present = set(summary.tiles)
    ends: dict[tuple[str, int, Point, int], list[tuple[Tile, Cut]]] = defaultdict(list)
    starts: dict[tuple[str, int, Point, int], list[tuple[Tile, Cut]]] = defaultdict(list)
    for tile, tile_summary in sorted(summary.tiles.items()):
        for cut in tile_summary.ends:
            ends[(cut.layer, cut.key, cut.point, cut.code)].append((tile, cut))
        for cut in tile_summary.starts:
            starts[(cut.layer, cut.key, cut.point, cut.code)].append((tile, cut))
    problems: list[str] = []
    for found in sorted(set(ends) | set(starts)):
        open_starts = list(starts.get(found, []))
        lone: list[tuple[str, Tile, Cut]] = []
        for tile, end in ends.get(found, []):
            match = next(
                (
                    (t, s)
                    for t, s in open_starts
                    if t != tile
                    and s.height == end.height
                    and s.distance >= end.distance
                    and s.singles == end.singles
                ),
                None,
            )
            if match is None:
                lone.append(("ends", tile, end))
            else:
                open_starts.remove(match)
        lone += [("starts", t, s) for t, s in open_starts]
        for how, tile, cut in lone:
            others = [t for t in touching(cut.point, summary.edge) if t != tile]
            if all(t in present for t in others):
                problems.append(
                    f"tiles {_tile(tile)} and {', '.join(_tile(t) for t in others)}, layer "
                    f"{cut.layer}, point {cut.point}: a piece {how} there (key {cut.key}, cut "
                    f"code {cut.code}, height {cut.height}, distance {cut.distance:.1f} dm, "
                    f"spans of one vertex {list(cut.singles)}), and no piece of another tile "
                    "meets it alike"
                )
    return problems


def coverage(rows: Iterable[Row], axis: int, line: int) -> dict[int, list[tuple[int, int]]]:
    """Per kind, the stretches of a border line that polygon edges lying on it cover."""
    found: dict[int, list[tuple[int, int]]] = defaultdict(list)
    for row in rows:
        for part in row.parts:
            for a, b in zip(part, part[1:] + part[:1], strict=True):
                if a[axis] == b[axis] == line and a != b:
                    lo, hi = sorted((a[1 - axis], b[1 - axis]))
                    found[row.kind].append((lo, hi))
    return {kind: merged(stretches) for kind, stretches in sorted(found.items())}


@dataclass(frozen=True)
class Dispute:
    """A border two tiles share where a polygon layer's kind covers other stretches from
    each side: the layer, kind, axis (0 a line x = line, 1 a line y = line), line, the two
    tiles, both coverages and the stretches covered from one side only."""

    layer: str
    kind: int
    axis: int
    line: int
    tiles: tuple[Tile, Tile]
    mine: tuple[tuple[int, int], ...]
    theirs: tuple[tuple[int, int], ...]
    differing: tuple[tuple[int, int], ...]


def one_side_only(
    a: Sequence[tuple[int, int]], b: Sequence[tuple[int, int]]
) -> list[tuple[int, int]]:
    """The stretches covered by exactly one of two sets of merged stretches."""
    cuts = sorted({v for s in a for v in s} | {v for s in b for v in s})

    def inside(stretches: Sequence[tuple[int, int]], lo: int, hi: int) -> bool:
        return any(s <= lo and hi <= e for s, e in stretches)

    out: list[tuple[int, int]] = []
    for lo, hi in zip(cuts[:-1], cuts[1:], strict=True):
        if inside(a, lo, hi) != inside(b, lo, hi):
            out.append((lo, hi))
    return merged(out)


def polygon_disputes(summary: SetSummary) -> list[Dispute]:
    """Every shared border where a polygon layer's kind covers it otherwise from each side."""
    found: list[Dispute] = []
    present = set(summary.tiles)
    for i, j in sorted(present):
        for di, dj, axis in ((1, 0, 0), (0, 1, 1)):
            other = (i + di, j + dj)
            if other not in present:
                continue
            line = (i + 1) * summary.edge if axis == 0 else (j + 1) * summary.edge
            for name in POLYGON_LAYERS:
                mine = summary.tiles[(i, j)].coverage.get((name, axis, line), {})
                theirs = summary.tiles[other].coverage.get((name, axis, line), {})
                for kind in sorted(set(mine) | set(theirs)):
                    a, b = mine.get(kind, []), theirs.get(kind, [])
                    if a == b:
                        continue
                    found.append(
                        Dispute(
                            name,
                            kind,
                            axis,
                            line,
                            ((i, j), other),
                            tuple(a),
                            tuple(b),
                            tuple(one_side_only(a, b)),
                        )
                    )
    return found


def near_a_corner(dispute: Dispute, edge: int) -> bool:
    """Whether every stretch covered from one side only lies within one unit of a tile
    corner on the border: a crossing rounded onto the corner, as the tile grid allows."""
    for lo, hi in dispute.differing:
        corner = round((lo + hi) / 2 / edge) * edge
        if not (corner - 1 <= lo and hi <= corner + 1):
            return False
    return True


def _polygon_problems(
    summary: SetSummary, accept: Callable[[Dispute], bool] | None = None
) -> list[str]:
    problems: list[str] = []
    for d in polygon_disputes(summary):
        if near_a_corner(d, summary.edge) or (accept is not None and accept(d)):
            continue
        at = d.differing[0][0] if d.differing else (d.mine or d.theirs)[0][0]
        point = (d.line, at) if d.axis == 0 else (at, d.line)
        problems.append(
            f"tiles {_tile(d.tiles[0])} and {_tile(d.tiles[1])}, layer {d.layer}, kind "
            f"{d.kind}, point {point}: the border is covered at {list(d.mine)} from one side "
            f"and at {list(d.theirs)} from the other"
        )
    return problems


def border_problems(
    tiles: TileFiles | SetSummary, accept: Callable[[Dispute], bool] | None = None
) -> list[str]:
    """Every shared border of a set that does not pair (see the module's description). A
    polygon stretch covered from one side only is no problem within one unit of a tile
    corner, nor where `accept` takes it (an outline lying on the border line before the
    cut, which the tiles cannot tell from a seam)."""
    summary = _summary(tiles)
    return _line_problems(summary) + _polygon_problems(summary, accept)


# ------------------------------------------------------------------------- no feature twice


def canonical(row: Row, drop: Sequence[str] = ()) -> tuple[Any, ...]:
    """A row as a hashable value: kind, parts, roles, columns (without `drop`), spans and
    heights."""
    return (
        row.kind,
        tuple(tuple(part) for part in row.parts),
        tuple(row.roles),
        tuple(sorted((k, v) for k, v in row.columns.items() if k not in drop)),
        tuple(row.spans),
        tuple(row.zs),
    )


def duplicate_problems(tiles: TileFiles | SetSummary) -> list[str]:
    """Every building, tree or road point held by two tiles: equal fingerprints of their
    geometry and columns in two tiles."""
    summary = _summary(tiles)
    order = sorted(summary.tiles)
    problems: list[str] = []
    for name in POINT_LAYERS:
        found = [
            (n, summary.tiles[t].prints[name])
            for n, t in enumerate(order)
            if name in summary.tiles[t].prints
        ]
        if not found:
            continue
        prints = np.concatenate([p[0] for _, p in found])
        owner = np.concatenate([np.full(len(p[0]), n, dtype=np.int64) for n, p in found])
        xs = np.concatenate([p[1] for _, p in found])
        ys = np.concatenate([p[2] for _, p in found])
        sort = np.lexsort((owner, prints))
        same = np.flatnonzero(
            (prints[sort][1:] == prints[sort][:-1]) & (owner[sort][1:] != owner[sort][:-1])
        )
        for k in same.tolist():
            a, b = int(sort[k]), int(sort[k + 1])
            problems.append(
                f"layer {name}: the same feature in tiles {_tile(order[int(owner[a])])} and "
                f"{_tile(order[int(owner[b])])}, its first vertex at "
                f"({int(xs[b])}, {int(ys[b])})"
            )
    return problems


def features_in(
    tiles: TileFiles | SetSummary, name: str, only: Iterable[Tile] | None = None
) -> int:
    """The features of a layer in the set's tiles, or in the given ones."""
    summary = _summary(tiles)
    wanted = None if only is None else {(int(i), int(j)) for i, j in only}
    return sum(
        s.counts.get(name, 0) for t, s in summary.tiles.items() if wanted is None or t in wanted
    )


# --------------------------------------------------------------------- folders of tiles


def file_hashes(folder: Path, patterns: Sequence[str]) -> dict[str, str]:
    return {
        path.relative_to(folder).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
        for pattern in patterns
        for path in sorted(folder.rglob(pattern))
        if path.is_file()
    }


def file_differences(
    a: Path,
    b: Path,
    patterns: Sequence[str] = ("*.city.parquet", "*.sources.parquet"),
    subset: bool = False,
    but_seams: bool = False,
) -> list[str]:
    """Every tile or side file whose SHA-256 differs between two folders, by relative path;
    with `subset` only the files of `a` are compared, and `b` may hold more; with
    `but_seams` two city files that differ only in the anchors at their seams count as the
    same (`citybake_cli.tile_bake.same_but_seams`). For a city file that differs, the first
    line of the two canonical dumps that differs."""
    from citybake_cli.tile_bake import same_but_seams

    left, right = file_hashes(a, patterns), file_hashes(b, patterns)
    names = sorted(left) if subset else sorted(set(left) | set(right))
    problems: list[str] = []
    for name in names:
        if name not in left or name not in right:
            problems.append(f"{name}: only in {a if name in left else b}")
        elif (
            but_seams
            and left[name] != right[name]
            and name.endswith(".city.parquet")
            and same_but_seams((a / name).read_bytes(), (b / name).read_bytes())
        ):
            continue
        elif left[name] != right[name]:
            problem = f"{name}: SHA-256 {left[name]} and {right[name]}"
            if name.endswith(".city.parquet"):
                problem += f"; {first_dump_difference(a / name, b / name)}"
            problems.append(problem)
    if not names:
        problems.append(f"no tile in {a}")
    return problems


def first_dump_difference(a: Path, b: Path) -> str:
    """The first line of the canonical dumps of two city files that differs, leaving out the
    header's row group list (byte ranges and checksums differ whenever any content does),
    with the layer and feature it lies in."""
    try:
        lines_a = dump(read_city(a)).split("\n")
        lines_b = dump(read_city(b)).split("\n")
    except CitymapError as error:
        return f"the dumps cannot be compared: {error}"
    kept_a = [line for line in lines_a if not line.startswith("header row_groups.")]
    kept_b = [line for line in lines_b if not line.startswith("header row_groups.")]
    where = ""
    for number, (x, y) in enumerate(zip(kept_a, kept_b, strict=False), start=1):
        if x.startswith(("layer ", "feature ")):
            where = x if x.startswith("layer ") else f"{where.split(';')[0]}; {x}"
        if x != y:
            return f"first difference of the dumps ({where}) at kept line {number}: {x!r} / {y!r}"
    return f"the dumps have {len(lines_a)} and {len(lines_b)} lines"


# ------------------------------------------------------------------------- joined files


def _counted(rows: Iterable[tuple[Any, ...]]) -> Counter[tuple[Any, ...]]:
    return Counter(rows)


def joined_differences(a: CityFile, b: CityFile, finest_edge_m: float) -> list[str]:
    """What differs between two joined files of one area baked at different tile sizes."""
    problems: list[str] = []
    for name in POINT_LAYERS:
        left = _counted(canonical(r) for r in _rows(a, name))
        right = _counted(canonical(r) for r in _rows(b, name))
        if left != right:
            only = list((left - right).elements())[:3] + list((right - left).elements())[:3]
            problems.append(
                f"layer {name}: {sum(left.values())} and {sum(right.values())} features, "
                f"{len(list((left - right).elements()))} only in the first, "
                f"{len(list((right - left).elements()))} only in the second, e.g. {only}"
            )
    for name in LINE_LAYERS:
        whole_a = _counted(canonical(r, PIECE_NAMES) for r in _rows(a, name) if not _keyed(r))
        whole_b = _counted(canonical(r, PIECE_NAMES) for r in _rows(b, name) if not _keyed(r))
        if whole_a != whole_b:
            only = (
                list((whole_a - whole_b).elements())[:2] + list((whole_b - whole_a).elements())[:2]
            )
            problems.append(f"layer {name}: the lines joined at every cut differ, e.g. {only}")
        keyed_a = _keyed_rows(a, name)
        keyed_b = _keyed_rows(b, name)
        for where in sorted(set(keyed_a) | set(keyed_b)):
            if where not in keyed_a or where not in keyed_b:
                problems.append(
                    f"layer {name}: the line of key {where[0]} cut at {where[1]} is in one file "
                    "only"
                )
                continue
            (row_a, distance_a), (row_b, distance_b) = keyed_a[where], keyed_b[where]
            if row_a != row_b:
                problems.append(
                    f"layer {name}: the line of key {where[0]} cut at {where[1]} differs"
                )
            if distance_a != distance_b:
                problems.append(
                    f"layer {name}: the line of key {where[0]} cut at {where[1]} has the "
                    f"distances {distance_a} and {distance_b} dm"
                )
    return problems


def _keyed(row: Row) -> bool:
    return row.columns.get("line_key") is not None


def _keyed_rows(city: CityFile, name: str) -> dict[tuple[int, Point], tuple[Any, float]]:
    out: dict[tuple[int, Point], tuple[Any, float]] = {}
    for row in _rows(city, name):
        if _keyed(row):
            where = (int(row.columns["line_key"] or 0), row.parts[0][0])
            value = (
                canonical(row, ("piece_start_dm",)),
                float(row.columns["piece_start_dm"] or 0),
            )
            out[where] = value
    return out


# ------------------------------------------------------------------------------ polygons


def layer_shapes(layer: LayerArrays) -> list[tuple[int, Any]]:
    """Every polygon feature of a layer as (kind, Shapely geometry)."""
    out: list[tuple[int, Any]] = []
    for row in rows_of(layer):
        polygons: list[Any] = []
        shell: list[Point] | None = None
        holes: list[list[Point]] = []
        for part, role in zip(row.parts, row.roles, strict=True):
            if role == 0:
                if shell is not None:
                    polygons.append(shapely.Polygon(shell, holes))
                shell, holes = part, []
            else:
                holes.append(part)
        if shell is not None:
            polygons.append(shapely.Polygon(shell, holes))
        out.append((row.kind, shapely.MultiPolygon(polygons) if len(polygons) > 1 else polygons[0]))
    return out


def unions_by_kind(name: str, shapes: Iterable[tuple[int, Any]]) -> dict[int, Any]:
    """The union of a polygon layer's shapes per kind (water areas all together, as kind
    0), exact: not on the unit grid, where a sliver narrower than a unit (the thin tip of a
    simplified polygon) would collapse and move the measured outline though the file keeps
    it. GEOS on the unit grid only when the exact union fails."""
    grouped: dict[int, list[Any]] = defaultdict(list)
    for kind, shape in shapes:
        grouped[kind if MERGED_BY_KIND[name] else 0].append(shape)
    out: dict[int, Any] = {}
    for kind, items in sorted(grouped.items()):
        valid = [shapely.make_valid(item) for item in items]
        try:
            out[kind] = shapely.union_all(valid)
        except GEOSException:
            out[kind] = shapely.union_all(valid, grid_size=1.0)
    return out


SAMPLE_UNITS = 5.0  # outline points every 0.5 m at 0.1 m units


def filled_distance(a: Any, b: Any) -> float:
    """The Hausdorff distance between two filled shapes, in units, sampled: the largest
    distance from a point of either outline (every `SAMPLE_UNITS` units) to the other filled
    shape, 0 inside it. A lower estimate: a point inside one shape and outside the other
    (a closed gap, a filled hole) can lie farther; `within_filled` checks a bound exactly."""
    pa = shapely.get_coordinates(shapely.segmentize(shapely.boundary(a), SAMPLE_UNITS))
    pb = shapely.get_coordinates(shapely.segmentize(shapely.boundary(b), SAMPLE_UNITS))
    da = shapely.distance(shapely.points(pa), b) if len(pa) else np.zeros(1)
    db = shapely.distance(shapely.points(pb), a) if len(pb) else np.zeros(1)
    return float(max(np.max(da), np.max(db)))


def within_filled(a: Any, b: Any, bound: float) -> bool:
    """Whether every point of each filled shape lies within `bound` units of the other, the
    interiors included (a hole of one that the other fills, which the outline samples do
    not show). The buffers' arcs are widened by their chords' sag, under 0.03 units here."""
    widened = bound / math.cos(math.pi / 64.0)
    return bool(
        shapely.is_empty(shapely.difference(a, shapely.buffer(b, widened, quad_segs=16)))
        and shapely.is_empty(shapely.difference(b, shapely.buffer(a, widened, quad_segs=16)))
    )


def polygon_distances(
    joined: CityFile,
    reference: Mapping[str, Mapping[int, Any]],
    bounds: Mapping[str, float] | None = None,
) -> dict[tuple[str, int], float]:
    """Per polygon layer and kind, the Hausdorff distance in metres between the filled shapes
    of the joined file's polygons (unioned) and of the reference, both ways (`filled_distance`).
    With `bounds` (metres per layer), a kind whose samples lie within its bound but whose
    shapes do not (`within_filled`) gets an infinite distance."""
    unit = float(joined.header["unit_m"])
    out: dict[tuple[str, int], float] = {}
    for name in POLYGON_LAYERS:
        layer = joined.layers.get(name)
        mine = unions_by_kind(name, layer_shapes(layer)) if layer is not None else {}
        theirs = reference.get(name, {})
        for kind in sorted(set(mine) | set(theirs)):
            a, b = mine.get(kind), theirs.get(kind)
            if a is None or b is None or shapely.is_empty(a) or shapely.is_empty(b):
                out[(name, kind)] = math.inf
                continue
            distance = filled_distance(a, b) * unit
            if (
                bounds is not None
                and distance <= bounds[name]
                and not within_filled(a, b, bounds[name] / unit)
            ):
                distance = math.inf
            out[(name, kind)] = distance
    return out
