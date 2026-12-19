//! Every crate the Windows builds of the baker and the reader use at run time carries a
//! licence of the project's list (`licences.toml`). The crates are read from the lock files
//! offline: `cargo tree` gives the runtime crates (normal edges, no procedural macros) and
//! `cargo metadata` their licences, as `tools/package-native.ps1` reads them when it stages a
//! package.
use anyhow::{Context, Result, bail, ensure};
use citybake_devkit::repo;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::Path,
    process::{Command, Output},
};

const TARGET: &str = "x86_64-pc-windows-msvc";

fn allowed() -> Result<Vec<String>> {
    let licences: toml::Value = toml::from_str(&fs::read_to_string(repo().join("licences.toml"))?)?;
    Ok(licences["allowed"]
        .as_array()
        .context("allowed")?
        .iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect())
}

fn cargo(manifest: &Path, args: &[&str]) -> Result<Output> {
    Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args(args)
        .arg("--manifest-path")
        .arg(manifest)
        .args(["--locked", "--offline"])
        .output()
        .context("cargo is needed for the licence check")
}

/// Whether some choice of the licence expression is on the list: every part joined by
/// `AND` offers, among its `OR` or `/` choices, one of the allowed licences.
fn accepted(licence: &str, allowed: &[String]) -> bool {
    licence.split(" AND ").all(|part| {
        part.split(" OR ")
            .flat_map(|c| c.split('/'))
            .map(|c| c.trim_matches(|ch: char| ch == '(' || ch == ')' || ch.is_whitespace()))
            .any(|c| allowed.iter().any(|a| a == c))
    })
}

/// The runtime crates of a manifest with their licences, the workspace's own packages left
/// out, and the problems found: a crate without a licence in its metadata, or a licence none
/// of whose choices is on the list.
struct Check {
    crates: BTreeMap<(String, String), Option<String>>,
    problems: Vec<String>,
}

fn check(manifest: &Path, allowed: &[String]) -> Result<Check> {
    let meta = cargo(
        manifest,
        &[
            "metadata",
            "--format-version",
            "1",
            "--filter-platform",
            TARGET,
        ],
    )?;
    ensure!(
        meta.status.success(),
        "cargo metadata of {}: {}",
        manifest.display(),
        String::from_utf8_lossy(&meta.stderr)
    );
    let meta: Value = serde_json::from_slice(&meta.stdout)?;
    let members: BTreeSet<&str> = meta["workspace_members"]
        .as_array()
        .context("workspace_members")?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let mut own = BTreeSet::new();
    let mut licences = BTreeMap::new();
    for p in meta["packages"].as_array().context("packages")? {
        let key = (
            p["name"].as_str().context("name")?.to_owned(),
            p["version"].as_str().context("version")?.to_owned(),
        );
        if members.contains(p["id"].as_str().context("id")?) {
            own.insert(key);
        } else {
            licences.insert(key, p["license"].as_str().map(str::to_owned));
        }
    }
    let tree = cargo(
        manifest,
        &[
            "tree",
            "--target",
            TARGET,
            "--prefix",
            "none",
            "--edges",
            "normal,no-proc-macro",
            "--format",
            "{p}",
        ],
    )?;
    ensure!(
        tree.status.success(),
        "cargo tree of {}: {}",
        manifest.display(),
        String::from_utf8_lossy(&tree.stderr)
    );
    let mut crates = BTreeMap::new();
    let mut problems = vec![];
    for line in String::from_utf8(tree.stdout)?.lines() {
        let mut words = line.split_whitespace();
        let (Some(name), Some(version)) =
            (words.next(), words.next().and_then(|v| v.strip_prefix('v')))
        else {
            if line.trim().is_empty() {
                continue;
            }
            bail!("cannot read the crate of the line {line:?}");
        };
        let key = (name.to_owned(), version.to_owned());
        if own.contains(&key) || crates.contains_key(&key) {
            continue;
        }
        let licence = licences
            .get(&key)
            .with_context(|| format!("{name} {version} is not in the metadata"))?
            .clone();
        match &licence {
            None => problems.push(format!("{name} {version}: no licence in its metadata")),
            Some(l) if !accepted(l, allowed) => {
                problems.push(format!("{name} {version}: licence {l} is not allowed"));
            }
            Some(_) => {}
        }
        crates.insert(key, licence);
    }
    problems.sort();
    Ok(Check { crates, problems })
}

/// The baker's and the reader's runtime crates pass.
#[test]
fn runtime_crates_have_allowed_licences() -> Result<()> {
    let allowed = allowed()?;
    for manifest in ["Cargo.toml", "reader/Cargo.toml"] {
        let found = check(&repo().join(manifest), &allowed)?;
        assert!(
            found.problems.is_empty(),
            "{manifest}: {:?}",
            found.problems
        );
        assert!(
            found.crates.len() > 10,
            "{manifest}: {} crates",
            found.crates.len()
        );
        println!("{manifest}: {} runtime crates", found.crates.len());
    }
    // the image decoder's licence, MIT OR Apache-2.0, is accepted
    let baker = check(&repo().join("Cargo.toml"), &allowed)?;
    let png = baker
        .crates
        .iter()
        .find(|((name, _), _)| name == "png")
        .context("png is a runtime crate of the baker")?;
    assert_eq!(png.1.as_deref(), Some("MIT OR Apache-2.0"));
    Ok(())
}

/// A manifest whose runtime crates hold one under MPL-2.0 and one without a licence fails the
/// check, naming both; a crate offering MIT or MPL-2.0 passes.
#[test]
fn copyleft_and_unlicensed_crates_are_caught() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let package = |name: &str, licence: Option<&str>, deps: &str| -> Result<()> {
        let dir = tmp.path().join(name);
        fs::create_dir_all(dir.join("src"))?;
        fs::write(dir.join("src/lib.rs"), "")?;
        let licence = licence.map_or(String::new(), |l| format!("license = \"{l}\"\n"));
        fs::write(
            dir.join("Cargo.toml"),
            format!(
                "[package]\nname = \"{name}\"\nversion = \"0.1.0\"\nedition = \"2024\"\n{licence}\n[dependencies]\n{deps}"
            ),
        )?;
        Ok(())
    };
    package("copyleft", Some("MPL-2.0"), "")?;
    package("unlicensed", None, "")?;
    package("either", Some("MIT OR MPL-2.0"), "")?;
    package(
        "probe",
        Some("MIT"),
        "copyleft = { path = \"../copyleft\" }\nunlicensed = { path = \"../unlicensed\" }\neither = { path = \"../either\" }\n",
    )?;
    let manifest = tmp.path().join("probe/Cargo.toml");
    fs::write(
        &manifest,
        fs::read_to_string(&manifest)? + "\n[workspace]\n",
    )?;
    let lock = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args(["generate-lockfile", "--offline", "--manifest-path"])
        .arg(&manifest)
        .output()?;
    ensure!(
        lock.status.success(),
        "{}",
        String::from_utf8_lossy(&lock.stderr)
    );
    let found = check(&manifest, &allowed()?)?;
    assert_eq!(
        found.problems,
        [
            "copyleft 0.1.0: licence MPL-2.0 is not allowed",
            "unlicensed 0.1.0: no licence in its metadata",
        ]
    );
    assert_eq!(found.crates.len(), 3);
    Ok(())
}
