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
    chunk: usize,
    margin_m: f64,
    unit_m: f64,
    size_m: f64,
    workers: usize,
    chunk_bytes: f64,
    peak_bytes: f64,
    seconds: f64,
    farthest_m: f64,
    distortion_cm_per_km: f64,
    source: &'static str,
}

fn add(v: &mut Value, k: &str, n: i64) {
    v[k] = json!(v[k].as_i64().unwrap_or(0) + n);
}
/// The reasons for which the reader of each layer drops a feature, by layer
/// code; every layer also drops what lies outside the tiles.
const REASONS: [&[&str]; 12] = [
    &[],
    &[
        "underground",
        "wrong geometry type",
        "below minimum area",
        "invalid geometry",
    ],
    &[
        "ferry route",
        "class not baked",
        "wrong geometry type",
        "no length after rounding",
    ],
    &[
        "label only",
        "point",
        "line (in water_lines)",
        "wrong geometry type",
        "invalid geometry",
    ],
    &[
        "label only",
        "point",
        "polygon (in water_areas)",
        "wrong geometry type",
        "invalid geometry",
    ],
    &["coarser level", "wrong geometry type", "invalid geometry"],
    &[],
    &["point", "wrong geometry type", "invalid geometry"],
    &[
        "underground",
        "point",
        "line",
        "wrong geometry type",
        "invalid geometry",
    ],
    &["not a point"],
    &[],
    &["several points", "wrong geometry type", "invalid geometry"],
];
pub fn columns(
    h: &Value,
    meta: &parquet::file::metadata::ParquetMetaData,
    layers: &mut Value,
) -> Result<()> {
    for (i, group) in meta.row_groups().iter().enumerate() {
        let code = h["row_groups"][i]["layer"].as_i64().context("no layer")?;
        let name = terrabake_reader::layer_name(code);
        let entry = &mut layers[&name];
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
    if sample.is_empty() {
        return json!({"median": 0.0, "mean": 0.0, "p95": 0.0});
    }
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
/// The labels and tallies of one raw row for one layer, as the layer reader gives them: per
/// table its label, None where the row has none; a tally's name starts with `#` and its label
/// is Some for a row it counts.
pub type Labels = Vec<(&'static str, Option<Box<str>>)>;

/// What the figures need of one whole feature, as the chunk reading it found it.
#[derive(Default, Clone)]
pub struct Whole {
    pub kind: i16,
    /// buildings: the class; road points: the `crossing:markings` value counted as other;
    /// terrain points: the class of a point of kind other
    pub text: Option<Box<str>>,
    /// buildings and walls: the height source; road points: the marking
    pub source: u8,
    /// buildings: the holes closed
    pub holes: u32,
    /// kept unsimplified
    pub plain: bool,
    pub parts: u32,
    /// walls: a polygon given as its outline
    pub outline: bool,
    pub length_m: f64,
    /// water lines: a class outside the table; terrain points: an elevation stated
    pub flag: bool,
    pub repaired: bool,
    /// buildings: the vertices before simplification
    pub before: u32,
    /// infrastructure: the type and class of a feature whose class the table lacks
    pub other: Option<Box<str>>,
}

/// The road graph's figures of the tiles: the nodes per
/// tile, the node references, the edges, and the node points on grid lines, listed per tile
/// and distinct.
#[derive(Default)]
struct GraphTiles {
    nodes_in_tiles: usize,
    node_references: usize,
    edges: usize,
    listed: usize,
    points: HashSet<Q>,
}

/// The graph figures of a whole segment: the vertices its nodes kept, its references
/// dropped for a vertex another node holds, and its connectors' distances from their vertices.
#[derive(Default, Clone)]
pub struct SegmentGraph {
    pub added: i64,
    pub shared: usize,
    pub offsets: Vec<f64>,
}

/// The polygon figures of a chunk's tiles: inputs into the merges, polygons kept
/// unsimplified, dropped as invalid and kinds kept unmerged.
#[derive(Default, Clone, Copy)]
pub struct PolygonTiles {
    pub into_merge: u64,
    pub fallbacks: u64,
    pub dropped: u64,
    pub unmerged: u64,
}

#[derive(Default)]
pub struct Chunk {
    pub read: Value,
    // A zero-length reason means that a piece was emitted.
    events: Vec<(i8, u64, &'static str, u32)>,
    pub input_areas: HashMap<(i8, u64), i128>,
    pub segments: Vec<Segment>,
    pub labels: Vec<(i8, u64, Labels)>,
    pub wholes: Vec<(i8, u64, Whole)>,
    pub polygon_tiles: [PolygonTiles; 12],
    /// the segments of the chunk's network and the figures of their heights, when the
    /// chunk baked segments
    pub network_segments: usize,
    pub heights: Option<BTreeMap<&'static str, usize>>,
    /// of roads, rail and walks, the metres in the chunk's tiles of the stretches with a level
    /// above 0 and no flag: on the ground, and above it
    pub levels: [[f64; 2]; 3],
    /// the bridge rows in the chunk's tiles whose lanes are no whole number above 0
    pub lanes_no_number: usize,
    /// with the road graph: the connectors joined because a line holds them on one vertex
    pub joined: Option<usize>,
}
impl Chunk {
    pub fn before(&mut self, n: usize) {
        self.events.last_mut().unwrap().3 = n as u32;
    }
    pub fn replace_reason(&mut self, r: &'static str) {
        self.events.last_mut().unwrap().2 = r;
    }
    /// Why the last feature counted gives no piece.
    #[cfg(test)]
    pub fn last_reason(&self) -> Option<&'static str> {
        self.events.last().map(|e| e.2)
    }
    pub fn input(&mut self, layer: i8, id: &str, reason: &'static str, before: usize) {
        self.events.push((layer, key(id), reason, before as u32));
    }
    pub fn whole(&mut self, layer: i8, id: &str, w: Whole) {
        self.wholes.push((layer, key(id), w));
    }
    /// Add what a later run of rows, lines or polygons gave of single features; the figures of
    /// the whole chunk stay.
    pub fn append(&mut self, run: Self) {
        self.events.extend(run.events);
        self.input_areas.extend(run.input_areas);
        self.segments.extend(run.segments);
        self.labels.extend(run.labels);
        self.wholes.extend(run.wholes);
        self.network_segments += run.network_segments;
    }
}

/// The sum of floats as Python's `math.fsum` gives it: exact, rounded once.
pub fn fsum(values: impl IntoIterator<Item = f64>) -> f64 {
    let mut partials: Vec<f64> = vec![];
    for value in values {
        let mut x = value;
        let mut i = 0;
        for j in 0..partials.len() {
            let mut y = partials[j];
            if x.abs() < y.abs() {
                std::mem::swap(&mut x, &mut y);
            }
            let hi = x + y;
            let lo = y - (hi - x);
            if lo != 0. {
                partials[i] = lo;
                i += 1;
            }
            x = hi;
        }
        partials.truncate(i);
        partials.push(x);
    }
    let Some(mut n) = partials.len().checked_sub(1) else {
        return 0.;
    };
    let mut hi = partials[n];
    let mut lo = 0.;
    while n > 0 {
        let x = hi;
        n -= 1;
        let y = partials[n];
        hi = x + y;
        lo = y - (hi - x);
        if lo != 0. {
            break;
        }
    }
    if n > 0 && (lo < 0. && partials[n - 1] < 0. || lo > 0. && partials[n - 1] > 0.) {
        let y = lo * 2.;
        let x = hi + y;
        if y == x - hi {
            hi = x;
        }
    }
    hi
}

/// The tables and tallies the reader of each layer labels its rows with.
const TABLES: [&[&str]; 12] = [
    &[],
    &[],
    &[],
    &["read_by_subtype_and_type"],
    &[],
    &[
        "read_by_type_subtype_class",
        "read_by_kind",
        "#skipped_not_green",
    ],
    &["#mapped_points"],
    &["read_by_class_and_type"],
    &[
        "read_by_type_subtype_class",
        "read_by_kind",
        "skipped",
        "kind_0_by_subtype_and_class",
    ],
    &["read_by_class"],
    &["read_by_subtype_and_class"],
    &["read_by_type_and_geometry", "left_to_other_layers"],
];
pub const GREEN_KINDS: [&str; 4] = ["unknown", "park", "grass", "forest"];
pub const WALL_KINDS: [&str; 5] = ["unknown", "wall", "retaining_wall", "city_wall", "cliff"];
pub const WATER_LINE_KINDS: [&str; 7] = [
    "unknown", "river", "stream", "canal", "drain", "ditch", "other",
];
pub const LAND_USE_KINDS: [&str; 24] = [
    "other",
    "residential",
    "commercial",
    "industrial",
    "education",
    "medical",
    "religious",
    "cemetery",
    "sport",
    "playground",
    "plaza",
    "parking",
    "construction",
    "garden",
    "transport",
    "military",
    "entertainment",
    "agriculture",
    "shrub",
    "sand",
    "wetland",
    "rock",
    "scree",
    "glacier",
];
const ROAD_POINT_KINDS: [&str; 6] = [
    "unknown",
    "crossing",
    "stop",
    "give_way",
    "bridge_support",
    "bridge_pylon",
];
const MARKINGS: [&str; 10] = [
    "unknown", "none", "marked", "zebra", "ladder", "lines", "dashes", "dots", "surface", "other",
];
const TERRAIN_POINT_KINDS: [&str; 8] = [
    "other",
    "peak",
    "saddle",
    "volcano",
    "hill",
    "cliff",
    "cave_entrance",
    "rock",
];
const HEIGHT_SOURCES: [&str; 5] = ["unknown", "measured", "floors", "class default", "fallback"];
// Input and output areas use twice the exact area in integer grid units.
#[derive(Default)]
struct PolygonTotals {
    inputs: i128,
    held: i128,
    perimeter_m: f64,
    polygons: u64,
    holes: u64,
    with_holes: u64,
    by_kind: BTreeMap<i16, (u64, i128)>,
    tiles: PolygonTiles,
    forest_over_lawn: f64,
    repaired: u64,
}

impl PolygonTotals {
    fn record(&mut self, kind: i16, parts: &[Part], unit: f64) {
        let mut twice = 0;
        let mut holes = 0;
        for part in parts {
            let area = geometry::twice_area(&part.pts);
            twice += if part.role == 1 { -area } else { area };
            holes += u64::from(part.role == 1);
            for (a, b) in part.pts.iter().zip(part.pts.iter().cycle().skip(1)) {
                self.perimeter_m += len(xy(*a), xy(*b)) * unit;
            }
        }
        self.held += twice;
        self.polygons += 1;
        self.holes += holes;
        self.with_holes += u64::from(holes > 0);
        let k = self.by_kind.entry(kind).or_default();
        k.0 += 1;
        k.1 += twice;
    }

    /// The figures of the polygons in the tiles and their counts, and the check of the areas.
    fn finish(&self, f: &mut Value, l: i8, unit: f64, tiles_km2: f64, tolerance_m: f64) {
        let km2 = |twice: i128| round(twice as f64 * unit * unit / 2. / 1e6, 4);
        let inputs = km2(self.inputs);
        let held = km2(self.held);
        let perimeter = round(self.perimeter_m / 1000., 4);
        let capacity = round(tiles_km2, 4);
        f["area_km2_inputs"] = json!(inputs);
        let t = &mut f["in_tiles"];
        if self.polygons > 0 {
            t["polygons_into_merge"] = json!(self.tiles.into_merge);
            t["polygons"] = json!(self.polygons);
            t["holes"] = json!(self.holes);
            t["with_holes"] = json!(self.with_holes);
            t["area_km2_in_tiles"] = json!(held);
            t["perimeter_km_in_tiles"] = json!(perimeter);
            if l != 3 {
                let names: &[&str] = if l == 5 {
                    &GREEN_KINDS
                } else {
                    &LAND_USE_KINDS
                };
                for (&kind, &(n, twice)) in &self.by_kind {
                    t["by_kind"][names[kind as usize]] =
                        json!({"polygons": n, "area_km2_in_tiles": km2(twice)});
                }
            }
            t["kept_unsimplified"] = json!(self.tiles.fallbacks);
            t["dropped_invalid"] = json!(self.tiles.dropped);
            t["kinds_unmerged"] = json!(self.tiles.unmerged);
            if l == 5 {
                t["forest_over_park_or_grass_km2"] = json!(round(self.forest_over_lawn, 4));
            }
        }
        t["tiles_km2"] = json!(capacity);
        f["repaired_before_merge"] = json!(self.repaired);
        // Allow simplification along the perimeter and a square metre for rounding.
        f["areas_consistent"] = json!(
            held <= inputs + perimeter * tolerance_m / 1000. + 1e-6 && held <= capacity + 1e-6
        );
    }
}

/// The area of forest over park or grass among the green polygons of one tile, in km², as
/// the green figures of a tile give it.
fn forest_over_lawn(rows: &[&Row], unit: f64) -> Result<f64> {
    let forest = rows.iter().any(|r| r.kind == 3);
    let lawn = rows.iter().any(|r| matches!(r.kind, 1 | 2));
    if !(forest && lawn) {
        return Ok(0.);
    }
    // the rings of the rows of some kinds on the unit grid, shells counter-clockwise and holes
    // clockwise, so that the non-zero rule fills their union
    let rings = |kinds: &[i16]| -> Vec<Vec<planar::IntPoint>> {
        rows.iter()
            .filter(|r| kinds.contains(&r.kind))
            .flat_map(|r| r.parts.iter().enumerate())
            .map(|(k, p)| {
                planar::iturned(
                    p.pts.iter().copied().map(planar::ipoint).collect(),
                    k == 0 || p.role == 0,
                )
            })
            .collect()
    };
    let overlap = planar::int_overlay(
        &rings(&[3]),
        &rings(&[1, 2]),
        planar::OverlayRule::Intersect,
        planar::FillRule::NonZero,
    );
    Ok(planar::twice_iarea_of(&overlap) as f64 / 2. * unit * unit / 1e6)
}

#[derive(Default)]
pub struct Set {
    polygons: [PolygonTotals; 12],
    inputs: [HashMap<u64, (&'static str, u32)>; 12],
    figures: Value,
    after: Vec<usize>,
    /// the vertices before simplification of every building a chunk wrote
    before: Vec<usize>,
    /// per layer, per raw row read, its labels and tallies (the first chunk's)
    labels: [HashMap<u64, Labels>; 12],
    /// the length of the walls written, by kind, in kilometres
    wall_km: BTreeMap<i16, f64>,
    roads: Segments,
    graph: GraphTiles,
    /// the infrastructure types of the features the chunks' readers made
    infrastructure_types: BTreeSet<Box<str>>,
    records: Vec<Value>,
    estimate: estimate::Bake,
    /// The threads inside a chunk.
    pub workers: usize,
    /// The largest distance in units by which a building, and an infrastructure feature
    /// when the bake has that layer, reaches past its tile.
    overhang: i64,
    infrastructure_overhang: Option<i64>,
    /// The layers the bake writes, in the order of their codes.
    pub layers: Vec<i8>,
}
impl Set {
    pub fn chunk(
        &mut self,
        chunk: Chunk,
        tiles: &Tiles,
        g: &Grid,
        s: &settings::Bake,
        seconds: f64,
    ) -> Result<()> {
        let [lo, hi] = bounds(tiles.keys().copied());
        let margin = s.tiles.margin_m;
        let expected = self.estimate.add(g, [lo, hi], tiles.len(), margin);
        let mut m = memory();
        m["process_peak_resident"] = json!(
            m["process_peak_resident"].as_u64().max(
                self.records
                    .last()
                    .and_then(|r| r["memory"]["process_peak_resident"].as_u64())
            )
        );
        let estimate = json!({
            "memory_bytes": expected.bytes.round_ties_even() as u64,
            "seconds": round(expected.seconds, 1),
        });
        // the features of the chunk written into its tiles: a polygon by the pieces its
        // reader emitted, any other by its rows in the tiles
        let mut emitted: HashSet<(i8, u64)> = chunk
            .events
            .iter()
            .filter(|e| e.2.is_empty() && matches!(e.0, 3 | 5 | 8))
            .map(|e| (e.0, e.1))
            .collect();
        for r in tiles.values().flatten() {
            if !matches!(r.layer, 3 | 5 | 8) {
                emitted.insert((r.layer, key(&r.id)));
            }
        }
        let mut written = serde_json::Map::new();
        for &l in &self.layers {
            let n = emitted.iter().filter(|e| e.0 == l).count();
            written.insert(LAYERS[l as usize].to_owned(), json!(n));
        }
        let mut network = json!({});
        if let Some(heights) = &chunk.heights {
            network["segments"] = json!({"segments": chunk.network_segments, "heights": heights});
            if let Some(joined) = chunk.joined {
                network["segments"]["connectors_joined_on_a_vertex"] = json!(joined);
            }
        }
        self.records.push(json!({"number":self.records.len(),"strip":g.strip,"columns":[lo[0],hi[0]],"rows":[lo[1],hi[1]],"tiles":tiles.len(),"read":chunk.read,"written":written,"network":network,"estimate":estimate,"total_seconds":seconds,"memory":m}));
        // the whole features this chunk is the first to write; a building or a point lies in
        // one tile of a grid, and is the chunk's whenever it writes it
        let owned: HashSet<(i8, u64)> = emitted
            .into_iter()
            .filter(|&(l, k)| {
                matches!(l, 1 | 6 | 9 | 10 | 11)
                    || self.inputs[l as usize]
                        .get(&k)
                        .is_none_or(|v| !v.0.is_empty())
            })
            .collect();
        let mut taken = HashSet::new();
        let mut lengths: BTreeMap<i16, Vec<f64>> = BTreeMap::new();
        for (l, k, w) in chunk.wholes {
            // the types of every infrastructure feature the chunk's reader made
            if l == 11
                && let Some(t) = &w.text
                && !self.infrastructure_types.contains(t)
            {
                self.infrastructure_types.insert(t.clone());
            }
            if owned.contains(&(l, k)) && taken.insert((l, k)) {
                if l == 7 {
                    lengths.entry(w.kind).or_default().push(w.length_m);
                }
                self.owned(l, w);
            }
        }
        // per chunk, the length of its walls by kind as an exact sum
        for (kind, v) in lengths {
            *self.wall_km.entry(kind).or_default() += fsum(v) / 1000.;
        }
        for (l, k, labels) in chunk.labels {
            self.labels[l as usize].entry(k).or_insert(labels);
        }
        for (l, found) in chunk.polygon_tiles.iter().enumerate() {
            let t = &mut self.polygons[l].tiles;
            t.into_merge += found.into_merge;
            t.fallbacks += found.fallbacks;
            t.dropped += found.dropped;
            t.unmerged += found.unmerged;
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
            } else if !reason.is_empty() && v.0 == "outside the tiles" {
                // a reason found after the read, as a segment with no length after rounding
                v.0 = reason
            }
            v.1 = v.1.max(before)
        }
        for (sum, m) in
            (self.roads.levels.as_flattened_mut().iter_mut()).zip(chunk.levels.as_flattened())
        {
            *sum += m;
        }
        self.roads.lanes_no_number += chunk.lanes_no_number;
        for seg in chunk.segments {
            let entry = self.inputs[2]
                .entry(key(&seg.id))
                .or_insert(("outside the tiles", 0));
            if !entry.0.is_empty() {
                entry.0 = "";
                self.roads.record(&mut self.figures["segments"], seg)
            }
        }
        // in the order of a chunk's tiles: by row, then column
        let mut order: Vec<&Q> = tiles.keys().collect();
        order.sort_by_key(|t| (t[1], t[0]));
        for t in order {
            let rows = &tiles[t];
            let green: Vec<&Row> = rows.iter().filter(|r| r.layer == 5).collect();
            if !green.is_empty() {
                self.polygons[5].forest_over_lawn += forest_over_lawn(&green, g.unit)?;
            }
        }
        for (t, rows) in tiles {
            let [west, south] = t.map(|i| i64::from(i) * i64::from(g.n));
            let [east, north] = [west, south].map(|v| v + i64::from(g.n));
            if s.segments.graph() {
                // the tile's nodes and its node points on grid lines (`tile_graph_figures`)
                let mut keys = HashSet::new();
                let mut points = BTreeSet::new();
                for r in rows {
                    if let Some(road) = &r.road {
                        let pts: Vec<Q> = r.points().collect();
                        for &(i, k) in &road.nodes {
                            keys.insert(k);
                            if pts[i].iter().any(|a| a % g.n == 0) {
                                points.insert(pts[i]);
                            }
                        }
                    }
                }
                self.graph.nodes_in_tiles += keys.len();
                self.graph.listed += points.len();
                self.graph.points.extend(points);
            }
            for r in rows {
                self.feature(r, g, s.segments.graph());
                let found = match r.layer {
                    1 => &mut self.overhang,
                    11 => self.infrastructure_overhang.get_or_insert(0),
                    _ => continue,
                };
                for [x, y] in r.points().map(|p| p.map(i64::from)) {
                    *found = (*found)
                        .max(west - x)
                        .max(x - east)
                        .max(south - y)
                        .max(y - north);
                }
            }
        }
        Ok(())
    }

    /// The number of chunks the set was baked in.
    pub fn chunks(&self) -> usize {
        self.records.len()
    }

    /// The largest building overhang in metres and, when the bake has an infrastructure
    /// layer, the largest infrastructure overhang, as the set report gives them.
    pub fn overhangs(&self, unit: f64, infrastructure: bool) -> (f64, Option<f64>) {
        let m = |units: i64| round(units as f64 * unit, 4);
        (
            m(self.overhang),
            infrastructure.then(|| m(self.infrastructure_overhang.unwrap_or(0))),
        )
    }
    /// The figures of a whole feature this set wrote first, as the layer figures give them.
    fn owned(&mut self, l: i8, w: Whole) {
        let f = &mut self.figures[LAYERS[l as usize]];
        match l {
            1 => {
                if w.source == 3
                    && let Some(class) = &w.text
                {
                    add(&mut f["class_default_used"], class, 1);
                }
                add(f, "holes_closed", i64::from(w.holes));
                add(f, "kept_unsimplified", i64::from(w.plain));
                self.before.push(w.before as usize);
            }
            3 | 5 | 8 => {
                self.polygons[l as usize].repaired += u64::from(w.repaired);
                if l != 3 {
                    let names: &[&str] = if l == 5 {
                        &GREEN_KINDS
                    } else {
                        &LAND_USE_KINDS
                    };
                    add(&mut f["written_by_kind"], names[w.kind as usize], 1);
                }
            }
            4 => {
                add(&mut f["by_kind"], WATER_LINE_KINDS[w.kind as usize], 1);
                add(f, "classes_outside_table", i64::from(w.flag));
                add(f, "with_several_parts", i64::from(w.parts > 1));
                add(f, "kept_unsimplified", i64::from(w.plain));
            }
            6 => add(f, "written", 1),
            7 => {
                let kind = WALL_KINDS[w.kind as usize];
                let source = HEIGHT_SOURCES[w.source as usize];
                add(&mut f["written_by_kind"], kind, 1);
                add(&mut f["by_kind_and_height_source"][kind], source, 1);
                add(&mut f["height_source"], source, 1);
                add(f, "polygons_as_outlines", i64::from(w.outline));
                add(f, "with_several_parts", i64::from(w.parts > 1));
                add(f, "kept_unsimplified", i64::from(w.plain));
            }
            9 => {
                add(
                    &mut f["written_by_kind"],
                    ROAD_POINT_KINDS[w.kind as usize],
                    1,
                );
                if w.kind == 1 {
                    add(
                        &mut f["crossings_by_marking"],
                        MARKINGS[w.source as usize],
                        1,
                    );
                }
                if let Some(v) = &w.text {
                    add(&mut f["crossing_markings_values_as_other"], v, 1);
                }
            }
            11 => {
                // the infrastructure figures
                let geometry = ["point", "line", "area"][w.source as usize];
                if let Some(t) = &w.text {
                    add(
                        &mut f["written_by_type_and_geometry"][t.as_ref()],
                        geometry,
                        1,
                    );
                }
                add(f, "with_height", i64::from(w.flag));
                add(f, "with_several_parts", i64::from(w.parts > 1));
                if let Some(other) = &w.other {
                    add(&mut f["other_code_by_class"], other, 1);
                }
                add(&mut f["written_by_geometry"], geometry, 1);
            }
            10 => {
                let kind = TERRAIN_POINT_KINDS[w.kind as usize];
                add(&mut f["written_by_kind"], kind, 1);
                if w.flag {
                    add(&mut f["with_elevation_by_kind"], kind, 1);
                }
                add(f, "with_elevation", i64::from(w.flag));
                if let Some(v) = &w.text {
                    add(&mut f["kind_0_by_class"], v, 1);
                }
            }
            _ => (),
        }
    }

    fn feature(&mut self, r: &Row, g: &Grid, graph_enabled: bool) {
        let f = &mut self.figures[r.name()];
        let count = r.points().count();
        if !matches!(r.layer, 3 | 5 | 8) {
            add(&mut f["in_tiles"], "rows", 1);
        }
        if matches!(r.layer, 2 | 4 | 7) {
            add(&mut f["in_tiles"], "pieces", i64::from(r.line.is_some()));
        }
        if r.layer == 1 {
            add(
                &mut f["height_source"],
                HEIGHT_SOURCES[r.source as usize],
                1,
            );
            let first = if r.no_first_dataset {
                "None"
            } else {
                r.sources.first().map_or("None", String::as_str)
            };
            add(&mut f["data_source"], first, 1);
            add(&mut f["group"], &r.kind.to_string(), 1);
            self.after.push(count);
            add(f, "with_parts", r.has_parts as i64);
            add(f, "with_lower_height", (r.min > 0) as i64);
        }
        if matches!(r.layer, 3 | 5 | 8) {
            self.polygons[r.layer as usize].record(r.kind, &r.parts, g.unit);
        }
        if let Some(road) = r.road.as_ref()
            && graph_enabled
        {
            // the graph figures of the tile, over its rows
            let graph = &mut self.graph;
            graph.node_references += road.nodes.len();
            let leaves = road
                .nodes
                .last()
                .is_some_and(|&(i, _)| r.cuts[1] != 0 && i + 1 < count);
            graph.edges += road.nodes.len().saturating_sub(1) + usize::from(leaves);
        }
        if !matches!(r.layer, 3 | 5 | 8) {
            self.inputs[r.layer as usize]
                .entry(key(&r.id))
                .or_default()
                .0 = "";
        }
    }

    /// `area_km2`: the area's outline in km², as the size warning gives it.
    pub fn finish(
        mut self,
        out: &mut Value,
        selected: &[i8],
        g: &Grid,
        s: &settings::Bake,
        area_km2: f64,
    ) {
        let mut layers = json!({});
        let tiles = out["tiles"].as_u64().unwrap();
        let km2 = tiles as f64 * g.size * g.size / 1e6;
        for &l in selected {
            let k = LAYERS[l as usize];
            let input = std::mem::take(&mut self.inputs[l as usize]);
            let read = input.len();
            let mut written = 0;
            // every reason the layer gives, a reason that dropped none at 0
            let mut dropped: BTreeMap<&str, usize> = REASONS[l as usize]
                .iter()
                .chain(&["outside the tiles"])
                .map(|&r| (r, 0))
                .collect();
            for (reason, _) in input.into_values() {
                if reason.is_empty() {
                    written += 1;
                } else {
                    *dropped.entry(reason).or_insert(0usize) += 1
                }
            }
            layers[k] = json!({"read":read,"written":written,"dropped":dropped,"adds_up":written+dropped.values().sum::<usize>()==read,"rows_in_tiles":out["rows"][k].as_u64().unwrap_or_default()});
            let f = &mut self.figures[k];
            if f.is_null() {
                *f = json!({})
            }
            if f["in_tiles"].is_null() {
                f["in_tiles"] = json!({});
            }
            // the labels and tallies of the rows read, each row once
            let labels = std::mem::take(&mut self.labels[l as usize]);
            for &table in TABLES[l as usize] {
                let given = labels
                    .values()
                    .flat_map(|ls| ls.iter().filter(|x| x.0 == table))
                    .filter_map(|x| x.1.as_deref());
                if let Some(tally) = table.strip_prefix('#') {
                    f[tally] = json!(given.count());
                } else {
                    let mut counts = BTreeMap::<&str, usize>::new();
                    for v in given {
                        *counts.entry(v).or_default() += 1;
                    }
                    f[table] = json!(counts);
                }
            }
            // a name listed at 0 where nothing counted
            let zeros = |v: &mut Value, names: &[&str]| {
                for &n in names {
                    if v[n].is_null() {
                        v[n] = json!(0);
                    }
                }
            };
            let empty = |v: &mut Value| {
                if v.is_null() {
                    *v = json!({});
                }
            };
            match l {
                1 => {
                    zeros(&mut f["height_source"], &HEIGHT_SOURCES);
                    empty(&mut f["data_source"]);
                    empty(&mut f["class_default_used"]);
                    let groups: Vec<String> = (0..10).map(|n| n.to_string()).collect();
                    zeros(
                        &mut f["group"],
                        &groups.iter().map(String::as_str).collect::<Vec<_>>(),
                    );
                    zeros(
                        f,
                        &[
                            "holes_closed",
                            "kept_unsimplified",
                            "with_parts",
                            "with_lower_height",
                        ],
                    );
                    f["vertices_before_simplification"] =
                        distribution(std::mem::take(&mut self.before));
                    f["vertices_after_simplification"] =
                        distribution(std::mem::take(&mut self.after));
                }
                2 => std::mem::take(&mut self.roads).finish(f, s.segments.graph(), g.unit),
                3 | 5 | 8 => {
                    let tolerance = match l {
                        3 => s.tolerance_m.water,
                        5 => s.tolerance_m.green,
                        _ => s.tolerance_m.land_use,
                    };
                    self.polygons[l as usize].finish(f, l, g.unit, km2, tolerance);
                    if l == 5 {
                        f["forest_source"] = json!(s.green.forest_source);
                        zeros(&mut f["written_by_kind"], &GREEN_KINDS[1..]);
                    }
                    if l == 8 {
                        empty(&mut f["written_by_kind"]);
                    }
                }
                4 => {
                    zeros(&mut f["by_kind"], &WATER_LINE_KINDS);
                    zeros(
                        f,
                        &[
                            "classes_outside_table",
                            "with_several_parts",
                            "kept_unsimplified",
                        ],
                    );
                }
                6 => zeros(f, &["written"]),
                7 => {
                    let kinds = &WALL_KINDS[1..];
                    zeros(&mut f["written_by_kind"], kinds);
                    for (i, &kind) in kinds.iter().enumerate() {
                        let km = self.wall_km.get(&(i as i16 + 1)).copied().unwrap_or(0.);
                        f["length_km_by_kind"][kind] = json!(round(km, 4));
                        zeros(
                            &mut f["by_kind_and_height_source"][kind],
                            &["unknown", "measured", "class default"],
                        );
                    }
                    zeros(
                        &mut f["height_source"],
                        &["unknown", "measured", "class default"],
                    );
                    zeros(
                        f,
                        &[
                            "polygons_as_outlines",
                            "with_several_parts",
                            "kept_unsimplified",
                        ],
                    );
                }
                9 => {
                    zeros(&mut f["written_by_kind"], &ROAD_POINT_KINDS[1..4]);
                    zeros(&mut f["crossings_by_marking"], &MARKINGS);
                    empty(&mut f["crossing_markings_values_as_other"]);
                }
                10 => {
                    zeros(&mut f["written_by_kind"], &TERRAIN_POINT_KINDS);
                    zeros(&mut f["with_elevation_by_kind"], &TERRAIN_POINT_KINDS);
                    zeros(f, &["with_elevation"]);
                    empty(&mut f["kind_0_by_class"]);
                }
                11 => {
                    // every type the readers made, written or not, by geometry
                    empty(&mut f["written_by_type_and_geometry"]);
                    for t in &self.infrastructure_types {
                        zeros(
                            &mut f["written_by_type_and_geometry"][t.as_ref()],
                            &["point", "line", "area"],
                        );
                    }
                    zeros(f, &["with_height", "with_several_parts"]);
                    empty(&mut f["other_code_by_class"]);
                    empty(&mut f["written_by_geometry"]);
                }
                _ => (),
            }
        }
        if s.segments.graph() {
            // the graph figures of the set: a node two tiles hold counted once
            let g = &self.graph;
            let distinct = g.points.len();
            self.figures["segments"]["in_tiles"]["graph"] = json!({
                "nodes_in_tiles": g.nodes_in_tiles,
                "node_references": g.node_references,
                "edges": g.edges,
                "nodes": g.nodes_in_tiles - (g.listed - distinct),
                "nodes_on_grid_lines": distinct,
            });
        }
        let expected = &self.estimate;
        let estimate = Estimate {
            key: out["area"].as_str(),
            km2: area_km2,
            tiles,
            chunks: self.records.len(),
            chunk: s.tiles.chunk,
            margin_m: s.tiles.margin_m,
            unit_m: g.unit,
            size_m: g.size,
            workers: self.workers,
            chunk_bytes: expected.chunk_bytes,
            peak_bytes: expected.peak_bytes(self.workers),
            seconds: expected.seconds(self.workers),
            farthest_m: expected.farthest_m,
            distortion_cm_per_km: expected.distortion_cm_per_km(),
            source: "the size warning",
        };
        out["estimate"] = json!(estimate);
        out["memory"] = memory();
        out["measured"] = json!({"memory":{"process_peak_resident":out["memory"]["process_peak_resident"]},"total_seconds":out["total_seconds"]});
        out["chunks"] = Value::Array(self.records);
        out["layers"] = layers;
        out["figures"] = self.figures;
    }
}

// Measure the whole road before a cut introduces interpolated tile endpoints.
// Keep grades only for edges with a nonzero rise outside a tunnel.
/// What the segment figures count of a segment before its heights: its spans
/// by kind as placed, the spans and rules that could not be placed, the class outside the
/// table and where the subclass came from.
#[derive(Default, Clone)]
pub struct SegmentFacts {
    pub span_kinds: [u32; 7],
    pub spans_no_length: usize,
    pub malformed: usize,
    pub rules_no_length: usize,
    /// the metres on bridges: with a width from lanes, with a stated width that stays, with one
    /// that lanes replaced, and without known lanes
    pub bridge_m: [f64; 4],
    pub outside_table: bool,
    pub subclass_from: &'static str,
}
#[derive(Default)]
pub struct Segment {
    id: std::sync::Arc<str>,
    class: u8,
    rail: bool,
    one_way: bool,
    vertices: usize,
    parts: usize,
    references: usize,
    heights: bool,
    grades: Vec<f64>,
    forced: Vec<f64>,
    pub inserted: usize,
    pub placed: usize,
    pub facts: SegmentFacts,
    pub graph: Option<SegmentGraph>,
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
            parts: r.parts.len(),
            references: road.nodes.len(),
            // a height that rounds to a decimetre or more, as the stored `zs`
            heights: kept.iter().any(|&i| (z[i].abs() * 10. + 0.5).floor() != 0.),
            ..Self::default()
        };
        let spans = road.spans.as_chunks::<4>().0;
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
/// A float as Python's `repr` writes it, for the floats of the figures (no exponent).
fn py_repr(v: f64) -> String {
    let s = format!("{v}");
    if s.contains(['.', 'e', 'N', 'i']) {
        s
    } else {
        s + ".0"
    }
}
#[derive(Default)]
struct Segments {
    vertices: Vec<usize>,
    grades: BTreeMap<String, Vec<f64>>,
    // per ramp: its sort key (the id and the entry as Python's `repr` writes it)
    forced: Vec<(String, String, Value)>,
    spans: [u64; 7],
    placed: usize,
    inserted: usize,
    references: usize,
    with_spans: usize,
    spans_no_length: usize,
    malformed: usize,
    rules_no_length: usize,
    several_parts: usize,
    outside_table: usize,
    subclass_from: BTreeMap<&'static str, usize>,
    graph: SegmentGraph,
    levels: [[f64; 2]; 3],
    bridge_m: [Vec<f64>; 4],
    lanes_no_number: usize,
}
impl Segments {
    fn record(&mut self, f: &mut Value, seg: Segment) {
        if let Some(g) = &seg.graph {
            self.graph.added += g.added;
            self.graph.shared += g.shared;
            self.graph.offsets.extend(&g.offsets);
        }
        self.vertices.push(seg.vertices);
        self.placed += seg.placed;
        self.inserted += seg.inserted;
        self.references += seg.references;
        let facts = &seg.facts;
        self.with_spans += usize::from(facts.span_kinds.iter().any(|&n| n > 0));
        for (a, b) in self.spans.iter_mut().zip(facts.span_kinds) {
            *a += b as u64
        }
        self.spans_no_length += facts.spans_no_length;
        self.malformed += facts.malformed;
        self.rules_no_length += facts.rules_no_length;
        for (sum, &m) in self.bridge_m.iter_mut().zip(&facts.bridge_m) {
            if m > 0. {
                sum.push(m);
            }
        }
        self.several_parts += usize::from(seg.parts > 1);
        self.outside_table += usize::from(facts.outside_table);
        *self.subclass_from.entry(facts.subclass_from).or_default() += 1;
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
                let grade = round(v, 4);
                let id = seg.id.to_string();
                let repr = format!("{{'id': '{id}', 'grade': {}}}", py_repr(grade));
                self.forced
                    .push((id, repr, json!({"id":seg.id.as_ref(),"grade":grade})))
            }
        }
    }
    fn finish(mut self, f: &mut Value, graph: bool, unit: f64) {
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
        // named only where the data say what a bridge is built as
        if self.spans[6] > 0 {
            f["spans"]["structure"] = json!(self.spans[6]);
        }
        // every span placed is kept: a span's ends are kept through the simplification
        f["spans_dropped"] = json!({"no length": self.spans_no_length, "lost with a part": 0});
        f["rules_not_used"] =
            json!({"malformed": self.malformed, "no length": self.rules_no_length});
        // named only where the segments lie on bridges or a row's lanes are no number
        if self.lanes_no_number > 0 || self.bridge_m.iter().any(|m| !m.is_empty()) {
            let [lanes, kept, replaced, unknown] = self.bridge_m.map(|m| round(fsum(m), 1));
            f["bridge_road_width_m"] = json!({
                "from_lanes": lanes,
                "stated_and_kept": kept,
                "stated_and_replaced_by_lanes": replaced,
                "lanes_not_known": unknown,
            });
            f["bridge_rows_without_a_number_of_lanes"] = json!(self.lanes_no_number);
        }
        f["with_several_parts"] = json!(self.several_parts);
        f["class_outside_table"] = json!(self.outside_table);
        f["subclass_from"] = json!(self.subclass_from);
        // a segment whose simplified form fails is dropped, never kept unsimplified
        f["kept_unsimplified"] = json!(0);
        if graph {
            // the graph figures of the segments; a node's vertex is kept through the
            // simplification, so no node reference is lost with a part
            let mut off = std::mem::take(&mut self.graph.offsets);
            off.sort_by(f64::total_cmp);
            let p99 = if off.is_empty() {
                0.
            } else {
                let p = (off.len() - 1) as f64 * 0.99;
                let a = off[p as usize];
                a + (off[p.ceil() as usize] - a) * p.fract()
            };
            f["graph"] = json!({
                "node_references_in_segments": self.references,
                "vertices_added_for_nodes": self.graph.added,
                "references_lost_with_a_part": 0,
                "references_on_a_vertex_of_another_node": self.graph.shared,
                "connectors_off_their_vertex": off.iter().filter(|&&d| d > unit).count(),
                "connector_distance_m": {
                    "checked": off.len(),
                    "max": round(off.last().copied().unwrap_or(0.), 4),
                    "p99": round(p99, 4),
                    "bound": round(unit, 4),
                },
            });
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
        // named only where the tiles hold such a stretch
        if self.levels.as_flattened().iter().any(|&m| m > 0.) {
            for (label, [ground, held]) in ["roads", "rail", "walks"].into_iter().zip(self.levels) {
                h["level_without_bridge_m"][label] =
                    json!({"on_the_ground": round(ground, 1), "held_up": round(held, 1)});
            }
        }
        h["ramps_steeper_than_allowed"] = json!(self.forced.len());
        // listed items sorted by id, then by the entry's repr
        self.forced.sort_by(|a, b| (&a.0, &a.1).cmp(&(&b.0, &b.1)));
        h["steeper_ramps"] = Value::Array(self.forced.into_iter().map(|x| x.2).collect())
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
        totals.record(8, &[square(0, 1000, 0), square(100, 200, 1)], 1.);
        assert_eq!(totals.held, 2 * 990000);
        assert_eq!(
            (totals.polygons, totals.holes, totals.with_holes),
            (1, 1, 1)
        );
        let mut figures = json!({});
        totals.inputs = 1978000;
        totals.finish(&mut figures, 8, 1., 1., 0.);
        assert_eq!(figures["areas_consistent"], false);
        totals.finish(&mut figures, 8, 1., 1., 1.);
        assert_eq!(figures["areas_consistent"], true);
        assert_eq!(figures["in_tiles"]["perimeter_km_in_tiles"], 4.4);
        assert_eq!(
            figures["in_tiles"]["by_kind"]["sport"],
            json!({"polygons": 1, "area_km2_in_tiles": 0.99})
        );
        totals.finish(&mut figures, 8, 1., 0.9, 1.);
        assert_eq!(figures["areas_consistent"], false);
    }

    #[test]
    fn fsum_is_exact() {
        assert_eq!(fsum([0.1; 10]), 1.0);
        assert_eq!(fsum([1e100, 1.0, -1e100, 1e-100]), 1.0);
        assert_eq!(fsum([]), 0.0);
    }
}
