//! City/terrain Parquet envelope shared by the native writer and reader.
use super::*;
use arrow_array::*;
use arrow_schema::{DataType as D, Field, Schema};
use bytes::Bytes;
use parquet::arrow::arrow_reader::ParquetRecordBatchReaderBuilder as Reader;
use std::sync::Arc;

pub fn element(d: D) -> Arc<Field> {
    Arc::new(Field::new("element", d, false))
}
pub fn list(d: D) -> D {
    D::List(element(d))
}
pub fn schema(rows: &[Row], graph: bool) -> Arc<Schema> {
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

pub(crate) fn directory<T: parquet::file::reader::ChunkReader + 'static>(
    reader: &Reader<T>,
    footer: usize,
) -> Result<Value> {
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
                && end <= footer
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
            g["crc32"]
                .as_u64()
                .is_some_and(|x| u32::try_from(x).is_ok()),
            "bad checksum field"
        );
        for col in m.columns() {
            let (off, len) = col.byte_range();
            ensure!(
                off >= start as u64 && off.checked_add(len).is_some_and(|x| x <= end as u64),
                "bad column range"
            );
        }
        prev = end;
    }
    Ok(h)
}
pub fn inspect(data: Bytes) -> Result<(Value, Reader<Bytes>)> {
    let start = crate::select::footer_start(
        data.len(),
        data.get(..4).context("short input")?,
        data.get(data.len().saturating_sub(8)..)
            .context("short footer")?,
    )?;
    let reader = Reader::try_new(data.clone())?;
    let h = directory(&reader, start)?;
    for g in h["row_groups"].as_array().context("row groups")? {
        let a = g["start"].as_u64().context("offset")? as usize;
        checksum(
            g,
            &data[a..a + g["length"].as_u64().context("size")? as usize],
        )?;
    }
    Ok((h, reader))
}
pub(crate) fn checksum(g: &Value, b: &[u8]) -> Result<()> {
    ensure!(
        g["crc32"] == crc32fast::hash(b),
        "checksum mismatch in layer {} block {}",
        g["layer"],
        g["block"]
    );
    Ok(())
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
    // Legacy geometry-only files have just the nine common columns.
    if b.num_columns() == 9 {
        return Ok(r);
    }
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
