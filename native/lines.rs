use super::*;
use geometry::{clean, crossing, simplify};

pub fn merge_spans(spans: &mut Vec<i32>) {
    let mut src = spans.as_chunks::<4>().0.to_vec();
    src.sort_unstable();
    spans.clear();
    for s in src {
        if let Some(p) = spans.as_chunks_mut::<4>().0.last_mut()
            && p[..2] == s[..2]
            && s[2] <= p[3]
        {
            p[3] = p[3].max(s[3]);
        } else {
            spans.extend(s);
        }
    }
}
/// The vertices a line's simplification keeps: its ends, its spans' ends, with `nodes` its
/// node vertices, where its grade changes and where it crosses the lattice of `reach`.
fn marks(r: &Row, a: &[P], z: &[f64], reach: f64, nodes: bool) -> Vec<bool> {
    let n = a.len();
    let mut mark = vec![false; n];
    mark[0] = true;
    mark[n - 1] = true;
    if let Some(road) = &r.road {
        for s in road.spans.as_chunks::<4>().0 {
            mark[s[2] as usize] = true;
            mark[s[3] as usize] = true;
        }
        if nodes {
            for &(i, _) in &road.nodes {
                mark[i] = true;
            }
        }
        let mut grade = 0.;
        for i in 1..n {
            let next = (z[i] - z[i - 1]) / len(a[i], a[i - 1]).max(1e-12);
            if (grade - next).abs() > 1e-4 {
                mark[i - 1] = true;
            }
            grade = next;
            if (0..2).any(|k| (a[i][k] / reach).floor() != (a[i - 1][k] / reach).floor()) {
                mark[i - 1] = true;
                mark[i] = true;
            }
        }
    }
    mark
}
/// The vertices a line's simplification keeps for its nodes alone, as the reference's
/// `vertices_added_for_nodes` counts them: kept with the nodes less kept without them.
pub fn vertices_added_for_nodes(r: &Row, a: &[P], z: &[f64], tol: f64, reach: f64) -> i64 {
    if a.len() < 2 {
        return 0;
    }
    let with = simplify(a, tol, &marks(r, a, z, reach, true), false).len();
    let without = simplify(a, tol, &marks(r, a, z, reach, false), false).len();
    with as i64 - without as i64
}
pub fn finish(
    r: &mut Row,
    a: &[P],
    z: &[f64],
    g: &Grid,
    tol: f64,
    reach: f64,
) -> (Vec<f64>, Vec<usize>) {
    let n = a.len();
    if n < 2 {
        return (vec![], vec![]);
    }
    let mark = marks(r, a, z, reach, true);
    let q: Vec<_> = a.iter().map(|&p| quant(p, g.unit.recip())).collect();
    let mut ids = simplify(a, tol, &mark, false);
    clean(&q, &mut ids, &mark, false);
    if ids.len() < 2 || ids.iter().all(|&i| q[i] == q[0]) {
        return (vec![], vec![]);
    }
    let mut along = vec![0.; n];
    for i in 1..n {
        along[i] = along[i - 1] + len(a[i], a[i - 1]);
    }
    if let Some(road) = &mut r.road {
        let mut pos = vec![0; n];
        for (j, &i) in ids.iter().enumerate() {
            pos[i] = j;
        }
        for s in road.spans.as_chunks_mut::<4>().0 {
            for k in &mut s[2..] {
                *k = pos[*k as usize] as i32;
            }
        }
        merge_spans(&mut road.spans);
        for (i, _) in &mut road.nodes {
            *i = pos[*i];
        }
        r.zs = ids.iter().map(|&i| (10. * z[i]).round() as i32).collect();
        if r.zs.iter().all(|&z| z == 0) {
            r.zs.clear();
        }
    }
    r.parts.push(Part {
        role: 0,
        pts: ids.iter().map(|&i| q[i]).collect(),
    });
    (ids.iter().map(|&i| along[i]).collect(), ids)
}
#[derive(Clone, Copy)]
struct Vertex {
    p: Q,
    z: i32,
    at: f64,
    index: Option<usize>,
    before: usize,
}
fn added(a: Vertex, b: Vertex, k: usize, x: i32, unit: f64) -> (f64, Vertex) {
    let p = crossing(a.p, b.p, k, x);
    let t = (x - a.p[k]) as f64 / (b.p[k] - a.p[k]) as f64;
    let z = a.z as f64 + (b.z - a.z) as f64 * t;
    let mut q = z.round() as i32;
    if q == 0 && (a.z != 0 || b.z != 0) {
        q = if z < 0. || z == 0. && (t < 0.5 && a.z < 0 || t > 0.5 && b.z < 0) {
            -1
        } else {
            1
        };
    }
    (
        t,
        Vertex {
            p,
            z: q,
            at: a.at + len(xy(p), xy(a.p)) * unit,
            index: None,
            before: a.before,
        },
    )
}
pub fn cut(tiles: &mut Tiles, g: &Grid, mut r: Row, along: &[f64]) -> bool {
    let n = g.n;
    let mut parts = std::mem::take(&mut r.parts);
    let mut offset = 0;
    let mut dist = 0.;
    let mut runs = vec![];
    for part in &parts {
        let mut vs: Vec<Vertex> = vec![];
        for (i, &p) in part.pts.iter().enumerate() {
            let j = offset + i;
            let b = Vertex {
                p,
                z: r.z(j),
                at: dist + along[j],
                index: Some(j),
                before: j,
            };
            if let Some(&a) = vs.last() {
                let mut more = vec![];
                for (k, (&from, &to)) in a.p.iter().zip(p.iter()).enumerate() {
                    let lo = from.min(to);
                    let hi = from.max(to);
                    for u in lo.div_euclid(n) + 1..=(hi - 1).div_euclid(n) {
                        more.push(added(a, b, k, u * n, g.unit));
                    }
                }
                more.sort_by(|a, b| a.0.total_cmp(&b.0));
                for (_, v) in more {
                    if v.p != p && v.p != vs.last().unwrap().p {
                        vs.push(v);
                    }
                }
            }
            vs.push(b);
        }
        offset += part.pts.len();
        dist += along[offset - 1];
        let tile = |i: usize| owner(center([vs[i].p, vs[i + 1].p]), n);
        let mut start = 0;
        while start + 1 < vs.len() {
            let t = tile(start);
            let mut end = start + 1;
            while end + 1 < vs.len() && tile(end) == t {
                end += 1;
            }
            let code = |i: usize| {
                if i == 0 || i + 1 == vs.len() {
                    0
                } else if vs[i].index.is_some() {
                    2
                } else {
                    1
                }
            };
            let piece = (start..=end)
                .filter(|&j| j == start || j == end || vs[j].index.is_some())
                .map(|j| vs[j])
                .collect::<Vec<_>>();
            runs.push((t, [code(start), code(end)], piece));
            start = end;
        }
    }
    if runs.is_empty() {
        return false;
    }
    if runs.iter().all(|(t, c, _)| *t == runs[0].0 && *c == [0, 0]) {
        if let Some(rows) = tiles.get_mut(&runs[0].0) {
            r.parts = std::mem::take(&mut parts);
            rows.push(r);
            return true;
        }
        return false;
    }
    let mut written = false;
    let line = key(&r.id);
    for (tile, cuts, v) in runs {
        let Some(rows) = tiles.get_mut(&tile) else {
            continue;
        };
        let mut out = r.clone();
        out.cuts = cuts;
        out.line = Some((line, (v[0].at * 10.).round() as u32));
        out.parts.push(Part {
            role: 0,
            pts: v.iter().map(|a| a.p).collect(),
        });
        if v.iter().any(|a| a.z != 0) {
            out.zs = v.iter().map(|a| a.z).collect()
        } else {
            out.zs.clear()
        }
        if let Some(road) = &mut out.road {
            let last = v.len() - 1;
            road.nodes.retain_mut(|(i, _)| {
                if let Some(j) = v.iter().position(|a| a.index == Some(*i)) {
                    *i = j;
                    true
                } else {
                    false
                }
            });
            let mut spans = Vec::new();
            for s in road.spans.as_chunks::<4>().0 {
                let (a, b) = (s[2] as usize, s[3] as usize);
                let lo = v.partition_point(|p| p.before < a);
                let hi = v
                    .partition_point(|p| p.before < b || p.index == Some(b))
                    .saturating_sub(1);
                for (side, i) in [0, last].into_iter().enumerate() {
                    if cuts[side] == 2 && v[i].index.is_some_and(|j| j == a || j == b) {
                        spans.push([s[0], s[1], i as i32, i as i32]);
                    }
                }
                if lo < hi {
                    spans.push([s[0], s[1], lo as i32, hi as i32]);
                }
            }
            spans.sort_unstable();
            road.spans = spans.into_iter().flatten().collect();
        }
        rows.push(out);
        written = true;
    }
    written
}

#[derive(Default)]
pub struct Seams {
    pub anchors: Vec<i32>,
    pub missing: Vec<usize>,
}
impl Seams {
    pub fn put(&self, h: &mut Value) {
        if !self.anchors.is_empty() {
            h["cut_anchors"] = json!(self.anchors);
        }
        if !self.missing.is_empty() {
            h["anchorless_rows"] = json!(self.missing);
        }
    }
}
pub type SeamRows = BTreeMap<Q, Vec<(usize, Row)>>;
/// The off-ground cut ends of a segment row in the order `cut_anchors` lists them, start
/// first: its line key, the end point and the side, the same in a tile and in a joined file.
pub fn cut_ends(r: &Row) -> Vec<(u64, [i32; 2], usize)> {
    let Some((k, _)) = r.line else {
        return vec![];
    };
    let pts = &r.parts[0].pts;
    if r.layer != 2 || r.zs.is_empty() || pts.is_empty() {
        return vec![];
    }
    let last = pts.len() - 1;
    let mut out = vec![];
    for side in 0..2 {
        let j = if side == 0 { 0 } else { last };
        if (side == 1 || last > 0) && r.cuts[side] != 0 && r.z(j) != 0 {
            out.push((k, pts[j], side));
        }
    }
    out
}
pub fn retain(rows: Vec<Row>) -> Vec<(usize, Row)> {
    rows.into_iter()
        .filter(|r| r.layer == 2)
        .enumerate()
        .filter(|(_, r)| r.line.is_some() && !r.zs.is_empty())
        .collect()
}
pub fn seams(tiles: &SeamRows, unit: f64) -> BTreeMap<Q, Seams> {
    let mut lines: BTreeMap<u64, Vec<_>> = BTreeMap::new();
    for (&t, rows) in tiles {
        for (i, r) in rows {
            if let Some((k, d)) = r.line
                && !r.zs.is_empty()
            {
                lines.entry(k).or_default().push((d, t, *i, r));
            }
        }
    }
    let mut ends = BTreeMap::new();
    let mut result = BTreeMap::<Q, Seams>::new();
    for chain in lines.values_mut() {
        chain.sort_by_key(|p| p.0);
        for group in chain.chunk_by(|a, b| {
            a.3.cuts[1] != 0
                && a.3.cuts[1] == b.3.cuts[0]
                && a.3.points().last() == b.3.points().next()
                && a.3.zs.last() == b.3.zs.first()
        }) {
            let mut anchors = vec![];
            let mut cuts = vec![];
            let mut length = 0.;
            let mut prev = false;
            for (k, &(_, t, i, r)) in group.iter().enumerate() {
                let pts = &r.parts[0].pts;
                let mut tunnel = vec![false; pts.len()];
                for s in r.road.as_ref().unwrap().spans.as_chunks::<4>().0 {
                    if s[0] == 2 {
                        tunnel[s[2] as usize..s[3] as usize].fill(true);
                    }
                }
                for (j, &p) in pts.iter().enumerate() {
                    if j > 0 {
                        length += len(xy(p), xy(pts[j - 1])) * unit;
                    }
                    let start = j == 0;
                    let end = j + 1 == pts.len();
                    let side = usize::from(end);
                    if (start || end) && r.cuts[side] != 0 && r.z(j) != 0 {
                        cuts.push(((t, i, side), length, p));
                    }
                    if r.z(j) == 0
                        || (j > 0 || k > 0) && !end && prev != tunnel[j]
                        || start && r.cuts[0] == 0 && !tunnel[j]
                        || end && r.cuts[1] == 0 && !prev
                    {
                        anchors.push((length, p));
                    }
                    if !end {
                        prev = tunnel[j];
                    }
                }
            }
            if anchors.is_empty() {
                for &(_, t, i, r) in group {
                    if r.cuts.contains(&0) {
                        result.entry(t).or_default().missing.push(i);
                    }
                }
                anchors.push((0., group[0].3.parts[0].pts[0]));
                anchors.push((
                    length,
                    *group.last().unwrap().3.parts[0].pts.last().unwrap(),
                ));
            }
            for (key, d, p) in cuts {
                let found = if key.2 == 0 {
                    anchors.iter().rev().find(|(s, _)| *s <= d)
                } else {
                    anchors.iter().find(|(s, _)| *s >= d)
                };
                ends.insert(
                    key,
                    found.map_or([-1, 0, 0], |(s, q)| {
                        [
                            ((s - d).abs() * 100.).round() as i32,
                            q[0] - p[0],
                            q[1] - p[1],
                        ]
                    }),
                );
            }
        }
    }
    for ((t, _, _), value) in ends {
        result.entry(t).or_default().anchors.extend(value);
    }
    for v in result.values_mut() {
        v.missing.sort_unstable();
    }
    result
}
