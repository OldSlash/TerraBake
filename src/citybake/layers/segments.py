"""The segment layer: Overture road and rail segments to the city file's `segments` layer.

Kept: roads and rail of the classes set in the settings; ferry routes (subtype water) are
dropped. Every segment stays one feature: what changes along it (bridge, tunnel, indoor and
covered flags, drawing levels, widths) becomes spans between marked vertices
(`citybake.spans`). Flags come from `road_flags` for roads and from `rail_flags` for rail.
Every vertex gets a height (`citybake.heights`) and every road a one-way flag. The steps,
in order: decode, project, place span boundaries, set heights on the whole segments, clip
at the map box (trimming the spans, interpolating heights), simplify between marked
vertices, round, clean (marked vertices kept), validate.

Most segments have no rules and lie inside the box; they pass every step as whole arrays.
Only segments with rules or crossing the box edge are handled one by one.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import shapely

from citybake import ieeemath
from citybake.geometry import (
    DROP_OUTSIDE,
    DROP_WRONG_TYPE,
    LINESTRING,
    FlatGeometry,
    clean_with_index,
    densify_coords,
    offsets_from_counts,
    ranges,
    round_half_away,
)
from citybake.heights import (
    HeightLine,
    clearance_of,
    connectors_of,
    grade_of,
    is_one_way,
    set_heights,
    thickness_of,
)
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.buildings import vertex_figures
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.spans import (
    SPAN_NAMES,
    SPAN_TUNNEL,
    Placement,
    RuleCounts,
    clip_line,
    cumulative_geodesic,
    exact_position,
    geodesic_lengths,
    has_flag,
    place_boundaries,
    rules_of,
    spans_of,
    trim_spans,
)
from citybake.timing import StepTimer
from citymap import ListValues
from citymap.schema import RAIL_CLASSES, ROAD_CLASSES, SPAN_FIELDS, SUBCLASSES

NAME = "segments"
CODE = 2
RAW_TYPE = "segment"
COLUMNS = (
    "id",
    "geometry_wkb",
    "subtype",
    "class",
    "subclass",
    "road_flags_json",
    "rail_flags_json",
    "level_rules_json",
    "width_rules_json",
    "connectors_json",
    "access_restrictions_json",
    "sources",
)

DROP_FERRY = "ferry route"
DROP_CLASS = "class not baked"
DROP_SHORT = "no length after rounding"
DROP_REASONS = (DROP_FERRY, DROP_CLASS, DROP_WRONG_TYPE, DROP_OUTSIDE, DROP_SHORT)

KIND_ROAD, KIND_RAIL = 1, 2
ROAD_CODES = {name: code for code, name in ROAD_CLASSES.items()}
RAIL_CODES = {name: code for code, name in RAIL_CLASSES.items()}
SUBCLASS_CODES = {name: code for code, name in SUBCLASSES.items()}

# One segment in this many of those with placed boundaries has every boundary checked
# against its exact geodesic position (geographiclib is slow in Python).
CHECK_EVERY = 5

Span = tuple[int, int, int, int]  # kind, value, first vertex, last vertex


@dataclass
class _Lines:
    """Kept segments as parts in metres, with spans over each feature's vertices."""

    part_coords: list[np.ndarray] = field(default_factory=list)
    part_feature: list[int] = field(default_factory=list)
    part_z: list[np.ndarray] = field(default_factory=list)  # heights in metres per vertex
    spans: list[tuple[int, Span]] = field(default_factory=list)  # feature, span
    # boundaries to check: feature, vertex over the feature's vertices, exact x and y
    checks: list[tuple[int, int, float, float]] = field(default_factory=list)
    source: list[int] = field(default_factory=list)  # per feature: its candidate number


def class_code(name: object, kind: int) -> int | None:
    """The class code of a class name, 0 for a missing class, None outside the table."""
    if not isinstance(name, str):
        return 0
    return (ROAD_CODES if kind == KIND_ROAD else RAIL_CODES).get(name)


def subclass_code(name: object, road_flags: str | None) -> tuple[int, str]:
    """The subclass code and where it came from: the subclass, the `is_link` flag of a
    segment without a subclass, none, or a name outside the table."""
    if isinstance(name, str):
        code = SUBCLASS_CODES.get(name)
        return (0, "outside the table") if code is None else (code, "subclass")
    if has_flag(road_flags, "is_link"):
        return SUBCLASS_CODES["link"], "is_link flag"
    return 0, "none"


def _with_ends(placement: Placement) -> Placement:
    """Fractions 0 and 1 are the line's ends; they are never placed as boundaries."""
    placement.vertex = {**placement.vertex, 0.0: 0, 1.0: len(placement.coords) - 1}
    return placement


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    read = raw.rows
    dropped: Counter[str] = Counter()
    unit = settings.unit_m
    s = settings.segments
    with timer.step("filter"):
        subtype = raw.text("subtype")
        names = raw.text("class")
        ferry = subtype == "water"
        road = subtype == "road"
        rail = subtype == "rail"
        wanted = {
            KIND_ROAD: set(ROAD_CLASSES.values() if s.road_classes is None else s.road_classes),
            KIND_RAIL: set(RAIL_CLASSES.values() if s.rail_classes is None else s.rail_classes),
        }

        def baked(name: object, kind: int) -> bool:
            code = class_code(name, kind)
            table = ROAD_CLASSES if kind == KIND_ROAD else RAIL_CLASSES
            return table[code or 0] in wanted[kind]

        keep = np.array(
            [
                (r and baked(c, KIND_ROAD)) or (t and baked(c, KIND_RAIL))
                for r, t, c in zip(road, rail, names, strict=True)
            ],
            dtype=bool,
        )
        dropped[DROP_FERRY] = int(ferry.sum())
        dropped[DROP_WRONG_TYPE] = int((~ferry & ~road & ~rail).sum())
        dropped[DROP_CLASS] = int(((road | rail) & ~keep).sum())
        candidates = np.flatnonzero(keep)
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb")[candidates])
        is_line = shapely.get_type_id(geometries) == LINESTRING
        is_line &= shapely.get_num_coordinates(geometries) >= 2
        dropped[DROP_WRONG_TYPE] += int((~is_line).sum())
        candidates = candidates[is_line]
        lonlat, coord_line = shapely.get_coordinates(geometries[is_line], return_index=True)
        line_offsets = offsets_from_counts(np.bincount(coord_line, minlength=len(candidates)))
    with timer.step("densify"):
        lonlat, line_offsets = densify_coords(lonlat, line_offsets)
        coord_line = np.repeat(np.arange(len(candidates)), np.diff(line_offsets))
    with timer.step("project"):
        metres = projection.forward_coords(lonlat)
    kinds = np.where(subtype[candidates] == "rail", KIND_RAIL, KIND_ROAD)
    flags = np.where(
        kinds == KIND_RAIL,
        raw.text("rail_flags_json")[candidates],
        raw.text("road_flags_json")[candidates],
    )
    levels = raw.text("level_rules_json")[candidates]
    widths = raw.text("width_rules_json")[candidates]
    counts: Counter[str] = Counter()
    rule_counts = RuleCounts()

    # ------------------------------------------------------------------- span boundaries
    placed: dict[int, Placement] = {}
    spans_by_line: dict[int, list[Span]] = {}
    checks_by_line: dict[int, list[tuple[int, float, float]]] = {}
    with timer.step("spans"):
        with_rules = np.flatnonzero(
            np.array(
                [
                    f is not None or lv is not None or w is not None
                    for f, lv, w in zip(flags, levels, widths, strict=True)
                ],
                dtype=bool,
            )
        )
        placed_count = 0
        for i in with_rules.tolist():
            rules = rules_of(flags[i], levels[i], widths[i], rule_counts)
            if not rules:
                continue
            a, b = int(line_offsets[i]), int(line_offsets[i + 1])
            coords = metres[a:b]
            fractions = sorted({f for r in rules if r.between for f in r.between} - {0.0, 1.0})
            if fractions:
                lon, lat = lonlat[a:b, 0], lonlat[a:b, 1]
                placement = place_boundaries(coords, cumulative_geodesic(lon, lat), fractions, unit)
                counts["boundaries on a vertex"] += placement.snapped
                counts["boundaries inserted"] += placement.inserted
                if placed_count % CHECK_EVERY == 0:
                    exact_cumulative = np.concatenate(
                        [[0.0], np.cumsum(geodesic_lengths(lon, lat))]
                    )
                    total = float(exact_cumulative[-1])
                    found = []
                    for f in fractions:
                        lon_e, lat_e = exact_position(lon, lat, exact_cumulative, f * total)
                        ex, ey = projection.forward(np.array(lon_e), np.array(lat_e))
                        found.append((placement.vertex[f], float(ex), float(ey)))
                    checks_by_line[i] = found
                placed_count += 1
            else:
                placement = Placement(coords, {}, 0, 0)
            spans, empty = spans_of(rules, _with_ends(placement), len(placement.coords))
            counts["spans dropped: no length"] += empty
            if placement.inserted:
                placed[i] = placement
            if spans:
                spans_by_line[i] = spans

    # -------------------------------------------------------------------------- heights
    hs = settings.heights
    class_of = names[candidates]
    subclass_of = raw.text("subclass")[candidates]
    connectors_text = raw.text("connectors_json")[candidates]
    with timer.step("heights"):
        height_lines: list[HeightLine] = []
        for i in range(len(candidates)):
            a, b = int(line_offsets[i]), int(line_offsets[i + 1])
            rail_line = bool(kinds[i] == KIND_RAIL)
            cls = class_of[i] if isinstance(class_of[i], str) else None
            sub_name = subclass_of[i] if isinstance(subclass_of[i], str) else None
            if sub_name is None and not rail_line and has_flag(flags[i], "is_link"):
                sub_name = "link"
            height_lines.append(
                HeightLine(
                    coords=placed[i].coords if i in placed else metres[a:b],
                    spans=spans_by_line.get(i, []),
                    grade=grade_of(rail_line, cls, sub_name, hs),
                    thickness=thickness_of(rail_line, cls, hs),
                    clearance=clearance_of(rail_line, cls, hs),
                    connectors=connectors_of(connectors_text[i]),
                    steps=not rail_line and cls == "steps",
                )
            )
        heights = set_heights(height_lines, hs)
        line_coords = heights.coords
        line_z = heights.z
        spans_by_line = {i: spans for i, spans in enumerate(heights.spans) if spans}
        checks_by_line = {
            i: [(int(heights.new_index[i][v]), ex, ey) for v, ex, ey in found]
            for i, found in checks_by_line.items()
        }

    # ------------------------------------------------------------------------- clipping
    lines = _Lines()
    with timer.step("clip"):
        west, south, east, north = projection.extent
        inside_vertex = (
            (metres[:, 0] >= west)
            & (metres[:, 0] <= east)
            & (metres[:, 1] >= south)
            & (metres[:, 1] <= north)
        )
        outside_count = np.bincount(coord_line, weights=~inside_vertex, minlength=len(candidates))
        for i in range(len(candidates)):
            coords = line_coords[i]
            z = line_z[i]
            spans = spans_by_line.get(i, [])
            checks = checks_by_line.get(i, [])
            feature = len(lines.source)
            if outside_count[i] == 0:
                lines.part_coords.append(coords)
                lines.part_z.append(z)
                lines.part_feature.append(feature)
                lines.spans += [(feature, span) for span in spans]
                lines.checks += [(feature, v, ex, ey) for v, ex, ey in checks]
                lines.source.append(i)
                continue
            parts = clip_line(coords, projection.extent)
            if not parts:
                dropped[DROP_OUTSIDE] += 1
                continue
            positions = [p for _, p in parts]
            trimmed, gone = trim_spans(spans, positions)
            counts["spans dropped: outside the map box"] += gone
            joined = np.concatenate(positions)
            index = np.arange(len(coords), dtype=np.float64)
            for coords_part, positions_part in parts:
                lines.part_coords.append(coords_part)
                lines.part_z.append(np.interp(positions_part, index, z))
                lines.part_feature.append(feature)
            lines.spans += [(feature, span) for span in trimmed]
            for v, ex, ey in checks:
                hit = np.flatnonzero(joined == v)
                if len(hit):
                    lines.checks.append((feature, int(hit[0]), ex, ey))
            lines.source.append(i)

    geometry, span_lists, kept, fallbacks, errors, z_out = _finish(
        lines, settings.tolerance(NAME), unit, timer, counts
    )
    dropped[DROP_SHORT] = len(lines.source) - len(kept)
    rows = candidates[np.array(lines.source, dtype=np.int64)[kept]] if len(kept) else candidates[:0]
    geometry.source_index = rows
    geometry.fallbacks = fallbacks
    kind = kinds[np.array(lines.source, dtype=np.int64)[kept]] if len(kept) else kinds[:0]
    class_codes = np.zeros(len(rows), dtype=np.int64)
    subclass_codes = np.zeros(len(rows), dtype=np.int64)
    subclass_from: Counter[str] = Counter()
    class_names = raw.text("class")[rows]
    subclass_names = raw.text("subclass")[rows]
    road_flags = raw.text("road_flags_json")[rows]
    for n in range(len(rows)):
        code = class_code(class_names[n], int(kind[n]))
        if code is None:
            counts["class outside the table"] += 1
            code = 0
        class_codes[n] = code
        sub, origin = subclass_code(
            subclass_names[n], road_flags[n] if kind[n] == KIND_ROAD else None
        )
        subclass_codes[n] = sub
        subclass_from[origin] += 1
    by_class: dict[str, dict[str, int]] = {"road": {}, "rail": {}}
    for k, c in zip(kind.tolist(), class_codes.tolist(), strict=True):
        group, table = ("road", ROAD_CLASSES) if k == KIND_ROAD else ("rail", RAIL_CLASSES)
        by_class[group][table[c]] = by_class[group].get(table[c], 0) + 1
    all_kinds = (
        span_lists.values[0::SPAN_FIELDS] if len(span_lists.values) else np.zeros(0, np.int64)
    )
    errors_array = np.array(errors, dtype=np.float64)
    vertices_after = np.diff(geometry.vertex_offsets[geometry.part_offsets])
    kept_lines = np.array(lines.source, dtype=np.int64)[kept] if len(kept) else kept
    allowed = np.array([height_lines[i].grade for i in kept_lines.tolist()], dtype=np.float64)
    zs, has_heights = _heights_column(z_out, vertices_after)
    access = raw.text("access_restrictions_json")[rows]
    oneway = np.array(
        [k == KIND_ROAD and is_one_way(t) for k, t in zip(kind.tolist(), access, strict=True)],
        dtype=bool,
    )
    labels = [
        f"{'road' if k == KIND_ROAD else 'rail'}/"
        f"{(ROAD_CLASSES if k == KIND_ROAD else RAIL_CLASSES)[c]}"
        for k, c in zip(kind.tolist(), class_codes.tolist(), strict=True)
    ]
    height_figures = _height_figures(
        geometry,
        z_out,
        unit,
        allowed,
        labels,
        raw.text("id")[rows],
        has_heights,
        oneway,
        span_lists,
    )
    height_figures["counts"] = dict(sorted(heights.counts.items()))
    figures: dict[str, Any] = {
        "by_kind_and_class": {g: dict(sorted(v.items())) for g, v in by_class.items()},
        "spans": {name: int((all_kinds == code).sum()) for code, name in SPAN_NAMES.items()},
        "segments_with_spans": int((np.diff(span_lists.offsets) > 0).sum()),
        "boundaries": {
            "on_vertex": counts["boundaries on a vertex"],
            "inserted": counts["boundaries inserted"],
        },
        "spans_dropped": {
            "no length": counts["spans dropped: no length"],
            "outside the map box": counts["spans dropped: outside the map box"],
            "lost with a part": counts["spans dropped: lost with a part"],
        },
        "rules_not_used": {"malformed": rule_counts.malformed, "no length": rule_counts.empty},
        "with_several_parts": int((np.diff(geometry.part_offsets) > 1).sum()),
        "class_outside_table": counts["class outside the table"],
        "subclass_from": dict(sorted(subclass_from.items())),
        "kept_unsimplified": fallbacks,
        "placement_error_m": {
            "checked": len(errors_array),
            "max": round(float(errors_array.max()), 4) if len(errors_array) else 0.0,
            "p99": round(float(np.percentile(errors_array, 99)), 4) if len(errors_array) else 0.0,
            "bound": round(unit + 0.1, 4),
        },
        "vertices_per_segment": vertex_figures(vertices_after),
        "heights": height_figures,
    }
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={"class": class_codes, "subclass": subclass_codes, "oneway": oneway},
        read=read,
        dropped=dict(dropped),
        figures=figures,
        lists={"spans": span_lists, "zs": zs},
    )


def decimetres_array(metres: np.ndarray) -> np.ndarray:
    """Metres to whole decimetres, halves away from zero."""
    return (np.sign(metres) * np.floor(np.abs(metres) * 10.0 + 0.5)).astype(np.int64)


def _heights_column(z: np.ndarray, vertices: np.ndarray) -> tuple[ListValues, np.ndarray]:
    """The `zs` list column: per feature its heights in decimetres, or none when every
    height rounds to 0; and per feature whether it has heights."""
    dm = decimetres_array(z)
    feature = np.repeat(np.arange(len(vertices)), vertices)
    has = np.bincount(feature, weights=(dm != 0), minlength=len(vertices)) > 0
    counts = np.where(has, vertices, 0)
    return ListValues(offsets_from_counts(counts), dm[np.repeat(has, vertices)]), has


def _height_figures(
    geometry: FlatGeometry,
    z: np.ndarray,
    unit: float,
    allowed: np.ndarray,
    labels: list[str],
    ids: np.ndarray,
    has_heights: np.ndarray,
    oneway: np.ndarray,
    span_lists: ListValues,
) -> dict[str, Any]:
    """Segments with heights and one-way by class, grades by class before rounding over
    the edges outside tunnels (they are not drawn), and every such ramp steeper than its
    class allows (more than 2 % above it, room for the rounding of coordinates) with its
    segment's Overture id and its grade."""
    with_heights: Counter[str] = Counter()
    one_way: Counter[str] = Counter()
    for label, h, o in zip(labels, has_heights.tolist(), oneway.tolist(), strict=True):
        with_heights[label] += int(h)
        one_way[label] += int(o)
    grades: dict[str, list[float]] = {}
    forced: list[dict[str, Any]] = []
    x = geometry.x * unit
    y = geometry.y * unit
    for f in np.flatnonzero(has_heights).tolist():
        for p in range(int(geometry.part_offsets[f]), int(geometry.part_offsets[f + 1])):
            a, b = int(geometry.vertex_offsets[p]), int(geometry.vertex_offsets[p + 1])
            run = ieeemath.norm(np.diff(x[a:b]), np.diff(y[a:b]))
            rise = np.abs(np.diff(z[a:b]))
            moving = rise > 1e-6
            first = int(geometry.vertex_offsets[geometry.part_offsets[f]])
            for kind, _, v0, v1 in span_lists.of(f).reshape(-1, SPAN_FIELDS).tolist():
                if kind == SPAN_TUNNEL:
                    lo, hi = max(v0 - (a - first), 0), min(v1 - (a - first), len(moving))
                    moving[lo:hi] = False
            grade = np.where(run > 0, rise / np.where(run > 0, run, 1.0), np.inf)
            grades.setdefault(labels[f], []).extend(np.minimum(grade[moving], 1e3).tolist())
            steep = moving & (grade > allowed[f] * 1.02 + 1e-9)
            start = None
            for e, s in enumerate(steep.tolist() + [False]):
                if s and start is None:
                    start = e
                elif not s and start is not None:
                    worst = float(np.min([grade[start:e].max(), 1e3]))
                    forced.append({"id": str(ids[f]), "grade": round(worst, 4)})
                    start = None
    by_class = {
        label: {
            "max": round(max(values), 4),
            "p95": round(float(np.percentile(values, 95)), 4),
            "edges": len(values),
        }
        for label, values in sorted(grades.items())
        if values
    }
    return {
        "segments_with_heights": dict(sorted((k, v) for k, v in with_heights.items() if v)),
        "one_way": dict(sorted((k, v) for k, v in one_way.items() if v)),
        "grades_by_class": by_class,
        "ramps_steeper_than_allowed": len(forced),
        "steeper_ramps": forced,
    }


def _simplify_keep(
    coords: np.ndarray, offsets: np.ndarray, protected: np.ndarray, tolerance: float
) -> np.ndarray:
    """Douglas-Peucker on every stretch between protected vertices of every part, all at
    once: each vertex carries its index as Z, which the simplifier keeps. Returns the mask
    of the vertices kept. Part ends must be protected."""
    keep = protected.copy()
    if tolerance <= 0 or len(coords) == 0:
        keep[:] = True
        return keep
    marks = np.flatnonzero(protected)
    part_of = np.searchsorted(offsets, marks, side="right") - 1
    same = part_of[1:] == part_of[:-1]
    starts, ends = marks[:-1][same], marks[1:][same]
    inner = ends - starts >= 2
    starts, ends = starts[inner], ends[inner]
    if len(starts) == 0:
        return keep
    counts = ends - starts + 1
    index = ranges(starts, counts)
    stretch = np.repeat(np.arange(len(starts)), counts)
    xyz = np.column_stack([coords[index], index.astype(np.float64)])
    simplified = shapely.simplify(
        shapely.linestrings(xyz, indices=stretch), tolerance, preserve_topology=False
    )
    keep[shapely.get_coordinates(simplified, include_z=True)[:, 2].astype(np.int64)] = True
    return keep


def _form(
    coords: np.ndarray, offsets: np.ndarray, mask: np.ndarray, protected: np.ndarray, unit: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """The masked vertices rounded and cleaned: x, y, part offsets, the input index of each
    vertex, and per part whether it still has a length."""
    index = np.flatnonzero(mask)
    parts = len(offsets) - 1
    counts = np.bincount(np.searchsorted(offsets, index, side="right") - 1, minlength=parts)
    x = round_half_away(coords[index, 0], unit)
    y = round_half_away(coords[index, 1], unit)
    x, y, part_offsets, _, kept = clean_with_index(
        x, y, offsets_from_counts(counts), closed=False, protected=protected[index]
    )
    sizes = np.diff(part_offsets)
    ok = sizes >= 2
    first = part_offsets[:-1][ok]
    last = part_offsets[1:][ok] - 1
    ok[ok] = (x[first] != x[last]) | (y[first] != y[last]) | (sizes[ok] > 2)
    return x, y, part_offsets, index[kept], ok


def _slope_changes(coords: np.ndarray, z: np.ndarray, offsets: np.ndarray) -> np.ndarray:
    """Vertices where the grade changes (a ramp starts or ends, a deck begins): they are
    kept through simplification, so that heights stay linear between kept vertices."""
    out = np.zeros(len(coords), dtype=bool)
    if len(coords) < 3:
        return out
    run = ieeemath.norm(*np.diff(coords, axis=0).T)
    slope = np.where(run > 0, np.diff(z) / np.where(run > 0, run, 1.0), 0.0)
    inner = np.ones(len(coords), dtype=bool)
    inner[offsets[:-1]] = False
    inner[offsets[1:] - 1] = False
    v = np.flatnonzero(inner)
    out[v] = np.abs(slope[v] - slope[v - 1]) > 1e-4
    return out


def _finish(
    lines: _Lines, tolerance: float, unit: float, timer: StepTimer, counts: Counter[str]
) -> tuple[FlatGeometry, ListValues, np.ndarray, int, list[float], np.ndarray]:
    """Simplify, round, clean and validate every line, mapping span vertices, heights and
    checked boundaries through each step. Returns the geometry, the spans as a list column,
    the number of each kept feature among `lines.source`, the features kept unsimplified,
    the distance of every checked boundary from its exact position, and the height in
    metres of every output vertex."""
    features = len(lines.source)
    if not lines.part_coords:
        empty = FlatGeometry(
            source_index=np.zeros(0, np.int64),
            part_offsets=np.zeros(1, np.int64),
            vertex_offsets=np.zeros(1, np.int64),
            x=np.zeros(0, np.int64),
            y=np.zeros(0, np.int64),
            roles=np.zeros(0, np.uint8),
        )
        return (
            empty,
            ListValues(np.zeros(1, np.int64), np.zeros(0, np.int64)),
            np.zeros(0, np.int64),
            0,
            [],
            np.zeros(0, np.float64),
        )
    coords = np.concatenate(lines.part_coords)
    z_all = np.concatenate(lines.part_z)
    part_feature = np.array(lines.part_feature, dtype=np.int64)
    offsets = offsets_from_counts(np.array([len(c) for c in lines.part_coords], dtype=np.int64))
    first_part = np.searchsorted(part_feature, np.arange(features + 1), side="left")
    vertex0 = offsets[first_part]  # per feature (and one past the last): its first vertex
    span_feature = np.array([f for f, _ in lines.spans], dtype=np.int64)
    span_rows = np.array([s for _, s in lines.spans], dtype=np.int64).reshape(-1, SPAN_FIELDS)
    check_feature = np.array([c[0] for c in lines.checks], dtype=np.int64)
    check_vertex = np.array([c[1] for c in lines.checks], dtype=np.int64)
    protected = np.zeros(len(coords), dtype=bool)
    protected[offsets[:-1]] = True
    protected[offsets[1:] - 1] = True
    if len(span_rows):
        protected[vertex0[span_feature] + span_rows[:, 2]] = True
        protected[vertex0[span_feature] + span_rows[:, 3]] = True
    if len(check_vertex):
        protected[vertex0[check_feature] + check_vertex] = True
    protected |= _slope_changes(coords, z_all, offsets)
    with timer.step("simplify"):
        keep = _simplify_keep(coords, offsets, protected, tolerance)
    with timer.step("round"):
        simplified = _form(coords, offsets, keep, protected, unit)
        plain = _form(coords, offsets, np.ones(len(coords), dtype=bool), protected, unit)
    with timer.step("validate"):
        ok_simplified = np.bincount(part_feature, weights=simplified[4], minlength=features)
        ok_plain = np.bincount(part_feature, weights=plain[4], minlength=features)
        use_plain = ok_plain > ok_simplified
        part_plain = use_plain[part_feature]
        part_ok = np.where(part_plain, plain[4], simplified[4])
        # gather the chosen form of every good part, in part order
        shift = len(simplified[0])
        all_x = np.concatenate([simplified[0], plain[0]])
        all_y = np.concatenate([simplified[1], plain[1]])
        all_source = np.concatenate([simplified[3], plain[3]])
        starts = np.where(part_plain, plain[2][:-1] + shift, simplified[2][:-1])
        sizes = np.where(part_plain, np.diff(plain[2]), np.diff(simplified[2]))
        good = np.flatnonzero(part_ok)
        gathered = ranges(starts[good], sizes[good])
        x, y, source = all_x[gathered], all_y[gathered], all_source[gathered]
        good_feature = part_feature[good]
        kept_parts = np.bincount(good_feature, minlength=features)
        kept = np.flatnonzero(kept_parts > 0)
        new_number = np.full(features, -1, dtype=np.int64)
        new_number[kept] = np.arange(len(kept))
        vertex_offsets = offsets_from_counts(sizes[good])
        part_offsets = offsets_from_counts(kept_parts[kept])
        # position of every output vertex within its feature, and of every input vertex
        out_feature = np.repeat(good_feature, sizes[good])
        feature_start = vertex_offsets[part_offsets[:-1]]
        position = np.arange(len(x)) - feature_start[new_number[out_feature]]
        where = np.full(len(coords), -1, dtype=np.int64)
        where[source] = position
    spans_out = np.zeros((0, SPAN_FIELDS), dtype=np.int64)
    span_new_feature = np.zeros(0, dtype=np.int64)
    if len(span_rows):
        a = where[vertex0[span_feature] + span_rows[:, 2]]
        b = where[vertex0[span_feature] + span_rows[:, 3]]
        alive = (new_number[span_feature] >= 0) & (a >= 0) & (b >= 0) & (a < b)
        counts["spans dropped: lost with a part"] += int((~alive).sum())
        spans_out = np.column_stack([span_rows[alive, 0], span_rows[alive, 1], a[alive], b[alive]])
        span_new_feature = new_number[span_feature[alive]]
    order = np.argsort(span_new_feature, kind="stable")
    span_values = ListValues(
        offsets=offsets_from_counts(
            SPAN_FIELDS * np.bincount(span_new_feature, minlength=len(kept)).astype(np.int64)
        ),
        values=spans_out[order].reshape(-1).astype(np.int64),
    )
    errors: list[float] = []
    if len(check_vertex):
        p = where[vertex0[check_feature] + check_vertex]
        live = (p >= 0) & (new_number[check_feature] >= 0)
        out = feature_start[new_number[check_feature[live]]] + p[live]
        ex = np.array([c[2] for c in lines.checks])[live]
        ey = np.array([c[3] for c in lines.checks])[live]
        errors = ieeemath.norm(x[out] * unit - ex, y[out] * unit - ey).tolist()
    geometry = FlatGeometry(
        source_index=kept,
        part_offsets=part_offsets,
        vertex_offsets=vertex_offsets,
        x=x.astype(np.int64),
        y=y.astype(np.int64),
        roles=np.zeros(len(good), dtype=np.uint8),
    )
    return geometry, span_values, kept, int(use_plain[kept].sum()), errors, z_all[source]


def placement_bound(unit: float) -> float:
    """The largest distance a boundary may lie from its exact position: one coordinate unit
    (the snapping radius) plus 0.1 m."""
    return unit + 0.1
