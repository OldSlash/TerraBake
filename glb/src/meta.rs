//! What the file says about the map: counts, place, credits and licences, all of it taken from
//! the headers of the city file and the terrain file.
use crate::{City, Layer};
use anyhow::{Context, Result, ensure};
use serde_json::{Map, Value, json};

/// The key under which the file's `asset.extras` hold the map's facts; a file with it was
/// written by this export.
pub const KEY: &str = "terrabake";
/// The base surface of the ground, the one layer that is not in the city file.
pub const GROUND: &str = "ground";

const PROGRAM: &str = concat!("terrabake-glb ", env!("CARGO_PKG_VERSION"));
const ODBL: &str = "https://opendatacommons.org/licenses/odbl/1-0/";
const DBCL: &str = "https://opendatacommons.org/licenses/dbcl/1-0/";

/// The transcendental functions of the bake, which give the same bits on every system.
#[path = "../../native/math.rs"]
#[allow(dead_code)]
mod math;

/// The `asset` entry of the file: the credit lines, and the facts a reader of the map needs.
pub fn asset(city: &City) -> Result<Value> {
    let h = &city.header;
    let mut map = json!({
        "area": h["area"]["key"],
        "area_name": h["area"]["name"],
        "system": h["system"],
        "origin_m": city.origin_m(),
        "origin_lonlat": degrees(&h["system"], city.origin_m())?,
        "extent_m": h["extent_m"],
        "unit_m": h["unit_m"],
        "square_m": crate::mesh::SQUARE_M,
        "terrain": city.terrain.is_some(),
        "city_file": picked(h, &["attribution", "license", "release", "tool", "tile", "tile_grid"]),
    });
    map["city_file"]["license_url"] = json!(ODBL);
    let mut copyright = vec![credit(h)?];
    if let Some(t) = &city.terrain_header {
        let mut terrain = picked(t, &["attribution", "cell_m", "provider", "tool"]);
        terrain["sources"] = t["sources"]
            .as_array()
            .context("terrain sources")?
            .iter()
            .map(|s| {
                picked(
                    s,
                    &[
                        "credit", "datum", "key", "kind", "licence", "name", "producer",
                    ],
                )
            })
            .collect();
        map["terrain_file"] = terrain;
        copyright.push(credit(t)?);
    }
    Ok(json!({
        "version": "2.0",
        "generator": PROGRAM,
        "copyright": copyright.join("\n"),
        "extras": {KEY: map},
    }))
}

/// Which views of the file hold the files it was made from (`write::Form::within`).
pub fn source(terrain: bool) -> Value {
    match terrain {
        true => json!({"city": 0, "terrain": 1}),
        false => json!({"city": 0}),
    }
}

fn picked(from: &Value, keys: &[&str]) -> Value {
    let held = keys.iter().filter(|k| !from[**k].is_null());
    Value::Object(held.map(|k| ((*k).into(), from[*k].clone())).collect())
}

fn credit(header: &Value) -> Result<&str> {
    header["attribution"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .context("a header without a credit line (attribution)")
}

/// What the node of a layer says: how many of the city file's features it holds, and how many
/// it does not, by reason. Nothing for the ground, which is no layer of the city file.
pub fn counts(layer: &Layer) -> Value {
    if layer.name == GROUND {
        return json!({});
    }
    json!({"features": layer.drawn, "left_out": layer.left_out})
}

/// The counts of every layer for the export's report. The layers the plain look does not draw
/// are named too.
pub fn report(city: &City, layers: &[Layer]) -> Value {
    let mut all = Map::new();
    for name in terrabake_reader::LAYERS.iter().filter(|n| !n.is_empty()) {
        let held = city.layer(name).count();
        let mut entry = match layers.iter().find(|l| l.name == *name) {
            Some(layer) => counts(layer),
            None if held == 0 => continue,
            None => json!({"features": 0, "left_out": {"not drawn by the plain look": held}}),
        };
        entry["in_city_file"] = json!(held);
        all.insert((*name).into(), entry);
    }
    for layer in layers {
        // The template trees, which are in no file.
        if layer.name != GROUND && !all.contains_key(layer.name) && layer.drawn > 0 {
            all.insert(layer.name.into(), counts(layer));
        }
    }
    json!({"layers": all})
}

/// The notices to lie beside the file, by the end of their names.
pub fn notices(city: &City) -> Result<Vec<(String, String)>> {
    let h = &city.header;
    let text = |v: &Value| match v {
        Value::Null => "not stated".to_owned(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let area = match h["area"]["name"].as_str() {
        Some(name) => format!("area {} ({name})", text(&h["area"]["key"])),
        None => "an area without a name".into(),
    };
    let license = text(&h["license"]);
    ensure!(
        license == "ODbL-1.0",
        "the city file is under the licence {license}, for which there is no notice"
    );
    let extent = text(&h["extent_m"]);
    let place = format!(
        "Extent (west, south, east, north, metres in the map's coordinate system): {extent}
Coordinate system: {}",
        text(&h["system"])
    );
    let mut out = vec![(
        "NOTICE.txt".to_owned(),
        format!(
            "NOTICE for a GLB made from the city file of {area}

This file holds, as triangles, a database made from Overture Maps data, release {}. It is
made available under the Open Database License (ODbL) 1.0:
{ODBL}
Any rights in individual contents of the database are licensed under the Database
Contents License: {DBCL}

Credit line (also in the file, asset.copyright), as the city file gives it:
{}

Whoever hands the file on hands it on with this notice; whoever shows it to others gives the
credit line, and that the data is under ODbL, where those people look for credits.

{place}
Made by {PROGRAM} from a city file of {} {}
",
            text(&h["release"]),
            credit(h)?,
            text(&h["tool"]["name"]),
            text(&h["tool"]["version"]),
        ),
    )];
    if let Some(t) = &city.terrain_header {
        let mut sources = String::new();
        for s in t["sources"].as_array().context("terrain sources")? {
            sources += &format!(
                "- {}: {} ({})\n  licence: {}\n  kind: {}; datum: {}\n  credit: {}\n",
                text(&s["key"]),
                text(&s["name"]),
                text(&s["producer"]),
                text(&s["licence"]),
                text(&s["kind"]),
                text(&s["datum"]),
                text(&s["credit"]),
            );
        }
        out.push((
            "terrain.NOTICE.txt".to_owned(),
            format!(
                "NOTICE for the ground heights in a GLB made from the terrain file of {area}

The heights of the ground, and of what stands on it, are taken from the elevation sources
below; they hold no Overture or OpenStreetMap data. Each source keeps its own licence. Hand
the file on with this notice next to it.

Credit line (also in the file, asset.copyright), as the terrain file gives it:
{}

Sources:
{sources}
{place}
Made by {PROGRAM} from a terrain file of {} {}
",
                credit(t)?,
                text(&t["tool"]["name"]),
                text(&t["tool"]["version"]),
            ),
        ));
    }
    Ok(out)
}

// WGS84 Krueger coefficients through n^4, as the bake's projection has them.
const RADIUS: f64 = 6_367_449.145_823_415;
const E: f64 = 0.081_819_190_842_621_49;
const FORTH: [f64; 4] = [
    0.000_837_731_820_630_352_9,
    7.608_527_714_248_998e-7,
    1.197_638_001_560_523_2e-9,
    2.443_376_194_522_063_7e-12,
];
const BACK: [f64; 4] = [
    0.000_837_732_164_060_057_4,
    5.905_869_567_933_988e-8,
    1.673_488_880_354_848_3e-10,
    2.167_737_763_022_036_5e-13,
];

/// The longitude and latitude in degrees of a point (x, y in metres) of the map's system.
fn degrees(system: &Value, [x, y]: [f64; 2]) -> Result<[f64; 2]> {
    let number = |key: &str| {
        system[key]
            .as_f64()
            .with_context(|| format!("header field system.{key} is not a number"))
    };
    let (longitude, latitude) = (
        number("longitude_of_origin")?,
        number("latitude_of_origin")?,
    );
    if (x, y) == (0., 0.) {
        return Ok([longitude, latitude]);
    }
    let scale = RADIUS * number("scale_factor")?;
    let up = y / scale + meridian(latitude);
    let across = x / scale;
    let [a, b] = series(up, across, BACK);
    let (up, across) = (up - a, across - b);
    let beta = math::asin(math::sincos(up).0 / math::sinhcosh(across).1);
    let (s, c) = math::sincos(beta);
    let q = math::asinh(s / c);
    let mut r = q;
    for _ in 0..8 {
        r = q + E * math::atanh(E * math::tanh(r));
    }
    Ok([
        longitude + math::asin(math::tanh(across) / c).to_degrees(),
        math::atan(math::sinhcosh(r).0).to_degrees(),
    ])
}

/// How far a latitude lies from the equator along the central meridian, over the radius.
fn meridian(latitude: f64) -> f64 {
    let (s, c) = math::sincos(latitude.to_radians());
    let beta = math::atan(math::sinhcosh(math::asinh(s / c) - E * math::atanh(E * s)).0);
    let up = math::asin(math::sincos(beta).0);
    up + series(up, 0., FORTH)[0]
}

fn series(up: f64, across: f64, factors: [f64; 4]) -> [f64; 2] {
    let mut out = [0.; 2];
    for (k, factor) in (1..).zip(factors).collect::<Vec<_>>().into_iter().rev() {
        let (s, c) = math::sincos(2. * f64::from(k) * up);
        let (sh, ch) = math::sinhcosh(2. * f64::from(k) * across);
        out[0] += factor * s * ch;
        out[1] += factor * c * sh;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The baker's own numbers for a map of 10 km around 139.753, 35.685: the box of its four
    /// corners, whose west is the north-west corner's and whose south the south-west corner's.
    #[test]
    fn degrees_of_a_point() {
        let system = json!({
            "longitude_of_origin": 139.753, "latitude_of_origin": 35.685, "scale_factor": 1,
        });
        assert_eq!(degrees(&system, [0., 0.]).unwrap(), [139.753, 35.685]);
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-11, "{a} {b}");
        near(
            degrees(&system, [-5000., 5000.]).unwrap()[0],
            139.697_733_043_573_4,
        );
        near(
            degrees(&system, [-5000., -5000.]).unwrap()[1],
            35.639_923_124_539_77,
        );
    }
}
