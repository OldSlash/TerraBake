//! Set accounting uses source identity before cutting or union. Keep only
//! fingerprints, counts and samples between chunks, never the input geometries.
use super::*;
use analysis::round;
use std::collections::HashSet;
#[derive(serde::Serialize)]
struct Estimate<'a> {
    key: Option<&'a str>,
    km2: f64,
    tiles: u64,
    chunks: usize,
    chunk: Option<u64>,
    margin_m: Option<f64>,
    unit_m: f64,
    size_m: f64,
    chunk_bytes: f64,
    seconds: f64,
    farthest_m: f64,
    distortion_cm_per_km: f64,
    source: &'static str,
}

fn add(v: &mut Value, k: &str, n: i64) {
    v[k] = json!(v[k].as_i64().unwrap_or(0) + n);
}
pub fn columns(
    h: &Value,
    meta: &parquet::file::metadata::ParquetMetaData,
    layers: &mut Value,
) -> Result<()> {
    for (i, group) in meta.row_groups().iter().enumerate() {
        let code = h["row_groups"][i]["layer"].as_u64().context("no layer")? as usize;
        let name = *LAYERS.get(code).context("bad layer")?;
        let entry = &mut layers[name];
        add(entry, "features", group.num_rows());
        for c in group.columns() {
            let path = c.column_path().string();
            let k = path.trim_end_matches(".list.element");
            for (key, count) in [
                ("stored", c.compressed_size()),
                ("raw", c.uncompressed_size()),
            ] {
                add(entry, key, count);
                add(&mut entry["columns"][k], key, count)
            }
        }
    }

    Ok(())
}
pub fn sizes(layers: Value, bytes: usize, km2: f64) -> Value {
    let mut stats = json!({"file_bytes":bytes});
    let total = layers
        .as_object()
        .unwrap()
        .values()
        .map(|v| v["stored"].as_i64().unwrap())
        .sum::<i64>();
    let per = |l: &str, k: &str| {
        layers[l][k]
            .as_f64()
            .filter(|n| *n > 0.)
            .map(|n| round(layers[l]["stored"].as_f64().unwrap() / n, 3))
    };
    stats["bytes_per_building"] = json!(per("buildings", "features"));
    stats["bytes_per_building_vertex"] = json!(per("buildings", "vertices"));
    stats["bytes_per_line_vertex"] = json!(per("segments", "vertices"));
    stats["bytes_per_km2"] = json!(round(bytes as f64 / km2, 1));
    stats["layers"] = layers;
    stats["header_bytes"] = json!(bytes as i64 - total);

    stats
}

pub fn encoded(data: Vec<u8>, rows: &[Row]) -> Result<Value> {
    let (header, reader) = codec::inspect(data.into())?;
    let mut sizes = json!({});
    columns(&header, reader.metadata(), &mut sizes)?;
    let mut vertices = [0; 12];
    for r in rows {
        vertices[r.layer as usize] += r.points().count() as i64
    }
    for (i, &n) in vertices.iter().enumerate() {
        if n > 0 {
            add(&mut sizes[LAYERS[i]], "vertices", n)
        }
    }
    Ok(sizes)
}
pub fn accumulate(total: &mut Value, part: &Value) {
    for (k, v) in part.as_object().unwrap() {
        if let Some(n) = v.as_i64() {
            add(total, k, n)
        } else {
            accumulate(&mut total[k], v)
        }
    }
}
pub fn memory() -> Value {
    let [rss, peak, private] = pipeline::memory();
    json!({"process_resident":rss,"process_peak_resident":peak,"process_peak_private":private,"arrow_pool_peak":null})
}
fn quantile(sorted: &[usize], q: f64) -> Option<f64> {
    let end = sorted.len().checked_sub(1)?;
    let i = end as f64 * q;
    let a = sorted[i as usize] as f64;
    Some(a + (sorted[i.ceil() as usize] as f64 - a) * i.fract())
}
fn distribution(mut sample: Vec<usize>) -> Value {
    sample.sort_unstable();
    let mean = if sample.is_empty() {
        None
    } else {
        Some(round(
            sample.iter().sum::<usize>() as f64 / sample.len() as f64,
            3,
        ))
    };
    json!({"median":quantile(&sample,0.5),"mean":mean,"p95":quantile(&sample,0.95)})
}
pub fn tile_sizes(mut sizes: Vec<usize>, empty: usize) -> Value {
    sizes.sort_unstable();
    json!({"count":sizes.len(),"smallest_bytes":sizes.first(),"median_bytes":quantile(&sizes,0.5),"largest_bytes":sizes.last(),"without_features":empty})
}
#[derive(Default)]
pub struct Chunk {
    pub read: Value,
    // A zero-length reason means that a piece was emitted.
    events: Vec<(i8, u64, &'static str, u32)>,
    pub merges: Value,
    pub input_areas: HashMap<(i8, u64), i128>,
    pub segments: Vec<Segment>,
}
impl Chunk {
    pub fn before(&mut self, n: usize) {
        self.events.last_mut().unwrap().3 = n as u32;
    }
    pub fn replace_reason(&mut self, r: &'static str) {
        self.events.last_mut().unwrap().2 = r;
    }
    pub fn merge(&mut self, layer: i8, k: i16, n: usize, failed: bool) {
        let f = &mut self.merges[LAYERS[layer as usize]]["merge"][k.to_string()];
        add(f, "polygons_in", n as i64);
        add(f, "failed", failed as i64);
    }
    pub fn input(&mut self, layer: i8, id: &str, reason: &'static str, before: usize) {
        self.events.push((layer, key(id), reason, before as u32));
    }
}
// Input and output areas use twice the exact area in integer grid units.
#[derive(Default)]
struct PolygonTotals {
    inputs: i128,
    held: i128,
    perimeter_m: f64,
}

impl PolygonTotals {
    fn record(&mut self, parts: &[Part], unit: f64) -> f64 {
        let mut twice = 0;
        for part in parts {
            let area = geometry::twice_area(&part.pts);
            twice += if part.role == 1 { -area } else { area };
            for (a, b) in part.pts.iter().zip(part.pts.iter().cycle().skip(1)) {
                self.perimeter_m += len(xy(*a), xy(*b)) * unit;
            }
        }
        self.held += twice;
        twice as f64 * 0.5 * unit * unit
    }

    fn finish(&self, f: &mut Value, unit: f64, tiles_km2: f64, tolerance_m: f64) {
        let km2 = |twice: i128| round(twice as f64 * unit * unit / 2. / 1e6, 4);
        let inputs = km2(self.inputs);
        let held = km2(self.held);
        let perimeter = round(self.perimeter_m / 1000., 4);
        let capacity = round(tiles_km2, 4);
        f["area_km2_inputs"] = json!(inputs);
        f["in_tiles"]["area_km2_in_tiles"] = json!(held);
        f["in_tiles"]["perimeter_km_in_tiles"] = json!(perimeter);
        f["in_tiles"]["tiles_km2"] = json!(capacity);
        // Allow simplification along the perimeter and a square metre for rounding.
        f["areas_consistent"] = json!(
            held <= inputs + perimeter * tolerance_m / 1000. + 1e-6 && held <= capacity + 1e-6
        );
    }
}

#[derive(Default)]
pub struct Set {
    polygons: [PolygonTotals; 12],
    inputs: [HashMap<u64, (&'static str, u32)>; 12],
    figures: Value,
    sources: BTreeMap<String, usize>,
    after: Vec<usize>,
    lines: Vec<usize>,
    roads: Segments,
    nodes: HashSet<(Option<i32>, u64)>,
    borders: HashSet<(Option<i32>, u64)>,
    records: Vec<Value>,
    seconds: f64,
    peak: f64,
    far: f64,
}
impl Set {
    pub fn chunk(
        &mut self,
        chunk: Chunk,
        tiles: &Tiles,
        g: &Grid,
        s: &Value,
        seconds: f64,
    ) -> Result<()> {
        let [lo, hi] = bounds(tiles.keys().copied());
        let margin = num(&s["tiles"]["margin_m"])?;
        let [w, south, e, n] = g.extent(lo, hi, margin);
        let net = (e - w) * (n - south) / 1e6;
        let area = tiles.len() as f64 * g.size * g.size / 1e6;
        self.seconds += 0.146 * area + 0.123 * net;
        self.peak = self.peak.max(6.29 * area + 1.79 * net);
        self.far = self.far.max((w + margin).abs()).max((e - margin).abs());
        let mut m = memory();
        m["process_peak_resident"] = json!(
            m["process_peak_resident"].as_u64().max(
                self.records
                    .last()
                    .and_then(|r| r["memory"]["process_peak_resident"].as_u64())
            )
        );
        self.records.push(json!({"number":self.records.len(),"strip":g.strip,"columns":[lo[0],hi[0]],"rows":[lo[1],hi[1]],"tiles":tiles.len(),"read":chunk.read,"seconds":seconds,"memory":m}));
        if !chunk.merges.is_null() {
            accumulate(&mut self.figures, &chunk.merges)
        }
        for (layer, id, reason, before) in chunk.events {
            let v = self.inputs[layer as usize]
                .entry(id)
                .or_insert((reason, before));
            if reason.is_empty() && !v.0.is_empty() {
                // One source can be present in multiple chunks and produce many pieces.
                if let Some(whole) = chunk.input_areas.get(&(layer, id)) {
                    self.polygons[layer as usize].inputs += whole;
                }
                v.0 = ""
            }
            v.1 = v.1.max(before)
        }
        for seg in chunk.segments {
            let entry = self.inputs[2]
                .entry(key(&seg.id))
                .or_insert(("outside the tiles", 0));
            if !entry.0.is_empty() {
                entry.0 = "";
                self.roads.record(&mut self.figures["segments"], seg)
            }
        }
        for r in tiles.values().flatten() {
            self.feature(r, g, s["segments"]["graph"] == true);
        }
        Ok(())
    }
    fn feature(&mut self, r: &Row, g: &Grid, graph_enabled: bool) {
        let f = &mut self.figures[r.name()];
        let count = r.points().count();
        add(&mut f["by_kind"], &r.kind.to_string(), 1);
        for src in r.sources.iter() {
            *self.sources.entry(src.clone()).or_default() += 1
        }
        if matches!(r.layer, 1 | 7) {
            add(
                &mut f["height_source"],
                ["unknown", "measured", "floors", "class default", "fallback"][r.source as usize],
                1,
            );
        }
        if r.layer == 1 {
            for src in r.sources.iter() {
                add(&mut f["data_source"], src, 1)
            }
            self.after.push(count);
            add(f, "with_parts", r.has_parts as i64);
            add(f, "with_lower_height", (r.min > 0) as i64);
        }
        if r.layer == 9 && r.kind == 1 {
            add(&mut f["crossings_by_marking"], &r.marking.to_string(), 1)
        }
        if r.layer == 7 {
            let len_m: f64 = r
                .parts
                .iter()
                .flat_map(|p| p.pts.windows(2))
                .map(|w| len(xy(w[0]), xy(w[1])) * g.unit)
                .sum();
            let k = r.kind.to_string();
            f["length_m"][&k] = json!(f["length_m"][&k].as_f64().unwrap_or(0.) + len_m)
        }
        if matches!(r.layer, 3 | 5 | 8) {
            let area = self.polygons[r.layer as usize].record(&r.parts, g.unit);
            let k = r.kind.to_string();
            f["area_m2"][&k] = json!(f["area_m2"][&k].as_f64().unwrap_or(0.) + area)
        }
        if let Some(road) = r.road.as_ref() {
            let class = CLASSES[if r.kind == 2 { "rail" } else { "roads" }][road.class as usize]
                .as_str()
                .unwrap_or("unknown");
            add(&mut f["pieces_by_class"], class, 1);
            if road.oneway {
                add(&mut f["oneway_pieces"], class, 1)
            }
            if !r.zs.is_empty() {
                add(&mut f["pieces_with_heights"], class, 1)
            }
            for sp in road.spans.as_chunks::<4>().0 {
                add(&mut f["span_pieces"], &sp[0].to_string(), 1)
            }
            self.lines.push(count);
            if graph_enabled {
                let graph = &mut self.figures["graph"];
                add(graph, "references", road.nodes.len() as i64);
                let leaves = road
                    .nodes
                    .last()
                    .is_some_and(|&(i, _)| r.cuts[1] != 0 && i + 1 < count);
                add(
                    graph,
                    "edges",
                    road.nodes.len().saturating_sub(1) as i64 + i64::from(leaves),
                );
                for &(i, id) in &road.nodes {
                    self.nodes.insert((g.strip, id));
                    if r.points()
                        .nth(i)
                        .is_some_and(|p| p.iter().any(|a| a % g.n == 0))
                    {
                        self.borders.insert((g.strip, id));
                    }
                }
            }
        }
        if !matches!(r.layer, 3 | 5 | 8) {
            self.inputs[r.layer as usize]
                .entry(key(&r.id))
                .or_default()
                .0 = "";
        }
    }

    pub fn finish(mut self, out: &mut Value, selected: &[i8], g: &Grid) {
        let mut layers = json!({});
        let tiles = out["tiles"].as_u64().unwrap();
        let km2 = tiles as f64 * g.size * g.size / 1e6;
        for &l in selected {
            let k = LAYERS[l as usize];
            let input = std::mem::take(&mut self.inputs[l as usize]);
            let read = input.len();
            let mut written = 0;
            let mut dropped = BTreeMap::new();
            let mut before = vec![];
            for (reason, n) in input.into_values() {
                if reason.is_empty() {
                    written += 1;
                    if l == 1 {
                        before.push(n as usize)
                    }
                } else {
                    *dropped.entry(reason).or_insert(0usize) += 1
                }
            }
            layers[k] = json!({"read":read,"written":written,"dropped":dropped,"adds_up":written+dropped.values().sum::<usize>()==read,"rows_in_tiles":out["rows"][k].as_u64().unwrap_or_default()});
            let f = &mut self.figures[k];
            if f.is_null() {
                *f = json!({})
            }
            f["in_tiles"]["rows"] = layers[k]["rows_in_tiles"].clone();
            if l == 1 {
                f["vertices_before_simplification"] = distribution(before);
                f["vertices_after_simplification"] = distribution(std::mem::take(&mut self.after));
            }
            if l == 2 {
                f["vertices_per_piece"] = distribution(std::mem::take(&mut self.lines));
                std::mem::take(&mut self.roads)
                    .finish(f, out["settings"]["segments"]["graph"] == true)
            }
            if matches!(l, 3 | 5 | 8) {
                let key = match l {
                    3 => "water",
                    5 => "green",
                    _ => "land_use",
                };
                let tolerance = out["settings"]["tolerance_m"][key].as_f64().unwrap();
                self.polygons[l as usize].finish(f, g.unit, km2, tolerance);
            }
            if l == 5 {
                f["forest_source"] = out["settings"]["green"]["forest_source"].clone();
                f["land_cover_level"] = out["settings"]["green"]["land_cover_level"].clone()
            }
        }
        if out["settings"]["segments"]["graph"] == true {
            self.figures["graph"]["nodes"] = json!(self.nodes.len());
            self.figures["graph"]["nodes_on_grid"] = json!(self.borders.len());
            let graph = &self.figures["graph"];
            let audit = json!({"nodes":graph["nodes"],"edges":graph["edges"],"node_references":graph["references"],"nodes_on_grid_lines":graph["nodes_on_grid"]});
            self.figures["segments"]["in_tiles"]["graph"] = audit;
        }
        let layout = &out["settings"]["tiles"];
        let estimate = Estimate {
            key: out["area"].as_str(),
            km2,
            tiles,
            chunks: self.records.len(),
            chunk: layout["chunk"].as_u64(),
            margin_m: layout["margin_m"].as_f64(),
            unit_m: g.unit,
            size_m: g.size,
            chunk_bytes: self.peak * 1e6,
            seconds: self.seconds,
            farthest_m: self.far,
            distortion_cm_per_km: 50000. * (self.far / 6371000.).powi(2),
            source: "Osaka reference",
        };
        out["estimate"] = json!(estimate);
        out["memory"] = memory();
        out["measured"] = json!({"seconds":out["total_seconds"],"chunk_peak_bytes":self.records.last().map(|c|&c["memory"]["process_peak_resident"])});
        out["chunks"] = Value::Array(self.records);
        out["layers"] = layers;
        out["figures"] = self.figures;
        out["sources"] = json!(self.sources);
    }
}

// Measure the whole road before a cut introduces interpolated tile endpoints.
// Keep grades only for edges with a nonzero rise outside a tunnel.
#[derive(Default)]
pub struct Segment {
    id: std::sync::Arc<str>,
    class: u8,
    rail: bool,
    one_way: bool,
    vertices: usize,
    references: usize,
    spans: [u32; 6],
    heights: bool,
    grades: Vec<f64>,
    forced: Vec<f64>,
    pub ramp_vertices: usize,
    pub inserted: usize,
    pub placed: usize,
}
impl Segment {
    pub fn measure(r: &Row, kept: &[usize], z: &[f64], unit: f64, allowed: f64) -> Self {
        let road = r.road.as_ref().unwrap();
        let mut out = Self {
            id: r.id.clone(),
            class: road.class,
            rail: r.kind == 2,
            one_way: road.oneway,
            vertices: kept.len(),
            references: road.nodes.len(),
            heights: kept.iter().any(|&i| z[i].abs() > 1e-6),
            ..Self::default()
        };
        let spans = road.spans.as_chunks::<4>().0;
        for sp in spans {
            out.spans[sp[0] as usize - 1] += 1;
        }
        if out.heights {
            let mut steep = 0f64;
            for (i, w) in r.parts[0].pts.windows(2).enumerate() {
                let rise = (z[kept[i + 1]] - z[kept[i]]).abs();
                let tunnel = spans
                    .iter()
                    .any(|s| s[0] == 2 && (s[2]..s[3]).contains(&(i as i32)));
                let mut grade = 0.;
                if rise > 1e-6 && !tunnel {
                    let run = len(xy(w[0]).map(|x| x * unit), xy(w[1]).map(|x| x * unit));
                    grade = (rise / run).min(1000.);
                    out.grades.push(grade)
                }
                if grade > allowed * 1.02 + 1e-9 {
                    steep = steep.max(grade)
                } else if steep > 0. {
                    out.forced.push(steep);
                    steep = 0.;
                }
            }
            if steep > 0. {
                out.forced.push(steep);
            }
        }
        out
    }
}
#[derive(Default)]
struct Segments {
    vertices: Vec<usize>,
    grades: BTreeMap<String, Vec<f64>>,
    forced: Vec<Value>,
    spans: [u64; 6],
    placed: usize,
    inserted: usize,
    ramps: usize,
    references: usize,
    with_spans: usize,
}
impl Segments {
    fn record(&mut self, f: &mut Value, seg: Segment) {
        self.vertices.push(seg.vertices);
        self.placed += seg.placed;
        self.inserted += seg.inserted;
        self.references += seg.references;
        self.ramps += seg.ramp_vertices;
        self.with_spans += usize::from(seg.spans.iter().any(|&n| n > 0));
        for (a, b) in self.spans.iter_mut().zip(seg.spans) {
            *a += b as u64
        }
        let kind = if seg.rail { "rail" } else { "road" };
        let cls = CLASSES[if seg.rail { "rail" } else { "roads" }][seg.class as usize]
            .as_str()
            .unwrap_or("unknown");
        add(&mut f["by_kind_and_class"][kind], cls, 1);
        if seg.heights || seg.one_way {
            let label = format!("{kind}/{cls}");
            let h = &mut f["heights"];
            if seg.one_way {
                add(&mut h["one_way"], &label, 1)
            }
            if seg.heights {
                add(&mut h["segments_with_heights"], &label, 1)
            }
            if !seg.grades.is_empty() {
                self.grades.entry(label).or_default().extend(seg.grades)
            }
            for v in seg.forced {
                self.forced
                    .push(json!({"id":seg.id.as_ref(),"grade":round(v,4)}))
            }
        }
    }
    fn finish(self, f: &mut Value, graph: bool) {
        f["vertices_per_segment"] = distribution(self.vertices);
        for kind in ["road", "rail"] {
            if f["by_kind_and_class"][kind].is_null() {
                f["by_kind_and_class"][kind] = json!({});
            }
        }
        f["segments_with_spans"] = json!(self.with_spans);
        f["boundaries"] = json!({"inserted":self.inserted,"on_vertex":self.placed});
        for (label, n) in ["bridge", "tunnel", "order", "width", "indoor", "covered"]
            .into_iter()
            .zip(self.spans)
        {
            f["spans"][label] = json!(n)
        }
        if graph {
            f["graph"]["node_references_in_segments"] = json!(self.references);
        }
        let h = &mut f["heights"];
        for k in ["one_way", "segments_with_heights", "grades_by_class"] {
            if h[k].is_null() {
                h[k] = json!({});
            }
        }
        for (label, mut v) in self.grades {
            v.sort_by(f64::total_cmp);
            let p = (v.len() - 1) as f64 * 0.95;
            let g = v[p as usize];
            let p95 = g + (v[p.ceil() as usize] - g) * p.fract();
            h["grades_by_class"][label] =
                json!({"edges":v.len(),"max":round(*v.last().unwrap(),4),"p95":round(p95,4)})
        }
        h["ramp_vertices_inserted"] = json!(self.ramps);
        h["ramps_steeper_than_allowed"] = json!(self.forced.len());
        h["steeper_ramps"] = Value::Array(self.forced)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn polygon_area_counts_holes_and_detects_overflow() {
        let mut totals = PolygonTotals::default();
        let square = |min, max, role| Part {
            role,
            pts: vec![[min, min], [min, max], [max, max], [max, min]],
        };
        let area = totals.record(&[square(0, 1000, 0), square(100, 200, 1)], 1.);
        assert_eq!(area, 990000.);
        let mut figures = json!({});
        totals.inputs = 1978000;
        totals.finish(&mut figures, 1., 1., 0.);
        assert_eq!(figures["areas_consistent"], false);
        totals.finish(&mut figures, 1., 1., 1.);
        assert_eq!(figures["areas_consistent"], true);
        assert_eq!(figures["in_tiles"]["perimeter_km_in_tiles"], 4.4);
        totals.finish(&mut figures, 1., 0.9, 1.);
        assert_eq!(figures["areas_consistent"], false);
    }
}
