//! Check a selected manifest before resolving any data under that ID.
use crate::{Value, extras};
use anyhow::{Result, ensure};
use serde_json::json;
use std::path::{Path, PathBuf};

pub struct Snapshot {
    pub root: PathBuf,
    pub id: String,
    pub fields: u32,
}

fn parse(data: &[u8], id: &str) -> Result<u32> {
    ensure!(
        !id.is_empty()
            && id.len() <= 96
            && id.as_bytes()[0].is_ascii_alphanumeric()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'),
        "invalid dataset ID"
    );
    let m: Value = serde_json::from_slice(data)?;
    ensure!(
        m["id"] == id
            && m["version"] == 1
            && m["citymap"] == 0
            && m["required"] == json!(["citymap-v0"])
            && m["release"].is_string()
            && m["grid"].is_object()
            && m["optional"].is_array(),
        "incompatible dataset or required capability"
    );
    Ok(extras::FIELDS.iter().enumerate().fold(0, |mask, (i, k)| {
        if m["optional"].as_array().unwrap().iter().any(|v| v == k) {
            mask | (1 << i)
        } else {
            mask
        }
    }))
}

pub fn pin(root: &Path, id: &str) -> Result<Snapshot> {
    ensure!(
        id.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            && !id.is_empty(),
        "invalid dataset ID"
    );
    let root = root.join(id);
    let fields = parse(&std::fs::read(root.join("manifest.json"))?, id)?;
    Ok(Snapshot {
        root,
        id: id.to_owned(),
        fields,
    })
}

/// # Safety
/// Both spans must point to readable bytes until this function returns.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn wm_snapshot(data: *const u8, len: usize, id: *const u8, n: usize) -> i32 {
    if data.is_null() || id.is_null() || len > 1024 * 1024 || n > 96 {
        return -1;
    }
    // SAFETY: Input spans are read only during the call.
    let (data, id) = unsafe {
        (
            std::slice::from_raw_parts(data, len),
            std::slice::from_raw_parts(id, n),
        )
    };
    std::str::from_utf8(id)
        .ok()
        .and_then(|s| parse(data, s).ok())
        .map_or(-1, |v| v as i32)
}

#[test]
fn optional_future_fields_are_skipped() {
    let mut m = json!({"id":"one","version":1,"citymap":0,"required":["citymap-v0"],"optional":["places","future"],"release":"r","grid":{}});
    assert_eq!(parse(m.to_string().as_bytes(), "one").unwrap(), 2);
    assert!(parse(m.to_string().as_bytes(), "two").is_err());
    m["required"] = json!(["future"]);
    assert!(parse(m.to_string().as_bytes(), "one").is_err());
}
