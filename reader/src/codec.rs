//! City/terrain Parquet envelope shared by the native writer and reader.
use super::*;
use anyhow::bail;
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
/// The columns of a city file. `graph`: with those of the road graph; `corrected`: of one with corrections, where buildings
/// and trees have a list of their own in `spans` too.
pub fn schema(rows: &[Row], graph: bool, corrected: bool) -> Arc<Schema> {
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
        (
            "spans",
            list(D::Int32),
            has[2] || (corrected && (has[1] || has[6])),
        ),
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

/// A JSON number that is finite.
fn finite(v: &Value) -> Option<f64> {
    v.as_f64().filter(|x| x.is_finite())
}

/// An integer, or a number with an integral value.
fn integral(v: &Value) -> Option<i128> {
    if let Some(n) = v.as_i64() {
        return Some(n.into());
    }
    if let Some(n) = v.as_u64() {
        return Some(n.into());
    }
    let f = v.as_f64()?;
    (f.is_finite() && f.fract() == 0. && f.abs() < 1e38).then_some(f as i128)
}

/// Whether `value` is k times `step` for a whole k, computed as the bake computes it.
fn multiple(value: f64, step: f64) -> bool {
    let quotient = value / step;
    quotient.is_finite() && (quotient + 0.5).floor() * step == value
}

/// The checks a `tile` and a `tile_grid` object share; gives the edge in metres.
fn grid_fields(h: &Value, fields: &Value, name: &str) -> Result<f64> {
    let mode = &fields["mode"];
    ensure!(
        *mode == "point" || *mode == "grid",
        "{name}.mode is neither point nor grid"
    );
    ensure!(
        *mode != "grid" || integral(&fields["strip"]).is_some(),
        "a grid {name} has no integer strip"
    );
    let unit = finite(&h["unit_m"])
        .filter(|&u| u > 0.)
        .context("unit_m is not a number above 0")?;
    let size = finite(&fields["size_m"])
        .filter(|&s| s > 0.)
        .with_context(|| format!("{name}.size_m is not a number above 0"))?;
    let edge = size * (1.0 / unit);
    ensure!(
        edge >= 1. && edge.fract() == 0.,
        "the tile edge is not a whole number of units"
    );
    Ok(size)
}

fn extent(h: &Value) -> Option<[f64; 4]> {
    let items = h["extent_m"].as_array().filter(|a| a.len() == 4)?;
    let mut out = [0.; 4];
    for (o, v) in out.iter_mut().zip(items) {
        *o = finite(v)?;
    }
    Some(out)
}

/// A joined file's `tile_grid`: no `tile` beside it, an extent on tile borders and blocks of
/// whole tiles.
fn tile_grid(h: &Value) -> Result<()> {
    let Some(grid) = h.get("tile_grid") else {
        return Ok(());
    };
    ensure!(
        h.get("tile").is_none(),
        "the header holds both tile and tile_grid"
    );
    ensure!(grid.is_object(), "tile_grid is not an object");
    let size = grid_fields(h, grid, "tile_grid")?;
    ensure!(
        extent(h).is_some_and(|e| e.iter().all(|&v| multiple(v, size))),
        "extent_m does not lie on tile borders"
    );
    ensure!(
        finite(&h["block_m"]).is_some_and(|b| b > 0. && multiple(b, size)),
        "block_m is not a whole number of tile edges"
    );
    Ok(())
}

/// A tile file's `tile`: its corner i and j times the edge in units, `extent_m` its square.
fn tile(h: &Value) -> Result<()> {
    let Some(tile) = h.get("tile") else {
        return Ok(());
    };
    ensure!(tile.is_object(), "tile is not an object");
    let size = grid_fields(h, tile, "tile")?;
    let edge = size * (1.0 / finite(&h["unit_m"]).unwrap_or(1.));
    let (Some(i), Some(j)) = (integral(&tile["i"]), integral(&tile["j"])) else {
        bail!("tile.i and tile.j are not whole numbers");
    };
    let n = edge as i128;
    let corner = tile["corner"].as_array().is_some_and(|c| {
        c.len() == 2
            && integral(&c[0]).is_some_and(|x| Some(x) == i.checked_mul(n))
            && integral(&c[1]).is_some_and(|y| Some(y) == j.checked_mul(n))
    });
    ensure!(corner, "tile.corner is not i and j times the edge in units");
    let (west, south) = (num(&tile["i"])?, num(&tile["j"])?);
    let square = [
        west * size,
        south * size,
        (west + 1.0) * size,
        (south + 1.0) * size,
    ];
    ensure!(
        extent(h) == Some(square),
        "extent_m is not the tile's square"
    );
    Ok(())
}

/// The integers of a header list, or None when it is not a non-empty list of integers.
fn integers(v: &Value) -> Option<Vec<i128>> {
    v.as_array()
        .filter(|a| !a.is_empty())?
        .iter()
        .map(integral)
        .collect()
}

/// The shape of `cut_anchors`: three integers per cut end off the ground, a distance of -1
/// or more, and -1 only with the point 0, 0.
fn cut_anchors(h: &Value) -> Result<()> {
    let Some(v) = h.get(CUT_ANCHORS) else {
        return Ok(());
    };
    let values = integers(v).context("cut_anchors is not a list of integers")?;
    ensure!(
        values.len().is_multiple_of(3),
        "cut_anchors does not hold three integers per cut end"
    );
    for t in values.chunks(3) {
        let (distance, dx, dy) = (t[0], t[1], t[2]);
        ensure!(
            distance >= -1,
            "cut_anchors holds the distance {distance}, below -1"
        );
        ensure!(
            distance != -1 || (dx, dy) == (0, 0),
            "cut_anchors holds -1 (no anchor beyond) with a point other than 0, 0"
        );
    }
    Ok(())
}

/// The shape of `anchorless_rows`: row numbers from 0, ascending without repeats.
fn anchorless_rows(h: &Value) -> Result<()> {
    let Some(v) = h.get(ANCHORLESS_ROWS) else {
        return Ok(());
    };
    let rows = integers(v).context("anchorless_rows is not a list of integers")?;
    ensure!(
        rows[0] >= 0,
        "anchorless_rows holds the row {}, below 0",
        rows[0]
    );
    ensure!(
        rows.windows(2).all(|w| w[0] < w[1]),
        "anchorless_rows is not in ascending order without repeats"
    );
    Ok(())
}

pub const CUT_ANCHORS: &str = "cut_anchors";
pub const ANCHORLESS_ROWS: &str = "anchorless_rows";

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
        // The order of the checks: the tile grid of a joined file, the tile, then the
        // shapes of the two anchor fields.
        tile_grid(h)?;
        tile(h)?;
        cut_anchors(h)?;
        anchorless_rows(h)?;
        // A file may have optional columns and future layer codes.
        ensure!(
            h["format_version"] == 0 || h[ENHANCEMENT].is_boolean(),
            "data_enhancement is neither true nor false"
        );
        schema(&[], false, false)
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

/// The map header as the file stores it, with its metadata key.
pub(crate) fn header_text(meta: &parquet::file::metadata::ParquetMetaData) -> Result<(&str, &str)> {
    let kv = meta
        .file_metadata()
        .key_value_metadata()
        .context("no metadata")?
        .iter()
        .find(|e| matches!(e.key.as_str(), "citymap" | "cityterrain"))
        .context("no map header")?;
    let txt = kv.value.as_deref().context("no header")?;
    ensure!(txt.len() <= 1 << 20, "header too large");
    Ok((kv.key.as_str(), txt))
}

pub(crate) fn directory<T: parquet::file::reader::ChunkReader + 'static>(
    reader: &Reader<T>,
    footer: usize,
) -> Result<Value> {
    let meta = reader.metadata();
    let (key, txt) = header_text(meta)?;
    let h: Value = serde_json::from_str(txt)?;
    ensure!(h["format"] == key, "unsupported format");
    let versions = if key == "citymap" {
        OLDEST_CITY_VERSION..=CITY_VERSION
    } else {
        TERRAIN_VERSION..=TERRAIN_VERSION
    };
    let version = h["format_version"].as_i64();
    ensure!(
        version.is_some_and(|v| versions.contains(&v)),
        "format version {} is not supported",
        h["format_version"]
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
    let mut last: Option<&Value> = None;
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
            if let Some(before) = last {
                let at = || place(index, g);
                ensure!(
                    (&before["layer"], &before["block"]) != (&g["layer"], &g["block"]),
                    "{}: the same layer and block twice in a row",
                    at()
                );
                ensure!(
                    before["layer"].as_i64() <= g["layer"].as_i64(),
                    "{}: layers out of order",
                    at()
                );
            }
            last = Some(g);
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
                && (0..=10000000).contains(&m.num_rows())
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
const PIECES: [&str; 4] = ["line_key", "piece_start_dm", "cut_start", "cut_end"];
const GRAPH: [&str; 2] = ["node_vertex", "node"];

/// One infrastructure geometry per row: a point (one part of role point with one vertex),
/// lines (parts of role line with two or more vertices) or rings (outer and hole).
fn infrastructure(roles: &[i8], sizes: &[i32]) -> Result<()> {
    let count = |role: fn(i8) -> bool| roles.iter().filter(|&&r| role(r)).count();
    let (points, lines, rings) = (count(|r| r == 3), count(|r| r == 2), count(|r| r < 2));
    ensure!(
        [points, lines, rings].iter().filter(|&&n| n > 0).count() <= 1,
        "an infrastructure row mixes point, line and ring parts"
    );
    let parts = || roles.iter().zip(sizes);
    ensure!(
        points <= 1 && parts().all(|(&r, &s)| r != 3 || s == 1),
        "an infrastructure point is not one part of one vertex"
    );
    ensure!(
        parts().all(|(&r, &s)| r != 2 || s >= 2),
        "an infrastructure line part has fewer than two vertices"
    );
    Ok(())
}

/// What the bake corrected of a building, whether it stands over a street and the mouths in its walls, or of a tree, how far
/// off it is mapped; nothing for one that stays as the data have it.
fn corrections(r: &mut Row, list: &[i32]) -> Result<()> {
    match (r.layer, list) {
        (_, []) => {}
        (1, [over, rest @ ..]) => {
            r.over = u8::try_from(*over).context("a building's first correction is no code")?;
            mouths(rest)?;
            r.mouths = rest.to_vec();
        }
        (_, &[east, north]) => r.mapped = Some([east, north]),
        _ => bail!("a tree's correction is not two numbers"),
    }
    Ok(())
}
/// The list of a building or a tree that `corrections` reads.
pub fn corrections_of(r: &Row) -> Vec<i32> {
    if r.over > 0 || !r.mouths.is_empty() {
        let over = std::iter::once(i32::from(r.over));
        return over.chain(r.mouths.iter().copied()).collect();
    }
    r.mapped.map_or_else(Vec::new, |q| q.to_vec())
}

/// The mouths of a house, each `n, z, height, class, into east, into north` and n places of two numbers.
fn mouths(mut list: &[i32]) -> Result<()> {
    while !list.is_empty() {
        let whole = usize::try_from(list[0])
            .ok()
            .filter(|&n| n >= 2)
            .and_then(|n| n.checked_mul(2)?.checked_add(MOUTH_HEAD));
        list = whole
            .and_then(|whole| list.get(whole..))
            .context("a mouth of a passage is not whole")?;
    }
    Ok(())
}
/// Numbers of a mouth of a passage before its places.
pub const MOUTH_HEAD: usize = 6;

/// Decode row `i` with the checks the format asks of a row: the lists of its
/// geometry, the part roles its layer allows, its first vertex at (x0, y0), and the columns
/// of its layer that the file holds (a column the file lacks is not read): line piece
/// columns all four or none, a key and a distance null together, the road graph's columns
/// both or neither, spans, heights and nodes inside the feature. A layer code the reader
/// does not know gives its geometry only.
pub fn decode(b: &RecordBatch, i: usize) -> Result<Row> {
    macro_rules! column {
        ($t:ty, $k:expr) => {{
            let k = $k;
            let c = b
                .column_by_name(k)
                .with_context(|| format!("column {k} is missing"))?;
            let a = c
                .as_any()
                .downcast_ref::<$t>()
                .with_context(|| format!("column {k} has type {}", c.data_type()))?;
            ensure!(a.is_valid(i), "column {k} is null in its own layer");
            a.value(i)
        }};
    }
    let has = |k: &str| b.column_by_name(k).is_some();
    let layer = column!(Int8Array, "layer");
    let mut r = Row {
        layer,
        block: column!(Int32Array, "block"),
        kind: column!(Int16Array, "kind"),
        ..Row::default()
    };
    let list = |k| values::<types::Int32Type>(b, k, i);
    let (x, y) = (column!(Int32Array, "x0"), column!(Int32Array, "y0"));
    let (xs, ys, sizes, roles) = (
        list("xs")?,
        list("ys")?,
        list("part_sizes")?,
        values::<types::Int8Type>(b, "part_roles", i)?,
    );
    ensure!(
        sizes.len() == roles.len(),
        "part sizes and roles differ in length"
    );
    ensure!(xs.len() == ys.len(), "xs and ys differ in length");
    ensure!(
        !sizes.is_empty() && sizes.iter().all(|&s| s >= 1),
        "a feature without parts or a part without vertices"
    );
    if layer == 11 {
        ensure!(
            roles.iter().all(|r| (0..=3).contains(r)),
            "a part role other than 0, 1, 2 or 3"
        );
        infrastructure(roles, sizes)?;
    } else {
        ensure!(
            roles.iter().all(|&r| r == 0 || r == 1),
            "a part role other than 0 or 1"
        );
    }
    ensure!(
        sizes.iter().map(|&s| s as usize).sum::<usize>() == xs.len(),
        "part sizes do not add up to the vertices"
    );
    ensure!(
        xs[0] == 0 && ys[0] == 0,
        "a feature's first vertex is not at (x0, y0)"
    );
    let mut off = 0;
    for (&size, &role) in sizes.iter().zip(roles) {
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
    if matches!(layer, 1 | 7 | 11) && has("height_dm") {
        r.height = column!(UInt16Array, "height_dm");
    }
    if matches!(layer, 1 | 7) && has("height_source") {
        r.source = column!(UInt8Array, "height_source");
    }
    if layer == 1 && has("min_height_dm") {
        r.min = column!(UInt16Array, "min_height_dm");
    }
    if layer == 1 && has("has_parts") {
        r.has_parts = column!(BooleanArray, "has_parts");
    }
    if matches!(layer, 1 | 6) && b.column_by_name("spans").is_some_and(|c| c.is_valid(i)) {
        corrections(&mut r, list("spans")?)?;
    }
    if layer == 9 && has("marking") {
        r.marking = column!(UInt8Array, "marking");
    }
    if matches!(layer, 2 | 10) && has("zs") {
        r.zs = list("zs")?.to_vec();
        ensure!(
            layer != 10 || r.zs.len() <= 1,
            "a terrain point holds more than one elevation"
        );
        ensure!(
            r.zs.is_empty() || r.zs.len() == off,
            "a feature's heights are neither empty nor one per vertex"
        );
    }
    if matches!(layer, 2 | 4 | 7) {
        match PIECES.iter().filter(|k| has(k)).count() {
            0 => {}
            4 => {
                r.cuts = [
                    column!(UInt8Array, "cut_start"),
                    column!(UInt8Array, "cut_end"),
                ];
                let valid = |k| b.column_by_name(k).is_some_and(|c| c.is_valid(i));
                ensure!(
                    valid("line_key") == valid("piece_start_dm"),
                    "a line piece has a key without a distance or a distance without a key"
                );
                if valid("line_key") {
                    // A signed column of the same width holds the same bits.
                    let signed = |k| {
                        b.column_by_name(k)
                            .map(|c| c.data_type().is_signed_integer())
                    };
                    let key = if signed("line_key") == Some(true) {
                        column!(Int64Array, "line_key") as u64
                    } else {
                        column!(UInt64Array, "line_key")
                    };
                    let start = if signed("piece_start_dm") == Some(true) {
                        column!(Int32Array, "piece_start_dm") as u32
                    } else {
                        column!(UInt32Array, "piece_start_dm")
                    };
                    r.line = Some((key, start));
                }
            }
            _ => bail!("the line piece columns are not all four"),
        }
    }
    if layer == 2 {
        let mut road = Road::default();
        if has("class") {
            road.class = column!(UInt8Array, "class");
        }
        if has("subclass") {
            road.subclass = column!(UInt8Array, "subclass");
        }
        if has("oneway") {
            road.oneway = column!(BooleanArray, "oneway");
        }
        if has("spans") {
            road.spans = list("spans")?.to_vec();
            ensure!(
                road.spans.len().is_multiple_of(4),
                "a feature's spans are not whole (four values per span)"
            );
            ensure!(
                road.spans.as_chunks::<4>().0.iter().all(|s| {
                    // those of the corrections count the points of divided edges too
                    s[2] >= 0 && s[2] <= s[3] && (s[0] >= SPAN_BESIDE || (s[3] as usize) < off)
                }),
                "a span lies outside its feature's vertices"
            );
        }
        match GRAPH.iter().filter(|k| has(k)).count() {
            0 => {}
            2 => {
                let (at, numbers) = (list("node_vertex")?, list("node")?);
                ensure!(
                    at.len() == numbers.len(),
                    "a feature's node vertices and node numbers differ in length"
                );
                ensure!(
                    at.iter().all(|&v| v >= 0 && (v as usize) < off),
                    "a node lies outside its feature's vertices"
                );
                ensure!(
                    at.windows(2).all(|w| w[0] < w[1]),
                    "a feature's node vertices are not in increasing order"
                );
                ensure!(numbers.iter().all(|&n| n >= 0), "a node number is negative");
                road.nodes = at
                    .iter()
                    .zip(numbers)
                    .map(|(&v, &n)| (v as usize, n as u64))
                    .collect();
            }
            _ => bail!("the road graph's columns are not both there"),
        }
        r.road = Some(Box::new(road));
    }
    Ok(r)
}

/// Where a row group lies, as the messages name it.
pub fn place(index: usize, g: &Value) -> String {
    let layer = g["layer"].as_i64().map_or_else(|| "?".into(), layer_name);
    format!("row group {index} (layer {layer}, block {})", g["block"])
}

/// The checks a reader makes across the rows it reads, in file order: the road graph's node
/// numbers first appear as 0, 1, 2 and so on, and, when the segment layer is read whole,
/// the header's `cut_anchors` against its cut ends off the ground and its `anchorless_rows`
/// against its rows.
pub struct Across {
    next_node: u64,
    segments: usize,
    off_ground: usize,
    listed: Vec<i128>,
    checked: usize,
    problem: Option<String>,
}

impl Across {
    pub fn new(h: &Value) -> Self {
        Self {
            next_node: 0,
            segments: 0,
            off_ground: 0,
            listed: integers(&h[ANCHORLESS_ROWS]).unwrap_or_default(),
            checked: 0,
            problem: None,
        }
    }

    /// Take the next row read, decoded from row `i` of `b`.
    pub fn row(&mut self, b: &RecordBatch, r: &Row) -> Result<()> {
        if r.layer != 2 {
            return Ok(());
        }
        for &(_, n) in r.road.as_ref().map_or(&[][..], |road| &road.nodes) {
            ensure!(
                n <= self.next_node,
                "the road graph's node numbers do not first appear as 0, 1, 2 and so on"
            );
            if n == self.next_node {
                self.next_node += 1;
            }
        }
        // Without the cut columns the layer holds no cut end and no row of its own for
        // `anchorless_rows`.
        if b.column_by_name("cut_start").is_none() {
            return Ok(());
        }
        let row = self.segments as i128;
        self.segments += 1;
        let [start, end] = r.cuts;
        if let (Some(&first), Some(&last)) = (r.zs.first(), r.zs.last()) {
            self.off_ground += usize::from(start != 0 && first != 0);
            self.off_ground += usize::from(end != 0 && last != 0);
        }
        if self.listed.get(self.checked) == Some(&row) {
            self.checked += 1;
            if self.problem.is_none() {
                if start == 0 && end == 0 {
                    self.problem = Some(format!(
                        "anchorless_rows names row {row}, which has no cut end"
                    ));
                } else if start != 0 && end != 0 {
                    self.problem = Some(format!(
                        "anchorless_rows names row {row}, which is cut at both ends"
                    ));
                }
            }
        }
        Ok(())
    }

    /// The checks that need every row: when `segments` were read, the header's anchor fields
    /// against them.
    pub fn finish(self, h: &Value, segments: bool) -> Result<()> {
        if !segments {
            return Ok(());
        }
        if let Some(values) = h.get(CUT_ANCHORS).and_then(Value::as_array) {
            let held = values.len() / 3;
            ensure!(
                self.off_ground != 0,
                "cut_anchors is given in a file without a cut end off the ground"
            );
            ensure!(
                held == self.off_ground,
                "cut_anchors holds {held} cut ends, the segment layer {} off the ground",
                self.off_ground
            );
        }
        if let Some(problem) = self.problem {
            bail!(problem);
        }
        if let Some(row) = self.listed.get(self.checked) {
            bail!(
                "anchorless_rows names row {row}, and the segment layer holds {}",
                self.segments
            );
        }
        Ok(())
    }
}

/// Decode every row of a city file opened by `inspect`, in file order, with the checks of a
/// whole read: each row's own (`decode`), each row in its row group, and those `Across` the
/// rows. `each` gets every row, those of a layer code the reader does not know among them.
pub fn rows(
    h: &Value,
    reader: Reader<Bytes>,
    mut each: impl FnMut(&RecordBatch, usize, Row) -> Result<()>,
) -> Result<()> {
    ensure!(h["format"] == "citymap", "expected city");
    let groups = h["row_groups"].as_array().context("row groups")?;
    let mut across = Across::new(h);
    let (mut group, mut left) = (0, 0);
    for batch in reader.build()? {
        let b = batch?;
        for i in 0..b.num_rows() {
            while left == 0 {
                left = groups
                    .get(group)
                    .and_then(|g| g["rows"].as_u64())
                    .context("more rows than the row groups hold")?;
                group += 1;
            }
            left -= 1;
            let g = &groups[group - 1];
            let r = decode(&b, i)
                .and_then(|r| {
                    ensure!(
                        g["layer"] == r.layer && g["block"] == r.block,
                        "rows of another layer or block"
                    );
                    Ok(r)
                })
                .with_context(|| place(group - 1, g))?;
            across.row(&b, &r)?;
            each(&b, i, r)?;
        }
    }
    across.finish(h, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use arrow_array::types::{Int8Type, Int32Type};

    /// One row of `layer` with the given parts (role, size) and vertices.
    fn row(layer: i8, parts: &[(i8, i32)], xs: Vec<i32>) -> RecordBatch {
        let list = |v: Vec<i32>| {
            ListArray::from_iter_primitive::<Int32Type, _, _>([Some(v.into_iter().map(Some))])
        };
        let roles = ListArray::from_iter_primitive::<Int8Type, _, _>([Some(
            parts.iter().map(|p| Some(p.0)),
        )]);
        RecordBatch::try_from_iter([
            ("layer", Arc::new(Int8Array::from(vec![layer])) as ArrayRef),
            ("block", Arc::new(Int32Array::from(vec![0]))),
            ("kind", Arc::new(Int16Array::from(vec![0]))),
            ("x0", Arc::new(Int32Array::from(vec![10]))),
            ("y0", Arc::new(Int32Array::from(vec![20]))),
            (
                "part_sizes",
                Arc::new(list(parts.iter().map(|p| p.1).collect())),
            ),
            ("part_roles", Arc::new(roles)),
            ("ys", Arc::new(list(vec![0; xs.len()]))),
            ("xs", Arc::new(list(xs))),
        ])
        .unwrap()
    }

    fn error(b: RecordBatch) -> String {
        format!("{:#}", decode(&b, 0).unwrap_err())
    }

    #[test]
    fn part_roles_and_first_vertex() {
        // A building of the nine common columns alone is read, with its geometry.
        let building = decode(&row(1, &[(0, 3)], vec![0, 5, 9]), 0).unwrap();
        assert_eq!(building.parts[0].pts, [[10, 20], [15, 20], [19, 20]]);
        assert!(
            error(row(1, &[(0, 2), (2, 2)], vec![0, 1, 2, 3]))
                .contains("part role other than 0 or 1")
        );
        assert!(error(row(1, &[(0, 2)], vec![1, 2])).contains("first vertex is not at (x0, y0)"));
        // Infrastructure: lines of two vertices or more, one point of one vertex.
        decode(&row(11, &[(2, 2), (2, 3)], vec![0, 1, 2, 3, 4]), 0).unwrap();
        assert!(error(row(11, &[(2, 1)], vec![0])).contains("line part has fewer than two"));
        assert!(error(row(11, &[(3, 2)], vec![0, 1])).contains("point is not one part"));
        assert!(error(row(11, &[(3, 1), (3, 1)], vec![0, 1])).contains("point is not one part"));
        assert!(error(row(11, &[(4, 1)], vec![0])).contains("part role other than 0, 1, 2 or 3"));
        // A layer code the reader does not know gives its geometry; it takes rings only.
        assert_eq!(
            decode(&row(99, &[(0, 2)], vec![0, 1]), 0).unwrap().layer,
            99
        );
        assert!(error(row(99, &[(2, 2)], vec![0, 1])).contains("part role other than 0 or 1"));
    }
}
