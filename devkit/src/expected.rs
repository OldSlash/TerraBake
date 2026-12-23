//! Expected outputs of the bake cases: per relative path the SHA-256 of every file a case
//! writes, and its reports as JSON without the run's own figures (`steps_seconds`,
//! `total_seconds`, `memory`, `placement_error_m` at any depth). Kept in
//! `testdata/expected/<case>.json`; `TERRABAKE_RECORD=1` writes them again.
use crate::files::hashes;
use anyhow::{Context, Result, bail};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};

/// The fields of a report that are the run's own figures.
pub const RUN_FIGURES: [&str; 4] = [
    "steps_seconds",
    "total_seconds",
    "memory",
    "placement_error_m",
];

/// A report's JSON without the run's own figures, at any depth.
pub fn normalized(v: &Value) -> Value {
    match v {
        Value::Object(m) => Value::Object(
            m.iter()
                .filter(|(k, _)| !RUN_FIGURES.contains(&k.as_str()))
                .map(|(k, x)| (k.clone(), normalized(x)))
                .collect(),
        ),
        Value::Array(a) => Value::Array(a.iter().map(normalized).collect()),
        x => x.clone(),
    }
}

/// Whether a file is a report: `report.json` or `<name>.report.json`.
pub fn is_report(path: &str) -> bool {
    path.rsplit('/')
        .next()
        .is_some_and(|n| n == "report.json" || n.ends_with(".report.json"))
}

/// What a folder holds: the SHA-256 of every file but the reports, and the reports, their
/// text with `root` written as `@` (a case's own folder) and normalized.
#[derive(Debug, PartialEq)]
pub struct Outputs {
    pub files: BTreeMap<String, String>,
    pub reports: BTreeMap<String, Value>,
}

impl Outputs {
    pub fn of(folder: &Path, root: &Path) -> Result<Self> {
        let mut files = BTreeMap::new();
        let mut reports = BTreeMap::new();
        for (path, digest) in hashes(folder)? {
            if is_report(&path) {
                let mut text = fs::read_to_string(folder.join(&path))?;
                for form in root_forms(root) {
                    text = text.replace(&form, "@");
                }
                text = local_servers(&text);
                let v: Value =
                    serde_json::from_str(&text).with_context(|| format!("report {path}"))?;
                reports.insert(path, normalized(&v));
            } else {
                files.insert(path, digest);
            }
        }
        Ok(Self { files, reports })
    }

    fn to_json(&self) -> Value {
        json!({"files": self.files, "reports": self.reports})
    }

    fn from_json(v: &Value) -> Result<Self> {
        Ok(Self {
            files: serde_json::from_value(v["files"].clone())?,
            reports: serde_json::from_value(v["reports"].clone())?,
        })
    }

    /// The first difference from `expected`, named by its path, or None.
    pub fn difference(&self, expected: &Outputs) -> Option<String> {
        let paths: std::collections::BTreeSet<&String> = self
            .files
            .keys()
            .chain(expected.files.keys())
            .chain(self.reports.keys())
            .chain(expected.reports.keys())
            .collect();
        for p in paths {
            let got = self
                .files
                .get(p)
                .map(|h| json!(h))
                .or(self.reports.get(p).cloned());
            let want = expected
                .files
                .get(p)
                .map(|h| json!(h))
                .or(expected.reports.get(p).cloned());
            match (got, want) {
                (Some(_), None) => return Some(format!("{p} is written but not expected")),
                (None, Some(_)) => return Some(format!("{p} is expected but not written")),
                (Some(a), Some(b)) if a != b => {
                    let detail = if self.reports.contains_key(p) {
                        first_field(&a, &b, "").unwrap_or_default()
                    } else {
                        String::new()
                    };
                    return Some(format!("{p} differs{detail}"));
                }
                _ => {}
            }
        }
        None
    }
}

/// The first field where two JSON values differ, as ` at <path>: <a> | <b>`.
fn first_field(a: &Value, b: &Value, at: &str) -> Option<String> {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            let keys: std::collections::BTreeSet<&String> = x.keys().chain(y.keys()).collect();
            keys.into_iter().find_map(|k| {
                first_field(
                    x.get(k).unwrap_or(&Value::Null),
                    y.get(k).unwrap_or(&Value::Null),
                    &format!("{at}.{k}"),
                )
            })
        }
        (Value::Array(x), Value::Array(y)) if x.len() == y.len() => x
            .iter()
            .zip(y)
            .enumerate()
            .find_map(|(n, (p, q))| first_field(p, q, &format!("{at}[{n}]"))),
        _ if a == b => None,
        _ => Some(format!(" at {at}: {a} | {b}")),
    }
}

/// The forms a folder's path takes in a report: as written, with forward slashes, and as
/// JSON text writes each.
fn root_forms(root: &Path) -> Vec<String> {
    let plain = root.to_string_lossy().into_owned();
    let mut forms = vec![];
    for p in [plain.clone(), plain.replace('\\', "/")] {
        forms.push(json!(p).to_string().trim_matches('"').to_owned());
        forms.push(p);
    }
    forms.sort_by_key(|f| std::cmp::Reverse(f.len()));
    forms.dedup();
    forms
}

/// The text with every address of a local test server (`http://127.0.0.1:<port>`, its port
/// chosen anew on each run) written as `@server`.
fn local_servers(text: &str) -> String {
    const BASE: &str = "http://127.0.0.1:";
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(BASE) {
        out.push_str(&rest[..at]);
        out.push_str("@server");
        let after = &rest[at + BASE.len()..];
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        rest = &after[digits..];
    }
    out.push_str(rest);
    out
}

/// The folder of the expected outputs.
pub fn folder() -> PathBuf {
    crate::repo().join("testdata").join("expected")
}

/// Whether the tests record the expected outputs instead of checking them.
pub fn recording() -> bool {
    std::env::var("TERRABAKE_RECORD").is_ok_and(|v| v == "1")
}

/// Check what `folder` holds against the expected outputs of `case` in `expected`, or record
/// them there when recording; `root` is the case's own folder, written `@` in reports.
pub fn check_in(expected: &Path, case: &str, folder: &Path, root: &Path) -> Result<()> {
    if recording() {
        return record_in(expected, case, folder, root);
    }
    let got = Outputs::of(folder, root)?;
    let path = expected.join(format!("{case}.json"));
    let want = Outputs::from_json(
        &serde_json::from_str(
            &fs::read_to_string(&path)
                .with_context(|| format!("case {case}: no expected outputs {}", path.display()))?,
        )
        .with_context(|| path.display().to_string())?,
    )?;
    if let Some(d) = got.difference(&want) {
        bail!("case {case}: {d} (record again with TERRABAKE_RECORD=1 if the change is intended)");
    }
    Ok(())
}

/// Record what `folder` holds as the expected outputs of `case` in `expected`.
pub fn record_in(expected: &Path, case: &str, folder: &Path, root: &Path) -> Result<()> {
    let got = Outputs::of(folder, root)?;
    fs::create_dir_all(expected)?;
    let mut text = serde_json::to_string_pretty(&got.to_json())?;
    text.push('\n');
    fs::write(expected.join(format!("{case}.json")), text)?;
    Ok(())
}

/// `check_in` against `testdata/expected/`.
pub fn check(case: &str, folder: &Path, root: &Path) -> Result<()> {
    check_in(&self::folder(), case, folder, root)
}

/// Whether two folders hold the same files (reports aside) by SHA-256; the first path that
/// differs otherwise.
pub fn same_files(a: &Path, b: &Path) -> Result<Option<String>> {
    let (x, y) = (hashes(a)?, hashes(b)?);
    let keys: std::collections::BTreeSet<&String> = x.keys().chain(y.keys()).collect();
    Ok(keys
        .into_iter()
        .filter(|k| !is_report(k))
        .find(|k| x.get(*k) != y.get(*k))
        .cloned())
}
