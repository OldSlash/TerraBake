//! One project name: no file that git tracks holds a former name of the project, or the prefix of
//! a function of its C interfaces that stood for one, but where the list below allows it.
use anyhow::{Context, Result, ensure};
use std::{fs, process::Command};
use terrabake_devkit::repo;

/// Where a former name may stand: the beginning of a path, and why.
const ALLOWED: [(&str, &str); 5] = [
    (
        "openspec/changes/archive/",
        "finished changes keep the names of their time",
    ),
    ("docs/reports/", "reports keep the names of their time"),
    (
        "openspec/specs/project-name/",
        "the specification of the name says which names are former ones",
    ),
    (
        "viewer/vendor/",
        "the words of other projects' libraries are theirs",
    ),
    (
        "testdata/golden/former_tool.",
        "a city file baked under a former name, which stays readable",
    ),
];

/// The former names and prefixes in lower case, each in two parts: this file holds none.
const NAMES: [&str; 3] = [
    concat!("city", "bake"),
    concat!("world", "maps"),
    concat!("3d", "map"),
];
const PREFIXES: [&str; 2] = [concat!("c", "b_"), concat!("w", "m_")];

/// The former name a line holds, letter case aside; a prefix counts at the start of a word and
/// before a letter.
fn former(line: &[u8], prefixes: bool) -> Option<&'static str> {
    let line = line.to_ascii_lowercase();
    let at = |name: &str, i: usize| line[i..].starts_with(name.as_bytes());
    let word = |c: Option<&u8>| c.is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'_');
    (0..line.len()).find_map(|i| {
        let name = NAMES.into_iter().find(|name| at(name, i));
        name.or_else(|| {
            PREFIXES.into_iter().find(|p| {
                prefixes
                    && at(p, i)
                    && !word(i.checked_sub(1).and_then(|k| line.get(k)))
                    && line.get(i + p.len()).is_some_and(u8::is_ascii_alphabetic)
            })
        })
    })
}

#[test]
fn no_former_name_comes_back() -> Result<()> {
    let listed = Command::new("git")
        .args(["ls-files", "-z"])
        .current_dir(repo())
        .output()
        .context("git is needed for the list of the tracked files")?;
    ensure!(
        listed.status.success(),
        "git ls-files: {}",
        String::from_utf8_lossy(&listed.stderr)
    );
    let mut found = vec![];
    let mut searched = 0;
    for path in String::from_utf8(listed.stdout)?.split_terminator('\0') {
        let file = repo().join(path);
        if ALLOWED.iter().any(|(start, _)| path.starts_with(start)) || !file.is_file() {
            continue;
        }
        if let Some(name) = former(path.as_bytes(), false) {
            found.push(format!("{path}: its path holds {name}"));
        }
        let data = fs::read(&file).with_context(|| path.to_owned())?;
        // The bytes of a map or a picture may read as a prefix by chance.
        let text = !data.contains(&0);
        for (n, line) in data.split(|&c| c == b'\n').enumerate() {
            if let Some(name) = former(line, text) {
                found.push(format!("{path}:{}: {name}", n + 1));
            }
        }
        searched += 1;
    }
    assert!(searched > 0, "git lists no file of the repository");
    assert!(
        found.is_empty(),
        "former names of the project:\n{}",
        found.join("\n")
    );
    Ok(())
}

#[test]
fn names_and_prefixes_are_told_from_other_words() {
    let [program, client, project] = NAMES;
    let [baker, reader] = PREFIXES;
    for line in [
        format!("run `{program} serve`"),
        format!("${}_CASE", program.to_uppercase()),
        format!("namespace {}", client.to_uppercase()),
        format!("# {project}"),
        format!("{baker}start(args)"),
        format!("#define {}HEADER 1", reader.to_uppercase()),
    ] {
        assert!(former(line.as_bytes(), true).is_some(), "{line}");
    }
    for line in [
        "the city bake of a 3D map, a citymap of the world".to_owned(),
        format!("x{baker}start"),
        format!("{reader}1"),
    ] {
        assert_eq!(former(line.as_bytes(), true), None, "{line}");
    }
    assert_eq!(former(format!("{baker}start").as_bytes(), false), None);
}
