//! Native city and terrain baking for the CLI and Unity.
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
mod codec;
mod grid;
mod math;
mod model;
use grid::*;
use model::*;
pub use model::{Part, Road, Row};

/// Decode an in-memory city file. Coordinates are absolute in header units.
/// IDs and source names live in separate sidecars and are left empty here.
pub fn read_city(bytes: Vec<u8>) -> Result<(Value, Vec<Row>)> {
    let (h, reader) = codec::inspect(bytes.into())?;
    ensure!(h["format"] == "citymap", "expected city file");
    let mut rows = vec![];
    for batch in reader.build()? {
        let b = batch?;
        for i in 0..b.num_rows() {
            rows.push(codec::decode(&b, i)?);
        }
    }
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
mod raw;

mod ffi;
mod join;
mod pipeline;
mod terrain;
use clap::Parser;

#[derive(Parser, Debug)]
#[command(
    name = "citybake-rs",
    version,
    about = "Bake, join, or load local city and terrain maps"
)]
pub struct Args {
    #[arg(value_parser=["bake","bake-terrain","join","load"])]
    command: String,
    #[arg(required_unless_present = "all", conflicts_with = "all")]
    areas: Vec<String>,
    #[arg(long)]
    all: bool,
    #[arg(long, default_value = "data")]
    data_dir: PathBuf,
    #[arg(long, default_value = "areas")]
    areas_dir: PathBuf,
    #[arg(long)]
    baked_dir: Option<PathBuf>,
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
    #[arg(long, default_value_t = 1)]
    workers: usize,
    #[arg(long)]
    trace_memory: bool,
}
impl Args {
    fn out(&self) -> PathBuf {
        self.baked_dir
            .clone()
            .unwrap_or_else(|| self.data_dir.join("baked"))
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
fn read_toml(path: &Path) -> Result<Value> {
    toml::from_str(&fs::read_to_string(path).with_context(|| path.display().to_string())?)
        .with_context(|| path.display().to_string())
}
fn settings(args: &Args) -> Result<Value> {
    let path = if args.command == "bake-terrain" {
        &args.bake_settings
    } else {
        &args.settings
    };
    let mut s = read_toml(path.as_deref().unwrap_or(Path::new("bake.toml")))?;
    validate_settings(&mut s)?;
    Ok(s)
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
        "walls",
        "heights",
        "tolerance_m",
        "green",
        "buildings",
        "segments",
        "infrastructure",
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
            "output" | "tiles" | "walls" | "heights" | "tolerance_m" | "green" | "infrastructure"
        ) {
            for name in section.keys() {
                ensure!(values.contains_key(name), "unknown {key}.{name}");
            }
        }
        for (name, v) in values {
            section.entry(name.clone()).or_insert_with(|| v.clone());
        }
    }
    for k in ["join", "keep_tiles"] {
        ensure!(s["output"][k].is_boolean(), "invalid output.{k}");
    }
    let fmt = &s["format"];
    ensure!(
        num(&fmt["block_m"])? > 0. && num(&fmt["unit_m"])? > 0.,
        "invalid format dimensions"
    );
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
        (1..=19).contains(&s["format"]["zstd_level"].as_i64().unwrap_or(0)),
        "invalid zstd_level"
    );
    for (k, v) in s["heights"].as_object().context("bad heights")? {
        ensure!(num(v)? > 0., "invalid height setting {k}");
    }
    Ok(())
}
fn tool() -> Value {
    json!({"name":"citybake-native","version":env!("CARGO_PKG_VERSION")})
}
pub fn run(args: &Args, cancel: &AtomicBool) -> Result<Vec<u8>> {
    if args.command == "load" {
        ensure!(args.areas.len() == 1, "load expects one file");
        check(cancel)?;
        let data = fs::read(&args.areas[0])?;
        let data = bytes::Bytes::from(data);
        codec::inspect(data.clone())?;
        check(cancel)?;
        return Ok(data.into());
    }
    ensure!((1..=64).contains(&args.workers), "workers must be in 1..64");
    let s = settings(args)?;
    let mut areas = args.areas.clone();
    if args.all {
        for entry in fs::read_dir(&args.areas_dir)? {
            let p = entry?.path();
            if p.extension().is_some_and(|e| e == "toml") {
                areas.push(p.file_stem().unwrap().to_string_lossy().into_owned());
            }
        }
        areas.sort();
    }
    ensure!(!areas.is_empty(), "no areas");
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(args.workers)
        .build()?;
    let mut reports = vec![];
    for name in areas {
        check(cancel)?;
        ensure!(
            !name.is_empty()
                && name
                    .chars()
                    .all(|c| c.is_alphanumeric() || c == '-' || c == '_'),
            "invalid area name"
        );
        let result = pool
            .install(|| match args.command.as_str() {
                "bake" => pipeline::bake(args, &s, &name, cancel),
                "bake-terrain" => terrain::bake(args, &s, &name, cancel),
                "join" => join::run(args, &s, &name, cancel),
                _ => bail!("unknown command"),
            })
            .with_context(|| name.clone())?;
        reports.push(result);
    }
    Ok(serde_json::to_vec(&reports)?)
}

#[cfg(test)]
mod tests;
