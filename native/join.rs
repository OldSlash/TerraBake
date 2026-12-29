use super::*;
use arrow_array::{Array, ListArray, StringArray, UInt8Array, UInt32Array};
use arrow_schema::DataType;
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
    scan_source_file(raw::open(&path)?, h, rows, observe)
        .with_context(|| path.display().to_string())
}

pub(super) fn scan_source_file(
    file: raw::Handle,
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
/// The figures of one layer's join.
#[derive(Default, Clone, Copy)]
struct JoinFigures {
    rows: usize,
    keyed: usize,
    joints: usize,
    part_joints: usize,
    written: usize,
    whole: usize,
    cut: usize,
    merged_pieces: usize,
    groups_merged: usize,
    polygons: usize,
    failed: usize,
    copied: usize,
}
impl JoinFigures {
    fn report(&self, layer: i8) -> Value {
        match layer {
            2 | 4 | 7 => json!({
                "features_in_tiles": self.rows,
                "cut_pieces_in_tiles": self.keyed,
                "joints_at_cuts": self.joints,
                "joints_of_parts": self.part_joints,
                "pieces_joined_away": self.joints + self.part_joints,
                "written": self.written,
                "joined_at_every_cut": self.whole,
                "cut_at_the_sets_border": self.cut,
                "adds_up": self.rows - self.joints - self.part_joints == self.written,
            }),
            3 | 5 | 8 => json!({
                "features_in_tiles": self.rows,
                "pieces_on_shared_borders": self.merged_pieces,
                "groups_merged": self.groups_merged,
                "polygons_from_merges": self.polygons,
                "groups_kept_unmerged": self.failed,
                "copied": self.copied,
                "written": self.written,
            }),
            _ => json!({"features_in_tiles": self.rows, "written": self.written}),
        }
    }
}
// Morton ties are broken by the earliest contributing tile row.
// Keep this independent of the representative ID and geometry traversal.
type Piece = (usize, Row);
fn weld(mut pieces: Vec<Piece>, figures: &mut JoinFigures) -> Vec<Piece> {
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
            // a joint at a cut, or the next part of a line
            if code == 0 {
                figures.part_joints += 1;
            } else {
                figures.joints += 1;
            }
            extend(prev, r, code);
            continue;
        }
        runs.push((position, r));
    }
    if runs.len() == 1 && runs[0].1.distance() == 0 && runs[0].1.cuts == [0, 0] {
        runs[0].1.line = None;
        figures.whole += 1;
    } else {
        figures.cut += runs.len();
    }
    runs
}
/// The rings of a row's polygon on the unit grid, turned for the non-zero rule: its shell
/// counter-clockwise, its holes clockwise.
fn shape(r: &Row) -> Vec<Vec<planar::IntPoint>> {
    r.parts
        .iter()
        .enumerate()
        .map(|(k, p)| planar::iturned(p.pts.iter().copied().map(planar::ipoint).collect(), k == 0))
        .collect()
}
fn polygons(src: Vec<Piece>, n: i32, figures: &mut [JoinFigures; 12]) -> Result<Vec<Piece>> {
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
        let f = &mut figures[group[0].1.layer as usize];
        if group.len() == 1 {
            f.copied += 1;
            f.written += 1;
            out.push(group.pop().unwrap());
            continue;
        }
        let rings: Vec<_> = group.iter().flat_map(|(_, r)| shape(r)).collect();
        let union = planar::int_overlay(
            &rings,
            &[],
            planar::OverlayRule::Subject,
            planar::FillRule::NonZero,
        );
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
        for p in &union {
            row.parts = geometry::rings(&planar::ipolygon(p), 1., 0., Some(([0, 0], -n)));
            if row.parts.is_empty() {
                merged.clear();
                break;
            }
            merged.push((first, row.clone()));
        }
        if merged.is_empty() {
            f.failed += 1;
            f.copied += group.len();
            f.written += group.len();
            out.extend(group);
        } else {
            f.groups_merged += 1;
            f.merged_pieces += group.len();
            f.polygons += merged.len();
            f.written += merged.len();
            out.extend(merged);
        }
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
    s: &settings::Bake,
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
    let mut figures = [JoinFigures::default(); 12];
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
            let f = &mut figures[r.layer as usize];
            f.rows += 1;
            f.keyed += usize::from(r.line.is_some());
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
    for ((layer, _), v) in keys {
        all.extend(weld(v, &mut figures[layer as usize]));
    }
    all.extend(polygons(polys, g.n, &mut figures)?);
    for f in &mut figures {
        f.written = 0;
    }
    for (_, r) in &all {
        figures[r.layer as usize].written += 1;
    }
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
    let block_of = |r: &Row| {
        let bb = bounds(r.points());
        let p = owner(center(bb), n);
        if r.layer == 10 || (0..2).any(|k| bb[1][k] - bb[0][k] > n) {
            -1
        } else {
            (p[1].clamp(first[1], last[1]) - first[1]) * nx + p[0].clamp(first[0], last[0])
                - first[0]
        }
    };
    for (_, r) in &mut all {
        r.block = block_of(r);
    }
    let place = |r: &Row| {
        let b = r.block.max(0);
        let k = [b % nx, b / nx];
        let origin = [(first[0] + k[0]) * n, (first[1] + k[1]) * n];
        (
            r.layer,
            r.block < 0,
            morton(k, [0, 0]),
            morton(r.location(), origin),
        )
    };
    all.sort_by_cached_key(|(position, r)| (place(r), *position));
    let mut all = all.into_iter().map(|(_, r)| r).collect::<Vec<_>>();
    number_nodes(&mut all);
    let mut grid = g.tile(lo);
    for k in ["corner", "i", "j"] {
        grid.as_object_mut().unwrap().remove(k);
    }
    let release = h["release"].as_str().context("missing release")?.to_owned();
    let mut header = json!({
        "tile_grid":grid, "unit_m":g.unit, "block_m":block, "block_min":first, "blocks_x":nx,
        "system":g.system(),"extent_m":extent,"box":g.bbox(extent),"release":release,
        "area":area_label(args,name)?,"settings":h["settings"],"license":"ODbL-1.0","tool":producer()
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
    let mut corrections = None;
    if s.corrections.enabled {
        check(cancel)?;
        let threads = rayon::current_num_threads();
        let (rows, counts) =
            terrabake_glb::corrections::correct(&mut header, all, threads, &Default::default())?;
        all = rows;
        // a tree beside its mapped place may lie in another block
        let trees = all.partition_point(|r| r.layer < 6)..all.partition_point(|r| r.layer <= 6);
        for r in &mut all[trees.clone()] {
            r.block = block_of(r);
        }
        all[trees].sort_by_cached_key(place);
        figures[6].written = all.iter().filter(|r| r.layer == 6).count();
        corrections = Some(counts.report());
    }
    let names = datasets(&all);
    header["attribution"] = json!(credit(&release, &names));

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
    // the join's report
    let mut from = json!({"mode": g.mode()});
    if let Some(strip) = g.strip {
        from["strip"] = json!(strip);
    }
    let set_report = &report["set"];
    from["folder"] = json!(match g.strip {
        Some(_) => format!("grid/{}", g.folder()),
        None => name.to_owned(),
    });
    from["tiles"] = json!(ts.len());
    from["size_m"] = json!(g.size);
    from["unit_m"] = json!(g.unit);
    from["margin_m"] = set_report["margin_m"].clone();
    from["chunk"] = set_report["chunk"].clone();
    from["box"] = set_report["fetched_box"].clone();
    let layers: serde_json::Map<String, Value> = (0..12)
        .filter(|&l| figures[l].rows > 0)
        .map(|l| (LAYERS[l].to_owned(), figures[l].report(l as i8)))
        .collect();
    let rule = if with_ids {
        "the first source of its piece of smallest Overture id, from the tiles' id files"
    } else {
        "the first source of its first piece in the order of the tiles (by j, then i) and of \
         the rows in a tile; the set has no id files, which alone name the Overture ids"
    };
    let mut joined = json!({
        "area": name, "name": label["name"], "release": release, "tool": tool(),
        "settings": h["settings"], "joined_from": from,
        "extent_m": extent, "block_m": block, "block_min": first, "blocks_x": nx,
        "first_source_rule": rule, "layers": layers, "sizes": sizes,
        "sources": credits.report(),
        "total_seconds": clock.elapsed().as_secs_f64(), "memory": report::memory(),
    });
    if let Some(counts) = corrections {
        joined["corrections"] = counts;
    }
    json_file(&out.join(format!("{name}.report.json")), &joined)?;
    Ok(())
}
pub fn run(args: &Args, s: &settings::Bake, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let root = args.out();
    let stage =
        Stage::new(&root, &format!("{name}.join")).with_context(|| format!("join of {name}"))?;
    let mut groups = if s.tiles.mode == settings::Mode::Point {
        let dest = root.join(name);
        let meta = read_json(&dest.join("set.json"))?;
        let (size, unit) = (num(&meta["size_m"])?, num(&meta["unit_m"])?);
        let grid = Grid::new(pair(&meta["anchor"])?, None, size, unit)?;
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
