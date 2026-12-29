//! Native city and terrain baking for the CLI and Unity.
// The browser build leaves commands out (`browser::offered`), and with them the use of code they
// share with the others.
#![cfg_attr(target_arch = "wasm32", allow(dead_code, unused_imports))]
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
#[cfg(target_arch = "wasm32")]
mod browser;
#[cfg(not(target_arch = "wasm32"))]
mod db;
mod elevation;
mod enhance;
mod estimate;
#[cfg(not(target_arch = "wasm32"))]
mod ffi;
#[cfg(not(target_arch = "wasm32"))]
mod figures;
mod join;
#[cfg(any(target_arch = "wasm32", test))]
mod ordered;
#[cfg(not(target_arch = "wasm32"))]
mod panel;
mod pieces;
mod pipeline;
#[cfg(not(target_arch = "wasm32"))]
mod publish;
mod refusal;
mod settings;
mod terrain;
#[cfg(not(target_arch = "wasm32"))]
mod towns;
mod verify;
mod web;
mod workers;
#[cfg(not(target_arch = "wasm32"))]
mod world;
use clap::{CommandFactory, FromArgMatches, Parser, error::ErrorKind, parser::ValueSource};
use refusal::{Cause, Refusal, bad_setting, refusal};

#[cfg(not(target_arch = "wasm32"))]
pub use panel::DesktopPanel;

/// What the repository's developer kit (`devkit/`) uses of the baker's insides to write test
/// fixtures and check baked files: the file encoder, the canonical JSON and the projection.
/// Not a stable interface.
#[doc(hidden)]
#[cfg(not(target_arch = "wasm32"))]
pub mod dev {
    pub use crate::canonical::{float, header as canonical_header, set as canonical_set};
    pub use crate::codec::{
        Encoder, city as city_file, file_header, rewrite_header, terrain_schema,
    };
    pub use crate::elevation::{choose, pixel, recommendation};
    pub use crate::ffi::{tb_cancel, tb_copy, tb_poll, tb_release, tb_size, tb_start};
    pub use crate::geometry::dense;
    pub use crate::grid::Grid;
    pub use crate::lines::{SeamRows, Seams, cut_ends, seams};
    pub use crate::math::{asin, asinh, atan, atan2, atanh, cos, sin, sincos, sinhcosh, tan, tanh};
    pub use crate::panel::STEPS;
    pub use crate::terrain::nearest_equator;
    /// The grids an area meets with their tiles, for tiles of `size_m` in units of `unit_m`:
    /// on the world's strips, or else counted from the area's anchor.
    pub fn grids(
        area: &serde_json::Value,
        strips: bool,
        size_m: f64,
        unit_m: f64,
    ) -> anyhow::Result<Vec<(Grid, Vec<[i32; 2]>)>> {
        use crate::settings::Mode;
        let mode = if strips { Mode::Grid } else { Mode::Point };
        crate::grid::grids_of(area, mode, size_m, unit_m)
    }
    /// Whether a polygon given by its rings (its shell, then its holes) is valid.
    pub fn valid_polygon(rings: &[Vec<[f64; 2]>]) -> bool {
        crate::planar::valid(&[crate::planar::polygon(rings.to_vec())])
    }
}

#[derive(Parser, Debug, Clone)]
#[command(
    name = "terrabake",
    version,
    about = "Fetch, plan, bake, inspect and serve city and terrain maps",
    after_help = after_help()
)]
pub struct Args {
    #[arg(value_parser=["bake","bake-terrain","join","enhance","load","fetch","fetch-terrain","fetch-basemap","fetch-towns","inspect","dump","stats","world","publish","serve"])]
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
    /// The folder `enhance` writes the maps into. Defaults to `enhanced` beside each.
    #[arg(long)]
    out: Option<PathBuf>,
    #[arg(long = "area", conflicts_with = "publish_plan")]
    publish_area: Option<String>,
    #[arg(long = "plan")]
    publish_plan: Option<String>,
    /// Publish trusted data without detailed attribution comparisons. Keep source and file validation.
    #[arg(long)]
    skip_credit_check: bool,
    /// City verification depth for bake, world run or publish. Defaults to full.
    #[arg(long, value_enum)]
    verify: Option<verify::Verify>,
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
    /// Threads of the command (1..64), of a bake those that share the work inside a chunk.
    /// Defaults to `[run] workers` of the bake settings for the bakes of bake and world run, to
    /// 6 for bake-terrain (the last two at most one per processor), to 4 for publish and to 1
    /// otherwise.
    #[arg(long)]
    workers: Option<usize>,
    #[arg(long)]
    trace_memory: bool,
    #[arg(long)]
    force: bool,
    /// Print the bytes and row groups a fetch with --force would download, and fetch nothing.
    #[arg(long)]
    size_only: bool,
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
/// What each command reads of its arguments: `NAME`, what stands after the command, and the
/// flags. `Args::read` refuses the others. The first name after `world` chooses the row, and
/// `world` alone is a region the panel bakes. `--debug` goes with every command.
const READS: [(&str, &[&str]); 17] = [
    (
        "fetch",
        &[
            "NAME",
            "--all",
            "--data-dir",
            "--areas-dir",
            "--settings",
            "--bake-settings",
            "--release",
            "--source",
            "--catalog",
            "--margin",
            "--force",
            "--size-only",
            "--workers",
        ],
    ),
    (
        "fetch-terrain",
        &[
            "NAME",
            "--all",
            "--data-dir",
            "--areas-dir",
            "--settings",
            "--bake-settings",
            "--fetch-settings",
            "--force",
        ],
    ),
    (
        "fetch-basemap",
        &["--data-dir", "--settings", "--fetch-settings", "--force"],
    ),
    (
        "fetch-towns",
        &["--data-dir", "--settings", "--fetch-settings", "--force"],
    ),
    (
        "bake",
        &[
            "NAME",
            "--all",
            "--data-dir",
            "--areas-dir",
            "--baked-dir",
            "--settings",
            "--release",
            "--layers",
            "--ids",
            "--workers",
            "--verify",
            "--trace-memory",
        ],
    ),
    (
        "bake-terrain",
        &[
            "NAME",
            "--all",
            "--data-dir",
            "--areas-dir",
            "--baked-dir",
            "--settings",
            "--bake-settings",
            "--workers",
        ],
    ),
    (
        "join",
        &[
            "NAME",
            "--all",
            "--data-dir",
            "--areas-dir",
            "--baked-dir",
            "--settings",
            "--terrain-settings",
            "--ids",
            "--trace-memory",
        ],
    ),
    ("enhance", &["NAME", "--out", "--force", "--workers"]),
    (
        "inspect",
        &["NAME", "--all", "--data-dir", "--areas-dir", "--workers"],
    ),
    (
        "world plan",
        &[
            "NAME",
            "--data-dir",
            "--world",
            "--settings",
            "--fetch-settings",
            "--release",
            "--source",
            "--catalog",
            "--box",
            "--country",
            "--cells",
            "--tiles",
            "--skip-tiles",
            "--force",
        ],
    ),
    // the plan holds the world and bake settings, the release and its source
    (
        "world run",
        &[
            "NAME",
            "--data-dir",
            "--baked-dir",
            "--fetch-settings",
            "--margin",
            "--force",
            "--layers",
            "--ids",
            "--workers",
            "--verify",
            "--trace-memory",
            "--pieces",
            "--keep-raw",
            "--again",
            "--recheck",
        ],
    ),
    // a plan and its run in one, with the tiles of the panel's request
    (
        "world",
        &[
            "NAME",
            "--data-dir",
            "--baked-dir",
            "--world",
            "--settings",
            "--fetch-settings",
            "--source",
            "--catalog",
            "--margin",
            "--force",
            "--layers",
            "--ids",
            "--workers",
            "--verify",
            "--trace-memory",
            "--pieces",
            "--keep-raw",
            "--again",
            "--recheck",
        ],
    ),
    (
        "publish",
        &[
            "NAME",
            "--area",
            "--plan",
            "--data-dir",
            "--areas-dir",
            "--baked-dir",
            "--settings",
            "--verify",
            "--workers",
            "--skip-credit-check",
        ],
    ),
    ("dump", &["NAME"]),
    ("stats", &["NAME"]),
    ("load", &["NAME"]),
    ("serve", &["--data-dir", "--areas-dir", "--bind", "--port"]),
];
/// The forms of the commands, then the flags of each.
fn after_help() -> String {
    let mut text = "Area commands accept one or more area names or --all.\n\
        world plan NAME | world run NAME\n\
        publish ROOT DATASET (--area NAME | --plan NAME)\n\
        dump FILE | stats FILE | load FILE (binary)\n\n\
        A command refuses the flags it does not read:"
        .to_owned();
    for (command, reads) in READS.iter().filter(|r| r.0 != "world") {
        let flags: Vec<_> = reads.iter().filter(|f| **f != "NAME").copied().collect();
        if !flags.is_empty() {
            text += &format!("\n{command}: {}", flags.join(" "));
        }
    }
    text
}
/// An argument as `READS` names it.
fn argument_name(a: &clap::Arg) -> String {
    a.get_long().map_or("NAME".into(), |f| format!("--{f}"))
}

impl Args {
    /// The arguments of one command, the program's name first. A flag the command does not
    /// read is refused as a usage error, whether or not it names the flag's default.
    pub fn read<I>(argv: I) -> Result<Self, clap::Error>
    where
        I: IntoIterator<Item: Into<std::ffi::OsString> + Clone>,
    {
        let mut grammar = Self::command();
        let found = grammar.try_get_matches_from_mut(argv)?;
        let args = Self::from_arg_matches(&found).map_err(|e| e.format(&mut grammar))?;
        let command = args.row();
        let reads = READS
            .iter()
            .find(|r| r.0 == command)
            .map_or(&[][..], |r| r.1);
        let refused = grammar.get_arguments().find(|a| {
            !matches!(a.get_id().as_str(), "command" | "debug")
                && found.value_source(a.get_id().as_str()) == Some(ValueSource::CommandLine)
                && !reads.contains(&argument_name(a).as_str())
        });
        if let Some(name) = refused.map(argument_name) {
            let message = format!("{command} does not take {name}");
            return Err(grammar.error(ErrorKind::ArgumentConflict, message));
        }
        Ok(args)
    }
    /// The command's name in `READS`.
    fn row(&self) -> &str {
        match (
            self.command.as_str(),
            self.areas.first().map(String::as_str),
        ) {
            ("world", Some("plan")) => "world plan",
            ("world", Some("run")) => "world run",
            (command, _) => command,
        }
    }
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
        self.workers.unwrap_or(match self.command.as_str() {
            "publish" => 4,
            "bake-terrain" => at_most_processors(TERRAIN_WORKERS),
            _ => 1,
        })
    }
    fn layers(&self, s: &settings::Bake) -> Result<Vec<i8>> {
        let infra = !s.infrastructure.types.is_empty();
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
fn workers_in_range(n: usize) -> bool {
    (1..=64).contains(&n)
}
/// The workers of a terrain bake without `--workers`: as many as keep its peak memory within
/// 120 % of what one worker with a chunk's points in memory took (`docs/terrain.md`).
const TERRAIN_WORKERS: usize = 6;
/// `n` workers, but no more than the processors the system reports. A browser reports none: its
/// build with threads takes at most `browser::MOST_WORKERS`, the other has one thread.
fn at_most_processors(n: usize) -> usize {
    #[cfg(not(target_arch = "wasm32"))]
    let most = std::thread::available_parallelism().map_or(n, |have| have.get());
    #[cfg(target_arch = "wasm32")]
    let most = browser::MOST_WORKERS;
    n.min(most)
}
/// The threads that share the work inside a chunk of a city bake: the flag as given, else
/// `[run] workers` of the settings, at most one per processor the system reports.
fn bake_workers(flag: Option<usize>, s: &settings::Bake) -> usize {
    #[cfg(terrabake_threads)]
    let flag = flag.map(at_most_processors);
    flag.unwrap_or_else(|| at_most_processors(s.run.workers))
}
/// `n` threads for one step's work.
#[cfg(not(target_arch = "wasm32"))]
fn pool(n: usize) -> Result<rayon::ThreadPool> {
    Ok(rayon::ThreadPoolBuilder::new().num_threads(n).build()?)
}
#[cfg(target_arch = "wasm32")]
use browser::pool;
fn read_toml(path: &Path) -> Result<Value> {
    let file = path.display().to_string();
    let refused = |reason: String| {
        refusal(
            Cause::File {
                file: file.clone(),
                reason,
            },
            &*file,
        )
    };
    let text = fs::read_to_string(path).map_err(|e| {
        let refused = refused(e.to_string());
        anyhow::Error::new(e).context(refused)
    })?;
    toml::from_str(&text).map_err(|e| {
        let refused = refused(e.to_string());
        anyhow::Error::new(e).context(refused)
    })
}
fn settings(args: &Args) -> Result<settings::Bake> {
    let path = if matches!(
        args.command.as_str(),
        "bake-terrain" | "fetch" | "fetch-terrain"
    ) {
        &args.bake_settings
    } else {
        &args.settings
    };
    settings::bake(read_toml(
        path.as_deref().unwrap_or(Path::new("bake.toml")),
    )?)
}
// The on-disk format uses the shared product name. Diagnostics identify the backend.
fn producer() -> Value {
    json!({"name":"terrabake","version":env!("CARGO_PKG_VERSION")})
}
fn tool() -> Value {
    json!({"name":"terrabake-native","version":env!("CARGO_PKG_VERSION")})
}
pub fn run(args: &Args, cancel: &AtomicBool) -> Result<Vec<u8>> {
    ensure!(
        args.workers.is_none_or(workers_in_range),
        "workers must be in 1..64"
    );
    check(cancel)?;
    #[cfg(target_arch = "wasm32")]
    browser::offered(&args.command)?;
    #[cfg(terrabake_threads)]
    browser::threads::stay()?;
    #[cfg(not(target_arch = "wasm32"))]
    match args.command.as_str() {
        "publish" => return publish::run(args, cancel).and_then(output),
        "load" => return load(args, cancel),
        "serve" => return panel::serve(args, cancel),
        "stats" | "dump" => return analysis::file(args, cancel),
        "fetch-basemap" => return web::basemap(args, cancel).and_then(output),
        "fetch-towns" => return web::towns(args, cancel).and_then(output),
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
    // these are files, not areas
    #[cfg(not(target_arch = "wasm32"))]
    if args.command == "enhance" {
        let pool = pool(args.workers.unwrap_or_else(|| at_most_processors(8)))?;
        let one = |file: &String| {
            pool.install(|| enhance::run(args, file, cancel))
                .with_context(|| file.clone())
        };
        return output(Value::Array(areas.iter().map(one).collect::<Result<_>>()?));
    }
    for name in &areas {
        safe_key(name)?;
    }
    #[cfg(not(target_arch = "wasm32"))]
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
        let step = if args.size_only {
            acquire::sizes
        } else {
            acquire::fetch
        };
        return step(args, &s, &areas, cancel).and_then(output);
    }
    let workers = if args.command == "bake" {
        bake_workers(args.workers, &s)
    } else {
        args.threads()
    };
    #[cfg(terrabake_threads)]
    if args.command.starts_with("bake") {
        browser::threads::start(at_most_processors(workers))?;
    }
    let pool = pool(workers)?;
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

fn load(args: &Args, cancel: &AtomicBool) -> Result<Vec<u8>> {
    ensure!(args.areas.len() == 1, "load expects one file");
    let data = fs::read(&args.areas[0])?;
    let data = bytes::Bytes::from(data);
    let (h, reader) = codec::inspect(data.clone())?;
    // A city file is decoded whole, so that a load refuses what a full read refuses.
    if h["format"] == "citymap" {
        codec::rows(&h, reader, |_, _, _| check(cancel))?;
    }
    check(cancel)?;
    Ok(data.into())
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
