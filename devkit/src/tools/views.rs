//! `citybake-dev views [--out <path>]`: write `viewer/views.json`, the named views of every
//! test area, each centred on a landmark found by its name in the fetched data.
//!
//! For each view, candidates of (type, name) are tried in order; a name matches the feature's
//! primary name or its English name exactly (case-insensitive). Of the matches the one
//! nearest to the view's reference point (from the check of the area boxes on
//! openstreetmap.org) is taken. The view records the landmark's name, type and Overture id,
//! the camera target on the feature (see `target_of`), distance, heading and tilt, and, when
//! the first candidate was not found, which candidate replaced it. The corner views aim at a
//! corner of the 1 000 m tiles where a landmark crosses a tile border, the terrain corner
//! views at the corner nearest another view's target.
//!
//! The fetched tables are read from the newest release folder of `data/raw/<area>/`; the
//! geometry is projected as the bake projects it (long edges divided, the area's transverse
//! Mercator) and measured as GEOS measures it (distances, nearest points, which point a
//! polygon holds). Exits 1 and names what it did not find when a landmark is missing; stops
//! when an area is not fetched.
use super::{Json, Location, P, locate_in_polygon, option, py_repr, py_round};
use crate::repo;
use anyhow::{Context, Result, bail};
use arrow_array::{
    Array, BinaryArray, BinaryViewArray, LargeBinaryArray, LargeStringArray, MapArray, StringArray,
    StringViewArray, StructArray,
};
use citybake_native::dev::{Grid, dense, grids};
use parquet::arrow::{ProjectionMask, arrow_reader::ParquetRecordBatchReaderBuilder};
use serde_json::json;
use std::{
    collections::{BTreeSet, HashMap},
    ffi::OsString,
    path::{Path, PathBuf},
    process::ExitCode,
};

/// A named view: its reference point (lon, lat), its candidates (type, name) and its camera
/// (distance m, heading deg, tilt deg).
struct View {
    name: &'static str,
    reference: P,
    candidates: &'static [(&'static str, &'static str)],
    camera: [i64; 3],
}

const fn view(
    name: &'static str,
    reference: P,
    candidates: &'static [(&'static str, &'static str)],
    camera: [i64; 3],
) -> View {
    View {
        name,
        reference,
        candidates,
        camera,
    }
}

/// A view on a tile corner where a landmark crosses a tile border: its reference point and
/// candidates. Every feature of the first name found is taken; the crossings of their
/// geometry (a polygon's outline) with the grid lines within 1.5 km of the reference are
/// counted, the one with the most other crossings within 250 m is taken (ties: nearest the
/// reference), and the view aims at the tile corner nearest to it that four of the area's
/// tiles share.
struct CornerView {
    name: &'static str,
    reference: P,
    candidates: &'static [(&'static str, &'static str)],
}

const BANGKOK: &[View] = &[
    view(
        "river-bridges",
        [100.49758, 13.73928],
        &[("segment", "Memorial Bridge")],
        [900, 20, 55],
    ),
    view(
        "rama8-bridge",
        [100.49675, 13.76918],
        &[("segment", "Rama VIII Bridge")],
        [1100, 60, 55],
    ),
    view(
        "elevated-rail",
        [100.56025, 13.73713],
        &[("segment", "BTS Sukhumvit Line")],
        [700, 300, 60],
    ),
    view(
        "markings",
        [100.56025, 13.73713],
        &[("segment", "BTS Sukhumvit Line")],
        [250, 300, 50],
    ),
    view(
        "expressway",
        [100.55168, 13.73185],
        &[
            ("segment", "Chaloem Mahanakhon Expressway"),
            ("segment", "Sirat Expressway"),
        ],
        [900, 330, 55],
    ),
    view(
        "canals",
        [100.54100, 13.75100],
        &[("water", "Khlong Saen Saep")],
        [900, 90, 55],
    ),
    // a viaduct leaving the area off the ground: the Sukhumvit line at the east border
    view(
        "viaduct-edge",
        [100.5655, 13.7330],
        &[
            ("segment", "รถไฟฟ้าบีทีเอส สายสุขุมวิท"),
            ("segment", "BTS Sukhumvit Line"),
        ],
        [600, 90, 60],
    ),
    view(
        "old-town",
        [100.49274, 13.74635],
        &[
            ("land_use", "Sanam Luang"),
            ("land_use", "สนามหลวง"),
            ("building", "วัดพระเชตุพนวิมลมังคลาราม"),
        ],
        [1400, 20, 55],
    ),
];

const TOKYO: &[View] = &[
    view(
        "palace-moats",
        [139.75069, 35.68385],
        &[("land_use", "Imperial Palace")],
        [2600, 0, 45],
    ),
    view(
        "tokyo-station",
        [139.76479, 35.68081],
        &[
            ("building", "Tokyo Station Marunouchu Building"),
            ("building", "東京駅丸の内駅舎"),
        ],
        [900, 300, 55],
    ),
    view(
        "shuto-expressway",
        [139.77739, 35.68230],
        &[("segment", "Shuto Expressway Inner Circular Route")],
        [800, 330, 55],
    ),
    view(
        "marunouchi-towers",
        [139.76386, 35.68119],
        &[("building", "Marunouchi Building")],
        [1200, 330, 55],
    ),
    view(
        "chidorigafuchi-portal",
        [139.74570, 35.68875],
        &[("segment", "首都高速都心環状線")],
        [420, 215, 65],
    ),
    view(
        "hama-rikyu-expressway",
        [139.76247, 35.66296],
        &[("segment", "首都高速都心環状線")],
        [520, 215, 62],
    ),
    view(
        "palace-walls",
        [139.7575, 35.6868],
        &[
            ("land_use", "The East Gardens of the Imperial Palace"),
            ("land_use", "皇居東御苑"),
        ],
        [650, 20, 58],
    ),
    view(
        "aoyama",
        [139.7213, 35.6680],
        &[("land_use", "Aoyama Cemetery"), ("land_use", "青山霊園")],
        [1300, 0, 50],
    ),
    view(
        "dense-houses",
        [139.78226, 35.66323],
        &[("segment", "月島駅"), ("segment", "Ueno-Tsukishima Line")],
        [450, 0, 50],
    ),
    // road markings, close: 250 m from the landmark
    view(
        "markings",
        [139.7631, 35.6729],
        &[("segment", "晴海通り")],
        [250, 315, 50],
    ),
    // a viaduct leaving the area off the ground: the Nippori-Toneri Liner at the north border
    view(
        "viaduct-edge",
        [139.77145, 35.73006],
        &[
            ("segment", "日暮里・舎人ライナー"),
            ("segment", "Nippori-Toneri Liner"),
        ],
        [600, 0, 60],
    ),
];

const OSAKA: &[View] = &[
    view(
        "nakanoshima",
        [135.49737, 34.68987],
        &[("land", "Nakanoshima")],
        [2200, 0, 50],
    ),
    view(
        "castle-moats",
        [135.52540, 34.68718],
        &[("land_use", "Osaka Castle Park")],
        [1600, 0, 45],
    ),
    view(
        "dotonbori",
        [135.50157, 34.66903],
        &[("water", "Dotonbori River"), ("water", "道頓堀川")],
        [900, 0, 55],
    ),
    view(
        "castle-walls",
        [135.5259, 34.6873],
        &[("land_use", "Osaka Castle Park")],
        [750, 0, 58],
    ),
    view(
        "minatomachi",
        [135.4955, 34.6683],
        &[("segment", "湊町出口")],
        [520, 0, 62],
    ),
    view(
        "yodogawa-portal",
        [135.4642, 34.6945],
        &[("segment", "阪神高速2号淀川左岸線")],
        [520, 0, 62],
    ),
    view(
        "nakanoshima-line",
        [135.5076, 34.6926],
        &[("segment", "京阪電気鉄道中之島線")],
        [420, 90, 62],
    ),
    view(
        "west-waterfront",
        [135.46213, 34.66863],
        &[
            ("water", "Ajigawa River"),
            ("water", "安治川"),
            ("water", "Shirinashi River"),
        ],
        [1800, 270, 50],
    ),
    view(
        "markings",
        [135.50157, 34.66903],
        &[("water", "Dotonbori River"), ("water", "道頓堀川")],
        [250, 0, 50],
    ),
    // a viaduct leaving the area off the ground: the Sanyo Shinkansen at the north border
    view(
        "viaduct-edge",
        [135.45377, 34.73106],
        &[("segment", "山陽新幹線"), ("segment", "Sanyo Shinkansen")],
        [600, 0, 60],
    ),
];

const KAMIKOCHI: &[View] = &[
    view(
        "kappa-bridge",
        [137.63784, 36.24884],
        &[("segment", "Kappa Bridge")],
        [600, 30, 55],
    ),
    view(
        "taisho-pond",
        [137.61865, 36.22873],
        &[("water", "Taisho Pond")],
        [1100, 330, 55],
    ),
    view(
        "forest-trails",
        [137.6450, 36.2520],
        &[("segment", "自然研究路"), ("segment", "林間ルート")],
        [900, 60, 55],
    ),
    view(
        "streams",
        [137.6533, 36.2516],
        &[("water", "六百沢"), ("water", "善六沢")],
        [1200, 0, 55],
    ),
    // a road on a slope, close: where it climbs the side of the gorge north of the Kama
    // tunnel
    view(
        "slope-road",
        [137.6136, 36.2234],
        &[("segment", "上高地公園線")],
        [300, 90, 60],
    ),
];

const BOSTON: &[View] = &[
    view(
        "financial-district",
        [-71.05639, 42.35241],
        &[("building", "One Financial Center")],
        [1200, 300, 55],
    ),
    view(
        "boston-common",
        [-71.06607, 42.35504],
        &[("land_use", "Boston Common")],
        [1500, 330, 50],
    ),
    view(
        "charles-river",
        [-71.07460, 42.36146],
        &[("segment", "Longfellow Bridge")],
        [1400, 300, 55],
    ),
    view(
        "back-bay",
        [-71.0810, 42.3505],
        &[("segment", "Commonwealth Avenue")],
        [900, 300, 55],
    ),
    view(
        "markings",
        [-71.0810, 42.3505],
        &[("segment", "Commonwealth Avenue")],
        [250, 300, 50],
    ),
];

/// The areas in the order of the file, with their views.
const VIEWS: [(&str, &[View]); 5] = [
    ("bangkok", BANGKOK),
    ("tokyo", TOKYO),
    ("osaka", OSAKA),
    ("kamikochi", KAMIKOCHI),
    ("boston", BOSTON),
];

const CORNER_VIEWS: [(&str, &[CornerView]); 5] = [
    (
        "tokyo",
        &[CornerView {
            name: "seam-expressway",
            reference: [139.77739, 35.68230],
            candidates: &[
                ("segment", "首都高速都心環状線"),
                ("segment", "Shuto Expressway Inner Circular Route"),
            ],
        }],
    ),
    (
        "boston",
        &[
            CornerView {
                name: "seam-river",
                reference: [-71.07460, 42.36146],
                candidates: &[("water", "Charles River Basin")],
            },
            CornerView {
                name: "seam-harbour",
                reference: [-71.0507, 42.3505],
                candidates: &[("water", "Fort Point Channel")],
            },
        ],
    ),
    (
        "bangkok",
        &[CornerView {
            name: "seam-river",
            reference: [100.49758, 13.73928],
            candidates: &[("water", "แม่น้ำเจ้าพระยา"), ("water", "Chao Phraya River")],
        }],
    ),
    (
        "osaka",
        &[CornerView {
            name: "seam-river",
            reference: [135.49737, 34.68987],
            candidates: &[("water", "堂島川"), ("water", "Dojima River")],
        }],
    ),
    (
        "kamikochi",
        &[CornerView {
            name: "seam-switchback",
            reference: [137.6330, 36.2650],
            candidates: &[("segment", "重太郎新道"), ("segment", "Dakesawa Trail")],
        }],
    ),
];

/// Views with terrain on corners of the 1 000 m tiles: view, and the named view whose target
/// it starts from; the view aims at the corner shared by four tiles nearest that target, so
/// that four terrain tiles meet in the middle of the frame.
const TERRAIN_CORNER_VIEWS: [(&str, &[(&str, &str)]); 2] = [
    ("kamikochi", &[("slope-corner", "slope-road")]),
    ("boston", &[("hill-corner", "boston-common")]),
];
const TERRAIN_CORNER_CAMERA: [i64; 3] = [500, 30, 55];
const CORNER_TILE_M: f64 = 1000.0;
const CORNER_SEARCH_M: f64 = 1500.0;
const CORNER_NEIGHBOURS_M: f64 = 250.0;
const CORNER_CAMERA: [i64; 3] = [600, 30, 55];

/// One part of a geometry: a point, a line, or a polygon's rings (shell first).
#[derive(Clone, Debug)]
pub enum Part {
    Point(P),
    Line(Vec<P>),
    Polygon(Vec<Vec<P>>),
}

/// A geometry: its WKB type (1 point to 7 collection) and its parts in order.
#[derive(Clone, Debug)]
pub struct Geometry {
    pub kind: u32,
    pub parts: Vec<Part>,
}

struct Wkb<'a> {
    data: &'a [u8],
    at: usize,
}

impl Wkb<'_> {
    fn bytes<const N: usize>(&mut self) -> Result<[u8; N]> {
        let b = self
            .data
            .get(self.at..self.at + N)
            .context("short WKB")?
            .try_into()?;
        self.at += N;
        Ok(b)
    }

    fn u32(&mut self, le: bool) -> Result<u32> {
        let b = self.bytes::<4>()?;
        Ok(if le {
            u32::from_le_bytes(b)
        } else {
            u32::from_be_bytes(b)
        })
    }

    fn f64(&mut self, le: bool) -> Result<f64> {
        let b = self.bytes::<8>()?;
        Ok(if le {
            f64::from_le_bytes(b)
        } else {
            f64::from_be_bytes(b)
        })
    }

    fn point(&mut self, le: bool, dims: usize) -> Result<P> {
        let p = [self.f64(le)?, self.f64(le)?];
        for _ in 2..dims {
            self.f64(le)?;
        }
        Ok(p)
    }

    fn points(&mut self, le: bool, dims: usize) -> Result<Vec<P>> {
        let n = self.u32(le)? as usize;
        (0..n).map(|_| self.point(le, dims)).collect()
    }

    fn geometry(&mut self, out: &mut Vec<Part>) -> Result<u32> {
        let le = self.bytes::<1>()?[0] == 1;
        let raw = self.u32(le)?;
        let mut dims = 2;
        if raw & 0x8000_0000 != 0 {
            dims += 1;
        }
        if raw & 0x4000_0000 != 0 {
            dims += 1;
        }
        if raw & 0x2000_0000 != 0 {
            self.u32(le)?;
        }
        let iso = raw & 0x0fff_ffff;
        dims += match iso / 1000 {
            1 | 2 => 1,
            3 => 2,
            _ => 0,
        };
        let kind = iso % 1000;
        match kind {
            1 => {
                let p = self.point(le, dims)?;
                if !p[0].is_nan() {
                    out.push(Part::Point(p));
                }
            }
            2 => {
                let line = self.points(le, dims)?;
                if !line.is_empty() {
                    out.push(Part::Line(line));
                }
            }
            3 => {
                let n = self.u32(le)? as usize;
                let rings: Vec<Vec<P>> = (0..n)
                    .map(|_| self.points(le, dims))
                    .collect::<Result<_>>()?;
                if !rings.is_empty() {
                    out.push(Part::Polygon(rings));
                }
            }
            4..=7 => {
                let n = self.u32(le)?;
                for _ in 0..n {
                    self.geometry(out)?;
                }
            }
            _ => bail!("WKB type {raw}"),
        }
        Ok(kind)
    }
}

/// A geometry from its WKB.
pub fn from_wkb(data: &[u8]) -> Result<Geometry> {
    let mut parts = vec![];
    let kind = Wkb { data, at: 0 }.geometry(&mut parts)?;
    Ok(Geometry { kind, parts })
}

impl Geometry {
    /// The geometry in degrees to the area's metres: long edges divided, then projected.
    pub fn project(&self, g: &Grid) -> Geometry {
        let line = |a: &[P]| -> Vec<P> { dense(a).into_iter().map(|p| g.forward(p)).collect() };
        Geometry {
            kind: self.kind,
            parts: self
                .parts
                .iter()
                .map(|part| match part {
                    Part::Point(p) => Part::Point(g.forward(*p)),
                    Part::Line(l) => Part::Line(line(l)),
                    Part::Polygon(rings) => Part::Polygon(rings.iter().map(|r| line(r)).collect()),
                })
                .collect(),
        }
    }

    fn polygonal(&self) -> bool {
        matches!(self.kind, 3 | 6)
    }

    /// The lines and rings, in GEOS's order of linear parts.
    fn lines(&self) -> impl Iterator<Item = &Vec<P>> {
        self.parts.iter().flat_map(|part| match part {
            Part::Line(l) => std::slice::from_ref(l).iter(),
            Part::Polygon(rings) => rings.iter(),
            Part::Point(_) => [].iter(),
        })
    }

    fn bounds(&self) -> [f64; 4] {
        let mut b = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        let mut add = |p: &P| {
            b[0] = b[0].min(p[0]);
            b[1] = b[1].min(p[1]);
            b[2] = b[2].max(p[0]);
            b[3] = b[3].max(p[1]);
        };
        for part in &self.parts {
            match part {
                Part::Point(p) => add(p),
                Part::Line(l) => l.iter().for_each(&mut add),
                Part::Polygon(rings) => rings.iter().flatten().for_each(&mut add),
            }
        }
        b
    }

    /// Whether a polygonal geometry holds a point in its interior.
    fn contains(&self, p: P) -> bool {
        let mut inside = false;
        for part in &self.parts {
            if let Part::Polygon(rings) = part {
                match locate_in_polygon(p, rings) {
                    Location::Interior => inside = true,
                    Location::Boundary => return false,
                    Location::Exterior => {}
                }
            }
        }
        inside
    }

    /// The distance to a point and the geometry's point nearest to it, as GEOS's `DistanceOp`
    /// finds them: 0 and the point itself inside a polygon, else the first segment or point
    /// nearer than all before it.
    pub fn nearest(&self, p: P) -> (f64, P) {
        for part in &self.parts {
            if let Part::Polygon(rings) = part
                && locate_in_polygon(p, rings) != Location::Exterior
            {
                return (0., p);
            }
        }
        let mut min = f64::INFINITY;
        let mut at = p;
        for line in self.lines() {
            for w in line.windows(2) {
                let d = point_to_segment(p, w[0], w[1]);
                if d < min {
                    min = d;
                    at = closest_point(w[0], w[1], p);
                }
                if min <= 0. {
                    return (min, at);
                }
            }
        }
        for part in &self.parts {
            if let Part::Point(q) = part {
                let d = distance(*q, p);
                if d < min {
                    min = d;
                    at = *q;
                }
            }
        }
        (min, at)
    }
}

fn distance(a: P, b: P) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    (dx * dx + dy * dy).sqrt()
}

/// GEOS's `Distance::pointToSegment`.
fn point_to_segment(p: P, a: P, b: P) -> f64 {
    if a == b {
        return distance(p, a);
    }
    let len2 = (b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]);
    let r = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2;
    if r <= 0. {
        return distance(p, a);
    }
    if r >= 1. {
        return distance(p, b);
    }
    let s = ((a[1] - p[1]) * (b[0] - a[0]) - (a[0] - p[0]) * (b[1] - a[1])) / len2;
    s.abs() * len2.sqrt()
}

/// GEOS's `LineSegment::closestPoint`.
fn closest_point(a: P, b: P, p: P) -> P {
    let factor = if p == a {
        0.
    } else if p == b {
        1.
    } else {
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let len2 = dx * dx + dy * dy;
        ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2
    };
    if factor > 0. && factor < 1. {
        if p == a || p == b {
            return p;
        }
        return [a[0] + factor * (b[0] - a[0]), a[1] + factor * (b[1] - a[1])];
    }
    if distance(a, p) < distance(b, p) {
        a
    } else {
        b
    }
}

/// One feature of a fetched table that has a name: id, primary and English name, WKB.
struct Named {
    id: String,
    primary: Option<String>,
    english: Option<String>,
    wkb: Vec<u8>,
}

fn text(a: &dyn Array, i: usize) -> Option<String> {
    if a.is_null(i) {
        return None;
    }
    let any = a.as_any();
    if let Some(s) = any.downcast_ref::<StringArray>() {
        return Some(s.value(i).to_owned());
    }
    if let Some(s) = any.downcast_ref::<LargeStringArray>() {
        return Some(s.value(i).to_owned());
    }
    any.downcast_ref::<StringViewArray>()
        .map(|s| s.value(i).to_owned())
}

fn binary(a: &dyn Array, i: usize) -> Option<Vec<u8>> {
    if a.is_null(i) {
        return None;
    }
    let any = a.as_any();
    if let Some(s) = any.downcast_ref::<BinaryArray>() {
        return Some(s.value(i).to_vec());
    }
    if let Some(s) = any.downcast_ref::<LargeBinaryArray>() {
        return Some(s.value(i).to_vec());
    }
    any.downcast_ref::<BinaryViewArray>()
        .map(|s| s.value(i).to_vec())
}

/// The features of a fetched table with a primary or English name, in file order.
fn named(path: &Path) -> Result<Vec<Named>> {
    let builder = ParquetRecordBatchReaderBuilder::try_new(
        std::fs::File::open(path).with_context(|| path.display().to_string())?,
    )?;
    let has_wkb = builder
        .parquet_schema()
        .columns()
        .iter()
        .any(|c| c.path().parts()[0] == "geometry_wkb");
    let geometry = if has_wkb { "geometry_wkb" } else { "geometry" };
    let leaves: Vec<usize> = builder
        .parquet_schema()
        .columns()
        .iter()
        .enumerate()
        .filter(|(_, c)| {
            let p = c.path().parts();
            p[0] == "id"
                || p[0] == geometry
                || (p[0] == "names" && p.len() > 1 && (p[1] == "primary" || p[1] == "common"))
        })
        .map(|(i, _)| i)
        .collect();
    let mask = ProjectionMask::leaves(builder.parquet_schema(), leaves);
    let mut out = vec![];
    for b in builder
        .with_projection(mask)
        .with_batch_size(8192)
        .build()?
    {
        let b = b?;
        let ids = b.column_by_name("id").context("id")?;
        let wkb = b.column_by_name(geometry).context("geometry")?;
        let names = b
            .column_by_name("names")
            .and_then(|c| c.as_any().downcast_ref::<StructArray>())
            .context("names")?;
        let primary = names.column_by_name("primary").context("names.primary")?;
        let common = names
            .column_by_name("common")
            .and_then(|c| c.as_any().downcast_ref::<MapArray>())
            .context("names.common")?;
        let offsets = common.value_offsets();
        for i in 0..b.num_rows() {
            if names.is_null(i) {
                continue;
            }
            let first = text(primary.as_ref(), i);
            let mut english = None;
            if common.is_valid(i) {
                for k in offsets[i] as usize..offsets[i + 1] as usize {
                    if text(common.keys().as_ref(), k).as_deref() == Some("en") {
                        english = text(common.values().as_ref(), k);
                        break;
                    }
                }
            }
            if first.is_none() && english.is_none() {
                continue;
            }
            let (Some(id), Some(geometry)) = (text(ids.as_ref(), i), binary(wkb.as_ref(), i))
            else {
                continue;
            };
            out.push(Named {
                id,
                primary: first,
                english,
                wkb: geometry,
            });
        }
    }
    Ok(out)
}

/// An area: its box, anchor, size, projection, newest fetched release and its tables.
struct Area {
    key: &'static str,
    box_json: Json,
    bbox: [f64; 4],
    anchor: P,
    size: P,
    grid: Grid,
    folder: PathBuf,
    tables: HashMap<String, Vec<Named>>,
}

fn toml_number(v: &toml::Value) -> Result<(f64, Json)> {
    match v {
        toml::Value::Integer(n) => Ok((*n as f64, Json::Int(i128::from(*n)))),
        toml::Value::Float(f) => Ok((*f, Json::Float(*f))),
        _ => bail!("expected a number"),
    }
}

/// A row found by name: its id, its primary and English names and its geometry.
type NamedRow = (String, Option<String>, Option<String>, Geometry);

impl Area {
    fn load(root: &Path, key: &'static str) -> Result<Area> {
        let path = root.join("areas").join(format!("{key}.toml"));
        let doc: toml::Value = toml::from_str(&std::fs::read_to_string(&path)?)?;
        let pair = |k: &str| -> Result<Vec<(f64, Json)>> {
            doc.get(k)
                .and_then(toml::Value::as_array)
                .with_context(|| format!("area {key}: {k}"))?
                .iter()
                .map(toml_number)
                .collect()
        };
        let b = pair("box")?;
        let anchor = pair("anchor")?;
        let size = pair("size_m")?;
        let raw = root.join("data").join("raw").join(key);
        let mut releases: Vec<PathBuf> = std::fs::read_dir(&raw)
            .map(|d| {
                d.filter_map(|e| e.ok().map(|e| e.path()))
                    .filter(|p| p.join("manifest.json").is_file())
                    .collect()
            })
            .unwrap_or_default();
        releases.sort();
        let Some(folder) = releases.pop() else {
            bail!("area {key} is not fetched");
        };
        let anchor = [anchor[0].0, anchor[1].0];
        let settings =
            json!({"tiles": {"size_m": CORNER_TILE_M, "mode": "point"}, "format": {"unit_m": 0.1}});
        Ok(Area {
            key,
            box_json: Json::List(b.iter().map(|v| v.1.clone()).collect()),
            bbox: [b[0].0, b[1].0, b[2].0, b[3].0],
            anchor,
            size: [size[0].0, size[1].0],
            grid: Grid::new(anchor, None, &settings)?,
            folder,
            tables: HashMap::new(),
        })
    }

    fn table(&mut self, kind: &str) -> Result<&Vec<Named>> {
        if !self.tables.contains_key(kind) {
            let rows = named(&self.folder.join(format!("{kind}.parquet")))?;
            self.tables.insert(kind.to_owned(), rows);
        }
        Ok(&self.tables[kind])
    }

    /// The features of a table whose primary or English name is `name`, case aside, with
    /// their geometry.
    fn matching(&mut self, kind: &str, name: &str) -> Result<Vec<NamedRow>> {
        let wanted = name.to_lowercase();
        let mut out = vec![];
        for r in self.table(kind)? {
            let hit = |n: &Option<String>| n.as_ref().is_some_and(|n| n.to_lowercase() == wanted);
            if hit(&r.primary) || hit(&r.english) {
                out.push((
                    r.id.clone(),
                    r.primary.clone(),
                    r.english.clone(),
                    from_wkb(&r.wkb)?,
                ));
            }
        }
        Ok(out)
    }

    fn in_box(&self, lon: f64, lat: f64) -> bool {
        let [w, s, e, n] = self.bbox;
        w <= lon && lon <= e && s <= lat && lat <= n
    }

    /// The corners (k, l), in tiles of 1 000 m from the anchor, that four of the area's tiles
    /// share.
    fn inner_corners(&self) -> Result<BTreeSet<(i32, i32)>> {
        let area = json!({"anchor": self.anchor, "size_m": self.size});
        let settings =
            json!({"tiles": {"mode": "point", "size_m": CORNER_TILE_M}, "format": {"unit_m": 0.1}});
        let mut held = BTreeSet::new();
        for (_, tiles) in grids(&area, &settings)? {
            held.extend(tiles.into_iter().map(|[i, j]| (i, j)));
        }
        Ok(held
            .iter()
            .copied()
            .filter(|&(i, j)| {
                [(i - 1, j - 1), (i, j - 1), (i - 1, j)]
                    .iter()
                    .all(|t| held.contains(t))
            })
            .collect())
    }
}

/// What a search found: the feature and the camera target on it.
struct Found {
    id: String,
    name: Option<String>,
    name_en: Option<String>,
    lon: f64,
    lat: f64,
    target: &'static str,
    corner_m: Option<[f64; 2]>,
    metres: f64,
}

impl Found {
    fn fields(&self) -> Vec<(&'static str, Json)> {
        let name = |n: &Option<String>| n.as_ref().map_or(Json::Null, Json::str);
        let mut out = vec![
            ("id", Json::str(&self.id)),
            ("name", name(&self.name)),
            ("name_en", name(&self.name_en)),
            ("lon", Json::Float(self.lon)),
            ("lat", Json::Float(self.lat)),
            ("target", Json::str(self.target)),
        ];
        if let Some([x, y]) = self.corner_m {
            out.push(("corner_m", Json::List(vec![Json::Float(x), Json::Float(y)])));
        }
        out.push((
            "metres_from_reference",
            Json::Int(self.metres.round_ties_even() as i128),
        ));
        out
    }
}

/// The camera target on a landmark and its distance from the reference point in metres,
/// both measured in the area's projection. A polygon that holds the centre of its bounding
/// box is aimed at that centre; anything else at its point nearest to the reference point.
pub fn target_of(geometry: &Geometry, reference: P, g: &Grid) -> (f64, f64, &'static str, f64) {
    let local = geometry.project(g);
    let point = g.forward(reference);
    let (distance, nearest) = local.nearest(point);
    let [xmin, ymin, xmax, ymax] = local.bounds();
    let centre = [(xmin + xmax) / 2., (ymin + ymax) / 2.];
    let (target, rule) = if local.polygonal() && local.contains(centre) {
        (centre, "box centre")
    } else {
        (nearest, "nearest point")
    };
    let [lon, lat] = g.inverse(target);
    (lon, lat, rule, distance)
}

fn find(area: &mut Area, kind: &str, name: &str, reference: P) -> Result<Option<Found>> {
    let rows = area.matching(kind, name)?;
    let mut best: Option<Found> = None;
    for (id, primary, english, geometry) in rows {
        let (lon, lat, rule, distance) = target_of(&geometry, reference, &area.grid);
        if !area.in_box(lon, lat) {
            continue;
        }
        let candidate = Found {
            id,
            name: primary,
            name_en: english,
            lon,
            lat,
            target: rule,
            corner_m: None,
            metres: distance,
        };
        let better = best.as_ref().is_none_or(|b| {
            let key = |f: &Found| {
                (
                    f.metres,
                    f.id.clone(),
                    f.name.clone(),
                    f.name_en.clone(),
                    f.lon,
                    f.lat,
                    f.target,
                )
            };
            key(&candidate).partial_cmp(&key(b)) == Some(std::cmp::Ordering::Less)
        });
        if better {
            best = Some(candidate);
        }
    }
    Ok(best)
}

/// The points where a geometry (metres in the area's projection; a polygon by its outline)
/// crosses the lines x = k * 1 000 m or y = k * 1 000 m within `reach` of `centre`.
pub fn grid_crossings(local: &Geometry, centre: P, reach: f64) -> Vec<P> {
    let [cx, cy] = centre;
    let mut out = vec![];
    for axis in 0..2 {
        let c = centre[axis];
        let (lo, hi) = (
            ((c - reach) / CORNER_TILE_M).ceil() as i64,
            ((c + reach) / CORNER_TILE_M).floor() as i64,
        );
        let other = 1 - axis;
        let (from, to) = if axis == 0 {
            (cy - reach, cy + reach)
        } else {
            (cx - reach, cx + reach)
        };
        for k in lo..=hi {
            let v = k as f64 * CORNER_TILE_M;
            let mut here: Vec<P> = vec![];
            for line in local.lines() {
                for w in line.windows(2) {
                    let (a, b) = (w[0], w[1]);
                    if (a[axis] - v) * (b[axis] - v) > 0. || a[axis] == b[axis] {
                        continue;
                    }
                    let t = a[other] + (v - a[axis]) * (b[other] - a[other]) / (b[axis] - a[axis]);
                    if t < from || t > to {
                        continue;
                    }
                    let mut p = [0.; 2];
                    p[axis] = v;
                    p[other] = t;
                    if !here.contains(&p) {
                        here.push(p);
                    }
                }
            }
            out.extend(here);
        }
    }
    out.retain(|&p| distance(p, centre) <= reach);
    out
}

fn find_corner(
    area: &mut Area,
    kind: &str,
    name: &str,
    reference: P,
    corners: &BTreeSet<(i32, i32)>,
) -> Result<Option<Found>> {
    let rows = area.matching(kind, name)?;
    if rows.is_empty() {
        return Ok(None);
    }
    let centre = area.grid.forward(reference);
    let mut crossings: Vec<(P, usize)> = vec![];
    let mut features = vec![];
    for (n, (id, primary, english, geometry)) in rows.into_iter().enumerate() {
        let local = geometry.project(&area.grid);
        crossings.extend(
            grid_crossings(&local, centre, CORNER_SEARCH_M)
                .into_iter()
                .map(|p| (p, n)),
        );
        features.push((id, primary, english));
    }
    if crossings.is_empty() {
        return Ok(None);
    }
    let score = |k: usize| {
        let p = crossings[k].0;
        let others = (0..crossings.len())
            .filter(|&q| q != k && distance(crossings[q].0, p) <= CORNER_NEIGHBOURS_M)
            .count();
        (std::cmp::Reverse(others), distance(p, centre))
    };
    let mut best = 0;
    for k in 1..crossings.len() {
        if score(k).partial_cmp(&score(best)) == Some(std::cmp::Ordering::Less) {
            best = k;
        }
    }
    let (point, feature) = crossings[best];
    let corner_point = |c: &(i32, i32)| {
        [
            f64::from(c.0) * CORNER_TILE_M,
            f64::from(c.1) * CORNER_TILE_M,
        ]
    };
    let Some(&(k, m)) = corners.iter().min_by(|a, b| {
        distance(corner_point(a), point)
            .total_cmp(&distance(corner_point(b), point))
            .then(a.cmp(b))
    }) else {
        return Ok(None);
    };
    let at = corner_point(&(k, m));
    let [lon, lat] = area.grid.inverse(at);
    if !area.in_box(lon, lat) {
        return Ok(None);
    }
    let (id, primary, english) = features.swap_remove(feature);
    Ok(Some(Found {
        id,
        name: primary,
        name_en: english,
        lon,
        lat,
        target: "tile corner",
        corner_m: Some(at),
        metres: distance(point, centre),
    }))
}

fn camera(lon: f64, lat: f64, digits: usize, [distance, heading, tilt]: [i64; 3]) -> Json {
    Json::obj(vec![
        ("lon", Json::Float(py_round(lon, digits))),
        ("lat", Json::Float(py_round(lat, digits))),
        ("distance", Json::int(distance)),
        ("heading", Json::int(heading)),
        ("tilt", Json::int(tilt)),
    ])
}

fn record(
    kind: &str,
    searched: &str,
    found: &Found,
    cam: Json,
    candidates: &[(&str, &str)],
) -> Json {
    let mut landmark = vec![("type", Json::str(kind)), ("searched", Json::str(searched))];
    landmark.extend(found.fields());
    let mut fields = vec![("landmark", Json::obj(landmark)), ("cam", cam)];
    if (kind, searched) != candidates[0] {
        fields.push((
            "replaces",
            Json::str(format!(
                "{} {} (not found)",
                candidates[0].0,
                py_repr(candidates[0].1)
            )),
        ));
    }
    Json::obj(fields)
}

fn candidates_text(candidates: &[(&str, &str)]) -> String {
    let parts: Vec<String> = candidates
        .iter()
        .map(|(k, n)| format!("({}, {})", py_repr(k), py_repr(n)))
        .collect();
    format!("[{}]", parts.join(", "))
}

/// The views of every area as the file holds them, and the number of views not found.
pub fn build(root: &Path) -> Result<(Json, usize)> {
    let mut out = vec![];
    let mut missing = 0;
    for (key, views) in VIEWS {
        let mut area = Area::load(root, key)?;
        let [width, height] = area.size;
        let mut entries: Vec<(String, Json)> = vec![(
            "overview".into(),
            Json::obj(vec![
                ("landmark", Json::Null),
                (
                    "cam",
                    Json::obj(vec![
                        ("lon", Json::Float(area.anchor[0])),
                        ("lat", Json::Float(area.anchor[1])),
                        (
                            "distance",
                            Json::Int((1.25 * width.hypot(height)).round_ties_even() as i128),
                        ),
                        ("heading", Json::int(315)),
                        ("tilt", Json::int(45)),
                    ]),
                ),
            ]),
        )];
        let mut targets: HashMap<&str, (f64, f64)> = HashMap::new();
        for v in views {
            let mut hit = None;
            for &(kind, name) in v.candidates {
                if let Some(f) = find(&mut area, kind, name, v.reference)? {
                    hit = Some((kind, name, f));
                    break;
                }
            }
            let Some((kind, name, found)) = hit else {
                println!(
                    "{key} {}: no landmark found among {}",
                    v.name,
                    candidates_text(v.candidates)
                );
                missing += 1;
                continue;
            };
            let cam = camera(found.lon, found.lat, 6, v.camera);
            targets.insert(v.name, (py_round(found.lon, 6), py_round(found.lat, 6)));
            println!(
                "{key} {}: {kind} {} ({}) {}",
                v.name,
                found.name.as_deref().unwrap_or("None"),
                found.name_en.as_deref().unwrap_or("None"),
                found.id
            );
            entries.push((v.name.into(), record(kind, name, &found, cam, v.candidates)));
        }
        let corners = area.inner_corners()?;
        let corner_views = CORNER_VIEWS
            .iter()
            .find(|(k, _)| *k == key)
            .map_or(&[][..], |(_, v)| v);
        for v in corner_views {
            let mut hit = None;
            for &(kind, name) in v.candidates {
                if let Some(f) = find_corner(&mut area, kind, name, v.reference, &corners)? {
                    hit = Some((kind, name, f));
                    break;
                }
            }
            let Some((kind, name, found)) = hit else {
                println!(
                    "{key} {}: no landmark crossing a tile border among {}",
                    v.name,
                    candidates_text(v.candidates)
                );
                missing += 1;
                continue;
            };
            let cam = camera(found.lon, found.lat, 9, CORNER_CAMERA);
            println!(
                "{key} {}: {kind} {} at corner {:?}",
                v.name,
                found.name.as_deref().unwrap_or("None"),
                found.corner_m.unwrap_or_default()
            );
            entries.push((v.name.into(), record(kind, name, &found, cam, v.candidates)));
        }
        let terrain = TERRAIN_CORNER_VIEWS
            .iter()
            .find(|(k, _)| *k == key)
            .map_or(&[][..], |(_, v)| v);
        for &(name, start) in terrain {
            let &(lon, lat) = targets
                .get(start)
                .with_context(|| format!("{key} {name}: the view {start} was not found"))?;
            let here = area.grid.forward([lon, lat]);
            let corner_point = |c: &(i32, i32)| {
                [
                    f64::from(c.0) * CORNER_TILE_M,
                    f64::from(c.1) * CORNER_TILE_M,
                ]
            };
            let (k, m) = *corners
                .iter()
                .min_by(|a, b| {
                    distance(corner_point(a), here)
                        .total_cmp(&distance(corner_point(b), here))
                        .then(a.cmp(b))
                })
                .context("no inner corner")?;
            let at = corner_point(&(k, m));
            let [lon, lat] = area.grid.inverse(at);
            entries.push((
                name.into(),
                Json::obj(vec![
                    ("landmark", Json::Null),
                    ("starts_from", Json::str(start)),
                    (
                        "corner_m",
                        Json::List(vec![Json::Float(at[0]), Json::Float(at[1])]),
                    ),
                    ("cam", camera(lon, lat, 9, TERRAIN_CORNER_CAMERA)),
                ]),
            ));
            println!("{key} {name}: corner {at:?} nearest {start}");
        }
        out.push((
            area.key.to_owned(),
            Json::obj(vec![
                ("file", Json::str(format!("/data/baked/{key}.city.parquet"))),
                ("set", Json::str(format!("/data/baked/{key}/set.json"))),
                ("box", area.box_json.clone()),
                ("views", Json::Obj(entries)),
            ]),
        ));
    }
    Ok((Json::Obj(out), missing))
}

pub fn main(args: &[OsString]) -> Result<ExitCode> {
    let (out, rest) = option(args, "out")?;
    if !rest.is_empty() {
        eprintln!("usage: citybake-dev views [--out <path>]");
        return Ok(ExitCode::from(2));
    }
    let root = repo();
    let (json, missing) = build(&root)?;
    let target = out.map_or_else(|| root.join("viewer").join("views.json"), PathBuf::from);
    std::fs::write(&target, json.text())?;
    println!("wrote {}", target.display());
    Ok(if missing > 0 {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    })
}
