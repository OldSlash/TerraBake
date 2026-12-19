use super::*;
use geos::{CoordSeq, Geom, Geometry};
use math::*;

pub type P = [f64; 2];
pub type Q = [i32; 2];
pub type Tiles = BTreeMap<Q, Vec<Row>>;

/// |x| and |y| below this keep every product of the cut in 64 bits (`COORDINATE_LIMIT` of the
/// reference's `citybake.tiles.cut`).
pub const COORDINATE_LIMIT: i64 = 1 << 29;

/// Refuse coordinates at or beyond the cut's range before they are cut, as the reference's
/// `check_coordinates` does: `points` in metres, `scale` units per metre, each value rounded
/// as `quant` rounds it. Checked before `quant`, which saturates at the range of `i32`.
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

// WGS84 Krueger coefficients through n^4, as in citybake.projection.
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
    let x = asin(s * sinhcosh(y).1);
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
    pub fn new(anchor: P, strip: Option<i32>, s: &Value) -> Result<Self> {
        let size = num(&s["tiles"]["size_m"])?;
        let unit = num(&s["format"]["unit_m"])?;
        let n = size * unit.recip();
        ensure!(
            size > 0. && unit > 0. && (1.0..=100000000.).contains(&n) && n.fract() == 0.,
            "invalid tile edge or unit"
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
pub fn polygon(mut a: Vec<P>) -> Result<Geometry> {
    ensure!(a.len() >= 3, "empty outline");
    if a.first() != a.last() {
        a.push(a[0]);
    }
    Ok(Geometry::create_polygon(
        Geometry::create_linear_ring(CoordSeq::new_from_vec(&a)?)?,
        vec![],
    )?)
}
/// Polygons in degrees with points added along their edges (`geometry::dense`, ring by ring).
fn dense_polygons(shape: &Geometry) -> Result<Geometry> {
    let ring = |pts: Vec<P>| -> Result<Geometry> {
        Ok(Geometry::create_linear_ring(CoordSeq::new_from_vec(
            &geometry::dense(&pts),
        )?)?)
    };
    let mut out = vec![];
    for p in geometry::parts(shape, geos::GeometryTypes::Polygon)? {
        let shell = ring(geometry::coords(&p.get_exterior_ring()?)?)?;
        let mut holes = vec![];
        for i in 0..p.get_num_interior_rings()? {
            holes.push(ring(geometry::coords(&p.get_interior_ring_n(i)?)?)?);
        }
        out.push(Geometry::create_polygon(shell, holes)?);
    }
    Ok(Geometry::create_multipolygon(out)?)
}
pub fn grids(area: &Value, s: &Value) -> Result<Vec<(Grid, Vec<Q>)>> {
    let mode = s["tiles"]["mode"].as_str().context("tiles.mode")?;
    ensure!(matches!(mode, "point" | "grid"), "invalid tile mode");
    let strip = |k: i32| Grid::new([k as f64 + 0.5, 0.], Some(k), s);
    if let Some(ts) = area["tiles"].as_array() {
        ensure!(mode == "grid" && !ts.is_empty(), "expected grid tiles");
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
            mode == "grid" || area["polygon"].is_null(),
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
    let local = Grid::new(anchor, None, s)?;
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
    let outline = polygon(ring)?;
    ensure!(outline.is_valid()?, "invalid outline");
    let mut parts = vec![];
    if mode == "point" {
        parts.push((local, outline));
    } else {
        for k in (outline.get_x_min()?.floor() as i32).max(-180)
            ..=(outline.get_x_max()?.floor() as i32).min(179)
        {
            let cut = outline.intersection(&Geometry::create_rectangle(
                k as f64,
                -90.,
                k as f64 + 1.,
                90.,
            )?)?;
            if cut.area()? > 0. {
                parts.push((strip(k)?, cut));
            }
        }
    }
    let mut out = vec![];
    for (g, shape) in parts {
        // As the reference's `tiles_of_outline`: the outline cut at the strip's meridians
        // first, then points added along its edges, projected, rounded and repaired.
        let mut geom = dense_polygons(&shape)?.transform_xy(|x, y| {
            let [a, b] = quant(g.forward([x, y]), g.unit.recip());
            Ok::<_, geos::Error>((a as f64, b as f64))
        })?;
        if !geom.is_valid()? {
            geom = geom.make_valid()?;
        }
        let n = g.n as f64;
        let mut tiles = vec![];
        // As the reference's `tiles_of_units`: a tile whose square's interior meets the
        // interior of the part (DE-9IM `T********`), a part that rounds to a line included.
        for j in (geom.get_y_min()? / n).floor() as i32..(geom.get_y_max()? / n).ceil() as i32 {
            for i in (geom.get_x_min()? / n).floor() as i32..(geom.get_x_max()? / n).ceil() as i32 {
                let x = i as f64 * n;
                let y = j as f64 * n;
                let square = Geometry::create_rectangle(x, y, x + n, y + n)?;
                if geom.relate_pattern(&square, "T********")? {
                    tiles.push([i, j]);
                }
            }
        }
        // As the reference's `grid_tiles`: a strip whose part of the outline holds no tile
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
/// area before it as the reference does ("area <name>: its outline meets no tile").
#[derive(Debug)]
pub struct NoTile;
impl std::fmt::Display for NoTile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("its outline meets no tile")
    }
}
impl std::error::Error for NoTile {}
