//! City/terrain Parquet envelope shared by the native writer and reader.
use super::*;
use arrow_array::{builder::*, *};
use arrow_schema::{DataType as D, Field, Schema};
use arrow_writer::Writer;
use bytes::Bytes;
use parquet::arrow::arrow_reader::ParquetRecordBatchReaderBuilder as Reader;
use std::sync::Arc;

fn element(d: D) -> Arc<Field> {
    Arc::new(Field::new("element", d, false))
}
pub fn list(d: D) -> D {
    D::List(element(d))
}
fn schema(rows: &[Row], graph: bool) -> Arc<Schema> {
    let mut fields = vec![];
    for (k, t) in [
        ("layer", D::Int8),
        ("block", D::Int32),
        ("kind", D::Int16),
        ("x0", D::Int32),
        ("y0", D::Int32),
        ("part_sizes", list(D::Int32)),
        ("part_roles", list(D::Int8)),
        ("xs", list(D::Int32)),
        ("ys", list(D::Int32)),
    ] {
        fields.push(Field::new(k, t, false));
    }
    let mut has = [false; 12];
    for r in rows {
        has[r.layer as usize] = true;
    }
    let lines = has[2] || has[4] || has[7];
    for (k, t, include) in [
        ("class", D::UInt8, has[2]),
        ("cut_end", D::UInt8, lines),
        ("cut_start", D::UInt8, lines),
        ("has_parts", D::Boolean, has[1]),
        ("height_dm", D::UInt16, has[1] || has[7] || has[11]),
        ("height_source", D::UInt8, has[1] || has[7]),
        ("line_key", D::UInt64, lines),
        ("marking", D::UInt8, has[9]),
        ("min_height_dm", D::UInt16, has[1]),
        ("node", list(D::Int32), graph && has[2]),
        ("node_vertex", list(D::Int32), graph && has[2]),
        ("oneway", D::Boolean, has[2]),
        ("piece_start_dm", D::UInt32, lines),
        ("spans", list(D::Int32), has[2]),
        ("subclass", D::UInt8, has[2]),
        ("zs", list(D::Int32), has[2] || has[10]),
    ] {
        if include {
            fields.push(Field::new(k, t, true));
        }
    }
    Arc::new(Schema::new(fields))
}
fn batch(s: Arc<Schema>, rows: &[Row]) -> Result<RecordBatch> {
    let mut cols: Vec<ArrayRef> = vec![];
    macro_rules! scalar {
        ($t:ty,$e:expr) => {
            Arc::new(<$t>::from_iter_values(rows.iter().map($e)))
        };
    }
    let l = rows[0].layer;
    for f in s.fields() {
        let k = f.name().as_str();
        let col: ArrayRef = match k {
            "layer" => scalar!(Int8Array, |r| r.layer),
            "block" => scalar!(Int32Array, |r| r.block),
            "kind" => scalar!(Int16Array, |r| r.kind),
            "x0" | "y0" => scalar!(Int32Array, |r| r.parts[0].pts[0][usize::from(k == "y0")]),
            "part_roles" => {
                let mut b = ListBuilder::new(Int8Builder::new()).with_field(element(D::Int8));
                for r in rows {
                    for p in &r.parts {
                        b.values().append_value(p.role);
                    }
                    b.append(true);
                }
                Arc::new(b.finish())
            }
            "xs" | "ys" | "part_sizes" | "zs" | "node" | "node_vertex" | "spans"
                if !f.is_nullable() || l == 2 || (k == "zs" && l == 10) =>
            {
                let mut b = ListBuilder::new(Int32Builder::new()).with_field(element(D::Int32));
                for r in rows {
                    let v = b.values();
                    match k {
                        "xs" | "ys" => {
                            let i = usize::from(k == "ys");
                            let base = r.parts[0].pts[0][i];
                            for p in r.points() {
                                v.append_value(p[i] - base);
                            }
                        }
                        "part_sizes" => {
                            for p in &r.parts {
                                v.append_value(p.pts.len() as i32);
                            }
                        }
                        "zs" => v.append_slice(&r.zs),
                        "spans" => v.append_slice(&r.road.as_ref().unwrap().spans),
                        _ => {
                            for &(i, n) in &r.road.as_ref().unwrap().nodes {
                                v.append_value(if k == "node" { n as i32 } else { i as i32 });
                            }
                        }
                    }
                    b.append(true);
                }
                Arc::new(b.finish())
            }
            "class" if l == 2 => scalar!(UInt8Array, |r| r.road.as_ref().unwrap().class),
            "subclass" if l == 2 => scalar!(UInt8Array, |r| r.road.as_ref().unwrap().subclass),
            "oneway" if l == 2 => Arc::new(BooleanArray::from_iter(
                rows.iter().map(|r| Some(r.road.as_ref().unwrap().oneway)),
            )),
            "height_dm" if matches!(l, 1 | 7 | 11) => scalar!(UInt16Array, |r| r.height),
            "min_height_dm" if l == 1 => scalar!(UInt16Array, |r| r.min),
            "height_source" if matches!(l, 1 | 7) => scalar!(UInt8Array, |r| r.source),
            "has_parts" if l == 1 => Arc::new(BooleanArray::from_iter(
                rows.iter().map(|r| Some(r.has_parts)),
            )),
            "marking" if l == 9 => scalar!(UInt8Array, |r| r.marking),
            "cut_start" | "cut_end" if matches!(l, 2 | 4 | 7) => {
                scalar!(UInt8Array, |r| r.cuts[usize::from(k == "cut_end")])
            }
            "line_key" => Arc::new(UInt64Array::from_iter(
                rows.iter().map(|r| r.line.map(|x| x.0)),
            )),
            "piece_start_dm" => Arc::new(UInt32Array::from_iter(
                rows.iter().map(|r| r.line.map(|x| x.1)),
            )),
            _ => new_null_array(f.data_type(), rows.len()),
        };
        cols.push(col);
    }
    Ok(RecordBatch::try_new(s, cols)?)
}
pub struct Encoder {
    writer: Writer,
    groups: Vec<Value>,
    offset: usize,
}
impl Encoder {
    pub fn new(s: Arc<Schema>, level: i32) -> Result<Self> {
        ensure!((1..=19).contains(&level), "invalid compression level");
        Ok(Self {
            writer: Writer::new(s, Some(level))?,
            groups: vec![],
            offset: 4, // PAR1
        })
    }
    pub fn push(&mut self, b: RecordBatch, block: i32, layer: Option<i8>) -> Result<()> {
        let rows = b.num_rows();
        let data = self.writer.push(b)?;
        let start = self.offset;
        let stored = data.get(start..).context("missing group bytes")?;
        let mut g = json!({"block":block,"rows":rows,"start":start,"length":stored.len(),
            "crc32":crc32fast::hash(stored)});
        self.offset = data.len();
        if let Some(l) = layer {
            g["layer"] = json!(l);
        }
        self.groups.push(g);
        Ok(())
    }
    pub fn finish(self, mut h: Value, kind: &str) -> Result<Vec<u8>> {
        h["row_groups"] = Value::Array(self.groups);
        h["format"] = json!(kind);
        h["format_version"] = json!(0);
        self.writer
            .finish(Some((kind, &canonical::header(&h)?)), |data| {
                Ok(data.to_vec())
            })
    }
}
pub fn city(rows: &[Row], mut h: Value, graph: bool, level: i32) -> Result<Vec<u8>> {
    let s = schema(rows, graph);
    let mut enc = Encoder::new(s.clone(), level)?;
    h["layers"] = json!({});
    h["settings"]["zstd_level"] = json!(level);
    for group in rows.chunk_by(|a, b| a.layer == b.layer && a.block == b.block) {
        let r = &group[0];
        h["layers"][r.name()] = json!(r.layer);
        enc.push(batch(s.clone(), group)?, r.block, Some(r.layer))?;
    }
    enc.finish(h, "citymap")
}
pub fn write_sources(rows: &[Row], path: &Path) -> Result<u64> {
    let mut counts = [0u32; 12];
    let mut ds =
        ListBuilder::new(StringBuilder::new()).with_field(Field::new("item", D::Utf8, true));
    let mut names = vec![];
    for r in rows {
        // Keep the representative first source independent of the sorted list.
        names.clear();
        names.extend(r.sources.iter().map(String::as_str));
        names.sort_unstable();
        for &d in &names {
            ds.values().append_value(d);
        }
        ds.append(true);
    }
    let b = RecordBatch::try_from_iter_with_nullable(vec![
        (
            "layer",
            Arc::new(UInt8Array::from_iter_values(
                rows.iter().map(|r| r.layer as u8),
            )) as ArrayRef,
            true,
        ),
        (
            "index",
            Arc::new(UInt32Array::from_iter_values(rows.iter().map(|r| {
                let i = &mut counts[r.layer as usize];
                *i += 1;
                *i - 1
            }))),
            true,
        ),
        (
            "first_dataset",
            Arc::new(StringArray::from_iter(
                rows.iter().map(|r| r.sources.first().map(String::as_str)),
            )),
            true,
        ),
        ("datasets", Arc::new(ds.finish()), true),
    ])?;
    let mut writer = Writer::new(b.schema(), None)?;
    writer.push(b)?;
    writer.finish(None, |data| {
        fs::write(path, data)?;
        Ok(data.len() as u64)
    })
}

pub fn terrain_schema() -> Arc<Schema> {
    Arc::new(Schema::new(vec![
        Field::new("block", D::Int32, false),
        Field::new("heights", list(D::Int32), false),
        Field::new("sources", list(D::Int8), false),
    ]))
}

fn validate_header(h: &Value, actual: &Schema) -> Result<()> {
    let system = &h["system"];
    ensure!(
        system["projection"] == "transverse-mercator"
            && system["ellipsoid"] == "WGS84"
            && num(&system["scale_factor"])? > 0.,
        "unsupported coordinate system"
    );
    for key in ["longitude_of_origin", "latitude_of_origin"] {
        num(&system[key]).with_context(|| format!("invalid system.{key}"))?;
    }
    let [w, s, e, n]: [f64; 4] =
        serde_json::from_value(h["extent_m"].clone()).context("invalid extent_m")?;
    ensure!(w < e && s < n, "invalid extent");
    let _: Q = serde_json::from_value(h["block_min"].clone()).context("invalid block_min")?;
    ensure!(
        h["blocks_x"].as_u64().is_some_and(|x| x > 0) && num(&h["block_m"])? > 0.,
        "invalid block grid"
    );
    let required = if h["format"] == "citymap" {
        ensure!(
            num(&h["unit_m"])? > 0. && h["layers"].is_object(),
            "invalid city header"
        );
        // Version zero allows optional columns and future layer codes.
        schema(&[], false)
    } else {
        let _: Q =
            serde_json::from_value(h["first_point"].clone()).context("invalid first_point")?;
        ensure!(
            num(&h["cell_m"])? > 0.
                && num(&h["height_unit_m"])? > 0.
                && h["sources"].is_array()
                && ["points_x", "points_y"]
                    .iter()
                    .all(|&k| h[k].as_u64().is_some_and(|n| n > 0)),
            "invalid terrain header"
        );
        terrain_schema()
    };
    for f in required.fields() {
        let column = actual.field_with_name(f.name())?;
        ensure!(
            column.data_type() == f.data_type() && !column.is_nullable(),
            "invalid map column {}",
            f.name()
        );
    }
    Ok(())
}

pub fn inspect(data: Bytes) -> Result<(Value, Reader<Bytes>)> {
    let reader = Reader::try_new(data.clone())?;
    let meta = reader.metadata();
    let kv = meta
        .file_metadata()
        .key_value_metadata()
        .context("no metadata")?
        .iter()
        .find(|e| matches!(e.key.as_str(), "citymap" | "cityterrain"))
        .context("no map header")?;
    let txt = kv.value.as_deref().context("no header")?;
    ensure!(txt.len() <= 1 << 20, "header too large");
    let h: Value = serde_json::from_str(txt)?;
    ensure!(
        h["format"] == kv.key && h["format_version"] == 0,
        "unsupported format"
    );
    validate_header(&h, reader.schema())?;
    let groups = h["row_groups"].as_array().context("row_groups")?;
    ensure!(
        groups.len() == meta.num_row_groups() && groups.len() <= 1_000_000,
        "bad group count"
    );
    if h["format"] == "cityterrain" {
        ensure!(
            !groups.is_empty() && (!h["tile"].is_object() || groups.len() == 1),
            "invalid terrain block count"
        );
    }
    let mut prev = 4;
    for (index, (g, m)) in groups.iter().zip(meta.row_groups()).enumerate() {
        ensure!(g["block"].is_i64(), "invalid group block");
        if h["format"] == "citymap" {
            ensure!(
                g["layer"].as_i64().is_some_and(|n| i8::try_from(n).is_ok())
                    && h["layers"]
                        .as_object()
                        .unwrap()
                        .values()
                        .any(|v| *v == g["layer"]),
                "invalid group layer"
            );
        } else {
            ensure!(
                m.num_rows() == 1 && g["block"] == index,
                "invalid terrain group"
            );
        }
        let start = m
            .columns()
            .iter()
            .map(|c| c.byte_range().0 as usize)
            .min()
            .context("no columns")?;
        let size = m.compressed_size() as usize;
        let end = start.checked_add(size).context("overflow")?;
        ensure!(
            start >= prev
                && end <= data.len()
                && g["start"] == start
                && g["length"] == size
                && g["rows"] == m.num_rows()
                && (1..=10000000).contains(&m.num_rows())
                && (0..=1 << 30).contains(&m.total_byte_size())
                && m.columns()
                    .iter()
                    .all(|c| (0..=100000000).contains(&c.num_values())),
            "invalid row group"
        );
        ensure!(
            g["crc32"] == crc32fast::hash(&data[start..end]),
            "checksum mismatch"
        );
        prev = end;
    }
    Ok((h, reader))
}
pub fn array<'a, T: 'static>(b: &'a RecordBatch, k: &str) -> Option<&'a T> {
    b.column_by_name(k)?.as_any().downcast_ref()
}
pub fn values<'a, T: types::ArrowPrimitiveType>(
    b: &'a RecordBatch,
    k: &str,
    i: usize,
) -> Result<&'a [T::Native]> {
    let a = array::<ListArray>(b, k).with_context(|| format!("missing list {k}"))?;
    ensure!(a.is_valid(i), "unexpected null {k}");
    let v = a
        .values()
        .as_any()
        .downcast_ref::<PrimitiveArray<T>>()
        .context("bad list")?;
    let o = a.value_offsets();
    Ok(&v.values()[o[i] as usize..o[i + 1] as usize])
}
pub fn decode(b: &RecordBatch, i: usize) -> Result<Row> {
    macro_rules! field {
        ($t:ty,$k:expr) => {
            array::<$t>(b, $k)
                .filter(|a| a.is_valid(i))
                .with_context(|| format!("missing {}", $k))?
                .value(i)
        };
    }
    let layer = field!(Int8Array, "layer");
    ensure!((1..=11).contains(&layer), "unknown layer");
    let mut r = Row {
        layer,
        block: field!(Int32Array, "block"),
        kind: field!(Int16Array, "kind"),
        ..Row::default()
    };
    let list = |k| values::<types::Int32Type>(b, k, i);
    let (x, y) = (field!(Int32Array, "x0"), field!(Int32Array, "y0"));
    let (xs, ys, sizes, roles) = (
        list("xs")?,
        list("ys")?,
        list("part_sizes")?,
        values::<types::Int8Type>(b, "part_roles", i)?,
    );
    ensure!(
        xs.len() == ys.len() && sizes.len() == roles.len() && !sizes.is_empty(),
        "bad geometry lists"
    );
    let mut off = 0;
    for (&size, &role) in sizes.iter().zip(roles) {
        ensure!(size > 0 && off + size as usize <= xs.len(), "bad part size");
        let mut pts = Vec::with_capacity(size as usize);
        for j in off..off + size as usize {
            pts.push([
                x.checked_add(xs[j]).context("x overflow")?,
                y.checked_add(ys[j]).context("y overflow")?,
            ]);
        }
        r.parts.push(Part { role, pts });
        off += size as usize;
    }
    ensure!(off == xs.len(), "trailing vertices");
    if matches!(layer, 1 | 7 | 11) {
        r.height = field!(UInt16Array, "height_dm");
    }
    if matches!(layer, 1 | 7) {
        r.source = field!(UInt8Array, "height_source");
    }
    if layer == 1 {
        r.min = field!(UInt16Array, "min_height_dm");
        r.has_parts = field!(BooleanArray, "has_parts");
    }
    if layer == 9 {
        r.marking = field!(UInt8Array, "marking");
    }
    if matches!(layer, 2 | 10) {
        r.zs = list("zs")?.to_vec();
        ensure!(r.zs.is_empty() || r.zs.len() == off, "bad heights");
    }
    if matches!(layer, 2 | 4 | 7) && b.column_by_name("cut_start").is_some() {
        r.cuts = [
            field!(UInt8Array, "cut_start"),
            field!(UInt8Array, "cut_end"),
        ];
        if b.column_by_name("line_key").is_some_and(|v| v.is_valid(i)) {
            r.line = Some((
                field!(UInt64Array, "line_key"),
                field!(UInt32Array, "piece_start_dm"),
            ));
        }
    }
    if layer == 2 {
        let mut road = Road {
            class: field!(UInt8Array, "class"),
            subclass: field!(UInt8Array, "subclass"),
            oneway: field!(BooleanArray, "oneway"),
            spans: list("spans")?.to_vec(),
            nodes: vec![],
        };
        ensure!(
            road.spans.len().is_multiple_of(4)
                && road
                    .spans
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .all(|s| s[2] >= 0 && s[2] <= s[3] && (s[3] as usize) < off),
            "bad spans"
        );
        if b.column_by_name("node").is_some() {
            let (a, c) = (list("node_vertex")?, list("node")?);
            ensure!(a.len() == c.len(), "bad graph");
            for (&v, &n) in a.iter().zip(c) {
                ensure!((v as usize) < off && n >= 0, "bad node");
                road.nodes.push((v as usize, n as u64));
            }
        }
        r.road = Some(Box::new(road));
    }
    Ok(r)
}

// Seams are known only after the last neighbouring chunk has been processed.
// Change just the map metadata, preserving page bytes, offsets and group CRCs.
#[allow(deprecated)]
pub fn set_seams(path: &Path, out: &Path, seams: Option<&lines::Seams>) -> Result<isize> {
    use parquet::{format::FileMetaData, thrift::TSerializable};
    use thrift::protocol::{TCompactInputProtocol as In, TCompactOutputProtocol as Out};
    let mut input = fs::read(path)?;
    let size = input.len();
    let end = size.checked_sub(8).context("short file")?;
    let len = u32::from_le_bytes(input[end..end + 4].try_into()?) as usize;
    let start = end.checked_sub(len).context("bad footer length")?;
    let mut meta = FileMetaData::read_from_in_protocol(&mut In::new(&input[start..end]))?;
    let kv = meta
        .key_value_metadata
        .as_mut()
        .context("metadata")?
        .iter_mut()
        .find(|v| v.key == "citymap")
        .context("not a city file")?;
    let mut h: Value = serde_json::from_str(kv.value.as_deref().context("no header")?)?;
    let old = h.clone();
    for k in ["cut_anchors", "anchorless_rows"] {
        h.as_object_mut().context("invalid header")?.remove(k);
    }
    if let Some(s) = seams {
        s.put(&mut h);
    }
    if h == old {
        return Ok(0);
    }
    let text = canonical::header(&h)?;
    kv.value = Some(text);
    input.truncate(start);
    meta.write_to_out_protocol(&mut Out::new(&mut input))?;
    input.extend(((input.len() - start) as u32).to_le_bytes());
    input.extend(b"PAR1");
    fs::write(out, &input)?;
    Ok(input.len() as isize - size as isize)
}
