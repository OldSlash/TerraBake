//! Check a selected manifest before resolving any data under that ID.
use crate::{Q, Selection, Value, extras, num, select::read_with_header};
use anyhow::{Context, Result, ensure};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

pub struct Snapshot {
    pub root: PathBuf,
    pub id: String,
    pub fields: u32,
    grid: Value,
    release: String,
    settings: Value,
    verify_tiles: bool,
}

pub fn validate_id(id: &str) -> Result<()> {
    ensure!(
        !id.is_empty()
            && id.len() <= 96
            && id.as_bytes()[0].is_ascii_alphanumeric()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'),
        "invalid dataset ID"
    );
    Ok(())
}

pub(crate) fn parse(data: &[u8], root: &Path) -> Result<Snapshot> {
    let id = root
        .file_name()
        .and_then(|s| s.to_str())
        .context("invalid dataset path")?;
    validate_id(id)?;
    let mut m: Value = serde_json::from_slice(data)?;
    ensure!(
        m["id"] == id
            && m["version"] == 1
            && m["citymap"] == 0
            && m["required"] == json!(["citymap-v0"])
            && m["release"].as_str().is_some_and(|v| !v.is_empty())
            && m["settings"].is_object()
            && m["optional"].is_array(),
        "incompatible dataset or required capability"
    );
    let grid = &m["grid"];
    let tiles = &m["settings"]["tiles"];
    ensure!(
        (grid["mode"] == "grid" || grid["mode"] == "point")
            && grid["mode"] == tiles["mode"]
            && num(&grid["size_m"])? > 0.
            && grid["size_m"] == tiles["size_m"]
            && num(&grid["unit_m"])? > 0.
            && grid["unit_m"] == m["settings"]["unit_m"],
        "inconsistent snapshot grid"
    );
    if grid["mode"] == "point" {
        let anchor: [f64; 2] = serde_json::from_value(grid["anchor"].clone())?;
        ensure!(
            grid["system"] == system(anchor),
            "inconsistent point projection"
        );
    }
    let fields = extras::FIELDS.iter().enumerate().fold(0, |mask, (i, k)| {
        if m["optional"].as_array().unwrap().iter().any(|v| v == k) {
            mask | (1 << i)
        } else {
            mask
        }
    });
    // The publisher appends these envelope options to the city settings.
    let mut settings = m["settings"].take();
    for k in ["tiles", "extras", "output"] {
        settings.as_object_mut().unwrap().remove(k);
    }
    Ok(Snapshot {
        root: root.to_owned(),
        id: id.to_owned(),
        fields,
        grid: m["grid"].take(),
        release: m["release"].as_str().unwrap().to_owned(),
        settings,
        verify_tiles: true,
    })
}

fn system([lon, lat]: [f64; 2]) -> Value {
    json!({"projection":"transverse-mercator","ellipsoid":"WGS84","scale_factor":1.0,
        "longitude_of_origin":lon,"latitude_of_origin":lat})
}

impl Snapshot {
    /// For trusted local files only. Format, CRC and companion checks still run.
    pub fn with_tile_verification(mut self, enabled: bool) -> Self {
        self.verify_tiles = enabled;
        self
    }

    fn check(&self, h: &Value, strip: Option<i32>, [i, j]: Q) -> Result<()> {
        let tile = &h["tile"];
        ensure!(
            tile["mode"] == self.grid["mode"]
                && tile["i"] == i
                && tile["j"] == j
                && tile["size_m"] == self.grid["size_m"]
                && h["unit_m"] == self.grid["unit_m"],
            "snapshot tile address or dimensions mismatch"
        );
        if let Some(k) = strip {
            ensure!(
                self.grid["mode"] == "grid"
                    && tile["strip"] == k
                    && h["system"] == system([f64::from(k) + 0.5, 0.]),
                "snapshot strip mismatch"
            );
        } else {
            ensure!(
                self.grid["mode"] == "point"
                    && tile.get("strip").is_none()
                    && h["system"] == self.grid["system"],
                "snapshot point projection mismatch"
            );
        }
        ensure!(h["release"] == self.release, "snapshot release mismatch");
        ensure!(
            h["settings"] == self.settings,
            "snapshot city settings mismatch"
        );
        Ok(())
    }

    /// Read only requested groups, checking the header of that same selection.
    pub fn read(
        &self,
        strip: Option<i32>,
        address: Q,
        layers: u32,
        fields: u32,
        cancel: &AtomicBool,
    ) -> Result<(Selection, Option<extras::Extras>)> {
        ensure!(fields & !extras::ALL == 0, "invalid extra selector");
        ensure!(
            strip.is_some() == (self.grid["mode"] == "grid"),
            "snapshot grid mode mismatch"
        );
        let dir = strip.map_or_else(|| "tiles".to_owned(), |k| k.to_string());
        let [i, j] = address;
        let stem = self.root.join(dir).join(format!("{i}_{j}"));
        let city = read_with_header(
            &stem.with_extension("city.parquet"),
            layers,
            cancel,
            |header| {
                if self.verify_tiles {
                    self.check(header, strip, address)
                        .with_context(|| format!("snapshot {} tile {i}_{j}", self.id))?;
                }
                Ok(())
            },
        )?;
        let more = if fields & self.fields != 0 {
            let extra = extras::file(&city.header, &stem.with_extension("extras.parquet"), fields)?;
            ensure!(
                extra.available == self.fields,
                "snapshot optional fields mismatch"
            );
            Some(extra)
        } else {
            None
        };
        Ok((city, more))
    }
}

pub fn pin(root: &Path, id: &str) -> Result<Snapshot> {
    validate_id(id)?;
    let root = root.join(id);
    parse(&std::fs::read(root.join("manifest.json"))?, &root)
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
        .filter(|s| validate_id(s).is_ok())
        .and_then(|s| parse(data, Path::new(s)).ok())
        .map_or(-1, |v| v.fields as i32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest() -> Value {
        json!({"id":"one","version":1,"citymap":0,"required":["citymap-v0"],
            "optional":["places","future"],"release":"r",
            "grid":{"mode":"grid","unit_m":0.1,"size_m":1000.0},
            "settings":{"unit_m":0.1,"tiles":{"mode":"grid","size_m":1000.0},"output":{},"extras":{}}})
    }

    #[test]
    fn handle_owns_manifest_and_rejects_stale_ids() {
        use crate::abi::{wm_snapshot_open, wm_snapshot_read, wm_snapshot_release};
        let mut data = manifest().to_string().into_bytes();
        let open = |flags, fields: &mut u32| {
            // SAFETY: Both strings and output live for the whole call.
            unsafe {
                wm_snapshot_open(b"one".as_ptr(), 3, data.as_ptr(), data.len(), flags, fields)
            }
        };
        let mut fields = 0;
        assert_eq!(open(2, &mut fields), 0);
        let handle = open(0, &mut fields);
        assert_ne!(handle, 0);
        assert_eq!(fields, 2);
        data.fill(0);
        assert_eq!(wm_snapshot_release(handle), 1);
        assert_eq!(wm_snapshot_release(handle), -1);
        assert_eq!(wm_snapshot_read(handle, 1, 0, 0, 0, 0, 0, None, 0), 0);
    }

    #[test]
    fn optional_future_fields_are_skipped() {
        let mut m = manifest();
        assert_eq!(
            parse(m.to_string().as_bytes(), Path::new("one"))
                .unwrap()
                .fields,
            2
        );
        assert!(parse(m.to_string().as_bytes(), Path::new("two")).is_err());
        m["required"] = json!(["future"]);
        assert!(parse(m.to_string().as_bytes(), Path::new("one")).is_err());
    }

    #[test]
    fn check_grid_identity() -> Result<()> {
        let s = parse(manifest().to_string().as_bytes(), Path::new("one"))?;
        let h = json!({"tile":{"mode":"grid","strip":-7,"i":1,"j":-2,"size_m":1000.0},
            "system":system([-6.5,0.]),"unit_m":0.1,"release":"r","settings":{"unit_m":0.1}});
        s.check(&h, Some(-7), [1, -2])?;
        assert!(s.check(&h, None, [1, -2]).is_err());
        assert!(s.check(&h, Some(-6), [1, -2]).is_err());
        for key in ["unit_m", "release", "settings", "system"] {
            let mut bad = h.clone();
            bad[key] = Value::Null;
            assert!(s.check(&bad, Some(-7), [1, -2]).is_err());
        }
        Ok(())
    }
}
