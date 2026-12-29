//! Columns that stand on the line between two carriageways whose drawn edges leave no strip, and what
//! they keep off.
use super::{ACROSS_ALL_M, CELL_M, CLEAR_M, Doubt, LEAST_M, Placer, dot, rows, square};
use crate::{lines::length, net::P};
use std::collections::HashMap;

/// How wide such a column is, how far the edges overlap there at most, how far into the lanes of a ramp one stands, how
/// narrow a carriageway is that still gives way to it (the bed of a track is narrower), and how much of the deck reaches
/// beyond it at least.
pub(super) const WIDE_M: f64 = 1.5;
const OVERLAP_M: f64 = 1.5;
pub(super) const DEEP_M: f64 = 0.8;
pub(super) const NARROW_M: f64 = 6.;
pub(super) const RIM_M: f64 = 0.6;
/// What columns that are looked for keep free before a house.
const DOOR_M: f64 = 2.;

/// How far a place is from the way between two others.
fn off([x, y]: P, a: P, b: P) -> f64 {
    let (way, from) = ([b[0] - a[0], b[1] - a[1]], [x - a[0], y - a[1]]);
    let long = dot(way, way);
    let s = if long > 0. { dot(from, way) / long } else { 0. }.clamp(0., 1.);
    length([s * way[0] - from[0], s * way[1] - from[1]])
}

/// Both ends of an edge of a ribbon on the ground, and half its width.
pub(super) type Piece = (P, P, f64);

/// The ribbons on the ground, by the squares with decks.
pub(super) struct Ribbons {
    pieces: Vec<Piece>,
    squares: HashMap<[i64; 2], Vec<usize>>,
}
impl Ribbons {
    /// `decks`: whether a square has any.
    pub fn new(pieces: &[Piece], decks: impl Fn(&[i64; 2]) -> bool) -> Self {
        let mut out = Self {
            pieces: vec![],
            squares: HashMap::new(),
        };
        for &(a, b, half) in pieces {
            let more = half + ACROSS_ALL_M;
            let low = square([0, 1].map(|c| a[c].min(b[c]) - more));
            let high = square([0, 1].map(|c| a[c].max(b[c]) + more));
            let own = (low[0]..=high[0]).flat_map(|x| (low[1]..=high[1]).map(move |y| [x, y]));
            let own: Vec<_> = own.filter(&decks).collect();
            if !own.is_empty() {
                out.pieces.push((a, b, half));
            }
            for square in own {
                let list = out.squares.entry(square).or_default();
                list.push(out.pieces.len() - 1);
            }
        }
        out
    }

    pub fn near(&self, p: P) -> impl Iterator<Item = &Piece> {
        let own = p.map(|v| (v / CELL_M).floor() as i64);
        let list = self.squares.get(&own).into_iter().flatten();
        list.map(|&k| &self.pieces[k])
    }

    /// How far on in a direction the roadways near a place cross the line through it.
    pub fn crossed(&self, p: P, way: P) -> impl Iterator<Item = f64> {
        self.near(p).filter_map(move |&(a, b, half)| {
            let (from, own) = ([a[0] - p[0], a[1] - p[1]], [b[0] - a[0], b[1] - a[1]]);
            let sin = way[0] * own[1] - way[1] * own[0];
            let share = (from[0] * way[1] - from[1] * way[0]) / sin;
            let across = sin != 0. && sin.abs() >= super::AMID_ACROSS * length(own);
            (half > rows::WALK_M && across && (0. ..=1.).contains(&share))
                .then(|| (from[0] * own[1] - from[1] * own[0]) / sin)
        })
    }

    /// Whether a place lies on a roadway, which is wider than a walk.
    pub fn road(&self, p: P) -> bool {
        self.near(p)
            .any(|&(a, b, half)| half > rows::WALK_M && off(p, a, b) <= half)
    }
}

impl Placer<'_> {
    /// Whether a house stands before what reaches so far around a place.
    pub(super) fn by_house(&self, p: P, half: f64) -> bool {
        let Some(houses) = self.houses else {
            return false;
        };
        (0..16).any(|n| {
            let turn = f64::from(n) * std::f64::consts::PI / 8.;
            [half, half + DOOR_M / 2., half + DOOR_M]
                .iter()
                .any(|far| houses.holds([p[0] + far * turn.cos(), p[1] + far * turn.sin()]))
        })
    }

    /// How far a place lies within the lanes of a ramp or a trench beneath a deck.
    pub(super) fn lanes_reach(&self, p: P, under: f64) -> f64 {
        let edges = self.near(p).iter().map(|&o| &self.edges[o]);
        let ramps = edges
            .filter(|e| self.decks[e.deck].ramp && !self.decks[e.deck].rail)
            .filter(|e| e.tops[0].min(e.tops[1]) < under - 0.3)
            .map(|e| self.decks[e.deck].lanes - e.nearest(p).1);
        ramps.fold(f64::NEG_INFINITY, f64::max)
    }

    /// Where across a deck `[right, left]` that goes `way` the line lies between two carriageways which run along beneath it
    /// and leave no strip: the nearest to its middle on which nothing else lies. `heights`: of the ground and the
    /// underside there.
    pub(super) fn seam(
        &self,
        place: impl Fn(f64) -> P,
        way: P,
        [right, left]: [f64; 2],
        [bottom, under]: [f64; 2],
    ) -> Option<f64> {
        let at = place(0.);
        // how far across a carriageway lies, with half its width; and all that lies there, with whether it runs along
        let (mut ways, mut all) = (vec![], vec![]);
        let mut meets = |a: P, b: P, half: f64| {
            let own = [b[0] - a[0], b[1] - a[1]];
            let cosine = dot(own, way);
            let along = cosine.abs() >= rows::ALONG * length(own);
            let t = dot([at[0] - a[0], at[1] - a[1]], way) / cosine;
            if along && 2. * half >= NARROW_M && (0. ..1.).contains(&t) {
                let there = [a[0] + t * own[0] - at[0], a[1] + t * own[1] - at[1]];
                ways.push((dot(there, [-way[1], way[0]]), half));
            }
            all.push((a, b, half, along && 2. * half >= NARROW_M));
        };
        for &(a, b, half) in self.ribbons.near(at) {
            meets(a, b, half);
        }
        let mut lower = vec![];
        for edge in self.near(at).iter().map(|&o| &self.edges[o]) {
            let deck = &self.decks[edge.deck];
            let top = edge.tops[0].min(edge.tops[1]);
            if top >= under - 0.3 || (!deck.ramp && top <= bottom + 0.3) {
                continue;
            }
            let [a, b] = edge.ends;
            if !(deck.ramp && !deck.rail && deck.half > rows::WALK_M) {
                lower.push((a, b, deck.half, false));
            } else if self.doubt == Doubt::None {
                meets(a, b, deck.half);
            } else if self.doubt < Doubt::All {
                meets(a, b, deck.lanes);
            }
        }
        all.extend(lower);
        ways.sort_by(|a, b| a.0.total_cmp(&b.0));
        let middle = (right + left) / 2.;
        let mut best: Option<f64> = None;
        for pair in ways.windows(2) {
            let (a, b) = (pair[0].0 + pair[0].1, pair[1].0 - pair[1].1);
            let c = (a + b) / 2.;
            if a - b > OVERLAP_M
                || b - a > 2. * CLEAR_M + LEAST_M
                || c < right + RIM_M
                || c > left - RIM_M
                || best.is_some_and(|best| (c - middle).abs() >= (best - middle).abs())
            {
                continue;
            }
            let p = place(c);
            let taken = || {
                all.iter().any(|&(a, b, half, along)| {
                    let keeps = if along {
                        half - OVERLAP_M / 2. - 0.05
                    } else {
                        half + CLEAR_M
                    };
                    off(p, a, b) < keeps
                })
            };
            if !self.by_house(p, WIDE_M / 2.) && !taken() {
                best = Some(c);
            }
        }
        best
    }
}
