//! The ground that streets, houses and water agree on, worked out from the heights of the terrain
//! file: the viewer's `shape.js`. The arithmetic is written in the viewer's order, with 32 bits
//! where the viewer keeps 32, so that both place things at the same heights.
//!
//! Beneath a street the ground takes the street's height over its width. Water has a level of its
//! own, or one that falls along its course. Then the mesh that is drawn is laid through the
//! streets, with its points in the water at the level of that, and where it cannot follow a street
//! or a bank its squares are cut finer.
use crate::{
    City,
    net::{self, P, hypot, round},
    rules::{self, shape as rule},
};
use std::collections::BTreeMap;
use water::Waters;

mod brinks;
mod humps;
mod water;

/// The heights of the terrain file: whole numbers of `unit` metres, the south row first, a point
/// every `cell` metres from `corner`, in metres from the map's origin.
pub(crate) struct Grid {
    pub heights: Vec<i32>,
    pub points: [usize; 2],
    pub cell: f64,
    pub unit: f64,
    pub corner: P,
    /// The map's origin in metres from the system's.
    pub origin: P,
}

impl Grid {
    /// Bilinear at a place in metres, held to the edges.
    pub fn height_on(&self, p: P) -> f64 {
        self.height_with(p, &Before::new())
    }

    /// The same with some of its points as they were.
    pub fn height_with(&self, [x, y]: P, before: &Before) -> f64 {
        let hold = |v: f64, k: usize| {
            let last = self.points[k].saturating_sub(1);
            let g = ((v - self.corner[k]) / self.cell).clamp(0., last as f64);
            let i = (g.floor() as usize).min(self.points[k].saturating_sub(2));
            (i, g - i as f64, usize::from(last > 0))
        };
        let (i, fx, east) = hold(x, 0);
        let (j, fy, north) = hold(y, 1);
        let at = j * self.points[0] + i;
        let north = north * self.points[0];
        let h = |k: usize| f64::from(*before.get(&k).unwrap_or(&self.heights[k]));
        let south = h(at) * (1. - fx) + h(at + east) * fx;
        self.unit
            * (south * (1. - fy) + (h(at + north) * (1. - fx) + h(at + north + east) * fx) * fy)
    }

    /// The columns or rows of the grid within `reach` of what lies between two places.
    fn within(&self, axis: usize, a: f64, b: f64, reach: f64) -> std::ops::Range<usize> {
        let first = ((a.min(b) - reach - self.corner[axis]) / self.cell).ceil();
        let last = ((a.max(b) + reach - self.corner[axis]) / self.cell).floor();
        if last < 0. {
            return 0..0;
        }
        first.max(0.) as usize..(last as usize + 1).min(self.points[axis])
    }

    fn place(&self, i: usize, j: usize) -> P {
        [
            self.corner[0] + i as f64 * self.cell,
            self.corner[1] + j as f64 * self.cell,
        ]
    }
}

/// Points each way of the parts of a grid a `Sheet` has room for.
const PART: usize = 16;

/// Some numbers for each point of a grid, with room only for the parts of it that are asked for.
struct Sheet<T> {
    wide: usize,
    parts: Vec<Option<Box<[T; PART * PART]>>>,
    start: T,
}

impl<T: Copy> Sheet<T> {
    fn new(points: [usize; 2], start: T) -> Self {
        let wide = points[0].div_ceil(PART);
        Sheet {
            wide,
            parts: (0..wide * points[1].div_ceil(PART)).map(|_| None).collect(),
            start,
        }
    }

    fn at(&mut self, i: usize, j: usize) -> &mut T {
        let start = self.start;
        let part = &mut self.parts[j / PART * self.wide + i / PART];
        let part = part.get_or_insert_with(|| Box::new([start; PART * PART]));
        &mut part[j % PART * PART + i % PART]
    }

    fn get(&self, i: usize, j: usize) -> Option<&T> {
        let part = self.parts[j / PART * self.wide + i / PART].as_ref()?;
        Some(&part[j % PART * PART + i % PART])
    }

    /// Every point there is room for, with its column and row.
    fn all(&self) -> impl Iterator<Item = ([usize; 2], &T)> {
        self.parts.iter().enumerate().flat_map(move |(b, part)| {
            let corner = [b % self.wide * PART, b / self.wide * PART];
            let points = part.iter().flat_map(|part| part.iter().enumerate());
            points.map(move |(n, p)| ([corner[0] + n % PART, corner[1] + n / PART], p))
        })
    }
}

/// How far the parameter of the nearest place of a way from `a` by `d` lies, and that place's
/// offset from `p`.
fn beside(p: P, a: P, d: P, length2: f64) -> (f64, P) {
    let [px, py] = [p[0] - a[0], p[1] - a[1]];
    let t = ((px * d[0] + py * d[1]) / length2).clamp(0., 1.);
    (t, [px - t * d[0], py - t * d[1]])
}

fn or_one(v: f64) -> f64 {
    if v == 0. { 1. } else { v }
}

// ------------------------------------------------------------------ flat places

/// Where the ground is flat, by the squares of 2 km from the system's origin: what bumps a flat
/// city has come from the elevation model, and nothing but its water is shaped.
struct Flat {
    per: i64,
    /// The first point of the grid from the system's origin, and its square.
    first: [i64; 2],
    from: [i64; 2],
    wide: i64,
    flat: Vec<bool>,
}

impl Flat {
    fn new(grid: &Grid) -> Flat {
        let per = (round(rule::SQUARE_M / grid.cell) as i64).max(1);
        let first = [0, 1].map(|k| round((grid.corner[k] + grid.origin[k]) / grid.cell) as i64);
        let from = first.map(|v| v.div_euclid(per));
        let last = [0, 1].map(|k| (first[k] + grid.points[k] as i64 - 1).div_euclid(per));
        let [wide, high] = [0, 1].map(|k| last[k] - from[k] + 1);
        let flat = (0..wide * high)
            .map(|s| {
                let square = [from[0] + s % wide, from[1] + s / wide];
                let range = |k: usize| {
                    let low = (square[k] * per - first[k]).max(0) as usize;
                    let high = ((square[k] + 1) * per - first[k] + 1).min(grid.points[k] as i64);
                    // every fourth point says as much
                    (low..high.max(0) as usize).step_by(4)
                };
                let mut list: Vec<i32> = range(1)
                    .flat_map(|j| range(0).map(move |i| j * grid.points[0] + i))
                    .map(|k| grid.heights[k])
                    .collect();
                list.sort_unstable();
                let last = list.len().saturating_sub(1) as f64;
                let part = |share: f64| f64::from(list[(share * last).floor() as usize]);
                !list.is_empty() && (part(0.98) - part(0.02)) * grid.unit < rule::FLAT_M
            })
            .collect();
        Flat {
            per,
            first,
            from,
            wide,
            flat,
        }
    }

    fn at(&self, grid: &Grid, p: P) -> bool {
        let square = |k: usize| {
            let cells = (p[k] - grid.corner[k]) / grid.cell + self.first[k] as f64;
            (cells / self.per as f64).floor() as i64 - self.from[k]
        };
        let high = self.flat.len() as i64 / self.wide;
        let [i, j] = [
            square(0).clamp(0, self.wide - 1),
            square(1).clamp(0, high - 1),
        ];
        self.flat[(j * self.wide + i) as usize]
    }
}

// ------------------------------------------------------------------ streets

/// The ways on the ground that shape it, streets and rails, as places at most `STEP_M` apart, with
/// half the width of the way from each to the next, and where the places of a stretch end. Stairs
/// and paths shape nothing, nor does what lies off the ground.
#[derive(Default)]
struct Streets {
    places: Vec<P>,
    halves: Vec<f64>,
    ends: Vec<usize>,
    decks: humps::Decks,
    brinks: brinks::Brinks,
}

impl Streets {
    fn new(city: &City) -> Streets {
        let mut out = Streets::default();
        for row in city.layer("segments") {
            let road = row.road.as_deref();
            let way = rules::way_of(row.kind, road.map_or(0, |r| r.class));
            let count: usize = row.parts.iter().map(|p| p.pts.len()).sum();
            if way.light && (row.zs.is_empty() || row.zs.len() != count) {
                continue;
            }
            let raised = |v: usize| row.zs.len() == count && row.zs[v] != 0;
            let z = |v: usize| if raised(v) { f64::from(row.zs[v]) } else { 0. };
            let states = net::states(road.map_or(&[][..], |r| &r.spans), count, z);
            let oneway = road.is_some_and(|r| r.oneway);
            // as `road_room` draws it
            let points: Vec<P> = row.points().map(|q| city.at(q)).collect();
            if !row.zs.is_empty() && row.zs.len() == count {
                let zs: Vec<f64> = row.zs.iter().map(|z| f64::from(*z)).collect();
                let mut from = 0;
                for part in &row.parts {
                    let own = from..from + part.pts.len();
                    from = own.end;
                    let half =
                        |v: usize| net::half_width(way.width, &states[own.start + v], oneway);
                    out.decks.line(
                        &points[own.clone()],
                        &zs[own.clone()],
                        &states[own.start..own.end - 1],
                        way.light,
                        half,
                    );
                    out.brinks.line(
                        &points[own.clone()],
                        &zs[own.clone()],
                        &states[own.start..own.end - 1],
                        half,
                    );
                }
            }
            if way.light {
                continue;
            }
            let lies: Vec<bool> = (0..count)
                .map(|v| {
                    let state = states.get(v).copied().unwrap_or_default();
                    !state.bridge
                        && !state.hidden()
                        && !raised(v)
                        && (v + 1 == count || !raised(v + 1))
                })
                .collect();
            let mut from = 0;
            let parts: Vec<_> = row
                .parts
                .iter()
                .map(|part| {
                    let own = from..from + part.pts.len();
                    from = own.end;
                    (&points[own.clone()], &lies[own])
                })
                .collect();
            let room = net::room_in_turns(parts.into_iter());
            let class = net::half_width(way.width, &net::State::default(), oneway);
            let most = room.max(class) / 2.;
            let mut first = 0;
            for part in &row.parts {
                for (k, ends) in part.pts.windows(2).enumerate() {
                    let v = first + k;
                    if states[v].hidden() || !brinks::on_ground([z(v), z(v + 1)], &states[v]) {
                        out.stop();
                        continue;
                    }
                    let mut half = net::half_width(way.width, &states[v], oneway);
                    if !states[v].bridge {
                        half = half.min(most);
                    }
                    let [a, b] = [ends[0], ends[1]].map(|q| city.at(q));
                    let d = [b[0] - a[0], b[1] - a[1]];
                    let pieces = (hypot(d[0], d[1]) / rule::STEP_M).ceil().max(1.) as usize;
                    if out.places.len() == out.ends.last().copied().unwrap_or(0) {
                        out.places.push(a);
                        out.halves.push(half);
                    }
                    *out.halves.last_mut().expect("the place before") = half;
                    for k in 1..=pieces {
                        let at = |axis: usize| a[axis] + d[axis] * k as f64 / pieces as f64;
                        out.places.push([at(0), at(1)]);
                        out.halves.push(half);
                    }
                }
                out.stop();
                first += part.pts.len();
            }
        }
        out.brinks.walks(city);
        out
    }

    fn stop(&mut self) {
        if self.places.len() > self.ends.last().copied().unwrap_or(0) {
            self.ends.push(self.places.len());
        }
    }

    /// Give the ground beneath the streets their height, level across and evened out along; beside
    /// them it goes back to its own. Gives the places of those that do not lie in flat country
    /// with the way to their left edge.
    fn lay(&self, grid: &mut Grid, flat: &Flat) -> Vec<(P, P)> {
        let mut out = vec![];
        // for every point the weights and the weighted heights of the streets around, and how much
        // of it is theirs; in 64 bits, so that the order the streets come in changes nothing
        let mut sheet = Sheet::new(grid.points, [0f64; 3]);
        let most = round(rule::EVEN_M / rule::STEP_M) as usize;
        let mut from = 0;
        for &end in &self.ends {
            let places = &self.places[from..end];
            let halves = &self.halves[from..end];
            let n = places.len();
            // one that lies in flat country as a whole stays as it is
            if places.iter().all(|p| flat.at(grid, *p)) {
                from = end;
                continue;
            }
            // (of one that leaves it all heights count, or its first places on the hill would be evened out with none)
            let h: Vec<f64> = places.iter().map(|p| grid.height_on(*p)).collect();
            let mut before = true;
            let mut last = 0.;
            for (i, &p) in places.iter().enumerate() {
                // evened out over as many places on both sides, fewer near an end, which keeps its
                // height for what goes on there
                let k = i.min(n - 1 - i).min(most);
                let sum = h[i - k..=i + k].iter().fold(0., |sum, h| sum + h);
                let e = sum / (2 * k + 1) as f64;
                let mut lies = flat.at(grid, p);
                if !lies {
                    let a = i.min(n - 2);
                    let d = [0, 1].map(|k| places[a + 1][k] - places[a][k]);
                    let half = halves[a];
                    let by = 1. / or_one(hypot(d[0], d[1]));
                    out.push((p, [-d[1] * by * half, d[0] * by * half]));
                    let wide = half + rule::BESIDE_M;
                    let o = [-d[1] * by * wide, d[0] * by * wide];
                    let even = |h: f64| (h - e).abs() < rule::LIES_M;
                    lies = even(h[i])
                        && even(grid.height_on([p[0] + o[0], p[1] + o[1]]))
                        && even(grid.height_on([p[0] - o[0], p[1] - o[1]]));
                }
                if i > 0 && !(lies && before) {
                    beneath(
                        grid,
                        &mut sheet,
                        [places[i - 1], p],
                        [last, e],
                        halves[i - 1],
                    );
                }
                before = lies;
                last = e;
            }
            from = end;
        }
        let heights: Vec<(usize, i32)> = settled(grid, &sheet).collect();
        for (k, height) in heights {
            grid.heights[k] = height;
        }
        out
    }
}

/// What lies between two units to the last bit goes up, whatever the sums end in.
const TIE: f64 = 1e-6;

/// The points of a grid that a street lies over, each with its new height.
fn settled<'a>(
    grid: &'a Grid,
    sheet: &'a Sheet<[f64; 3]>,
) -> impl Iterator<Item = (usize, i32)> + 'a {
    let points = sheet.all().filter(|(_, [weight, ..])| *weight != 0.);
    points.map(|([i, j], [weight, sum, share])| {
        let k = j * grid.points[0] + i;
        let h = f64::from(grid.heights[k]);
        let height = round(h + share * (sum / weight / grid.unit - h) + TIE);
        (k, height as i32)
    })
}

/// The ground between two places of a street.
fn beneath(
    grid: &Grid,
    sheet: &mut Sheet<[f64; 3]>,
    [a, b]: [P; 2],
    [ha, hb]: [f64; 2],
    half: f64,
) {
    let inner = half + rule::BESIDE_M;
    let reach = inner + rule::BLEND_M;
    let d = [b[0] - a[0], b[1] - a[1]];
    let length2 = or_one(d[0] * d[0] + d[1] * d[1]);
    for j in grid.within(1, a[1], b[1], reach) {
        for i in grid.within(0, a[0], b[0], reach) {
            let (t, o) = beside(grid.place(i, j), a, d, length2);
            let d2 = o[0] * o[0] + o[1] * o[1];
            if d2 >= reach * reach {
                continue;
            }
            let share = if d2 <= inner * inner {
                1.
            } else {
                (reach - d2.sqrt()) / rule::BLEND_M
            };
            let at = sheet.at(i, j);
            // of two streets close above one another the nearer one counts
            let weight = share * share / (1. + d2);
            at[0] += weight;
            at[1] += weight * (ha + t * (hb - ha));
            at[2] = at[2].max(share);
        }
    }
}

// ------------------------------------------------------------------ the mesh

/// The drawn ground: a mesh of points every `step` metres, some of whose squares hold finer ones.
pub(crate) struct Mesh {
    pub step: f64,
    pub corner: P,
    pub points: [usize; 2],
    /// Metres, the south row first; 32 bits, as the viewer keeps them.
    pub heights: Vec<f32>,
    pub finer: Option<Finer>,
}

/// Squares of the mesh cut into `parts` each way.
pub(crate) struct Finer {
    pub parts: usize,
    /// By the square where its points begin in `heights`, `(parts + 1)^2` of them.
    pub at: Vec<Option<u32>>,
    pub heights: Vec<f32>,
}

/// The height over a square from its corners: that of the plane of the triangle that holds the place.
pub(crate) fn over_triangle([sw, se, nw, ne]: [f64; 4], [fx, fy]: P) -> f64 {
    if fx >= fy {
        sw + fx * (se - sw) + fy * (ne - se)
    } else {
        sw + fx * (ne - nw) + fy * (nw - sw)
    }
}

/// The least index and fraction of a place in a row of `points` points, held to its squares; the
/// fraction runs on beyond the ends.
fn square(place: f64, points: usize) -> (usize, f64) {
    // a negative place saturates to 0
    let i = (place.floor() as usize).min(points.saturating_sub(2));
    (i, place - i as f64)
}

impl Mesh {
    fn new(grid: &Grid, step: f64) -> Mesh {
        let points = grid
            .points
            .map(|n| (n.saturating_sub(1) as f64 * grid.cell / step - 1e-9).ceil() as usize + 1);
        let mut heights = Vec::with_capacity(points[0] * points[1]);
        for j in 0..points[1] {
            for i in 0..points[0] {
                let p = [i, j].map(|n| n as f64 * step);
                heights.push(grid.height_on([0, 1].map(|k| grid.corner[k] + p[k])) as f32);
            }
        }
        Mesh {
            step,
            corner: grid.corner,
            points,
            heights,
            finer: None,
        }
    }

    /// The points of the mesh and of its finer squares in a rectangle, with their heights.
    pub fn points_in(&self, low: P, high: P) -> impl Iterator<Item = (P, f64)> {
        let [nx, ny] = self.points;
        let range = move |k: usize, count: usize| {
            let at = |v: f64| ((v - self.corner[k]) / self.step).floor();
            let from = at(low[k]).clamp(0., count as f64) as usize;
            from..(at(high[k]) + 1.).clamp(0., count as f64) as usize
        };
        let place = move |i: f64, j: f64| {
            [
                self.corner[0] + i * self.step,
                self.corner[1] + j * self.step,
            ]
        };
        let own = range(1, ny).flat_map(move |j| {
            range(0, nx).map(move |i| {
                let h = f64::from(self.heights[j * nx + i]);
                (place(i as f64, j as f64), h)
            })
        });
        let finer = self.finer.iter().flat_map(move |finer| {
            let row = finer.parts + 1;
            range(1, ny - 1).flat_map(move |j| {
                range(0, nx - 1)
                    .filter_map(move |i| Some((i, finer.at[j * (nx - 1) + i]? as usize)))
                    .flat_map(move |(i, from)| {
                        (0..row * row).map(move |n| {
                            let at = |cell: usize, part: usize| {
                                cell as f64 + part as f64 / finer.parts as f64
                            };
                            let h = f64::from(finer.heights[from + n]);
                            (place(at(i, n % row), at(j, n / row)), h)
                        })
                    })
            })
        });
        let within = move |p: &P| (0..2).all(|k| p[k] >= low[k] && p[k] <= high[k]);
        own.chain(finer).filter(move |(p, _)| within(p))
    }

    /// The point south-west of a place, and where in its square that lies.
    pub fn place(&self, p: P) -> (usize, P) {
        let [(i, fx), (j, fy)] =
            [0, 1].map(|k| square((p[k] - self.corner[k]) / self.step, self.points[k]));
        (j * self.points[0] + i, [fx, fy])
    }

    pub fn height_at(&self, p: P) -> f64 {
        let nx = self.points[0];
        if nx < 2 || self.points[1] < 2 {
            return self.heights.first().map_or(0., |h| f64::from(*h));
        }
        let (n, at) = self.place(p);
        if let Some(finer) = &self.finer
            && let Some(from) = finer.at[n - n / nx]
        {
            let [(i, fx), (j, fy)] = at.map(|v| square(v * finer.parts as f64, finer.parts + 1));
            let row = finer.parts + 1;
            let n = from as usize + j * row + i;
            let corners = [n, n + 1, n + row, n + row + 1].map(|k| f64::from(finer.heights[k]));
            return over_triangle(corners, [fx, fy]);
        }
        over_triangle(
            [n, n + 1, n + nx, n + nx + 1].map(|k| f64::from(self.heights[k])),
            at,
        )
    }
}

/// What makes the drawn ground: the grid with its streets, their places, and the water.
struct Fit<'a> {
    grid: &'a Grid,
    places: &'a [(P, P)],
    water: Option<&'a Waters>,
    mesh: Mesh,
    /// The points of the grid beneath the streets that go onto a bridge.
    held: &'a std::collections::HashSet<usize>,
    /// The points of the mesh that lie in water, which no street moves.
    wet: Vec<bool>,
    /// The squares that are cut finer.
    cut: Vec<bool>,
}

const ROUNDS: usize = 6;
const NEAR_M: f64 = 0.1;

/// For a street's place the height it wants, the points of the mesh around it and how much each
/// of them counts.
struct Wish {
    square: usize,
    height: f32,
    points: [usize; 3],
    weights: [f64; 3],
}

impl Fit<'_> {
    fn squares(&self) -> [usize; 2] {
        self.mesh.points.map(|n| n - 1)
    }

    fn square_of(&self, p: P) -> usize {
        let [wide, high] = self.squares();
        let hold = |k: usize, count: usize| {
            let at = ((p[k] - self.mesh.corner[k]) / self.mesh.step).floor();
            at.clamp(0., (count - 1) as f64) as usize
        };
        hold(1, high) * wide + hold(0, wide)
    }

    /// The points of the mesh give way until it lies at the height of the streets.
    fn settle(&mut self, wishes: &[Wish]) {
        let count = self.mesh.heights.len();
        for _ in 0..ROUNDS {
            let mut sums = vec![0f32; count];
            let mut weights = vec![0f32; count];
            let h = &mut self.mesh.heights;
            for wish in wishes.iter().filter(|w| !self.cut[w.square]) {
                let [a, b, c] = wish.points;
                let [wa, wb, wc] = wish.weights;
                let [ha, hb, hc] = [a, b, c].map(|k| f64::from(h[k]));
                let off = (f64::from(wish.height) - wa * ha - wb * hb - wc * hc)
                    / (wa * wa + wb * wb + wc * wc);
                for (k, w) in [(a, wa), (b, wb), (c, wc)] {
                    sums[k] = (f64::from(sums[k]) + w * w * off) as f32;
                    weights[k] = (f64::from(weights[k]) + w) as f32;
                }
            }
            for k in (0..count).filter(|&k| weights[k] != 0. && !self.wet[k]) {
                h[k] = (f64::from(h[k]) + f64::from(sums[k]) / f64::from(weights[k])) as f32;
            }
        }
    }

    fn wishes(&self) -> Vec<Wish> {
        let nx = self.mesh.points[0];
        let [wide, high] = self.squares();
        let all: Vec<Wish> = self
            .places
            .iter()
            .map(|(p, _)| {
                let square = self.square_of(*p);
                let [i, j] = [square % wide, square / wide];
                let at =
                    |k: usize, n: usize| (p[k] - self.mesh.corner[k]) / self.mesh.step - n as f64;
                let [fx, fy] = [at(0, i), at(1, j)];
                // 32 bits, as the viewer keeps them
                let [u, v] = [fx.max(fy), fx.min(fy)].map(|v| f64::from(v as f32));
                let a = j * nx + i;
                Wish {
                    square,
                    height: self.grid.height_on(*p) as f32,
                    points: [a, a + if fx >= fy { 1 } else { nx }, a + nx + 1],
                    weights: [1. - u, u - v, v],
                }
            })
            .collect();
        // those in the squares in which the mesh leaves a street at all, and those around them:
        // the others stay as they are
        let mut moved = vec![false; self.cut.len()];
        for (wish, (p, _)) in all.iter().zip(self.places) {
            if (f64::from(wish.height) - self.mesh.height_at(*p)).abs() < NEAR_M {
                continue;
            }
            let [i, j] = [wish.square % wide, wish.square / wide];
            for v in j.saturating_sub(1)..=(j + 1).min(high - 1) {
                moved[v * wide..][i.saturating_sub(1)..=(i + 1).min(wide - 1)].fill(true);
            }
        }
        all.into_iter().filter(|w| moved[w.square]).collect()
    }

    /// The squares along a high bank, and those in which the mesh still leaves a street: whether
    /// there are any.
    fn leave(&mut self) -> bool {
        let [wide, high] = self.squares();
        let grid = self.grid;
        let across = self.mesh.step / grid.cell;
        if let Some(water) = self.water {
            for ([i, j], [far, level]) in water.shores.all() {
                let k = j * grid.points[0] + i;
                if !far.is_finite()
                    || f64::from(grid.heights[k]) * grid.unit - f64::from(*level) * grid.unit
                        <= rule::BANK_M
                {
                    continue;
                }
                // the squares it is a corner of or lies in
                let near = |n: usize, back: f64, count: usize| {
                    let at = ((n as f64 - back) * grid.cell / self.mesh.step).floor();
                    at.clamp(0., (count - 1) as f64) as usize
                };
                for x in [0.5, 0.].map(|back| near(i, back, wide)) {
                    for y in [0.5, 0.].map(|back| near(j, back, high)) {
                        self.cut[y * wide + x] = true;
                    }
                }
            }
        }
        // most squares are so even that no place of them can lie off
        let mut even: Vec<Option<bool>> = vec![None; self.cut.len()];
        for (p, edge) in self.places {
            for side in [-1., 0., 1.] {
                let q = [0, 1].map(|k| p[k] + side * edge[k]);
                let s = self.square_of(q);
                if self.cut[s] || *even[s].get_or_insert_with(|| self.is_even(s, across)) {
                    continue;
                }
                let own = self.grid.height_on(q);
                let own = if side == 0. {
                    f64::from(own as f32)
                } else {
                    own
                };
                if (self.mesh.height_at(q) - own).abs() > rule::OFF_M {
                    self.cut[s] = true;
                }
            }
        }
        self.cut.contains(&true)
    }

    fn is_even(&self, s: usize, across: f64) -> bool {
        let [wide, _] = self.squares();
        let nx = self.mesh.points[0];
        let [i, j] = [s % wide, s / wide];
        let n = j * nx + i;
        let corners = [n, n + 1, n + nx, n + nx + 1].map(|k| f64::from(self.mesh.heights[k]));
        let range = |n: usize, k: usize| {
            let last = ((n + 1) as f64 * across)
                .floor()
                .min((self.grid.points[k] - 1) as f64);
            (n as f64 * across).ceil() as usize..=last as usize
        };
        range(j, 1).all(|q| {
            range(i, 0).all(|p| {
                let at = [p as f64 / across - i as f64, q as f64 / across - j as f64];
                let own = f64::from(self.grid.heights[q * self.grid.points[0] + p]);
                (over_triangle(corners, at) - own * self.grid.unit).abs() <= rule::OFF_M
            })
        })
    }

    /// The height of a finer point: that of the water it lies in, or of the bank, which is high beneath a street that goes
    /// onto a bridge.
    fn height_beside(&self, p: P) -> f64 {
        let own = self.grid.height_on(p);
        let Some(water) = self.water else { return own };
        let grid = self.grid;
        let [i, j] = [0, 1].map(|k| round((p[k] - grid.corner[k]) / grid.cell) as usize);
        if let Some(level) = water.level(grid, i, j) {
            return level;
        }
        let near = [i.min(grid.points[0] - 1), j.min(grid.points[1] - 1)];
        match water.shores.get(near[0], near[1]) {
            Some([far, level])
                if far.is_finite() && !self.held.contains(&(j * grid.points[0] + i)) =>
            {
                let level = f64::from(*level) * grid.unit;
                let up = (f64::from(*far) - rule::SHORE_M) / rule::SLOPE_M;
                own.min(level + (own - level) * up.clamp(0., 1.))
            }
            _ => own,
        }
    }

    /// Cut the squares finer, with the grid's own heights. A side of such a square is straight
    /// where a square beyond is not cut, and along the borders of the viewer's blocks.
    fn refine(&mut self, start: &[f32]) {
        let parts = round(self.mesh.step / rule::FINE_M) as usize;
        let [wide, high] = self.squares();
        let [nx, ny] = self.mesh.points;
        let (step, corner) = (self.mesh.step, self.mesh.corner);
        let is_cut = |i: isize, j: isize| {
            (0..wide as isize).contains(&i)
                && (0..high as isize).contains(&j)
                && self.cut[j as usize * wide + i as usize]
        };
        let place = |i: f64, j: f64| [corner[0] + i * step, corner[1] + j * step];
        // the corners of finer squares alone, and those by the water, have the heights of these
        let mut heights = self.mesh.heights.clone();
        for j in 0..ny {
            for i in 0..nx {
                let (x, y) = (i as isize, j as isize);
                let around = [(x - 1, y - 1), (x, y - 1), (x - 1, y), (x, y)];
                let around = around.iter().filter(|(x, y)| is_cut(*x, *y)).count();
                if around == 0 {
                    continue;
                }
                let height = self.height_beside(place(i as f64, j as f64));
                if around == 4 || height < f64::from(start[j * nx + i]) {
                    heights[j * nx + i] = height as f32;
                }
            }
        }
        let mut finer = Finer {
            parts,
            at: vec![None; self.cut.len()],
            heights: vec![],
        };
        for s in (0..self.cut.len()).filter(|&s| self.cut[s]) {
            finer.at[s] = Some(finer.heights.len() as u32);
            let [i, j] = [s % wide, s / wide];
            let (x, y) = (i as isize, j as isize);
            let n = j * nx + i;
            let corners = [n, n + 1, n + nx, n + nx + 1].map(|k| f64::from(heights[k]));
            // whether the south, the north, the west and the east side bend
            let within = |n: usize| !n.is_multiple_of(rule::BLOCK);
            let bent = [
                within(j) && is_cut(x, y - 1),
                within(j + 1) && is_cut(x, y + 1),
                within(i) && is_cut(x - 1, y),
                within(i + 1) && is_cut(x + 1, y),
            ];
            for v in 0..=parts {
                for u in 0..=parts {
                    let side = [v == 0, v == parts, u == 0, u == parts];
                    let straight = match side.iter().position(|on| *on) {
                        _ if u % parts == 0 && v % parts == 0 => true,
                        Some(side) => !bent[side],
                        None => false,
                    };
                    let [fx, fy] = [u, v].map(|n| n as f64 / parts as f64);
                    let height = if straight {
                        (corners[0] * (1. - fx) + corners[1] * fx) * (1. - fy)
                            + (corners[2] * (1. - fx) + corners[3] * fx) * fy
                    } else {
                        self.height_beside(place(i as f64 + fx, j as f64 + fy))
                    };
                    finer.heights.push(height as f32);
                }
            }
        }
        self.mesh.heights = heights;
        self.mesh.finer = Some(finer);
    }
}

/// The points of a grid that were changed under decks, as they were.
pub(crate) type Before = BTreeMap<usize, i32>;

/// The drawn ground of a map with a point every `step` metres, the terrain's grid with the heights its streets give
/// it, and what of these the decks that end above the ground do not take. Without a map the terrain is drawn as it is.
pub(crate) fn shaped(city: Option<&City>, mut grid: Grid, step: f64) -> (Mesh, Grid, Before) {
    let Some(city) = city else {
        return (Mesh::new(&grid, step), grid, Before::new());
    };
    let flat = Flat::new(&grid);
    let streets = Streets::new(city);
    let water = Waters::new(city, &grid, &flat, &streets.brinks.lows);
    let mut places = streets.lay(&mut grid, &flat);
    let before = streets.even_humps(&mut grid, &flat, &mut places);
    let held = streets.hold_brinks(&mut grid, &flat, &mut places);
    let mut mesh = Mesh::new(&grid, step);
    if mesh.points.iter().any(|n| *n < 2) {
        return (mesh, grid, before);
    }
    let mut wet = vec![false; mesh.heights.len()];
    if let Some(water) = &water {
        for (k, (height, wet)) in mesh.heights.iter_mut().zip(&mut wet).enumerate() {
            let [i, j] = [k % mesh.points[0], k / mesh.points[0]]
                .map(|n| round(n as f64 * step / grid.cell) as usize);
            if let Some(level) = water.level(&grid, i, j) {
                *height = level as f32;
                *wet = true;
            }
        }
    }
    let start = mesh.heights.clone();
    let mut fit = Fit {
        grid: &grid,
        places: &places,
        water: water.as_ref(),
        held: &held,
        cut: vec![false; (mesh.points[0] - 1) * (mesh.points[1] - 1)],
        mesh,
        wet,
    };
    let wishes = fit.wishes();
    fit.settle(&wishes);
    if fit.leave() {
        fit.mesh.heights.copy_from_slice(&start);
        fit.settle(&wishes);
        fit.refine(&start);
    }
    (fit.mesh, grid, before)
}
