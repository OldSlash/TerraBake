//! The runner of the bake cases: write a case's inputs into a folder of its own, serve its
//! elevation tiles, run its steps with the native baker in this process, check `baked/`
//! against the expected outputs, then run the steps again with four workers into `baked4/`
//! and find the same files.
use crate::{
    case::{Case, native},
    cases::{Def, Replay, Step, fill},
    edits, expected,
    server::Server,
};
use anyhow::{Context, Result, bail};
use std::{fs, path::Path};

fn execute(step: &Step, root: &Path, server: &str, map: &dyn Fn(&str) -> String) -> Result<()> {
    match step {
        Step::Run(args) => {
            let filled: Vec<String> = args.iter().map(|a| fill(&map(a), root, server)).collect();
            native(&filled).with_context(|| args.join(" "))?;
        }
        Step::Edit(name, folder) => {
            edits::apply(name, Path::new(&fill(&map(folder), root, server)))
                .with_context(|| format!("edit {name}"))?;
        }
    }
    Ok(())
}

/// Run a case and check its outputs; the case's folder is returned for further checks.
pub fn run(def: &Def) -> Result<Case> {
    let case = Case::new()?;
    let root = case.root().to_path_buf();
    def.write(&root)?;
    let server = match &def.tiles {
        Some(t) => Some(Server::routes(t.clone())?),
        None => None,
    };
    let base = server.as_ref().map(|s| s.base.clone()).unwrap_or_default();
    for (rel, _) in &def.files {
        let p = root.join(rel);
        let text = fs::read_to_string(&p).unwrap_or_default();
        if text.contains("@server") {
            fs::write(&p, fill(&text, &root, &base))?;
        }
    }
    for step in &def.steps {
        execute(step, &root, &base, &|a| a.to_owned())?;
    }
    expected::check(&def.name, &root.join("baked"), &root)?;
    // again with four workers
    for step in &def.steps {
        let skip = match (def.replay, step) {
            (Replay::Baked, Step::Run(a)) => matches!(a[0].as_str(), "fetch" | "fetch-terrain"),
            (Replay::Baked, Step::Edit(_, folder)) => folder.starts_with("@/data"),
            (Replay::All, _) => false,
        };
        if skip {
            continue;
        }
        let all = def.replay == Replay::All;
        let map = |a: &str| {
            let a = a.replace("@/baked", "@/baked4");
            if all {
                a.replace("@/data", "@/data4")
            } else {
                a
            }
        };
        match step {
            Step::Run(args) => {
                let mut four = args.clone();
                four.extend(["--workers".to_owned(), "4".to_owned()]);
                execute(&Step::Run(four), &root, &base, &map)?;
            }
            Step::Edit(..) => execute(step, &root, &base, &map)?,
        }
    }
    if let Some(p) = expected::same_files(&root.join("baked"), &root.join("baked4"))? {
        bail!("case {}: four workers wrote another {p} than one", def.name);
    }
    Ok(case)
}
