//! What the data say of a bridge beside its lines: how it is built and where its supports stand, as the
//! viewer's `arches.js` draws it.
//!
//! A bridge of arches gets its body here: a low one side walls with a row of openings and thick piers, a high
//! one ribs with posts up to the deck. Where supports are mapped the piers stand there. On a flat map there is
//! none of it, for without the ground nobody knows how high a deck stands.
use crate::{
    net::{P, between, hypot, midway, round},
    piers::{Edge, Placer, dot, square},
    rules::arches as rule,
    water::Areas,
};
use std::collections::{HashMap, HashSet};

/// The codes of the format for what a bridge is built as.
const ARCH: i32 = 1;
const HUMPBACK: i32 = 2;
pub(crate) const BEAM: i32 = 3;
const SUSPENSION: i32 = 5;
const CABLE: i32 = 6;
const MASONRY: i32 = 7;
const STEEL: i32 = 8;
/// Between the places along a bridge that are looked at.
const STEP_M: f64 = 2.5;
/// From the edge of a deck a mapped support is still its own, and a line that runs beside a part of the bridge.
const BESIDE_M: f64 = 3.;

fn is_arch(structure: i32) -> bool {
    matches!(structure, ARCH | HUMPBACK | MASONRY | STEEL)
}
fn hung(structure: i32) -> bool {
    matches!(structure, SUSPENSION | CABLE)
}
fn hypot_of([a, b]: [P; 2]) -> f64 {
    hypot(b[0] - a[0], b[1] - a[1])
}

/// A triangle of a body: its corners (east, north, height) and the way out of the body.
pub(crate) struct Face {
    pub bridge: usize,
    pub at: P,
    pub corners: [[f64; 3]; 3],
    pub out: [f64; 3],
}

/// A place along a bridge.
#[derive(Clone, Debug)]
struct Place {
    edge: usize,
    /// The share of the edge.
    t: f64,
    /// Metres along the bridge.
    s: f64,
    top: f64,
    spot: Spot,
    /// The height of a deck of the same bridge beneath.
    on: Option<f64>,
    /// It belongs to a bridge that has its supports.
    done: bool,
}

/// What a body is laid out by at a place: the way there, the underside of the deck, the ground, how far the
/// deck reaches to the right and the left, and how much higher the undersides of the lines at these edges are, at
/// which the sides of a body end.
#[derive(Clone, Copy, Debug)]
struct Spot {
    at: P,
    way: P,
    under: f64,
    ground: f64,
    right: f64,
    left: f64,
    lifts: [f64; 2],
}
impl Spot {
    fn clear(&self) -> f64 {
        self.under - self.ground
    }
    fn beside(&self, along: f64, across: f64) -> P {
        let ([x, y], [dx, dy]) = (self.at, self.way);
        [x + dx * along - dy * across, y + dy * along + dx * across]
    }
    fn toward(&self, to: &Self, t: f64) -> Self {
        Self {
            at: midway(self.at, to.at, t),
            way: midway(self.way, to.way, t),
            under: between(self.under, to.under, t),
            ground: between(self.ground, to.ground, t),
            right: between(self.right, to.right, t),
            left: between(self.left, to.left, t),
            lifts: [0, 1].map(|k| between(self.lifts[k], to.lifts[k], t)),
        }
    }
}

/// The places along the bridges that have their supports, by squares.
#[derive(Default)]
pub(crate) struct Held(HashMap<[i64; 2], Vec<(Spot, f64)>>);
impl Held {
    fn put(&mut self, place: &Place) {
        let own = self.0.entry(square(place.spot.at)).or_default();
        own.push((place.spot, place.top));
    }
    /// Whether the bridge at a place with its deck at a height has its supports; `more` beyond its edges too.
    pub(crate) fn holds(&self, [x, y]: P, top: f64, more: f64) -> bool {
        let half = crate::piers::CELL_M / 2.;
        let around = [-half, half].map(|ox| [-half, half].map(|oy| square([x + ox, y + oy])));
        let near = around.iter().flatten().filter_map(|key| self.0.get(key));
        near.flatten().any(|(own, high)| {
            let off = [x - own.at[0], y - own.at[1]];
            let across = off[1] * own.way[0] - off[0] * own.way[1];
            (high - top).abs() < 1.
                && dot(off, own.way).abs() < STEP_M
                && across > own.right - more
                && across < own.left + more
        })
    }
}

/// The bodies of the arches, the piers at the mapped supports, and which bridges have their supports by it.
pub(crate) fn bridges(
    placer: &mut Placer,
    runs: &[std::ops::Range<usize>],
    supports: &[P],
    water: Option<&Areas>,
) -> (Held, Vec<Face>) {
    let mut held = Held::default();
    let mut pen = Pen::default();
    let near: HashSet<[i64; 2]> = supports
        .iter()
        .flat_map(|p| {
            let [x, y] = square(*p);
            (-1..=1).flat_map(move |i| (-1..=1).map(move |j| [x + i, y + j]))
        })
        .collect();
    let told: Vec<usize> = (0..runs.len())
        .filter(|&deck| {
            let structure = placer.decks[deck].structure;
            let mut ends = placer.edges[runs[deck].clone()].iter();
            !runs[deck].is_empty()
                && (is_arch(structure)
                    || hung(structure)
                    || !near.is_empty()
                        && ends.any(|e| e.ends.iter().any(|p| near.contains(&square(*p)))))
        })
        .collect();
    let wet = |p: P| water.is_some_and(|water| water.holds(p));
    for (number, chain) in chains(placer, runs, &told).into_iter().enumerate() {
        pen.bridge = number;
        let structure = placer.decks[chain[0].0].structure;
        let mut places = places(placer, runs, &chain);
        for place in &mut places {
            let Spot { at, way, under, .. } = place.spot;
            let ([right, left], thick) = placer.across(place.edge, at, way, place.top);
            (place.spot.right, place.spot.left) = (right, left);
            place.spot.lifts = thick.map(|thick| place.top - thick - under);
            let grounds =
                [right, 0., left].map(|c| placer.ground.height_at(place.spot.beside(0., c)));
            place.spot.ground = grounds.into_iter().fold(f64::INFINITY, f64::min);
            // what runs close beside a body is a part of that bridge
            place.done = held.holds(at, place.top, BESIDE_M);
            place.on = placer.storey(at, way, [f64::NEG_INFINITY, under - 1.]);
        }
        narrowest(&mut places);
        // the supports of this bridge, by the way along it
        let mut own: Vec<usize> = supports
            .iter()
            .filter_map(|p| place_of(&places, *p))
            .collect();
        own.sort_by(|a, b| places[*a].s.total_cmp(&places[*b].s));
        let along = |k: usize| places[own[k]].s;
        let at: Vec<f64> = (0..own.len())
            .filter(|&k| k == 0 || along(k) - along(k - 1) > 4.)
            .map(along)
            .collect();
        if is_arch(structure) {
            places.iter().filter(|p| p.done).for_each(|p| held.put(p));
            for run in runs_of(&places, |p| !p.done && p.on.is_some()) {
                let mut next = run[0].s;
                for place in run {
                    held.put(place);
                    let on = place.on.unwrap_or(place.spot.under);
                    if place.s < next || place.spot.under - on < 1. {
                        continue;
                    }
                    next += rule::STOREY_M;
                    pen.columns(&place.spot, on, place.spot.under);
                }
            }
            let open = |p: &Place| !p.done && p.on.is_none() && p.spot.clear() > rule::LOW_M;
            for run in runs_of(&places, open) {
                let (first, last) = (run[0].s, run[run.len() - 1].s);
                if last - first < rule::LEAST_M {
                    continue;
                }
                let inside = at
                    .iter()
                    .copied()
                    .filter(|s| *s > first + 4. && *s < last - 4.);
                let most = if structure == MASONRY {
                    rule::MASONRY_M
                } else {
                    f64::INFINITY
                };
                // nobody set a second storey on arches of stone; it is looked for over the whole
                // deck and close beside it
                let carries = || {
                    let over = |p: &&Place| {
                        let heights = [p.top + 2., p.top + 20.];
                        let Spot {
                            left, right, way, ..
                        } = p.spot;
                        [0., left, (left + right) / 2., right]
                            .into_iter()
                            .any(|c| placer.storey(p.spot.beside(0., c), way, heights).is_some())
                    };
                    structure != MASONRY && 2 * run.iter().filter(over).count() > run.len()
                };
                Run {
                    places: run,
                    most,
                    steel: structure == STEEL || carries(),
                    wet: &wet,
                    free: &|spot: &Spot| placer.free(spot.at, spot.ground, spot.under),
                }
                .of_steel()
                .arches(inside.collect(), &mut pen);
                run.iter().for_each(|p| held.put(p));
            }
            continue;
        }
        let mut has = vec![false; places.len()];
        if !at.is_empty() {
            let gaps = gaps(&at);
            let usual = gaps.get(gaps.len() >> 1).copied().unwrap_or(60.);
            for place in own.iter().map(|&k| &places[k]) {
                if at.contains(&place.s) && !place.done {
                    placer.put(place.edge, place.t, wet(place.spot.at), 3., [false, true]);
                }
            }
            for (has, Place { s: own, .. }) in has.iter_mut().zip(&places) {
                *has = at.iter().enumerate().any(|(i, s)| {
                    *own > s - usual && *own < s + usual
                        || at
                            .get(i + 1)
                            .is_some_and(|next| own > s && own < next && next - s < 2.5 * usual)
                });
            }
        }
        for (place, has) in places.iter().zip(has).filter(|(place, _)| !place.done) {
            if has {
                held.put(place);
            }
            if hung(structure) && wet(place.spot.at) {
                held.put(place);
            }
        }
    }
    (held, pen.faces)
}

/// The ways between places one after another, the shortest first.
fn gaps(at: &[f64]) -> Vec<f64> {
    let mut out: Vec<f64> = at.windows(2).map(|w| w[1] - w[0]).collect();
    out.sort_by(f64::total_cmp);
    out
}

/// An end of a deck: where it is, how high, and the way out of the deck there.
struct End {
    deck: usize,
    last: bool,
    at: P,
    top: f64,
    out: P,
}
impl End {
    fn of(edges: &[Edge], run: &std::ops::Range<usize>, deck: usize, last: bool) -> End {
        let edge = &edges[if last { run.end - 1 } else { run.start }];
        let way = edge.way();
        let by = if last { 1. } else { -1. } / hypot(way[0], way[1]);
        End {
            deck,
            last,
            at: edge.ends[usize::from(last)],
            top: edge.tops[usize::from(last)],
            out: way.map(|v| v * by),
        }
    }
}

/// The decks that go on from one another, the longest and widest first: each with whether it runs backward.
fn chains(
    placer: &Placer,
    runs: &[std::ops::Range<usize>],
    told: &[usize],
) -> Vec<Vec<(usize, bool)>> {
    let edges = &placer.edges;
    let end = |deck: usize, last: bool| End::of(edges, &runs[deck], deck, last);
    let key = |p: P| p.map(|v| round(v / 2.) as i64);
    let mut ends: HashMap<[i64; 2], Vec<End>> = HashMap::new();
    for &deck in told {
        for last in [false, true] {
            let own = end(deck, last);
            ends.entry(key(own.at)).or_default().push(own);
        }
    }
    let arch = |deck: usize| is_arch(placer.decks[deck].structure);
    let mut used = vec![false; runs.len()];
    let next = |used: &[bool], deck: usize, last: bool| {
        let from = end(deck, last);
        let mut best: Option<(f64, &End)> = None;
        for to in ends.get(&key(from.at)).into_iter().flatten() {
            if used[to.deck]
                || arch(to.deck) != arch(deck)
                || hypot_of([from.at, to.at]) > 0.6
                || (to.top - from.top).abs() > 0.8
            {
                continue;
            }
            let cosine = -dot(to.out, from.out);
            if cosine > 0.8 && best.is_none_or(|(most, _)| cosine > most + 1e-6) {
                best = Some((cosine, to));
            }
        }
        best.map(|(_, to)| (to.deck, to.last))
    };
    let mut order: Vec<(f64, P, usize)> = told
        .iter()
        .map(|&deck| {
            let own = &edges[runs[deck].clone()];
            let long = own.iter().fold(0., |sum, e| sum + hypot_of(e.ends));
            (long * placer.decks[deck].half, own[0].ends[0], deck)
        })
        .collect();
    order.sort_by(|a, b| {
        let by = |k: usize| a.1[k].total_cmp(&b.1[k]);
        b.0.total_cmp(&a.0).then(by(0)).then(by(1))
    });
    let mut out = vec![];
    for (_, _, first) in order {
        if used[first] {
            continue;
        }
        used[first] = true;
        let mut chain = std::collections::VecDeque::from([(first, false)]);
        for ahead in [true, false] {
            let (mut deck, mut last) = (first, ahead);
            while let Some((to, at)) = next(&used, deck, last) {
                used[to] = true;
                if ahead {
                    chain.push_back((to, at));
                } else {
                    chain.push_front((to, !at));
                }
                (deck, last) = (to, !at);
            }
        }
        out.push(Vec::from(chain));
    }
    out
}

/// Places along a chain, `STEP_M` apart at most.
fn places(placer: &Placer, runs: &[std::ops::Range<usize>], chain: &[(usize, bool)]) -> Vec<Place> {
    let mut out: Vec<Place> = vec![];
    let mut s = 0.;
    for &(deck, back) in chain {
        let thick = placer.decks[deck].thick;
        let run = runs[deck].clone();
        let numbers: Vec<usize> = if back {
            run.rev().collect()
        } else {
            run.collect()
        };
        for edge in numbers {
            let own = &placer.edges[edge];
            let [from, to] = [usize::from(back), usize::from(!back)];
            let (a, b) = (own.ends[from], own.ends[to]);
            let way = [b[0] - a[0], b[1] - a[1]];
            let long = hypot(way[0], way[1]);
            let n = (long / STEP_M).ceil().max(1.);
            for i in usize::from(!out.is_empty())..=n as usize {
                let t = i as f64 / n;
                let top = between(own.tops[from], own.tops[to], t);
                out.push(Place {
                    edge,
                    t: if back { 1. - t } else { t },
                    s: s + t * long,
                    top,
                    spot: Spot {
                        at: [a[0] + t * way[0], a[1] + t * way[1]],
                        way: way.map(|v| v / long),
                        under: top - thick,
                        ground: 0.,
                        right: 0.,
                        left: 0.,
                        lifts: [0.; 2],
                    },
                    on: None,
                    done: false,
                });
            }
            s += long;
        }
    }
    out
}

/// The place along a bridge a support stands at; none where it is not under this deck.
fn place_of(places: &[Place], p: P) -> Option<usize> {
    let mut best = None;
    let mut least = f64::INFINITY;
    for (k, place) in places.iter().enumerate() {
        let far = hypot_of([place.spot.at, p]);
        if far < least {
            (best, least) = (Some(k), far);
        }
    }
    best.filter(|&k| {
        let own = &places[k].spot;
        let off = [p[0] - own.at[0], p[1] - own.at[1]];
        let across = off[1] * own.way[0] - off[0] * own.way[1];
        across > own.right - BESIDE_M
            && across < own.left + BESIDE_M
            && dot(off, own.way).abs() < STEP_M + 1.
    })
}

/// A body is nowhere wider than the narrowest of its deck a little before and after.
fn narrowest(places: &mut [Place]) {
    let wide: Vec<(f64, [f64; 2])> = places
        .iter()
        .map(|p| (p.s, [p.spot.right, p.spot.left]))
        .collect();
    for (i, place) in places.iter_mut().enumerate() {
        let s = place.s;
        let near = |other: &&(f64, [f64; 2])| (other.0 - s).abs() < 6.;
        let before = wide[..i].iter().rev().take_while(near);
        for (_, [right, left]) in before.chain(wide[i + 1..].iter().take_while(near)) {
            place.spot.right = place.spot.right.max(*right);
            place.spot.left = place.spot.left.min(*left);
        }
    }
}

/// The places one after another of which all are such.
fn runs_of(places: &[Place], such: impl Fn(&Place) -> bool) -> Vec<&[Place]> {
    let runs = places.chunk_by(|a, b| such(a) == such(b));
    runs.filter(|run| such(&run[0])).collect()
}

/// Puts the faces of bodies.
#[derive(Default)]
struct Pen {
    faces: Vec<Face>,
    bridge: usize,
}

/// A cross-section of a body: where, its lower and its upper height.
type Section = (Spot, [f64; 2]);

impl Pen {
    fn quad(&mut self, at: P, [a, b, c, d]: [[f64; 3]; 4], out: [f64; 3]) {
        for corners in [[a, b, c], [b, d, c]] {
            self.faces.push(Face {
                bridge: self.bridge,
                at,
                corners,
                out,
            });
        }
    }

    /// A body along a line of cross-sections, `part` as wide as its deck: two sides, two ends, the face below and,
    /// with `above`, the one above.
    fn band(&mut self, list: &[Section], part: f64, above: bool) {
        let row = |(spot, [low, high]): &Section| {
            [(spot.left, spot.lifts[1]), (spot.right, spot.lifts[0])].map(|(across, lift)| {
                let [x, y] = spot.beside(0., across * part);
                let high = if part == 1. { high + lift } else { *high };
                [[x, y, *low], [x, y, high]]
            })
        };
        for pair in list.windows(2) {
            let [(a, [low, high]), (b, [low_b, high_b])] = [&pair[0], &pair[1]];
            let [[al, au], [bl, bu]] = [&pair[0], &pair[1]].map(row);
            let (at, [dx, dy]) = (a.at, a.way);
            let long = dot([b.at[0] - a.at[0], b.at[1] - a.at[1]], a.way);
            self.quad(at, [al[0], al[1], bl[0], bl[1]], [-dy, dx, 0.]);
            self.quad(at, [au[0], au[1], bu[0], bu[1]], [dy, -dx, 0.]);
            let down = low_b - low;
            self.quad(
                at,
                [al[0], au[0], bl[0], bu[0]],
                [dx * down, dy * down, -long],
            );
            if above {
                let up = high_b - high;
                self.quad(at, [al[1], au[1], bl[1], bu[1]], [-dx * up, -dy * up, long]);
            }
        }
        for (section, sign) in [(list.first(), -1.), (list.last(), 1.)] {
            let Some(section) = section else { continue };
            let [left, right] = row(section);
            let [dx, dy] = section.0.way.map(|v| v * sign);
            self.quad(
                section.0.at,
                [left[0], left[1], right[0], right[1]],
                [dx, dy, 0.],
            );
        }
    }

    /// Two square columns at a place, one beneath either side of the deck.
    fn columns(&mut self, spot: &Spot, low: f64, high: f64) {
        for by in [0.7 * spot.left, 0.7 * spot.right] {
            let sides = [-0.4, 0.4].map(|along| {
                let own = Spot {
                    at: spot.beside(along, by),
                    left: 0.4,
                    right: -0.4,
                    lifts: [0.; 2],
                    ..*spot
                };
                (own, [low, high])
            });
            self.band(&sides, 1., false);
        }
    }

    /// The pointed ends of a pier in the water, against the stream and with it.
    fn cutwaters(&mut self, spot: &Spot, half: f64, [low, high]: [f64; 2]) {
        for c in [spot.left, spot.right] {
            let side = if c < 0. { -1. } else { 1. };
            let nose = c + side * (half + 0.8).min(4.);
            let rows = [(-half, c), (0., nose), (half, c)].map(|(along, across)| {
                let [x, y] = spot.beside(along, across);
                [[x, y, low], [x, y, high]]
            });
            let [dx, dy] = spot.way;
            for (pair, sign) in rows.windows(2).zip([-1., 1.]) {
                // to the side, and as much along as the face is turned
                let turn = sign * (nose - c).abs() / half;
                let out = [-dy * side + dx * turn, dx * side + dy * turn, 0.];
                self.quad(
                    spot.at,
                    [pair[0][0], pair[0][1], pair[1][0], pair[1][1]],
                    out,
                );
            }
            self.faces.push(Face {
                bridge: self.bridge,
                at: spot.at,
                corners: rows.map(|row| row[1]),
                out: [0., 0., 1.],
            });
        }
    }
}

/// Some places of a bridge one after another beneath which arches stand.
struct Run<'a> {
    places: &'a [Place],
    /// The longest an arch may be where no supports are mapped.
    most: f64,
    steel: bool,
    wet: &'a dyn Fn(P) -> bool,
    /// Whether a pier may stand there.
    free: &'a dyn Fn(&Spot) -> bool,
}

impl Run<'_> {
    /// The places in the water.
    fn wet(&self) -> Vec<&[Place]> {
        runs_of(self.places, |p| (self.wet)(p.spot.at))
    }

    /// How high the deck stands over most of the way between two places.
    fn high(&self, a: f64, b: f64) -> f64 {
        let within = self.places.iter().filter(|p| p.s >= a && p.s <= b);
        let mut all: Vec<f64> = within.map(|p| p.spot.clear()).collect();
        all.sort_by(f64::total_cmp);
        let at = (0.85 * all.len() as f64) as usize;
        all.get(at).copied().unwrap_or(0.)
    }

    /// The same, of steel where it is high over water wider than an arch.
    fn of_steel(mut self) -> Self {
        let high = self.high(self.places[0].s, self.places[self.places.len() - 1].s);
        let wide = |w: &&[Place]| w[w.len() - 1].s - w[0].s;
        let river = self.wet().iter().map(wide).fold(0., f64::max);
        self.steel |=
            self.most == f64::INFINITY && high > rule::HIGH_M && river > 1.5 * rule::SPAN * high;
        self
    }

    fn on(&self, s: f64) -> Spot {
        let last = self.places.len() - 1;
        let found = self.places.iter().position(|p| p.s >= s);
        let i = found.map_or(last, |i| i.max(1));
        let (p, q) = (&self.places[i - 1], &self.places[i]);
        let long = if q.s == p.s { 1. } else { q.s - p.s };
        p.spot.toward(&q.spot, ((s - p.s) / long).clamp(0., 1.))
    }

    /// How long an arch is between two places, by how high the deck stands over most of the way.
    fn span(&self, a: f64, b: f64) -> f64 {
        let by = if self.steel { rule::STEEL } else { rule::SPAN };
        (by * self.high(a, b)).min(self.most).max(rule::LEAST_M)
    }

    /// Where the piers stand: at both ends, at the mapped supports `mapped` and between them where the way is long.
    fn piers(&self, mapped: Vec<f64>) -> Vec<f64> {
        let (first, last) = (self.places[0].s, self.places[self.places.len() - 1].s);
        let gaps = gaps(&mapped);
        let usual = (gaps.len() > 1).then(|| gaps[gaps.len() >> 1]);
        let mut at = mapped;
        // a high bridge crosses a river of about the length of its arch from bank to bank
        let whole = self.span(first, last);
        if at.is_empty()
            && whole > rule::OPEN_M
            && let [river] = self.wet()[..]
        {
            let (a, b) = (river[0].s, river[river.len() - 1].s);
            if b - a < 1.5 * whole {
                at = vec![a - 2., b + 2.];
                at.retain(|s| *s > first + 8. && *s < last - 8.);
            }
        }
        at.insert(0, first);
        at.push(last);
        let mut out = vec![first];
        for pair in at.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            let (long, span) = (b - a, self.span(a, b));
            // the mapped ones say how long the arches are, and may be only some of them
            let n = match usual {
                Some(usual) if long < 2.2 * span.max(usual) => 1.,
                Some(usual) => round(long / usual),
                None => round(long / span).max(1.),
            };
            let mut k = 1.;
            while k < n {
                let s = a + long * k / n;
                // beside a street, a track or a house, else none there
                let mut off = 0.;
                while off < 0.25 * long / n {
                    let found = [s - off, s + off]
                        .into_iter()
                        .find(|s| (self.free)(&self.on(*s)));
                    if let Some(s) = found {
                        out.push(s);
                        break;
                    }
                    off += 1.5;
                }
                k += 1.;
            }
            out.push(b);
        }
        out
    }

    fn slab(&self, s: f64, along: f64, heights: [f64; 2], pen: &mut Pen) {
        let sides = [s - along / 2., s + along / 2.].map(|s| (self.on(s), heights));
        pen.band(&sides, 0.9, false);
    }

    fn arches(&self, mapped: Vec<f64>, pen: &mut Pen) {
        let (first, last) = (self.places[0].s, self.places[self.places.len() - 1].s);
        let piers = self.piers(mapped);
        let spans: Vec<f64> = piers.windows(2).map(|w| w[1] - w[0]).collect();
        let open = self.steel || spans.iter().any(|w| *w > rule::OPEN_M);
        // half the thickness of a pier, by the shorter arch beside it
        let thick: Vec<f64> = (0..piers.len())
            .map(|i| {
                let of = |i: Option<usize>| i.and_then(|i| spans.get(i)).copied();
                let sides = [of(i.checked_sub(1)), of(Some(i))].into_iter().flatten();
                let w = sides.fold(f64::INFINITY, f64::min);
                let half = if open {
                    (0.03 * w).clamp(1., 2.5)
                } else {
                    (0.09 * w).clamp(0.6, 3.)
                };
                let inner = i > 0 && i + 1 < piers.len();
                if inner || self.on(piers[i]).clear() > 3. {
                    half
                } else {
                    0.2
                }
            })
            .collect();
        // of the arches with side walls, which follow one another
        let mut wall: Vec<Section> = vec![];
        for (i, (&s, &half)) in piers.iter().zip(&thick).enumerate() {
            let spot = self.on(s);
            let foot = spot.ground - 1.;
            let is_last = i == spans.len();
            if open {
                let middle = s.min(last - half).max(first + half);
                self.slab(middle, 2. * half, [foot, spot.under], pen);
            } else {
                let from = if i > 0 { s - half } else { s };
                let to = if is_last { s } else { s + half };
                for s in [from, to] {
                    let own = self.on(s);
                    wall.push((own, [own.ground - 1., own.under]));
                }
                if i > 0 && !is_last && (self.wet)(spot.at) {
                    pen.cutwaters(&spot, half, [foot, spot.ground + 0.45 * spot.clear()]);
                }
            }
            if is_last {
                break;
            }
            let (a, b) = (s + half, piers[i + 1] - thick[i + 1]);
            let w = b - a;
            if w < 1. {
                continue;
            }
            let middle = self.on((a + b) / 2.);
            let lowest = [self.on(a).ground, self.on(b).ground, middle.ground];
            let clear = middle.under - lowest.into_iter().fold(f64::INFINITY, f64::min);
            if open {
                self.rib([a, b], clear, pen);
                continue;
            }
            let crown = (0.03 * w).clamp(0.3, 1.2);
            let rise = (w / 2.).min(0.9 * (clear - crown));
            let ways = (0..=14).map(|k| -(std::f64::consts::PI * f64::from(k) / 14.).cos());
            let share = |u: f64| 1. - (1. - u * u).sqrt();
            let rise = self.above_water([a, b], rise, crown, ways.clone().map(|u| (u, share(u))));
            wall.extend(ways.map(|u| {
                let own = self.on(a + w * (u + 1.) / 2.);
                (own, [own.under - crown - rise * share(u), own.under])
            }));
        }
        if !wall.is_empty() {
            pen.band(&wall, 1., false);
        }
    }

    /// The rise of an arch `thick` at its top whose opening is nowhere below the water, not even at the lower end of
    /// a deck that climbs. `ways`: from -1 to 1 along the arch, and the share of the rise it is lower there.
    fn above_water(
        &self,
        [a, b]: [f64; 2],
        rise: f64,
        thick: f64,
        ways: impl Iterator<Item = (f64, f64)>,
    ) -> f64 {
        ways.filter(|(_, share)| *share > 0.)
            .fold(rise, |rise, (u, share)| {
                let own = self.on(a + (b - a) * (u + 1.) / 2.);
                if (self.wet)(own.at) {
                    rise.min((own.clear() - thick).max(0.) / share)
                } else {
                    rise
                }
            })
    }

    /// An arch from pier to pier as a rib, with columns on it up to the deck.
    fn rib(&self, [a, b]: [f64; 2], clear: f64, pen: &mut Pen) {
        let w = b - a;
        let rib = (0.025 * w).clamp(0.8, 3.);
        let ways = (0..=24).map(|k| 2. * f64::from(k) / 24. - 1.);
        let ways = ways.map(|u| (u, u * u));
        let rise = self.above_water([a, b], (w / 2.).min(clear - rib - 1.), rib, ways);
        let low = |own: &Spot, u: f64| own.under - rib - rise * u * u;
        let sections: Vec<Section> = (0..=24)
            .map(|k| {
                let u = 2. * f64::from(k) / 24. - 1.;
                let own = self.on(a + w * f64::from(k) / 24.);
                let low = low(&own, u);
                (own, [low, low + rib])
            })
            .collect();
        pen.band(&sections, 0.8, true);
        let posts = round(w / (w / 14.).clamp(4., 12.));
        let mut k = 1.;
        while k < posts {
            let own = self.on(a + w * k / posts);
            let from = low(&own, 2. * k / posts - 1.) + rib - 0.2;
            if own.under - from.max(own.ground) > 1. {
                pen.columns(&own, from, own.under);
            }
            k += 1.;
        }
    }
}
