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
        for mut piece in pipeline::chunks(ts, chunk) {
            // the chunks and their tiles by row, then column
            piece.sort_by_key(|t| (t[1], t[0]));
            figures.chunks += 1;
            let mut chunk_cells = vec![];
            // the four points of every anchor cell of the chunk, as the tiles sampled them
            let mut anchor_points: Vec<(P, u8)> = vec![];
            // the chunk's grid of points, sampled whole: per point its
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
                                // the tile the stop names: of the whole chunk's points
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
                    terrain_settings.grid.zstd_level,
                    &extra,
                    fetch.listed,
                )?;
                active |= fetch.listed;
                lengths.push(bytes.len());
                fs::write(dir.join(stem(t)).with_extension("terrain.parquet"), bytes)?;
                #[cfg(target_arch = "wasm32")]
                browser::part_done();
            }
            // the chunk's grid points and its anchors' points;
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
                    // sampled cell by cell when the fetch misses one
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
