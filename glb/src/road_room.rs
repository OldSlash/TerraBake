//! The room a road has beside the lines that run along it, by which the natural and the model look
//! of the viewer draw it. The plain look draws a road as wide as the file states it, but a point is
//! joined in every look or in none, and the cuts on the ground are those of all the looks.
//!
//! The width a segment states is often that of the whole street or bridge: each of two one-way
//! carriageways states it, and drawn that wide each covers the other, the rails between them and the
//! walks beside them. Here a carriageway ends where the line beside it begins. On a bridge it also
//! reaches over a narrow gap to its neighbour, a little way in under a walk or rails, so that the
//! lines of one bridge make one deck.
use crate::{
    Cancel, in_order,
    net::{Line, Net, P, State, half_width, hypot, round, states},
    rules::span,
};
use anyhow::Result;
use std::collections::HashMap;

/// Metres of a square of the grid of edges.
const CELL_M: f64 = 60.;
/// The least cosine between lines that run side by side.
const ALONG: f64 = 0.97;
/// The most the heights of one deck differ, in metres.
const LEVEL_M: f64 = 1.5;
/// Of its stated half width, what a deck must have free beside a neighbour's stated one.
const LOOSE: f64 = 0.75;
/// Less than so many metres apart one deck cannot lie over another.
const APART_M: f64 = 4.5;
/// The widest gap to a walk or rails a deck is drawn across.
const BRIDGE_GAP_M: f64 = 3.5;
/// The same between two carriageways: wider apart they are two decks.
const TWIN_GAP_M: f64 = 0.3;
/// Metres between the points of a long edge of a deck.
const POINTS_M: f64 = 30.;
/// Metres between the places a long edge is measured at.
const SAMPLE_M: f64 = 15.;
/// So far a carriageway reaches in under what lies above it.
const UNDER_M: f64 = 0.25;
/// Of the class's half width, the least a road keeps on the ground.
const LEAST: f64 = 0.8;
/// So much a deck's room may change by without a new stretch.
const STEP_M: f64 = 0.4;
/// A bed of rails is drawn a little wider than its class.
const RAIL_BED: f64 = 1.15;

/// The bits of `State::joined` for the left and the right side, and the same with a walk or rails
/// there.
const JOINED: [[u8; 2]; 2] = [[1, 5], [2, 10]];

/// Points added along the long edges of the decks, so that a deck can follow what comes and goes
/// beside it, and of every line the place each vertex it had takes among those it has now; empty for
/// a line that got none. An edge on the ground at both ends gets none.
pub fn with_points(net: &Net) -> (Net, Vec<Vec<usize>>) {
    let mut out = Net {
        lines: Vec::with_capacity(net.lines.len()),
        parts: Vec::with_capacity(net.parts.len()),
        units: Vec::with_capacity(net.units.len()),
        places: Vec::with_capacity(net.units.len()),
        zs: Vec::with_capacity(net.units.len()),
        heights: Vec::with_capacity(net.units.len()),
        edges: Vec::with_capacity(net.units.len()),
        before: net.before.clone(),
        unit: net.unit,
    };
    let mut added = vec![vec![]; net.lines.len()];
    for (line, added) in net.lines.iter().zip(&mut added) {
        let first = out.units.len();
        let mut at = Vec::new();
        let more = net.parts[line.parts.clone()].iter().any(|part| {
            (part.vertices.start..part.vertices.end.saturating_sub(1))
                .any(|v| pieces(net, v).is_some_and(|n| n > 1.))
        });
        for part in &net.parts[line.parts.clone()] {
            let from = out.units.len();
            for v in part.vertices.clone() {
                at.push(out.units.len() - first);
                // (heights that went to metres and back)
                let z = if more {
                    net.heights[v] * 10.
                } else {
                    net.zs[v]
                };
                out.vertex(net.units[v], z);
                if v == part.last() {
                    continue;
                }
                let Some(n) = pieces(net, v) else {
                    continue;
                };
                let ([ax, ay], [bx, by]) = (net.units[v], net.units[v + 1]);
                let (dx, dy) = (bx - ax, by - ay);
                let (low, high) = (net.heights[v], net.heights[v + 1]);
                for i in 1..n as usize {
                    let i = i as f64;
                    let z = (low + (high - low) * i / n) * 10.;
                    out.vertex([ax + dx * i / n, ay + dy * i / n], z);
                }
            }
            let mut part = part.clone();
            part.vertices = from..out.units.len();
            out.parts.push(part);
        }
        let mut line = line.clone();
        line.vertices = first..out.units.len();
        if more {
            for s in line.spans.as_chunks_mut::<{ span::FIELDS }>().0 {
                for end in &mut s[2..] {
                    *end = at[*end as usize] as i32;
                }
            }
            *added = at;
        }
        let own = states(&line.spans, line.vertices.len());
        out.edges.extend(own);
        out.edges.resize(out.units.len(), State::default());
        out.lines.push(line);
    }
    (out, added)
}

/// Into how many pieces the edge after a vertex is cut; none where it is no edge of a deck.
fn pieces(net: &Net, v: usize) -> Option<f64> {
    let state = &net.edges[v];
    if !state.bridge || state.tunnel || (net.heights[v] == 0. && net.heights[v + 1] == 0.) {
        return None;
    }
    let [a, b] = [net.units[v], net.units[v + 1]];
    Some(round(hypot(b[0] - a[0], b[1] - a[1]) * net.unit / POINTS_M))
}

/// An edge of a line nothing hides.
struct Edge {
    line: usize,
    from: P,
    /// Its direction, and its length in metres.
    to: P,
    long: f64,
    /// Half its width, and half the widest it may be.
    half: f64,
    wide: f64,
    /// A walk or rails.
    up: bool,
    height: f64,
}

/// The free way to one side and to the other: how far, and whether a walk or rails end it.
#[derive(Clone, Copy)]
struct Free {
    far: [f64; 2],
    up: [bool; 2],
    /// The least way to any deck that is not clear above or below.
    tight: f64,
}

/// The edges of a net by the squares of a grid they lie in.
struct Beside {
    edges: Vec<Edge>,
    squares: HashMap<[i64; 2], Vec<u32>>,
}

/// Half the width of a line's class as it is drawn.
fn own_half(line: &Line) -> f64 {
    let half = half_width(line.way.width, &State::default(), line.oneway);
    half * if line.rail() { RAIL_BED } else { 1. }
}

impl Beside {
    fn new(net: &Net) -> Beside {
        let mut out = Beside {
            edges: Vec::with_capacity(net.units.len()),
            squares: HashMap::new(),
        };
        for (number, line) in net.lines.iter().enumerate() {
            let own = own_half(line);
            for part in &net.parts[line.parts.clone()] {
                for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                    let state = &net.edges[v];
                    let [a, b] = [net.places[v], net.places[v + 1]];
                    let long = hypot(b[0] - a[0], b[1] - a[1]);
                    if state.hidden() || long < 0.2 {
                        continue;
                    }
                    // a stated width narrower than the class is believed, a wider one may be the
                    // street's
                    let half = match state.width / 2. {
                        half if half <= 0. => own,
                        half if line.way.light => half,
                        half => half.min(own),
                    };
                    let square = |k: usize| {
                        let [p, q] = [a[k], b[k]];
                        let at = |v: f64| (v / CELL_M).floor() as i64;
                        at(p.min(q))..=at(p.max(q))
                    };
                    for i in square(0) {
                        for j in square(1) {
                            let own = out.squares.entry([i, j]).or_default();
                            own.push(out.edges.len() as u32);
                        }
                    }
                    out.edges.push(Edge {
                        line: number,
                        from: a,
                        to: [(b[0] - a[0]) / long, (b[1] - a[1]) / long],
                        long,
                        half,
                        wide: half.max(state.width / 2.),
                        up: line.way.light || line.rail(),
                        height: (net.heights[v] + net.heights[v + 1]) / 2.,
                    });
                }
            }
        }
        out
    }

    /// The free way from a place to the left and to the right of a direction, up to `reach`.
    fn free(&self, line: usize, [x, y]: P, [dx, dy]: P, height: f64, reach: f64) -> Free {
        let mut out = Free {
            far: [f64::INFINITY; 2],
            up: [false; 2],
            tight: f64::INFINITY,
        };
        let cells = |v: f64| {
            let at = |v: f64| (v / CELL_M).floor() as i64;
            at(v - reach)..=at(v + reach)
        };
        for i in cells(x) {
            for j in cells(y) {
                for &k in self.squares.get(&[i, j]).map_or(&[][..], Vec::as_slice) {
                    let by = &self.edges[k as usize];
                    let apart = (by.height - height).abs();
                    let cosine = by.to[0] * dx + by.to[1] * dy;
                    if by.line == line || apart > APART_M || cosine.abs() < ALONG {
                        continue;
                    }
                    // where the line across from the place meets this one
                    let [ax, ay] = by.from;
                    let along = ((x - ax) * dx + (y - ay) * dy) / cosine;
                    if along < 0. || along > by.long {
                        continue;
                    }
                    let across =
                        (ax + along * by.to[0] - x) * -dy + (ay + along * by.to[1] - y) * dx;
                    if across.abs() < 1. {
                        continue;
                    }
                    let side = usize::from(across <= 0.);
                    let way = (across.abs() - by.half).max(0.);
                    // a neighbour that keeps the width it states must not reach this one either
                    let stated = (across.abs() - by.wide).max(0.) / LOOSE;
                    out.tight = out.tight.min(way).min(stated);
                    if apart <= LEVEL_M && way < out.far[side] {
                        out.far[side] = way;
                        out.up[side] = by.up;
                    }
                }
            }
        }
        out
    }
}

/// A measure of the room at a place of an edge, with the length it stands for.
#[derive(Clone, Copy)]
struct Room {
    edge: usize,
    long: f64,
    free: Free,
}

/// The way that half of a run's length has at most, 0 to without end.
fn middle(room: &[Room], way: impl Fn(&Free) -> f64) -> f64 {
    let mut sorted: Vec<(f64, f64)> = room.iter().map(|r| (way(&r.free), r.long)).collect();
    sorted.sort_by(|a, b| a.0.total_cmp(&b.0));
    let half = room.iter().fold(0., |sum, r| sum + r.long) / 2.;
    let mut sum = 0.;
    let found = sorted.iter().find(|(_, long)| {
        sum += long;
        sum >= half
    });
    found.or(sorted.last()).map_or(f64::INFINITY, |r| r.0)
}

/// What a line gets: of every edge its new width in metres (0: as it was) and the sides on which the
/// deck goes on, and new places in units of some vertices.
struct Fitted {
    widths: Vec<f64>,
    joined: Vec<u8>,
    moved: Vec<(usize, P)>,
}

/// The two sides of an edge of a deck while they are worked out.
struct Row<'a> {
    edge: usize,
    room: &'a [Room],
    half: [f64; 2],
    up: [bool; 2],
    joined: u8,
}
impl Row<'_> {
    /// Joins a side to what lies beside it, if the gap is no wider than `gap`.
    fn join(&mut self, side: usize, half: f64, gap: f64) {
        let joins = |way: f64| way < half + gap;
        let usual = middle(self.room, |free| free.far[side]);
        let bit = JOINED[side][usize::from(self.up[side])];
        if self.joined & bit != 0 || !joins(usual) {
            return;
        }
        self.joined |= bit;
        // under a walk the widest place counts, but not much more than the usual one
        let ways = self.room.iter().map(|r| r.free.far[side]);
        let most = ways
            .filter(|way| joins(*way))
            .fold(f64::NEG_INFINITY, f64::max);
        let far = if self.up[side] {
            (usual + 1.5).min(most) + UNDER_M
        } else {
            usual
        };
        self.half[side] = far.max(1.2);
    }
}

/// The room of a road along its edges; none where nothing of it changes.
fn fit(net: &Net, beside: &Beside, number: usize) -> Option<Fitted> {
    let line = &net.lines[number];
    if line.rail() || line.way.light {
        return None;
    }
    let own = own_half(line);
    let first = line.vertices.start;
    let count = line.vertices.len().saturating_sub(1);
    let mut out = Fitted {
        widths: vec![0.; count],
        joined: vec![0; count],
        moved: vec![],
    };
    let mut changed = false;
    for part in &net.parts[line.parts.clone()] {
        if part.vertices.len() < 2 {
            continue;
        }
        let edges = &net.edges[part.first()..part.last()];
        let alike = |a: &State, b: &State| {
            (a.width, a.bridge, a.tunnel, a.enclosed) == (b.width, b.bridge, b.tunnel, b.enclosed)
        };
        let mut from = part.first();
        for run in edges.chunk_by(alike) {
            let state = &run[0];
            let run = from..from + run.len();
            from = run.end;
            let stated = line.half(state);
            if state.hidden() || (!state.bridge && stated <= own * 1.05) {
                continue;
            }
            let room = measured(net, beside, number, run.clone(), stated);
            if room.is_empty() {
                continue;
            }
            let [left, right] = [0, 1].map(|side| middle(&room, |free| free.far[side]));
            if !state.bridge {
                let half = (own * LEAST).max(stated.min(left).min(right));
                if half > stated - 0.05 {
                    continue;
                }
                out.widths[run.start - first..run.end - first].fill(2. * half);
                changed = true;
                continue;
            }
            // a stated width that runs over a neighbour is not this carriageway's own
            let half = if middle(&room, |free| free.tight) < stated {
                stated.min(own)
            } else {
                stated
            };
            let rows = rows(&room, half);
            if rows.iter().all(|row| row.joined == 0) && half > stated - 0.05 {
                continue;
            }
            // stretches along which that stays about the same
            let like = |a: &Row, b: &Row| {
                a.joined == b.joined && (0..2).all(|k| (b.half[k] - a.half[k]).abs() < STEP_M)
            };
            let mut i = 0;
            while i < rows.len() {
                let more = rows[i + 1..].iter().take_while(|row| like(&rows[i], row));
                let j = i + 1 + more.count();
                let far = |k: usize| {
                    rows[i..j]
                        .iter()
                        .fold(0f64, |most, row| most.max(row.half[k]))
                };
                let (l, r) = (far(0), far(1));
                let from = if i > 0 { rows[i].edge } else { run.start };
                let to = rows.get(j).map_or(run.end, |row| row.edge);
                out.widths[from - first..to - first].fill(l + r);
                out.joined[from - first..to - first].fill(rows[i].joined);
                shift(net, from..=to, (l - r) / 2., &mut out.moved);
                i = j;
            }
            changed = true;
        }
    }
    changed.then_some(out)
}

/// The room along a run of edges: a measure at every edge, of a long one of a deck several.
fn measured(
    net: &Net,
    beside: &Beside,
    line: usize,
    run: std::ops::Range<usize>,
    stated: f64,
) -> Vec<Room> {
    let mut out = vec![];
    for v in run {
        let ([ax, ay], [bx, by]) = (net.places[v], net.places[v + 1]);
        let long = hypot(bx - ax, by - ay);
        if long < 0.2 {
            continue;
        }
        let parts = if net.edges[v].bridge {
            (long / SAMPLE_M).ceil()
        } else {
            1.
        };
        let (low, high) = (net.heights[v], net.heights[v + 1]);
        for i in 0..parts as usize {
            let t = (i as f64 + 0.5) / parts;
            let at = [ax + (bx - ax) * t, ay + (by - ay) * t];
            let to = [(bx - ax) / long, (by - ay) / long];
            let height = low + (high - low) * t;
            out.push(Room {
                edge: v,
                long: long / parts,
                free: beside.free(line, at, to, height, stated + BRIDGE_GAP_M + 3.),
            });
        }
    }
    out
}

/// Edge by edge which sides of a deck go on, whether to what lies higher, and how far.
fn rows(room: &[Room], half: f64) -> Vec<Row<'_>> {
    let mut rows: Vec<Row> = room
        .chunk_by(|a, b| a.edge == b.edge)
        .map(|room| Row {
            edge: room[0].edge,
            room,
            half: [half; 2],
            up: [0, 1].map(|k| 2 * room.iter().filter(|r| r.free.up[k]).count() > room.len()),
            joined: 0,
        })
        .collect();
    let count = rows.len();
    for (side, bits) in JOINED.iter().enumerate() {
        for row in &mut rows {
            let gap = if row.up[side] {
                BRIDGE_GAP_M
            } else {
                TWIN_GAP_M
            };
            row.join(side, half, gap);
        }
        // a deck once joined goes on where the gap grows a little
        let mut spread = |to: usize, from: usize| {
            let from = &rows[from];
            if from.up[side] && rows[to].up[side] && from.joined & bits[0] != 0 {
                rows[to].join(side, half, BRIDGE_GAP_M + 1.5);
            }
        };
        (1..count).for_each(|i| spread(i, i - 1));
        (0..count - 1).rev().for_each(|i| spread(i, i + 1));
    }
    rows
}

/// The vertices of a stretch moved `by` metres to its left.
fn shift(net: &Net, vertices: std::ops::RangeInclusive<usize>, by: f64, out: &mut Vec<(usize, P)>) {
    if by.abs() < 0.05 {
        return;
    }
    let (from, to) = (*vertices.start(), *vertices.end());
    for v in vertices {
        let (a, b) = (
            net.units[from.max(v.saturating_sub(1))],
            net.units[to.min(v + 1)],
        );
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let long = hypot(dx, dy);
        if long != 0. {
            let [x, y] = net.units[v];
            let at = [x - dy / long * by / net.unit, y + dx / long * by / net.unit];
            out.push((v, at));
        }
    }
}

/// On which sides of a walk of a bridge a deck goes on: the edge they share has no parapet.
fn walk(net: &Net, beside: &Beside, number: usize) -> Option<Vec<u8>> {
    let line = &net.lines[number];
    if !line.way.light {
        return None;
    }
    let first = line.vertices.start;
    let mut out = vec![0; line.vertices.len().saturating_sub(1)];
    for part in &net.parts[line.parts.clone()] {
        for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
            let state = &net.edges[v];
            if !state.bridge || state.hidden() {
                continue;
            }
            let ([ax, ay], [bx, by]) = (net.units[v], net.units[v + 1]);
            let (dx, dy) = ((bx - ax) * net.unit, (by - ay) * net.unit);
            let long = hypot(dx, dy);
            if long < 0.2 {
                continue;
            }
            let half = half_width(line.way.width, state, false);
            let at = [(ax + bx) / 2. * net.unit, (ay + by) / 2. * net.unit];
            let height = (net.heights[v] + net.heights[v + 1]) / 2.;
            let to = [dx / long, dy / long];
            let free = beside.free(number, at, to, height, half + BRIDGE_GAP_M + 8.);
            for (far, bits) in free.far.iter().zip(JOINED) {
                if *far < half + BRIDGE_GAP_M + 1.5 {
                    out[v - first] |= bits[0];
                }
            }
        }
    }
    out.iter().any(|bits| *bits != 0).then_some(out)
}

/// The spans of a line with the widths of the edges that have a new one.
fn with_widths(spans: &[i32], widths: &[f64]) -> Vec<i32> {
    let mut out = vec![];
    let mut at = vec![0; widths.len()];
    for s in spans.as_chunks::<{ span::FIELDS }>().0 {
        if s[0] != span::WIDTH {
            out.extend(s);
            continue;
        }
        let from = s[2].max(0) as usize;
        for e in at.iter_mut().take(s[3].max(0) as usize).skip(from) {
            *e = s[1];
        }
    }
    for (at, width) in at.iter_mut().zip(widths) {
        if *width > 0. {
            *at = round(width * 10.).max(1.) as i32;
        }
    }
    let mut from = 0;
    for run in at.chunk_by(|a, b| a == b) {
        if run[0] > 0 {
            out.extend([span::WIDTH, run[0], from, from + run.len() as i32]);
        }
        from += run.len() as i32;
    }
    out
}

/// The net, whose decks got their points, with every road as wide as it has room and the lines of
/// bridge carriageways moved to the middle of their room.
pub fn fitted(net: Net, threads: usize, cancel: &Cancel) -> Result<Net> {
    let beside = Beside::new(&net);
    // without a stated width or a bridge a line is as wide as its class
    let spanned: Vec<usize> = (0..net.lines.len())
        .filter(|&n| !net.lines[n].spans.is_empty())
        .collect();
    let shares: Vec<&[usize]> = spanned.chunks(256).collect();
    let found = in_order(&shares, threads, cancel, |share| {
        let one = |&n: &usize| (n, fit(&net, &beside, n), walk(&net, &beside, n));
        Ok(share.iter().map(one).collect::<Vec<_>>())
    })?;
    drop(beside);
    let mut out = net;
    for (number, fitted, walk) in found.into_iter().flatten() {
        let vertices = out.lines[number].vertices.clone();
        let edges = vertices.start..vertices.end.saturating_sub(1);
        let mut joined = walk;
        if let Some(Fitted {
            widths,
            joined: bits,
            moved,
        }) = fitted
        {
            let line = &mut out.lines[number];
            let before = out.edges[edges.clone()].to_vec();
            out.before.edges.insert(number, before);
            line.spans = with_widths(&line.spans, &widths);
            let own = states(&line.spans, vertices.len());
            out.edges[edges.clone()].copy_from_slice(&own);
            // of a vertex between two stretches the later one counts
            let moved: HashMap<usize, P> = moved.into_iter().collect();
            for (v, at) in moved {
                if at != out.units[v] {
                    out.before.units.insert(v, out.units[v]);
                    out.units[v] = at;
                    out.places[v] = at.map(|c| c * out.unit);
                }
            }
            joined = bits.iter().any(|b| *b != 0).then_some(bits);
        }
        for (edge, bits) in edges.zip(joined.into_iter().flatten()) {
            out.edges[edge].joined = bits;
        }
    }
    Ok(out)
}
