//! Planar geometry on `geo` and `i_overlay`: shapes read from well-known binary and GeoJSON,
//! their parts, validity, repair, and the overlays of the bake: in integer units on the unit
//! grid, in floating point elsewhere.
use super::*;
use geo::kernels::{Kernel, Orientation, RobustKernel};
pub use geo::{Coord, LineString, MultiPolygon, Point, Polygon};
pub use i_overlay::core::{fill_rule::FillRule, overlay_rule::OverlayRule};
use i_overlay::core::{
    overlay::{IntOverlayOptions, Overlay, ShapeType},
    solver::Solver,
};
use i_overlay::float::overlay::{FloatOverlay, OverlayOptions};
pub use i_overlay::i_float::int::point::IntPoint;

/// A shape read from a file, in degrees or metres.
pub type Shape = geo::Geometry<f64>;
/// A polygon on the unit grid: its shell counter-clockwise, then its holes clockwise, each
/// ring without its closing point.
pub type IPoly = Vec<Vec<IntPoint>>;
/// A polygon in floating point as the overlays take it: shell, then holes, rings not closed.
pub type FPoly = Vec<Vec<P>>;

/// The type of a shape, as its well-known binary names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Point,
    LineString,
    Polygon,
    MultiPoint,
    MultiLineString,
    MultiPolygon,
    GeometryCollection,
}
impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Point => "Point",
            Kind::LineString => "LineString",
            Kind::Polygon => "Polygon",
            Kind::MultiPoint => "MultiPoint",
            Kind::MultiLineString => "MultiLineString",
            Kind::MultiPolygon => "MultiPolygon",
            Kind::GeometryCollection => "GeometryCollection",
        }
    }
}
/// The middle of the box around a shape, as a point.
pub fn middle(shape: &Shape) -> Option<Shape> {
    let around = geo::BoundingRect::bounding_rect(shape)?;
    Some(Shape::Point(around.center().into()))
}

pub fn kind(s: &Shape) -> Kind {
    match s {
        Shape::Point(_) => Kind::Point,
        Shape::Line(_) | Shape::LineString(_) => Kind::LineString,
        Shape::Polygon(_) | Shape::Rect(_) | Shape::Triangle(_) => Kind::Polygon,
        Shape::MultiPoint(_) => Kind::MultiPoint,
        Shape::MultiLineString(_) => Kind::MultiLineString,
        Shape::MultiPolygon(_) => Kind::MultiPolygon,
        Shape::GeometryCollection(_) => Kind::GeometryCollection,
    }
}
fn empty_point(p: &Point) -> bool {
    p.x().is_nan() && p.y().is_nan()
}
/// Whether a shape holds no coordinate (a point read as NaN, NaN is empty).
pub fn is_empty(s: &Shape) -> bool {
    match s {
        Shape::Point(p) => empty_point(p),
        Shape::LineString(l) => l.0.is_empty(),
        Shape::Polygon(p) => p.exterior().0.is_empty(),
        Shape::MultiPoint(m) => m.0.iter().all(empty_point),
        Shape::MultiLineString(m) => m.0.iter().all(|l| l.0.is_empty()),
        Shape::MultiPolygon(m) => m.0.iter().all(|p| p.exterior().0.is_empty()),
        Shape::GeometryCollection(c) => c.0.iter().all(is_empty),
        Shape::Line(_) | Shape::Rect(_) | Shape::Triangle(_) => false,
    }
}
/// The coordinates of a shape, the closing point of every ring included.
pub fn num_coords(s: &Shape) -> usize {
    let rings =
        |p: &Polygon| p.exterior().0.len() + p.interiors().iter().map(|r| r.0.len()).sum::<usize>();
    match s {
        Shape::Point(p) => usize::from(!empty_point(p)),
        Shape::LineString(l) => l.0.len(),
        Shape::Polygon(p) => rings(p),
        Shape::MultiPoint(m) => m.0.iter().filter(|p| !empty_point(p)).count(),
        Shape::MultiLineString(m) => m.0.iter().map(|l| l.0.len()).sum(),
        Shape::MultiPolygon(m) => m.0.iter().map(rings).sum(),
        Shape::GeometryCollection(c) => c.0.iter().map(num_coords).sum(),
        Shape::Line(_) => 2,
        Shape::Rect(_) => 5,
        Shape::Triangle(_) => 4,
    }
}

struct Wkb<'a> {
    b: &'a [u8],
    at: usize,
}
impl Wkb<'_> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N]> {
        let v = self
            .b
            .get(self.at..self.at + N)
            .context("well-known binary ends early")?;
        self.at += N;
        Ok(v.try_into()?)
    }
    fn u32(&mut self, little: bool) -> Result<u32> {
        let v = self.take::<4>()?;
        Ok(if little {
            u32::from_le_bytes(v)
        } else {
            u32::from_be_bytes(v)
        })
    }
    fn f64(&mut self, little: bool) -> Result<f64> {
        let v = self.take::<8>()?;
        Ok(if little {
            f64::from_le_bytes(v)
        } else {
            f64::from_be_bytes(v)
        })
    }
    fn coord(&mut self, little: bool, extra: usize) -> Result<Coord> {
        let x = self.f64(little)?;
        let y = self.f64(little)?;
        for _ in 0..extra {
            self.f64(little)?;
        }
        Ok(Coord { x, y })
    }
    fn coords(&mut self, little: bool, extra: usize) -> Result<LineString> {
        let n = self.u32(little)? as usize;
        ensure!(
            n <= (self.b.len() - self.at) / 16,
            "well-known binary ends early"
        );
        (0..n)
            .map(|_| self.coord(little, extra))
            .collect::<Result<Vec<_>>>()
            .map(LineString)
    }
    fn polygon(&mut self, little: bool, extra: usize) -> Result<Polygon> {
        let n = self.u32(little)? as usize;
        ensure!(n <= self.b.len() - self.at, "well-known binary ends early");
        let mut rings = (0..n)
            .map(|_| self.coords(little, extra))
            .collect::<Result<Vec<_>>>()?;
        if rings.is_empty() {
            return Ok(Polygon::new(LineString(vec![]), vec![]));
        }
        let shell = rings.remove(0);
        Ok(Polygon::new(shell, rings))
    }
    fn shape(&mut self) -> Result<Shape> {
        let order = self.take::<1>()?[0];
        ensure!(order <= 1, "well-known binary with an unknown byte order");
        let little = order == 1;
        let code = self.u32(little)?;
        // ISO dimensions in the thousands, or the extended flags
        let flags = code & 0xe000_0000;
        let iso = (code & 0x0fff_ffff) / 1000;
        let base = (code & 0x0fff_ffff) % 1000;
        if flags & 0x2000_0000 != 0 {
            self.u32(little)?;
        }
        let z = matches!(iso, 1 | 3) || flags & 0x8000_0000 != 0;
        let m = matches!(iso, 2 | 3) || flags & 0x4000_0000 != 0;
        let extra = usize::from(z) + usize::from(m);
        let many = |me: &mut Self| -> Result<Vec<Shape>> {
            let n = me.u32(little)? as usize;
            ensure!(n <= me.b.len() - me.at, "well-known binary ends early");
            (0..n).map(|_| me.shape()).collect()
        };
        Ok(match base {
            1 => Shape::Point(Point(self.coord(little, extra)?)),
            2 => Shape::LineString(self.coords(little, extra)?),
            3 => Shape::Polygon(self.polygon(little, extra)?),
            4 => Shape::MultiPoint(geo::MultiPoint(
                many(self)?
                    .into_iter()
                    .map(|s| match s {
                        Shape::Point(p) => Ok(p),
                        _ => bail!("a multipoint holds another type"),
                    })
                    .collect::<Result<_>>()?,
            )),
            5 => Shape::MultiLineString(geo::MultiLineString(
                many(self)?
                    .into_iter()
                    .map(|s| match s {
                        Shape::LineString(l) => Ok(l),
                        _ => bail!("a multilinestring holds another type"),
                    })
                    .collect::<Result<_>>()?,
            )),
            6 => Shape::MultiPolygon(MultiPolygon(
                many(self)?
                    .into_iter()
                    .map(|s| match s {
                        Shape::Polygon(p) => Ok(p),
                        _ => bail!("a multipolygon holds another type"),
                    })
                    .collect::<Result<_>>()?,
            )),
            7 => Shape::GeometryCollection(geo::GeometryCollection(many(self)?)),
            _ => bail!("well-known binary of an unknown type {code}"),
        })
    }
}
/// A shape from its well-known binary (ISO or extended; Z and M values are skipped).
pub fn from_wkb(b: &[u8]) -> Result<Shape> {
    Wkb { b, at: 0 }.shape()
}
/// A shape from the hexadecimal text of its well-known binary.
pub fn from_hex(text: &str) -> Result<Shape> {
    let t = text.as_bytes();
    ensure!(t.len().is_multiple_of(2), "odd hexadecimal text");
    let digit = |c: u8| -> Result<u8> {
        Ok(match c {
            b'0'..=b'9' => c - b'0',
            b'a'..=b'f' => c - b'a' + 10,
            b'A'..=b'F' => c - b'A' + 10,
            _ => bail!("not a hexadecimal digit"),
        })
    };
    let bytes = t
        .chunks(2)
        .map(|c| Ok(digit(c[0])? << 4 | digit(c[1])?))
        .collect::<Result<Vec<u8>>>()?;
    from_wkb(&bytes)
}
/// A shape from a GeoJSON geometry.
pub fn from_geojson(v: &Value) -> Result<Shape> {
    let coord = |p: &Value| -> Result<Coord> {
        Ok(Coord {
            x: p[0].as_f64().context("a GeoJSON coordinate")?,
            y: p[1].as_f64().context("a GeoJSON coordinate")?,
        })
    };
    let line = |v: &Value| -> Result<LineString> {
        v.as_array()
            .context("GeoJSON coordinates")?
            .iter()
            .map(coord)
            .collect::<Result<Vec<_>>>()
            .map(LineString)
    };
    let polygon = |v: &Value| -> Result<Polygon> {
        let mut rings = v
            .as_array()
            .context("GeoJSON rings")?
            .iter()
            .map(line)
            .collect::<Result<Vec<_>>>()?;
        if rings.is_empty() {
            return Ok(Polygon::new(LineString(vec![]), vec![]));
        }
        let shell = rings.remove(0);
        Ok(Polygon::new(shell, rings))
    };
    let c = &v["coordinates"];
    let list = |c: &Value| -> Result<Vec<Value>> {
        Ok(c.as_array().context("GeoJSON coordinates")?.clone())
    };
    Ok(match v["type"].as_str().context("GeoJSON geometry type")? {
        "Point" => Shape::Point(Point(coord(c)?)),
        "LineString" => Shape::LineString(line(c)?),
        "Polygon" => Shape::Polygon(polygon(c)?),
        "MultiPoint" => Shape::MultiPoint(geo::MultiPoint(
            list(c)?
                .iter()
                .map(|p| coord(p).map(Point))
                .collect::<Result<_>>()?,
        )),
        "MultiLineString" => Shape::MultiLineString(geo::MultiLineString(
            list(c)?.iter().map(line).collect::<Result<_>>()?,
        )),
        "MultiPolygon" => Shape::MultiPolygon(MultiPolygon(
            list(c)?.iter().map(polygon).collect::<Result<_>>()?,
        )),
        "GeometryCollection" => Shape::GeometryCollection(geo::GeometryCollection(
            v["geometries"]
                .as_array()
                .context("GeoJSON geometries")?
                .iter()
                .map(from_geojson)
                .collect::<Result<_>>()?,
        )),
        t => bail!("unknown GeoJSON geometry type {t}"),
    })
}

/// The polygons of a shape that hold coordinates, collections opened.
pub fn polygons(s: &Shape) -> Vec<&Polygon> {
    fn walk<'a>(s: &'a Shape, out: &mut Vec<&'a Polygon>) {
        match s {
            Shape::Polygon(p) if !p.exterior().0.is_empty() => out.push(p),
            Shape::MultiPolygon(m) => out.extend(m.0.iter().filter(|p| !p.exterior().0.is_empty())),
            Shape::GeometryCollection(c) => c.0.iter().for_each(|g| walk(g, out)),
            _ => (),
        }
    }
    let mut out = vec![];
    walk(s, &mut out);
    out
}
/// The lines of a shape that hold coordinates, collections opened.
pub fn lines(s: &Shape) -> Vec<&LineString> {
    fn walk<'a>(s: &'a Shape, out: &mut Vec<&'a LineString>) {
        match s {
            Shape::LineString(l) if !l.0.is_empty() => out.push(l),
            Shape::MultiLineString(m) => out.extend(m.0.iter().filter(|l| !l.0.is_empty())),
            Shape::GeometryCollection(c) => c.0.iter().for_each(|g| walk(g, out)),
            _ => (),
        }
    }
    let mut out = vec![];
    walk(s, &mut out);
    out
}
pub fn coords(l: &LineString) -> Vec<P> {
    l.0.iter().map(|c| [c.x, c.y]).collect()
}
/// The rings of a polygon as point lists, each closed: its shell, then its holes.
pub fn rings(p: &Polygon) -> Vec<Vec<P>> {
    std::iter::once(p.exterior())
        .chain(p.interiors())
        .map(coords)
        .collect()
}
/// A polygon from rings of points, the first its shell; each ring is closed.
pub fn polygon(mut rings: Vec<Vec<P>>) -> Polygon {
    let line = |v: Vec<P>| LineString(v.into_iter().map(|[x, y]| Coord { x, y }).collect());
    if rings.is_empty() {
        return Polygon::new(LineString(vec![]), vec![]);
    }
    let shell = rings.remove(0);
    Polygon::new(line(shell), rings.into_iter().map(line).collect())
}
/// Twice the signed area of a ring (closed or not), counter-clockwise positive.
pub fn twice_signed(ring: &[P]) -> f64 {
    let mut sum = 0.;
    for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        sum += a[0] * b[1] - b[0] * a[1];
    }
    sum
}
/// The area of a polygon: its shell's less its holes', each ring's taken whole.
pub fn area(p: &Polygon) -> f64 {
    use geo::Area;
    p.unsigned_area()
}

fn orient(p: P, q: P, r: P) -> Orientation {
    let c = |p: P| Coord { x: p[0], y: p[1] };
    RobustKernel::orient2d(c(p), c(q), c(r))
}
/// The side of the line a-b that c lies on: 1 left, -1 right, 0 on it; exact.
pub fn side(a: P, b: P, c: P) -> i8 {
    match orient(a, b, c) {
        Orientation::CounterClockwise => 1,
        Orientation::Clockwise => -1,
        Orientation::Collinear => 0,
    }
}
fn within_box(p: P, a: P, b: P) -> bool {
    p[0] >= a[0].min(b[0])
        && p[0] <= a[0].max(b[0])
        && p[1] >= a[1].min(b[1])
        && p[1] <= a[1].max(b[1])
}
/// Whether p lies on the closed segment a-b.
pub fn on_segment(p: P, a: P, b: P) -> bool {
    orient(a, b, p) == Orientation::Collinear && within_box(p, a, b)
}
/// How two closed segments meet.
#[derive(Debug, PartialEq)]
enum Meet {
    Apart,
    /// at one point
    Point,
    /// along a stretch of positive length
    Stretch,
}
fn meet(a: P, b: P, c: P, d: P) -> Meet {
    if a[0].max(b[0]) < c[0].min(d[0])
        || c[0].max(d[0]) < a[0].min(b[0])
        || a[1].max(b[1]) < c[1].min(d[1])
        || c[1].max(d[1]) < a[1].min(b[1])
    {
        return Meet::Apart;
    }
    let (o1, o2) = (orient(a, b, c), orient(a, b, d));
    let (o3, o4) = (orient(c, d, a), orient(c, d, b));
    use Orientation::Collinear as C;
    if o1 == C && o2 == C {
        // along one line: the overlap of their extents along the longer axis
        let k = usize::from(
            (b[1] - a[1]).abs() + (d[1] - c[1]).abs() > (b[0] - a[0]).abs() + (d[0] - c[0]).abs(),
        );
        let (lo, hi) = (
            a[k].min(b[k]).max(c[k].min(d[k])),
            a[k].max(b[k]).min(c[k].max(d[k])),
        );
        return if lo < hi {
            Meet::Stretch
        } else if lo == hi {
            Meet::Point
        } else {
            Meet::Apart
        };
    }
    if o1 != C && o1 == o2 || o3 != C && o3 == o4 {
        return Meet::Apart;
    }
    Meet::Point
}
/// Where a point lies against a closed ring.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Place {
    Inside,
    Outside,
    Boundary,
}
/// Where `p` lies against the closed ring `ring`, by the parity of the ring's crossings of
/// the ray to its east, with exact orientations.
pub fn locate(p: P, ring: &[P]) -> Place {
    let mut inside = false;
    for w in ring.windows(2) {
        let (a, b) = (w[0], w[1]);
        if on_segment(p, a, b) {
            return Place::Boundary;
        }
        if (a[1] > p[1]) != (b[1] > p[1]) {
            let o = orient(a, b, p);
            let up = b[1] > a[1];
            if up && o == Orientation::CounterClockwise || !up && o == Orientation::Clockwise {
                inside = !inside;
            }
        }
    }
    if inside {
        Place::Inside
    } else {
        Place::Outside
    }
}

/// A ring's points without repeated neighbours, closed; None for a ring of fewer than three
/// distinct points or a coordinate that is not finite.
fn clean_ring(ring: &[P]) -> Option<Vec<P>> {
    let mut v: Vec<P> = Vec::with_capacity(ring.len() + 1);
    for &p in ring {
        if !(p[0].is_finite() && p[1].is_finite()) {
            return None;
        }
        if v.last() != Some(&p) {
            v.push(p);
        }
    }
    if v.len() > 1 && v.first() == v.last() {
        v.pop();
    }
    if v.len() < 3 {
        return None;
    }
    v.push(v[0]);
    Some(v)
}
/// Whether polygons, the parts of one shape, are valid in the sense of the simple features
/// standard: every ring of at least three distinct points and simple (no crossing, no
/// touching itself, no spike); the rings of a polygon and different polygons meet at most at
/// points; every hole inside its shell and outside the other holes; no polygon inside
/// another (outside its holes). Edges are compared along a sweep in x, so the test takes
/// about n log n for n edges.
pub fn valid(polys: &[Polygon]) -> bool {
    // the cleaned rings: (polygon, ring) -> points, closed
    let mut rings: Vec<Vec<Vec<P>>> = vec![];
    for p in polys {
        let mut out = vec![];
        for r in std::iter::once(p.exterior()).chain(p.interiors()) {
            match clean_ring(&coords(r)) {
                Some(v) => out.push(v),
                None => return false,
            }
        }
        rings.push(out);
    }
    // every edge: polygon, ring, index, ends
    struct Edge {
        poly: usize,
        ring: usize,
        at: usize,
        a: P,
        b: P,
    }
    let mut edges = vec![];
    for (i, rs) in rings.iter().enumerate() {
        for (k, r) in rs.iter().enumerate() {
            for (at, w) in r.windows(2).enumerate() {
                edges.push(Edge {
                    poly: i,
                    ring: k,
                    at,
                    a: w[0],
                    b: w[1],
                });
            }
        }
    }
    edges.sort_by(|e, f| e.a[0].min(e.b[0]).total_cmp(&f.a[0].min(f.b[0])));
    let mut active: Vec<usize> = vec![];
    for n in 0..edges.len() {
        let e = &edges[n];
        let x = e.a[0].min(e.b[0]);
        active.retain(|&m| edges[m].a[0].max(edges[m].b[0]) >= x);
        for &m in &active {
            let f = &edges[m];
            let how = meet(e.a, e.b, f.a, f.b);
            if how == Meet::Apart {
                continue;
            }
            if e.poly == f.poly && e.ring == f.ring {
                let len = rings[e.poly][e.ring].len() - 1;
                let next = |i: usize| (i + 1) % len;
                let adjacent = next(e.at) == f.at || next(f.at) == e.at;
                if !adjacent || how == Meet::Stretch {
                    return false;
                }
            } else if how == Meet::Stretch {
                return false;
            } else {
                // two rings meeting at a point: allowed only where they touch, not cross
                if crosses(e.a, e.b, f.a, f.b) {
                    return false;
                }
            }
        }
        active.push(n);
    }
    // where a ring lies: the first of its points off the other ring decides
    let side = |inner: &[P], outer: &[P]| -> Place {
        for &p in inner {
            let at = locate(p, outer);
            if at != Place::Boundary {
                return at;
            }
        }
        Place::Boundary
    };
    let bbox = |r: &[P]| {
        r.iter()
            .fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| {
                [
                    b[0].min(p[0]),
                    b[1].min(p[1]),
                    b[2].max(p[0]),
                    b[3].max(p[1]),
                ]
            })
    };
    let holds =
        |o: [f64; 4], i: [f64; 4]| o[0] <= i[0] && o[1] <= i[1] && o[2] >= i[2] && o[3] >= i[3];
    let boxes: Vec<Vec<[f64; 4]>> = rings
        .iter()
        .map(|rs| rs.iter().map(|r| bbox(r)).collect())
        .collect();
    for (i, rs) in rings.iter().enumerate() {
        for (k, h) in rs.iter().enumerate().skip(1) {
            if side(h, &rs[0]) == Place::Outside {
                return false;
            }
            for (l, g) in rs.iter().enumerate().skip(1) {
                if l != k && holds(boxes[i][k], boxes[i][l]) && side(g, h) == Place::Inside {
                    return false;
                }
            }
        }
        for (j, other) in rings.iter().enumerate() {
            if j == i || !holds(boxes[i][0], boxes[j][0]) {
                continue;
            }
            if side(&other[0], &rs[0]) == Place::Inside
                && !rs[1..].iter().any(|h| side(&other[0], h) != Place::Outside)
            {
                return false;
            }
        }
    }
    true
}
/// Whether one ring, closed or not, is a valid polygon.
pub fn valid_ring(mut ring: Vec<P>) -> bool {
    if ring.len() > 2 && ring.first() != ring.last() {
        ring.push(ring[0]);
    }
    valid(&[polygon(vec![ring])])
}
/// Whether two segments that meet at one point cross there: the point lies inside both and
/// each passes from one side of the other to its other side.
fn crosses(a: P, b: P, c: P, d: P) -> bool {
    use Orientation::Collinear as C;
    let (o1, o2) = (orient(a, b, c), orient(a, b, d));
    let (o3, o4) = (orient(c, d, a), orient(c, d, b));
    o1 != C && o2 != C && o3 != C && o4 != C && o1 != o2 && o3 != o4
}

fn open(r: &[P]) -> Vec<P> {
    let mut v = r.to_vec();
    if v.len() > 1 && v.first() == v.last() {
        v.pop();
    }
    v
}
/// A ring turned to the given turn (counter-clockwise when `ccw`), not closed.
fn turned(r: &[P], ccw: bool) -> Vec<P> {
    let mut v = open(r);
    if (twice_signed(&v) > 0.) != ccw {
        v.reverse();
    }
    v
}
/// Overlay in floating point: subject and clip as rings (closed or not), under one rule and
/// one fill rule; the polygons, shells counter-clockwise and holes clockwise, not closed.
pub fn float_overlay(
    subject: &[Vec<P>],
    clip: &[Vec<P>],
    rule: OverlayRule,
    fill: FillRule,
) -> Vec<FPoly> {
    let subj: Vec<Vec<P>> = subject
        .iter()
        .map(|r| open(r))
        .filter(|r| r.len() > 2)
        .collect();
    let clip: Vec<Vec<P>> = clip
        .iter()
        .map(|r| open(r))
        .filter(|r| r.len() > 2)
        .collect();
    if subj.is_empty() && clip.is_empty() {
        return vec![];
    }
    FloatOverlay::with_subj_and_clip_custom(&subj, &clip, OverlayOptions::ogc(), Solver::default())
        .overlay(rule, fill)
}
/// Polygons from overlay output, rings closed.
pub fn from_float(shapes: Vec<FPoly>) -> Vec<Polygon> {
    shapes
        .into_iter()
        .map(|s| {
            polygon(
                s.into_iter()
                    .map(|mut r| {
                        r.push(r[0]);
                        r
                    })
                    .collect(),
            )
        })
        .collect()
}
/// The rings of polygons as an overlay takes them: shells counter-clockwise, holes
/// clockwise, so that the non-zero rule fills their union.
pub fn turned_rings(polys: &[Polygon]) -> Vec<Vec<P>> {
    let mut out = vec![];
    for p in polys {
        for (k, r) in rings(p).iter().enumerate() {
            out.push(turned(r, k == 0));
        }
    }
    out
}
/// Valid polygons rebuilt from any: each polygon as its shell filled under the non-zero rule
/// less the union of its holes, parts without area dropped, then the union of the polygons.
pub fn repair(polys: &[Polygon]) -> Vec<Polygon> {
    let mut parts = vec![];
    for p in polys {
        let rs = rings(p);
        // holes turned alike, so that overlapping holes do not cancel
        let holes: Vec<Vec<P>> = rs[1..].iter().map(|h| turned(h, true)).collect();
        parts.extend(float_overlay(
            &rs[..1],
            &holes,
            OverlayRule::Difference,
            FillRule::NonZero,
        ));
    }
    if polys.len() > 1 {
        let all: Vec<Vec<P>> = parts.into_iter().flatten().collect();
        parts = float_overlay(&all, &[], OverlayRule::Subject, FillRule::NonZero);
    }
    from_float(parts)
}
/// The union of polygons, valid or not, in floating point.
pub fn union(polys: &[Polygon]) -> Vec<Polygon> {
    repair(polys)
}
/// Whether a ring turns counter-clockwise: by its signed area, or where that is zero (a ring
/// whose loops turn both ways alike) by the turn at its highest point.
fn turns_left(ring: &[P]) -> bool {
    let twice = twice_signed(ring);
    if twice != 0. {
        return twice > 0.;
    }
    let r = open(ring);
    let n = r.len();
    if n < 3 {
        return true;
    }
    let hi = (0..n)
        .max_by(|&i, &j| {
            r[i][1]
                .total_cmp(&r[j][1])
                .then(r[j][0].total_cmp(&r[i][0]))
        })
        .unwrap();
    let prev = (1..n)
        .map(|k| r[(hi + n - k) % n])
        .find(|p| *p != r[hi])
        .unwrap_or(r[hi]);
    let next = (1..n)
        .map(|k| r[(hi + k) % n])
        .find(|p| *p != r[hi])
        .unwrap_or(r[hi]);
    orient(prev, r[hi], next) != Orientation::Clockwise
}
/// Polygons left valid by simplification as a buffer of zero distance leaves them: each shell
/// filled where it winds the way it mostly turns (one loop of a ring that crosses itself is
/// kept, the loop turning the other way dropped), less its holes; then their union.
pub fn repair_turned(polys: &[Polygon]) -> Vec<Polygon> {
    let mut parts = vec![];
    for p in polys {
        let rs = rings(p);
        let mut shell = open(&rs[0]);
        if !turns_left(&shell) {
            shell.reverse();
        }
        let holes: Vec<Vec<P>> = rs[1..].iter().map(|h| turned(h, true)).collect();
        parts.extend(float_overlay(
            &[shell],
            &holes,
            OverlayRule::Difference,
            FillRule::Positive,
        ));
    }
    if polys.len() > 1 {
        let all: Vec<Vec<P>> = parts.into_iter().flatten().collect();
        parts = float_overlay(&all, &[], OverlayRule::Subject, FillRule::NonZero);
    }
    from_float(parts)
}

/// Overlay on the unit grid: subject and clip as integer rings, under one rule and one fill
/// rule.
pub fn int_overlay(
    subject: &[Vec<IntPoint>],
    clip: &[Vec<IntPoint>],
    rule: OverlayRule,
    fill: FillRule,
) -> Vec<IPoly> {
    let n = subject.iter().chain(clip).map(Vec::len).sum();
    let mut o = Overlay::new_custom(n, IntOverlayOptions::ogc(), Solver::default());
    for r in subject.iter().filter(|r| r.len() > 2) {
        o.add_contour(r, ShapeType::Subject);
    }
    for r in clip.iter().filter(|r| r.len() > 2) {
        o.add_contour(r, ShapeType::Clip);
    }
    o.overlay(rule, fill)
}
pub fn ipoint(q: Q) -> IntPoint {
    IntPoint::new(q[0], q[1])
}
pub fn iq(p: IntPoint) -> Q {
    [p.x, p.y]
}
/// Twice the signed area of an integer ring, counter-clockwise positive.
pub fn twice_iarea(ring: &[IntPoint]) -> i128 {
    ring.iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(a, b)| a.x as i128 * b.y as i128 - b.x as i128 * a.y as i128)
        .sum()
}
/// Twice the area of polygons on the unit grid, holes subtracted.
pub fn twice_iarea_of(polys: &[IPoly]) -> i128 {
    polys.iter().flatten().map(|r| twice_iarea(r)).sum()
}
/// An integer ring turned to the given turn (counter-clockwise when `ccw`).
pub fn iturned(mut r: Vec<IntPoint>, ccw: bool) -> Vec<IntPoint> {
    if (twice_iarea(&r) > 0) != ccw {
        r.reverse();
    }
    r
}
/// A polygon on the unit grid as a floating-point polygon, rings closed.
pub fn ipolygon(p: &IPoly) -> Polygon {
    polygon(
        p.iter()
            .map(|r| {
                let mut v: Vec<P> = r.iter().map(|q| [q.x as f64, q.y as f64]).collect();
                v.push(v[0]);
                v
            })
            .collect(),
    )
}

/// Whether the closed segment a-b meets the open square of corner `o` and edge `n`, exactly.
pub fn segment_enters_square(a: Q, b: Q, o: Q, n: i32) -> bool {
    // t in [0, 1] with o < a + t (b - a) < o + n on both axes, as fractions num / den
    let (mut lo_num, mut lo_den) = (-1i128, 1i128); // below 0: no bound yet
    let (mut hi_num, mut hi_den) = (2i128, 1i128); // above 1
    for k in 0..2 {
        let (p, d) = (a[k] as i128, (b[k] - a[k]) as i128);
        let (lo, hi) = (o[k] as i128, o[k] as i128 + n as i128);
        if d == 0 {
            if !(lo < p && p < hi) {
                return false;
            }
            continue;
        }
        // t > (lo - p) / d and t < (hi - p) / d for d > 0, the other way for d < 0
        let (mut l, mut h) = ((lo - p, d), (hi - p, d));
        if d < 0 {
            (l, h) = ((-(hi - p), -d), (-(lo - p), -d));
        }
        if l.0 * lo_den > lo_num * l.1 {
            (lo_num, lo_den) = l;
        }
        if h.0 * hi_den < hi_num * h.1 {
            (hi_num, hi_den) = h;
        }
    }
    // an open interval (lo, hi) that meets [0, 1]
    lo_num * hi_den < hi_num * lo_den && lo_num < lo_den && hi_num > 0
}
