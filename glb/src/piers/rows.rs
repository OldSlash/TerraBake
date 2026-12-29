//! Rows of frames: rails above a street whose very middle is a trench with lanes, and nowhere else, stand
//! on closed frames over the whole street.
use super::{CLEAR_M, HANG_M, HEAD_ROOM_M, Pier, Placer, Shape, dot, square};
use crate::{lines::length, net::P, rules, water::Areas};
use std::ops::Range;

/// The step between them, the one in which such a street is looked for, and how long it is like that at least.
const EVERY_M: f64 = 30.;
const STEP_M: f64 = 5.;
const LONG_M: f64 = 60.;
/// The least cosine between it and the rails.
pub(super) const ALONG: f64 = 0.94;
/// How deep the trench lies there.
const DEEP_M: f64 = 1.;
/// Half the width of what is a walk and no roadway.
pub(super) const WALK_M: f64 = 1.2;
/// How far beside the trench a carriageway begins, and how wide it is at least and at most.
const BESIDE_M: f64 = 4.;
const NARROW_M: f64 = 4.;
const WIDE_M: f64 = 16.;
/// How wide a column is, how far the beam reaches past it, and the width of the street to the height of the beam.
const COLUMN_M: f64 = 2.2;
const PAST_M: f64 = 0.4;
const BEAM: f64 = 8.;
/// How high a line may lie above another on the same beam, how far a house keeps off, and how far a side street, whose
/// corners are rounded.
const BLOCKS_M: f64 = 6.;
const HOUSE_M: f64 = 2.;
const CORNER_M: f64 = 3.;

/// A frame that stands: the middle of its beam, the way of its street, half its length and the tops of what it carries.
pub(super) struct Frame {
    at: P,
    way: P,
    half: f64,
    tops: Vec<f64>,
}

/// A stretch of a road that is a ramp, a trench or a tunnel: its edges, and whether it is covered.
pub(super) type Sunken = (Range<usize>, bool);

/// A street over which a frame may stand: where its columns do behind the kerbs, the beam, and the blocks on that under
/// lines that lie higher, each with its height and its width.
struct Street {
    room: bool,
    feet: [P; 2],
    low: f64,
    under: f64,
    blocks: Vec<(P, f64, f64)>,
    frame: Frame,
}

/// A line that runs along at a place: how far across, half its width, its top and how thick it is.
struct Beside {
    c: f64,
    half: f64,
    top: f64,
    thick: f64,
}

impl Placer<'_> {
    /// Whether a deck lies on a row at a place: near one of its frames, or between two of them.
    pub(super) fn in_row(&self, at: P, top: f64) -> bool {
        let mut gaps = [f64::INFINITY; 2];
        for row in &self.rows {
            let off = [at[0] - row.at[0], at[1] - row.at[1]];
            let along = dot(off, row.way);
            if along.abs() > HANG_M
                || !row.tops.iter().any(|own| (own - top).abs() < 1.5)
                || dot(off, [-row.way[1], row.way[0]]).abs() >= row.half
            {
                continue;
            }
            let east = row.way[0] > 0. || (row.way[0] == 0. && row.way[1] > 0.);
            let gap = &mut gaps[usize::from((along > 0.) == east)];
            *gap = gap.min(along.abs());
        }
        gaps[0].min(gaps[1]) < EVERY_M || gaps[0] + gaps[1] < HANG_M
    }

    /// The lines that run along at a place of a trench or, where it is `covered`, of a tunnel: the rails above, and the roads
    /// down there.
    fn lines_at(
        &self,
        at: P,
        way: P,
        covered: bool,
        place: &impl Fn(f64) -> P,
    ) -> [Vec<Beside>; 2] {
        let (mut rails, mut roads) = (vec![], vec![]);
        let tunnels = self.tunnels.get(&square(at)).filter(|_| covered);
        let tunnels = tunnels.into_iter().flatten();
        for &o in self.near(at).iter().chain(tunnels) {
            let edge = &self.edges[o];
            let deck = &self.decks[edge.deck];
            let own = edge.way();
            let cosine = dot(own, way);
            let from = edge.ends[0];
            let t = dot([at[0] - from[0], at[1] - from[1]], way) / cosine;
            if cosine.abs() < ALONG * length(own) || !(0. ..1.).contains(&t) {
                continue;
            }
            let there = [from[0] + t * own[0] - at[0], from[1] + t * own[1] - at[1]];
            let line = Beside {
                c: dot(there, [-way[1], way[0]]),
                half: deck.half,
                top: edge.top(t),
                thick: deck.thick,
            };
            if deck.rail && !deck.ramp {
                rails.push(line);
            } else if deck.ramp && !deck.rail && deck.half > WALK_M {
                let ground = || self.ground.height_at(place(line.c));
                if deck.covered || line.top < ground() - DEEP_M {
                    roads.push(line);
                }
            }
        }
        [rails, roads]
    }

    /// The street at a place of a trench or a tunnel that is `half` wide to either side, where rails run along above its
    /// middle and a carriageway lies beside it on both sides.
    fn street(
        &self,
        at: P,
        way: P,
        (half, covered): (f64, bool),
        water: Option<&Areas>,
    ) -> Option<Street> {
        let place = |c: f64| [at[0] - way[1] * c, at[1] + way[0] * c];
        let [rails, mut roads] = self.lines_at(at, way, covered, &place);
        if !rails.iter().any(|r| r.c.abs() < half + BESIDE_M + WIDE_M) {
            return None;
        }
        // of all the lanes down there
        let (mut right, mut left) = (-half, half);
        roads.sort_by(|a, b| a.c.abs().total_cmp(&b.c.abs()));
        for &Beside { c, half, .. } in &roads {
            if c - half < left + BESIDE_M && c + half > right - BESIDE_M {
                (right, left) = (right.min(c - half), left.max(c + half));
            }
        }
        let kerb = |from: f64, out: f64| {
            let (mut s, mut wide) = (0., 0.);
            while s <= BESIDE_M && !self.ribbons.road(place(from + out * s)) {
                s += 0.25;
            }
            while wide <= WIDE_M && self.ribbons.road(place(from + out * (s + wide))) {
                wide += 0.25;
            }
            (NARROW_M..=WIDE_M)
                .contains(&wide)
                .then_some(from + out * (s + wide))
        };
        let kerbs = [kerb(right, -1.)?, kerb(left, 1.)?];
        let wide = kerbs[1] - kerbs[0];
        if (kerbs[0] + kerbs[1] - right - left).abs() > wide / 4. {
            return None;
        }
        // a line above the trench, or lines on both sides of its middle
        let mut above: Vec<_> = rails.into_iter().collect();
        above.retain(|r| r.c > kerbs[0] && r.c < kerbs[1]);
        above.sort_by(|a, b| a.top.total_cmp(&b.top));
        let middle = (right + left) / 2.;
        let within = above.iter().any(|r| r.c > right && r.c < left);
        let apart = above.iter().any(|r| r.c < middle) && above.iter().any(|r| r.c > middle);
        if !within && !apart {
            return None;
        }
        let over = above.first()?;
        let own = COLUMN_M / 2.;
        let under = over.top - over.thick;
        let low = under - wide / BEAM;
        // the lines that lie higher stand on blocks upon the beam
        let carried = above.iter().filter(|r| r.top < over.top + BLOCKS_M);
        let blocks = carried.clone().map(|r| {
            let high = r.top - r.thick - under;
            (place(r.c), high, COLUMN_M.min(2. * r.half))
        });
        let feet = [
            (kerbs[0] - CLEAR_M - own, -1.),
            (kerbs[1] + CLEAR_M + own, 1.),
        ];
        let (from, to) = (feet[0].0 - own - PAST_M, feet[1].0 + own + PAST_M);
        let mut room = true;
        let mut c = from;
        while room && c <= to {
            room = self.between(place(c), over.top - 0.3)[0] < low - HEAD_ROOM_M;
            c += 1.;
        }
        let room = room
            && feet.iter().all(|&(c, out)| {
                let bottom = self.ground.height_at(place(c));
                let on = |c: f64, v: f64| {
                    let p = place(c);
                    [p[0] + v * own * way[0], p[1] + v * own * way[1]]
                };
                low - bottom >= rules::PIER_MIN_M
                    && !water.is_some_and(|water| water.holds(place(c)))
                    && [-1., 1.].iter().all(|v| {
                        let v = v * (own + CORNER_M) / own;
                        !self.ribbons.road(on(c, v))
                    })
                    && [-1., 0., 1.].iter().all(|&u| {
                        let far = c + u * own + if u == out { out * HOUSE_M } else { 0. };
                        [-1., 0., 1.].iter().all(|&v| {
                            let p = on(c + u * own, v);
                            !self.ribbons.road(p)
                                && self.clear(p, bottom, under)
                                && !self.houses.is_some_and(|houses| houses.holds(on(far, v)))
                        })
                    })
            });
        Some(Street {
            room,
            feet: feet.map(|(c, _)| place(c)),
            low,
            under,
            blocks: blocks.collect(),
            frame: Frame {
                at: place((from + to) / 2.),
                way,
                half: (to - from) / 2.,
                tops: carried.map(|r| r.top).collect(),
            },
        })
    }

    /// Stands a frame over a street, but not nearer to another than their step.
    fn frame(&mut self, street: Street) {
        let Frame { at, way, half, .. } = street.frame;
        let near = |row: &Frame| length([row.at[0] - at[0], row.at[1] - at[1]]) < EVERY_M - 0.01;
        if !street.room || self.rows.iter().any(near) {
            return;
        }
        let (low, under) = (street.low, street.under);
        let columns = street.feet.map(|at| Pier {
            at,
            along: way,
            size: [COLUMN_M; 2],
            bottom: self.ground.height_at(at),
            top: low,
            shape: Shape::Column,
        });
        self.out.extend(columns);
        self.out.push(Pier {
            at,
            along: way,
            size: [COLUMN_M, 2. * half],
            bottom: low,
            top: under,
            shape: Shape::Beam,
        });
        let blocks = street.blocks.iter().filter(|(_, high, _)| *high > 0.05);
        self.out.extend(blocks.map(|&(at, high, wide)| Pier {
            at,
            along: way,
            size: [COLUMN_M, wide],
            bottom: under,
            top: under + high,
            shape: Shape::Column,
        }));
        self.rows.push(street.frame);
    }

    /// The streets every so many metres along a stretch, from its end on where `back`; none where there is none like that.
    fn streets(
        &self,
        (run, covered): &Sunken,
        (back, step): (bool, f64),
        water: Option<&Areas>,
    ) -> impl Iterator<Item = Option<Street>> {
        let mut gone = 0.;
        let count = run.len();
        (0..count).flat_map(move |n| {
            let k = if back { run.end - 1 - n } else { run.start + n };
            let edge = &self.edges[k];
            let own = edge.way();
            let long = length(own);
            let mut places = vec![];
            while gone < long {
                places.push(if back { 1. - gone / long } else { gone / long });
                gone += step;
            }
            gone -= long;
            places.into_iter().map(move |t| {
                let from = edge.ends[0];
                let at = [from[0] + t * own[0], from[1] + t * own[1]];
                let deep = *covered || edge.top(t) < self.ground.height_at(at) - DEEP_M;
                let half = (self.decks[edge.deck].half, *covered);
                deep.then(|| self.street(at, own.map(|v| v / long), half, water))
                    .flatten()
            })
        })
    }

    /// Stands rails on rows of frames where they run along above a street whose very middle is a trench with lanes, and on
    /// beyond it as far as the trench goes on as a tunnel and the street above it stays the same.
    pub(super) fn rows(&mut self, sunken: &[Sunken], water: Option<&Areas>) {
        for trench in sunken.iter().filter(|(_, covered)| !covered) {
            // (most have no such street above them, or one that has its row by another of its lanes, which a look every so
            // often tells)
            let near = |street: &Street| {
                let at = street.frame.at;
                let mut rows = self.rows.iter();
                rows.any(|row| length([row.at[0] - at[0], row.at[1] - at[1]]) < EVERY_M)
            };
            let some: Vec<_> = self.streets(trench, (false, EVERY_M), water).collect();
            if some.iter().flatten().all(near) {
                continue;
            }
            let streets = self.streets(trench, (false, STEP_M), water).flatten();
            let streets: Vec<_> = streets.filter(|street| street.room).collect();
            if (streets.len() as f64) * STEP_M < LONG_M {
                continue;
            }
            streets.into_iter().for_each(|street| self.frame(street));
            for back in [true, false] {
                self.beyond(trench, back, sunken, water);
            }
        }
    }

    /// Goes on with a row from one end of its trench along the tunnels that begin there.
    fn beyond(&mut self, trench: &Sunken, back: bool, sunken: &[Sunken], water: Option<&Areas>) {
        let end = |placer: &Self, (run, _): &Sunken, first: bool| {
            if first {
                placer.edges[run.start].ends[0]
            } else {
                placer.edges[run.end - 1].ends[1]
            }
        };
        let mut without = 0.;
        let mut been = vec![];
        let mut at = end(self, trench, back);
        loop {
            let near = |placer: &Self, tunnel: &Sunken, first: bool| {
                let own = end(placer, tunnel, first);
                length([own[0] - at[0], own[1] - at[1]]) < 1.
            };
            let next = sunken.iter().enumerate().find(|(n, tunnel)| {
                tunnel.1
                    && !been.contains(n)
                    && (near(self, tunnel, true) || near(self, tunnel, false))
            });
            let Some((n, tunnel)) = next else { return };
            let from = near(self, tunnel, true);
            been.push(n);
            let streets: Vec<_> = self.streets(tunnel, (!from, STEP_M), water).collect();
            for street in streets {
                let room = street.as_ref().is_some_and(|street| street.room);
                without = if room { 0. } else { without + STEP_M };
                if let Some(street) = street {
                    self.frame(street);
                }
                if without >= EVERY_M {
                    return;
                }
            }
            at = end(self, tunnel, !from);
        }
    }
}
