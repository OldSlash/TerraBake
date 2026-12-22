//! The developer tools: the seams check on two generated tiles of strip 135 holding a bridge
//! whose deck is cut at their border, and the comparison of two folders of generated or baked
//! files, bakes with other workers among them.
use anyhow::{Result, anyhow};
use citybake_devkit::{
    case::Case,
    citymap::{Layer, Pt, city_bytes, layer, terrain_bytes},
    files::{anchor_text, bake_file, write_area},
    golden,
    release::{Place, RELEASE, TOKYO, rich_rows, write_release},
    repo,
    tools::{self, compare, seams},
};
use citybake_native::{Args, run};
use clap::Parser;
use serde_json::{Value, json};
use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::ExitCode,
    sync::atomic::AtomicBool,
};

const STRIP: i32 = 135;
const KEY: u64 = 11068046444225730969;
// the deck's cut end in tile (0, 0): the line's end on the ground 80 units on, at (180, 20);
// its cut start in tile (1, 0): the line's start on the ground 80 units back, at (20, 20)
const WEST_ANCHORS: [i64; 3] = [800, 80, 0];
const EAST_ANCHORS: [i64; 3] = [800, -80, 0];

/// A segment layer of one bridge piece (a road at the given heights) of the line KEY:
/// (distance in decimetres, cut code at the start, at the end).
fn deck(points: &[Pt], heights: &[i64], piece: (u64, i64, i64)) -> Layer {
    let mut segments = layer(2, vec![(0, 1, vec![(0, points.to_vec())])]);
    segments
        .column("class", &[3])
        .column("subclass", &[0])
        .flags("oneway", &[false])
        .list("spans", vec![vec![1, 0, 0, points.len() as i64 - 1]])
        .list("zs", vec![heights.to_vec()])
        .pieces(&[(Some(KEY), Some(piece.0), piece.1, piece.2)]);
    segments
}

fn tile_bytes(i: i64, segments: Layer, anchors: Option<[i64; 3]>) -> Result<Vec<u8>> {
    let mut h = json!({
        "unit_m": 0.1,
        "block_m": 10.0,
        "system": {
            "projection": "transverse-mercator",
            "ellipsoid": "WGS84",
            "longitude_of_origin": 135.0,
            "latitude_of_origin": 0.0,
            "scale_factor": 1.0,
        },
        "extent_m": [10.0 * i as f64, 0.0, 10.0 * (i + 1) as f64, 10.0],
        "box": [135.0, 0.0, 135.0001, 0.0001],
        "block_min": [i, 0],
        "blocks_x": 1,
        "tile": {"mode": "grid", "strip": STRIP, "size_m": 10.0, "i": i, "j": 0, "corner": [100 * i, 0]},
        "release": "2099-01-01.0",
        "license": "ODbL-1.0",
        "attribution": "\u{a9} Example contributors",
        "tool": {"name": "citybake", "version": "0.1.0"},
        "settings": {"zstd_level": 3},
    });
    if let Some(a) = anchors {
        h["cut_anchors"] = json!(a);
    }
    city_bytes(&h, &[segments], 3)
}

/// A grid folder with tile (0, 0) and, unless `east` is None, tile (1, 0) of strip 135, of
/// 10 m at a unit of 0.1 m. The deck rises from the ground at (20, 20) to height 50 at
/// (50, 20), is cut at (100, 20) on the border and comes down to the ground at (180, 20).
fn write_grid(root: &Path, west: [i64; 3], east: Option<[i64; 3]>) -> Result<PathBuf> {
    let grid = root.join("grid");
    let folder = grid.join(STRIP.to_string());
    fs::create_dir_all(&folder)?;
    fs::write(
        grid.join("set.json"),
        r#"{"mode": "grid", "size_m": 10.0, "unit_m": 0.1}"#,
    )?;
    let piece = deck(&[(20, 20), (50, 20), (100, 20)], &[0, 50, 50], (0, 0, 1));
    fs::write(
        folder.join("0_0.city.parquet"),
        tile_bytes(0, piece, Some(west))?,
    )?;
    if let Some(east) = east {
        let piece = deck(&[(100, 20), (150, 20), (180, 20)], &[50, 50, 0], (80, 1, 0));
        fs::write(
            folder.join("1_0.city.parquet"),
            tile_bytes(1, piece, Some(east))?,
        )?;
    }
    Ok(grid)
}

fn check(grid: &Path) -> Result<seams::Outcome> {
    seams::check_grid(grid, &mut |_| {})
}

fn os(args: &[&Path]) -> Vec<OsString> {
    args.iter().map(|p| p.as_os_str().to_owned()).collect()
}

/// Scenario: Bridge across a tile border.
#[test]
fn bridge_across_a_border_passes() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let grid = write_grid(tmp.path(), WEST_ANCHORS, Some(EAST_ANCHORS))?;
    let result = check(&grid)?;
    let c = result.total;
    assert_eq!(result.failures, vec![]);
    assert_eq!((c.tiles, c.borders_checked, c.borders_open), (2, 1, 6));
    assert_eq!((c.cut_ends_checked, c.cut_ends_open), (2, 0));
    assert_eq!((c.cut_ends_off_ground, c.anchors_compared), (2, 2));
    let out = tmp.path().join("out").join("seams.json");
    let mut args = os(&[&grid]);
    args.extend(["--json".into(), out.clone().into_os_string()]);
    assert_eq!(tools::run("seams", &args)?, ExitCode::SUCCESS);
    let written: Value = serde_json::from_slice(&fs::read(&out)?)?;
    assert_eq!(written["total"]["borders_checked"], 1);
    assert_eq!(written["failures"], json!([]));
    assert_eq!(written["edge_units"], 100);
    Ok(())
}

#[test]
fn a_changed_anchor_fails() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let grid = write_grid(tmp.path(), WEST_ANCHORS, Some([801, -80, 0]))?;
    let result = check(&grid)?;
    assert_eq!(result.failures.len(), 1);
    let f = &result.failures[0];
    assert_eq!(f.tiles, ["135/1_0", "135/0_0"]);
    assert_eq!(
        (f.layer.as_str(), f.key, f.point),
        ("segments", Some(KEY), Some([100, 20]))
    );
    assert!(
        f.problem.contains("[801, -80, 0]") && f.problem.contains("[800, -80, 0]"),
        "{}",
        f.problem
    );
    assert_eq!(result.total.failing_borders, 1);
    assert_eq!(tools::run("seams", &os(&[&grid]))?, ExitCode::from(1));
    Ok(())
}

#[test]
fn a_cut_end_not_met_fails() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let grid = write_grid(tmp.path(), WEST_ANCHORS, Some(EAST_ANCHORS))?;
    // the east piece starts one unit higher: its start no longer meets the west piece's end
    let piece = deck(&[(100, 20), (150, 20), (180, 20)], &[51, 50, 0], (80, 1, 0));
    fs::write(
        grid.join(STRIP.to_string()).join("1_0.city.parquet"),
        tile_bytes(1, piece, Some([-1, 0, 0]))?,
    )?;
    let result = check(&grid)?;
    assert!(
        result
            .failures
            .iter()
            .any(|f| f.layer == "segments" && f.point == Some([100, 20]))
    );
    assert!(
        result
            .failures
            .iter()
            .any(|f| f.problem.contains("piece ends there"))
    );
    assert!(
        result
            .failures
            .iter()
            .any(|f| f.problem.contains("piece starts there"))
    );
    Ok(())
}

/// Scenario: Neighbour missing.
#[test]
fn a_missing_neighbour_is_an_open_border() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let grid = write_grid(tmp.path(), [-1, 0, 0], None)?;
    let result = check(&grid)?;
    let c = result.total;
    assert_eq!(result.failures, vec![]);
    assert_eq!((c.tiles, c.borders_checked, c.borders_open), (1, 0, 4));
    assert_eq!((c.cut_ends_checked, c.cut_ends_open), (0, 1));
    assert_eq!((c.anchors_compared, c.anchors_open), (1, 0));
    assert_eq!(tools::run("seams", &os(&[&grid]))?, ExitCode::SUCCESS);
    Ok(())
}

#[test]
fn a_removed_neighbour_is_not_a_failure() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    // the west tile still holds the anchor of the east tile's line, which is gone
    let grid = write_grid(tmp.path(), WEST_ANCHORS, None)?;
    let result = check(&grid)?;
    assert_eq!(result.failures, vec![]);
    assert_eq!(
        (result.total.cut_ends_open, result.total.anchors_open),
        (1, 1)
    );
    assert_eq!(result.open_differences[0].tiles, ["135/0_0", "135/1_0"]);
    Ok(())
}

/// Scenario: A deck cut apart.
#[test]
fn displaced_deck_reports_both_positions() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let grid = write_grid(tmp.path(), WEST_ANCHORS, Some(EAST_ANCHORS))?;
    let moved = deck(&[(100, 29), (150, 20), (180, 20)], &[50, 50, 0], (80, 1, 0));
    fs::write(
        grid.join(STRIP.to_string()).join("1_0.city.parquet"),
        tile_bytes(1, moved, Some([-1, 0, 0]))?,
    )?;
    let result = check(&grid)?;
    assert_eq!(result.total.failing_borders, 1);
    let points: Vec<[i32; 2]> = result
        .failures
        .iter()
        .filter(|f| {
            let mut tiles = f.tiles.clone();
            tiles.sort();
            f.layer == "segments" && f.key == Some(KEY) && tiles == ["135/0_0", "135/1_0"]
        })
        .filter_map(|f| f.point)
        .collect();
    assert!(
        points.contains(&[100, 20]) && points.contains(&[100, 29]),
        "{points:?}"
    );
    assert_eq!(tools::run("seams", &os(&[&grid]))?, ExitCode::from(1));
    Ok(())
}

#[test]
fn a_folder_without_a_set_file_is_refused() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    assert_eq!(tools::run("seams", &os(&[tmp.path()]))?, ExitCode::from(2));
    Ok(())
}

/// The generated golden file of this name.
fn fixture(name: &str) -> Result<Vec<u8>> {
    golden::fixtures(&repo())?
        .into_iter()
        .find(|(n, _)| n == &format!("golden/{name}"))
        .map(|(_, data)| data)
        .ok_or_else(|| anyhow!("no fixture {name}"))
}

/// Two folders of the same city and terrain file and notice, and reports that differ in the
/// run's own figures only.
fn folders(root: &Path) -> Result<(PathBuf, PathBuf)> {
    let (a, b) = (root.join("a"), root.join("b"));
    for folder in [&a, &b] {
        fs::create_dir_all(folder)?;
        fs::write(
            folder.join("full.city.parquet"),
            fixture("full.city.parquet")?,
        )?;
        fs::write(
            folder.join("full.terrain.parquet"),
            fixture("full.terrain.parquet")?,
        )?;
        fs::write(folder.join("full.NOTICE.txt"), "notice\n")?;
    }
    let report = json!({
        "layers": {"buildings": {"read": 3}},
        "figures": {"segments": {"placement_error_m": 0.01}},
        "steps_seconds": {"read": 1.0},
        "total_seconds": 2.0,
    });
    fs::write(a.join("full.report.json"), report.to_string())?;
    let other = json!({
        "layers": {"buildings": {"read": 3}},
        "figures": {"segments": {"placement_error_m": 0.02}},
        "steps_seconds": {"read": 1.5},
        "total_seconds": 3.0,
        "memory": {"process_peak_resident": 5, "tracemalloc_peak": 5},
    });
    fs::write(b.join("full.report.json"), other.to_string())?;
    Ok((a, b))
}

/// Scenario: Reports of two runs.
#[test]
fn equal_folders_with_other_run_figures() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let (a, b) = folders(tmp.path())?;
    assert_eq!(compare::compare(&a, &b)?, Vec::<String>::new());
    assert_eq!(tools::run("compare", &os(&[&a, &b]))?, ExitCode::SUCCESS);
    Ok(())
}

#[test]
fn one_byte_differs() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let (a, b) = folders(tmp.path())?;
    fs::write(b.join("full.NOTICE.txt"), "Notice\n")?;
    let problems = compare::compare(&a, &b)?;
    assert_eq!(problems.len(), 1);
    assert!(
        problems[0].starts_with("full.NOTICE.txt: SHA-256"),
        "{problems:?}"
    );
    assert_eq!(tools::run("compare", &os(&[&a, &b]))?, ExitCode::from(1));
    Ok(())
}

#[test]
fn report_differs_beyond_the_run() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let (a, b) = folders(tmp.path())?;
    let mut data: Value = serde_json::from_slice(&fs::read(b.join("full.report.json"))?)?;
    data["layers"]["buildings"]["read"] = json!(4);
    fs::write(b.join("full.report.json"), data.to_string())?;
    assert_eq!(
        compare::compare(&a, &b)?,
        ["full.report.json: the reports differ beyond the run's own figures"]
    );
    Ok(())
}

#[test]
fn city_file_differs_names_the_first_dump_line() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let (a, b) = folders(tmp.path())?;
    fs::write(
        b.join("full.city.parquet"),
        fixture("buildings.city.parquet")?,
    )?;
    let problems = compare::compare(&a, &b)?;
    assert_eq!(problems.len(), 1);
    assert!(
        problems[0].contains("first difference of the dumps at line"),
        "{problems:?}"
    );
    Ok(())
}

/// Scenario: A file only in one folder.
#[test]
fn a_file_only_in_one_folder() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let (a, b) = folders(tmp.path())?;
    fs::create_dir_all(a.join("set").join("tiles"))?;
    fs::write(
        a.join("set").join("tiles").join("0_0.city.parquet"),
        fixture("tile_point.city.parquet")?,
    )?;
    let problems = compare::compare(&a, &b)?;
    assert_eq!(problems.len(), 1);
    assert!(
        problems[0].starts_with("set/tiles/0_0.city.parquet: only in "),
        "{problems:?}"
    );
    assert_eq!(tools::run("compare", &os(&[&a, &b]))?, ExitCode::from(1));
    Ok(())
}

/// Two terrain sets differing in one height: the tile is named with the first line of its
/// dump that differs; the terrain reports differ in their times only.
#[test]
fn two_terrain_sets_differing_in_one_height() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let source = |key: &str, resolution: f64, kind: &str| {
        json!({
            "key": key, "name": format!("Example elevation {key}"), "producer": "Example producer",
            "kind": kind, "resolution_m": resolution, "datum": "Example datum",
            "licence": "Example licence", "credit": format!("Example credit for {key}"),
        })
    };
    let header = json!({
        "system": {
            "projection": "transverse-mercator", "ellipsoid": "WGS84",
            "longitude_of_origin": 10.0, "latitude_of_origin": 50.0, "scale_factor": 1.0,
        },
        "tile": {"mode": "point", "size_m": 10.0, "i": 1, "j": 0},
        "extent_m": [10.0, 0.0, 20.0, 10.0],
        "box": [10.0, 50.0, 10.0001, 50.00008],
        "cell_m": 5.0,
        "height_unit_m": 0.1,
        "block_m": 10.0,
        "attribution": "Example credit for fine",
        "provider": {"name": "example", "version": "1", "fetched": "2099-01-01"},
        "tool": {"name": "citybake", "version": "0.1.0"},
        "settings": {"zstd_level": 3},
        "sources": [source("fine", 1.0, "bare-earth")],
    });
    for (name, step) in [("a", 1.0), ("b", 2.0)] {
        let folder = tmp.path().join(name).join("pair");
        fs::create_dir_all(folder.join("tiles"))?;
        let mut heights = vec![vec![-5, 0, 7], vec![8, 9, 10], vec![3000, 0, -12]];
        if name == "b" {
            heights[1][2] += 1;
        }
        let sources = vec![vec![1, 0, 1], vec![1, 1, 1], vec![1, 1, 1]];
        fs::write(
            folder.join("tiles").join("1_0.terrain.parquet"),
            terrain_bytes(&header, &heights, &sources, 3)?,
        )?;
        fs::write(
            folder.join("terrain.report.json"),
            json!({"points": {"total": 9}, "steps_seconds": {"sample": step}}).to_string(),
        )?;
    }
    let problems = compare::compare(&tmp.path().join("a"), &tmp.path().join("b"))?;
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert!(
        problems[0].starts_with("pair/tiles/1_0.terrain.parquet: SHA-256 "),
        "{problems:?}"
    );
    assert!(
        problems[0].contains("first difference of the dumps at line"),
        "{problems:?}"
    );
    Ok(())
}

/// Run the native baker in this process.
fn native(args: &[String]) -> Result<Vec<u8>> {
    let argv = std::iter::once("citybake".to_owned()).chain(args.iter().cloned());
    let parsed = Args::try_parse_from(argv).map_err(|e| anyhow!("{e}"))?;
    run(&parsed, &AtomicBool::new(false)).map_err(|e| anyhow!("{e:#}"))
}

/// An area of four chunks baked with one worker and settings without `[run]`, with two from
/// `[run] workers` and with three from the flag before the same settings: each report gives
/// its workers, every other file is the same, so none names the setting, and the reports are
/// equal but for the run's own figures.
#[test]
fn workers_from_the_settings_and_the_flag_change_no_file() -> Result<()> {
    let c = Case::new()?;
    c.release(&rich_rows(&Place::new(TOKYO)))?;
    c.area("four", &anchor_text(TOKYO, 2000.0)?)?;
    let chunk = ("tiles", "chunk", json!(1));
    let two = c.settings("two", &[chunk, ("run", "workers", json!(2))])?;
    let text = fs::read_to_string(&two)?;
    let none = c.path("none.toml");
    let start = text.find("[run]").unwrap();
    let end = start + text[start..].find("\n\n").unwrap();
    fs::write(&none, format!("{}{}", &text[..start], &text[end..]))?;
    c.fetch(&["four"], &two)?;
    let bake = |settings: &Path, baked: &str, flag: &[&str]| -> Result<Value> {
        let mut args = vec!["bake".to_owned(), "four".to_owned()];
        args.extend(c.args(settings, baked));
        args.extend(flag.iter().map(|s| (*s).to_owned()));
        native(&args)?;
        let report = c.path(baked).join("four").join("report.json");
        let report: Value = serde_json::from_slice(&fs::read(report)?)?;
        Ok(report["estimate"].clone())
    };
    let processors = std::thread::available_parallelism()?.get();
    let one = bake(&none, "one", &["--workers", "1"])?;
    let set = bake(&two, "set", &[])?;
    let flag = bake(&two, "flag", &["--workers", "3"])?;
    assert_eq!((&one["workers"], &one["chunks"]), (&json!(1), &json!(4)));
    assert_eq!(set["workers"], json!(2.min(processors)));
    assert_eq!(flag["workers"], 3);
    assert_ne!(one["peak_bytes"], flag["peak_bytes"]);
    for other in ["set", "flag"] {
        let found = compare::compare(&c.path("one"), &c.path(other))?;
        assert_eq!(found, Vec::<String>::new(), "{other}");
    }
    Ok(())
}

/// Two bakes of one synthetic area into two set folders, compared recursively: equal but for
/// the reports' times, then one byte of one tile differs, then a side file is missing.
#[test]
fn two_set_folders_differing_in_one_byte_of_one_tile() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path();
    let s = |rel: &str| root.join(rel).to_string_lossy().into_owned();
    write_release(
        &root.join("bucket"),
        RELEASE,
        &rich_rows(&Place::new(TOKYO)),
        None,
    )?;
    write_area(&root.join("areas"), "pair", &anchor_text(TOKYO, 2000.0)?)?;
    let settings = bake_file(&repo(), &root.join("bake.toml"), &[])?;
    let settings = settings.to_string_lossy().into_owned();
    native(&[
        "fetch".into(),
        "pair".into(),
        "--source".into(),
        s("bucket"),
        "--release".into(),
        RELEASE.into(),
        "--data-dir".into(),
        s("data"),
        "--areas-dir".into(),
        s("areas"),
        "--bake-settings".into(),
        settings.clone(),
    ])?;
    for baked in ["a", "b"] {
        native(&[
            "bake".into(),
            "pair".into(),
            "--ids".into(),
            "--data-dir".into(),
            s("data"),
            "--areas-dir".into(),
            s("areas"),
            "--settings".into(),
            settings.clone(),
            "--baked-dir".into(),
            s(baked),
        ])?;
    }
    let (a, b) = (root.join("a"), root.join("b"));
    // the reports differ in their times and peaks only
    assert_eq!(compare::compare(&a, &b)?, Vec::<String>::new());
    let tile = b.join("pair").join("tiles").join("0_0.city.parquet");
    let mut data = fs::read(&tile)?;
    let middle = data.len() / 2;
    data[middle] ^= 0x01;
    fs::write(&tile, data)?;
    let problems = compare::compare(&a, &b)?;
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert!(
        problems[0].starts_with("pair/tiles/0_0.city.parquet: SHA-256 "),
        "{problems:?}"
    );
    assert_eq!(tools::run("compare", &os(&[&a, &b]))?, ExitCode::from(1));
    fs::remove_file(b.join("pair").join("tiles").join("0_0.sources.parquet"))?;
    assert!(
        compare::compare(&a, &b)?
            .iter()
            .any(|p| p.starts_with("pair/tiles/0_0.sources.parquet: only in"))
    );
    Ok(())
}

/// The cells whose widened box meets a square of 3° with a square hole of 1.5°: every cell
/// from −5 to 8 on both axes but the 16 whose box lies wholly in the hole; those the box of
/// no edge meets are found by their centre.
#[test]
fn mask_cells_meet_an_outline_with_a_hole() {
    use citybake_devkit::tools::mask::meeting_cells;
    let ring = |w: f64, s: f64, e: f64, n: f64| vec![[w, s], [e, s], [e, n], [w, n], [w, s]];
    let shape = vec![ring(-1.0, -1.0, 2.0, 2.0), ring(0.0, 0.0, 1.5, 1.5)];
    let mut cells = vec![];
    for j in -10..15 {
        for i in -10..15 {
            cells.push((i, j));
        }
    }
    let found = meeting_cells(&cells, &[&shape], 0.25, 0.05);
    let mut expected = vec![];
    for &(i, j) in &cells {
        let inside = |k: i32| (-5..=8).contains(&k);
        let in_hole = |k: i32| (1..=4).contains(&k);
        if inside(i) && inside(j) && !(in_hole(i) && in_hole(j)) {
            expected.push((i, j));
        }
    }
    assert_eq!(found.len(), 14 * 14 - 16);
    assert_eq!(found, expected);
    // a thin diagonal sliver meets the cells along it and no other
    let sliver = vec![vec![[0.01, 0.01], [2.49, 2.48], [2.49, 2.49], [0.01, 0.01]]];
    let found = meeting_cells(&cells, &[&sliver], 0.25, 0.0);
    assert!(found.contains(&(0, 0)) && found.contains(&(9, 9)) && found.contains(&(5, 5)));
    assert!(!found.contains(&(0, 9)) && !found.contains(&(9, 0)) && !found.contains(&(10, 10)));
}

/// Scenario: Another version of the outlines.
#[test]
fn mask_refuses_other_outlines_and_writes_nothing() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let folder = citybake_devkit::world::write_outline(tmp.path(), "ADM0_A3")?;
    let out = tmp.path().join("world-land.bin");
    let args = vec![
        folder.into_os_string(),
        "--out".into(),
        out.clone().into_os_string(),
    ];
    let error = tools::run("mask", &args).expect_err("other outlines are refused");
    assert_eq!(
        error.to_string(),
        "Expected Natural Earth 5.1.2 for ne_10m_land.geojson"
    );
    assert!(!out.exists());
    Ok(())
}

/// The camera target of a view: the box centre of a polygon that holds it, else the point
/// nearest to the reference, with the distance in the area's metres.
#[test]
fn views_aim_at_a_box_centre_or_the_nearest_point() -> Result<()> {
    use citybake_devkit::tools::views::{from_wkb, grid_crossings, target_of};
    use citybake_native::dev::Grid;
    let p = Place::new(TOKYO);
    let grid = Grid::new(
        TOKYO,
        None,
        &json!({"tiles": {"size_m": 1000.0}, "format": {"unit_m": 0.1}}),
    )?;
    let near = |a: [f64; 2], b: [f64; 2]| {
        let (x, y) = (grid.forward(a), grid.forward(b));
        ((x[0] - y[0]).powi(2) + (x[1] - y[1]).powi(2)).sqrt()
    };
    // a square holds its box centre
    let square = from_wkb(&p.rect(-100., -100., 100., 100.).wkb())?;
    let (lon, lat, rule, distance) = target_of(&square, p.at(500., 0.), &grid);
    assert_eq!(rule, "box centre");
    assert!((distance - 400.).abs() < 1e-6, "{distance}");
    assert!(near([lon, lat], p.at(0., 0.)) < 1e-6);
    // an L does not: the nearest point, at the foot of the perpendicular
    let l = p.polygon(&[
        (0., 0.),
        (300., 0.),
        (300., 100.),
        (100., 100.),
        (100., 300.),
        (0., 300.),
    ]);
    let (lon, lat, rule, distance) = target_of(&from_wkb(&l.wkb())?, p.at(250., 200.), &grid);
    assert_eq!(rule, "nearest point");
    assert!((distance - 100.).abs() < 1e-6, "{distance}");
    assert!(near([lon, lat], p.at(250., 100.)) < 1e-6);
    // a line, and a reference inside a polygon (distance 0, the reference itself)
    let line = from_wkb(&p.line(&[(-100., 50.), (100., 50.)]).wkb())?;
    let (lon, lat, rule, distance) = target_of(&line, p.at(20., 0.), &grid);
    assert_eq!(rule, "nearest point");
    assert!((distance - 50.).abs() < 1e-6 && near([lon, lat], p.at(20., 50.)) < 1e-6);
    let (_, _, _, distance) = target_of(&from_wkb(&l.wkb())?, p.at(250., 50.), &grid);
    assert_eq!(distance, 0.);
    // the crossings of the square's outline with the grid lines at 0 m: four, each 100 m
    // from the centre
    let local = square.project(&grid);
    let crossings = grid_crossings(&local, [0., 0.], 1500.);
    assert_eq!(crossings.len(), 4, "{crossings:?}");
    assert!(
        crossings
            .iter()
            .all(|c| (c[0].hypot(c[1]) - 100.).abs() < 1e-6)
    );
    Ok(())
}

#[test]
fn json_and_python_forms() {
    use citybake_devkit::tools::{Json, py_float, py_repr, py_round};
    assert_eq!(py_float(0.1), "0.1");
    assert_eq!(py_float(2000.0), "2000.0");
    assert_eq!(py_float(-1000.0), "-1000.0");
    assert_eq!(py_float(1e16), "1e+16");
    assert_eq!(py_float(1e15), "1000000000000000.0");
    assert_eq!(py_float(0.0001), "0.0001");
    assert_eq!(py_float(1.5e-5), "1.5e-05");
    assert_eq!(py_float(100.49757137561258), "100.49757137561258");
    assert_eq!(py_round(100.497571375, 6), 100.497571);
    assert_eq!(py_repr("Memorial Bridge"), "'Memorial Bridge'");
    assert_eq!(py_repr("it's"), "\"it's\"");
    let v = Json::obj(vec![
        ("a", Json::List(vec![Json::Int(1), Json::Float(2.5)])),
        ("b", Json::Obj(vec![])),
        ("c", Json::List(vec![])),
        ("d", Json::str("x\"y\\z")),
    ]);
    assert_eq!(
        v.text(),
        "{\n \"a\": [\n  1,\n  2.5\n ],\n \"b\": {},\n \"c\": [],\n \"d\": \"x\\\"y\\\\z\"\n}\n"
    );
}
