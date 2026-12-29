//! City/terrain Parquet envelope shared by the native writer and reader.
use super::*;
use arrow_array::{builder::*, *};
use arrow_schema::{DataType as D, Field, Schema};
use arrow_writer::Writer;
use std::sync::Arc;
pub use terrabake_reader::codec::{
    array, corrections_of, decode, element, inspect, rows, schema, terrain_schema, values,
};
fn batch(s: Arc<Schema>, rows: &[Row], corrected: bool) -> Result<RecordBatch> {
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
                if !f.is_nullable()
                    || l == 2
                    || (k == "zs" && l == 10)
                    || (k == "spans" && corrected && matches!(l, 1 | 6)) =>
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
                        "spans" if l != 2 => v.append_slice(&corrections_of(r)),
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
        let city = kind == "citymap";
        h["format_version"] = json!(if city { CITY_VERSION } else { TERRAIN_VERSION });
        // every city file says whether its data are enhanced
        if city && !h[ENHANCEMENT].is_boolean() {
            h[ENHANCEMENT] = json!(false);
        }
        self.writer
            .finish(Some((kind, &canonical::header(&h)?)), |data| {
                Ok(data.to_vec())
            })
    }
}
pub fn city(rows: &[Row], mut h: Value, graph: bool, level: i32) -> Result<Vec<u8>> {
    let corrected = h[ENHANCEMENT] == true;
    let s = schema(rows, graph, corrected);
    let mut enc = Encoder::new(s.clone(), level)?;
    h["layers"] = json!({});
    h["settings"]["zstd_level"] = json!(level);
    for group in rows.chunk_by(|a, b| a.layer == b.layer && a.block == b.block) {
        let r = &group[0];
        h["layers"][r.name()] = json!(r.layer);
        enc.push(batch(s.clone(), group, corrected)?, r.block, Some(r.layer))?;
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
            Arc::new(StringArray::from_iter(rows.iter().map(|r| {
                r.sources
                    .first()
                    .filter(|_| !r.no_first_dataset)
                    .map(String::as_str)
            }))),
            true,
        ),
        ("datasets", Arc::new(ds.finish()), true),
    ])?;
    let mut writer = Writer::new(b.schema(), None)?;
    writer.push(b)?;
    writer.finish(None, |data| {
        workers::write(path, data)?;
        Ok(data.len() as u64)
    })
}

// Seams are known only after the last neighbouring chunk has been processed.
// Change just the map metadata, preserving page bytes, offsets and group CRCs.
pub fn set_seams(path: &Path, out: &Path, seams: Option<&lines::Seams>) -> Result<isize> {
    let input = fs::read(path)?;
    let size = input.len();
    let Some(new) = rewrite_header(input, "citymap", |h| {
        for k in ["cut_anchors", "anchorless_rows"] {
            h.as_object_mut().context("invalid header")?.remove(k);
        }
        if let Some(s) = seams {
            s.put(h);
        }
        Ok(())
    })?
    else {
        return Ok(0);
    };
    fs::write(out, &new)?;
    Ok(new.len() as isize - size as isize)
}

/// The key-value pairs of a file's footer (field 5 of the Thrift `FileMetaData`) and the
/// byte range of their value in the file, read without decoding the rest of the footer, so
/// that a rewrite changes those bytes and keeps every other byte of the footer.
type Pairs = Vec<(String, Option<String>)>;
fn footer_pairs(input: &[u8]) -> Result<(Pairs, std::ops::Range<usize>, usize)> {
    use std::cell::Cell;
    use thrift::protocol::{TCompactInputProtocol, TInputProtocol, TType};
    // A reader over the footer that tells how far the protocol has read.
    struct Tracked<'a>(&'a [u8], &'a Cell<usize>);
    impl std::io::Read for Tracked<'_> {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            let n = std::io::Read::read(&mut &self.0[self.1.get()..], buf)?;
            self.1.set(self.1.get() + n);
            Ok(n)
        }
    }
    let end = input.len().checked_sub(8).context("short file")?;
    let len = u32::from_le_bytes(input[end..end + 4].try_into()?) as usize;
    let start = end.checked_sub(len).context("bad footer length")?;
    let at = Cell::new(0);
    let mut p = TCompactInputProtocol::new(Tracked(&input[start..end], &at));
    p.read_struct_begin()?;
    loop {
        let f = p.read_field_begin()?;
        if f.field_type == TType::Stop {
            bail!("no key-value metadata");
        }
        if f.id != Some(5) || f.field_type != TType::List {
            p.skip(f.field_type)?;
            continue;
        }
        let from = at.get();
        let list = p.read_list_begin()?;
        let mut pairs = vec![];
        for _ in 0..list.size {
            p.read_struct_begin()?;
            let (mut k, mut v) = (None, None);
            loop {
                let g = p.read_field_begin()?;
                match (g.id, g.field_type) {
                    (_, TType::Stop) => break,
                    (Some(1), TType::String) => k = Some(p.read_string()?),
                    (Some(2), TType::String) => v = Some(p.read_string()?),
                    (_, t) => p.skip(t)?,
                }
                p.read_field_end()?;
            }
            p.read_struct_end()?;
            pairs.push((k.context("key-value pair without a key")?, v));
        }
        p.read_list_end()?;
        return Ok((pairs, start + from..start + at.get(), start));
    }
}

/// The header of the map metadata `key` (`citymap` or `cityterrain`) read from a file's
/// footer.
pub fn file_header(input: &[u8], key: &str) -> Result<Value> {
    let (pairs, _, _) = footer_pairs(input)?;
    let (_, value) = pairs
        .iter()
        .find(|(k, _)| k == key)
        .with_context(|| format!("no {key} header"))?;
    Ok(serde_json::from_str(
        value.as_deref().context("no header")?,
    )?)
}

/// A file's header read from its end: the last eight bytes, then the footer they measure,
/// nothing else of the file. Returns the header and the bytes read.
pub fn file_header_at(path: &Path, key: &str) -> Result<(Value, u64)> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = fs::File::open(path).with_context(|| path.display().to_string())?;
    let size = f.metadata()?.len();
    ensure!(size >= 12, "{}: short file", path.display());
    let mut tail = [0u8; 8];
    f.seek(SeekFrom::Start(size - 8))?;
    f.read_exact(&mut tail)?;
    ensure!(
        &tail[4..] == b"PAR1",
        "{}: not a Parquet file",
        path.display()
    );
    let len = u64::from(u32::from_le_bytes(tail[..4].try_into()?));
    let start = (size - 8)
        .checked_sub(len)
        .with_context(|| format!("{}: bad footer length", path.display()))?;
    // the footer and the eight bytes after it, so that `file_header` reads them as a file
    let mut footer = vec![0u8; (len + 8) as usize];
    f.seek(SeekFrom::Start(start))?;
    f.read_exact(&mut footer)?;
    Ok((file_header(&footer, key)?, len + 8 + 8))
}

/// A file's bytes with its header changed by `change`: only the footer's key-value pairs and
/// its length are written again, every other byte stays. None when the header stays as it was.
pub fn rewrite_header(
    input: Vec<u8>,
    key: &str,
    change: impl FnOnce(&mut Value) -> Result<()>,
) -> Result<Option<Vec<u8>>> {
    use thrift::protocol::{
        TCompactOutputProtocol, TFieldIdentifier, TListIdentifier, TOutputProtocol,
        TStructIdentifier, TType,
    };
    let (mut pairs, range, start) = footer_pairs(&input)?;
    let (_, value) = pairs
        .iter_mut()
        .find(|(k, _)| k == key)
        .with_context(|| format!("no {key} header"))?;
    let mut h: Value = serde_json::from_str(value.as_deref().context("no header")?)?;
    let old = h.clone();
    change(&mut h)?;
    if h == old {
        return Ok(None);
    }
    *value = Some(canonical::header(&h)?);
    // the list of pairs encoded again; the field header before it and the rest stay
    let mut list = vec![];
    let mut p = TCompactOutputProtocol::new(&mut list);
    p.write_list_begin(&TListIdentifier::new(TType::Struct, pairs.len() as i32))?;
    for (k, v) in &pairs {
        p.write_struct_begin(&TStructIdentifier::new("KeyValue"))?;
        p.write_field_begin(&TFieldIdentifier::new("key", TType::String, 1))?;
        p.write_string(k)?;
        p.write_field_end()?;
        if let Some(v) = v {
            p.write_field_begin(&TFieldIdentifier::new("value", TType::String, 2))?;
            p.write_string(v)?;
            p.write_field_end()?;
        }
        p.write_field_stop()?;
        p.write_struct_end()?;
    }
    p.write_list_end()?;
    p.flush()?;
    drop(p);
    let end = input.len() - 8;
    let mut out = input[..range.start].to_vec();
    out.extend(&list);
    out.extend(&input[range.end..end]);
    out.extend(((out.len() - start) as u32).to_le_bytes());
    out.extend(b"PAR1");
    Ok(Some(out))
}
