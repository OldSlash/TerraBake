//! A line followed from a meeting point, and what a piece of it covers.
use super::Out;
use crate::{
    goes_on::NONE,
    net::{P, between, hypot, midway},
    rules,
};

/// The way from a line's vertex to its left edge, for a half width of 1, where the direction `a` turns
/// into `b`.
pub(crate) fn miter(a: P, b: P) -> P {
    let mut x = -(a[1] + b[1]);
    let mut y = a[0] + b[0];
    let mut long = hypot(x, y);
    if long < 1e-9 {
        (x, y, long) = (-a[1], a[0], 1.);
    }
    let across = (y * a[0] - x * a[1]).max(1e-6);
    let scale = (long / across).min(rules::MITER_LIMIT) / long;
    [x * scale, y * scale]
}

/// How a strip leaves a sharp turn at a place, where the direction `p` turns into `q`: its corners on the line that
/// halves the turn, and those beside it, as one goes on. The inner corner is that of the miter, the outer
/// ones lie on a circle.
pub(crate) fn round_end(at: P, p: P, q: P, half: f64) -> ([P; 2], [P; 2]) {
    let left = p[0] * q[1] - p[1] * q[0] > 0.; // it turns to the left, where the inner corner is then
    let m = [-(p[1] + q[1]), p[0] + q[0]];
    let long = match hypot(m[0], m[1]) {
        0. => 1.,
        long => long,
    };
    let scale = (long / (m[1] * p[0] - m[0] * p[1]).max(1e-6)).min(rules::MITER_LIMIT);
    let w = if left { half } else { -half };
    let inner = [0, 1].map(|k| at[k] + w * scale * m[k] / long);
    let outer = [0, 1].map(|k| at[k] - w * m[k] / long);
    let beside = [at[0] + w * q[1], at[1] - w * q[0]];
    if left {
        ([inner, outer], [inner, beside])
    } else {
        ([outer, inner], [beside, inner])
    }
}

/// A place of a way.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Station {
    pub at: P,
    /// Metres from the point along the way.
    pub s: f64,
    /// Its vertex, `NONE` where it has none, and the edge that goes on from there.
    pub vertex: usize,
    pub edge: usize,
    /// The way to its left edge for a half width of 1.
    pub out: P,
}

/// A line followed from a meeting point.
#[derive(Clone, Debug, Default)]
pub(crate) struct Way(pub Vec<Station>);

impl Way {
    pub fn long(&self) -> f64 {
        self.0[self.0.len() - 1].s
    }

    pub fn push(&mut self, at: P, s: f64, vertex: usize, edge: usize) {
        self.0.push(Station {
            at,
            s,
            vertex,
            edge,
            out: [0.; 2],
        });
    }

    /// The direction of the piece after a station.
    pub fn to(&self, n: usize) -> P {
        let (a, b) = (&self.0[n], &self.0[n + 1]);
        [0, 1].map(|k| (b.at[k] - a.at[k]) / (b.s - a.s))
    }

    /// Finds the ways to its left edge at every station. `back`: the direction from the point of the
    /// way it goes on from.
    pub fn offsets(&mut self, back: Option<P>) {
        let last = self.0.len() - 1;
        for n in 0..=last {
            let before = match (n, back) {
                (0, Some(back)) => back.map(|v| -v),
                (0, None) => self.to(0),
                _ => self.to(n - 1),
            };
            self.0[n].out = miter(before, self.to(n.min(last - 1)));
        }
    }

    /// The number of the station before a place along it, and how far between it and the next one the
    /// place lies, 0 to 1.
    pub fn find(&self, s: f64) -> (usize, f64) {
        let last = self.0.len() - 2;
        let n = (0..last).find(|&n| self.0[n + 1].s > s).unwrap_or(last);
        let (from, to) = (self.0[n].s, self.0[n + 1].s);
        (n, ((s - from) / (to - from)).clamp(0., 1.))
    }

    /// The place so far along it.
    pub fn place(&self, s: f64) -> P {
        let (n, t) = self.find(s);
        midway(self.0[n].at, self.0[n + 1].at, t)
    }

    /// How far along it a place lies beside it: the metres to the foot of the shortest way from there,
    /// counted on straight ahead for a place behind its beginning or beyond its end; and how far to the
    /// side of it the place lies.
    pub fn foot(&self, [x, y]: P) -> (f64, f64) {
        let (mut near, mut at) = (f64::INFINITY, 0.);
        for n in 0..self.0.len() - 1 {
            let ([dx, dy], own) = (self.to(n), &self.0[n]);
            let long = self.0[n + 1].s - own.s;
            let s = ((x - own.at[0]) * dx + (y - own.at[1]) * dy)
                .min(long)
                .max(0.);
            let away = hypot(own.at[0] + s * dx - x, own.at[1] + s * dy - y);
            if away < near {
                (near, at) = (away, own.s + s);
            }
        }
        if at > 0. && at < self.long() {
            return (at, near);
        }
        let last = self.0.len() - 1;
        let (k, n) = if at == 0. { (0, 0) } else { (last, last - 1) };
        let ([dx, dy], own) = (self.to(n), self.0[k].at);
        let (px, py) = (x - own[0], y - own[1]);
        let on = px * dx + py * dy;
        let along = if at == 0. {
            on.min(0.)
        } else {
            at + on.max(0.)
        };
        (along, (px * dy - py * dx).abs())
    }

    /// A point of its edge, `w` metres to the left, `s` metres along it; before it begins, straight back.
    pub fn edge(&self, w: f64, s: f64) -> P {
        if s <= 0. {
            let (own, to) = (&self.0[0], self.to(0));
            return [0, 1].map(|k| own.at[k] + w * own.out[k] + s * to[k]);
        }
        let (n, t) = self.find(s);
        let side = |own: &Station| [0, 1].map(|k| own.at[k] + w * own.out[k]);
        midway(side(&self.0[n]), side(&self.0[n + 1]), t)
    }
}

/// What a piece of a way covers, a convex quadrilateral, and how high it lies.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Quad {
    /// The way out it is a piece of, whether that lies on the ground, and half its width.
    pub out: Out,
    pub ground: bool,
    pub half: f64,
    /// Its left corner at the beginning and at the end, its right one at the end and at the beginning.
    pub corners: [P; 4],
    /// From where to where along its way, and how high there.
    pub s: [f64; 2],
    pub z: [f64; 2],
}

impl Quad {
    /// Its sides as half planes: inside where `x * nx + y * ny + c >= 0`. None where it has no area.
    pub fn sides(&self) -> Sides {
        let c = &self.corners;
        let next = |k: usize| c[(k + 1) % 4];
        let area = (0..4).fold(0., |sum, k| {
            sum + (c[k][0] * next(k)[1] - next(k)[0] * c[k][1])
        });
        let mut out = Sides {
            list: [[0.; 3]; 4],
            count: 0,
            empty: area.abs() < 1e-6,
        };
        let turn = if area > 0. { 1. } else { -1. };
        for (k, [x, y]) in c.iter().enumerate() {
            let nx = turn * (y - next(k)[1]);
            let ny = turn * (next(k)[0] - x);
            // two corners in one place are no side
            if nx.abs() + ny.abs() > 1e-6 {
                out.list[out.count] = [nx, ny, -(nx * x + ny * y)];
                out.count += 1;
            }
        }
        out
    }

    /// Its height beside its middle at a place not farther from it than half its width and `more`, and how
    /// far along the way that is.
    pub fn height_at(&self, [x, y]: P, more: f64) -> Option<(f64, f64)> {
        let [c0, c1, c2, c3] = self.corners;
        let half = |a: P, b: P| [(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.];
        let (a, b) = (half(c0, c3), half(c1, c2));
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let long = hypot(dx, dy);
        if long == 0. {
            return None;
        }
        let t = ((x - a[0]) * dx + (y - a[1]) * dy) / (long * long);
        let wide = |a: P, b: P| hypot(a[0] - b[0], a[1] - b[1]);
        let wide = wide(c0, c3).max(wide(c1, c2)) / 2.;
        let off = ((x - a[0]) * dy - (y - a[1]) * dx).abs() / long;
        if !(0. ..=1.).contains(&t) || off > wide + more {
            return None;
        }
        Some((
            between(self.z[0], self.z[1], t),
            between(self.s[0], self.s[1], t.clamp(0., 1.)),
        ))
    }
}

pub(crate) struct Sides {
    list: [[f64; 3]; 4],
    count: usize,
    empty: bool,
}
impl Sides {
    /// The part of the way from `p` by `way` inside, as two fractions of it.
    pub fn holds(&self, p: P, way: P) -> Option<[f64; 2]> {
        if self.empty {
            return None;
        }
        let (mut from, mut to) = (0f64, 1f64);
        for [nx, ny, c] in &self.list[..self.count] {
            let at = nx * p[0] + ny * p[1] + c;
            let by = nx * way[0] + ny * way[1];
            if by > 1e-9 {
                from = from.max(-at / by);
            } else if by < -1e-9 {
                to = to.min(-at / by);
            } else if at < -1e-6 {
                return None;
            }
        }
        (to >= from).then_some([from, to])
    }
}

/// How far along a way its first bend lies that is left out where its end is cut at `s` on either side and
/// goes straight on from there to its first cross-section at `clear`; without end where none lies beside
/// that.
pub(crate) fn bend_in(way: &Way, s: [f64; 2], clear: f64) -> f64 {
    use super::{BEND_M, LEAST_M};
    let near = s[0].min(s[1]).max(0.);
    let list = &way.0;
    if list.len() < 3 || list[1].s >= clear - LEAST_M {
        return f64::INFINITY;
    }
    let ([ax, ay], [bx, by]) = (way.place(near), way.place(clear));
    let long = match hypot(bx - ax, by - ay) {
        0. => 1.,
        long => long,
    };
    list[1..]
        .iter()
        .take_while(|own| own.s < clear - LEAST_M)
        .find(|own| {
            let [x, y] = own.at;
            own.s > near + LEAST_M
                && ((x - ax) * (by - ay) - (y - ay) * (bx - ax)).abs() / long > BEND_M
        })
        .map_or(f64::INFINITY, |own| own.s)
}

/// The vertex of a station, if it has one.
pub(crate) fn vertex(own: &Station) -> Option<usize> {
    (own.vertex != NONE).then_some(own.vertex)
}
