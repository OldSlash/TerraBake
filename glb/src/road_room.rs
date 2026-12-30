//! The room a road has beside the lines that run along it, by which every look of the viewer draws it.
//!
//! How far a street on the ground reaches to either side is told (`street_widths`); it ends before a row
//! of mapped trees that stands within that, and its line goes over to the middle of what is left. On a
//! bridge the file has the carriageway's own width: it ends where the line beside it begins, and also
//! reaches over the gap to its neighbour, a little way in under a walk or rails, so that the lines of one bridge make one deck. A walk of such a deck stands on the
//! ground its road stands on. A road that runs back beside itself in tight turns is as narrow as they
//! leave it room.
//!
//! The bake works this out (`corrections`) and the file holds it; what a map is drawn from are the file's
//! numbers. Which way a walk rides on a bridge (`rides`) is asked when it is drawn.
use crate::{
    Cancel, City, deck_widths,
    drape::Ground,
    in_order, math,
    net::{Line, Net, P, Part, State, half_width, hypot, room_in_turns, round, states},
    rules::span,
    shifts::{self, Shift},
    street_widths::{Sides, is_open},
};
use anyhow::Result;
use std::collections::HashMap;

/// A shorter stretch of a deck at the end of a carriageway has nothing beside it that is its own, in metres.
const BRIEF_M: f64 = 12.;
/// Metres of a square of the grid of edges.
const CELL_M: f64 = 60.;
/// The least cosine between lines that run side by side.
const ALONG: f64 = 0.97;
/// The most the heights of one deck differ, in metres.
const LEVEL_M: f64 = 1.5;
/// The same for a walk, which has its road's height in the file.
const WALK_LEVEL_M: f64 = 0.5;
/// Of its stated half width, what a deck must have free beside a neighbour's stated one.
const LOOSE: f64 = 0.75;
/// Less than so many metres apart one deck cannot lie over another.
const APART_M: f64 = 4.5;
/// The widest gap to rails a deck is drawn across.
const BRIDGE_GAP_M: f64 = 3.5;
/// The widest between two ways of a bridge the file says the kind of: they stand on one ground.
const DECK_GAP_M: f64 = 10.;
/// Ways of a bridge whose own grounds lie farther apart are two storeys of it.
const STOREYS_M: f64 = 15.;
/// The same to a walk: the file gives one the road's height up to as far (`[bridges] gap_m`).
const WALK_GAP_M: f64 = 6.;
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
/// A row of trees along a stretch: so many of them at least, of which each stands for so many metres to
/// either side, along this share of the stretch; and the carriageway ends so far before the middle of the
/// trunks of all but this share of them.
const ROW_LEAST: usize = 3;
const ROW_REACH_M: f64 = 12.;
const ROW_ALONG: f64 = 0.5;
const ROW_CLEAR_M: f64 = 0.6;
const ROW_BEFORE: f64 = 0.25;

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
        carried: HashMap::new(),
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
        let own = states(&line.spans, line.vertices.len(), |v| out.zs[first + v]);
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

/// What a line is to the road beside it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Road,
    Walk,
    Rails,
}
impl Kind {
    /// The widest gap to it that a deck is drawn across.
    fn gap(self) -> f64 {
        match self {
            Kind::Road => TWIN_GAP_M,
            Kind::Walk => WALK_GAP_M,
            Kind::Rails => BRIDGE_GAP_M,
        }
    }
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
    kind: Kind,
    /// At its two ends.
    heights: [f64; 2],
    /// Its first vertex, of a deck.
    deck: Option<usize>,
    /// Of a deck, `built_of`.
    built: i32,
}
impl Edge {
    fn height(&self, t: f64) -> f64 {
        self.heights[0] + t * (self.heights[1] - self.heights[0])
    }
}

/// The free way to one side and to the other: how far, and what ends it.
#[derive(Clone, Copy)]
struct Free {
    far: [f64; 2],
    by: [Kind; 2],
    /// The least way to any deck that is not clear above or below.
    tight: f64,
}

/// One number for the ways that may be of one bridge of a known kind: built alike, at one level, and
/// railways by themselves, which often have a storey of their own; 0 for any other.
fn built_of(line: &Line, state: &State) -> i32 {
    if !state.bridge || state.structure == 0 {
        return 0;
    }
    let rails = line.rail() && line.way.name != "tram";
    1000 * i32::from(rails) + 100 * state.structure + 50 + state.order
}

/// The edges of a net by the squares of a grid they lie in.
struct Beside {
    /// The mapped trees by the same squares.
    trees: HashMap<[i64; 2], Vec<P>>,
    edges: Vec<Edge>,
    /// How far each line runs on bridges of a known kind.
    runs: Vec<f64>,
    squares: HashMap<[i64; 2], Vec<u32>>,
}

/// Half the width of a line's class as it is drawn.
fn own_half(line: &Line) -> f64 {
    let half = half_width(line.way.width, &State::default(), line.oneway);
    half * if line.rail() { RAIL_BED } else { 1. }
}

impl Beside {
    fn new(net: &Net, trees: &[P]) -> Beside {
        let mut planted: HashMap<_, Vec<P>> = HashMap::new();
        for &at in trees {
            let square = at.map(|v| (v / CELL_M).floor() as i64);
            planted.entry(square).or_default().push(at);
        }
        let mut out = Beside {
            trees: planted,
            edges: Vec::with_capacity(net.units.len()),
            runs: vec![0.; net.lines.len()],
            squares: HashMap::new(),
        };
        for (number, line) in net.lines.iter().enumerate() {
            let own = own_half(line);
            let kind = match (line.way.light, line.rail()) {
                (true, _) => Kind::Walk,
                (_, true) => Kind::Rails,
                _ => Kind::Road,
            };
            for part in &net.parts[line.parts.clone()] {
                for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                    let state = &net.edges[v];
                    let [a, b] = [net.places[v], net.places[v + 1]];
                    let long = hypot(b[0] - a[0], b[1] - a[1]);
                    if state.hidden() || long < 0.2 {
                        continue;
                    }
                    // a stated width narrower than the class is believed, a wider one may be the
                    // street's but on a bridge
                    let half = match state.width / 2. {
                        half if half <= 0. => own,
                        half if line.way.light || state.bridge => half,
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
                    let built = built_of(line, state);
                    if built != 0 {
                        out.runs[number] += long;
                    }
                    out.edges.push(Edge {
                        line: number,
                        from: a,
                        to: [(b[0] - a[0]) / long, (b[1] - a[1]) / long],
                        long,
                        half,
                        wide: half.max(state.width / 2.),
                        kind,
                        heights: [net.heights[v], net.heights[v + 1]],
                        deck: state.bridge.then_some(v),
                        built,
                    });
                }
            }
        }
        out
    }

    /// The way to a row of mapped trees on either side of a run of edges, of the trees that stand between
    /// `least` and `most` from the middle; infinity where there is none.
    fn rows(&self, net: &Net, run: std::ops::Range<usize>, [least, most]: [f64; 2]) -> [f64; 2] {
        // of each tree how far along it stands and how far aside
        let mut sides: [Vec<P>; 2] = [vec![], vec![]];
        let mut long = 0.;
        for v in run {
            let (a, b) = (net.places[v], net.places[v + 1]);
            let way = [b[0] - a[0], b[1] - a[1]];
            let length = hypot(way[0], way[1]);
            if length < 0.2 {
                continue;
            }
            let squares = [0, 1].map(|k| {
                let of = |at: f64| (at / CELL_M).floor() as i64;
                of(a[k].min(b[k]) - most)..=of(a[k].max(b[k]) + most)
            });
            for x in squares[0].clone() {
                for tree in squares[1]
                    .clone()
                    .filter_map(|y| self.trees.get(&[x, y]))
                    .flatten()
                {
                    let from = [tree[0] - a[0], tree[1] - a[1]];
                    let along = (from[0] * way[0] + from[1] * way[1]) / length;
                    let across = (from[1] * way[0] - from[0] * way[1]) / length;
                    if (0. ..length).contains(&along) && (least..=most).contains(&across.abs()) {
                        sides[usize::from(across <= 0.)].push([long + along, across.abs()]);
                    }
                }
            }
            long += length;
        }
        sides.map(|mut row| {
            if row.len() < ROW_LEAST {
                return f64::INFINITY;
            }
            row.sort_by(|a, b| a[0].total_cmp(&b[0]));
            let (mut covered, mut end) = (0., 0f64);
            for [at, _] in &row {
                let next = long.min(at + ROW_REACH_M);
                covered += f64::max(0., next - end.max(at - ROW_REACH_M));
                end = end.max(next);
            }
            if covered < ROW_ALONG * long {
                return f64::INFINITY;
            }
            row.sort_by(|a, b| a[1].total_cmp(&b[1]));
            row[(ROW_BEFORE * row.len() as f64) as usize][1] - ROW_CLEAR_M
        })
    }

    /// The free way from a place to the left and to the right of a direction, up to `reach`. On a bridge
    /// (`own` over 0, half the width of the deck itself) two carriageways that would lie over one another
    /// meet between their lines.
    fn free(
        &self,
        line: usize,
        [x, y]: P,
        [dx, dy]: P,
        height: f64,
        (reach, own): (f64, f64),
    ) -> Free {
        let mut out = Free {
            far: [f64::INFINITY; 2],
            by: [Kind::Road; 2],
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
                    let cosine = by.to[0] * dx + by.to[1] * dy;
                    if by.line == line || cosine.abs() < ALONG {
                        continue;
                    }
                    // where the line across from the place meets this one
                    let [ax, ay] = by.from;
                    let along = ((x - ax) * dx + (y - ay) * dy) / cosine;
                    if along < 0. || along > by.long {
                        continue;
                    }
                    let higher = (by.height(along / by.long) - height).abs();
                    if higher > APART_M {
                        continue;
                    }
                    let across =
                        (ax + along * by.to[0] - x) * -dy + (ay + along * by.to[1] - y) * dx;
                    if across.abs() < 1. {
                        continue;
                    }
                    let side = usize::from(across <= 0.);
                    let apart = across.abs();
                    let way = if own > 0. && by.kind == Kind::Road && apart < own + by.half {
                        apart * own / (own + by.half)
                    } else {
                        (apart - by.half).max(0.)
                    };
                    let one = higher
                        <= if by.kind == Kind::Walk && own > 0. {
                            WALK_LEVEL_M
                        } else {
                            LEVEL_M
                        };
                    // a neighbour that keeps the width it states must not reach this one either
                    if own == 0. || !one {
                        let stated = (apart - by.wide).max(0.) / LOOSE;
                        out.tight = out.tight.min(way).min(stated);
                    }
                    if one && way < out.far[side] {
                        out.far[side] = way;
                        out.by[side] = by.kind;
                    }
                }
            }
        }
        out
    }

    /// The nearest road on whose deck a walk of half the width `half` lies at a place: the edge, how far
    /// along it, 0 to 1, and the bits of the side. `built`: of another way on a bridge of that kind, the
    /// longest way beside it on the same bridge, where that is another: it has the fewest ends, each of
    /// which it would stand on.
    fn under(
        &self,
        line: usize,
        [x, y]: P,
        [dx, dy]: P,
        height: f64,
        half: f64,
        built: i32,
    ) -> Option<(&Edge, f64, u8)> {
        let reach = WALK_GAP_M + 12.;
        let cells = |v: f64| {
            let at = |v: f64| (v / CELL_M).floor() as i64;
            at(v - reach)..=at(v + reach)
        };
        let mut best = None;
        let (mut least, most) = if built != 0 {
            (-self.runs[line], DECK_GAP_M)
        } else {
            (f64::INFINITY, WALK_GAP_M + 1.5)
        };
        for i in cells(x) {
            for j in cells(y) {
                for &k in self.squares.get(&[i, j]).map_or(&[][..], Vec::as_slice) {
                    let by = &self.edges[k as usize];
                    let cosine = by.to[0] * dx + by.to[1] * dy;
                    let other = if built != 0 {
                        by.kind == Kind::Walk || by.built != built
                    } else {
                        by.kind != Kind::Road
                    };
                    if by.line == line || other || by.deck.is_none() || cosine.abs() < ALONG {
                        continue;
                    }
                    let [ax, ay] = [x - by.from[0], y - by.from[1]];
                    let along = ax * by.to[0] + ay * by.to[1];
                    // a little beyond its end the walk still goes by it
                    if along < -3. || along > by.long + 3. {
                        continue;
                    }
                    let across = ax * -by.to[1] + ay * by.to[0];
                    let gap = across.abs() - by.half - half;
                    let t = (along / by.long).clamp(0., 1.);
                    let order = if built != 0 { -self.runs[by.line] } else { gap };
                    if gap > most
                        || order > least
                        || (order == least && (built == 0 || by.line > line))
                        || (by.height(t) - height).abs() > WALK_LEVEL_M
                    {
                        continue;
                    }
                    least = order;
                    let side = usize::from(across * cosine > 0.);
                    best = Some((by, t, JOINED[side][0]));
                }
            }
        }
        best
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
/// deck goes on, and the stretches that move over.
struct Fitted {
    widths: Vec<f64>,
    joined: Vec<u8>,
    shifts: Vec<Shift>,
}

/// How the lines of a net were moved.
#[derive(Clone, Debug, Default)]
pub struct Moves {
    /// By line, its vertices counted from its first.
    pub shifts: Vec<Vec<Shift>>,
    /// How far some vertices then lie from there, east and north in units, where carriageways part on a deck.
    pub apart: Vec<(usize, P)>,
}

/// The two sides of an edge of a deck while they are worked out.
struct Row<'a> {
    edge: usize,
    room: &'a [Room],
    half: [f64; 2],
    by: [Kind; 2],
    joined: u8,
}
impl Row<'_> {
    /// Whether a walk or rails end the room on a side.
    fn up(&self, side: usize) -> bool {
        self.by[side] != Kind::Road
    }
    /// Joins a side to what lies beside it, if the gap is no wider than `gap`.
    fn join(&mut self, side: usize, half: f64, gap: f64) {
        let joins = |way: f64| way < half + gap;
        let usual = middle(self.room, |free| free.far[side]);
        let bit = JOINED[side][usize::from(self.up(side))];
        if self.joined & bit != 0 || !joins(usual) {
            return;
        }
        self.joined |= bit;
        // under a walk the widest place counts, but not much more than the usual one
        let ways = self.room.iter().map(|r| r.free.far[side]);
        let most = ways
            .filter(|way| joins(*way))
            .fold(f64::NEG_INFINITY, f64::max);
        let far = if self.up(side) {
            (usual + 1.5).min(most) + UNDER_M
        } else {
            usual
        };
        self.half[side] = far.max(1.2);
    }
}

/// How far a stretch of a street on the ground reaches to either side (`street_widths`), no farther than to a row of trees
/// in it; none where that is as far as it was (`half`).
fn street(
    net: &Net,
    beside: &Beside,
    run: std::ops::Range<usize>,
    sides: [f64; 2],
    [own, half]: [f64; 2],
) -> Option<[f64; 2]> {
    let [mut l, mut r] = sides;
    if !beside.trees.is_empty() && l.max(r) > own {
        let rows = beside.rows(net, run, [own * LEAST, l.max(r)]);
        let rows = rows.map(|far| far.max(own * LEAST));
        l = l.min(rows[0]);
        r = r.min(rows[1]);
    }
    ((l - half).abs() >= 0.05 || (r - half).abs() >= 0.05).then_some([l, r])
}

/// The room of a road along its edges; none where nothing of it changes. `sides`: how far it reaches as a street.
fn fit(net: &Net, beside: &Beside, number: usize, sides: [f64; 2]) -> Option<Fitted> {
    let line = &net.lines[number];
    let walk = line.way.light;
    if line.rail() || (walk && beside.trees.is_empty()) {
        return None;
    }
    let own = own_half(line);
    let first = line.vertices.start;
    let count = line.vertices.len().saturating_sub(1);
    let mut out = Fitted {
        widths: vec![0.; count],
        joined: vec![0; count],
        shifts: vec![],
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
            if state.hidden() {
                continue;
            }
            if sides != [0.; 2] && is_open(&net.edges[line.vertices.clone()], run.start - first) {
                if let Some([l, r]) = street(net, beside, run.clone(), sides, [own, stated]) {
                    out.widths[run.start - first..run.end - first].fill(l + r);
                    shift(run.start..=run.end, (l - r) / 2., &mut out.shifts);
                    changed = true;
                }
                continue;
            }
            // of a walk only a row of trees ends the width it states
            if (state.bridge && walk) || (!state.bridge && stated <= own * 1.05) {
                continue;
            }
            let room = measured(net, beside, number, run.clone(), stated);
            if room.is_empty() {
                continue;
            }
            let [left, right] = [0, 1].map(|side| middle(&room, |free| free.far[side]));
            if !state.bridge {
                let least = own * LEAST;
                let narrowest = if walk { stated } else { left.min(right) };
                let trees = beside.rows(net, run.clone(), [least, stated]);
                let half = least.max(stated.min(narrowest).min(trees[0]).min(trees[1]));
                if half > stated - 0.05 {
                    continue;
                }
                out.widths[run.start - first..run.end - first].fill(2. * half);
                changed = true;
                continue;
            }
            // a stated width that runs over what lies a little higher or lower is not this carriageway's own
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
            let mut stretches = vec![];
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
                stretches.push((from..to, [l, r], rows[i].joined));
                i = j;
            }
            if line.oneway {
                brief(net, part, &mut stretches);
            }
            for (edges, [l, r], joined) in stretches {
                out.widths[edges.start - first..edges.end - first].fill(l + r);
                out.joined[edges.start - first..edges.end - first].fill(joined);
                shift(edges.start..=edges.end, (l - r) / 2., &mut out.shifts);
            }
            changed = true;
        }
    }
    if walk {
        return changed.then_some(out);
    }
    // the roads of a mountain pass, whose turns lie closer to one another than they are wide
    let lies: Vec<bool> = line
        .vertices
        .clone()
        .map(|v| {
            let state = &net.edges[v];
            let level = net.heights[v] == 0. && net.heights.get(v + 1).is_none_or(|h| *h == 0.);
            !state.bridge && !state.hidden() && level
        })
        .collect();
    let parts = net.parts[line.parts.clone()].iter().map(|part| {
        let own = part.first() - first..part.vertices.end - first;
        (&net.places[part.vertices.clone()], &lies[own])
    });
    let room = room_in_turns(parts);
    if room.is_finite() {
        // half as wide as its class at least
        let most = room.max(half_width(line.way.width, &State::default(), line.oneway));
        for (k, width) in out.widths.iter_mut().enumerate().filter(|(k, _)| lies[*k]) {
            let stated = 2. * line.half(&net.edges[first + k]);
            let wide = if *width > 0. { *width } else { stated };
            if most < wide {
                *width = most;
                changed = true;
            }
        }
    }
    changed.then_some(out)
}

/// A stretch of the deck of one carriageway: its edges, how far it reaches to either side, and on which the deck goes on.
type Stretch = (std::ops::Range<usize>, [f64; 2], u8);

/// Where the carriageways of a bridge part their lines begin at one point, and what lies beside the first metres of one lies beside the
/// other: a short stretch at the end of a part has the room of the one it goes on in.
fn brief(net: &Net, part: &Part, stretches: &mut [Stretch]) {
    let count = stretches.len();
    let long = |edges: &std::ops::Range<usize>| -> f64 {
        let edge = |v: usize| {
            let (a, b) = (net.places[v], net.places[v + 1]);
            hypot(b[0] - a[0], b[1] - a[1])
        };
        edges.clone().map(edge).sum()
    };
    if count < 2 {
        return;
    }
    for (k, next) in [(0, 1), (count - 1, count - 2)] {
        let edges = &stretches[k].0;
        let ends = edges.start == part.first() || edges.end == part.last();
        if ends && long(edges) < BRIEF_M {
            let (_, room, bits) = stretches[next].clone();
            (stretches[k].1, stretches[k].2) = (room, bits);
        }
    }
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
        let bridge = net.edges[v].bridge;
        let parts = if bridge { (long / SAMPLE_M).ceil() } else { 1. };
        let own = if bridge { stated } else { 0. };
        let (low, high) = (net.heights[v], net.heights[v + 1]);
        for i in 0..parts as usize {
            let t = (i as f64 + 0.5) / parts;
            let at = [ax + (bx - ax) * t, ay + (by - ay) * t];
            let to = [(bx - ax) / long, (by - ay) / long];
            let height = low + (high - low) * t;
            out.push(Room {
                edge: v,
                long: long / parts,
                free: beside.free(line, at, to, height, (reach(stated), own)),
            });
        }
    }
    out
}

/// How far out from its middle a road looks for what lies beside it, by half the width it states.
fn reach(stated: f64) -> f64 {
    stated + WALK_GAP_M + 3.
}

/// Edge by edge which sides of a deck go on, whether to what lies higher, and how far.
fn rows(room: &[Room], half: f64) -> Vec<Row<'_>> {
    let mut rows: Vec<Row> = room
        .chunk_by(|a, b| a.edge == b.edge)
        .map(|room| Row {
            edge: room[0].edge,
            room,
            half: [half; 2],
            by: [0, 1].map(|k| {
                let over = room.iter().map(|r| r.free.by[k]);
                let over: Vec<Kind> = over.filter(|by| *by != Kind::Road).collect();
                if 2 * over.len() > room.len() {
                    over[over.len() / 2]
                } else {
                    Kind::Road
                }
            }),
            joined: 0,
        })
        .collect();
    let count = rows.len();
    for (side, bits) in JOINED.iter().enumerate() {
        for row in &mut rows {
            row.join(side, half, row.by[side].gap());
        }
        // a deck once joined goes on where the gap grows a little
        let mut spread = |to: usize, from: usize| {
            let from = &rows[from];
            if from.up(side) && rows[to].up(side) && from.joined & bits[0] != 0 {
                let gap = rows[to].by[side].gap() + 1.5;
                rows[to].join(side, half, gap);
            }
        };
        (1..count).for_each(|i| spread(i, i - 1));
        (0..count - 1).rev().for_each(|i| spread(i, i + 1));
    }
    rows
}

/// A stretch moves `by` metres to its left, if that is worth it.
fn shift(vertices: std::ops::RangeInclusive<usize>, by: f64, out: &mut Vec<Shift>) {
    let by = shifts::whole(by);
    if by != 0. {
        let (from, to) = vertices.into_inner();
        out.push(Shift { from, to, by });
    }
}

/// Of a vertex of a walk on the deck of a road, or of a way on a bridge of a known kind, the place there: the line, its vertex before the place and
/// how far on to the next, 0 to 1.
pub type Ride = (usize, (usize, usize, f64));

/// On which sides of a walk of a bridge the deck of its road goes on, where no parapet stands, and what its
/// vertices ride on. Other ways take the ground of the longest one of their bridge, else each of two
/// carriageways would stand on that of its own ends, metres apart; they part no parapet from it.
fn walk(net: &Net, beside: &Beside, number: usize) -> Option<(Vec<u8>, Vec<Ride>)> {
    let line = &net.lines[number];
    let light = line.way.light;
    let first = line.vertices.start;
    let mut out = vec![0; line.vertices.len().saturating_sub(1)];
    let mut rides: Vec<Ride> = vec![];
    for part in &net.parts[line.parts.clone()] {
        for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
            let state = &net.edges[v];
            if !state.bridge || state.hidden() || !(light || state.structure != 0) {
                continue;
            }
            let built = if light { 0 } else { built_of(line, state) };
            let ([ax, ay], [bx, by]) = (net.units[v], net.units[v + 1]);
            let (dx, dy) = ((bx - ax) * net.unit, (by - ay) * net.unit);
            let long = hypot(dx, dy);
            if long < 0.2 {
                continue;
            }
            let half = half_width(line.way.width, state, false);
            let to = [dx / long, dy / long];
            let (low, high) = (net.heights[v], net.heights[v + 1]);
            let at = |t: f64| {
                let place = [ax * net.unit + dx * t, ay * net.unit + dy * t];
                beside.under(number, place, to, low + (high - low) * t, half, built)
            };
            if light {
                out[v - first] = at(0.5).map_or(0, |road| road.2);
            }
            // (of two edges of a road that meet beside it the last bits decide, so both ends are told along the edge)
            for (end, t) in [(v, 0.), (v + 1, 1.)] {
                if net.heights[end] <= 0. || rides.iter().any(|ride| ride.0 == end) {
                    continue;
                }
                if let Some((road, on, _)) = at(t) {
                    rides.extend(road.deck.map(|before| (end, (road.line, before, on))));
                }
            }
        }
    }
    let some = !rides.is_empty() || out.iter().any(|bits| *bits != 0);
    some.then_some((out, rides))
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

/// Every ramp as wide as its bridge: of a one-way line of an expressway the lanes are known on its bridges alone,
/// and the way from there down to the junction, for which the file states nothing, has that many too. Only
/// where its class is wider.
fn ramps(net: &mut Net) {
    for line in &mut net.lines {
        if !line.oneway || line.rail() || !matches!(line.way.name, "motorway" | "trunk") {
            continue;
        }
        let edges = line.vertices.start..line.vertices.end.saturating_sub(1);
        let own = &net.edges[edges.clone()];
        let known: Vec<usize> = (0..own.len())
            .filter(|&e| own[e].bridge && own[e].width > 0.)
            .collect();
        if known.is_empty() {
            continue;
        }
        let class = 2. * half_width(line.way.width, &State::default(), true);
        let mut widths = vec![0.; own.len()];
        for (e, width) in widths.iter_mut().enumerate() {
            if own[e].tunnel || own[e].bridge || own[e].width > 0. {
                continue;
            }
            let next = known.partition_point(|&k| k < e);
            let near = match (next.checked_sub(1).map(|k| known[k]), known.get(next)) {
                (Some(before), Some(&after)) if after - e < e - before => after,
                (Some(before), _) => before,
                (None, Some(&after)) => after,
                (None, None) => continue,
            };
            if own[near].width < class - STEP_M {
                *width = own[near].width;
            }
        }
        if widths.iter().any(|width| *width > 0.) {
            line.spans = with_widths(&line.spans, &widths);
            let zs = &net.zs[line.vertices.clone()];
            let own = states(&line.spans, line.vertices.len(), |v| zs[v]);
            net.edges[edges].copy_from_slice(&own);
        }
    }
}

/// Every deck as wide on its way as its road stays the same (`deck_widths`).
pub(crate) fn even_decks(net: &mut Net, lanes: deck_widths::Lanes) {
    let line_of = |net: &Net, v: usize| net.lines.partition_point(|line| line.vertices.end <= v);
    let evened = deck_widths::evened(net, lanes);
    let numbered: Vec<_> = evened
        .into_iter()
        .map(|own| (line_of(net, own.0), own))
        .collect();
    for own in numbered.chunk_by(|a, b| a.0 == b.0) {
        let line = &net.lines[own[0].0];
        let vertices = line.vertices.clone();
        let mut widths = vec![0.; vertices.len() - 1];
        for (_, (edge, width)) in own {
            widths[edge - vertices.start] = *width;
        }
        let spans = with_widths(&line.spans, &widths);
        let zs = &net.zs[vertices.clone()];
        let states = states(&spans, vertices.len(), |v| zs[v]);
        net.lines[own[0].0].spans = spans;
        net.edges[vertices.start..vertices.end - 1].copy_from_slice(&states);
    }
}

/// The numbers of the lines something may be known of beside them: without a stated width or a bridge a
/// line is as wide as its class, but for a road in its turns.
fn spanned(net: &Net) -> Vec<usize> {
    (0..net.lines.len())
        .filter(|&n| {
            let line = &net.lines[n];
            !line.spans.is_empty() || !(line.way.light || line.rail())
        })
        .collect()
}

/// What the vertices of walks on the decks of roads, and of the ways of a bridge of a known kind, ride on.
///
/// # Errors
///
/// Once `cancel` is set.
pub fn rides(net: &Net, threads: usize, cancel: &Cancel) -> Result<Vec<Ride>> {
    let beside = Beside::new(net, &[]);
    let lines = spanned(net);
    let shares: Vec<&[usize]> = lines.chunks(256).collect();
    let found = in_order(&shares, threads, cancel, |share| {
        let own = share.iter().filter_map(|&n| walk(net, &beside, n));
        Ok(own.flat_map(|(_, rides)| rides).collect::<Vec<_>>())
    })?;
    Ok(found.into_iter().flatten().collect())
}

/// The net, whose decks got their points, with every road as wide as it has room and the lines of
/// bridge carriageways moved to the middle of their room; and how they were moved.
/// `sides`: how far each reaches on the ground (`street_widths`); `trees`: the places of the mapped trees, whose rows
/// end a road.
///
/// # Errors
///
/// Once `cancel` is set.
pub fn fitted(
    mut net: Net,
    sides: &Sides,
    trees: &[P],
    threads: usize,
    cancel: &Cancel,
) -> Result<(Net, Moves)> {
    ramps(&mut net);
    let beside = Beside::new(&net, trees);
    let spanned = spanned(&net);
    let shares: Vec<&[usize]> = spanned.chunks(256).collect();
    let found = in_order(&shares, threads, cancel, |share| {
        let one = |&n: &usize| {
            (
                n,
                fit(&net, &beside, n, sides.reach[n]),
                walk(&net, &beside, n),
            )
        };
        Ok(share.iter().map(one).collect::<Vec<_>>())
    })?;
    drop(beside);
    let given = net.units.clone();
    let mut out = net;
    // how far each vertex goes to the left when every road is taken by itself; between two stretches the later one counts
    let mut by = vec![0.; given.len()];
    for (number, fitted, walk) in found.into_iter().flatten() {
        let vertices = out.lines[number].vertices.clone();
        let edges = vertices.start..vertices.end.saturating_sub(1);
        let mut joined = walk.map(|(bits, _)| bits);
        if let Some(Fitted {
            widths,
            joined: bits,
            shifts,
        }) = fitted
        {
            let line = &mut out.lines[number];
            line.spans = with_widths(&line.spans, &widths);
            let zs = &out.zs[vertices.clone()];
            let own = states(&line.spans, vertices.len(), |v| zs[v]);
            out.edges[edges.clone()].copy_from_slice(&own);
            for own in shifts {
                by[own.from..=own.to].fill(own.by);
            }
            joined = bits.iter().any(|b| *b != 0).then_some(bits);
        }
        for (edge, bits) in edges.zip(joined.into_iter().flatten()) {
            out.edges[edge].joined = bits;
        }
    }
    let shifts = shifts::shared(&out, &by, &sides.tight);
    for (line, own) in shifts.iter().enumerate() {
        shifts::moved(&mut out, &given, line, own);
    }
    let apart = part_at_forks(&mut out, &given);
    Ok((out, Moves { shifts, apart }))
}

/// The net of a file with corrections as it is drawn: every line where they put it, as wide as they make it, with what goes on
/// beside its edges; of any other file the net as it is. `net`: with its data and the points of its decks (`with_points`).
pub fn corrected(mut net: Net, city: &City) -> Net {
    if !city.corrected {
        return net;
    }
    let rows: Vec<_> = city.layer("segments").collect();
    let given = net.units.clone();
    for number in 0..net.lines.len() {
        let line = &net.lines[number];
        let Some(road) = rows[line.number].road.as_ref() else {
            continue;
        };
        let (first, last) = (line.vertices.start, line.vertices.end.saturating_sub(1));
        let own = road.spans.as_chunks::<{ span::FIELDS }>().0.iter();
        let mut shifts: Vec<Shift> = own
            .filter(|own| own[0] == span::SHIFT)
            .map(|&[_, value, from, to]| {
                let [from, to] =
                    [from, to].map(|v| (last - first).min(usize::try_from(v).unwrap_or(0)));
                let by = f64::from(value) * span::FINE_M;
                Shift { from, to, by }
            })
            .collect();
        // one alone from 0 to 0 is the whole line
        if let [own] = &mut shifts[..]
            && own.to == 0
        {
            own.to = last - first;
        }
        shifts::moved(&mut net, &given, number, &shifts);
        for &[kind, value, from, to] in road.spans.as_chunks::<{ span::FIELDS }>().0 {
            let at = |v: i32| last.min(first + usize::try_from(v).unwrap_or(0));
            let vertex = matches!(kind, span::EAST | span::NORTH);
            // a range from 0 to 0 is the whole line
            let (from, to) = match to {
                0 if !vertex => (first, last),
                to => (at(from), at(to)),
            };
            let metres = f64::from(value) * span::FINE_M;
            match kind {
                span::BESIDE => net.edges[from..to]
                    .iter_mut()
                    .for_each(|e| e.joined = value as u8),
                span::CORRECTED => {
                    let wide = f64::from(value) / 10.;
                    net.edges[from..to].iter_mut().for_each(|e| e.width = wide);
                }
                span::EAST => net.units[from][0] += metres / net.unit,
                span::NORTH => net.units[from][1] += metres / net.unit,
                _ => {}
            }
        }
    }
    net.places = net
        .units
        .iter()
        .map(|at| at.map(|c| c * net.unit))
        .collect();
    net
}

/// So far from a fork on a deck a carriageway comes back to its line.
const FORK_M: f64 = 60.;
/// So far it is looked which way it goes.
const FORK_LOOK_M: f64 = 15.;
/// And at most by such an angle it turns off from the deck, or the two have a surface in common (`junctions`).
const FORK_ON: f64 = 30. * std::f64::consts::PI / 180.;
/// Of the deck's width all carriageways together take at least so much, and each at most.
const FORK_FILL: [f64; 2] = [0.8, 0.75];

/// The end of a raised road at a fork: its line, its vertex there, whether it begins there, and its other end.
#[derive(Clone, Copy)]
struct End {
    line: usize,
    v: usize,
    leaves: bool,
    to: usize,
}
impl End {
    /// Its vertices from the fork on.
    fn vertices(self) -> Vec<usize> {
        if self.leaves {
            (self.v..=self.to).collect()
        } else {
            (self.to..=self.v).rev().collect()
        }
    }
}

/// Where a deck of both directions goes on in carriageways of one direction, the data have all of them begin at its
/// middle, so that they would narrow to a neck before it: moves their beginnings over to the half of that deck each belongs
/// to, and lets them come back to their own lines. `given`: the places as the file has them.
fn part_at_forks(net: &mut Net, given: &[P]) -> Vec<(usize, P)> {
    let mut apart = vec![];
    let mut places: Vec<Vec<End>> = vec![];
    let mut known: HashMap<[u64; 2], usize> = HashMap::new();
    for (number, line) in net.lines.iter().enumerate() {
        if line.rail() || line.way.light || line.flat {
            continue;
        }
        for part in &net.parts[line.parts.clone()] {
            let (from, last) = (part.vertices.start, part.vertices.end.saturating_sub(1));
            if last <= from {
                continue;
            }
            for (v, leaves, to) in [(from, true, last), (last, false, from)] {
                if net.heights[v] > 0. {
                    let at = *known
                        .entry(given[v].map(f64::to_bits))
                        .or_insert(places.len());
                    if at == places.len() {
                        places.push(vec![]);
                    }
                    places[at].push(End {
                        line: number,
                        v,
                        leaves,
                        to,
                    });
                }
            }
        }
    }
    let away = |a: usize, b: usize| hypot(given[b][0] - given[a][0], given[b][1] - given[a][1]);
    for ends in places.iter().filter(|ends| (3..=5).contains(&ends.len())) {
        let mut whole = ends.iter().filter(|end| !net.lines[end.line].oneway);
        let (Some(&deck), None) = (whole.next(), whole.next()) else {
            continue;
        };
        // which way an end goes, from its first metres
        let direction = |end: End| {
            let own = end.vertices();
            let far = |v: &&usize| away(end.v, **v) * net.unit >= FORK_LOOK_M;
            let k = own[1..].iter().find(far).copied().unwrap_or(end.to);
            let long = match away(end.v, k) {
                0. => 1.,
                long => long,
            };
            [0, 1].map(|i| (given[k][i] - given[end.v][i]) / long)
        };
        let width = |end: End| {
            let state = &net.edges[if end.leaves { end.v } else { end.v - 1 }];
            if state.tunnel {
                0.
            } else {
                2. * net.lines[end.line].half(state)
            }
        };
        let [bx, by] = direction(deck);
        let wide = width(deck);
        // the carriageways from left to right as seen from the deck, with the angle each turns off by
        let mut arms: Vec<(End, f64, f64)> = (ends.iter())
            .filter(|end| end.line != deck.line || end.v != deck.v)
            .map(|&end| {
                let [dx, dy] = direction(end);
                let turn = math::atan2(by * dx - bx * dy, -(bx * dx + by * dy));
                (end, turn, width(end))
            })
            .collect();
        arms.sort_by(|p, q| q.1.total_cmp(&p.1).then(p.0.line.cmp(&q.0.line)));
        let side = arms[0].0.leaves;
        let first = arms.iter().filter(|arm| arm.0.leaves == side).count();
        // those of one direction lie together, and there are some of either; and they are about as wide as the deck: else it
        // is another that goes on
        let all: f64 = arms.iter().map(|arm| arm.2).sum();
        let is_fork = wide > 0.
            && all >= FORK_FILL[0] * wide
            && first < arms.len()
            && arms.windows(2).all(|two| two[0].1 - two[1].1 < FORK_ON)
            && arms.iter().enumerate().all(|(k, (end, turn, own))| {
                turn.abs() < FORK_ON
                    && *own > 0.
                    && *own <= FORK_FILL[1] * wide
                    && (end.leaves == side) == (k < first)
            });
        if !is_fork {
            continue;
        }
        let middle = net.units[deck.v];
        let halves = [
            (&arms[..first], -wide / 2., 0.),
            (&arms[first..], 0., wide / 2.),
        ];
        let mut moved = vec![];
        for (side, from, to) in halves {
            for (k, &(end, _, own)) in side.iter().enumerate() {
                // metres to the right of its middle: on either half the outer ones along its edge
                let free = to - from - own;
                let at = if free <= 0. || side.len() == 1 {
                    (from + to) / 2.
                } else {
                    from + own / 2. + free * k as f64 / (side.len() - 1) as f64
                };
                let own = end.vertices();
                let off = [
                    middle[0] - by * at / net.unit - net.units[end.v][0],
                    middle[1] + bx * at / net.unit - net.units[end.v][1],
                ];
                let long: f64 = own.windows(2).map(|e| away(e[0], e[1]) * net.unit).sum();
                let reach = long.min(FORK_M);
                let mut gone = 0.;
                for (k, &v) in own.iter().enumerate() {
                    if k > 0 {
                        gone += away(own[k - 1], v) * net.unit;
                    }
                    if gone >= reach {
                        break;
                    }
                    moved.push((v, off.map(|c| c * (1. - gone / reach))));
                }
            }
        }
        for &(v, off) in &moved {
            net.units[v] = [net.units[v][0] + off[0], net.units[v][1] + off[1]];
            net.places[v] = net.units[v].map(|c| c * net.unit);
        }
        apart.extend(moved);
    }
    apart
}

/// The ground under the vertices of walks that lie on the deck of a road, and of the ways of a bridge that go
/// by its longest, is that one's; and `one`, of decks that have one ground. By itself a walk would stand on its own
/// two ends, and off its bridge where the banks are not level.
pub fn carry(net: &mut Net, rides: &[Ride], ground: &Ground, one: &HashMap<usize, f64>) {
    /// The ground under a place of a line, whose own is worked out once.
    fn base_at(
        net: &Net,
        ground: &Ground,
        roads: &mut HashMap<usize, Vec<f64>>,
        (line, before, on): (usize, usize, f64),
    ) -> f64 {
        let base = roads
            .entry(line)
            .or_insert_with(|| net.bases(line, ground, &[]));
        let v = before - net.lines[line].vertices.start;
        if on == 0. {
            return base[v];
        }
        base[v] + on * (base[v + 1] - base[v])
    }
    // first the ways that go by another way of their bridge, by which the walks then go
    net.carry(one.clone());
    let light = |net: &Net, vertex: usize| {
        let line = (net.lines).partition_point(|line| line.vertices.end <= vertex);
        (line, net.lines[line].way.light)
    };
    let mut roads = HashMap::new();
    let mut ways = one.clone();
    for &(vertex, ride) in rides {
        let (line, walk) = light(net, vertex);
        if walk || one.contains_key(&vertex) {
            continue;
        }
        let own = base_at(net, ground, &mut roads, (line, vertex, 0.));
        let other = base_at(net, ground, &mut roads, ride);
        let one = (own - other).abs() <= STOREYS_M;
        ways.insert(vertex, if one { other } else { own });
    }
    if !ways.is_empty() {
        roads.clear();
        net.carry(ways.clone());
    }
    let mut carried = ways;
    for &(vertex, ride) in rides {
        // a walk goes with its road, also where both have one ground with others
        if light(net, vertex).1 && (!one.contains_key(&vertex) || one.contains_key(&ride.1)) {
            carried.insert(vertex, base_at(net, ground, &mut roads, ride));
        }
    }
    net.carry(carried);
}

/// What is known of the vertices of a net, for those it has once its decks got their points.
pub fn on_added(
    known: &HashMap<usize, f64>,
    before: &Net,
    after: &Net,
    added: &[Vec<usize>],
) -> HashMap<usize, f64> {
    let place = |(&v, &h): (&usize, &f64)| {
        let line = (before.lines).partition_point(|line| line.vertices.end <= v);
        let k = v - before.lines[line].vertices.start;
        let k = added[line].get(k).copied().unwrap_or(k);
        (after.lines[line].vertices.start + k, h)
    };
    known.iter().map(place).collect()
}

/// What is known of the vertices of a net whose decks got their points, for the net before
/// (`with_points` gives `added`).
pub fn without_added(
    known: &HashMap<usize, f64>,
    before: &Net,
    after: &Net,
    added: &[Vec<usize>],
) -> HashMap<usize, f64> {
    let mut out = HashMap::new();
    if known.is_empty() {
        return out;
    }
    for ((line, own), places) in before.lines.iter().zip(&after.lines).zip(added) {
        for (k, v) in line.vertices.clone().enumerate() {
            let at = own.vertices.start + places.get(k).copied().unwrap_or(k);
            if let Some(h) = known.get(&at) {
                out.insert(v, *h);
            }
        }
    }
    out
}
