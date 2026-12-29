//! A map made up by a test as the bake hands it on, its data corrected.
use serde_json::Value;
use terrabake_glb::{Cancel, City, city::Terrain, corrections};
use terrabake_reader::Row;

pub fn city(mut header: Value, rows: Vec<Row>, terrain: Option<Terrain>) -> City {
    let corrected = corrections::correct(&mut header, rows, 1, &Cancel::new());
    let (rows, _) = corrected.expect("the corrections");
    City::of_rows(header, rows, terrain).expect("a map")
}
