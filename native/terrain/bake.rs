//! The terrain bake, its settings, stops and report.
use super::*;

/// A stop whose message is whole, the program named in its instructions: no area name is put
/// before it.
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
        "the tiles reach past the terrain fetch in {} ({e}); run `terrabake fetch-terrain <area> --force`",
        folder.display()
    ))
    .into()
}
/// The note on the sources of a Mapterhorn point, in each entry of a report's
/// `finer_than_data`.
const SOURCE_RULE: &str = "a Mapterhorn point takes the finest source its zoom-12 tile lists, so where a fine source covers only part of such a tile the coarse part is not named";
/// A terrain report, from the
/// bake's own report `r`, its sampling figures and the settings of the terrain and the
/// tiles.
fn written_report(
    r: &Value,
    f: &Sampling,
    terrain: &settings::Terrain,
    s: &settings::Bake,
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
    json!({
        "area": r["area"], "mode": r["mode"], "provider": r["provider"], "tool": r["tool"],
        "settings": {"terrain": terrain, "tiles": s.tiles},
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

/// The terrain settings of a run: `--settings` of a terrain bake, else `--terrain-settings`.
pub(super) fn terrain_file(args: &Args) -> Result<settings::Terrain> {
    let file = if args.command == "bake-terrain" {
        &args.settings
    } else {
        &args.terrain_settings
    };
    let path = file.as_deref().unwrap_or(Path::new("terrain.toml"));
    settings::terrain(read_toml(path)?)
}
/// `[grid]` as a terrain file's header holds it.
pub fn grid_header(t: &settings::Terrain) -> Result<Value> {
    let mut s = serde_json::to_value(&t.grid)?;
    s["cell_m"] = json!(t.grid.cell_m.get());
    s["height_unit_m"] = json!(t.grid.height_unit_m.get());
    s["block_m"] = json!(t.grid.block_m.get());
    Ok(s)
}
/// Stop when the area has neither city tiles nor a joined city file in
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
        "area {name}: no city tiles and no joined city file in {}; the terrain bake takes the anchors of the city files: run `terrabake bake {name}` first",
        root.display()
    ))
    .into())
}
/// A value as Python's `repr` writes it, the form of the stops' messages.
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
/// Stop when the grid already holds terrain tiles made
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
/// The warning on a spacing finer than the data: what it needs of the fetch and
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
    fn new(m: &Value, file: &settings::Terrain, cell: f64) -> Result<Self> {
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
        let now = match file.mapterhorn() {
            Some(p)
                if m["provider"]["name"] == "mapterhorn"
                    && m["coverage"].is_object()
                    && region.is_some() =>
            {
                Some(elevation::choose(p.zooms(), &m["coverage"]["sources"], cell, lat)?.1)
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
    /// One warning line per entry.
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
                    "; `terrabake fetch-terrain {area} --force` would fetch zoom {}{hand}",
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
/// What the workers need to bake the terrain tiles of a chunk.
struct TileWork<'a> {
    fetch: &'a Fetch,
    grid: &'a Grid,
    /// The spacings of a tile's edge, and the spacing in coordinate units and in metres.
    k: i32,
    spacing: i32,
    cell: f64,
    /// Of the heights, in metres.
    unit: f64,
    zstd_level: i32,
    provider: &'a Value,
    /// The folder of the city tiles, and that of the new terrain tiles.
    city: &'a Path,
    out: &'a Path,
    /// The area's tiles.
    present: &'a BTreeSet<Q>,
    cancel: &'a AtomicBool,
}
/// A terrain tile written.
struct TileDone {
    bytes: usize,
    /// Per source (0 for none) the points, each counted by the tile that owns it.
    samples: Vec<usize>,
    /// Per source the levels a grid point of it came from (a bit per level).
    found: Vec<u64>,
    /// The sources its points and its header name (a bit each).
    active: u128,
    low: i32,
    high: i32,
    counts: Counts,
}
/// Whether the point `[i, j]` of tile `t`, in spacings from its corner, is counted there: a
/// point several tiles of `tiles` hold belongs to the greatest `[x, y]` of them.
fn owned(tiles: &BTreeSet<Q>, [x, y]: Q, k: i32) -> impl Fn(i32, i32) -> bool {
    let has = |t: Q| tiles.contains(&t);
    let (east, north) = (has([x + 1, y]), has([x, y + 1]));
    let (ne, se) = (has([x + 1, y + 1]), has([x + 1, y - 1]));
    move |i, j| !(j == k && north || i == k && (east || j == k && ne || j == 0 && se))
}
impl TileWork<'_> {
    /// The anchor cells of a tile's city file, their points as the fetch gives them.
    fn anchors(&self, t: Q) -> Result<Vec<(Q, Cell)>> {
        check(self.cancel)?;
        let path = self.city.join(stem(t)).with_extension("city.parquet");
        let mut reader = self.fetch.reader();
        anchors(&path, self.spacing)?
            .into_iter()
            .map(|c| Ok((c, reader.cell(self.grid, c, self.cell, self.unit)?)))
            .collect()
    }
    /// Sample, encode and write one tile. `chunk`: the tiles of its chunk; `extra`: the
    /// answers to its anchors; `listed`: the sources these name.
    fn tile(
        &self,
        t: Q,
        chunk: &BTreeSet<Q>,
        extra: &[(Q, [Sample; 4])],
        listed: u128,
        sources: &[Value],
    ) -> Result<TileDone> {
        let (g, k, levels) = (self.grid, self.k, self.fetch.levels.len());
        let origin = t.map(|i| i * k);
        let w = k as usize + 1;
        let (in_area, in_chunk) = (owned(self.present, t, k), owned(chunk, t, k));
        let mut raster = Raster {
            origin,
            w,
            h: w,
            heights: Vec::with_capacity(w * w),
            sources: Vec::with_capacity(w * w),
        };
        let mut done = TileDone {
            bytes: 0,
            samples: vec![0; self.fetch.sources.len() + 1],
            found: vec![0; self.fetch.sources.len() + 1],
            active: listed,
            low: i32::MAX,
            high: i32::MIN,
            counts: Counts::new(levels),
        };
        let mut listed = listed;
        let mut reader = self.fetch.reader();
        for j in 0..=k {
            check(self.cancel)?;
            for i in 0..=k {
                let frac = Fetch::frac(g, [origin[0] + i, origin[1] + j], self.cell);
                let point = reader.sample(frac, self.unit)?;
                let (height, source) = point.sample;
                if let Some(level) = point.level {
                    if source > 0 {
                        done.found[source as usize] |= 1 << level;
                    }
                    done.counts.by_level[level] += usize::from(in_chunk(i, j));
                }
                done.samples[source as usize] += usize::from(in_area(i, j));
                done.active |= 1 << source;
                done.low = done.low.min(height);
                done.high = done.high.max(height);
                listed |= point.listed;
                raster.heights.push(height);
                raster.sources.push(source);
            }
        }
        done.active |= listed;
        done.counts.read = reader.near.into_iter().map(|n| n.read).collect();
        let ext = g.extent(t, t, 0.);
        let mut tile = g.tile(t);
        tile.as_object_mut()
            .context("tile without fields")?
            .remove("corner");
        let h = json!({"system":g.system(),"tile":tile,"extent_m":ext,"box":g.bbox(ext),"cell_m":self.cell,"height_unit_m":self.unit,"block_m":g.size,"provider":self.provider,"tool":producer(),"settings":{"cell_m":self.cell,"height_unit_m":self.unit}});
        let bytes = raster.encode(h, sources, self.zstd_level, extra, listed)?;
        done.bytes = bytes.len();
        let path = self.out.join(stem(t)).with_extension("terrain.parquet");
        workers::write(path, bytes)?;
        #[cfg(target_arch = "wasm32")]
        browser::part_done();
        Ok(done)
    }
    /// The figures of the grid points of the square `t` in the rectangle of a chunk whose last
    /// square is `last`, where the area has no tile: of those no tile of the chunk holds.
    fn gap(&self, t: Q, last: Q, chunk: &BTreeSet<Q>) -> Result<Counts> {
        check(self.cancel)?;
        let k = self.k;
        let mut counts = Counts::new(self.fetch.levels.len());
        let mut near: Vec<Near> = counts.read.iter().map(|_| Near::default()).collect();
        let end = [0, 1].map(|a| if t[a] == last[a] { k } else { k - 1 });
        for j in 0..=end[1] {
            for i in 0..=end[0] {
                let held = (-1..=1).any(|x| {
                    let beside = |at: i32, d: i32| d == 0 || at == if d < 0 { 0 } else { k };
                    beside(i, x)
                        && (-1..=1).any(|y| beside(j, y) && chunk.contains(&[t[0] + x, t[1] + y]))
                });
                if held {
                    continue;
                }
                let frac = Fetch::frac(self.grid, [t[0] * k + i, t[1] * k + j], self.cell);
                for (n, (l, near)) in self.fetch.levels.iter().zip(&mut near).enumerate() {
                    match l.sample(frac, near) {
                        Ok(None) => {}
                        Ok(Some(_)) => {
                            counts.by_level[n] += 1;
                            break;
                        }
                        // the tile the level lacks is among those read, which ends the count
                        Err(e) if e.is::<NotCovered>() => break,
                        Err(e) => return Err(e),
                    }
                }
            }
        }
        counts.read = near.into_iter().map(|n| n.read).collect();
        Ok(counts)
    }
}
pub fn bake(args: &Args, s: &settings::Bake, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let clock = std::time::Instant::now();
    let terrain_settings = terrain_file(args)?;
    let opt = grid_header(&terrain_settings)?;
    let cell = terrain_settings.grid.cell_m.get();
    let unit = terrain_settings.grid.height_unit_m.get();
    let root = args.out();
    // the city files are looked for before the fetch
    if args.areas_path().join(format!("{name}.toml")).exists() {
        city_files(&root, name, &grids(&area(args, name, &Value::Null)?, s)?)?;
    }
    let (folder_raw, m) = raw::latest(&args.data_dir.join("raw").join(name).join("terrain"))?;
    let fetch = Fetch::open(&folder_raw, &m, cancel)?;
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
    let finer = Finer::new(&m, &terrain_settings, cell)?;
    let chunk = s.tiles.chunk;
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
    // the figures of every grid's sampling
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
    #[cfg(target_arch = "wasm32")]
    browser::parts(grids.iter().map(|(_, ts)| ts.len()).sum());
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
        // the figures of the sampling
        let mut figures = Sampling::new(&fetch.levels);
        figures.borders = ts
            .iter()
            .map(|t| {
                usize::from(present.contains(&[t[0] + 1, t[1]]))
                    + usize::from(present.contains(&[t[0], t[1] + 1]))
            })
            .sum();
        let work = TileWork {
            fetch: &fetch,
            grid: g,
            k,
            spacing,
            cell,
            unit,
            zstd_level: terrain_settings.grid.zstd_level,
            provider: &provider,
            city: &strip_dir,
            out: &dir,
            present: &present,
            cancel,
        };
        for mut piece in pipeline::chunks(ts, chunk) {
            // the chunks and their tiles by row, then column
            piece.sort_by_key(|t| (t[1], t[0]));
            // the anchors first and on one thread: read by all workers at once their city files
            // raise the peak and save no time
            let anchored = piece
                .iter()
                .map(|&t| work.anchors(t))
                .collect::<Result<Vec<_>>>()?;
            // the sources the fetch lacks that points copied from other terrain tiles name, in
            // the order the chunk's anchors name them: a tile lists those its anchors name in
            // that order
            let mut copied: Vec<Value> = vec![];
            let mut answers = Vec::with_capacity(piece.len());
            for tile in &anchored {
                let mut extra = Vec::with_capacity(tile.len());
                for (pos, found) in tile {
                    let v = if let Some(v) = found.points {
                        for z in v {
                            active |= 1u128 << z.1;
                        }
                        v
                    } else if let Some(points) =
                        held.as_mut().map(|h| h.points(*pos)).transpose()?.flatten()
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
                        without.insert(*pos);
                        missing += 1;
                        [(0, -1); 4]
                    };
                    anchors_count += 1;
                    extra.push((*pos, v));
                }
                let listed = tile.iter().fold(0, |m, (_, found)| m | found.listed);
                answers.push((extra, listed));
            }
            for e in &copied {
                if !copied_all.iter().any(|c: &Value| c["key"] == e["key"]) {
                    copied_all.push(e.clone());
                }
            }
            let mut listing = fetch.sources.clone();
            listing.extend(copied);
            // then the tiles, each sampled, encoded and written by one worker
            let squares: BTreeSet<Q> = piece.iter().copied().collect();
            let jobs: Vec<_> = piece.iter().zip(&answers).collect();
            let written = workers::in_order(jobs, |(&t, (extra, listed))| {
                work.tile(t, &squares, extra, *listed, &listing)
            })
            .map_err(|e| {
                let Some(here) = e.downcast_ref::<NotCovered>() else {
                    return e;
                };
                // the tile the stop names: of the whole chunk's points
                match fetch.first_uncovered(g, &piece, k, cell) {
                    Ok(first) => reach(first.as_ref().unwrap_or(here), &folder_raw),
                    Err(e) => e,
                }
            })?;
            let mut counts = Counts::new(fetch.levels.len());
            for tile in written {
                for (sum, n) in samples.iter_mut().zip(tile.samples) {
                    *sum += n;
                }
                for (sum, levels) in found.iter_mut().zip(tile.found) {
                    *sum |= levels;
                }
                counts.add(tile.counts);
                active |= tile.active;
                min = min.min(tile.low);
                max = max.max(tile.high);
                lengths.push(tile.bytes);
            }
            // the points of the chunk's rectangle no tile of the area holds
            let [lo, hi] = bounds(piece.iter().copied());
            let gaps: Vec<Q> = (lo[1]..=hi[1])
                .flat_map(|j| (lo[0]..=hi[0]).map(move |i| [i, j]))
                .filter(|t| !squares.contains(t))
                .collect();
            for part in workers::in_order(gaps, |t| work.gap(t, hi, &squares))? {
                counts.add(part);
            }
            figures.chunk(&fetch.levels, &counts);
            let anchor_points: Vec<_> = anchored
                .iter()
                .flatten()
                .flat_map(|(_, found)| found.corners)
                .collect();
            if !anchor_points.is_empty() {
                figures.around += anchor_points.len();
                if !figures.anchors(&fetch.levels, anchor_points.clone())? {
                    // sampled cell by cell when the fetch misses one
                    for cell_points in anchor_points.chunks(4) {
                        figures.anchors(&fetch.levels, cell_points.to_vec())?;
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
        // the elevation tiles decoded add up over the grids of the bake, counted as one fetch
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
        // the warning, once per grid, after its tiles
        for line in finer.lines(name, &finer_entries) {
            eprintln!("terrabake: warning: {line}");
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
    if s.output.join {
        ensure!(grids.len() == 1, "join requires a single strip");
        // the joined file's anchors no tile holds: sampled from the fetch, else from the
        // strip's terrain tile that holds them
        let sampler = Sampler {
            fetch: &fetch,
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
        if g.strip.is_none() && !s.output.keep_tiles {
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
