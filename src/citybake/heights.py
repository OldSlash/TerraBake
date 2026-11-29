"""Heights of road and rail segments: one height per vertex, derived from the data's
levels and flags by fixed rules, so that every reader draws the same decks, ramps and
tunnels.

Overture gives no elevation of any deck or tunnel, only a drawing level and bridge and
tunnel flags. The rules, all values from `[heights]` of `bake.toml`:

1. **Targets.** Each edge gets a target: a bridge or an edge with a level above 0 lies at
   its level times the height per level (a bridge without a level at the low bridge
   height); a tunnel, indoor or covered edge below level 0 lies the tunnel depth per level
   below the ground; an edge with a level below 0 and no tunnel flag is open, the open
   depth per level below; anything else lies on the ground. A tunnel without a level below
   0 is a passage at grade (through a building or a gate) and takes its level's target.
2. **Crossings.** Where two segments cross without sharing a connector, the deck of the
   higher level must clear the lower line there by the lower line's clearance. Where it
   does not, the crossing point becomes a vertex of the upper line and holds the height
   the crossing needs: a hump, from which the deck comes back to its target at its grade
   (rule 4 does that for road and rail decks; a footway deck takes the hump along its own
   line). The lower line's height at the point counts its own humps that reach it along
   it; levels are settled from the lowest up.
3. **Pins.** Vertices are joined into nodes through the segments' connectors. A deck that
   runs on through a node keeps its height there. Where a tunnel meets anything else the
   node is a portal at the portal depth; a node between an open and a ground edge, a
   junction of three or more edges on the ground, the end of a road or rail deck or a
   tunnel where two or more roads or railways on the ground meet it, and the end of any
   deck or tunnel inside a line on the ground lie at 0. A footway deck holds its height
   (its stairs and lifts are not in the data), also where it meets a tunnel; steps never
   hold a deck height, they climb at their grade. A node where only footways, paths,
   cycleways or steps on the ground meet lies at their target: footways do not ramp. A road
   or rail deck that runs on through a node keeps its own height there.
4. **Decks.** Every other deck node holds its target unless a pin within its grade's
   reach pulls it down (a portal, a junction its approach reaches first) or a higher deck
   pulls it up: the smallest upper bound and the largest lower bound over the paths of
   roads and rail, a path allowing the sum of grade times length. A line joining a deck
   that runs on reaches it only along the deck.
5. **Ramps.** With the decks settled and pinned, every other node takes its target, kept
   within the same bounds. Where the bounds cross, the ramp does not fit: the height is
   interpolated between the two pins, and the ramp is steeper than its class allows.
6. **Ramp ends** become vertices where a ramp meets its target inside an edge.
7. **Footways on the ground** lie at 0 at every vertex that does not meet a deck, and at a
   vertex they run on through under a deck: a footway beside a road ramp stays on the
   ground, and one that shares a vertex with a footbridge passes under it.

Every bound of rules 4 and 5 comes from a path whose allowance (grade times length) is at
most `reach_m` times the lowest grade, and the searches pass only nodes a height other than
0 reaches within that allowance; so a vertex's height depends only on the network within
twice `reach_m`, and a chunk whose margin holds that gets the heights any other chunk gets.

Everything runs on whole segments before clipping, in metres on the local plane.
"""

from __future__ import annotations

import heapq
import json
import math
from collections import Counter
from dataclasses import dataclass, field

import numpy as np
import shapely

from citybake import ieeemath
from citybake.settings import HeightSettings

SPAN_BRIDGE, SPAN_TUNNEL, SPAN_ORDER, SPAN_INDOOR, SPAN_COVERED = 1, 2, 3, 5, 6
GROUND, OPEN, DECK, TUNNEL = 0, 1, 2, 3

LIGHT_ROAD_CLASSES = frozenset({"footway", "path", "cycleway", "steps"})
KNEE_TOLERANCE_M = 0.05  # a ramp end closer than this to a vertex takes the vertex

Span = tuple[int, int, int, int]


@dataclass
class HeightLine:
    """One whole segment: coordinates in metres with its span boundaries placed, its spans
    over those vertices, what its class means for heights, and its connectors."""

    coords: np.ndarray
    spans: list[Span]
    grade: float  # the highest grade of its class
    thickness: float  # its deck's thickness when it is the upper line
    clearance: float  # the clearance it needs when it is the lower line
    connectors: list[tuple[str, float]] = field(default_factory=list)
    steps: bool = False  # a flight of steps: the way down from a deck, never holding it


@dataclass
class HeightResult:
    """Per line: coordinates with inserted vertices, its spans over them, per input vertex
    its new index, the height of every vertex in metres, and the position of every vertex
    along the line as it was given (an inserted vertex: the position of the given vertex
    before it plus its distance from it); and the counts."""

    coords: list[np.ndarray]
    spans: list[list[Span]]
    new_index: list[np.ndarray]
    z: list[np.ndarray]
    counts: Counter[str]
    along: list[np.ndarray] = field(default_factory=lambda: [])
    # per line: (connector id, its vertex in `coords`, metres along the line between the
    # connector's stated position and that vertex), in the order the line names them
    connectors: list[list[tuple[str, int, float]]] = field(default_factory=lambda: [])


# ----------------------------------------------------------------------------- classes


def grade_of(rail: bool, cls: str | None, subclass: str | None, s: HeightSettings) -> float:
    if rail:
        return s.grade_rail
    if cls == "motorway":
        return s.grade_motorway_link if subclass == "link" else s.grade_motorway
    if cls in ("trunk", "primary"):
        return s.grade_trunk_primary
    if cls == "steps":
        return s.grade_steps
    if cls in LIGHT_ROAD_CLASSES:
        return s.grade_light
    return s.grade_road


def thickness_of(rail: bool, cls: str | None, s: HeightSettings) -> float:
    if not rail and cls in LIGHT_ROAD_CLASSES:
        return s.light_deck_thickness_m
    return s.deck_thickness_m


def clearance_of(rail: bool, cls: str | None, s: HeightSettings) -> float:
    if rail:
        return s.clearance_rail_m
    if cls in LIGHT_ROAD_CLASSES:
        return s.clearance_light_m
    return s.clearance_road_m


def connectors_of(text: str | None) -> list[tuple[str, float]]:
    """(connector id, position along the segment) from the JSON copy of `connectors`."""
    if not text:
        return []
    try:
        value = json.loads(text)
    except ValueError:
        return []
    out: list[tuple[str, float]] = []
    if isinstance(value, list):
        for entry in value:
            if not isinstance(entry, dict):
                continue
            cid, at = entry.get("connector_id"), entry.get("at")
            if isinstance(cid, str) and isinstance(at, int | float) and not isinstance(at, bool):
                out.append((cid, float(at)))
    return out


def is_one_way(text: str | None) -> bool:
    """True when an access restriction denies travel against the line's direction with no
    condition of mode, vehicle, time, use, recognition or range."""
    if not text:
        return False
    try:
        value = json.loads(text)
    except ValueError:
        return False
    if not isinstance(value, list):
        return False
    for entry in value:
        if not isinstance(entry, dict) or entry.get("access_type") != "denied":
            continue
        when = entry.get("when")
        if not isinstance(when, dict) or when.get("heading") != "backward":
            continue
        others = ("mode", "vehicle", "during", "using", "recognized")
        if all(when.get(k) is None for k in others) and entry.get("between") is None:
            return True
    return False


# ------------------------------------------------------------------------------- edges


def _states(
    spans_by_line: list[list[Span]], first_edge: np.ndarray, edges: int, s: HeightSettings
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per edge of all lines (the edges of line i from `first_edge[i]`): its category
    (ground, open, deck, tunnel), its level and its target height in metres. Of overlapping
    levels the one farthest from 0 counts. A tunnel, indoor or covered edge is underground
    only below level 0; a tunnel without a level below 0 is a passage at grade."""
    bridge = np.zeros(edges, dtype=bool)
    tunnel = np.zeros(edges, dtype=bool)
    enclosed = np.zeros(edges, dtype=bool)
    level = np.zeros(edges, dtype=np.int64)
    for i, spans in enumerate(spans_by_line):
        if not spans:
            continue
        e0 = int(first_edge[i])
        for kind, value, first, last in spans:
            a, b = e0 + first, e0 + last
            if kind == SPAN_BRIDGE:
                bridge[a:b] = True
            elif kind == SPAN_TUNNEL:
                tunnel[a:b] = True
            elif kind in (SPAN_INDOOR, SPAN_COVERED):
                enclosed[a:b] = True
            elif kind == SPAN_ORDER:
                stretch = level[a:b]
                stretch[abs(value) > np.abs(stretch)] = value
    tunnel = (tunnel | enclosed) & (level < 0)
    category = np.full(edges, GROUND, dtype=np.int64)
    target = np.zeros(edges, dtype=np.float64)
    deck = ~tunnel & (bridge | (level > 0))
    sunk = ~tunnel & ~deck & (level < 0)
    category[sunk] = OPEN
    category[deck] = DECK
    category[tunnel] = TUNNEL
    target[tunnel] = -s.tunnel_depth_per_level_m * np.maximum(1, -level[tunnel])
    target[deck] = np.where(level[deck] > 0, s.height_per_level_m * level[deck], s.low_bridge_m)
    target[sunk] = s.open_depth_per_level_m * level[sunk]
    return category, level, target


def edge_states(line: HeightLine, s: HeightSettings) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The category, level and target of every edge of one line."""
    return _states([line.spans], np.zeros(1, dtype=np.int64), max(len(line.coords) - 1, 0), s)


def cumulative(coords: np.ndarray) -> np.ndarray:
    """Length along the line from its first vertex to each vertex, in metres."""
    if len(coords) < 2:
        return np.zeros(len(coords))
    return np.concatenate([[0.0], np.cumsum(ieeemath.norm(*np.diff(coords, axis=0).T))])


def cumulative_many(coords: np.ndarray, offsets: np.ndarray) -> np.ndarray:
    """`cumulative` of every line at once, line i being `coords[offsets[i] : offsets[i + 1]]`.
    Lines of the same number of vertices are summed together, one line per row of a table,
    so that each line's lengths are added one after the other from its first vertex, as
    `cumulative` adds them: every value has the same bits. (One running sum over all lines
    minus each line's start would round otherwise.)"""
    out = np.zeros(len(coords))
    if len(coords) < 2:
        return out
    step = ieeemath.norm(*np.diff(coords, axis=0).T)  # the steps between two lines go unused
    firsts = offsets[:-1]
    counts = np.diff(offsets)
    for n in np.unique(counts[counts > 1]).tolist():
        rows = firsts[counts == n][:, None]
        out[rows + np.arange(1, n)] = np.cumsum(step[rows + np.arange(n - 1)], axis=1)
    return out


@dataclass
class _Graph:
    """Vertices of all lines joined into nodes through connectors; edges in line order,
    so that the edges of line i are `first_edge[i]` onward."""

    offsets: np.ndarray  # per line, its first global vertex (one entry more)
    first_edge: np.ndarray  # per line, its first edge
    along: np.ndarray  # per global vertex, its distance along its line
    node: np.ndarray  # per global vertex, its node
    nodes: int
    edge_line: np.ndarray
    edge_a: np.ndarray  # global vertex at the edge's start
    length: np.ndarray
    category: np.ndarray
    level: np.ndarray
    target: np.ndarray
    grade: np.ndarray
    light: np.ndarray  # per edge: of a footway, path, cycleway or steps
    steps: np.ndarray  # per edge: of steps
    # per connector named by a line, in line order: its line, its global vertex, its id and
    # the distance along the line from its stated position to that vertex
    conn_line: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    conn_vertex: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    conn_id: list[str] = field(default_factory=lambda: [])
    conn_off: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.float64))


def _graph(lines: list[HeightLine], s: HeightSettings) -> _Graph:
    counts = np.array([len(line.coords) for line in lines], dtype=np.int64)
    offsets = np.concatenate([[0], np.cumsum(counts)]).astype(np.int64)
    first_edge = (offsets[:-1] - np.arange(len(lines))).astype(np.int64)
    coords = np.concatenate([line.coords for line in lines])
    total_vertices = int(offsets[-1])
    line_of = np.repeat(np.arange(len(lines)), counts)
    step = ieeemath.norm(*np.diff(coords, axis=0).T) if total_vertices > 1 else np.zeros(0)
    running = np.concatenate([[0.0], np.cumsum(step)])
    along = running - running[offsets[:-1]][line_of]
    edge_a = np.delete(np.arange(total_vertices), offsets[1:] - 1).astype(np.int64)
    length = step[edge_a]
    edge_line = line_of[edge_a]
    totals = along[offsets[1:] - 1]

    # connectors: each to its vertex, then the vertices of one connector joined
    c_line: list[int] = []
    c_id: list[str] = []
    c_at: list[float] = []
    for i, line in enumerate(lines):
        for cid, at in line.connectors:
            c_line.append(i)
            c_id.append(cid)
            c_at.append(at)
    pairs_a = np.zeros(0, dtype=np.int64)
    pairs_b = np.zeros(0, dtype=np.int64)
    conn_vertex = np.zeros(0, dtype=np.int64)
    conn_off = np.zeros(0, dtype=np.float64)
    if c_line:
        cl = np.array(c_line, dtype=np.int64)
        at = np.array(c_at, dtype=np.float64)
        first_v = offsets[cl]
        last_v = offsets[cl + 1] - 1
        # the vertex nearest to the position, searched in the line's own stretch
        scale = 2.0 * (float(totals.max()) + 1.0)
        keyed = line_of * scale + along
        wanted = cl * scale + np.clip(at, 0.0, 1.0) * totals[cl]
        right = np.clip(np.searchsorted(keyed, wanted), first_v, last_v)
        left = np.clip(right - 1, first_v, last_v)
        nearer = np.abs(keyed[left] - wanted) <= np.abs(keyed[right] - wanted)
        vertex = np.where(nearer, left, right)
        vertex = np.where(at <= 0.0, first_v, np.where(at >= 1.0, last_v, vertex))
        conn_vertex = vertex.astype(np.int64)
        conn_off = np.abs(keyed[vertex] - wanted)
        _, group = np.unique(np.array(c_id, dtype=object), return_inverse=True)
        order = np.argsort(group, kind="stable")
        group, vertex = group[order], vertex[order]
        starts = np.concatenate([[True], group[1:] != group[:-1]])
        head = vertex[np.flatnonzero(starts)][np.cumsum(starts) - 1]
        pairs_a, pairs_b = head[~starts], vertex[~starts]
    node = _components(total_vertices, pairs_a, pairs_b)
    category, level, target = _states([x.spans for x in lines], first_edge, len(edge_a), s)
    grade = np.repeat(np.array([x.grade for x in lines], dtype=np.float64), counts - 1)
    light = np.repeat(
        np.array([x.thickness < s.deck_thickness_m for x in lines], dtype=bool), counts - 1
    )
    steps = np.repeat(np.array([x.steps for x in lines], dtype=bool), counts - 1)
    return _Graph(
        offsets=offsets,
        first_edge=first_edge,
        along=along,
        node=node,
        nodes=int(node.max()) + 1 if len(node) else 0,
        edge_line=edge_line.astype(np.int64),
        edge_a=edge_a,
        length=length,
        category=category,
        level=level,
        target=target,
        grade=grade,
        light=light,
        steps=steps,
        conn_line=np.array(c_line, dtype=np.int64),
        conn_vertex=conn_vertex,
        conn_id=c_id,
        conn_off=conn_off,
    )


def _components(n: int, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Node numbers of `n` vertices joined by the pairs (a, b), numbered in order of their
    smallest vertex. Labels spread along the pairs until nothing changes."""
    label = np.arange(n, dtype=np.int64)
    if len(a):
        while True:
            before = label.copy()
            low = np.minimum(label[a], label[b])
            np.minimum.at(label, a, low)
            np.minimum.at(label, b, low)
            label = label[label]
            if np.array_equal(label, before):
                break
    _, node = np.unique(label, return_inverse=True)
    return node.astype(np.int64)


# ---------------------------------------------------------------------------- crossings


@dataclass
class _Crossing:
    """Two lines crossing without a shared connector, the upper one of the higher level:
    the lines, the point's position along each (in the coordinates the graph was built
    on), the clearance plus the upper deck's thickness, and the point."""

    upper_line: int
    lower_line: int
    upper_s: float
    lower_s: float
    need: float
    x: float
    y: float


@dataclass
class _Hump:
    """A crossing that raises its deck: the upper line, the point's position along it and
    the height the deck needs there."""

    line: int
    s: float
    height: float


def _stretches(g: _Graph) -> np.ndarray:
    """Per edge, the number of its deck stretch (a run of deck edges of one target and
    level within one line), or -1."""
    deck = g.category == DECK
    same = np.zeros(len(deck), dtype=bool)
    if len(deck) > 1:
        same[1:] = (
            deck[1:]
            & deck[:-1]
            & (g.edge_line[1:] == g.edge_line[:-1])
            & (g.target[1:] == g.target[:-1])
            & (g.level[1:] == g.level[:-1])
        )
    number = np.cumsum(deck & ~same) - 1
    return np.where(deck, number, -1)


def _crossings(
    g: _Graph, lines: list[HeightLine], coords: np.ndarray, counts: Counter[str]
) -> tuple[list[_Crossing], list[_Hump]]:
    """Every crossing of a deck over a line of a lower level without a shared connector,
    and the humps the decks need there, lowest level first: the lower line's height at the
    point is its target raised by its own humps that reach the point along its stretch at
    its grade."""
    stretch = _stretches(g)
    decks = np.flatnonzero(stretch >= 0)
    if len(decks) == 0:
        return [], []
    a = g.edge_a
    segs = np.asarray(
        shapely.linestrings(
            np.stack([coords[a], coords[a + 1]], axis=1).reshape(-1, 2),
            indices=np.repeat(np.arange(len(a)), 2),
        ),
        dtype=object,
    )
    tree = shapely.STRtree(segs)
    found_upper, found_lower = tree.query(segs[decks], predicate="intersects")
    upper = decks[found_upper]
    lower = found_lower
    keep = (g.edge_line[upper] != g.edge_line[lower]) & (g.category[lower] != TUNNEL)
    upper, lower = upper[keep], lower[keep]
    ua, ub = g.node[g.edge_a[upper]], g.node[g.edge_a[upper] + 1]
    la, lb = g.node[g.edge_a[lower]], g.node[g.edge_a[lower] + 1]
    meet = (ua == la) | (ua == lb) | (ub == la) | (ub == lb)  # they meet at a connector
    upper, lower = upper[~meet], lower[~meet]
    pairs: list[tuple[int, int]] = []
    for u, low in zip(upper.tolist(), lower.tolist(), strict=True):
        if g.level[u] > g.level[low]:
            pairs.append((u, low))
        elif g.level[u] == g.level[low] and g.category[low] == DECK and u < low:
            counts["crossings of decks at equal levels"] += 1
    counts["crossings checked"] += len(pairs)
    pairs.sort(key=lambda p: (int(g.level[p[0]]), p[0], p[1]))

    def position(edge: int, x: float, y: float) -> float:
        start = int(g.edge_a[edge])
        dx, dy = x - float(coords[start, 0]), y - float(coords[start, 1])
        return float(g.along[start]) + float(ieeemath.norm(np.array([dx]), np.array([dy]))[0])

    # humps found so far, per deck stretch: (position, height, grade)
    on_stretch: dict[int, list[tuple[float, float, float]]] = {}
    crossings: list[_Crossing] = []
    humps: list[_Hump] = []
    raised: set[int] = set()
    for u, low in pairs:
        point = shapely.get_coordinates(shapely.intersection(segs[u], segs[low]))
        if not len(point):
            continue
        x, y = float(point[0, 0]), float(point[0, 1])
        upper_line, lower_line = int(g.edge_line[u]), int(g.edge_line[low])
        su, sl = position(u, x, y), position(low, x, y)
        need = lines[lower_line].clearance + lines[upper_line].thickness
        crossings.append(_Crossing(upper_line, lower_line, su, sl, need, x, y))
        below = float(g.target[low])
        if stretch[low] >= 0:
            for s, height, grade in on_stretch.get(int(stretch[low]), []):
                below = max(below, height - grade * abs(sl - s))
        wanted = below + need
        if wanted > float(g.target[u]) + 1e-9:
            k = int(stretch[u])
            on_stretch.setdefault(k, []).append((su, wanted, lines[upper_line].grade))
            humps.append(_Hump(upper_line, su, wanted))
            raised.add(k)
    counts["decks raised"] += len(raised)
    return crossings, humps


def _place_humps(
    lines: list[HeightLine], humps: list[_Hump], counts: Counter[str]
) -> tuple[list[HeightLine], list[np.ndarray], list[tuple[int, int, float]]]:
    """Each hump's point made a vertex of its line (an existing vertex within the knee
    tolerance takes it). Returns the lines, per line the new index of every given vertex,
    and per hump its line, its vertex and its height."""
    by_line: dict[int, list[_Hump]] = {}
    for hump in humps:
        by_line.setdefault(hump.line, []).append(hump)
    out = list(lines)
    index = [np.arange(len(line.coords)) for line in lines]
    placed: list[tuple[int, int, float]] = []
    for i in sorted(by_line):
        line = lines[i]
        new, new_index = insert_points(line.coords, [h.s for h in by_line[i]])
        counts["crossing vertices inserted"] += len(new) - len(line.coords)
        if len(new) > len(line.coords):
            out[i] = _with(line, new, _remap(line.spans, new_index))
            index[i] = new_index
        along = cumulative(new)
        for hump in by_line[i]:
            vertex = int(np.argmin(np.abs(along - hump.s)))
            placed.append((i, vertex, hump.height))
    return out, index, placed


def _hump_raise(
    g: _Graph, lines: list[HeightLine], placed: list[tuple[int, int, float]]
) -> np.ndarray:
    """Per node the largest height a hump gives it: each hump's vertex its height, and every
    vertex of the same deck stretch that height less the line's grade times the distance
    along the line, where that lies above the stretch's target."""
    raise_ = np.full(g.nodes, -math.inf)
    if not placed:
        return raise_
    stretch = _stretches(g)
    for i, vertex, height in placed:
        e0 = int(g.first_edge[i])
        n = len(lines[i].coords)
        edge = e0 + min(vertex, n - 2)
        k = int(stretch[edge])
        if k < 0 and vertex > 0:
            edge = e0 + vertex - 1
            k = int(stretch[edge])
        if k < 0:
            continue
        first = last = edge
        while first > e0 and stretch[first - 1] == k:
            first -= 1
        while last < e0 + n - 2 and stretch[last + 1] == k:
            last += 1
        v0 = int(g.offsets[i])
        vertices = np.arange(v0 + first - e0, v0 + last - e0 + 2)
        grade = lines[i].grade
        value = height - grade * np.abs(g.along[vertices] - g.along[v0 + vertex])
        up = value > float(g.target[edge]) + 1e-9
        np.maximum.at(raise_, g.node[vertices[up]], value[up])
    return raise_


# --------------------------------------------------------------------------------- pins


@dataclass
class _Pins:
    pinned: np.ndarray  # per node: holds its value and blocks paths
    value: np.ndarray  # the pinned value, or the node's target
    source: np.ndarray  # per node: a source of lower bounds (pins, and decks in pass A)
    deck: np.ndarray  # per node: a deck node settled in pass A


def _pins(g: _Graph, s: HeightSettings, raise_: np.ndarray | None = None) -> _Pins:
    """Pins and targets per node for the deck pass, a deck node raised to its humps'
    height (`raise_`, per node). Steps are counted with the edges on the ground: they are
    the way down from a deck and never hold its height."""
    ends = np.concatenate([g.node[g.edge_a], g.node[g.edge_a + 1]])
    edges = np.concatenate([np.arange(len(g.edge_a))] * 2)
    cats = np.where((g.category == DECK) & g.steps, GROUND, g.category)[edges]

    def count(c: int, where: np.ndarray | None = None) -> np.ndarray:
        mask = cats == c if where is None else (cats == c) & where
        return np.bincount(ends[mask], minlength=g.nodes)

    tunnel, deck, sunk, ground = count(TUNNEL), count(DECK), count(OPEN), count(GROUND)
    light_deck = count(DECK, g.light[edges])
    heavy_ground = count(GROUND, ~g.light[edges]) + count(OPEN, ~g.light[edges])
    degree = tunnel + deck + sunk + ground
    any_deck = np.bincount(ends[g.category[edges] == DECK], minlength=g.nodes)
    light_only = np.bincount(ends[~g.light[edges]], minlength=g.nodes) == 0
    top = np.full(g.nodes, -math.inf)
    np.maximum.at(top, ends[cats == DECK], g.target[edges[cats == DECK]])
    heavy_deck = (cats == DECK) & ~g.light[edges]
    top_heavy = np.full(g.nodes, -math.inf)
    np.maximum.at(top_heavy, ends[heavy_deck], g.target[edges[heavy_deck]])
    lowest = np.full(g.nodes, math.inf)
    np.minimum.at(lowest, ends, g.target[edges])
    deck_through, ground_through, heavy_through = _through(g)

    # a road or rail deck, or a tunnel, that ends where two or more roads or railways on
    # the ground meet, and any deck or tunnel that ends inside a line on the ground: the
    # node lies on the ground, and the deck comes down within its end (a tunnel goes down
    # out of sight)
    lands = (
        (((deck == 1) & (light_deck == 0)) | ((tunnel > 0) & (deck == 0))) & (heavy_ground >= 2)
    ) | ((light_deck > 0) & (light_deck == deck) & (heavy_ground >= 1))
    # (a footway deck that touches a road or railway on the ground touches it at grade)
    lands |= (ground_through > 0) & ((deck > 0) | (tunnel > 0))
    # a deck that runs on through a node keeps its height there
    lands &= deck_through == 0
    # a footway deck that meets a tunnel holds its height; a road or rail deck comes down
    portal = (tunnel > 0) & (degree > tunnel) & ~lands & (deck_through == 0) & (light_deck == 0)
    on_deck = (deck > 0) & ~portal
    # footway decks hold their height: their stairs and lifts are not in the data; a road
    # or rail deck running on through the node keeps its own
    holds = on_deck & ~lands & (light_deck > 0) & (heavy_through == 0)
    open_edge = (sunk > 0) & (ground > 0) & (deck == 0) & (tunnel == 0)
    junction = (degree >= 3) & (ground == degree)
    # footways, paths, cycleways and steps on the ground do not ramp
    walk = light_only & (any_deck == 0) & (tunnel == 0) & (degree > 0)
    pinned = portal | lands | holds | open_edge | junction | walk
    value = np.where(np.isfinite(lowest), lowest, 0.0)
    value[on_deck] = top[on_deck]
    value[heavy_through > 0] = top_heavy[heavy_through > 0]
    if raise_ is not None:
        value[on_deck] = np.maximum(value[on_deck], raise_[on_deck])
    value[portal] = -s.portal_depth_m
    value[lands | open_edge | junction] = 0.0
    soft_deck = on_deck & ~pinned
    return _Pins(pinned, value, pinned | soft_deck, soft_deck)


def _inner(g: _Graph) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The inner vertices of all lines (global numbers) and, per inner vertex, the edge
    before it and the edge after it."""
    lines = len(g.offsets) - 1
    counts = np.diff(g.offsets)
    inner = np.ones(int(g.offsets[-1]), dtype=bool)
    inner[g.offsets[:-1]] = False
    inner[g.offsets[1:] - 1] = False
    vertex = np.flatnonzero(inner)
    after = vertex - np.repeat(np.arange(lines), counts)[vertex]
    return vertex, after - 1, after


def _through(g: _Graph) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per node: how many lines run on through it as a deck (both edges at an inner vertex
    are deck edges, steps not counted), how many run on through it on the ground (both
    edges are ground edges), and how many road or rail decks run on through it."""
    vertex, before, after = _inner(g)
    deck = (g.category == DECK) & ~g.steps
    ground = g.category == GROUND
    node = g.node[vertex]
    runs = deck[before] & deck[after]
    deck_through = np.bincount(node[runs], minlength=g.nodes)
    ground_through = np.bincount(node[ground[before] & ground[after]], minlength=g.nodes)
    heavy_through = np.bincount(node[runs & ~g.light[after]], minlength=g.nodes)
    return deck_through, ground_through, heavy_through


def _flat_walkways(g: _Graph) -> np.ndarray:
    """Per global vertex: a vertex of a footway, path or cycleway on the ground (every edge
    at it on the ground) that lies at 0 whatever its node's height: one whose node meets no
    deck, or one inside the line at a node a deck runs on through."""
    walk = g.light & ~g.steps & (g.category == GROUND)
    total = int(g.offsets[-1])
    lines = len(g.offsets) - 1
    counts = np.diff(g.offsets)
    line_of = np.repeat(np.arange(lines), counts)
    edge_after = np.arange(total) - line_of  # the edge starting at each vertex
    first = np.zeros(total, dtype=bool)
    first[g.offsets[:-1]] = True
    last = np.zeros(total, dtype=bool)
    last[g.offsets[1:] - 1] = True
    safe_after = np.clip(edge_after, 0, max(len(walk) - 1, 0))
    safe_before = np.clip(edge_after - 1, 0, max(len(walk) - 1, 0))
    ok_after = np.where(last, True, walk[safe_after] if len(walk) else True)
    ok_before = np.where(first, True, walk[safe_before] if len(walk) else True)
    on_ground = ok_after & ok_before & ~(first & last)
    decks = g.category == DECK
    meets_deck = (
        np.bincount(g.node[g.edge_a[decks]], minlength=g.nodes)
        + np.bincount(g.node[g.edge_a[decks] + 1], minlength=g.nodes)
    ) > 0
    deck_through, _, _ = _through(g)
    inner = ~first & ~last
    node = g.node
    return on_ground & (~meets_deck[node] | (inner & (deck_through[node] > 0)))


# ------------------------------------------------------------------------------- bounds


def _adjacency(g: _Graph, heavy: bool = False) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per node its neighbours and the allowance of the edge to each. With `heavy` (the
    deck pass): over the edges of roads and rail only, and a line that joins a deck running
    on reaches it along the deck only, so that a ramp joining a viaduct cannot pull it
    down."""
    keep = ~g.light if heavy else np.ones(len(g.edge_a), dtype=bool)
    if heavy:
        decks = g.category == DECK
        through = (
            np.bincount(g.node[g.edge_a[decks]], minlength=g.nodes)
            + np.bincount(g.node[g.edge_a[decks] + 1], minlength=g.nodes)
        ) >= 2
        joins = ~decks & (through[g.node[g.edge_a]] | through[g.node[g.edge_a + 1]])
        keep &= ~joins
    a = g.node[g.edge_a[keep]]
    b = g.node[g.edge_a[keep] + 1]
    cost = g.grade[keep] * g.length[keep]
    ends = np.concatenate([a, b])
    other = np.concatenate([b, a])
    costs = np.concatenate([cost, cost])
    order = np.argsort(ends, kind="stable")
    offsets = np.concatenate([[0], np.cumsum(np.bincount(ends, minlength=g.nodes))])
    return offsets.astype(np.int64), other[order], costs[order]


def _active(
    pins: _Pins, adjacency: tuple[np.ndarray, np.ndarray, np.ndarray], limit: float
) -> np.ndarray:
    """Nodes a height other than 0 can reach: from every soft node with a target other
    than 0 and every such pin, as far as its height lets a ramp run, and never farther than
    the allowance `limit`. Pins with a height of 0 are reached but not passed."""
    offsets, other, cost = adjacency
    seeds = np.flatnonzero(np.abs(pins.value) > 1e-9)
    left = np.full(len(pins.value), -math.inf)  # height budget left on arrival
    heap: list[tuple[float, int]] = []
    for n in seeds.tolist():
        budget = min(abs(float(pins.value[n])) + 1.0, limit)
        left[n] = budget
        heap.append((-budget, n))
    heapq.heapify(heap)
    while heap:
        negative, n = heapq.heappop(heap)
        budget = -negative
        if budget < left[n]:
            continue
        if pins.pinned[n] and abs(float(pins.value[n])) <= 1e-9:
            continue
        for k in range(int(offsets[n]), int(offsets[n + 1])):
            m = int(other[k])
            rest = budget - float(cost[k])
            if rest > left[m] and rest > 0:
                left[m] = rest
                heapq.heappush(heap, (-rest, m))
    return np.isfinite(left)


def _bound(
    pins: _Pins,
    active: np.ndarray,
    adjacency: tuple[np.ndarray, np.ndarray, np.ndarray],
    sign: float,
    limit: float,
) -> tuple[np.ndarray, np.ndarray]:
    """For sign +1 the largest lower bound, for -1 the smallest upper bound, of every soft
    active node over its paths to pinned nodes whose allowance is at most `limit`: per node
    the source's value and the path's allowance (NaN where none reaches). Pinned nodes are
    sources and are not passed; for lower bounds the other source nodes (decks in the deck
    pass) are sources as well. A source starts when it is active or next to an active
    node."""
    offsets, other, cost = adjacency
    count = len(pins.value)
    best = np.full(count, math.inf)
    source = np.full(count, math.nan)
    allowance = np.full(count, math.nan)
    heap: list[tuple[float, int, float, float]] = []
    pinned = pins.pinned
    owner = np.repeat(np.arange(count), np.diff(offsets))
    next_to_active = np.zeros(count, dtype=bool)
    next_to_active[owner[active[other]]] = True
    starts = (pins.source if sign > 0 else pinned) & (active | next_to_active)
    for n in np.flatnonzero(starts).tolist():
        heap.append((-sign * float(pins.value[n]), n, float(pins.value[n]), 0.0))
    heapq.heapify(heap)
    while heap:
        key, n, src, used = heapq.heappop(heap)
        if not pinned[n]:
            if key >= best[n]:
                continue
            best[n] = key
            source[n] = src
            allowance[n] = used
        for k in range(int(offsets[n]), int(offsets[n + 1])):
            m = int(other[k])
            if pinned[m] or not active[m]:
                continue
            c = float(cost[k])
            if key + c < best[m] and used + c <= limit:
                heapq.heappush(heap, (key + c, m, src, used + c))
    return source, allowance


def _bounds(g: _Graph, pins: _Pins, heavy: bool, limit: float) -> tuple[np.ndarray, ...]:
    adjacency = _adjacency(g, heavy)
    active = _active(pins, adjacency, limit)
    low_src, low_used = _bound(pins, active, adjacency, +1.0, limit)
    high_src, high_used = _bound(pins, active, adjacency, -1.0, limit)
    lo = np.where(np.isnan(low_src), -math.inf, low_src - np.nan_to_num(low_used))
    hi = np.where(np.isnan(high_src), math.inf, high_src + np.nan_to_num(high_used))
    return lo, hi, low_src, low_used, high_src, high_used


def _solve(g: _Graph, pins: _Pins, limit: float) -> tuple[np.ndarray, np.ndarray]:
    """The height of every node, in two passes: the decks, then everything else with the
    decks pinned. Footways, paths, cycleways and steps follow the decks in the second
    pass but do not move a road or rail deck in the first. Every bound uses an allowance of
    at most `limit`. Returns the heights and the nodes whose ramp did not fit."""
    lo, hi, *_ = _bounds(g, pins, True, limit)
    z = pins.value.copy()
    deck = pins.deck
    z[deck] = np.minimum(hi[deck], np.maximum(pins.value[deck], lo[deck]))
    second = _Pins(pins.pinned | deck, z, pins.pinned | deck, np.zeros_like(deck))
    lo, hi, low_src, low_used, high_src, high_used = _bounds(g, second, False, limit)
    soft = ~second.pinned
    fits = soft & (lo <= hi)
    z[fits] = np.minimum(np.maximum(z[fits], lo[fits]), hi[fits])
    clash = soft & (lo > hi)
    if clash.any():
        c_low, c_high = low_used[clash], high_used[clash]
        total = c_low + c_high
        w_low = np.where(total > 0, c_high / np.where(total > 0, total, 1.0), 0.5)
        z[clash] = w_low * low_src[clash] + (1 - w_low) * high_src[clash]
    return z, clash


# --------------------------------------------------------------------------- insertions


def insert_points(coords: np.ndarray, distances: list[float]) -> tuple[np.ndarray, np.ndarray]:
    """Insert a vertex at each distance along the line, unless a vertex lies within the
    knee tolerance. Returns the new coordinates and, per old vertex, its new index."""
    n = len(coords)
    if not distances or n < 2:
        return coords, np.arange(n)
    along = cumulative(coords)
    inserts: list[tuple[int, float, float, float]] = []
    for d in sorted({round(x, 6) for x in distances}):
        if d <= KNEE_TOLERANCE_M or d >= along[-1] - KNEE_TOLERANCE_M:
            continue
        i = int(np.clip(np.searchsorted(along, d, side="right") - 1, 0, n - 2))
        if d - along[i] <= KNEE_TOLERANCE_M or along[i + 1] - d <= KNEE_TOLERANCE_M:
            continue
        if inserts and inserts[-1][0] == i and d - inserts[-1][1] <= KNEE_TOLERANCE_M:
            continue
        t = (d - along[i]) / (along[i + 1] - along[i])
        point = coords[i] + t * (coords[i + 1] - coords[i])
        inserts.append((i, d, float(point[0]), float(point[1])))
    if not inserts:
        return coords, np.arange(n)
    edges = np.array([e for e, *_ in inserts], dtype=np.int64)
    new_index = np.arange(n) + np.searchsorted(edges, np.arange(n), side="left")
    out = np.zeros((n + len(inserts), 2), dtype=np.float64)
    out[new_index] = coords
    for rank, (edge, _d, x, y) in enumerate(inserts):
        out[edge + 1 + rank] = (x, y)
    return out, new_index


def _remap(spans: list[Span], new_index: np.ndarray) -> list[Span]:
    return [(k, v, int(new_index[a]), int(new_index[b])) for k, v, a, b in spans]


def _with(line: HeightLine, coords: np.ndarray, spans: list[Span]) -> HeightLine:
    return HeightLine(
        coords, spans, line.grade, line.thickness, line.clearance, line.connectors, line.steps
    )


def _knees(
    along: np.ndarray, z: np.ndarray, targets: np.ndarray, categories: np.ndarray, grade: float
) -> list[float]:
    """Distances along the line where a ramp meets its target inside an edge."""
    out: list[float] = []
    for e in range(len(along) - 1):
        if categories[e] == TUNNEL:
            continue
        t = float(targets[e])
        length = float(along[e + 1] - along[e])
        need_a = abs(float(z[e]) - t) / grade
        need_b = abs(float(z[e + 1]) - t) / grade
        if need_a + need_b >= length - KNEE_TOLERANCE_M:
            continue  # the whole edge is a ramp, or two ramps meet inside it
        if need_a > KNEE_TOLERANCE_M:
            out.append(float(along[e]) + need_a)
        if need_b > KNEE_TOLERANCE_M:
            out.append(float(along[e + 1]) - need_b)
    return out


def _profile(
    new_along: np.ndarray,
    old_along: np.ndarray,
    z: np.ndarray,
    targets: np.ndarray,
    grade: float,
) -> np.ndarray:
    """Heights at the vertices of a line with ramp ends inserted: on each old edge, the
    ramps from its two ends at the grade, meeting the edge's target between them."""
    out = np.zeros(len(new_along))
    last = len(old_along) - 2
    for k, d in enumerate(new_along.tolist()):
        e = int(np.clip(np.searchsorted(old_along, d, side="right") - 1, 0, last))
        a, b = float(old_along[e]), float(old_along[e + 1])
        za, zb = float(z[e]), float(z[e + 1])
        if abs(d - a) <= 1e-9:
            out[k] = za
        elif abs(d - b) <= 1e-9:
            out[k] = zb
        else:
            t = float(targets[e])
            from_a = za + math.copysign(min(abs(t - za), grade * (d - a)), t - za)
            from_b = zb + math.copysign(min(abs(t - zb), grade * (b - d)), t - zb)
            if abs(from_a - t) > 1e-9 and abs(from_b - t) > 1e-9:
                out[k] = za + (zb - za) * (d - a) / (b - a)
            else:
                out[k] = from_a if abs(from_a - t) > 1e-9 else from_b
    return out


# ------------------------------------------------------------------------------- driver


def set_heights(lines: list[HeightLine], s: HeightSettings) -> HeightResult:
    """The heights of every vertex of every line, with the vertices where a ramp ends
    inserted."""
    counts: Counter[str] = Counter()
    if not lines:
        return HeightResult([], [], [], [], counts, [])
    given = lines
    g = _graph(lines, s)
    coords = np.concatenate([x.coords for x in lines])
    crossings, humps = _crossings(g, lines, coords, counts)
    lines, hump_index, placed = _place_humps(lines, humps, counts)
    if placed and any(len(a.coords) != len(b.coords) for a, b in zip(lines, given, strict=True)):
        g = _graph(lines, s)
    pins = _pins(g, s, _hump_raise(g, lines, placed))
    z_node, clash = _solve(g, pins, s.allowance_m)
    counts["nodes where a ramp did not fit"] = int(clash.sum())

    out_coords: list[np.ndarray] = []
    out_spans: list[list[Span]] = []
    out_index: list[np.ndarray] = []
    out_z: list[np.ndarray] = []
    out_connectors: list[list[tuple[str, int, float]]] = []
    conn_first = np.searchsorted(g.conn_line, np.arange(len(lines) + 1), side="left")
    z_vertex = z_node[g.node]
    z_vertex[_flat_walkways(g)] = 0.0
    moving = np.add.reduceat(np.abs(z_vertex) > 1e-9, g.offsets[:-1]) > 0
    lengths = cumulative_many(np.concatenate([x.coords for x in lines]), g.offsets)
    for i, line in enumerate(lines):
        n = len(line.coords)
        first = int(g.offsets[i])
        z = z_vertex[first : first + n]
        index = np.arange(n)
        if moving[i]:
            e0 = int(g.first_edge[i])
            targets = g.target[e0 : e0 + n - 1]
            categories = g.category[e0 : e0 + n - 1]
            along = lengths[first : first + n]
            knees = _knees(along, z, targets, categories, line.grade)
            if knees:
                new, index = insert_points(line.coords, knees)
                if len(new) > n:
                    counts["ramp ends inserted"] += len(new) - n
                    z = _profile(cumulative(new), along, z, targets, line.grade)
                    line = _with(line, new, _remap(line.spans, index))
        composed = index[hump_index[i]]
        out_coords.append(line.coords)
        out_spans.append(line.spans)
        out_index.append(composed)
        out_z.append(z)
        c0, c1 = int(conn_first[i]), int(conn_first[i + 1])
        out_connectors.append(
            [
                (g.conn_id[c], int(index[int(g.conn_vertex[c]) - first]), float(g.conn_off[c]))
                for c in range(c0, c1)
            ]
        )

    # the written lines and the given ones as flat arrays, each vertex of a given line with
    # the flat index of its written vertex
    written = np.concatenate(out_coords)
    starts = np.concatenate([[0], np.cumsum([len(x) for x in out_coords])]).astype(np.int64)
    given_coords = np.concatenate([x.coords for x in given])
    given_starts = np.concatenate([[0], np.cumsum([len(x.coords) for x in given])])
    flat_index = np.concatenate(out_index) + np.repeat(starts[:-1], np.diff(given_starts))
    along_given = positions_many(given_coords, given_starts, written, starts, flat_index)
    bounds = list(zip(starts[:-1].tolist(), starts[1:].tolist(), strict=True))
    out_along = [along_given[a:b] for a, b in bounds]

    written_lengths = cumulative_many(written, starts)
    short = 0
    for c in crossings:
        a, b = bounds[c.upper_line]
        upper = _height_along(written_lengths[a:b], out_z[c.upper_line], c.upper_s)
        a, b = bounds[c.lower_line]
        lower = _height_along(written_lengths[a:b], out_z[c.lower_line], c.lower_s)
        if upper - lower < c.need - 0.05:
            short += 1
    counts["clearances short"] = short
    return HeightResult(out_coords, out_spans, out_index, out_z, counts, out_along, out_connectors)


def _height_along(along: np.ndarray, z: np.ndarray, s: float) -> float:
    """The height at a position along a line (its running lengths `along`), linear between
    its vertices."""
    return float(np.interp(s, along, z))


def positions_many(
    given: np.ndarray,
    given_offsets: np.ndarray,
    coords: np.ndarray,
    offsets: np.ndarray,
    index: np.ndarray,
) -> np.ndarray:
    """The position of every vertex of the lines `coords` (line i from `offsets[i]`) along
    the lines `given` (line i from `given_offsets[i]`), the vertex v of the given lines being
    `coords[index[v]]`: a given vertex its running length along its given line, any other
    vertex the position of the given vertex before it plus its distance from that vertex.
    Every line's first vertex must be a given vertex (vertices are inserted only inside an
    edge), so the given vertex before an inserted one lies on its own line."""
    out = np.zeros(len(coords), dtype=np.float64)
    if len(coords) == 0:
        return out
    out[index] = cumulative_many(given, given_offsets)
    image = np.full(len(coords), -1, dtype=np.int64)
    image[index] = index
    firsts = offsets[:-1][np.diff(offsets) > 0]
    if np.any(image[firsts] < 0):
        raise ValueError("a line's first vertex is not a given vertex")
    before = np.maximum.accumulate(image)
    inserted = np.flatnonzero(image < 0)
    if len(inserted):
        base = before[inserted]
        dx = coords[inserted, 0] - coords[base, 0]
        dy = coords[inserted, 1] - coords[base, 1]
        out[inserted] = out[base] + ieeemath.norm(dx, dy)
    return out
