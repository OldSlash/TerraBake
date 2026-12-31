use super::*;
use arrow_array::*;
use arrow_schema::ArrowError;
use codec::array;
use geometry::*;
use network::bridges::Bridges;
use parquet::{
    arrow::{
        ProjectionMask,
        arrow_reader::{
            ArrowPredicate, ArrowPredicateFn, ArrowReaderMetadata, ArrowReaderOptions,
            ParquetRecordBatchReaderBuilder as Reader, RowFilter,
        },
    },
    file::statistics::Statistics,
    schema::types::SchemaDescriptor,
};
use planar::{Kind as G, Shape};
use settings::{Bake, Forest};
use sha2::{Digest, Sha256};
use std::sync::Arc;

mod bridges;

/// A Parquet file as the crate's reader takes it: the reader asks for further handles of the
/// file, one for every part it reads.
#[cfg(not(target_arch = "wasm32"))]
pub type Handle = fs::File;
#[cfg(target_arch = "wasm32")]
pub use browser::Handle;
/// Open a raw file, or a side file of a tile, for the crate's reader.
pub fn open(path: &Path) -> std::io::Result<Handle> {
    Handle::open(path)
}

pub fn latest(root: &Path) -> Result<(PathBuf, Value)> {
    let mut best = None;
    for entry in fs::read_dir(root).with_context(|| format!("fetch {} first", root.display()))? {
        let p = entry?.path();
        if p.file_name().unwrap().to_string_lossy().starts_with('.')
            || !p.join("manifest.json").is_file()
        {
            continue;
        }
        let m = pipeline::read_json(&p.join("manifest.json"))?;
        let key = (m["fetched_at"].as_str().unwrap_or("").to_owned(), p);
        if best.as_ref().is_none_or(|(k, _)| key > *k) {
            best = Some((key, m))
        }
    }
    let ((_, path), manifest) = best.context("no complete fetch")?;
    Ok((path, manifest))
}
pub fn verify(path: &Path, meta: &Value) -> Result<()> {
    let mut digest = Sha256::new();
    std::io::copy(
        &mut fs::File::open(path).with_context(|| path.display().to_string())?,
        &mut digest,
    )?;
    ensure!(
        meta["sha256"] == format!("{:x}", digest.finalize()),
        "SHA-256 mismatch for {}",
        path.display()
    );
    Ok(())
}
pub fn files(
    root: &Path,
    m: &Value,
    selected: &[i8],
    cancel: &AtomicBool,
) -> Result<Vec<(&'static str, PathBuf)>> {
    let mut out = vec![];
    for (name, meta) in m["types"].as_object().context("missing raw types")? {
        check(cancel)?;
        ensure!(
            meta["file"] == format!("{name}.parquet")
                && name.chars().all(|c| c == '_' || c.is_ascii_alphanumeric()),
            "invalid raw path"
        );
        verify(&root.join(format!("{name}.parquet")), meta)?;
    }
    for (name, layers) in TYPES {
        // the roads take the lanes and outlines of their bridges from the infrastructure
        let bridges = name == "infrastructure" && selected.contains(&2);
        if bridges || layers.iter().any(|l| selected.contains(l)) {
            ensure!(m["types"][name].is_object(), "missing {name}.parquet");
            out.push((name, root.join(format!("{name}.parquet"))));
        }
    }
    Ok(out)
}
fn string(a: &dyn Array, i: usize) -> &str {
    if a.is_null(i) {
        return "";
    }
    a.as_any()
        .downcast_ref::<StringArray>()
        .map_or("", |v| v.value(i))
}
/// The datasets a row's source entries name, each once in order, and whether its first entry
/// names none (the row then has no first dataset).
fn sources(b: &RecordBatch, i: usize) -> Result<(Arc<[String]>, bool)> {
    let a = array::<ListArray>(b, "sources").context("expected sources")?;
    let d = a
        .values()
        .as_any()
        .downcast_ref::<StructArray>()
        .context("bad sources")?
        .column_by_name("dataset")
        .context("dataset")?;
    let o = a.value_offsets();
    let mut names = vec![];
    for j in o[i]..o[i + 1] {
        let v = string(d, j as usize);
        if !v.is_empty() && !names.iter().any(|n| n == v) {
            names.push(v.to_owned());
        }
    }
    let unnamed = o[i] < o[i + 1] && string(d, o[i] as usize).is_empty();
    Ok((names.into(), unnamed))
}
fn marking(b: &RecordBatch, i: usize) -> u8 {
    let Some(map) = array::<MapArray>(b, "source_tags") else {
        return 0;
    };
    // The first of `crossing:markings`, `crossing`
    // and `crossing_ref` with a value decides, an unlisted value included (the last entry of a
    // key wins, entries without a value are left out).
    let o = map.value_offsets();
    let mut code = [None; 3];
    for j in o[i] as usize..o[i + 1] as usize {
        if map.values().is_null(j) {
            continue;
        }
        let raw = string(map.values(), j);
        if raw.is_empty() {
            code[match string(map.keys(), j) {
                "crossing:markings" => 0,
                "crossing" => 1,
                "crossing_ref" => 2,
                _ => continue,
            }] = None;
            continue;
        }
        let value = raw.split(';').next().unwrap_or("").trim();
        let named = |v: &str| match v {
            "no" => Some(1),
            "yes" => Some(2),
            "zebra" => Some(3),
            "ladder" => Some(4),
            "lines" => Some(5),
            "dashes" => Some(6),
            "dots" => Some(7),
            "surface" => Some(8),
            _ => None,
        };
        match string(map.keys(), j) {
            "crossing:markings" => {
                let family = value.split(':').next().unwrap_or("");
                code[0] = Some(named(value).unwrap_or(match family {
                    "zebra" | "ladder" | "lines" => named(family).unwrap_or(9),
                    _ => 9,
                }))
            }
            "crossing" => {
                code[1] = Some(match value {
                    "no" | "unmarked" => 1,
                    "marked" | "uncontrolled" | "traffic_signals" => 2,
                    "zebra" => 3,
                    _ => 0,
                })
            }
            "crossing_ref" => code[2] = Some(if value == "zebra" { 3 } else { 0 }),
            _ => (),
        }
    }
    code.into_iter().flatten().next().unwrap_or(0)
}
/// Whether the settings bake a road or rail segment of class `class`: a class outside the
/// table is baked as class unknown.
fn class_baked(s: &Bake, sub: &str, class: &str) -> bool {
    let rail = sub == "rail";
    let group = if rail { "rail" } else { "roads" };
    let name = &CLASSES[group][index(group, class) as usize];
    s.segments
        .classes(rail)
        .is_none_or(|classes| classes.iter().any(|k| *name == **k))
}
/// The `crossing:markings` tag of a road point as the figures give a value they count as
/// other: the last entry with a value, "" without one.
fn markings_value(b: &RecordBatch, i: usize) -> String {
    let Some(map) = array::<MapArray>(b, "source_tags") else {
        return String::new();
    };
    let o = map.value_offsets();
    let mut found = String::new();
    for j in o[i] as usize..o[i + 1] as usize {
        if !map.values().is_null(j) && string(map.keys(), j) == "crossing:markings" {
            found = string(map.values(), j).to_owned();
        }
    }
    found
}
/// Whether the bake reads a raw column `name` of Arrow type `t`; a column of another type
/// would read as empty.
pub fn readable(name: &str, t: &arrow_schema::DataType) -> bool {
    use arrow_schema::DataType as D;
    let fields_are = |f: &arrow_schema::Fields, want: &[(&str, D)]| {
        want.iter()
            .all(|(k, d)| f.iter().all(|x| x.name() != k || x.data_type() == d))
    };
    match name {
        "geometry_wkb" => *t == D::Binary,
        "height" | "num_floors" | "min_height" | "elevation" => {
            matches!(t, D::Float64 | D::Int32)
        }
        "level" => *t == D::Int32,
        "has_parts" | "is_underground" => *t == D::Boolean,
        "sources" => matches!(t, D::List(f)
        if matches!(f.data_type(), D::Struct(s) if fields_are(s, &[("dataset", D::Utf8), ("record_id", D::Utf8)])
                && s.iter().filter(|x| x.name() == "between").all(|x| {
                    matches!(x.data_type(), D::List(f) if *f.data_type() == D::Float64)
                }))),
        "bbox" => matches!(t, D::Struct(s) if fields_are(s, &[
            ("xmin", D::Float64),
            ("xmax", D::Float64),
            ("ymin", D::Float64),
            ("ymax", D::Float64),
        ])),
        "source_tags" => matches!(t, D::Map(f, _)
            if matches!(f.data_type(), D::Struct(s)
                if s.len() == 2 && s.iter().all(|x| *x.data_type() == D::Utf8))),
        "cartography" => {
            matches!(t, D::Struct(s) if fields_are(s, &[("min_zoom", D::Int32)]))
        }
        _ => *t == D::Utf8,
    }
}
fn zoom(b: &RecordBatch, i: usize) -> Option<i64> {
    let a = array::<StructArray>(b, "cartography")?.column_by_name("min_zoom")?;
    if a.is_null(i) {
        return None;
    }
    Some(a.as_any().downcast_ref::<Int32Array>()?.value(i).into())
}
fn land(sub: &str, c: &str, point: bool, forest: Forest) -> (i8, i16) {
    match sub {
        "tree" if point => (6, 0),
        "grass" => (5, 2),
        "forest" if forest != Forest::LandCover => (5, 3),
        "physical" if point => (
            10,
            match c {
                "peak" => 1,
                "saddle" => 2,
                "volcano" => 3,
                "hill" => 4,
                "cliff" => 5,
                "cave_entrance" => 6,
                _ => 0,
            },
        ),
        "physical" if c == "cliff" => (7, 4),
        "rock" if point => (10, 7),
        "rock" if matches!(c, "scree" | "shingle") => (8, 22),
        _ if code("land", sub) > 0 => (8, code("land", sub)),
        _ => (0, 0),
    }
}
/// What the class of a raw row is chosen by.
#[derive(Clone, Copy)]
struct Raw<'a> {
    ty: &'a str,
    sub: &'a str,
    c: &'a str,
    /// None for a row without one
    geometry: Option<G>,
    /// of land cover, the level it is drawn at
    zoom: Option<i64>,
}
/// Where a raw row goes, the layer (0 for none) and the kind, and the labels the figures of
/// each of `layers` that reads its type give it.
fn classify(raw: Raw, s: &Bake, layers: &[i8]) -> ((i8, i16), Vec<(i8, report::Labels)>) {
    let Raw {
        ty,
        sub,
        c,
        geometry,
        zoom,
    } = raw;
    let point = geometry == Some(G::Point);
    let points = point || geometry == Some(G::MultiPoint);
    let line = matches!(geometry, Some(G::LineString | G::MultiLineString));
    let area = matches!(geometry, Some(G::Polygon | G::MultiPolygon));
    let infra = s.infrastructure.types.contains(sub);
    let parking = (ty, sub, c) == ("infrastructure", "transit", "parking");
    let forest = s.green.forest_source;
    let (layer, kind) = match ty {
        "building" => {
            let a = code("subtype", sub);
            (1, if a == 0 { code("building", c) } else { a })
        }
        "segment" => (2, 0),
        "water" if sub != "physical" && line => (
            4,
            match c {
                "river" => 1,
                "stream" => 2,
                "canal" => 3,
                "drain" => 4,
                "ditch" => 5,
                "fish_pass" | "tidal_channel" => 6,
                _ => 0,
            },
        ),
        "water" if sub != "physical" && !point => (3, 0),
        "land_use" if sub == "park" => (5, 1),
        "land_use" if c == "grass" => (5, 2),
        "land_use" => (
            8,
            match sub {
                "developed" => code("developed", c),
                "recreation" => {
                    if c == "playground" {
                        9
                    } else {
                        8
                    }
                }
                _ => code("use", sub),
            },
        ),
        "land_cover"
            if sub == "forest"
                && forest != Forest::Land
                && zoom == Some(s.green.land_cover_level) =>
        {
            (5, 3)
        }
        "land" => land(sub, c, point, forest),
        "infrastructure" => match (sub, c) {
            ("barrier", "wall") => (7, 1),
            ("barrier", "retaining_wall") => (7, 2),
            ("barrier", "city_wall") => (7, 3),
            ("transportation", "crossing") => (9, 1),
            ("transportation", "stop") => (9, 2),
            ("transportation", "give_way") => (9, 3),
            // a parking point or line is read and dropped by land use, unless the
            // infrastructure layer takes it
            _ if parking && (!line && !point || !infra) => (8, 11),
            ("bridge", _) if line && c != "bridge_support" => (0, 0),
            // what a bridge stands on, a place each
            ("bridge", "bridge_support") if !infra => (9, 4),
            _ if infra => {
                let k = code("infra", &format!("{sub}/{c}"));
                (
                    11,
                    if k == 0 {
                        code("infra", &format!("{sub}/other"))
                    } else {
                        k
                    },
                )
            }
            _ => (0, 0),
        },
        _ => (0, 0),
    };
    let none = |v: &str| if v.is_empty() { "None" } else { v }.to_owned();
    let read = || format!("{ty}/{}/{}", none(sub), none(c)).into();
    let shape = match geometry {
        _ if points => "point",
        _ if line => "line",
        _ if area => "polygon",
        _ => "other",
    };
    let mut found = vec![];
    for &l in layers {
        let own = l == layer;
        let labels: report::Labels = match (l, ty) {
            (3, "water") => vec![(
                "read_by_subtype_and_type",
                Some(format!("{}/{shape}", none(sub)).into()),
            )],
            (5, "land_use" | "land" | "land_cover") => {
                // a forest of another level of the land cover: read, not baked
                let coarser =
                    ty == "land_cover" && sub == "forest" && forest != Forest::Land && !own;
                vec![
                    ("read_by_type_subtype_class", (own || coarser).then(read)),
                    (
                        "read_by_kind",
                        own.then(|| report::GREEN_KINDS[kind as usize].into()),
                    ),
                    ("#skipped_not_green", (!own && !coarser).then(|| "".into())),
                ]
            }
            (6, "land") => vec![("#mapped_points", own.then(|| "".into()))],
            (7, "infrastructure" | "land") => {
                // A cliff given as a point is the terrain point layer's. Several points go to
                // the walls, which draw nothing of them, and are not counted here.
                let counted = own && !(points && ty == "land");
                vec![(
                    "read_by_class_and_type",
                    counted.then(|| format!("{c}/{shape}").into()),
                )]
            }
            (8, "land_use" | "land" | "infrastructure") => {
                // Rock as a line or as several points goes to land use, which drops it, but is
                // counted as the terrain points' and walls'.
                let terrain =
                    ty == "land" && matches!(sub, "physical" | "rock") && (points || line);
                // Parking is counted as read here also when the infrastructure layer takes it.
                let kind = if parking {
                    Some(11)
                } else {
                    (own && !terrain).then_some(kind)
                };
                let skipped = match kind {
                    Some(_) => None,
                    None if terrain => Some("as terrain points and walls"),
                    None if layer == 5 && ty == "land_use" => Some("as green"),
                    None => Some("not land use"),
                };
                vec![
                    ("read_by_type_subtype_class", kind.map(|_| read())),
                    (
                        "read_by_kind",
                        kind.map(|k| report::LAND_USE_KINDS[k as usize].into()),
                    ),
                    ("skipped", skipped.map(Into::into)),
                    (
                        "kind_0_by_subtype_and_class",
                        (kind == Some(0)).then(|| format!("{}/{}", none(sub), none(c)).into()),
                    ),
                ]
            }
            (9, "infrastructure") => vec![("read_by_class", own.then(|| c.into()))],
            (10, "land") => vec![(
                "read_by_subtype_and_class",
                own.then(|| format!("{sub}/{}", none(c)).into()),
            )],
            (11, "infrastructure") if infra => {
                // Parking as several points goes to land use, but is counted as read here.
                let left = match layer {
                    0 => Some("segments (bridge lines)"),
                    7 => Some("walls"),
                    8 if area => Some("land_use (parking areas)"),
                    9 => Some("road_points"),
                    _ => None,
                };
                // several points are other than a point here: the layer draws a single one
                let shape = match shape {
                    "polygon" => "area",
                    "point" if !point => "other",
                    _ => shape,
                };
                vec![
                    (
                        "read_by_type_and_geometry",
                        left.is_none().then(|| format!("{sub}/{shape}").into()),
                    ),
                    ("left_to_other_layers", left.map(Into::into)),
                ]
            }
            _ => continue,
        };
        found.push((l, labels));
    }
    ((layer, kind), found)
}
/// How many rows of a batch a worker reads at a time: many small runs keep the workers evenly
/// busy, and what they hold beside the chunk is the runs of one batch.
const RUN: usize = 128;
/// What the rows of a chunk give: of all rows read, or of one run of them.
struct Chunk<'a> {
    g: &'a Grid,
    s: &'a Bake,
    tiles: Tiles,
    layers: &'a [i8],
    areas: Areas,
    roads: Vec<network::Segment>,
    stats: report::Chunk,
    /// the infrastructure row being read: its type and, where the class table lacks its
    /// class, its type and class
    infra: Option<(Box<str>, Option<Box<str>>)>,
}
#[derive(Clone, Copy)]
struct Feature<'a> {
    batch: &'a RecordBatch,
    index: usize,
}
impl<'a> Feature<'a> {
    fn text(self, key: &str) -> &'a str {
        self.batch
            .column_by_name(key)
            .map_or("", |a| string(a, self.index))
    }
    fn flag(self, key: &str) -> bool {
        array::<BooleanArray>(self.batch, key)
            .is_some_and(|a| a.is_valid(self.index) && a.value(self.index))
    }
    fn number(self, key: &str) -> Option<f64> {
        let i = self.index;
        let a = self.batch.column_by_name(key)?;
        if a.is_null(i) {
            return None;
        }
        if let Some(v) = a.as_any().downcast_ref::<Float64Array>() {
            return Some(v.value(i));
        }
        a.as_any()
            .downcast_ref::<Int32Array>()
            .map(|v| v.value(i) as f64)
    }
    /// `bridges`: with the lanes by source record.
    fn attributes(self, bridges: &Bridges) -> network::Attributes<'a> {
        let subtype = self.text("subtype");
        let (mut lanes, mut structures) = (vec![], vec![]);
        if !bridges.lanes.is_empty() || !bridges.structures.is_empty() {
            for (record, [a, b]) in bridges::records(self.batch, self.index) {
                lanes.extend(bridges.lanes.get(record).map(|&n| (a, b, n)));
                structures.extend(bridges.structures.get(record).map(|&n| (a, b, n)));
            }
        }
        network::Attributes {
            subtype,
            class: self.text("class"),
            subclass: self.text("subclass"),
            flags: self.text(if subtype == "rail" {
                "rail_flags_json"
            } else {
                "road_flags_json"
            }),
            levels: self.text("level_rules_json"),
            widths: self.text("width_rules_json"),
            connectors: self.text("connectors_json"),
            access: self.text("access_restrictions_json"),
            lanes,
            structures,
        }
    }
    fn set_height(self, r: &mut Row, s: &Bake) {
        let (layer, kind) = (r.layer, r.kind);
        let c = self.text("class");
        let bld = &s.buildings;
        let dm = |v: f64| (v * 10.).round() as u16;
        let h = self.number("height").unwrap_or(0.);
        if layer == 1 {
            let floors = self.number("num_floors").unwrap_or(0.);
            let (height, source) = if h > 0. {
                (h, 1)
            } else if floors > 0. {
                (floors * bld.floor_height_m, 2)
            } else if let Some(&x) = bld.class_height_m.get(c) {
                (x, 3)
            } else {
                (bld.fallback_height_m, 4)
            };
            r.height = dm(height);
            r.min = dm(self.number("min_height").unwrap_or(0.));
            r.has_parts = self.flag("has_parts");
            r.source = source;
        } else if layer == 7 && kind != 4 {
            let own = match kind {
                1 => s.walls.wall_m,
                2 => s.walls.retaining_wall_m,
                _ => s.walls.city_wall_m,
            };
            r.height = dm(if h > 0. { h } else { own });
            r.source = if h > 0. { 1 } else { 3 };
        } else if layer == 11 {
            r.height = dm(h);
        }
    }
}

impl<'a> Chunk<'a> {
    fn new(g: &'a Grid, s: &'a Bake, tiles: Tiles, layers: &'a [i8]) -> Self {
        Self {
            g,
            s,
            tiles,
            layers,
            areas: Areas::default(),
            roads: vec![],
            stats: report::Chunk::default(),
            infra: None,
        }
    }

    /// Read the rows of a batch in runs shared among the workers, their results joined in the
    /// order of the rows.
    fn batch(
        &mut self,
        ty: &str,
        b: &RecordBatch,
        bridges: &Bridges,
        path: &Path,
        cancel: &AtomicBool,
    ) -> Result<()> {
        let n = b.num_rows();
        let (g, s, layers) = (self.g, self.s, self.layers);
        let tiles = &self.tiles;
        let runs = workers::in_order(0..n.div_ceil(RUN), |k| {
            check(cancel)?;
            let mut run = Chunk::new(g, s, empty(tiles), layers);
            for i in k * RUN..((k + 1) * RUN).min(n) {
                run.row(ty, b, i, bridges).with_context(|| {
                    let id = b.column_by_name("id").map_or("", |a| string(a, i));
                    format!("{} feature {id}", path.display())
                })?;
            }
            Ok(run)
        })?;
        for run in runs {
            append(&mut self.tiles, run.tiles);
            self.areas.append(run.areas);
            self.roads.extend(run.roads);
            self.stats.append(run.stats);
        }
        Ok(())
    }

    fn row(&mut self, ty: &str, b: &RecordBatch, i: usize, bridges: &Bridges) -> Result<()> {
        let feature = Feature { batch: b, index: i };
        let id = feature.text("id");
        if ty == "building" && feature.flag("is_underground") {
            self.stats.input(1, id, "underground", 0);
            return Ok(());
        }
        let sub = feature.text("subtype");
        let c = feature.text("class");
        let mut raw = Raw {
            ty,
            sub,
            c,
            geometry: None,
            zoom: if ty == "land_cover" { zoom(b, i) } else { None },
        };
        let a = array::<BinaryArray>(b, "geometry_wkb").context("expected geometry_wkb")?;
        if a.is_null(i) {
            self.class(raw, id);
            for (t, possible) in TYPES {
                if t == ty {
                    for &layer in possible {
                        if self.layers.contains(&layer) {
                            self.stats.input(layer, id, "missing geometry", 0)
                        }
                    }
                }
            }
            return Ok(());
        }
        let mut shape = planar::from_wkb(a.value(i))?;
        let mut ty_g = planar::kind(&shape);
        raw.geometry = Some(ty_g);
        let (layer, mut kind) = self.class(raw, id);
        // A car park below the ground gives way to the parks above it (`Areas::finish`). Of other areas
        // the level says nothing: squares and parks that lie on the ground stand below 0, too.
        let below = feature.number("level").is_some_and(|level| level < 0.);
        if (layer, kind) == (8, PARKING) && below {
            kind = SUNK;
        }
        if (layer, kind) == (9, 4) {
            match bridges::tag(b, i, "bridge:support") {
                // the bank carries a bridge there, not a pier
                Some("abutment") => return Ok(()),
                Some("pylon") => kind = 5,
                _ => (),
            }
            if let Some(middle) = planar::middle(&shape) {
                (shape, ty_g) = (middle, G::Point);
            }
        }

        self.excluded_layers(ty, sub, layer, id);
        if !self.layers.contains(&layer) {
            return Ok(());
        }
        if planar::is_empty(&shape) {
            self.stats.input(layer, id, "invalid geometry", 0);
            return Ok(());
        }
        let reason = match layer {
            // the land use reader names the points and lines it drops
            8 if matches!(ty_g, G::Point | G::MultiPoint) => "point",
            8 if matches!(ty_g, G::LineString | G::MultiLineString) => "line",
            1 | 3 | 5 | 8 if !matches!(ty_g, G::Polygon | G::MultiPolygon) => "wrong geometry type",
            // the segment reader: ferries, other subtypes, classes left out, then
            // the geometry
            2 if sub == "water" => "ferry route",
            2 if sub != "road" && sub != "rail" => "wrong geometry type",
            2 if !class_baked(self.s, sub, c) => "class not baked",
            2 | 4 if !matches!(ty_g, G::LineString | G::MultiLineString) => "wrong geometry type",
            6 | 9 | 10 if ty_g != G::Point => "wrong geometry type",
            // the infrastructure reader: a point row holds one vertex
            11 if ty_g == G::MultiPoint => "several points",
            11 if !matches!(
                ty_g,
                G::Point | G::LineString | G::MultiLineString | G::Polygon | G::MultiPolygon
            ) =>
            {
                "wrong geometry type"
            }
            _ => "outside the tiles",
        };
        self.stats.input(layer, id, reason, 0);
        let (sources, no_first_dataset) = sources(b, i)?;
        let mut r = Row {
            layer,
            kind,
            id: id.into(),
            sources,
            no_first_dataset,
            ..Row::default()
        };

        if layer == 2 {
            let fields = feature.attributes(bridges);
            return self.segments(r, &shape, &fields, reason);
        }
        feature.set_height(&mut r, self.s);
        self.infra = (layer == 11).then(|| {
            let known = code("infra", &format!("{sub}/{c}")) != 0;
            let class = if c.is_empty() { "None" } else { c };
            (
                sub.into(),
                (!known).then(|| format!("{sub}/{class}").into()),
            )
        });
        match (layer, ty_g) {
            (6 | 9 | 10 | 11, G::Point) => self.point(r, &shape, feature),
            (4 | 7, _) | (11, G::LineString | G::MultiLineString) => {
                self.line(r, &shape, c, matches!(ty_g, G::Polygon | G::MultiPolygon))
            }
            (1 | 3 | 5 | 8 | 11, G::Polygon | G::MultiPolygon) => self.polygons(r, &shape, ty, c),
            _ => Ok(()),
        }
    }

    /// An infrastructure feature its reader made, as the figures count it:
    /// its type, its geometry (0 point, 1 line, 2 area), a height, its parts and a class the
    /// table lacks.
    fn infra_whole(&mut self, r: &Row, geometry: u8) {
        if let Some((t, other)) = self.infra.take() {
            let w = report::Whole {
                kind: r.kind,
                text: Some(t),
                source: geometry,
                flag: r.height > 0,
                parts: r.parts.len() as u32,
                other,
                ..report::Whole::default()
            };
            self.stats.whole(11, &r.id, w);
        }
    }

    /// The layer and kind of a raw row, its labels given to the figures.
    fn class(&mut self, raw: Raw, id: &str) -> (i8, i16) {
        let (class, labels) = classify(raw, self.s, self.layers);
        let labels = labels.into_iter().map(|(l, found)| (l, key(id), found));
        self.stats.labels.extend(labels);
        class
    }

    fn excluded_layers(&mut self, ty: &str, sub: &str, layer: i8, id: &str) {
        if ty == "land_cover"
            && sub == "forest"
            && self.layers.contains(&5)
            && self.s.green.forest_source != Forest::Land
            && layer != 5
        {
            self.stats.input(5, id, "coarser level", 0);
        }
        if ty == "water" {
            for l in [3, 4] {
                if l != layer && self.layers.contains(&l) {
                    let reason = match layer {
                        3 => "polygon (in water_areas)",
                        4 => "line (in water_lines)",
                        _ if sub == "physical" => "label only",
                        _ => "point",
                    };
                    self.stats.input(l, id, reason, 0)
                }
            }
        }
    }

    fn segments(
        &mut self,
        r: Row,
        shape: &Shape,
        fields: &network::Attributes,
        reason: &str,
    ) -> Result<()> {
        let prev = self.roads.len();
        if reason != "outside the tiles" {
            return Ok(());
        }
        // A segment whose geometry is not one line is dropped.
        if planar::kind(shape) != G::LineString || planar::num_coords(shape) < 2 {
            self.stats.replace_reason("wrong geometry type");
            return Ok(());
        }
        // a segment of the network the heights are set on
        self.stats.network_segments += 1;
        for part in planar::lines(shape) {
            if let Some(seg) =
                network::parse(r.clone(), &planar::coords(part), self.g, self.s, fields)
            {
                self.roads.push(seg);
            }
        }
        if self.roads.len() == prev && reason == "outside the tiles" {
            self.stats.replace_reason("no length after rounding")
        }
        Ok(())
    }

    fn point(&mut self, mut r: Row, shape: &Shape, feature: Feature) -> Result<()> {
        let Shape::Point(point) = shape else {
            bail!("expected a point");
        };
        let (layer, kind, g) = (r.layer, r.kind, self.g);
        let scale = g.unit.recip();
        if layer == 9 && kind == 1 {
            r.marking = marking(feature.batch, feature.index);
        }
        if layer == 10
            && let Some(v) = feature.number("elevation")
        {
            r.zs.push((v * 10.).round() as i32);
        }
        // what the figures count of the point
        let c = feature.text("class");
        let w = match layer {
            9 => report::Whole {
                kind,
                source: r.marking,
                text: (kind == 1 && r.marking == 9)
                    .then(|| markings_value(feature.batch, feature.index).into()),
                ..report::Whole::default()
            },
            10 => report::Whole {
                kind,
                flag: !r.zs.is_empty(),
                text: (kind == 0).then(|| if c.is_empty() { "None" } else { c }.into()),
                ..report::Whole::default()
            },
            _ => report::Whole {
                kind,
                ..report::Whole::default()
            },
        };
        if layer != 11 {
            self.stats.whole(layer, &r.id, w);
        }
        let at = g.forward([point.x(), point.y()]);
        check_range([at], scale)?;
        r.parts.push(Part {
            role: if layer == 11 { 3 } else { 0 },
            pts: vec![quant(at, scale)],
        });
        if layer == 11 {
            self.infra_whole(&r, 0);
        }
        r.store(&mut self.tiles, g.n);

        Ok(())
    }

    fn line(&mut self, mut r: Row, shape: &Shape, class: &str, outline: bool) -> Result<()> {
        let (layer, g, s) = (r.layer, self.g, self.s);
        let tol = match layer {
            4 => s.tolerance_m.water,
            7 => s.walls.tolerance_m,
            _ => s.infrastructure.tolerance_m,
        };
        let mut raw: Vec<Vec<P>> = planar::lines(shape)
            .into_iter()
            .map(planar::coords)
            .collect();
        if layer == 7 {
            for p in planar::polygons(shape) {
                raw.extend(planar::rings(p));
            }
        }
        let mut along = vec![];
        // A piece's distance counts the parts the bake drops before it.
        let mut dropped = 0.;
        for a in raw {
            let pts = dense(&a)
                .into_iter()
                .map(|p| g.forward(p))
                .collect::<Vec<_>>();
            check_range(pts.iter().copied(), g.unit.recip())?;
            let kept = lines::finish(&mut r, &pts, &[], g, tol, 0.).0;
            if kept.is_empty() {
                dropped += pts.windows(2).map(|w| len(w[0], w[1])).sum::<f64>();
                continue;
            }
            along.extend(kept.into_iter().map(|d| d + dropped));
            dropped = 0.;
        }
        if matches!(layer, 4 | 7) && !r.parts.is_empty() {
            // the whole line as the figures measure it: its length in metres
            // on the plane, part by part
            let length_m = r
                .parts
                .iter()
                .map(|p| {
                    p.pts
                        .windows(2)
                        .map(|w| len(xy(w[0]), xy(w[1])) * g.unit)
                        .sum::<f64>()
                })
                .sum();
            let w = report::Whole {
                kind: r.kind,
                source: r.source,
                parts: r.parts.len() as u32,
                outline,
                length_m,
                flag: layer == 4 && r.kind == 0 && !class.is_empty(),
                ..report::Whole::default()
            };
            self.stats.whole(layer, &r.id, w);
        }
        if layer == 11 {
            for p in &mut r.parts {
                p.role = 2;
            }
            if !r.parts.is_empty() {
                self.infra_whole(&r, 1);
            }
            r.store(&mut self.tiles, g.n);
        } else {
            lines::cut(&mut self.tiles, g, r, &along);
        }

        Ok(())
    }

    fn polygons(&mut self, mut r: Row, shape: &Shape, ty: &str, class: &str) -> Result<()> {
        let (layer, g, s) = (r.layer, self.g, self.s);
        if planar::polygons(shape)
            .into_iter()
            .all(|p| geometry::beyond(p, g))
        {
            // no part of it is on this side of the globe: outside the tiles
            return Ok(());
        }
        let scale = g.unit.recip();
        let (min, hole) = if layer == 1 {
            (s.buildings.min_area_m2, s.buildings.min_hole_area_m2)
        } else {
            (0., 0.)
        };
        let (polys, closed, repaired) = projected_counted(shape, g, min, hole, layer != 1);
        for p in &polys {
            // the outer ring holds every vertex of the polygon in its range
            check_range(planar::coords(p.exterior()), scale)?;
        }
        if polys.is_empty() {
            // a building below the minimum area; any other
            // polygon with nothing left is an invalid geometry
            self.stats.replace_reason(if layer == 1 {
                "below minimum area"
            } else {
                "invalid geometry"
            });
        }
        let mut before = 0;
        if layer == 1 {
            for p in &polys {
                let coordinates =
                    p.exterior().0.len() + p.interiors().iter().map(|h| h.0.len()).sum::<usize>();
                before += coordinates.saturating_sub(1 + p.interiors().len());
            }
            self.stats.before(before);
        }
        if layer == 1 || layer == 11 {
            let tol = if layer == 1 {
                s.tolerance_m.buildings
            } else {
                s.infrastructure.tolerance_m
            };
            let mut plain = false;
            for simple in [true, false] {
                plain = !simple && tol > 0.;
                r.parts.clear();
                for p in &polys {
                    let mut dst = vec![];
                    if simple && tol > 0. {
                        // Douglas-Peucker ring by ring, repaired where it leaves the polygon
                        // invalid as a buffer of zero distance repairs it
                        let simplified = geo::Simplify::simplify(p, tol);
                        let simplified = if planar::valid(std::slice::from_ref(&simplified)) {
                            vec![simplified]
                        } else {
                            planar::repair_turned(&[simplified])
                        };
                        // A building part simplification splits gives no ring:
                        // it is left out, and the building falls back only when nothing is left.
                        if layer == 1 && simplified.len() > 1 {
                            continue;
                        }
                        for part in &simplified {
                            dst.extend(rings(part, scale, 0., None));
                        }
                    } else {
                        dst = rings(p, scale, 0., None);
                    }
                    if dst.is_empty() {
                        r.parts.clear();
                        break;
                    }
                    r.parts.extend(dst);
                }
                if !r.parts.is_empty() {
                    break;
                }
            }
            if r.parts.is_empty() && !polys.is_empty() {
                // no ring left after simplifying and rounding: an invalid geometry
                self.stats.replace_reason("invalid geometry");
            }
            if layer == 11 && !r.parts.is_empty() {
                self.infra_whole(&r, 2);
            }
            if layer == 1 && !r.parts.is_empty() {
                let w = report::Whole {
                    kind: r.kind,
                    text: (!class.is_empty()).then(|| class.into()),
                    source: r.source,
                    holes: closed,
                    plain,
                    before: before as u32,
                    ..report::Whole::default()
                };
                self.stats.whole(1, &r.id, w);
            }
            r.store(&mut self.tiles, g.n);
        } else {
            let mut whole = 0;
            if !polys.is_empty() {
                let w = report::Whole {
                    kind: if r.kind == SUNK { PARKING } else { r.kind },
                    repaired,
                    ..report::Whole::default()
                };
                self.stats.whole(layer, &r.id, w);
            }
            for p in polys {
                whole += self.areas.add(&self.tiles, g, &r, p, ty)?;
            }
            self.stats.input_areas.insert((layer, key(&r.id)), whole);
        }
        Ok(())
    }
}
/// The box in degrees of the tiles `lo` to `hi` widened by `pad` metres: the box of the
/// rectangle's border taken at steps of 100 m, as the fetch takes its region. The rectangle's
/// edges are curves in degrees; the box of its four corners ends short of the edge on the side
/// of the pole, the more so the wider the rectangle.
pub fn read_box(g: &Grid, lo: Q, hi: Q, pad: f64) -> acquire::Box4 {
    acquire::border(g, g.extent(lo, hi, pad), 100.)
}
/// The row groups of a file that may hold a row whose box meets the box.
fn groups_in(reader: &ArrowReaderMetadata, [w, south, e, north]: acquire::Box4) -> Vec<usize> {
    let groups = reader.metadata().row_groups().iter().enumerate();
    groups
        .filter(|(_, m)| {
            !m.columns().iter().any(|c| {
                let Some(Statistics::Double(d)) = c.statistics() else {
                    return false;
                };
                match c.column_path().string().as_str() {
                    "bbox.xmin" => d.min_opt().is_some_and(|x| *x > e),
                    "bbox.xmax" => d.max_opt().is_some_and(|x| *x < w),
                    "bbox.ymin" => d.min_opt().is_some_and(|x| *x > north),
                    "bbox.ymax" => d.max_opt().is_some_and(|x| *x < south),
                    _ => false,
                }
            })
        })
        .map(|(i, _)| i)
        .collect()
}
/// The predicate that keeps the rows whose own box meets the box `[w, south, e, north]`, the
/// edges included. It reads the box columns alone, so that the others are decoded only for
/// the rows it keeps.
fn box_predicate(
    schema: &SchemaDescriptor,
    [w, south, e, north]: acquire::Box4,
) -> Box<dyn ArrowPredicate> {
    let sides = schema.columns().iter().enumerate().filter_map(|(i, c)| {
        let side = matches!(
            c.path().string().as_str(),
            "bbox.xmin" | "bbox.xmax" | "bbox.ymin" | "bbox.ymax"
        );
        side.then_some(i)
    });
    let meets = move |b: RecordBatch| {
        let side = |k: &str| {
            array::<StructArray>(&b, "bbox")
                .and_then(|a| a.column_by_name(k))
                .and_then(|a| a.as_any().downcast_ref::<Float64Array>())
                .ok_or_else(|| ArrowError::SchemaError(format!("missing bbox field {k}")))
        };
        let (xmin, xmax) = (side("xmin")?, side("xmax")?);
        let (ymin, ymax) = (side("ymin")?, side("ymax")?);
        let kept: Vec<bool> = (0..b.num_rows())
            .map(|i| {
                xmin.value(i) <= e
                    && xmax.value(i) >= w
                    && ymin.value(i) <= north
                    && ymax.value(i) >= south
            })
            .collect();
        Ok(BooleanArray::from(kept))
    };
    Box::new(ArrowPredicateFn::new(
        ProjectionMask::leaves(schema, sides),
        meets,
    ))
}
/// The columns the bake of `layers` reads of a raw file of the type `ty`.
pub fn columns(ty: &str, layers: &[i8]) -> Vec<&'static str> {
    let mut names = vec!["geometry_wkb", "id", "subtype", "sources", "bbox"];
    if ty != "land_cover" {
        names.push("class");
    }
    match ty {
        "building" => names.extend([
            "height",
            "num_floors",
            "min_height",
            "has_parts",
            "is_underground",
        ]),
        "segment" => names.extend([
            "subclass",
            "road_flags_json",
            "rail_flags_json",
            "connectors_json",
            "access_restrictions_json",
            "level_rules_json",
            "width_rules_json",
        ]),
        "infrastructure" => {
            if layers.contains(&7) || layers.contains(&11) {
                names.push("height");
            }
            if layers.contains(&8) {
                names.push("level");
            }
            if layers.contains(&9) || layers.contains(&2) {
                names.push("source_tags");
            }
        }
        "land" if layers.contains(&10) => names.push("elevation"),
        "land_cover" => names.push("cartography"),
        _ => (),
    }
    names
}
pub fn run(
    files: &[(&str, PathBuf)],
    tiles: &mut Tiles,
    g: &Grid,
    s: &Bake,
    layers: &[i8],
    cancel: &AtomicBool,
) -> Result<report::Chunk> {
    let [lo, hi] = bounds(tiles.keys().copied());
    let mut chunk = Chunk::new(g, s, std::mem::take(tiles), layers);
    // what the infrastructure says of the bridges of the network
    let mut bridges = Bridges::default();
    // The segments first: their network, of the tiles and the margin, is the most a chunk
    // holds, and it is gone before the rows of the other types come.
    let mut files: Vec<_> = files.iter().collect();
    files.sort_by_key(|(ty, _)| *ty != "segment");
    // The region read: the tiles,
    // for segments and their bridges widened by the margin, then widened by 10 m, in this order.
    let region = |margin| {
        let [w0, s0, e0, n0] = g.extent(lo, hi, margin);
        acquire::border(g, [w0 - 10., s0 - 10., e0 + 10., n0 + 10.], 100.)
    };
    if layers.contains(&2)
        && let Some((_, path)) = files.iter().find(|(ty, _)| *ty == "infrastructure")
    {
        let region = region(s.tiles.margin_m);
        bridges = bridges::read(path, g, region, &chunk.tiles, cancel)?;
        chunk.stats.lanes_no_number = bridges.no_number;
    }
    for (ty, path) in files {
        check(cancel)?;
        let read = |(t, own): &(&str, &[i8])| t == ty && own.iter().any(|l| layers.contains(l));
        if !TYPES.iter().any(read) {
            // read for the bridges alone
            continue;
        }
        let region = region(if *ty == "segment" {
            s.tiles.margin_m
        } else {
            0.
        });
        let file = open(path)?;
        let reader = ArrowReaderMetadata::load(&file, ArrowReaderOptions::default())?;
        let names = columns(ty, layers);
        for k in &names {
            let field = reader
                .schema()
                .field_with_name(k)
                .map_err(|_| anyhow::anyhow!("{ty}.parquet missing {k}"))?
                .clone();
            ensure!(
                readable(k, field.data_type()),
                "{}: column {k} has the type {}, which the bake does not read",
                path.display(),
                field.data_type()
            );
        }
        let groups = groups_in(&reader, region);
        let mut rows = 0usize;
        let total = reader.metadata().num_row_groups();
        let scanned = groups.len();
        let seen: i64 = groups
            .iter()
            .map(|&i| reader.metadata().row_group(i).num_rows())
            .sum();
        let mask = ProjectionMask::leaves(
            reader.parquet_schema(),
            reader
                .parquet_schema()
                .columns()
                .iter()
                .enumerate()
                .filter_map(|(i, c)| {
                    let p = c.path().parts();
                    let name = p[0].as_str();
                    // of the sources a segment's records say which bridge it is
                    let of_sources = c.name() == "dataset"
                        || *ty == "segment"
                            && p.iter()
                                .any(|k| matches!(k.as_str(), "record_id" | "between"));
                    // the box is read by the filter alone
                    (names.contains(&name)
                        && name != "bbox"
                        && (name != "sources" || of_sources)
                        && (name != "cartography" || c.name() == "min_zoom"))
                        .then_some(i)
                }),
        );
        // One reader per row group: a reader tests the boxes of all its rows when it is built,
        // and a cancelled bake stops between two groups.
        let mut groups = groups.into_iter();
        let mut batches = None;
        let mut next = || -> Result<Option<RecordBatch>> {
            loop {
                check(cancel)?;
                if let Some(b) = batches.as_mut().and_then(Iterator::next) {
                    return Ok(Some(b?));
                }
                // the last group's reader is gone before the next one is built
                batches = None;
                let Some(group) = groups.next() else {
                    return Ok(None);
                };
                batches = Some(
                    Reader::new_with_metadata(file.try_clone()?, reader.clone())
                        .with_projection(mask.clone())
                        .with_batch_size(4096)
                        .with_row_groups(vec![group])
                        .with_row_filter(RowFilter::new(vec![box_predicate(
                            reader.parquet_schema(),
                            region,
                        )]))
                        .build()?,
                );
            }
        };
        // While the rows of a batch are read the next batch is decoded; one worker lets a batch
        // go before it decodes the next.
        let mut batch = next()?;
        while let Some(b) = batch {
            rows += b.num_rows();
            let read = || {
                let read = chunk.batch(ty, &b, &bridges, path, cancel);
                drop(b);
                read
            };
            let (read, decoded) = workers::beside(read, &mut next);
            read?;
            batch = decoded?;
        }
        chunk.stats.read[*ty] = json!({"rows":rows,"row_groups":total,"row_groups_read":scanned,"rows_in_groups_read":seen});
        if *ty == "segment" {
            workers::compute(|| {
                network::bake(
                    std::mem::take(&mut chunk.roads),
                    &std::mem::take(&mut bridges),
                    g,
                    s,
                    &mut chunk.tiles,
                    &mut chunk.stats,
                )
            })?;
        }
    }
    chunk
        .areas
        .finish(&mut chunk.tiles, g, &s.tolerance_m, &mut chunk.stats)?;
    *tiles = chunk.tiles;
    Ok(chunk.stats)
}
#[cfg(test)]
mod tests;
