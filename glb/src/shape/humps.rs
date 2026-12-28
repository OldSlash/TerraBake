//! The humps and pits beside and beneath bridges, where the elevation model has kept a part of a bridge or of
//! what was there before: the viewer's `evenHumps` (`shape.js`). No street has both sides so steep within a short
//! way of one another; from one rim to the other it goes straight on. One that another way runs over evenly stays: where a
//! railway crosses on its bank the file has both on the ground, and the tracks would drop into the street.
use super::{Flat, Grid, Sheet, Streets, beneath, settled};
use crate::{
    net::{self, P, hypot},
    rules::shape as rule,
};
use std::collections::{BTreeMap, HashMap, HashSet};

/// Where the ways of a map run on decks, and where they leave the ground.
#[derive(Default)]
pub(super) struct Decks {
    /// A place and how far around it one counts as beside a deck.
    beside: Vec<(P, f64)>,
    starts: Vec<P>,
}

impl Decks {
    /// Takes in a line: its points in metres, its heights, the states of its edges, whether it is a light way, and half
    /// its width on an edge.
    pub(super) fn line(
        &mut self,
        points: &[P],
        zs: &[f64],
        states: &[net::State],
        light: bool,
        half: impl Fn(usize) -> f64,
    ) {
        let last = points.len() - 1;
        let edge = |v: Option<usize>| v.filter(|v| *v < last && !states[*v].tunnel);
        let lies = |v| edge(v).is_some_and(|v| zs[v] == 0. && zs[v + 1] == 0.);
        let high = |v| edge(v).is_some_and(|v| zs[v] > 0. || zs[v + 1] > 0.);
        for (v, &p) in points.iter().enumerate() {
            let before = v.checked_sub(1);
            // (where the line itself ends another one goes on along the ground)
            if zs[v] == 0. && ((v > 0 && !lies(before)) || (v < last && !lies(Some(v)))) {
                self.starts.push(p);
            }
            if !light && zs[v] == 0. && (high(before) || high(Some(v))) {
                self.beside.push((p, rule::NEAR_M));
            }
            if !high(Some(v)) {
                continue;
            }
            let q = points[v + 1];
            let d = [q[0] - p[0], q[1] - p[1]];
            let pieces = (hypot(d[0], d[1]) / rule::STEP_M).ceil().max(1.) as usize;
            let wide = half(v) + rule::UNDER_M;
            self.beside.extend((0..=pieces).map(|k| {
                let at = |axis: usize| p[axis] + d[axis] * k as f64 / pieces as f64;
                ([at(0), at(1)], wide)
            }));
        }
    }
}

/// The squares in which the places beside decks are looked for.
fn square(p: P) -> [i64; 2] {
    p.map(|v| (v / rule::NEAR_M).floor() as i64)
}

impl Streets {
    /// Takes the humps and pits out of the ground beneath the streets, and gives the points that changed with what they were:
    /// on these the decks that end above them go on standing. `places`: takes the places of streets that had none in
    /// flat country, as `lay` gives them.
    pub(super) fn even_humps(
        &self,
        grid: &mut Grid,
        flat: &Flat,
        places: &mut Vec<(P, P)>,
    ) -> BTreeMap<usize, i32> {
        let mut squares: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
        for (k, (p, r)) in self.decks.beside.iter().enumerate() {
            let [low, high] = [-r, *r].map(|r| square(p.map(|v| v + r)));
            for x in low[0]..=high[0] {
                for y in low[1]..=high[1] {
                    squares.entry([x, y]).or_default().push(k);
                }
            }
        }
        let near = |p: P| {
            squares.get(&square(p)).is_some_and(|list| {
                list.iter().any(|&k| {
                    let (q, r) = self.decks.beside[k];
                    hypot(q[0] - p[0], q[1] - p[1]) <= r
                })
            })
        };
        let mut runs: Vec<Run> = vec![];
        let mut first = 0;
        for &end in &self.ends {
            let start = first;
            let own = &self.places[first..end];
            first = end;
            let h: Vec<f64> = own.iter().map(|p| grid.height_on(*p)).collect();
            let mut at = vec![0.; own.len()];
            for i in 1..own.len() {
                let [p, q] = [own[i - 1], own[i]];
                at[i] = at[i - 1] + hypot(q[0] - p[0], q[1] - p[1]);
            }
            let mut i = 0;
            while i + 2 < own.len() {
                let found = hump(&h, &at, i)
                    .filter(|[from, to]| own[from + 1..*to].iter().all(|p| near(*p)));
                let Some([from, to]) = found else {
                    i += 1;
                    continue;
                };
                let height = |k: usize| {
                    h[from] + (h[to] - h[from]) * (at[k] - at[from]) / (at[to] - at[from])
                };
                runs.push(Run {
                    from: start + from,
                    heights: (from..=to).map(height).collect(),
                    moved: (from..=to)
                        .filter(|&k| (height(k) - h[k]).abs() > 1.)
                        .map(|k| start + k)
                        .collect(),
                });
                i = to;
            }
        }
        if runs.is_empty() {
            return BTreeMap::new();
        }
        let crossed = self.crossed_evenly(grid, &runs);
        let mut sheet = Sheet::new(grid.points, [0f64; 3]);
        for (r, run) in runs.iter().enumerate() {
            if crossed.contains(&r) {
                continue;
            }
            for (n, heights) in run.heights.windows(2).enumerate() {
                let k = run.from + n + 1;
                let ends = [self.places[k - 1], self.places[k]];
                let half = self.halves[k - 1];
                beneath(grid, &mut sheet, ends, [heights[0], heights[1]], half);
                if flat.at(grid, ends[1]) {
                    let d = [0, 1].map(|c| ends[1][c] - ends[0][c]);
                    let by = half / super::or_one(hypot(d[0], d[1]));
                    places.push((ends[1], [-d[1] * by, d[0] * by]));
                }
            }
        }
        // where a way leaves the ground both keep its height
        let wide = grid.points[0] as i64;
        let kept: HashSet<i64> = self
            .decks
            .starts
            .iter()
            .flat_map(|p| {
                let [i, j] = [0, 1].map(|k| ((p[k] - grid.corner[k]) / grid.cell).floor() as i64);
                [j, j + 1]
                    .into_iter()
                    .flat_map(move |v| [v * wide + i, v * wide + i + 1])
            })
            .collect();
        let changed: Vec<(usize, i32)> = settled(grid, &sheet)
            .filter(|(k, height)| !kept.contains(&(*k as i64)) && *height != grid.heights[*k])
            .collect();
        changed
            .into_iter()
            .map(|(k, height)| (k, std::mem::replace(&mut grid.heights[k], height)))
            .collect()
    }
}

/// A way from one rim of a hump to the other, by the places of all streets: where it begins, its heights, and the places it
/// moves.
struct Run {
    from: usize,
    heights: Vec<f64>,
    moved: Vec<usize>,
}

impl Streets {
    /// Those of the runs that another way crosses evenly on what they would move, by their numbers. A track beside another,
    /// whose line begins on the same hump, does not cross it.
    fn crossed_evenly(&self, grid: &Grid, runs: &[Run]) -> HashSet<usize> {
        let cell = 2. * rule::STEP_M;
        let square = |p: P| p.map(|v| (v / cell).floor() as i64);
        let mut squares: HashMap<[i64; 2], Vec<(usize, usize, f64)>> = HashMap::new();
        for (r, run) in runs.iter().enumerate() {
            for &k in &run.moved {
                let reach = self.halves[k] + rule::BESIDE_M;
                let [low, high] = [-reach, reach].map(|r| square(self.places[k].map(|v| v + r)));
                for x in low[0]..=high[0] {
                    for y in low[1]..=high[1] {
                        squares.entry([x, y]).or_default().push((r, k, reach));
                    }
                }
            }
        }
        let on = |k: usize| {
            runs.iter()
                .any(|run| (run.from..run.from + run.heights.len()).contains(&k))
        };
        let apart = |a: usize, b: usize| {
            let [p, q] = [self.places[a], self.places[b]];
            hypot(p[0] - q[0], p[1] - q[1])
        };
        let mut out = HashSet::new();
        let mut first = 0;
        for &end in &self.ends {
            // a way that ends there comes in from the side
            for k in first + 2..end.saturating_sub(2).max(first + 2) {
                let Some(near) = squares.get(&square(self.places[k])).filter(|_| !on(k)) else {
                    continue;
                };
                let height = grid.height_on(self.places[k]);
                let even = |n: usize| {
                    let off = (grid.height_on(self.places[n]) - height).abs();
                    off <= rule::RIM * apart(n, k) + 0.3
                };
                let way = |k: usize| {
                    let [p, q] = [self.places[k - 1], self.places[k + 1]];
                    [q[0] - p[0], q[1] - p[1]]
                };
                let own = way(k);
                let across = |m: usize| {
                    let to = way(m);
                    (own[0] * to[1] - own[1] * to[0]).abs()
                        >= rule::ACROSS * hypot(own[0], own[1]) * hypot(to[0], to[1])
                };
                let crosses = |(_, m, reach): &&(usize, usize, f64)| {
                    across(*m) && apart(*m, k) <= *reach && even(k - 2) && even(k + 2)
                };
                out.extend(near.iter().filter(crosses).map(|(r, ..)| *r));
            }
            first = end;
        }
        out
    }
}

/// The rims of a hump or a pit whose first steep step begins at the place `i` of a street, by its heights and the ways to them.
fn hump(h: &[f64], at: &[f64], i: usize) -> Option<[usize; 2]> {
    let n = h.len();
    let grade = |k: usize| (h[k + 1] - h[k]) / super::or_one(at[k + 1] - at[k]);
    let first = grade(i);
    if first.abs() < rule::SIDE {
        return None;
    }
    let sign = first.signum();
    // back at the height of the street, and no farther down; on the top of a wide one nothing has gone down yet
    let mut fell = false;
    let mut to = (i + 2..n)
        .take_while(|j| at[*j] - at[i] <= rule::FAR_M)
        .find(|&j| {
            fell |= -sign * grade(j - 1) >= rule::SIDE;
            fell && sign * (h[j] - h[i]) <= rule::RIM * (at[j] - at[i]) + 0.5
                && (j + 1 == n || -sign * grade(j) < rule::SIDE)
        })?;
    let mut from = i;
    while from > 0 && sign * grade(from - 1) > rule::RIM {
        from -= 1;
    }
    while to + 1 < n && -sign * grade(to) > rule::RIM {
        to += 1;
    }
    if (h[to] - h[from]).abs() > rule::RIM * (at[to] - at[from]) + 0.5 {
        return None;
    }
    let (mut deep, mut steep) = (0f64, 0f64);
    for k in from + 1..to {
        let line = (h[to] - h[from]) * (at[k] - at[from]) / (at[to] - at[from]);
        deep = deep.max(sign * (h[k] - h[from] - line));
        steep = steep.max(-sign * grade(k));
    }
    (deep >= rule::DEEP_M && steep >= rule::SIDE).then_some([from, to])
}
