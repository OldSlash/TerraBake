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
use std::{collections::VecDeque, io::Cursor, sync::Arc};

const SOURCES: &str = include_str!("../src/citybake_cli/terrain_sources.toml");
type Sample = (i32, i8);
fn decode(path: &Path, gsi: bool) -> Result<Vec<f32>> {
    let data = fs::read(path)?;
    let (pixels, size) = if data.starts_with(b"\x89PNG") {
        let mut dec = png::Decoder::new(Cursor::new(data));
        dec.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = dec.read_info()?;
        let n = reader.output_buffer_size().context("image size")?;
        ensure!(n <= 512 * 512 * 4, "invalid tile dimensions");
        let mut buf = vec![0; n];
        let info = reader.next_frame(&mut buf)?;
        ensure!(info.width == info.height, "non-square image");
        (buf, info.width)
    } else {
        let mut dec = image_webp::WebPDecoder::new(Cursor::new(data))?;
        let (x, y) = dec.dimensions();
        ensure!(x == y && x <= 512, "bad WebP dimensions");
        let mut buf = vec![0; dec.output_buffer_size().context("WebP size")?];
        dec.read_image(&mut buf)?;
        (buf, x)
    };
    ensure!(size == if gsi { 256 } else { 512 }, "wrong image size");
    let stride = pixels.len() / (size * size) as usize;
    Ok(pixels
        .chunks_exact(stride)
        .map(|p| {
            let x = if stride < 3 {
                p[0] as i32 * 65793
            } else {
                (p[0] as i32) * 65536 + (p[1] as i32) * 256 + p[2] as i32
            };
            if gsi {
                if x == 1 << 23 {
                    f32::NAN
                } else {
                    (((x << 8) >> 8) as f64 * 0.01) as f32
                }
            } else {
                x as f32 / 256. - 32768.
            }
        })
        .collect())
}
/// A grid point needs a tile that the fetch did not ask for, at a level it asks over its
/// whole region.
#[derive(Debug)]
struct NotCovered {
    name: String,
    zoom: i32,
    tile: Q,
}
impl std::fmt::Display for NotCovered {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let Self {
            name,
            zoom,
            tile: [x, y],
        } = self;
        write!(
            f,
            "level {name} needs tile {zoom}/{x}/{y}, which the fetch did not ask for"
        )
    }
}
impl std::error::Error for NotCovered {}
/// A stop whose message is the reference's whole message, the native program named in its
/// instructions: no area name is put before it.
#[derive(Debug)]
pub struct Stop(pub String);
impl std::fmt::Display for Stop {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Stop {}
/// The error a bake gives for a grid point past its fetch, naming the command to run.
fn reach(e: &NotCovered, folder: &Path) -> anyhow::Error {
    Stop(format!(
        "the tiles reach past the terrain fetch in {} ({e}); run `citybake-rs fetch-terrain <area> --force`",
        folder.display()
    ))
    .into()
}
/// The latitude past which Web Mercator tiles hold no more rows; a point beyond it takes the
/// tiles' first or last row, as the reference clips it.
const MAX_LATITUDE: f64 = 85.0511287798066;
/// The reference's note on the sources of a Mapterhorn point, in each entry of a report's
/// `finer_than_data`.
const SOURCE_RULE: &str = "a Mapterhorn point takes the finest source its zoom-12 tile lists, so where a fine source covers only part of such a tile the coarse part is not named";
struct Level {
    /// The reference's name of the level: `<layer> z<zoom>` for GSI, `mapterhorn z<zoom>`.
    name: String,
    zoom: i32,
    px: i32,
    source: i8,
    /// The fetch asked this level over its whole region, so a tile it does not list stops
    /// the bake: every GSI level and the finest Mapterhorn zoom. A coarser Mapterhorn zoom is
    /// asked only under an absent tile and beside it; a tile it does not list holds no data.
    strict: bool,
    files: HashMap<Q, Option<PathBuf>>,
    cache: HashMap<Q, Vec<f32>>,
    order: VecDeque<Q>,
}
impl Level {
    fn sample(&mut self, frac: P) -> Result<Option<f64>> {
        let [x, y] = frac.map(|x| x * 2f64.powi(self.zoom) * self.px as f64 - 0.5);
        let [i, j] = [x.floor() as i32, y.floor() as i32];
        let (u, v) = (x - i as f64, y - j as f64);
        // a level asked over the whole region stops for any of the four pixels' tiles it did
        // not ask for, as the reference checks every tile the points read; four pixels in one
        // tile (most points) are checked by the loop below
        if self.strict && owner([i, j], self.px) != owner([i + 1, j + 1], self.px) {
            for k in 0..4 {
                let tile = owner([i + k % 2, j + k / 2], self.px);
                if !self.files.contains_key(&tile) {
                    return Err(NotCovered {
                        name: self.name.clone(),
                        zoom: self.zoom,
                        tile,
                    }
                    .into());
                }
            }
        }
        let mut h = [0.; 4];
        for (k, a) in h.iter_mut().enumerate() {
            let p = [i + (k % 2) as i32, j + (k / 2) as i32];
            let tile = owner(p, self.px);
            let path = match self.files.get(&tile) {
                Some(Some(path)) => path,
                // absent at the provider, or not asked at a coarser zoom: the next level
                Some(None) => return Ok(None),
                None if self.strict => {
                    return Err(NotCovered {
                        name: self.name.clone(),
                        zoom: self.zoom,
                        tile,
                    }
                    .into());
                }
                None => return Ok(None),
            };
            let pixels = if let Some(pixels) = self.cache.get(&tile) {
                pixels
            } else {
                let pixels = decode(path, self.px == 256)?;
                if self.order.len() == 32 {
                    self.cache.remove(&self.order.pop_front().unwrap());
                }
                self.order.push_back(tile);
                self.cache.entry(tile).or_insert(pixels)
            };
            let [x, y] = p.map(|a| a.rem_euclid(self.px));
            *a = pixels[(y * self.px + x) as usize] as f64;
            if !a.is_finite() {
                return Ok(None);
            }
        }
        Ok(Some(
            (h[0] * (1. - u) + h[1] * u) * (1. - v) + (h[2] * (1. - u) + h[3] * u) * v,
        ))
    }
    /// The tiles whose pixels the bilinear sample of a point reads.
    fn needed(&self, frac: P, into: &mut BTreeSet<Q>) {
        self.needed_after(frac, into, &mut [None; 4]);
    }
    /// As `needed`, a tile given just before by the same corner not added again.
    fn needed_after(&self, frac: P, into: &mut BTreeSet<Q>, last: &mut [Option<Q>; 4]) {
        let [x, y] = frac.map(|x| x * 2f64.powi(self.zoom) * self.px as f64 - 0.5);
        let [i, j] = [x.floor() as i32, y.floor() as i32];
        for (k, seen) in last.iter_mut().enumerate() {
            let tile = owner([i + k as i32 % 2, j + k as i32 / 2], self.px);
            if *seen != Some(tile) {
                into.insert(tile);
                *seen = Some(tile);
            }
        }
    }
}
/// The reference's figures of a bake's sampling (`citybake.terrain.sample_points` and its
/// terrain report): per level the points it gave a height (None for a level no point
/// reached) and the elevation tiles it decoded, the most tiles of one level held at once,
/// the anchors' points, the chunks and the borders of two tiles compared.
struct Sampling {
    names: Vec<String>,
    by_level: Vec<Option<usize>>,
    decoded: Vec<usize>,
    held: usize,
    around: usize,
    chunks: usize,
    borders: usize,
}
impl Sampling {
    fn new(levels: &[Level]) -> Self {
        Self {
            names: levels.iter().map(|l| l.name.clone()).collect(),
            by_level: vec![None; levels.len()],
            decoded: vec![0; levels.len()],
            held: 0,
            around: 0,
            chunks: 0,
            borders: 0,
        }
    }
    /// One sampling of the points as the reference does it: level by level, finest first,
    /// while points remain, every tile their pixels read decoded where it is stored; the
    /// points found counted by level when `count`. None where a level asked over the whole
    /// region lacks a tile they read (the reference stops that sampling there), else the most
    /// tiles of one level. Each point comes with the level that gave it a height when the
    /// bake sampled it already (`NONE` for none), else with `UNKNOWN`, and is sampled here.
    fn sample(
        &mut self,
        levels: &mut [Level],
        mut open: Vec<(P, u8)>,
        count: bool,
    ) -> Result<Option<usize>> {
        let mut held = 0;
        for (n, l) in levels.iter_mut().enumerate() {
            if open.is_empty() {
                break;
            }
            // the tiles the open points read, gathered over parts of the points at once
            let level: &Level = l;
            let gather = |part: &[(P, u8)]| {
                let mut found = BTreeSet::new();
                let mut last = [None; 4];
                for &(f, _) in part {
                    level.needed_after(f, &mut found, &mut last);
                }
                found
            };
            let needed = if open.len() > 1 << 16 {
                use rayon::prelude::*;
                open.par_chunks(1 << 16)
                    .map(gather)
                    .reduce(BTreeSet::new, |mut a, b| {
                        a.extend(b);
                        a
                    })
            } else {
                gather(&open)
            };
            if l.strict && needed.iter().any(|t| !l.files.contains_key(t)) {
                return Ok(None);
            }
            let stored = needed
                .iter()
                .filter(|t| matches!(l.files.get(*t), Some(Some(_))))
                .count();
            self.decoded[n] += stored;
            held = held.max(stored);
            // the points this level gives a height leave; the others go on to the next
            let before = open.len();
            let mut failed = None;
            open.retain(|&(f, at)| {
                let here = if at == UNKNOWN {
                    match l.sample(f) {
                        Ok(v) => v.is_some(),
                        Err(e) => {
                            failed.get_or_insert(e);
                            false
                        }
                    }
                } else {
                    usize::from(at) == n
                };
                !here
            });
            if let Some(e) = failed {
                return Err(e);
            }
            if count {
                *self.by_level[n].get_or_insert(0) += before - open.len();
            }
        }
        Ok(Some(held))
    }
    fn add(&mut self, other: &Self) {
        for (a, b) in self.by_level.iter_mut().zip(&other.by_level) {
            if let Some(n) = b {
                *a.get_or_insert(0) += n;
            }
        }
        for (a, b) in self.decoded.iter_mut().zip(&other.decoded) {
            *a += b;
        }
        self.held = self.held.max(other.held);
        self.around += other.around;
        self.chunks += other.chunks;
        self.borders += other.borders;
    }
}
/// A point the bake has not sampled yet, and one no level gave a height.
const UNKNOWN: u8 = u8::MAX;
const NONE: u8 = u8::MAX - 1;
/// A terrain report as the reference writes it (`citybake_cli.terrain_bake`), from the
/// bake's own report `r`, its sampling figures and the settings of the terrain and the
/// tiles.
fn written_report(
    r: &Value,
    f: &Sampling,
    terrain: &Value,
    s: &Value,
    unit: f64,
    low: i32,
    high: i32,
) -> Value {
    let round = analysis::round;
    let mut by_source = serde_json::Map::new();
    for (k, v) in r["points_by_source"].as_object().into_iter().flatten() {
        if k != "none" {
            by_source.insert(k.clone(), v.clone());
        }
    }
    let by_level: serde_json::Map<String, Value> = f
        .names
        .iter()
        .zip(&f.by_level)
        .filter_map(|(n, v)| v.map(|v| (n.clone(), json!(v))))
        .collect();
    let decoded: serde_json::Map<String, Value> = f
        .names
        .iter()
        .zip(&f.decoded)
        .map(|(n, v)| (n.clone(), json!(v)))
        .collect();
    let metres = |v: i32, none: i32| (v != none).then(|| round(v as f64 * unit, 2));
    let tiles = &r["sizes"]["tiles"];
    let t = &s["tiles"];
    json!({
        "area": r["area"], "mode": r["mode"], "provider": r["provider"], "tool": r["tool"],
        "settings": {
            "terrain": {
                "grid": terrain["grid"],
                "requests": terrain["requests"],
                "providers": terrain["providers"],
            },
            "tiles": {"mode": t["mode"], "size_m": t["size_m"], "margin_m": t["margin_m"], "chunk": t["chunk"]},
        },
        "tiles": r["tiles"],
        "chunks": f.chunks,
        "points": {
            "total": r["points"],
            "by_source": by_source,
            "without_data": r["points_by_source"]["none"],
            "by_level": by_level,
            "around_anchors": f.around,
        },
        "anchor_cells_without_terrain": r["anchor_cells_without_terrain"],
        "tiles_brought_up_to_date": r["tiles_brought_up_to_date"],
        "heights_m": {"lowest": metres(low, i32::MAX), "highest": metres(high, i32::MIN)},
        "finer_than_data": r["finer_than_data"],
        "elevation_tiles": {"decoded": decoded, "held_at_most": f.held},
        "bytes": {
            "total": r["sizes"]["file_bytes"],
            "smallest": tiles["smallest_bytes"],
            "median": tiles["median_bytes"],
            "largest": tiles["largest_bytes"],
        },
        "borders_compared": f.borders,
        "total_seconds": r["total_seconds"],
        "memory": r["memory"],
    })
}
struct Fetch {
    levels: Vec<Level>,
    sources: Vec<Value>,
    // Finest source and all entries to credit in each zoom-12 cell.
    coverage: HashMap<Q, (i8, u128)>,
    listed: u128,
    /// The level the last point sampled with a source took its height from.
    last: usize,
    /// The last point sampled: its position in the tiles' frame and the level that gave
    /// it a height, with a source or without, None where none did.
    found: (P, Option<usize>),
    /// The four points of the last anchor cell sampled, each with the level that gave it
    /// a height (`UNKNOWN` where the cell's sampling stopped before it).
    corners: Vec<(P, u8)>,
}
fn table_entry<'a>(key: &str, table: &'a Value) -> Option<(&'a String, &'a Value)> {
    table["sources"]
        .as_object()
        .unwrap()
        .iter()
        .filter(|(k, _)| {
            k.as_str() == key
                || k.strip_suffix('*')
                    .is_some_and(|prefix| key.starts_with(prefix))
        })
        .min_by_key(|(k, _)| SOURCES.find(&format!("[sources.\"{k}\"]")))
}
fn source(key: &str, m: &Value, table: &Value) -> (usize, Value) {
    let listing = &m["coverage"]["sources"][key];
    let entry = table_entry(key, table);
    if let Some((name, e)) = entry {
        let mut v = json!({"key":key});
        for k in [
            "name",
            "producer",
            "kind",
            "resolution_m",
            "datum",
            "licence",
            "credit",
        ] {
            v[k] = e[k].clone();
        }
        if v["resolution_m"].is_null() {
            v["resolution_m"] = listing["resolution"].clone();
        }
        return (
            SOURCES
                .find(&format!("[sources.\"{name}\"]"))
                .unwrap_or(usize::MAX),
            v,
        );
    }
    let name = listing["name"].as_str().unwrap_or(key);
    let producer = listing["producer"]
        .as_str()
        .or(m["provider"]["name"].as_str())
        .unwrap_or("provider");
    let licence = listing["license"]
        .as_str()
        .unwrap_or("not stated by the provider");
    let mut credit = format!("{name} by {producer}");
    if listing["license"].is_string() {
        credit.push_str(&format!(", {licence}"));
    }
    (
        usize::MAX,
        json!({"key":key,"name":name,"producer":producer,"kind":"bare-earth","datum":"not stated by the provider","licence":licence,"credit":credit,"resolution_m":listing["resolution"].as_f64().unwrap_or(0.)}),
    )
}
impl Fetch {
    fn open(folder: &Path, m: &Value, cancel: &AtomicBool) -> Result<Self> {
        let gsi = m["provider"]["name"] == "gsi";
        ensure!(
            gsi || m["provider"]["name"] == "mapterhorn",
            "unknown elevation provider"
        );
        let table: Value = toml::from_str(SOURCES)?;
        let mut specs = vec![];
        let mut keys = BTreeSet::new();
        let tiles = m["tiles"].as_array().context("tiles")?;
        if gsi {
            let provider = m["settings"]["providers"]
                .as_array()
                .context("providers")?
                .iter()
                .find(|p| p["name"] == "gsi")
                .context("GSI")?;
            for l in provider["levels"].as_array().context("levels")? {
                let src = l["source"].as_str().context("source")?;
                keys.insert(src);
                specs.push((
                    l["zoom"].as_i64().context("zoom")?,
                    l["layer"].as_str().context("layer")?,
                    src,
                ));
            }
        } else {
            keys.extend(
                m["coverage"]["sources"]
                    .as_object()
                    .context("missing coverage")?
                    .keys()
                    .map(String::as_str),
            );
            let zooms = tiles
                .iter()
                .filter_map(|t| t["zoom"].as_i64())
                .collect::<BTreeSet<_>>();
            for z in zooms.into_iter().rev() {
                specs.push((z, "", ""));
            }
        }
        let mut entries = keys
            .into_iter()
            .map(|k| source(k, m, &table))
            .collect::<Vec<_>>();
        entries.sort_by_key(|e| e.0);
        ensure!(entries.len() <= 127, "too many sources");
        let sources = entries.into_iter().map(|e| e.1).collect::<Vec<_>>();
        let index = |key: &str| {
            sources
                .iter()
                .position(|e| e["key"] == key)
                .map_or(0, |i| i as i8 + 1)
        };
        let mut levels = vec![];
        let mut coverage = HashMap::new();
        for (zoom, layer, key) in specs {
            ensure!((0..=22).contains(&zoom), "invalid zoom");
            let mut files = HashMap::new();
            for t in tiles
                .iter()
                .chain(m["absent"].as_array().into_iter().flatten())
            {
                if t["zoom"] != zoom || gsi && t["level"] != layer {
                    continue;
                }
                check(cancel)?;
                let path = if let Some(file) = t["file"].as_str() {
                    ensure!(
                        Path::new(file)
                            .components()
                            .all(|c| matches!(c, std::path::Component::Normal(_))),
                        "bad tile path"
                    );
                    let p = folder.join(file);
                    raw::verify(&p, t)?;
                    Some(p)
                } else {
                    None
                };
                files.insert(
                    [
                        t["x"].as_i64().context("x")? as i32,
                        t["y"].as_i64().context("y")? as i32,
                    ],
                    path,
                );
            }
            levels.push(Level {
                name: if gsi {
                    format!("{layer} z{zoom}")
                } else {
                    format!("mapterhorn z{zoom}")
                },
                zoom: zoom as i32,
                source: index(key),
                px: if gsi { 256 } else { 512 },
                strict: gsi || levels.is_empty(),
                files,
                cache: HashMap::new(),
                order: VecDeque::new(),
            });
        }
        if !gsi {
            for (k, v) in m["coverage"]["tiles"]
                .as_object()
                .context("coverage tiles")?
            {
                let fields = k.split('/').collect::<Vec<_>>();
                ensure!(
                    fields.len() == 3 && fields[0] == "12",
                    "invalid coverage key"
                );
                let mut names = v
                    .as_array()
                    .context("source ids")?
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>();
                let res = |k: &str| {
                    m["coverage"]["sources"][k]["resolution"]
                        .as_f64()
                        .unwrap_or(f64::INFINITY)
                };
                names.sort_by(|a, b| res(a).total_cmp(&res(b)).then(a.cmp(b)));
                if let Some(k) = names.first() {
                    let mask = names
                        .iter()
                        .fold(0u128, |bits, n| bits | (1u128 << index(n)));
                    coverage.insert([fields[1].parse()?, fields[2].parse()?], (index(k), mask));
                }
            }
        }
        ensure!(!levels.is_empty(), "no elevation tiles");
        Ok(Self {
            levels,
            sources,
            coverage,
            listed: 0,
            last: 0,
            found: ([0., 0.], None),
            corners: Vec::with_capacity(4),
        })
    }
    /// The tile the reference names when the grid points of a chunk's tiles reach past the
    /// fetch: level by level, finest first, of the tiles the points still without a height
    /// read, the first in (x, y) order that a level asked over the whole region lacks.
    fn first_uncovered(
        &mut self,
        g: &Grid,
        piece: &[Q],
        k: i32,
        cell: f64,
    ) -> Result<Option<NotCovered>> {
        let [lo, hi] = bounds(piece.iter().copied());
        let mut open = vec![];
        for j in lo[1] * k..=(hi[1] + 1) * k {
            for i in lo[0] * k..=(hi[0] + 1) * k {
                open.push(Self::frac(g, [i, j], cell));
            }
        }
        for l in &mut self.levels {
            if open.is_empty() {
                break;
            }
            if l.strict {
                let mut needed = BTreeSet::new();
                for &frac in &open {
                    l.needed(frac, &mut needed);
                }
                if let Some(&tile) = needed.iter().find(|t| !l.files.contains_key(*t)) {
                    return Ok(Some(NotCovered {
                        name: l.name.clone(),
                        zoom: l.zoom,
                        tile,
                    }));
                }
            }
            let mut left = vec![];
            for frac in open {
                if l.sample(frac)?.is_none() {
                    left.push(frac);
                }
            }
            open = left;
        }
        Ok(None)
    }
    fn frac(g: &Grid, p: Q, cell: f64) -> P {
        let [lon, lat] = g.inverse(p.map(|v| v as f64 * cell));
        let lat = lat.clamp(-MAX_LATITUDE, MAX_LATITUDE);
        let (sin, cos) = math::sincos(lat.to_radians());
        [
            (lon + 180.) / 360.,
            (1. - math::asinh(sin / cos) / std::f64::consts::PI) * 0.5,
        ]
    }
    /// Name the sources the zoom-12 tile of a point lists; its finest source, or 0.
    fn list(&mut self, frac: P) -> i8 {
        if !self.coverage.is_empty()
            && let Some(&(source, mask)) =
                self.coverage.get(&frac.map(|v| (v * 4096.).floor() as i32))
        {
            self.listed |= mask;
            return source;
        }
        0
    }
    /// The four points of an anchor cell sampled from the fetch, every point's zoom-12 tile
    /// named first; None when the fetch does not cover one of them.
    fn cell(&mut self, g: &Grid, c: Q, cell: f64, unit: f64) -> Result<Option<[Sample; 4]>> {
        let corners: [Q; 4] =
            std::array::from_fn(|i| [c[0] + (i % 2) as i32, c[1] + (i / 2) as i32]);
        for p in corners {
            self.list(Self::frac(g, p, cell));
        }
        let mut v = [(0, -1); 4];
        // the corners as the report's figures take them: sampled here, else to sample
        self.corners.clear();
        for p in corners {
            self.corners.push((Self::frac(g, p, cell), UNKNOWN));
        }
        for (n, (z, p)) in v.iter_mut().zip(corners).enumerate() {
            match self.sample(g, p, cell, unit) {
                Ok(sample) => *z = sample,
                Err(e) if e.is::<NotCovered>() => return Ok(None),
                Err(e) => return Err(e),
            }
            self.corners[n].1 = self.found.1.map_or(NONE, |n| n as u8);
        }
        Ok(Some(v))
    }
    fn sample(&mut self, g: &Grid, p: Q, cell: f64, unit: f64) -> Result<Sample> {
        let frac = Self::frac(g, p, cell);
        self.found = (frac, None);
        let finest = self.list(frac);
        for (n, l) in self.levels.iter_mut().enumerate() {
            if let Some(h) = l.sample(frac)? {
                self.found.1 = Some(n);
                let src = if l.source == 0 { finest } else { l.source };
                if src > 0 {
                    ensure!((h / unit).abs() < (1 << 30) as f64, "height overflow");
                    self.last = n;
                    return Ok(((h / unit).round() as i32, src));
                }
                break;
            }
        }
        Ok((0, 0))
    }
}
fn credits(entries: &[Value]) -> String {
    let mut words = vec![];
    for s in entries {
        if let Some(c) = s["credit"].as_str()
            && !words.contains(&c)
        {
            words.push(c);
        }
    }
    words.join("; ")
}
fn anchors(path: &Path, cell: i32) -> Result<Vec<Q>> {
    if !path.exists() {
        return Ok(vec![]);
    }
    let (h, reader) = codec::inspect(fs::read(path)?.into())?;
    let Some(values) = h["cut_anchors"].as_array() else {
        return Ok(vec![]);
    };
    let (triples, remainder) = values.as_chunks::<3>();
    ensure!(remainder.is_empty(), "bad anchor length");
    let mut a = triples.iter();
    let mut out = vec![];
    let groups = h["row_groups"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .filter_map(|(i, r)| (r["layer"] == 2).then_some(i))
        .collect();
    for b in reader.with_row_groups(groups).build()? {
        let b = b?;
        for i in 0..b.num_rows() {
            let r = codec::decode(&b, i)?;
            for side in 0..2 {
                if r.cuts[side] == 0 || r.zs.is_empty() || r.z(side * (r.zs.len() - 1)) == 0 {
                    continue;
                }
                let v = a.next().context("missing anchor")?;
                if v[0] == -1 {
                    continue;
                }
                let [x, y] = if side == 0 {
                    r.parts[0].pts[0]
                } else {
                    r.points().last().unwrap()
                };
                out.push(owner(
                    [x + num(&v[1])? as i32, y + num(&v[2])? as i32],
                    cell,
                ));
            }
        }
    }
    ensure!(a.next().is_none(), "extra anchors");
    Ok(out)
}

/// A terrain tile's header and its grid points, sources as the header's numbers.
fn read_tile(bytes: Vec<u8>) -> Result<(Value, Raster)> {
    let (h, reader) = codec::inspect(bytes.into())?;
    ensure!(h["format"] == "cityterrain", "expected terrain file");
    let n = num(&h["points_x"])? as usize;
    ensure!(n >= 2 && h["points_y"] == n, "expected a terrain tile");
    let origin: Q = serde_json::from_value(h["first_point"].clone())?;
    let mut raster = Raster {
        origin,
        w: n,
        h: n,
        heights: vec![0; n * n],
        sources: vec![-1; n * n],
    };
    let count = h["sources"].as_array().context("sources")?.len();
    let index = (0..=count as i8).collect::<Vec<_>>();
    let b = reader.build()?.next().context("empty terrain")??;
    merge_samples(&mut raster, &b, origin, n as i32 - 1, &index)?;
    Ok((h, raster))
}

/// The four grid points of an anchor cell, in the order (i, j), (i + 1, j), (i, j + 1),
/// (i + 1, j + 1): heights in height units and the header entries of their sources without
/// `points` (None for a point without data). None for a cell whose terrain is not baked.
type CellPoints = Option<[(i32, Option<Value>); 4]>;

fn entry_without_points(v: &Value) -> Value {
    let mut e = v.clone();
    if let Some(o) = e.as_object_mut() {
        o.remove("points");
    }
    e
}

/// The grid points around anchor cells as the terrain tiles of a strip folder hold them:
/// those of the tile whose closed square holds the cell, from `fresh` when this bake wrote
/// it, else the folder's file.
pub(crate) struct Held {
    folder: PathBuf,
    k: i32,
    fresh: HashMap<Q, PathBuf>,
    read: HashMap<Q, Option<std::rc::Rc<(Value, Raster)>>>,
}
impl Held {
    pub(crate) fn new(folder: PathBuf, k: i32, fresh: HashMap<Q, PathBuf>) -> Self {
        Self {
            folder,
            k,
            fresh,
            read: HashMap::new(),
        }
    }
    fn holder(&self, cell: Q) -> Q {
        owner(cell, self.k)
    }
    /// A cell's four points, or None when no terrain tile holds them.
    fn points(&mut self, cell: Q) -> Result<CellPoints> {
        let t = self.holder(cell);
        if !self.read.contains_key(&t) {
            let path = self
                .fresh
                .get(&t)
                .cloned()
                .unwrap_or_else(|| self.folder.join(stem(t)).with_extension("terrain.parquet"));
            let tile = if path.is_file() {
                let bytes = fs::read(&path)?;
                Some(std::rc::Rc::new(read_tile(bytes).with_context(|| {
                    format!("cannot read the terrain tile {}", path.display())
                })?))
            } else {
                None
            };
            self.read.insert(t, tile);
        }
        let Some(tile) = self.read[&t].clone() else {
            return Ok(None);
        };
        let (h, r) = &*tile;
        let listed = h["sources"].as_array().context("sources")?;
        let mut out: [(i32, Option<Value>); 4] = Default::default();
        for (n, o) in out.iter_mut().enumerate() {
            let p = [cell[0] + (n % 2) as i32, cell[1] + (n / 2) as i32];
            let at = (p[1] - r.origin[1]) as usize * r.w + (p[0] - r.origin[0]) as usize;
            let s = r.sources[at];
            *o = (
                r.heights[at],
                (s > 0)
                    .then(|| listed.get(s as usize - 1).map(entry_without_points))
                    .flatten(),
            );
            ensure!(s <= 0 || o.1.is_some(), "bad terrain source");
        }
        Ok(Some(out))
    }
}

/// The anchor points a terrain header holds, by cell, the first for a cell.
fn header_points(h: &Value) -> Result<HashMap<Q, CellPoints>> {
    let mut out = HashMap::new();
    let Some(cells) = h["anchor_cells"].as_array() else {
        return Ok(out);
    };
    let hs = h["anchor_heights"].as_array().context("anchor heights")?;
    let src = h["anchor_sources"].as_array().context("anchor sources")?;
    let listed = h["sources"].as_array().context("sources")?;
    ensure!(
        cells.len().is_multiple_of(2) && hs.len() == cells.len() * 2 && src.len() == hs.len(),
        "bad terrain anchors"
    );
    for (n, c) in cells.as_chunks::<2>().0.iter().enumerate() {
        let cell = [num(&c[0])? as i32, num(&c[1])? as i32];
        if num(&src[4 * n])? < 0. {
            out.entry(cell).or_insert(None);
            continue;
        }
        let mut points: [(i32, Option<Value>); 4] = Default::default();
        for (m, p) in points.iter_mut().enumerate() {
            let s = num(&src[4 * n + m])? as usize;
            *p = (
                num(&hs[4 * n + m])? as i32,
                if s == 0 {
                    None
                } else {
                    Some(entry_without_points(
                        listed.get(s - 1).context("bad anchor source")?,
                    ))
                },
            );
        }
        out.entry(cell).or_insert(Some(points));
    }
    Ok(out)
}

/// The header fields that make a terrain tile answer its city tile's anchor cells (`cells`,
/// in the order of its `cut_anchors`), None when it already does; and the cells no terrain
/// tile holds. A cell keeps the points the header holds for it, unless `retake` asks for it
/// or its terrain was not baked; else it takes those of the tile holding it, else four points
/// of source −1 at height 0. A source only the new points name is listed after the header's,
/// with `points` 0, so that the tile's sources keep their numbers.
pub(crate) fn anchor_changes(
    h: &Value,
    cells: &[Q],
    held: &mut Held,
    retake: impl Fn(Q) -> bool,
) -> Result<(Option<Value>, Vec<Q>)> {
    let old = header_points(h)?;
    let mut sources = h["sources"].as_array().context("sources")?.clone();
    let count = sources.len();
    let mut keys = sources.iter().map(|s| s["key"].clone()).collect::<Vec<_>>();
    let mut taken = HashMap::<Q, CellPoints>::new();
    let mut missing = vec![];
    let (mut heights, mut numbers) = (vec![], vec![]);
    for &cell in cells {
        if let std::collections::hash_map::Entry::Vacant(slot) = taken.entry(cell) {
            let got = match old.get(&cell) {
                Some(Some(points)) if !retake(cell) => Some(points.clone()),
                _ => {
                    let got = held.points(cell)?;
                    if got.is_none() {
                        missing.push(cell);
                    }
                    got
                }
            };
            slot.insert(got);
        }
        let Some(points) = &taken[&cell] else {
            heights.extend([0; 4]);
            numbers.extend([-1; 4]);
            continue;
        };
        for (height, entry) in points {
            heights.push(*height);
            let Some(entry) = entry else {
                numbers.push(0);
                continue;
            };
            let at = match keys.iter().position(|k| *k == entry["key"]) {
                Some(at) => at,
                None => {
                    let mut e = entry.clone();
                    e["points"] = json!(0);
                    sources.push(e);
                    keys.push(entry["key"].clone());
                    keys.len() - 1
                }
            };
            numbers.push(at as i32 + 1);
        }
    }
    let flat = cells.iter().flatten().copied().collect::<Vec<_>>();
    let new = [
        ("anchor_cells", json!(flat)),
        ("anchor_heights", json!(heights)),
        ("anchor_sources", json!(numbers)),
    ]
    .map(|(k, v)| (k, if flat.is_empty() { Value::Null } else { v }));
    if sources.len() == count && new.iter().all(|(k, v)| h[*k] == *v) {
        return Ok((None, missing));
    }
    let mut changes = json!({"sources":sources,"attribution":credits(&sources)});
    for (k, v) in new {
        changes[k] = v;
    }
    Ok((Some(changes), missing))
}

/// A terrain tile's bytes with header fields set (null leaves a field out), only its footer
/// written again.
pub(crate) fn rewritten(path: &Path, data: Vec<u8>, changes: &Value) -> Result<Vec<u8>> {
    let changes = changes.as_object().context("changes")?;
    let new = codec::rewrite_header(data.clone(), "cityterrain", |h| {
        let o = h.as_object_mut().context("invalid header")?;
        for (k, v) in changes {
            if v.is_null() {
                o.remove(k);
            } else {
                o.insert(k.clone(), v.clone());
            }
        }
        Ok(())
    })
    .with_context(|| {
        format!(
            "terrain tile {}: its anchors cannot be written",
            path.display()
        )
    })?
    .unwrap_or(data);
    read_tile(new.clone()).with_context(|| {
        format!(
            "terrain tile {}: its anchors cannot be written",
            path.display()
        )
    })?;
    Ok(new)
}

/// The last step of a city bake in a strip: the terrain tile beside each city tile in
/// `stage` (those the bake wrote or rewrote), where the strip folder holds one that no
/// longer answers that city tile's anchors, its header alone written again into `stage`.
/// Returns the new headers.
pub(crate) fn answer_city_tiles(strip: &Path, stage: &Path, unit: f64) -> Result<Vec<Value>> {
    let mut written = vec![];
    let mut held: Option<Held> = None;
    let mut tiles = vec![];
    for e in fs::read_dir(stage)? {
        let p = e?.path();
        if let Some(t) = tile_coordinates(&p, ".city.parquet") {
            tiles.push(t);
        }
    }
    tiles.sort_by_key(|t| (t[1], t[0]));
    for t in tiles {
        let name = stem(t);
        let path = strip.join(&name).with_extension("terrain.parquet");
        if !path.is_file() {
            continue;
        }
        let data = fs::read(&path)?;
        let h = codec::file_header(&data, "cityterrain")?;
        let cell_m = num(&h["cell_m"])?;
        let held = held.get_or_insert_with(|| {
            let size = num(&h["tile"]["size_m"]).unwrap_or(0.);
            Held::new(
                strip.to_owned(),
                (size / cell_m).round() as i32,
                HashMap::new(),
            )
        });
        let cells = anchors(
            &stage.join(&name).with_extension("city.parquet"),
            (cell_m / unit).round() as i32,
        )?;
        let (Some(changes), _) = anchor_changes(&h, &cells, held, |_| false)? else {
            continue;
        };
        let new = rewritten(&path, data, &changes)?;
        written.push(codec::file_header(&new, "cityterrain")?);
        fs::write(stage.join(&name).with_extension("terrain.parquet"), new)?;
    }
    Ok(written)
}

/// After a city bake rewrote headers of terrain tiles of the grid (`headers`): when one
/// lists a source that the terrain part of the grid's `set.json` lacks, the source joins the
/// part, with its credit line, and the grid's terrain notice is written again into `out`.
pub(crate) fn sources_after_headers(
    info: &mut Value,
    headers: &[Value],
    out: &Path,
    g: &Grid,
    config: &Value,
) -> Result<()> {
    if info["terrain"].is_null() {
        return Ok(());
    }
    let mut known = info["terrain"]["sources"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut grew = false;
    for h in headers {
        for s in h["sources"].as_array().context("sources")? {
            if !known.iter().any(|k| k["key"] == s["key"]) {
                known.push(entry_without_points(s));
                grew = true;
            }
        }
    }
    if !grew {
        return Ok(());
    }
    ordered(&mut known)?;
    info["terrain"]["attribution"] = json!(credits(&known));
    info["terrain"]["sources"] = Value::Array(known);
    fs::write(
        out.join("terrain.NOTICE.txt"),
        TerrainNotice {
            name: "",
            grid: g,
            bounds: &Value::Null,
            part: &info["terrain"],
            config,
            counts: &Value::Null,
            total: 0,
            outside: None,
        }
        .text()?,
    )?;
    Ok(())
}

/// Sources in the order of the table of credits, then by key.
fn ordered(sources: &mut [Value]) -> Result<()> {
    let table: Value = toml::from_str(SOURCES)?;
    sources.sort_by_cached_key(|v| {
        let k = v["key"].as_str().unwrap_or_default();
        (source(k, &Value::Null, &table).0, k.to_owned())
    });
    Ok(())
}
struct Raster {
    origin: Q,
    w: usize,
    h: usize,
    heights: Vec<i32>,
    // -1 marks a gap in a sparse join. Zero is a real sample with no provider.
    sources: Vec<i8>,
}
impl Raster {
    fn merge(&mut self, at: usize, (height, source): Sample) -> Result<()> {
        ensure!(
            self.sources[at] < 0 || (self.heights[at], self.sources[at]) == (height, source),
            "terrain seam mismatch"
        );
        self.heights[at] = height;
        self.sources[at] = source;
        Ok(())
    }

    fn encode(
        &self,
        mut h: Value,
        sources: &[Value],
        level: i32,
        extra: &[(Q, [Sample; 4])],
        listed: u128,
    ) -> Result<Vec<u8>> {
        let tile = h["tile"].is_object();
        let mut counts = vec![0; sources.len() + 1];
        for &src in &self.sources {
            counts[src.max(0) as usize] += 1;
        }
        let index = source_table(&mut h, sources, &counts, extra, listed)?;
        let (k, first, last) = grid_fields(&mut h, (self.origin, self.w, self.h), level)?;
        let [_, y0] = self.origin;
        let y1 = y0 + self.h as i32 - 1;
        let schema = codec::terrain_schema();
        let mut enc = codec::Encoder::new(schema.clone(), level)?;
        let mut block = 0;
        for j in first[1]..=last[1] {
            let rows = if tile {
                (y0, y1)
            } else {
                band_rows(j, k, y0, y1)
            };
            self.push_band(
                &mut enc,
                rows,
                (first[0], last[0], tile),
                k,
                &index,
                &mut block,
            )?;
        }
        enc.finish(h, "cityterrain")
    }

    /// The blocks of one block row (its rows of points `ya..=yb`, all held by this raster,
    /// whose origin is the band's first point), blocks `i0..=i1` of `k` points, in order; a
    /// tile is one block of all its points.
    fn push_band(
        &self,
        enc: &mut codec::Encoder,
        (ya, yb): (i32, i32),
        (i0, i1, tile): (i32, i32, bool),
        k: i32,
        index: &[i8],
        block: &mut i32,
    ) -> Result<()> {
        let schema = codec::terrain_schema();
        let [x0, oy] = self.origin;
        let x1 = x0 + self.w as i32 - 1;
        for i in i0..=i1 {
            let mut heights = ListBuilder::new(Int32Builder::new()).with_field(Field::new(
                "element",
                D::Int32,
                false,
            ));
            let mut names = ListBuilder::new(Int8Builder::new()).with_field(Field::new(
                "element",
                D::Int8,
                false,
            ));
            let mut prev = 0;
            let start = if tile { x0 } else { (i * k).max(x0) };
            let end = if tile { x1 } else { ((i + 1) * k - 1).min(x1) };
            for y in ya..=yb {
                let mut left = prev;
                for x in start..=end {
                    let at = (y - oy) as usize * self.w + (x - x0) as usize;
                    let v = self.heights[at];
                    let src = self.sources[at].max(0);
                    if x == start {
                        prev = v;
                    }
                    heights.values().append_value(v - left);
                    left = v;
                    names.values().append_value(index[src as usize]);
                }
            }
            heights.append(true);
            names.append(true);
            enc.push(
                RecordBatch::try_new(
                    schema.clone(),
                    vec![
                        Arc::new(Int32Array::from(vec![*block])),
                        Arc::new(heights.finish()),
                        Arc::new(names.finish()),
                    ],
                )?,
                *block,
                None,
            )?;
            *block += 1;
        }
        Ok(())
    }
}

/// The sources of a terrain file into its header (`h`), each with its count of points
/// (`counts`, by position in `sources` plus one), in the table's order for a joined file: those
/// with points, used by an anchor or `listed` (a bit per position plus one); the index of each
/// position in that list.
fn source_table(
    h: &mut Value,
    sources: &[Value],
    counts: &[usize],
    extra: &[(Q, [Sample; 4])],
    listed: u128,
) -> Result<Vec<i8>> {
    let tile = h["tile"].is_object();
    let mut table = vec![];
    let mut index = vec![0i8; counts.len()];
    let mut order = (0..sources.len()).collect::<Vec<_>>();
    if !tile {
        let definitions: Value = toml::from_str(SOURCES)?;
        order.sort_by_cached_key(|&i| {
            let key = sources[i]["key"].as_str().unwrap_or("");
            (source(key, &Value::Null, &definitions).0, key.to_string())
        });
    }
    for i in order {
        let s = &sources[i];
        if listed & (1u128 << (i + 1)) != 0
            || counts[i + 1] > 0
            || extra
                .iter()
                .any(|(_, p)| p.iter().any(|a| a.1 == i as i8 + 1))
        {
            let mut entry = s.clone();
            entry["points"] = json!(counts[i + 1]);
            table.push(entry);
            index[i + 1] = table.len() as i8;
        }
    }
    h["attribution"] = json!(credits(&table));
    h["sources"] = Value::Array(table);
    if !extra.is_empty() {
        h["anchor_cells"] = json!(extra.iter().flat_map(|x| x.0).collect::<Vec<_>>());
        h["anchor_heights"] = json!(
            extra
                .iter()
                .flat_map(|x| x.1.map(|v| v.0))
                .collect::<Vec<_>>()
        );
        h["anchor_sources"] = json!(
            extra
                .iter()
                .flat_map(|x| x.1.map(|v| if v.1 < 0 { -1 } else { index[v.1 as usize] }))
                .collect::<Vec<_>>()
        );
    }
    Ok(index)
}

/// The grid fields of a terrain file of `w` by `h` points from `origin` into its header; the
/// points of a block's edge and the first and last block.
fn grid_fields(
    v: &mut Value,
    (origin, w, h): (Q, usize, usize),
    level: i32,
) -> Result<(i32, Q, Q)> {
    let tile = v["tile"].is_object();
    v["points_x"] = json!(w);
    v["points_y"] = json!(h);
    v["first_point"] = json!(origin);
    v["settings"]["zstd_level"] = json!(level);
    let k = (num(&v["block_m"])? / num(&v["cell_m"])?).round() as i32;
    ensure!(k > 0, "zero block size");
    let last_point = [origin[0] + w as i32 - 1, origin[1] + h as i32 - 1];
    let first = owner(origin, k);
    let last = if tile { first } else { owner(last_point, k) };
    v["block_min"] = json!(first);
    v["blocks_x"] = json!(last[0] - first[0] + 1);
    Ok((k, first, last))
}

/// The rows of points of block row `j` of `k` points, within the raster's rows `y0..=y1`.
fn band_rows(j: i32, k: i32, y0: i32, y1: i32) -> (i32, i32) {
    ((j * k).max(y0), ((j + 1) * k - 1).min(y1))
}

/// The terrain settings file as read.
fn terrain_file(args: &Args) -> Result<Value> {
    let file = if args.command == "bake-terrain" {
        &args.settings
    } else {
        &args.terrain_settings
    };
    read_toml(file.as_deref().unwrap_or(Path::new("terrain.toml")))
}
fn config(args: &Args) -> Result<Value> {
    let mut t = terrain_file(args)?;
    let s = &mut t["grid"];
    for k in ["cell_m", "height_unit_m", "block_m"] {
        let value = num(&s[k])?;
        ensure!(value > 0., "bad terrain {k}");
        s[k] = json!(value);
    }
    ensure!(
        s["zstd_level"]
            .as_i64()
            .is_some_and(|z| (1..=19).contains(&z)),
        "invalid zstd level"
    );
    Ok(s.clone())
}
struct TerrainNotice<'a> {
    name: &'a str,
    grid: &'a Grid,
    bounds: &'a Value,
    part: &'a Value,
    config: &'a Value,
    counts: &'a Value,
    total: usize,
    outside: Option<usize>,
}
impl TerrainNotice<'_> {
    fn text(&self) -> Result<String> {
        use std::fmt::Write;
        let Self {
            name,
            grid,
            bounds,
            part,
            config,
            counts,
            total,
            outside,
        } = *self;
        let global = grid.strip.is_some() && outside.is_none();
        let title = if global {
            "the terrain tiles of the grid".into()
        } else if outside.is_some() {
            format!("{name}.terrain.parquet")
        } else {
            format!("the terrain tiles of {name}")
        };
        let mut text = format!(
            "NOTICE for {title}

These files hold ground heights only, taken from the elevation sources below; they
hold no Overture or OpenStreetMap data. Each source keeps its own licence. Hand them
on with this notice next to them.

Credit line:
{}

{}
",
            web::string(&part["attribution"])?,
            if global {
                "Sources of the terrain tiles of the grid:"
            } else {
                "Sources, with the grid points each one gave (each point counted once):"
            }
        );
        let table: Value = toml::from_str(SOURCES)?;
        let mut dated = false;
        for src in part["sources"].as_array().context("sources")? {
            let key = web::string(&src["key"])?;
            let fields = |k: &str| src[k].as_str().unwrap_or_default();
            writeln!(
                text,
                "- {key}: {} ({})\n  licence: {}",
                fields("name"),
                fields("producer"),
                fields("licence")
            )?;
            write!(
                text,
                "  kind: {}; datum: {}",
                fields("kind"),
                fields("datum")
            )?;
            if !global {
                write!(text, "; points: {}", counts[key].as_u64().unwrap_or(0))?;
            }
            writeln!(text, "\n  credit: {}", fields("credit"))?;
            let Some((_, entry)) = table_entry(key, &table) else {
                writeln!(
                    text,
                    "  credited from the provider's listing of its sources; the table of credits has no entry for it"
                )?;
                continue;
            };
            if let Some(d) = entry["duties"].as_str().filter(|s| !s.is_empty()) {
                writeln!(text, "  also: {d}")?;
            }
            write!(text, "  worded after: {}", web::string(&entry["page"])?)?;
            if let Some(date) = entry["read"].as_str() {
                dated = true;
                write!(text, " (read on {date})")?;
            }
            text.push('\n');
        }
        if !global {
            writeln!(
                text,
                "- points without data (height 0): {}\n- points in all: {total}",
                counts["none"].as_u64().unwrap_or(0)
            )?;
            if let Some(n) = outside.filter(|&n| n > 0) {
                writeln!(
                    text,
                    "- points of the joined grid that no tile holds (height 0, no source): {n}"
                )?;
            }
        }
        let p = &part["provider"];
        write!(text, "\nProvider: {}", web::string(&p["name"])?)?;
        if let Some(v) = p["version"].as_str().filter(|v| !v.is_empty()) {
            write!(text, " {v}")?;
        }
        writeln!(text, "\nFetched: {}", web::string(&p["fetched"])?)?;
        let size = canonical::general(grid.size);
        if global {
            writeln!(
                text,
                "Tiles: grid mode, edge {size} m, in the transverse Mercator of the strip of each tile (its header names the system)"
            )?;
        } else if let Some(k) = grid.strip {
            writeln!(
                text,
                "Tiles: grid mode, strip {k}, edge {size} m, in the transverse Mercator of central meridian {} (degrees) on WGS84",
                grid.system()["longitude_of_origin"]
            )?;
        } else {
            writeln!(
                text,
                "Tiles: point mode, edge {size} m, counted from the anchor {}, {} (degrees) in its transverse Mercator on WGS84",
                canonical::float(grid.anchor[0]),
                canonical::float(grid.anchor[1])
            )?;
        }
        writeln!(
            text,
            "Grid: every {} m from the system's origin",
            canonical::general(num(&part["settings"]["cell_m"])?)
        )?;
        if !global && let Some(b) = bounds.as_array() {
            let values = b
                .iter()
                .map(|v| Ok(canonical::float(num(v)?)))
                .collect::<Result<Vec<_>>>()?;
            writeln!(
                text,
                "Box of area {name} (west, south, east, north, degrees): {}",
                values.join(", ")
            )?;
        }
        writeln!(
            text,
            "\nHow these files were made:
- tool: citybake {}; its source: {}
- settings: {}
- credits worded after the pages above, read on {}{}",
            env!("CARGO_PKG_VERSION"),
            notice::tool_source(config),
            canonical::header(&part["settings"])?,
            web::string(&table["read"])?,
            if dated {
                ", or on the date a source gives"
            } else {
                ""
            }
        )?;
        Ok(text)
    }
}
/// Stop, as the reference does, when the area has neither city tiles nor a joined city file in
/// the output folder: the terrain bake takes the anchors of the city files.
fn city_files(root: &Path, name: &str, grids: &[(Grid, Vec<Q>)]) -> Result<()> {
    if root.join(format!("{name}.city.parquet")).is_file() {
        return Ok(());
    }
    for (g, ts) in grids {
        let dir = folder(root, name, g).join(g.folder());
        if ts
            .iter()
            .any(|&t| dir.join(stem(t)).with_extension("city.parquet").is_file())
        {
            return Ok(());
        }
    }
    Err(Stop(format!(
        "area {name}: no city tiles and no joined city file in {}; the terrain bake takes the anchors of the city files: run `citybake-rs bake {name}` first",
        root.display()
    ))
    .into())
}
/// A value as Python's `repr` writes it in the reference's messages.
fn repr(v: &Value) -> String {
    match v {
        Value::Null => "None".into(),
        Value::Bool(b) => if *b { "True" } else { "False" }.into(),
        Value::String(s) => {
            let q = if s.contains('\'') && !s.contains('"') {
                '"'
            } else {
                '\''
            };
            let mut out = String::from(q);
            for c in s.chars() {
                match c {
                    '\\' => out.push_str("\\\\"),
                    '\n' => out.push_str("\\n"),
                    '\r' => out.push_str("\\r"),
                    '\t' => out.push_str("\\t"),
                    c if c == q => {
                        out.push('\\');
                        out.push(c)
                    }
                    c => out.push(c),
                }
            }
            out.push(q);
            out
        }
        other => canonical::header(other).unwrap_or_default(),
    }
}
/// Stop, with the reference's message, when the grid already holds terrain tiles made
/// otherwise: by another fetch, spacing, height unit, settings or tool, in that order.
fn check_identity(home: &Path, part: &Value, mine: &[(&str, Value)]) -> Result<()> {
    let only = "the grid holds terrain tiles of one fetch, settings and tool only";
    for (name, value) in mine {
        let held = &part[*name];
        if held == value {
            continue;
        }
        if *name == "provider" && held.is_object() {
            for (sub, what) in [
                ("fetched", "fetch date"),
                ("version", "provider version"),
                ("name", "provider"),
            ] {
                if held[sub] != value[sub] {
                    return Err(Stop(format!(
                        "the folder {} holds terrain tiles with the {what} {}, and this bake has {}; {only}",
                        home.display(),
                        repr(&held[sub]),
                        repr(&value[sub])
                    ))
                    .into());
                }
            }
        }
        let what = match *name {
            "provider" => "provider, provider version or fetch date",
            "cell_m" => "spacing (cell_m)",
            "height_unit_m" => "height unit (height_unit_m)",
            "settings" => "terrain settings",
            _ => "tool version",
        };
        return Err(Stop(format!(
            "the folder {} holds terrain tiles with another {what} ({}, this bake {}); {only}",
            home.display(),
            canonical::header(held)?,
            canonical::header(value)?
        ))
        .into());
    }
    Ok(())
}
/// The latitude of a box between `south` and `north` nearest the equator.
pub fn nearest_equator(south: f64, north: f64) -> f64 {
    if south <= 0. && 0. <= north {
        0.
    } else {
        south.abs().min(north.abs())
    }
}
/// The reference's warning on a spacing finer than the data: what it needs of the fetch and
/// the settings.
struct Finer {
    /// The latitude of the fetched region nearest the equator, where a pixel is largest.
    lat: f64,
    /// The zoom a Mapterhorn fetch asked for: the recorded one, else its finest tiles'.
    held: Option<i64>,
    /// The zoom a Mapterhorn fetch with the current settings would ask for, and its choice.
    now: Option<Value>,
    cell: f64,
}
impl Finer {
    fn new(m: &Value, file: &Value, cell: f64) -> Result<Self> {
        let gsi = m["provider"]["name"] == "gsi";
        let region = m["region"].as_array().filter(|r| r.len() == 4);
        let lat = match region {
            Some(r) => nearest_equator(num(&r[1])?, num(&r[3])?),
            None => 0.,
        };
        let held = if gsi {
            None
        } else if let Some(z) = m["zoom"]["asked"].as_i64() {
            Some(z)
        } else {
            m["tiles"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|t| t["zoom"].as_i64())
                .max()
        };
        let provider = file["providers"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|p| p["name"] == "mapterhorn");
        let now = match provider {
            Some(p)
                if m["provider"]["name"] == "mapterhorn"
                    && m["coverage"].is_object()
                    && region.is_some() =>
            {
                Some(elevation::choose(p, &m["coverage"]["sources"], cell, lat)?.1)
            }
            _ => None,
        };
        Ok(Self {
            lat,
            held,
            now,
            cell,
        })
    }
    /// The report's `finer_than_data`: per source that gave grid points, by key, when its
    /// resolution or the coarsest level a point of it came from is coarser than the spacing.
    fn entries(
        &self,
        levels: &[Level],
        sources: &[Value],
        counts: &[usize],
        found: &[u64],
    ) -> Vec<Value> {
        let mut keys = (0..sources.len())
            .filter(|&i| counts[i + 1] > 0)
            .map(|i| (sources[i]["key"].as_str().unwrap_or_default(), i))
            .collect::<Vec<_>>();
        keys.sort();
        let mut out = vec![];
        for (key, i) in keys {
            let resolution = sources[i]["resolution_m"].as_f64().unwrap_or(0.);
            let pixel = levels
                .iter()
                .enumerate()
                .filter(|(n, _)| found[i + 1] & (1u64 << n) != 0)
                .map(|(_, l)| elevation::pixel(l.zoom as u32, self.lat, l.px as f64))
                .max_by(f64::total_cmp);
            if !(resolution > self.cell || pixel.is_some_and(|p| p > self.cell)) {
                continue;
            }
            let asked = self.now.as_ref().map(|n| n["asked"].as_i64().unwrap_or(0));
            let by_hand = self.now.as_ref().is_some_and(|n| n["set_by_hand"] == true);
            let finer = matches!((asked, self.held), (Some(a), Some(h)) if a > h)
                && pixel.is_some_and(|p| p > resolution);
            let mut entry = json!({"source":key,"resolution_m":resolution,"pixel_m":pixel,
                "points":counts[i + 1],"new_fetch_finer":finer,"zoom_by_hand":by_hand});
            if let Some(now) = &self.now {
                entry["zoom_held"] = json!(self.held);
                entry["zoom_now"] = now["asked"].clone();
                entry["zoom_rule"] = now["rule"].clone();
                entry["source_rule"] = json!(SOURCE_RULE);
            }
            out.push(entry);
        }
        out
    }
    /// One warning line per entry, as the reference prints it.
    fn lines(&self, area: &str, entries: &[Value]) -> Vec<String> {
        let mut out = vec![];
        for e in entries {
            let resolution = e["resolution_m"].as_f64().unwrap_or(0.);
            let pixel = e["pixel_m"].as_f64();
            let tiles = pixel.map_or(String::new(), |p| format!(", tiles of {p:.2} m"));
            let mut line = format!(
                "{area}: {} points from {} ({} m{tiles}) are coarser than grid.cell_m {} m",
                e["points"],
                e["source"].as_str().unwrap_or_default(),
                canonical::general(resolution),
                canonical::general(self.cell)
            );
            let (held, rule) = (e["zoom_held"].as_i64(), e["zoom_rule"].as_i64());
            if e["new_fetch_finer"] == true {
                let hand = if e["zoom_by_hand"] == true {
                    " (set by hand)"
                } else {
                    ""
                };
                line += &format!(
                    "; `citybake-rs fetch-terrain {area} --force` would fetch zoom {}{hand}",
                    e["zoom_now"]
                );
            } else if e["zoom_by_hand"] == true
                && let (Some(held), Some(rule)) = (held, rule)
                && rule > held
                && pixel.is_some_and(|p| p > resolution)
            {
                line += &format!("; zoom {held} is set by hand, the rule gives {rule}");
            }
            out.push(line);
        }
        out
    }
}
pub fn bake(args: &Args, s: &Value, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let clock = std::time::Instant::now();
    let opt = config(args)?;
    let cell = num(&opt["cell_m"])?;
    let unit = num(&opt["height_unit_m"])?;
    let root = args.out();
    // the city files before the fetch, as the reference looks for them
    if args.areas_path().join(format!("{name}.toml")).exists() {
        city_files(&root, name, &grids(&area(args, name, &Value::Null)?, s)?)?;
    }
    let (folder_raw, m) = raw::latest(&args.data_dir.join("raw").join(name).join("terrain"))?;
    let mut fetch = Fetch::open(&folder_raw, &m, cancel)?;
    let definition = area(args, name, &m)?;
    let grids = grids(&definition, s)?;
    city_files(&root, name, &grids)?;
    let g = &grids[0].0;
    let dest = folder(&root, name, g);
    let stage = Stage::new(&root, &format!("{name}.terrain"))
        .with_context(|| format!("terrain bake of {name}"))?;
    let home = folder(&stage.0, name, g);
    let mut info = prior(&dest, g)?;
    let provider = json!({"name":m["provider"]["name"],"version":m["provider"]["version"],"fetched":m["date"]});
    if g.strip.is_some() && !info["terrain"].is_null() {
        let mine = [
            ("provider", provider.clone()),
            ("cell_m", json!(cell)),
            ("height_unit_m", json!(unit)),
            ("settings", opt.clone()),
            ("tool", producer()),
        ];
        check_identity(&dest, &info["terrain"], &mine)?;
    }
    let finer = Finer::new(&m, &terrain_file(args)?, cell)?;
    let chunk = s["tiles"]["chunk"].as_u64().context("tiles.chunk")? as usize;
    let k = (g.size / cell).round() as i32;
    let spacing = (cell / g.unit).round() as i32;
    ensure!(
        (1..=7070).contains(&k)
            && ((k as f64) * cell - g.size).abs() < 1e-8
            && spacing > 0
            && (spacing as f64 * g.unit - cell).abs() < 1e-8,
        "terrain spacing must divide tile and be whole city units"
    );
    let mut all_active = 0u128;
    let mut all_samples = vec![0usize; fetch.sources.len() + 1];
    let mut all_lengths = vec![];
    let mut low = i32::MAX;
    let mut high = i32::MIN;
    let (mut anchors_total, mut anchors_missing) = (0usize, 0usize);
    // the anchor cells no terrain tile holds, the sources only copied points name, and the
    // terrain tiles of other areas brought up to date
    let mut without = BTreeSet::<Q>::new();
    let mut copied_all = vec![];
    let mut refreshed = vec![];
    let mut all_finer = vec![];
    // the settings the report gives and the figures of every grid's sampling
    let terrain_settings = terrain_file(args)?;
    let mut all_figures = Sampling::new(&fetch.levels);
    let make_report = |sources: &[Value],
                       samples: &[usize],
                       lengths: Vec<usize>,
                       min: i32,
                       max: i32,
                       anchors: usize,
                       missing: usize,
                       active: u128| {
        let mut counts = json!({"none":samples[0]});
        let mut entries = vec![];
        for (i, v) in sources.iter().enumerate() {
            if active & (1u128 << (i + 1)) != 0 {
                entries.push(v);
                counts[v["key"].as_str().unwrap()] = json!(samples[i + 1]);
            }
        }
        json!({"area":name,"mode":g.mode(),"provider":provider,"tiles":lengths.len(),"settings":opt,
            "memory":report::memory(),"tool":tool(),"total_seconds":clock.elapsed().as_secs_f64(),
            "points":samples.iter().sum::<usize>(),"points_by_source":counts,"sources":entries,
            "heights_m":{"lowest":min as f64*unit,"highest":max as f64*unit},
            "anchor_cells":anchors,"missing_anchor_cells":missing,
            "sizes":{"file_bytes":lengths.iter().sum::<usize>(),"tiles":report::tile_sizes(lengths,0)}
        })
    };
    let mut obsolete = vec![];
    for (g, ts) in &grids {
        let dir = home.join(g.folder());
        fs::create_dir_all(&dir)?;
        let mut samples = vec![0usize; all_samples.len()];
        let mut lengths = Vec::with_capacity(ts.len());
        let (mut min, mut max) = (i32::MAX, i32::MIN);
        let (mut anchors_count, mut missing) = (0usize, 0usize);
        let mut active = 0u128;
        let present = ts.iter().copied().collect::<BTreeSet<_>>();
        // in a strip, an anchor the fetch does not cover takes its points from the terrain
        // tile of the strip that holds them
        let strip_dir = dest.join(g.folder());
        let mut held = g
            .strip
            .is_some()
            .then(|| Held::new(strip_dir.clone(), k, HashMap::new()));
        // per source, the levels a grid point of it came from (a bit per level)
        let mut found = vec![0u64; all_samples.len()];
        // the reference's figures of the sampling (`citybake.terrain.sample_points`)
        let mut figures = Sampling::new(&fetch.levels);
        figures.borders = ts
            .iter()
            .map(|t| {
                usize::from(present.contains(&[t[0] + 1, t[1]]))
                    + usize::from(present.contains(&[t[0], t[1] + 1]))
            })
            .sum();
        for mut piece in pipeline::chunks(ts, chunk) {
            // the chunks and their tiles in the reference's order
            piece.sort_by_key(|t| (t[1], t[0]));
            figures.chunks += 1;
            let mut chunk_cells = vec![];
            // the four points of every anchor cell of the chunk, as the tiles sampled them
            let mut anchor_points: Vec<(P, u8)> = vec![];
            // the chunk's grid of points, as the reference samples it whole: per point its
            // position and the level that gave it a height, as the tiles' sampling finds them
            let [lo, hi] = bounds(piece.iter().copied());
            let nx = ((hi[0] - lo[0] + 1) * k + 1) as usize;
            let ny = ((hi[1] - lo[1] + 1) * k + 1) as usize;
            let mut points = vec![([0., 0.], UNKNOWN); nx * ny];
            // the sources the fetch lacks that points copied from other terrain tiles name, in
            // the order the chunk's anchors name them: a tile lists those its anchors name in
            // that order
            let mut copied: Vec<Value> = vec![];
            for &t in &piece {
                check(cancel)?;
                // Shared points belong to the greatest (i,j) tile that contains them.
                let [x, y] = t;
                let east = present.contains(&[x + 1, y]);
                let north = present.contains(&[x, y + 1]);
                let ne = present.contains(&[x + 1, y + 1]);
                let se = present.contains(&[x + 1, y - 1]);
                let o = t.map(|i| i * k);
                let w = k as usize + 1;
                fetch.listed = 0;
                let mut raster = Raster {
                    origin: o,
                    w,
                    h: w,
                    heights: Vec::with_capacity(w * w),
                    sources: Vec::with_capacity(w * w),
                };
                for j in 0..=k {
                    check(cancel)?;
                    for i in 0..=k {
                        let v = match fetch.sample(g, [o[0] + i, o[1] + j], cell, unit) {
                            Ok(v) => v,
                            Err(e) => {
                                let Some(here) = e.downcast_ref::<NotCovered>() else {
                                    return Err(e);
                                };
                                // the tile the reference names: of the whole chunk's points
                                let first = fetch.first_uncovered(g, &piece, k, cell)?;
                                return Err(reach(first.as_ref().unwrap_or(here), &folder_raw));
                            }
                        };
                        let (frac, at) = fetch.found;
                        let row = (o[1] + j - lo[1] * k) as usize;
                        points[row * nx + (o[0] + i - lo[0] * k) as usize] =
                            (frac, at.map_or(NONE, |n| n as u8));
                        if v.1 > 0 {
                            found[v.1 as usize] |= 1u64 << fetch.last;
                        }
                        active |= 1u128 << v.1;
                        min = min.min(v.0);
                        max = max.max(v.0);
                        if !(j == k && north || i == k && (east || j == k && ne || j == 0 && se)) {
                            samples[v.1 as usize] += 1;
                        }
                        raster.heights.push(v.0);
                        raster.sources.push(v.1);
                    }
                }
                let cells = anchors(
                    &dest
                        .join(g.folder())
                        .join(stem(t))
                        .with_extension("city.parquet"),
                    spacing,
                )?;
                chunk_cells.extend(cells.iter().copied());
                let mut extra = vec![];
                for pos in cells {
                    let sampled = fetch.cell(g, pos, cell, unit)?;
                    anchor_points.extend(fetch.corners.iter().copied());
                    let v = if let Some(v) = sampled {
                        for z in v {
                            active |= 1u128 << z.1;
                        }
                        v
                    } else if let Some(points) =
                        held.as_mut().map(|h| h.points(pos)).transpose()?.flatten()
                    {
                        // past the fetch: the points of the strip's terrain tile that holds them
                        let mut v = [(0, -1); 4];
                        for (z, (height, entry)) in v.iter_mut().zip(points) {
                            let src = match entry {
                                None => 0,
                                Some(e) => {
                                    if let Some(i) =
                                        fetch.sources.iter().position(|s| s["key"] == e["key"])
                                    {
                                        active |= 1u128 << (i + 1);
                                        i + 1
                                    } else if let Some(i) =
                                        copied.iter().position(|s| s["key"] == e["key"])
                                    {
                                        fetch.sources.len() + i + 1
                                    } else {
                                        copied.push(e);
                                        fetch.sources.len() + copied.len()
                                    }
                                }
                            };
                            ensure!(src < 128, "too many sources");
                            *z = (height, src as i8);
                        }
                        v
                    } else {
                        without.insert(pos);
                        missing += 1;
                        [(0, -1); 4]
                    };
                    anchors_count += 1;
                    extra.push((pos, v));
                }
                let ext = g.extent(t, t, 0.);
                let mut tile = g.tile(t);
                tile.as_object_mut().unwrap().remove("corner");
                let h = json!({"system":g.system(),"tile":tile,"extent_m":ext,"box":g.bbox(ext),"cell_m":cell,"height_unit_m":unit,"block_m":g.size,"provider":provider,"tool":producer(),"settings":{"cell_m":cell,"height_unit_m":unit}});
                let mut listing = fetch.sources.clone();
                for e in &copied {
                    listing.push(e.clone());
                    if !copied_all.iter().any(|c: &Value| c["key"] == e["key"]) {
                        copied_all.push(e.clone());
                    }
                }
                let bytes = raster.encode(
                    h,
                    &listing,
                    opt["zstd_level"].as_i64().unwrap() as i32,
                    &extra,
                    fetch.listed,
                )?;
                active |= fetch.listed;
                lengths.push(bytes.len());
                fs::write(dir.join(stem(t)).with_extension("terrain.parquet"), bytes)?;
            }
            // the chunk's grid points and its anchors' points as the reference samples them;
            // a point of the chunk's rectangle no tile of the area holds sampled here
            for (n, p) in points.iter_mut().enumerate() {
                if p.1 == UNKNOWN {
                    let (i, j) = ((n % nx) as i32, (n / nx) as i32);
                    p.0 = Fetch::frac(g, [lo[0] * k + i, lo[1] * k + j], cell);
                }
            }
            let held_now = figures
                .sample(&mut fetch.levels, points, true)?
                .unwrap_or(0);
            figures.held = figures.held.max(held_now);
            if !chunk_cells.is_empty() {
                figures.around += 4 * chunk_cells.len();
                if figures
                    .sample(&mut fetch.levels, anchor_points.clone(), false)?
                    .is_none()
                {
                    // the reference samples cell by cell when the fetch misses one
                    for cell_points in anchor_points.chunks(4) {
                        figures.sample(&mut fetch.levels, cell_points.to_vec(), false)?;
                    }
                }
            }
        }
        let finer_entries = finer.entries(&fetch.levels, &fetch.sources, &samples, &found);
        all_finer.extend(finer_entries.iter().cloned());
        if g.strip.is_some() {
            // the last step in a strip: the terrain tiles of other areas whose city tile's
            // anchors they no longer answer, or which hold an anchor in a tile this bake
            // wrote, their header alone written again into the stage
            let fresh = ts
                .iter()
                .map(|&t| (t, dir.join(stem(t)).with_extension("terrain.parquet")))
                .collect();
            let mut held = Held::new(strip_dir.clone(), k, fresh);
            let mut others = vec![];
            if strip_dir.is_dir() {
                for e in fs::read_dir(&strip_dir)? {
                    let p = e?.path();
                    if let Some(t) = tile_coordinates(&p, ".terrain.parquet")
                        && !present.contains(&t)
                    {
                        others.push((p.file_name().unwrap().to_owned(), t));
                    }
                }
            }
            others.sort();
            for (file, t) in others {
                check(cancel)?;
                let path = strip_dir.join(&file);
                let cells = anchors(
                    &strip_dir.join(stem(t)).with_extension("city.parquet"),
                    spacing,
                )?;
                // its header from its footer; the whole file only when it is written again
                let (h, _) = codec::file_header_at(&path, "cityterrain")?;
                let (changes, lost) =
                    anchor_changes(&h, &cells, &mut held, |c| present.contains(&owner(c, k)))?;
                without.extend(lost);
                let Some(changes) = changes else {
                    continue;
                };
                let new = rewritten(&path, fs::read(&path)?, &changes)?;
                refreshed.push(codec::file_header(&new, "cityterrain")?);
                fs::write(dir.join(&file), new)?;
            }
        }
        for (sum, n) in all_samples.iter_mut().zip(&samples) {
            *sum += n;
        }
        all_lengths.extend_from_slice(&lengths);
        low = low.min(min);
        high = high.max(max);
        all_active |= active;
        anchors_total += anchors_count;
        anchors_missing += missing;
        // the elevation tiles decoded add up over the grids of the bake, as the reference's
        // one fetch counts them
        all_figures.add(&figures);
        figures.decoded.clone_from(&all_figures.decoded);
        if g.strip.is_some() {
            let mut part = make_report(
                &fetch.sources,
                &samples,
                lengths,
                min,
                max,
                anchors_count,
                missing,
                active,
            );
            part["anchor_cells_without_terrain"] = json!(without.len());
            part["tiles_brought_up_to_date"] = json!(refreshed.len());
            part["finer_than_data"] = json!(finer_entries);
            json_file(
                &dir.join("terrain.report.json"),
                &written_report(&part, &figures, &terrain_settings, s, unit, min, max),
            )?;
        }
        // the reference's warning, once per grid, after its tiles
        for line in finer.lines(name, &finer_entries) {
            eprintln!("citybake-rs: warning: {line}");
        }
    }
    let mut report = make_report(
        &fetch.sources,
        &all_samples,
        all_lengths,
        low,
        high,
        anchors_total,
        anchors_missing,
        all_active,
    );
    report["anchor_cells_without_terrain"] = json!(without.len());
    report["tiles_brought_up_to_date"] = json!(refreshed.len());
    report["finer_than_data"] = json!(all_finer);
    if g.strip.is_none() {
        json_file(
            &home.join("terrain.report.json"),
            &written_report(&report, &all_figures, &terrain_settings, s, unit, low, high),
        )?;
    }
    let mut entries = report["sources"].as_array().unwrap().clone();
    let mut known = copied_all;
    if g.strip.is_some() {
        if let Some(held) = info["terrain"]["sources"].as_array() {
            known.extend(held.iter().cloned());
        }
        for h in &refreshed {
            known.extend(
                h["sources"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(entry_without_points),
            );
        }
    }
    for v in known {
        if !entries.iter().any(|e| e["key"] == v["key"]) {
            entries.push(v);
        }
    }
    ordered(&mut entries)?;
    info["terrain"] = json!({"provider":provider,"cell_m":cell,"height_unit_m":unit,"tool":producer(),"settings":opt,"attribution":credits(&entries),"sources":entries});
    fs::write(
        home.join("terrain.NOTICE.txt"),
        TerrainNotice {
            name,
            grid: g,
            bounds: &definition["box"],
            part: &info["terrain"],
            config: s,
            counts: &report["points_by_source"],
            total: all_samples.iter().sum(),
            outside: None,
        }
        .text()?,
    )?;
    if g.strip.is_none() && dest.join("tiles").is_dir() {
        for entry in fs::read_dir(dest.join("tiles"))? {
            let p = entry?.path();
            if tile_name(&p, ".terrain.parquet") {
                obsolete.push(p);
            }
        }
    }
    if s["output"]["join"] == true {
        ensure!(grids.len() == 1, "join requires a single strip");
        // the joined file's anchors no tile holds: sampled from the fetch, else from the
        // strip's terrain tile that holds them
        let sampler = Sampler {
            fetch: &mut fetch,
            held: g
                .strip
                .is_some()
                .then(|| Held::new(dest.join(g.folder()), k, HashMap::new())),
            grid: g,
            cell,
            unit,
        };
        join(
            args,
            s,
            name,
            (g, &grids[0].1),
            (&home, &stage.0),
            Some(sampler),
            cancel,
        )?;
        if g.strip.is_none() && s["output"]["keep_tiles"] != true {
            info.as_object_mut().unwrap().remove("terrain");
            fs::remove_dir_all(&home)?;
            fs::create_dir_all(&home)?;
            for k in ["terrain.NOTICE.txt", "terrain.report.json"] {
                obsolete.push(dest.join(k));
            }
        }
    }
    if info["terrain"].is_null() && info["city"].is_null() {
        obsolete.push(dest.join("set.json"));
    } else {
        json_file(&home.join("set.json"), &info)?;
    }
    check(cancel)?;
    stage.publish(&root, obsolete)?;
    Ok(report)
}
/// The index of a source in a joined file's list, added at its end when missing.
fn joined_index(sources: &mut Vec<Value>, entry: &Value) -> Result<i8> {
    let pos = sources
        .iter()
        .position(|s| s["key"] == entry["key"])
        .unwrap_or_else(|| {
            sources.push(entry_without_points(entry));
            sources.len() - 1
        });
    ensure!(pos < 127, "too many joined sources");
    Ok(pos as i8 + 1)
}

/// The terrain bake's own sampling of anchor cells no terrain tile holds, for its join.
pub(crate) struct Sampler<'a> {
    fetch: &'a mut Fetch,
    held: Option<Held>,
    grid: &'a Grid,
    cell: f64,
    unit: f64,
}
impl Sampler<'_> {
    /// A cell's four points with their sources as positions in `sources`: from the fetch,
    /// else from the strip's terrain tile that holds them, else as not baked.
    fn points(&mut self, c: Q, sources: &mut Vec<Value>) -> Result<[Sample; 4]> {
        let mut v = [(0, -1); 4];
        if let Some(found) = self.fetch.cell(self.grid, c, self.cell, self.unit)? {
            for (z, (height, src)) in v.iter_mut().zip(found) {
                *z = (
                    height,
                    if src > 0 {
                        joined_index(sources, &self.fetch.sources[src as usize - 1])?
                    } else {
                        0
                    },
                );
            }
        } else if let Some(points) = self
            .held
            .as_mut()
            .map(|h| h.points(c))
            .transpose()?
            .flatten()
        {
            for (z, (height, entry)) in v.iter_mut().zip(points) {
                *z = (
                    height,
                    match entry {
                        Some(e) => joined_index(sources, &e)?,
                        None => 0,
                    },
                );
            }
        }
        Ok(v)
    }
}

fn merge_sources(
    v: &Value,
    sources: &mut Vec<Value>,
    held: &mut BTreeMap<Q, Option<[Sample; 4]>>,
) -> Result<Vec<i8>> {
    let mut index = vec![0];
    for src in v["sources"].as_array().context("sources")? {
        let pos = sources
            .iter()
            .position(|s: &Value| s["key"] == src["key"])
            .unwrap_or_else(|| {
                sources.push(src.clone());
                sources.len() - 1
            });
        ensure!(pos < 127, "too many joined sources");
        index.push(pos as i8 + 1);
    }
    if let Some(cells) = v["anchor_cells"].as_array() {
        let hs = v["anchor_heights"].as_array().context("anchor heights")?;
        let src = v["anchor_sources"].as_array().context("anchor sources")?;
        ensure!(
            cells.len().is_multiple_of(2) && hs.len() == cells.len() * 2 && src.len() == hs.len(),
            "bad terrain anchors"
        );
        for (i, pos) in cells.as_chunks::<2>().0.iter().enumerate() {
            let pos = [num(&pos[0])? as i32, num(&pos[1])? as i32];
            if num(&src[4 * i])? < 0. {
                held.entry(pos).or_insert(None);
                continue;
            }
            let mut values = [(0, -1); 4];
            for (j, p) in values.iter_mut().enumerate() {
                let at = 4 * i + j;
                let s = num(&src[at])? as i32;
                ensure!(s >= 0, "bad anchor source");
                *p = (
                    num(&hs[at])? as i32,
                    *index.get(s as usize).context("bad anchor source")?,
                );
            }
            // a cell's points from the first tile that holds them baked
            let slot = held.entry(pos).or_insert(None);
            if slot.is_none() {
                *slot = Some(values);
            }
        }
    }
    Ok(index)
}

/// The points of a terrain tile of `k + 1` by `k + 1` points whose first point is `at` merged
/// into the rows of `raster` (a band of a joined raster, or the whole tile).
fn merge_samples(raster: &mut Raster, b: &RecordBatch, at: Q, k: i32, index: &[i8]) -> Result<()> {
    let z = codec::values::<Int32Type>(b, "heights", 0)?;
    let src = codec::values::<Int8Type>(b, "sources", 0)?;
    let n = k as usize + 1;
    ensure!(z.len() == n * n && z.len() == src.len(), "terrain size");
    let [ox, oy] = raster.origin;
    let mut prev = 0i32;
    for j in 0..n {
        let y = at[1] + j as i32 - oy;
        if y >= raster.h as i32 {
            break;
        }
        let mut left = prev;
        for i in 0..n {
            let p = j * n + i;
            left = left.checked_add(z[p]).context("height overflow")?;
            if i == 0 {
                prev = left;
            }
            if y < 0 {
                continue;
            }
            let dest = y as usize * raster.w + (at[0] - ox) as usize + i;
            let value = (
                left,
                *index
                    .get(src[p] as usize)
                    .context("invalid terrain source")?,
            );
            raster.merge(dest, value)?;
        }
    }
    Ok(())
}

pub fn join(
    args: &Args,
    s: &Value,
    name: &str,
    (g, ts): (&Grid, &[Q]),
    (home, out): (&Path, &Path),
    mut sampler: Option<Sampler<'_>>,
    cancel: &AtomicBool,
) -> Result<()> {
    let clock = std::time::Instant::now();
    let opt = config(args)?;
    let [lo, hi] = bounds(ts.iter().copied());
    let mut sources = vec![];
    let mut h = Value::Null;
    let mut held = BTreeMap::<Q, Option<[Sample; 4]>>::new();
    let path_of = |t: Q| {
        home.join(g.folder())
            .join(stem(t))
            .with_extension("terrain.parquet")
    };
    let read = |t: Q| {
        let path = path_of(t);
        codec::inspect(
            fs::read(&path)
                .with_context(|| path.display().to_string())?
                .into(),
        )
    };
    // pass 1: every tile checked, its sources and anchors taken; its points are read a band
    // of blocks at a time below, so that one band of the joined raster is held at a time
    let mut indices = Vec::with_capacity(ts.len());
    let mut k = 0;
    for &t in ts {
        check(cancel)?;
        let (v, _) = read(t)?;
        k = (g.size / num(&v["cell_m"])?).round() as i32;
        ensure!(
            (1..=7070).contains(&k)
                && v["tool"]["version"] == env!("CARGO_PKG_VERSION")
                && v["tile"]["i"] == t[0]
                && v["tile"]["j"] == t[1]
                && v["system"] == g.system()
                && v["points_x"] == k + 1
                && v["points_y"] == k + 1,
            "terrain tile mismatch"
        );
        if h.is_null() {
            h = v.clone();
        }
        for k in ["cell_m", "provider", "height_unit_m", "block_m"] {
            ensure!(v[k] == h[k], "incompatible terrain {k}");
        }
        indices.push(merge_sources(&v, &mut sources, &mut held)?);
    }
    ensure!(!h.is_null(), "no terrain");
    let origin = lo.map(|v| v * k);
    let w = (hi[0] - lo[0] + 1) as usize * k as usize + 1;
    let rows = (hi[1] - lo[1] + 1) as usize * k as usize + 1;
    let ext = g.extent(lo, hi, 0.);
    let block = num(&opt["block_m"])?;
    ensure!(block % g.size == 0., "invalid terrain block");
    let mut grid = g.tile(lo);
    for k in ["corner", "i", "j"] {
        grid.as_object_mut().unwrap().remove(k);
    }
    let header = json!({
        "area":area_label(args,name)?,"system":g.system(),"tile_grid":grid,
        "extent_m":ext,"box":g.bbox(ext),"cell_m":h["cell_m"],"height_unit_m":h["height_unit_m"],
        "block_m":block,"provider":h["provider"],"tool":producer(),
        "settings":{"cell_m":h["cell_m"],"height_unit_m":h["height_unit_m"],"block_m":block}
    });
    let city = format!("{name}.city.parquet");
    let mut path = out.join(&city);
    if !path.exists() {
        path = args.out().join(city);
    }
    // the joined city file's anchors: from the tiles, else sampled by the terrain bake from
    // its fetch, else as not baked
    let mut sampled = HashMap::<Q, [Sample; 4]>::new();
    let mut extra = vec![];
    for pos in anchors(&path, (num(&h["cell_m"])? / g.unit).round() as i32)? {
        let v = match held.get(&pos) {
            Some(Some(v)) => *v,
            Some(None) => [(0, -1); 4],
            None => match (sampled.get(&pos), sampler.as_mut()) {
                (Some(v), _) => *v,
                (None, Some(s)) => {
                    let v = s.points(pos, &mut sources)?;
                    sampled.insert(pos, v);
                    v
                }
                (None, None) => [(0, -1); 4],
            },
        };
        extra.push((pos, v));
    }
    // pass 2: one band of blocks at a time, from the tiles that touch it; every source is
    // listed, so that a point's index in the file is known before its points are counted
    let level = opt["zstd_level"].as_i64().unwrap() as i32;
    let settings = header["settings"].clone();
    let mut by_index = vec![0usize; sources.len() + 1];
    let index = source_table(&mut header.clone(), &sources, &by_index, &extra, u128::MAX)?;
    let (kb, first, last) = grid_fields(&mut header.clone(), (origin, w, rows), level)?;
    let y1 = origin[1] + rows as i32 - 1;
    let mut enc = codec::Encoder::new(codec::terrain_schema(), level)?;
    let mut block = 0;
    for j in first[1]..=last[1] {
        check(cancel)?;
        let (ya, yb) = band_rows(j, kb, origin[1], y1);
        let n = (yb - ya + 1) as usize * w;
        let mut band = Raster {
            origin: [origin[0], ya],
            w,
            h: (yb - ya + 1) as usize,
            heights: vec![0; n],
            sources: vec![-1; n],
        };
        for (&t, local) in ts.iter().zip(&indices) {
            if t[1] * k > yb || t[1] * k + k < ya {
                continue;
            }
            let (_, reader) = read(t)?;
            let b = reader.build()?.next().context("empty terrain")??;
            merge_samples(&mut band, &b, t.map(|v| v * k), k, local)?;
        }
        for &i in &band.sources {
            if i >= 0 {
                by_index[i as usize] += 1;
            }
        }
        band.push_band(
            &mut enc,
            (ya, yb),
            (first[0], last[0], false),
            kb,
            &index,
            &mut block,
        )?;
    }
    let mut header = header;
    let listed = source_table(&mut header, &sources, &by_index, &extra, u128::MAX)?;
    ensure!(listed == index, "joined terrain sources");
    grid_fields(&mut header, (origin, w, rows), level)?;
    let data = enc.finish(header, "cityterrain")?;
    let total = by_index.iter().sum();
    let mut counts = json!({"none":by_index[0]});
    for (src, n) in sources.iter().zip(by_index.into_iter().skip(1)) {
        counts[web::string(&src["key"])?] = json!(n);
    }
    let points = w * rows;
    fs::write(out.join(format!("{name}.terrain.parquet")), &data)?;
    let file_bytes = data.len();
    let sha256: String = sha2::Digest::finalize(sha2::Digest::chain_update(
        <sha2::Sha256 as sha2::Digest>::new(),
        &data,
    ))
    .iter()
    .map(|b| format!("{b:02x}"))
    .collect();
    let (sizes, _) = analysis::summarize(data, false, cancel)?;
    let definition = if args.areas_path().join(format!("{name}.toml")).is_file() {
        area(args, name, &Value::Null)?
    } else {
        Value::Null
    };
    let table = toml::from_str(SOURCES)?;
    sources.sort_by_cached_key(|v| {
        let k = v["key"].as_str().unwrap_or_default();
        (source(k, &Value::Null, &table).0, k.to_owned())
    });
    let part = json!({"provider":h["provider"],"settings":settings,"attribution":credits(&sources),"sources":sources});
    fs::write(
        out.join(format!("{name}.terrain.NOTICE.txt")),
        TerrainNotice {
            name,
            grid: g,
            bounds: &definition["box"],
            part: &part,
            config: s,
            counts: &counts,
            total,
            outside: Some(points - total),
        }
        .text()?,
    )?;
    // the report as the reference's terrain join writes it (`citybake_cli.terrain_join`):
    // the sources coarser than the spacing from the set's report, with the joined counts
    let set_report = home.join(g.folder()).join("terrain.report.json");
    let set_report = if g.strip.is_some() {
        set_report
    } else {
        home.join("terrain.report.json")
    };
    let finer: Vec<Value> = read_json(&set_report)
        .ok()
        .and_then(|r| r["finer_than_data"].as_array().cloned())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|mut entry| {
            let n = counts[entry["source"].as_str()?].as_u64().unwrap_or(0);
            (n > 0).then(|| {
                entry["points"] = json!(n);
                entry
            })
        })
        .collect();
    let mut by_source = counts.clone();
    by_source.as_object_mut().unwrap().remove("none");
    let file = format!("{name}.terrain.parquet");
    json_file(
        &out.join(format!("{name}.terrain.report.json")),
        &json!({
            "area": name,
            "from": {
                "folder": match g.strip {
                    Some(_) => format!("grid/{}", g.folder()),
                    None => name.to_owned(),
                },
                "tiles": ts.len(),
            },
            "file": {
                "name": file,
                "bytes": file_bytes,
                "sha256": sha256,
            },
            "extent_m": ext,
            "points": {
                "total": points,
                "by_source": by_source,
                "without_data": counts["none"],
                "in_no_tile": points - total,
            },
            "heights_m": sizes["heights_m"],
            "finer_than_data": finer,
            "total_seconds": clock.elapsed().as_secs_f64(),
            "memory": report::memory(),
        }),
    )
}

#[test]
fn sample_across_cached_tiles() -> Result<()> {
    let dir = tempfile::tempdir_in("target")?;
    let path = dir.path().join("dem.png");
    let mut png = png::Encoder::new(fs::File::create(&path)?, 256, 256);
    png.set_color(png::ColorType::Rgb);
    png.write_header()?
        .write_image_data(&vec![1; 256 * 256 * 3])?;
    let mut level = Level {
        name: "dem_png z8".into(),
        zoom: 8,
        px: 256,
        source: 1,
        strict: true,
        files: (0..128).map(|x| ([x, 0], Some(path.clone()))).collect(),
        cache: HashMap::new(),
        order: VecDeque::new(),
    };
    let mut misses = 0;
    for i in 0..128 {
        for x in (i - 7).max(0)..=i {
            misses += usize::from(!level.cache.contains_key(&[x, 0]));
            let point = [(x as f64 + 0.5) / 256., 0.5 / 256.];
            assert_eq!(level.sample(point)?, Some(657.93_f32 as f64));
            assert!(level.cache.len() <= 32);
        }
    }
    assert_eq!(misses, 128);
    Ok(())
}

#[test]
fn sparse_join_distinguishes_unseen_from_missing_provider() -> Result<()> {
    let mut raster = Raster {
        origin: [0, 0],
        w: 3,
        h: 1,
        heights: vec![0; 3],
        sources: vec![-1; 3],
    };
    raster.merge(0, (0, 0))?;
    raster.merge(2, (12, 1))?;
    raster.merge(2, (12, 1))?;
    assert_eq!(raster.sources, [0, -1, 1]);
    assert!(raster.merge(0, (1, 0)).is_err());
    assert!(raster.merge(2, (12, 0)).is_err());
    assert_eq!(raster.heights, [0, 0, 12]);
    Ok(())
}
