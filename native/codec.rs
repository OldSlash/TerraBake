//! City/terrain Parquet envelope shared by the native writer and reader.
use super::*;
use arrow_array::{builder::*, *};
use arrow_schema::{DataType as D, Field, Schema};
use bytes::Bytes;
use parquet::{
    arrow::{ArrowWriter, arrow_reader::ParquetRecordBatchReaderBuilder as Reader},
    basic::Encoding,
    file::properties::{EnabledStatistics, WriterProperties},
};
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
    writer: ArrowWriter<Vec<u8>>,
    groups: Vec<Value>,
    level: i32,
}
impl Encoder {
    pub fn new(s: Arc<Schema>, level: i32) -> Result<Self> {
        ensure!((1..=19).contains(&level), "invalid compression level");
        let props = WriterProperties::builder()
            .set_offset_index_disabled(true)
            .set_dictionary_enabled(false)
            .set_encoding(Encoding::PLAIN)
            .set_statistics_enabled(EnabledStatistics::Chunk)
            .set_max_row_group_size(10_000_000)
            .build();
        Ok(Self {
            writer: ArrowWriter::try_new(Vec::new(), s, Some(props))?,
            groups: vec![],
            level,
        })
    }
    pub fn push(&mut self, b: RecordBatch, block: i32, layer: Option<i8>) -> Result<()> {
        let w = &mut self.writer;
        w.write(&b)?;
        w.flush()?;
        let mut g = json!({"block":block,"rows":b.num_rows()});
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
        pack(self.writer.into_inner()?, Some(h), self.level)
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
pub fn sources(rows: &[Row]) -> Result<Vec<u8>> {
    let mut counts = [0u32; 12];
    let mut ds =
        ListBuilder::new(StringBuilder::new()).with_field(Field::new("element", D::Utf8, true));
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
    let mut w = Encoder::new(b.schema(), 3)?.writer;
    w.write(&b)?;
    pack(w.into_inner()?, None, 3)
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
    let groups = h["row_groups"].as_array().context("row_groups")?;
    ensure!(
        groups.len() == meta.num_row_groups() && groups.len() <= 1_000_000,
        "bad group count"
    );
    let mut prev = 4;
    for (g, m) in groups.iter().zip(meta.row_groups()) {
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

// Arrow's streaming codec allocates a full high-level Zstd window for each tiny
// page. Only transcode our own PLAIN v1 output. Passing known lengths to a single
// bulk context also lets us checksum each page and each final stored row group.
#[allow(deprecated)]
fn pack(input: Vec<u8>, mut header: Option<Value>, level: i32) -> Result<Vec<u8>> {
    use parquet::{
        format::{CompressionCodec, FileMetaData, KeyValue, PageHeader, PageType},
        thrift::TSerializable,
    };
    use thrift::protocol::{TCompactInputProtocol as In, TCompactOutputProtocol as Out};
    let end = input.len() - 8;
    let len = u32::from_le_bytes(input[end..end + 4].try_into()?) as usize;
    let mut meta = FileMetaData::read_from_in_protocol(&mut In::new(&input[end - len..end]))?;
    let mut out = Vec::with_capacity(input.len() / 2);
    out.extend(b"PAR1");
    let mut z = zstd::bulk::Compressor::new(level)?;
    let mut compressed = Vec::new();
    for (i, rg) in meta.row_groups.iter_mut().enumerate() {
        let start = out.len();
        rg.file_offset = Some(start as i64);
        rg.total_byte_size = 0;
        for col in &mut rg.columns {
            let m = col.meta_data.as_mut().context("missing metadata")?;
            ensure!(
                m.dictionary_page_offset.is_none()
                    && m.codec == CompressionCodec::UNCOMPRESSED
                    && col.offset_index_offset.is_none(),
                "expected plain pages"
            );
            let pos = m.data_page_offset as usize;
            let mut data = &input[pos..pos + m.total_compressed_size as usize];
            m.data_page_offset = out.len() as i64;
            m.total_uncompressed_size = 0;
            m.codec = CompressionCodec::ZSTD;
            while !data.is_empty() {
                let mut h = PageHeader::read_from_in_protocol(&mut In::new(&mut data))?;
                ensure!(h.type_ == PageType::DATA_PAGE, "expected v1 data");
                let (raw, rest) = data.split_at(h.uncompressed_page_size as usize);
                data = rest;
                compressed.clear();
                compressed.reserve(zstd::zstd_safe::compress_bound(raw.len()));
                z.compress_to_buffer(raw, &mut compressed)?;
                h.compressed_page_size = compressed.len() as i32;
                h.crc = Some(crc32fast::hash(&compressed) as i32);
                let before = out.len();
                h.write_to_out_protocol(&mut Out::new(&mut out))?;
                m.total_uncompressed_size += (out.len() - before + raw.len()) as i64;
                out.extend_from_slice(&compressed);
            }
            m.total_compressed_size = out.len() as i64 - m.data_page_offset;
            rg.total_byte_size += m.total_uncompressed_size;
        }
        rg.total_compressed_size = Some((out.len() - start) as i64);
        if let Some(h) = &mut header {
            let g = &mut h["row_groups"][i];
            g["start"] = json!(start);
            g["length"] = json!(out.len() - start);
            g["crc32"] = json!(crc32fast::hash(&out[start..]));
        }
    }
    if let Some(h) = header {
        let txt = h.to_string();
        ensure!(txt.len() <= 1 << 20, "header too large");
        meta.key_value_metadata
            .get_or_insert_default()
            .push(KeyValue::new(h["format"].as_str().unwrap().to_owned(), txt));
    }
    let start = out.len();
    meta.write_to_out_protocol(&mut Out::new(&mut out))?;
    out.extend(((out.len() - start) as u32).to_le_bytes());
    out.extend(b"PAR1");
    Ok(out)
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
    let text = h.to_string();
    ensure!(text.len() <= 1 << 20, "header too large");
    kv.value = Some(text);
    input.truncate(start);
    meta.write_to_out_protocol(&mut Out::new(&mut input))?;
    input.extend(((input.len() - start) as u32).to_le_bytes());
    input.extend(b"PAR1");
    fs::write(out, &input)?;
    Ok(input.len() as isize - size as isize)
}
