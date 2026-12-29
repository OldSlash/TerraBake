//! A building cut across a slope into sections, as the viewer's `houses.js` cuts it: its rings are
//! parted where the cuts run through the building and nowhere else, so that a yard stays open and
//! no strip is left over.
use crate::net::{P, round};

/// No cut runs nearer past a corner than this, in units, so that whole units do not turn the outline
/// over there; it is moved on by twice as much some times.
const CLEAR: [f64; 2] = [1., 0.01];
const TRIES: usize = 10;

/// A ring of a section, in units of the file.
#[derive(Clone, Debug)]
pub struct Ring {
    pub points: Vec<P>,
    /// Of the edge from each point to the next: the section that lies behind it, or `None` where
    /// it is of the outline.
    pub beside: Vec<Option<usize>>,
    pub hole: bool,
}

/// The outline with a point more wherever a cut runs through it, all rings in one list.
#[derive(Default)]
struct Outline {
    points: Vec<P>,
    /// The number of the point after each.
    next: Vec<usize>,
    /// The cut each lies on, and how far along it.
    cut: Vec<Option<usize>>,
    along: Vec<f64>,
    /// Between which cuts the way to the next one runs.
    slab: Vec<usize>,
    /// Where the same cut goes on beyond the building it leaves here.
    mate: Vec<usize>,
}

/// A way around a piece: the points, and whether a cut leads from each to the next.
struct Way {
    first: usize,
    numbers: Vec<usize>,
    cut: Vec<bool>,
}

struct Piece {
    /// Twice its area and half the way around it.
    area: f64,
    half: f64,
    slab: usize,
    /// The piece it goes with.
    into: usize,
}

impl Outline {
    fn new(rings: &[Vec<P>], way: P, lines: &[f64]) -> Outline {
        let far = |p: P| p[0] * way[0] + p[1] * way[1];
        let mut out = Outline::default();
        for ring in rings {
            let first = out.points.len();
            for (v, &a) in ring.iter().enumerate() {
                let b = ring[(v + 1) % ring.len()];
                let [from, to] = [far(a), far(b)];
                let slab = lines.iter().filter(|at| **at < from).count();
                out.add(a, None, slab, way);
                let up = to > from;
                let crossed: Vec<usize> = if up {
                    (slab..lines.len()).take_while(|k| lines[*k] < to).collect()
                } else {
                    let down = (0..slab).rev();
                    down.take_while(|k| lines[*k] > to).collect()
                };
                for k in crossed {
                    let share = (lines[k] - from) / (to - from);
                    let p = [0, 1].map(|axis| a[axis] + share * (b[axis] - a[axis]));
                    out.add(p, Some(k), if up { k + 1 } else { k }, way);
                }
            }
            if let Some(last) = out.next[first..].last_mut() {
                *last = first;
            }
        }
        out
    }

    fn add(&mut self, p: P, cut: Option<usize>, slab: usize, way: P) {
        self.next.push(self.points.len() + 1);
        self.points.push(p);
        self.cut.push(cut);
        self.along.push(p[1] * way[0] - p[0] * way[1]);
        self.slab.push(slab);
        self.mate.push(usize::MAX);
    }

    /// The pieces of the cuts inside the building: a cut is inside from the first point on it to the
    /// second, from the third to the fourth and so on. `None` where the outline crosses itself.
    fn inside(&mut self, cuts: usize) -> Option<Vec<[usize; 2]>> {
        let mut out = vec![];
        for k in 0..cuts {
            let mut on: Vec<usize> = (0..self.points.len())
                .filter(|n| self.cut[*n] == Some(k))
                .collect();
            on.sort_by(|a, b| self.along[*a].total_cmp(&self.along[*b]));
            for &[a, b] in on.as_chunks::<2>().0 {
                if self.slab[a] == self.slab[b] {
                    return None;
                }
                self.mate[a] = b;
                self.mate[b] = a;
                out.push([a, b]);
            }
        }
        Some(out)
    }

    /// The ways around all pieces: along the outline, and back along a cut where it `parts` two.
    fn around(&self, parts: impl Fn(usize) -> bool) -> Option<Vec<Way>> {
        let mut seen = vec![false; self.points.len()];
        let mut out = vec![];
        for first in 0..self.points.len() {
            if seen[first] {
                continue;
            }
            let mut way = Way {
                first,
                numbers: vec![],
                cut: vec![],
            };
            let mut at = first;
            loop {
                if std::mem::replace(&mut seen[at], true) {
                    return None;
                }
                // where a cut parts nothing the outline goes straight on
                if self.cut[at].is_none() || parts(at) {
                    way.numbers.push(at);
                    way.cut.push(false);
                }
                at = self.next[at];
                if self.cut[at].is_some() && parts(at) {
                    way.numbers.push(at);
                    way.cut.push(true);
                    at = self.mate[at];
                }
                if at == first {
                    break;
                }
            }
            out.push(way);
        }
        Some(out)
    }

    fn places(&self, way: &Way) -> Vec<P> {
        way.numbers.iter().map(|n| self.points[*n]).collect()
    }
}

/// The edges of a ring.
fn edges(points: &[P]) -> impl Iterator<Item = (P, P)> {
    let after = points.iter().cycle().skip(1);
    points.iter().copied().zip(after.copied())
}

/// Twice the area a ring encloses, under 0 where it runs clockwise, and half the way around it.
fn size(points: &[P]) -> (f64, f64) {
    edges(points).fold((0., 0.), |(area, half), ([x, y], [a, b])| {
        let long = ((a - x).powi(2) + (b - y).powi(2)).sqrt();
        (area + x * b - a * y, half + long / 2.)
    })
}

fn encloses(points: &[P], [px, py]: P) -> bool {
    let crossed = edges(points)
        .filter(|&([x, y], [a, b])| (y > py) != (b > py) && px < x + (py - y) / (b - y) * (a - x));
    crossed.count() % 2 == 1
}

/// Which piece one goes with in the end.
fn end(pieces: &[Piece], mut k: usize) -> usize {
    while pieces[k].into != k {
        k = pieces[k].into;
    }
    k
}

/// The sections of a building, `rings` in units, cut where it reaches `lines` the way `way` (a unit
/// vector), from the first to the last: of each its outer rings with the holes behind them. A piece less
/// than `narrow` wide on the mean goes with the neighbour it hangs on most. `None` where less than two
/// are left, or where the outline crosses itself.
pub fn cut(rings: &[Vec<P>], way: P, lines: &[f64], narrow: f64) -> Option<Vec<Vec<Ring>>> {
    let corners: Vec<f64> = rings
        .iter()
        .flatten()
        .map(|p| p[0] * way[0] + p[1] * way[1])
        .collect();
    let clear = |at: f64| {
        let tries = CLEAR
            .iter()
            .flat_map(|by| (0..TRIES).map(move |k| (*by, 2. * by * k as f64)));
        let far = |(by, on): &(f64, f64)| corners.iter().all(|d| (d - at - on).abs() >= *by);
        at + tries.clone().find(far).map_or(0., |(_, on)| on)
    };
    let lines: Vec<f64> = lines.iter().map(|at| clear(*at)).collect();
    let mut outline = Outline::new(rings, way, &lines);
    let inside = outline.inside(lines.len())?;
    let ways = outline.around(|_| true)?;
    // the pieces, and to which of them the edge from each point belongs
    let mut whose = vec![0; outline.points.len()];
    let mut mark = |way: &Way, piece: usize| {
        for (n, cut) in way.numbers.iter().zip(&way.cut) {
            if !cut {
                whose[*n] = piece;
            }
        }
    };
    let (mut pieces, mut outer, mut holes) = (vec![], vec![], vec![]);
    for way in &ways {
        let points = outline.places(way);
        let (area, half) = size(&points);
        if area > 0. {
            mark(way, pieces.len());
            pieces.push(Piece {
                area,
                half,
                slab: outline.slab[way.first],
                into: pieces.len(),
            });
            outer.push(points);
        } else {
            holes.push((way, points[0], area, half));
        }
    }
    for (way, corner, area, half) in holes {
        let slab = outline.slab[way.first];
        let around = (0..pieces.len())
            .filter(|k| pieces[*k].slab == slab && encloses(&outer[*k], corner))
            .min_by(|a, b| pieces[*a].area.total_cmp(&pieces[*b].area))?;
        pieces[around].area += area;
        pieces[around].half += half;
        mark(way, around);
    }
    // a wall, thin all over, keeps its pieces
    let [area, half] =
        [|p: &Piece| p.area, |p: &Piece| p.half].map(|of| pieces.iter().map(of).sum::<f64>());
    let narrow = narrow.min(area / 2. / half / 2.);
    loop {
        let thin = (0..pieces.len())
            .filter(|k| pieces[*k].into == *k && pieces[*k].area / 2. / pieces[*k].half < narrow)
            .min_by(|a, b| pieces[*a].area.total_cmp(&pieces[*b].area));
        let Some(own) = thin else { break };
        // the others it hangs on, and over how much
        let mut hangs: Vec<(usize, f64)> = vec![];
        for [a, b] in &inside {
            let [p, q] = [a, b].map(|n| end(&pieces, whose[*n]));
            if p == q || (p != own && q != own) {
                continue;
            }
            let other = if p == own { q } else { p };
            let [c, d] = [a, b].map(|n| outline.points[*n]);
            let long = ((c[0] - d[0]).powi(2) + (c[1] - d[1]).powi(2)).sqrt();
            match hangs.iter_mut().find(|(k, _)| *k == other) {
                Some((_, over)) => *over += long,
                None => hangs.push((other, long)),
            }
        }
        let most = |best: (usize, f64), one: (usize, f64)| if one.1 > best.1 { one } else { best };
        let (other, over) = hangs.into_iter().reduce(most)?;
        let (small, large) = if pieces[own].area > pieces[other].area {
            (other, own)
        } else {
            (own, other)
        };
        pieces[large].area += pieces[small].area;
        pieces[large].half += pieces[small].half - over;
        pieces[small].into = large;
    }
    let mut slabs: Vec<usize> = pieces
        .iter()
        .enumerate()
        .filter(|(k, p)| p.into == *k)
        .map(|(_, p)| p.slab)
        .collect();
    slabs.sort_unstable();
    slabs.dedup();
    if slabs.len() < 2 {
        return None;
    }
    let of = |n: usize| end(&pieces, whose[n]);
    let section = |n: usize| slabs.binary_search(&pieces[of(n)].slab).ok();
    let mut out: Vec<Vec<(usize, Vec<Ring>)>> = vec![vec![]; slabs.len()];
    for way in outline.around(|n| of(n) != of(outline.mate[n]))? {
        // half way between two units a point is the higher one, whatever the last bits say
        let whole = outline
            .places(&way)
            .into_iter()
            .map(|p| p.map(|v| round(v + 1e-3)));
        let points: Vec<P> = whole.collect();
        let beside = way.numbers.iter().zip(&way.cut);
        // the edge along a cut begins at the point behind which the other piece goes on
        let beside = beside.map(|(n, cut)| if *cut { section(*n) } else { None });
        let kept = edges(&points).zip(beside).filter(|((a, b), _)| a != b);
        let (points, beside): (Vec<P>, Vec<_>) = kept.map(|((a, _), beside)| (a, beside)).unzip();
        if points.len() < 3 {
            continue;
        }
        let hole = size(&points).0 <= 0.;
        let ring = Ring {
            points,
            beside,
            hole,
        };
        let own = &mut out[section(way.first)?];
        let piece = of(way.first);
        let at = own.iter().position(|(k, _)| *k == piece);
        let at = at.unwrap_or_else(|| {
            own.push((piece, vec![]));
            own.len() - 1
        });
        let rings = &mut own[at].1;
        rings.insert(if hole { rings.len() } else { 0 }, ring);
    }
    let flat = |own: Vec<(usize, Vec<Ring>)>| own.into_iter().flat_map(|(_, rings)| rings);
    Some(out.into_iter().map(|own| flat(own).collect()).collect())
}
