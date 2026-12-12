"""The segment layer: Overture road and rail segments to the city file's `segments` layer.

Kept: roads and rail of the classes set in the settings; ferry routes (subtype water) are
dropped. Every segment stays one feature: what changes along it (bridge, tunnel, indoor and
covered flags, drawing levels, widths) becomes spans between marked vertices
(`citybake.spans`). Flags come from `road_flags` for roads and from `rail_flags` for rail.
Every vertex gets a height (`citybake.heights`) and every road a one-way flag. The steps,
in order: decode, densify, project, place span boundaries, set heights on the whole network
given, filter, then simplify between marked vertices, round, clean (marked vertices kept) and
validate each whole segment. No segment is clipped: the tiles cut them
(`citybake.tiles.cut`).

Heights are set on every segment given, the network a chunk reads around its tiles. A
segment whose box lies wholly outside the projection's extent (the chunk's tiles), more than
a metre away, is part of that network only: it is not finished, since no tile of the chunk
can hold a piece of it.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import shapely

from citybake import ieeemath
from citybake.figures import ERRORS, GRADES, Items, Values, counts
from citybake.geometry import (
    DROP_WRONG_TYPE,
    LINESTRING,
    FlatGeometry,
    clean_with_index,
    densify_coords,
    offsets_from_counts,
    ranges,
    round_half_away,
)
from citybake.graph import NODE_KEY, NODE_VERTEX, NodeKeys, node_keys
from citybake.heights import (
    HeightLine,
    clearance_of,
    connectors_of,
    grade_of,
    is_one_way,
    set_heights,
    thickness_of,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.spans import (
    SPAN_NAMES,
    SPAN_TUNNEL,
    Placement,
    RuleCounts,
    cumulative_geodesic,
    exact_position,
    geodesic_lengths,
    has_flag,
    place_boundaries,
    rules_of,
    spans_of,
)
from citybake.tiles.cut import line_key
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
DROP_REASONS = (DROP_FERRY, DROP_CLASS, DROP_WRONG_TYPE, DROP_SHORT)

KIND_ROAD, KIND_RAIL = 1, 2
ROAD_CODES = {name: code for code, name in ROAD_CLASSES.items()}
RAIL_CODES = {name: code for code, name in RAIL_CLASSES.items()}
SUBCLASS_CODES = {name: code for code, name in SUBCLASSES.items()}

# One segment in this many of those with placed boundaries has every boundary checked
# against its exact geodesic position (geographiclib is slow in Python).
CHECK_EVERY = 5
# a segment this far outside the extent, in metres, cannot reach it after rounding
OUTSIDE_PAD_M = 1.0

Span = tuple[int, int, int, int]  # kind, value, first vertex, last vertex


@dataclass
class _Lines:
    """Kept segments as parts in metres, with spans over each feature's vertices."""

    part_coords: list[np.ndarray] = field(default_factory=list)
    part_feature: list[int] = field(default_factory=list)
    part_z: list[np.ndarray] = field(default_factory=list)  # heights in metres per vertex
    # per vertex its position along the segment as projected, before heights and simplification
    part_along: list[np.ndarray] = field(default_factory=list)
    spans: list[tuple[int, Span]] = field(default_factory=list)  # feature, span
    # boundaries to check: feature, vertex over the feature's vertices, exact x and y
    checks: list[tuple[int, int, float, float]] = field(default_factory=list)
    source: list[int] = field(default_factory=list)  # per feature: its candidate number
    # with the graph: feature, vertex over the feature's vertices, node key (signed), and the
    # distance in metres from the connector's stated position to its vertex
    nodes: list[tuple[int, int, int, float]] = field(default_factory=list)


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
    reasons = np.full(raw.rows, KEPT, dtype=object)
    unit = settings.unit_m
    s = settings.segments
    with timer.step("decode"):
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
        reasons[ferry] = DROP_FERRY
        reasons[~ferry & ~road & ~rail] = DROP_WRONG_TYPE
        reasons[(road | rail) & ~keep] = DROP_CLASS
        candidates = np.flatnonzero(keep)
        geometries = shapely.from_wkb(raw.column("geometry_wkb")[candidates])
        is_line = shapely.get_type_id(geometries) == LINESTRING
        is_line &= shapely.get_num_coordinates(geometries) >= 2
        reasons[candidates[~is_line]] = DROP_WRONG_TYPE
        candidates = candidates[is_line]
        lonlat, coord_line = shapely.get_coordinates(geometries[is_line], return_index=True)
        line_offsets = offsets_from_counts(np.bincount(coord_line, minlength=len(candidates)))
    with timer.step("densify"):
        lonlat, line_offsets = densify_coords(lonlat, line_offsets)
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
    count = len(candidates)
    on_vertex = np.zeros(count, dtype=np.int64)
    inserted = np.zeros(count, dtype=np.int64)
    spans_no_length = np.zeros(count, dtype=np.int64)
    malformed = np.zeros(count, dtype=np.int64)
    no_length_rules = np.zeros(count, dtype=np.int64)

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
            rule_counts = RuleCounts()
            rules = rules_of(flags[i], levels[i], widths[i], rule_counts)
            malformed[i] = rule_counts.malformed
            no_length_rules[i] = rule_counts.empty
            if not rules:
                continue
            a, b = int(line_offsets[i]), int(line_offsets[i + 1])
            coords = metres[a:b]
            fractions = sorted({f for r in rules if r.between for f in r.between} - {0.0, 1.0})
            if fractions:
                lon, lat = lonlat[a:b, 0], lonlat[a:b, 1]
                placement = place_boundaries(coords, cumulative_geodesic(lon, lat), fractions, unit)
                on_vertex[i] = placement.snapped
                inserted[i] = placement.inserted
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
            spans_no_length[i] = empty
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
        for i in range(count):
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
        line_along = heights.along
        spans_by_line = {i: spans for i, spans in enumerate(heights.spans) if spans}
        graph_on = s.graph
        keys = node_keys(heights.connectors, line_key) if graph_on else NodeKeys()
        checks_by_line = {
            i: [(int(heights.new_index[i][v]), ex, ey) for v, ex, ey in found]
            for i, found in checks_by_line.items()
        }

    # --------------------------------------------- the segments the extent's tiles can hold
    lines = _Lines()
    with timer.step("filter"):
        west, south, east, north = projection.extent
        for i in range(count):
            coords = line_coords[i]
            if (
                float(coords[:, 0].max()) < west - OUTSIDE_PAD_M
                or float(coords[:, 0].min()) > east + OUTSIDE_PAD_M
                or float(coords[:, 1].max()) < south - OUTSIDE_PAD_M
                or float(coords[:, 1].min()) > north + OUTSIDE_PAD_M
            ):
                continue  # part of the network only
            feature = len(lines.source)
            lines.part_coords.append(coords)
            lines.part_z.append(line_z[i])
            lines.part_along.append(line_along[i])
            lines.part_feature.append(feature)
            lines.spans += [(feature, span) for span in spans_by_line.get(i, [])]
            lines.checks += [(feature, v, ex, ey) for v, ex, ey in checks_by_line.get(i, [])]
            if graph_on:
                lines.nodes += [
                    (feature, v, keys.of_id[cid], off) for cid, v, off in heights.connectors[i]
                ]
            lines.source.append(i)

    finished = _finish(
        lines, settings.tolerance(NAME), unit, timer, graph_on, settings.heights.reach_m
    )
    geometry, span_lists, kept = finished.geometry, finished.spans, finished.kept
    given = np.array(lines.source, dtype=np.int64)
    short = np.ones(len(given), dtype=bool)
    short[kept] = False
    reasons[candidates[given[short]]] = DROP_SHORT
    line_of = given[kept] if len(kept) else given[:0]  # per feature: its candidate number
    rows = candidates[line_of]
    geometry.source_index = rows
    geometry.fallbacks = int(finished.plain.sum())
    kind = kinds[line_of]
    class_codes = np.zeros(len(rows), dtype=np.int64)
    subclass_codes = np.zeros(len(rows), dtype=np.int64)
    outside_table = np.zeros(len(rows), dtype=bool)
    subclass_from: list[str] = []
    class_names = raw.text("class")[rows]
    subclass_names = raw.text("subclass")[rows]
    road_flags = raw.text("road_flags_json")[rows]
    for n in range(len(rows)):
        code = class_code(class_names[n], int(kind[n]))
        if code is None:
            outside_table[n] = True
            code = 0
        class_codes[n] = code
        sub, origin = subclass_code(
            subclass_names[n], road_flags[n] if kind[n] == KIND_ROAD else None
        )
        subclass_codes[n] = sub
        subclass_from.append(origin)
    vertices_after = np.diff(geometry.vertex_offsets[geometry.part_offsets])
    allowed = np.array([height_lines[i].grade for i in line_of.tolist()], dtype=np.float64)
    zs, has_heights = _heights_column(finished.z, vertices_after)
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
    ids = raw.text("id")[rows]
    span_kinds = [span_lists.of(f)[0::SPAN_FIELDS].tolist() for f in range(geometry.feature_count)]
    parts = np.diff(geometry.part_offsets)
    by_line = {
        "on_vertex": on_vertex[line_of],
        "inserted": inserted[line_of],
        "no_length": spans_no_length[line_of],
        "malformed": malformed[line_of],
        "rules_no_length": no_length_rules[line_of],
    }

    summarise = Figures(
        _segment_figures,
        {
            "labels": labels,
            "span_kinds": span_kinds,
            "by_line": by_line,
            "spans_lost": finished.spans_lost,
            "plain": finished.plain,
            "errors": finished.errors,
            "z": finished.z,
            "parts": parts,
            "outside_table": outside_table,
            "subclass_from": subclass_from,
            "unit": unit,
            "vertices_after": vertices_after,
            "geometry": geometry,
            "allowed": allowed,
            "ids": ids,
            "has_heights": has_heights,
            "oneway": oneway,
            "span_lists": span_lists,
            "graph": finished.graph,
        },
    )

    lists = {"spans": span_lists, "zs": zs}
    network: dict[str, Any] = {
        "segments": count,
        "heights": dict(sorted(heights.counts.items())),
    }
    if finished.graph is not None:
        lists[NODE_VERTEX] = finished.graph.vertex
        lists[NODE_KEY] = finished.graph.key
        network["connectors_joined_on_a_vertex"] = keys.joined
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={"class": class_codes, "subclass": subclass_codes, "oneway": oneway},
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        lists=lists,
        summarise=summarise,
        network=network,
        node_ids=keys.ids,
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
    owned: np.ndarray,
) -> dict[str, Any]:
    """Of the owned segments: those with heights and one-way by class, grades by class before
    rounding over the edges outside tunnels (they are not drawn), and every such ramp steeper
    than its class allows (more than 2 % above it, room for the rounding of coordinates) with
    its segment's Overture id and its grade."""
    with_heights: Counter[str] = Counter()
    one_way: Counter[str] = Counter()
    chosen = np.flatnonzero(owned).tolist()
    for f in chosen:
        with_heights[labels[f]] += int(has_heights[f])
        one_way[labels[f]] += int(oneway[f])
    grades: dict[str, list[float]] = {}
    forced: list[dict[str, Any]] = []
    x = geometry.x * unit
    y = geometry.y * unit
    for f in chosen:
        if not has_heights[f]:
            continue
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
    return {
        "segments_with_heights": dict(sorted((k, v) for k, v in with_heights.items() if v)),
        "one_way": dict(sorted((k, v) for k, v in one_way.items() if v)),
        "grades_by_class": {
            label: Values(np.array(values, dtype=np.float64), GRADES)
            for label, values in sorted(grades.items())
            if values
        },
        "ramps_steeper_than_allowed": len(forced),
        "steeper_ramps": Items(forced),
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


def _lattice_crossings(coords: np.ndarray, offsets: np.ndarray, step: float) -> np.ndarray:
    """Both vertices of every edge that crosses a line of the lattice of `step` metres of the
    system (x or y a multiple of `step` between them): kept through simplification, so that
    every stretch the simplifier works on lies within one cell of the lattice. A chunk reads
    the network `[tiles] margin_m` around its tiles and the heights there are right within
    `margin_m − reach_m` of them, at least `reach_m`; with `step` = `reach_m` the stretch
    holding any point near a chunk's tiles lies where both chunks beside a border have the
    same heights, so a line is simplified alike whichever chunk bakes it, and leaves a tile
    border at the same point from both sides. The lattice does not depend on the tile edge."""
    out = np.zeros(len(coords), dtype=bool)
    if len(coords) < 2 or step <= 0:
        return out
    cell_x = np.floor(coords[:, 0] / step)
    cell_y = np.floor(coords[:, 1] / step)
    crossing = (cell_x[1:] != cell_x[:-1]) | (cell_y[1:] != cell_y[:-1])
    starts = np.zeros(len(coords), dtype=bool)
    starts[offsets[:-1]] = True
    crossing &= ~starts[1:]  # no edge between the last vertex of a part and the next part
    out[:-1] |= crossing
    out[1:] |= crossing
    return out


@dataclass
class _Nodes:
    """The road graph of the kept features: per feature its node vertices and node keys (list
    columns, by vertex), and per kept feature the vertices the nodes added, the references
    lost with a part, the references dropped because another node holds the same vertex,
    and the distance of every reference's connector from its vertex."""

    vertex: ListValues
    key: ListValues
    added: np.ndarray
    lost: np.ndarray
    shared: np.ndarray
    off_feature: np.ndarray
    off_m: np.ndarray


@dataclass
class _Finished:
    """The lines after simplify, round, clean and validate: the geometry, the spans as a list
    column, the number of each kept feature among `lines.source`, and per kept feature whether
    it is kept unsimplified, how many of its spans were lost with a part and the distances of
    its checked boundaries from their exact positions; the height in metres of every output
    vertex; and with the graph its nodes."""

    geometry: FlatGeometry
    spans: ListValues
    kept: np.ndarray
    plain: np.ndarray
    spans_lost: np.ndarray
    errors: list[list[float]]
    z: np.ndarray
    graph: _Nodes | None = None


def _empty_nodes(features: int) -> _Nodes:
    zero = np.zeros(0, dtype=np.int64)
    none = ListValues(np.zeros(features + 1, dtype=np.int64), zero)
    counts = np.zeros(features, dtype=np.int64)
    return _Nodes(none, none, counts, counts, counts, zero, np.zeros(0, dtype=np.float64))


def _node_lists(
    lines: _Lines,
    vertex0: np.ndarray,
    where: np.ndarray,
    new_number: np.ndarray,
    kept: int,
    added: np.ndarray,
) -> _Nodes:
    """The node references mapped to the kept vertices, sorted by vertex within each feature;
    one node per vertex (the smallest key) where two connectors' nodes meet on one."""
    if not lines.nodes:
        out = _empty_nodes(kept)
        out.added = added
        return out
    feature = np.array([n[0] for n in lines.nodes], dtype=np.int64)
    vertex = np.array([n[1] for n in lines.nodes], dtype=np.int64)
    key = np.array([n[2] for n in lines.nodes], dtype=np.int64)
    off = np.array([n[3] for n in lines.nodes], dtype=np.float64)
    position = where[vertex0[feature] + vertex]
    owner = new_number[feature]
    lost = np.bincount(owner[(owner >= 0) & (position < 0)], minlength=kept).astype(np.int64)
    alive = (owner >= 0) & (position >= 0)
    nf, nv, nk, no = owner[alive], position[alive], key[alive], off[alive]
    order = np.lexsort((nk, nv, nf))
    nf, nv, nk, no = nf[order], nv[order], nk[order], no[order]
    same_place = np.concatenate([[False], (nf[1:] == nf[:-1]) & (nv[1:] == nv[:-1])])
    same_key = np.concatenate([[False], nk[1:] == nk[:-1]])
    shared = np.bincount(nf[same_place & ~same_key], minlength=kept).astype(np.int64)
    first = ~same_place
    counts = np.bincount(nf[first], minlength=kept).astype(np.int64)
    return _Nodes(
        vertex=ListValues(offsets_from_counts(counts), nv[first]),
        key=ListValues(offsets_from_counts(counts), nk[first]),
        added=added,
        lost=lost,
        shared=shared,
        off_feature=nf,
        off_m=no,
    )


def _finish(
    lines: _Lines,
    tolerance: float,
    unit: float,
    timer: StepTimer,
    graph: bool = False,
    lattice_m: float = 0.0,
) -> _Finished:
    """Simplify, round, clean and validate every line, mapping span vertices, heights,
    checked boundaries and, with the graph, node vertices (kept like span ends) through each
    step. With `lattice_m` the vertices of edges crossing the lattice of that step are kept
    (`_lattice_crossings`)."""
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
        zero = np.zeros(0, np.int64)
        return _Finished(
            empty,
            ListValues(np.zeros(1, np.int64), zero),
            zero,
            np.zeros(0, dtype=bool),
            zero,
            [],
            np.zeros(0, np.float64),
            _empty_nodes(0) if graph else None,
        )
    coords = np.concatenate(lines.part_coords)
    z_all = np.concatenate(lines.part_z)
    along_all = np.concatenate(lines.part_along)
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
    protected |= _lattice_crossings(coords, offsets, lattice_m)
    without_nodes = protected
    if graph and lines.nodes:
        without_nodes = protected.copy()
        node_feature = np.array([n[0] for n in lines.nodes], dtype=np.int64)
        node_vertex = np.array([n[1] for n in lines.nodes], dtype=np.int64)
        protected[vertex0[node_feature] + node_vertex] = True
    with timer.step("simplify"):
        keep = _simplify_keep(coords, offsets, protected, tolerance)
        added_vertices = np.zeros(len(coords), dtype=np.int64)
        if graph and lines.nodes:
            keep_without = _simplify_keep(coords, offsets, without_nodes, tolerance)
            added_vertices = keep.astype(np.int64) - keep_without.astype(np.int64)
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
    spans_lost = np.zeros(len(kept), dtype=np.int64)
    if len(span_rows):
        a = where[vertex0[span_feature] + span_rows[:, 2]]
        b = where[vertex0[span_feature] + span_rows[:, 3]]
        alive = (new_number[span_feature] >= 0) & (a >= 0) & (b >= 0) & (a < b)
        lost_of = new_number[span_feature[~alive]]
        lost_of = lost_of[lost_of >= 0]
        spans_lost = np.bincount(lost_of, minlength=len(kept)).astype(np.int64)
        spans_out = np.column_stack([span_rows[alive, 0], span_rows[alive, 1], a[alive], b[alive]])
        span_new_feature = new_number[span_feature[alive]]
    order = np.argsort(span_new_feature, kind="stable")
    span_values = ListValues(
        offsets=offsets_from_counts(
            SPAN_FIELDS * np.bincount(span_new_feature, minlength=len(kept)).astype(np.int64)
        ),
        values=spans_out[order].reshape(-1).astype(np.int64),
    )
    errors: list[list[float]] = [[] for _ in range(len(kept))]
    if len(check_vertex):
        p = where[vertex0[check_feature] + check_vertex]
        live = (p >= 0) & (new_number[check_feature] >= 0)
        owner = new_number[check_feature[live]]
        out = feature_start[owner] + p[live]
        ex = np.array([c[2] for c in lines.checks])[live]
        ey = np.array([c[3] for c in lines.checks])[live]
        distances = ieeemath.norm(x[out] * unit - ex, y[out] * unit - ey).tolist()
        for f, distance in zip(owner.tolist(), distances, strict=True):
            errors[f].append(distance)
    geometry = FlatGeometry(
        source_index=kept,
        part_offsets=part_offsets,
        vertex_offsets=vertex_offsets,
        x=x.astype(np.int64),
        y=y.astype(np.int64),
        roles=np.zeros(len(good), dtype=np.uint8),
        along=along_all[source],
    )
    nodes = None
    if graph:
        vertex_feature = part_feature[np.repeat(np.arange(len(offsets) - 1), np.diff(offsets))]
        added = np.bincount(vertex_feature, weights=added_vertices, minlength=features)
        added_kept = added[kept].astype(np.int64)
        nodes = _node_lists(lines, vertex0, where, new_number, len(kept), added_kept)
    return _Finished(
        geometry, span_values, kept, use_plain[kept], spans_lost, errors, z_all[source], nodes
    )


def placement_bound(unit: float) -> float:
    """The largest distance a boundary may lie from its exact position: one coordinate unit
    (the snapping radius) plus 0.1 m."""
    return unit + 0.1


def _segment_figures(
    owned: np.ndarray,
    *,
    labels: Any,
    span_kinds: Any,
    by_line: Any,
    spans_lost: Any,
    plain: Any,
    errors: Any,
    z: Any,
    parts: Any,
    outside_table: Any,
    subclass_from: Any,
    unit: Any,
    vertices_after: Any,
    geometry: Any,
    allowed: Any,
    ids: Any,
    has_heights: Any,
    oneway: Any,
    span_lists: Any,
    graph: Any = None,
) -> dict[str, Any]:
    out = _segment_figures_base(
        owned,
        labels=labels,
        span_kinds=span_kinds,
        by_line=by_line,
        spans_lost=spans_lost,
        plain=plain,
        errors=errors,
        z=z,
        parts=parts,
        outside_table=outside_table,
        subclass_from=subclass_from,
        unit=unit,
        vertices_after=vertices_after,
        geometry=geometry,
        allowed=allowed,
        ids=ids,
        has_heights=has_heights,
        oneway=oneway,
        span_lists=span_lists,
    )
    if graph is not None:
        out["graph"] = _graph_figures(owned, graph, float(unit))
    return out


def _graph_figures(owned: np.ndarray, nodes: _Nodes, unit: float) -> dict[str, Any]:
    """The road graph figures of the owned whole segments: references, the vertices kept for
    nodes, references lost or shared, and how far connectors lie from their vertices."""
    references = np.diff(np.asarray(nodes.vertex.offsets, dtype=np.int64))
    mine = owned[nodes.off_feature] if len(nodes.off_feature) else np.zeros(0, dtype=bool)
    off = nodes.off_m[mine]
    return {
        "node_references_in_segments": int(references[owned].sum()),
        "vertices_added_for_nodes": int(nodes.added[owned].sum()),
        "references_lost_with_a_part": int(nodes.lost[owned].sum()),
        "references_on_a_vertex_of_another_node": int(nodes.shared[owned].sum()),
        "connectors_off_their_vertex": int((off > unit).sum()),
        "connector_distance_m": Values(off, ERRORS, round(unit, 4)),
    }


def _segment_figures_base(
    owned: np.ndarray,
    *,
    labels: Any,
    span_kinds: Any,
    by_line: Any,
    spans_lost: Any,
    plain: Any,
    errors: Any,
    z: Any,
    parts: Any,
    outside_table: Any,
    subclass_from: Any,
    unit: Any,
    vertices_after: Any,
    geometry: Any,
    allowed: Any,
    ids: Any,
    has_heights: Any,
    oneway: Any,
    span_lists: Any,
) -> dict[str, Any]:
    chosen = np.flatnonzero(owned)
    by_class: dict[str, dict[str, int]] = {"road": {}, "rail": {}}
    for n in chosen.tolist():
        group, name = labels[n].split("/", 1)
        by_class[group][name] = by_class[group].get(name, 0) + 1
    kinds_of_spans = Counter(k for n in chosen.tolist() for k in span_kinds[n])
    return {
        "by_kind_and_class": {g: dict(sorted(v.items())) for g, v in by_class.items()},
        "spans": {name: kinds_of_spans.get(code, 0) for code, name in SPAN_NAMES.items()},
        "segments_with_spans": sum(1 for n in chosen.tolist() if span_kinds[n]),
        "boundaries": {
            "on_vertex": int(by_line["on_vertex"][owned].sum()),
            "inserted": int(by_line["inserted"][owned].sum()),
        },
        "spans_dropped": {
            "no length": int(by_line["no_length"][owned].sum()),
            "lost with a part": int(spans_lost[owned].sum()),
        },
        "rules_not_used": {
            "malformed": int(by_line["malformed"][owned].sum()),
            "no length": int(by_line["rules_no_length"][owned].sum()),
        },
        "with_several_parts": int((parts[owned] > 1).sum()),
        "class_outside_table": int(outside_table[owned].sum()),
        "subclass_from": counts(subclass_from[n] for n in chosen.tolist()),
        "kept_unsimplified": int(plain[owned].sum()),
        "placement_error_m": Values(
            np.array([e for n in chosen.tolist() for e in errors[n]], dtype=np.float64),
            ERRORS,
            round(placement_bound(unit), 4),
        ),
        "vertices_per_segment": Values(vertices_after[owned].astype(np.float64)),
        "heights": _height_figures(
            geometry,
            z,
            unit,
            allowed,
            labels,
            ids,
            has_heights,
            oneway,
            span_lists,
            owned,
        ),
    }
