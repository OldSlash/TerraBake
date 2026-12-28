//! The banks of what a deck crosses, carried up to the deck: the viewer's `holdBrinks` (`shape.js`). A way that falls
//! steeply over its last metres before a deck goes on level from where it begins to. The end of a bridge is seldom
//! mapped to the metre, and elevation data have no walls but slopes: tied to the ground there the deck would hang down
//! at that end, and the way before it with it.
use super::{Flat, Grid, Sheet, Streets, beneath, settled};
use crate::{
    City,
    net::{self, P, hypot},
    rules::{self, shape as rule},
};
use std::collections::{HashMap, HashSet};

/// So low, in decimetres, lies a bridge that is as low as its road, and the step onto it belongs to the street.
const LOW_DM: f64 = 1.5;

/// Whether an edge between two heights over the ground belongs to the street on it.
pub(super) fn on_ground(ends: [f64; 2], state: &net::State) -> bool {
    let low = |z: &f64| (0. ..=LOW_DM).contains(z);
    !state.tunnel && (ends == [0., 0.] || ends.iter().all(low) && !state.bridge)
}

/// Two places of one number are the same.
fn number(p: P) -> [i64; 2] {
    p.map(|v| (v * 50.).round() as i64)
}

/// Metres between the places of a low bridge the ground is drawn through.
const LOW_STEP_M: f64 = 3.;

/// So low, in decimetres, a ramp is beside its foot, where the ground drawn too high would cover it. No tie
/// hangs on rounding.
const FOOT_DM: f64 = 15. - 1e-5;

/// Where a way on the ground goes on as a deck, the last metres before one of the walks, as `Streets` has the
/// streets, the bridges that lie as low as their road, and places of the feet of ramps with the way to the left edge.
#[derive(Default)]
pub(super) struct Brinks {
    places: Vec<P>,
    walks: Ways,
    pub lows: Ways,
    /// The feet of ramps.
    ramps: Ways,
    feet: Vec<(P, P)>,
}
#[derive(Default)]
pub(super) struct Ways {
    pub places: Vec<P>,
    halves: Vec<f64>,
    ends: Vec<usize>,
}

impl Brinks {
    /// Takes in where a line goes onto a deck, and its low bridges: its points in metres, its heights in decimetres,
    /// its edges, and half their widths.
    pub(super) fn line(
        &mut self,
        points: &[P],
        zs: &[f64],
        states: &[net::State],
        half: impl Fn(usize) -> f64,
    ) {
        let deck = |v: Option<usize>| {
            v.filter(|v| *v + 1 < points.len()).is_some_and(|v| {
                let ends = [zs[v], zs[v + 1]];
                !states[v].tunnel && ends.iter().any(|z| *z > 0.) && !on_ground(ends, &states[v])
            })
        };
        let on = |v: &usize| {
            (0. ..=LOW_DM).contains(&zs[*v]) && (deck(v.checked_sub(1)) || deck(Some(*v)))
        };
        let own = (0..points.len()).filter(on).map(|v| points[v]);
        self.places.extend(own);
        let low = |v: usize| {
            let ends = [zs[v], zs[v + 1]];
            states[v].bridge
                && !states[v].tunnel
                && ends.iter().any(|z| *z > 0.)
                && ends.iter().all(|z| (0. ..=LOW_DM).contains(z))
        };
        let foot = |v: usize| {
            let ends = [zs[v], zs[v + 1]];
            let raised = ends.iter().any(|z| *z > 0.) && !states[v].tunnel && !states[v].bridge;
            raised && (0. ..FOOT_DM).contains(&ends[0].min(ends[1]))
        };
        for v in (0..states.len()).filter(|v| foot(*v)) {
            let ends = [zs[v], zs[v + 1]];
            let d = [0, 1].map(|c| points[v + 1][c] - points[v][c]);
            let long = hypot(d[0], d[1]);
            let by = half(v) / super::or_one(long);
            let pieces = (long / rule::STEP_M).ceil().max(1.);
            for k in 0..=pieces as usize {
                let k = k as f64;
                if ends[0] + (ends[1] - ends[0]) * k / pieces < FOOT_DM {
                    let at = [0, 1].map(|c| points[v][c] + d[c] * k / pieces);
                    self.feet.push((at, [-d[1] * by, d[0] * by]));
                }
            }
        }
        self.lows.take(points, states.len(), &half, low);
        // (what leads to a low bridge is no ramp: that has its height from the bank there)
        let ramp = |v: usize| foot(v) && zs[v].max(zs[v + 1]) > LOW_DM;
        self.ramps.take(points, states.len(), &half, ramp);
    }

    /// Takes in the last metres of the walks: the deck may be of another line, and the walk without heights of its own.
    pub(super) fn walks(&mut self, city: &City) {
        let known: HashSet<_> = self.places.iter().map(|p| number(*p)).collect();
        if known.is_empty() {
            return;
        }
        for row in city.layer("segments") {
            let road = row.road.as_deref();
            let way = rules::way_of(row.kind, road.map_or(0, |r| r.class));
            if !way.light {
                continue;
            }
            let count: usize = row.parts.iter().map(|p| p.pts.len()).sum();
            let heights = row.zs.len() == count;
            let z = |v: usize| {
                if heights { f64::from(row.zs[v]) } else { 0. }
            };
            let points: Vec<P> = row.points().map(|q| city.at(q)).collect();
            let mut states = None;
            let mut from = 0;
            for part in &row.parts {
                let (a, b) = (from, from + part.pts.len() - 1);
                from = b + 1;
                // without heights it can end at a deck, and not pass one
                let ends = (a..=b).filter(|v| heights || *v == a || *v == b);
                for v in ends.filter(|v| known.contains(&number(points[*v]))) {
                    let states = states.get_or_insert_with(|| {
                        net::states(road.map_or(&[][..], |r| &r.spans), count, z)
                    });
                    for back in [true, false] {
                        self.walks.before(&points, (a, b), v, back, |edge| {
                            on_ground([z(edge), z(edge + 1)], &states[edge])
                        });
                        self.walks
                            .stop(net::half_width(way.width, &net::State::default(), false));
                    }
                }
            }
        }
    }
}

impl Ways {
    /// Takes in the stretches of a line whose edges are such.
    fn take(
        &mut self,
        points: &[P],
        edges: usize,
        half: impl Fn(usize) -> f64,
        is: impl Fn(usize) -> bool,
    ) {
        for v in (0..edges).filter(|v| is(*v)) {
            if v > 0 && is(v - 1) {
                self.halves.pop();
            } else {
                self.places.push(points[v]);
            }
            self.places.push(points[v + 1]);
            self.halves.extend([half(v); 2]);
            if v + 1 == edges || !is(v + 1) {
                self.ends.push(self.places.len());
            }
        }
    }

    /// The stretches, by the numbers of their places.
    pub(super) fn stretches(&self) -> impl Iterator<Item = std::ops::Range<usize>> {
        let first = std::iter::once(0).chain(self.ends.iter().copied());
        first.zip(&self.ends).map(|(a, b)| a..*b)
    }

    /// The way from a vertex on, back or ahead, as far as it lies on the ground, the other way round.
    fn before(
        &mut self,
        points: &[P],
        (a, b): (usize, usize),
        v: usize,
        back: bool,
        lies: impl Fn(usize) -> bool,
    ) {
        let first = self.places.len();
        self.places.push(points[v]);
        let (mut w, mut long) = (v, 0.);
        while long <= rule::BRINK_M + rule::STEP_M && w != if back { a } else { b } {
            let to = if back { w - 1 } else { w + 1 };
            if !lies(w.min(to)) {
                break;
            }
            let d = [0, 1].map(|k| points[to][k] - points[w][k]);
            let way = hypot(d[0], d[1]);
            let pieces = (way / rule::STEP_M).ceil().max(1.) as usize;
            for k in 1..=pieces {
                let at = |axis: usize| points[w][axis] + d[axis] * k as f64 / pieces as f64;
                self.places.push([at(0), at(1)]);
            }
            long += way;
            w = to;
        }
        self.places[first..].reverse();
        if self.places.len() - first < 2 {
            self.places.truncate(first);
        }
    }
    fn stop(&mut self, half: f64) {
        if self.places.len() > self.halves.len() {
            self.halves.resize(self.places.len(), half);
            self.ends.push(self.places.len());
        }
    }
}

/// A way from the edge of a bank to the deck, by the places of its list, and the height of the edge.
struct Run {
    walk: bool,
    at: Vec<usize>,
    height: f64,
}

impl Streets {
    /// Holds the ground beneath such ways at the height of the bank, but where another street lies lower beside them.
    /// `places`: takes the places of the streets before a deck that had none in flat country, for the ground is drawn
    /// through a street up to its deck there too. Gives the points of the grid beneath these streets.
    pub(super) fn hold_brinks(
        &self,
        grid: &mut Grid,
        flat: &Flat,
        places: &mut Vec<(P, P)>,
    ) -> HashSet<usize> {
        let feet = self.brinks.feet.iter();
        places.extend(feet.filter(|(at, _)| !flat.at(grid, *at)));
        // low bridges, over a brook too narrow for the drawn ground to show
        let lows = &self.brinks.lows;
        for k in lows.stretches().flat_map(|own| own.start..own.end - 1) {
            let [a, b] = [lows.places[k], lows.places[k + 1]];
            let d = [b[0] - a[0], b[1] - a[1]];
            let long = hypot(d[0], d[1]);
            let pieces = (long / LOW_STEP_M).ceil().max(1.);
            let by = lows.halves[k] / super::or_one(long);
            for n in 0..=pieces as usize {
                let at = [0, 1].map(|c| a[c] + d[c] * n as f64 / pieces);
                places.push((at, [-d[1] * by, d[0] * by]));
            }
        }
        let known: HashSet<_> = self.brinks.places.iter().map(|p| number(*p)).collect();
        if known.is_empty() {
            return HashSet::new();
        }
        let mut banks = Sheet::new(grid.points, [0f64; 3]);
        let walks = &self.brinks.walks;
        let lists = [
            (false, &self.places, &self.ends),
            (true, &walks.places, &walks.ends),
        ];
        let mut runs = vec![];
        for (walk, own, ends) in lists {
            let mut first = 0;
            for &end in ends {
                let (a, b) = (first, end - 1);
                first = end;
                for back in [true, false] {
                    let from = if back { b } else { a };
                    if a != b && known.contains(&number(own[from])) {
                        if !walk {
                            self.show(grid, flat, (a, b), back, &mut banks, places);
                        }
                        let run = bank(grid, own, (a, b), back);
                        runs.extend(run.map(|(at, height)| Run { walk, at, height }));
                    }
                }
            }
        }
        let beside = self.beside_lower(grid, &runs);
        let mut sheet = Sheet::new(grid.points, [0f64; 3]);
        for run in runs
            .iter()
            .zip(beside)
            .filter(|(_, b)| !b)
            .map(|(run, _)| run)
        {
            let (own, halves) = self.ways(run.walk);
            for pair in run.at.windows(2) {
                let ends = [own[pair[0]], own[pair[1]]];
                let half = halves[pair[0].min(pair[1])];
                beneath(grid, &mut sheet, ends, [run.height; 2], half);
            }
        }
        let changed: Vec<(usize, i32)> = settled(grid, &sheet)
            .filter(|(k, height)| *height > grid.heights[*k])
            .collect();
        for (k, height) in changed {
            grid.heights[k] = height;
        }
        self.beneath_lows(grid);
        let whole = banks.all().filter(|(_, [_, _, share])| *share == 1.);
        whole.map(|([i, j], _)| j * grid.points[0] + i).collect()
    }

    /// No ground stands over a low bridge, where the elevation model has kept a wall or trees. Nor is it higher beside the
    /// foot of a ramp than straight on from one of its points to the next: where the land beneath the bridge is a cut it lies no
    /// higher than the streets (`deck_ground.rs`), whatever the file has. Where a bank falls between the two the ground is only
    /// as high on either side as in the middle.
    fn beneath_lows(&self, grid: &mut Grid) {
        let (lows, ramps) = (&self.brinks.lows, &self.brinks.ramps);
        let mut sheet = Sheet::new(grid.points, [0f64; 3]);
        for own in lows.stretches() {
            let (a, b) = (own.start, own.end - 1);
            let [from, to] = [a, b].map(|k| grid.height_on(lows.places[k]));
            let edge = |k: usize| {
                let [p, q] = [lows.places[k], lows.places[k + 1]];
                hypot(q[0] - p[0], q[1] - p[1])
            };
            let all = super::or_one((a..b).map(edge).sum());
            let mut way = 0.;
            for k in a..b {
                let height = from + (to - from) * way / all;
                way += edge(k);
                let heights = [height, from + (to - from) * way / all];
                let ends = [lows.places[k], lows.places[k + 1]];
                beneath(grid, &mut sheet, ends, heights, lows.halves[k]);
            }
        }
        for k in ramps.stretches().flat_map(|own| own.start..own.end - 1) {
            let [p, q] = [ramps.places[k], ramps.places[k + 1]];
            let d = [q[0] - p[0], q[1] - p[1]];
            let long = hypot(d[0], d[1]);
            let pieces = (long / LOW_STEP_M).ceil().max(1.);
            let place = |n: usize| [0, 1].map(|c| p[c] + d[c] * n as f64 / pieces);
            let count = pieces as usize;
            let heights: Vec<f64> = (0..=count).map(|n| grid.height_on(place(n))).collect();
            let half = ramps.halves[k];
            // (a centimetre more: no tie hangs on rounding)
            let steep = rule::RIM * long / pieces + 0.01;
            if heights.windows(2).any(|h| (h[1] - h[0]).abs() > steep) {
                for n in 0..count {
                    let ends = [place(n), place(n + 1)];
                    beneath(grid, &mut sheet, ends, [heights[n], heights[n + 1]], half);
                }
            } else {
                beneath(grid, &mut sheet, [p, q], [heights[0], heights[count]], half);
            }
        }
        let mut lowered: HashMap<usize, i32> = settled(grid, &sheet)
            .filter(|(k, height)| *height < grid.heights[*k])
            .collect();
        // but for the ends and the streets beyond them, whose height the bridge has
        let of = |ways: &'_ Ways| ways.stretches().collect::<Vec<_>>();
        let both = [(lows, -1.5 * grid.cell), (ramps, 0.)];
        for (ways, by, own) in both
            .iter()
            .flat_map(|(ways, by)| of(ways).into_iter().map(move |own| (*ways, *by, own)))
        {
            let (a, b) = (own.start, own.end - 1);
            for (k, back) in [(a, a + 1), (b, b - 1)] {
                let [p, q] = [ways.places[k], ways.places[back]];
                let d = [p[0] - q[0], p[1] - q[1]];
                let long = super::or_one(hypot(d[0], d[1]));
                let reach = ways.halves[k] + rule::BESIDE_M + rule::BLEND_M;
                let [low, high] = [-reach, reach].map(|more| {
                    [0, 1].map(|c| ((p[c] - grid.corner[c] + more) / grid.cell).floor() as i64)
                });
                for j in low[1].max(0)..=high[1] + 1 {
                    for i in low[0].max(0)..=(high[0] + 1).min(grid.points[0] as i64 - 1) {
                        let o = [i, j];
                        let o = [0, 1].map(|c| grid.corner[c] + o[c] as f64 * grid.cell - p[c]);
                        if (o[0] * d[0] + o[1] * d[1]) / long > by {
                            lowered.remove(&(j as usize * grid.points[0] + i as usize));
                        }
                    }
                }
            }
        }
        for (k, height) in lowered {
            grid.heights[k] = height;
        }
    }

    /// Notes the last metres of a street before its deck.
    fn show(
        &self,
        grid: &Grid,
        flat: &Flat,
        (a, b): (usize, usize),
        back: bool,
        banks: &mut Sheet<[f64; 3]>,
        places: &mut Vec<(P, P)>,
    ) {
        let (mut m, mut way) = (if back { b } else { a }, 0.);
        while m != if back { a } else { b } && way < rule::BRINK_M {
            let k = if back { m - 1 } else { m + 1 };
            let ends = [self.places[k], self.places[m]];
            let half = self.halves[k.min(m)];
            let d = [0, 1].map(|c| ends[1][c] - ends[0][c]);
            let long = hypot(d[0], d[1]);
            beneath(grid, banks, ends, [0.; 2], half);
            if flat.at(grid, ends[1]) {
                let by = half / super::or_one(long);
                places.push((ends[1], [-d[1] * by, d[0] * by]));
            }
            way += long;
            m = k;
        }
    }

    fn ways(&self, walk: bool) -> (&[P], &[f64]) {
        if walk {
            (&self.brinks.walks.places, &self.brinks.walks.halves)
        } else {
            (&self.places, &self.halves)
        }
    }

    /// Beside which of the runs another street lies lower than they would: the ground would rise over it.
    fn beside_lower(&self, grid: &Grid, runs: &[Run]) -> Vec<bool> {
        let square = |p: P| p.map(|v| (v / (2. * rule::STEP_M)).floor() as i64);
        let mut squares: HashMap<[i64; 2], Vec<(usize, P, f64)>> = HashMap::new();
        for (r, run) in runs.iter().enumerate() {
            let (own, halves) = self.ways(run.walk);
            for &k in &run.at {
                let reach = halves[k] + rule::BESIDE_M;
                let [low, high] = [-reach, reach].map(|r| square(own[k].map(|v| v + r)));
                for x in low[0]..=high[0] {
                    for y in low[1]..=high[1] {
                        squares.entry([x, y]).or_default().push((r, own[k], reach));
                    }
                }
            }
        }
        let streets = runs.iter().filter(|run| !run.walk);
        let on: HashSet<usize> = streets.flat_map(|run| run.at.iter().copied()).collect();
        let mut out = vec![false; runs.len()];
        for (k, &p) in self.places.iter().enumerate() {
            let Some(near) = squares.get(&square(p)).filter(|_| !on.contains(&k)) else {
                continue;
            };
            let h = grid.height_on(p);
            for &(r, q, reach) in near {
                let lower = runs[r].height - h > rule::BANK_LOW_M;
                out[r] |= lower && hypot(q[0] - p[0], q[1] - p[1]) <= reach;
            }
        }
        out
    }
}

/// The places of a way from the edge of the bank to its end at a deck, and the height of that edge; none where the way
/// does not fall there or goes on doing so for longer.
fn bank(grid: &Grid, own: &[P], (a, b): (usize, usize), back: bool) -> Option<(Vec<usize>, f64)> {
    let from = if back { b } else { a };
    let low = grid.height_on(own[from]);
    let mut at = vec![from];
    let (mut height, mut long, mut k) = (low, 0., from);
    while k != if back { a } else { b } {
        let to = if back { k - 1 } else { k + 1 };
        let step = hypot(own[to][0] - own[k][0], own[to][1] - own[k][1]);
        let h = grid.height_on(own[to]);
        if step != 0. && h - height < rule::RIM * step {
            break;
        }
        long += step;
        if long > rule::BRINK_M {
            return None;
        }
        height = h;
        at.push(to);
        k = to;
    }
    at.reverse();
    (height - low >= rule::BANK_LOW_M).then_some((at, height))
}
