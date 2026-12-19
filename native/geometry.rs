use super::*;
use geos::{Geom, Geometry, GeometryTypes as G, Precision};

pub fn coords(g: &impl Geom) -> Result<Vec<P>> {
    let b = g.get_coord_seq()?.as_buffer(Some(geos::CoordType::XY))?;
    Ok(b.as_chunks::<2>().0.iter().map(|p| [p[0], p[1]]).collect())
}
fn each(g: &impl Geom, ty: G, out: &mut Vec<Geometry>) -> Result<()> {
    if g.is_empty()? {
        return Ok(());
    }
    match g.geometry_type()? {
        t if t == ty => out.push(Geom::clone(g)?),
        G::MultiPolygon | G::MultiLineString | G::GeometryCollection => {
            for i in 0..g.get_num_geometries()? {
                each(&g.get_geometry_n(i)?, ty, out)?
            }
        }
        _ => (),
    }
    Ok(())
}
pub fn parts(g: &impl Geom, ty: G) -> Result<Vec<Geometry>> {
    let mut out = vec![];
    each(g, ty, &mut out)?;
    Ok(out)
}
/// The WGS84 length in metres of the edge a-b (degrees), from the ellipsoid's radii of
/// curvature at its middle latitude, with the reference's `spans.edge_lengths` operations
/// in their order, so that it is the same to the last bit.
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
fn ring(a: &[P], g: &Grid) -> Result<Geometry> {
    let v = dense(a)
        .into_iter()
        .map(|p| g.forward(p))
        .collect::<Vec<_>>();
    Ok(Geometry::create_linear_ring(geos::CoordSeq::new_from_vec(
        &v,
    )?)?)
}
pub fn projected(
    shape: &Geometry,
    g: &Grid,
    min_area: f64,
    min_hole: f64,
    repair: bool,
) -> Result<Vec<Geometry>> {
    Ok(projected_counted(shape, g, min_area, min_hole, repair)?.0)
}
/// As `projected`, with the holes closed for being smaller than `min_hole` and whether the
/// polygon was repaired, as the reference's figures count them.
pub fn projected_counted(
    shape: &Geometry,
    g: &Grid,
    min_area: f64,
    min_hole: f64,
    repair: bool,
) -> Result<(Vec<Geometry>, u32, bool)> {
    let mut polys = vec![];
    let mut area = 0.;
    let mut closed = 0;
    for p in parts(shape, G::Polygon)? {
        let shell = ring(&coords(&p.get_exterior_ring()?)?, g)?;
        let mut holes = vec![];
        for i in 0..p.get_num_interior_rings()? {
            let h = ring(&coords(&p.get_interior_ring_n(i)?)?, g)?;
            if min_hole > 0. {
                let a = Geometry::create_polygon(Geom::clone(&h)?, vec![])?.area()?;
                if a < min_hole {
                    area -= a;
                    closed += 1;
                    continue;
                }
            }
            holes.push(h);
        }
        let poly = Geometry::create_polygon(shell, holes)?;
        area += poly.area()?;
        polys.push(poly);
    }
    if area < min_area {
        return Ok((vec![], 0, false));
    }
    // The reference never repairs a building, whatever its least area.
    if repair && min_area <= 0. && !polys.is_empty() {
        let shape = if polys.len() == 1 {
            polys.pop().unwrap()
        } else {
            Geometry::create_multipolygon(polys)?
        };
        return if shape.is_valid()? {
            Ok((parts(&shape, G::Polygon)?, closed, false))
        } else {
            Ok((parts(&shape.make_valid()?, G::Polygon)?, closed, true))
        };
    }
    Ok((polys, closed, false))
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
pub fn rings(g: &Geometry, scale: f64, tol: f64, edge: Option<(Q, i32)>) -> Result<Vec<Part>> {
    Ok(rings_fallback(g, scale, tol, edge)?.0)
}
/// The rings of a polygon simplified by `tol`, or unsimplified where a simplified ring
/// fails; and whether the polygon fell back to its unsimplified form.
pub fn rings_fallback(
    g: &Geometry,
    scale: f64,
    tol: f64,
    edge: Option<(Q, i32)>,
) -> Result<(Vec<Part>, bool)> {
    if let Some(found) = rings_at(g, scale, tol, edge)? {
        return Ok((found, false));
    }
    if tol > 0. {
        let found = rings_at(g, scale, 0., edge)?.unwrap_or_default();
        let fell_back = !found.is_empty();
        return Ok((found, fell_back));
    }
    Ok((vec![], false))
}
fn rings_at(
    g: &Geometry,
    scale: f64,
    tol: f64,
    edge: Option<(Q, i32)>,
) -> Result<Option<Vec<Part>>> {
    let mut out = vec![];
    for i in 0..=g.get_num_interior_rings()? {
        let ring = if i == 0 {
            g.get_exterior_ring()?
        } else {
            g.get_interior_ring_n(i - 1)?
        };
        let mut raw = coords(&ring)?;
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
            simplify_ring(&raw, tol, &fixed)?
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
        if pts.len() < 3
            || area == 0
            || !polygon(pts.iter().copied().map(xy).collect())?.is_valid()?
        {
            return Ok(None);
        }
        if (area < 0) == (i == 0) {
            pts[1..].reverse();
        }
        out.push(Part {
            role: i8::from(i != 0),
            pts,
        });
    }
    Ok(Some(out))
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
fn runs(shape: &Geometry, o: Q, n: i32) -> Result<Vec<(usize, i32, i32)>> {
    let mut ranges = vec![];
    for p in parts(shape, G::Polygon)? {
        for j in 0..=p.get_num_interior_rings()? {
            let ring = if j == 0 {
                p.get_exterior_ring()?
            } else {
                p.get_interior_ring_n(j - 1)?
            };
            for w in coords(&ring)?.windows(2) {
                for k in 0..2 {
                    let x = w[0][k] as i32;
                    if w[0][k] == w[1][k] && (x == o[k] || x == o[k] + n) {
                        let (a, b) = (w[0][1 - k] as i32, w[1][1 - k] as i32);
                        ranges.push((2 * k + usize::from(x != o[k]), a.min(b), a.max(b)));
                    }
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
    Ok(out)
}
pub(super) fn twice_area(ring: &[Q]) -> i128 {
    ring.iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(a, b)| a[0] as i128 * b[1] as i128 - b[0] as i128 * a[1] as i128)
        .sum::<i128>()
        .abs()
}

type Piece = (
    Geometry,
    std::sync::Arc<str>,
    (std::sync::Arc<[String]>, bool),
    u8,
);
#[derive(Default)]
pub struct Areas(BTreeMap<(Q, i8, i16), Vec<Piece>>);
impl Areas {
    pub fn add(
        &mut self,
        tiles: &Tiles,
        g: &Grid,
        r: &Row,
        poly: Geometry,
        source_type: &str,
    ) -> Result<i128> {
        let mut rings = vec![];
        let mut whole = 0;
        for i in 0..=poly.get_num_interior_rings()? {
            let ring = if i == 0 {
                poly.get_exterior_ring()?
            } else {
                poly.get_interior_ring_n(i - 1)?
            };
            let mut v = coords(&ring)?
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
            let mut piece = None;
            let mut holes = vec![];
            for (i, v) in rings.iter().enumerate() {
                if i > 0 && piece.is_none() {
                    break;
                }
                let pts = clip(v.clone(), o, g.n);
                if pts.len() < 3 {
                    continue;
                }
                let mut p = polygon(pts.into_iter().map(xy).collect())?;
                if !p.is_valid()? {
                    let params = geos::MakeValidParams::builder()
                        .method(geos::MakeValidMethod::Structure)
                        .keep_collapsed(false)
                        .build()?;
                    p = p.make_valid_with_params(&params)?;
                }
                p = p.set_precision(1., Precision::ValidOutput)?;
                if p.area()? == 0. {
                    continue;
                }
                if i == 0 {
                    piece = Some(p);
                } else {
                    holes.push(p);
                }
            }
            if let Some(mut p) = piece
                && p.area()? > 0.
            {
                if !holes.is_empty() {
                    p = p.difference_prec(
                        &Geometry::create_geometry_collection(holes)?.unary_union_prec(1.)?,
                        1.,
                    )?;
                }
                if p.area()? == 0. {
                    continue;
                }
                self.0.entry((t, r.layer, r.kind)).or_default().push((
                    p,
                    r.id.clone(),
                    (r.sources.clone(), r.no_first_dataset),
                    // Python concatenates per-type ID-sorted inputs in this order.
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
    pub fn finish(
        self,
        tiles: &mut Tiles,
        g: &Grid,
        s: &Value,
        stats: &mut report::Chunk,
    ) -> Result<()> {
        // the polygon figures of one tile and layer, counted when the layer has a polygon
        // in the tile, as the reference counts them
        let mut here: Option<((Q, i8), report::PolygonTiles, bool)> = None;
        let settle = |here: &mut Option<((Q, i8), report::PolygonTiles, bool)>,
                      stats: &mut report::Chunk| {
            if let Some(((_, layer), found, emitted)) = here.take()
                && emitted
            {
                let total = &mut stats.polygon_tiles[layer as usize];
                total.into_merge += found.into_merge;
                total.fallbacks += found.fallbacks;
                total.dropped += found.dropped;
                total.unmerged += found.unmerged;
            }
        };
        for ((t, layer, kind), mut pieces) in self.0 {
            if here.as_ref().is_none_or(|h| h.0 != (t, layer)) {
                settle(&mut here, stats);
                here = Some(((t, layer), report::PolygonTiles::default(), false));
            }
            let (_, counts, emitted) = here.as_mut().unwrap();
            pieces.sort_by(|a, b| a.3.cmp(&b.3).then_with(|| a.1.cmp(&b.1)));
            let tol = num(&s["tolerance_m"][match layer {
                3 => "water",
                5 => "green",
                _ => "land_use",
            }])? / g.unit;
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
                    Geometry::create_geometry_collection(polygons)?.unary_union_prec(1.)?
                };

                for part in parts(&shape, G::Polygon)? {
                    points.push((part.point_on_surface()?, ids.len(), part));
                }
                ids.push((id, src));
                shapes.push(shape);
            }
            let mut separate = false;
            let merged = if shapes.len() == 1 {
                shapes.pop().unwrap()
            } else {
                let all = Geometry::create_geometry_collection(shapes)?;
                let o = t.map(|i| i * g.n);
                match all.unary_union_prec(1.) {
                    Ok(v) if runs(&all, o, g.n)? == runs(&v, o, g.n)? => v,
                    _ => {
                        separate = true;
                        all
                    }
                }
            };
            counts.unmerged += u64::from(separate);
            for (idx, p) in parts(&merged, G::Polygon)?.into_iter().enumerate() {
                if p.area()? <= 0. {
                    continue;
                }
                let mut owners = BTreeSet::new();
                if separate {
                    owners.insert(points[idx].1);
                } else {
                    for (pt, j, _) in &points {
                        if points.len() == 1 || p.intersects(pt)? {
                            owners.insert(*j);
                        }
                    }
                    if owners.is_empty() {
                        let mut nearest = (f64::INFINITY, 0);
                        for (_, j, part) in &points {
                            let d = p.distance(part)?;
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
                let (parts, fell_back) =
                    rings_fallback(&p, 1., tol, Some((t.map(|i| i * g.n), g.n)))?;
                if parts.is_empty() {
                    counts.dropped += 1;
                } else {
                    counts.fallbacks += u64::from(fell_back);
                    counts.into_merge += owners.len() as u64;
                    *emitted = true;
                    for j in owners {
                        stats.input(layer, &ids[j].0, "", 0);
                    }
                    tiles.get_mut(&t).unwrap().push(Row {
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
        settle(&mut here, stats);
        Ok(())
    }
}

fn simplify_ring(a: &[P], tol: f64, protected: &[bool]) -> Result<Vec<usize>> {
    let n = a.len();
    if n < 3 {
        return Ok(vec![]);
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
            let i = k % n;
            data.push([a[i][0], a[i][1], i as f64]);
        }
        let line = Geometry::create_line_string(geos::CoordSeq::new_from_vec(&data)?)?;
        let simple = line.simplify(tol)?;
        for v in simple
            .get_coord_seq()?
            .as_buffer(Some(geos::CoordType::XYZ))?
            .as_chunks::<3>()
            .0
        {
            keep[v[2] as usize] = true;
        }
    }
    Ok((0..n).filter(|&i| keep[i]).collect())
}
