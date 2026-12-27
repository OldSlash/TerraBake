use super::*;
use rayon::prelude::*;
use settings::{Bake, Mode};
use std::{io::Write, time::Instant};
/// `[heights] held_m` as shipped.
const HELD_M: f64 = 200.;
/// The settings a city file's header holds: those the bake reads, with their values. `[tiles]`,
/// `[output]`, `[run]`, `[tool]` and `[extras]` are not among them.
pub fn header_settings(s: &Bake) -> Value {
    let mut out = json!({
        "unit_m": s.format.unit_m,
        "block_m": s.format.block_m,
        "zstd_level": s.format.zstd_level,
        "tolerance_m": s.tolerance_m,
        "buildings": s.buildings,
        "green": s.green,
        "heights": s.heights,
        "walls": s.walls,
    });
    // named only when it is not the shipped one, so that a bake without a stretch it speaks of
    // keeps its bytes
    if s.heights.held_m == HELD_M {
        out["heights"].as_object_mut().unwrap().remove("held_m");
    }
    if settings::shipped().is_ok_and(|shipped| shipped.bridges != s.bridges) {
        out["bridges"] = json!(s.bridges);
    }
    let classes = |rail| {
        s.segments
            .classes(rail)
            .map_or(json!("all"), |list| json!(list))
    };
    out["segments"] = json!({"road_classes": classes(false), "rail_classes": classes(true)});
    // named only when on, so that a bake without the graph keeps its bytes
    if s.segments.graph() {
        out["segments"]["graph"] = json!(true);
    }
    // named only when types are chosen
    if !s.infrastructure.types.is_empty() {
        out["infrastructure"] = json!({
            "types": s.infrastructure.types,
            "tolerance_m": s.infrastructure.tolerance_m,
        });
    }
    out
}
/// The settings as a set's report gives them: the
/// header's settings with `[tiles]`, `[output]` and `[extras]`; each of the last four
/// optional fields of `[extras]` is named only when on.
pub fn report_settings(header: &Value, s: &Bake) -> Value {
    let mut out = header.clone();
    out["tiles"] = json!(s.tiles);
    out["output"] = json!(s.output);
    out["extras"] = s.extras.named();
    out
}
/// The area's outline as the set report records it: an area of tiles as its
/// tiles, any other as its anchor, size or polygon and its box.
pub fn outline_record(area: &Value) -> Value {
    if !area["tiles"].is_null() {
        return json!({"tiles":area["tiles"],"box":area["box"]});
    }
    let polygon = &area["polygon"];
    json!({
        "anchor":area["anchor"],
        "size_m":if polygon.is_null() { area["size_m"].clone() } else { Value::Null },
        "polygon":polygon,
        "box":area["box"],
    })
}
pub fn json_file(p: &Path, v: &Value) -> Result<()> {
    let data = if p.ends_with("set.json") {
        canonical::set(v)?
    } else {
        serde_json::to_vec_pretty(v)?
    };
    Ok(fs::write(p, data)?)
}
pub fn read_json(p: &Path) -> Result<Value> {
    Ok(serde_json::from_slice(
        &fs::read(p).with_context(|| p.display().to_string())?,
    )?)
}
pub fn ids(p: &Path, rows: &[Row]) -> Result<()> {
    // a helper of the browser build with threads writes a file at once
    #[cfg(terrabake_threads)]
    let mut f = vec![];
    #[cfg(not(terrabake_threads))]
    let mut f = std::io::BufWriter::new(fs::File::create(p)?);
    writeln!(f, "layer\tindex\tid")?;
    let mut counts = [0; 12];
    for r in rows {
        let n = &mut counts[r.layer as usize];
        writeln!(f, "{}\t{}\t{}", r.name(), n, r.id)?;
        *n += 1;
    }
    f.flush()?;
    #[cfg(terrabake_threads)]
    workers::write(p, f)?;
    Ok(())
}
pub fn common(g: &Grid) -> Value {
    let mut m = json!({"mode":g.mode(),"unit_m":g.unit,"size_m":g.size});
    if g.strip.is_none() {
        m["anchor"] = json!(g.anchor);
        m["system"] = g.system();
    }
    m
}
pub fn folder(root: &Path, name: &str, g: &Grid) -> PathBuf {
    root.join(if g.strip.is_some() { "grid" } else { name })
}
pub fn stem(t: Q) -> String {
    format!("{}_{}", t[0], t[1])
}

// Staging is owned by this job alone, `.<name>.partial` in the output folder under the lock
// `.<name>.lock`, `name` naming what is staged. Never remove the user's output directory.
pub struct Stage(pub PathBuf, std::cell::Cell<bool>, web::Staging);
impl Stage {
    pub fn new(root: &Path, name: &str) -> Result<Self> {
        let staging = web::Staging::new(&root.join(web::leaf(name)?))?;
        Ok(Self(
            staging.path().to_owned(),
            std::cell::Cell::new(true),
            staging,
        ))
    }
    pub fn publish(&self, root: &Path, obsolete: Vec<PathBuf>) -> Result<()> {
        fn collect(dir: &Path, out: &mut Vec<PathBuf>) -> Result<()> {
            for e in fs::read_dir(dir)? {
                let p = e?.path();
                if p.is_dir() {
                    collect(&p, out)?
                } else {
                    out.push(p);
                }
            }
            Ok(())
        }
        let mut files = vec![];
        collect(&self.0, &mut files)?;
        files.sort_by_key(|p| p.ends_with("set.json"));
        let backup = self.0.join(".backup");
        fs::create_dir(&backup)?;
        let mut old = vec![];
        let mut placed = vec![];
        let result = (|| -> Result<()> {
            for p in obsolete.into_iter().chain(
                files
                    .iter()
                    .map(|src| root.join(src.strip_prefix(&self.0).unwrap())),
            ) {
                if p.is_file() {
                    let save = backup.join(old.len().to_string());
                    fs::rename(&p, &save)?;
                    old.push((save, p));
                }
            }
            for src in files {
                let p = root.join(src.strip_prefix(&self.0)?);
                fs::create_dir_all(p.parent().unwrap())?;
                fs::rename(src, &p)?;
                placed.push(p);
            }
            Ok(())
        })();
        if result.is_err() {
            for p in placed {
                let _ = fs::remove_file(p);
            }
            self.1.set(false);
            let mut failed = vec![];
            for (save, p) in old {
                if fs::rename(&save, &p).is_err() {
                    failed.push((save, p));
                }
            }
            ensure!(
                failed.is_empty(),
                "restore these backups manually: {failed:?}"
            );
            self.1.set(true);
        }
        result
    }
}
impl Drop for Stage {
    fn drop(&mut self) {
        // Keep the backups of a rollback that could not put them back.
        if !self.1.get() {
            self.2.retain()
        }
    }
}
pub fn prior(path: &Path, g: &Grid) -> Result<Value> {
    let p = path.join("set.json");
    let common = common(g);
    if !p.exists() {
        if g.strip.is_some() && path.is_dir() {
            ensure!(
                !fs::read_dir(path)?.flatten().any(|e| e.path().is_dir()),
                refusal(
                    Cause::GridWithoutSet {
                        folder: path.display().to_string()
                    },
                    "grid without set.json"
                )
            );
        }
        return Ok(common);
    }
    let held = read_json(&p)?;
    for (k, v) in common.as_object().unwrap() {
        let file = p.display().to_string();
        let said = format!("{file} differs for {k}");
        let field = k.clone();
        ensure!(
            held[k] == *v,
            refusal(Cause::GridDiffers { file, field }, said)
        );
    }
    Ok(held)
}
pub fn chunks(ts: &[Q], size: usize) -> Vec<Vec<Q>> {
    let [lo, hi] = bounds(ts.iter().copied());
    let index = |x: i32, k: usize| {
        let n = (hi[k] - lo[k] + 1) as usize;
        let c = n.div_ceil(size);
        let b = n / c;
        let extra = n % c;
        let i = (x - lo[k]) as usize;
        if i < extra * (b + 1) {
            i / (b + 1)
        } else {
            (i - extra) / b
        }
    };
    let mut groups = BTreeMap::<_, Vec<Q>>::new();
    for &t in ts {
        groups
            .entry((index(t[1], 1), index(t[0], 0)))
            .or_default()
            .push(t);
    }
    groups.into_values().collect()
}
pub fn area_label(args: &Args, name: &str) -> Result<Value> {
    let p = args.areas_path().join(format!("{name}.toml"));
    let file = if p.is_file() {
        read_toml(&p)?
    } else {
        Value::Null
    };
    Ok(json!({"key":name,"name":file["name"].as_str().unwrap_or(name)}))
}
pub fn area(args: &Args, name: &str, manifest: &Value) -> Result<Value> {
    let p = args.areas_path().join(format!("{name}.toml"));
    if p.exists() {
        return areas::load(&p);
    }
    if manifest["outline"].is_object() {
        return Ok(manifest["outline"].clone());
    }
    ensure!(manifest["box"].is_array(), "missing area {name}");
    Ok(json!({"box":manifest["box"]}))
}
pub fn tile_name(p: &Path, suffix: &str) -> bool {
    tile_coordinates(p, suffix).is_some()
}

pub fn tile_coordinates(p: &Path, suffix: &str) -> Option<Q> {
    let (a, b) = p
        .file_name()?
        .to_str()?
        .strip_suffix(suffix)?
        .split_once('_')?;
    Some([a.parse().ok()?, b.parse().ok()?])
}

// Follow cut ends into the existing grid, including neighbours of replaced
// tiles. An old chain may split when a road disappears on rebake.
fn neighbours(rows: &mut lines::SeamRows, g: &Grid, dir: &Path, cancel: &AtomicBool) -> Result<()> {
    let mut pending = BTreeSet::new();
    for &t in rows.keys() {
        for i in -1..=1 {
            for j in -1..=1 {
                pending.insert([t[0] + i, t[1] + j]);
            }
        }
    }
    let mut visited = BTreeSet::new();
    while let Some(t) = pending.pop_first() {
        check(cancel)?;
        if rows.contains_key(&t) || !visited.insert(t) {
            continue;
        }
        let p = dir.join(stem(t)).with_extension("city.parquet");
        if !p.exists() {
            continue;
        }
        let (h, reader) = codec::inspect(fs::read(p)?.into())?;
        ensure!(
            h["tile"] == g.tile(t) && h["system"] == g.system(),
            "incompatible neighbour"
        );
        let groups = h["row_groups"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
            .filter_map(|(i, r)| (r["layer"] == 2).then_some(i))
            .collect();
        let mut segments = vec![];
        for b in reader.with_row_groups(groups).build()? {
            let b = b?;
            for i in 0..b.num_rows() {
                segments.push(codec::decode(&b, i)?);
            }
        }
        let kept = lines::retain(segments);
        for (_, r) in &kept {
            for side in 0..2 {
                if r.cuts[side] == 0 || r.z(side * (r.zs.len() - 1)) == 0 {
                    continue;
                }
                let p = if side == 0 {
                    r.parts[0].pts[0]
                } else {
                    r.points().last().unwrap()
                };
                for i in 0..=1 {
                    for j in 0..=1 {
                        pending.insert(owner([p[0] - i, p[1] - j], g.n));
                    }
                }
            }
        }
        rows.insert(t, kept);
    }
    Ok(())
}
struct AreaBake<'a> {
    name: &'a str,
    area: &'a Value,
    fetch: [f64; 4],
    start: Instant,
    verified: f64,
    args: &'a Args,
    config: &'a Bake,
    /// The threads inside a chunk.
    workers: usize,
    extras: extras::Extras,
    settings: Value,
    release: &'a str,
    layers: &'a [i8],
    files: &'a [(&'static str, PathBuf)],
    cancel: &'a AtomicBool,
}

#[derive(Default)]
struct OutputSizes {
    total: usize,
    side: u64,
    empty: usize,
    lengths: BTreeMap<(Option<i32>, Q), usize>,
    columns: Value,
}

impl AreaBake<'_> {
    fn transform(&self, g: &Grid, ts: &[Q]) -> Result<(Tiles, report::Chunk, f64)> {
        let clock = Instant::now();
        let mut tiles = ts.iter().map(|&t| (t, vec![])).collect::<Tiles>();
        let stats = raw::run(
            self.files,
            &mut tiles,
            g,
            self.config,
            self.layers,
            self.cancel,
        )?;
        workers::compute(|| {
            tiles
                .par_iter_mut()
                .for_each(|(t, rows)| sort(rows, t.map(|v| v * g.n)))
        });
        Ok((tiles, stats, clock.elapsed().as_secs_f64()))
    }

    fn encode(&self, g: &Grid, t: Q, rows: &[Row], path: &Path) -> Result<(Q, usize, u64, Value)> {
        let release = self.release;
        let settings = &self.settings;
        let graph = self.config.segments.graph();
        let level = self.config.format.zstd_level;
        check(self.cancel)?;
        let ext = g.extent(t, t, 0.);
        let h = json!({
            "unit_m": g.unit, "block_m": g.size, "system": g.system(),
            "extent_m": ext, "box": g.bbox(ext), "block_min": t,
            "blocks_x": 1, "tile": g.tile(t), "release": release,
            "license": "ODbL-1.0", "attribution": credit(release,&datasets(rows)),
            "tool": producer(), "settings": settings
        });
        let bytes = codec::city(rows, h, graph, level)?;
        let p = path.join(stem(t));
        workers::write(p.with_extension("city.parquet"), &bytes)?;
        // the side files of a tile as the report counts them: sources and extras, not ids
        let mut other = codec::write_sources(rows, &p.with_extension("sources.parquet"))?;
        other += self.extras.write(
            g,
            t,
            rows,
            &p.with_extension("extras.parquet"),
            &bytes,
            level,
        )?;
        if self.args.ids {
            ids(&p.with_extension("ids.tsv"), rows)?;
        }
        Ok((t, bytes.len(), other, report::encoded(bytes, rows)?))
    }

    fn reconcile(
        &self,
        g: &Grid,
        mut chains: lines::SeamRows,
        path: &Path,
        dest: &Path,
        sizes: &mut OutputSizes,
    ) -> Result<()> {
        let old = dest.join(g.folder());
        if g.strip.is_some() && old.is_dir() {
            neighbours(&mut chains, g, &old, self.cancel)?;
        }
        let seams = lines::seams(&chains, g.unit);
        for (&t, rows) in &chains {
            if rows.is_empty() {
                continue;
            }
            check(self.cancel)?;
            let f = path.join(stem(t)).with_extension("city.parquet");
            if f.exists() {
                // Fresh headers never contain seams. Existing neighbours may
                // still need old seam metadata removed.
                let Some(seam) = seams.get(&t) else {
                    continue;
                };
                let delta = codec::set_seams(&f, &f, Some(seam))?;
                let n = sizes.lengths.get_mut(&(g.strip, t)).unwrap();
                *n = n.checked_add_signed(delta).context("invalid seam")?;
                sizes.total = sizes
                    .total
                    .checked_add_signed(delta)
                    .context("bad tile length")?;
            } else {
                codec::set_seams(&old.join(f.file_name().unwrap()), &f, seams.get(&t))?;
            }
        }

        Ok(())
    }

    fn write_grid(
        &self,
        g: &Grid,
        ts: &[Q],
        out: &Path,
        dest: &Path,
        result: &mut BakeResult,
    ) -> Result<()> {
        let args = self.args;
        let s = self.config;
        let graph = s.segments.graph();
        let sizes = &mut result.sizes;
        let path = out.join(g.folder());
        fs::create_dir_all(&path)?;
        let mut chains = lines::SeamRows::new();
        let parts = chunks(ts, s.tiles.chunk);
        // one chunk after the other: the rows and the network of two are never held at once
        for ts in parts {
            let timer = Instant::now();
            let named = || {
                let [lo, hi] = bounds(ts.iter().copied());
                format!("chunk of the tiles {lo:?} to {hi:?}")
            };
            let (mut tiles, stats, elapsed) = self.transform(g, &ts).with_context(named)?;
            if graph {
                for rows in tiles.values_mut() {
                    number_nodes(rows)
                }
            }
            sizes.empty += tiles.values().filter(|r| r.is_empty()).count();
            result.transform += timer.elapsed().as_secs_f64();
            let timer = Instant::now();
            result.count += tiles.len();
            for rows in tiles.values() {
                for r in rows {
                    *result.counts.entry(r.name()).or_insert(0usize) += 1;
                    result.datasets.extend(r.sources.iter().cloned());
                    result.credits.add(r);
                }
            }
            let all: Vec<_> = tiles.iter().collect();
            // the figures of the chunk are taken from the rows while these are encoded
            let (counted, written) = workers::compute(|| {
                rayon::join(
                    || result.accounting.chunk(stats, &tiles, g, s, elapsed),
                    || workers::in_order(all, |(&t, rows)| self.encode(g, t, rows, &path)),
                )
            });
            counted.with_context(named)?;
            for (t, bytes, other, stats) in written.with_context(named)? {
                sizes.total += bytes;
                sizes.side += other;
                sizes.lengths.insert((g.strip, t), bytes);
                report::accumulate(&mut sizes.columns, &stats);
            }
            for (t, rows) in tiles {
                chains.insert(t, lines::retain(rows));
            }
            result.encoded += timer.elapsed().as_secs_f64();
            #[cfg(target_arch = "wasm32")]
            browser::part_done();
        }
        let timer = Instant::now();

        self.reconcile(g, chains, &path, dest, sizes)?;
        result.encoded += timer.elapsed().as_secs_f64();
        let started = Instant::now();
        args.verify.unwrap_or_default().baked(
            &path,
            g,
            ts,
            self.release,
            self.config,
            self.cancel,
        )?;
        result.validation += started.elapsed().as_secs_f64();
        if g.strip.is_some() {
            // the last step in a strip: the terrain tiles beside the city tiles written or
            // rewritten, brought up to date with their anchors
            result.terrain.extend(terrain::answer_city_tiles(
                &dest.join(g.folder()),
                &path,
                g.unit,
            )?);
        }
        if g.strip.is_some() && !args.ids {
            for &t in ts {
                result.obsolete.push(
                    dest.join(g.folder())
                        .join(stem(t))
                        .with_extension("ids.tsv"),
                );
            }
        }

        Ok(())
    }
}

#[derive(Default)]
struct BakeResult {
    validation: f64,
    sizes: OutputSizes,
    transform: f64,
    encoded: f64,
    count: usize,
    counts: BTreeMap<&'static str, usize>,
    datasets: BTreeSet<String>,
    credits: notice::Counts,
    accounting: report::Set,
    obsolete: Vec<PathBuf>,
    /// The headers of the terrain tiles whose anchors the bake brought up to date.
    terrain: Vec<Value>,
}

impl AreaBake<'_> {
    fn write_metadata(
        &self,
        result: BakeResult,
        grids: &[(Grid, Vec<Q>)],
        info: &mut Value,
        out: &Path,
        dest: &Path,
    ) -> Result<(Value, Vec<PathBuf>)> {
        let grid = &grids[0].0;
        let args = self.args;
        let s = self.config;
        let name = self.name;
        let release = self.release;
        let settings = &self.settings;
        let selected = self.layers;
        let BakeResult {
            validation,
            sizes:
                OutputSizes {
                    total: total_bytes,
                    side,
                    empty,
                    lengths,
                    columns,
                },
            transform,
            encoded,
            count,
            counts,
            datasets: mut datasets_all,
            credits,
            accounting,
            mut obsolete,
            terrain: _,
        } = result;
        let mut sizes = report::sizes(
            columns,
            total_bytes,
            count as f64 * grid.size * grid.size / 1e6,
        );
        sizes["side_files_bytes"] = json!(side);
        sizes["tiles"] = report::tile_sizes(lengths.into_values().collect(), empty);
        let size = grid.size;
        let unit = grid.unit;
        let round = analysis::round;
        let tiles_km2 = round(count as f64 * (size / 1000.) * (size / 1000.), 4);
        let area_km2 = areas::preview(self.area, s)?["km2"]
            .as_f64()
            .context("area km2")?;
        let (overhang, infrastructure) = accounting.overhangs(unit, selected.contains(&11));
        let mut set = json!({
            "mode":grid.mode(),
            "systems":grids.iter().map(|(g,_)|{
                let mut entry = json!({"mode":g.mode(),"system":g.system()});
                match g.strip {
                    Some(strip) => entry["strip"] = json!(strip),
                    None => entry["anchor"] = json!(g.anchor),
                }
                entry["size_m"] = json!(size);
                entry["unit_m"] = json!(unit);
                entry
            }).collect::<Vec<_>>(),
            "size_m":size,"unit_m":unit,"margin_m":s.tiles.margin_m,"chunk":s.tiles.chunk,
            "tiles":count,"tiles_km2":tiles_km2,"chunks":accounting.chunks(),
            "fetched_box":self.fetch,"outline":outline_record(self.area),
            "km2":round(area_km2, 4),
            "overhang_m":overhang,
        });
        if let Some(m) = infrastructure {
            set["infrastructure_overhang_m"] = json!(m);
        }
        let mut report = json!({
            "area":name,"name":self.area["name"],"release":release,"tool":tool(),
            "settings":report_settings(settings, s),
            "layers_baked":selected.iter().map(|&l|LAYERS[l as usize]).collect::<Vec<_>>(),
            "set":set,"sizes":sizes,
            // read by the accounting below and taken out after it
            "tiles":count,"rows":counts,
        });
        report["steps_seconds"] = json!({"verify":self.verified,"transform":transform,"encode":encoded,"validate_output":validation});
        report["total_seconds"] = json!(self.start.elapsed().as_secs_f64());
        accounting.finish(&mut report, selected, grid, s, area_km2);
        for k in ["tiles", "rows"] {
            report.as_object_mut().unwrap().remove(k);
        }
        report["sources"] = credits.report();
        let coverage = self.extras.coverage();
        if coverage != json!({}) {
            report["extras"] = coverage;
        }
        if args.trace_memory {
            report["memory"]["process_peak_working_set_bytes"] = json!(peak_working_set());
        }
        let mut releases = BTreeSet::from([release.to_string()]);
        if grid.strip.is_none() {
            info["city"] = json!({
                "release":release,"settings":settings,
                "layers":selected.iter().map(|&v|LAYERS[v as usize]).collect::<Vec<_>>(),
                "tool":producer(),"margin_m":s.tiles.margin_m,"chunk":s.tiles.chunk,"output":s.output,"datasets":ordered(&datasets_all)
            });
            json_file(&out.join("report.json"), &report)?;
            if dest.join("tiles").is_dir() {
                for p in fs::read_dir(dest.join("tiles"))? {
                    let p = p?.path();
                    if [
                        ".city.parquet",
                        ".sources.parquet",
                        ".ids.tsv",
                        ".extras.parquet",
                    ]
                    .iter()
                    .any(|s| tile_name(&p, s))
                    {
                        obsolete.push(p);
                    }
                }
            }
        } else {
            for (set, k) in [(&mut releases, "releases"), (&mut datasets_all, "datasets")] {
                if let Some(v) = info["city"][k].as_array() {
                    set.extend(v.iter().filter_map(|a| a.as_str().map(str::to_owned)));
                }
            }
            info["city"] = json!({"releases":releases,"datasets":ordered(&datasets_all)});
            json_file(&out.join(format!("{name}.report.json")), &report)?;
        }
        let attribution = if grid.strip.is_some() {
            notice::grid(&releases, &datasets_all, s)
        } else {
            notice::City {
                key: name,
                name: self.area["name"].as_str().unwrap_or(name),
                release,
                names: &datasets_all,
                grid,
                report: &report,
                settings,
                config: s,
                count,
            }
            .text(&credits, None)?
        };
        fs::write(out.join("NOTICE.txt"), attribution)?;
        json_file(&out.join("set.json"), info)?;
        Ok((report, obsolete))
    }
}

pub(super) fn extras_warning(s: &Bake) -> Option<&'static str> {
    (s.tiles.mode == Mode::Point
        && s.output.join
        && !s.output.keep_tiles
        && s.extras.on().next().is_some())
        .then_some("The joined city file omits extras. This bake will discard the tiles and their optional fields. Set output.keep_tiles = true or output.join = false to keep them.")
}

/// The fetch a bake reads: the release asked for, else the newest; its folder and manifest.
fn fetched(args: &Args, name: &str) -> Result<(PathBuf, Value)> {
    let source = args.data_dir.join("raw").join(name);
    let Some(r) = &args.release else {
        return raw::latest(&source);
    };
    let dir = source.join(web::leaf(r)?);
    let manifest = read_json(&dir.join("manifest.json"))?;
    ensure!(manifest["release"] == *r, "wrong release");
    Ok((dir, manifest))
}

/// Print the size warning of a bake, which reads no more than the area and the manifest.
pub fn size_warning(args: &Args, s: &Bake, name: &str) -> Result<()> {
    let (_, manifest) = fetched(args, name)?;
    let workers = bake_workers(args.workers, s);
    estimate::warn(name, &area(args, name, &manifest)?, s, workers)
}

/// Bake an area on the caller's pool, which holds `bake_workers` threads.
pub fn bake(args: &Args, s: &Bake, name: &str, cancel: &AtomicBool) -> Result<Value> {
    if let Some(message) = extras_warning(s) {
        let _ = writeln!(std::io::stderr().lock(), "Warning for {name}: {message}");
    }
    let start = Instant::now();
    let root = args.out();
    let (raw, m) = fetched(args, name)?;
    let release = m["release"].as_str().context("release")?;
    let area = area(args, name, &m)?;
    let grids = grids(&area, s)?;
    let grid = &grids[0].0;
    let dest = folder(&root, name, grid);
    let mut info = prior(&dest, grid)?;
    let selected = args.layers(s)?;
    let join = s.output.join;
    ensure!(!join || grids.len() == 1, "a join needs a single strip");
    let fetch: [f64; 4] = serde_json::from_value(m["box"].clone())?;
    for (g, ts) in &grids {
        let [lo, hi] = bounds(ts.iter().copied());
        let bb = raw::read_box(g, lo, hi, s.tiles.margin_m);
        ensure!(
            (0..2).all(|k| bb[k] >= fetch[k] - 1e-9 && bb[k + 2] <= fetch[k + 2] + 1e-9),
            "fetch does not cover tiles and margin, fetch {name} again with --force"
        );
    }
    let fields: Vec<_> = extras::of_place(&s.extras)
        .into_iter()
        .map(|k| format!("extras.{k}"))
        .collect();
    ensure!(
        fields.is_empty() || m["types"]["place"].is_object(),
        "the type place, read for {}, is not in the fetch of {name}: fetch {name} again with \
         --force and these bake settings",
        fields.join(" and ")
    );
    let files =
        raw::files(&raw, &m, &selected, cancel).with_context(|| format!("release {release}"))?;
    let verified = start.elapsed().as_secs_f64();
    let stage = Stage::new(&root, name).with_context(|| format!("bake of {name}"))?;
    let out = folder(&stage.0, name, grid);
    let bake = AreaBake {
        name,
        area: &area,
        fetch,
        start,
        verified,
        args,
        config: s,
        workers: bake_workers(args.workers, s),
        extras: extras::Extras::load(&raw, &s.extras, &grids, cancel)?,
        settings: header_settings(s),
        release,
        layers: &selected,
        files: &files,
        cancel,
    };
    #[cfg(target_arch = "wasm32")]
    browser::parts(
        grids
            .iter()
            .map(|(_, ts)| chunks(ts, s.tiles.chunk).len())
            .sum(),
    );
    let mut result = BakeResult::default();
    result.sizes.columns = json!({});
    result.accounting.layers = selected.clone();
    result.accounting.workers = bake.workers;
    for (g, ts) in &grids {
        bake.write_grid(g, ts, &out, &dest, &mut result)?;
    }
    if !result.terrain.is_empty() {
        terrain::sources_after_headers(&mut info, &result.terrain, &out, grid, s)?;
    }
    let (report, mut obsolete) = bake.write_metadata(result, &grids, &mut info, &out, &dest)?;
    if join {
        let (g, ts) = &grids[0];
        join::city(args, s, name, (g, ts), &out, &stage.0, cancel)?;
        if !args.ids {
            obsolete.push(root.join(format!("{name}.ids.tsv")));
        }
        if grid.strip.is_none() && !s.output.keep_tiles {
            fs::remove_dir_all(&out)?;
            for k in ["NOTICE.txt", "set.json", "report.json"] {
                obsolete.push(dest.join(k));
            }
            if !info["terrain"].is_null() {
                fs::create_dir_all(&out)?;
                info.as_object_mut().unwrap().remove("city");
                json_file(&out.join("set.json"), &info)?;
            }
        }
    }
    check(cancel)?;
    stage.publish(&root, obsolete)?;
    Ok(report)
}

// PROCESS_MEMORY_COUNTERS contains two DWORDs followed by eight SIZE_Ts.
#[cfg(windows)]
pub fn memory() -> [Option<usize>; 3] {
    #[repr(C)]
    struct Counters {
        size: u32,
        faults: u32,
        peak: usize,
        rest: [usize; 7],
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut std::ffi::c_void;
        fn K32GetProcessMemoryInfo(
            process: *mut std::ffi::c_void,
            counters: *mut Counters,
            size: u32,
        ) -> i32;
    }
    let size = std::mem::size_of::<Counters>() as u32;
    let mut c = Counters {
        size,
        faults: 0,
        peak: 0,
        rest: [0; 7],
    };
    // SAFETY: a valid pseudo-handle and a writable buffer matching the supplied size.
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut c, size) };
    [c.rest[0], c.peak, c.rest[6]].map(|v| (ok != 0).then_some(v))
}
#[cfg(not(windows))]
pub fn memory() -> [Option<usize>; 3] {
    [None; 3]
}
pub fn peak_working_set() -> Option<usize> {
    memory()[1]
}

// Shared by world resume and publication. The caller verifies city payloads first.
pub(super) fn verify_components(
    path: &Path,
    h: &Value,
    g: &Grid,
    t: Q,
    release: &str,
    settings: &Value,
    extras: &settings::Extras,
) -> Result<Option<terrabake_reader::extras::Extras>> {
    let extra = verify_city_and_extras(
        || fs::File::open(path.with_extension("extras.parquet")).context("open extras"),
        h,
        g,
        t,
        release,
        settings,
        extras,
        verify::Verify::Full,
    )?;
    join::read_sources(path, h, None).context("invalid sources")?;
    Ok(extra)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn verify_city_and_extras(
    open_extras: impl FnOnce() -> Result<fs::File>,
    h: &Value,
    g: &Grid,
    t: Q,
    release: &str,
    settings: &Value,
    extras: &settings::Extras,
    mode: verify::Verify,
) -> Result<Option<terrabake_reader::extras::Extras>> {
    ensure!(
        h["format"] == "citymap" && h["tool"]["version"] == tool()["version"],
        "incompatible city format or tool"
    );
    ensure!(
        !release.is_empty() && h["release"] == release,
        "incompatible release"
    );
    ensure!(h["settings"] == *settings, "incompatible settings");
    ensure!(
        h["tile"] == g.tile(t)
            && h["system"] == g.system()
            && h["unit_m"].as_f64() == Some(g.unit)
            && h["extent_m"] == json!(g.extent(t, t, 0.)),
        "incompatible tile or grid"
    );
    let fields = extras.fields().into_iter().enumerate();
    let fields = fields.fold(0, |mask, (i, (_, on))| mask | (u32::from(on) << i));
    if fields == 0 {
        return Ok(None);
    }
    let full = mode == verify::Verify::Full;
    let data = terrabake_reader::extras::verify_open_file(h, open_extras()?, full)?;
    ensure!(data.available == fields, "incompatible extras settings");
    Ok(Some(data))
}

#[test]
fn stage_rolls_back_when_set_metadata_cannot_be_installed() -> Result<()> {
    let root = tempfile::tempdir()?;
    let stage = Stage::new(root.path(), "demo")?;
    let file = "1_2.city.parquet";
    fs::write(root.path().join(file), b"original")?;
    fs::write(stage.0.join(file), b"replacement")?;
    // The final rename must fail after the city file has been installed.
    fs::create_dir(root.path().join("set.json"))?;
    fs::write(stage.0.join("set.json"), b"{}")?;
    assert!(stage.publish(root.path(), vec![]).is_err());
    assert_eq!(fs::read(root.path().join(file))?, b"original");
    Ok(())
}

#[test]
fn extras_warning_only_for_discarded_companions() -> Result<()> {
    let mut s = settings::shipped()?;
    s.output.join = true;
    assert!(extras_warning(&s).is_none());
    let file: Value = toml::from_str(include_str!("../bake.toml"))?;
    for key in terrabake_reader::extras::FIELDS {
        let mut one = file.clone();
        one["output"]["join"] = json!(true);
        one["extras"][key] = json!(true);
        let mut s = settings::bake(one)?;
        assert!(
            extras_warning(&s)
                .unwrap()
                .contains("output.keep_tiles = true")
        );
        s.output.keep_tiles = true;
        assert!(extras_warning(&s).is_none());
        s.output.keep_tiles = false;
        s.output.join = false;
        assert!(extras_warning(&s).is_none());
        s.output.join = true;
        s.tiles.mode = Mode::Grid;
        assert!(extras_warning(&s).is_none());
    }
    Ok(())
}
