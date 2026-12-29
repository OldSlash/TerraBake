//! What is drawn of a line, given to the pieces tiles have it in. The enhancement looks at a line as a whole, as a join has it, while its spans count
//! the vertices of their own row with the points along its decks. So they are laid along the way, and read off at the vertices of each piece.
use super::*;
use terrabake_reader::{SPAN_BESIDE, SPAN_EAST, SPAN_NORTH, SPAN_SHIFT, SPAN_WIDTH};

/// The kinds of spans that say what an edge is, and how far apart the points along a deck lie, in metres.
const BRIDGE: i32 = 1;
const TUNNEL: i32 = 2;
const POINTS_M: f64 = 30.;
/// Two places along the way as near are one, in units.
const NEAR: f64 = 0.5;

/// The vertices of a row with the points along its decks: how far along the way each lies, in units, and whether a part begins there.
fn along(row: &Row, unit: f64) -> Vec<(f64, bool)> {
    let count = row.points().count();
    let mut decks = vec![0u8; count];
    let spans = row.road.as_ref().map_or(&[][..], |road| &road.spans);
    for &[kind, _, from, to] in spans.as_chunks::<4>().0 {
        if matches!(kind, BRIDGE | TUNNEL) {
            let edges = decks.iter_mut().take(to.max(0) as usize);
            edges
                .skip(from.max(0) as usize)
                .for_each(|edge| *edge |= kind as u8);
        }
    }
    let high = |v: usize| row.zs.get(v).copied().unwrap_or(0);
    let (mut out, mut s, mut v) = (vec![], 0., 0);
    for part in &row.parts {
        out.push((s, true));
        for pair in part.pts.windows(2) {
            let [x, y] = [0, 1].map(|k| f64::from(pair[1][k] - pair[0][k]));
            // (the same bits on every system)
            let long = (x * x + y * y).sqrt();
            let deck = decks[v] == BRIDGE as u8 && (high(v) != 0 || high(v + 1) != 0);
            let n = if deck {
                (long * unit / POINTS_M).round().max(1.)
            } else {
                1.
            };
            for i in 1..=n as usize {
                out.push((s + long * i as f64 / n, false));
            }
            s += long;
            v += 1;
        }
        v += 1;
    }
    out
}

/// What the spans of the enhancement say of the vertices and the edges of a line.
struct Drawn {
    at: Vec<(f64, bool)>,
    /// Of every vertex how far it goes to the left, and east and north from there, in centimetres.
    by: Vec<f64>,
    apart: Vec<[i32; 2]>,
    /// Of every edge its corrected width and what goes on beside it.
    edges: Vec<[i32; 2]>,
}
impl Drawn {
    fn of(row: &Row, unit: f64) -> Drawn {
        let at = along(row, unit);
        let last = at.len() - 1;
        let mut out = Drawn {
            by: vec![0.; at.len()],
            apart: vec![[0; 2]; at.len()],
            edges: vec![[0; 2]; last],
            at,
        };
        let spans = row.road.as_ref().map_or(&[][..], |road| &road.spans);
        let mut shifts = vec![];
        for &[kind, value, from, to] in spans.as_chunks::<4>().0 {
            let [from, to] = [from, to].map(|v| (v.max(0) as usize).min(last));
            let edges = from..if to == 0 { last } else { to };
            match kind {
                SPAN_WIDTH => out.edges[edges].iter_mut().for_each(|e| e[0] = value),
                SPAN_BESIDE => out.edges[edges].iter_mut().for_each(|e| e[1] = value),
                SPAN_SHIFT => shifts.push((f64::from(value), from, to)),
                SPAN_EAST => out.apart[from][0] = value,
                SPAN_NORTH => out.apart[from][1] = value,
                _ => {}
            }
        }
        if let [(_, _, to @ 0)] = &mut shifts[..] {
            *to = last;
        }
        for (k, &(own, from, to)) in shifts.iter().enumerate() {
            out.by[from..=to].fill(own);
            if k > 0 {
                let (before, _, left) = shifts[k - 1];
                let (a, b) = (out.at[left].0, out.at[from].0);
                for v in left + 1..from {
                    out.by[v] = before + (own - before) * ((out.at[v].0 - a) / (b - a));
                }
            }
        }
        out
    }

    /// The shift and what is beside it at a place along the way; where two parts follow one another, of the one that begins there or of the
    /// one that ends.
    fn there(&self, s: f64, begins: bool) -> (f64, [i32; 2]) {
        // the first vertex that is not before the place
        let k = self.at.partition_point(|(at, _)| *at < s - NEAR);
        let near = |k: usize| (self.at.get(k)).is_some_and(|(at, _)| (at - s).abs() <= NEAR);
        if near(k) || k == 0 || k == self.at.len() {
            let mut k = k.min(self.at.len() - 1);
            while begins && near(k + 1) {
                k += 1;
            }
            return (self.by[k], self.apart[k]);
        }
        let (before, own) = (self.at[k - 1].0, self.at[k].0);
        let t = (s - before) / (own - before);
        (self.by[k - 1] + t * (self.by[k] - self.by[k - 1]), [0; 2])
    }
}

/// Spans of a kind for the runs of equal values of edges, none for 0; one of the whole line runs from 0 to 0.
fn runs(kind: i32, values: &[i32], out: &mut Vec<i32>) {
    let mut from = 0;
    for run in values.chunk_by(|a, b| a == b) {
        let to = from + run.len() as i32;
        if run[0] != 0 {
            let whole = run.len() == values.len();
            out.extend([kind, run[0], from, if whole { 0 } else { to }]);
        }
        from = to;
    }
}

/// Gives the pieces of a line, one after the other along it, what the enhancement says of it.
pub fn share(line: &Row, pieces: &mut [&mut Row], unit: f64) {
    let drawn = Drawn::of(line, unit);
    let ways: Vec<Vec<(f64, bool)>> = pieces.iter().map(|piece| along(piece, unit)).collect();
    let end = |way: &[(f64, bool)]| way.last().map_or(0., |(s, _)| *s);
    let all: f64 = ways.iter().map(|way| end(way)).sum();
    // the way of the pieces is a little longer where a cut has put a point beside the line
    let scale = if all > 0. { end(&drawn.at) / all } else { 1. };
    let mut from = 0.;
    for (piece, way) in pieces.iter_mut().zip(ways) {
        let Some(road) = piece.road.as_mut() else {
            continue;
        };
        let edges: Vec<[i32; 2]> = way
            .windows(2)
            .map(|pair| {
                let middle = (from + (pair[0].0 + pair[1].0) / 2.) * scale;
                let k = drawn.at.partition_point(|(at, _)| *at <= middle);
                drawn.edges[k.clamp(1, drawn.edges.len()) - 1]
            })
            .collect();
        let of = |k: usize| edges.iter().map(|edge| edge[k]).collect::<Vec<_>>();
        runs(SPAN_BESIDE, &of(1), &mut road.spans);
        runs(SPAN_WIDTH, &of(0), &mut road.spans);
        let there: Vec<_> = way
            .iter()
            .map(|&(s, begins)| drawn.there((from + s) * scale, begins))
            .collect();
        let by: Vec<i32> = there.iter().map(|(by, _)| by.round() as i32).collect();
        if by.iter().all(|v| *v == by[0]) {
            if by[0] != 0 {
                road.spans.extend([SPAN_SHIFT, by[0], 0, 0]);
            }
        } else {
            let first = by.iter().position(|v| *v != 0).unwrap_or(0);
            let last = by.iter().rposition(|v| *v != 0).unwrap_or(0);
            let mut k = first as i32;
            for run in by[first..=last].chunk_by(|a, b| a == b) {
                let to = k + run.len() as i32 - 1;
                road.spans.extend([SPAN_SHIFT, run[0], k, to]);
                k = to + 1;
            }
            // the first vertex by itself, which alone would stand for the whole line
            if last == 0 {
                road.spans.extend([SPAN_SHIFT, 0, 1, 1]);
            }
        }
        for (v, (_, [east, north])) in there.iter().enumerate() {
            if [*east, *north] != [0, 0] {
                let v = v as i32;
                road.spans
                    .extend([SPAN_EAST, *east, v, v, SPAN_NORTH, *north, v, v]);
            }
        }
        from += end(&way);
    }
}
