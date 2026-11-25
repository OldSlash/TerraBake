"""Spans: what changes along a road or rail segment, kept without cutting the segment.

Overture gives bridge, tunnel, indoor and covered flags, drawing levels and widths as
rules over a range of a segment's length (`between: [start, end]`, fractions of its WGS84
geodesic length) or over the whole segment. Each rule becomes a span: a kind, a value, and
the first and last vertex of the stretch it covers. A range boundary becomes a vertex of
the line, placed by cumulative geodesic length before clipping and simplification and
marked so that no later step removes it. Clipping trims the spans with the line.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any

import numpy as np
from geographiclib.geodesic import Geodesic

from citybake import ieeemath

SPAN_BRIDGE, SPAN_TUNNEL, SPAN_ORDER, SPAN_WIDTH, SPAN_INDOOR, SPAN_COVERED = 1, 2, 3, 4, 5, 6
SPAN_NAMES = {
    SPAN_BRIDGE: "bridge",
    SPAN_TUNNEL: "tunnel",
    SPAN_ORDER: "order",
    SPAN_WIDTH: "width",
    SPAN_INDOOR: "indoor",
    SPAN_COVERED: "covered",
}
FLAG_SPANS = {
    "is_bridge": SPAN_BRIDGE,
    "is_tunnel": SPAN_TUNNEL,
    "is_indoor": SPAN_INDOOR,
    "is_covered": SPAN_COVERED,
}

_GEODESIC = Geodesic.WGS84  # pyright: ignore[reportUnknownMemberType]


@dataclass(frozen=True)
class Rule:
    """One rule of a segment: a span kind, its value, and its range as fractions of the
    segment's length, or None for the whole segment."""

    kind: int
    value: int
    between: tuple[float, float] | None


@dataclass
class RuleCounts:
    """Rules that could not become spans."""

    malformed: int = 0  # not a list of objects, or a range that is not 0 <= start <= end <= 1
    empty: int = 0  # a range with no length


def decimetres(metres: float) -> int:
    """Metres to whole decimetres, halves away from zero."""
    scaled = metres * 10.0
    return int(math.copysign(math.floor(abs(scaled) + 0.5), scaled))


def _between(entry: dict[str, Any], counts: RuleCounts) -> tuple[bool, tuple[float, float] | None]:
    """The range of a rule: (usable, range or None for the whole segment)."""
    between = entry.get("between")
    if between is None:
        return True, None
    if (
        not isinstance(between, list)
        or len(between) != 2
        or not all(isinstance(v, int | float) and not isinstance(v, bool) for v in between)
    ):
        counts.malformed += 1
        return False, None
    start, end = float(between[0]), float(between[1])
    if not (0.0 <= start <= end <= 1.0):
        counts.malformed += 1
        return False, None
    if start == end:
        counts.empty += 1
        return False, None
    return True, (start, end)


def _entries(text: str | None, counts: RuleCounts) -> list[dict[str, Any]]:
    if text is None:
        return []
    try:
        value = json.loads(text)
    except ValueError:
        counts.malformed += 1
        return []
    if value is None:
        return []
    if not isinstance(value, list):
        counts.malformed += 1
        return []
    entries = [e for e in value if isinstance(e, dict)]
    counts.malformed += len(value) - len(entries)
    return entries


def rules_of(
    flags_json: str | None,
    level_json: str | None,
    width_json: str | None,
    counts: RuleCounts,
) -> list[Rule]:
    """The span rules of one segment from the JSON copies of its flag rules (road flags
    for a road, rail flags for rail), level rules and width rules."""
    rules: list[Rule] = []
    for entry in _entries(flags_json, counts):
        values = entry.get("values")
        if not isinstance(values, list):
            counts.malformed += 1
            continue
        kinds = [FLAG_SPANS[v] for v in values if isinstance(v, str) and v in FLAG_SPANS]
        if not kinds:
            continue
        usable, between = _between(entry, counts)
        if usable:
            rules += [Rule(kind, 0, between) for kind in kinds]
    for kind, text in ((SPAN_ORDER, level_json), (SPAN_WIDTH, width_json)):
        for entry in _entries(text, counts):
            value = entry.get("value")
            if isinstance(value, bool) or not isinstance(value, int | float):
                counts.malformed += 1
                continue
            if kind == SPAN_ORDER and float(value) != int(value):
                counts.malformed += 1
                continue
            usable, between = _between(entry, counts)
            if usable:
                number = int(value) if kind == SPAN_ORDER else decimetres(float(value))
                rules.append(Rule(kind, number, between))
    return rules


def has_flag(flags_json: str | None, flag: str) -> bool:
    """True when any flag rule of a segment lists `flag` (used for `is_link`)."""
    counts = RuleCounts()
    for entry in _entries(flags_json, counts):
        values = entry.get("values")
        if isinstance(values, list) and flag in values:
            return True
    return False


# ----------------------------------------------------------------------------- placement


WGS84_A = 6378137.0
WGS84_F = 1 / 298.257223563
WGS84_E2 = WGS84_F * (2 - WGS84_F)
DEGREE = 0.017453292519943295  # pi / 180, the double nearest to it


def edge_lengths(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """The WGS84 length in metres of each edge between consecutive points, from the
    ellipsoid's meridian and prime-vertical radii of curvature at the edge's middle
    latitude. For edges of the lengths road and rail segments have (up to a few hundred
    metres) this equals the geodesic distance to within 1e-7 of its length, and it runs on
    whole arrays; `geodesic_lengths` is the exact reference."""
    phi = ((lat[1:] + lat[:-1]) / 2) * DEGREE
    sin = ieeemath.sin(phi)
    w = np.sqrt(1.0 - WGS84_E2 * sin * sin)
    prime = WGS84_A / w
    meridian = WGS84_A * (1.0 - WGS84_E2) / (w * w * w)
    dx = prime * ieeemath.cos(phi) * (np.diff(lon) * DEGREE)
    dy = meridian * (np.diff(lat) * DEGREE)
    return ieeemath.norm(dx, dy)


def geodesic_lengths(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """The exact WGS84 geodesic length of each edge (geographiclib), one inverse problem
    per edge: the reference that `edge_lengths` is checked against."""
    out = np.zeros(max(len(lon) - 1, 0), dtype=np.float64)
    for i in range(1, len(lon)):
        out[i - 1] = float(
            _GEODESIC.Inverse(  # pyright: ignore[reportUnknownMemberType]
                float(lat[i - 1]),
                float(lon[i - 1]),
                float(lat[i]),
                float(lon[i]),
                Geodesic.DISTANCE,
            )["s12"]
        )
    return out


def cumulative_geodesic(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Length in metres along the line on the WGS84 ellipsoid from the first vertex to
    each vertex."""
    return np.concatenate([[0.0], np.cumsum(edge_lengths(lon, lat))])


def exact_position(
    lon: np.ndarray, lat: np.ndarray, cumulative: np.ndarray, distance: float
) -> tuple[float, float]:
    """The point at `distance` metres along the segment, on the geodesic of its edge, in
    degrees: the reference for checking where a boundary was placed."""
    i = int(np.clip(np.searchsorted(cumulative, distance, side="right") - 1, 0, len(lon) - 2))
    line = _GEODESIC.InverseLine(  # pyright: ignore[reportUnknownMemberType]
        float(lat[i]), float(lon[i]), float(lat[i + 1]), float(lon[i + 1])
    )
    point = line.Position(distance - float(cumulative[i]))  # pyright: ignore[reportUnknownMemberType]
    return float(point["lon2"]), float(point["lat2"])


def _distance(a: Any, b: Any) -> float:
    """The distance between two points in the plane, by our norm."""
    return float(ieeemath.norm(float(a[0]) - float(b[0]), float(a[1]) - float(b[1])))


@dataclass
class Placement:
    """A line with its boundaries placed: new coordinates, the vertex of each fraction,
    how many boundaries took an existing vertex and how many were inserted."""

    coords: np.ndarray
    vertex: dict[float, int]
    snapped: int
    inserted: int


def place_boundaries(
    coords: np.ndarray, cumulative: np.ndarray, fractions: list[float], snap: float
) -> Placement:
    """Place each fraction of the line's length on it, by cumulative length; a point within
    `snap` metres of an existing vertex takes that vertex, otherwise it is inserted.
    `coords` are in projected metres, one row per vertex."""
    n = len(coords)
    total = float(cumulative[-1]) if n else 0.0
    found: dict[float, int] = {}
    inserts: list[tuple[int, float, float, float, float]] = []  # edge, t, x, y, fraction
    alias: dict[float, float] = {}  # a fraction placed on the point of another
    snapped = 0
    for fraction in sorted(set(fractions)):
        if n < 2 or total <= 0.0:
            found[fraction] = 0 if fraction <= 0.5 else n - 1
            snapped += 1
            continue
        distance = fraction * total
        i = int(np.clip(np.searchsorted(cumulative, distance, side="right") - 1, 0, n - 2))
        length = float(cumulative[i + 1] - cumulative[i])
        t = (distance - float(cumulative[i])) / length if length > 0 else 0.0
        t = min(max(t, 0.0), 1.0)
        point = coords[i] + t * (coords[i + 1] - coords[i])
        if _distance(point, coords[i]) <= snap:
            found[fraction] = i
            snapped += 1
        elif _distance(point, coords[i + 1]) <= snap:
            found[fraction] = i + 1
            snapped += 1
        elif inserts and inserts[-1][0] == i and _distance(point, inserts[-1][2:4]) <= snap:
            # within reach of the boundary inserted just before it: the same vertex
            alias[fraction] = inserts[-1][4]
            snapped += 1
        else:
            inserts.append((i, t, float(point[0]), float(point[1]), fraction))
    if not inserts:
        return Placement(coords, found, snapped, 0)  # aliases need an insert, so none here
    inserts.sort()
    edges = np.array([e for e, *_ in inserts], dtype=np.int64)
    # each original vertex moves by the number of points inserted on edges before it
    shift = np.searchsorted(edges, np.arange(n), side="left")
    new_index = np.arange(n) + shift
    out = np.zeros((n + len(inserts), 2), dtype=np.float64)
    out[new_index] = coords
    for rank, (edge, _t, x, y, fraction) in enumerate(inserts):
        position = edge + 1 + rank  # after vertex `edge` and the points inserted before it
        out[position] = (x, y)
        found[fraction] = position
    inserted = {f for *_, f in inserts}
    for fraction, vertex in list(found.items()):
        if fraction not in inserted:
            found[fraction] = int(new_index[vertex])
    for fraction, other in alias.items():
        found[fraction] = found[other]
    return Placement(out, found, snapped, len(inserts))


def spans_of(
    rules: list[Rule], placement: Placement, vertices: int
) -> tuple[list[tuple[int, int, int, int]], int]:
    """The spans (kind, value, first vertex, last vertex) of placed rules, and the number of
    rules whose two boundaries fell on one vertex (dropped: no length)."""
    spans: list[tuple[int, int, int, int]] = []
    empty = 0
    for rule in rules:
        if rule.between is None:
            first, last = 0, vertices - 1
        else:
            first = placement.vertex[rule.between[0]]
            last = placement.vertex[rule.between[1]]
        if first >= last:
            empty += 1
            continue
        spans.append((rule.kind, rule.value, first, last))
    return spans, empty


# ------------------------------------------------------------------------------ clipping


def clip_line(
    coords: np.ndarray, extent: tuple[float, float, float, float]
) -> list[tuple[np.ndarray, np.ndarray]]:
    """The parts of a line inside the extent (west, south, east, north in metres), each
    with the position of every vertex on the original line: an original vertex at its
    index, a point where the line crosses the extent's edge at its edge index plus the
    fraction along the edge."""
    west, south, east, north = extent
    x, y = coords[:, 0], coords[:, 1]
    if np.all((x >= west) & (x <= east) & (y >= south) & (y <= north)):
        return [(coords, np.arange(len(coords), dtype=np.float64))]
    parts: list[tuple[np.ndarray, np.ndarray]] = []
    points: list[tuple[float, float]] = []
    positions: list[float] = []

    def close() -> None:
        if len(points) >= 2 and positions[-1] > positions[0]:
            parts.append((np.array(points, dtype=np.float64), np.array(positions)))
        points.clear()
        positions.clear()

    for i in range(len(coords) - 1):
        x0, y0 = float(x[i]), float(y[i])
        dx, dy = float(x[i + 1]) - x0, float(y[i + 1]) - y0
        t0, t1 = 0.0, 1.0
        visible = True
        for p, q in ((-dx, x0 - west), (dx, east - x0), (-dy, y0 - south), (dy, north - y0)):
            if p == 0:
                if q < 0:
                    visible = False
                    break
                continue
            r = q / p
            if p < 0:
                t0 = max(t0, r)
            else:
                t1 = min(t1, r)
            if t0 > t1:
                visible = False
                break
        if not visible:
            close()
            continue
        if t0 > 0.0 or not points:
            if t0 > 0.0:
                close()
            points.append((x0 + t0 * dx, y0 + t0 * dy))
            positions.append(i + t0)
        points.append(
            (x0 + t1 * dx, y0 + t1 * dy) if t1 < 1.0 else (float(x[i + 1]), float(y[i + 1]))
        )
        positions.append(i + t1)
        if t1 < 1.0:
            close()
    close()
    return parts


def trim_spans(
    spans: list[tuple[int, int, int, int]], parts: list[np.ndarray]
) -> tuple[list[tuple[int, int, int, int]], int]:
    """Spans over original vertex indices to spans over the vertices of the clipped parts,
    counted over the feature's vertices part after part. A span reaching into several parts
    becomes one span per part. Returns the spans and the number left with no length."""
    out: list[tuple[int, int, int, int]] = []
    dropped = 0
    offset = 0
    pieces: dict[int, int] = {}
    for positions in parts:
        for number, (kind, value, first, last) in enumerate(spans):
            inside = np.flatnonzero((positions >= first) & (positions <= last))
            if len(inside) >= 2:
                out.append((kind, value, offset + int(inside[0]), offset + int(inside[-1])))
                pieces[number] = pieces.get(number, 0) + 1
        offset += len(positions)
    dropped = sum(1 for number in range(len(spans)) if number not in pieces)
    return out, dropped
