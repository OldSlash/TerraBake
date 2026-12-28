//! The surface of a crossing up on a bridge. Where streets join on decks the data have short pieces of road at every angle, a few
//! decimetres apart in height; drawn one by one they lie over one another like shards, each with its railing. What is built
//! there is one slab. So the pieces of such a cluster are not drawn: in their place there is one surface with the outline of
//! them all, in which slits are closed, at one height that runs evenly from one of its exits to the other; walks lie on it,
//! tracks lie over it, and a railing stands along its outer edge alone. The outline is where a field on a grid is 0 that says
//! how far a place lies from the nearest edge: it is exact along straight edges.
//!
//! The viewer's `deck-plate.js`; the arithmetic is written in its order.
use crate::net::{P, hypot};
use std::collections::{HashMap, HashSet};

/// A piece between two places where streets join is part of the surface up to this length, and no farther from the junction
/// than that.
pub(crate) const WHOLE_M: f64 = 30.;
pub(crate) const FAR_M: f64 = 45.;
/// So far it is looked for where the edges of an arm leave those of the others.
pub(crate) const REACH_M: f64 = 25.;
/// What is left between two pieces of a line, when shorter, and before the end of a deck.
pub(crate) const MERGE_M: f64 = 8.;
pub(crate) const LAST_M: f64 = 12.;
/// Half the width of a slit that is closed, and so much more of it must be than the grid can tell.
const SLIT_M: f64 = 1.1;
const SURE_M: f64 = 0.25;
/// From a road slits beside a walk are closed so far.
const BESIDE_M: f64 = 3.;
/// A hole in the surface that is no larger is none; one between it and walks that is no larger is floor.
const HOLE_M2: f64 = 10.;
const LARGE_M2: f64 = 150.;
/// Of the floor so much lies beneath what is around it.
const LAP_M: f64 = 0.3;
/// So far the surface goes on beneath an arm that leaves it, and so far beneath it, as beneath a walk, and beneath tracks.
const OVER_M: f64 = 0.25;
pub(crate) const TUCK_M: f64 = 0.02;
pub(crate) const RAILS_M: f64 = 0.06;
/// A walk so near a road lies on the surface, one farther off has its own height.
pub(crate) const ALONG_M: f64 = 2.5;
/// Blocks of so many cells may lie so far off the heights in them, to be drawn as one.
const BLOCK: usize = 4;
const EVEN_M: f64 = 0.01;
const SWEEPS: usize = 40;
/// So much farther than to the middle of its neighbours a height goes in one of them.
const MORE: f64 = 1.7;
/// Outward from the outline it is looked what goes on there.
const BEYOND_M: f64 = 0.6;
/// Of railing at least.
const LEAST_M: f64 = 1.5;
/// Of a walk between two roads that hide it.
pub(crate) const STUB_M: f64 = 4.;
const FAR: f64 = 1e9;
const PAD: f64 = 3.5;
/// Of two pieces as far from a place the first counts, whatever the sums end in.
const TIE: f64 = 1e-6;

/// A place: east, north, height.
pub(crate) type Place = [f64; 3];

/// A piece of a line. A flat end is cut `OVER_M` beyond it, another one is round; `cuts`: a place and a direction where its line
/// leaves the surface, beyond which it is not.
#[derive(Clone, Default)]
pub(crate) struct Piece {
    pub ends: [P; 2],
    pub half: f64,
    pub tops: [f64; 2],
    pub flat: [bool; 2],
    /// Where the road goes on as a deck or on the ground.
    pub exit: [bool; 2],
    pub cuts: Vec<[P; 2]>,
}
impl Piece {
    /// How far a place lies from its edge, below 0 within it, and how high it is there.
    pub(crate) fn at(&self, [x, y]: P) -> (f64, f64) {
        let (mut off, high) = self.free_at([x, y]);
        for [c, d] in &self.cuts {
            off = off.max((x - c[0]) * d[0] + (y - c[1]) * d[1] - OVER_M);
        }
        (off, high)
    }
    fn free_at(&self, [x, y]: P) -> (f64, f64) {
        let [[ax, ay], [bx, by]] = self.ends;
        let [dx, dy] = [bx - ax, by - ay];
        let long = or(hypot(dx, dy), 1e-9);
        let s = ((x - ax) * dx + (y - ay) * dy) / long;
        let side = ((x - ax) * dy - (y - ay) * dx).abs() / long - self.half;
        let high = self.tops[0] + (s / long).clamp(0., 1.) * (self.tops[1] - self.tops[0]);
        let off = if s < 0. {
            if self.flat[0] {
                side.max(-s - OVER_M)
            } else {
                hypot(x - ax, y - ay) - self.half
            }
        } else if s > long {
            if self.flat[1] {
                side.max(s - long - OVER_M)
            } else {
                hypot(x - bx, y - by) - self.half
            }
        } else {
            side
        };
        (off, high)
    }
}

fn or(v: f64, other: f64) -> f64 {
    if v == 0. { other } else { v }
}

/// How far a place lies from an outline, below 0 within it.
fn outline_at(ring: &[P], [x, y]: P) -> f64 {
    let (mut least, mut inside) = (FAR, false);
    let mut j = ring.len() - 1;
    for i in 0..ring.len() {
        let ([ax, ay], [bx, by]) = (ring[j], ring[i]);
        let [dx, dy] = [bx - ax, by - ay];
        let t = (((x - ax) * dx + (y - ay) * dy) / or(dx * dx + dy * dy, 1.)).clamp(0., 1.);
        least = least.min(hypot(x - ax - t * dx, y - ay - t * dy));
        if (ay > y) != (by > y) && x < ax + (y - ay) / (by - ay) * dx {
            inside = !inside;
        }
        j = i;
    }
    if inside { -least } else { least }
}

/// What a surface is made of: the pieces of its roads, the round corners of the junctions with their heights, and the pieces of
/// others at this height that are drawn as they are, or lie on the ground there.
#[derive(Default)]
pub(crate) struct Parts {
    pub roads: Vec<Piece>,
    pub rings: Vec<(Vec<P>, f64)>,
    pub walks: Vec<Piece>,
    pub tracks: Vec<Piece>,
    pub arms: Vec<Piece>,
    pub ground: Vec<Piece>,
}

/// The corners of a grid.
#[derive(Clone, Copy)]
pub(crate) struct Nodes {
    pub from: P,
    pub cell: f64,
    pub wide: usize,
    pub tall: usize,
}
impl Nodes {
    fn place(&self, n: usize) -> P {
        let at = [n % self.wide, n / self.wide];
        [0, 1].map(|k| self.from[k] + at[k] as f64 * self.cell)
    }
    /// Those in a box.
    fn within(&self, low: P, high: P) -> impl Iterator<Item = usize> + use<> {
        let wide = self.wide;
        let range = |axis: usize, count: usize| {
            let first = ((low[axis] - self.from[axis]) / self.cell).ceil().max(0.);
            let last = ((high[axis] - self.from[axis]) / self.cell).floor();
            first as i64..=(last as i64).min(count as i64 - 1)
        };
        let columns = range(0, wide);
        range(1, self.tall)
            .flat_map(move |j| columns.clone().map(move |i| j as usize * wide + i as usize))
    }
    /// The four beside one: west, east, south and north.
    fn beside(&self, n: usize) -> [Option<usize>; 4] {
        let i = n % self.wide;
        [
            (i > 0).then(|| n - 1),
            (i + 1 < self.wide).then_some(n + 1),
            n.checked_sub(self.wide),
            Some(n + self.wide).filter(|n| *n < self.wide * self.tall),
        ]
    }
    /// A field or heights between the corners.
    pub(crate) fn at(&self, list: &[f64], p: P) -> f64 {
        let [gx, gy] = [0, 1].map(|k| (p[k] - self.from[k]) / self.cell);
        let hold = |v: f64, count: usize| v.floor().clamp(0., (count - 2) as f64) as usize;
        let (i, j) = (hold(gx, self.wide), hold(gy, self.tall));
        let (fx, fy) = (gx - i as f64, gy - j as f64);
        let (n, wide) = (j * self.wide + i, self.wide);
        (list[n] * (1. - fx) + list[n + 1] * fx) * (1. - fy)
            + (list[n + wide] * (1. - fx) + list[n + wide + 1] * fx) * fy
    }
    /// The nodes where a field is not below 0, those that lie together at once.
    fn open(&self, field: &[f64]) -> Vec<Vec<usize>> {
        let mut seen = vec![false; field.len()];
        let mut out = vec![];
        for n in 0..field.len() {
            if seen[n] || field[n] < 0. {
                continue;
            }
            let mut own = vec![n];
            seen[n] = true;
            let mut k = 0;
            while k < own.len() {
                for m in self.beside(own[k]).into_iter().flatten() {
                    if !seen[m] && field[m] >= 0. {
                        seen[m] = true;
                        own.push(m);
                    }
                }
                k += 1;
            }
            out.push(own);
        }
        out
    }
}

/// The surface over the pieces of a cluster.
pub(crate) struct Plate {
    pub nodes: Nodes,
    pub road: Vec<f64>,
    pub arms: Vec<f64>,
    pub track: Vec<f64>,
    pub beside: Vec<f64>,
    /// Below 0 where the surface is, and where the floor between it and the walks.
    pub field: Vec<f64>,
    pub floor: Vec<f64>,
    pub heights: Vec<f64>,
    active: Vec<bool>,
}

/// The triangles of a surface by the numbers of their places, and its outline as lines of places, the surface on their left, with
/// whether a side and a railing stand along each of their edges.
pub(crate) struct Surface {
    pub places: Vec<Place>,
    pub index: Vec<[usize; 3]>,
    pub sides: Vec<(Vec<usize>, Vec<bool>)>,
}

impl Plate {
    pub(crate) fn new(nodes: Nodes, parts: &Parts) -> Plate {
        let size = nodes.wide * nodes.tall;
        let field = || vec![FAR; size];
        fn near(
            nodes: &Nodes,
            list: &[Piece],
            d: &mut [f64],
            mut put: impl FnMut(usize, f64, f64, f64),
        ) {
            for piece in list {
                let more = piece.half + PAD;
                let [p, q] = piece.ends;
                let low = [0, 1].map(|k| p[k].min(q[k]) - more);
                let high = [0, 1].map(|k| p[k].max(q[k]) + more);
                for n in nodes.within(low, high) {
                    let (own, top) = piece.at(nodes.place(n));
                    put(n, own, top, d[n]);
                    if own < d[n] {
                        d[n] = own;
                    }
                }
            }
        }
        let mut h = vec![0.; size];
        let mut road = field();
        near(&nodes, &parts.roads, &mut road, |n, own, top, was| {
            if own < was - TIE {
                h[n] = top;
            }
        });
        for (ring, top) in &parts.rings {
            let least = |k: usize| ring.iter().fold(f64::INFINITY, |l, p| l.min(p[k])) - PAD;
            let most = |k: usize| ring.iter().fold(f64::NEG_INFINITY, |l, p| l.max(p[k])) + PAD;
            for n in nodes.within([least(0), least(1)], [most(0), most(1)]) {
                if road[n] < 0. {
                    continue;
                }
                let own = outline_at(ring, nodes.place(n));
                if own < road[n] {
                    if own < road[n] - TIE {
                        h[n] = *top;
                    }
                    road[n] = own;
                }
            }
        }
        let (mut walk, mut other, mut track, mut beside) = (field(), field(), field(), field());
        let mut walk_top = vec![0.; size];
        // how high the surface may be for the tracks over it
        let mut under = field();
        near(&nodes, &parts.walks, &mut walk, |n, own, top, was| {
            if own < was - TIE {
                walk_top[n] = top;
            }
        });
        near(&nodes, &parts.tracks, &mut track, |n, own, top, _| {
            if own < 0.4 {
                under[n] = under[n].min(top - RAILS_M);
            }
        });
        near(&nodes, &parts.arms, &mut other, |_, _, _, _| ());
        let arms = other.clone();
        near(&nodes, &parts.ground, &mut beside, |_, _, _, _| ());
        for n in 0..size {
            other[n] = other[n].min(walk[n]).min(track[n]);
            beside[n] = beside[n].min(other[n]);
        }
        let all: Vec<f64> = road.iter().zip(&other).map(|(a, b)| a.min(*b)).collect();
        let closed = closed(&nodes, &all);
        // beneath an arm that goes on it lies only beside a slit
        let slit = |n: usize| n < size && closed[n] < 0. && all[n] > 0.;
        let beside_slit = |n: usize| {
            let wide = nodes.wide;
            [n, n.wrapping_sub(1), n + 1, n.wrapping_sub(wide), n + wide]
                .into_iter()
                .any(slit)
        };
        let mut f: Vec<f64> = (0..size)
            .map(|n| {
                if arms[n] < 0. && !beside_slit(n) {
                    road[n]
                } else {
                    road[n].min(closed[n].max(road[n] - BESIDE_M))
                }
            })
            .collect();
        for own in nodes.open(&f) {
            if own.len() as f64 * nodes.cell * nodes.cell <= HOLE_M2 {
                own.into_iter().for_each(|n| f[n] = -SURE_M);
            }
        }
        let floor = floor_of(&nodes, &f, &all, &closed, &other);
        // the heights: fixed where a road or a walk leaves the surface, even between
        let mut fixed = vec![false; size];
        for piece in &parts.roads {
            let [a, b] = piece.ends;
            for (end, back) in [(0, 1.), (1, -1.)] {
                if !piece.exit[end] {
                    continue;
                }
                let long = or(hypot(b[0] - a[0], b[1] - a[1]), 1e-9);
                let [dx, dy] = [0, 1].map(|k| (b[k] - a[k]) / long * back);
                let more = piece.half + 1.;
                let at = piece.ends[end];
                for n in nodes.within(at.map(|v| v - more), at.map(|v| v + more)) {
                    let [u, v] = nodes.place(n);
                    let s = (u - at[0]) * dx + (v - at[1]) * dy;
                    let off = ((u - at[0]) * dy - (v - at[1]) * dx).abs();
                    if !(-1. ..=0.6).contains(&s) || off > piece.half + 0.5 {
                        continue;
                    }
                    let rise = s / long * (piece.tops[1] - piece.tops[0]) * back;
                    h[n] = piece.tops[end] + rise - TUCK_M;
                    fixed[n] = true;
                }
            }
        }
        let mut own = vec![];
        for n in 0..size {
            if road[n] >= PAD && floor[n] >= FAR {
                continue;
            }
            own.push(n);
            // (farther from the roads nearly as the walk there)
            if road[n] >= PAD && walk[n] < FAR {
                h[n] = walk_top[n] - TUCK_M;
            }
            if !fixed[n] && walk[n] < 0.2 && road[n] > ALONG_M {
                h[n] = walk_top[n] - TUCK_M;
                fixed[n] = true;
            }
        }
        let mut active = vec![false; size];
        own.iter().for_each(|&n| active[n] = true);
        let around: Vec<Vec<usize>> = (own.iter())
            .map(|&n| {
                let near = nodes.beside(n).into_iter().flatten();
                near.filter(|m| !fixed[n] && active[*m]).collect()
            })
            .collect();
        for _ in 0..SWEEPS {
            for (&n, around) in own.iter().zip(&around) {
                if !around.is_empty() {
                    let sum = around.iter().fold(0., |sum, &m| sum + h[m]);
                    h[n] += MORE * (sum / around.len() as f64 - h[n]);
                }
                if h[n] > under[n] {
                    h[n] = under[n];
                }
            }
        }
        Plate {
            nodes,
            road,
            arms,
            track,
            beside,
            field: f,
            floor,
            heights: h,
            active,
        }
    }

    /// How high the surface is at a place, if it has a height there.
    pub(crate) fn height_at(&self, p: P) -> Option<f64> {
        let nodes = &self.nodes;
        let at = [0, 1].map(|k| ((p[k] - nodes.from[k]) / nodes.cell).floor() as i64);
        let count = [nodes.wide as i64, nodes.tall as i64];
        if (0..2).any(|k| at[k] < 0 || at[k] + 1 >= count[k]) {
            return None;
        }
        let n = at[1] as usize * nodes.wide + at[0] as usize;
        let four = [n, n + 1, n + nodes.wide, n + nodes.wide + 1];
        (four.iter().all(|&n| self.active[n])).then(|| nodes.at(&self.heights, p))
    }

    /// Whether a block of cells lies within the field and nearly as the four triangles from its middle to its sides.
    fn even(&self, n: usize, f: &[f64]) -> bool {
        let (wide, h) = (self.nodes.wide, &self.heights);
        let [a, b] = [h[n], h[n + BLOCK]];
        let [c, d] = [h[n + BLOCK * wide + BLOCK], h[n + BLOCK * wide]];
        let middle = h[n + BLOCK / 2 * wide + BLOCK / 2];
        (0..=BLOCK).all(|v| {
            (0..=BLOCK).all(|u| {
                let at = n + v * wide + u;
                let [x, y] = [u, v].map(|k| (2 * k) as f64 / BLOCK as f64 - 1.);
                // the middle of the side it lies towards, how far it is to that, and what the height rises along it
                let (side, far, rise) = if x.abs() > y.abs() {
                    if x > 0. {
                        ((b + c) / 2., x, y * (c - b) / 2.)
                    } else {
                        ((a + d) / 2., -x, y * (d - a) / 2.)
                    }
                } else if y > 0. {
                    ((c + d) / 2., y, x * (c - d) / 2.)
                } else {
                    ((a + b) / 2., -y, x * (b - a) / 2.)
                };
                f[at] < 0. && (h[at] - (middle + (far * (side - middle) + rise))).abs() <= EVEN_M
            })
        })
    }

    /// `f`: one of its fields, `down`: so far beneath the surface; `goes_on`: whether something goes on at a place at that height.
    pub(crate) fn surface(
        &self,
        f: &[f64],
        down: f64,
        goes_on: impl Fn(P, f64) -> bool,
    ) -> Surface {
        let nodes = &self.nodes;
        let (wide, tall) = (nodes.wide, nodes.tall);
        let node = |n: usize| {
            let [x, y] = nodes.place(n);
            [x, y, self.heights[n] - down]
        };
        let mut places: Vec<Place> = vec![];
        let mut numbers = HashMap::<usize, usize>::new();
        let mut number = |key: usize, place: Place| {
            *numbers.entry(key).or_insert_with(|| {
                places.push(place);
                places.len() - 1
            })
        };
        let mut index = vec![];
        let (mut order, mut next) = (vec![], HashMap::<usize, usize>::new());
        // away from the outline and where it is even it needs no cells
        let [across, up] = [wide, tall].map(|count| (count - 1) / BLOCK);
        let whole: Vec<bool> = (0..across * up)
            .map(|k| self.even(BLOCK * (k / across * wide + k % across), f))
            .collect();
        let is_whole = |i: usize, j: usize| i < across && j < up && whole[j * across + i];
        for k in (0..whole.len()).filter(|k| whole[*k]) {
            let (i, j) = (k % across, k / across);
            let mut corner = |u: usize, v: usize| {
                let n = (BLOCK * j + v) * wide + BLOCK * i + u;
                number(4 * n, node(n))
            };
            // the places between its corners only beside cells, so that no gap opens there
            let steps = |beside: bool| 0..if beside { 1 } else { BLOCK };
            let mut ring = vec![];
            ring.extend(steps(j > 0 && is_whole(i, j - 1)).map(|s| (s, 0)));
            ring.extend(steps(is_whole(i + 1, j)).map(|s| (BLOCK, s)));
            ring.extend(steps(is_whole(i, j + 1)).map(|s| (BLOCK - s, BLOCK)));
            ring.extend(steps(i > 0 && is_whole(i - 1, j)).map(|s| (0, BLOCK - s)));
            let middle = corner(BLOCK / 2, BLOCK / 2);
            let ring: Vec<usize> = ring.into_iter().map(|(u, v)| corner(u, v)).collect();
            for (s, p) in ring.iter().enumerate() {
                index.push([middle, *p, ring[(s + 1) % ring.len()]]);
            }
        }
        for j in 0..tall - 1 {
            for i in 0..wide - 1 {
                if is_whole(i / BLOCK, j / BLOCK) {
                    continue;
                }
                let n = j * wide + i;
                let around = [n, n + 1, n + wide + 1, n + wide];
                let within = around.map(|m| f[m] < 0.);
                if !within.contains(&true) {
                    continue;
                }
                // each place, and for one on the outline whether that leaves the surface there
                let mut ring: Vec<(usize, Option<bool>)> = vec![];
                for k in 0..4 {
                    let l = (k + 1) % 4;
                    if within[k] {
                        ring.push((number(4 * around[k], node(around[k])), None));
                    }
                    if within[k] != within[l] {
                        let (p, q) = (around[k].min(around[l]), around[k].max(around[l]));
                        let t = f[p] / (f[p] - f[q]);
                        let (u, v) = (node(p), node(q));
                        let at = [0, 1, 2].map(|c| u[c] + t * (v[c] - u[c]));
                        let key = 4 * p + if q == p + 1 { 1 } else { 2 };
                        ring.push((number(key, at), Some(within[k])));
                    }
                }
                for k in 1..ring.len() - 1 {
                    index.push([ring[0].0, ring[k].0, ring[k + 1].0]);
                }
                for (k, &(p, leaves)) in ring.iter().enumerate() {
                    let (q, other) = ring[(k + 1) % ring.len()];
                    let along = leaves == Some(true) && other.is_some() && ring.len() > 2;
                    if along && next.insert(p, q).is_none() {
                        order.push(p);
                    }
                }
            }
        }
        let starts: HashSet<usize> = next.values().copied().collect();
        let mut left = next;
        let mut lines = vec![];
        let first = order.iter().filter(|p| !starts.contains(p));
        for &p in first.chain(&order) {
            let mut line = vec![p];
            let mut at = p;
            while let Some(q) = left.remove(&at) {
                line.push(q);
                at = q;
            }
            if line.len() > 1 {
                lines.push(line);
            }
        }
        let sides = (lines.into_iter())
            .map(|line| {
                let bare = bare(&places, &line, &goes_on);
                (line, bare)
            })
            .collect();
        Surface {
            places,
            index,
            sides,
        }
    }
}

/// A field that is below 0 in the slits between the pieces and in these: where no disc of the width of a slit reaches from
/// outside.
fn closed(nodes: &Nodes, all: &[f64]) -> Vec<f64> {
    let reach = ((SLIT_M + 1.) / nodes.cell).ceil() as usize;
    let of = |(n, &own): (usize, &f64)| {
        if own <= 0. || own >= 2. * SLIT_M {
            return own.min(1.);
        }
        let mut far = FAR;
        let (i, j) = (n % nodes.wide, n / nodes.wide);
        for v in j.saturating_sub(reach)..=(j + reach).min(nodes.tall - 1) {
            for u in i.saturating_sub(reach)..=(i + reach).min(nodes.wide - 1) {
                let d = all[v * nodes.wide + u];
                if d >= SLIT_M {
                    let way = hypot(u as f64 - i as f64, v as f64 - j as f64) * nodes.cell;
                    far = far.min(way - (d - SLIT_M));
                }
            }
        }
        (SLIT_M - far + SURE_M).min(1.)
    };
    all.iter().enumerate().map(of).collect()
}

/// The field of the floor: the holes between the surface, the walks and the tracks, and the slits farther from the roads.
fn floor_of(nodes: &Nodes, f: &[f64], all: &[f64], closed: &[f64], other: &[f64]) -> Vec<f64> {
    let (wide, tall, size) = (nodes.wide, nodes.tall, f.len());
    let solid: Vec<f64> = (0..size).map(|n| all[n].min(closed[n]).min(f[n])).collect();
    let mut is = vec![false; size];
    for own in nodes.open(&solid) {
        let rim =
            |&n: &usize| n < wide || n >= size - wide || n % wide == 0 || n % wide == wide - 1;
        if !own.iter().any(rim) && own.len() as f64 * nodes.cell * nodes.cell <= LARGE_M2 {
            own.into_iter().for_each(|n| is[n] = true);
        }
    }
    for n in 0..size {
        is[n] |= solid[n] < 0. && all[n] > 0. && f[n] >= 0.;
    }
    let mut out = vec![FAR; size];
    for n in (0..size).filter(|&n| is[n]) {
        let (i, j) = (n % wide, n / wide);
        for v in j.saturating_sub(2)..=(j + 2).min(tall - 1) {
            for u in i.saturating_sub(2)..=(i + 2).min(wide - 1) {
                let m = v * wide + u;
                let own = if is[m] { -1. } else { closed[m] };
                out[m] = (-f[m] - LAP_M).max(-other[m] - LAP_M).max(own);
            }
        }
    }
    out
}

/// Along which edges of an outline a side and a railing stand: where nothing goes on beyond it.
fn bare(places: &[Place], line: &[usize], goes_on: impl Fn(P, f64) -> bool) -> Vec<bool> {
    let (mut bare, mut long) = (vec![], vec![]);
    for ends in line.windows(2) {
        let [a, b] = [places[ends[0]], places[ends[1]]];
        let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        let d = or(hypot(dx, dy), 1e-9);
        let at = [
            (a[0] + b[0]) / 2. + dy / d * BEYOND_M,
            (a[1] + b[1]) / 2. - dx / d * BEYOND_M,
        ];
        bare.push(!goes_on(at, (a[2] + b[2]) / 2.));
        long.push(d);
    }
    // no piece of railing by itself, and no gap in one
    for (is, least) in [(false, 1.), (true, LEAST_M)] {
        let mut from = 0;
        while from < bare.len() {
            let (mut to, mut sum) = (from, 0.);
            while to < bare.len() && bare[to] == bare[from] {
                sum += long[to];
                to += 1;
            }
            if bare[from] == is && sum < least && (from > 0 || to < bare.len()) {
                bare[from..to].fill(!is);
            }
            from = to;
        }
    }
    bare
}
