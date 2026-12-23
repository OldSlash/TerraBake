//! City and terrain files written from their parts, for fixtures: the layers as columns, the
//! header as given. The writer settings are the baker's (`terrabake_native::dev::Encoder`); no
//! value is checked, so that damaged fixtures can be written too.
use anyhow::{Context, Result, bail};
use arrow_array::{
    ArrayRef, BooleanArray, Int8Array, Int16Array, Int32Array, Int64Array, RecordBatch, UInt8Array,
    UInt16Array, UInt32Array, UInt64Array,
    builder::{Int8Builder, Int32Builder, ListBuilder},
    new_null_array,
};
use arrow_schema::{DataType as D, Field, Schema};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc};
use terrabake_native::dev::{Encoder, terrain_schema};

pub type Pt = (i64, i64);

/// One feature: its block, its kind and its parts, each a role and its vertices.
#[derive(Clone, Debug)]
pub struct Feature {
    pub block: i64,
    pub kind: i64,
    pub parts: Vec<(i64, Vec<Pt>)>,
}

/// One layer of a city file, its extra columns by name: values (booleans as 0 and 1, a
/// signed value as its bits), the rows of a column that are null, and list columns.
#[derive(Clone, Debug, Default)]
pub struct Layer {
    pub code: i64,
    pub features: Vec<Feature>,
    pub columns: BTreeMap<&'static str, Vec<u64>>,
    pub nulls: BTreeMap<&'static str, Vec<bool>>,
    pub lists: BTreeMap<&'static str, Vec<Vec<i64>>>,
}

/// A feature's parts: each a role and its vertices.
pub type Parts = Vec<(i64, Vec<Pt>)>;

/// A layer from (block, kind, [(role, [(x, y), ...]), ...]) per feature.
pub fn layer(code: i64, features: Vec<(i64, i64, Parts)>) -> Layer {
    Layer {
        code,
        features: features
            .into_iter()
            .map(|(block, kind, parts)| Feature { block, kind, parts })
            .collect(),
        ..Layer::default()
    }
}

impl Layer {
    pub fn column(&mut self, name: &'static str, values: &[i64]) -> &mut Self {
        self.columns
            .insert(name, values.iter().map(|&v| v as u64).collect());
        self
    }

    pub fn flags(&mut self, name: &'static str, values: &[bool]) -> &mut Self {
        self.columns
            .insert(name, values.iter().map(|&v| u64::from(v)).collect());
        self
    }

    pub fn list(&mut self, name: &'static str, rows: Vec<Vec<i64>>) -> &mut Self {
        self.lists.insert(name, rows);
        self
    }

    /// The line piece columns, one piece per feature: (key, distance in decimetres, cut code
    /// at the start, at the end); a missing key and distance (an uncut line) stored as 0
    /// under the null mask.
    pub fn pieces(&mut self, pieces: &[(Option<u64>, Option<u64>, i64, i64)]) -> &mut Self {
        let keys: Vec<u64> = pieces.iter().map(|p| p.0.unwrap_or(0)).collect();
        self.columns.insert("line_key", keys);
        self.columns.insert(
            "piece_start_dm",
            pieces.iter().map(|p| p.1.unwrap_or(0)).collect(),
        );
        self.columns
            .insert("cut_start", pieces.iter().map(|p| p.2 as u64).collect());
        self.columns
            .insert("cut_end", pieces.iter().map(|p| p.3 as u64).collect());
        self.nulls
            .insert("line_key", pieces.iter().map(|p| p.0.is_none()).collect());
        self.nulls.insert(
            "piece_start_dm",
            pieces.iter().map(|p| p.1.is_none()).collect(),
        );
        self
    }
}

/// The type of each extra column of a city file.
fn extra_type(name: &str) -> Result<D> {
    Ok(match name {
        "height_dm" | "min_height_dm" => D::UInt16,
        "height_source" | "class" | "subclass" | "cut_start" | "cut_end" | "marking" => D::UInt8,
        "has_parts" | "oneway" => D::Boolean,
        "line_key" => D::UInt64,
        "piece_start_dm" => D::UInt32,
        "spans" | "zs" | "node_vertex" | "node" => list(D::Int32),
        _ => bail!("no column {name}"),
    })
}

fn element(d: D) -> Arc<Field> {
    Arc::new(Field::new("element", d, false))
}

fn list(d: D) -> D {
    D::List(element(d))
}

/// The layer names of the format, `layer<code>` for another code.
pub fn layer_name(code: i64) -> String {
    const NAMES: [&str; 11] = [
        "buildings",
        "segments",
        "water_areas",
        "water_lines",
        "green_areas",
        "trees",
        "walls",
        "land_use",
        "road_points",
        "terrain_points",
        "infrastructure",
    ];
    usize::try_from(code - 1)
        .ok()
        .and_then(|i| NAMES.get(i))
        .map_or_else(|| format!("layer{code}"), |n| (*n).to_owned())
}

/// The schema of a file of these layers: the common columns, then every extra column a layer
/// gives in name order; `types` overrides the type of an extra column.
fn schema(layers: &[Layer], types: &BTreeMap<&str, D>) -> Result<Arc<Schema>> {
    let mut fields = vec![
        Field::new("layer", D::Int8, false),
        Field::new("block", D::Int32, false),
        Field::new("kind", D::Int16, false),
        Field::new("x0", D::Int32, false),
        Field::new("y0", D::Int32, false),
        Field::new("part_sizes", list(D::Int32), false),
        Field::new("part_roles", list(D::Int8), false),
        Field::new("xs", list(D::Int32), false),
        Field::new("ys", list(D::Int32), false),
    ];
    let mut names = std::collections::BTreeSet::new();
    for l in layers {
        names.extend(l.columns.keys().copied());
        names.extend(l.lists.keys().copied());
    }
    for name in names {
        let t = match types.get(name) {
            Some(t) => t.clone(),
            None => extra_type(name)?,
        };
        fields.push(Field::new(name, t, true));
    }
    Ok(Arc::new(Schema::new(fields)))
}

fn int_list(rows: impl Iterator<Item = Vec<i64>>) -> ArrayRef {
    let mut b = ListBuilder::new(Int32Builder::new()).with_field(element(D::Int32));
    for r in rows {
        for v in r {
            b.values().append_value(v as i32);
        }
        b.append(true);
    }
    Arc::new(b.finish())
}

/// The rows of features `start..end` of a layer as one batch of the file's schema.
fn batch(l: &Layer, start: usize, end: usize, s: &Arc<Schema>) -> Result<RecordBatch> {
    let features = &l.features[start..end];
    let n = end - start;
    let mut cols: Vec<ArrayRef> = vec![];
    for f in s.fields() {
        let name = f.name().as_str();
        let mask = l.nulls.get(name).map(|m| &m[start..end]);
        let col: ArrayRef = match name {
            "layer" => Arc::new(Int8Array::from(vec![l.code as i8; n])),
            "block" => Arc::new(Int32Array::from_iter_values(
                features.iter().map(|f| f.block as i32),
            )),
            "kind" => Arc::new(Int16Array::from_iter_values(
                features.iter().map(|f| f.kind as i16),
            )),
            "x0" | "y0" => {
                let i = usize::from(name == "y0");
                Arc::new(Int32Array::from_iter_values(features.iter().map(|f| {
                    let p = f.parts[0].1[0];
                    (if i == 0 { p.0 } else { p.1 }) as i32
                })))
            }
            "part_sizes" => int_list(
                features
                    .iter()
                    .map(|f| f.parts.iter().map(|p| p.1.len() as i64).collect()),
            ),
            "part_roles" => {
                let mut b = ListBuilder::new(Int8Builder::new()).with_field(element(D::Int8));
                for f in features {
                    for p in &f.parts {
                        b.values().append_value(p.0 as i8);
                    }
                    b.append(true);
                }
                Arc::new(b.finish())
            }
            "xs" | "ys" => {
                let y = name == "ys";
                int_list(features.iter().map(|f| {
                    let first = f.parts[0].1[0];
                    let base = if y { first.1 } else { first.0 };
                    f.parts
                        .iter()
                        .flat_map(|p| p.1.iter())
                        .map(|v| (if y { v.1 } else { v.0 }) - base)
                        .collect()
                }))
            }
            _ if l.columns.contains_key(name) => {
                let values = &l.columns[name][start..end];
                let valid = |i: usize| mask.is_none_or(|m| !m[i]);
                macro_rules! values {
                    ($t:ty, $c:ty) => {
                        Arc::new(<$t>::from_iter(
                            (0..n).map(|i| valid(i).then(|| values[i] as $c)),
                        ))
                    };
                }
                match f.data_type() {
                    D::UInt8 => values!(UInt8Array, u8),
                    D::UInt16 => values!(UInt16Array, u16),
                    D::UInt32 => values!(UInt32Array, u32),
                    D::UInt64 => values!(UInt64Array, u64),
                    D::Int32 => values!(Int32Array, i32),
                    D::Int64 => values!(Int64Array, i64),
                    D::Boolean => Arc::new(BooleanArray::from_iter(
                        (0..n).map(|i| valid(i).then(|| values[i] != 0)),
                    )),
                    t => bail!("column {name} of type {t}"),
                }
            }
            _ if l.lists.contains_key(name) => int_list(l.lists[name][start..end].iter().cloned()),
            _ => new_null_array(f.data_type(), n),
        };
        cols.push(col);
    }
    Ok(RecordBatch::try_new(s.clone(), cols)?)
}

/// The bytes of a city file of these layers and this header, as the format's writer writes
/// them: layers in code order, one row group per run of features of one block; the header
/// gets `layers`, `row_groups`, `format`, `format_version` and `settings.zstd_level`.
pub fn city_bytes(header: &Value, layers: &[Layer], level: i32) -> Result<Vec<u8>> {
    city_bytes_typed(header, layers, level, &BTreeMap::new())
}

/// `city_bytes` with the types of some extra columns given.
pub fn city_bytes_typed(
    header: &Value,
    layers: &[Layer],
    level: i32,
    types: &BTreeMap<&str, D>,
) -> Result<Vec<u8>> {
    let mut ordered: Vec<&Layer> = layers.iter().collect();
    ordered.sort_by_key(|l| l.code);
    let owned: Vec<Layer> = ordered.iter().map(|l| (*l).clone()).collect();
    let s = schema(&owned, types)?;
    let mut enc = Encoder::new(s.clone(), level)?;
    let mut h = header.clone();
    let mut names = serde_json::Map::new();
    for l in &owned {
        names.insert(layer_name(l.code), json!(l.code));
        let mut start = 0;
        while start < l.features.len() {
            let block = l.features[start].block;
            let mut end = start + 1;
            while end < l.features.len() && l.features[end].block == block {
                end += 1;
            }
            enc.push(batch(l, start, end, &s)?, block as i32, Some(l.code as i8))?;
            start = end;
        }
    }
    h["layers"] = Value::Object(names);
    if h.get("settings").is_none() {
        h["settings"] = json!({});
    }
    h["settings"]["zstd_level"] = json!(level);
    enc.finish(h, "citymap")
}

/// The source fields a terrain file's header keeps, `points` counted.
const SOURCE_FIELDS: [&str; 8] = [
    "key",
    "name",
    "producer",
    "kind",
    "resolution_m",
    "datum",
    "licence",
    "credit",
];

fn number(v: &Value, what: &str) -> Result<f64> {
    v.as_f64()
        .with_context(|| format!("expected a number for {what}"))
}

/// The bytes of a terrain file of a whole grid (row 0 the south row) and this header, as the
/// format's writer writes them: the grid fields and the sources' `points` counted, one row
/// group per block.
pub fn terrain_bytes(
    header: &Value,
    heights: &[Vec<i64>],
    sources: &[Vec<i64>],
    level: i32,
) -> Result<Vec<u8>> {
    let cell = number(&header["cell_m"], "cell_m")?;
    let k = (number(&header["block_m"], "block_m")? / cell).round() as i64;
    let e: Vec<f64> = header["extent_m"]
        .as_array()
        .context("extent_m")?
        .iter()
        .map(|v| number(v, "extent_m"))
        .collect::<Result<_>>()?;
    let i0 = (e[0] / cell + 1e-9).floor() as i64;
    let j0 = (e[1] / cell + 1e-9).floor() as i64;
    let i1 = (e[2] / cell - 1e-9).ceil() as i64;
    let j1 = (e[3] / cell - 1e-9).ceil() as i64;
    let (px, py) = (i1 - i0 + 1, j1 - j0 + 1);
    anyhow::ensure!(
        heights.len() as i64 == py && heights[0].len() as i64 == px,
        "the grid does not cover the extent"
    );
    let mut full = header.clone();
    full["first_point"] = json!([i0, j0]);
    full["points_x"] = json!(px);
    full["points_y"] = json!(py);
    // per block: its number, its rows and its columns of the grid
    let mut blocks: Vec<(i64, std::ops::Range<i64>, std::ops::Range<i64>)> = vec![];
    if let Some(tile) = header.get("tile") {
        full["block_min"] = json!([tile["i"], tile["j"]]);
        full["blocks_x"] = json!(1);
        blocks.push((0, 0..py, 0..px));
    } else {
        let (b0, c0) = (i0.div_euclid(k), j0.div_euclid(k));
        let bx = (i0 + px - 1).div_euclid(k) - b0 + 1;
        let by = (j0 + py - 1).div_euclid(k) - c0 + 1;
        full["block_min"] = json!([b0, c0]);
        full["blocks_x"] = json!(bx);
        for row in 0..by {
            for column in 0..bx {
                let (c, b) = (c0 + row, b0 + column);
                blocks.push((
                    row * bx + column,
                    (c * k).max(j0) - j0..((c + 1) * k).min(j0 + py) - j0,
                    (b * k).max(i0) - i0..((b + 1) * k).min(i0 + px) - i0,
                ));
            }
        }
    }
    let listed = header["sources"].as_array().context("sources")?;
    let mut counts = vec![0i64; listed.len() + 1];
    let s = terrain_schema();
    let mut enc = Encoder::new(s.clone(), level)?;
    for (number, rows, cols) in blocks {
        let mut stored = ListBuilder::new(Int32Builder::new()).with_field(element(D::Int32));
        let mut names = ListBuilder::new(Int8Builder::new()).with_field(element(D::Int8));
        let mut row_first = 0;
        for (n, y) in rows.clone().enumerate() {
            let line = &heights[y as usize][cols.start as usize..cols.end as usize];
            for (m, &v) in line.iter().enumerate() {
                let d = match (n, m) {
                    (0, 0) => v,
                    (_, 0) => v - row_first,
                    _ => v - line[m - 1],
                };
                stored.values().append_value(d as i32);
            }
            row_first = line[0];
            for x in cols.clone() {
                let src = sources[y as usize][x as usize];
                counts[src as usize] += 1;
                names.values().append_value(src as i8);
            }
        }
        stored.append(true);
        names.append(true);
        let batch = RecordBatch::try_new(
            s.clone(),
            vec![
                Arc::new(Int32Array::from(vec![number as i32])),
                Arc::new(stored.finish()),
                Arc::new(names.finish()),
            ],
        )?;
        enc.push(batch, number as i32, None)?;
    }
    let entries: Vec<Value> = listed
        .iter()
        .enumerate()
        .map(|(i, source)| {
            let mut entry = serde_json::Map::new();
            for f in SOURCE_FIELDS {
                entry.insert(f.to_owned(), source[f].clone());
            }
            entry.insert("points".into(), json!(counts[i + 1]));
            Value::Object(entry)
        })
        .collect();
    full["sources"] = Value::Array(entries);
    full["settings"]["zstd_level"] = json!(level);
    enc.finish(full, "cityterrain")
}
