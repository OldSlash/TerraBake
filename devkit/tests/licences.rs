//! Every crate the Windows builds of the baker, the reader and the GLB export and the browser
//! build of the baker use at run time carries a licence of the project's list (`licences.toml`).
//! The crates are read from the lock files offline: `cargo tree` gives the runtime crates (normal
//! edges, no procedural macros) and `cargo metadata` their licences, as
//! `tools/package-native.ps1` reads them when it stages a package.
use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
};
use terrabake_devkit::repo;

const WINDOWS: &str = "x86_64-pc-windows-msvc";
const BROWSER: &str = "wasm32-wasip1";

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

fn check(manifest: &Path, target: &str, allowed: &[String]) -> Result<Check> {
    let meta = cargo(
        manifest,
        &[
            "metadata",
            "--format-version",
            "1",
            "--filter-platform",
            target,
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
            target,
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

/// The baker's manifest and lock file in `folder` as the browser build uses them: without the
/// table of the dependencies it leaves out. For the whole manifest Cargo asks for the crates
/// these would have in a browser too, which no build needs.
fn browser_manifest(folder: &Path) -> Result<PathBuf> {
    let mut manifest: toml::Table =
        toml::from_str(&fs::read_to_string(repo().join("Cargo.toml"))?)?;
    let native = manifest["target"]
        .as_table_mut()
        .and_then(|t| t.remove("cfg(not(target_arch = \"wasm32\"))"))
        .context("the dependencies of the native builds have no table of their own")?;
    ensure!(native["dependencies"].get("reqwest").is_some());
    for key in ["lib", "bin", "profile", "dev-dependencies"] {
        manifest.remove(key);
    }
    manifest["package"]
        .as_table_mut()
        .context("package")?
        .remove("default-run");
    manifest.insert("workspace".into(), toml::Table::new().into());
    for (name, own) in [("terrabake-reader", "reader"), ("terrabake-glb", "glb")] {
        manifest["dependencies"][name]["path"] =
            repo().join(own).to_string_lossy().into_owned().into();
    }
    fs::create_dir_all(folder.join("src"))?;
    fs::write(folder.join("src/lib.rs"), "")?;
    fs::copy(repo().join("Cargo.lock"), folder.join("Cargo.lock"))?;
    let path = folder.join("Cargo.toml");
    fs::write(&path, toml::to_string(&manifest)?)?;
    // The lock file loses the crates left out and keeps the version of every other. A machine
    // that never built the module may lack a few crates only it uses: Cargo then fetches them.
    let fetch = |offline: Option<&str>| {
        Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
            .args(["fetch", "--target", BROWSER, "--manifest-path"])
            .arg(&path)
            .args(offline)
            .output()
    };
    let mut fetched = fetch(Some("--offline"))?;
    if !fetched.status.success() {
        fetched = fetch(None)?;
    }
    ensure!(
        fetched.status.success(),
        "{}",
        String::from_utf8_lossy(&fetched.stderr)
    );
    let versions = |lock: &Path| -> Result<BTreeSet<(String, String)>> {
        let lock: toml::Table = toml::from_str(&fs::read_to_string(lock)?)?;
        let packages = lock["package"].as_array().context("package")?;
        let text = |p: &toml::Value, k: &str| p[k].as_str().unwrap_or_default().to_owned();
        Ok(packages
            .iter()
            .map(|p| (text(p, "name"), text(p, "version")))
            .collect())
    };
    let changed = &versions(&folder.join("Cargo.lock"))? - &versions(&repo().join("Cargo.lock"))?;
    ensure!(changed.is_empty(), "not the locked versions: {changed:?}");
    Ok(path)
}

/// The runtime crates of the baker, of the reader, of the GLB export and of the browser build
/// pass.
#[test]
fn runtime_crates_have_allowed_licences() -> Result<()> {
    let allowed = allowed()?;
    let tmp = tempfile::tempdir()?;
    let builds = [
        (repo().join("Cargo.toml"), WINDOWS),
        (repo().join("reader/Cargo.toml"), WINDOWS),
        (repo().join("glb/Cargo.toml"), WINDOWS),
        (browser_manifest(tmp.path())?, BROWSER),
    ];
    let mut found = vec![];
    for (manifest, target) in builds {
        let shown = format!("{} for {target}", manifest.display());
        let check = check(&manifest, target, &allowed)?;
        assert!(check.problems.is_empty(), "{shown}: {:?}", check.problems);
        assert!(
            check.crates.len() > 10,
            "{shown}: {} crates",
            check.crates.len()
        );
        println!("{shown}: {} runtime crates", check.crates.len());
        found.push(check.crates.into_iter().collect::<BTreeMap<_, _>>());
    }
    // the browser build has crates of its own, and none of the native network
    let [baker, _, _, browser] = &found[..] else {
        bail!("four builds")
    };
    assert!(browser.keys().any(|k| !baker.contains_key(k)));
    assert!(!browser.keys().any(|(name, _)| name == "reqwest"));
    // the image decoder's licence, MIT OR Apache-2.0, is accepted
    let png = baker
        .iter()
        .find(|((name, _), _)| name == "png")
        .context("png is a runtime crate of the baker")?;
    assert_eq!(png.1.as_deref(), Some("MIT OR Apache-2.0"));
    Ok(())
}

/// A manifest whose runtime crates hold one under MPL-2.0 and one without a licence fails the
/// check, naming both; a crate offering MIT or MPL-2.0 passes. A crate only the browser build uses
/// is caught there and not in the Windows build.
#[test]
fn copyleft_and_unlicensed_crates_are_caught() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let package = |name: &str, licence: Option<&str>, deps: &str| -> Result<PathBuf> {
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
        Ok(dir.join("Cargo.toml"))
    };
    let locked = |manifest: PathBuf| -> Result<PathBuf> {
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
        Ok(manifest)
    };
    package("copyleft", Some("MPL-2.0"), "")?;
    package("unlicensed", None, "")?;
    package("either", Some("MIT OR MPL-2.0"), "")?;
    let manifest = locked(package(
        "probe",
        Some("MIT"),
        "copyleft = { path = \"../copyleft\" }\nunlicensed = { path = \"../unlicensed\" }\neither = { path = \"../either\" }\n",
    )?)?;
    let found = check(&manifest, WINDOWS, &allowed()?)?;
    assert_eq!(
        found.problems,
        [
            "copyleft 0.1.0: licence MPL-2.0 is not allowed",
            "unlicensed 0.1.0: no licence in its metadata",
        ]
    );
    assert_eq!(found.crates.len(), 3);
    let manifest = locked(package(
        "browser",
        Some("MIT"),
        "either = { path = \"../either\" }\n[target.'cfg(target_arch = \"wasm32\")'.dependencies]\ncopyleft = { path = \"../copyleft\" }\n",
    )?)?;
    assert!(check(&manifest, WINDOWS, &allowed()?)?.problems.is_empty());
    assert_eq!(
        check(&manifest, BROWSER, &allowed()?)?.problems,
        ["copyleft 0.1.0: licence MPL-2.0 is not allowed"]
    );
    Ok(())
}
