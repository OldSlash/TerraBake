//! Settings and area files of the synthetic cases.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};

/// A value as Python's `json.dumps` writes it, which TOML reads as the same value.
pub fn py_json(v: &Value) -> Result<String> {
    terrabake_native::dev::canonical_header(v)
}

/// The settings file `source` with the given (table, key, value) replaced, written to `path`:
/// every key must be in the file.
pub fn replaced_settings(
    source: &Path,
    path: &Path,
    changes: &[(&str, &str, Value)],
) -> Result<PathBuf> {
    let text = fs::read_to_string(source).with_context(|| source.display().to_string())?;
    let mut out = vec![];
    let mut table = String::new();
    let mut used = vec![false; changes.len()];
    for line in text.lines() {
        let stripped = line.trim();
        let mut line = line.to_owned();
        if stripped.starts_with('[') {
            table = stripped.trim_matches(|c| c == '[' || c == ']').to_owned();
        } else if let Some((key, _)) = stripped.split_once('=')
            && !stripped.starts_with('#')
        {
            let key = key.trim();
            if let Some(n) = changes
                .iter()
                .position(|(t, k, _)| *t == table && *k == key)
            {
                line = format!("{key} = {}", py_json(&changes[n].2)?);
                used[n] = true;
            }
        }
        out.push(line);
    }
    if let Some(n) = used.iter().position(|u| !u) {
        anyhow::bail!(
            "no key {}.{} in {}",
            changes[n].0,
            changes[n].1,
            source.display()
        );
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, out.join("\n") + "\n")?;
    Ok(path.to_path_buf())
}

/// The text of the settings file `source` with the given (table, key, value) replaced, the
/// lines `insert` (table, line) put after their table's header and `tail` appended.
pub fn settings_text(
    source: &Path,
    changes: &[(&str, &str, Value)],
    insert: &[(&str, &str)],
    tail: &str,
) -> Result<String> {
    let tmp = tempfile::tempdir()?;
    let path = replaced_settings(source, &tmp.path().join("s.toml"), changes)?;
    let mut out = String::new();
    for line in fs::read_to_string(path)?.lines() {
        out.push_str(line);
        out.push('\n');
        let header = line.trim();
        for (table, extra) in insert {
            if header == format!("[{table}]") {
                out.push_str(extra);
                out.push('\n');
            }
        }
    }
    out.push_str(tail);
    Ok(out)
}

/// The shipped `bake.toml` with the given keys of its tables replaced, as a file.
pub fn bake_file(root: &Path, path: &Path, changes: &[(&str, &str, Value)]) -> Result<PathBuf> {
    replaced_settings(&root.join("bake.toml"), path, changes)
}

/// An area file `<folder>/<key>.toml`: its name, then `text`.
pub fn write_area(folder: &Path, key: &str, text: &str) -> Result<PathBuf> {
    fs::create_dir_all(folder)?;
    fs::write(
        folder.join(format!("{key}.toml")),
        format!("name = \"{key}\"\n{text}"),
    )?;
    Ok(folder.to_path_buf())
}

/// The text of an area by its anchor and size.
pub fn anchor_text(anchor: [f64; 2], size_m: f64) -> Result<String> {
    Ok(format!(
        "anchor = {}\nsize_m = [{size_m}, {size_m}]\n",
        py_json(&serde_json::json!(anchor))?
    ))
}

/// Append `text` to a file.
pub fn append(path: &Path, text: &str) -> Result<()> {
    let mut old = fs::read_to_string(path)?;
    old.push_str(text);
    fs::write(path, old)?;
    Ok(())
}

/// The relative path and SHA-256 of every file under a folder.
pub fn hashes(folder: &Path) -> Result<std::collections::BTreeMap<String, String>> {
    use sha2::{Digest, Sha256};
    ensure!(folder.exists(), "no folder {}", folder.display());
    let mut out = std::collections::BTreeMap::new();
    let mut stack = vec![folder.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir)? {
            let p = entry?.path();
            if p.is_dir() {
                stack.push(p);
            } else {
                let rel = p.strip_prefix(folder)?.to_string_lossy().replace('\\', "/");
                let digest = Sha256::digest(fs::read(&p)?);
                out.insert(rel, digest.iter().map(|b| format!("{b:02x}")).collect());
            }
        }
    }
    Ok(out)
}
