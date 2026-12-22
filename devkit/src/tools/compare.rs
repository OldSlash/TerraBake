//! `citybake-dev compare <folder A> <folder B>`: compare two folders of baked files, as
//! written on two systems or by two runs from the same fetch, area file and settings: every
//! file must be byte-identical, except the reports, which must be equal once the run's own
//! figures are left out.
//!
//! Both folders are walked recursively, so a whole `data/baked/` with its tile sets and grid
//! strips compares at once; files are matched by their path relative to the folder. For each
//! file in either folder: the SHA-256 of both. A report (`report.json` of a set,
//! `*.report.json` beside a file) is compared as JSON without `steps_seconds`,
//! `total_seconds`, `memory` and `placement_error_m` at any depth (the run's times, memory
//! peaks and the geodesic check of span boundaries, which uses the system's math library) and
//! without the estimate's `workers`, `peak_bytes` and `seconds`, which follow the workers.
//! For the first city or terrain file that differs, the first line of the two canonical dumps
//! (the native baker's `dump`) that differs is printed. Exits 0 when everything is equal, 1
//! otherwise.
use super::py_path;
use anyhow::{Context, Result, anyhow};
use citybake_native::{Args, run};
use clap::Parser;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    ffi::OsString,
    path::{Path, PathBuf},
    process::ExitCode,
    sync::atomic::AtomicBool,
};

/// The keys of a report that hold the run's own figures.
pub const LEFT_OUT: [&str; 7] = [
    "steps_seconds",
    "total_seconds",
    "memory",
    "placement_error_m",
    "workers",
    "peak_bytes",
    "seconds",
];

/// A report's JSON without the keys of LEFT_OUT, at any depth.
pub fn without_run_figures(v: &Value) -> Value {
    match v {
        Value::Object(o) => Value::Object(
            o.iter()
                .filter(|(k, _)| !LEFT_OUT.contains(&k.as_str()))
                .map(|(k, x)| (k.clone(), without_run_figures(x)))
                .collect(),
        ),
        Value::Array(a) => Value::Array(a.iter().map(without_run_figures).collect()),
        other => other.clone(),
    }
}

/// Two JSON values equal as Python compares what `json.loads` gives: numbers by value.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => {
            match (x.as_i64(), y.as_i64(), x.as_u64(), y.as_u64()) {
                (Some(p), Some(q), _, _) => p == q,
                (_, _, Some(p), Some(q)) => p == q,
                _ => x.as_f64() == y.as_f64(),
            }
        }
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(p, q)| same(p, q))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, p)| y.get(k).is_some_and(|q| same(p, q)))
        }
        _ => a == b,
    }
}

fn is_report(name: &str) -> bool {
    name == "report.json" || name.ends_with(".report.json")
}

fn is_dumped(name: &str) -> bool {
    name.ends_with(".city.parquet") || name.ends_with(".terrain.parquet")
}

/// The canonical dump of a city or terrain file, as `citybake dump` prints it.
fn dump(path: &Path) -> Result<String> {
    let args = Args::try_parse_from([
        OsString::from("citybake"),
        OsString::from("dump"),
        path.as_os_str().to_owned(),
    ])
    .map_err(|e| anyhow!("{e}"))?;
    let bytes = run(&args, &AtomicBool::new(false)).map_err(|e| anyhow!("{e:#}"))?;
    Ok(String::from_utf8(bytes)?)
}

/// The first line of the canonical dumps of two city or terrain files that differs.
pub fn first_dump_difference(a: &Path, b: &Path) -> Result<Option<String>> {
    let (da, db) = (dump(a)?, dump(b)?);
    let (la, lb): (Vec<&str>, Vec<&str>) = (da.lines().collect(), db.lines().collect());
    for (n, (x, y)) in la.iter().zip(&lb).enumerate() {
        if x != y {
            return Ok(Some(format!("line {}:\n  {x}\n  {y}", n + 1)));
        }
    }
    if la.len() != lb.len() {
        return Ok(Some(format!(
            "the dumps have {} and {} lines",
            la.len(),
            lb.len()
        )));
    }
    Ok(None)
}

/// Every file under a folder, as a path relative to it with forward slashes.
fn files_of(folder: &Path) -> Result<BTreeSet<String>> {
    let mut out = BTreeSet::new();
    let mut pending = vec![folder.to_path_buf()];
    while let Some(dir) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries {
            let p = entry?.path();
            if p.is_dir() {
                pending.push(p);
            } else if p.is_file() {
                let rel = p
                    .strip_prefix(folder)
                    .context("a file outside its folder")?;
                let parts: Vec<String> = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect();
                out.insert(parts.join("/"));
            }
        }
    }
    Ok(out)
}

fn sha256(path: &Path) -> Result<String> {
    let mut digest = Sha256::new();
    std::io::copy(&mut std::fs::File::open(path)?, &mut digest)?;
    Ok(format!("{:x}", digest.finalize()))
}

fn report(path: &Path) -> Result<Value> {
    let text = std::fs::read_to_string(path)?;
    let v: Value = serde_json::from_str(&text).with_context(|| py_path(path))?;
    Ok(without_run_figures(&v))
}

/// Every difference between the two folders, one message each; empty when equal.
pub fn compare(folder_a: &Path, folder_b: &Path) -> Result<Vec<String>> {
    let mut names = files_of(folder_a)?;
    names.extend(files_of(folder_b)?);
    let mut problems = vec![];
    let mut dumped = false;
    for name in names {
        let (a, b) = (folder_a.join(&name), folder_b.join(&name));
        if !a.is_file() || !b.is_file() {
            let holder = if a.is_file() { folder_a } else { folder_b };
            problems.push(format!("{name}: only in {}", py_path(holder)));
            continue;
        }
        let file_name = name.rsplit('/').next().unwrap_or(&name);
        if is_report(file_name) {
            if !same(&report(&a)?, &report(&b)?) {
                problems.push(format!(
                    "{name}: the reports differ beyond the run's own figures"
                ));
            }
            continue;
        }
        let (hash_a, hash_b) = (sha256(&a)?, sha256(&b)?);
        if hash_a == hash_b {
            continue;
        }
        let mut message = format!("{name}: SHA-256 {hash_a} and {hash_b}");
        if !dumped && is_dumped(file_name) {
            dumped = true;
            match first_dump_difference(&a, &b) {
                Err(e) => message += &format!("; the dumps cannot be compared: {e:#}"),
                Ok(Some(at)) => message += &format!("; first difference of the dumps at {at}"),
                Ok(None) => {}
            }
        }
        problems.push(message);
    }
    Ok(problems)
}

pub fn main(args: &[OsString]) -> Result<ExitCode> {
    let [a, b] = args else {
        eprintln!("usage: citybake-dev compare <folder A> <folder B>");
        return Ok(ExitCode::from(2));
    };
    let problems = compare(&PathBuf::from(a), &PathBuf::from(b))?;
    for p in &problems {
        println!("{p}");
    }
    if problems.is_empty() {
        println!("equal");
        Ok(ExitCode::SUCCESS)
    } else {
        println!("{} difference(s)", problems.len());
        Ok(ExitCode::from(1))
    }
}
