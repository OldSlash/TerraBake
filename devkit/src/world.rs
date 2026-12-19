//! A synthetic outline of land, minor islands and countries, written where `world plan` looks
//! for Natural Earth's files so that nothing is downloaded, and test copies of the shipped
//! `world.toml`. No real map data.
use crate::files::replaced_settings;
use anyhow::Result;
use serde_json::{Value, json};
use std::{fs, path::Path, path::PathBuf};

/// Land with a coast on its east and north sides, held by two countries: KEP in the west, XEX
/// (excluded by the test settings) in the east.
pub const LAND: [f64; 4] = [135.0, 34.5, 135.75, 35.0];
pub const KEP: [f64; 4] = [135.0, 34.5, 135.5, 35.0];
pub const XEX_WEST: [f64; 4] = [135.5, 34.5, 135.75, 35.0];
/// Land of XEX alone, far from any other land.
pub const XEX_ALONE: [f64; 4] = [137.0, 34.5, 137.5, 35.0];
/// A minor island in open sea, of no country.
pub const ISLAND: [f64; 4] = [136.6, 34.6, 136.62, 34.62];

/// The shipped `world.toml` with the given keys of its tables replaced, as a file.
pub fn world_file(root: &Path, path: &Path, changes: &[(&str, &str, Value)]) -> Result<PathBuf> {
    replaced_settings(&root.join("world.toml"), path, changes)
}

/// A FeatureCollection of boxes with their properties, as Python's `json.dumps` writes it.
fn collection(features: &[([f64; 4], Value)]) -> Result<String> {
    let list: Vec<Value> = features
        .iter()
        .map(|([w, s, e, n], props)| {
            // a box counter-clockwise from its south-east corner
            json!({
                "type": "Feature",
                "properties": props,
                "geometry": {"type": "Polygon", "coordinates": [[[e, s], [e, n], [w, n], [w, s], [e, s]]]},
            })
        })
        .collect();
    let v = json!({"type": "FeatureCollection", "features": list});
    // Python keeps the keys in the order given; these are written in that order by hand
    let mut text = String::from("{\"type\": \"FeatureCollection\", \"features\": [");
    for (n, f) in v["features"].as_array().unwrap().iter().enumerate() {
        if n > 0 {
            text.push_str(", ");
        }
        text.push_str("{\"type\": \"Feature\", \"properties\": ");
        text.push_str(&citybake_native::dev::canonical_header(&f["properties"])?);
        text.push_str(", \"geometry\": {\"type\": \"Polygon\", \"coordinates\": ");
        text.push_str(&citybake_native::dev::canonical_header(
            &f["geometry"]["coordinates"],
        )?);
        text.push_str("}}");
    }
    text.push_str("]}");
    Ok(text)
}

/// The synthetic outline in `<world_dir>/natural-earth-5.1.2/` with a manifest, so that the
/// plan reads it and downloads nothing. `country_field` names the countries' code field.
pub fn write_outline(world_dir: &Path, country_field: &str) -> Result<PathBuf> {
    let folder = world_dir.join("natural-earth-5.1.2");
    fs::create_dir_all(&folder)?;
    fs::write(
        folder.join("ne_10m_land.geojson"),
        collection(&[(LAND, json!({})), (XEX_ALONE, json!({}))])?,
    )?;
    fs::write(
        folder.join("ne_10m_minor_islands.geojson"),
        collection(&[(ISLAND, json!({}))])?,
    )?;
    fs::write(
        folder.join("ne_10m_admin_0_countries.geojson"),
        collection(&[
            (KEP, json!({country_field: "KEP"})),
            (XEX_WEST, json!({country_field: "XEX"})),
            (XEX_ALONE, json!({country_field: "XEX"})),
        ])?,
    )?;
    fs::write(
        folder.join("manifest.json"),
        "{\"source\": \"synthetic\", \"files\": {}}",
    )?;
    Ok(folder)
}
