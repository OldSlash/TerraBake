//! A city or terrain file assembled byte by byte, without an Arrow or Parquet writer: the
//! magic `PAR1`, one data page (version 1) per column chunk compressed with zstd, the file
//! metadata in Thrift's compact protocol, its length and the magic again. The header goes into
//! the key-value metadata with the CRC-32 of each row group's column chunks. Only what a tiny
//! file needs: required and optional INT32 and INT64 columns with the signed and unsigned
//! integer logical types (an optional column has definition levels, and a null row stores no
//! value), and required three-level lists of INT32.
use anyhow::{Result, bail};
use serde_json::{Value, json};
use thrift::protocol::{
    TCompactOutputProtocol, TFieldIdentifier, TListIdentifier, TOutputProtocol, TStructIdentifier,
    TType,
};

/// A column's logical type: physical type (1 INT32, 2 INT64), bit width, signed, converted
/// type (or None) and the bytes of one plain value.
fn logical(name: &str) -> Result<(i32, i8, bool, Option<i32>, usize)> {
    Ok(match name {
        "int8" => (1, 8, true, Some(15), 4),
        "int16" => (1, 16, true, Some(16), 4),
        "int32" => (1, 32, true, None, 4),
        "uint8" => (1, 8, false, Some(11), 4),
        "uint16" => (1, 16, false, Some(12), 4),
        "uint32" => (1, 32, false, Some(13), 4),
        "uint64" => (2, 64, false, Some(14), 8),
        _ => bail!("no logical type {name}"),
    })
}

/// A column of one row group: an integer per row (None for a null of an optional column),
/// or a list of integers per row.
#[derive(Clone, Debug)]
pub struct Column {
    pub name: &'static str,
    pub rows: Rows,
    /// the logical type of the values, or of a list's elements (INT32)
    pub logical: &'static str,
    pub optional: bool,
}

#[derive(Clone, Debug)]
pub enum Rows {
    Flat(Vec<Option<i128>>),
    Lists(Vec<Vec<i64>>),
}

impl Column {
    pub fn flat(name: &'static str, rows: &[i128], logical: &'static str) -> Self {
        Self {
            name,
            rows: Rows::Flat(rows.iter().map(|&v| Some(v)).collect()),
            logical,
            optional: false,
        }
    }
    pub fn optional(name: &'static str, rows: &[Option<i128>], logical: &'static str) -> Self {
        Self {
            name,
            rows: Rows::Flat(rows.to_vec()),
            logical,
            optional: true,
        }
    }
    pub fn lists(name: &'static str, rows: Vec<Vec<i64>>, logical: &'static str) -> Self {
        Self {
            name,
            rows: Rows::Lists(rows),
            logical,
            optional: false,
        }
    }
    fn is_list(&self) -> bool {
        matches!(self.rows, Rows::Lists(_))
    }
    fn physical(&self) -> Result<i32> {
        Ok(if self.is_list() {
            1
        } else {
            logical(self.logical)?.0
        })
    }
    fn len(&self) -> usize {
        match &self.rows {
            Rows::Flat(v) => v.len(),
            Rows::Lists(v) => v.len(),
        }
    }
}

fn varint(mut v: u64, out: &mut Vec<u8>) {
    loop {
        let byte = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 {
            out.push(byte);
            return;
        }
        out.push(byte | 0x80);
    }
}

/// Levels of bit width 1 as RLE runs of the hybrid encoding, with the 4-byte length that data
/// page version 1 puts in front.
fn levels(values: &[u8]) -> Vec<u8> {
    let mut body = vec![];
    let mut i = 0;
    while i < values.len() {
        let mut run = 1;
        while i + run < values.len() && values[i + run] == values[i] {
            run += 1;
        }
        varint((run as u64) << 1, &mut body);
        body.push(values[i]);
        i += run;
    }
    let mut out = (body.len() as u32).to_le_bytes().to_vec();
    out.extend(body);
    out
}

/// A Thrift struct writer over a byte buffer.
struct Out<'a>(TCompactOutputProtocol<&'a mut Vec<u8>>);

impl<'a> Out<'a> {
    fn new(buf: &'a mut Vec<u8>) -> Self {
        Self(TCompactOutputProtocol::new(buf))
    }
    fn begin(&mut self) -> Result<()> {
        Ok(self.0.write_struct_begin(&TStructIdentifier::new("s"))?)
    }
    fn end(&mut self) -> Result<()> {
        self.0.write_field_stop()?;
        Ok(self.0.write_struct_end()?)
    }
    fn field(&mut self, id: i16, t: TType) -> Result<()> {
        Ok(self
            .0
            .write_field_begin(&TFieldIdentifier::new("f", t, id))?)
    }
    fn i32(&mut self, id: i16, v: i32) -> Result<&mut Self> {
        self.field(id, TType::I32)?;
        self.0.write_i32(v)?;
        Ok(self)
    }
    fn i64(&mut self, id: i16, v: i64) -> Result<&mut Self> {
        self.field(id, TType::I64)?;
        self.0.write_i64(v)?;
        Ok(self)
    }
    fn binary(&mut self, id: i16, v: &[u8]) -> Result<&mut Self> {
        self.field(id, TType::String)?;
        self.0.write_bytes(v)?;
        Ok(self)
    }
    fn list(&mut self, id: i16, t: TType, n: usize) -> Result<()> {
        self.field(id, TType::List)?;
        Ok(self
            .0
            .write_list_begin(&TListIdentifier::new(t, n as i32))?)
    }
    /// The integer logical type of a schema element (and its converted type before it).
    fn int_type(&mut self, name: &str) -> Result<()> {
        let (_, width, signed, converted, _) = logical(name)?;
        if let Some(c) = converted {
            self.i32(6, c)?;
        }
        self.field(10, TType::Struct)?;
        self.begin()?;
        self.field(10, TType::Struct)?;
        self.begin()?;
        self.field(1, TType::I08)?;
        self.0.write_i8(width)?;
        self.field(2, TType::Bool)?;
        self.0.write_bool(signed)?;
        self.end()?;
        self.end()
    }
}

/// The column's single data page, page header and compressed body; the number of level
/// entries and the uncompressed size (header and body).
fn page(column: &Column) -> Result<(Vec<u8>, usize, usize)> {
    let width = logical(column.logical)?.4;
    let mut body = vec![];
    let count = match &column.rows {
        Rows::Flat(rows) => {
            if column.optional {
                let defs: Vec<u8> = rows.iter().map(|v| u8::from(v.is_some())).collect();
                body.extend(levels(&defs));
            }
            for v in rows.iter().flatten() {
                body.extend(&v.to_le_bytes()[..width]);
            }
            rows.len()
        }
        Rows::Lists(rows) => {
            let (mut rep, mut defs, mut values) = (vec![], vec![], vec![]);
            for row in rows {
                if row.is_empty() {
                    rep.push(0);
                    defs.push(0);
                }
                for (i, &v) in row.iter().enumerate() {
                    rep.push(u8::from(i > 0));
                    defs.push(1);
                    values.push(v as i32);
                }
            }
            body.extend(levels(&rep));
            body.extend(levels(&defs));
            for v in values {
                body.extend(v.to_le_bytes());
            }
            rep.len()
        }
    };
    let compressed = zstd::bulk::compress(&body, 19)?;
    let mut header = vec![];
    {
        let mut o = Out::new(&mut header);
        o.begin()?;
        o.i32(1, 0)?
            .i32(2, body.len() as i32)?
            .i32(3, compressed.len() as i32)?;
        o.field(5, TType::Struct)?;
        o.begin()?;
        o.i32(1, count as i32)?.i32(2, 0)?.i32(3, 3)?.i32(4, 3)?;
        o.end()?;
        o.end()?;
    }
    let uncompressed = header.len() + body.len();
    header.extend(compressed);
    Ok((header, count, uncompressed))
}

fn schema_elements(o: &mut Out, columns: &[Column]) -> Result<()> {
    let leaves: usize = columns
        .iter()
        .map(|c| if c.is_list() { 3 } else { 1 })
        .sum();
    o.list(2, TType::Struct, leaves + 1)?;
    o.begin()?;
    o.binary(4, b"schema")?.i32(5, columns.len() as i32)?;
    o.end()?;
    for c in columns {
        if c.is_list() {
            o.begin()?;
            o.i32(3, 0)?
                .binary(4, c.name.as_bytes())?
                .i32(5, 1)?
                .i32(6, 3)?;
            o.field(10, TType::Struct)?;
            o.begin()?;
            o.field(3, TType::Struct)?;
            o.begin()?;
            o.end()?;
            o.end()?;
            o.end()?;
            o.begin()?;
            o.i32(3, 2)?.binary(4, b"list")?.i32(5, 1)?;
            o.end()?;
            o.begin()?;
            o.i32(1, 1)?.i32(3, 0)?.binary(4, b"element")?;
            o.int_type(c.logical)?;
            o.end()?;
        } else {
            o.begin()?;
            o.i32(1, c.physical()?)?
                .i32(3, if c.optional { 1 } else { 0 })?
                .binary(4, c.name.as_bytes())?;
            o.int_type(c.logical)?;
            o.end()?;
        }
    }
    Ok(())
}

/// A file of the given row groups, each (layer, block, columns), with the header under
/// `key`. The header gets `row_groups` with each group's byte range and CRC-32; a group whose
/// layer is None (a terrain file's block) lists no layer.
pub fn assemble(
    header: &Value,
    groups: &[(Option<i64>, i64, Vec<Column>)],
    key: &str,
) -> Result<Vec<u8>> {
    let mut out = b"PAR1".to_vec();
    // per group: its chunks (offset, physical type, path, count, uncompressed, stored), its
    // uncompressed bytes and its rows
    let mut row_groups = vec![];
    let mut listing = vec![];
    let mut total_rows = 0;
    for (layer, block, columns) in groups {
        let start = out.len();
        let mut chunks = vec![];
        let mut group_bytes = 0;
        let rows = columns[0].len();
        for c in columns {
            let (data, count, uncompressed) = page(c)?;
            let offset = out.len();
            out.extend(&data);
            let path: Vec<&str> = if c.is_list() {
                vec![c.name, "list", "element"]
            } else {
                vec![c.name]
            };
            chunks.push((offset, c.physical()?, path, count, uncompressed, data.len()));
            group_bytes += uncompressed;
        }
        let mut entry = json!({
            "block": block,
            "rows": rows,
            "start": start,
            "length": out.len() - start,
            "crc32": crc32fast::hash(&out[start..]),
        });
        if let Some(l) = layer {
            entry["layer"] = json!(l);
        }
        listing.push(entry);
        row_groups.push((chunks, group_bytes, rows));
        total_rows += rows;
    }
    let mut full = header.clone();
    full["row_groups"] = Value::Array(listing);
    let text = terrabake_native::dev::canonical_header(&full)?;
    let mut meta = vec![];
    {
        let mut o = Out::new(&mut meta);
        o.begin()?;
        o.i32(1, 1)?;
        schema_elements(&mut o, &groups[0].2)?;
        o.i64(3, total_rows as i64)?;
        o.list(4, TType::Struct, row_groups.len())?;
        for (chunks, group_bytes, rows) in &row_groups {
            o.begin()?;
            o.list(1, TType::Struct, chunks.len())?;
            for (offset, physical, path, count, uncompressed, stored) in chunks {
                o.begin()?;
                o.i64(2, *offset as i64)?;
                o.field(3, TType::Struct)?;
                o.begin()?;
                o.i32(1, *physical)?;
                o.list(2, TType::I32, 2)?;
                o.0.write_i32(0)?;
                o.0.write_i32(3)?;
                o.list(3, TType::String, path.len())?;
                for p in path {
                    o.0.write_bytes(p.as_bytes())?;
                }
                o.i32(4, 6)?
                    .i64(5, *count as i64)?
                    .i64(6, *uncompressed as i64)?
                    .i64(7, *stored as i64)?
                    .i64(9, *offset as i64)?;
                o.end()?;
                o.end()?;
            }
            o.i64(2, *group_bytes as i64)?.i64(3, *rows as i64)?;
            o.end()?;
        }
        o.list(5, TType::Struct, 1)?;
        o.begin()?;
        o.binary(1, key.as_bytes())?.binary(2, text.as_bytes())?;
        o.end()?;
        o.binary(6, b"handmade by the citymap tests")?;
        o.end()?;
    }
    out.extend(&meta);
    out.extend((meta.len() as u32).to_le_bytes());
    out.extend(b"PAR1");
    Ok(out)
}
