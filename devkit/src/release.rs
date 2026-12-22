//! Synthetic Overture releases on disk, in the layout of the real bucket:
//! `<root>/<release>/theme=<t>/type=<n>/part-0.parquet` for each of the ten types, with the
//! column types of the real schema for the columns the baker reads, the geometry as WKB with
//! its GeoParquet description and the `bbox` derived from it. Rows are given in metres from an
//! anchor (`Place`). No real map data is in here.
use anyhow::{Context, Result};
use arrow_array::{
    ArrayRef, BinaryArray, BooleanArray, Float64Array, Int32Array, ListArray, MapArray,
    RecordBatch, StringArray, StructArray,
};
use arrow_buffer::OffsetBuffer;
use arrow_schema::{DataType as D, Field, Fields, Schema};
use citybake_native::dev::Grid;
use parquet::{
    arrow::ArrowWriter,
    basic::Compression,
    file::{metadata::KeyValue, properties::WriterProperties},
};
use serde_json::{Map, Value, json};
use std::{collections::BTreeMap, fs, path::Path, sync::Arc};

pub type P = [f64; 2];

/// The release name of every synthetic release.
pub const RELEASE: &str = "2099-01-01.0";
/// Tokyo's anchor, where most synthetic areas lie.
pub const TOKYO: P = [139.753, 35.685];

/// A feature's geometry in degrees.
#[derive(Clone, Debug, PartialEq)]
pub enum Geom {
    Point(P),
    Line(Vec<P>),
    /// rings, each closed (its first point again at its end)
    Polygon(Vec<Vec<P>>),
    MultiLine(Vec<Vec<P>>),
    MultiPolygon(Vec<Vec<Vec<P>>>),
}

impl Geom {
    fn points(&self) -> Vec<P> {
        match self {
            Geom::Point(p) => vec![*p],
            Geom::Line(l) => l.clone(),
            Geom::Polygon(r) | Geom::MultiLine(r) => r.concat(),
            Geom::MultiPolygon(m) => m.iter().flat_map(|r| r.concat()).collect(),
        }
    }

    /// west, south, east, north
    pub fn bounds(&self) -> [f64; 4] {
        let mut b = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        for [x, y] in self.points() {
            b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)];
        }
        b
    }

    fn type_name(&self) -> &'static str {
        match self {
            Geom::Point(_) => "Point",
            Geom::Line(_) => "LineString",
            Geom::Polygon(_) => "Polygon",
            Geom::MultiLine(_) => "MultiLineString",
            Geom::MultiPolygon(_) => "MultiPolygon",
        }
    }

    /// Little-endian WKB, two dimensions.
    pub fn wkb(&self) -> Vec<u8> {
        fn head(out: &mut Vec<u8>, kind: u32) {
            out.push(1);
            out.extend(kind.to_le_bytes());
        }
        fn coords(out: &mut Vec<u8>, pts: &[P]) {
            out.extend((pts.len() as u32).to_le_bytes());
            for p in pts {
                out.extend(p[0].to_le_bytes());
                out.extend(p[1].to_le_bytes());
            }
        }
        fn polygon(out: &mut Vec<u8>, rings: &[Vec<P>]) {
            head(out, 3);
            out.extend((rings.len() as u32).to_le_bytes());
            for r in rings {
                coords(out, r);
            }
        }
        let mut out = vec![];
        match self {
            Geom::Point(p) => {
                head(&mut out, 1);
                out.extend(p[0].to_le_bytes());
                out.extend(p[1].to_le_bytes());
            }
            Geom::Line(l) => {
                head(&mut out, 2);
                coords(&mut out, l);
            }
            Geom::Polygon(r) => polygon(&mut out, r),
            Geom::MultiLine(lines) => {
                head(&mut out, 5);
                out.extend((lines.len() as u32).to_le_bytes());
                for l in lines {
                    head(&mut out, 2);
                    coords(&mut out, l);
                }
            }
            Geom::MultiPolygon(m) => {
                head(&mut out, 6);
                out.extend((m.len() as u32).to_le_bytes());
                for p in m {
                    polygon(&mut out, p);
                }
            }
        }
        out
    }
}

/// A ring closed by its first point.
pub fn ring(points: &[P]) -> Vec<P> {
    let mut r = points.to_vec();
    if r.first() != r.last() {
        r.push(r[0]);
    }
    r
}

/// The rectangle west, south, east, north as a polygon, counter-clockwise from its south-east
/// corner.
pub fn bbox_polygon(w: f64, s: f64, e: f64, n: f64) -> Geom {
    Geom::Polygon(vec![ring(&[[e, s], [e, n], [w, n], [w, s]])])
}

/// Shapes given in metres from an anchor, in degrees, through the transverse Mercator
/// anchored there.
#[derive(Clone, Debug)]
pub struct Place {
    pub anchor: P,
    grid: Grid,
}

impl Place {
    pub fn new(anchor: P) -> Self {
        let s = json!({"tiles": {"size_m": 1000.0}, "format": {"unit_m": 0.1}});
        Self {
            anchor,
            grid: Grid::new(anchor, None, &s).expect("a valid grid"),
        }
    }
    /// The projection anchored at a box's south-west corner, with the extent [0, width] x
    /// [0, height] reaching to the box's east and north edges.
    pub fn corner(bbox: [f64; 4]) -> (Self, [f64; 4]) {
        let [west, south, east, north] = bbox;
        let p = Self::new([west, south]);
        let x = p.forward([east, south])[0];
        let y = p.forward([west, north])[1];
        (p, [0.0, 0.0, x, y])
    }
    pub fn at(&self, x: f64, y: f64) -> P {
        self.grid.inverse([x, y])
    }
    pub fn forward(&self, p: P) -> P {
        self.grid.forward(p)
    }
    pub fn line(&self, points: &[(f64, f64)]) -> Geom {
        Geom::Line(points.iter().map(|&(x, y)| self.at(x, y)).collect())
    }
    pub fn path(&self, points: &[(f64, f64)]) -> Vec<P> {
        points.iter().map(|&(x, y)| self.at(x, y)).collect()
    }
    pub fn rect(&self, x0: f64, y0: f64, x1: f64, y1: f64) -> Geom {
        Geom::Polygon(vec![self.rect_ring(x0, y0, x1, y1)])
    }
    pub fn rect_ring(&self, x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<P> {
        ring(&[
            self.at(x0, y0),
            self.at(x1, y0),
            self.at(x1, y1),
            self.at(x0, y1),
        ])
    }
    pub fn polygon(&self, points: &[(f64, f64)]) -> Geom {
        Geom::Polygon(vec![ring(&self.path(points))])
    }
    pub fn point(&self, x: f64, y: f64) -> Geom {
        Geom::Point(self.at(x, y))
    }
}

/// One feature of a release: its id, geometry and the values of its other columns.
#[derive(Clone, Debug)]
pub struct Feature {
    pub id: String,
    pub geometry: Geom,
    pub attrs: Map<String, Value>,
}

/// A feature from its id, its geometry and an object of its other columns.
pub fn feature(id: &str, geometry: Geom, attrs: Value) -> Feature {
    Feature {
        id: id.to_owned(),
        geometry,
        attrs: match attrs {
            Value::Object(m) => m,
            _ => Map::new(),
        },
    }
}

impl Feature {
    pub fn with(mut self, key: &str, value: Value) -> Self {
        self.attrs.insert(key.to_owned(), value);
        self
    }
}

/// Rows by Overture type.
pub type Rows = BTreeMap<&'static str, Vec<Feature>>;

/// The ten types with their theme.
pub const TYPES: [(&str, &str); 10] = [
    ("building", "buildings"),
    ("building_part", "buildings"),
    ("segment", "transportation"),
    ("connector", "transportation"),
    ("water", "base"),
    ("place", "places"),
    ("land", "base"),
    ("land_cover", "base"),
    ("land_use", "base"),
    ("infrastructure", "base"),
];

fn f(name: &str, t: D) -> Field {
    Field::new(name, t, true)
}
fn list(t: D) -> D {
    D::List(Arc::new(Field::new("element", t, true)))
}
fn strukt(fields: Vec<Field>) -> D {
    D::Struct(Fields::from(fields))
}
fn between() -> Field {
    f("between", list(D::Float64))
}

fn sources_type() -> D {
    list(strukt(vec![
        f("property", D::Utf8),
        f("dataset", D::Utf8),
        f("license", D::Utf8),
        f("record_id", D::Utf8),
        f("update_time", D::Utf8),
        f("confidence", D::Float64),
        between(),
        f("provider", D::Utf8),
        f("resource", D::Utf8),
        f("version", D::Utf8),
    ]))
}

fn names() -> Field {
    f("names", strukt(vec![f("primary", D::Utf8)]))
}

fn tags() -> D {
    D::Map(
        Arc::new(Field::new(
            "key_value",
            strukt(vec![Field::new("key", D::Utf8, false), f("value", D::Utf8)]),
            false,
        )),
        false,
    )
}

/// The columns of a type the baker reads, in the order of the real schema's columns, before
/// the geometry and the bbox.
pub fn columns(type_name: &str) -> Vec<Field> {
    let mut c = vec![
        Field::new("id", D::Utf8, false),
        f("sources", sources_type()),
        f("version", D::Int32),
    ];
    let text = |n: &str| f(n, D::Utf8);
    let flags = |n: &str| f(n, list(strukt(vec![f("values", list(D::Utf8)), between()])));
    match type_name {
        "building" => c.extend([
            names(),
            text("subtype"),
            text("class"),
            f("height", D::Float64),
            f("min_height", D::Float64),
            f("num_floors", D::Int32),
            f("is_underground", D::Boolean),
            text("roof_shape"),
            f("has_parts", D::Boolean),
        ]),
        "building_part" => c.extend([
            text("building_id"),
            f("height", D::Float64),
            f("num_floors", D::Int32),
        ]),
        "segment" => c.extend([
            names(),
            text("subtype"),
            text("class"),
            text("subclass"),
            f(
                "subclass_rules",
                list(strukt(vec![text("value"), between()])),
            ),
            f(
                "connectors",
                list(strukt(vec![text("connector_id"), f("at", D::Float64)])),
            ),
            flags("road_flags"),
            flags("rail_flags"),
            f(
                "width_rules",
                list(strukt(vec![f("value", D::Float64), between()])),
            ),
            f(
                "level_rules",
                list(strukt(vec![f("value", D::Int32), between()])),
            ),
            f(
                "access_restrictions",
                list(strukt(vec![
                    text("access_type"),
                    f(
                        "when",
                        strukt(vec![
                            text("during"),
                            text("heading"),
                            f("using", list(D::Utf8)),
                            f("recognized", list(D::Utf8)),
                            f("mode", list(D::Utf8)),
                            f(
                                "vehicle",
                                list(strukt(vec![
                                    text("dimension"),
                                    text("comparison"),
                                    f("value", D::Float64),
                                    text("unit"),
                                ])),
                            ),
                        ]),
                    ),
                    between(),
                ])),
            ),
        ]),
        "water" => c.extend([
            names(),
            text("subtype"),
            text("class"),
            f("is_salt", D::Boolean),
        ]),
        "place" => c.extend([
            names(),
            text("basic_category"),
            f(
                "taxonomy",
                strukt(vec![
                    text("primary"),
                    f("hierarchy", list(D::Utf8)),
                    f("alternates", list(D::Utf8)),
                ]),
            ),
        ]),
        "land" => c.extend([
            names(),
            text("subtype"),
            text("class"),
            f("elevation", D::Int32),
        ]),
        "land_cover" => c.extend([
            text("subtype"),
            f(
                "cartography",
                strukt(vec![
                    f("prominence", D::Int32),
                    f("min_zoom", D::Int32),
                    f("max_zoom", D::Int32),
                    f("sort_key", D::Int32),
                ]),
            ),
        ]),
        "land_use" => c.extend([
            names(),
            text("subtype"),
            text("class"),
            f("source_tags", tags()),
        ]),
        "infrastructure" => c.extend([
            names(),
            text("subtype"),
            text("class"),
            f("height", D::Float64),
            f("level", D::Int32),
            f("source_tags", tags()),
        ]),
        _ => {}
    }
    c
}

/// An Arrow array of the type `t` from JSON values (missing values are nulls).
fn array(values: &[&Value], t: &D) -> Result<ArrayRef> {
    let valid = |v: &&Value| !v.is_null();
    Ok(match t {
        D::Utf8 => Arc::new(StringArray::from_iter(values.iter().map(|v| v.as_str()))),
        D::Int32 => Arc::new(Int32Array::from_iter(
            values.iter().map(|v| v.as_i64().map(|i| i as i32)),
        )),
        D::Float64 => Arc::new(Float64Array::from_iter(values.iter().map(|v| v.as_f64()))),
        D::Boolean => Arc::new(BooleanArray::from_iter(values.iter().map(|v| v.as_bool()))),
        D::List(field) => {
            let mut offsets = vec![0i32];
            let mut items: Vec<&Value> = vec![];
            for v in values {
                if let Some(a) = v.as_array() {
                    items.extend(a.iter());
                }
                offsets.push(items.len() as i32);
            }
            let child = array(&items, field.data_type())?;
            let nulls: Vec<bool> = values.iter().map(valid).collect();
            Arc::new(ListArray::try_new(
                field.clone(),
                OffsetBuffer::new(offsets.into()),
                child,
                Some(nulls.into()),
            )?)
        }
        D::Struct(fields) => {
            let mut children = vec![];
            for field in fields {
                let column: Vec<&Value> = values
                    .iter()
                    .map(|v| v.get(field.name()).unwrap_or(&Value::Null))
                    .collect();
                children.push(array(&column, field.data_type())?);
            }
            let nulls: Vec<bool> = values.iter().map(valid).collect();
            Arc::new(StructArray::try_new(
                fields.clone(),
                children,
                Some(nulls.into()),
            )?)
        }
        D::Map(entries, _) => {
            let D::Struct(kv) = entries.data_type() else {
                anyhow::bail!("map entries")
            };
            let mut offsets = vec![0i32];
            let (mut keys, mut vals) = (vec![], vec![]);
            for v in values {
                if let Some(m) = v.as_object() {
                    for (k, x) in m {
                        keys.push(k.clone());
                        vals.push(x.as_str().map(str::to_owned));
                    }
                }
                offsets.push(keys.len() as i32);
            }
            let entries_array = StructArray::try_new(
                kv.clone(),
                vec![
                    Arc::new(StringArray::from(keys)) as ArrayRef,
                    Arc::new(StringArray::from(vals)),
                ],
                None,
            )?;
            let nulls: Vec<bool> = values.iter().map(valid).collect();
            Arc::new(MapArray::try_new(
                entries.clone(),
                OffsetBuffer::new(offsets.into()),
                entries_array,
                Some(nulls.into()),
                false,
            )?)
        }
        other => anyhow::bail!("no column of type {other}"),
    })
}

/// Write one type's file ordered by id, in row groups of `group_rows` rows (one group when
/// None).
pub fn write_type(
    path: &Path,
    type_name: &str,
    rows: &[Feature],
    group_rows: Option<usize>,
) -> Result<()> {
    let mut rows: Vec<&Feature> = rows.iter().collect();
    rows.sort_by(|a, b| a.id.cmp(&b.id));
    let mut fields = columns(type_name);
    let mut arrays: Vec<ArrayRef> = vec![];
    for field in &fields {
        let values: Vec<Value> = rows
            .iter()
            .map(|r| {
                if field.name() == "id" {
                    json!(r.id)
                } else {
                    r.attrs.get(field.name()).cloned().unwrap_or(Value::Null)
                }
            })
            .collect();
        let refs: Vec<&Value> = values.iter().collect();
        arrays.push(array(&refs, field.data_type())?);
    }
    fields.push(Field::new("geometry", D::Binary, false));
    arrays.push(Arc::new(BinaryArray::from_iter_values(
        rows.iter().map(|r| r.geometry.wkb()),
    )));
    let bbox_fields = Fields::from(
        ["xmin", "xmax", "ymin", "ymax"]
            .map(|n| Field::new(n, D::Float64, true))
            .to_vec(),
    );
    let bounds: Vec<[f64; 4]> = rows.iter().map(|r| r.geometry.bounds()).collect();
    let bbox = StructArray::try_new(
        bbox_fields.clone(),
        [0, 2, 1, 3]
            .iter()
            .map(|&i| {
                Arc::new(Float64Array::from_iter_values(bounds.iter().map(|b| b[i]))) as ArrayRef
            })
            .collect(),
        None,
    )?;
    fields.push(Field::new("bbox", D::Struct(bbox_fields), false));
    arrays.push(Arc::new(bbox));
    let schema = Arc::new(Schema::new(fields));
    let batch = RecordBatch::try_new(schema.clone(), arrays)?;
    let mut kinds: Vec<&str> = rows.iter().map(|r| r.geometry.type_name()).collect();
    kinds.sort_unstable();
    kinds.dedup();
    let all = bounds.iter().fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |a, b| {
            [
                a[0].min(b[0]),
                a[1].min(b[1]),
                a[2].max(b[2]),
                a[3].max(b[3]),
            ]
        },
    );
    let geo = json!({
        "version": "1.0.0",
        "primary_column": "geometry",
        "columns": {"geometry": {"encoding": "WKB", "geometry_types": kinds, "bbox": all}},
    });
    let props = WriterProperties::builder()
        .set_compression(Compression::SNAPPY)
        .set_dictionary_enabled(false)
        .set_max_row_group_row_count(Some(group_rows.unwrap_or(122_880).max(1)))
        .set_key_value_metadata(Some(vec![KeyValue::new("geo".into(), geo.to_string())]))
        .build();
    fs::create_dir_all(path.parent().context("no parent")?)?;
    let file = fs::File::create(path)?;
    let mut w = ArrowWriter::try_new(file, schema, Some(props))?;
    w.write(&batch)?;
    w.close()?;
    Ok(())
}

/// Write all ten types of `rows` as `<root>/<release>/...`. Every file also gets one feature
/// far from any test box, at 0° 0°, so that no file is empty; it tests the fetch's filter.
pub fn write_release(
    root: &Path,
    release: &str,
    rows: &Rows,
    group_rows: Option<usize>,
) -> Result<()> {
    let far = [0.0, 0.0, 0.001, 0.001];
    write_part(root, release, "part-0.parquet", rows, far, group_rows)
}

/// Write one file `name` of each of the ten types, with the type's rows and one feature
/// `<type>-far` whose box is `far`.
pub fn write_part(
    root: &Path,
    release: &str,
    name: &str,
    rows: &Rows,
    [w, s, e, n]: [f64; 4],
    group_rows: Option<usize>,
) -> Result<()> {
    for (type_name, theme) in TYPES {
        let path = root
            .join(release)
            .join(format!("theme={theme}"))
            .join(format!("type={type_name}"))
            .join(name);
        let mut all = rows.get(type_name).cloned().unwrap_or_default();
        all.push(feature(
            &format!("{type_name}-far"),
            bbox_polygon(w, s, e, n),
            json!({}),
        ));
        write_type(&path, type_name, &all, group_rows)?;
    }
    Ok(())
}

/// The box of the features `write_part` writes for a type: its rows and the box `far`.
pub fn part_box(rows: &Rows, type_name: &str, far: [f64; 4]) -> [f64; 4] {
    let rows = rows.get(type_name).into_iter().flatten();
    rows.map(|r| r.geometry.bounds()).fold(far, |a, b| {
        [
            a[0].min(b[0]),
            a[1].min(b[1]),
            a[2].max(b[2]),
            a[3].max(b[3]),
        ]
    })
}

/// A type's `collection.json` of the release catalogue: the box of the whole type and then
/// `boxes`, one per file, with an item link per file, named by its number from 0.
pub fn collection(release: &str, type_name: &str, boxes: &[[f64; 4]]) -> Value {
    let whole = boxes.iter().fold(boxes[0], |a, b| {
        [
            a[0].min(b[0]),
            a[1].min(b[1]),
            a[2].max(b[2]),
            a[3].max(b[3]),
        ]
    });
    let mut bbox = vec![whole];
    // a type of one file has the box of the whole type alone
    if boxes.len() > 1 {
        bbox.extend(boxes);
    }
    let theme = TYPES.iter().find(|t| t.0 == type_name).map_or("", |t| t.1);
    let at = format!("https://catalogue.example/{release}/{theme}/{type_name}");
    let mut links = vec![json!({"rel": "root", "href": "https://catalogue.example/catalog.json"})];
    links.extend(
        (0..boxes.len())
            .map(|i| json!({"rel": "item", "href": format!("{at}/{i:05}/{i:05}.json")})),
    );
    links.push(json!({"rel": "self", "href": format!("{at}/collection.json")}));
    json!({
        "type": "Collection",
        "id": type_name,
        "extent": {"spatial": {"bbox": bbox}},
        "links": links,
    })
}

// ------------------------------------------------------------------------- rows

/// The sources of a feature: one entry of `dataset` with the record `record`.
pub fn source_of(dataset: &str, record: &str) -> Value {
    json!([{
        "property": "",
        "dataset": dataset,
        "license": "ODbL-1.0",
        "record_id": record,
        "update_time": null,
        "confidence": null,
        "between": null,
        "provider": null,
        "resource": null,
        "version": null,
    }])
}

/// An OpenStreetMap source.
pub fn osm(record: &str) -> Value {
    source_of("OpenStreetMap", record)
}

/// A road segment: subtype road, its class, its connectors (id, at) and its record as its id.
pub fn road(id: &str, geometry: Geom, class: &str, links: &[(&str, f64)]) -> Feature {
    let connectors = if links.is_empty() {
        Value::Null
    } else {
        Value::Array(
            links
                .iter()
                .map(|(c, a)| json!({"connector_id": c, "at": a}))
                .collect(),
        )
    };
    feature(
        id,
        geometry,
        json!({"subtype": "road", "class": class, "connectors": connectors, "sources": osm(id)}),
    )
}

/// Flags of the whole segment, or of a stretch.
pub fn flags(values: &[&str], between: Option<[f64; 2]>) -> Value {
    json!([{"values": values, "between": between}])
}

/// Roads, a viaduct, a steep ramp, a lake, a river, a park, land use, a wall, a crossing, a
/// tree and buildings around the anchor, across tile and chunk borders of 1 km tiles.
pub fn rich_rows(p: &Place) -> Rows {
    let src = || osm("w1@1");
    let building = |id: &str, g: Geom| feature(id, g, json!({"sources": src()}));
    let mut rows = Rows::new();
    rows.insert(
        "building",
        vec![
            building("b-osm-1", p.rect(100.0, 100.0, 120.0, 120.0)),
            feature(
                "b-ms-1",
                p.rect(300.0, 100.0, 320.0, 120.0),
                json!({"sources": source_of("Microsoft ML Buildings", "w1@1")}),
            ),
            building("b-osm-2", p.rect(-900.0, 100.0, -880.0, 120.0)),
            // 1 277 m long, its box centre in tile (1, 2), reaching 377 m past its east border
            building("b-long", p.rect(1100.0, 2100.0, 2377.0, 2110.0)),
            // 12 m² across the border x = -2000: kept whole, in the tile of its box centre
            building("b-split", p.rect(-2002.0, 3000.0, -1998.0, 3003.0)),
            // 6 m²: below the minimum area
            building("b-tiny", p.rect(-1500.0, 3000.0, -1497.0, 3002.0)),
            // across the chunk border x = 0
            building("b-chunk", p.rect(-15.0, 2500.0, 25.0, 2540.0)),
        ],
    );
    let bridge = flags(&["is_bridge"], None);
    let tunnel = flags(&["is_tunnel"], None);
    rows.insert(
        "segment",
        vec![
            road(
                "s-road",
                p.line(&[(-2500.0, 500.0), (2500.0, 500.0)]),
                "primary",
                &[],
            ),
            road(
                "s-app-w",
                p.line(&[(-1500.0, 1500.0), (-300.0, 1500.0)]),
                "primary",
                &[("v1", 1.0)],
            ),
            road(
                "s-viaduct",
                p.line(&[(-300.0, 1500.0), (300.0, 1500.0)]),
                "primary",
                &[("v1", 0.0), ("v2", 1.0)],
            )
            .with("road_flags", bridge)
            .with("level_rules", json!([{"value": 1, "between": null}])),
            road(
                "s-app-e",
                p.line(&[(300.0, 1500.0), (1500.0, 1500.0)]),
                "primary",
                &[("v2", 0.0)],
            ),
            // a junction 20 m before a tunnel portal: a ramp steeper than allowed, across x = 0
            road(
                "s-r1",
                p.line(&[(-390.0, -1500.0), (-10.0, -1500.0)]),
                "primary",
                &[("j", 1.0)],
            ),
            road(
                "s-r2",
                p.line(&[(-10.0, -1500.0), (10.0, -1500.0)]),
                "primary",
                &[("j", 0.0), ("t", 1.0)],
            ),
            road(
                "s-r3",
                p.line(&[(-10.0, -1600.0), (-9.5, -1600.0)]),
                "primary",
                &[("j", 1.0)],
            ),
            road(
                "s-r4",
                p.line(&[(10.0, -1500.0), (410.0, -1500.0)]),
                "primary",
                &[("t", 0.0)],
            )
            .with("road_flags", tunnel)
            .with("level_rules", json!([{"value": -1, "between": null}])),
            feature(
                "s-ferry",
                p.line(&[(-3000.0, -3000.0), (-2000.0, -3000.0)]),
                json!({"subtype": "water", "sources": src()}),
            ),
        ],
    );
    rows.insert(
        "water",
        vec![
            // a lake on the corner of four tiles and of four chunks
            feature(
                "w-lake",
                p.rect(-300.0, -300.0, 300.0, 300.0),
                json!({"subtype": "lake", "class": "lake", "sources": src()}),
            ),
            feature(
                "w-river",
                p.line(&[
                    (-2500.0, -2500.0),
                    (-2000.0, -2450.0),
                    (-1500.0, -2520.0),
                    (-500.0, -2430.0),
                    (500.0, -2400.0),
                ]),
                json!({"subtype": "river", "class": "river", "sources": src()}),
            ),
            feature(
                "w-label",
                p.point(0.0, -2000.0),
                json!({"subtype": "physical", "sources": src()}),
            ),
        ],
    );
    rows.insert(
        "land_use",
        vec![
            feature(
                "lu-park",
                p.rect(1800.0, -800.0, 2600.0, -200.0),
                json!({"subtype": "park", "class": "park", "sources": src()}),
            ),
            feature(
                "lu-homes",
                p.rect(-2600.0, 1800.0, -1800.0, 2600.0),
                json!({"subtype": "residential", "class": "residential", "sources": src()}),
            ),
        ],
    );
    rows.insert(
        "land",
        vec![feature(
            "t-1",
            p.point(-1200.0, -700.0),
            json!({"subtype": "tree", "sources": src()}),
        )],
    );
    rows.insert(
        "infrastructure",
        vec![
            feature(
                "i-wall",
                p.line(&[(-100.0, -3500.0), (100.0, -3500.0)]),
                json!({"subtype": "barrier", "class": "wall", "sources": src()}),
            ),
            feature(
                "i-crossing",
                p.point(700.0, 500.0),
                json!({
                    "subtype": "transportation",
                    "class": "crossing",
                    "source_tags": {"crossing:markings": "zebra"},
                    "sources": src(),
                }),
            ),
        ],
    );
    rows
}

/// The rich rows with the named roads, building fields and two places that give every
/// optional field of a bake values: the release of the Node tests of the native program.
pub fn demo_rows(p: &Place) -> Rows {
    let mut rows = rich_rows(p);
    let road_name = "\u{6674}\u{6d77}\u{901a}\u{308a} / Harumi-d\u{14d}ri";
    for r in rows.get_mut("segment").unwrap().iter_mut().take(2) {
        r.attrs
            .insert("names".into(), json!({"primary": road_name}));
    }
    let b = &mut rows.get_mut("building").unwrap()[0];
    b.attrs.insert("roof_shape".into(), json!("gable"));
    b.attrs.insert("num_floors".into(), json!(3));
    rows.insert(
        "place",
        vec![
            feature(
                "edge",
                p.point(0.0, 110.0),
                json!({
                    "names": {"primary": "Kamik\u{14d}chi"},
                    "taxonomy": {"primary": "cafe"},
                    "sources": source_of("meta", "p1"),
                }),
            ),
            feature(
                "inside",
                p.point(110.0, 110.0),
                json!({"sources": source_of("meta", "p2")}),
            ),
        ],
    );
    rows
}
