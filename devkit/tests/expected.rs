//! The comparison with recorded outputs: a changed byte, a file more and a file less each fail
//! naming the path, and recording writes the list again.
use anyhow::Result;
use std::fs;
use terrabake_devkit::{cases, expected, runner};

#[test]
fn a_changed_byte_a_file_more_and_less_fail_and_recording_writes_again() -> Result<()> {
    let case = runner::run(&cases::named("roads-alone")?)?;
    let (root, baked) = (case.root().to_path_buf(), case.path("baked"));
    let store = tempfile::tempdir()?;
    let check = || expected::check_in(store.path(), "roads", &baked, &root);
    expected::record_in(store.path(), "roads", &baked, &root)?;
    check()?;

    let tile = baked.join("synthetic/tiles/0_0.city.parquet");
    let original = fs::read(&tile)?;
    let mut changed = original.clone();
    changed[100] ^= 1;
    fs::write(&tile, &changed)?;
    let e = check().unwrap_err().to_string();
    assert!(
        e.contains("case roads: synthetic/tiles/0_0.city.parquet differs"),
        "{e}"
    );
    fs::write(&tile, &original)?;

    let more = baked.join("synthetic/tiles/9_9.city.parquet");
    fs::write(&more, b"more")?;
    let e = check().unwrap_err().to_string();
    assert!(
        e.contains("synthetic/tiles/9_9.city.parquet is written but not expected"),
        "{e}"
    );
    fs::remove_file(&more)?;

    let notice = baked.join("synthetic/NOTICE.txt");
    let kept = fs::read(&notice)?;
    fs::remove_file(&notice)?;
    let e = check().unwrap_err().to_string();
    assert!(
        e.contains("synthetic/NOTICE.txt is expected but not written"),
        "{e}"
    );

    // an intended change: recorded again, the list holds the folder as it is now
    let before = fs::read_to_string(store.path().join("roads.json"))?;
    expected::record_in(store.path(), "roads", &baked, &root)?;
    let after = fs::read_to_string(store.path().join("roads.json"))?;
    assert!(before.contains("synthetic/NOTICE.txt") && !after.contains("synthetic/NOTICE.txt"));
    check()?;
    fs::write(&notice, kept)?;
    Ok(())
}
