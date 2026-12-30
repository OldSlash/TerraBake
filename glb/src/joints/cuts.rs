//! How the ends at a point are cut: two that go on into one another along the line that halves the angle
//! between them, every other one where its edges leave these.
use super::{
    APART_M, Arm, BEHIND, Climb, Corners, Cover, Cut, DROP_M, FAR_DECK_M, FAR_GROUND_M, GUARD_M,
    Joints, LEAST_M, Look, Looked, Mouth, NO_DECK, Only, PARTS, SLANT, SLANTS, STEP_M, Turn,
    UNDER_M, across, beyond, comes_down, corners, covered, cross, dot, ease, even, goes_round,
    rounded, sunk, thick, unequal,
    way::{Quad, Sides, Way, bend_in, miter, vertex},
};
use crate::{
    goes_on::{ENDS, ENDS_BACK, NONE, Out, STEEP},
    meets::{Does, LEVEL_M},
    net::{Mode, P, between, hypot, midway},
};
use std::rc::Rc;

/// Where an edge of an end leaves the ways that go on.
#[derive(Clone, Copy, Debug)]
struct Exit {
    s: f64,
    /// The piece it leaves by an edge, by its left or its right side.
    quad: Option<Quad>,
    side: usize,
    /// How far along the way it leaves, and how high that is there and where its middle lies.
    u: f64,
    z: Option<f64>,
    rest: Option<P>,
    /// Whom it is still over where it leaves none.
    over: Option<Out>,
    /// It leaves by the end of a wide way at the point itself.
    face: bool,
    leaves: f64,
    short: bool,
}

/// Where both edges of an end leave the others in one look.
struct Leaving {
    way: Way,
    half: f64,
    ends: [Exit; 2],
    /// The corners of the edges between the two: place and height.
    lip: Vec<[f64; 3]>,
    /// The edge they leave by bends away from the straight line between them.
    bent: bool,
}

/// A stretch of a way that is drawn wider because the one before or after it is.
struct Flare {
    from: f64,
    to: f64,
    /// Whether the wider end is its beginning.
    begins: bool,
    /// How much wider it is there on either side.
    more: [f64; 2],
}

impl Joints<'_> {
    /// Works out the cuts of a point: the ends of its arms, and where the edges of what goes on are open.
    pub(super) fn cut_at(&mut self, point: usize) {
        if std::mem::replace(&mut self.done[point], true) || !self.joined[point] {
            return;
        }
        let Some(mut group) = self.group(point) else {
            return;
        };
        let [lying, standing] = [self.only != Only::Standing, self.only != Only::Lying];
        let asked = |arm: &Arm| {
            if arm.mode == Mode::Ground {
                lying
            } else {
                standing
            }
        };
        if group.arms.len() < 2 || !group.arms.iter().any(asked) {
            return;
        }
        if let [a, b] = group.main[..]
            && group.arms[a].ends
            && !even(&group.arms[a], &group.arms[b])
            && ![a, b].iter().all(|&n| self.lies_under(&group.arms[n]))
        {
            let cuts = self.halved(&group.arms[a], &group.arms[b]).map(Rc::new);
            for (n, cut) in [a, b].into_iter().zip(cuts) {
                self.ends.insert(group.arms[n].out, cut.clone());
                group.arms[n].cut = Some(cut);
            }
        }
        let main = group.mains();
        let mut mouths = vec![];
        for n in group.sides() {
            let arm = &group.arms[n];
            if self.table.square[arm.out] {
                continue;
            }
            // on the ground a line that has no end here goes on under the others
            let left = if arm.mode == Mode::Ground {
                !lying || !arm.ends || (main.len() == 2 && covered(self.net, arm, &main))
            } else {
                !standing
            };
            if left {
                continue;
            }
            let cut = self
                .under(arm, &main)
                .or_else(|| self.meeting(arm, &main, &mut mouths));
            if let Some(cut) = cut {
                self.ends.insert(arm.out, Rc::new(cut));
            }
        }
        if !mouths.is_empty() {
            self.open.insert(point, mouths);
        }
    }

    /// The numbers of the looks in which one of the arms is elsewhere or of another width than in the first
    /// one, and what `of` gives for the first and for these.
    fn each_look<T>(
        &mut self,
        arms: &[&Arm],
        mut of: impl FnMut(&mut Self, Look) -> Option<T>,
    ) -> Option<Looked<T>> {
        let mut out = Looked {
            own: vec![of(self, self.looks[0])?],
            of: vec![0; self.looks.len()],
        };
        if arms.iter().all(|arm| arm.same) {
            return Some(out);
        }
        for n in 1..self.looks.len() {
            let look = self.looks[n];
            let other = arms
                .iter()
                .any(|arm| (look.half(self.net, arm.line, arm.edge) - arm.half).abs() > 1e-6);
            if other {
                out.of[n] = out.own.len();
                out.own.push(of(self, look)?);
            }
        }
        Some(out)
    }

    /// Two ends that go on into one another, cut along the line that halves the angle between them: their
    /// cuts.
    pub(super) fn halved(&mut self, a: &Arm, b: &Arm) -> [Cut; 2] {
        let net = self.net;
        let light = |arm: &Arm| net.lines[arm.line].way.light;
        if a.mode == Mode::Ground && b.mode == Mode::Ground && light(a) == light(b) {
            let half = |look: &Look| [a, b].map(|arm| look.half(net, arm.line, arm.edge));
            let halves: Vec<P> = self.looks.iter().map(half).collect();
            if goes_round(a.to.map(|v| -v), b.to, &halves) {
                let at = [0, 1].map(|k| f64::midpoint(a.from[k], b.from[k]));
                let end = |arm: &Arm, by: &Arm, pairs: &[P]| {
                    rounded(at, by.to.map(|v| -v), arm.to, pairs, |long| {
                        let clear = long.min(self.room(arm, false));
                        if clear > arm.long {
                            clear.min(bend_in(&self.walk(arm, clear), [0.; 2], clear))
                        } else {
                            clear
                        }
                    })
                };
                let turned: Vec<P> = halves.iter().map(|[a, b]| [*b, *a]).collect();
                if let (Some(first), Some(second)) = (end(a, b, &halves), end(b, a, &turned)) {
                    return [first, second];
                }
            }
        }
        let flares = light(a) == light(b) && (a.half - b.half).abs() <= DROP_M;
        let turns = self.each_look(&[a, b], |own, look| {
            let (p, from, _) = own.heading(a);
            let (q, to, _) = own.heading(b);
            let at = [(p[0] + q[0]) / 2., (p[1] + q[1]) / 2.];
            let from = from.map(|v| -v);
            let half = [a, b].map(|arm| look.half(net, arm.line, arm.edge));
            let apart = hypot(p[0] - q[0], p[1] - q[1]) / 2.;
            if (half[0] - half[1]).abs() > LEAST_M {
                return Some(Turn {
                    apart,
                    ..unequal(at, from, to, half)
                });
            }
            let m = miter(from, to); // to the left of the way from a to b
            Some(Turn {
                apart,
                half,
                scale: hypot(m[0], m[1]),
                ends: half.map(|w| corners(at, m, w)),
                wide: corners(at, m, half[0].max(half[1])),
                sharp: false,
                back: None,
            })
        });
        let Some(Looked { own: turns, of }) = turns else {
            return Default::default();
        };
        let first = &turns[0];
        let low = sunk(net, a).min(sunk(net, b));
        // the most of two ends alike are cut across, as if they were one line
        if a.same && b.same && first.scale <= SLANT && (a.half - b.half).abs() <= LEAST_M {
            let [l, r] = first.ends[0];
            return [(a, b, [r, l]), (b, a, [l, r])].map(|(arm, other, at)| Cut {
                looks: vec![Corners {
                    at,
                    ..Corners::default()
                }],
                of: of.clone(),
                heights: self.end_of(arm, other, low).map(|z| [z; 2]),
                cover: thick(net, other),
                ..Cut::default()
            });
        }
        let blunt = turns.iter().all(|turn| !turn.sharp);
        [(a, b, 0), (b, a, 1)].map(|(arm, other, k)| {
            let most =
                |of: &dyn Fn(&Turn) -> f64| turns.iter().map(of).fold(f64::NEG_INFINITY, f64::max);
            let more = most(&|turn| turn.half[1 - k] - turn.half[k]);
            // as `beside`
            let mut kept = NO_DECK;
            if arm.mode != Mode::Ground && arm.state.joined != 0 {
                let point = self.point_of(arm.out / 2);
                let leaves = self.leaves_at(point, arm.line, arm.back);
                let deck = beyond(&arm.state, arm.back);
                kept = [0, 1].map(|side| deck[side] && !leaves[side]);
            }
            let flared = flares && more > LEAST_M && kept != [true; 2] && blunt;
            let less = most(&|turn| turn.half[k] - turn.half[1 - k]);
            let steps = !(flares && blunt) && less > LEAST_M;
            // where the end is cut slanted or wider than its way, a cross-section stands behind the cut
            let back = |turn: &Turn| match &turn.back {
                Some(back) => back[k][usize::from(flared)],
                None => {
                    let lean = (turn.scale * turn.scale - 1.).max(0.).sqrt();
                    turn.half[0].max(turn.half[1]) * lean
                }
            };
            let farthest = most(&back);
            let slant = if first.back.is_some() {
                farthest > 0.4
            } else {
                first.scale > SLANT
            };
            let point = self.point_of(arm.out / 2);
            let alone = self.table.points.of(point).len() == 2;
            let behind = most(&|turn| {
                let narrower = turn.half[1 - k] - turn.half[k];
                (if flared {
                    comes_down(arm, narrower, alone)
                } else {
                    0.
                }) + if slant { back(turn) + GUARD_M } else { 0. }
            });
            // each comes over to it by a metre in ten
            let over = behind.max(10. * most(&|turn| turn.apart));
            let mut clear = if over > LEAST_M {
                over.min(self.room(arm, false))
            } else {
                0.
            };
            if clear > arm.long && arm.mode == Mode::Ground {
                let way = self.walk(arm, clear);
                let least = if slant {
                    clear.min(farthest + GUARD_M)
                } else {
                    0.
                };
                clear = least.max(clear.min(bend_in(&way, [0.; 2], clear)));
            }
            // the left of the way from a to b is the right of a as one sees it from the point
            let seen = |[l, r]: [P; 2]| if k == 1 { [l, r] } else { [r, l] };
            let looks = turns.iter().map(|turn| {
                let (own, wide) = (seen(turn.ends[k]), seen(turn.wide));
                Corners {
                    at: if flared {
                        [0, 1].map(|side| if kept[side] { own[side] } else { wide[side] })
                    } else {
                        own
                    },
                    own: flared.then_some(own),
                    narrow: steps.then(|| seen(turn.ends[1 - k])),
                    ..Corners::default()
                }
            });
            Cut {
                looks: looks.collect(),
                of: of.clone(),
                clear,
                guard: clear > 0.,
                slant,
                heights: self.end_of(arm, other, low).map(|z| [z; 2]),
                cover: thick(net, other),
                ..Cut::default()
            }
        })
    }

    /// Where a stretch of a way is drawn wider because the one before or after it is.
    fn flares(&self, arm: &Arm, look: Look, way: &Way) -> Vec<Flare> {
        let net = self.net;
        let half = |look: &Look, edge: usize| look.half(net, arm.line, edge);
        let way = &way.0;
        let mut out = vec![];
        for n in 1..way.len().saturating_sub(1) {
            let (before, after) = (way[n - 1].edge, way[n].edge);
            if net.edges[before] == net.edges[after] {
                continue;
            }
            let more = half(&look, before) - half(&look, after);
            // a deck is as wide as it is up to its end (`inner`)
            let (wide, thin) = if more > 0. {
                (before, after)
            } else {
                (after, before)
            };
            if net.edges[thin].bridge && !net.edges[wide].bridge {
                continue;
            }
            let v = way[n].vertex;
            if more.abs() <= LEAST_M || more.abs() > DROP_M || v == NONE || self.turns(v) {
                continue;
            }
            // the narrower stretch, as far as its edges are alike
            let (onward, own) = if more > 0. {
                (true, after)
            } else {
                (false, before)
            };
            let next = |n: usize| if onward { n + 1 } else { n - 1 };
            let mut end = next(n);
            while end > 0 && end + 1 < way.len() {
                let edge = way[if onward { end } else { end - 1 }].edge;
                if (half(&look, edge) - half(&look, own)).abs() > LEAST_M {
                    break;
                }
                end = next(end);
            }
            let halves = |edge| {
                self.looks
                    .iter()
                    .map(move |look| look.half(net, arm.line, edge))
            };
            let most = halves(before)
                .zip(halves(after))
                .fold(f64::NEG_INFINITY, |most, (a, b)| most.max((a - b).abs()));
            let widest = halves(before)
                .chain(halves(after))
                .fold(f64::NEG_INFINITY, f64::max);
            let lean = self.leans(v, widest);
            let room = 0.45 * (way[end].s - way[n].s).abs();
            let over = ease(most, net.edges[thin].bridge);
            let back = arm.back == onward;
            let long = self.straight(arm.line, v, back, over.max(lean).min(room));
            if long < lean - LEAST_M {
                continue;
            }
            // `beside`, in the direction of the arm
            let mut kept = self.beside(arm.line, v, back);
            if !onward {
                kept.reverse();
            }
            if kept == [true; 2] {
                continue;
            }
            let s = way[n].s;
            out.push(Flare {
                from: if onward { s } else { s - long },
                to: if onward { s + long } else { s },
                begins: onward,
                more: kept.map(|kept| if kept { 0. } else { more.abs() }),
            });
        }
        out
    }

    /// How far along an arm that goes on, `reach` at the most, no other point can take it away: up to where
    /// another line breaks it, and over the part of it that an end which is cut there leaves in any case.
    fn sure(&self, arm: &Arm, way: &Way, mut reach: f64) -> f64 {
        if self.whole {
            return reach;
        }
        let (net, way) = (self.net, &way.0);
        // and what lies on the ground only to where it rises: a ramp may lie under a bulge of the ground
        // there
        if arm.mode == Mode::Ground {
            let inner = way.iter().take(way.len() - 1).skip(1);
            if let Some(own) = inner
                .into_iter()
                .find(|own| net.mode(own.edge) != Mode::Ground)
            {
                reach = reach.min(own.s);
            }
        }
        for own in &way[1..] {
            let Some(m) = vertex(own).and_then(|v| self.member_at(v)) else {
                continue;
            };
            if self.role(m) & (ENDS | ENDS_BACK) == 0 {
                continue;
            }
            if self.member(m).does != Does::Through {
                return reach.min(0.55 * own.s);
            }
            if arm.mode != Mode::Ground {
                return reach.min(own.s - LEAST_M);
            }
        }
        reach
    }

    /// The height of an end off the ground that goes on into `other`; none of one on it.
    fn end_of(&mut self, arm: &Arm, other: &Arm, low: f64) -> Option<f64> {
        if arm.mode == Mode::Ground {
            return None;
        }
        let level = self
            .level_at(arm.from)
            .filter(|_| other.mode == Mode::Ground);
        let own = self.high(arm.line, arm.v) - low;
        Some(level.unwrap_or(own))
    }

    /// What an arm that goes on covers in a look as far as `reach`; `other`: the direction of the one on the
    /// other side of the point; `high`: with its heights, where a deck is to meet it.
    pub(super) fn quads(
        &mut self,
        arm: &Arm,
        look: Look,
        reach: f64,
        other: Option<P>,
        high: bool,
        out: &mut Vec<Quad>,
    ) {
        let mut way = self.walk(arm, reach);
        let sure = self.sure(arm, &way, reach);
        if sure != reach {
            way = self.walk(arm, sure);
        }
        if way.0.len() < 2 {
            return;
        }
        way.offsets(other.filter(|_| !arm.ends));
        let net = self.net;
        let low = sunk(net, arm);
        let number = self.looks.iter().position(|own| *own == look).unwrap_or(0);
        let cut = arm.cut.clone();
        let ends = cut.as_ref().map(|cut| cut.look(number));
        // its end may stand higher than its line, on a road that lies over it
        let heights: Vec<f64> = (0..way.0.len())
            .map(|n| match cut.as_ref().and_then(|cut| cut.heights) {
                _ if !high => 0.,
                Some(own) if n == 0 => (own[0] + own[1]) / 2.,
                _ => self.top(arm, &way, (n, 0.)) - low,
            })
            .collect();
        let flares = self.flares(arm, look, &way);
        // The flare of its end is a piece of its own; and off the ground, where others follow its edge, the
        // piece up to the first cross-section that is square to it, as it is drawn.
        let square = high && !self.wary;
        let flare = cut.as_ref().filter(|cut| {
            (ends.is_some_and(|ends| ends.own.is_some()) || (square && cut.guard))
                && cut.clear < way.long()
        });
        let flare = flare.map(|cut| (way.find(cut.clear), cut.clear));
        let quad = |corners: [P; 4], s: [f64; 2], z: [f64; 2]| Quad {
            out: arm.out,
            ground: arm.mode == Mode::Ground,
            half: arm.half,
            corners,
            s,
            z,
        };
        for n in flare.map_or(0, |((n, _), _)| n)..way.0.len() - 1 {
            let (a, b) = (way.0[n], way.0[n + 1]);
            let w = look.half(net, arm.line, a.edge);
            let ([l0, r0], [l1, r1]) = (corners(a.at, a.out, w), corners(b.at, b.out, w));
            let mut c = [l0, l1, r1, r0];
            let (mut s0, mut z0) = (a.s, heights[n]);
            if n == 0
                && let Some(ends) = ends
            {
                [c[0], c[3]] = ends.own.unwrap_or(ends.at);
            }
            if let Some(((at, t), clear)) = flare
                && at == n
                && let Some(ends) = ends
            {
                let (middle, [dx, dy]) = (midway(a.at, b.at, t), way.to(n));
                let [l, r] = if square {
                    corners(middle, [-dy, dx], w)
                } else {
                    [midway(c[0], c[1], t), midway(c[3], c[2], t)]
                };
                let z = if high {
                    self.top(arm, &way, (n, t)) - low
                } else {
                    0.
                };
                out.push(quad(
                    [ends.at[0], l, r, ends.at[1]],
                    [0., clear],
                    [heights[0], z],
                ));
                (c[0], c[3], s0, z0) = (l, r, clear, z);
            }
            let z1 = heights[n + 1];
            if sure < reach && b.s > sure {
                let t = (sure - s0) / (b.s - s0);
                c[1] = midway(c[0], c[1], t);
                c[2] = midway(c[3], c[2], t);
                if t > 0. {
                    out.push(quad(c, [s0, sure], [z0, between(z0, z1, t)]));
                }
                break;
            }
            let breaks: Vec<&Flare> = flares
                .iter()
                .filter(|by| by.to > s0 + LEAST_M && by.from < b.s - LEAST_M)
                .collect();
            if breaks.is_empty() {
                out.push(quad(c, [s0, b.s], [z0, z1]));
                continue;
            }
            // beside a wider stretch it is drawn as wide as that, and comes down to its own width
            let [dx, dy] = way.to(n);
            let across = |at: f64| {
                let mut more = [0f64; 2];
                for by in &breaks {
                    if at < by.from - 1e-6 || at > by.to + 1e-6 {
                        continue;
                    }
                    let on = if by.begins { by.to - at } else { at - by.from };
                    let t = on / (by.to - by.from);
                    more = [0, 1].map(|k| more[k].max(by.more[k] * t));
                }
                let t = (at - s0) / (b.s - s0);
                let [l, r] = if at <= s0 + 1e-6 {
                    [c[0], c[3]]
                } else if at >= b.s - 1e-6 {
                    [c[1], c[2]]
                } else {
                    [midway(c[0], c[1], t), midway(c[3], c[2], t)]
                };
                (
                    [l[0] - more[0] * dy, l[1] + more[0] * dx],
                    [r[0] + more[1] * dy, r[1] - more[1] * dx],
                    between(z0, z1, t),
                )
            };
            let mut stations: Vec<f64> = breaks
                .iter()
                .flat_map(|by| [by.from, by.to])
                .filter(|at| *at > s0 + LEAST_M && *at < b.s - LEAST_M)
                .collect();
            stations.sort_by(f64::total_cmp);
            stations.insert(0, s0);
            stations.push(b.s);
            for pair in stations.windows(2) {
                let ((l0, r0, z0), (l1, r1, z1)) = (across(pair[0]), across(pair[1]));
                out.push(quad([l0, l1, r1, r0], [pair[0], pair[1]], [z0, z1]));
            }
        }
    }

    /// An end that meets others that go on, cut where each of its edges leaves them. A deck that crosses in
    /// the middle of an edge has no vertex to be cut at: only its parapets and those it crosses are left out.
    pub(super) fn meeting(
        &mut self,
        arm: &Arm,
        main: &[&Arm],
        mouths: &mut Vec<Mouth>,
    ) -> Option<Cut> {
        let net = self.net;
        let lies = arm.mode == Mode::Ground;
        // two that only cross have each a ground of their own, and so has an end that is too short to climb
        // to the other (`held_of`): they are one deck where they are drawn at one height
        if (arm.inside() || arm.ends) && !lies {
            let apart = (self.height_of(arm) - self.height_of(main[0])).abs();
            if apart > if arm.ends { APART_M } else { STEP_M } {
                return None;
            }
        }
        let ground = lies || main.iter().all(|by| by.mode == Mode::Ground);
        let room = self.room(arm, !ground);
        if room == 0. {
            return None;
        }
        let least = main.iter().map(|by| cross(arm.to, by.to).abs());
        let slant = least.fold(f64::INFINITY, f64::min).max(0.12);
        let arms: Vec<&Arm> = [arm].into_iter().chain(main.iter().copied()).collect();
        let found = self.each_look(&arms, |own, look| {
            own.leaving(arm, main, look, room, slant, ground)
        });
        let Looked { own: mut found, of } = found?;
        if ground {
            // what lies on the ground may reach in farther: as far in every look, and not cut too slanted
            let reach = |k: usize| {
                let own = found.iter().map(|own| own.ends[k].s);
                own.fold(f64::INFINITY, f64::min)
            };
            let (l, r) = (reach(0), reach(1));
            let long = SLANTS * arm.half;
            let most = (room - 2. * GUARD_M).max(0.);
            let ends = [most.min(l).min(r + long), most.min(r).min(l + long)];
            for own in &mut found {
                (own.ends[0].s, own.ends[1].s) = (ends[0], ends[1]);
            }
            // nor past a bend, which its sides would leave out
            for _ in 0..3 {
                let all = found.iter().flat_map(|own| own.ends.map(|end| end.s));
                let (near, far) = bounds(all);
                let clear = (far.max(0.) + GUARD_M).min(room);
                let bend = bend_in(&found[0].way, [near, far], clear);
                if bend == f64::INFINITY {
                    break;
                }
                for end in found.iter_mut().flat_map(|own| &mut own.ends) {
                    end.s = end.s.min((bend - 2. * GUARD_M).max(0.));
                }
            }
        }
        // an end off the ground is cut where its edges leave the others within its room, or where those end
        // under it, and where one leaves them and the other runs along on them; not where its line ends while
        // it lies on them whole
        let within = |own: &Leaving| {
            (0..2).all(|n| {
                let end = &own.ends[n];
                match end.quad {
                    Some(_) => end.leaves <= room + own.half,
                    None => {
                        let other = own.ends[1 - n].quad.is_some();
                        end.z.is_some() || other || end.leaves <= SLANTS * own.half
                    }
                }
            })
        };
        if !lies && (arm.ends || !arm.inside()) && !found.iter().all(within) {
            return None;
        }
        let first = &found[0];
        let [l, r] = first.ends;
        // the same line twice, or one inside another as wide: each is whole, and has its parapets
        if let (false, Some(a), Some(b)) = (ground, l.quad, r.quad)
            && a.out == b.out
            && l.side != r.side
            && l.leaves.min(r.leaves) > first.way.long() - LEAST_M
            && arm.half > a.half - 0.1
        {
            return None;
        }
        if !arm.ends && arm.inside() {
            opening(&l, &r, mouths);
            for (side, end) in [l, r].into_iter().enumerate() {
                if end.s > 0. {
                    mouths.push(Mouth {
                        out: arm.out,
                        side,
                        from: 0.,
                        to: end.s,
                    });
                }
            }
            return None;
        }
        let (least, most) = bounds(found.iter().flat_map(|own| own.ends.map(|end| end.s)));
        let slanted = most - least > 0.4;
        let most = most.max(0.);
        let clear = (most + if slanted { GUARD_M } else { 0.05 }).min(room);
        let from = if ground {
            (l.s + r.s) / 2.
        } else {
            l.s.min(r.s)
        };
        let from = from.min(clear - 0.02).max(0.);
        let looks = found.iter().map(|own| {
            let [l, r] = own.ends;
            Corners {
                at: [own.way.edge(own.half, l.s), own.way.edge(-own.half, r.s)],
                s: [l.s, r.s],
                leaves: [l.leaves, r.leaves],
                ..Corners::default()
            }
        });
        let guard = slanted && clear > from + 0.05;
        let mut cut = Cut {
            looks: looks.collect(),
            of,
            from,
            clear,
            keep: !ground,
            guard: guard && (ground || !self.too_near(arm, &first.way, clear)),
            slant: slanted,
            ..Cut::default()
        };
        if let (Some(p), Some(q)) = (l.rest.or(r.rest), r.rest.or(l.rest)) {
            cut.rest = Some([(p[0] + q[0]) / 2., (p[1] + q[1]) / 2.]);
            cut.sides = Some([p, q]);
            let slab = main.iter().find(|by| thick(net, by) == Some(Cover::Slab));
            cut.cover = thick(net, slab.unwrap_or(&main[0]));
        }
        let own = sunk(net, arm);
        if !lies {
            cut.closed = l.z.is_none() && r.z.is_none();
            // an edge that has left the others far behind the point would stand out beside them, a step in an
            // outer edge that ran on
            cut.short = found.iter().any(|own| own.ends.iter().any(|end| end.short));
            cut.heights = Some(self.levels(arm, first));
            opening(&l, &r, mouths);
        }
        if !ground {
            self.follow(&mut cut, &found, arm);
        }
        let way = &found[0].way;
        if let Some(stops) = &mut cut.stops {
            stops.retain(|s| !self.too_near(arm, way, *s));
        }
        if let Some([a, b]) = cut.heights.filter(|_| !cut.closed) {
            // from the height of what it meets it comes to its own by a tenth of the way
            let (n, t) = way.find(from);
            let by = (a + b) / 2. + own - self.top(arm, way, (n, t));
            if by.abs() > LEAST_M && cut.stops.is_none() {
                // a piece that is steeper itself takes all of it, or what lies level behind it would be
                // lifted along
                let rise = self.top(arm, way, (n + 1, 0.)) - self.top(arm, way, (n, 0.));
                let steep = rise.abs() > 0.1 * (way.0[n + 1].s - way.0[n].s);
                let until = if steep { way.0[n + 1].s } else { f64::INFINITY };
                cut.climb = Some(Climb {
                    by,
                    from,
                    to: (from + 10. * by.abs()).min(until),
                });
            }
        }
        Some(cut)
    }

    /// Whether a square cross-section at a place along a way would cross the slanted one at a bend just
    /// before or behind it.
    fn too_near(&self, arm: &Arm, way: &Way, clear: f64) -> bool {
        let part = &self.net.parts[arm.part];
        way.0
            .windows(2)
            .map_while(|pair| {
                let inner = pair[1].vertex > part.first() && pair[1].vertex < part.last();
                inner.then_some((pair[0].edge, pair[1]))
            })
            .any(|(before, own)| {
                let half = self.looks[0].half(self.net, arm.line, before);
                (own.s - clear).abs() < self.leans(own.vertex, half) - GUARD_M
            })
    }

    /// The heights of the corners of an end off the ground: each that of the edge it leaves by, or its own
    /// where it leaves none. Near the point both are the point's: a stair that falls away from a landing
    /// does not take the corner of what goes on from it along, nor does a line that falls away itself drop
    /// its corner below what it leaves.
    fn levels(&mut self, arm: &Arm, found: &Leaving) -> [f64; 2] {
        let low = sunk(self.net, arm);
        let point = self.high_at(arm) - low;
        let near = |z: f64| (z - point).abs() <= STEP_M;
        [0, 1].map(|k| {
            let (end, other) = (&found.ends[k], &found.ends[1 - k]);
            let own = self.top(arm, &found.way, found.way.find(end.s)) - low;
            let other = other.z.filter(|z| near(*z) && !near(own));
            match end.z {
                Some(z) if (z - own).abs() <= STEP_M || near(z) => z,
                _ => other.unwrap_or(own),
            }
        })
    }

    /// The cut of a strip on the ground that meets a way of one width before their next vertices, as most
    /// do; none where it is not so simple. Beside a bend it may reach in farther than need be.
    fn under(&self, arm: &Arm, main: &[&Arm]) -> Option<Cut> {
        let [a, b] = main else {
            return None;
        };
        let cleared = |arm: &Arm| arm.cut.as_ref().is_some_and(|cut| cut.clear != 0.);
        if arm.mode != Mode::Ground
            || dot(a.to, b.to) > -0.5
            || cleared(a)
            || cleared(b)
            || (a.half - b.half).abs() > LEAST_M
        {
            return None;
        }
        let net = self.net;
        let room = self.room(arm, false);
        if room < 2. * GUARD_M {
            return None;
        }
        let same = arm.same && a.same && b.same;
        let mut halves = vec![arm.half];
        let mut reach = [f64::INFINITY; 2]; // of either edge, in the look where it is least
        let mut sides = [[0.; 2]; 2];
        for (n, look) in self
            .looks
            .iter()
            .enumerate()
            .take(if same { 1 } else { usize::MAX })
        {
            let mut wide = a.half;
            if n > 0 {
                halves.push(look.half(net, arm.line, arm.edge));
                wide = look.half(net, a.line, a.edge);
                if (wide - look.half(net, b.line, b.edge)).abs() > LEAST_M {
                    return None;
                }
            }
            for (k, reach) in reach.iter_mut().enumerate() {
                let side = if k == 1 { -halves[n] } else { halves[n] };
                let (mut by, mut found) = (*a, across(arm, a, side, wide));
                if let Some((s, u, _)) = found
                    && u < 0.
                {
                    let other = across(arm, b, side, wide);
                    // beside the corner between the two the nearer one
                    if !other.is_some_and(|(t, u, _)| u < 0. && s < t) {
                        (by, found) = (*b, other);
                    }
                }
                let (s, u, sine) = found?;
                if s >= arm.long - 0.5 * halves[n] - 0.5 || u > by.long {
                    return None;
                }
                *reach = reach.min(room - 2. * GUARD_M).min(s - UNDER_M / sine);
                if n == 0 {
                    sides[k] = [0, 1].map(|c| by.from[c] + u * by.to[c]);
                }
            }
        }
        let long = SLANTS * arm.half;
        let s = [reach[0].min(reach[1] + long), reach[1].min(reach[0] + long)];
        let s = s.map(|s| s.max(-BEHIND * arm.half));
        let slant = (s[0] - s[1]).abs() > 0.4;
        let clear = s[0].max(s[1]).max(0.) + if slant { GUARD_M } else { 0.05 };
        let clear = clear.min(room);
        let from = ((s[0] + s[1]) / 2.).min(clear - 0.02).max(0.);
        let ([x, y], [dx, dy]) = (arm.from, arm.to);
        let looks = halves.iter().map(|w| Corners {
            at: [
                [x - w * dy + s[0] * dx, y + w * dx + s[0] * dy],
                [x + w * dy + s[1] * dx, y - w * dx + s[1] * dy],
            ],
            s,
            ..Corners::default()
        });
        Some(Cut {
            looks: looks.collect(),
            of: (0..self.looks.len())
                .map(|n| if same { 0 } else { n })
                .collect(),
            from,
            clear,
            guard: slant && clear > from + 0.05,
            slant,
            rest: Some([0, 1].map(|c| (sides[0][c] + sides[1][c]) / 2.)),
            sides: Some(sides),
            ..Cut::default()
        })
    }

    /// Where the left and the right edge of an end leave in one look what goes on.
    fn leaving(
        &mut self,
        arm: &Arm,
        main: &[&Arm],
        look: Look,
        room: f64,
        slant: f64,
        ground: bool,
    ) -> Option<Leaving> {
        let net = self.net;
        let lies = arm.mode == Mode::Ground;
        let w = look.half(net, arm.line, arm.edge);
        let wide = main.iter().map(|by| look.half(net, by.line, by.edge));
        let wide = wide.fold(f64::NEG_INFINITY, f64::max);
        let far = if ground { FAR_GROUND_M } else { FAR_DECK_M };
        let reach = far.min(3. + (wide + w) / slant + w);
        let mut quads = vec![];
        for (n, by) in main.iter().enumerate() {
            let other = (main.len() == 2).then(|| main[1 - n].to);
            self.quads(by, look, reach, other, !lies, &mut quads);
        }
        let mut way = self.walk(arm, room.min(reach));
        if way.0.len() < 2 || quads.is_empty() {
            return None;
        }
        way.offsets(None);
        let pieces = Pieces {
            sides: quads.iter().map(Quad::sides).collect(),
            quads: &quads,
            wide,
        };
        let mut l = self.exit(&way, w, &pieces)?;
        let mut r = self.exit(&way, -w, &pieces)?;
        // it is cut no farther than its middle asks for, which may be open between two ways its edges lie on
        let middle = if ground && l.s.max(r.s) <= SLANTS * w {
            None
        } else {
            self.exit(&way, 0., &pieces).map(|middle| middle.s)
        };
        let least = middle.map_or(0., |s| s.max(0.)) + SLANTS * w;
        if ground || middle.unwrap_or(0.) < l.s.min(r.s) - LEAST_M {
            l.s = l.s.min(least);
            r.s = r.s.min(least);
        }
        // nor anywhere between its corners farther than it is covered there
        if ground && (l.s - r.s).abs() > w {
            let (near, far, side) = if l.s < r.s {
                (l.s, &mut r, -1.)
            } else {
                (r.s, &mut l, 1.)
            };
            for part in PARTS {
                let own = self.exit(&way, side * w * (2. * part - 1.), &pieces);
                let covered = own.map_or(0., |own| own.s).max(0.);
                let least = near.max(0.);
                if least + part * (far.s - least) > covered {
                    far.s = least.max(least + (covered - least) / part);
                }
            }
        }
        if !lies {
            // where they run side by side and the one climbs away, they part before their edges do
            let farther = l.s.max(r.s);
            let long = farther > 2. * (wide + w);
            let mut part = None;
            if long || self.steepness(arm) > STEEP {
                part = self.part_of(arm, &way, w, &quads, farther);
            }
            // a stair that climbs from the middle of a deck begins there; one that falls begins at the deck's
            // edge
            if let Some((_, z, _, _)) = part
                && !long
                && self.top(arm, &way, way.find(farther)) - sunk(net, arm) < z
            {
                part = None;
            }
            if let Some((s, z, over, u)) = part {
                for end in [&mut l, &mut r] {
                    if end.s > s {
                        *end = Exit {
                            s,
                            quad: None,
                            rest: None,
                            z: Some(z),
                            over: Some(over),
                            u,
                            ..*end
                        };
                    }
                }
            }
        }
        let open = l.quad.is_none() || r.quad.is_none() || l.s > room || r.s > room;
        let mut lip = if ground && open {
            vec![]
        } else {
            lip(&l, &r, &quads)
        };
        // the edge of what turns away from it is none that it could follow
        if !ground {
            lip.retain(|[x, y, _]| way.foot([*x, *y]).1 <= w + wide);
        }
        // how far the edge it ends on bends away from the straight line between the corners
        let mut bent = 0f64;
        if !lip.is_empty() && (l.quad.is_some() || l.face) && (r.quad.is_some() || r.face) {
            let ([ax, ay], [bx, by]) = (way.edge(w, l.s), way.edge(-w, r.s));
            let long = match hypot(bx - ax, by - ay) {
                0. => 1.,
                long => long,
            };
            for [x, y, _] in &lip {
                bent = bent.max(((by - ay) * (x - ax) - (bx - ax) * (y - ay)) / long);
            }
        }
        for end in [&mut l, &mut r] {
            end.leaves = end.s;
            if let Some(quad) = end.quad.filter(|_| ground) {
                let ([c0, c1, ..], [s0, s1]) = (quad.corners, quad.s);
                let (dx, dy) = ((c1[0] - c0[0]) / (s1 - s0), (c1[1] - c0[1]) / (s1 - s0));
                let sine = (arm.to[0] * dy - arm.to[1] * dx).abs();
                end.s -= (UNDER_M + bent) / sine.max(0.35);
            }
            end.s = end.s.min(room);
            if end.leaves < -BEHIND * w {
                // an edge that would meet the other's only far behind the point ends square there, and the
                // cut still runs along the other's edge
                (end.s, end.short) = (0., end.quad.is_some());
            } else if ground {
                // nor does it reach in under the other so far that it comes out behind it
                end.s = end.s.max(-BEHIND * w);
            }
            // the other's edge is open only as far as the end really reaches back beside it
            if !ground && end.quad.is_some() && end.s > end.leaves {
                end.u = (end.u - (end.s - end.leaves)).max(0.);
            }
        }
        Some(Leaving {
            way,
            half: w,
            ends: [l, r],
            lip,
            bent: bent > LEAST_M,
        })
    }

    /// Where along its way, before `most`, a deck begins to leave the height of those it lies over, to be far
    /// over or under them: how far, their height there, which way out it lies over and how far along that;
    /// none where it stays with them.
    fn part_of(
        &mut self,
        arm: &Arm,
        way: &Way,
        w: f64,
        quads: &[Quad],
        most: f64,
    ) -> Option<(f64, f64, Out, f64)> {
        let low = sunk(self.net, arm);
        let mut last = None; // where both were still at one height
        let mut s = 0.;
        while s < most {
            let at = way.edge(0., s);
            let own = self.top(arm, way, way.find(s)) - low;
            let mut found: Option<(f64, f64, Out, f64)> = None;
            for quad in quads {
                let Some((mut under, u)) = quad.height_at(at, w) else {
                    continue;
                };
                if quad.ground {
                    under = self.level_at(at).unwrap_or(under);
                }
                let off = under - own;
                if found.is_none_or(|(least, ..)| off.abs() < least.abs()) {
                    found = Some((off, under, quad.out, u));
                }
            }
            if let Some((off, z, out, u)) = found {
                if off.abs() <= LEVEL_M / 2. || last.is_none() {
                    last = Some((s, z, out, u));
                }
                if off.abs() > STEP_M {
                    return last;
                }
            }
            s += 1.;
        }
        None
    }

    /// Where an edge of a way, `w` metres to its left, leaves the pieces; none where it does not touch them.
    fn exit(&self, way: &Way, w: f64, pieces: &Pieces) -> Option<Exit> {
        let mut inside: Vec<(f64, f64, usize)> = vec![];
        let mut from = -(w.abs() + 3. * pieces.wide);
        let mut p = way.edge(w, from);
        for own in &way.0 {
            let to = own.s;
            let q = [own.at[0] + w * own.out[0], own.at[1] + w * own.out[1]];
            for (n, sides) in pieces.sides.iter().enumerate() {
                if let Some([a, b]) = sides.holds(p, [q[0] - p[0], q[1] - p[1]]) {
                    inside.push((from + a * (to - from), from + b * (to - from), n));
                }
            }
            (from, p) = (to, q);
        }
        // the pieces that hang together, and of them the one at the point
        inside.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
        let (mut off, mut found) = (f64::INFINITY, None);
        let mut i = 0;
        while i < inside.len() {
            let (begin, mut to, mut quad) = inside[i];
            i += 1;
            while i < inside.len() && inside[i].0 <= to + 0.03 {
                if inside[i].1 > to {
                    (to, quad) = (inside[i].1, inside[i].2);
                }
                i += 1;
            }
            let away = if begin > 0. {
                begin
            } else if to < 0. {
                -to
            } else {
                0.
            };
            if away < off {
                (off, found) = (away, Some((to, quad)));
            }
        }
        let (end, quad) = found?;
        let quad = pieces.quads[quad];
        let (c, [s0, s1], [z0, z1]) = (quad.corners, quad.s, quad.z);
        let [x, y] = way.edge(w, end);
        let along = |a: P, b: P| {
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let long = match dx * dx + dy * dy {
                0. => 1.,
                long => long,
            };
            ((x - a[0]) * dx + (y - a[1]) * dy) / long
        };
        // its sides: the left and the right one, the end and the beginning
        let sides = [(0, 1), (3, 2), (1, 2), (0, 3)];
        let (mut side, mut near, mut t) = (None, 0.05, 0.);
        // Where a piece begins behind another there is no edge. But a joint whose edge comes out just there is
        // not laid: it turns on a hand's breadth, and as often as not the outer edge has a kink then.
        let count = if s0 != 0. && !self.wary { 3 } else { 4 };
        for (n, (a, b)) in sides.into_iter().enumerate().take(count) {
            let (a, b) = (c[a], c[b]);
            let at = along(a, b).clamp(0., 1.);
            let away = hypot(a[0] + at * (b[0] - a[0]) - x, a[1] + at * (b[1] - a[1]) - y);
            if away < near {
                (side, near, t) = (Some(n), away, at);
            }
        }
        let mut out = Exit {
            s: end,
            quad: None,
            side: 0,
            u: 0.,
            z: None,
            rest: None,
            over: Some(quad.out),
            face: false,
            leaves: 0.,
            short: false,
        };
        // where what it lies over ends, or is taken away by others, it goes on at the height of that
        match side {
            None => out.u = between(s0, s1, along(c[0], c[1]).clamp(0., 1.)),
            Some(2) => (out.u, out.z) = (s1, Some(z1)),
            // by the end of a wide way at the point itself, beside a narrower one that goes on from there
            Some(3) => (out.z, out.face) = (Some(z0), true),
            Some(side) => {
                let rest = [0, 1].map(|k| between(c[0][k] + c[3][k], c[1][k] + c[2][k], t) / 2.);
                // a strip on the ground lies as the ground does, whatever stands at its line's ends
                let level = self.level_at(rest).filter(|_| quad.ground);
                out = Exit {
                    quad: Some(quad),
                    side,
                    u: between(s0, s1, t),
                    z: Some(level.unwrap_or(between(z0, z1, t))),
                    rest: Some(rest),
                    over: None,
                    ..out
                };
            }
        }
        Some(out)
    }

    /// A deck cut far more slanted than it is wide follows the edge it meets, from its nearer corner to the
    /// farther one, and its cross-sections stay square to its way. What lies between a bent edge and a
    /// shorter cut is filled.
    fn follow(&mut self, cut: &mut Cut, found: &[Leaving], arm: &Arm) {
        let first = &found[0];
        let [l, r] = first.ends;
        let far = usize::from(l.leaves <= r.leaves);
        let heights = cut.heights.unwrap_or_default();
        if (l.leaves - r.leaves).abs() > SLANTS * first.half {
            let borders: Vec<_> = found.iter().map(|own| border(own, far, heights)).collect();
            if borders.iter().all(|border| border.len() > 1) {
                let last = |border: &[[f64; 4]]| border[border.len() - 1][0];
                // where the line has no room for all of it, it goes on over what it has not left yet
                let end = first.ends[far].s.min(last(&borders[0]));
                let mut stops: Vec<f64> = borders[0][1..].iter().map(|place| place[0]).collect();
                stops.retain(|s| *s < end - LEAST_M);
                stops.push(end);
                // where the edge ends before it is left, the way has its whole width at once
                if l.quad.is_none() || r.quad.is_none() {
                    stops.push(end + LEAST_M);
                }
                for ((look, own), border) in cut.looks.iter_mut().zip(found).zip(borders) {
                    look.s[far] = own.ends[far].s.min(last(&border));
                    look.border = border;
                }
                cut.clear = stops[stops.len() - 1];
                (cut.guard, cut.slant, cut.far) = (false, false, Some(far));
                cut.stops = Some(stops);
            } else {
                // there is no edge to follow: it is cut as far as an end may be slanted, and lies over the rest
                let end = l.leaves.min(r.leaves) + SLANTS * first.half;
                for (look, own) in cut.looks.iter_mut().zip(found) {
                    let w = if far == 1 { -own.half } else { own.half };
                    look.at[far] = own.way.edge(w, end);
                    look.s[far] = end;
                }
                cut.clear = cut.clear.min(end + GUARD_M);
                let top = self.top(arm, &first.way, first.way.find(end)) - sunk(self.net, arm);
                if let Some(heights) = &mut cut.heights {
                    heights[far] = top;
                }
            }
        } else if first.bent
            && l.leaves == l.s
            && r.leaves == r.s
            && found.iter().all(|own| own.lip.len() == first.lip.len())
        {
            for (look, own) in cut.looks.iter_mut().zip(found) {
                look.lip = own.lip.iter().map(|[x, y, _]| [*x, *y]).collect();
            }
            cut.lip = first.lip.iter().map(|place| place[2]).collect();
        }
    }
}

/// The least and the greatest of some numbers.
fn bounds(numbers: impl Iterator<Item = f64>) -> (f64, f64) {
    numbers.fold((f64::INFINITY, f64::NEG_INFINITY), |(low, high), v| {
        (low.min(v), high.max(v))
    })
}

/// The pieces of what goes on, with their sides, and half the widest of it.
struct Pieces<'q> {
    quads: &'q [Quad],
    sides: Vec<Sides>,
    wide: f64,
}

/// The corners of the edges that are left, from where the left edge of an end leaves them to where the
/// right one does: place and height.
fn lip(l: &Exit, r: &Exit, quads: &[Quad]) -> Vec<[f64; 3]> {
    let place = |[x, y]: P, z: f64| [x, y, z];
    // of an arm's side the corners between two places along it, from the nearer to the farther one
    // (an edge that is still over it where its line ends has left it nowhere)
    let along = |quad: &Quad, side: usize, from: f64, to: f64| -> Vec<[f64; 3]> {
        let own = quads.iter().filter(|own| {
            own.out == quad.out && own.s[1] > from + LEAST_M && own.s[1] < to - LEAST_M
        });
        own.map(|own| place(own.corners[1 + side], own.z[1]))
            .collect()
    };
    let start = |quad: &Quad, side: usize| {
        let own = quads.iter().find(|own| own.out == quad.out).unwrap_or(quad);
        place(own.corners[3 * side], own.z[0])
    };
    let backwards = |mut list: Vec<[f64; 3]>| {
        list.reverse();
        list
    };
    match (&l.quad, &r.quad) {
        (Some(a), None) if r.face => {
            let mut out = backwards(along(a, l.side, 0., l.u));
            out.push(start(a, l.side));
            out
        }
        (None, Some(b)) if l.face => {
            let mut out = vec![start(b, r.side)];
            out.extend(along(b, r.side, 0., r.u));
            out
        }
        (Some(a), None) => along(a, l.side, l.u, f64::INFINITY),
        (None, Some(b)) => backwards(along(b, r.side, r.u, f64::INFINITY)),
        (None, None) => vec![],
        (Some(a), Some(b)) if a.out == b.out && l.side == r.side => {
            if l.u < r.u {
                along(a, l.side, l.u, r.u)
            } else {
                backwards(along(a, l.side, r.u, l.u))
            }
        }
        (Some(a), Some(b)) => {
            // where one is wider than the other there are two corners at the point, at either end of its face
            let (p, q) = (start(a, l.side), start(b, r.side));
            let mut out = backwards(along(a, l.side, 0., l.u));
            out.push(p);
            if hypot(p[0] - q[0], p[1] - q[1]) > LEAST_M {
                out.push(q);
            }
            out.extend(along(b, r.side, 0., r.u));
            out
        }
    }
}

/// The edge that an end follows, from its nearer corner on: metres along its own line, place and height.
fn border(own: &Leaving, far: usize, heights: [f64; 2]) -> Vec<[f64; 4]> {
    let corner = |k: usize| {
        let leaves = own.ends[k].leaves;
        let [x, y] = own
            .way
            .edge(if k == 1 { -own.half } else { own.half }, leaves);
        [leaves, x, y, heights[k]]
    };
    let mut out = vec![corner(1 - far)];
    let mut lip = own.lip.clone();
    if far == 0 {
        lip.reverse();
    }
    let end = &own.ends[far];
    for [x, y, z] in lip {
        let s = own.way.foot([x, y]).0;
        // of two corners in one place along the line, a wide way's and a narrower one's that begins there, the
        // farther counts
        let last = out.len() - 1;
        let on = s - out[last][0];
        if on <= LEAST_M {
            if on >= -LEAST_M && last > 0 {
                out[last] = [out[last][0], x, y, z];
            }
            continue;
        }
        if s > end.leaves - LEAST_M && end.quad.is_some() {
            break;
        }
        out.push([s, x, y, z]);
        if s > end.leaves {
            break;
        }
    }
    if end.quad.is_some() {
        out.push(corner(far));
    }
    out
}

/// The parapets of what goes on are left out where another way comes in between its corners.
fn opening(l: &Exit, r: &Exit, mouths: &mut Vec<Mouth>) {
    let mut put = |quad: &Quad, side: usize, from: f64, to: f64| {
        mouths.push(Mouth {
            out: quad.out,
            side,
            from,
            to,
        });
    };
    match (&l.quad, &r.quad) {
        (Some(a), Some(b)) if a.out == b.out && l.side == r.side => {
            put(a, l.side, l.u.min(r.u), l.u.max(r.u));
        }
        (Some(a), Some(b)) => {
            put(a, l.side, 0., l.u);
            put(b, r.side, 0., r.u);
        }
        (None, None) => {}
        (a, b) => {
            // the other edge is still over one of them where its line ends or parts from it
            let (one, other) = if a.is_some() { (l, r) } else { (r, l) };
            if let Some(quad) = a.as_ref().or(b.as_ref()) {
                if other.over == Some(quad.out) {
                    put(quad, one.side, one.u.min(other.u), one.u.max(other.u));
                } else {
                    put(quad, one.side, 0., one.u);
                }
            }
        }
    }
}
