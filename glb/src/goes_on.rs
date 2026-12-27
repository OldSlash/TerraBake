//! Who goes on at every meeting point: of the ways out of it two go on into one another, and every
//! other one ends there at these. It is chosen once, from the lines as the file has them.
use crate::{
    meets::{Does, Points},
    net::{Mode, Net, P, between, half_width, hypot, midway},
};
use std::cmp::Ordering;

/// Two ends that make a way of less than 45 degrees of turn: the cosine of 135 degrees.
const STRAIGHT: f64 = -0.707_106_781_186_547_5;
/// Two ends less than 35 degrees apart lie side by side and are left as they are: the cosine.
pub(crate) const HAIRPIN: f64 = 0.819_152_044_288_991_8;
/// Metres in one that a stair climbs and a ramp does not.
pub(crate) const STEEP: f64 = 0.2;
/// A gap at the edges that one sees, in metres.
pub(crate) const NOTCH_M: f64 = 0.1;

/// A way out of a point: twice the number of the member it belongs to, and one more when it goes
/// against the direction of its line.
pub type Out = usize;
/// In the place of a way where there is none.
pub const NONE: Out = usize::MAX;

/// Of a member's ways out of its point: the one along its line ends there at the others that go on.
pub(crate) const ENDS: u8 = 1;
/// The same of the one against its line.
pub(crate) const ENDS_BACK: u8 = 2;
/// A road off the ground that has no end there is cut by them.
pub(crate) const BROKEN: u8 = 4;

/// What is chosen at every point.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Goes {
    /// Of every point the one or two that go on, or `NONE`.
    pub main: Vec<[Out; 2]>,
    /// Of every member the bits of what its ways do.
    pub roles: Vec<u8>,
    /// Of every way whether it is an end on the ground that lies closed under what it meets as it
    /// is, so that it stays square.
    pub square: Vec<bool>,
    /// The points where a way is off the ground.
    pub high: Vec<usize>,
}

/// A way out of the point at hand.
#[derive(Clone, Copy, Debug)]
struct Way {
    member: usize,
    back: bool,
    ends: bool,
    /// Its line has no vertex at the point.
    inside: bool,
    from: P,
    /// Its direction, and how far it goes on in it.
    to: P,
    long: f64,
    half: f64,
    order: i32,
    rank: u32,
    light: bool,
    mode: Mode,
    /// Metres in one that a raised walk climbs or falls from here.
    climbs: f64,
}
impl Way {
    fn number(&self) -> Out {
        2 * self.member + usize::from(self.back)
    }
    fn dot(&self, by: &Way) -> f64 {
        self.to[0] * by.to[0] + self.to[1] * by.to[1]
    }
}

/// The first place of a line in turn from `v`, in the direction `back` tells, that is another one than
/// `from`: the direction to it and how far it lies; none where the part has no other.
pub(crate) fn heading(
    from: P,
    vertices: impl Iterator<Item = usize>,
    place: impl Fn(usize) -> P,
) -> (P, f64) {
    for v in vertices {
        let at = place(v);
        let way = [at[0] - from[0], at[1] - from[1]];
        let long = hypot(way[0], way[1]);
        if long > 0. {
            return ([way[0] / long, way[1] / long], long);
        }
    }
    ([1., 0.], 0.)
}

/// The vertices of a part that lie before a place of its line, or behind it, the nearest first.
pub(crate) fn onward(
    net: &Net,
    part: usize,
    v: usize,
    inside: bool,
    back: bool,
) -> impl Iterator<Item = usize> + use<> {
    let part = &net.parts[part];
    let (first, last) = (part.first(), part.last());
    // to the vertex itself where the place lies behind it on its edge
    let ahead = (!back).then_some(v + 1..=last);
    let behind = back.then_some(if inside {
        first..=v
    } else {
        first..=v.wrapping_sub(1)
    });
    let behind = behind.filter(|_| inside || v > first);
    ahead
        .into_iter()
        .flatten()
        .chain(behind.into_iter().flat_map(|range| range.rev()))
}

/// The ways out of a point that are drawn, rails left out: these run beside and into one another as
/// their lines do.
fn ways(net: &Net, points: &Points, point: usize, out: &mut Vec<Way>) {
    out.clear();
    for m in points.of(point) {
        let member = &points.members[m];
        let line = &net.lines[member.line];
        if line.rail() {
            continue;
        }
        let (v, t) = (member.vertex, f64::from(member.along));
        let inside = t != 0.;
        for back in [false, true] {
            if member.does == if back { Does::Start } else { Does::End } {
                continue;
            }
            let edge = if back && !inside { v - 1 } else { v };
            let state = &net.edges[edge];
            if state.hidden() {
                continue;
            }
            let from = if inside {
                midway(net.places[v], net.places[v + 1], t)
            } else {
                net.places[v]
            };
            let ahead = onward(net, member.part, v, inside, back);
            let (to, long) = heading(from, ahead, |v| net.places[v]);
            let mode = net.mode(edge);
            let mut climbs = 0.;
            if mode == Mode::Raised && line.way.light && long != 0. {
                let here = if inside {
                    between(net.heights[v], net.heights[v + 1], t)
                } else {
                    net.heights[v]
                };
                let next = match (back, inside) {
                    (false, _) => v + 1,
                    (true, true) => v,
                    (true, false) => v - 1,
                };
                climbs = (net.heights[next] - here).abs() / long;
            }
            out.push(Way {
                member: m,
                back,
                ends: member.does != Does::Through,
                inside,
                from,
                to,
                long,
                half: half_width(line.way.width, state, line.oneway),
                order: state.order,
                rank: line.way.rank,
                light: line.way.light,
                mode,
                climbs,
            });
        }
    }
}

/// Two directions by their angle, from west over south and east to north and to west again.
pub(crate) fn by_turn(a: P, b: P) -> Ordering {
    let part = |[x, y]: P| match y {
        y if y < 0. => 0,
        y if y == 0. && x < 0. => 2,
        _ => 1,
    };
    let across = a[0] * b[1] - a[1] * b[0];
    part(a).cmp(&part(b)).then(0f64.total_cmp(&(across + 0.)))
}

/// Which of the ways go on: one or two of their numbers in the list.
fn main(ways: &[Way]) -> ([usize; 2], usize) {
    let n = ways.len();
    if n == 2 && ways[0].member == ways[1].member {
        return ([0, 1], 2);
    }
    // of two choices alike the first is taken: by the direction, since a tile set has its lines in
    // another order
    let mut turns: Vec<usize> = (0..n).collect();
    if n > 2 {
        turns.sort_by(|&a, &b| {
            let (a, b) = (&ways[a], &ways[b]);
            by_turn(a.to, b.to)
                .then(b.half.total_cmp(&a.half))
                .then(b.rank.cmp(&a.rank))
                .then(b.back.cmp(&a.back))
        });
        // a road is not cut for walks that go on past its end
        let mut roads = turns.iter().filter(|&&i| !ways[i].light);
        if let (Some(&road), None) = (roads.next(), roads.next())
            && ways[road].ends
        {
            return ([road, NONE], 1);
        }
    }
    let widest = ways.iter().fold(1e-6, |most, way| way.half.max(most));
    let lies = ways.iter().all(|way| way.mode == Mode::Ground);
    let mut best = f64::NEG_INFINITY;
    let mut found = None;
    for (i, &a) in turns.iter().enumerate() {
        for &b in &turns[i + 1..] {
            let (p, q) = (&ways[a], &ways[b]);
            let on = p.member == q.member;
            if !on && (!p.ends || !q.ends) {
                continue;
            }
            let straight = -p.dot(q);
            if !on && straight < -HAIRPIN {
                continue;
            }
            // the higher class, then the line without an end, then the straighter way and the wider
            // one; a raised line that has no vertex here cannot be cut, and what is steep goes on
            // into what is level: stairs begin at the edge of a landing, they do not go on over it
            // into one another; nor are two narrow ones chosen before the widest, which would be cut
            // to a point along them; two that turn sharply go on into one another only where all else is
            // of a lower class, as a street goes round a corner at which a lane leaves it
            let least = p.rank.min(q.rank);
            let lower = |(i, way): (usize, &Way)| i == a || i == b || way.rank < least;
            let corner =
                !on && straight < -STRAIGHT && !(lies && ways.iter().enumerate().all(lower));
            let steep = |way: &Way| f64::from(u8::from(way.climbs > STEEP));
            let steep = if n > 2 && !on {
                steep(p) + steep(q)
            } else {
                0.
            };
            let raised = on && p.inside && p.mode != Mode::Ground;
            let score = 4. * p.half.max(q.half) / widest
                + 10. * f64::from(p.rank.min(q.rank))
                + 4. * straight
                + 2. * p.half.min(q.half) / p.half.max(q.half).max(1e-6)
                + if on { 6. } else { 0. }
                - if corner { 1000. } else { 0. }
                + if raised { 5000. } else { 0. }
                - 2000. * steep;
            if score > best {
                best = score;
                found = Some([a, b]);
            }
        }
    }
    if let Some(found) = found {
        return (found, 2);
    }
    let highest = turns[1..].iter().fold(
        turns[0],
        |a, &b| {
            if ways[b].rank > ways[a].rank { b } else { a }
        },
    );
    ([highest, NONE], 1)
}

/// Whether the square end of a way leaves a notch beside those that go on there, or lies over it as
/// a wedge.
fn gapes(way: &Way, mains: &[&Way]) -> bool {
    let over = |by: &&Way| {
        (way.order > by.order || (way.order == by.order && way.rank >= by.rank))
            && way.dot(by).abs() > 0.5
    };
    if mains.iter().all(over) {
        return true;
    }
    // its two corners, with some room for looks that draw what goes on narrower
    [-way.half, way.half]
        .iter()
        .any(|side| !mains.iter().any(|by| corner_lies(way, *side, by)))
}

fn corner_lies(way: &Way, side: f64, by: &Way) -> bool {
    let px = way.from[0] - side * way.to[1] - by.from[0];
    let py = way.from[1] + side * way.to[0] - by.from[1];
    let at = px * by.to[0] + py * by.to[1];
    at >= -NOTCH_M && at <= by.long && (px * by.to[1] - py * by.to[0]).abs() <= 0.8 * by.half
}

/// Chooses who goes on at every point.
pub fn goes_on(net: &Net, points: &Points) -> Goes {
    let mut out = Goes {
        main: vec![[NONE; 2]; points.len()],
        roles: vec![0; points.members.len()],
        square: vec![false; 2 * points.members.len()],
        high: vec![],
    };
    let mut ways_out = vec![];
    for point in 0..points.len() {
        ways(net, points, point, &mut ways_out);
        let ways = &ways_out[..];
        let lies = ways.iter().all(|way| way.mode == Mode::Ground);
        if !lies {
            out.high.push(point);
        }
        if ways.len() < 2 {
            continue;
        }
        let (chosen, count) = main(ways);
        let chosen = &chosen[..count];
        for (k, &i) in chosen.iter().enumerate() {
            out.main[point][k] = ways[i].number();
        }
        let mains: Vec<&Way> = chosen.iter().map(|&i| &ways[i]).collect();
        for (i, way) in ways.iter().enumerate() {
            if chosen.contains(&i) {
                continue;
            }
            let role = &mut out.roles[way.member];
            *role |= if way.back { ENDS_BACK } else { ENDS };
            if !way.ends && !way.inside && way.mode != Mode::Ground {
                *role |= BROKEN;
            }
            if lies && !gapes(way, &mains) {
                out.square[way.number()] = true;
            }
        }
    }
    out
}
