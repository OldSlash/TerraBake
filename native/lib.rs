//! Native city and terrain baking for the CLI and Unity.
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
mod areas;
mod arrow_writer;
mod canonical;
mod codec;
mod extras;
mod grid;
mod math;
mod model;
mod notice;
use grid::*;
use model::*;
pub use model::{Part, Road, Row};

/// Decode an in-memory city file with the checks of a whole read. Coordinates are absolute
/// in header units. Rows of a layer code the reader does not know are skipped.
/// IDs and source names live in separate sidecars and are left empty here.
pub fn read_city(bytes: Vec<u8>) -> Result<(Value, Vec<Row>)> {
    let (h, reader) = codec::inspect(bytes.into())?;
    ensure!(h["format"] == "citymap", "expected city file");
    let mut rows = vec![];
    codec::rows(&h, reader, |_, _, r| {
        if (1..=11).contains(&r.layer) {
            rows.push(r);
        }
        Ok(())
    })?;
    Ok((h, rows))
}
fn num(v: &Value) -> Result<f64> {
    v.as_f64()
        .filter(|a| a.is_finite())
        .context("expected a number")
}
fn check(cancel: &AtomicBool) -> Result<()> {
    ensure!(!cancel.load(Ordering::Relaxed), "cancelled");
    Ok(())
}
mod geometry;
mod lines;
mod network;
mod planar;
mod raw;
mod report;

mod acquire;
mod analysis;
mod db;
mod elevation;
mod estimate;
mod ffi;
mod figures;
mod join;
mod panel;
mod pipeline;
mod publish;
mod terrain;
mod web;
mod world;
use clap::Parser;

pub use panel::DesktopPanel;

/// What the repository's developer kit (`devkit/`) uses of the baker's insides to write test
/// fixtures and check baked files: the file encoder, the canonical JSON and the projection.
/// Not a stable interface.
#[doc(hidden)]
pub mod dev {
    pub use crate::canonical::{float, header as canonical_header, set as canonical_set};
    pub use crate::codec::{
        Encoder, city as city_file, file_header, rewrite_header, terrain_schema,
    };
    pub use crate::elevation::{choose, pixel, recommendation};
    pub use crate::ffi::{cb_cancel, cb_copy, cb_poll, cb_release, cb_size, cb_start};
    pub use crate::geometry::dense;
    pub use crate::grid::{Grid, grids};
    pub use crate::lines::{SeamRows, Seams, cut_ends, seams};
    pub use crate::math::{asin, asinh, atan, atanh, sincos, sinhcosh, tanh};
    pub use crate::panel::STEPS;
    pub use crate::terrain::nearest_equator;
    /// Whether a polygon given by its rings (its shell, then its holes) is valid.
    pub fn valid_polygon(rings: &[Vec<[f64; 2]>]) -> bool {
        crate::planar::valid(&[crate::planar::polygon(rings.to_vec())])
    }
}

#[derive(Parser, Debug, Clone)]
#[command(
    name = "citybake",
    version,
    about = "Fetch, plan, bake, inspect and serve city and terrain maps",
    after_help = "Area commands accept one or more area names or --all.\n\
    fetch [--release VERSION] [--source PATH_OR_URL] [--force]\n\
    fetch-terrain | bake-terrain [--bake-settings FILE] [--settings FILE]\n\
    bake [--layers LIST] [--ids] [--workers N] | join | inspect\n\
    fetch-basemap [--settings FILE]\n\
    world plan NAME [--box W,S,E,N] [--country CODE] [--cells FILE] [--tiles FILE]\n\
    world run NAME [--pieces N] [--keep-raw] [--again] [--recheck]\n\
    publish ROOT DATASET (--area NAME | --plan NAME) [--baked-dir PATH]\n\
    dump FILE | stats FILE | load FILE (binary)\n\
    serve [--bind LOOPBACK_IP] [--port PORT]"
)]
pub struct Args {
    #[arg(value_parser=["bake","bake-terrain","join","load","fetch","fetch-terrain","fetch-basemap","inspect","dump","stats","world","publish","serve"])]
    command: String,
    #[arg(conflicts_with = "all")]
    areas: Vec<String>,
    #[arg(long)]
    all: bool,
    #[arg(long, default_value = "data")]
    data_dir: PathBuf,
    #[arg(long)]
    areas_dir: Vec<PathBuf>,
    #[arg(long)]
    baked_dir: Option<PathBuf>,
    #[arg(long = "area", conflicts_with = "publish_plan")]
    publish_area: Option<String>,
    #[arg(long = "plan")]
    publish_plan: Option<String>,
    /// Publish trusted data without detailed attribution comparisons. Keep source and file validation.
    #[arg(long)]
    skip_credit_check: bool,
    /// City verification depth for bake, world run or publish. Defaults to full.
    #[arg(long, value_enum)]
    verify: Option<publish::Verify>,
    #[arg(long)]
    settings: Option<PathBuf>,
    #[arg(long)]
    terrain_settings: Option<PathBuf>,
    #[arg(long)]
    bake_settings: Option<PathBuf>,
    #[arg(long)]
    ids: bool,
    #[arg(long, value_delimiter = ',')]
    layers: Vec<String>,
    /// Worker limit (1..64). Defaults to `[run] workers` of the bake settings for the bakes of
    /// bake and world run, to 4 for publish and to 1 otherwise.
    #[arg(long)]
    workers: Option<usize>,
    #[arg(long)]
    trace_memory: bool,
    #[arg(long)]
    force: bool,
    /// Include debug diagnostics. Set RUST_BACKTRACE=1 for backtraces.
    #[arg(long, global = true)]
    pub debug: bool,
    #[arg(long)]
    fetch_settings: Option<PathBuf>,
    #[arg(long)]
    margin: Option<f64>,
    #[arg(long, default_value = "s3://overturemaps-us-west-2/release")]
    source: String,
    #[arg(long, default_value = "https://stac.overturemaps.org/catalog.json")]
    catalog: String,
    #[arg(long, default_value = "world.toml")]
    world: PathBuf,
    #[arg(long = "box", allow_hyphen_values = true)]
    boxes: Vec<String>,
    #[arg(long = "country")]
    countries: Vec<String>,
    #[arg(long)]
    cells: Option<PathBuf>,
    #[arg(long)]
    tiles: Option<PathBuf>,
    #[arg(long)]
    skip_tiles: Option<PathBuf>,
    #[arg(long)]
    release: Option<String>,
    #[arg(long)]
    pieces: Option<usize>,
    #[arg(long)]
    keep_raw: bool,
    #[arg(long)]
    again: bool,
    /// Check the tiles of pieces that have their marker, and remove the marker of one
    /// holding a tile that is not done.
    #[arg(long)]
    recheck: bool,
    #[arg(long, default_value = "127.0.0.1")]
    bind: String,
    #[arg(long, default_value_t = 8000)]
    port: u16,
}
impl Args {
    fn areas_path(&self) -> &Path {
        self.areas_dir
            .first()
            .map(PathBuf::as_path)
            .unwrap_or(Path::new("areas"))
    }
    fn out(&self) -> PathBuf {
        self.baked_dir
            .clone()
            .unwrap_or_else(|| self.data_dir.join("baked"))
    }
    /// The threads of a command but for its city bakes, which take `bake_workers`.
    fn threads(&self) -> usize {
        let default = if self.command == "publish" { 4 } else { 1 };
        self.workers.unwrap_or(default)
    }
    fn layers(&self, s: &Value) -> Result<Vec<i8>> {
        let infra = s["infrastructure"]["types"]
            .as_array()
            .is_some_and(|a| !a.is_empty());
        if self.layers.is_empty() {
            return Ok((1..=if infra { 11 } else { 10 }).collect());
        }
        let mut out = vec![];
        for l in &self.layers {
            let k = LAYERS
                .iter()
                .position(|a| *a == l.trim())
                .context("unknown layer")? as i8;
            ensure!(
                k > 0 && (k != 11 || infra) && !out.contains(&k),
                "bad or duplicate layer {l}"
            );
            out.push(k);
        }
        out.sort_unstable();
        Ok(out)
    }
}
/// Whether a number of workers is in the range the commands and the settings take.
fn workers_in_range(n: u64) -> bool {
    (1..=64).contains(&n)
}
/// How many chunks a bake takes at once: the flag as given, else `[run] workers` of the
/// validated settings, at most one per processor the system reports.
fn bake_workers(flag: Option<usize>, s: &Value) -> usize {
    flag.unwrap_or_else(|| {
        let set = s["run"]["workers"].as_u64().unwrap_or(1) as usize;
        std::thread::available_parallelism().map_or(set, |n| set.min(n.get()))
    })
}
fn read_toml(path: &Path) -> Result<Value> {
    toml::from_str(&fs::read_to_string(path).with_context(|| path.display().to_string())?)
        .with_context(|| path.display().to_string())
}
fn settings(args: &Args) -> Result<Value> {
    let path = if matches!(
        args.command.as_str(),
        "bake-terrain" | "fetch" | "fetch-terrain"
    ) {
        &args.bake_settings
    } else {
        &args.settings
    };
    let mut s = read_toml(path.as_deref().unwrap_or(Path::new("bake.toml")))?;
    validate_settings(&mut s)?;
    Ok(s)
}

// TOML distinguishes 2000 from 2000.0. Physical settings have one on-disk type.
fn normalize_measures(s: &mut Value) -> Result<()> {
    for section in [
        "format",
        "tiles",
        "heights",
        "tolerance_m",
        "walls",
        "buildings",
        "infrastructure",
    ] {
        for (key, value) in s[section]
            .as_object_mut()
            .context("invalid settings section")?
        {
            match (section, key.as_str()) {
                ("format", "zstd_level")
                | ("tiles", "mode" | "chunk")
                | ("infrastructure", "types") => {}
                ("buildings", "class_height_m") => {
                    for height in value
                        .as_object_mut()
                        .context("invalid building classes")?
                        .values_mut()
                    {
                        *height = json!(num(height)?);
                    }
                }
                _ => {
                    *value = json!(num(value).with_context(|| format!("invalid {section}.{key}"))?)
                }
            }
        }
    }
    Ok(())
}

fn validate_settings(s: &mut Value) -> Result<()> {
    let mut defaults: Value = toml::from_str(include_str!("../bake.toml"))?;
    defaults["buildings"]["class_height_m"] = json!({});
    defaults["segments"] = json!({});
    defaults["infrastructure"] = json!({"types":[],"tolerance_m":0.5});
    let tolerance = s["tolerance_m"]
        .as_object()
        .context("missing tolerance_m")?;
    for k in ["buildings", "segments", "green", "water"] {
        ensure!(tolerance.contains_key(k), "missing tolerance_m.{k}");
    }
    for key in [
        "format",
        "tiles",
        "output",
        "extras",
        "walls",
        "heights",
        "tolerance_m",
        "green",
        "buildings",
        "segments",
        "infrastructure",
        "run",
    ] {
        if s[key].is_null() {
            s[key] = defaults[key].clone();
        }
        let section = s[key]
            .as_object_mut()
            .with_context(|| format!("bad [{key}]"))?;
        let values = defaults[key].as_object().unwrap();
        if matches!(
            key,
            "extras"
                | "output"
                | "tiles"
                | "walls"
                | "heights"
                | "tolerance_m"
                | "green"
                | "infrastructure"
                | "run"
        ) {
            for name in section.keys() {
                ensure!(values.contains_key(name), "unknown {key}.{name}");
            }
        }
        for (name, v) in values {
            section.entry(name.clone()).or_insert_with(|| v.clone());
        }
    }
    for (k, v) in s["extras"].as_object().unwrap() {
        ensure!(v.is_boolean(), "invalid extras.{k}");
    }
    normalize_measures(s)?;
    for k in ["join", "keep_tiles"] {
        ensure!(s["output"][k].is_boolean(), "invalid output.{k}");
    }
    let fmt = &s["format"];
    ensure!(
        num(&fmt["block_m"])? > 0. && num(&fmt["unit_m"])? > 0.,
        "invalid format dimensions"
    );
    // a joined file's blocks hold whole tiles, so that they line up with the tiles
    if s["output"]["join"] == true {
        let (size, block) = (num(&s["tiles"]["size_m"])?, num(&fmt["block_m"])?);
        let units = |v: f64| v * num(&fmt["unit_m"]).unwrap_or(1.).recip();
        let whole = |v: f64| v.is_finite() && v >= 1. && v.fract() == 0.;
        let (edge, block_units) = (units(size), units(block));
        ensure!(
            whole(edge) && whole(block_units) && block_units % edge == 0.,
            "bake settings: with output.join, format.block_m ({block} m) must be a whole \
             number of tile edges, tiles.size_m ({size} m)"
        );
    }
    ensure!(
        s["segments"]["graph"].is_null() || s["segments"]["graph"].is_boolean(),
        "invalid segments.graph"
    );
    for (k, group) in [("road_classes", "roads"), ("rail_classes", "rail")] {
        if s["segments"][k].is_null() {
            continue;
        }
        for class in s["segments"][k].as_array().context("expected class list")? {
            ensure!(
                CLASSES[group].as_array().unwrap().contains(class),
                "unknown {k} class {class}"
            );
        }
    }
    let infra = &s["infrastructure"];
    ensure!(
        num(&infra["tolerance_m"])? >= 0.,
        "negative infrastructure tolerance"
    );
    for ty in infra["types"]
        .as_array()
        .context("invalid infrastructure types")?
    {
        let name = ty.as_str().context("invalid infrastructure type")?;
        ensure!(
            CLASSES["infra"]
                .as_object()
                .unwrap()
                .keys()
                .any(|k| k.split('/').next() == Some(name)),
            "unknown infrastructure type {name}"
        );
    }
    ensure!(
        matches!(
            s["green"]["forest_source"].as_str(),
            Some("land" | "land_cover" | "both")
        ) && s["green"]["land_cover_level"].is_u64(),
        "invalid green settings"
    );
    for value in s["tolerance_m"].as_object().unwrap().values() {
        ensure!(num(value)? >= 0., "negative tolerance");
    }
    for (k, value) in s["walls"].as_object().unwrap() {
        ensure!(
            num(value)? > 0. || k == "tolerance_m" && num(value)? == 0.,
            "invalid walls.{k}"
        );
    }
    for (k, value) in s["buildings"].as_object().unwrap() {
        if k == "class_height_m" {
            for height in value
                .as_object()
                .context("invalid building classes")?
                .values()
            {
                ensure!(num(height)? >= 0., "negative class height");
            }
        } else {
            ensure!(num(value)? >= 0., "negative buildings.{k}");
        }
    }
    let margin = num(&s["tiles"]["margin_m"])?;
    ensure!(
        margin >= 2. * num(&s["heights"]["reach_m"])?,
        "tiles.margin_m must cover twice heights.reach_m"
    );
    ensure!(
        s["tiles"]["chunk"].as_u64().is_some_and(|c| c > 0),
        "invalid chunk"
    );
    ensure!(
        s["run"]["workers"].as_u64().is_some_and(workers_in_range),
        "run.workers must be in 1..64"
    );
    ensure!(
        (1..=19).contains(&s["format"]["zstd_level"].as_i64().unwrap_or(0)),
        "invalid zstd_level"
    );
    for (k, v) in s["heights"].as_object().context("bad heights")? {
        // The grades and the reach must be above 0, the other heights 0 or more.
        let least = num(v)?;
        if k.starts_with("grade_") || k == "reach_m" {
            ensure!(least > 0., "invalid height setting {k}");
        } else {
            ensure!(least >= 0., "invalid height setting {k}");
        }
    }
    Ok(())
}
// The on-disk format uses the shared product name. Diagnostics identify the backend.
fn producer() -> Value {
    json!({"name":"citybake","version":env!("CARGO_PKG_VERSION")})
}
fn tool() -> Value {
    json!({"name":"citybake-native","version":env!("CARGO_PKG_VERSION")})
}
pub fn run(args: &Args, cancel: &AtomicBool) -> Result<Vec<u8>> {
    ensure!(
        args.verify.is_none()
            || matches!(args.command.as_str(), "bake" | "publish")
            || (args.command == "world" && args.areas.first().is_some_and(|s| s == "run")),
        "--verify requires bake, publish or world run"
    );
    ensure!(
        args.workers.is_none_or(|n| workers_in_range(n as u64)),
        "workers must be in 1..64"
    );
    if args.command == "publish" {
        check(cancel)?;
        return publish::run(args, cancel).and_then(output);
    }
    ensure!(
        !args.skip_credit_check,
        "--skip-credit-check requires publish"
    );
    ensure!(
        args.publish_area.is_none() && args.publish_plan.is_none(),
        "--area and --plan require publish"
    );
    if args.command == "load" {
        ensure!(args.areas.len() == 1, "load expects one file");
        check(cancel)?;
        let data = fs::read(&args.areas[0])?;
        let data = bytes::Bytes::from(data);
        let (h, reader) = codec::inspect(data.clone())?;
        // A city file is decoded whole, so that a load refuses what a full read refuses.
        if h["format"] == "citymap" {
            codec::rows(&h, reader, |_, _, _| check(cancel))?;
        }
        check(cancel)?;
        return Ok(data.into());
    }
    check(cancel)?;
    match args.command.as_str() {
        "serve" => return panel::serve(args, cancel),
        "stats" | "dump" => return analysis::file(args, cancel),
        "fetch-basemap" => return web::basemap(args, cancel).and_then(output),
        "world" => return world::run(args, cancel).and_then(output),
        _ => {}
    }
    let mut areas = args.areas.clone();
    if args.all {
        for entry in fs::read_dir(args.areas_path())? {
            let p = entry?.path();
            if p.extension().is_some_and(|e| e == "toml") {
                areas.push(p.file_stem().unwrap().to_string_lossy().into_owned());
            }
        }
        areas.sort();
    }
    ensure!(!areas.is_empty(), "no areas");
    for name in &areas {
        safe_key(name)?;
    }
    if args.command == "inspect" {
        return output(Value::Array(
            areas
                .iter()
                .map(|a| analysis::inspect(args, a, cancel))
                .collect::<Result<_>>()?,
        ));
    }
    let s = settings(args)?;
    if args.command == "fetch" {
        // the flag is the fetch's own: the warning tells of a bake with these settings
        let workers = bake_workers(None, &s);
        for name in &areas {
            let area = areas::load(&args.areas_path().join(format!("{name}.toml")))?;
            estimate::warn(name, &area, &s, workers)?;
        }
        return acquire::fetch(args, &s, &areas, cancel).and_then(output);
    }
    let workers = if args.command == "bake" {
        bake_workers(args.workers, &s)
    } else {
        args.threads()
    };
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(workers)
        .build()?;
    let mut reports = vec![];
    for name in areas {
        check(cancel)?;
        let result = pool
            .install(|| match args.command.as_str() {
                "fetch-terrain" => elevation::fetch(args, &s, &name, cancel),
                "bake" => pipeline::size_warning(args, &s, &name)
                    .and_then(|()| pipeline::bake(args, &s, &name, cancel)),
                "bake-terrain" => terrain::bake(args, &s, &name, cancel),
                "join" => join::run(args, &s, &name, cancel),
                _ => bail!("unknown command"),
            })
            // a stop that gives its whole message keeps it as it is, and an outline that meets
            // no tile is told in the words of `NoTile`
            .map_err(|e| {
                if e.is::<terrain::Stop>() {
                    e
                } else if e.is::<NoTile>() {
                    terrain::Stop(format!("area {name}: {NoTile}")).into()
                } else {
                    e.context(name.clone())
                }
            })?;
        reports.push(result);
    }
    Ok(serde_json::to_vec(&reports)?)
}

fn output(v: Value) -> Result<Vec<u8>> {
    Ok(serde_json::to_vec(&v)?)
}
fn safe_key(key: &str) -> Result<()> {
    ensure!(
        !key.is_empty()
            && key
                .chars()
                .all(|c| c.is_alphanumeric() || c == '-' || c == '_'),
        "invalid name {key}"
    );
    Ok(())
}

#[cfg(test)]
mod tests;
