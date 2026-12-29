//! Offline city reader. The baker shares these layouts and validation paths.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
mod abi;
mod jobs;
use std::sync::Arc;
pub type Q = [i32; 2];
pub mod codec;
pub mod extras;
mod select;
pub use select::*;

fn num(v: &Value) -> Result<f64> {
    v.as_f64()
        .filter(|v| v.is_finite())
        .context("expected a number")
}
pub const LAYERS: [&str; 12] = [
    "",
    "buildings",
    "segments",
    "water_areas",
    "water_lines",
    "green_areas",
    "trees",
    "walls",
    "land_use",
    "road_points",
    "terrain_points",
    "infrastructure",
];
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Part {
    pub role: i8,
    pub pts: Vec<Q>,
}
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Road {
    pub class: u8,
    pub subclass: u8,
    pub oneway: bool,
    pub spans: Vec<i32>,
    pub nodes: Vec<(usize, u64)>,
}
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Row {
    pub id: Arc<str>,
    pub sources: Arc<[String]>,
    /// The first source entry names no dataset: the row has no first dataset, and `sources`
    /// lists the named ones.
    pub no_first_dataset: bool,
    pub layer: i8,
    pub kind: i16,
    pub block: i32,
    pub parts: Vec<Part>,
    pub height: u16,
    pub min: u16,
    pub source: u8,
    pub has_parts: bool,
    pub marking: u8,
    /// Of a building: whether a correction set its foot and top, `OVER_WAY` or `OVER_HALL`; else 0.
    pub over: u8,
    /// Of a building: the mouths of passages in its walls, as the file stores them.
    pub mouths: Vec<i32>,
    /// Of a tree a correction moved: how far the place it is mapped at lies from where it stands, in units.
    pub mapped: Option<Q>,
    pub road: Option<Box<Road>>,
    pub zs: Vec<i32>,
    pub line: Option<(u64, u32)>,
    pub cuts: [u8; 2],
}
/// A building that stands over a street or ends under a deck by a correction.
pub const OVER_WAY: u8 = 1;
/// The same of a station over a street.
pub const OVER_HALL: u8 = 2;
/// The header field of a file whose data were corrected.
pub const ENHANCEMENT: &str = "data_enhancement";
/// The versions of a city file: the one written, and the oldest that is read. From 1 on the header says whether the data are enhanced
/// (`ENHANCEMENT`); of a file of version 0 they never are.
pub const CITY_VERSION: i64 = 1;
pub const OLDEST_CITY_VERSION: i64 = 0;
/// That of a terrain file.
pub const TERRAIN_VERSION: i64 = 0;
/// The kinds of the spans that hold corrections of a line, the first of all of them. Their vertices are those the line has
/// once the long edges of its decks are divided.
/// What goes on beside an edge of a deck.
pub const SPAN_BESIDE: i32 = 8;
/// The corrected width in decimetres, where it is not the one the data state.
pub const SPAN_WIDTH: i32 = 9;
/// How far a stretch lies to the left of its place in the data, in centimetres; between two of them it goes over evenly.
pub const SPAN_SHIFT: i32 = 10;
/// How far a vertex then lies east and north of there, in the same.
pub const SPAN_EAST: i32 = 11;
pub const SPAN_NORTH: i32 = 12;

/// The name of a layer code; a code the reader does not know is named `layer<code>`.
pub fn layer_name(code: i64) -> String {
    usize::try_from(code)
        .ok()
        .and_then(|i| LAYERS.get(i))
        .filter(|name| !name.is_empty())
        .map_or_else(|| format!("layer{code}"), |name| (*name).to_owned())
}
impl Row {
    pub fn points(&self) -> impl Iterator<Item = Q> + '_ {
        self.parts.iter().flat_map(|p| p.pts.iter().copied())
    }
    /// The name of a layer the reader knows; empty for any other code (`layer_name` names
    /// those).
    pub fn name(&self) -> &'static str {
        usize::try_from(self.layer)
            .ok()
            .and_then(|i| LAYERS.get(i))
            .copied()
            .unwrap_or_default()
    }
    pub fn distance(&self) -> u32 {
        self.line.map_or(0, |l| l.1)
    }
    pub fn z(&self, i: usize) -> i32 {
        self.zs.get(i).copied().unwrap_or_default()
    }
}
pub mod snapshot;
