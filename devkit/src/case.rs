//! A bake case in a temporary folder of its own: its synthetic release, areas, settings and
//! the native baker run in this process with explicit folders.
use crate::{
    expected,
    files::{bake_file, write_area},
    release::{RELEASE, Rows, write_release},
};
use anyhow::{Context, Result, anyhow, bail};
use citybake_native::{Args, run};
use clap::Parser;
use serde_json::Value;
use std::{
    ffi::OsString,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

/// Run the native baker in this process: `args` as `citybake` takes them, without the
/// program's name. Its result, or its error as the program prints it.
pub fn native<I, S>(args: I) -> Result<Vec<u8>>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    let argv: Vec<OsString> = std::iter::once(OsString::from("citybake"))
        .chain(args.into_iter().map(Into::into))
        .collect();
    let parsed = Args::try_parse_from(&argv).map_err(|e| anyhow!("{e}"))?;
    run(&parsed, &AtomicBool::new(false)).map_err(|e| anyhow!("{e:#}"))
}

/// The JSON a command prints.
pub fn native_json<I, S>(args: I) -> Result<Value>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    Ok(serde_json::from_slice(&native(args)?)?)
}

/// The message of a run that must fail.
pub fn native_error<I, S>(args: I) -> Result<String>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    match native(args) {
        Ok(_) => bail!("the run did not fail"),
        Err(e) => Ok(e.to_string()),
    }
}

/// A case's folder.
pub struct Case {
    dir: tempfile::TempDir,
}

impl Case {
    pub fn new() -> Result<Self> {
        Ok(Self {
            dir: tempfile::Builder::new()
                .prefix("citybake-case-")
                .tempdir()?,
        })
    }

    pub fn root(&self) -> &Path {
        self.dir.path()
    }

    pub fn path(&self, rel: &str) -> PathBuf {
        self.dir.path().join(rel)
    }

    pub fn s(&self, rel: &str) -> String {
        self.path(rel).to_string_lossy().into_owned()
    }

    /// The release of `rows` in `bucket/`.
    pub fn release(&self, rows: &Rows) -> Result<PathBuf> {
        let bucket = self.path("bucket");
        write_release(&bucket, RELEASE, rows, None)?;
        Ok(bucket)
    }

    /// An area file in `areas/`.
    pub fn area(&self, key: &str, text: &str) -> Result<PathBuf> {
        write_area(&self.path("areas"), key, text)
    }

    /// The shipped `bake.toml` with keys replaced, as `<name>.toml`.
    pub fn settings(&self, name: &str, changes: &[(&str, &str, Value)]) -> Result<PathBuf> {
        bake_file(&crate::repo(), &self.path(&format!("{name}.toml")), changes)
    }

    /// Fetch the areas from the case's release into `data/` with the native baker.
    pub fn fetch(&self, areas: &[&str], settings: &Path) -> Result<Value> {
        let mut args: Vec<OsString> = vec!["fetch".into()];
        args.extend(areas.iter().map(OsString::from));
        args.extend(
            [
                "--source",
                &self.s("bucket"),
                "--release",
                RELEASE,
                "--data-dir",
                &self.s("data"),
                "--areas-dir",
                &self.s("areas"),
                "--bake-settings",
                &settings.to_string_lossy(),
            ]
            .map(OsString::from),
        );
        native_json(args).context("fetch")
    }

    /// The common folder arguments of a city command: data, areas, settings and baked folder.
    pub fn args(&self, settings: &Path, baked: &str) -> Vec<String> {
        vec![
            "--data-dir".into(),
            self.s("data"),
            "--areas-dir".into(),
            self.s("areas"),
            "--settings".into(),
            settings.to_string_lossy().into_owned(),
            "--baked-dir".into(),
            self.s(baked),
        ]
    }

    /// Check a folder of the case against the expected outputs of `name`.
    pub fn expect(&self, name: &str, rel: &str) -> Result<()> {
        expected::check(name, &self.path(rel), self.root())
    }
}

/// Run a city command of `args` (command, area and options) with one worker, then the same with
/// four into `<baked>-4`; the two folders must hold the same files.
pub fn bake_both(case: &Case, command: &[&str], settings: &Path, baked: &str) -> Result<()> {
    let mut one: Vec<String> = command.iter().map(|s| (*s).to_owned()).collect();
    one.extend(case.args(settings, baked));
    one.extend(["--workers".into(), "1".into()]);
    native(&one)?;
    let four_name = format!("{baked}-4");
    let mut four: Vec<String> = command.iter().map(|s| (*s).to_owned()).collect();
    four.extend(case.args(settings, &four_name));
    four.extend(["--workers".into(), "4".into()]);
    native(&four)?;
    if let Some(p) = expected::same_files(&case.path(baked), &case.path(&four_name))? {
        bail!("four workers wrote another {p} than one worker");
    }
    Ok(())
}
