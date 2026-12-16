use super::*;
use serde_json::json;
pub const FIELDS: [&str; 9] = [
    "street_names",
    "places",
    "roof_shape",
    "facade_material",
    "num_floors",
    "building_names",
    "speed_limits",
    "prohibited_transitions",
    "operating_status",
];
pub fn identity(h: &Value) -> Value {
    let mut v = json!({});
    for k in ["tile", "unit_m", "system", "release", "row_groups"] {
        v[k] = h[k].clone();
    }
    v
}

use crate::select::{Verified, footer_start};
use arrow_array::{Array, BinaryArray};
use bytes::Bytes;
use parquet::arrow::arrow_reader::{
    ArrowReaderMetadata, ParquetRecordBatchReaderBuilder as Reader,
};
use parquet::file::metadata::ParquetMetaDataReader;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

pub fn credits(places: &[Value], release: &str) -> Result<Value> {
    source_credits(places, release, 5)
}

pub fn status_credits(rows: &[Value], release: &str) -> Result<Value> {
    source_credits(rows, release, 2)
}

fn source_credits(places: &[Value], release: &str, index: usize) -> Result<Value> {
    let mut notices = vec![format!(
        "Overture Maps Foundation (release {release}) - Places"
    )];
    let mut sources = std::collections::BTreeSet::new();
    for p in places {
        if index == 2 && p.is_null() {
            continue;
        }
        for s in p[index].as_array().context("place sources")? {
            let license = s[1]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or("license unspecified");
            sources.insert(format!("{} ({license})", s[0].as_str().context("dataset")?));
        }
    }
    notices.extend(sources);
    Ok(json!(notices))
}

pub const ALL: u32 = (1 << FIELDS.len()) - 1;
pub struct Extras {
    pub notices: Vec<String>,
    pub available: u32,
    pub values: Value,
    pub groups: Value,
}

fn validate(h: &Value, g: &Value, key: &str, data: &Value) -> Result<()> {
    let mut rows = data.as_array().context("invalid extra data")?;
    let count = |layer: i32| {
        h["row_groups"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|v| v["layer"] == layer)
            .filter_map(|v| v["rows"].as_u64())
            .sum::<u64>()
    };
    if key == "street_names" {
        ensure!(rows.len() == 2, "bad name table");
        let dict = rows[0].as_array().context("street dictionary")?;
        let mut prev = "";
        for s in dict {
            let name = s.as_str().context("name")?;
            ensure!(name > prev, "name order");
            prev = name;
        }
        rows = rows[1].as_array().context("street references")?;
        ensure!(
            rows.len() as u64 == count(2)
                && rows
                    .iter()
                    .all(|v| v.is_null() || v.as_u64().is_some_and(|i| i < dict.len() as u64)),
            "invalid street name reference"
        );
    } else if matches!(key, "speed_limits" | "prohibited_transitions") {
        ensure!(rows.len() as u64 == count(2), "segment links");
        for row in rows.iter().filter(|v| !v.is_null()) {
            ensure!(
                row["segment_id"]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty())
                    && row["rules"]
                        .as_array()
                        .is_some_and(|rules| !rules.is_empty()
                            && rules.iter().all(|r| r.is_object()
                                && (key != "prohibited_transitions"
                                    || r["sequence"].as_array().is_some_and(|seq| !seq
                                        .is_empty()
                                        && seq
                                            .iter()
                                            .all(|step| step["segment_id"].is_string()
                                                && step["connector_id"].is_string()))))),
                "invalid segment restriction"
            );
        }
    } else if matches!(key, "places" | "operating_status") {
        let edge = (num(&h["tile"]["size_m"])? / num(&h["unit_m"])?).round() as i64;
        let mut prev = "";
        for p in rows {
            if key == "operating_status" && p.is_null() {
                continue;
            }
            let id = p[0].as_str().context("place ID")?;
            let status = key == "operating_status";
            ensure!(
                id > prev
                    && p.as_array()
                        .is_some_and(|a| a.len() == if status { 3 } else { 6 }),
                "invalid place order"
            );
            prev = id;
            if status {
                ensure!(
                    p[1].as_str().is_some_and(|s| !s.trim().is_empty()),
                    "bad place status"
                );
            } else {
                for k in 0..2 {
                    let lo = h["tile"]["corner"][k].as_i64().context("tile corner")?;
                    ensure!(
                        p[k + 1].as_i64().is_some_and(|x| i32::try_from(x).is_ok()
                            && x >= lo
                            && x < lo.saturating_add(edge)),
                        "wrong place owner"
                    );
                    ensure!(
                        p[k + 3].is_null() || p[k + 3].is_string(),
                        "invalid place text"
                    );
                }
            }
            for s in p[if status { 2 } else { 5 }]
                .as_array()
                .context("sources")?
            {
                ensure!(
                    s.as_array()
                        .is_some_and(|v| v.len() == 3 && v.iter().all(Value::is_string))
                        && s[0] != "",
                    "bad source"
                );
            }
        }
    } else {
        ensure!(rows.len() as u64 == count(1), "building links");
        for v in rows.iter().filter(|v| !v.is_null()) {
            ensure!(
                if key == "num_floors" {
                    v.as_u64()
                        .is_some_and(|x| (1..=i32::MAX as u64).contains(&x))
                } else {
                    v.as_str().is_some_and(|s| !s.trim().is_empty())
                },
                "invalid building observation"
            );
        }
    }
    ensure!(
        g["total"] == rows.len()
            && g["known"] == rows.iter().filter(|v| !v.is_null()).count()
            && g["missing"].is_boolean(),
        "bad coverage"
    );
    Ok(())
}

pub fn file(h: &Value, path: &Path, mask: u32) -> Result<Extras> {
    read_open(h, File::open(path)?, mask, false)
}
pub fn verify_file(h: &Value, path: &Path, decode: bool) -> Result<Extras> {
    verify_open_file(h, File::open(path)?, decode)
}
/// Check all stored groups of an already open extras file.
pub fn verify_open_file(h: &Value, file: File, decode: bool) -> Result<Extras> {
    read_open(h, file, if decode { ALL } else { 0 }, true)
}
fn read_open(h: &Value, mut f: File, mask: u32, verify_all: bool) -> Result<Extras> {
    let n = usize::try_from(f.metadata()?.len())?;
    read(h, n, mask, verify_all, |start, len| {
        f.seek(SeekFrom::Start(start as u64))?;
        let mut buf = vec![0; len];
        f.read_exact(&mut buf)?;
        Ok(buf.into())
    })
}
pub fn memory(h: &Value, b: Bytes, mask: u32) -> Result<Extras> {
    read(h, b.len(), mask, false, |a, n| Ok(b.slice(a..a + n)))
}
fn read(
    h: &Value,
    n: usize,
    mask: u32,
    verify_all: bool,
    mut source: impl FnMut(usize, usize) -> Result<Bytes>,
) -> Result<Extras> {
    ensure!(
        n >= 12 && mask & !ALL == 0,
        "invalid extra input or selector"
    );
    let end = footer_start(n, &source(0, 4)?, &source(n - 8, 8)?)?;
    let meta = ParquetMetaDataReader::decode_metadata(&source(end, n - 8 - end)?)?;
    let entries = meta
        .file_metadata()
        .key_value_metadata()
        .context("extras header")?;
    let text = entries
        .iter()
        .find(|e| e.key == "cityextras")
        .and_then(|e| e.value.as_ref())
        .context("missing extras header")?;
    let header: Value = serde_json::from_str(text)?;
    ensure!(
        header["version"] == 1 && header["base"] == identity(h),
        "mismatched extras tile, release or row directory"
    );
    let groups = header["groups"].as_array().context("groups")?;
    ensure!(
        !groups.is_empty() && groups.len() == meta.num_row_groups(),
        "group count"
    );
    let md = ArrowReaderMetadata::try_new(Arc::new(meta), Default::default())?;
    let mut pos = 4;
    let mut available = 0;
    let mut values = json!({});
    for (i, g) in groups.iter().enumerate() {
        let k = FIELDS
            .iter()
            .position(|s| g["field"] == *s)
            .context("unknown extras field")?;
        let bit = 1 << k;
        ensure!(bit > available, "invalid group order");
        available |= bit;
        let rg = md.metadata().row_group(i);
        ensure!(rg.num_rows() == 1 && rg.num_columns() == 1, "extra schema");
        let col = rg.column(0);
        let len = usize::try_from(col.compressed_size())?;
        ensure!(
            len > 0
                && g["start"] == pos
                && g["length"] == len
                && pos <= end
                && len <= end - pos
                && col.data_page_offset() == pos as i64
                && col.dictionary_page_offset().is_none()
                && col.num_values() == 1
                && col.uncompressed_size() >= 0
                && col.uncompressed_size() <= 128 * 1024 * 1024,
            "invalid extras range"
        );
        if verify_all && bit & mask == 0 {
            codec::checksum(g, &source(pos, len)?)?;
        } else if bit & mask != 0 {
            let b = source(pos, len)?;
            codec::checksum(g, &b)?;
            let group = Verified {
                size: n as u64,
                data: [(pos as u64, b)].into(),
            };
            let batch = Reader::new_with_metadata(group, md.clone())
                .with_row_groups(vec![i])
                .build()?
                .next()
                .context("empty group")??;
            let a = codec::array::<BinaryArray>(&batch, "payload").context("extra payload")?;
            ensure!(a.len() == 1 && !a.is_null(0), "invalid payload");
            let data: Value = serde_json::from_slice(a.value(0))?;
            validate(h, g, FIELDS[k], &data)?;
            if k == 1 || (k == 8 && available & 2 == 0) {
                ensure!(
                    header["notices"]
                        == source_credits(
                            data.as_array().context("places")?,
                            h["release"].as_str().context("release")?,
                            if k == 1 { 5 } else { 2 }
                        )?,
                    "incorrect Places credits"
                );
            }
            values[FIELDS[k]] = data;
        }
        pos += len;
    }
    ensure!(pos == end, "invalid extras length");
    if let (Some(points), Some(status)) = (
        values["places"].as_array(),
        values["operating_status"].as_array(),
    ) {
        ensure!(
            points.len() == status.len()
                && points
                    .iter()
                    .zip(status)
                    .all(|(a, b)| b.is_null() || (a[0] == b[0] && a[5] == b[2])),
            "mismatched place statuses"
        );
    }
    let notices: Vec<String> = if available & (2 | 256) != 0 {
        let list: Vec<String> = serde_json::from_value(header["notices"].clone())?;
        let release = h["release"].as_str().context("release")?;
        ensure!(
            list.first().is_some_and(
                |s| s == &format!("Overture Maps Foundation (release {}) - Places", release)
            ),
            "invalid Places release"
        );
        list
    } else {
        Vec::new()
    };
    Ok(Extras {
        notices,
        available,
        values,
        groups: header["groups"].clone(),
    })
}
