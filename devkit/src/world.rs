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
    let list: Vec<(&str, Value, Value)> = features
        .iter()
        .map(|([w, s, e, n], props)| {
            // a box counter-clockwise from its south-east corner
            (
                "Polygon",
                json!([[[e, s], [e, n], [w, n], [w, s], [e, s]]]),
                props.clone(),
            )
        })
        .collect();
    geometries(&list)
}

/// A FeatureCollection of geometries (type, coordinates) with their properties, keys in the
/// order `json.dumps` keeps them.
fn geometries(features: &[(&str, Value, Value)]) -> Result<String> {
    let mut text = String::from("{\"type\": \"FeatureCollection\", \"features\": [");
    for (n, (kind, coordinates, props)) in features.iter().enumerate() {
        if n > 0 {
            text.push_str(", ");
        }
        text.push_str("{\"type\": \"Feature\", \"properties\": ");
        text.push_str(&terrabake_native::dev::canonical_header(props)?);
        text.push_str(&format!(
            ", \"geometry\": {{\"type\": \"{kind}\", \"coordinates\": "
        ));
        text.push_str(&terrabake_native::dev::canonical_header(coordinates)?);
        text.push_str("}}");
    }
    text.push_str("]}");
    Ok(text)
}

/// The east and west borders of XBE, a country on the coast of the pole outline.
pub const XBE: [f64; 2] = [0.112345, 0.612345];

/// The coast of the pole outline from 180° to −180°: a point on every meridian of whole degrees
/// and on XBE's borders, at latitudes from 89.61° to 89.589826° S given to the millionth of a
/// degree, as Natural Earth's are.
fn pole_coast() -> Vec<[f64; 2]> {
    let mut lons: Vec<f64> = (-180..=180).map(f64::from).chain(XBE).collect();
    lons.sort_by(|a, b| b.total_cmp(a));
    lons.iter()
        .enumerate()
        .map(|(k, &lon)| [lon, -89.61 + ((k * 37) % 23) as f64 * 0.000917])
        .map(|[lon, lat]| [lon, (lat * 1e6).round() / 1e6])
        .collect()
}

/// The pole outline as Natural Earth's three files (name, text): land round the south pole from
/// −180° to 180° up to a coast near 89.6° S, held by XAN but for the stretch of XBE between
/// `XBE`'s meridians; both countries share the land's coast and XAN its edge at −90°. No
/// minor island.
pub fn pole_outline(country_field: &str) -> Result<Vec<(&'static str, String)>> {
    let coast = pole_coast();
    let closed = |mut ring: Vec<[f64; 2]>| {
        ring.push(ring[0]);
        ring
    };
    let part = |west: f64, east: f64| {
        let mut ring = vec![[west, -90.0], [east, -90.0]];
        ring.extend(coast.iter().filter(|p| west <= p[0] && p[0] <= east));
        closed(ring)
    };
    let land = part(-180.0, 180.0);
    let xan = json!([[part(-180.0, XBE[0])], [part(XBE[1], 180.0)]]);
    let xbe = json!([part(XBE[0], XBE[1])]);
    Ok(vec![
        (
            "ne_10m_land.geojson",
            geometries(&[("Polygon", json!([land]), json!({}))])?,
        ),
        ("ne_10m_minor_islands.geojson", geometries(&[])?),
        (
            "ne_10m_admin_0_countries.geojson",
            geometries(&[
                ("MultiPolygon", xan, json!({country_field: "XAN"})),
                ("Polygon", xbe, json!({country_field: "XBE"})),
            ])?,
        ),
    ])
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
