//! A square of the plane divided among the outlines that lie on it.
//!
//! All edges of all outlines, and the lines of the terrain's mesh, are cut by one another at
//! once, on whole millimetres. Each piece of an edge then knows what shows below and above it,
//! so that two neighbours are cut along the very same points: no gap, no overlap, and no corner
//! of one on the edge of the other.
//!
//! 1. Every end and every crossing makes its millimetre a point ("hot pixel"), and every edge
//!    that runs through that millimetre is led through its middle (snap rounding after Hobby).
//!    After it no two edges cross, and no point lies on an edge that does not end there.
//! 2. A sweep from west to east finds what lies on either side of every piece: how often each
//!    outline winds around it, and of those that do the one drawn last.
//! 3. Pieces with the same on both sides are dropped, runs that are straight to 2 mm become one
//!    edge.
//! 4. A second sweep makes the triangles.
use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
};

/// A place in millimetres from the square's south-west corner: east, north.
pub type P = [i32; 2];

/// What shows at a place; `NONE` where nothing does. Kinds from `APART` on do not lie on the mesh
/// and are not cut along it.
pub type Kind = u32;
pub const APART: Kind = 1 << 31;
pub const NONE: Kind = Kind::MAX;

/// An outline within the square: ring 0 outside, the others holes. Whatever ring 0 winds around
/// is filled, whichever way it runs.
pub struct Shape {
    pub kind: Kind,
    pub rings: Vec<Vec<P>>,
}

/// The lines of a mesh: every `step` from `first` on both axes, and the diagonals from the
/// south-west to the north-east corner of its squares.
#[derive(Clone, Copy)]
pub struct Lines {
    pub first: P,
    pub step: i32,
}

/// The pieces of the edges, no two crossing.
pub struct Cut {
    size: i32,
    /// From west to east, on one meridian from south to north; an index is a place in this order.
    points: Vec<P>,
    /// In the order of `a`, then `b`.
    edges: Vec<Edge>,
}

/// A piece of an edge from its western point `a` to `b`, or northward, and what shows on its two
/// sides.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Edge {
    pub a: u32,
    pub b: u32,
    pub below: Kind,
    pub above: Kind,
}

fn cross(o: P, p: P, q: P) -> i64 {
    let d = |a: i32, b: i32| i64::from(a) - i64::from(b);
    d(p[0], o[0]) * d(q[1], o[1]) - d(p[1], o[1]) * d(q[0], o[0])
}

/// `num / den` to the nearest whole number, halves upward.
fn rounded(num: i128, den: i128) -> i128 {
    let (num, den) = if den < 0 { (-num, -den) } else { (num, den) };
    (2 * num + den).div_euclid(2 * den)
}

/// The millimetre in which two edges cross, if they do inside both.
fn crossing([a, b]: [P; 2], [c, d]: [P; 2]) -> Option<P> {
    let (o, p) = (cross(a, b, c), cross(a, b, d));
    if o == 0 || p == 0 || (o > 0) == (p > 0) {
        return None;
    }
    let (q, r) = (cross(c, d, a), cross(c, d, b));
    if q == 0 || r == 0 || (q > 0) == (r > 0) {
        return None;
    }
    let (o, den) = (i128::from(o), i128::from(o) - i128::from(p));
    Some([0, 1].map(|k| c[k] + rounded(i128::from(d[k] - c[k]) * o, den) as i32))
}

/// Whether the edge from `a` to `b` (`a` before `b`) runs through the millimetre around `c`: half
/// a millimetre to each side, its western and southern rim included.
fn runs_through([a, b]: [P; 2], c: P) -> bool {
    let (low, high) = (a[1].min(b[1]), a[1].max(b[1]));
    if c[0] < a[0] || c[0] > b[0] || c[1] < low || c[1] > high {
        return false;
    }
    let twice = 2 * cross(a, b, c);
    let (dx, dy) = (i64::from(b[0] - a[0]), i64::from(b[1] - a[1]));
    let reach = dx + dy.abs();
    twice.abs() < reach || (dy < 0 && twice == reach)
}

/// How near in millimetres a point must be to an edge to matter to it.
const BESIDE: i32 = 3;

/// Squares of the plane by which near things are found.
struct Cells {
    first: P,
    step: i32,
    across: usize,
}

impl Cells {
    fn new(lines: Lines, size: i32) -> Cells {
        let first = lines.first.map(|v| v.rem_euclid(lines.step));
        Cells {
            first,
            step: lines.step,
            across: (size / lines.step) as usize + 3,
        }
    }
    fn along(&self, axis: usize, v: i32) -> usize {
        ((v - self.first[axis]).div_euclid(self.step) + 1).max(0) as usize
    }
    fn of(&self, p: P) -> usize {
        self.along(1, p[1]) * self.across + self.along(0, p[0])
    }
    /// The cells an edge comes nearer to than `BESIDE`, and perhaps one more beside them.
    fn under(&self, [a, b]: [P; 2], mut found: impl FnMut(usize)) {
        let (low, high) = (a[1].min(b[1]), a[1].max(b[1]));
        let (dx, dy) = (f64::from(b[0] - a[0]), f64::from(b[1] - a[1]));
        let last = self.across - 1;
        for row in self.along(1, low - BESIDE)..=self.along(1, high + BESIDE).min(last) {
            let (mut west, mut east) = (f64::from(a[0]), f64::from(b[0]));
            if dy != 0. {
                let south = f64::from(self.first[1]) + (row as f64 - 1.) * f64::from(self.step);
                let at = |y: f64| {
                    let t = ((y - f64::from(a[1])) / dy).clamp(0., 1.);
                    f64::from(a[0]) + t * dx
                };
                let beside = f64::from(BESIDE);
                let ends = [
                    at(south - beside),
                    at(south + f64::from(self.step) + beside),
                ];
                west = ends[0].min(ends[1]);
                east = ends[0].max(ends[1]);
            }
            let from = self.along(0, west as i32 - BESIDE - 1);
            for column in from..=self.along(0, east as i32 + BESIDE + 1).min(last) {
                found(row * self.across + column);
            }
        }
    }
}

/// Lists of numbers by a key: `of(k)` are those put under `k`, in the order they were put.
struct Lists {
    ends: Vec<u32>,
    items: Vec<u32>,
}

impl Lists {
    fn new(keys: usize, pairs: &[(u32, u32)]) -> Lists {
        let mut ends = vec![0u32; keys + 1];
        for (key, _) in pairs {
            ends[*key as usize + 1] += 1;
        }
        for k in 0..keys {
            ends[k + 1] += ends[k];
        }
        let mut next = ends.clone();
        let mut items = vec![0; pairs.len()];
        for (key, item) in pairs {
            let at = &mut next[*key as usize];
            items[*at as usize] = *item;
            *at += 1;
        }
        Lists { ends, items }
    }
    fn of(&self, key: usize) -> &[u32] {
        &self.items[self.ends[key] as usize..self.ends[key + 1] as usize]
    }
}

/// An edge of an outline from its western end, and what crossing it northward means: the
/// outline's number, whether of a hole, and which way it winds.
struct Side {
    ends: [P; 2],
    turn: u32,
}

const HOLE: u32 = 2;
const BACK: u32 = 1;
/// In place of a turn: a line of the mesh, on which nothing changes.
const MESH: u32 = u32::MAX;

/// The outlines around a place, by their numbers, with how often each and its holes wind around it.
type Winds = Vec<(u32, i32, i32)>;

/// The outlines around places and what shows there. Numbered, as few differ.
struct Around<'a> {
    shapes: &'a [Shape],
    known: Vec<(Kind, Winds)>,
    numbers: HashMap<Winds, u32>,
    steps: HashMap<(u32, u32), u32>,
}

impl<'a> Around<'a> {
    fn new(shapes: &'a [Shape]) -> Self {
        Around {
            shapes,
            known: vec![(NONE, vec![])],
            numbers: HashMap::from([(vec![], 0)]),
            steps: HashMap::new(),
        }
    }
    fn across(&mut self, from: u32, turn: u32) -> u32 {
        if turn == MESH {
            return from;
        }
        if let Some(to) = self.steps.get(&(from, turn)) {
            return *to;
        }
        let mut all = self.known[from as usize].1.clone();
        let (shape, by) = (turn >> 2, if turn & BACK == 0 { 1 } else { -1 });
        let at = all.partition_point(|s| s.0 < shape);
        if all.get(at).is_none_or(|s| s.0 != shape) {
            all.insert(at, (shape, 0, 0));
        }
        if turn & HOLE == 0 {
            all[at].1 += by;
        } else {
            all[at].2 += by;
        }
        if (all[at].1, all[at].2) == (0, 0) {
            all.remove(at);
        }
        let to = *self.numbers.entry(all.clone()).or_insert_with(|| {
            let top = all.iter().rev().find(|s| s.1 != 0 && s.2 == 0);
            let kind = top.map_or(NONE, |s| self.shapes[s.0 as usize].kind);
            self.known.push((kind, all));
            self.known.len() as u32 - 1
        });
        self.steps.insert((from, turn), to);
        to
    }
    fn kind(&self, around: u32) -> Kind {
        self.known[around as usize].0
    }
}

fn key(p: P) -> u64 {
    (p[0] as u64) << 32 | p[1] as u64
}

impl Cut {
    /// Divide the square of `size` among the shapes, a later one over an earlier. All points lie
    /// in the square. With `lines` every piece is cut along the mesh as well, and along `more`
    /// lines of it, each from its western or southern end.
    pub fn new(shapes: &[Shape], lines: Option<Lines>, more: &[[P; 2]], size: i32) -> Cut {
        let mut sides = sides(shapes);
        sides.extend(more.iter().map(|&ends| Side { ends, turn: MESH }));
        let cells = Cells::new(
            lines.unwrap_or(Lines {
                first: [0, 0],
                step: 20_000,
            }),
            size,
        );
        let mut near = vec![];
        for (n, side) in sides.iter().enumerate() {
            cells.under(side.ends, |cell| near.push((cell as u32, n as u32)));
        }
        let near = Lists::new(cells.across * cells.across, &near);
        let points = points(&sides, lines, &cells, &near, size);
        let pieces = pieces(&sides, lines, &cells, &near, &points);
        let edges = sided(&points, &pieces, &mut Around::new(shapes));
        let edges = straight(&points, &cells, edges);
        Cut {
            size,
            points,
            edges,
        }
    }

    /// The points on the rim of the square that its pieces use.
    pub fn on_rim(&self) -> Vec<P> {
        let mut out: Vec<P> = self
            .edges
            .iter()
            .flat_map(|e| [e.a, e.b])
            .map(|n| self.points[n as usize])
            .filter(|p| p.iter().any(|v| *v == 0 || *v == self.size))
            .collect();
        out.sort_unstable();
        out.dedup();
        out
    }

    /// Give the edges along the rim these points as well, so that the neighbour's corners are
    /// corners here.
    pub fn meet(&mut self, mut more: Vec<P>) {
        if more.is_empty() {
            return;
        }
        more.sort_unstable();
        let old = std::mem::take(&mut self.points);
        self.points.extend(old.iter().chain(&more));
        self.points.sort_unstable();
        self.points.dedup();
        let place = |p: P| {
            self.points
                .binary_search(&p)
                .expect("a point of the square") as u32
        };
        let mut edges = Vec::with_capacity(self.edges.len() + more.len());
        for e in &self.edges {
            let [a, b] = [e.a, e.b].map(|n| old[n as usize]);
            let (mut from, end) = (place(a), place(b));
            let along = [0, 1]
                .into_iter()
                .find(|&k| a[k] == b[k] && (a[k] == 0 || a[k] == self.size));
            if let Some(k) = along {
                let other = 1 - k;
                let on = |p: &&P| p[k] == a[k] && p[other] > a[other] && p[other] < b[other];
                for p in more.iter().filter(on) {
                    let to = place(*p);
                    if to != from {
                        edges.push(Edge {
                            a: from,
                            b: to,
                            ..*e
                        });
                        from = to;
                    }
                }
            }
            edges.push(Edge {
                a: from,
                b: end,
                ..*e
            });
        }
        edges.sort_unstable_by_key(|e| (e.a, e.b));
        self.edges = edges;
    }

    /// Give its memory back.
    pub fn clear(&mut self) {
        self.points = vec![];
        self.edges = vec![];
    }

    pub fn points(&self) -> &[P] {
        &self.points
    }

    pub fn edges(&self) -> &[Edge] {
        &self.edges
    }

    /// Triangles over the points, counter-clockwise, with what shows on each. Every point of a
    /// piece's rim is a corner of its triangles.
    pub fn triangles(&self) -> Vec<(Kind, [u32; 3])> {
        let mut out = vec![];
        let mut fronts = Fronts {
            points: &self.points,
            out: &mut out,
        };
        let mut active: Vec<Region> = vec![];
        let mut next = self.edges.as_slice();
        let mut closing: Vec<u32> = self.edges.iter().map(|e| e.b).collect();
        closing.sort_unstable();
        let mut closing = closing.into_iter().peekable();
        loop {
            let v = match (next.first(), closing.peek()) {
                (Some(e), Some(b)) => e.a.min(*b),
                (None, Some(b)) => *b,
                _ => break,
            };
            while closing.next_if_eq(&v).is_some() {}
            let n = next.iter().take_while(|e| e.a == v).count();
            let (starting, rest) = next.split_at(n);
            next = rest;
            let p = self.points[v as usize];
            let low = active.partition_point(|r| cross(r.a, r.b, p) > 0);
            let ended = active[low..].iter().take_while(|r| r.end == v).count();
            // what lies between two edges that end here is closed
            for region in &active[low..(low + ended).saturating_sub(1).max(low)] {
                fronts.close(region.kind, &region.front, v);
            }
            let mut below = low.checked_sub(1).map(|k| {
                let region = &mut active[k];
                (region.kind, std::mem::take(&mut region.front))
            });
            let mut above = None;
            if ended > 0 {
                let region = &mut active[low + ended - 1];
                above = Some((region.kind, std::mem::take(&mut region.front)));
            } else if let Some((kind, front)) = &mut below {
                above = Some((*kind, front.split()));
            }
            if let Some((kind, front)) = &mut below {
                fronts.reach_from_above(*kind, front, v);
            }
            if let Some((kind, front)) = &mut above {
                fronts.reach_from_below(*kind, front, v);
            }
            active.drain(low..low + ended);
            if starting.is_empty()
                && let (Some((_, front)), Some((_, more))) = (&mut below, above.take())
            {
                front.join(more);
            }
            if let Some((_, front)) = below {
                active[low - 1].front = front;
            }
            if !starting.is_empty() {
                let mut starting: Vec<&Edge> = starting.iter().collect();
                starting.sort_by(|e, f| from_below(p, self.at(e.b), self.at(f.b)));
                let last = starting.len() - 1;
                active.splice(
                    low..low,
                    starting.iter().enumerate().map(|(k, e)| Region {
                        a: p,
                        b: self.at(e.b),
                        end: e.b,
                        kind: e.above,
                        front: match (k == last).then(|| above.take()).flatten() {
                            Some((_, front)) => front,
                            None if e.above == NONE => Front::default(),
                            None => Front::at(v),
                        },
                    }),
                );
            }
        }
        out
    }

    fn at(&self, n: u32) -> P {
        self.points[n as usize]
    }
}

/// The order of two edges that start in `p`, the lower one first.
fn from_below(p: P, to: P, other: P) -> Ordering {
    0.cmp(&cross(p, to, other))
}

/// The edges of all shapes.
fn sides(shapes: &[Shape]) -> Vec<Side> {
    let mut out = vec![];
    for (n, shape) in shapes.iter().enumerate() {
        for (k, ring) in shape.rings.iter().enumerate() {
            let turn = (n as u32) << 2 | if k == 0 { 0 } else { HOLE };
            let Some(mut from) = ring.last().copied() else {
                continue;
            };
            for &to in ring {
                match from.cmp(&to) {
                    Ordering::Less => out.push(Side {
                        ends: [from, to],
                        turn,
                    }),
                    Ordering::Greater => out.push(Side {
                        ends: [to, from],
                        turn: turn | BACK,
                    }),
                    Ordering::Equal => {}
                }
                from = to;
            }
        }
    }
    out
}

/// All points at which edges end, cross or meet the mesh, in order.
fn points(sides: &[Side], lines: Option<Lines>, cells: &Cells, near: &Lists, size: i32) -> Vec<P> {
    let mut found: Vec<u64> = sides.iter().flat_map(|s| s.ends.map(key)).collect();
    if let Some(lines) = lines {
        let first = lines.first.map(|v| v.rem_euclid(lines.step));
        let step = lines.step as usize;
        for x in (first[0]..=size).step_by(step) {
            found.extend((first[1]..=size).step_by(step).map(|y| key([x, y])));
        }
        for side in sides {
            on_lines(side.ends, first, lines.step, |p| found.push(key(p)));
        }
    }
    for cell in 0..cells.across * cells.across {
        let list = near.of(cell);
        for (k, &m) in list.iter().enumerate() {
            let one = sides[m as usize].ends;
            let (low, high) = (one[0][1].min(one[1][1]), one[0][1].max(one[1][1]));
            for &n in &list[..k] {
                let other = sides[n as usize].ends;
                if other[1][0] < one[0][0]
                    || other[0][0] > one[1][0]
                    || other[0][1].max(other[1][1]) < low
                    || other[0][1].min(other[1][1]) > high
                {
                    continue;
                }
                // two edges meet in several cells; the crossing counts in its own
                if let Some(p) = crossing(one, other).filter(|p| cells.of(*p) == cell) {
                    found.push(key(p));
                }
            }
        }
    }
    found.sort_unstable();
    found.dedup();
    found
        .into_iter()
        .map(|k| [(k >> 32) as i32, k as u32 as i32])
        .collect()
}

/// Where an edge crosses the lines of a mesh between its ends. The points lie on the lines: a
/// place on a diagonal is as far beyond a whole number to the east as to the north.
fn on_lines([a, b]: [P; 2], first: P, step: i32, mut found: impl FnMut(P)) {
    let wide = |v: i32| i128::from(v);
    let between = |from: i32, to: i32, first: i32| {
        let (low, high) = (from.min(to), from.max(to));
        let start = first + ((low - first).div_euclid(step) + 1) * step;
        (start..high).step_by(step as usize)
    };
    for k in 0..2 {
        let other = 1 - k;
        for line in between(a[k], b[k], first[k]) {
            let mut p = [line; 2];
            p[other] = a[other]
                + rounded(
                    wide(line - a[k]) * wide(b[other] - a[other]),
                    wide(b[k] - a[k]),
                ) as i32;
            found(p);
        }
    }
    let (from, to) = (a[0] - a[1], b[0] - b[1]);
    for line in between(from, to, first[0] - first[1]) {
        let x = a[0] + rounded(wide(line - from) * wide(b[0] - a[0]), wide(to - from)) as i32;
        found([x, x - line]);
    }
}

/// A piece of an edge between two points next to each other, the first before the second, and its
/// turn; in order.
type Piece = (u32, u32, u32);

fn pieces(
    sides: &[Side],
    lines: Option<Lines>,
    cells: &Cells,
    near: &Lists,
    points: &[P],
) -> Vec<Piece> {
    let count = cells.across * cells.across;
    let place: Vec<(u32, u32)> = points
        .iter()
        .enumerate()
        .map(|(n, p)| (cells.of(*p) as u32, n as u32))
        .collect();
    let place = Lists::new(count, &place);
    let mut on = vec![];
    for cell in 0..count {
        let here = place.of(cell);
        for &n in near.of(cell) {
            let ends = sides[n as usize].ends;
            on.extend(
                here.iter()
                    .filter(|p| runs_through(ends, points[**p as usize]))
                    .map(|p| (n, *p)),
            );
        }
    }
    let on = Lists::new(sides.len(), &on);
    let mut out: Vec<Piece> = vec![];
    let mut way: Vec<(i64, u32)> = vec![];
    for (n, side) in sides.iter().enumerate() {
        let [a, b] = side.ends;
        way.clear();
        way.extend(on.of(n).iter().map(|&p| {
            let q = points[p as usize];
            let along = |k: usize| i64::from(b[k] - a[k]) * i64::from(q[k] - a[k]);
            (along(0) + along(1), p)
        }));
        way.sort_unstable();
        for pair in way.windows(2) {
            let (from, to) = (pair[0].1, pair[1].1);
            // led through the middles an edge may go a millimetre back to the west or south
            if from < to {
                out.push((from, to, side.turn));
            } else {
                let back = if side.turn == MESH {
                    MESH
                } else {
                    side.turn ^ BACK
                };
                out.push((to, from, back));
            }
        }
    }
    if let Some(lines) = lines {
        // the point last met on every line of the three families; they come from west to east
        let wide = cells.across as i32;
        let mut last = vec![u32::MAX; 4 * cells.across];
        for (n, p) in points.iter().enumerate() {
            let [x, y] = [p[0] - cells.first[0], p[1] - cells.first[1]];
            for (v, from) in [(x, 1), (y, wide + 1), (x - y, 3 * wide)] {
                if v.rem_euclid(lines.step) != 0 {
                    continue;
                }
                let line = &mut last[(from + v.div_euclid(lines.step)) as usize];
                let before = std::mem::replace(line, n as u32);
                if before != u32::MAX {
                    out.push((before, n as u32, MESH));
                }
            }
        }
    }
    out.sort_unstable();
    out
}

/// An edge the sweep stands on.
struct Active {
    a: P,
    b: P,
    end: u32,
    above: u32,
}

/// What shows on both sides of every piece; pieces that part nothing are left out, but lines of
/// the mesh stay wherever something lies on it.
fn sided(points: &[P], pieces: &[Piece], around: &mut Around) -> Vec<Edge> {
    let mut out = vec![];
    let mut active: Vec<Active> = vec![];
    let mut starting: Vec<(u32, &[Piece])> = vec![];
    let mut rest = pieces;
    for (v, &p) in points.iter().enumerate() {
        let v = v as u32;
        let low = active.partition_point(|e| cross(e.a, e.b, p) > 0);
        let ended = active[low..].iter().take_while(|e| e.end == v).count();
        let mut here = low.checked_sub(1).map_or(0, |k| active[k].above);
        starting.clear();
        while let Some(&(a, b, _)) = rest.first()
            && a == v
        {
            let n = rest.iter().take_while(|e| (e.0, e.1) == (a, b)).count();
            let (same, more) = rest.split_at(n);
            starting.push((b, same));
            rest = more;
        }
        starting.sort_by(|e, f| from_below(p, points[e.0 as usize], points[f.0 as usize]));
        active.splice(
            low..low + ended,
            starting.iter().map(|&(b, same)| {
                let below = around.kind(here);
                let mut mesh = false;
                for (_, _, turn) in same {
                    mesh |= *turn == MESH;
                    here = around.across(here, *turn);
                }
                let above = around.kind(here);
                if below != above || (mesh && above < APART) {
                    out.push(Edge {
                        a: v,
                        b,
                        below,
                        above,
                    });
                }
                Active {
                    a: p,
                    b: points[b as usize],
                    end: b,
                    above: here,
                }
            }),
        );
    }
    out
}

/// How far, in millimetres, leaving out points may move an edge.
const ROOM: f64 = 2.;

/// Take out the points at which one edge goes on as another, straight or nearly so, and nothing
/// else ends. Most of them come from edges that no longer show.
fn straight(points: &[P], cells: &Cells, mut edges: Vec<Edge>) -> Vec<Edge> {
    const FREE: u32 = u32::MAX;
    // of every point: the edge that ends there, the one that begins there, and how many in all
    let mut at = vec![(FREE, FREE, 0u32); points.len()];
    for (n, e) in edges.iter().enumerate() {
        let (a, b) = (e.a as usize, e.b as usize);
        at[a].1 = n as u32;
        at[a].2 += 1;
        at[b].0 = n as u32;
        at[b].2 += 1;
    }
    let near: Vec<(u32, u32)> = (0..points.len())
        .filter(|&n| at[n].2 > 0)
        .map(|n| (cells.of(points[n]) as u32, n as u32))
        .collect();
    let near = Lists::new(cells.across * cells.across, &near);
    let mut known: HashSet<(u32, u32)> = edges.iter().map(|e| (e.a, e.b)).collect();
    // how far the points left out of an edge may lie from it
    let mut moved = vec![0f64; edges.len()];
    for v in 0..points.len() {
        let (before, after, 2) = at[v] else { continue };
        if before == FREE || after == FREE {
            continue;
        }
        let (a, b) = (edges[before as usize].a, edges[after as usize].b);
        let [from, middle, to] = [a, v as u32, b].map(|n| points[n as usize]);
        let twice = cross(from, middle, to);
        let mut by = moved[before as usize].max(moved[after as usize]);
        if twice != 0 {
            let [x, y] = [0, 1].map(|k| f64::from(to[k] - from[k]));
            by += (twice as f64).abs() / (x * x + y * y).sqrt();
            // nothing may lie where the edge moves over, nor another edge between its ends
            if by > ROOM
                || known.contains(&(a, b))
                || !is_empty(points, cells, &near, [a, v as u32, b])
            {
                continue;
            }
        }
        known.insert((a, b));
        edges[before as usize].b = b;
        edges[after as usize].b = v as u32;
        moved[before as usize] = by;
        at[b as usize].0 = before;
    }
    edges.retain(|e| e.a != e.b);
    edges.sort_unstable_by_key(|e| (e.a, e.b));
    edges
}

/// Whether a flat triangle, which may turn either way, holds no other point, on its rim neither.
fn is_empty(points: &[P], cells: &Cells, near: &Lists, corners: [u32; 3]) -> bool {
    let [a, b, c] = corners.map(|n| points[n as usize]);
    let way = cross(a, b, c).signum();
    let mut empty = true;
    cells.under([a, c], |cell| {
        empty = empty
            && near.of(cell).iter().all(|n| {
                let p = points[*n as usize];
                corners.contains(n)
                    || [[a, b], [b, c], [c, a]]
                        .iter()
                        .any(|[from, to]| cross(*from, *to, p) * way < 0)
            });
    });
    empty
}

/// What lies between an edge the sweep stands on and the next one above it.
struct Region {
    a: P,
    b: P,
    end: u32,
    kind: Kind,
    front: Front,
}

/// The eastern rim of the triangles made so far between two edges, from the lower to the upper.
/// Eastward to its `peak`, the point met last, and back; nowhere can two of its edges be closed to
/// a triangle.
#[derive(Default)]
struct Front {
    way: std::collections::VecDeque<u32>,
    peak: usize,
}

impl Front {
    fn at(v: u32) -> Front {
        Front {
            way: [v].into(),
            peak: 0,
        }
    }
    /// Part it at the peak, which both keep; the upper part is given back.
    fn split(&mut self) -> Front {
        if self.way.is_empty() {
            return Front::default();
        }
        let upper = self.way.split_off(self.peak + 1);
        let mut above = Front::at(self.way[self.peak]);
        above.way.extend(upper);
        above
    }
    /// Go on with another one that begins where this one ends.
    fn join(&mut self, above: Front) {
        self.peak = self.way.len().saturating_sub(1);
        self.way.extend(above.way.into_iter().skip(1));
    }
}

struct Fronts<'a> {
    points: &'a [P],
    out: &'a mut Vec<(Kind, [u32; 3])>,
}

impl Fronts<'_> {
    fn is_left(&self, [a, b, c]: [u32; 3]) -> bool {
        let [a, b, c] = [a, b, c].map(|n| self.points[n as usize]);
        cross(a, b, c) > 0
    }
    /// The lower edge has come to `v`.
    fn reach_from_below(&mut self, kind: Kind, front: &mut Front, v: u32) {
        if kind == NONE {
            return;
        }
        while front.way.len() > 1 && self.is_left([front.way[0], v, front.way[1]]) {
            self.out.push((kind, [front.way[0], v, front.way[1]]));
            front.way.pop_front();
        }
        front.way.push_front(v);
        front.peak = 0;
    }
    /// The upper edge has come to `v`.
    fn reach_from_above(&mut self, kind: Kind, front: &mut Front, v: u32) {
        if kind == NONE {
            return;
        }
        while let [.., _, _] = front.way.make_contiguous() {
            let n = front.way.len();
            let [a, b] = [front.way[n - 2], front.way[n - 1]];
            if !self.is_left([a, v, b]) {
                break;
            }
            self.out.push((kind, [a, v, b]));
            front.way.pop_back();
        }
        front.way.push_back(v);
        front.peak = front.way.len() - 1;
    }
    /// Both edges end in `v`.
    fn close(&mut self, kind: Kind, front: &Front, v: u32) {
        if kind == NONE {
            return;
        }
        for (a, b) in front.way.iter().zip(front.way.iter().skip(1)) {
            debug_assert!(self.is_left([*a, v, *b]), "a triangle turned over");
            self.out.push((kind, [*a, v, *b]));
        }
    }
}
