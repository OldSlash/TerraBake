//! Whether a point off the ground is better joined, by what is really drawn there: its lines are
//! laid out twice, each by itself and joined, on a small grid, and the two are compared by what one
//! sees of them.
use crate::{
    joints::{Cut, on_border, way::Quad},
    net::{P, between, hypot, midway},
};
use std::rc::Rc;

/// Metres of a cell, and the most cells on a side.
const CELL_M: f64 = 0.5;
const MOST: usize = 144;
/// The most ways that are looked at.
const ARMS: usize = 8;
/// So far around a place that is gone it is looked for.
const THICK: [P; 4] = [[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]];
/// Two surfaces in one plane.
const EVEN_M: f64 = 0.03;
/// A step one sees.
const SEEN_M: f64 = 0.12;
/// More than this apart they are two decks, one over the other.
const APART_M: f64 = 2.5;
/// Metres along an edge from the end of a parapet.
const BESIDE_M: f64 = 0.7;
/// So near an edge a parapet guards it that stands within the deck.
const GUARD_M: f64 = 3.;
/// So far beside the old one an edge is another one.
const MOVED_M: f64 = 0.4;
/// So far from a surface that is gone another one covers its place.
const OVER_M: f64 = 2.5;

/// What a joint adds: deck or road that is gone and lines over themselves in square metres, steps in
/// square metres of their faces, and deck edges without a parapet in metres.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Judged {
    pub gone: f64,
    pub twice: f64,
    pub step: f64,
    pub open: f64,
}
impl Judged {
    /// Whether it is more than a joint may add.
    pub fn harms(&self) -> bool {
        self.gone > 0.25 || self.twice > 0.5 || self.step > 0.75 || self.open > 0.75
    }
}

/// A way out of the joint.
pub(crate) struct Laying {
    /// Its direction.
    pub to: P,
    /// It lies on the ground.
    pub lies: bool,
    /// Its pieces drawn by itself and, if they are others, as joined; an end that is cut at others is
    /// its pieces with `cut`.
    pub quads: Vec<Quad>,
    pub own: Option<Vec<Quad>>,
    pub cut: Option<Rc<Cut>>,
    /// Where it has no parapet when it is joined, but had one: the side, and from where to where in
    /// metres along it.
    pub open: Vec<(usize, f64, f64)>,
    /// On which sides another deck goes on beside it.
    pub kerbs: [bool; 2],
}

/// The corners of a piece of a line, left and right at its beginning and at its end, each east, north
/// and height, and from where to where along the way it lies.
struct Piece {
    corners: [[f64; 3]; 4],
    s: [f64; 2],
}
type Laid = Vec<Piece>;

/// The two triangles of a piece.
const FACES: [[usize; 3]; 2] = [[0, 1, 2], [1, 3, 2]];

/// The pieces of a way as they are.
fn plain(quads: &[Quad]) -> Laid {
    let place = |[x, y]: P, z: f64| [x, y, z];
    let piece = |quad: &Quad| {
        let ([l0, l1, r1, r0], [z0, z1]) = (quad.corners, quad.z);
        Piece {
            corners: [place(l0, z0), place(r0, z0), place(l1, z1), place(r1, z1)],
            s: quad.s,
        }
    };
    quads.iter().map(piece).collect()
}

/// Those of an end that ends at others, of the same way drawn by itself.
fn cut_off(quads: &[Quad], cut: &Cut) -> Laid {
    let mut out = vec![];
    let Some(last) = quads.last() else {
        return out;
    };
    let (corners, long) = (cut.look(0), last.s[1]);
    let mut stations = vec![cut.from];
    // what lies on the ground goes straight from its corners to the first cross-section behind them
    let ends = quads.iter().map(|quad| quad.s[1]);
    stations.extend(ends.filter(|s| cut.keep || *s > cut.clear + 0.05));
    if cut.keep {
        stations.extend(corners.s);
        stations.extend(cut.guard.then_some(cut.clear));
        stations.extend(cut.climb.map(|climb| climb.to));
    } else {
        stations.push(cut.clear);
    }
    stations.extend(corners.border.iter().map(|place| place[0]));
    stations.retain(|s| *s >= cut.from && *s <= long);
    stations.sort_by(f64::total_cmp);
    let mut q = 0;
    for (n, pair) in stations.windows(2).enumerate() {
        let (a, b) = (pair[0], pair[1]);
        if b - a < 1e-3 {
            continue;
        }
        while q + 1 < quads.len() && quads[q].s[1] <= (a + b) / 2. {
            q += 1;
        }
        let at = |s, side, first| corner(&quads[q], cut, s, side, first);
        out.push(Piece {
            corners: [
                at(a, 0, n == 0),
                at(a, 1, n == 0),
                at(b, 0, false),
                at(b, 1, false),
            ],
            s: [a, b],
        });
    }
    out
}

/// The left or the right corner of a cut end at a place along its way; `first`: where it begins.
fn corner(quad: &Quad, cut: &Cut, s: f64, side: usize, first: bool) -> [f64; 3] {
    let ([c0, c1, c2, c3], [s0, s1], [z0, z1]) = (quad.corners, quad.s, quad.z);
    let ends = cut.look(0);
    let t = if s1 > s0 { (s - s0) / (s1 - s0) } else { 0. };
    let [x, y] = if t > 0.001 && t < 0.999 {
        // a cross-section between two vertices stands square to the way, as it is drawn
        let half = |a: P, b: P| [(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.];
        let (m, n) = (half(c0, c3), half(c1, c2));
        let long = match hypot(n[0] - m[0], n[1] - m[1]) {
            0. => 1.,
            long => long,
        };
        let (dx, dy) = ((n[0] - m[0]) / long, (n[1] - m[1]) / long);
        let wide = |c: P, m: P| (c[0] - m[0]) * -dy + (c[1] - m[1]) * dx;
        let w = between(wide(c0, m), wide(c1, n), t) * if side == 1 { -1. } else { 1. };
        let [x, y] = midway(m, n, t);
        [x - w * dy, y + w * dx]
    } else if side == 1 {
        midway(c3, c2, t)
    } else {
        midway(c0, c1, t)
    };
    let climb = cut.climb.map_or(0., |climb| {
        climb.by * ((climb.to - s) / (climb.to - climb.from).max(0.01)).clamp(0., 1.)
    });
    let z = between(z0, z1, t) + climb;
    if !first && (!cut.keep || s > ends.s[side]) {
        return [x, y, z];
    }
    let border = &ends.border;
    if !border.is_empty() && cut.far == Some(side) {
        return on_border(border, s);
    }
    let [x, y] = ends.at[side];
    [x, y, cut.heights.map_or(z, |heights| heights[side])]
}

/// The cells a joint is laid out on: the corner in the south-west, and how many there are.
#[derive(Clone, Copy)]
struct Grid {
    from: P,
    cells: [usize; 2],
}
impl Grid {
    fn size(&self) -> usize {
        self.cells[0] * self.cells[1]
    }
}

/// The heights of the surfaces of one drawing over the cells of a grid, each way's in a layer of its
/// own, and how much of a way lies over itself in one plane.
struct Drawn {
    z: Vec<Vec<f32>>,
    laid: Vec<Laid>,
    twice: f64,
}

impl Drawn {
    /// Lays the ways out; those that are not in `changes` count nothing of what lies over itself.
    fn new(laid: Vec<Laid>, grid: Grid, changes: &[bool]) -> Drawn {
        let mut out = Drawn {
            z: vec![],
            laid: vec![],
            twice: 0.,
        };
        for (way, changes) in laid.iter().zip(changes) {
            let mut z = vec![f32::NAN; grid.size()];
            let mut twice = 0.;
            for piece in way {
                for face in FACES {
                    lay(face.map(|k| piece.corners[k]), grid, &mut z, &mut twice);
                }
            }
            out.z.push(z);
            if *changes {
                out.twice += twice;
            }
        }
        out.laid = laid;
        out
    }

    /// The faces of the steps between different ways beside some cells, which are marked in `changed`, in
    /// square metres.
    fn steps(&self, grid: Grid, cells: &[usize], changed: &[bool]) -> f64 {
        let [nx, _] = grid.cells;
        let mut sum = 0.;
        for &c in cells {
            let i = c % nx;
            if i + 1 < nx {
                sum += self.step(c, 1);
            }
            if c + nx < grid.size() {
                sum += self.step(c, nx);
            }
            if i > 0 && !changed[c - 1] {
                sum += self.step(c - 1, 1);
            }
            if c >= nx && !changed[c - nx] {
                sum += self.step(c - nx, nx);
            }
        }
        sum
    }

    /// Those between a cell and the one `by` farther on.
    fn step(&self, c: usize, by: usize) -> f64 {
        // the least way from a height to a surface over a cell, and whose that is
        let nearest = |c: usize, z: f64| {
            let mut found = (f64::INFINITY, usize::MAX);
            for (b, own) in self.z.iter().enumerate() {
                let off = (f64::from(own[c]) - z).abs();
                if off < found.0 {
                    found = (off, b);
                }
            }
            found
        };
        let mut sum = 0.;
        for (a, own) in self.z.iter().enumerate() {
            let here = f64::from(own[c]);
            if here.is_nan() {
                continue;
            }
            let (least, who) = nearest(c + by, here);
            if who == usize::MAX || who == a || !(SEEN_M..=APART_M).contains(&least) {
                continue;
            }
            if nearest(c, f64::from(self.z[who][c + by])).0 >= SEEN_M {
                sum += CELL_M * least;
            }
        }
        sum
    }
}

/// Lays one triangle of a way over the cells whose middles it covers.
fn lay(corners: [[f64; 3]; 3], grid: Grid, z: &mut [f32], twice: &mut f64) {
    let place = |p: [f64; 3]| {
        let [x, y] = [0, 1].map(|k| (p[k] - grid.from[k]) / CELL_M - 0.5);
        (x, y)
    };
    let [(ax, ay), (bx, by), (cx, cy)] = corners.map(place);
    let d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if d.abs() < 1e-7 {
        return;
    }
    let [nx, ny] = grid.cells;
    let range = |[a, b, c]: [f64; 3], n: usize| {
        let from = a.min(b).min(c).ceil().max(0.);
        (from, a.max(b).max(c).floor().min(n as f64 - 1.))
    };
    let (i0, i1) = range([ax, bx, cx], nx);
    let (j0, j1) = range([ay, by, cy], ny);
    let mut j = j0;
    while j <= j1 {
        // the row between the two sides it crosses, and one more on either end
        let sides = [(ax, ay, bx, by), (bx, by, cx, cy), (cx, cy, ax, ay)];
        let (mut from, mut to) = (f64::INFINITY, f64::NEG_INFINITY);
        for (px, py, qx, qy) in sides {
            if py != qy && !(py < j && qy < j) && !(py > j && qy > j) {
                let x = px + (qx - px) * (j - py) / (qy - py);
                (from, to) = (from.min(x), to.max(x));
            }
        }
        let last = i1.min(to.floor() + 1.);
        let mut i = i0.max(from.ceil() - 1.);
        while i <= last {
            let u = ((i - ax) * (cy - ay) - (cx - ax) * (j - ay)) / d;
            let v = ((bx - ax) * (j - ay) - (i - ax) * (by - ay)) / d;
            if u >= 0. && v >= 0. && u + v < 1. {
                let own = &mut z[j as usize * nx + i as usize];
                let [a, b, c] = corners.map(|p| p[2]);
                let h = a + u * (b - a) + v * (c - a);
                let before = f64::from(*own);
                if (before - h).abs() < EVEN_M {
                    *twice += CELL_M * CELL_M;
                }
                if before.is_nan() || h > before {
                    *own = h as f32;
                }
            }
            i += 1.;
        }
        j += 1.;
    }
}

/// Whether a surface of another way than `but` lies at a place within `most` metres of a height, and no lower
/// than `least` gives for its way.
fn covered(
    laid: &[Laid],
    but: Option<usize>,
    [x, y, z]: [f64; 3],
    most: f64,
    least: impl Fn(usize) -> f64,
) -> bool {
    laid.iter().enumerate().any(|(a, pieces)| {
        if Some(a) == but {
            return false;
        }
        let least = least(a);
        pieces.iter().any(|piece| {
            FACES.iter().any(|face| {
                let [p, q, r] = face.map(|k| piece.corners[k]);
                let d = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
                if d.abs() < 1e-7 {
                    return false;
                }
                let u = ((x - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / d;
                let v = ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) / d;
                if !(u >= -1e-6 && v >= -1e-6 && u + v <= 1. + 1e-6) {
                    return false;
                }
                let h = p[2] + u * (q[2] - p[2]) + v * (r[2] - p[2]);
                (h - z).abs() <= most && h >= least
            })
        })
    })
}

/// How far a place lies from the way between two corners.
fn beside(p: [f64; 3], q: [f64; 3], [x, y]: P) -> f64 {
    let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
    let long = match dx * dx + dy * dy {
        0. => 1.,
        long => long,
    };
    let t = (((x - p[0]) * dx + (y - p[1]) * dy) / long).clamp(0., 1.);
    hypot(p[0] + t * dx - x, p[1] + t * dy - y)
}

/// Whether a place, so far from the joint, lies beyond the line of another way as one sees it from the
/// line of the way `own`: what stood out there was the corner of a square end, which is cut off on
/// purpose.
fn beyond(ways: &[Laying], own: usize, [ux, uy]: P) -> bool {
    let [dx, dy] = ways[own].to;
    let t = (ux * dx + uy * dy).max(0.);
    let (ex, ey) = (t * dx - ux, t * dy - uy);
    ways.iter().enumerate().any(|(b, by)| {
        let [bx, by] = by.to;
        let across = bx * ey - by * ex;
        if b == own || across.abs() < 1e-9 {
            return false;
        }
        let k = -(bx * uy - by * ux) / across;
        k > 0. && k < 1. && (ux + k * ex) * bx + (uy + k * ey) * by > 0.
    })
}

/// The corners of a piece on its left or its right side.
fn edge(piece: &Piece, side: usize) -> ([f64; 3], [f64; 3]) {
    (piece.corners[side], piece.corners[side + 2])
}

/// What the joint of a point changes. It lies at a place and is looked at as far as `reach`. `ground`: how
/// high the ground is drawn at a place. What lies on it is always seen, since the viewer pulls it toward the
/// eye, what stands only above it: the first metres of a ramp often lie under a bulge of the ground.
pub(crate) fn judge(ways: &[Laying], at: P, reach: f64, ground: impl Fn(P) -> f64) -> Judged {
    let ways = &ways[..ways.len().min(ARMS)];
    let changes: Vec<bool> = ways
        .iter()
        .map(|way| way.cut.is_some() || way.own.is_some())
        .collect();
    let alone: Vec<Laid> = ways.iter().map(|way| plain(&way.quads)).collect();
    let joined: Vec<Laid> = ways
        .iter()
        .map(|way| {
            let own = way.own.as_ref().unwrap_or(&way.quads);
            match &way.cut {
                Some(cut) => cut_off(own, cut),
                None => plain(own),
            }
        })
        .collect();
    let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
    for p in alone
        .iter()
        .chain(&joined)
        .flatten()
        .flat_map(|piece| piece.corners)
    {
        for k in 0..2 {
            (low[k], high[k]) = (low[k].min(p[k]), high[k].max(p[k]));
        }
    }
    // no farther than the joint reaches
    let from = [0, 1].map(|k| low[k].max(at[k] - reach));
    let cells = [0, 1].map(|k| {
        let wide = high[k].min(at[k] + reach) - from[k];
        ((wide / CELL_M).ceil().max(0.) as usize).min(MOST)
    });
    let grid = Grid { from, cells };
    let alone = Drawn::new(alone, grid, &changes);
    let joined = Drawn::new(joined, grid, &changes);
    // the cells where a way is drawn otherwise: the most of it is drawn as before
    let mut changed = vec![false; grid.size()];
    let mut cells = vec![];
    for (a, _) in changes.iter().enumerate().filter(|(_, changes)| **changes) {
        for (c, (before, after)) in alone.z[a].iter().zip(&joined.z[a]).enumerate() {
            // (a line that hangs on another lies a little higher or lower all along)
            let same = (f64::from(*before) - f64::from(*after)).abs() < EVEN_M;
            if !same && !(before.is_nan() && after.is_nan()) && !changed[c] {
                changed[c] = true;
                cells.push(c);
            }
        }
    }
    let count = cells
        .iter()
        .filter(|c| gone(ways, [&alone, &joined], grid, at, **c, &ground));
    let gone = count.fold(0., |sum, _| sum + CELL_M * CELL_M);
    let open =
        without_parapet(ways, &joined) + without_guard(ways, [&alone, &joined], &changes, reach);
    let step = if cells.is_empty() {
        0.
    } else {
        joined.steps(grid, &cells, &changed) - alone.steps(grid, &cells, &changed)
    };
    Judged {
        gone,
        twice: joined.twice - alone.twice,
        step,
        open,
    }
}

/// Whether what one saw in a cell is gone.
fn gone(
    ways: &[Laying],
    [alone, joined]: [&Drawn; 2],
    grid: Grid,
    at: P,
    cell: usize,
    ground: impl Fn(P) -> f64,
) -> bool {
    let [nx, _] = grid.cells;
    let place = [cell % nx, cell / nx];
    let p = [0, 1].map(|k| grid.from[k] + (place[k] as f64 + 0.5) * CELL_M);
    let ground = ground(p);
    (0..ways.len()).any(|a| {
        let h = f64::from(alone.z[a][cell]);
        if h.is_nan() || (!ways[a].lies && h < ground) {
            return false;
        }
        let there = ways.iter().zip(&joined.z).any(|(way, z)| {
            let z = f64::from(z[cell]);
            (z - h).abs() <= OVER_M && (way.lies || z >= ground)
        });
        // nor is a seam as thin as a hair a hole
        !there
            && !beyond(ways, a, [p[0] - at[0], p[1] - at[1]])
            && !THICK.iter().any(|by| {
                let p = [p[0] + by[0], p[1] + by[1], h];
                covered(&joined.laid, None, p, OVER_M, |a| {
                    if ways[a].lies {
                        f64::NEG_INFINITY
                    } else {
                        ground
                    }
                })
            })
    })
}

/// Whether nothing goes on beside an edge of a way, at a place on it.
fn is_open(joined: &Drawn, own: usize, p: [f64; 3], out: P) -> bool {
    ![0.15, 0.4].iter().any(|by| {
        let p = [p[0] + by * out[0], p[1] + by * out[1], p[2]];
        covered(&joined.laid, Some(own), p, 1., |_| f64::NEG_INFINITY)
    })
}

/// The way out of a deck beside the edge from `p` to `q`, `long` metres long.
fn outward(p: [f64; 3], q: [f64; 3], long: f64, side: usize) -> P {
    let turn = if side == 1 { 1. } else { -1. };
    [(q[1] - p[1]) / long * turn, -(q[0] - p[0]) / long * turn]
}

fn on_edge(p: [f64; 3], q: [f64; 3], t: f64) -> [f64; 3] {
    [0, 1, 2].map(|k| between(p[k], q[k], t))
}

/// Metres of the edges that lost their parapet and beside which nothing goes on.
fn without_parapet(ways: &[Laying], joined: &Drawn) -> f64 {
    let mut open = 0.;
    for (a, way) in ways.iter().enumerate() {
        for &(side, from, to) in &way.open {
            for piece in &joined.laid[a] {
                // by the parapet that goes on from its ends nothing looks open
                let start = if from > 0. { from + BESIDE_M } else { 0. };
                let (s0, s1) = (start.max(piece.s[0]), (to - BESIDE_M).min(piece.s[1]));
                if s1 - s0 < 0.05 {
                    continue;
                }
                let (p, q) = edge(piece, side);
                let long = hypot(q[0] - p[0], q[1] - p[1]);
                if long < 1e-3 {
                    continue;
                }
                let out = outward(p, q, long, side);
                let parts = ((s1 - s0) / CELL_M).ceil();
                for i in 0..parts as usize {
                    let s = s0 + (i as f64 + 0.5) * (s1 - s0) / parts;
                    let t = (s - piece.s[0]) / (piece.s[1] - piece.s[0]);
                    if is_open(joined, a, on_edge(p, q, t), out) {
                        open += (s1 - s0) / parts;
                    }
                }
            }
        }
    }
    open
}

/// Metres of the edges that had only a kerb, or nothing, since another deck goes on beside them: such an
/// edge is open where it has moved away from that, or where a parapet guarded it that is left out now, one
/// that ran within the other deck.
fn without_guard(
    ways: &[Laying],
    [alone, joined]: [&Drawn; 2],
    changes: &[bool],
    reach: f64,
) -> f64 {
    // the parapets that are left out now, by places on them
    let mut left: Vec<P> = vec![];
    for (a, way) in ways.iter().enumerate() {
        for &(side, from, to) in &way.open {
            for piece in &alone.laid[a] {
                let mut s = from.max(piece.s[0]) + CELL_M / 2.;
                while s < to.min(piece.s[1]).min(reach) {
                    let t = (s - piece.s[0]) / (piece.s[1] - piece.s[0]);
                    let (p, q) = edge(piece, side);
                    let [x, y, _] = on_edge(p, q, t);
                    left.push([x, y]);
                    s += CELL_M;
                }
            }
        }
    }
    let guarded = |[x, y]: P| left.iter().any(|p| hypot(p[0] - x, p[1] - y) < GUARD_M);
    let mut open = 0.;
    for (a, way) in ways.iter().enumerate() {
        for side in 0..2 {
            if !way.kerbs[side] || (!changes[a] && left.is_empty()) {
                continue;
            }
            for piece in joined.laid[a].iter().take_while(|piece| piece.s[0] < reach) {
                let (p, q) = edge(piece, side);
                let long = hypot(q[0] - p[0], q[1] - p[1]);
                if long < 1e-3 {
                    continue;
                }
                let out = outward(p, q, long, side);
                let parts = (long / CELL_M).ceil();
                for i in 0..parts as usize {
                    let t = (i as f64 + 0.5) / parts;
                    if between(piece.s[0], piece.s[1], t) > reach {
                        break;
                    }
                    let place = on_edge(p, q, t);
                    let at = [place[0], place[1]];
                    let moved = alone.laid[a].iter().all(|before| {
                        let (p, q) = edge(before, side);
                        beside(p, q, at) > MOVED_M
                    });
                    if (moved || guarded(at)) && is_open(joined, a, place, out) {
                        open += long / parts;
                    }
                }
            }
        }
    }
    open
}
