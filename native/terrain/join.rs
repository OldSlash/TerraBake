//! The points around the anchors of city tiles, and the joined terrain file.
use super::*;

pub(super) fn anchors(path: &Path, cell: i32) -> Result<Vec<Q>> {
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

/// The four grid points of an anchor cell, in the order (i, j), (i + 1, j), (i, j + 1),
/// (i + 1, j + 1): heights in height units and the header entries of their sources without
/// `points` (None for a point without data). None for a cell whose terrain is not baked.
type CellPoints = Option<[(i32, Option<Value>); 4]>;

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
    pub(super) fn points(&mut self, cell: Q) -> Result<CellPoints> {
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
    pub(super) fetch: &'a Fetch,
    pub(super) held: Option<Held>,
    pub(super) grid: &'a Grid,
    pub(super) cell: f64,
    pub(super) unit: f64,
}
impl Sampler<'_> {
    /// A cell's four points with their sources as positions in `sources`: from the fetch,
    /// else from the strip's terrain tile that holds them, else as not baked.
    fn points(&mut self, c: Q, sources: &mut Vec<Value>) -> Result<[Sample; 4]> {
        let mut v = [(0, -1); 4];
        let found = self
            .fetch
            .reader()
            .cell(self.grid, c, self.cell, self.unit)?;
        if let Some(found) = found.points {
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
pub(super) fn merge_samples(
    raster: &mut Raster,
    b: &RecordBatch,
    at: Q,
    k: i32,
    index: &[i8],
) -> Result<()> {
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
    s: &settings::Bake,
    name: &str,
    (g, ts): (&Grid, &[Q]),
    (home, out): (&Path, &Path),
    mut sampler: Option<Sampler<'_>>,
    cancel: &AtomicBool,
) -> Result<()> {
    let clock = std::time::Instant::now();
    let settings::TerrainGrid {
        block_m,
        zstd_level: level,
        ..
    } = terrain_file(args)?.grid;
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
    let block = block_m.get();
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
    // the terrain join's report:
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
