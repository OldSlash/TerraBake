use super::*;
use arrow_array::*;
use codec::array;
use geometry::*;
use geos::{Geom, Geometry, GeometryTypes as G};
use parquet::{
    arrow::{ProjectionMask, arrow_reader::ParquetRecordBatchReaderBuilder as Reader},
    file::statistics::Statistics,
};
use sha2::{Digest, Sha256};
use std::sync::Arc;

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
        if layers.iter().any(|l| selected.contains(l)) {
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
/// names none (the reference then has no first dataset).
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
    // As the reference's `road_points.marking_of`: the first of `crossing:markings`, `crossing`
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
/// Whether the bake reads a raw column `name` of Arrow type `t`; a column of another type
/// would read as empty.
fn readable(name: &str, t: &arrow_schema::DataType) -> bool {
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
        "has_parts" | "is_underground" => *t == D::Boolean,
        "sources" => matches!(t, D::List(f)
            if matches!(f.data_type(), D::Struct(s) if fields_are(s, &[("dataset", D::Utf8)]))),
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
fn land(sub: &str, c: &str, point: bool, forest: &Value) -> (i8, i16) {
    match sub {
        "tree" if point => (6, 0),
        "grass" => (5, 2),
        "forest" if forest != "land_cover" => (5, 3),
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
fn classify(
    ty: &str,
    sub: &str,
    c: &str,
    geom: G,
    s: &Value,
    b: &RecordBatch,
    i: usize,
) -> (i8, i16) {
    let point = geom == G::Point;
    let line = matches!(geom, G::LineString | G::MultiLineString);
    let forest = &s["green"]["forest_source"];
    match ty {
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
                && forest != "land"
                && zoom(b, i) == s["green"]["land_cover_level"].as_i64() =>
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
            ("transit", "parking") if !line && !point => (8, 11),
            ("bridge", _) if line && c != "bridge_support" => (0, 0),
            _ if s["infrastructure"]["types"]
                .as_array()
                .is_some_and(|v| v.iter().any(|a| a == sub)) =>
            {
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
    }
}
struct Chunk<'a> {
    g: &'a Grid,
    s: &'a Value,
    tiles: &'a mut Tiles,
    layers: &'a [i8],
    areas: Areas,
    roads: Vec<network::Segment>,
    stats: report::Chunk,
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
    fn attributes(self) -> network::Attributes<'a> {
        let subtype = self.text("subtype");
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
        }
    }
    fn set_height(self, r: &mut Row, s: &Value) -> Result<()> {
        let (layer, kind) = (r.layer, r.kind);
        let c = self.text("class");
        let bld = &s["buildings"];
        let dm = |v: f64| (v * 10.).round() as u16;
        let h = self.number("height").unwrap_or(0.);
        if layer == 1 {
            let floors = self.number("num_floors").unwrap_or(0.);
            let (height, source) = if h > 0. {
                (h, 1)
            } else if floors > 0. {
                (floors * num(&bld["floor_height_m"])?, 2)
            } else if let Some(x) = bld["class_height_m"][c].as_f64() {
                (x, 3)
            } else {
                (num(&bld["fallback_height_m"])?, 4)
            };
            r.height = dm(height);
            r.min = dm(self.number("min_height").unwrap_or(0.));
            r.has_parts = self.flag("has_parts");
            r.source = source;
        } else if layer == 7 && kind != 4 {
            let k = ["", "wall_m", "retaining_wall_m", "city_wall_m"][kind as usize];
            r.height = dm(if h > 0. { h } else { num(&s["walls"][k])? });
            r.source = if h > 0. { 1 } else { 3 };
        } else if layer == 11 {
            r.height = dm(h);
        }

        Ok(())
    }
}

impl Chunk<'_> {
    fn row(&mut self, ty: &str, b: &RecordBatch, i: usize) -> Result<()> {
        let feature = Feature { batch: b, index: i };
        let id = feature.text("id");
        if ty == "building" && feature.flag("is_underground") {
            self.stats.input(1, id, "underground", 0);
            return Ok(());
        }
        let sub = feature.text("subtype");
        let c = feature.text("class");
        let a = array::<BinaryArray>(b, "geometry_wkb").context("expected geometry_wkb")?;
        if a.is_null(i) {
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
        let shape = Geometry::new_from_wkb(a.value(i))?;
        let ty_g = shape.geometry_type()?;
        let (layer, kind) = classify(ty, sub, c, ty_g, self.s, b, i);

        self.excluded_layers(ty, sub, layer, id);
        if !self.layers.contains(&layer) {
            return Ok(());
        }
        if shape.is_empty()? {
            self.stats.input(layer, id, "invalid geometry", 0);
            return Ok(());
        }
        let reason = match layer {
            1 | 3 | 5 | 8 if !matches!(ty_g, G::Polygon | G::MultiPolygon) => "wrong geometry type",
            2 if sub != "road" && sub != "rail" => "ferry route",
            2 | 4 if !matches!(ty_g, G::LineString | G::MultiLineString) => "wrong geometry type",
            6 | 9 | 10 if ty_g != G::Point => "wrong geometry type",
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
            return self.segments(r, &shape, &feature.attributes(), reason);
        }
        feature.set_height(&mut r, self.s)?;
        match (layer, ty_g) {
            (6 | 9 | 10 | 11, G::Point) => self.point(r, &shape, feature),
            (4 | 7, _) | (11, G::LineString | G::MultiLineString) => self.line(r, &shape),
            (1 | 3 | 5 | 8 | 11, G::Polygon | G::MultiPolygon) => self.polygons(r, &shape, ty),
            _ => Ok(()),
        }
    }

    fn excluded_layers(&mut self, ty: &str, sub: &str, layer: i8, id: &str) {
        if ty == "land_cover"
            && sub == "forest"
            && self.layers.contains(&5)
            && self.s["green"]["forest_source"] != "land"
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
        shape: &Geometry,
        fields: &network::Attributes,
        reason: &str,
    ) -> Result<()> {
        let prev = self.roads.len();
        // The reference drops a segment whose geometry is not one line.
        if shape.geometry_type()? != G::LineString {
            self.stats.replace_reason("wrong geometry type");
            return Ok(());
        }
        for part in parts(shape, G::LineString)? {
            if let Some(seg) = network::parse(r.clone(), &coords(&part)?, self.g, self.s, fields) {
                self.roads.push(seg);
            }
        }
        if self.roads.len() == prev && reason == "outside the tiles" {
            self.stats
                .replace_reason("class excluded or no length after rounding")
        }
        Ok(())
    }

    fn point(&mut self, mut r: Row, shape: &Geometry, feature: Feature) -> Result<()> {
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
        let at = g.forward([shape.get_x()?, shape.get_y()?]);
        check_range([at], scale)?;
        r.parts.push(Part {
            role: if layer == 11 { 3 } else { 0 },
            pts: vec![quant(at, scale)],
        });
        r.store(self.tiles, g.n);

        Ok(())
    }

    fn line(&mut self, mut r: Row, shape: &Geometry) -> Result<()> {
        let (layer, g, s) = (r.layer, self.g, self.s);
        let tol = match layer {
            4 => num(&s["tolerance_m"]["water"])?,
            7 => num(&s["walls"]["tolerance_m"])?,
            _ => num(&s["infrastructure"]["tolerance_m"])?,
        };
        let mut raw = vec![];
        for p in parts(shape, G::LineString)? {
            raw.push(coords(&p)?);
        }
        if layer == 7 {
            for p in parts(shape, G::Polygon)? {
                raw.push(coords(&p.get_exterior_ring()?)?);
                for k in 0..p.get_num_interior_rings()? {
                    raw.push(coords(&p.get_interior_ring_n(k)?)?);
                }
            }
        }
        let mut along = vec![];
        // As the reference, a piece's distance counts the parts the bake drops before it.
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
        if layer == 11 {
            for p in &mut r.parts {
                p.role = 2;
            }
            r.store(self.tiles, g.n);
        } else {
            lines::cut(self.tiles, g, r, &along);
        }

        Ok(())
    }

    fn polygons(&mut self, mut r: Row, shape: &Geometry, ty: &str) -> Result<()> {
        let (layer, g, s) = (r.layer, self.g, self.s);
        let bld = &s["buildings"];
        let scale = g.unit.recip();
        let (min, hole) = if layer == 1 {
            (num(&bld["min_area_m2"])?, num(&bld["min_hole_area_m2"])?)
        } else {
            (0., 0.)
        };
        let polys = projected(shape, g, min, hole, layer != 1)?;
        for p in &polys {
            // the outer ring holds every vertex of the polygon in its range
            check_range(coords(&p.get_exterior_ring()?)?, scale)?;
        }
        if polys.is_empty() {
            self.stats
                .replace_reason("below minimum area or invalid geometry");
        }
        if layer == 1 {
            let mut n = 0;
            for p in &polys {
                n += p
                    .get_num_coordinates()?
                    .saturating_sub(1 + p.get_num_interior_rings()?);
            }
            self.stats.before(n);
        }
        if layer == 1 || layer == 11 {
            let tol = if layer == 1 {
                num(&s["tolerance_m"]["buildings"])?
            } else {
                num(&s["infrastructure"]["tolerance_m"])?
            };
            for simple in [true, false] {
                r.parts.clear();
                for p in &polys {
                    let mut dst = vec![];
                    if simple && tol > 0. {
                        let simplified = p.simplify(tol)?;
                        // A building part simplification splits gives the reference no ring:
                        // it is left out, and the building falls back only when nothing is left.
                        if layer == 1 && simplified.geometry_type()? == G::MultiPolygon {
                            continue;
                        }
                        for part in parts(&simplified, G::Polygon)? {
                            dst.extend(rings(&part, scale, 0., None)?);
                        }
                    } else {
                        dst = rings(p, scale, 0., None)?;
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
            r.store(self.tiles, g.n);
        } else {
            let mut whole = 0;
            for p in polys {
                whole += self.areas.add(self.tiles, g, &r, p, ty)?;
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
pub fn run(
    files: &[(&str, PathBuf)],
    tiles: &mut Tiles,
    g: &Grid,
    s: &Value,
    layers: &[i8],
    cancel: &AtomicBool,
) -> Result<report::Chunk> {
    let [lo, hi] = bounds(tiles.keys().copied());
    let mut chunk = Chunk {
        g,
        s,
        tiles,
        layers,
        areas: Areas::default(),
        roads: vec![],
        stats: report::Chunk::default(),
    };
    for (ty, path) in files {
        check(cancel)?;
        // As the reference reads (`raw_read.region_box` of `tile_bake.read_boxes`): the tiles,
        // for segments widened by the margin, then widened by 10 m, in this order.
        let margin = if *ty == "segment" {
            num(&s["tiles"]["margin_m"])?
        } else {
            0.
        };
        let [w0, s0, e0, n0] = g.extent(lo, hi, margin);
        let [w, south, e, north] =
            acquire::border(g, [w0 - 10., s0 - 10., e0 + 10., n0 + 10.], 100.);
        let reader = Reader::try_new(fs::File::open(path)?)?;
        let mut names = vec!["geometry_wkb", "id", "subtype", "sources", "bbox"];
        if *ty != "land_cover" {
            names.push("class");
        }
        match *ty {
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
                if layers.contains(&9) {
                    names.push("source_tags");
                }
            }
            "land" if layers.contains(&10) => names.push("elevation"),
            "land_cover" => names.push("cartography"),
            _ => (),
        }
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
        let groups: Vec<usize> = reader
            .metadata()
            .row_groups()
            .iter()
            .enumerate()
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
            .collect();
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
                    (names.contains(&name)
                        && (name != "sources" || c.name() == "dataset")
                        && (name != "cartography" || c.name() == "min_zoom"))
                        .then_some(i)
                }),
        );
        for b in reader
            .with_projection(mask)
            .with_batch_size(4096)
            .with_row_groups(groups)
            .build()?
        {
            check(cancel)?;
            let b = b?;
            let bb = array::<StructArray>(&b, "bbox").context("bbox missing")?;
            let get = |k| {
                bb.column_by_name(k)
                    .and_then(|a| a.as_any().downcast_ref::<Float64Array>())
                    .context("missing bbox field")
            };
            let (xmin, xmax, ymin, ymax) = (get("xmin")?, get("xmax")?, get("ymin")?, get("ymax")?);
            for i in 0..b.num_rows() {
                if xmin.value(i) <= e
                    && xmax.value(i) >= w
                    && ymin.value(i) <= north
                    && ymax.value(i) >= south
                {
                    rows += 1;
                    chunk
                        .row(ty, &b, i)
                        .with_context(|| format!("{} row {i}", path.display()))?;
                }
            }
        }
        chunk.stats.read[*ty] = json!({"rows":rows,"row_groups":total,"row_groups_read":scanned,"rows_in_groups_read":seen});
        if *ty == "segment" {
            network::bake(
                std::mem::take(&mut chunk.roads),
                g,
                s,
                chunk.tiles,
                &mut chunk.stats,
            )?;
        }
    }
    chunk.areas.finish(chunk.tiles, g, s, &mut chunk.stats)?;
    Ok(chunk.stats)
}
