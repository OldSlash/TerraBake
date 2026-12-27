//! Elevation fetches are immutable. Decode raster pixels lazily and sample
//! the same global grid index on both sides of each tile boundary.
use super::*;
use arrow_array::{
    Int32Array, RecordBatch,
    builder::{Int8Builder, Int32Builder, ListBuilder},
    types::{Int8Type, Int32Type},
};
use arrow_schema::{DataType as D, Field};
use pipeline::*;
use std::{
    collections::VecDeque,
    io::Cursor,
    sync::{Arc, Mutex},
};

mod bake;
mod decode;
mod join;
mod notice;
mod raster;
mod sample;
mod sources;
#[cfg(test)]
pub use bake::grid_header;
use bake::terrain_file;
pub use bake::{Stop, bake, nearest_equator};
use decode::decode;
pub use join::join;
pub(crate) use join::{Held, Sampler, anchor_changes, answer_city_tiles, rewritten};
use join::{anchors, merge_samples};
use notice::TerrainNotice;
pub(crate) use notice::sources_after_headers;
use raster::{Raster, band_rows, grid_fields, read_tile};
use sample::{Counts, Level, MAX_LATITUDE, NONE, Near, NotCovered, Sampling, Store, UNKNOWN};
use sources::{
    Cell, Fetch, credits, entry_without_points, ordered, source, source_table, table_entry,
};

const SOURCES: &str = include_str!("../resources/terrain_sources.toml");
type Sample = (i32, i8);
