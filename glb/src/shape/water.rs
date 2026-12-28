//! The level of the water on the points of a terrain's grid, and how far its banks lie from it.
use super::{Flat, Grid, Sheet, beside, brinks::Ways, hypot, or_one, round, rule};
use crate::{City, net::P};
use std::collections::VecDeque;

/// The water of a map.
pub(super) struct Waters {
    /// By the point of the grid, in its units.
    levels: Vec<Option<i32>>,
    /// Of the dry points around a water how far they lie from its outline, in metres, and the
    /// level it has there. Not in flat places, whose banks are low.
    pub shores: Sheet<[f32; 2]>,
}

/// Points each way of a square whose points in the water, where they lie together, are a pool.
const POOL: usize = 8;

/// Metres of air beneath a low bridge that the water would stand over.
const AIR_M: f64 = 0.3;

/// The water in pools, and which of them touch.
struct Pools {
    wide: usize,
    /// The number of the first pool of every square, and at the end how many there are.
    first: Vec<usize>,
    /// Which pool of its square a point lies in, from 1 on; 0 on dry land.
    label: Vec<u8>,
    /// By pool: its square, and a height that a quarter of its points lie below.
    squares: Vec<usize>,
    quarters: Vec<i32>,
    beside: Vec<Vec<usize>>,
}

impl Waters {
    /// `lows`: the bridges that lie as low as their road.
    pub fn new(city: &City, grid: &Grid, flat: &Flat, lows: &Ways) -> Option<Waters> {
        let rings: Vec<Vec<P>> = city
            .layer("water_areas")
            .flat_map(|row| &row.parts)
            .map(|part| part.pts.iter().map(|&q| city.at(q)).collect())
            .collect();
        if rings.is_empty() {
            return None;
        }
        let pools = Pools::new(grid, &wet_points(grid, &rings));
        let levels = pools.levels(city, grid, lows);
        let shores = shores(grid, &rings, &levels, flat);
        Some(Waters { levels, shores })
    }

    /// The level at a point of the grid in metres, if it lies in water.
    pub fn level(&self, grid: &Grid, i: usize, j: usize) -> Option<f64> {
        if i >= grid.points[0] || j >= grid.points[1] {
            return None;
        }
        self.levels[j * grid.points[0] + i].map(|level| f64::from(level) * grid.unit)
    }
}

/// Which points of a grid lie in the water. Where an outline crosses a row, what lies to the east
/// of it changes sides.
fn wet_points(grid: &Grid, rings: &[Vec<P>]) -> Vec<bool> {
    let [nx, ny] = grid.points;
    let mut out = vec![false; nx * ny];
    let cells = |p: P| [0, 1].map(|k| (p[k] - grid.corner[k]) / grid.cell);
    for ring in rings {
        for (v, &b) in ring.iter().enumerate() {
            let [ax, ay] = cells(ring[(v + ring.len() - 1) % ring.len()]);
            let [bx, by] = cells(b);
            if ay == by {
                continue;
            }
            let from = ay.min(by).ceil().max(0.) as usize;
            for j in from..(ay.max(by).ceil().max(0.) as usize).min(ny) {
                let x = (ax + (j as f64 - ay) / (by - ay) * (bx - ax))
                    .ceil()
                    .max(0.) as usize;
                if x < nx {
                    out[j * nx + x] ^= true;
                }
            }
        }
    }
    for row in out.chunks_mut(nx) {
        let mut on = false;
        for wet in row {
            on ^= *wet;
            *wet = on;
        }
    }
    out
}

impl Pools {
    fn new(grid: &Grid, wet: &[bool]) -> Pools {
        let [nx, ny] = grid.points;
        let [wide, high] = grid.points.map(|n| n.div_ceil(POOL));
        let mut out = Pools {
            wide,
            first: Vec::with_capacity(wide * high + 1),
            label: vec![0; wet.len()],
            squares: vec![],
            quarters: vec![],
            beside: vec![],
        };
        let mut own = vec![];
        let mut stack = vec![];
        for b in 0..wide * high {
            out.first.push(out.squares.len());
            let [i0, j0] = [b % wide * POOL, b / wide * POOL];
            let [i1, j1] = [(i0 + POOL).min(nx), (j0 + POOL).min(ny)];
            let mut label = 0;
            for start in (j0..j1).flat_map(|j| (i0..i1).map(move |i| j * nx + i)) {
                if !wet[start] || out.label[start] > 0 {
                    continue;
                }
                label += 1;
                own.clear();
                out.label[start] = label;
                stack.push(start);
                while let Some(k) = stack.pop() {
                    own.push(grid.heights[k]);
                    let [i, j] = [k % nx, k / nx];
                    let around = [
                        (i > i0).then(|| k - 1),
                        (i + 1 < i1).then_some(k + 1),
                        (j > j0).then(|| k - nx),
                        (j + 1 < j1).then_some(k + nx),
                    ];
                    for next in around.into_iter().flatten() {
                        if wet[next] && out.label[next] == 0 {
                            out.label[next] = label;
                            stack.push(next);
                        }
                    }
                }
                own.sort_unstable();
                out.quarters.push(own[own.len() / 4]);
                out.squares.push(b);
            }
        }
        out.first.push(out.squares.len());
        out.beside = out.touching([nx, ny]);
        out
    }

    fn at(&self, [nx, ny]: [usize; 2], i: usize, j: usize) -> Option<usize> {
        if i >= nx || j >= ny {
            return None;
        }
        let label = usize::from(self.label[j * nx + i]);
        (label > 0).then(|| self.first[j / POOL * self.wide + i / POOL] + label - 1)
    }

    /// The pools beside every pool, across the sides and the corners of their squares, in the
    /// viewer's order.
    fn touching(&self, points: [usize; 2]) -> Vec<Vec<usize>> {
        let mut pairs: Vec<[usize; 2]> = vec![];
        let mut touch = |p: Option<usize>, q: Option<usize>| {
            if let (Some(p), Some(q)) = (p, q)
                && pairs.last() != Some(&[p, q])
            {
                pairs.push([p, q]);
            }
        };
        let at = |i: usize, j: usize| self.at(points, i, j);
        for b in 0..self.first.len() - 1 {
            if self.first[b] == self.first[b + 1] {
                continue;
            }
            let [i0, j0] = [b % self.wide * POOL, b / self.wide * POOL];
            let [i1, j1] = [i0 + POOL, j0 + POOL];
            for n in 0..POOL {
                touch(at(i1 - 1, j0 + n), at(i1, j0 + n));
            }
            for n in 0..POOL {
                touch(at(i0 + n, j1 - 1), at(i0 + n, j1));
            }
            touch(at(i1 - 1, j1 - 1), at(i1, j1));
            if i0 > 0 {
                touch(at(i0, j1 - 1), at(i0 - 1, j1));
            }
        }
        let mut out = vec![vec![]; self.squares.len()];
        for [p, q] in pairs {
            out[p].push(q);
            out[q].push(p);
        }
        out
    }

    /// The points of a pool with their place in its square.
    fn points(&self, [nx, ny]: [usize; 2], p: usize) -> impl Iterator<Item = (usize, [usize; 2])> {
        let b = self.squares[p];
        let label = (p - self.first[b] + 1) as u8;
        let [i0, j0] = [b % self.wide * POOL, b / self.wide * POOL];
        (j0..(j0 + POOL).min(ny))
            .flat_map(move |j| (i0..(i0 + POOL).min(nx)).map(move |i| (i, j)))
            .map(move |(i, j)| (j * nx + i, [i - i0, j - j0]))
            .filter(move |(k, _)| self.label[*k] == label)
    }

    /// The pools in which a water line runs.
    fn running(&self, city: &City, grid: &Grid) -> Vec<bool> {
        let mut out = vec![false; self.squares.len()];
        for part in city.layer("water_lines").flat_map(|row| &row.parts) {
            for ends in part.pts.windows(2) {
                let [a, b] = [ends[0], ends[1]].map(|q| city.at(q));
                let d = [b[0] - a[0], b[1] - a[1]];
                let pieces = (hypot(d[0], d[1]) / grid.cell).ceil().max(1.);
                for k in 0..pieces as usize {
                    let at = [0, 1].map(|axis| {
                        let v = a[axis] + d[axis] * k as f64 / pieces - grid.corner[axis];
                        round(v / grid.cell)
                    });
                    if at.iter().any(|v| *v < 0.) {
                        continue;
                    }
                    if let Some(p) = self.at(grid.points, at[0] as usize, at[1] as usize) {
                        out[p] = true;
                    }
                }
            }
        }
        out
    }

    /// How high, in units of the grid, the lowest of the bridges that are as low as their road lies over every pool. A
    /// bridge runs straight from bank to bank, a bank being the first dry ground beyond its end, up to `BRINK_M` away,
    /// and on as far as it climbs steeply: an end is seldom mapped to the metre. One in the midst of the water tells
    /// nothing.
    fn beneath(&self, grid: &Grid, lows: &Ways) -> Vec<i32> {
        let pool = |p: P| {
            let [i, j] = [0, 1].map(|c| round((p[c] - grid.corner[c]) / grid.cell));
            (i >= 0. && j >= 0.).then(|| self.at(grid.points, i as usize, j as usize))?
        };
        let bank = |from: P, back: P| {
            let d = [from[0] - back[0], from[1] - back[1]];
            let long = or_one(hypot(d[0], d[1]));
            let (mut height, mut way) = (f64::NEG_INFINITY, 0.);
            while way <= rule::BRINK_M {
                let p = [0, 1].map(|c| from[c] + d[c] / long * way);
                way += grid.cell;
                if pool(p).is_some() {
                    continue;
                }
                let h = grid.height_on(p);
                if h - height < rule::RIM * grid.cell {
                    break;
                }
                height = h;
            }
            Some(height).filter(|h| h.is_finite())
        };
        let mut out = vec![i32::MAX; self.squares.len()];
        for own in lows.stretches() {
            let line = &lows.places[own];
            let last = line.len() - 1;
            let banks = [bank(line[0], line[1]), bank(line[last], line[last - 1])];
            let (Some(from), Some(to)) = (banks[0].or(banks[1]), banks[1].or(banks[0])) else {
                continue;
            };
            let edge = |k: usize| hypot(line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]);
            let all = or_one((0..last).map(edge).sum());
            let mut way = 0.;
            for k in 0..last {
                let long = edge(k);
                let pieces = (long / grid.cell).ceil().max(1.);
                for n in 0..=pieces as usize {
                    let n = n as f64;
                    let p = [0, 1].map(|c| line[k][c] + (line[k + 1][c] - line[k][c]) * n / pieces);
                    if let Some(p) = pool(p) {
                        let height = from + (to - from) * (way + long * n / pieces) / all;
                        out[p] = out[p].min((height / grid.unit).floor() as i32);
                    }
                }
                way += long;
            }
        }
        out
    }

    /// The level of every point in the water. Each connected water is looked at by itself: one
    /// that no water line runs in is level, at a height that a quarter of its points lie below.
    /// In any other the level is looked for front by front from its lowest pool on, a front being
    /// the pools that lie together and equally far from there: it is the lowest of theirs, and
    /// none lies above one farther up, so that the water falls along its course and never climbs.
    /// Water that would stand over a bridge as low as its road lies `AIR_M` beneath it.
    fn levels(&self, city: &City, grid: &Grid, lows: &Ways) -> Vec<Option<i32>> {
        let running = self.running(city, grid);
        let bridges = self.beneath(grid, lows);
        let air = round(AIR_M / grid.unit) as i32;
        let under = |level: i32, bridge: i32| if level > bridge { bridge - air } else { level };
        let mut out = vec![None; grid.heights.len()];
        let mut seen = vec![false; self.squares.len()];
        for first in 0..seen.len() {
            if seen[first] {
                continue;
            }
            seen[first] = true;
            let mut water = vec![first];
            let mut n = 0;
            while let Some(&p) = water.get(n) {
                for &q in &self.beside[p] {
                    if !std::mem::replace(&mut seen[q], true) {
                        water.push(q);
                    }
                }
                n += 1;
            }
            let mut heights: Vec<i32> = water
                .iter()
                .flat_map(|&p| self.points(grid.points, p))
                .map(|(k, _)| grid.heights[k])
                .collect();
            heights.sort_unstable();
            let part = |share: f64| heights[(share * heights.len() as f64).floor() as usize];
            let levels = if water.iter().any(|&p| running[p]) {
                self.fronts(&water, |pools, lowest| {
                    let bridge = pools.iter().map(|p| bridges[*p]).min();
                    // a dock pumped dry lies lower than the water it opens to
                    under(lowest.max(part(0.05)), bridge.unwrap_or(i32::MAX))
                })
            } else {
                vec![]
            };
            let (low, high) = levels.iter().fold((i32::MAX, i32::MIN), |(low, high), v| {
                (low.min(*v), high.max(*v))
            });
            if levels.is_empty() || f64::from(high - low) * grid.unit <= rule::STILL_M {
                let bridge = water.iter().map(|p| bridges[*p]).min();
                let level = Some(under(part(0.25), bridge.unwrap_or(i32::MAX)));
                for &p in &water {
                    self.points(grid.points, p)
                        .for_each(|(k, _)| out[k] = level);
                }
                continue;
            }
            let of: std::collections::HashMap<usize, i32> =
                water.iter().copied().zip(levels).collect();
            for &p in &water {
                self.slope(grid.points, p, &of, &mut out);
            }
        }
        out
    }

    /// The levels of the pools of one water. `level`: that of a front by itself, by its pools and the lowest of theirs.
    fn fronts(&self, water: &[usize], level: impl Fn(&[usize], i32) -> i32) -> Vec<i32> {
        let start = water.iter().copied().reduce(|best, p| {
            if self.quarters[p] < self.quarters[best] {
                p
            } else {
                best
            }
        });
        let start = start.expect("a water has a pool");
        let mut far = std::collections::HashMap::from([(start, 0usize)]);
        let mut order = vec![start];
        let mut next = VecDeque::from([start]);
        while let Some(p) = next.pop_front() {
            for &q in &self.beside[p] {
                if !far.contains_key(&q) {
                    far.insert(q, far[&p] + 1);
                    order.push(q);
                    next.push_back(q);
                }
            }
        }
        let mut front = std::collections::HashMap::new();
        let mut levels: Vec<i32> = vec![];
        // a front and one it comes from
        let mut from: Vec<[usize; 2]> = vec![];
        for &p in &order {
            if front.contains_key(&p) {
                continue;
            }
            let own = levels.len();
            front.insert(p, own);
            let mut members = vec![p];
            let mut lowest = i32::MAX;
            let mut n = 0;
            while let Some(&p) = members.get(n) {
                lowest = lowest.min(self.quarters[p]);
                for &q in &self.beside[p] {
                    if far[&q] < far[&p] {
                        from.push([own, front[&q]]);
                    } else if far[&q] == far[&p] && !front.contains_key(&q) {
                        front.insert(q, own);
                        members.push(q);
                    }
                }
                n += 1;
            }
            levels.push(level(&members, lowest));
        }
        for [up, down] in from.into_iter().rev() {
            levels[down] = levels[down].min(levels[up]);
        }
        water.iter().map(|p| levels[front[p]]).collect()
    }

    /// The levels of the points of a pool between those of the pools around, from the middle of a
    /// square to the next.
    fn slope(
        &self,
        points: [usize; 2],
        p: usize,
        of: &std::collections::HashMap<usize, i32>,
        out: &mut [Option<i32>],
    ) {
        let own = f64::from(of[&p]);
        let mut around = [[own; 3]; 3];
        let place = |p: usize| [self.squares[p] % self.wide, self.squares[p] / self.wide];
        let [i, j] = place(p);
        for q in &self.beside[p] {
            let [x, y] = place(*q);
            around[y + 1 - j][x + 1 - i] = f64::from(of[q]);
        }
        let level = around.iter().flatten().all(|v| *v == own);
        for (k, at) in self.points(points, p) {
            if level {
                out[k] = Some(of[&p]);
                continue;
            }
            let [u, v] = at.map(|n| (n as f64 + 0.5) / POOL as f64 - 0.5);
            let [a, b] = [u, v].map(|v| if v < 0. { 0 } else { 2 });
            let [fx, fy] = [u.abs(), v.abs()];
            let row = |r: [f64; 3]| r[1] * (1. - fx) + r[a] * fx;
            out[k] = Some(round(row(around[1]) * (1. - fy) + row(around[b]) * fy) as i32);
        }
    }
}

/// How far the dry points around the water lie from its outline, and its level there.
fn shores(grid: &Grid, rings: &[Vec<P>], levels: &[Option<i32>], flat: &Flat) -> Sheet<[f32; 2]> {
    let [nx, ny] = grid.points;
    let mut out = Sheet::new(grid.points, [f32::INFINITY; 2]);
    let reach = rule::SHORE_M + rule::SLOPE_M;
    // the level of the water next to a place
    let level_near = |p: P| {
        let [i, j] = [0, 1].map(|k| ((p[k] - grid.corner[k]) / grid.cell).floor() as i64);
        let within =
            |v: i64, n: usize| (v - 1).max(0) as usize..=(v + 2).clamp(-1, n as i64 - 1) as usize;
        if i < -2 || j < -2 {
            return None;
        }
        within(j, ny)
            .flat_map(|v| within(i, nx).map(move |u| v * nx + u))
            .filter_map(|k| levels[k])
            .max()
    };
    for ring in rings {
        for (v, &b) in ring.iter().enumerate() {
            let w = ring[(v + ring.len() - 1) % ring.len()];
            let pieces = (hypot(b[0] - w[0], b[1] - w[1]) / rule::STEP_M)
                .ceil()
                .max(1.);
            let d = [0, 1].map(|k| (b[k] - w[k]) / pieces);
            for k in 0..pieces as usize {
                let a = [0, 1].map(|axis| w[axis] + k as f64 * d[axis]);
                if flat.at(grid, a) {
                    continue;
                }
                let Some(level) = level_near([a[0] + d[0] / 2., a[1] + d[1] / 2.]) else {
                    continue;
                };
                let level = level as f32;
                let length2 = or_one(d[0] * d[0] + d[1] * d[1]);
                for j in grid.within(1, a[1], a[1] + d[1], reach) {
                    for i in grid.within(0, a[0], a[0] + d[0], reach) {
                        if levels[j * nx + i].is_some() {
                            continue;
                        }
                        let (_, o) = beside(grid.place(i, j), a, d, length2);
                        let far = hypot(o[0], o[1]);
                        let at = out.at(i, j);
                        if far < f64::from(at[0]) && far <= reach {
                            *at = [far as f32, level];
                        }
                    }
                }
            }
        }
    }
    out
}
