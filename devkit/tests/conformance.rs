//! The two readers agree: the baker's reader and the browser's (`viewer/tools/dump.mjs` under
//! Node) dump every golden file alike and refuse every damaged one; the viewer's merge of a
//! baked set (`viewer/tiles.js`) gives the lines, buildings and points of its joined file; every
//! library in `viewer/vendor/` has its licence and a record of its source under an allowed
//! licence.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    path::Path,
    process::{Command, Output},
};
use terrabake_devkit::{case::native, cases, repo, runner};

fn node(args: &[&str]) -> Result<Output> {
    Command::new("node")
        .arg(repo().join("viewer/tools/dump.mjs"))
        .args(args)
        .output()
        .context("node is needed for the browser reader's dump")
}

fn files(folder: &str, suffix: &str) -> Result<Vec<std::path::PathBuf>> {
    let mut out: Vec<_> = fs::read_dir(repo().join(folder))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.to_string_lossy().ends_with(suffix))
        .collect();
    out.sort();
    Ok(out)
}

/// Every golden city and terrain file: the baker's dump and the browser's dump are equal, and
/// equal to the dump written by hand beside the file.
#[test]
fn golden_files_dump_alike() -> Result<()> {
    let mut checked = 0;
    for suffix in [".city.parquet", ".terrain.parquet"] {
        for p in files("testdata/golden", suffix)?
            .into_iter()
            .chain(files("testdata/reader", suffix)?)
        {
            let path = p.to_string_lossy().into_owned();
            let ours = String::from_utf8(native(["dump", path.as_str()])?)?;
            let js = node(&[&path])?;
            ensure!(
                js.status.success(),
                "{path}: {}",
                String::from_utf8_lossy(&js.stderr)
            );
            assert_eq!(
                ours,
                String::from_utf8(js.stdout)?,
                "{path}: the two dumps differ"
            );
            let stem = path.trim_end_matches(".parquet").trim_end_matches(".city");
            let by_hand = Path::new(&format!("{stem}.dump")).to_path_buf();
            if by_hand.is_file() {
                assert_eq!(
                    ours,
                    fs::read_to_string(&by_hand)?,
                    "{path}: not the dump written by hand"
                );
            }
            checked += 1;
        }
    }
    assert!(checked >= 29, "{checked} files");
    Ok(())
}

/// Every damaged file: both readers refuse it.
#[test]
fn damaged_files_refused_by_both() -> Result<()> {
    let damaged = files("testdata/damaged", ".city.parquet")?;
    assert_eq!(damaged.len(), 36);
    for p in damaged {
        let path = p.to_string_lossy().into_owned();
        assert!(
            native(["dump", path.as_str()]).is_err(),
            "{path}: the baker's reader read it"
        );
        assert!(
            !node(&[&path])?.status.success(),
            "{path}: the browser's reader read it"
        );
    }
    Ok(())
}

/// The viewer's merged dump, per layer name.
fn merged(path: &Path) -> Result<BTreeMap<String, String>> {
    let out = node(&["--merged", &path.to_string_lossy()])?;
    ensure!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let text = String::from_utf8(out.stdout)?;
    let mut layers: BTreeMap<String, Vec<&str>> = BTreeMap::new();
    let mut current: Option<String> = None;
    for line in text.lines().skip(1) {
        if let Some(rest) = line.strip_prefix("layer ") {
            current = rest.split_whitespace().next().map(str::to_owned);
        }
        layers
            .entry(current.clone().context("a line before a layer")?)
            .or_default()
            .push(line);
    }
    Ok(layers.into_iter().map(|(k, v)| (k, v.join("\n"))).collect())
}

/// A baked set of tiles merged by the viewer gives the lines, buildings and points of its
/// joined file; polygons stay in pieces, as the viewer draws them.
#[test]
fn merged_set_equals_the_join() -> Result<()> {
    let case = runner::run(&cases::named("point-1000")?)?;
    let folder = case.path("baked/tiles");
    let set = merged(&folder.join("synthetic/set.json"))?;
    let joined = merged(&folder.join("synthetic.city.parquet"))?;
    for name in [
        "buildings",
        "segments",
        "water_lines",
        "trees",
        "walls",
        "road_points",
    ] {
        assert_eq!(set.get(name), joined.get(name), "layer {name}");
    }
    assert!(joined.contains_key("segments"));
    Ok(())
}

/// The problems of a vendored library's folder: no licence file, no `source.json`, a field of
/// it missing, a licence not on the project's list.
fn vendor_problems(folder: &Path, allowed: &[String]) -> Result<Vec<String>> {
    let name = folder.file_name().unwrap().to_string_lossy().into_owned();
    let mut found = vec![];
    let licence = fs::read_dir(folder)?.filter_map(|e| e.ok()).any(|e| {
        e.file_name()
            .to_string_lossy()
            .to_uppercase()
            .starts_with("LICEN")
    });
    if !licence {
        found.push(format!("{name}: no licence file"));
    }
    let record = folder.join("source.json");
    if !record.is_file() {
        found.push(format!("{name}: no source.json"));
        return Ok(found);
    }
    let data: Value = serde_json::from_str(&fs::read_to_string(record)?)?;
    for key in ["name", "version", "license", "source"] {
        if data[key].as_str().is_none_or(str::is_empty) {
            found.push(format!("{name}: source.json has no {key}"));
        }
    }
    if let Some(l) = data["license"].as_str()
        && !l.is_empty()
        && !allowed.iter().any(|a| a == l)
    {
        found.push(format!("{name}: licence {l} is not allowed"));
    }
    Ok(found)
}

#[test]
fn vendored_libraries_have_licence_and_record() -> Result<()> {
    let licences: toml::Value = toml::from_str(&fs::read_to_string(repo().join("licences.toml"))?)?;
    let allowed: Vec<String> = licences["allowed"]
        .as_array()
        .context("allowed")?
        .iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    let folders: Vec<_> = fs::read_dir(repo().join("viewer/vendor"))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_dir())
        .collect();
    assert!(!folders.is_empty());
    let mut problems = vec![];
    for f in &folders {
        problems.extend(vendor_problems(f, &allowed)?);
    }
    assert!(problems.is_empty(), "{problems:?}");
    // the check finds a folder without licence and a licence not allowed
    let tmp = tempfile::tempdir()?;
    let lib = tmp.path().join("lib");
    fs::create_dir(&lib)?;
    fs::write(
        lib.join("source.json"),
        r#"{"name": "lib", "version": "1", "license": "MIT", "source": "x"}"#,
    )?;
    assert_eq!(vendor_problems(&lib, &allowed)?, ["lib: no licence file"]);
    fs::write(lib.join("LICENSE"), "text")?;
    for licence in ["MPL-2.0", "GPL-3.0"] {
        fs::write(
            lib.join("source.json"),
            format!(r#"{{"name": "lib", "version": "1", "license": "{licence}", "source": "x"}}"#),
        )?;
        assert_eq!(
            vendor_problems(&lib, &allowed)?,
            [format!("lib: licence {licence} is not allowed")]
        );
    }
    Ok(())
}
