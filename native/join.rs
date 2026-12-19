use super::*;
use arrow_array::{Array, ListArray, StringArray, UInt8Array, UInt32Array};
use arrow_schema::DataType;
use geos::{Geom, Geometry, GeometryTypes};
use parquet::arrow::arrow_reader::ParquetRecordBatchReaderBuilder as Reader;
use pipeline::*;

pub fn read(p: &Path, with_ids: bool) -> Result<(Value, Vec<Row>)> {
    let (h, mut rows) = read_city(fs::read(p.with_extension("city.parquet"))?)?;
    read_sources(p, &h, Some(&mut rows))?;
    if with_ids {
        read_ids(p, &mut rows)?;
    }
    Ok((h, rows))
}

fn read_ids(p: &Path, rows: &mut [Row]) -> Result<()> {
    let txt = fs::read_to_string(p.with_extension("ids.tsv"))?;
    let mut ids = txt.lines();
    ensure!(ids.next() == Some("layer\tindex\tid"), "wrong id header");
    let mut counts = [0u32; LAYERS.len()];
    for row in rows {
        let mut fields = ids.next().context("missing id")?.split('\t');
        let count = &mut counts[row.layer as usize];
        ensure!(fields.next() == Some(row.name()), "wrong id layer");
        let index = fields.next().context("missing id index")?.parse::<u32>()?;
        ensure!(index == *count, "wrong id index for {}", row.name());
        row.id = fields.next().context("missing identifier")?.into();
        ensure!(fields.next().is_none(), "extra id fields");
        *count += 1;
    }
    ensure!(ids.next().is_none(), "extra ids");
    Ok(())
}

// A resume needs the same key and dataset checks as a join, without allocating geometry.
pub(super) fn read_sources(p: &Path, h: &Value, rows: Option<&mut [Row]>) -> Result<()> {
    scan_sources(p, h, rows, |_, _, _| {})
}

// Publication consumes borrowed dataset names while the Arrow batch is alive.
pub(super) fn scan_sources(
    p: &Path,
    h: &Value,
    rows: Option<&mut [Row]>,
    observe: impl FnMut(i8, &str, bool),
) -> Result<()> {
    let path = p.with_extension("sources.parquet");
    scan_source_file(fs::File::open(&path)?, h, rows, observe)
        .with_context(|| path.display().to_string())
}

pub(super) fn scan_source_file(
    file: fs::File,
    h: &Value,
    mut rows: Option<&mut [Row]>,
    mut observe: impl FnMut(i8, &str, bool),
) -> Result<()> {
    let mut counts = [0u32; LAYERS.len()];
    let groups = h["row_groups"].as_array().context("missing row groups")?;
    let mut expected = groups
        .iter()
        .flat_map(|g| std::iter::repeat_n(&g["layer"], g["rows"].as_u64().unwrap() as usize));
    let mut off = 0;
    let reader = Reader::try_new(file)?;
    let schema = reader.schema();
    for (name, kind) in [
        ("layer", DataType::UInt8),
        ("index", DataType::UInt32),
        ("first_dataset", DataType::Utf8),
    ] {
        ensure!(
            schema.field_with_name(name)?.data_type() == &kind,
            "invalid source column {name}"
        );
    }
    ensure!(
        matches!(schema.field_with_name("datasets")?.data_type(), DataType::List(f) if f.data_type()==&DataType::Utf8),
        "invalid datasets column"
    );
    for b in reader.build()? {
        let b = b?;
        let layers = codec::array::<UInt8Array>(&b, "layer").context("bad source layer")?;
        let indices = codec::array::<UInt32Array>(&b, "index").context("bad source index")?;
        let lists = codec::array::<ListArray>(&b, "datasets").context("missing datasets")?;
        let sources = lists
            .values()
            .as_any()
            .downcast_ref::<StringArray>()
            .context("bad source type")?;
        let first =
            codec::array::<StringArray>(&b, "first_dataset").context("missing first dataset")?;
        ensure!(
            layers.null_count() + indices.null_count() + lists.null_count() + sources.null_count()
                == 0,
            "null source key or dataset"
        );
        for (i, w) in lists.value_offsets().windows(2).enumerate() {
            let layer = layers.value(i);
            let count = counts
                .get_mut(layer as usize)
                .context("unknown source layer")?;
            ensure!(
                *expected.next().context("excess sources")? == layer && indices.value(i) == *count,
                "wrong source key at row {off}"
            );
            *count += 1;
            let names = (w[0]..w[1]).map(|j| sources.value(j as usize));
            let pos = if first.is_valid(i) {
                Some(
                    names
                        .clone()
                        .position(|name| name == first.value(i))
                        .context("first dataset absent from source list")?,
                )
            } else {
                None
            };
            if let Some(ref mut rows) = rows {
                let row = rows.get_mut(off).context("excess sources")?;
                ensure!(row.layer as u8 == layer, "wrong row layer");
                let mut names: Vec<_> = names.map(str::to_owned).collect();
                if let Some(pos) = pos {
                    names.swap(0, pos);
                }
                row.sources = names.into();
                row.no_first_dataset = pos.is_none();
            } else {
                for (index, name) in names.enumerate() {
                    observe(layer as i8, name, pos == Some(index));
                }
            }
            off += 1;
        }
    }
    ensure!(
        expected.next().is_none() && rows.is_none_or(|r| r.len() == off),
        "missing sources"
    );
    Ok(())
}

fn extend(a: &mut Row, mut b: Row, joint: u8) {
    let n = a.points().count();
    let m = b.points().count();
    let skip = usize::from(joint != 0);
    let drop = usize::from(joint == 1);
    if !a.zs.is_empty() || !b.zs.is_empty() {
        a.zs.resize(n - drop, 0);
        b.zs.resize(m, 0);
        a.zs.extend(&b.zs[skip..]);
    }
    if joint == 0 {
        a.parts.append(&mut b.parts);
    } else {
        let pts = &mut a.parts.last_mut().unwrap().pts;
        if drop > 0 {
            pts.pop();
        }
        pts.extend(&b.parts[0].pts[1..]);
    }
    if let (Some(x), Some(y)) = (&mut a.road, b.road) {
        let off = n - skip;
        for s in y.spans.as_chunks::<4>().0 {
            x.spans
                .extend([s[0], s[1], s[2] + off as i32, s[3] + off as i32]);
        }
        lines::merge_spans(&mut x.spans);
        let mut v = vec![];
        for s in x.spans.as_chunks::<4>().0 {
            if joint != 0 && s[2] == s[3] && s[2] == off as i32 {
                continue;
            }
            v.extend([
                s[0],
                s[1],
                s[2] - i32::from(drop > 0 && s[2] as usize > off),
                s[3] - i32::from(drop > 0 && s[3] as usize >= off),
            ]);
        }
        x.spans = v;
        x.nodes
            .extend(y.nodes.into_iter().map(|(i, k)| (i + off - drop, k)));
        x.nodes.dedup_by_key(|v| v.0);
    }
    a.cuts[1] = b.cuts[1];
}
/// Whether `r` goes on from `prev`: at a cut, from its last point, or as its next part.
fn goes_on(prev: &Row, r: &Row) -> bool {
    let code = prev.cuts[1];
    code == r.cuts[0]
        && (code == 0
            || prev.points().last() == r.points().next()
                && prev.zs.last().copied().unwrap_or(0) == r.z(0))
}
// The reference breaks Morton ties by the earliest contributing tile row.
// Keep this independent of the representative ID and geometry traversal.
type Piece = (usize, Row);
fn weld(mut pieces: Vec<Piece>) -> Vec<Piece> {
    pieces.sort_by_key(|(_, r)| r.distance());
    let mut pieces = pieces.into_iter().map(Some).collect::<Vec<_>>();
    fn row(p: &Option<Piece>) -> &Row {
        &p.as_ref().unwrap().1
    }
    let mut runs = Vec::<Piece>::new();
    for n in 0..pieces.len() {
        if let Some((_, prev)) = runs.last()
            && prev.cuts[1] != 0
            && !goes_on(prev, row(&pieces[n]))
        {
            // of pieces at the same distance, the one that goes on from the run at a cut
            // comes first
            let at = row(&pieces[n]).distance();
            if let Some(m) = (n + 1..pieces.len())
                .take_while(|&m| row(&pieces[m]).distance() == at)
                .find(|&m| goes_on(prev, row(&pieces[m])))
            {
                pieces.swap(n, m);
            }
        }
        let (position, r) = pieces[n].take().unwrap();
        if let Some((first, prev)) = runs.last_mut()
            && goes_on(prev, &r)
        {
            *first = (*first).min(position);
            let code = prev.cuts[1];
            extend(prev, r, code);
            continue;
        }
        runs.push((position, r));
    }
    if runs.len() == 1 && runs[0].1.distance() == 0 && runs[0].1.cuts == [0, 0] {
        runs[0].1.line = None;
    }
    runs
}
fn shape(r: &Row) -> Result<Geometry> {
    let ring = |p: &Part| -> Result<Geometry> {
        let mut v = p.pts.iter().copied().map(xy).collect::<Vec<_>>();
        v.push(v[0]);
        Ok(Geometry::create_linear_ring(geos::CoordSeq::new_from_vec(
            &v,
        )?)?)
    };
    Ok(Geometry::create_polygon(
        ring(&r.parts[0])?,
        r.parts[1..].iter().map(ring).collect::<Result<Vec<_>>>()?,
    )?)
}
fn polygons(src: Vec<Piece>, n: i32) -> Result<Vec<Piece>> {
    // Only connected components sharing a positive length of a tile border can merge.
    let mut linked = BTreeMap::<_, Vec<(i32, i32, usize, bool)>>::new();
    let mut parent: Vec<_> = (0..src.len()).collect();
    fn find(p: &mut [usize], mut i: usize) -> usize {
        while p[i] != i {
            p[i] = p[p[i]];
            i = p[i];
        }
        i
    }
    for (i, (_, r)) in src.iter().enumerate() {
        for part in &r.parts {
            for (a, b) in part.pts.iter().zip(part.pts.iter().cycle().skip(1)) {
                for k in 0..2 {
                    if a[k] == b[k] && a[k] % n == 0 {
                        let (u, v) = (a[1 - k], b[1 - k]);
                        let (lo, hi) = (u.min(v), u.max(v));
                        let edges = linked.entry((r.layer, r.kind, k, a[k])).or_default();
                        for &(x, y, j, side) in &*edges {
                            if side != (u < v) && lo < y && hi > x {
                                let a = find(&mut parent, i);
                                let b = find(&mut parent, j);
                                parent[a.max(b)] = a.min(b);
                            }
                        }
                        edges.push((lo, hi, i, u < v));
                    }
                }
            }
        }
    }
    let mut groups = BTreeMap::<_, Vec<Piece>>::new();
    for (i, row) in src.into_iter().enumerate() {
        groups.entry(find(&mut parent, i)).or_default().push(row);
    }
    let mut out = vec![];
    for mut group in groups.into_values() {
        if group.len() == 1 {
            out.push(group.pop().unwrap());
            continue;
        }
        let parts = group
            .iter()
            .map(|(_, r)| shape(r))
            .collect::<Result<Vec<_>>>()?;
        let Ok(union) = Geometry::create_geometry_collection(parts)?.unary_union_prec(1.) else {
            out.extend(group);
            continue;
        };
        let first = group[0].0;
        let mut row = group
            .iter()
            .min_by_key(|(i, r)| (&r.id, *i))
            .unwrap()
            .1
            .clone();
        let mut names = group
            .iter()
            .flat_map(|(_, r)| r.sources.iter().cloned())
            .collect::<BTreeSet<_>>();
        let mut sources = Vec::with_capacity(names.len());
        if !row.no_first_dataset
            && let Some(name) = row.sources.first()
        {
            sources.push(names.take(name).unwrap());
        }
        sources.extend(names);
        row.sources = sources.into();
        let mut merged = vec![];
        for p in geometry::parts(&union, GeometryTypes::Polygon)? {
            row.parts = geometry::rings(&p, 1., 0., Some(([0, 0], -n)))?;
            if row.parts.is_empty() {
                merged.clear();
                break;
            }
            merged.push((first, row.clone()));
        }
        out.extend(if merged.is_empty() { group } else { merged });
    }
    Ok(out)
}
fn validate_tile(header: &Value, g: &Grid, t: Q, set: &Value) -> Result<()> {
    ensure!(
        header["tile"] == g.tile(t)
            && header["system"] == g.system()
            && num(&header["unit_m"])? == g.unit,
        "incompatible tile {t:?}"
    );
    ensure!(
        header["tool"]["version"] == env!("CARGO_PKG_VERSION"),
        "unsupported tool at {t:?}"
    );
    if g.strip.is_none() {
        for k in ["release", "settings"] {
            ensure!(header[k] == set["city"][k], "set {k} mismatch at {t:?}");
        }
        ensure!(
            header["tool"]["version"] == set["city"]["tool"]["version"],
            "set tool mismatch at {t:?}"
        );
    }
    Ok(())
}

pub fn city(
    args: &Args,
    s: &Value,
    name: &str,
    (g, ts): (&Grid, &[Q]),
    folder: &Path,
    out: &Path,
    cancel: &AtomicBool,
) -> Result<()> {
    let clock = std::time::Instant::now();
    let dir = folder.join(g.folder());
    let set = read_json(&folder.join("set.json"))?;
    let mut all = vec![];
    let mut polys = vec![];
    let mut keys = BTreeMap::<_, Vec<_>>::new();
    let mut h = Value::Null;
    let mut graph = false;
    let with_ids = ts
        .iter()
        .all(|&t| dir.join(stem(t)).with_extension("ids.tsv").is_file());
    ensure!(!args.ids || with_ids, "missing tile ids");
    let mut borders = HashMap::new();
    let mut tile_anchors = HashMap::new();
    let mut ts = ts.to_vec();
    ts.sort_unstable_by_key(|&[i, j]| (j, i));
    let mut position = 0;
    for (i, &t) in ts.iter().enumerate() {
        check(cancel)?;
        let path = dir.join(stem(t));
        let (header, rows) = read(&path, with_ids).with_context(|| path.display().to_string())?;
        validate_tile(&header, g, t, &set)?;
        if h.is_null() {
            h = header.clone();
            graph = h["settings"]["segments"]["graph"] == true;
        }
        for k in ["settings", "release", "tool"] {
            ensure!(header[k] == h[k], "mixed {k} at {t:?}");
        }
        // the anchors of the tile's cut ends, as the city bake completed them over the whole
        // strip: a cut end the join leaves at the area's border keeps its tile's anchor
        if let Some(values) = header["cut_anchors"].as_array() {
            let mut values = values.iter();
            for end in rows.iter().flat_map(lines::cut_ends) {
                let mut v = [0i32; 3];
                for x in &mut v {
                    *x = values
                        .next()
                        .and_then(Value::as_i64)
                        .context("cut_anchors")? as i32;
                }
                tile_anchors.entry(end).or_insert(v);
            }
        }
        let mut local = HashMap::new();
        for r in &rows {
            if let Some(road) = &r.road {
                let pts: Vec<_> = r.points().collect();
                for &(j, k) in &road.nodes {
                    let p = pts[j];
                    let id = (i as u64) << 32 | k;
                    if p.iter().any(|a| a % g.n == 0) {
                        local.insert(k, *borders.entry(p).or_insert(id));
                    }
                }
            }
        }
        for mut r in rows {
            if let Some(road) = &mut r.road {
                for (_, k) in &mut road.nodes {
                    *k = local.get(k).copied().unwrap_or((i as u64) << 32 | *k);
                }
            }
            if let Some((k, _)) = r.line {
                keys.entry((r.layer, k)).or_default().push((position, r));
            } else if matches!(r.layer, 3 | 5 | 8) {
                polys.push((position, r));
            } else {
                all.push((position, r));
            }
            position += 1;
        }
    }
    for v in keys.into_values() {
        all.extend(weld(v));
    }
    all.extend(polygons(polys, g.n)?);
    let [lo, hi] = bounds(ts.iter().copied());
    let extent = g.extent(lo, hi, 0.);
    let block = num(&h["settings"]["block_m"])?;
    ensure!(
        block > 0. && block % g.size == 0.,
        "block not divisible by tile size"
    );
    let n = (block / g.unit).round() as i32;
    let first = owner(lo.map(|x| x * g.n), n);
    let last = owner(hi.map(|x| (x + 1) * g.n), n);
    let nx = last[0] - first[0] + 1;
    for (_, r) in &mut all {
        let bb = bounds(r.points());
        let p = owner(center(bb), n);
        r.block = if r.layer == 10 || (0..2).any(|k| bb[1][k] - bb[0][k] > n) {
            -1
        } else {
            (p[1].clamp(first[1], last[1]) - first[1]) * nx + p[0].clamp(first[0], last[0])
                - first[0]
        };
    }
    all.sort_by_cached_key(|(position, r)| {
        let b = r.block.max(0);
        let k = [b % nx, b / nx];
        let origin = [(first[0] + k[0]) * n, (first[1] + k[1]) * n];
        (
            r.layer,
            r.block < 0,
            morton(k, [0, 0]),
            morton(r.location(), origin),
            *position,
        )
    });
    let mut all = all.into_iter().map(|(_, r)| r).collect::<Vec<_>>();
    number_nodes(&mut all);
    let mut grid = g.tile(lo);
    for k in ["corner", "i", "j"] {
        grid.as_object_mut().unwrap().remove(k);
    }
    let names = datasets(&all);
    let release = h["release"].as_str().context("missing release")?.to_owned();
    let mut header = json!({
        "tile_grid":grid, "unit_m":g.unit, "block_m":block, "block_min":first, "blocks_x":nx,
        "system":g.system(),"extent_m":extent,"box":g.bbox(extent),"release":release,
        "area":area_label(args,name)?,"settings":h["settings"],"attribution":credit(&release,&names),
        "license":"ODbL-1.0","tool":producer()
    });
    let kept = all
        .iter()
        .filter(|r| r.layer == 2)
        .enumerate()
        .filter(|(_, r)| r.line.is_some() && !r.zs.is_empty())
        .map(|(i, r)| (i, r.clone()))
        .collect();
    let tiles = lines::SeamRows::from([([0, 0], kept)]);
    if let Some(seams) = lines::seams(&tiles, g.unit).get_mut(&[0, 0]) {
        if !tile_anchors.is_empty() {
            let ends = tiles[&[0, 0]].iter().flat_map(|(_, r)| lines::cut_ends(r));
            for (n, end) in ends.enumerate() {
                if let (Some(v), Some(slot)) = (
                    tile_anchors.get(&end),
                    seams.anchors.get_mut(3 * n..3 * n + 3),
                ) {
                    slot.copy_from_slice(v);
                }
            }
        }
        seams.put(&mut header);
    }

    let bytes = codec::city(
        &all,
        header,
        graph,
        h["settings"]["zstd_level"].as_i64().context("zstd_level")? as i32,
    )?;
    check(cancel)?;
    fs::write(out.join(format!("{name}.city.parquet")), &bytes)?;
    if args.ids {
        ids(&out.join(format!("{name}.ids.tsv")), &all)?;
    }
    let mut credits = notice::Counts::default();
    for row in &all {
        credits.add(row);
    }
    let path = folder.join(if g.strip.is_some() {
        format!("{name}.report.json")
    } else {
        "report.json".into()
    });
    let mut report = if path.is_file() {
        read_json(&path)?
    } else {
        Value::Null
    };
    if g.strip.is_none() {
        for k in ["margin_m", "chunk"] {
            report["set"][k] = set["city"][k].clone();
        }
    }
    let label = area_label(args, name)?;
    let attribution = notice::City {
        key: name,
        name: label["name"].as_str().unwrap_or(name),
        release: &release,
        names: &names,
        grid: g,
        report: &report,
        settings: &h["settings"],
        config: s,
        count: ts.len(),
    }
    .text(&credits, Some((extent, with_ids)))?;
    fs::write(out.join(format!("{name}.NOTICE.txt")), attribution)?;
    let n = bytes.len();
    let sizes = report::sizes(
        report::encoded(bytes, &all)?,
        n,
        (extent[2] - extent[0]) * (extent[3] - extent[1]) / 1e6,
    );
    let mut joined = json!({"area":name,"tiles":ts.len(),"rows":all.len(),"bytes":n,"release":release,"sizes":sizes,"memory":report::memory(),"tool":tool(),"settings":s,"total_seconds":clock.elapsed().as_secs_f64()});
    if let Some(message) = report.get("extras_warning") {
        joined["extras_warning"] = message.clone();
    }
    json_file(&out.join(format!("{name}.report.json")), &joined)?;
    Ok(())
}
pub fn run(args: &Args, s: &Value, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let root = args.out();
    let stage =
        Stage::new(&root, &format!("{name}.join")).with_context(|| format!("join of {name}"))?;
    let mut groups = if s["tiles"]["mode"] == "point" {
        let dest = root.join(name);
        let meta = read_json(&dest.join("set.json"))?;
        let mut config = s.clone();
        config["tiles"]["size_m"] = meta["size_m"].clone();
        config["format"]["unit_m"] = meta["unit_m"].clone();
        let grid = Grid::new(pair(&meta["anchor"])?, None, &config)?;
        let mut ts = BTreeSet::new();
        for e in fs::read_dir(dest.join("tiles"))? {
            let file = e?.file_name();
            let file = file.to_string_lossy();
            if let Some(base) = file
                .strip_suffix(".city.parquet")
                .or_else(|| file.strip_suffix(".terrain.parquet"))
                && let Some((a, b)) = base.split_once('_')
            {
                ts.insert([a.parse()?, b.parse()?]);
            }
        }
        vec![(grid, ts.into_iter().collect())]
    } else {
        grids(&area(args, name, &Value::Null)?, s)?
    };
    ensure!(groups.len() == 1, "join needs a single strip");
    let (g, ts) = groups.remove(0);
    ensure!(!ts.is_empty(), "empty set");
    let home = folder(&root, name, &g);
    let set = read_json(&home.join("set.json"))?;
    if !set["city"].is_null() {
        city(args, s, name, (&g, &ts), &home, &stage.0, cancel)?;
    }
    // a grid area joins its terrain only when the strip holds a terrain tile for every tile
    // of its outline; else its city is joined alone
    let terrain = !set["terrain"].is_null()
        && (g.strip.is_none()
            || ts.iter().all(|&t| {
                home.join(g.folder())
                    .join(stem(t))
                    .with_extension("terrain.parquet")
                    .is_file()
            }));
    if terrain {
        terrain::join(args, s, name, (&g, &ts), (&home, &stage.0), None, cancel)?;
    }
    check(cancel)?;
    let obsolete = if !args.ids && !set["city"].is_null() {
        vec![root.join(format!("{name}.ids.tsv"))]
    } else {
        vec![]
    };
    stage.publish(&root, obsolete)?;
    let mut report = json!({"area":name,"tiles":ts.len()});
    if args.trace_memory {
        report["process_peak_working_set_bytes"] = json!(peak_working_set());
    }
    Ok(report)
}
