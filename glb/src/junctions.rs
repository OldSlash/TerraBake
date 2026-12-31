//! The junctions of streets on the ground as one surface each, over the ends of the roads: as wide as every arm,
//! with rounded corners between them. Arms whose next junction is as near are laid out as far as it, so that the
//! junctions of divided roads become one surface. What lies between the arms stays as it is, but for the needle of
//! ground between two streets that part at a narrow angle, which is paved as far as it is narrow.
use crate::{
    drape::Ground,
    ground::Area,
    joints::{
        Look, taper,
        way::{Way, miter},
    },
    lines::length,
    math,
    mesh::Paint,
    net::{Net, P, State, midway},
    roads::Roads,
    rules,
};
use std::{
    collections::{HashMap, HashSet},
    f64::consts::PI,
};

/// From its middle a surface reaches so far along an arm.
const FARTHEST_M: f64 = 32.;
/// An arm comes no farther aside than this from where it begins to go: small turns add up over a long way. (Roads lie aside
/// by whole centimetres: this limit and `STEP_M` are none, or the last bits would decide.)
const ASIDE_M: f64 = 1.002;
/// Two arms that part by more than this have no corner between them, and two by less are a fork, whose lines
/// go on.
const STRAIGHT: f64 = 165. * PI / 180.;
const NARROW: f64 = 30. * PI / 180.;
/// The points of a corner, and its radius: at least, for every metre of half the narrower arm's width, at most.
const ARC: usize = 3;
const CORNER_M: [f64; 3] = [3., 0.6, 7.];
/// A deck that begins so near a junction meets its surface.
const DECK_M: f64 = 20.;
/// So wide the ground between two streets that part is where it begins, no farther from the point than this; two
/// that leave by more than an angle have none. The places along a needle, and how far it lies over the streets.
const NOSE_M: f64 = 1.5;
const NOSE_FAR_M: f64 = 100.;
const NOSE_TURN: f64 = PI / 2.;
const NOSE_ACROSS: usize = 4;
const NOSE_LAP_M: f64 = 0.05;
/// Less road than this between two junctions is none.
const LEFT_M: f64 = 3.;
/// Edges that lie less apart are one.
const STEP_M: f64 = 0.102;
/// Two that go the same way so far apart are two carriageways.
const BESIDE_M: f64 = 1.002;
/// So long at most is a way between two junctions of one crossing of divided roads, and so far each of its four
/// corners paves its middle, 1 the middle itself.
const CROSSED_M: f64 = 30.;
const PAST: f64 = 1.3;
/// An arm that climbs more is no part of a surface.
const STEEP: f64 = 0.15;
/// The places in the drawing order: over the roads, under the rails.
const RANK: u32 = 17;

/// A way out of a junction.
pub(crate) struct Arm {
    pub(crate) member: usize,
    pub(crate) line: usize,
    part: usize,
    pub(crate) back: bool,
    /// The vertex it goes to, its first edge and where it begins, in units and in metres: the lines of streets are moved to
    /// the middle of their room, each by itself, but on decks all begin at the point.
    next: usize,
    pub(crate) edge: usize,
    at: P,
    from: P,
    /// On its left lies the middle of a crossing of two divided roads (`crossed`).
    crossed: bool,
    /// How high its first edge climbs.
    climb: f64,
    /// Half its width in the look.
    half: f64,
    /// How far it goes straight on, and whether another junction ends that.
    way: f64,
    joins: bool,
    to: P,
    deck: Option<Deck>,
}

impl Arm {
    /// A place so far along it and so far to its left.
    fn place(&self, s: f64, w: f64) -> P {
        let ([x, y], [dx, dy]) = (self.from, self.to);
        [x + dx * s - dy * w, y + dy * s + dx * w]
    }
    /// The number of the way out: twice the member, and one more against its line.
    fn out(&self) -> usize {
        2 * self.member + usize::from(self.back)
    }
}

/// How much farther out than that of an arm the edge of the next one lies at the point, of two that are one street and go
/// straight on.
fn step_at(arm: &Arm, other: &Arm) -> Option<f64> {
    if arm.deck.is_some() || other.deck.is_some() {
        return None;
    }
    let (p, q) = (arm.place(0., arm.half), other.place(0., -other.half));
    let out = (q[0] - p[0]) * -arm.to[1] + (q[1] - p[1]) * arm.to[0];
    (out.abs() > STEP_M).then_some(out)
}

/// The deck an arm runs into: its two corners there, right and left, and the way it goes.
#[derive(Clone, Copy)]
struct Deck {
    corners: [P; 2],
    to: P,
}

/// The arms of a junction as they lie round about it, how far its surface reaches along them, and its corners.
pub(crate) struct Star {
    /// The line of the highest class.
    pub(crate) main: usize,
    pub(crate) middle: P,
    pub(crate) arms: Vec<Arm>,
    /// To the next arm.
    angles: Vec<f64>,
    pub(crate) ends: Vec<f64>,
    /// How far along either arm a corner goes, and where the edges meet, from the middle.
    corners: Vec<Option<(f64, f64, P)>>,
}
impl Star {
    /// A place on one of the edges of an arm, of one that runs into a deck the corner of that.
    fn edge(&self, i: usize, s: f64, side: usize) -> P {
        let arm = &self.arms[i];
        let w = if side == 1 { arm.half } else { -arm.half };
        arm.deck
            .map_or(self.place(i, s, w), |deck| deck.corners[side])
    }
    fn place(&self, i: usize, s: f64, w: f64) -> P {
        self.arms[i].place(s, w)
    }
    /// The places round it from the right end of the first arm on: each with its arm, and how far on it lies to the next.
    pub(crate) fn round(&self) -> Vec<(P, usize, f64)> {
        let mut round = vec![];
        for i in 0..self.arms.len() {
            round.push((self.edge(i, self.ends[i], 0), i, 0.));
            round.push((self.edge(i, self.ends[i], 1), i, 0.));
            if self.angles[i] <= STRAIGHT {
                if let Some(middle) = self.crossing(i) {
                    round.push((middle, i, 0.5));
                } else {
                    round.extend(self.curve(i));
                }
            } else if let Some(over) = self.step(i) {
                round.push((over, i, 0.5));
            }
        }
        round
    }
    /// Between two arms that are one street, narrower or a little aside from here on, the edge that lies farther out at the
    /// point: up to there it goes along that, and from there over to the other.
    fn step(&self, i: usize) -> Option<P> {
        let (arm, other) = (&self.arms[i], &self.arms[(i + 1) % self.arms.len()]);
        step_at(arm, other).map(|step| {
            if step > 0. {
                other.place(0., -other.half)
            } else {
                arm.place(0., arm.half)
            }
        })
    }
    /// The middle of a crossing between two arms: each of its four corners reaches there, and a little farther, for its sides
    /// are seldom alike.
    fn crossing(&self, i: usize) -> Option<P> {
        let (o, p) = (&self.arms[i], &self.arms[(i + 1) % self.arms.len()]);
        let middle = self.middle;
        (o.crossed && o.joins && p.joins).then(|| {
            [0, 1].map(|k| {
                let sum = o.from[k] + p.from[k] + o.to[k] * o.way + p.to[k] * p.way;
                middle[k] + PAST * (sum / 2. - middle[k])
            })
        })
    }
    /// The places between an arm and the next.
    pub(crate) fn curve(&self, i: usize) -> [(P, usize, f64); ARC + 1] {
        let (j, corner) = ((i + 1) % self.arms.len(), self.corners[i]);
        let from = self.edge(i, corner.map_or(self.ends[i], |c| c.0), 1);
        let to = self.edge(j, corner.map_or(self.ends[j], |c| c.1), 0);
        std::array::from_fn(|a| {
            let h = a as f64 / ARC as f64;
            // the curve that leaves either edge along it: near enough to a circle
            let at = [0, 1].map(|k| match corner {
                Some((.., bend)) => {
                    let bend = self.middle[k] + bend[k];
                    (1. - h) * (1. - h) * from[k] + 2. * h * (1. - h) * bend + h * h * to[k]
                }
                None => (1. - h) * from[k] + h * to[k],
            });
            (at, i, h)
        })
    }
}

/// The junctions of streets on decks. One without a corner, as where a ramp leaves an expressway, has no surface: the decks
/// lie over one another there and their lines go on.
pub(crate) struct Crossings {
    pub(crate) stars: Vec<Star>,
    /// Of each its number among the meeting points, a vertex of the net, and how far on the way to the next one it lies.
    pub(crate) places: Vec<(usize, usize, f64)>,
}
impl Crossings {
    pub(crate) fn new(roads: &Roads) -> Crossings {
        let (_, decks) = streets(roads);
        let junctions = Junctions {
            high: true,
            ..Junctions::new(roads)
        };
        let mut out = Crossings {
            stars: vec![],
            places: vec![],
        };
        for point in decks {
            let Some(star) = junctions.star(point) else {
                continue;
            };
            // (a ramp that leaves at a narrow angle has a wide one on its other side)
            let mut angles = star.angles.iter();
            if !angles.any(|angle| (NARROW..=PI - NARROW).contains(angle)) {
                continue;
            }
            let member = &roads.table.points.members[roads.table.points.of(point).start];
            out.places
                .push((point, member.vertex, f64::from(member.along)));
            out.stars.push(star);
        }
        out
    }
}

struct Junctions<'a> {
    roads: &'a Roads,
    look: Look,
    /// Whether those on decks are asked for.
    high: bool,
    /// The members that lie at every vertex or on the edge behind it, of the points that are junctions.
    on: Vec<Vec<usize>>,
    /// The ways out with the middle of a crossing on their left.
    crossed: HashSet<usize>,
}

/// The classes of streets: no drive, track or walk.
const STREETS: [&str; 9] = [
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "residential",
    "unclassified",
    "living_street",
    "unknown",
];
fn street(net: &Net, line: usize) -> bool {
    let line = &net.lines[line];
    !line.rail() && STREETS.contains(&line.way.name)
}

/// The arms of streets at a point; none where it is no junction of three on the ground, or with `high` on decks.
fn arms(roads: &Roads, point: usize, high: bool) -> Option<Vec<Arm>> {
    let net = &roads.net;
    let members = || roads.table.points.of(point);
    let count = members().filter(|&m| street(net, roads.table.points.members[m].line));
    let count: usize = count
        .map(|m| match roads.table.points.members[m].does {
            crate::meets::Does::Through => 2,
            _ => 1,
        })
        .sum();
    if count < 3 {
        return None;
    }
    let mut out = vec![];
    for m in members() {
        let member = &roads.table.points.members[m];
        if !street(net, member.line) {
            continue;
        }
        let (v, along) = (member.vertex, f64::from(member.along));
        let inside = along != 0.;
        let lies = |v: usize| {
            if high {
                net.heights[v] > 0.
            } else {
                net.heights[v] == 0.
            }
        };
        if !lies(v) || (inside && !lies(v + 1)) {
            return None;
        }
        let here = if inside {
            net.heights[v] + along * (net.heights[v + 1] - net.heights[v])
        } else {
            net.heights[v]
        };
        let at = if inside {
            let [a, b] = [net.units[v], net.units[v + 1]];
            [0, 1].map(|k| a[k] + along * (b[k] - a[k]))
        } else {
            net.units[v]
        };
        let ways: &[bool] = match member.does {
            crate::meets::Does::Through => &[false, true],
            crate::meets::Does::Start => &[false],
            crate::meets::Does::End => &[true],
        };
        for &back in ways {
            let next = match (back, inside) {
                (false, _) => v + 1,
                (true, true) => v,
                (true, false) => v.checked_sub(1)?,
            };
            let edge = if back { next } else { next - 1 };
            let state = net.edge(member.line, edge)?;
            if state.hidden() || (state.bridge && !high) || net.heights[next] < 0. {
                return None;
            }
            out.push(Arm {
                member: m,
                line: member.line,
                part: member.part,
                back,
                next,
                edge,
                at,
                from: at.map(|v| v * net.unit),
                crossed: false,
                climb: net.heights[next] - here,
                half: 0.,
                way: 0.,
                joins: false,
                to: [0.; 2],
                deck: None,
            });
        }
    }
    Some(out)
}

/// A piece of a needle between its four places: one that bends in at a corner is the two triangles the viewer draws.
fn pieces<T: Copy>([a, b, c, d]: [(P, T); 4]) -> Vec<Vec<(P, T)>> {
    let turn = |[p, q, r]: [P; 3]| (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    if turn([a.0, b.0, c.0]) * turn([a.0, c.0, d.0]) > 0. {
        vec![vec![a, b, c, d]]
    } else {
        vec![vec![a, b, c], vec![a, c, d]]
    }
}

impl Junctions<'_> {
    /// How far an arm goes straight on, how far it is to the next junction if that comes before, and the way.
    fn follow(&self, arm: &mut Arm, point: usize) {
        let net = &self.roads.net;
        let points = &self.roads.table.points;
        let vertices = net.parts[arm.part].vertices.clone();
        let own = net.edges[arm.edge];
        let bend = math::cos(12. * PI / 180.);
        let mut aside = 0.;
        let mut p = arm.at;
        let mut v = arm.next;
        loop {
            let [ex, ey] = [0, 1].map(|k| (net.units[v][k] - p[k]) * net.unit);
            let long = length([ex, ey]);
            let edge = if arm.back { v } else { v - 1 };
            let state: &State = &net.edges[edge];
            let other = state.width != own.width || state.bridge || state.tunnel;
            if *state != own && other {
                break;
            }
            if long > 0.05 {
                let to = [ex / long, ey / long];
                if arm.way == 0. {
                    arm.to = to;
                } else if to[0] * arm.to[0] + to[1] * arm.to[1] < bend {
                    break;
                }
                // small turns add up over a long way, and the surface would lie beside its street
                aside += ey * arm.to[0] - ex * arm.to[1];
                if f64::abs(aside) > ASIDE_M && !arm.crossed {
                    break;
                }
            }
            // a junction inside this edge or at its end
            let mut near = f64::INFINITY;
            for at in [v.wrapping_sub(1), v] {
                if at == usize::MAX || at < vertices.start {
                    continue;
                }
                for &q in &self.on[at] {
                    let member = &points.members[q];
                    let along = f64::from(member.along);
                    let here = if along != 0. { at == edge } else { at == v };
                    if points.point_of(q) == point || member.line != arm.line || !here {
                        continue;
                    }
                    let mut there = net.units[at];
                    if along != 0. {
                        let b = net.units[at + 1];
                        there = [0, 1].map(|k| there[k] + along * (b[k] - there[k]));
                    }
                    let s = ((there[0] - p[0]) * ex + (there[1] - p[1]) * ey) * net.unit
                        / if long == 0. { 1. } else { long };
                    // also where the line has a vertex twice there
                    if arm.way + s > 0.05 {
                        near = near.min(s);
                    }
                }
            }
            if near.is_finite() {
                arm.way += near;
                arm.joins = true;
                return;
            }
            arm.way += long;
            // with a ramp only as far as it climbs evenly
            if (arm.climb > 0. && !self.high) || arm.way > FARTHEST_M {
                break;
            }
            p = net.units[v];
            if v == if arm.back {
                vertices.start
            } else {
                vertices.end - 1
            } {
                break;
            }
            v = if arm.back { v - 1 } else { v + 1 };
        }
    }

    /// The deck an arm runs into before the next junction, on the ground: how far along the arm it begins, and half its
    /// width there.
    fn deck(&self, arm: &Arm, point: usize) -> Option<(f64, Deck, f64)> {
        let net = &self.roads.net;
        let points = &self.roads.table.points;
        let vertices = net.parts[arm.part].vertices.clone();
        let mut p = arm.at.map(|v| v * net.unit);
        let (mut s, mut v) = (0., arm.next);
        loop {
            let next = if arm.back { v.checked_sub(1)? } else { v + 1 };
            if !vertices.contains(&next) || net.heights[v] != 0. {
                return None;
            }
            let at = net.places[v];
            let to = [at[0] - p[0], at[1] - p[1]];
            // another junction before it
            let edge = if arm.back { v } else { v - 1 };
            let before = |near: usize| {
                self.on[near].iter().any(|&q| {
                    let own = &points.members[q];
                    let here = if own.along == 0. {
                        near == v
                    } else {
                        near == edge
                    };
                    let other = points.point_of(q) != point && own.line == arm.line && here;
                    let mut there = net.places[near];
                    if own.along != 0. {
                        there = midway(there, net.places[near + 1], f64::from(own.along));
                    }
                    other
                        && (there[0] - p[0]) * to[0] + (there[1] - p[1]) * to[1] > 0.05 * length(to)
                })
            };
            if before(v) || before(edge) {
                return None;
            }
            s += length(to);
            if s >= DECK_M {
                return None;
            }
            let on = if arm.back { next } else { v };
            let state = &net.edges[on];
            if state.hidden() {
                return None;
            }
            if state.bridge {
                let unit = |d: P| {
                    let long = length(d);
                    (long > 0.).then(|| d.map(|v| v / long))
                };
                let q = net.places[next];
                let after = unit([q[0] - at[0], q[1] - at[1]]).unwrap_or([1., 0.]);
                let [mx, my] = miter(unit(to).unwrap_or(after), after);
                let half = self.look.half(net, arm.line, on);
                let [dx, dy] = after;
                // where it turns there, its outer corner lies square to it
                let turn = to[0] * dy - to[1] * dx;
                let right = if turn > 0. { [dy, -dx] } else { [-mx, -my] };
                let left = if turn < 0. { [-dy, dx] } else { [mx, my] };
                let corners = [right, left].map(|m| [0, 1].map(|k| at[k] + half * m[k]));
                return Some((s, Deck { corners, to: after }, half));
            }
            p = at;
            v = next;
        }
    }

    /// An arm as its street goes on, bends and side streets and all: to its end, to where it leaves the ground, or as far
    /// as a nose may reach.
    fn way(&self, arm: &Arm) -> Option<Way> {
        let net = &self.roads.net;
        let vertices = net.parts[arm.part].vertices.clone();
        let own = &net.edges[arm.edge];
        let mut p = arm.at.map(|v| v * net.unit);
        let mut way = Way::default();
        way.push(p, 0., 0, 0);
        let (mut s, mut v) = (0., arm.next);
        while vertices.contains(&v) && s < NOSE_FAR_M {
            let edge = &net.edges[if arm.back { v } else { v - 1 }];
            let other = edge.bridge || edge.hidden() || edge.width != own.width;
            if other || net.heights[v] != 0. {
                break;
            }
            let at = net.places[v];
            let long = length([at[0] - p[0], at[1] - p[1]]);
            if long > 0.05 {
                s += long;
                way.push(at, s, 0, 0);
            }
            p = at;
            if arm.back && v == 0 {
                break;
            }
            v = if arm.back { v - 1 } else { v + 1 };
        }
        (way.0.len() > 1).then(|| {
            way.offsets(None);
            way
        })
    }

    /// The needle of ground between two arms that part, the second to the left of the first: places on the edge of the
    /// one and of the other in turns from its tip on, each with the middle of its street there; none where they
    /// part at once, or run on beside one another with a strip between them.
    fn nose(&self, arm: &Arm, other: &Arm) -> Option<Vec<(P, P)>> {
        let (a, b) = (self.way(arm)?, self.way(other)?);
        let (w, u) = (arm.half, other.half);
        let gap = |s: f64| b.foot(a.edge(w, s)).1 - u;
        // the place between two where it grows to so much
        let place = |mut from: f64, mut to: f64, wide: f64| {
            for _ in 0..12 {
                let s = f64::midpoint(from, to);
                if gap(s) < wide {
                    from = s;
                } else {
                    to = s;
                }
            }
            to
        };
        let long = a.long().min(NOSE_FAR_M);
        let mut tip: Option<f64> = None;
        let mut s = 0.;
        while s <= long {
            let wide = gap(s);
            if wide <= 0. {
                tip = Some(s);
            }
            if wide >= NOSE_M {
                let tip = tip?;
                let from = place(tip, s, 0.);
                let to = place(tip.max(s - 1.), s, NOSE_M);
                if b.foot(a.edge(w, to)).0 > b.long() {
                    return None;
                }
                let places = (0..=NOSE_ACROSS).flat_map(|n| {
                    let at = from + n as f64 / NOSE_ACROSS as f64 * (to - from);
                    let beside = b.foot(a.edge(w, at)).0.max(0.);
                    [
                        (a.edge(w - NOSE_LAP_M, at), a.edge(0., at)),
                        (b.edge(NOSE_LAP_M - u, beside), b.edge(0., beside)),
                    ]
                });
                return Some(places.collect());
            }
            s += 1.;
        }
        None
    }

    /// The arms of a junction round about it, how far its surface reaches along them and its corners; none where no
    /// surface is laid.
    fn star(&self, point: usize) -> Option<Star> {
        let net = &self.roads.net;
        let mut arms = arms(self.roads, point, self.high)?;
        // the place of the point: that of the line of the highest class
        arms.sort_by_key(|arm| {
            let rank = std::cmp::Reverse(net.lines[arm.line].way.rank);
            (rank, arm.member, arm.back)
        });
        let main = arms[0].line;
        let middle = arms[0].at.map(|v| v * net.unit);
        for arm in &mut arms {
            if self.high {
                arm.from = middle;
            }
            arm.crossed = self.crossed.contains(&arm.out());
            arm.half = self.look.half(net, arm.line, arm.edge);
            self.follow(arm, point);
            if arm.way <= 0.5 || arm.climb.abs() > STEEP * arm.way {
                return None;
            }
            arm.climb /= arm.way;
            if let Some((s, deck, half)) = self.deck(arm, point).filter(|_| !self.high) {
                // up to a deck the arm is as wide as it
                (arm.way, arm.deck) = (s, Some(deck));
                arm.half = arm.half.max(half);
            }
        }
        let turn = |arm: &Arm| math::atan2(arm.to[1], arm.to[0]);
        arms.sort_by(|a, b| turn(a).total_cmp(&turn(b)));
        let n = arms.len();
        // two that go the same way: the carriageways of one street, of which the one farther to the left comes later; or
        // the same way twice, as where a line is mapped twice: no way round
        let alike = |arm: &Arm, other: &Arm| (turn(other) - turn(arm)).abs() < 0.02;
        for i in 0..n {
            let j = (i + 1) % n;
            if !alike(&arms[i], &arms[j]) {
                continue;
            }
            let ([ax, ay], [bx, by]) = (arms[i].place(0., 0.), arms[j].place(0., 0.));
            let [dx, dy] = arms[i].to;
            let aside = dx * (by - ay) - dy * (bx - ax);
            if aside.abs() < BESIDE_M {
                return None;
            }
            if (aside < 0.) == (i < j) {
                arms.swap(i, j);
            }
        }
        let angles: Vec<f64> = (0..n)
            .map(|i| {
                let (arm, other) = (&arms[i], &arms[(i + 1) % n]);
                if alike(arm, other) {
                    0.
                } else {
                    (turn(other) - turn(arm)).rem_euclid(2. * PI)
                }
            })
            .collect();
        let mut ends = vec![0f64; n];
        // how far along either arm a corner goes, and where the edges meet
        let mut corners: Vec<Option<(f64, f64, P)>> = vec![None; n];
        for i in 0..n {
            let (angle, j) = (angles[i], (i + 1) % n);
            let (arm, other) = (&arms[i], &arms[j]);
            let (w, u) = (arm.half, other.half);
            if arm.deck.is_some() || other.deck.is_some() {
                if let Some((s, t, bend)) = beside(arm, other, middle) {
                    if arm.deck.is_none() {
                        ends[i] = ends[i].max(s);
                    }
                    if other.deck.is_none() {
                        ends[j] = ends[j].max(t);
                    }
                    corners[i] = Some((s, t, bend));
                }
                continue;
            }
            if !(NARROW..=STRAIGHT).contains(&angle) {
                continue;
            }
            let (p, q) = (arm.place(0., w), other.place(0., -u));
            let (gap, a, b) = ([q[0] - p[0], q[1] - p[1]], arm.to, other.to);
            let sine = a[0] * b[1] - a[1] * b[0];
            let s = (gap[0] * b[1] - gap[1] * b[0]) / sine;
            let t = (gap[0] * a[1] - gap[1] * a[0]) / sine;
            let free = (arm.way - s).min(other.way - t).min(FARTHEST_M - s.max(t));
            let wanted = CORNER_M[2].min(CORNER_M[0].max(CORNER_M[1] * w.min(u) + 1.5));
            let reach = (wanted / math::tan(angle / 2.)).min(free);
            if reach < 0.2 {
                continue;
            }
            ends[i] = ends[i].max(s + reach);
            ends[j] = ends[j].max(t + reach);
            let bend = [0, 1].map(|k| p[k] + s * a[k] - middle[k]);
            corners[i] = Some((s + reach, t + reach, bend));
        }
        // the one of two that go on into one another whose edge lies farther in comes to it as a road does that gets narrower
        for i in (0..n).filter(|&i| angles[i] > STRAIGHT) {
            let j = (i + 1) % n;
            if let Some(step) = step_at(&arms[i], &arms[j]) {
                let inner = if step > 0. { i } else { j };
                ends[inner] = ends[inner].max(taper(step.abs()));
            }
        }
        // an arm reaches at least past what crosses it, and all the way to a junction that is as near
        for i in 0..n {
            let others = (0..n).filter(|j| *j != i).map(|j| {
                let across = math::sin(turn(&arms[j]) - turn(&arms[i])).abs();
                arms[j].half * across
            });
            let across = others.fold(0., f64::max);
            let end = ends[i].max(across).min(FARTHEST_M);
            let arm = &arms[i];
            // or to a deck, whose corners its end then has
            ends[i] = if arm.deck.is_some() || (arm.joins && arm.way < 2. * end + LEFT_M) {
                arm.way
            } else {
                end.min(arm.way)
            };
        }
        Some(Star {
            main,
            middle,
            arms,
            angles,
            ends,
            corners,
        })
    }

    /// The surface of a junction.
    fn surface(&self, point: usize, ground: &Ground) -> Option<Vec<Area>> {
        let net = &self.roads.net;
        let star = self.star(point)?;
        let Star {
            main,
            middle,
            arms,
            angles,
            ends,
            corners,
        } = &star;
        let (main, middle, n) = (*main, *middle, arms.len());
        let order = arms.iter().map(|arm| net.edges[arm.edge].order).max()?;
        let heights: Vec<f64> = (0..n)
            .map(|i| ground.surface_at(star.place(i, ends[i], 0.)) + arms[i].climb * ends[i])
            .collect();
        let height =
            |(p, i, h): (P, usize, f64)| (p, heights[i] + h * (heights[(i + 1) % n] - heights[i]));
        let mut round: Vec<(P, f64)> = star.round().into_iter().map(height).collect();
        // an arm that ends where its corner begins has two points in one place
        round.dedup_by(|b, a| length([b.0[0] - a.0[0], b.0[1] - a.0[1]]) < 1e-3);
        round.push(round[0]);
        let height = ground.surface_at(middle);
        // two triangles of the fan make one area, but where it turns back at a fork: an outline that goes
        // round a place both ways is empty there
        let turn = |k: usize| {
            let [a, b] = [round[k].0, round[k + 1].0];
            (a[0] - middle[0]) * (b[1] - middle[1]) - (b[0] - middle[0]) * (a[1] - middle[1])
        };
        let mut parts = vec![];
        let mut k = 0;
        while k + 1 < round.len() {
            let two = k + 2 < round.len() && turn(k) > 0. && turn(k + 1) > 0.;
            let to = if two { k + 2 } else { k + 1 };
            parts.push(k..=to);
            k = to;
        }
        let fan = parts.into_iter().map(|part| {
            let points = std::iter::once((middle, height)).chain(round[part].iter().copied());
            points.collect::<Vec<(P, f64)>>()
        });
        let noses = (0..n)
            .filter(|&i| angles[i] < NOSE_TURN && corners[i].is_none())
            .filter_map(|i| self.nose(&arms[i], &arms[(i + 1) % n]))
            // where one street lies so much higher that a wall stands between them there is none
            .filter(|places| {
                let height = |k: usize| ground.surface_at(places[k].1);
                (0..=NOSE_ACROSS)
                    .all(|n| (height(2 * n) - height(2 * n + 1)).abs() <= rules::LEVEL_FACE_M)
            })
            .flat_map(|places| {
                let at = |k: usize| (places[k].0, ground.surface_at(places[k].1));
                (0..NOSE_ACROSS)
                    .flat_map(|n| pieces([2 * n + 2, 2 * n + 3, 2 * n + 1, 2 * n].map(at)))
                    .collect::<Vec<_>>()
            });
        let areas = fan.chain(noses.collect::<Vec<_>>()).map(|points| {
            let (mut ring, mut heights): (Vec<P>, Vec<f64>) = points.into_iter().unzip();
            let turns: f64 = (0..ring.len())
                .map(|k| {
                    let (a, b) = (ring[k], ring[(k + 1) % ring.len()]);
                    a[0] * b[1] - b[0] * a[1]
                })
                .sum();
            // a nose between two arms turns as its edges do
            if turns < 0. {
                ring[1..].reverse();
                heights[1..].reverse();
            }
            Area {
                object: crate::mesh::Object::Generated("junction", point),
                layer: "segments",
                order: rules::order::ribbon(order, RANK) - 1,
                paint: ground.dress().crossing(
                    &net.lines[main].way,
                    Paint {
                        colour: net.lines[main].way.colour,
                        unlit: true,
                        ..Paint::default()
                    },
                ),
                chart: None,
                rings: vec![ring],
                heights: if ground.flat() { vec![] } else { heights },
            }
        });
        Some(areas.collect())
    }
}

/// The corner between two arms of which one or both run into a deck, whose own edge it leaves from: how far along
/// either it ends, and the place where the two edges meet, from the `middle`; none where they do not meet between
/// them.
fn beside(arm: &Arm, other: &Arm, middle: P) -> Option<(f64, f64, P)> {
    let to = |arm: &Arm| arm.deck.map_or(arm.to, |deck| deck.to);
    let (a, b) = (to(arm), to(other));
    let sine = a[0] * b[1] - a[1] * b[0];
    let angle = math::atan2(sine, a[0] * b[0] + a[1] * b[1]);
    if !(NARROW..=STRAIGHT).contains(&angle) {
        return None;
    }
    let edge = |arm: &Arm, side: usize| {
        let own = arm.place(0., if side == 1 { arm.half } else { -arm.half });
        arm.deck.map_or(own, |deck| deck.corners[side])
    };
    // from the corner of a deck back to where the two edges meet, or from the point of an arm on
    let (p, q) = (edge(arm, 1), edge(other, 0));
    let gap = [q[0] - p[0], q[1] - p[1]];
    let s = (gap[0] * b[1] - gap[1] * b[0]) / sine;
    let t = (gap[0] * a[1] - gap[1] * a[0]) / sine;
    let wanted = CORNER_M[2].min(CORNER_M[0].max(CORNER_M[1] * arm.half.min(other.half) + 1.5));
    let reach = wanted / math::tan(angle / 2.);
    let [on, onto] = [(arm, s), (other, t)].map(|(own, at)| {
        if own.deck.is_some() {
            -at
        } else {
            reach.min(own.way - at).min(FARTHEST_M - at)
        }
    });
    let bend = [0, 1].map(|k| p[k] + s * a[k] - middle[k]);
    (on >= 0.2 && onto >= 0.2).then_some((s + on, t + onto, bend))
}

/// The outlines of what they pave, in metres.
pub fn rings(roads: &Roads) -> Vec<Vec<P>> {
    let areas = areas(roads, &Ground::level()).into_iter();
    areas.flat_map(|area| area.rings).collect()
}

/// The points that are junctions of streets on the ground, and those on decks.
fn streets(roads: &Roads) -> (Vec<usize>, Vec<usize>) {
    let points = || 0..roads.table.points.len();
    let of = |high: bool| {
        points()
            .filter(|&point| arms(roads, point, high).is_some())
            .collect()
    };
    (of(false), of(true))
}

impl<'a> Junctions<'a> {
    fn new(roads: &'a Roads) -> Junctions<'a> {
        let points = &roads.table.points;
        let mut on = vec![vec![]; roads.net.units.len()];
        let (streets, decks) = streets(roads);
        for &point in streets.iter().chain(&decks) {
            for m in points.of(point) {
                on[points.members[m].vertex].push(m);
            }
        }
        let crossed = crossed(roads, &streets, &on);
        Junctions {
            roads,
            look: Look::Stated,
            high: false,
            on,
            crossed,
        }
    }
}

/// Where two divided roads cross, or one ends at the other, their four carriageways enclose a piece of ground that is no
/// island but the middle of the crossing, and paved in photographs. The ways out of junctions that have one on their left:
/// four short ones round it, at each corner a turn, and at each one of the two streets that goes on beyond it, which tells
/// it from a roundabout.
fn crossed(roads: &Roads, streets: &[usize], on: &[Vec<usize>]) -> HashSet<usize> {
    let (net, points) = (&roads.net, &roads.table.points);
    // of a short way out the way back from the next junction on its line
    let mut next: HashMap<usize, usize> = HashMap::new();
    let member = |m: usize| &points.members[m];
    let own = |m: usize| street(net, member(m).line);
    let mut parts: HashMap<usize, Vec<usize>> = HashMap::new();
    for &m in on.iter().flatten().filter(|m| own(**m)) {
        parts.entry(member(m).part).or_default().push(m);
    }
    let place = |m: usize| {
        let (v, t) = (member(m).vertex, f64::from(member(m).along));
        let a = net.places[v];
        if t == 0. {
            a
        } else {
            midway(a, net.places[v + 1], t)
        }
    };
    for members in parts.values_mut() {
        members.sort_by(|a, b| {
            let (a, b) = (member(*a), member(*b));
            (a.vertex.cmp(&b.vertex)).then(a.along.total_cmp(&b.along))
        });
        members.dedup();
        // how far along the line each lies
        let mut along = vec![0f64];
        for pair in members.windows(2) {
            let (a, b) = (member(pair[0]).vertex, member(pair[1]).vertex);
            let mut way = 0.;
            let mut from = place(pair[0]);
            for v in a + 1..=b {
                way += length([net.places[v][0] - from[0], net.places[v][1] - from[1]]);
                from = net.places[v];
            }
            let to = place(pair[1]);
            way += length([to[0] - from[0], to[1] - from[1]]);
            along.push(along[along.len() - 1] + way);
        }
        for i in 0..members.len() {
            let far = |j: &usize| (along[*j] - along[i]).abs() > 0.05;
            let there = (i + 1..members.len()).find(far).map(|j| (j, 0));
            let back = (0..i).rev().find(far).map(|j| (j, 1));
            for (j, side) in there.into_iter().chain(back) {
                if (along[j] - along[i]).abs() <= CROSSED_M {
                    next.insert(2 * members[i] + side, 2 * members[j] + 1 - side);
                }
            }
        }
    }
    let streets: HashSet<usize> = streets.iter().copied().collect();
    let way = |out: usize| {
        let (m, back) = (member(out / 2), out % 2 == 1);
        let inside = m.along != 0.;
        let to = match (back, inside) {
            (false, _) => m.vertex + 1,
            (true, true) => m.vertex,
            (true, false) => m.vertex - 1,
        };
        let (a, b) = (place(out / 2), net.places[to]);
        let way = [b[0] - a[0], b[1] - a[1]];
        let long = length(way);
        way.map(|v| v / if long == 0. { 1. } else { long })
    };
    // the ways of streets out of a point: every member along its line or against it, or both
    let ways = |point: usize| {
        let of = |m: usize| {
            let does = &member(m).does;
            let there = (*does != crate::meets::Does::End).then_some(2 * m);
            let back = (*does != crate::meets::Does::Start).then_some(2 * m + 1);
            there.into_iter().chain(back)
        };
        points.of(point).filter(|m| own(*m)).flat_map(of)
    };
    let cross = |a: P, b: P| a[0] * b[1] - a[1] * b[0];
    let dot = |a: P, b: P| a[0] * b[0] + a[1] * b[1];
    let (cornered, straight) = (math::sin(50. * PI / 180.), math::cos(25. * PI / 180.));
    // from a way that came in the one that leaves to the left of it: the short one that turns by a corner
    let turn = |back: usize| {
        let point = Some(points.point_of(back / 2)).filter(|k| streets.contains(k))?;
        let from = way(back);
        let mut best: Option<usize> = None;
        for out in ways(point) {
            if out == back || !next.contains_key(&out) || cross(from, way(out)) >= -cornered {
                continue;
            }
            if best.is_none_or(|best| dot(from, way(out)) > dot(from, way(best))) {
                best = Some(out);
            }
        }
        let best = best?;
        // whether either goes straight on at the other side of the point
        let goes = |out: usize| {
            [from, way(best)]
                .iter()
                .any(|one| dot(*one, way(out)) < -straight)
        };
        ways(point).any(goes).then_some(best)
    };
    let round = |first: usize| {
        let mut at = first;
        for step in 1..=4 {
            let Some(on) = turn(next[&at]) else {
                return false;
            };
            if on == first {
                return step == 4;
            }
            at = on;
        }
        false
    };
    next.keys().copied().filter(|&out| round(out)).collect()
}

/// The ways out of the junctions of a map that lie under a surface, by their numbers: twice the member of a point, and one more
/// against its line. What lies there is not cut.
pub(crate) fn paved(roads: &Roads) -> HashSet<usize> {
    let (streets, _) = streets(roads);
    let junctions = Junctions::new(roads);
    let stars = streets.iter().filter_map(|&point| junctions.star(point));
    stars
        .flat_map(|star| {
            star.arms
                .into_iter()
                .map(|arm| arm.out())
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Where between two junctions so little of a road is left that no lane lines are painted there (`runsOf` of the viewer's
/// `lanes.js`), by the part of the line: from where to where along it in metres.
pub(crate) fn unlined(roads: &Roads) -> HashMap<usize, Vec<[f64; 2]>> {
    const LEAST_M: f64 = 20.;
    let net = &roads.net;
    let (streets, _) = streets(roads);
    let junctions = Junctions::new(roads);
    // how far the surfaces reach along their arms
    let mut open: HashMap<usize, Vec<[f64; 2]>> = HashMap::new();
    for star in streets.iter().filter_map(|&point| junctions.star(point)) {
        for (arm, end) in star.arms.iter().zip(&star.ends) {
            let member = &roads.table.points.members[arm.member];
            let v = member.vertex;
            let mut at = net.length(net.parts[arm.part].vertices.start, v);
            if member.along != 0. {
                at += f64::from(member.along) * net.length(v, v + 1);
            }
            let reach = if arm.back {
                [at - end, at]
            } else {
                [at, at + end]
            };
            open.entry(arm.part).or_default().push(reach);
        }
    }
    for own in open.values_mut() {
        own.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let mut short = vec![];
        let mut to = own[0][1];
        for [a, b] in own.iter().copied() {
            if a > to && a - to < LEAST_M {
                short.push([to, a]);
            }
            to = to.max(b);
        }
        *own = short;
    }
    open.retain(|_, own| !own.is_empty());
    open
}

/// The surfaces of the junctions of a map as the plain look has them.
pub fn areas(roads: &Roads, ground: &Ground) -> Vec<Area> {
    let (streets, _) = streets(roads);
    let junctions = Junctions::new(roads);
    let areas = streets
        .iter()
        .filter_map(|&point| junctions.surface(point, ground));
    areas.flatten().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_needle_that_bends_in_is_two_triangles() {
        let [a, b, c] = [[0., 0.], [4., 0.], [4., 4.]].map(|p| (p, ()));
        assert_eq!(pieces([a, b, c, ([0., 4.], ())]).len(), 1);
        // its last corner lies on the other side of the line from the first to the third
        let bent = pieces([a, b, c, ([3., 1.], ())]);
        assert_eq!(bent, [vec![a, b, c], vec![a, c, ([3., 1.], ())]]);
    }
}
