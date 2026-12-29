//! Where the piers of the decks stand.
//!
//! A bridge has one row of them for all its lines: the decks that touch at one height are one body, whose
//! widest line places them, in the middle of the whole. Over water they stand at the banks and on islands,
//! and where the way between two of these is longer than the longest span at equal parts of it; on land at a
//! fixed step. None stands on a road, walk or railway beneath, on the ground, in a trench, on a ramp or on a
//! lower deck: it comes to stand beside it, narrower or as two columns, on the line between two carriageways, over a ramp
//! or a trench also a little farther along, or is left out. Under a deck wider than itself it has a head out to both
//! edges. Where a deck would hang long one is looked for farther along, and the width of the ramp or the trench is held in
//! doubt (`Placer::hold`). Rails above a street whose middle is a trench stand on a row of frames (`rows`). What the
//! data say of a bridge goes before all this (`arches`).
use crate::{
    arches::{self, Face, Held},
    drape::Ground,
    lines::{Clearance, length},
    net::{P, between, midway},
    rules,
    water::Areas,
};
use std::{collections::HashMap, ops::Range};

mod rows;
mod seams;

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
/// A pier keeps so far from the edge of a road beneath, and from that of a raised walk, which often runs right beside the
/// columns of a railway.
pub(crate) const CLEAR_M: f64 = 0.8;
const CLOSE_M: f64 = 0.2;
/// The squares of the grid of the decks, and how far from its edge a line of the same whole deck is found.
pub(crate) const CELL_M: f64 = 40.;
/// How far from the line of a deck houses are asked for: the columns of a frame stand behind the kerbs of its street.
pub(crate) const AROUND_M: f64 = 40.;
const ACROSS_ALL_M: f64 = 16.;
/// How far along its deck a pier is looked for where it has no room: under a high beam bridge, and under a road and any
/// other over a ramp or a trench.
const FARTHER_BEAM: &[f64] = &[4., -4., 8., -8., 12., -12.];
const FARTHER_ROAD: &[f64] = &[4., -4., 8., -8.];
const FARTHER: &[f64] = &[4., -4.];
/// How long a road or rails may hang between two supports before one is looked for that stands off its middle or in a ramp,
/// the steps in which one is looked for along them, and how far along.
const HANG_M: f64 = 60.;
const LOOK_M: f64 = 4.;
const NEXT_M: [f64; 5] = [0., 6., -6., 12., -12.];
/// How far the roads on both sides of an island in a crossing are from it, and the least sine between them and the deck.
const AMID_M: f64 = 15.;
const AMID_ACROSS: f64 = 0.5;
/// How far the tops of tracks side by side may differ that stand on one column.
const SHARED_M: f64 = 3.2;
/// Rails above a street stand on single columns as far apart as those of a road, a viaduct on its own ground on as many as
/// their own step says: on how many places at the wider step to either side it is looked whether a street runs beneath, how
/// long such rails may hang, for one column missing in the row is seen, and how far to either side the columns of tracks
/// side by side stand at the same places.
const STREET_SIDES: usize = 2;
const ROW_HANG_M: f64 = 50.;
const ROW_WIDE_M: f64 = 10.;
/// The head of a pier on land, out to both edges of the deck: how high it is, how high at least, how much room it leaves
/// above a roadway, how much wider than the pier it is at least, and the steps in which it is looked for to either side.
const HEAD_M: f64 = 1.2;
const HEAD_LEAST_M: f64 = 0.5;
const HEAD_ROOM_M: f64 = 4.5;
const HEAD_WIDER_M: f64 = 0.6;
const HEAD_STEP_M: f64 = 1.;
/// Beside a deck columns of the storey above still stand on it.
const STOREY_M: f64 = 4.;
/// The steps along a deck and to the shore, and the farthest one looks for it.
const WET_STEP_M: f64 = 2.5;
const FAR_STEP_M: f64 = 5.;
const FARTHEST_M: f64 = 1500.;

/// A stretch of a line on a bridge, or of a ramp or a trench, which has no piers and keeps those of others off, or of the
/// tunnel (`covered`) a trench goes on as, which does not.
pub struct Deck {
    pub ramp: bool,
    pub covered: bool,
    pub places: Vec<P>,
    /// The top at every place.
    pub tops: Vec<f64>,
    pub thick: f64,
    pub half: f64,
    /// Half the width its class has, or its own where that is less; 0 for the outline of the surface of a crossing, which columns
    /// keep off and no head ends at.
    pub lanes: f64,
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

/// What a pier is: a column, whose foot and top lie on what is below and above, a head under its deck, or the beam of a
/// frame, which reaches beyond that.
#[derive(Clone, Copy, PartialEq)]
pub enum Shape {
    Column,
    Head,
    Beam,
}

/// A pier under a deck, the head of one or the beam of a frame.
pub struct Pier {
    pub at: P,
    /// Along the deck, of length 1.
    pub along: P,
    /// Metres along and across the deck.
    pub size: [f64; 2],
    pub bottom: f64,
    pub top: f64,
    pub shape: Shape,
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
    /// The share of it that lies nearest to a place, and how far that is from it.
    fn nearest(&self, p: P) -> (f64, f64) {
        let (way, from) = (self.way(), self.ends[0]);
        let s = (dot([p[0] - from[0], p[1] - from[1]], way) / dot(way, way)).clamp(0., 1.);
        let off = [from[0] + s * way[0] - p[0], from[1] + s * way[1] - p[1]];
        (s, length(off))
    }
}

/// A place in tenths of a metre.
fn tenths(p: P) -> [i64; 2] {
    p.map(|v| (10. * v + 0.5).floor() as i64)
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
    /// The edges of every deck, none of a ramp.
    runs: Vec<Range<usize>>,
    /// The edges of the tunnels, by the same squares.
    tunnels: HashMap<[i64; 2], Vec<usize>>,
    /// The ribbons on the ground as wide as they are.
    ribbons: seams::Ribbons,
    /// The rows of frames that stand.
    rows: Vec<rows::Frame>,
    /// The first and the last edge of every deck by the place where it begins or ends, in tenths of a metre, and which way
    /// it goes on from there.
    ends: HashMap<[i64; 2], Vec<(usize, bool)>>,
    doubt: Doubt,
    /// Whether a column may stand off the middle of its deck.
    lean: bool,
    /// The places without a pier under a road or rails.
    without: Vec<Place>,
    out: Vec<Pier>,
}

/// How wide a ramp or a trench is held to be.
#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Doubt {
    /// As it is drawn.
    None,
    /// As the lanes of its class are, with their edge given up to a column.
    Edge,
    /// Not at all.
    All,
}

/// A place of an edge where a pier is due.
struct Place {
    edge: usize,
    share: f64,
    wet: bool,
    at: P,
    /// Whether it is one of a row of columns above a street.
    row: bool,
    /// How far the nearer of the two supports is, if the deck hangs too long between them, and how long it does.
    far: Option<f64>,
    hangs: f64,
}

/// What stands on a map beside its ways.
pub(crate) struct Around<'a> {
    /// What lies on the ground, wider by `CLEAR_M`, and as it is: both ends and half the width.
    pub ways: &'a Clearance,
    pub ribbons: &'a [(P, P, f64)],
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
        ribbons,
        ground,
        water,
        houses,
        supports,
    } = around;
    let mut edges = vec![];
    let mut runs = vec![];
    let mut sunken = vec![];
    for (deck, own) in decks.iter().enumerate() {
        let first = edges.len();
        let from = if own.ramp { usize::MAX } else { first };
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
        // (a ramp has no run of its own)
        runs.push(from.min(edges.len())..edges.len());
        if own.ramp && !own.rail && own.half > rows::WALK_M && edges.len() > first {
            sunken.push((first..edges.len(), own.covered));
        }
    }
    let mut squares: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
    let mut tunnels: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
    for (k, edge) in edges.iter().enumerate() {
        let squares = if decks[edge.deck].covered {
            &mut tunnels
        } else {
            &mut squares
        };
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
    let ribbons = seams::Ribbons::new(ribbons, |own| {
        squares.contains_key(own) || tunnels.contains_key(own)
    });
    let mut placer = Placer {
        decks,
        edges,
        squares,
        tunnels,
        ribbons,
        rows: vec![],
        ground,
        ways,
        houses,
        held: None,
        placed: HashMap::new(),
        ends: HashMap::new(),
        runs,
        doubt: Doubt::None,
        lean: false,
        without: vec![],
        out: vec![],
    };
    for run in placer.runs.iter().filter(|run| !run.is_empty()) {
        let (from, to) = (run.start, run.end - 1);
        let [a, b] = [placer.edges[from].ends[0], placer.edges[to].ends[1]];
        placer.ends.entry(tenths(a)).or_default().push((from, true));
        placer.ends.entry(tenths(b)).or_default().push((to, false));
    }
    let mut bodies = vec![];
    if !ground.flat() {
        let runs = placer.runs.clone();
        let (held, faces) = arches::bridges(&mut placer, &runs, supports, water);
        placer.held = Some(held);
        bodies = faces;
    }
    placer.rows(&sunken, water);
    if let Some(water) = water {
        for k in 0..placer.edges.len() {
            if !placer.decks[placer.edges[k].deck].ramp {
                placer.over_water(k, water);
            }
        }
    }
    // where the stretch before ends, and how far beyond it the next pier is due
    let mut on: Option<(P, f64)> = None;
    for (n, deck) in decks.iter().enumerate() {
        let run = placer.runs[n].clone();
        if run.is_empty() {
            continue;
        }
        let (from, to) = (
            placer.edges[run.start].ends[0],
            placer.edges[run.end - 1].ends[1],
        );
        // the steps go on where a line does
        let goes = on.filter(|(end, _)| length([from[0] - end[0], from[1] - end[1]]) < 0.01);
        let next = placer.at_steps(deck, run, water, goes.map(|on| on.1));
        on = Some((to, next));
    }
    placer.hold(water);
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
            if edge.deck == own || self.decks[edge.deck].ramp {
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
            if self.decks[edge.deck].ramp {
                continue;
            }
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

    /// Whether a pier of a deck no more than `much` higher or lower stands less than `reach` along it and `wide` across.
    fn beside(&self, at: P, way: P, (top, much): (f64, f64), [reach, wide]: [f64; 2]) -> bool {
        let far = reach.max(wide);
        let low = square(at.map(|v| v - far));
        let high = square(at.map(|v| v + far));
        (low[0]..=high[0]).any(|x| {
            (low[1]..=high[1]).any(|y| {
                self.placed.get(&[x, y]).is_some_and(|list| {
                    list.iter().any(|(p, own)| {
                        let off = [p[0] - at[0], p[1] - at[1]];
                        (own - top).abs() < much
                            && dot(off, way).abs() < reach
                            && dot(off, [-way[1], way[0]]).abs() < wide
                    })
                })
            })
        })
    }

    /// Whether what reaches so far along the deck to both sides of a place touches no wall of a house, with a corner either.
    fn clear_of_houses(&self, p: P, along: P) -> bool {
        self.houses.is_none_or(|houses| {
            [1., -1.]
                .iter()
                .all(|side| !houses.holds([0, 1].map(|k| p[k] + side * along[k])))
        })
    }

    /// Whether nothing lies at a place between the ground and the underside of a deck.
    pub fn free(&self, p: P, bottom: f64, under: f64) -> bool {
        !self.ways.covers(p) && self.clear(p, bottom, under)
    }

    /// The same but for the ribbons on the ground.
    fn clear(&self, p: P, bottom: f64, under: f64) -> bool {
        !self.houses.is_some_and(|houses| houses.holds(p))
            && !self.near(p).iter().any(|&o| {
                let edge = &self.edges[o];
                if edge.tops[0].min(edge.tops[1]) > under - 0.3 {
                    return false;
                }
                let (s, off) = edge.nearest(p);
                let high = edge.top(s);
                let deck = &self.decks[edge.deck];
                // (no column stands in a track)
                let half = match (deck.ramp, self.doubt) {
                    (true, Doubt::Edge | Doubt::All) if !deck.rail => return false,
                    (true, Doubt::Edge | Doubt::All) => deck.lanes,
                    _ => deck.half,
                };
                let clear = if deck.light && !deck.ramp {
                    CLOSE_M
                } else {
                    CLEAR_M
                };
                high < under - 0.3 && (high > bottom + 0.3 || deck.ramp) && off < half + clear
            })
    }

    /// How high the highest deck or ramp at a place is whose top is lower than `most`, and how low the underside of the
    /// decks above.
    fn between(&self, p: P, most: f64) -> [f64; 2] {
        let mut out = [f64::NEG_INFINITY, f64::INFINITY];
        for edge in self.near(p).iter().map(|&o| &self.edges[o]) {
            let deck = &self.decks[edge.deck];
            let (s, off) = edge.nearest(p);
            let high = edge.top(s);
            if off >= deck.half || deck.lanes == 0. {
                continue;
            }
            if high < most {
                out[0] = out[0].max(high);
            } else if !deck.ramp {
                out[1] = out[1].min(high - deck.thick);
            }
        }
        out
    }

    /// The head of the columns that stand across a deck between two places: its top, its height and from where to where it
    /// reaches, out to both edges of the deck or as far as no line of it lies lower and room is left above what passes
    /// beneath.
    fn head(
        &self,
        place: impl Fn(f64) -> P,
        [right, left]: [f64; 2],
        [first, last]: [f64; 2],
        [bottom, under]: [f64; 2],
    ) -> Option<(f64, f64, [f64; 2])> {
        let (mut top, mut room) = (under, bottom + (under - bottom) * 2. / 3.);
        let mut over = |c: f64| {
            let p = place(c.min(left - 0.01).max(right + 0.01));
            let [below, above] = self.between(p, under - 0.3);
            let ground = if self.ways.covers(p) {
                self.ground.height_at(p)
            } else {
                f64::NEG_INFINITY
            };
            let low = room.max(HEAD_ROOM_M + below.max(ground));
            let high = top.min(above);
            let fits = high >= under - LEVEL_M && high - low >= HEAD_LEAST_M;
            if fits {
                (top, room) = (high, low);
            }
            fits
        };
        let mut c = first;
        while c < last + 1. {
            if !over(c.min(last)) {
                return None;
            }
            c += 1.;
        }
        let (mut from, mut to) = (first, last);
        while from > right && over(right.max(from - HEAD_STEP_M)) {
            from = right.max(from - HEAD_STEP_M);
        }
        while to < left && over(left.min(to + HEAD_STEP_M)) {
            to = left.min(to + HEAD_STEP_M);
        }
        (to - from >= last - first + HEAD_WIDER_M)
            .then(|| (top, HEAD_M.min(top - room), [from, to]))
    }

    /// Whether a ramp or a trench runs beneath a deck at a place of an edge, or within `more` beside it.
    fn over_ramp(&self, k: usize, t: f64, more: f64) -> bool {
        let edge = &self.edges[k];
        let own = &self.decks[edge.deck];
        let at = midway(edge.ends[0], edge.ends[1], t);
        let under = edge.top(t) - own.thick;
        self.near(at).iter().any(|&o| {
            let edge = &self.edges[o];
            let ramp = &self.decks[edge.deck];
            let (s, off) = edge.nearest(at);
            ramp.ramp && edge.top(s) < under - 0.3 && off < ramp.half + own.half + more
        })
    }

    /// Where a line on a deck goes on beyond one end of an edge, and whether along the edge it finds there.
    fn goes_on(&self, k: usize, along: bool) -> Option<(usize, bool)> {
        let run = &self.runs[self.edges[k].deck];
        let next = if along { Some(k + 1) } else { k.checked_sub(1) };
        if let Some(next) = next.filter(|next| run.contains(next)) {
            return Some((next, along));
        }
        let end = |k: usize, along: bool| {
            let edge = &self.edges[k];
            (edge.ends[usize::from(along)], edge.tops[usize::from(along)])
        };
        let way = |k: usize, along: bool| {
            let way = self.edges[k].way();
            let long = length(way) * if along { 1. } else { -1. };
            way.map(|v| v / long)
        };
        let ((at, top), own) = (end(k, along), way(k, along));
        let mut most = 0.5;
        let mut best = None;
        for &(o, to) in self.ends.get(&tenths(at)).map_or(&[][..], Vec::as_slice) {
            if o == k || (end(o, !to).1 - top).abs() > LEVEL_M {
                continue;
            }
            let straight = dot(own, way(o, to));
            if straight > most {
                most = straight;
                best = Some((o, to));
            }
        }
        best
    }

    /// Whether a ramp begins at a place.
    fn on_ramp(&self, at: P, top: f64) -> bool {
        self.near(at).iter().any(|&o| {
            let edge = &self.edges[o];
            self.decks[edge.deck].ramp
                && edge.ends.iter().zip(edge.tops).any(|(end, high)| {
                    length([end[0] - at[0], end[1] - at[1]]) < 0.5 && (high - top).abs() < LEVEL_M
                })
        })
    }

    /// How far a deck runs on from a place of an edge, along it or back, to the next support: a pier or an arch, the ground,
    /// or a ramp at its end. No farther than `HANG_M`, nor where nobody knows.
    fn to_support(&self, k: usize, t: f64, along: bool) -> f64 {
        let mut gone = 0.;
        let mut first = true;
        let (mut k, mut along) = (k, along);
        loop {
            let edge = &self.edges[k];
            let own = &self.decks[edge.deck];
            let way = edge.way();
            let long = length(way);
            let ahead = way.map(|v| v / long);
            let sign = if along { 1. } else { -1. };
            let start = match (first, along) {
                (true, _) => t * long,
                (_, true) => 0.,
                _ => long,
            };
            let rest = if along { long - start } else { start };
            let count = (rest / LOOK_M).ceil().max(1.) as usize;
            for i in usize::from(first)..=count {
                let far = gone + rest * i as f64 / count as f64;
                if far >= HANG_M {
                    return HANG_M;
                }
                let s = (start + sign * rest * i as f64 / count as f64) / long;
                let [a, _] = edge.ends;
                let at = [a[0] + s * way[0], a[1] + s * way[1]];
                let top = edge.top(s);
                if top - own.thick - self.ground.height_at(at) <= rules::PIER_MIN_M
                    || self.holds(at, top)
                    || self.beside(at, ahead, (top, SHARED_M), [LOOK_M, own.half + LEAST_M])
                {
                    return far;
                }
            }
            gone += rest;
            first = false;
            match self.goes_on(k, along) {
                Some(next) => (k, along) = next,
                None => break,
            }
        }
        let edge = &self.edges[k];
        let end = usize::from(along);
        if self.on_ramp(edge.ends[end], edge.tops[end]) {
            gone
        } else {
            HANG_M
        }
    }

    /// How far the nearer support of a place is, where its deck hangs too long between two of them, and how long it hangs.
    fn measure(&self, place: &mut Place) {
        let [a, b] = [true, false].map(|along| self.to_support(place.edge, place.share, along));
        let most = if place.row { ROW_HANG_M } else { HANG_M };
        place.far = (a + b > most).then(|| a.min(b));
        place.hangs = a + b;
    }

    /// How far on along a way the nearest pier stands of a line beside a place, less than half a step away.
    fn alongside(&self, at: P, way: P, top: f64) -> Option<f64> {
        let reach = (rules::PIER_SPACING_ROAD_M / 2.).max(ROW_WIDE_M);
        let low = square(at.map(|v| v - reach));
        let high = square(at.map(|v| v + reach));
        let squares = (low[0]..=high[0]).flat_map(|x| (low[1]..=high[1]).map(move |y| [x, y]));
        let piers = squares.flat_map(|key| self.placed.get(&key).into_iter().flatten());
        let mut nearest: Option<f64> = None;
        for &(pier, own) in piers {
            let off = [pier[0] - at[0], pier[1] - at[1]];
            let along = dot(off, way);
            if (own - top).abs() < SHARED_M
                && along.abs() < rules::PIER_SPACING_ROAD_M / 2.
                && dot(off, [-way[1], way[0]]).abs() < ROW_WIDE_M
                && nearest.is_none_or(|nearest| along.abs() < nearest.abs())
            {
                nearest = Some(along);
            }
        }
        nearest
    }

    /// Whether rails run along above a street at a place: one of its carriageways reaches beneath the whole deck there.
    fn over_street(&self, k: usize, t: f64) -> bool {
        let edge = &self.edges[k];
        let deck = &self.decks[edge.deck];
        let way = edge.way();
        let long = length(way);
        let way = way.map(|v| v / long);
        let at = midway(edge.ends[0], edge.ends[1], t);
        let Some(([right, left], _)) = self.whole(k, at, way, edge.top(t), false) else {
            return false;
        };
        let meets = |a: P, b: P, half: f64| {
            let road = [b[0] - a[0], b[1] - a[1]];
            let cosine = dot(road, way);
            let s = dot([at[0] - a[0], at[1] - a[1]], way) / cosine;
            let off = [a[0] + s * road[0] - at[0], a[1] + s * road[1] - at[1]];
            let c = dot(off, [-way[1], way[0]]);
            2. * half >= seams::NARROW_M
                && (0. ..1.).contains(&s)
                && cosine.abs() >= rows::ALONG * length(road)
                && c - half < left
                && c + half > right
        };
        let under = edge.top(t) - deck.thick;
        let sunken = || {
            self.near(at).iter().map(|&o| &self.edges[o]).any(|o| {
                let below = &self.decks[o.deck];
                let low = o.tops[0].min(o.tops[1]) < under - 0.3;
                below.ramp && !below.rail && low && meets(o.ends[0], o.ends[1], below.half)
            })
        };
        let mut roads = self.ribbons.near(at);
        roads.any(|&(a, b, half)| meets(a, b, half)) || sunken()
    }

    /// At which of the places at the step of a road along a stretch of rails a street runs beneath them, and how long
    /// it is.
    fn streets_beneath(&self, run: &Range<usize>) -> (Vec<bool>, f64) {
        let lengths: Vec<_> = run.clone().map(|k| length(self.edges[k].way())).collect();
        let long = lengths.iter().sum::<f64>();
        let count = (long / rules::PIER_SPACING_ROAD_M).round().max(1.) as usize;
        let (mut k, mut gone) = (0, 0.);
        let beneath = (0..count).map(|i| {
            let at = (i as f64 + 0.5) * long / count as f64;
            while k + 1 < lengths.len() && at > gone + lengths[k] {
                gone += lengths[k];
                k += 1;
            }
            self.over_street(run.start + k, ((at - gone) / lengths[k]).min(1.))
        });
        (beneath.collect(), long)
    }

    /// Whether a bridge or a row of frames holds a deck at a place already.
    fn holds(&self, at: P, top: f64) -> bool {
        let held = self.held.as_ref();
        held.is_some_and(|held| held.holds(at, top, 0.3)) || self.in_row(at, top)
    }

    /// The place so many metres farther along a deck, or back, as far as it goes on.
    fn onward(&self, k: usize, t: f64, more: f64) -> Option<(usize, f64)> {
        let (mut k, mut along) = (k, more >= 0.);
        let (mut at, mut rest) = (t, more.abs());
        loop {
            let long = length(self.edges[k].way());
            let left = if along { 1. - at } else { at } * long;
            if rest <= left {
                let sign = if along { 1. } else { -1. };
                return Some((k, at + sign * rest / long));
            }
            rest -= left;
            (k, along) = self.goes_on(k, along)?;
            at = if along { 0. } else { 1. };
        }
    }

    /// Whether a place is an island in the middle of a crossing: a road crosses beneath the deck before it and another
    /// behind it.
    fn amid(&self, k: usize, t: f64) -> bool {
        let edge = &self.edges[k];
        let way = edge.way();
        let long = length(way);
        let way = way.map(|v| v / long);
        let sides = self
            .ribbons
            .crossed(midway(edge.ends[0], edge.ends[1], t), way);
        let near = |s: &f64| s.abs() <= AMID_M;
        let (back, on): (Vec<f64>, Vec<f64>) = sides.filter(near).partition(|&s| s < 0.);
        !back.is_empty() && !on.is_empty()
    }

    /// As `put` at a place that is as wet as the one it was looked for from, but not near a support that stands already, for
    /// another helps little there.
    fn put_near(&mut self, (k, t): (usize, f64), wet: bool, water: Option<&Areas>) -> bool {
        let edge = &self.edges[k];
        let own = &self.decks[edge.deck];
        let at = midway(edge.ends[0], edge.ends[1], t);
        let reach = if own.rail {
            own.spacing()
        } else {
            own.spacing() / 2.
        };
        water.is_some_and(|water| water.holds(at)) == wet
            && !self.pier_near(k, t, reach)
            && self.put(k, t, wet, 0., [true, false])
    }

    /// Whether a pier stands so near along a deck, its own or that of a line beside it.
    fn pier_near(&self, k: usize, t: f64, reach: f64) -> bool {
        let edge = &self.edges[k];
        let (way, at) = (edge.way(), midway(edge.ends[0], edge.ends[1], t));
        let long = length(way);
        let wide = self.decks[edge.deck].half + LEAST_M;
        let top = (edge.top(t), SHARED_M);
        self.beside(at, way.map(|v| v / long), top, [reach, wide])
    }

    /// Where a deck would hang long a pier stands a little farther along, else off the middle of the deck. Above a ramp or
    /// a trench the width of that is what to doubt then, for the file often gives a ramp that of the whole street: a pier
    /// stands beside the lanes its class has or at their edge, or where that has no room either as if nothing ran beneath.
    /// The place farthest from any support comes first, and no more of them than it takes.
    fn hold(&mut self, water: Option<&Areas>) {
        let mut open = std::mem::take(&mut self.without);
        if open.is_empty() {
            return;
        }
        for place in &mut open {
            self.measure(place);
        }
        // the farthest first, of those as far the one farther south-west
        let order = |(n, place): (usize, &Place)| {
            let far = (1e4 * place.far? + 0.5).floor();
            Some((far, -0.6 * place.at[0] - 0.8 * place.at[1], n))
        };
        loop {
            let all = open.iter().enumerate().filter_map(order);
            let first = all.max_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
            let Some((.., n)) = first else { return };
            open[n].far = None;
            let (k, t, wet, at) = (open[n].edge, open[n].share, open[n].wet, open[n].at);
            // (for one that is missing in a row alone none stands in a ramp, and in its lanes only for a long gap)
            let (hangs, row) = (open[n].hangs, open[n].row);
            let ramp = hangs > HANG_M && self.over_ramp(k, t, CLEAR_M);
            let all = hangs > if row { 1.5 * HANG_M } else { HANG_M };
            let mut next: Vec<_> = NEXT_M
                .iter()
                .filter_map(|&more| self.onward(k, t, more))
                .collect();
            // (most spans pass over a crossing whole, so an island in the middle of one comes last)
            next.sort_by_cached_key(|&(k, t)| self.amid(k, t));
            let near = |placer: &mut Self| next.iter().any(|&at| placer.put_near(at, wet, water));
            // on the middle at any of the places first, then off it, then with the ramp in doubt
            let doubts: &[Doubt] = match (ramp, all) {
                (true, true) => &[Doubt::None, Doubt::Edge, Doubt::All],
                (true, _) => &[Doubt::None, Doubt::Edge],
                _ => &[Doubt::None],
            };
            let stands = doubts.iter().any(|&doubt| {
                self.doubt = doubt;
                [false, true].iter().any(|&lean| {
                    self.lean = lean;
                    match doubt {
                        Doubt::All => self.put(k, t, wet, 0., [true, true]),
                        _ => near(self),
                    }
                })
            });
            (self.doubt, self.lean) = (Doubt::None, false);
            if !stands {
                continue;
            }
            for place in &mut open {
                let off = [place.at[0] - at[0], place.at[1] - at[1]];
                if place.far.is_some() && length(off) < HANG_M + NEXT_M[3] {
                    self.measure(place);
                }
            }
        }
    }

    /// Puts what fits under the whole deck at a place of an edge: a pier in the middle, one beside what lies
    /// there, two columns, or nothing. True where none is wanted there or one was put. `leads`: only where that
    /// line places the piers of its deck; `led`: what to say where another line does.
    pub fn put(
        &mut self,
        k: usize,
        t: f64,
        wet: bool,
        least: f64,
        [leads, led]: [bool; 2],
    ) -> bool {
        let edge = &self.edges[k];
        let way = edge.way();
        let long = length(way);
        let way = way.map(|v| v / long);
        let at = midway(edge.ends[0], edge.ends[1], t);
        let top = between(edge.tops[0], edge.tops[1], t);
        let own = &self.decks[edge.deck];
        let under = top - own.thick;
        let bottom = self.ground.height_at(at);
        if under - bottom <= rules::PIER_MIN_M || self.holds(at, top) {
            return true;
        }
        let Some(([right, left], _)) = self.whole(k, at, way, top, leads) else {
            return led;
        };
        let width = left - right;
        if least > 0. && self.beside(at, way, (top, 1.5), [least, width]) {
            return true;
        }
        // the free stretches across
        let place = |c: f64| [at[0] - way[1] * c, at[1] + way[0] * c];
        let count = ((width - 0.6) / 0.5 + 0.5).floor().max(2.) as usize;
        let across = |i: usize| right + 0.3 + (width - 0.6) * i as f64 / count as f64;
        let along = if own.rail {
            rules::PIER_ALONG_RAIL_M
        } else {
            rules::PIER_ALONG_ROAD_M
        };
        let open: Vec<bool> = (0..=count)
            .map(|i| {
                let p = place(across(i));
                self.free(p, bottom, under)
                    && self.clear_of_houses(p, way.map(|v| v * (along / 2.)))
            })
            .collect();
        if self.doubt == Doubt::Edge {
            // where a column reaches least into the lanes
            let mut best = (None, seams::DEEP_M);
            for c in (0..=count).filter(|&i| open[i]).map(across) {
                if c < right + seams::RIM_M || c > left - seams::RIM_M {
                    continue;
                }
                let deep = self.lanes_reach(place(c), under);
                if deep < best.1 && !self.by_house(place(c), seams::WIDE_M / 2.) {
                    best = (Some(c), deep);
                }
            }
            let Some(c) = best.0 else { return false };
            self.stand(k, t, wet || !leads, &[(c, seams::WIDE_M)], [right, left]);
            return true;
        }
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
            (_, first, _) => {
                let seam = if wet || !leads || own.light {
                    None
                } else {
                    self.seam(place, way, [right, left], [bottom, under])
                };
                let off = first.filter(|(a, b)| {
                    self.lean && !self.by_house(place((a + b) / 2.), (b - a) / 2.)
                });
                match (seam, off) {
                    (Some(c), _) => vec![(c, seams::WIDE_M)],
                    (None, Some((a, b))) => vec![((a + b) / 2., b - a)],
                    (None, None) => return false,
                }
            }
        };
        self.stand(k, t, wet || !leads, &stand, [right, left]);
        true
    }

    /// Stands columns `(across, wide)` under the whole deck `[right, left]` at a place of an edge, with a head on them that
    /// reaches out to both its edges unless it is to be `plain`.
    fn stand(&mut self, k: usize, t: f64, plain: bool, columns: &[(f64, f64)], deck: [f64; 2]) {
        let edge = &self.edges[k];
        let way = edge.way();
        let long = length(way);
        let way = way.map(|v| v / long);
        let at = midway(edge.ends[0], edge.ends[1], t);
        let (top, own) = (edge.top(t), &self.decks[edge.deck]);
        let (bottom, under) = (self.ground.height_at(at), top - own.thick);
        let place = |c: f64| [at[0] - way[1] * c, at[1] + way[0] * c];
        let along = if own.rail {
            rules::PIER_ALONG_RAIL_M
        } else {
            rules::PIER_ALONG_ROAD_M
        };
        let [first, last] = [columns[0], columns[columns.len() - 1]];
        let ends = [first.0 - first.1 / 2., last.0 + last.1 / 2.];
        let head = if plain || own.light {
            None
        } else {
            self.head(place, deck, ends, [bottom, under])
        };
        let foot = head.map_or(under, |(top, high, _)| top - high);
        self.out.extend(columns.iter().map(|&(c, across)| Pier {
            at: place(c),
            along: way,
            size: [along, across],
            bottom,
            top: foot,
            shape: Shape::Column,
        }));
        self.out.extend(head.map(|(top, _, [from, to])| Pier {
            at: place((from + to) / 2.),
            along: way,
            size: [along, to - from],
            bottom: foot,
            top,
            shape: Shape::Head,
        }));
        self.placed.entry(square(at)).or_default().push((at, top));
    }

    /// As `put` over water, and remembers the place where nothing fits under a road or rails.
    fn put_at(&mut self, k: usize, t: f64, wet: bool) {
        if !self.put(k, t, wet, 6., [true, true]) {
            self.lacks(k, t, wet, false);
        }
    }

    fn lacks(&mut self, k: usize, t: f64, wet: bool, row: bool) {
        let edge = &self.edges[k];
        if !self.decks[edge.deck].light {
            self.without.push(Place {
                edge: k,
                share: t,
                wet,
                at: midway(edge.ends[0], edge.ends[1], t),
                row,
                far: None,
                hangs: 0.,
            });
        }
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
                self.put_at(k, share(i), false);
            }
            if i > 0 && !before && here {
                self.put_at(k, share(i - 1), false);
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
                    self.put_at(k, (a + n * span - begun) / long, true);
                }
                n += 1.;
            }
        }
    }

    /// Whether a deck runs through a house at a place, as far as one would be looked for along it.
    fn within_house(&self, at: P, k: usize) -> bool {
        let way = self.edges[k].way();
        let long = length(way);
        let on = way.map(|v| NEXT_M[3] * v / long);
        self.houses.is_some_and(|houses| {
            let mut places = [-1., 0., 1.].iter();
            places.all(|s| houses.holds([at[0] + s * on[0], at[1] + s * on[1]]))
        })
    }

    /// Puts a pier under rails above a street: at the place of the one beside it, at its own or a little farther along, and
    /// none on an island in the middle of a crossing, over which the rails pass whole.
    fn put_in_row(&mut self, k: usize, t: f64) -> bool {
        let edge = &self.edges[k];
        let way = edge.way();
        let long = length(way);
        let at = midway(edge.ends[0], edge.ends[1], t);
        let least = rules::PIER_SPACING_ROAD_M / 2.;
        let beside = self.alongside(at, way.map(|v| v / long), edge.top(t));
        if let Some((k, t)) = beside.and_then(|more| self.onward(k, t, more))
            && !self.amid(k, t)
        {
            // (off the middle of its own deck sooner than at a place of its own)
            for lean in [false, true] {
                self.lean = lean;
                let stands = self.put(k, t, false, least, [true, false]);
                self.lean = false;
                if stands {
                    return true;
                }
            }
        }
        if !self.amid(k, t) && self.put(k, t, false, least, [true, true]) {
            return true;
        }
        NEXT_M[1..].iter().any(|&more| {
            self.onward(k, t, more).is_some_and(|(k, t)| {
                !self.amid(k, t)
                    && !self.pier_near(k, t, least)
                    && self.put(k, t, false, 0., [true, false])
            })
        })
    }

    /// The piers of a deck at the multiples of its step on land, the first `next` metres along it or else its step; how far
    /// beyond its end the next one is due.
    fn at_steps(
        &mut self,
        deck: &Deck,
        run: Range<usize>,
        water: Option<&Areas>,
        next: Option<f64>,
    ) -> f64 {
        let usual = deck.spacing();
        // a high beam bridge has them farther apart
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
        let few = spacing > usual;
        // rails stand farther apart where they run along above a street
        let (beneath, long) = if deck.rail && !few {
            self.streets_beneath(&run)
        } else {
            (vec![], 1.)
        };
        let row_at = |due: f64| {
            let i = ((due / long * beneath.len() as f64) as usize).min(beneath.len().max(1) - 1);
            let near = i.saturating_sub(STREET_SIDES)..(i + STREET_SIDES + 1).min(beneath.len());
            2 * beneath[near.clone()]
                .iter()
                .filter(|street| **street)
                .count()
                > near.len()
        };
        // the steps go on where a line does; a wide one begins with half of it, for short tracks lie between others
        let mut next = next.unwrap_or(match row_at(0.) {
            true => rules::PIER_SPACING_ROAD_M / 2.,
            false => spacing,
        });
        // a high bridge has few of them, and over a ramp or a trench many would go: each is looked for a little farther on too
        let farther = match few {
            true => FARTHER_BEAM,
            false if spacing > 20. => FARTHER_ROAD,
            false => FARTHER,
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
        // whether the search under hanging decks has the miss before
        let mut left = false;
        for k in run {
            let long = length(self.edges[k].way());
            while next <= walked + long {
                let due = next;
                let row = row_at(due);
                next += if row {
                    rules::PIER_SPACING_ROAD_M
                } else {
                    spacing
                };
                if (least > 0. && due <= least + 1.) || due >= most - 1. {
                    continue;
                }
                let t = (due - walked) / long;
                let [a, b] = self.edges[k].ends;
                if water.is_some_and(|water| water.holds(midway(a, b, t))) {
                    continue;
                }
                if row {
                    if !self.put_in_row(k, t) {
                        let at = midway(a, b, t);
                        if !self.within_house(at, k) {
                            self.lacks(k, t, false, true);
                        }
                    }
                    left = false;
                    continue;
                }
                let mut stands = self.put(k, t, false, spacing / 2., [true, true]);
                let over = !stands && self.over_ramp(k, t, 0.);
                if !stands && (few || over) {
                    stands = farther.iter().any(|more| {
                        let t = t + more / long;
                        (0. ..=1.).contains(&t)
                            && self.put(k, t, false, spacing / 2., [true, !over])
                    });
                }
                // (at the narrow step of rails every other place is enough, for `NEXT_M` reaches the one between)
                let lacks = !stands && !self.within_house(midway(a, b, t), k);
                if lacks && !left {
                    self.lacks(k, t, false, false);
                }
                left = lacks && !left && spacing <= NEXT_M[3];
            }
            walked += long;
        }
        next - walked
    }
}
