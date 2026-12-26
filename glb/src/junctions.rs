//! The junctions of streets on the ground as one surface each, over the ends of the roads: as wide as every arm,
//! with rounded corners between them. Arms whose next junction is as near are laid out as far as it, so that the
//! junctions of divided roads become one surface. What lies between the arms stays as it is.
use crate::{
    drape::Ground,
    ground::Area,
    joints::Look,
    lines::length,
    mesh::Paint,
    net::{Net, P, State},
    roads::Roads,
    rules,
};
use std::f64::consts::PI;

/// From its middle a surface reaches so far along an arm.
const FARTHEST_M: f64 = 32.;
/// Two arms that part by more than this have no corner between them, and two by less are a fork, whose lines
/// go on.
const STRAIGHT: f64 = 165. * PI / 180.;
const NARROW: f64 = 30. * PI / 180.;
/// The points of a corner, and its radius: at least, for every metre of half the narrower arm's width, at most.
const ARC: usize = 3;
const CORNER_M: [f64; 3] = [3., 0.6, 7.];
/// Less road than this between two junctions is none.
const LEFT_M: f64 = 3.;
/// An arm that climbs more is no part of a surface.
const STEEP: f64 = 0.15;
/// The places in the drawing order: over the roads, under the rails.
const RANK: u32 = 17;

/// A way out of a junction.
struct Arm {
    member: usize,
    line: usize,
    part: usize,
    back: bool,
    /// The vertex it goes to, its first edge and where it begins, in units.
    next: usize,
    edge: usize,
    at: P,
    /// How high its first edge climbs.
    climb: f64,
    /// Half its width in the look.
    half: f64,
    /// How far it goes straight on, and whether another junction ends that.
    way: f64,
    joins: bool,
    to: P,
}

struct Junctions<'a> {
    roads: &'a Roads,
    look: Look,
    /// The members that lie at every vertex or on the edge behind it, of the points that are junctions.
    on: Vec<Vec<usize>>,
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

/// The arms of streets at a point; none where it is no junction of three on the ground.
fn arms(roads: &Roads, point: usize) -> Option<Vec<Arm>> {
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
        if net.heights[v] != 0. || (inside && net.heights[v + 1] != 0.) {
            return None;
        }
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
            if state.hidden() || state.bridge || net.heights[next] < 0. {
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
                climb: net.heights[next],
                half: 0.,
                way: 0.,
                joins: false,
                to: [0.; 2],
            });
        }
    }
    Some(out)
}

impl Junctions<'_> {
    /// How far an arm goes straight on, how far it is to the next junction if that comes before, and the way.
    fn follow(&self, arm: &mut Arm, point: usize) {
        let net = &self.roads.net;
        let points = &self.roads.table.points;
        let vertices = net.parts[arm.part].vertices.clone();
        let own = net.edges[arm.edge];
        let bend = (12. * PI / 180.).cos();
        let mut p = arm.at;
        let mut v = arm.next;
        loop {
            let [ex, ey] = [0, 1].map(|k| (net.units[v][k] - p[k]) * net.unit);
            let long = length([ex, ey]);
            let edge = if arm.back { v } else { v - 1 };
            let state: &State = &net.edges[edge];
            let other = state.width != own.width || state.bridge || state.tunnel;
            if edge != arm.edge && other {
                break;
            }
            if long > 0.05 {
                let to = [ex / long, ey / long];
                if arm.way == 0. {
                    arm.to = to;
                } else if to[0] * arm.to[0] + to[1] * arm.to[1] < bend {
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
                    if s > 0.05 {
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
            if arm.climb > 0. || arm.way > FARTHEST_M {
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

    /// The surface of a junction.
    fn surface(&self, point: usize, ground: &Ground) -> Option<Vec<Area>> {
        let net = &self.roads.net;
        let mut arms = arms(self.roads, point)?;
        // the place of the point: that of the line of the highest class
        arms.sort_by_key(|arm| {
            let rank = std::cmp::Reverse(net.lines[arm.line].way.rank);
            (rank, arm.member, arm.back)
        });
        let main = arms[0].line;
        let middle = arms[0].at.map(|v| v * net.unit);
        for arm in &mut arms {
            arm.half = self.look.half(net, arm.line, arm.edge);
            self.follow(arm, point);
            if arm.way <= 0.5 || arm.climb > STEEP * arm.way {
                return None;
            }
        }
        let order = arms.iter().map(|arm| net.edges[arm.edge].order).max()?;
        let turn = |arm: &Arm| arm.to[1].atan2(arm.to[0]);
        arms.sort_by(|a, b| turn(a).total_cmp(&turn(b)));
        let n = arms.len();
        // the same way twice, as where a line is mapped twice: no way round
        if (0..n).any(|i| (turn(&arms[(i + 1) % n]) - turn(&arms[i])).abs() < 0.02) {
            return None;
        }
        let angles: Vec<f64> = (0..n)
            .map(|i| (turn(&arms[(i + 1) % n]) - turn(&arms[i])).rem_euclid(2. * PI))
            .collect();
        let mut ends = vec![0f64; n];
        // how far along either arm a corner goes, and where the edges meet
        let mut corners: Vec<Option<(f64, f64, P)>> = vec![None; n];
        for i in 0..n {
            let (angle, j) = (angles[i], (i + 1) % n);
            if !(NARROW..=STRAIGHT).contains(&angle) {
                continue;
            }
            let (arm, other) = (&arms[i], &arms[j]);
            let (w, u) = (arm.half, other.half);
            let sin = angle.sin();
            let s = (u + w * angle.cos()) / sin;
            let t = (w + u * angle.cos()) / sin;
            let free = (arm.way - s).min(other.way - t).min(FARTHEST_M - s.max(t));
            let wanted = CORNER_M[2].min(CORNER_M[0].max(CORNER_M[1] * w.min(u) + 1.5));
            let reach = (wanted / (angle / 2.).tan()).min(free);
            if reach < 0.2 {
                continue;
            }
            ends[i] = ends[i].max(s + reach);
            ends[j] = ends[j].max(t + reach);
            let [dx, dy] = arm.to;
            corners[i] = Some((s + reach, t + reach, [dx * s - dy * w, dy * s + dx * w]));
        }
        // an arm reaches at least past what crosses it, and all the way to a junction that is as near
        for i in 0..n {
            let others = (0..n).filter(|j| *j != i).map(|j| {
                let across = (turn(&arms[j]) - turn(&arms[i])).sin().abs();
                arms[j].half * across
            });
            let across = others.fold(0., f64::max);
            let end = ends[i].max(across).min(FARTHEST_M);
            let arm = &arms[i];
            ends[i] = if arm.joins && arm.way < 2. * end + LEFT_M {
                arm.way
            } else {
                end.min(arm.way)
            };
        }
        let place = |i: usize, s: f64, w: f64| {
            let [dx, dy] = arms[i].to;
            [middle[0] + dx * s - dy * w, middle[1] + dy * s + dx * w]
        };
        let heights: Vec<f64> = (0..n)
            .map(|i| {
                ground.surface_at(place(i, ends[i], 0.)) + arms[i].climb / arms[i].way * ends[i]
            })
            .collect();
        let mut round: Vec<(P, f64)> = vec![];
        for i in 0..n {
            let (w, j) = (arms[i].half, (i + 1) % n);
            round.push((place(i, ends[i], -w), heights[i]));
            round.push((place(i, ends[i], w), heights[i]));
            if angles[i] > STRAIGHT {
                continue;
            }
            let corner = corners[i];
            let from = place(i, corner.map_or(ends[i], |c| c.0), w);
            let to = place(j, corner.map_or(ends[j], |c| c.1), -arms[j].half);
            for a in 0..=ARC {
                let h = a as f64 / ARC as f64;
                // the curve that leaves either edge along it: near enough to a circle
                let at = [0, 1].map(|k| match corner {
                    Some((.., bend)) => {
                        let bend = middle[k] + bend[k];
                        (1. - h) * (1. - h) * from[k] + 2. * h * (1. - h) * bend + h * h * to[k]
                    }
                    None => (1. - h) * from[k] + h * to[k],
                });
                round.push((at, heights[i] + h * (heights[j] - heights[i])));
            }
        }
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
        let areas = parts.into_iter().map(|part| {
            let points = &round[part];
            let ring: Vec<P> = std::iter::once(middle)
                .chain(points.iter().map(|p| p.0))
                .collect();
            let heights = std::iter::once(height).chain(points.iter().map(|p| p.1));
            Area {
                layer: "segments",
                order: rules::order::ribbon(order, RANK) - 1,
                paint: Paint {
                    colour: net.lines[main].way.colour,
                    unlit: true,
                },
                rings: vec![ring],
                heights: if ground.flat() {
                    vec![]
                } else {
                    heights.collect()
                },
            }
        });
        Some(areas.collect())
    }
}

/// The surfaces of the junctions of a map as the plain look has them.
pub fn areas(roads: &Roads, ground: &Ground) -> Vec<Area> {
    let points = &roads.table.points;
    let streets: Vec<usize> = (0..points.len())
        .filter(|&point| arms(roads, point).is_some())
        .collect();
    let mut on = vec![vec![]; roads.net.units.len()];
    for &point in &streets {
        for m in points.of(point) {
            on[points.members[m].vertex].push(m);
        }
    }
    let junctions = Junctions {
        roads,
        look: Look::Stated,
        on,
    };
    let areas = streets
        .iter()
        .filter_map(|&point| junctions.surface(point, ground));
    areas.flatten().collect()
}
