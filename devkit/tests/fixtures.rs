//! The committed fixtures of `testdata/` are the generator's output, byte for byte.
use anyhow::Result;
use std::fs;
use terrabake_devkit::{golden, repo};

#[test]
fn committed_fixtures_are_the_generators_output() -> Result<()> {
    let folder = tempfile::tempdir()?;
    let root = repo();
    golden::write_fixtures(&root, folder.path())?;
    let mut differ = vec![];
    for (name, _) in golden::fixtures(&root)? {
        let written = fs::read(folder.path().join(&name))?;
        let committed = fs::read(root.join("testdata").join(&name))?;
        if written != committed {
            differ.push(name);
        }
    }
    assert!(differ.is_empty(), "differ from testdata/: {differ:?}");
    Ok(())
}

#[test]
fn generated_twice_the_same_bytes() -> Result<()> {
    let root = repo();
    assert_eq!(golden::fixtures(&root)?, golden::fixtures(&root)?);
    Ok(())
}
