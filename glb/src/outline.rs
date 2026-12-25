//! Outlines into triangles, by cutting off ears.
//!
//! Everything is decided on whole numbers of a tenth of a millimetre, so that a corner lies on a
//! line or beside it and never "almost". The holes are joined to the outer ring first, each by a
//! bridge from its easternmost corner to one it can see. Then the corners that stick out are cut
//! off one after another. A grid over the corners tells which of them could lie in the way, so that
//! the time grows about as the number of corners does.
//!
//! An outline may touch itself, in a point or along an edge. One that crosses itself has no
//! whole set of triangles: it is given back as failed, never filled roughly.

/// Why an outline gave no triangles.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Failed(pub &'static str);

impl std::fmt::Display for Failed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for Failed {}

/// The outline covers nothing.
pub const NO_AREA: Failed = Failed("outline without area");
/// The outline crosses itself, or a hole lies outside.
pub const NOT_WHOLE: Failed = Failed("outline that cannot be cut into triangles");

use terrabake_reader::Part;

/// The role of a part that is a hole.
const HOLE: i8 = 1;

type Point = [i64; 2];

const STEPS_PER_METRE: f64 = 1e4;
/// The widest an outline may be in steps: twice the product of two such lengths fits 64 bits.
const WIDEST: f64 = 1.5e9;
/// With fewer corners than this it is faster to look at every one than to keep a grid.
const FEW: usize = 24;

/// The triangles of an outline: ring 0 outside, the others holes. The corners are counted through the
/// rings; every triangle runs counter-clockwise in the plane of east and north. A ring may run
/// either way and may repeat its first corner at its end.
pub fn triangulate(rings: &[Vec<[f64; 2]>]) -> Result<Vec<[u32; 3]>, Failed> {
    let Some(outer) = rings.first() else {
        return Err(NO_AREA);
    };
    let steps = Steps::of(outer);
    let mut first = outer.len();
    let mut polygon = Polygon::default();
    let whole = steps.ring(outer, 0, true);
    if whole.is_empty() {
        return Err(NO_AREA);
    }
    let holes = rings[1..].iter().map(|ring| {
        let hole = steps.ring(ring, first, false);
        first += ring.len();
        hole
    });
    let holes: Vec<_> = holes.filter(|hole| !hole.is_empty()).collect();
    let corners = whole.len() + holes.iter().map(|hole| hole.len() + 2).sum::<usize>();
    polygon.reserve(corners);
    polygon.add_ring(&whole);
    polygon.join(&holes)?;
    let triangles = polygon.cut()?;
    if triangles.is_empty() {
        Err(NO_AREA)
    } else {
        Ok(triangles)
    }
}

/// The polygons of an area's parts: each outer ring with the holes that follow it, as the numbers of the
/// parts.
pub fn polygons(parts: &[Part]) -> Vec<std::ops::Range<usize>> {
    let mut out: Vec<std::ops::Range<usize>> = vec![];
    for (n, part) in parts.iter().enumerate() {
        match out.last_mut() {
            Some(last) if part.role == HOLE => last.end = n + 1,
            _ => out.push(n..n + 1),
        }
    }
    out
}

/// Twice the area a ring encloses, over 0 when it runs counter-clockwise.
pub fn twice_area(ring: &[[f64; 2]]) -> f64 {
    let Some(&[x, y]) = ring.first() else {
        return 0.;
    };
    // from the first corner, so that nothing is lost far from the origin
    let from = |p: [f64; 2]| [p[0] - x, p[1] - y];
    let pairs = ring.windows(2).map(|w| (from(w[0]), from(w[1])));
    pairs.map(|(a, b)| a[0] * b[1] - a[1] * b[0]).sum()
}

/// The step an outline is measured in, and the place it is counted from.
struct Steps {
    from: [f64; 2],
    per_metre: f64,
}

impl Steps {
    fn of(outer: &[[f64; 2]]) -> Steps {
        let mut low = [f64::INFINITY; 2];
        let mut high = [f64::NEG_INFINITY; 2];
        for p in outer {
            for k in 0..2 {
                low[k] = low[k].min(p[k]);
                high[k] = high[k].max(p[k]);
            }
        }
        let wide = (high[0] - low[0]).max(high[1] - low[1]);
        let mut per_metre = STEPS_PER_METRE;
        while wide * per_metre > WIDEST {
            per_metre /= 10.0;
        }
        Steps {
            from: [low[0].floor(), low[1].floor()],
            per_metre,
        }
    }

    /// The corners of a ring that differ from the one before, with their numbers, counter-clockwise
    /// or clockwise. Empty when it covers nothing.
    fn ring(&self, ring: &[[f64; 2]], first: usize, counter_clockwise: bool) -> Vec<(Point, u32)> {
        let mut out: Vec<(Point, u32)> = Vec::with_capacity(ring.len());
        for (n, p) in ring.iter().enumerate() {
            let at = [0, 1].map(|k| ((p[k] - self.from[k]) * self.per_metre).round() as i64);
            if out.last().is_none_or(|last| last.0 != at) {
                out.push((at, (first + n) as u32));
            }
        }
        while out.len() > 1 && out[0].0 == out[out.len() - 1].0 {
            out.pop();
        }
        let area: i128 = (1..out.len().max(2) - 1)
            .map(|i| i128::from(cross(out[0].0, out[i].0, out[i + 1].0)))
            .sum();
        if area == 0 {
            out.clear();
        } else if (area > 0) != counter_clockwise {
            out.reverse();
        }
        out
    }
}

/// Twice the area of the triangle a, b, c: over 0 when c lies to the left of the way from a to b.
#[inline]
fn cross(a: Point, b: Point, c: Point) -> i64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

/// Whether the way from `at` to `to` begins inside the corner that `before`, `at`, `after` make, the
/// inside being on the left.
fn opens_to(before: Point, at: Point, after: Point, to: Point) -> bool {
    let turn = cross(before, at, after);
    let (left_of_after, left_of_before) = (cross(at, after, to) > 0, cross(before, at, to) > 0);
    match turn {
        0 if (before[0] - at[0]) * (after[0] - at[0])
            + (before[1] - at[1]) * (after[1] - at[1])
            > 0 =>
        {
            true
        }
        1.. => left_of_after && left_of_before,
        _ => left_of_after || left_of_before,
    }
}

/// Where the way east from a corner of a hole first meets the polygon.
struct Hit {
    edge: usize,
    /// How far, as a fraction: over, under (more than 0).
    far: (i64, i64),
}

/// The corners of a ring that touches itself where a hole was joined, as a list linked both ways.
#[derive(Default)]
struct Polygon {
    at: Vec<Point>,
    number: Vec<u32>,
    before: Vec<u32>,
    after: Vec<u32>,
}

impl Polygon {
    fn reserve(&mut self, corners: usize) {
        self.at.reserve(corners);
        self.number.reserve(corners);
        self.before.reserve(corners);
        self.after.reserve(corners);
    }

    fn add(&mut self, at: Point, number: u32) -> usize {
        self.at.push(at);
        self.number.push(number);
        self.before.push(0);
        self.after.push(0);
        self.at.len() - 1
    }

    fn link(&mut self, a: usize, b: usize) {
        self.after[a] = b as u32;
        self.before[b] = a as u32;
    }

    fn next(&self, i: usize) -> usize {
        self.after[i] as usize
    }

    fn previous(&self, i: usize) -> usize {
        self.before[i] as usize
    }

    fn add_ring(&mut self, ring: &[(Point, u32)]) -> usize {
        let first = self.at.len();
        for &(at, number) in ring {
            self.add(at, number);
        }
        for k in 1..ring.len() {
            self.link(first + k - 1, first + k);
        }
        self.link(first + ring.len() - 1, first);
        first
    }

    /// Joins the holes, the easternmost first: what a bridge going east meets is then joined already.
    fn join(&mut self, holes: &[Vec<(Point, u32)>]) -> Result<(), Failed> {
        let mut order: Vec<(usize, usize)> = holes
            .iter()
            .enumerate()
            .map(|(k, hole)| {
                (
                    k,
                    (0..hole.len())
                        .max_by_key(|&i| (hole[i].0[0], -hole[i].0[1]))
                        .unwrap_or(0),
                )
            })
            .collect();
        order.sort_by_key(|&(k, i)| (-holes[k][i].0[0], holes[k][i].0[1], k));
        for (k, east) in order {
            self.join_one(&holes[k], east)?;
        }
        Ok(())
    }

    fn join_one(&mut self, hole: &[(Point, u32)], east: usize) -> Result<(), Failed> {
        let n = hole.len();
        let (from, number) = hole[east];
        let sides = [hole[(east + n - 1) % n].0, hole[(east + 1) % n].0];
        let joined = self.at.len();
        // a corner or an edge of what is joined already that the hole touches here
        let mut touched: Option<(usize, bool)> = None;
        let mut hit: Option<Hit> = None;
        for v in 0..joined {
            let (a, b) = (self.at[v], self.at[self.next(v)]);
            if a[0] < from[0] && b[0] < from[0]
                || a[1] < from[1] && b[1] < from[1]
                || a[1] > from[1] && b[1] > from[1]
            {
                continue;
            }
            if a == from {
                let before = self.at[self.previous(v)];
                if sides
                    .iter()
                    .all(|&side| side == before || side == b || opens_to(before, a, b, side))
                {
                    touched = Some((v, true));
                    break;
                }
                continue;
            }
            let turn = cross(a, b, from);
            if turn == 0 && b != from && a[0].min(b[0]) <= from[0] {
                if sides.iter().all(|&side| cross(a, b, side) >= 0) {
                    touched = Some((v, false));
                    break;
                }
                continue;
            }
            // seen from inside an edge goes north
            if a[1] < b[1] && turn > 0 {
                // east of `from` by turn / (b north - a north)
                let far = (turn, b[1] - a[1]);
                let nearer = hit.as_ref().is_none_or(|h| {
                    i128::from(far.0) * i128::from(h.far.1)
                        < i128::from(h.far.0) * i128::from(far.1)
                });
                if nearer {
                    hit = Some(Hit { edge: v, far });
                }
            }
        }
        let first = self.add_ring(hole);
        let east = first + east;
        let last = self.previous(east);
        match touched {
            Some((corner, true)) => {
                let after = self.next(corner);
                let own = self.next(east);
                self.link(corner, own);
                self.link(east, after);
            }
            Some((edge, false)) => {
                let after = self.next(edge);
                self.link(edge, east);
                let again = self.add(from, number);
                self.link(last, again);
                self.link(again, after);
            }
            None => {
                let to = self.seen(from, &hit.ok_or(NOT_WHOLE)?, joined);
                let after = self.next(to);
                let again = self.add(from, number);
                let back = self.add(self.at[to], self.number[to]);
                self.link(to, east);
                self.link(last, again);
                self.link(again, back);
                self.link(back, after);
            }
        }
        Ok(())
    }

    /// A corner seen from `from`, whose way east meets an edge at `hit`: the edge's eastern end, or,
    /// when others lie before it, the one nearest to the way east.
    fn seen(&self, from: Point, hit: &Hit, joined: usize) -> usize {
        let (a, b) = (hit.edge, self.next(hit.edge));
        let (pa, pb) = (self.at[a], self.at[b]);
        let end = if pa[0] > pb[0] { a } else { b };
        let mut best = self.at[end];
        // north or south of the way east: mirrored, so that it is always north
        let side = if best[1] >= from[1] { 1 } else { -1 };
        for v in 0..joined {
            let q = self.at[v];
            if q[0] < from[0] || (q[1] - from[1]) * side < 0 || q == from || cross(pa, pb, q) < 0 {
                continue;
            }
            let turn = cross(from, best, q) * side;
            if turn < 0 || turn == 0 && q[0] - from[0] < best[0] - from[0] {
                best = q;
            }
        }
        // where holes were joined several corners lie at one place: the one that is open to here
        let same = |v: &usize| self.at[*v] == best;
        (0..joined)
            .filter(same)
            .find(|&v| opens_to(self.at[self.previous(v)], best, self.at[self.next(v)], from))
            .or_else(|| (0..joined).find(same))
            .unwrap_or(end)
    }

    /// Cuts the polygon into triangles.
    fn cut(&mut self) -> Result<Vec<[u32; 3]>, Failed> {
        let n = self.at.len();
        let mut out = Vec::with_capacity(n.saturating_sub(2));
        let mut alive = vec![true; n];
        let mut left = n;
        let mut doubtful: Vec<usize> = (0..n).collect();
        self.take_spikes(&mut doubtful, &mut alive, &mut left);
        let mut grid = Grid::default();
        if left > FEW {
            grid.build(self, &alive, left);
        }
        let mut i = 0;
        let mut turned = 0; // corners looked at since the last cut
        let mut patience = Patience::Whole;
        while left > 3 {
            while !alive[i] {
                i = self.next(i);
            }
            let (a, c) = (self.previous(i), self.next(i));
            let turn = cross(self.at[a], self.at[i], self.at[c]);
            // corners in one line stay as long as others can be cut, so that no triangle's edge
            // passes over a corner
            let cut = turn > 0 && self.is_ear([a, i, c], &grid, patience)
                || turn == 0 && patience == Patience::Flat;
            if !cut {
                turned += 1;
                i = c;
                if turned > left {
                    turned = 0;
                    patience = match patience {
                        Patience::Whole => Patience::Over,
                        Patience::Over => Patience::Flat,
                        Patience::Flat => return Err(NOT_WHOLE),
                    };
                }
                continue;
            }
            if turn > 0 {
                out.push([a, i, c].map(|v| self.number[v]));
            }
            alive[i] = false;
            self.link(a, c);
            left -= 1;
            turned = 0;
            patience = Patience::Whole;
            // going on two corners further gives fewer long thin triangles
            i = self.next(c);
            doubtful.extend([a, c]);
            self.take_spikes(&mut doubtful, &mut alive, &mut left);
            if left <= FEW {
                grid.corners = 0;
            } else if 2 * left < grid.corners {
                grid.build(self, &alive, left);
            }
        }
        if left == 3 {
            while !alive[i] {
                i = self.next(i);
            }
            let last = [self.previous(i), i, self.next(i)];
            match cross(self.at[last[0]], self.at[last[1]], self.at[last[2]]) {
                1.. => out.push(last.map(|v| self.number[v])),
                0 => {}
                _ => return Err(NOT_WHOLE),
            }
        }
        Ok(out)
    }

    /// Takes out the corners where the polygon stands still or turns back on itself: there it is
    /// without width, and which side of it is inside could not be told.
    fn take_spikes(&mut self, doubtful: &mut Vec<usize>, alive: &mut [bool], left: &mut usize) {
        while let Some(v) = doubtful.pop() {
            if !alive[v] || *left < 3 {
                continue;
            }
            let (before, after) = (self.previous(v), self.next(v));
            let (a, b, c) = (self.at[before], self.at[v], self.at[after]);
            let back = (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0;
            if a == b || cross(a, b, c) == 0 && back {
                alive[v] = false;
                self.link(before, after);
                *left -= 1;
                doubtful.extend([before, after]);
            }
        }
    }

    /// Whether the triangle a, b, c of three corners in turn can be cut off.
    fn is_ear(&self, [a, b, c]: [usize; 3], grid: &Grid, patience: Patience) -> bool {
        let corners = [self.at[a], self.at[b], self.at[c]];
        if grid.corners > 0 {
            return grid.near(corners, |v, own| {
                // cut off already, when nothing leads to it any more
                self.next(self.previous(v)) != v || v == b || !self.bars(v, own, corners, patience)
            });
        }
        let mut v = c;
        while v != b {
            if self.bars(v, self.at[v], corners, patience) {
                return false;
            }
            v = self.next(v);
        }
        true
    }

    /// Whether the corner `v` at `at`, or an edge that begins or ends there, lies in the triangle.
    #[inline]
    fn bars(&self, v: usize, at: Point, [a, b, c]: [Point; 3], patience: Patience) -> bool {
        let inside = [cross(a, b, at), cross(b, c, at), cross(c, a, at)];
        if inside[0] < 0 || inside[1] < 0 || inside[2] < 0 {
            return false;
        }
        if inside[0] > 0 && inside[1] > 0 && inside[2] > 0 {
            return true;
        }
        if inside[2] == 0 && at != a && at != c && patience == Patience::Whole {
            return true;
        }
        // on its edge: does the polygon go on into it?
        [self.previous(v), self.next(v)].into_iter().any(|w| {
            let w = self.at[w];
            (inside[0] > 0 || cross(a, b, w) > 0)
                && (inside[1] > 0 || cross(b, c, w) > 0)
                && (inside[2] > 0 || cross(c, a, w) > 0)
        })
    }
}

/// What is cut off, in turn, when nothing better is found.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Patience {
    /// Triangles whose new edge passes over no other corner.
    Whole,
    /// Also those.
    Over,
    /// Also a corner that lies in one line with its neighbours.
    Flat,
}

/// The corners by the squares of a grid.
#[derive(Default)]
struct Grid {
    /// Of how many corners it was made; 0: there is none.
    corners: usize,
    low: Point,
    size: i64,
    wide: usize,
    /// Where the corners of each square begin in `inside`.
    starts: Vec<u32>,
    inside: Vec<(Point, u32)>,
}

impl Grid {
    fn build(&mut self, polygon: &Polygon, alive: &[bool], left: usize) {
        let all = || {
            (0..alive.len())
                .filter(|&v| alive[v])
                .map(|v| (polygon.at[v], v as u32))
        };
        let mut low = [i64::MAX; 2];
        let mut high = [i64::MIN; 2];
        for (p, _) in all() {
            for k in 0..2 {
                low[k] = low[k].min(p[k]);
                high[k] = high[k].max(p[k]);
            }
        }
        let sides = [0, 1].map(|k| (high[k] - low[k] + 1) as f64);
        // about two corners a square, and no more squares than corners however long the outline is
        let size = (2.0 * sides[0] * sides[1] / left as f64)
            .sqrt()
            .max(2.0 * sides[0].max(sides[1]) / left as f64);
        self.size = (size as i64).max(1);
        self.low = low;
        self.wide = ((high[0] - low[0]) / self.size + 1) as usize;
        let high = ((high[1] - low[1]) / self.size + 1) as usize;
        self.starts.clear();
        self.starts.resize(self.wide * high + 1, 0);
        for (p, _) in all() {
            let square = self.square(p);
            self.starts[square] += 1;
        }
        let mut sum = 0;
        for start in &mut self.starts {
            sum += *start;
            *start = sum;
        }
        self.inside.clear();
        self.inside.resize(left, ([0; 2], 0));
        for corner in all() {
            let square = self.square(corner.0);
            self.starts[square] -= 1;
            self.inside[self.starts[square] as usize] = corner;
        }
        self.corners = left;
    }

    fn square(&self, p: Point) -> usize {
        let [i, j] = [0, 1].map(|k| ((p[k] - self.low[k]) / self.size) as usize);
        j * self.wide + i
    }

    /// Whether `good` holds for every corner in the box around three.
    fn near(&self, [a, b, c]: [Point; 3], good: impl Fn(usize, Point) -> bool) -> bool {
        let low = [0, 1].map(|k| a[k].min(b[k]).min(c[k]));
        let high = [0, 1].map(|k| a[k].max(b[k]).max(c[k]));
        let [i0, j0] = [0, 1].map(|k| ((low[k] - self.low[k]) / self.size) as usize);
        let [i1, j1] = [0, 1].map(|k| ((high[k] - self.low[k]) / self.size) as usize);
        for j in j0..=j1 {
            let row = j * self.wide;
            let run = self.starts[row + i0] as usize..self.starts[row + i1 + 1] as usize;
            for &(p, v) in &self.inside[run] {
                if p[0] >= low[0]
                    && p[0] <= high[0]
                    && p[1] >= low[1]
                    && p[1] <= high[1]
                    && !good(v as usize, p)
                {
                    return false;
                }
            }
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ring(c: &[f64]) -> Vec<[f64; 2]> {
        c.chunks(2).map(|p| [p[0], p[1]]).collect()
    }

    /// The triangles' area, each counter-clockwise and with its middle inside the outline.
    fn area(rings: &[Vec<[f64; 2]>]) -> f64 {
        let points: Vec<[f64; 2]> = rings.concat();
        let triangles = triangulate(rings).expect("whole");
        let mut sum = 0.0;
        for t in triangles {
            let [a, b, c] = t.map(|k| points[k as usize]);
            let twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            assert!(twice > 0.0, "counter-clockwise");
            sum += twice / 2.0;
            let middle = [0, 1].map(|k| (a[k] + b[k] + c[k]) / 3.0);
            assert!(holds(rings, middle), "{middle:?} lies outside");
        }
        sum
    }

    fn holds(rings: &[Vec<[f64; 2]>], p: [f64; 2]) -> bool {
        let mut inside = false;
        for ring in rings {
            for (i, a) in ring.iter().enumerate() {
                let b = ring[(i + 1) % ring.len()];
                if (a[1] > p[1]) != (b[1] > p[1])
                    && p[0] < a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
                {
                    inside = !inside;
                }
            }
        }
        inside
    }

    #[track_caller]
    fn check(rings: &[Vec<[f64; 2]>], expected: f64) {
        let mut turned = rings.to_vec();
        for _ in 0..4 {
            let got = area(&turned);
            assert!(
                (got - expected).abs() < 1e-9 * expected,
                "{got} and not {expected}"
            );
            // a quarter further round: the bridges then go another way through the outline
            for p in turned.iter_mut().flatten() {
                *p = [-p[1], p[0]];
            }
        }
        for ring in &mut turned {
            ring.reverse();
        }
        let got = area(&turned);
        assert!(
            (got - expected).abs() < 1e-9 * expected,
            "the other way round: {got} and not {expected}"
        );
    }

    #[test]
    fn square() {
        check(&[ring(&[0., 0., 10., 0., 10., 10., 0., 10.])], 100.0);
        assert_eq!(
            triangulate(&[ring(&[0., 0., 10., 0., 10., 10., 0., 10.])])
                .unwrap()
                .len(),
            2
        );
    }

    #[test]
    fn corner_that_goes_in() {
        check(
            &[ring(&[
                0., 0., 20., 0., 20., 10., 10., 10., 10., 20., 0., 20.,
            ])],
            300.0,
        );
    }

    #[test]
    fn court() {
        let outer = ring(&[0., 0., 30., 0., 30., 20., 0., 20.]);
        check(
            &[outer, ring(&[10., 5., 10., 15., 20., 15., 20., 5.])],
            500.0,
        );
    }

    #[test]
    fn several_holes() {
        let outer = ring(&[0., 0., 40., 0., 40., 40., 0., 40.]);
        let hole = |x: f64, y: f64| ring(&[x, y, x + 5., y, x + 5., y + 5., x, y + 5.]);
        // in one row, above one another, and one hidden behind another
        let holes = [
            hole(5., 5.),
            hole(15., 5.),
            hole(25., 5.),
            hole(5., 15.),
            hole(5., 25.),
            hole(17., 21.),
        ];
        let all: Vec<_> = std::iter::once(outer).chain(holes).collect();
        check(&all, 1600.0 - 150.0);
    }

    #[test]
    fn repeated_points() {
        let twice = ring(&[
            0., 0., 0., 0., 10., 0., 10., 0., 10., 5., 10., 10., 0., 10., 0., 0.,
        ]);
        check(std::slice::from_ref(&twice), 100.0);
        // the corner in the middle of an edge is used: three triangles and no edge that passes over it
        assert_eq!(triangulate(&[twice]).unwrap().len(), 3);
    }

    #[test]
    fn touching_itself() {
        // two squares that meet in a point, as one ring
        let point = ring(&[
            0., 0., 10., 0., 10., 10., 20., 10., 20., 20., 10., 20., 10., 10., 0., 10.,
        ]);
        check(&[point], 200.0);
        // a hole that touches the outer ring with a corner, at a corner and in the middle of an edge
        let outer = ring(&[0., 0., 20., 0., 20., 20., 0., 20.]);
        check(
            &[outer.clone(), ring(&[20., 20., 10., 15., 15., 10.])],
            400.0 - 37.5,
        );
        check(
            &[outer.clone(), ring(&[20., 10., 10., 15., 10., 5.])],
            400.0 - 50.0,
        );
        // a hole that touches it on both sides, and holes that touch each other in a corner
        check(
            &[outer.clone(), ring(&[0., 10., 10., 5., 20., 10., 10., 15.])],
            400.0 - 100.0,
        );
        let two = [
            ring(&[5., 5., 10., 5., 10., 10., 5., 10.]),
            ring(&[10., 10., 15., 10., 15., 15., 10., 15.]),
        ];
        check(
            &[outer.clone(), two[0].clone(), two[1].clone()],
            400.0 - 50.0,
        );
        // a slit: there and back again
        let slit = ring(&[0., 0., 10., 0., 10., 5., 5., 5., 10., 5., 10., 10., 0., 10.]);
        check(&[slit], 100.0);
    }

    #[test]
    fn hole_in_line_with_a_corner() {
        let outer = ring(&[
            0., 0., 20., 0., 20., 5., 30., 5., 30., 15., 20., 15., 20., 20., 0., 20.,
        ]);
        check(&[outer, ring(&[5., 5., 5., 15., 15., 10.])], 450.0);
    }

    #[test]
    fn without_area() {
        for flat in [
            &[0., 0., 10., 0., 20., 0.][..],
            &[0., 0., 10., 0., 5., 0.],
            &[0., 0., 10., 0.],
            &[],
        ] {
            assert_eq!(triangulate(&[ring(flat)]), Err(NO_AREA));
        }
        assert_eq!(triangulate(&[]), Err(NO_AREA));
        // a hole without area takes nothing away
        let outer = ring(&[0., 0., 10., 0., 10., 10., 0., 10.]);
        assert_eq!(
            triangulate(&[outer, ring(&[2., 2., 5., 5., 8., 8.])])
                .unwrap()
                .len(),
            2
        );
    }

    #[test]
    fn crossing_itself() {
        // both halves of a bow tie are alike, or one is larger
        assert_eq!(
            triangulate(&[ring(&[0., 0., 10., 10., 10., 0., 0., 10.])]),
            Err(NO_AREA)
        );
        assert_eq!(
            triangulate(&[ring(&[0., 0., 30., 10., 30., 0., 0., 20.])]),
            Err(NOT_WHOLE)
        );
        // a hole outside
        let outer = ring(&[0., 0., 10., 0., 10., 10., 0., 10.]);
        assert_eq!(
            triangulate(&[outer, ring(&[20., 0., 30., 0., 30., 5.])]),
            Err(NOT_WHOLE)
        );
    }

    #[test]
    fn many_corners() {
        // a coast of a comb's shape with an island in every bay
        let n = 2000;
        let mut coast = vec![];
        let mut rings = vec![];
        for k in 0..n {
            let x = f64::from(k) * 10.0;
            coast.extend([
                [x, 0.0],
                [x + 4.0, 100.0 + f64::from(k % 7)],
                [x + 6.0, 100.0],
            ]);
            rings.push(ring(&[x + 3., -10., x + 5., -10., x + 4., -5.]));
        }
        coast.extend([[f64::from(n) * 10.0, -50.0], [0.0, -50.0]]);
        let twice: f64 = (0..coast.len())
            .map(|i| (coast[i], coast[(i + 1) % coast.len()]))
            .map(|(a, b)| a[0] * b[1] - a[1] * b[0])
            .sum();
        rings.insert(0, coast);
        let got = {
            let points = rings.concat();
            let triangles = triangulate(&rings).unwrap();
            assert_eq!(triangles.len(), points.len() + 2 * n as usize - 2);
            triangles
                .iter()
                .map(|t| {
                    let [a, b, c] = t.map(|k| points[k as usize]);
                    ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2.0
                })
                .sum::<f64>()
        };
        let expected = twice.abs() / 2.0 - 5.0 * f64::from(n);
        assert!(
            (got - expected).abs() < 1e-9 * expected,
            "{got} and not {expected}"
        );
    }
}
