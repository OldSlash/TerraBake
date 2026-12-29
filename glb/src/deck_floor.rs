//! A crossing up on a bridge. The data have a line for every lane, walk and track of it, and the strips drawn along them
//! lie over one another or leave holes between one another with a railing round each. What is built there is one slab with a
//! railing along its outer edge. So around the junctions on decks the roads are drawn as one surface (`deck_plate.rs`) in
//! place of their pieces; all decks at its height are put on a grid, and what they enclose is floor, and no railing stands
//! where a deck or this floor goes on beyond it.
//!
//! The viewer's `deck-floor.js`; the arithmetic is written in its order.
use crate::{
    deck_plate::{self as plate, Nodes, Parts, Piece, Plate, Surface},
    joints::without_stubs,
    junctions::Crossings,
    meets::Points,
    net::{Net, P, hypot},
    rules,
};
use std::collections::{BTreeMap, HashMap, HashSet};

const CELL_M: f64 = 0.5;
/// From a junction it is looked at so far.
const NEAR_M: f64 = 30.;
/// A deck that lies farther above or below a junction is another storey.
const LEVEL_M: f64 = 2.5;
/// And one that lies so much higher than its neighbour is no part of one floor with it.
const STEP_M: f64 = 1.;
/// So far beyond an edge it is looked what lies there: no cell whose middle is in the deck itself.
const BEYOND_M: f64 = 0.75;
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Kind {
    Free,
    Walk,
    Road,
}

/// A surface with the line it is drawn with, or a floor between walks.
pub(crate) struct Laid {
    pub line: usize,
    pub paved: bool,
    pub surface: Surface,
}

/// What lies at the crossings of a map.
#[derive(Default)]
pub(crate) struct Floors {
    pub laid: Vec<Laid>,
    /// Per part where its edges have no railing for them.
    open: HashMap<usize, [Vec<[f64; 2]>; 2]>,
    /// And where it is not drawn, a surface lying in its place.
    hidden: HashMap<usize, Vec<[f64; 2]>>,
    /// Of the walks that lie on a surface the way along the part, and the height of the left and the right edge there.
    drapes: HashMap<usize, Vec<Vec<[f64; 3]>>>,
}

/// An edge of a deck near a junction.
struct Edge {
    line: usize,
    part: usize,
    vertex: usize,
    ends: [P; 2],
    tops: [f64; 2],
    half: f64,
    light: bool,
    rail: bool,
    /// How far the surface lies above the height of the line, and tracks in a street above that.
    more: f64,
    over: f64,
}
impl Edge {
    fn way(&self) -> P {
        let [p, q] = self.ends;
        [q[0] - p[0], q[1] - p[1]]
    }
    fn piece(&self) -> Piece {
        Piece {
            ends: self.ends,
            half: self.half,
            tops: self.tops.map(|top| top + self.more + self.over),
            flat: [true; 2],
            ..Piece::default()
        }
    }
}

/// A junction on decks: its place and height.
#[derive(Clone, Copy)]
struct Middle {
    at: P,
    high: f64,
    /// Its number among the meeting points, and among the crossings.
    point: usize,
    star: usize,
}

impl Floors {
    /// `bases`: the ground under a line.
    pub(crate) fn new(
        net: &Net,
        points: &Points,
        crossings: &Crossings,
        mut bases: impl FnMut(usize) -> Option<std::rc::Rc<[f64]>>,
    ) -> Floors {
        let mut out = Floors::default();
        let line_of = |v: usize| (net.lines).partition_point(|line| line.vertices.end <= v);
        let mut tops = |line: usize, v: usize| {
            let base = bases(line);
            net.heights[v] + base.map_or(0., |base| base[v - net.lines[line].vertices.start])
        };
        let middles: Vec<Middle> = (crossings.places.iter().enumerate())
            .map(|(star, &(point, v, t))| {
                let line = line_of(v);
                let (at, high) = if t != 0. {
                    let [a, b] = [net.units[v], net.units[v + 1]];
                    let [za, zb] = [tops(line, v), tops(line, v + 1)];
                    ([0, 1].map(|k| a[k] + t * (b[k] - a[k])), za + t * (zb - za))
                } else {
                    (net.units[v], tops(line, v))
                };
                let at = at.map(|v| v * net.unit);
                Middle {
                    at,
                    high,
                    point,
                    star,
                }
            })
            .collect();
        let mut grids: Vec<Grid> = together(&middles).into_iter().map(Grid::new).collect();
        if grids.is_empty() {
            return out;
        }
        for (number, line) in net.lines.iter().enumerate() {
            for part in line.parts.clone() {
                for v in net.parts[part].vertices.clone() {
                    let state = match net.edges.get(v) {
                        Some(state) if v < net.parts[part].last() => state,
                        _ => continue,
                    };
                    if state.hidden() {
                        continue;
                    }
                    let ends = [v, v + 1].map(|v| net.units[v].map(|u| u * net.unit));
                    for grid in grids.iter_mut().filter(|grid| grid.holds(ends)) {
                        let sunk = state.joined != 0 && !line.way.light && !line.rail();
                        let edge = Edge {
                            line: number,
                            part,
                            vertex: v,
                            ends,
                            tops: [tops(number, v), tops(number, v + 1)],
                            half: line.half(state),
                            light: line.way.light,
                            rail: line.rail(),
                            more: if line.way.light { rules::WALK_M } else { 0. }
                                - if sunk { rules::SUNK_M } else { 0. },
                            over: match line.way.name {
                                "tram" | "light_rail" => rules::RAIL_M,
                                _ => 0.,
                            },
                        };
                        if grid.level(&edge) {
                            if state.bridge {
                                grid.edges.push(edge);
                            } else {
                                grid.ground.push(edge);
                            }
                        }
                    }
                }
            }
        }
        let wanted: BTreeMap<usize, usize> = (grids.iter())
            .flat_map(|grid| grid.edges.iter().chain(&grid.ground))
            .map(|edge| (edge.part, edge.line))
            .collect();
        let lines = Lines::new(net, points, &wanted, tops);
        for mut grid in grids {
            let line = grid.surface(&lines, crossings, &mut out);
            grid.decks(&lines);
            if let Some((line, plate)) = line.zip(grid.plate.as_ref()) {
                let whole = plate.surface(&plate.field, 0., |p, h| grid.goes_on(plate, p, h));
                let floor = plate.surface(&plate.floor, plate::RAILS_M, |p, h| {
                    grid.goes_on(plate, p, h)
                });
                for (paved, surface) in [(false, whole), (true, floor)] {
                    if !surface.index.is_empty() {
                        out.laid.push(Laid {
                            line,
                            paved,
                            surface,
                        });
                    }
                }
            }
            grid.beyond(net, &mut out.open);
        }
        for sides in out.open.values_mut() {
            for side in sides {
                *side = without_stubs(std::mem::take(side));
            }
        }
        out
    }

    /// Where the railings of a part are open for them, on the left and on the right.
    pub(crate) fn open(&self, part: usize) -> [&[[f64; 2]]; 2] {
        let known = self.open.get(&part);
        [0, 1].map(|side| known.map_or(&[][..], |open| &open[side]))
    }
    /// Which stretches of a part are not drawn.
    pub(crate) fn hidden(&self, part: usize) -> &[[f64; 2]] {
        self.hidden.get(&part).map_or(&[], |own| own)
    }
    pub(crate) fn drapes(&self, part: usize) -> &[Vec<[f64; 3]>] {
        self.drapes.get(&part).map_or(&[], |own| own)
    }
}

/// A line by the way along it.
struct Way {
    line: usize,
    at: Vec<P>,
    way: Vec<f64>,
    road: bool,
    light: bool,
    tops: Vec<f64>,
    /// Of each edge: how far its surface lies above that, half its width, and whether it is a deck.
    more: Vec<f64>,
    half: Vec<f64>,
    deck: Vec<bool>,
}
impl Way {
    fn long(&self) -> f64 {
        self.way[self.way.len() - 1]
    }
    /// The edge so far along it, looking ahead or back.
    fn edge(&self, s: f64, ahead: bool) -> usize {
        let way = &self.way;
        let past = |i: usize| {
            if ahead {
                way[i + 1] <= s + 0.01
            } else {
                way[i + 1] < s - 0.01
            }
        };
        let mut i = 0;
        while i + 2 < way.len() && past(i) {
            i += 1;
        }
        i
    }
    /// How far the deck goes on from there that way, if there is one.
    fn deck_end(&self, s: f64, ahead: bool) -> Option<f64> {
        if if ahead {
            s >= self.long() - 0.01
        } else {
            s <= 0.01
        } {
            return None;
        }
        let mut i = self.edge(s, ahead);
        if !self.deck[i] {
            return None;
        }
        if ahead {
            while i + 1 < self.deck.len() && self.deck[i + 1] {
                i += 1;
            }
            Some(self.way[i + 1])
        } else {
            while i > 0 && self.deck[i - 1] {
                i -= 1;
            }
            Some(self.way[i])
        }
    }
    /// Past the last vertex near a place at which it turns, as far as its edges lie slanted there, or the place itself.
    fn bend(&self, s: f64, dir: f64) -> f64 {
        let (at, way) = (&self.at, &self.way);
        let mut out = s;
        for i in 1..way.len() - 1 {
            if (way[i] - s) * dir < 0. || (way[i] - s).abs() > 5. {
                continue;
            }
            let ([ax, ay], [bx, by], [cx, cy]) = (at[i - 1], at[i], at[i + 1]);
            let long = (way[i] - way[i - 1]) * (way[i + 1] - way[i]);
            let turn = ((bx - ax) * (cy - by) - (by - ay) * (cx - bx)).abs()
                / if long == 0. { 1. } else { long };
            let past = way[i] + dir * (self.half[i - 1].max(self.half[i]) * turn / 2. + 0.3);
            if turn > 0.17 && (past - out) * dir > 0. {
                out = past.min(self.long()).max(0.);
            }
        }
        out
    }
    fn place(&self, s: f64) -> P {
        let i = self.edge(s, true);
        let long = self.way[i + 1] - self.way[i];
        let t = (s - self.way[i]) / if long == 0. { 1. } else { long };
        [0, 1].map(|k| self.at[i][k] + t * (self.at[i + 1][k] - self.at[i][k]))
    }
    /// From its middle to its left edge there.
    fn aside(&self, s: f64) -> P {
        let i = self.edge(s, true);
        let long = self.way[i + 1] - self.way[i];
        let long = if long == 0. { 1. } else { long };
        let (a, b, half) = (self.at[i], self.at[i + 1], self.half[i]);
        [-(b[1] - a[1]) / long * half, (b[0] - a[0]) / long * half]
    }
    /// A stretch of it as pieces.
    fn pieces(&self, from: f64, to: f64) -> Vec<Piece> {
        let mut out = vec![];
        for i in 0..self.half.len() {
            let (first, last) = (self.way[i], self.way[i + 1]);
            let (a, b) = (from.max(first), to.min(last));
            if b - a < 1e-6 {
                continue;
            }
            let mid = |s: f64, p: f64, q: f64| p + (s - first) / (last - first) * (q - p);
            let (p, q) = (self.at[i], self.at[i + 1]);
            let (za, zb) = (self.tops[i], self.tops[i + 1]);
            out.push(Piece {
                ends: [a, b].map(|s| [0, 1].map(|k| mid(s, p[k], q[k]))),
                half: self.half[i],
                tops: [a, b].map(|s| mid(s, za, zb) + self.more[i]),
                ..Piece::default()
            });
        }
        out
    }
    /// Whether an edge of a road lies in one of some pieces so far along it.
    fn within(&self, s: f64, pieces: &[Piece]) -> bool {
        let ([x, y], [nx, ny]) = (self.place(s), self.aside(s));
        [1., -1.].iter().any(|to| {
            let at = [x + to * nx, y + to * ny];
            pieces.iter().any(|piece| piece.at(at).0 < 0.)
        })
    }
    fn vertex(&self, net: &Net, part: usize, vertex: usize) -> f64 {
        self.way[vertex - net.parts[part].first()]
    }
}

/// The lines of some parts, and where streets join on them.
struct Lines {
    ways: HashMap<usize, Way>,
    /// Per part the points on it, and per point the roads there: the member, the part and how far along it.
    of: HashMap<usize, Vec<(f64, usize)>>,
    joins: HashMap<usize, Vec<(usize, usize, f64)>>,
    /// Per part its first vertex.
    firsts: HashMap<usize, usize>,
}
impl Lines {
    fn new(
        net: &Net,
        points: &Points,
        wanted: &BTreeMap<usize, usize>,
        mut tops: impl FnMut(usize, usize) -> f64,
    ) -> Lines {
        let way_of = |(&part, &number): (&usize, &usize)| {
            let line = &net.lines[number];
            let vertices = net.parts[part].vertices.clone();
            let at: Vec<P> = (vertices.clone())
                .map(|v| net.units[v].map(|u| u * net.unit))
                .collect();
            let mut way = vec![0.];
            for ends in at.windows(2) {
                let long = hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
                way.push(way[way.len() - 1] + long);
            }
            let states = &net.edges[vertices.start..net.parts[part].last()];
            let road = !line.way.light && !line.rail();
            let own = Way {
                line: number,
                at,
                way,
                road,
                light: line.way.light,
                tops: vertices.map(|v| tops(number, v)).collect(),
                more: (states.iter())
                    .map(|state| {
                        let sunk = state.joined != 0 && road;
                        (if line.way.light { rules::WALK_M } else { 0. })
                            - if sunk { rules::SUNK_M } else { 0. }
                    })
                    .collect(),
                half: states.iter().map(|state| line.half(state)).collect(),
                deck: (states.iter())
                    .map(|state| state.bridge && !state.hidden())
                    .collect(),
            };
            (part, own)
        };
        let ways: HashMap<usize, Way> = wanted.iter().map(way_of).collect();
        let mut of = HashMap::<usize, Vec<(f64, usize)>>::new();
        let mut joins = HashMap::<usize, Vec<(usize, usize, f64)>>::new();
        for (k, own) in points.starts.windows(2).enumerate() {
            for m in own[0]..own[1] {
                let member = &points.members[m];
                let Some(way) = ways.get(&member.part) else {
                    continue;
                };
                let mut s = way.vertex(net, member.part, member.vertex);
                if member.along != 0. {
                    let [a, b] = [net.units[member.vertex], net.units[member.vertex + 1]];
                    s += f64::from(member.along) * hypot(b[0] - a[0], b[1] - a[1]) * net.unit;
                }
                of.entry(member.part).or_default().push((s, k));
                if way.road {
                    joins.entry(k).or_default().push((m, member.part, s));
                }
            }
        }
        let firsts = ways.keys().map(|&part| (part, net.parts[part].first()));
        let firsts = firsts.collect();
        Lines {
            ways,
            of,
            joins,
            firsts,
        }
    }
    fn joins(&self, k: usize) -> &[(usize, usize, f64)] {
        self.joins.get(&k).map_or(&[], |own| own)
    }
    fn of(&self, part: usize) -> &[(f64, usize)] {
        self.of.get(&part).map_or(&[], |own| own)
    }
}

/// The stretches of a list as few as they are, with what lies between two of them where it is shorter than `least`.
fn joined(mut list: Vec<[f64; 2]>, least: f64) -> Vec<[f64; 2]> {
    list.sort_by(|p, q| p[0].total_cmp(&q[0]));
    let mut out: Vec<[f64; 2]> = vec![];
    for [a, b] in list {
        match out.last_mut() {
            Some(last) if a - last[1] < least => last[1] = last[1].max(b),
            _ => out.push([a, b]),
        }
    }
    out
}

/// What of the roads belongs to a surface: per part its stretches, in the order in which they were found.
#[derive(Default)]
struct Taken {
    order: Vec<usize>,
    of: HashMap<usize, Vec<[f64; 2]>>,
    touched: Vec<usize>,
}
impl Taken {
    fn take(&mut self, part: usize, a: f64, b: f64) {
        if !self.touched.contains(&part) {
            self.touched.push(part);
        }
        if !self.of.contains_key(&part) {
            self.order.push(part);
        }
        (self.of.entry(part).or_default()).push([a.min(b), a.max(b)]);
    }
    fn join(&mut self, part: usize) {
        let own = self.of.get_mut(&part).expect("a part that was taken");
        *own = joined(std::mem::take(own), plate::MERGE_M);
    }
    /// What runs on over the others belongs to it too.
    fn widen(&mut self, part: usize, lines: &Lines) {
        let way = &lines.ways[&part];
        let mut others = vec![];
        for q in self.order.iter().filter(|q| **q != part) {
            for [a, b] in &self.of[q] {
                others.extend(lines.ways[q].pieces(*a, *b));
            }
        }
        let own = self.of.get_mut(&part).expect("a part that was taken");
        for span in own.iter_mut() {
            for (side, dir) in [(1, 1.), (0, -1.)] {
                let Some(end) = way.deck_end(span[side], dir > 0.) else {
                    continue;
                };
                let on = reach(way, span[side], dir, end, &others);
                if on != 0. {
                    span[side] += dir * (end - span[side]).abs().min(on + 1.);
                }
                // not in the midst of a bend
                span[side] = if (end - span[side]).abs() < plate::LAST_M {
                    end
                } else {
                    way.bend(span[side], dir)
                };
            }
        }
        self.join(part);
    }
}

/// How far on from a place an edge of a line lies in others; 0 for one that runs along them for long.
fn reach(way: &Way, s: f64, dir: f64, end: f64, others: &[Piece]) -> f64 {
    let (mut on, mut d) = (0., 0.5);
    while d < plate::REACH_M.min((end - s).abs()) {
        if way.within(s + dir * d, others) {
            on = d;
        }
        d += 0.5;
    }
    if on > plate::REACH_M - 1.5 { 0. } else { on }
}

/// The junctions near one another together.
fn together(middles: &[Middle]) -> Vec<Vec<Middle>> {
    fn root(group: &[usize], mut k: usize) -> usize {
        while group[k] != k {
            k = group[k];
        }
        k
    }
    let mut group: Vec<usize> = (0..middles.len()).collect();
    for i in 0..middles.len() {
        for j in i + 1..middles.len() {
            let [p, q] = [middles[i], middles[j]];
            let far = hypot(p.at[0] - q.at[0], p.at[1] - q.at[1]) > NEAR_M;
            if far || (p.high - q.high).abs() > LEVEL_M {
                continue;
            }
            let (a, b) = (root(&group, i), root(&group, j));
            group[a.max(b)] = a.min(b);
        }
    }
    let mut out = BTreeMap::<usize, Vec<Middle>>::new();
    for (k, middle) in middles.iter().enumerate() {
        out.entry(root(&group, k)).or_default().push(*middle);
    }
    out.into_values().collect()
}

/// The cells around some junctions: what lies on each, and how high its top is.
struct Grid {
    middles: Vec<Middle>,
    edges: Vec<Edge>,
    /// Those that lie on the ground there.
    ground: Vec<Edge>,
    /// Of a part the stretches that are not drawn.
    gone: HashMap<usize, Vec<[f64; 2]>>,
    plate: Option<Plate>,
    /// The cells in which the surface or its floor lies.
    flat: Vec<bool>,
    from: [i64; 2],
    size: [usize; 2],
    on: Vec<Kind>,
    top: Vec<f64>,
    near: Vec<bool>,
}

impl Grid {
    fn new(middles: Vec<Middle>) -> Grid {
        let low = |axis: usize| {
            let least = middles.iter().fold(f64::INFINITY, |l, m| l.min(m.at[axis]));
            ((least - NEAR_M) / CELL_M).floor() as i64 - 1
        };
        let high = |axis: usize| {
            let most = (middles.iter()).fold(f64::NEG_INFINITY, |h, m| h.max(m.at[axis]));
            ((most + NEAR_M) / CELL_M).ceil() as i64 + 1
        };
        let from = [low(0), low(1)];
        let size = [0, 1].map(|axis| (high(axis) - from[axis]) as usize);
        let count = size[0] * size[1];
        Grid {
            middles,
            edges: vec![],
            ground: vec![],
            gone: HashMap::new(),
            plate: None,
            flat: vec![false; count],
            from,
            size,
            on: vec![Kind::Free; count],
            top: vec![0.; count],
            near: vec![false; count],
        }
    }

    /// Whether an edge may lie on it.
    fn holds(&self, [p, q]: [P; 2]) -> bool {
        (0..2).all(|axis| {
            let low = self.from[axis] as f64 * CELL_M;
            let high = (self.from[axis] + self.size[axis] as i64) as f64 * CELL_M;
            p[axis].max(q[axis]) >= low && p[axis].min(q[axis]) <= high
        })
    }

    /// Whether an edge lies near a junction at its height.
    fn level(&self, edge: &Edge) -> bool {
        let (p, [dx, dy], [ha, hb]) = (edge.ends[0], edge.way(), edge.tops);
        let long2 = match dx * dx + dy * dy {
            0. => 1.,
            long2 => long2,
        };
        self.middles.iter().any(|m| {
            let t = (((m.at[0] - p[0]) * dx + (m.at[1] - p[1]) * dy) / long2).clamp(0., 1.);
            let off = hypot(p[0] + t * dx - m.at[0], p[1] + t * dy - m.at[1]);
            off <= NEAR_M + edge.half && (ha + t * (hb - ha) - m.high).abs() <= LEVEL_M
        })
    }

    /// The pieces of the roads that join at a point which belong to the surface; `seen` takes the points where it goes on.
    fn grow(
        &self,
        k: usize,
        lines: &Lines,
        crossings: &Crossings,
        taken: &mut Taken,
        (seen, rings): (&mut Vec<usize>, &mut Vec<(Vec<P>, f64)>),
    ) {
        let mut ends = HashMap::new();
        if let Some(middle) = self.middles.iter().find(|m| m.point == k) {
            let star = &crossings.stars[middle.star];
            rings.push((
                star.round().into_iter().map(|(p, ..)| p).collect(),
                middle.high,
            ));
            for (arm, end) in star.arms.iter().zip(&star.ends) {
                ends.insert((arm.member, !arm.back), *end);
            }
        }
        let near = |[x, y]: P| {
            let far = |m: &Middle| hypot(x - m.at[0], y - m.at[1]);
            self.middles.iter().any(|m| far(m) <= plate::FAR_M)
        };
        let mut arms = vec![];
        for &(m, part, s) in lines.joins(k) {
            for dir in [1., -1.] {
                if let Some(end) = lines.ways[&part].deck_end(s, dir > 0.) {
                    arms.push((m, part, s, dir, end));
                }
            }
        }
        for (number, &(m, part, s, dir, end)) in arms.iter().enumerate() {
            let way = &lines.ways[&part];
            let mut next: Option<(f64, usize)> = None;
            for &(at, q) in lines.of(part) {
                let ahead = (at - s) * dir > 0.05 && (at - end) * dir < 0.01;
                if ahead
                    && lines.joins(q).len() > 1
                    && next.is_none_or(|best| (at - best.0) * dir < 0.)
                {
                    next = Some((at, q));
                }
            }
            let stop = next.map_or(end, |next| next.0);
            // a place where one street only goes on as another is passed at a short distance alone
            let most = next.map_or(plate::MERGE_M, |(_, q)| {
                let both = |&(_, part, s): &(usize, usize, f64)| {
                    usize::from(s > 0.01) + usize::from(s < lines.ways[&part].long() - 0.01)
                };
                if lines.joins(q).iter().map(both).sum::<usize>() > 2 {
                    plate::WHOLE_M
                } else {
                    12.
                }
            });
            if (stop - s).abs() <= most && near(way.place(stop)) {
                taken.take(part, s, stop);
                if let Some((_, q)) = next.filter(|(_, q)| !seen.contains(q)) {
                    seen.push(q);
                }
                continue;
            }
            let mut others = vec![];
            for (n, &(_, part, s, dir, _)) in arms.iter().enumerate() {
                if n != number {
                    let to = s + dir * plate::REACH_M;
                    others.extend(lines.ways[&part].pieces(s.min(to), s.max(to)));
                }
            }
            let on = reach(way, s, dir, end, &others);
            let round = ends.get(&(m, dir > 0.)).copied().unwrap_or(0.) + 0.3;
            let by = (end - s).abs().min((on + 1.).max(round));
            taken.take(part, s, s + dir * by);
        }
    }

    /// The surface over the roads that join here: what of them is part of it, and what lies on it. Gives the line it is drawn
    /// with.
    fn surface(&mut self, lines: &Lines, crossings: &Crossings, out: &mut Floors) -> Option<usize> {
        let mut taken = Taken::default();
        let (mut seen, mut rings) = (vec![], vec![]);
        for m in &self.middles {
            if !seen.contains(&m.point) {
                seen.push(m.point);
            }
        }
        let mut done = HashSet::new();
        let mut n = 0;
        while n < seen.len() {
            let k = seen[n];
            done.insert(k);
            self.grow(k, lines, crossings, &mut taken, (&mut seen, &mut rings));
            n += 1;
        }
        if taken.order.is_empty() {
            return None;
        }
        for part in taken.order.clone() {
            taken.join(part);
        }
        for part in taken.order.clone() {
            taken.widen(part, lines);
        }
        // and where it comes to the end of a line there, the street goes on beyond a joint
        for part in taken.order.clone() {
            for [a, b] in taken.of[&part].clone() {
                for &(s, k) in lines.of(part) {
                    let apart = (s - a).abs() > 0.05 && (s - b).abs() > 0.05;
                    if done.contains(&k) || apart || lines.joins(k).len() < 2 {
                        continue;
                    }
                    seen.push(k);
                    done.insert(k);
                    taken.touched.clear();
                    self.grow(k, lines, crossings, &mut taken, (&mut seen, &mut rings));
                    for q in taken.touched.clone() {
                        taken.join(q);
                        if q != part {
                            taken.widen(q, lines);
                        }
                    }
                }
            }
        }
        let mut roads = vec![];
        for part in &taken.order {
            let way = &lines.ways[part];
            for &[a, b] in &taken.of[part] {
                let mut own = way.pieces(a, b);
                if own.is_empty() {
                    continue;
                }
                for (s, dir) in [(a, -1.), (b, 1.)] {
                    let met = |(at, k): &(f64, usize)| (at - s).abs() < 0.05 && seen.contains(k);
                    if way.deck_end(s, dir > 0.).is_none() && lines.of(*part).iter().any(met) {
                        continue;
                    }
                    let (n, end) = if dir > 0. { (own.len() - 1, 1) } else { (0, 0) };
                    own[n].flat[end] = true;
                    own[n].exit[end] = true;
                    // nor does what is round at a bend before it go farther
                    let [p, q] = own[n].ends;
                    let [ex, ey] = [0, 1].map(|k| (q[k] - p[k]) * dir);
                    let long = match hypot(ex, ey) {
                        0. => 1.,
                        long => long,
                    };
                    let at = own[n].ends[end];
                    for piece in &mut own {
                        let far = piece.ends.map(|p| hypot(p[0] - at[0], p[1] - at[1]));
                        if far[0].min(far[1]) < 2. * piece.half {
                            piece.cuts.push([at, [ex / long, ey / long]]);
                        }
                    }
                }
                roads.extend(own);
            }
            self.gone.insert(*part, taken.of[part].clone());
        }
        let of = |is: fn(&Edge) -> bool| self.edges.iter().filter(move |e| is(e)).map(Edge::piece);
        // of the other roads what goes on being drawn
        let mut arms = vec![];
        for edge in self.edges.iter().filter(|e| !e.light && !e.rail) {
            let way = &lines.ways[&edge.part];
            let n = edge.vertex - lines.firsts[&edge.part];
            let [from, to] = [way.way[n], way.way[n + 1]];
            let mut at = from;
            let mut left = vec![];
            for &[a, b] in self.gone.get(&edge.part).into_iter().flatten() {
                if b <= from || a >= to {
                    continue;
                }
                if a > at {
                    left.push([at, a]);
                }
                at = at.max(b);
            }
            if at < to {
                left.push([at, to]);
            }
            for [a, b] in left {
                arms.extend(way.pieces(a, b).into_iter().map(|piece| Piece {
                    flat: [true; 2],
                    ..piece
                }));
            }
        }
        let nodes = Nodes {
            from: self.from.map(|v| v as f64 * CELL_M),
            cell: CELL_M,
            wide: self.size[0] + 1,
            tall: self.size[1] + 1,
        };
        let parts = Parts {
            roads,
            rings,
            walks: of(|e| e.light).collect(),
            tracks: of(|e| e.rail).collect(),
            arms,
            ground: self.ground.iter().map(Edge::piece).collect(),
        };
        let plate = Plate::new(nodes, &parts);
        let mut owner: Option<(f64, usize)> = None;
        for part in &taken.order {
            let way = &lines.ways[part];
            let wide = way.half.iter().fold(f64::NEG_INFINITY, |w, h| w.max(*h));
            if owner.is_none_or(|own| wide > own.0) {
                owner = Some((wide, way.line));
            }
        }
        self.lie(&plate, lines, out);
        for (part, list) in &self.gone {
            let own = out.hidden.entry(*part).or_default();
            own.extend(list);
            *own = joined(std::mem::take(own), 0.01);
        }
        self.plate = Some(plate);
        owner.map(|own| own.1)
    }

    /// What lies on the surface: a walk that crosses the lanes goes unseen, any other lies on it; and a road that belongs to no
    /// junction here but runs over it.
    fn lie(&mut self, plate: &Plate, lines: &Lines, out: &mut Floors) {
        let mut parts = vec![];
        for edge in self.edges.iter().filter(|e| !e.rail) {
            if !parts.contains(&edge.part) {
                parts.push(edge.part);
            }
        }
        let low = self.from.map(|v| v as f64 * CELL_M);
        let high = [0, 1].map(|k| (self.from[k] + self.size[k] as i64) as f64 * CELL_M);
        for part in parts {
            if self.gone.contains_key(&part) {
                continue;
            }
            let way = &lines.ways[&part];
            let (mut gone, mut steps) = (vec![], vec![]);
            let mut s = 0.25;
            while s < way.long() {
                let p = way.place(s);
                let inside = (0..2).all(|k| p[k] > low[k] && p[k] < high[k]);
                let inside = inside && way.deck[way.edge(s, true)];
                let at = |field: &[f64]| plate.nodes.at(field, p);
                let over = inside
                    && if way.light {
                        at(&plate.road).min(at(&plate.arms)).min(at(&plate.track)) < 0.
                    } else {
                        at(&plate.road) < -0.3
                    };
                if over {
                    gone.push([s - 0.25, way.long().min(s + 0.25)]);
                }
                steps.push((s, inside && at(&plate.road) < plate::ALONG_M + 0.25));
                s += 0.5;
            }
            let mut list = joined(gone, plate::STUB_M);
            // up to where the line or its deck ends, if that is as near as the steps
            let last = way.way.len() - 1;
            let ends: Vec<f64> = (0..=last)
                .filter(|&i| i == 0 || i == last || way.deck[i - 1] != way.deck[i])
                .map(|i| way.way[i])
                .collect();
            for s in list.iter_mut().flatten() {
                *s = (ends.iter().find(|end| (**end - *s).abs() < 0.6)).map_or(*s, |end| *end);
            }
            list.retain(|[a, b]| b - a > 0.05);
            if way.light {
                let mut run: Vec<[f64; 3]> = vec![];
                let mut end = |run: &mut Vec<[f64; 3]>| {
                    let own = std::mem::take(run);
                    if own.len() > 1 {
                        out.drapes.entry(part).or_default().push(own);
                    }
                };
                for (s, on) in steps {
                    if !on || list.iter().any(|[a, b]| s > a - 0.5 && s < b + 0.5) {
                        end(&mut run);
                        continue;
                    }
                    let ([x, y], [nx, ny]) = (way.place(s), way.aside(s));
                    let Some(middle) = plate.height_at([x, y]) else {
                        continue;
                    };
                    let edge = |p: P| plate.height_at(p).unwrap_or(middle) + plate::TUCK_M;
                    run.push([s, edge([x + nx, y + ny]), edge([x - nx, y - ny])]);
                }
                end(&mut run);
            }
            if !list.is_empty() {
                self.gone.insert(part, list);
            }
        }
    }

    /// Whether something goes on at a place at that height: a deck, a floor, or what lies on the ground.
    fn goes_on(&self, plate: &Plate, p: P, high: f64) -> bool {
        let c = [0, 1].map(|k| (p[k] / CELL_M).floor() as i64 - self.from[k]);
        if (0..2).all(|k| c[k] >= 0 && c[k] < self.size[k] as i64) {
            let c = c[1] as usize * self.size[0] + c[0] as usize;
            if self.on[c] != Kind::Free && (self.top[c] - high).abs() < STEP_M {
                return true;
            }
        }
        plate.nodes.at(&plate.beside, p) <= 0.1
    }

    /// The cells whose middle lies in a box, with that.
    fn cells(&self, low: P, high: P) -> impl Iterator<Item = (usize, P)> + use<> {
        let range = |axis: usize| {
            let first = (low[axis] / CELL_M - 0.5).ceil() as i64 - self.from[axis];
            let last = (high[axis] / CELL_M - 0.5).floor() as i64 - self.from[axis];
            first.max(0)..=last.min(self.size[axis] as i64 - 1)
        };
        let (wide, from) = (self.size[0] as i64, self.from);
        let columns = range(0);
        range(1).flat_map(move |j| {
            columns.clone().map(move |i| {
                let at = [i, j];
                let middle = [0, 1].map(|k| ((from[k] + at[k]) as f64 + 0.5) * CELL_M);
                ((j * wide + i) as usize, middle)
            })
        })
    }

    fn decks(&mut self, lines: &Lines) {
        for m in &self.middles {
            let at = m.at;
            for (c, p) in self.cells(at.map(|v| v - NEAR_M), at.map(|v| v + NEAR_M)) {
                if hypot(p[0] - at[0], p[1] - at[1]) <= NEAR_M {
                    self.near[c] = true;
                }
            }
        }
        struct End {
            at: P,
            high: f64,
            halves: Vec<f64>,
            kind: Kind,
        }
        // the decks that end at a place, by its cell of 0.1 m
        let mut ends = HashMap::<[i64; 2], End>::new();
        for edge in std::mem::take(&mut self.edges) {
            let kind = if edge.light { Kind::Walk } else { Kind::Road };
            let ([p, q], [ha, hb], half) = (edge.ends, edge.tops, edge.half);
            let [dx, dy] = edge.way();
            let long = hypot(dx, dy);
            let gone = self.gone.get(&edge.part).cloned().unwrap_or_default();
            let from = lines.ways[&edge.part].way[edge.vertex - lines.firsts[&edge.part]];
            if long != 0. {
                let low = [0, 1].map(|k| p[k].min(q[k]) - half);
                let high = [0, 1].map(|k| p[k].max(q[k]) + half);
                for (c, [x, y]) in self.cells(low, high) {
                    let s = ((x - p[0]) * dx + (y - p[1]) * dy) / long;
                    if gone.iter().any(|[a, b]| from + s > *a && from + s < *b) {
                        continue;
                    }
                    let off = ((x - p[0]) * dy - (y - p[1]) * dx).abs();
                    if (0. ..=long).contains(&s) && off <= half * long {
                        self.put(c, kind, ha + s / long * (hb - ha) + edge.more);
                    }
                }
                for (at, high, s) in [(p, ha, 0.), (q, hb, long)] {
                    let within = |[a, b]: &[f64; 2]| from + s > a - 0.01 && from + s < b + 0.01;
                    if gone.iter().any(within) {
                        continue;
                    }
                    let key = at.map(|v| (10. * v).round() as i64);
                    let end = ends.entry(key).or_insert(End {
                        at,
                        high: f64::INFINITY,
                        halves: vec![],
                        kind: Kind::Walk,
                    });
                    end.halves.push(half);
                    end.high = end.high.min(high + edge.more);
                    end.kind = end.kind.max(kind);
                }
            }
            self.edges.push(edge);
        }
        // where two go on from one another the outer corner of the turn is theirs too
        let free: Vec<bool> = self.on.iter().map(|kind| *kind == Kind::Free).collect();
        for end in ends.values_mut().filter(|end| end.halves.len() > 1) {
            end.halves.sort_by(|a, b| b.total_cmp(a));
            let (half, at) = (end.halves[1], end.at);
            for (c, p) in self.cells(at.map(|v| v - half), at.map(|v| v + half)) {
                if free[c] && hypot(p[0] - at[0], p[1] - at[1]) <= half {
                    self.put(c, end.kind, end.high);
                }
            }
        }
        let Some(plate) = &self.plate else {
            return;
        };
        for c in 0..self.on.len() {
            let at = [c % self.size[0], c / self.size[0]];
            let p = [0, 1].map(|k| ((self.from[k] + at[k] as i64) as f64 + 0.5) * CELL_M);
            let on = |field: &[f64]| plate.nodes.at(field, p) < 0.;
            if on(&plate.field) || on(&plate.floor) {
                self.on[c] = Kind::Road;
                self.top[c] = plate.nodes.at(&plate.heights, p);
                self.flat[c] = true;
                self.near[c] = true;
            }
        }
    }

    /// Of two decks the road counts, whose lanes may lie lower.
    fn put(&mut self, c: usize, kind: Kind, high: f64) {
        if self.near[c] && (self.on[c] < kind || self.on[c] == kind && high < self.top[c]) {
            self.on[c] = kind;
            self.top[c] = high;
        }
    }

    /// Where a deck or a floor lies beyond the edge of a road or a walk, at its height.
    fn beyond(&self, net: &Net, open: &mut HashMap<usize, [Vec<[f64; 2]>; 2]>) {
        let mut ways = HashMap::new();
        for edge in self.edges.iter().filter(|edge| !edge.rail) {
            let first = net.parts[edge.part].first();
            let way = || {
                (first..edge.vertex).fold(0., |sum, u| {
                    let [a, b] = [net.units[u], net.units[u + 1]];
                    sum + hypot(b[0] - a[0], b[1] - a[1]) * net.unit
                })
            };
            let at = *ways.entry((edge.part, edge.vertex)).or_insert_with(way);
            let (p, [dx, dy], [ha, hb]) = (edge.ends[0], edge.way(), edge.tops);
            let long = hypot(dx, dy);
            if long == 0. {
                continue;
            }
            let count = (long / CELL_M + 0.5).floor().max(1.);
            for side in 0..2 {
                let sign = if side == 0 { 1. } else { -1. };
                let out = sign * (edge.half + BEYOND_M) / long;
                let mut from = None;
                for n in 0..=count as usize {
                    let there = (n as f64) < count && {
                        let t = (n as f64 + 0.5) / count;
                        let at = [p[0] + t * dx - dy * out, p[1] + t * dy + dx * out];
                        let c = [0, 1].map(|k| (at[k] / CELL_M).floor() as i64 - self.from[k]);
                        let inside = (0..2).all(|k| c[k] >= 0 && c[k] < self.size[k] as i64);
                        inside && {
                            let c = c[1] as usize * self.size[0] + c[0] as usize;
                            let own = ha + t * (hb - ha);
                            self.on[c] != Kind::Free
                                && ((self.top[c] - own - edge.more).abs() < STEP_M
                                    || edge.light && self.flat[c])
                        }
                    };
                    match from {
                        None if there => from = Some(n as f64),
                        Some(first) if !there => {
                            let span = [first, n as f64].map(|n| at + n / count * long);
                            open.entry(edge.part).or_default()[side].push(span);
                            from = None;
                        }
                        _ => (),
                    }
                }
            }
        }
    }
}
