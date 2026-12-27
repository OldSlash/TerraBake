//! Where the piers of the decks stand.
//!
//! A bridge has one row of them for all its lines: the decks that touch at one height are one body, whose
//! widest line places them, in the middle of the whole. Over water they stand at the banks and on islands,
//! and where the way between two of these is longer than the longest span at equal parts of it; on land at a
//! fixed step. None stands on a road, walk or railway beneath, on the ground or on a lower deck: it comes to
//! stand beside it, narrower or as two columns, or is left out. What the data say of a bridge goes before all
//! this (`arches`).
use crate::{
    arches::{self, Face, Held},
    drape::Ground,
    lines::{Clearance, length},
    net::{P, between, midway},
    rules,
    water::Areas,
};
use std::collections::HashMap;

/// The longest span over water, and that over a water wider than `WIDE_M`, which bridges cross on many piers.
const SPAN_ROAD_M: f64 = 90.;
const SPAN_RAIL_M: f64 = 60.;
const SPAN_LIGHT_M: f64 = 45.;
const SPAN_FAR_M: f64 = 45.;
const WIDE_M: f64 = 300.;
/// Of the width of the whole deck, what a pier has on land and in the water.
const ACROSS: f64 = 0.4;
const ACROSS_WET: f64 = 0.7;
/// The least a pier is wide, and one that has little room beside a road.
const LEAST_M: f64 = 2.;
const LEAST_BESIDE_M: f64 = 1.2;
/// Two decks nearer than this are one body, if their tops differ by no more than `LEVEL_M`.
const TOUCH_M: f64 = 0.8;
const LEVEL_M: f64 = 0.6;
/// The least cosine between lines that run side by side.
const ALONG: f64 = 0.97;
/// A pier keeps so far from the edge of a road beneath.
pub(crate) const CLEAR_M: f64 = 0.8;
/// The squares of the grid of the decks, and how far from its edge a line of the same whole deck is found.
pub(crate) const CELL_M: f64 = 40.;
const ACROSS_ALL_M: f64 = 16.;
/// Beside a deck columns of the storey above still stand on it.
const STOREY_M: f64 = 4.;
/// The steps along a deck and to the shore, and the farthest one looks for it.
const WET_STEP_M: f64 = 2.5;
const FAR_STEP_M: f64 = 5.;
const FARTHEST_M: f64 = 1500.;

/// A stretch of a line on a bridge.
pub struct Deck {
    pub places: Vec<P>,
    /// The top at every place.
    pub tops: Vec<f64>,
    pub thick: f64,
    pub half: f64,
    pub rail: bool,
    pub light: bool,
    /// How far from either end another deck lies in its place, which has its own piers.
    pub bare: [f64; 2],
    /// What it is built as, a code of the format.
    pub structure: i32,
}
impl Deck {
    fn spacing(&self) -> f64 {
        match (self.rail, self.light) {
            (true, _) => rules::PIER_SPACING_RAIL_M,
            (_, true) => rules::PIER_SPACING_LIGHT_M,
            _ => rules::PIER_SPACING_ROAD_M,
        }
    }
    fn span(&self) -> f64 {
        match (self.rail, self.light) {
            (true, _) => SPAN_RAIL_M,
            (_, true) => SPAN_LIGHT_M,
            _ => SPAN_ROAD_M,
        }
    }
}

/// A pier under a deck.
pub struct Pier {
    pub at: P,
    /// Along the deck, of length 1.
    pub along: P,
    /// Metres along and across the deck.
    pub size: [f64; 2],
    pub bottom: f64,
    pub top: f64,
}

/// An edge of a deck.
pub(crate) struct Edge {
    pub ends: [P; 2],
    pub tops: [f64; 2],
    deck: usize,
}
impl Edge {
    pub fn way(&self) -> P {
        let [a, b] = self.ends;
        [b[0] - a[0], b[1] - a[1]]
    }
    fn top(&self, t: f64) -> f64 {
        self.tops[0] + t * (self.tops[1] - self.tops[0])
    }
}

pub(crate) fn square(p: P) -> [i64; 2] {
    p.map(|v| (v / CELL_M).floor() as i64)
}
pub(crate) fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

pub(crate) struct Placer<'a> {
    pub decks: &'a [Deck],
    pub edges: Vec<Edge>,
    squares: HashMap<[i64; 2], Vec<usize>>,
    pub ground: &'a Ground,
    ways: &'a Clearance,
    houses: Option<&'a Areas>,
    /// Where a bridge has its supports already.
    held: Option<Held>,
    placed: HashMap<[i64; 2], Vec<(P, f64)>>,
    out: Vec<Pier>,
}

/// What stands on a map beside its ways.
pub(crate) struct Around<'a> {
    /// What lies on the ground, wider by `CLEAR_M`.
    pub ways: &'a Clearance,
    pub ground: &'a Ground,
    pub water: Option<&'a Areas>,
    pub houses: Option<&'a Areas>,
    /// The mapped supports of bridges.
    pub supports: &'a [P],
}

/// The piers under the decks, and the bodies of the bridges of arches.
pub(crate) fn piers(decks: &[Deck], around: &Around) -> (Vec<Pier>, Vec<Face>) {
    let &Around {
        ways,
        ground,
        water,
        houses,
        supports,
    } = around;
    let mut edges = vec![];
    let mut runs = vec![];
    for (deck, own) in decks.iter().enumerate() {
        let from = edges.len();
        for (ends, tops) in own.places.windows(2).zip(own.tops.windows(2)) {
            let edge = Edge {
                ends: [ends[0], ends[1]],
                tops: [tops[0], tops[1]],
                deck,
            };
            if length(edge.way()) >= 1e-6 {
                edges.push(edge);
            }
        }
        runs.push(from..edges.len());
    }
    let mut squares: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
    for (k, edge) in edges.iter().enumerate() {
        let more = decks[edge.deck].half + ACROSS_ALL_M;
        let [a, b] = edge.ends;
        let low = square([0, 1].map(|c| a[c].min(b[c]) - more));
        let high = square([0, 1].map(|c| a[c].max(b[c]) + more));
        for x in low[0]..=high[0] {
            for y in low[1]..=high[1] {
                squares.entry([x, y]).or_default().push(k);
            }
        }
    }
    let mut placer = Placer {
        decks,
        edges,
        squares,
        ground,
        ways,
        houses,
        held: None,
        placed: HashMap::new(),
        out: vec![],
    };
    let mut bodies = vec![];
    if !ground.flat() {
        let (held, faces) = arches::bridges(&mut placer, &runs, supports, water);
        placer.held = Some(held);
        bodies = faces;
    }
    if let Some(water) = water {
        for k in 0..placer.edges.len() {
            placer.over_water(k, water);
        }
    }
    // where the stretch before ends, and how far beyond it the next pier is due
    let mut on: Option<(P, f64)> = None;
    for (deck, run) in decks.iter().zip(runs) {
        if run.is_empty() {
            continue;
        }
        let (from, to) = (
            placer.edges[run.start].ends[0],
            placer.edges[run.end - 1].ends[1],
        );
        // the steps go on where a line does
        let goes = on.filter(|(end, _)| length([from[0] - end[0], from[1] - end[1]]) < 0.01);
        let next = goes.map(|on| on.1);
        on = Some((to, placer.at_steps(deck, run, water, next)));
    }
    (placer.out, bodies)
}

impl Placer<'_> {
    fn near(&self, p: P) -> &[usize] {
        self.squares.get(&square(p)).map_or(&[], Vec::as_slice)
    }

    /// The whole deck at a place of one of its lines, that goes `way`: how far it reaches to the right and the
    /// left and how thick the lines at these edges are, or none where another of its lines places the piers.
    /// `leads`: that is asked.
    fn whole(
        &self,
        k: usize,
        at: P,
        [dx, dy]: P,
        top: f64,
        leads: bool,
    ) -> Option<([f64; 2], [f64; 2])> {
        let own = self.edges[k].deck;
        let half = self.decks[own].half;
        let mut others = vec![];
        for edge in self.near(at).iter().map(|&o| &self.edges[o]) {
            if edge.deck == own {
                continue;
            }
            let way = edge.way();
            let long = length(way);
            let cosine = dot(way, [dx, dy]) / long;
            if cosine.abs() < ALONG {
                continue;
            }
            let from = edge.ends[0];
            let t = ((at[0] - from[0]) * dx + (at[1] - from[1]) * dy) / (cosine * long);
            if !(-1e-3..=1.001).contains(&t) || (edge.top(t) - top).abs() > LEVEL_M {
                continue;
            }
            let there = [from[0] + t * way[0] - at[0], from[1] + t * way[1] - at[1]];
            let across = dot(there, [-dy, dx]);
            // what begins or ends right there is the same line before or after
            if !(1e-3..=0.999).contains(&t) && across.abs() < 0.1 {
                continue;
            }
            let beside = &self.decks[edge.deck];
            others.push((across, beside.half, beside.thick));
        }
        others.sort_by(|a, b| a.0.abs().total_cmp(&b.0.abs()).then(a.0.total_cmp(&b.0)));
        let east = if dx > 1e-6 || (dx > -1e-6 && dy > 0.) {
            1.
        } else {
            -1.
        };
        let [mut right, mut left] = [-half, half];
        let mut thick = [self.decks[own].thick; 2];
        loop {
            let mut more = false;
            let mut rest = vec![];
            for other in std::mem::take(&mut others) {
                let (c, h, own) = other;
                if c - h > left + TOUCH_M || c + h < right - TOUCH_M {
                    rest.push(other);
                    continue;
                }
                // the widest line leads, of two alike the one to the left as one looks east
                if leads && (h > half + 0.05 || (h > half - 0.05 && c * east > 0.)) {
                    return None;
                }
                if c + h > left {
                    (left, thick[1]) = (c + h, own);
                }
                if c - h < right {
                    (right, thick[0]) = (c - h, own);
                }
                more = true;
            }
            others = rest;
            if !more {
                return Some(([right, left], thick));
            }
        }
    }

    /// How far the whole deck reaches to the right and the left at a place of any of its lines, and how thick the
    /// lines at these edges are.
    pub fn across(&self, k: usize, at: P, way: P, top: f64) -> ([f64; 2], [f64; 2]) {
        let own = &self.decks[self.edges[k].deck];
        let whole = self.whole(k, at, way, top, false);
        whole.unwrap_or(([-own.half, own.half], [own.thick; 2]))
    }

    /// The height of the highest deck that runs along at a place between two heights, if there is one.
    pub fn storey(&self, at: P, along: P, [low, most]: [f64; 2]) -> Option<f64> {
        let mut high: Option<f64> = None;
        for edge in self.near(at).iter().map(|&o| &self.edges[o]) {
            let (way, from) = (edge.way(), edge.ends[0]);
            let long = length(way);
            let off = [at[0] - from[0], at[1] - from[1]];
            let t = dot(off, way) / long / long;
            let across = (off[0] * way[1] - off[1] * way[0]).abs();
            if dot(way, along).abs() < ALONG * long
                || !(0. ..=1.).contains(&t)
                || across > (self.decks[edge.deck].half + STOREY_M) * long
            {
                continue;
            }
            let top = edge.top(t);
            if top > low && top < most && high.is_none_or(|high| top > high) {
                high = Some(top);
            }
        }
        high
    }

    /// Whether a pier of the same deck stands less than `reach` along it.
    fn beside(&self, at: P, way: P, top: f64, reach: f64, wide: f64) -> bool {
        let far = reach.max(wide);
        let low = square(at.map(|v| v - far));
        let high = square(at.map(|v| v + far));
        (low[0]..=high[0]).any(|x| {
            (low[1]..=high[1]).any(|y| {
                self.placed.get(&[x, y]).is_some_and(|list| {
                    list.iter().any(|(p, high)| {
                        let off = [p[0] - at[0], p[1] - at[1]];
                        (high - top).abs() < 1.5
                            && dot(off, way).abs() < reach
                            && dot(off, [-way[1], way[0]]).abs() < wide
                    })
                })
            })
        })
    }

    /// Whether nothing lies at a place between the ground and the underside of a deck.
    pub fn free(&self, p: P, bottom: f64, under: f64) -> bool {
        !self.ways.covers(p)
            && !self.houses.is_some_and(|houses| houses.holds(p))
            && !self.near(p).iter().any(|&o| {
                let edge = &self.edges[o];
                if edge.tops[0].min(edge.tops[1]) > under - 0.3 {
                    return false;
                }
                let (way, from) = (edge.way(), edge.ends[0]);
                let s = (dot([p[0] - from[0], p[1] - from[1]], way) / dot(way, way)).clamp(0., 1.);
                let high = edge.top(s);
                let off = [from[0] + s * way[0] - p[0], from[1] + s * way[1] - p[1]];
                high < under - 0.3
                    && high > bottom + 0.3
                    && length(off) < self.decks[edge.deck].half + CLEAR_M
            })
    }

    /// Puts what fits under the whole deck at a place of an edge: a pier in the middle, one beside what lies
    /// there, two columns, or nothing. True where none is wanted there or one was put. `leads`: only where that
    /// line places the piers of its deck.
    pub fn put(&mut self, k: usize, t: f64, wet: bool, least: f64, leads: bool) -> bool {
        let edge = &self.edges[k];
        let way = edge.way();
        let long = length(way);
        let way = way.map(|v| v / long);
        let at = midway(edge.ends[0], edge.ends[1], t);
        let top = between(edge.tops[0], edge.tops[1], t);
        let own = &self.decks[edge.deck];
        let under = top - own.thick;
        let bottom = self.ground.height_at(at);
        let held = self.held.as_ref();
        if under - bottom <= rules::PIER_MIN_M || held.is_some_and(|held| held.holds(at, top, 0.3))
        {
            return true;
        }
        let Some(([right, left], _)) = self.whole(k, at, way, top, leads) else {
            return true;
        };
        let width = left - right;
        if self.beside(at, way, top, least, width) {
            return true;
        }
        // the free stretches across
        let place = |c: f64| [at[0] - way[1] * c, at[1] + way[0] * c];
        let count = ((width - 0.6) / 0.5 + 0.5).floor().max(2.) as usize;
        let across = |i: usize| right + 0.3 + (width - 0.6) * i as f64 / count as f64;
        let open: Vec<bool> = (0..=count)
            .map(|i| self.free(place(across(i)), bottom, under))
            .collect();
        let part = if wet { ACROSS_WET } else { ACROSS };
        let want = width.min(LEAST_M.max(part * width));
        let middle = (left + right) / 2.;
        let mut fits = vec![];
        let mut from = 0;
        for run in open.chunk_by(|a, b| a == b) {
            let to = from + run.len();
            if run[0] {
                let (a, b) = (across(from), across(to - 1));
                let low = a.max((middle - want / 2.).min(b - want));
                let high = b.min((middle + want / 2.).max(a + want));
                if high - low >= LEAST_BESIDE_M {
                    fits.push((low, high));
                }
            }
            from = to;
        }
        let near = fits
            .iter()
            .find(|(a, b)| ((a + b) / 2. - middle).abs() <= width / 5.);
        let stand = match (near, fits.first(), fits.last()) {
            (Some((a, b)), ..) => vec![((a + b) / 2., b - a)],
            // a column on either side of what lies in the middle
            (None, Some(first), Some(last)) if fits.len() > 1 => vec![
                (
                    ((first.0 + first.1) / 2.).min(first.0 + 1.),
                    LEAST_M.min(first.1 - first.0),
                ),
                (
                    ((last.0 + last.1) / 2.).max(last.1 - 1.),
                    LEAST_M.min(last.1 - last.0),
                ),
            ],
            _ => return false,
        };
        let along = if own.rail {
            rules::PIER_ALONG_RAIL_M
        } else {
            rules::PIER_ALONG_ROAD_M
        };
        self.out.extend(stand.into_iter().map(|(c, across)| Pier {
            at: place(c),
            along: way,
            size: [along, across],
            bottom,
            top: under,
        }));
        self.placed.entry(square(at)).or_default().push((at, top));
        true
    }

    /// The piers at the banks of the water an edge lies over, and between them where that is far.
    fn over_water(&mut self, k: usize, water: &Areas) {
        let edge = &self.edges[k];
        let (way, from) = (edge.way(), edge.ends[0]);
        let long = length(way);
        let way = way.map(|v| v / long);
        let most = self.decks[edge.deck].span();
        let place = |s: f64| [from[0] + s * way[0], from[1] + s * way[1]];
        let count = (long / WET_STEP_M).ceil().max(1.) as usize;
        let at = |i: usize| long * i as f64 / count as f64;
        let wet: Vec<bool> = (0..=count).map(|i| water.holds(place(at(i)))).collect();
        // how far it is from a place to the shore, straight on
        let shore = |p: P, sign: f64| {
            let mut s = FAR_STEP_M;
            while s <= FARTHEST_M {
                if !water.holds([p[0] + sign * s * way[0], p[1] + sign * s * way[1]]) {
                    return s;
                }
                s += FAR_STEP_M;
            }
            f64::INFINITY
        };
        let share = |i: usize| i as f64 / count as f64;
        let mut start = 0;
        for i in 0..=count + 1 {
            let here = i <= count && wet[i];
            let before = i > 0 && wet[i - 1];
            if before && !here && i <= count {
                self.put(k, share(i), false, 6., true);
            }
            if i > 0 && !before && here {
                self.put(k, share(i - 1), false, 6., true);
            }
            if here && !before {
                start = i;
            }
            if !before || here {
                continue;
            }
            // the way over the water, straight on beyond this edge
            let (a, b) = (at(start), at(i - 1));
            let back = if start > 0 { 0. } else { shore(place(0.), -1.) };
            let on = if i <= count { 0. } else { shore(place(b), 1.) };
            let wide = back + b - a + on;
            let begun = if back.is_finite() { back } else { 0. };
            let most = if wide > WIDE_M { SPAN_FAR_M } else { most };
            let span = if wide.is_finite() {
                wide / (wide / most).ceil()
            } else {
                most
            };
            let end = begun + b - a + if on > 0. { 1e-6 } else { -1. };
            let mut n = ((begun + 1e-6) / span).ceil();
            while n * span < end {
                if n > 0. {
                    self.put(k, (a + n * span - begun) / long, true, 6., true);
                }
                n += 1.;
            }
        }
    }

    /// The piers of a deck at the multiples of its step on land, the first `next` metres along it or else its step; how far beyond
    /// its end the next one is due.
    fn at_steps(
        &mut self,
        deck: &Deck,
        run: std::ops::Range<usize>,
        water: Option<&Areas>,
        next: Option<f64>,
    ) -> f64 {
        let usual = deck.spacing();
        // a high beam bridge has them farther apart, and each is looked for a little farther on too
        let clear = |k: usize| {
            let Edge {
                ends: [a, b], tops, ..
            } = &self.edges[k];
            let middle = [(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.];
            (tops[0] + tops[1]) / 2. - deck.thick - self.ground.height_at(middle)
        };
        let spacing = if deck.structure == arches::BEAM && !self.ground.flat() {
            let high = run.clone().map(clear).fold(0., f64::max);
            usual.max(rules::arches::BEAM * high)
        } else {
            usual
        };
        let mut next = next.unwrap_or(spacing);
        let farther: &[f64] = if spacing > usual {
            &[0., 4., -4., 8., -8., 12., -12.]
        } else {
            &[0.]
        };
        let [least, last] = deck.bare;
        // where another deck lies in the place of an end that is cut, that one has its own piers
        let whole = || run.clone().map(|k| length(self.edges[k].way()));
        let most = if last > 0. {
            whole().fold(0., |sum, v| sum + v) - last
        } else {
            f64::INFINITY
        };
        let mut walked = 0.;
        for k in run {
            let long = length(self.edges[k].way());
            while next <= walked + long {
                let due = next;
                next += spacing;
                if (least > 0. && due <= least + 1.) || due >= most - 1. {
                    continue;
                }
                let t = (due - walked) / long;
                let [a, b] = self.edges[k].ends;
                if water.is_some_and(|water| water.holds(midway(a, b, t))) {
                    continue;
                }
                for more in farther {
                    let t = t + more / long;
                    if (0. ..=1.).contains(&t) && self.put(k, t, false, spacing / 2., true) {
                        break;
                    }
                }
            }
            walked += long;
        }
        next - walked
    }
}
