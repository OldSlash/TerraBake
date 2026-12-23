//! `terrabake-dev mask <Natural Earth folder> [--out <path>]`: the offline land mask of the
//! world panel, `viewer/world-land.bin`, from the world's Natural Earth 5.1.2 outlines.
//!
//! One bit per cell of `[cells] size_deg` (0.25°) of `world.toml`, 1 440 columns by 720 rows
//! from (−180, −90), row after row, least significant bit first. A cell is set when its box,
//! widened by `coast_margin_deg`, meets the land (land and minor islands) and does not meet
//! an excluded country, or meets one and also another country. A box meets an outline when
//! they share a point, its edges included; the three files are checked by SHA-256 first, and
//! nothing is written when one differs.
use super::{P, option, orientation, py_repr};
use crate::repo;
use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    ffi::OsString,
    path::{Path, PathBuf},
    process::ExitCode,
};

/// The three files of Natural Earth 5.1.2 and their SHA-256.
pub const SHA256: [(&str, &str); 3] = [
    (
        "ne_10m_land.geojson",
        "1ac90796408bc6ad6911d69448485d3c4dbf2190370080368a09976e1c9f7416",
    ),
    (
        "ne_10m_minor_islands.geojson",
        "8c933ca7a4760256bdc46408355706e39764b0fa01c160c28888b90b4faec29f",
    ),
    (
        "ne_10m_admin_0_countries.geojson",
        "239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255",
    ),
];

/// A polygon: its shell, then its holes, each ring closed.
pub type Polygon = Vec<Vec<P>>;
/// A cell: column and row of `size` degrees from (0, 0).
pub type Cell = (i32, i32);

/// What the mask takes of `world.toml`.
struct Settings {
    cell: f64,
    margin: f64,
    land: String,
    islands: String,
    countries: String,
    field: String,
    exclude: Vec<String>,
}

fn settings(path: &Path) -> Result<Settings> {
    let v: toml::Value = toml::from_str(&std::fs::read_to_string(path)?)?;
    let text = |section: &str, key: &str| -> Result<String> {
        Ok(v[section][key]
            .as_str()
            .with_context(|| format!("{section}.{key}"))?
            .to_owned())
    };
    let float = |section: &str, key: &str| -> Result<f64> {
        let x = &v[section][key];
        x.as_float()
            .or_else(|| x.as_integer().map(|n| n as f64))
            .with_context(|| format!("{section}.{key}"))
    };
    Ok(Settings {
        cell: float("cells", "size_deg")?,
        margin: float("cells", "coast_margin_deg")?,
        land: text("land", "land")?,
        islands: text("land", "minor_islands")?,
        countries: text("land", "countries")?,
        field: text("land", "country_field")?,
        exclude: v["land"]["exclude"]
            .as_array()
            .context("land.exclude")?
            .iter()
            .map(|c| c.as_str().map(str::to_owned).context("land.exclude"))
            .collect::<Result<_>>()?,
    })
}

fn sha256(path: &Path) -> Result<String> {
    let mut digest = Sha256::new();
    std::io::copy(
        &mut std::fs::File::open(path).with_context(|| path.display().to_string())?,
        &mut digest,
    )?;
    Ok(format!("{:x}", digest.finalize()))
}

fn ring(v: &Value) -> Result<Vec<P>> {
    let mut out: Vec<P> = v
        .as_array()
        .context("a ring")?
        .iter()
        .map(|p| -> Result<P> {
            Ok([
                p[0].as_f64().context("a coordinate")?,
                p[1].as_f64().context("a coordinate")?,
            ])
        })
        .collect::<Result<_>>()?;
    if out.first() != out.last() {
        out.push(out[0]);
    }
    Ok(out)
}

/// The polygons of a GeoJSON geometry, a multipolygon split into its parts.
pub fn polygons(geometry: &Value) -> Result<Vec<Polygon>> {
    let polygon = |v: &Value| -> Result<Polygon> {
        v.as_array()
            .context("a polygon")?
            .iter()
            .map(ring)
            .filter(|r| r.as_ref().map_or(true, |r| !r.is_empty()))
            .collect()
    };
    let coordinates = &geometry["coordinates"];
    let found = match geometry["type"].as_str() {
        Some("Polygon") => vec![polygon(coordinates)?],
        Some("MultiPolygon") => coordinates
            .as_array()
            .context("a multipolygon")?
            .iter()
            .map(polygon)
            .collect::<Result<_>>()?,
        Some("GeometryCollection") => {
            let mut out = vec![];
            for g in geometry["geometries"].as_array().context("geometries")? {
                out.extend(polygons(g)?);
            }
            out
        }
        _ => vec![],
    };
    Ok(found.into_iter().filter(|p| !p.is_empty()).collect())
}

/// The features of a GeoJSON file that have a geometry, with their properties.
fn features(path: &Path) -> Result<Vec<Value>> {
    let data: Value = serde_json::from_slice(
        &std::fs::read(path)
            .with_context(|| format!("cannot read the outline file {}", path.display()))?,
    )?;
    let Some(Value::Array(found)) = data.get("features").cloned() else {
        bail!("{} is not a GeoJSON FeatureCollection", path.display());
    };
    Ok(found
        .into_iter()
        .filter(|f| !f["geometry"].is_null())
        .collect())
}

/// The box of a cell widened by `margin`, as west, south, east, north.
fn cell_box((i, j): Cell, size: f64, margin: f64) -> [f64; 4] {
    let (x, y) = (f64::from(i), f64::from(j));
    [
        x * size - margin,
        y * size - margin,
        (x + 1.) * size + margin,
        (y + 1.) * size + margin,
    ]
}

/// Whether two closed segments share a point, by GEOS's `LineIntersector` test.
fn segments_meet(p1: P, p2: P, q1: P, q2: P) -> bool {
    let (px, pxh) = (p1[0].min(p2[0]), p1[0].max(p2[0]));
    let (py, pyh) = (p1[1].min(p2[1]), p1[1].max(p2[1]));
    let (qx, qxh) = (q1[0].min(q2[0]), q1[0].max(q2[0]));
    let (qy, qyh) = (q1[1].min(q2[1]), q1[1].max(q2[1]));
    if qx > pxh || qxh < px || qy > pyh || qyh < py {
        return false;
    }
    let (a, b) = (orientation(p1, p2, q1), orientation(p1, p2, q2));
    if (a > 0 && b > 0) || (a < 0 && b < 0) {
        return false;
    }
    let (c, d) = (orientation(q1, q2, p1), orientation(q1, q2, p2));
    !((c > 0 && d > 0) || (c < 0 && d < 0))
}

/// Whether a segment shares a point with a closed box, by GEOS's `RectangleLineIntersector`.
fn segment_meets_box(a: P, b: P, [w, s, e, n]: [f64; 4]) -> bool {
    if a[0].max(b[0]) < w || a[0].min(b[0]) > e || a[1].max(b[1]) < s || a[1].min(b[1]) > n {
        return false;
    }
    let inside = |p: P| p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= n;
    if inside(a) || inside(b) {
        return true;
    }
    let (p0, p1) = if (a[0], a[1]) > (b[0], b[1]) {
        (b, a)
    } else {
        (a, b)
    };
    if p1[1] > p0[1] {
        segments_meet(p0, p1, [w, n], [e, s])
    } else {
        segments_meet(p0, p1, [w, s], [e, n])
    }
}

/// The cells of `cells` whose box, widened by `margin` degrees, meets one of the polygons, in
/// the order given. A box that no edge of a polygon meets lies wholly inside or outside it,
/// so its centre tells which.
pub fn meeting_cells(cells: &[Cell], polys: &[&Polygon], size: f64, margin: f64) -> Vec<Cell> {
    if cells.is_empty() || polys.is_empty() {
        return vec![];
    }
    let (i0, i1) = cells
        .iter()
        .fold((i32::MAX, i32::MIN), |(a, b), c| (a.min(c.0), b.max(c.0)));
    let (j0, j1) = cells
        .iter()
        .fold((i32::MAX, i32::MIN), |(a, b), c| (a.min(c.1), b.max(c.1)));
    let width = (i1 - i0 + 1) as usize;
    let height = (j1 - j0 + 1) as usize;
    let at = |i: i32, j: i32| (j - j0) as usize * width + (i - i0) as usize;
    // 0 no candidate, 1 a candidate, 2 met
    let mut state = vec![0u8; width * height];
    for &(i, j) in cells {
        state[at(i, j)] = 1;
    }
    let clamp_i = |v: f64| (v.floor() as i64).clamp(i64::from(i0), i64::from(i1)) as i32;
    let clamp_j = |v: f64| (v.floor() as i64).clamp(i64::from(j0), i64::from(j1)) as i32;
    // the boxes an edge meets
    let mut rows: Vec<Vec<(usize, f64)>> = vec![vec![]; height];
    for (k, poly) in polys.iter().enumerate() {
        for r in poly.iter() {
            for w in r.windows(2) {
                let (a, b) = (w[0], w[1]);
                let (xa, xb) = (a[0].min(b[0]), a[0].max(b[0]));
                let (ya, yb) = (a[1].min(b[1]), a[1].max(b[1]));
                let (ia, ib) = (
                    clamp_i((xa - margin) / size - 1.),
                    clamp_i((xb + margin) / size + 1.),
                );
                let (ja, jb) = (
                    clamp_j((ya - margin) / size - 1.),
                    clamp_j((yb + margin) / size + 1.),
                );
                for j in ja..=jb {
                    for i in ia..=ib {
                        let c = at(i, j);
                        if state[c] == 1 && segment_meets_box(a, b, cell_box((i, j), size, margin))
                        {
                            state[c] = 2;
                        }
                    }
                }
                // where the edge crosses the line through the centres of a row of cells
                if a[1] != b[1] {
                    let (ra, rb) = (clamp_j(ya / size - 0.5 - 1.), clamp_j(yb / size - 0.5 + 1.));
                    for j in ra..=rb {
                        let yc = (f64::from(j) + 0.5) * size;
                        if (a[1] > yc) != (b[1] > yc) {
                            let x = a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
                            rows[(j - j0) as usize].push((k, x));
                        }
                    }
                }
            }
        }
    }
    // the centres inside a polygon, row by row, by the parity of crossings to their west
    for (n, mut crossings) in rows.into_iter().enumerate() {
        let j = j0 + n as i32;
        crossings.sort_by(|p, q| p.0.cmp(&q.0).then(p.1.total_cmp(&q.1)));
        for pair in crossings.chunk_by(|p, q| p.0 == q.0) {
            for span in pair.chunks(2) {
                let [(_, x0), (_, x1)] = span else { continue };
                let first = ((x0 / size - 0.5).ceil() as i64).max(i64::from(i0));
                let last = ((x1 / size - 0.5).floor() as i64).min(i64::from(i1));
                for i in first..=last {
                    let i = i as i32;
                    let centre = (f64::from(i) + 0.5) * size;
                    let c = at(i, j);
                    if state[c] == 1 && centre > *x0 && centre < *x1 {
                        state[c] = 2;
                    }
                }
            }
        }
    }
    cells
        .iter()
        .copied()
        .filter(|&(i, j)| state[at(i, j)] == 2)
        .collect()
}

/// The land, and the countries by the code of their country field.
pub struct Outline {
    pub land: Vec<Polygon>,
    pub countries: BTreeMap<String, Vec<Polygon>>,
}

fn read_outline(folder: &Path, s: &Settings) -> Result<Outline> {
    let mut land = vec![];
    for name in [&s.land, &s.islands] {
        for f in features(&folder.join(name))? {
            land.extend(polygons(&f["geometry"])?);
        }
    }
    let mut countries = BTreeMap::<String, Vec<Polygon>>::new();
    for f in features(&folder.join(&s.countries))? {
        if let Some(code) = f["properties"][&s.field].as_str() {
            countries
                .entry(code.to_owned())
                .or_default()
                .extend(polygons(&f["geometry"])?);
        }
    }
    Ok(Outline { land, countries })
}

/// The bytes of the mask from a folder of the three Natural Earth files, and the number of
/// cells set.
pub fn generate(folder: &Path, world: &Path) -> Result<(Vec<u8>, usize)> {
    let s = settings(world)?;
    ensure!(s.cell == 0.25, "the mask takes cells of 0.25 degrees");
    for (file, digest) in SHA256 {
        if sha256(&folder.join(file))? != digest {
            bail!("Expected Natural Earth 5.1.2 for {file}");
        }
    }
    let outline = read_outline(folder, &s)?;
    let (size, margin) = (s.cell, s.margin);
    let mut cells = Vec::with_capacity(1440 * 720);
    for j in -360..360 {
        for i in -720..720 {
            cells.push((i, j));
        }
    }
    let land_polys: Vec<&Polygon> = outline.land.iter().collect();
    let land = meeting_cells(&cells, &land_polys, size, margin);
    let mut excluded: Vec<&Polygon> = vec![];
    for code in &s.exclude {
        let found = outline.countries.get(code).with_context(|| {
            format!(
                "country {code}: the outline of countries ({}) has no country with that code",
                folder.display()
            )
        })?;
        excluded.extend(found);
    }
    let near = meeting_cells(&land, &excluded, size, margin);
    let others: Vec<&Polygon> = outline
        .countries
        .iter()
        .filter(|(k, _)| !s.exclude.contains(k))
        .flat_map(|(_, v)| v)
        .collect();
    let shared = meeting_cells(&near, &others, size, margin);
    let mut bits = vec![false; 1440 * 720];
    let index = |(i, j): Cell| (j + 360) as usize * 1440 + (i + 720) as usize;
    for &c in &land {
        bits[index(c)] = true;
    }
    for &c in &near {
        bits[index(c)] = false;
    }
    for &c in &shared {
        bits[index(c)] = true;
    }
    let mut bytes = vec![0u8; bits.len() / 8];
    for (n, &b) in bits.iter().enumerate() {
        if b {
            bytes[n / 8] |= 1 << (n % 8);
        }
    }
    let count = bits.iter().filter(|b| **b).count();
    let names: Vec<String> = s.exclude.iter().map(|c| py_repr(c)).collect();
    println!("selected cells {count} excluded [{}]", names.join(", "));
    Ok((bytes, count))
}

pub fn main(args: &[OsString]) -> Result<ExitCode> {
    let (out, rest) = option(args, "out")?;
    let [folder] = &rest[..] else {
        eprintln!("usage: terrabake-dev mask <Natural Earth folder> [--out <path>]");
        return Ok(ExitCode::from(2));
    };
    let root = repo();
    let (bytes, _) = generate(&PathBuf::from(folder), &root.join("world.toml"))?;
    let out = out.map_or_else(|| root.join("viewer").join("world-land.bin"), PathBuf::from);
    std::fs::write(&out, bytes)?;
    println!("wrote {}", out.display());
    Ok(ExitCode::SUCCESS)
}
