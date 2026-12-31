use super::*;
use math::*;
use settings::Mode;

pub type P = [f64; 2];
pub type Q = [i32; 2];
pub type Tiles = BTreeMap<Q, Vec<Row>>;
/// The same tiles without rows.
pub fn empty(tiles: &Tiles) -> Tiles {
    tiles.keys().map(|&t| (t, vec![])).collect()
}
/// Add rows of the same tiles after those a set holds.
pub fn append(tiles: &mut Tiles, more: Tiles) {
    for (t, mut rows) in more {
        tiles.entry(t).or_default().append(&mut rows);
    }
}

/// |x| and |y| below this keep every product of the cut in 64 bits.
pub const COORDINATE_LIMIT: i64 = 1 << 29;

/// Refuse coordinates at or beyond the cut's range before they are cut: `points` in metres,
/// `scale` units per metre, each value rounded as `quant` rounds it. Checked before `quant`,
/// which saturates at the range of `i32`.
pub fn check_range(points: impl IntoIterator<Item = P>, scale: f64) -> Result<()> {
    for p in points {
        ensure!(
            p.iter()
                .all(|&v| (v * scale).round().abs() < COORDINATE_LIMIT as f64),
            "coordinates must lie within +-{COORDINATE_LIMIT} units to be cut"
        );
    }
    Ok(())
}

pub fn len(a: P, b: P) -> f64 {
    let x = a[0] - b[0];
    let y = a[1] - b[1];
    (x * x + y * y).sqrt()
}
pub fn lerp(a: P, b: P, t: f64) -> P {
    [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
}
pub fn xy(p: Q) -> P {
    p.map(f64::from)
}
pub fn quant(p: P, scale: f64) -> Q {
    p.map(|v| (v * scale).round() as i32)
}
pub fn owner(p: Q, n: i32) -> Q {
    p.map(|v| v.div_euclid(n))
}
pub fn bounds(points: impl Iterator<Item = Q>) -> [Q; 2] {
    let mut lo = [i32::MAX; 2];
    let mut hi = [i32::MIN; 2];
    for p in points {
        for i in 0..2 {
            lo[i] = lo[i].min(p[i]);
            hi[i] = hi[i].max(p[i]);
        }
    }
    [lo, hi]
}
pub fn center([a, b]: [Q; 2]) -> Q {
    std::array::from_fn(|i| ((a[i] as i64 + b[i] as i64).div_euclid(2)) as i32)
}
pub fn morton(p: Q, o: Q) -> u64 {
    fn spread(x: i32) -> u64 {
        let mut v = x.max(0) as u64;
        for (s, m) in [
            (16, 0x0000ffff0000ffff),
            (8, 0x00ff00ff00ff00ff),
            (4, 0x0f0f0f0f0f0f0f0f),
            (2, 0x3333333333333333),
            (1, 0x5555555555555555),
        ] {
            v = (v | (v << s)) & m;
        }
        v
    }
    spread(p[0] - o[0]) | spread(p[1] - o[1]) << 1
}

// WGS84 Krueger coefficients through n^4.
const B: f64 = 6367449.145823415;
const E: f64 = 0.08181919084262149;
const F: [f64; 4] = [
    0.0008377318206303529,
    7.608527714248998e-7,
    1.1976380015605232e-9,
    2.4433761945220637e-12,
];
const R: [f64; 4] = [
    0.0008377321640600574,
    5.905869567933988e-8,
    1.6734888803548483e-10,
    2.1677377630220365e-13,
];
fn series(x: f64, y: f64, h: [f64; 4]) -> P {
    let (s, c) = sincos(2. * x);
    let (sh, ch) = sinhcosh(2. * y);
    let (mut a, mut b, mut u, mut v) = (s, c, sh, ch);
    let mut terms = [[0.; 2]; 4];
    for (t, k) in terms.iter_mut().zip(h) {
        *t = [k * a * v, k * b * u];
        (a, b, u, v) = (
            a * c + b * s,
            b * c - a * s,
            u * ch + v * sh,
            v * ch + u * sh,
        );
    }
    terms
        .into_iter()
        .rev()
        .fold([0.; 2], |x, y| [x[0] + y[0], x[1] + y[1]])
}
fn project(lon: f64, lat: f64) -> P {
    let p = lat.to_radians();
    let (s, c) = sincos(p);
    let beta = atan(sinhcosh(asinh(s / c) - E * atanh(E * s)).0);
    let (s, c) = sincos(beta);
    let y = atanh(c * sincos(lon.to_radians()).0);
    // 90 degrees off the meridian the product may round to a little more than 1
    let x = asin((s * sinhcosh(y).1).clamp(-1., 1.));
    let [dx, dy] = series(x, y, F);
    [B * (y + dy), B * (x + dx)]
}

#[derive(Clone, Debug)]
pub struct Grid {
    pub anchor: P,
    pub strip: Option<i32>,
    pub n: i32,
    pub size: f64,
    pub unit: f64,
    m0: f64,
}
impl Grid {
    /// The grid of tiles of `size` metres with coordinates in units of `unit` metres.
    pub fn new(anchor: P, strip: Option<i32>, size: f64, unit: f64) -> Result<Self> {
        let n = size * unit.recip();
        ensure!(
            size > 0. && unit > 0. && (1.0..=100000000.).contains(&n) && n.fract() == 0.,
            refusal(
                Cause::EdgeUnit { edge: size, unit },
                "invalid tile edge or unit"
            )
            .on(&["bake.tiles.size_m", "bake.format.unit_m"])
        );
        Ok(Self {
            anchor,
            strip,
            size,
            unit,
            n: n as i32,
            m0: project(0., anchor[1])[1],
        })
    }
    pub fn forward(&self, p: P) -> P {
        let [x, y] = project(p[0] - self.anchor[0], p[1]);
        [x, y - self.m0]
    }
    pub fn inverse(&self, p: P) -> P {
        let x = (p[1] + self.m0) / B;
        let y = p[0] / B;
        let [a, b] = series(x, y, R);
        let x = x - a;
        let y = y - b;
        let beta = asin(sincos(x).0 / sinhcosh(y).1);
        let (s, c) = sincos(beta);
        let q = asinh(s / c);
        let mut r = q;
        for _ in 0..8 {
            r = q + E * atanh(E * tanh(r));
        }
        [
            self.anchor[0] + asin(tanh(y) / c).to_degrees(),
            atan(sinhcosh(r).0).to_degrees(),
        ]
    }
    pub fn system(&self) -> Value {
        json!({"projection":"transverse-mercator","ellipsoid":"WGS84","scale_factor":1.0,"longitude_of_origin":self.anchor[0],"latitude_of_origin":self.anchor[1]})
    }
    pub fn extent(&self, lo: Q, hi: Q, pad: f64) -> [f64; 4] {
        let f = self.size;
        [
            lo[0] as f64 * f - pad,
            lo[1] as f64 * f - pad,
            (hi[0] + 1) as f64 * f + pad,
            (hi[1] + 1) as f64 * f + pad,
        ]
    }
    pub fn bbox(&self, [w, s, e, n]: [f64; 4]) -> [f64; 4] {
        let mut z = [180., 90., -180., -90.];
        for p in [[w, s], [w, n], [e, s], [e, n]] {
            let a = self.inverse(p);
            for i in 0..2 {
                z[i] = a[i].min(z[i]);
                z[i + 2] = a[i].max(z[i + 2]);
            }
        }
        z
    }
    pub fn mode(&self) -> &'static str {
        if self.strip.is_some() {
            "grid"
        } else {
            "point"
        }
    }
    pub fn tile(&self, t: Q) -> Value {
        let mut v = json!({"mode":self.mode(),"i":t[0],"j":t[1],"size_m":self.size,"corner":t.map(|i|i*self.n)});
        if let Some(k) = self.strip {
            v["strip"] = json!(k);
        }
        v
    }
    pub fn folder(&self) -> String {
        self.strip.map_or_else(|| "tiles".into(), |k| k.to_string())
    }
}
pub fn pair(v: &Value) -> Result<P> {
    Ok([num(&v[0])?, num(&v[1])?])
}
/// A polygon of one ring of at least three points, closed.
pub fn outline(mut a: Vec<P>) -> Result<planar::Polygon> {
    ensure!(
        a.len() >= 3,
        refusal(Cause::AreaPolygon {}, "empty outline")
    );
    if a.first() != a.last() {
        a.push(a[0]);
    }
    Ok(planar::polygon(vec![a]))
}
/// The box of points: west, south, east, north.
pub fn extent(points: &[P]) -> [f64; 4] {
    points.iter().fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |b, p| {
            [
                b[0].min(p[0]),
                b[1].min(p[1]),
                b[2].max(p[0]),
                b[3].max(p[1]),
            ]
        },
    )
}
/// The part of a polygon in degrees between the meridians `k` and `k + 1`. A ring that crosses
/// each meridian at most twice is cut edge by edge, its points kept as they are; any other
/// outline is cut by an overlay.
fn strip_part(outline: &planar::Polygon, k: f64) -> Vec<planar::Polygon> {
    let rings = planar::rings(outline);
    let [w, s, e, n] = extent(&rings[0]);
    if w >= k && e <= k + 1. {
        return vec![outline.clone()];
    }
    let crossings = |x: f64| {
        rings
            .iter()
            .flat_map(|r| r.windows(2))
            .filter(|v| (v[0][0] < x) != (v[1][0] < x))
            .count()
    };
    if rings.len() > 1 || crossings(k) > 2 || crossings(k + 1.) > 2 {
        let rect = vec![[k, s], [k + 1., s], [k + 1., n], [k, n]];
        return planar::from_float(planar::float_overlay(
            &rings,
            &[rect],
            planar::OverlayRule::Intersect,
            planar::FillRule::NonZero,
        ));
    }
    // the ring cut at x = k (keeping the east) and at x = k + 1 (keeping the west)
    let mut pts = rings[0][..rings[0].len() - 1].to_vec();
    for (x, east) in [(k, true), (k + 1., false)] {
        let keep = |p: P| if east { p[0] >= x } else { p[0] <= x };
        let mut next = vec![];
        for i in 0..pts.len() {
            let (a, b) = (pts[i], pts[(i + 1) % pts.len()]);
            if keep(a) {
                next.push(a);
            }
            if (a[0] < x) != (b[0] < x) && a[0] != x && b[0] != x {
                next.push([x, a[1] + (x - a[0]) * (b[1] - a[1]) / (b[0] - a[0])]);
            }
        }
        pts = next;
        if pts.len() < 3 {
            return vec![];
        }
    }
    pts.dedup();
    pts.push(pts[0]);
    vec![planar::polygon(vec![pts])]
}
/// The tiles of edge `n` whose square's interior meets the interior of a shape given by its
/// closed rings in units, a shape that rounds to lines included (DE-9IM `T********`, a part
/// collapsed to a line counted as a line): every tile that an edge enters, and every tile
/// whose centre lies inside the rings by parity; ordered row by row.
fn tiles_met(rings: &[Vec<Q>], n: i32) -> Vec<Q> {
    let mut found = BTreeSet::new();
    let n2 = 2 * i128::from(n);
    // the rows whose line of centres an edge crosses, with the crossing's x doubled, as a
    // fraction of positive denominator
    let mut rows = BTreeMap::<i32, Vec<(i128, i128)>>::new();
    for r in rings {
        for w in r.windows(2) {
            let (a, b) = (w[0], w[1]);
            if a == b {
                continue;
            }
            let [lo, hi] = bounds([a, b].into_iter());
            for j in lo[1].div_euclid(n)..=hi[1].div_euclid(n) {
                for i in lo[0].div_euclid(n)..=hi[0].div_euclid(n) {
                    if planar::segment_enters_square(a, b, [i * n, j * n], n) {
                        found.insert((j, i));
                    }
                }
            }
            let (ay, by) = (2 * i128::from(a[1]), 2 * i128::from(b[1]));
            if ay == by {
                continue;
            }
            // centres at y = 2 j n + n (doubled), crossed where min <= y < max
            let (ymin, ymax) = (ay.min(by), ay.max(by));
            let first = (ymin - i128::from(n)).div_euclid(n2)
                + i128::from((ymin - i128::from(n)).rem_euclid(n2) != 0);
            let last = -(-(ymax - i128::from(n))).div_euclid(n2) - 1;
            let (ax, bx) = (2 * i128::from(a[0]), 2 * i128::from(b[0]));
            for j in first..=last {
                let y = j * n2 + i128::from(n);
                // x = ax + (y - ay) (bx - ax) / (by - ay)
                let (mut num, mut den) = (ax * (by - ay) + (y - ay) * (bx - ax), by - ay);
                if den < 0 {
                    (num, den) = (-num, -den);
                }
                rows.entry(j as i32).or_default().push((num, den));
            }
        }
    }
    for (j, mut xs) in rows {
        xs.sort_by(|p, q| (p.0 * q.1).cmp(&(q.0 * p.1)));
        for pair in xs.chunks(2) {
            let [(p, q), (u, v)] = pair else { continue };
            // centres 2 i n + n strictly between p / q and u / v
            let first = (p - i128::from(n) * q).div_euclid(n2 * q) + 1;
            let last = -(-(u - i128::from(n) * v)).div_euclid(n2 * v) - 1;
            for i in first..=last {
                found.insert((j, i as i32));
            }
        }
    }
    found.into_iter().map(|(j, i)| [i, j]).collect()
}
/// The grids an area meets with their tiles, by the mode, tile edge and unit of the settings.
pub fn grids(area: &Value, s: &settings::Bake) -> Result<Vec<(Grid, Vec<Q>)>> {
    grids_of(area, s.tiles.mode, s.tiles.size_m, s.format.unit_m)
}
pub fn grids_of(area: &Value, mode: Mode, size: f64, unit: f64) -> Result<Vec<(Grid, Vec<Q>)>> {
    let strip = |k: i32| Grid::new([k as f64 + 0.5, 0.], Some(k), size, unit);
    if let Some(ts) = area["tiles"].as_array() {
        ensure!(mode == Mode::Grid && !ts.is_empty(), "expected grid tiles");
        let mut groups = BTreeMap::<i32, BTreeSet<Q>>::new();
        for t in ts {
            let [k, i, j] = serde_json::from_value::<[i32; 3]>(t.clone())?;
            ensure!((-180..180).contains(&k), "bad strip");
            groups.entry(k).or_default().insert([i, j]);
        }
        return groups
            .into_iter()
            .map(|(k, v)| Ok((strip(k)?, v.into_iter().collect())))
            .collect();
    }
    let anchor = if area["anchor"].is_array() {
        pair(&area["anchor"])?
    } else {
        ensure!(
            mode == Mode::Grid || area["polygon"].is_null(),
            "anchor required"
        );
        let b = &area["box"];
        if b.is_array() {
            [
                (num(&b[0])? + num(&b[2])?) * 0.5,
                (num(&b[1])? + num(&b[3])?) * 0.5,
            ]
        } else {
            [0., 0.]
        }
    };
    let local = Grid::new(anchor, None, size, unit)?;
    let ring = if let Some(a) = area["polygon"].as_array() {
        a.iter().map(pair).collect::<Result<Vec<_>>>()?
    } else if area["size_m"].is_array() {
        let [x, y] = pair(&area["size_m"])?.map(|u| u * 0.5);
        ensure!(x > 0. && y > 0. && x + y < 4e7, "invalid area size");
        let mut pts = vec![];
        for w in [[-x, -y], [x, -y], [x, y], [-x, y], [-x, -y]].windows(2) {
            let n = (len(w[0], w[1]) / 100.).ceil() as usize;
            for i in 0..n {
                pts.push(local.inverse(lerp(w[0], w[1], i as f64 / n as f64)));
            }
        }
        pts
    } else {
        let [w, a, e, b]: [f64; 4] = serde_json::from_value(area["box"].clone())?;
        vec![[w, a], [e, a], [e, b], [w, b]]
    };
    let mut ring = ring;
    ensure!(
        ring.len() >= 3 && ring.iter().all(|p| p[0].abs() <= 180. && p[1].abs() < 90.),
        "invalid outline coordinates"
    );
    if ring.first() != ring.last() {
        ring.push(ring[0]);
    }
    let [west, _, east, _] = extent(&ring);
    let outline = outline(ring)?;
    ensure!(
        planar::valid(std::slice::from_ref(&outline)),
        "invalid outline"
    );
    let mut parts = vec![];
    if mode == Mode::Point {
        parts.push((local, vec![outline]));
    } else {
        for k in (west.floor() as i32).max(-180)..=(east.floor() as i32).min(179) {
            let cut = strip_part(&outline, k as f64);
            if cut.iter().map(planar::area).sum::<f64>() > 0. {
                parts.push((strip(k)?, cut));
            }
        }
    }
    let mut out = vec![];
    for (g, shape) in parts {
        // The outline cut at the strip's meridians
        // first, then points added along its edges, projected and rounded.
        let rings: Vec<Vec<Q>> = shape
            .iter()
            .flat_map(planar::rings)
            .map(|r| {
                geometry::dense(&r)
                    .into_iter()
                    .map(|p| quant(g.forward(p), g.unit.recip()))
                    .collect()
            })
            .collect();
        // A tile whose square's interior meets the
        // interior of the part (DE-9IM `T********`), a part that rounds to a line included.
        let tiles = tiles_met(&rings, g.n);
        // A strip whose part of the outline holds no tile
        // (it rounds to a point or a line on tile edges) is left out.
        if !tiles.is_empty() {
            out.push((g, tiles))
        }
    }
    if out.is_empty() {
        return Err(NoTile.into());
    }
    Ok(out)
}

/// The stop of an area whose outline meets no tile, in either mode; the command puts the
/// area before it ("area <name>: its outline meets no tile").
#[derive(Debug)]
pub struct NoTile;
impl std::fmt::Display for NoTile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("its outline meets no tile")
    }
}
impl std::error::Error for NoTile {}
