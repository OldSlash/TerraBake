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
struct Level {
    zoom: i32,
    px: i32,
    source: i8,
    files: HashMap<Q, Option<PathBuf>>,
    cache: HashMap<Q, Vec<f32>>,
    order: VecDeque<Q>,
}
impl Level {
    fn sample(&mut self, frac: P) -> Result<Option<f64>> {
        let [x, y] = frac.map(|x| x * 2f64.powi(self.zoom) * self.px as f64 - 0.5);
        let [i, j] = [x.floor() as i32, y.floor() as i32];
        let (u, v) = (x - i as f64, y - j as f64);
        let mut h = [0.; 4];
        for (k, a) in h.iter_mut().enumerate() {
            let p = [i + (k % 2) as i32, j + (k / 2) as i32];
            let tile = owner(p, self.px);
            let Some(path) = self
                .files
                .get(&tile)
                .with_context(|| format!("fetch does not cover z{} {tile:?}", self.zoom))?
            else {
                return Ok(None);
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
}
struct Fetch {
    levels: Vec<Level>,
    sources: Vec<Value>,
    // Finest source and all entries to credit in each zoom-12 cell.
    coverage: HashMap<Q, (i8, u128)>,
    listed: u128,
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
                zoom: zoom as i32,
                source: index(key),
                px: if gsi { 256 } else { 512 },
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
        })
    }
    fn sample(&mut self, g: &Grid, p: Q, cell: f64, unit: f64) -> Result<Sample> {
        let [lon, lat] = g.inverse(p.map(|v| v as f64 * cell));
        let (sin, cos) = math::sincos(lat.to_radians());
        let frac = [
            (lon + 180.) / 360.,
            (1. - math::asinh(sin / cos) / std::f64::consts::PI) * 0.5,
        ];
        let mut finest = 0;
        if !self.coverage.is_empty()
            && let Some(&(source, mask)) =
                self.coverage.get(&frac.map(|v| (v * 4096.).floor() as i32))
        {
            self.listed |= mask;
            finest = source;
        }
        for l in &mut self.levels {
            if let Some(h) = l.sample(frac)? {
                let src = if l.source == 0 { finest } else { l.source };
                if src > 0 {
                    ensure!((h / unit).abs() < (1 << 30) as f64, "height overflow");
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
        h["points_x"] = json!(self.w);
        h["points_y"] = json!(self.h);
        h["first_point"] = json!(self.origin);
        h["settings"]["zstd_level"] = json!(level);
        let k = (num(&h["block_m"])? / num(&h["cell_m"])?).round() as i32;
        ensure!(k > 0, "zero block size");
        let [x0, y0] = self.origin;
        let x1 = x0 + self.w as i32 - 1;
        let y1 = y0 + self.h as i32 - 1;
        let first = owner(self.origin, k);
        let last = if tile { first } else { owner([x1, y1], k) };
        h["block_min"] = json!(first);
        h["blocks_x"] = json!(last[0] - first[0] + 1);
        let schema = codec::terrain_schema();
        let mut enc = codec::Encoder::new(schema.clone(), level)?;
        let mut block = 0;
        for j in first[1]..=last[1] {
            for i in first[0]..=last[0] {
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
                for y in (j * k).max(y0)..=if tile { y1 } else { ((j + 1) * k - 1).min(y1) } {
                    let start = (i * k).max(x0);
                    let mut left = prev;
                    for x in start..=if tile { x1 } else { ((i + 1) * k - 1).min(x1) } {
                        let at = (y - y0) as usize * self.w + (x - x0) as usize;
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
                            Arc::new(Int32Array::from(vec![block])),
                            Arc::new(heights.finish()),
                            Arc::new(names.finish()),
                        ],
                    )?,
                    block,
                    None,
                )?;
                block += 1;
            }
        }
        enc.finish(h, "cityterrain")
    }
}

fn config(args: &Args) -> Result<Value> {
    let file = if args.command == "bake-terrain" {
        &args.settings
    } else {
        &args.terrain_settings
    };
    let mut t = read_toml(file.as_deref().unwrap_or(Path::new("terrain.toml")))?;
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
pub fn bake(args: &Args, s: &Value, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let clock = std::time::Instant::now();
    let opt = config(args)?;
    let cell = num(&opt["cell_m"])?;
    let unit = num(&opt["height_unit_m"])?;
    let (folder_raw, m) = raw::latest(&args.data_dir.join("raw").join(name).join("terrain"))?;
    let mut fetch = Fetch::open(&folder_raw, &m, cancel)?;
    let definition = area(args, name, &m)?;
    let grids = grids(&definition, s)?;
    let g = &grids[0].0;
    let root = args.out();
    let dest = folder(&root, name, g);
    let stage = Stage::new(&root)?;
    let home = folder(&stage.0, name, g);
    let mut info = prior(&dest, g)?;
    let provider = json!({"name":m["provider"]["name"],"version":m["provider"]["version"],"fetched":m["date"]});
    if g.strip.is_some() && !info["terrain"].is_null() {
        ensure!(
            info["terrain"]["provider"] == provider && info["terrain"]["settings"] == opt,
            "mixed terrain provider or grid settings"
        );
    }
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
        for &t in ts {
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
                    let v = fetch.sample(g, [o[0] + i, o[1] + j], cell, unit)?;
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
            let mut extra = vec![];
            for pos in cells {
                let mut v = [(0, -1); 4];
                for (i, z) in v.iter_mut().enumerate() {
                    let p = [pos[0] + (i % 2) as i32, pos[1] + (i / 2) as i32];
                    match fetch.sample(g, p, cell, unit) {
                        Ok(sample) => {
                            *z = sample;
                            active |= 1u128 << z.1;
                        }
                        Err(e) if e.to_string().starts_with("fetch does not cover") => {
                            v = [(0, -1); 4];
                            break;
                        }
                        Err(e) => return Err(e),
                    }
                }
                anchors_count += 1;
                missing += usize::from(v[0].1 < 0);
                extra.push((pos, v));
            }
            let ext = g.extent(t, t, 0.);
            let mut tile = g.tile(t);
            tile.as_object_mut().unwrap().remove("corner");
            let h = json!({"system":g.system(),"tile":tile,"extent_m":ext,"box":g.bbox(ext),"cell_m":cell,"height_unit_m":unit,"block_m":g.size,"provider":provider,"tool":producer(),"settings":{"cell_m":cell,"height_unit_m":unit}});
            let bytes = raster.encode(
                h,
                &fetch.sources,
                opt["zstd_level"].as_i64().unwrap() as i32,
                &extra,
                fetch.listed,
            )?;
            active |= fetch.listed;
            lengths.push(bytes.len());
            fs::write(dir.join(stem(t)).with_extension("terrain.parquet"), bytes)?;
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
        if g.strip.is_some() {
            let part = make_report(
                &fetch.sources,
                &samples,
                lengths,
                min,
                max,
                anchors_count,
                missing,
                active,
            );
            json_file(&dir.join("terrain.report.json"), &part)?;
        }
    }
    let report = make_report(
        &fetch.sources,
        &all_samples,
        all_lengths,
        low,
        high,
        anchors_total,
        anchors_missing,
        all_active,
    );
    if g.strip.is_none() {
        json_file(&home.join("terrain.report.json"), &report)?;
    }
    let mut entries = report["sources"].as_array().unwrap().clone();
    if g.strip.is_some()
        && let Some(held) = info["terrain"]["sources"].as_array()
    {
        for v in held {
            if !entries.iter().any(|e| e["key"] == v["key"]) {
                entries.push(v.clone());
            }
        }
    }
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
        join(args, s, name, (g, &grids[0].1), &home, &stage.0, cancel)?;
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
fn merge_sources(
    v: &Value,
    sources: &mut Vec<Value>,
    held: &mut BTreeMap<Q, [Sample; 4]>,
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
            let mut values = [(0, -1); 4];
            for (j, p) in values.iter_mut().enumerate() {
                let at = 4 * i + j;
                let s = num(&src[at])? as i32;
                if s >= 0 {
                    *p = (
                        num(&hs[at])? as i32,
                        *index.get(s as usize).context("bad anchor source")?,
                    );
                }
            }
            if values.iter().all(|v| v.1 >= 0) {
                held.insert(pos, values);
            }
        }
    }
    Ok(index)
}

fn merge_samples(
    raster: &mut Raster,
    b: &RecordBatch,
    t: Q,
    lo: Q,
    k: i32,
    index: &[i8],
) -> Result<()> {
    let z = codec::values::<Int32Type>(b, "heights", 0)?;
    let src = codec::values::<Int8Type>(b, "sources", 0)?;
    let n = k as usize + 1;
    ensure!(z.len() == n * n && z.len() == src.len(), "terrain size");
    let mut prev = 0i32;
    for j in 0..n {
        let mut left = prev;
        for i in 0..n {
            let p = j * n + i;
            left = left.checked_add(z[p]).context("height overflow")?;
            if i == 0 {
                prev = left;
            }
            let dest = ((t[1] - lo[1]) as usize * (n - 1) + j) * raster.w
                + (t[0] - lo[0]) as usize * (n - 1)
                + i;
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
    home: &Path,
    out: &Path,
    cancel: &AtomicBool,
) -> Result<()> {
    let clock = std::time::Instant::now();
    let opt = config(args)?;
    let [lo, hi] = bounds(ts.iter().copied());
    let mut sources = vec![];
    let mut raw = None;
    let mut h = Value::Null;
    let mut held = BTreeMap::<Q, [Sample; 4]>::new();
    for &t in ts {
        check(cancel)?;
        let path = home
            .join(g.folder())
            .join(stem(t))
            .with_extension("terrain.parquet");
        let (v, reader) = codec::inspect(
            fs::read(&path)
                .with_context(|| path.display().to_string())?
                .into(),
        )?;
        let k = (g.size / num(&v["cell_m"])?).round() as i32;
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
            let w = (hi[0] - lo[0] + 1) as usize * k as usize + 1;
            let height = (hi[1] - lo[1] + 1) as usize * k as usize + 1;
            ensure!(
                w.checked_mul(height).is_some_and(|n| n <= 100_000_000),
                "joined terrain too large"
            );
            raw = Some(Raster {
                origin: lo.map(|v| v * k),
                w,
                h: height,
                heights: vec![0; w * height],
                sources: vec![-1; w * height],
            });
        }
        for k in ["cell_m", "provider", "height_unit_m", "block_m"] {
            ensure!(v[k] == h[k], "incompatible terrain {k}");
        }
        let raster = raw.as_mut().unwrap();
        let index = merge_sources(&v, &mut sources, &mut held)?;
        let b = reader.build()?.next().context("empty terrain")??;
        merge_samples(raster, &b, t, lo, k, &index)?;
    }
    let raster = raw.context("no terrain")?;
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
    let extra = anchors(&path, (num(&h["cell_m"])? / g.unit).round() as i32)?
        .into_iter()
        .map(|pos| (pos, held.get(&pos).copied().unwrap_or([(0, -1); 4])))
        .collect::<Vec<_>>();
    let mut by_index = vec![0usize; sources.len() + 1];
    for &i in &raster.sources {
        if i >= 0 {
            by_index[i as usize] += 1;
        }
    }
    let total = by_index.iter().sum();
    let mut counts = json!({"none":by_index[0]});
    for (src, n) in sources.iter().zip(by_index.into_iter().skip(1)) {
        counts[web::string(&src["key"])?] = json!(n);
    }
    let settings = header["settings"].clone();
    let data = raster.encode(
        header,
        &sources,
        opt["zstd_level"].as_i64().unwrap() as i32,
        &extra,
        u128::MAX,
    )?;
    let points = raster.sources.len();
    drop(raster);
    fs::write(out.join(format!("{name}.terrain.parquet")), &data)?;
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
    json_file(
        &out.join(format!("{name}.terrain.report.json")),
        &json!({"area":name,"tiles":ts.len(),"points":points,"sizes":sizes,"memory":report::memory(),"tool":tool(),"settings":opt,"total_seconds":clock.elapsed().as_secs_f64()}),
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
        zoom: 8,
        px: 256,
        source: 1,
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
