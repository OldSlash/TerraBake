use super::*;
use geo::{Distance, Euclidean, InteriorPoint, Intersects, SimplifyIdx};
use planar::{FillRule, IPoly, OverlayRule, Polygon, Shape};
/// The WGS84 length in metres of the edge a-b (degrees), from the ellipsoid's radii of
/// curvature at its middle latitude, with its operations in a fixed order, so that it is the
/// same to the last bit.
pub fn distance(a: P, b: P) -> f64 {
    const DEGREE: f64 = 0.017453292519943295;
    const A: f64 = 6378137.0;
    const F: f64 = 1. / 298.257223563;
    const E2: f64 = F * (2. - F);
    let phi = ((b[1] + a[1]) / 2.) * DEGREE;
    let (sin, cos) = math::sincos(phi);
    let w = (1.0 - E2 * sin * sin).sqrt();
    let prime = A / w;
    let meridian = A * (1.0 - E2) / (w * w * w);
    let dx = prime * cos * ((b[0] - a[0]) * DEGREE);
    let dy = meridian * ((b[1] - a[1]) * DEGREE);
    (dx * dx + dy * dy).sqrt()
}
pub fn dense(a: &[P]) -> Vec<P> {
    let mut out = Vec::with_capacity(a.len());
    for w in a.windows(2) {
        out.push(w[0]);
        if len(w[0], w[1]) > 1000. / 111700. {
            let n = (distance(w[0], w[1]) / 1000.).ceil() as usize;
            for i in 1..n {
                out.push(lerp(w[0], w[1], i as f64 / n as f64));
            }
        }
    }
    if let Some(p) = a.last() {
        out.push(*p)
    }
    out
}
/// The sine of 60 degrees: how far from the grid's central meridian a part of a polygon still is
/// projected.
const REACH: f64 = 0.8660254037844386;
/// Whether a part of a polygon lies wholly on another side of the globe: every point more than 60
/// degrees of a great circle or 90 degrees of longitude off the grid's central meridian, and all
/// on one side of it. There the projection does not hold: near 90 degrees its series throws a
/// point out of the range of the cut or folds the plane, and what lies farther comes back towards
/// the anchor, so that an island would lie over the area. The sine and the cosine take a longitude
/// across the 180th meridian as it is.
pub fn beyond(part: &Polygon, g: &Grid) -> bool {
    let points = &part.exterior().0;
    let far = |c: &planar::Coord| {
        let (sin, cos) = math::sincos((c.x - g.anchor[0]).to_radians());
        cos <= 0. || (sin * math::sincos(c.y.to_radians()).1).abs() > REACH
    };
    let east = |c: &planar::Coord| c.x > g.anchor[0];
    points.iter().all(far) && (points.iter().all(east) || !points.iter().any(east))
}
fn ring(a: &[P], g: &Grid) -> Vec<P> {
    dense(a).into_iter().map(|p| g.forward(p)).collect()
}
pub fn projected(
    shape: &Shape,
    g: &Grid,
    min_area: f64,
    min_hole: f64,
    repair: bool,
) -> Vec<Polygon> {
    projected_counted(shape, g, min_area, min_hole, repair).0
}
/// As `projected`, with the holes closed for being smaller than `min_hole` and whether the
/// polygon was repaired, as the figures count them. A part `beyond` the plane is left out.
pub fn projected_counted(
    shape: &Shape,
    g: &Grid,
    min_area: f64,
    min_hole: f64,
    repair: bool,
) -> (Vec<Polygon>, u32, bool) {
    let mut polys = vec![];
    let mut area = 0.;
    let mut closed = 0;
    for p in planar::polygons(shape) {
        if beyond(p, g) {
            continue;
        }
        let rings = planar::rings(p);
        let mut kept = vec![ring(&rings[0], g)];
        for h in &rings[1..] {
            let h = ring(h, g);
            if min_hole > 0. {
                let a = planar::twice_signed(&h).abs() / 2.;
                if a < min_hole {
                    area -= a;
                    closed += 1;
                    continue;
                }
            }
            kept.push(h);
        }
        let poly = planar::polygon(kept);
        area += planar::area(&poly);
        polys.push(poly);
    }
    if area < min_area {
        return (vec![], 0, false);
    }
    // A building is never repaired, whatever its least area.
    if repair && min_area <= 0. && !polys.is_empty() {
        return if planar::valid(&polys) {
            (polys, closed, false)
        } else {
            (planar::repair(&polys), closed, true)
        };
    }
    (polys, closed, false)
}
// Douglas-Peucker with fixed breakpoints. Use an explicit stack for very long outlines.
pub fn simplify(a: &[P], tol: f64, protected: &[bool], closed: bool) -> Vec<usize> {
    let n = a.len();
    if n <= 2 || tol <= 0. {
        return (0..n).collect();
    }
    let mut keep = protected.to_vec();
    if !closed || !keep.contains(&true) {
        keep[0] = true;
    }
    if !closed {
        keep[n - 1] = true;
    }
    let mut fixed: Vec<_> = (0..n).filter(|&i| keep[i]).collect();
    if closed {
        fixed.push(fixed[0] + n);
    }
    let mut stack = Vec::new();
    for pair in fixed.windows(2) {
        stack.push((pair[0], pair[1]));
        while let Some((i, j)) = stack.pop() {
            if j <= i + 1 {
                continue;
            }
            let [x, y] = a[i % n];
            let [u, v] = a[j % n];
            let dx = u - x;
            let dy = v - y;
            let d = dx * dx + dy * dy;
            let mut best = tol * tol;
            let mut pivot = 0;
            for k in i + 1..j {
                let px = a[k % n][0] - x;
                let py = a[k % n][1] - y;
                let dot = px * dx + py * dy;
                let dist = if dot <= 0. {
                    px * px + py * py
                } else if dot >= d {
                    (px - dx).powi(2) + (py - dy).powi(2)
                } else {
                    (px * dy - py * dx).powi(2) / d
                };
                if dist > best {
                    best = dist;
                    pivot = k;
                }
            }
            if pivot > 0 {
                keep[pivot % n] = true;
                stack.push((i, pivot));
                stack.push((pivot, j));
            }
        }
    }
    (0..n).filter(|&i| keep[i]).collect()
}
pub fn clean(a: &[Q], v: &mut Vec<usize>, protected: &[bool], closed: bool) {
    let mut drop = Vec::new();
    loop {
        let n = v.len();
        if n < 3 {
            break;
        }
        drop.clear();
        for i in 0..n {
            let p = a[v[i]];
            drop.push(
                !protected[v[i]]
                    && (closed || i > 0 && i + 1 < n)
                    && (a[v[(i + n - 1) % n]] == p || !closed && a[v[(i + 1) % n]] == p),
            );
        }
        let duplicates = drop.contains(&true);
        if !duplicates {
            for (i, m) in drop.iter_mut().enumerate() {
                let (x, y, z) = (a[v[(i + n - 1) % n]], a[v[i]], a[v[(i + 1) % n]]);
                let (dx, dy) = (
                    i64::from(y[0]) - i64::from(x[0]),
                    i64::from(y[1]) - i64::from(x[1]),
                );
                let (ex, ey) = (
                    i64::from(z[0]) - i64::from(y[0]),
                    i64::from(z[1]) - i64::from(y[1]),
                );
                *m = !protected[v[i]]
                    && dx * ey == dy * ex
                    && if closed {
                        n > 3
                    } else {
                        i > 0 && i + 1 < n && dx * ex + dy * ey > 0
                    };
            }
            if !drop.contains(&true) {
                break;
            }
        }
        let mut i = 0;
        v.retain(|_| {
            let remove = drop[i] && (closed && duplicates || !drop[(i + n - 1) % n]);
            i += 1;
            !remove
        });
        if v.len() == n {
            break;
        }
    }
}
pub fn rings(g: &Polygon, scale: f64, tol: f64, edge: Option<(Q, i32)>) -> Vec<Part> {
    rings_fallback(g, scale, tol, edge).0
}
/// The rings of a polygon simplified by `tol`, or unsimplified where a simplified ring
/// fails; and whether the polygon fell back to its unsimplified form.
pub fn rings_fallback(
    g: &Polygon,
    scale: f64,
    tol: f64,
    edge: Option<(Q, i32)>,
) -> (Vec<Part>, bool) {
    if let Some(found) = rings_at(g, scale, tol, edge) {
        return (found, false);
    }
    if tol > 0. {
        let found = rings_at(g, scale, 0., edge).unwrap_or_default();
        let fell_back = !found.is_empty();
        return (found, fell_back);
    }
    (vec![], false)
}
fn rings_at(g: &Polygon, scale: f64, tol: f64, edge: Option<(Q, i32)>) -> Option<Vec<Part>> {
    let mut out = vec![];
    for (i, mut raw) in planar::rings(g).into_iter().enumerate() {
        raw.pop();
        let pts: Vec<_> = raw.iter().map(|&p| quant(p, scale)).collect();
        let fixed: Vec<_> = pts
            .iter()
            .map(|p| {
                edge.is_some_and(|(o, n)| {
                    (0..2).any(|i| {
                        if n < 0 {
                            p[i] % n == 0
                        } else {
                            p[i] == o[i] || p[i] == o[i] + n
                        }
                    })
                })
            })
            .collect();
        let mut ids = if tol > 0. {
            simplify_ring(&raw, tol, &fixed)
        } else {
            (0..raw.len()).collect()
        };
        if let Some((o, n)) = edge {
            let mut more = vec![];
            for j in 0..ids.len() {
                let a = ids[j];
                let b = ids[(j + 1) % ids.len()];
                for k in 0..2 {
                    let x = pts[a][k];
                    if a != b
                        && fixed[a]
                        && fixed[b]
                        && x == pts[b][k]
                        && (x == o[k] || x == o[k] + n)
                    {
                        let end = if b > a { b } else { b + pts.len() };
                        if let Some(m) = (a + 1..end)
                            .rev()
                            .max_by_key(|i| (pts[i % pts.len()][k] - x).abs())
                            && pts[m % pts.len()][k] != x
                        {
                            more.push(m % pts.len());
                        }
                    }
                }
            }
            ids.extend(more);
            ids.sort_unstable();
            ids.dedup();
        }
        clean(&pts, &mut ids, &fixed, true);
        let mut pts = ids.into_iter().map(|i| pts[i]).collect::<Vec<_>>();
        let area = pts
            .iter()
            .zip(pts.iter().cycle().skip(1))
            .map(|(p, q)| p[0] as i128 * q[1] as i128 - p[1] as i128 * q[0] as i128)
            .sum::<i128>();
        if pts.len() < 3 || area == 0 || !planar::valid_ring(pts.iter().copied().map(xy).collect())
        {
            return None;
        }
        if (area < 0) == (i == 0) {
            pts[1..].reverse();
        }
        out.push(Part {
            role: i8::from(i != 0),
            pts,
        });
    }
    Some(out)
}
pub fn crossing(a: Q, b: Q, k: usize, x: i32) -> Q {
    let mut p = a;
    p[k] = x;
    let d = (b[k] - a[k]) as i64;
    let v = (a[1 - k] as i64 * d + (x - a[k]) as i64 * (b[1 - k] - a[1 - k]) as i64) * d.signum();
    p[1 - k] = (v.signum() * ((2 * v.abs() + d.abs()) / (2 * d.abs()))) as i32;
    p
}
fn clip(mut pts: Vec<Q>, o: Q, n: i32) -> Vec<Q> {
    let mut orig: Vec<_> = pts
        .iter()
        .copied()
        .zip(pts.iter().cycle().skip(1).copied())
        .collect();
    for (k, x, sign) in [
        (0, o[0], 1),
        (0, o[0] + n, -1),
        (1, o[1], 1),
        (1, o[1] + n, -1),
    ] {
        if pts.iter().all(|p| (p[k] - x) * sign >= 0) {
            continue;
        }
        if pts.iter().all(|p| (p[k] - x) * sign <= 0) {
            return vec![];
        }
        let mut next = vec![];
        let mut origins = vec![];
        for i in 0..pts.len() {
            let a = pts[i];
            let b = pts[(i + 1) % pts.len()];
            let lo = (a[k] - x).signum() * sign;
            let hi = (b[k] - x).signum() * sign;
            if lo * hi < 0 {
                next.push(crossing(orig[i].0, orig[i].1, k, x));
                origins.push((lo > 0).then_some(orig[i]));
            }
            if hi >= 0 {
                next.push(b);
                origins.push((lo >= 0 || lo * hi < 0).then_some(orig[i]));
            }
        }
        pts = next;
        orig = (0..pts.len())
            .map(|i| {
                let j = (i + 1) % pts.len();
                origins[j].unwrap_or((pts[i], pts[j]))
            })
            .collect();
    }
    pts.dedup();
    if pts.first() == pts.last() {
        pts.remove(0);
    }
    pts
}
// A precision-grid union may snap an interior intersection onto a tile edge.
// Keep the original pieces if this changes the covered border intervals.
fn runs(shape: &[IPoly], o: Q, n: i32) -> Vec<(usize, i32, i32)> {
    let mut ranges = vec![];
    for ring in shape.iter().flatten() {
        for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
            let (a, b) = (planar::iq(*a), planar::iq(*b));
            for k in 0..2 {
                let x = a[k];
                if a[k] == b[k] && (x == o[k] || x == o[k] + n) {
                    let (u, v) = (a[1 - k], b[1 - k]);
                    ranges.push((2 * k + usize::from(x != o[k]), u.min(v), u.max(v)));
                }
            }
        }
    }
    ranges.sort_unstable();
    let mut out: Vec<(usize, i32, i32)> = vec![];
    for (k, lo, hi) in ranges {
        if let Some(r) = out.last_mut()
            && r.0 == k
            && r.2 >= lo
        {
            r.2 = r.2.max(hi)
        } else {
            out.push((k, lo, hi));
        }
    }
    out
}
pub(super) fn twice_area(ring: &[Q]) -> i128 {
    ring.iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(a, b)| a[0] as i128 * b[1] as i128 - b[0] as i128 * a[1] as i128)
        .sum::<i128>()
        .abs()
}

/// The polygons of one feature in one tile on the unit grid, its id, its sources and the rank
/// of its type.
type Piece = (
    Vec<IPoly>,
    std::sync::Arc<str>,
    (std::sync::Arc<[String]>, bool),
    u8,
);
/// The union of polygons on the unit grid, each valid.
fn union(polys: Vec<IPoly>) -> Vec<IPoly> {
    let rings: Vec<_> = polys.into_iter().flatten().collect();
    planar::int_overlay(&rings, &[], OverlayRule::Subject, FillRule::NonZero)
}
/// The kind of the car parks among the areas of land use.
pub const PARKING: i16 = 11;
/// The kind their pieces have until `Areas::finish` where the source puts them below the ground.
pub const SUNK: i16 = -1;
#[derive(Default)]
pub struct Areas(BTreeMap<(Q, i8, i16), Vec<Piece>>);
impl Areas {
    pub fn add(
        &mut self,
        tiles: &Tiles,
        g: &Grid,
        r: &Row,
        poly: Polygon,
        source_type: &str,
    ) -> Result<i128> {
        let mut rings = vec![];
        let mut whole = 0;
        for (i, ring) in planar::rings(&poly).into_iter().enumerate() {
            let mut v = ring
                .into_iter()
                .map(|p| quant(p, g.unit.recip()))
                .collect::<Vec<_>>();
            v.pop();
            let mut ids = (0..v.len()).collect::<Vec<_>>();
            clean(&v, &mut ids, &vec![false; v.len()], true);
            let ring: Vec<_> = ids.into_iter().map(|i| v[i]).collect();
            let area = twice_area(&ring);
            if area != 0 && ring.len() >= 3 {
                whole += if i == 0 { area } else { -area };
                rings.push(ring);
            } else if i == 0 {
                return Ok(0);
            }
        }
        let [a, b] = bounds(rings[0].iter().copied());
        for &t in tiles.keys() {
            let o = t.map(|i| i * g.n);
            if (0..2).any(|k| a[k] >= o[k] + g.n || b[k] <= o[k]) {
                continue;
            }
            // the clipped shell filled under the non-zero rule, less the clipped holes
            let mut shell = vec![];
            let mut holes = vec![];
            for (i, v) in rings.iter().enumerate() {
                let pts = clip(v.clone(), o, g.n);
                if pts.len() < 3 {
                    if i == 0 {
                        break;
                    }
                    continue;
                }
                let ring = pts.into_iter().map(planar::ipoint).collect();
                if i == 0 {
                    shell.push(ring);
                } else {
                    // holes turned alike, so that overlapping holes do not cancel
                    holes.push(planar::iturned(ring, true));
                }
            }
            if shell.is_empty() {
                continue;
            }
            let p = planar::int_overlay(&shell, &holes, OverlayRule::Difference, FillRule::NonZero);
            if planar::twice_iarea_of(&p) > 0 {
                self.0.entry((t, r.layer, r.kind)).or_default().push((
                    p,
                    r.id.clone(),
                    (r.sources.clone(), r.no_first_dataset),
                    // The per-type ID-sorted inputs are concatenated in this order.
                    match source_type {
                        "land_use" => 0,
                        "land" => 1,
                        _ => 2,
                    },
                ));
            }
        }
        Ok(whole)
    }
    /// Add the pieces of a later run of rows.
    pub fn append(&mut self, run: Self) {
        for (at, mut pieces) in run.0 {
            self.0.entry(at).or_default().append(&mut pieces);
        }
    }
    /// A car park below the ground keeps only what lies beside the parks, the grass and the woods of
    /// its tile: under them it is they that one sees, with their paths and ponds.
    fn sink(&mut self, stats: &mut report::Chunk) {
        let sunk: Vec<Q> = self.0.keys().filter(|k| k.2 == SUNK).map(|k| k.0).collect();
        for t in sunk {
            let green: Vec<Vec<_>> = self
                .0
                .range((t, 5, i16::MIN)..=(t, 5, i16::MAX))
                .flat_map(|(_, pieces)| pieces.iter().flat_map(|piece| piece.0.iter().flatten()))
                .cloned()
                .collect();
            for (mut shape, id, sources, rank) in self.0.remove(&(t, 8, SUNK)).unwrap_or_default() {
                if !green.is_empty() {
                    let rings: Vec<_> = shape.into_iter().flatten().collect();
                    let (rule, fill) = (OverlayRule::Difference, FillRule::NonZero);
                    shape = planar::int_overlay(&rings, &green, rule, fill);
                }
                if planar::twice_iarea_of(&shape) > 0 {
                    let kept = self.0.entry((t, 8, PARKING)).or_default();
                    kept.push((shape, id, sources, rank));
                } else {
                    stats.input(8, &id, "underground", 0);
                }
            }
        }
    }
    /// Merge the pieces by tile, layer and kind into the rows of the tiles. No tile and layer
    /// touches another, so the workers share them.
    pub fn finish(
        mut self,
        tiles: &mut Tiles,
        g: &Grid,
        tolerance: &settings::Tolerance,
        stats: &mut report::Chunk,
    ) -> Result<()> {
        self.sink(stats);
        /// A tile and layer with its pieces by kind.
        type Group = ((Q, i8), Vec<(i16, Vec<Piece>)>);
        let mut groups: Vec<Group> = vec![];
        for ((t, layer, kind), pieces) in self.0 {
            match groups.last_mut() {
                Some((at, kinds)) if *at == (t, layer) => kinds.push((kind, pieces)),
                _ => groups.push(((t, layer), vec![(kind, pieces)])),
            }
        }
        let merged = workers::in_order(groups, |(at, kinds)| {
            let mut out = Merged::default();
            for (kind, pieces) in kinds {
                out.kind(at, kind, pieces, g, tolerance);
            }
            Ok((at, out))
        })?;
        for ((t, layer), out) in merged {
            // the polygon figures of a tile and layer count when the layer has a polygon there
            if !out.rows.is_empty() {
                let total = &mut stats.polygon_tiles[layer as usize];
                total.into_merge += out.counts.into_merge;
                total.fallbacks += out.counts.fallbacks;
                total.dropped += out.counts.dropped;
                total.unmerged += out.counts.unmerged;
            }
            stats.append(out.stats);
            tiles
                .get_mut(&t)
                .context("polygons of another tile")?
                .extend(out.rows);
        }
        Ok(())
    }
}
/// The polygons of one layer in one tile.
#[derive(Default)]
struct Merged {
    rows: Vec<Row>,
    counts: report::PolygonTiles,
    stats: report::Chunk,
}
impl Merged {
    /// Merge the pieces of one kind.
    fn kind(
        &mut self,
        (t, layer): (Q, i8),
        kind: i16,
        mut pieces: Vec<Piece>,
        g: &Grid,
        tolerance: &settings::Tolerance,
    ) {
        pieces.sort_by(|a, b| a.3.cmp(&b.3).then_with(|| a.1.cmp(&b.1)));
        let tol = match layer {
            3 => tolerance.water,
            5 => tolerance.green,
            _ => tolerance.land_use,
        } / g.unit;
        let mut shapes = vec![];
        let mut ids = vec![];
        let mut points = vec![];
        // Union a feature's own clipped parts before merging by kind.
        let mut pieces = pieces.into_iter().peekable();
        while let Some((p, id, src, rank)) = pieces.next() {
            let mut polygons = vec![p];
            while pieces.peek().is_some_and(|v| v.1 == id && v.3 == rank) {
                polygons.push(pieces.next().unwrap().0);
            }
            let shape = if polygons.len() == 1 {
                polygons.pop().unwrap()
            } else {
                union(polygons.into_iter().flatten().collect())
            };
            for part in &shape {
                let part = planar::ipolygon(part);
                let at = part
                    .interior_point()
                    .unwrap_or_else(|| planar::Point(part.exterior().0[0]));
                points.push((at, ids.len(), part));
            }
            ids.push((id, src));
            shapes.push(shape);
        }
        let mut separate = false;
        let merged = if shapes.len() == 1 {
            shapes.pop().unwrap()
        } else {
            let all: Vec<IPoly> = shapes.into_iter().flatten().collect();
            let o = t.map(|i| i * g.n);
            let v = union(all.clone());
            if runs(&all, o, g.n) == runs(&v, o, g.n) {
                v
            } else {
                separate = true;
                all
            }
        };
        self.counts.unmerged += u64::from(separate);
        for (idx, p) in merged.iter().enumerate() {
            if planar::twice_iarea_of(std::slice::from_ref(p)) <= 0 {
                continue;
            }
            let p = planar::ipolygon(p);
            let mut owners = BTreeSet::new();
            if separate {
                owners.insert(points[idx].1);
            } else {
                for (pt, j, _) in &points {
                    if points.len() == 1 || p.intersects(pt) {
                        owners.insert(*j);
                    }
                }
                if owners.is_empty() {
                    let mut nearest = (f64::INFINITY, 0);
                    for (_, j, part) in &points {
                        let d = Euclidean.distance(&p, part);
                        if d < nearest.0 {
                            nearest = (d, *j);
                        }
                    }
                    owners.insert(nearest.1);
                }
            }
            let standing = *owners.iter().min_by_key(|&&j| &ids[j].0).unwrap();
            let id = ids[standing].0.clone();
            let (named, no_first_dataset) = &ids[standing].1;
            let mut sources = named.to_vec();
            for &j in &owners {
                for d in &*ids[j].1.0 {
                    if !sources.contains(d) {
                        sources.push(d.clone());
                    }
                }
            }
            let (parts, fell_back) = rings_fallback(&p, 1., tol, Some((t.map(|i| i * g.n), g.n)));
            if parts.is_empty() {
                self.counts.dropped += 1;
            } else {
                self.counts.fallbacks += u64::from(fell_back);
                self.counts.into_merge += owners.len() as u64;
                for j in owners {
                    self.stats.input(layer, &ids[j].0, "", 0);
                }
                self.rows.push(Row {
                    layer,
                    kind,
                    id,
                    sources: sources.into(),
                    no_first_dataset: *no_first_dataset,
                    parts,
                    ..Row::default()
                });
            }
        }
    }
}

/// The indices a ring keeps when simplified by Douglas–Peucker between its protected points
/// (or from its first point when none is protected).
fn simplify_ring(a: &[P], tol: f64, protected: &[bool]) -> Vec<usize> {
    let n = a.len();
    if n < 3 {
        return vec![];
    }
    let mut fixed = (0..n).filter(|&i| protected[i]).collect::<Vec<_>>();
    if fixed.is_empty() {
        fixed.push(0)
    }
    fixed.push(fixed[0] + n);
    let mut keep = protected.to_vec();
    let mut data = vec![];
    for w in fixed.windows(2) {
        keep[w[0]] = true;
        if w[1] == w[0] + 1 {
            continue;
        }
        data.clear();
        for k in w[0]..=w[1] {
            let [x, y] = a[k % n];
            data.push(planar::Coord { x, y });
        }
        let line = planar::LineString(std::mem::take(&mut data));
        for k in line.simplify_idx(tol) {
            keep[(w[0] + k) % n] = true;
        }
        data = line.0;
    }
    (0..n).filter(|&i| keep[i]).collect()
}
