//! Stops and refusals: each with its whole message (the case's folder written `@`, paths with
//! forward slashes) and no map file written.
use anyhow::Result;
use serde_json::{Value, json};
use std::{fs, path::Path};
use terrabake_devkit::{
    case::{Case, native_error},
    cases, edits,
    files::{anchor_text, hashes},
    release::{Place, RELEASE, Rows, TOKYO, feature, osm, rich_rows},
    runner,
};

/// The message of a run that must fail, the case's folder written `@`.
fn stop(case: &Case, args: &[String]) -> Result<String> {
    let e = native_error(args)?;
    let root = case.root().to_string_lossy().into_owned();
    Ok(e.replace(&root, "@")
        .replace(&root.replace('\\', "/"), "@")
        .replace('\\', "/"))
}

/// No city, terrain or sources file under a folder.
fn nothing_written(folder: &Path) -> Result<()> {
    if !folder.exists() {
        return Ok(());
    }
    let written: Vec<String> = hashes(folder)?
        .into_keys()
        .filter(|k| k.ends_with(".parquet"))
        .collect();
    assert!(written.is_empty(), "files written: {written:?}");
    Ok(())
}

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| (*x).to_owned()).collect()
}

/// A case of the rich rows fetched for the area `synthetic` (4 km around Tokyo's anchor) with
/// the shipped settings.
fn fetched() -> Result<(Case, std::path::PathBuf)> {
    let c = Case::new()?;
    c.release(&rich_rows(&Place::new(TOKYO)))?;
    c.area("synthetic", &anchor_text(TOKYO, 4000.0)?)?;
    let settings = c.settings("bake", &[])?;
    c.fetch(&["synthetic"], &settings)?;
    Ok((c, settings))
}

fn bake_args(c: &Case, area: &str, settings: &Path) -> Vec<String> {
    let mut a = s(&["bake", area]);
    a.extend(c.args(settings, "baked"));
    a
}

#[test]
fn bake_without_a_fetch() -> Result<()> {
    let c = Case::new()?;
    c.area("synthetic", &anchor_text(TOKYO, 4000.0)?)?;
    let settings = c.settings("bake", &[])?;
    let e = stop(&c, &bake_args(&c, "synthetic", &settings))?;
    assert_eq!(
        e,
        "synthetic: fetch @/data/raw/synthetic first: The system cannot find the path specified. (os error 3)"
    );
    nothing_written(&c.path("baked"))
}

#[test]
fn wrong_hash() -> Result<()> {
    let (c, settings) = fetched()?;
    let manifest = c.path(&format!("data/raw/synthetic/{RELEASE}/manifest.json"));
    let mut m: Value = serde_json::from_str(&fs::read_to_string(&manifest)?)?;
    m["types"]["building"]["sha256"] = json!("0".repeat(64));
    fs::write(&manifest, serde_json::to_vec(&m)?)?;
    let e = stop(&c, &bake_args(&c, "synthetic", &settings))?;
    assert_eq!(
        e,
        format!(
            "synthetic: release {RELEASE}: SHA-256 mismatch for @/data/raw/synthetic/{RELEASE}/building.parquet"
        )
    );
    nothing_written(&c.path("baked"))
}

#[test]
fn fetch_smaller_than_the_tiles() -> Result<()> {
    let (c, settings) = fetched()?;
    c.area("synthetic", &anchor_text(TOKYO, 9000.0)?)?;
    let e = stop(&c, &bake_args(&c, "synthetic", &settings))?;
    assert_eq!(
        e,
        "synthetic: fetch does not cover tiles and margin, fetch synthetic again with --force"
    );
    nothing_written(&c.path("baked"))
}

#[test]
fn large_text() -> Result<()> {
    use arrow_array::{Array, ArrayRef, LargeStringArray, RecordBatch, StringArray};
    use parquet::arrow::{ArrowWriter, arrow_reader::ParquetRecordBatchReaderBuilder};
    use sha2::{Digest, Sha256};
    let c = Case::new()?;
    let p = Place::new(TOKYO);
    let rows: Rows = [(
        "building",
        vec![feature(
            "b-class",
            p.rect(100.0, 100.0, 120.0, 120.0),
            json!({"class": "house", "sources": osm("w1@1")}),
        )],
    )]
    .into_iter()
    .collect();
    c.release(&rows)?;
    c.area("large", &anchor_text(TOKYO, 4000.0)?)?;
    let settings = c.settings("bake", &[])?;
    c.fetch(&["large"], &settings)?;
    let path = c.path(&format!("data/raw/large/{RELEASE}/building.parquet"));
    let batches: Vec<RecordBatch> =
        ParquetRecordBatchReaderBuilder::try_new(fs::File::open(&path)?)?
            .build()?
            .collect::<Result<_, _>>()?;
    let schema = batches[0].schema();
    let at = schema.index_of("class")?;
    let mut fields: Vec<_> = schema.fields().iter().map(|f| f.as_ref().clone()).collect();
    fields[at] = arrow_schema::Field::new("class", arrow_schema::DataType::LargeUtf8, true);
    let large = std::sync::Arc::new(arrow_schema::Schema::new(fields));
    let mut w = ArrowWriter::try_new(fs::File::create(&path)?, large.clone(), None)?;
    for b in &batches {
        let mut cols: Vec<ArrayRef> = b.columns().to_vec();
        let text = cols[at].as_any().downcast_ref::<StringArray>().unwrap();
        cols[at] = std::sync::Arc::new(LargeStringArray::from_iter(text.iter()));
        w.write(&RecordBatch::try_new(large.clone(), cols)?)?;
    }
    w.close()?;
    let manifest = path.with_file_name("manifest.json");
    let mut m: Value = serde_json::from_str(&fs::read_to_string(&manifest)?)?;
    let data = fs::read(&path)?;
    m["types"]["building"]["sha256"] = json!(format!("{:x}", Sha256::digest(&data)));
    m["types"]["building"]["file_bytes"] = json!(data.len());
    fs::write(&manifest, serde_json::to_vec_pretty(&m)?)?;
    let e = stop(&c, &bake_args(&c, "large", &settings))?;
    assert_eq!(
        e,
        format!(
            "large: chunk of the tiles [-2, -2] to [1, 1]: @/data/raw/large/{RELEASE}/building.parquet: column class has the type LargeUtf8, which the bake does not read"
        )
    );
    nothing_written(&c.path("baked"))
}

#[test]
fn coordinate_range() -> Result<()> {
    let (strip, size) = (8i64, 1000.0);
    let place = Place::new([8.5, 0.0]);
    let j = (place.forward([8.5, 47.0])[1] / size).floor();
    let c = Case::new()?;
    let rows: Rows = [(
        "building",
        vec![feature(
            "b-far",
            place.rect(400.0, j * size + 400.0, 420.0, j * size + 420.0),
            json!({"sources": osm("b-far")}),
        )],
    )]
    .into_iter()
    .collect();
    c.release(&rows)?;
    c.area("far", &format!("tiles = [[{strip}, 0, {j}]]\n"))?;
    let settings = c.settings(
        "bake",
        &[
            ("tiles", "mode", json!("grid")),
            ("tiles", "size_m", json!(size)),
            ("format", "unit_m", json!(0.001)),
        ],
    )?;
    c.fetch(&["far"], &settings)?;
    let e = stop(&c, &bake_args(&c, "far", &settings))?;
    assert_eq!(
        e,
        format!(
            "far: chunk of the tiles [0, 5207] to [0, 5207]: @/data/raw/far/{RELEASE}/building.parquet feature b-far: coordinates must lie within +-536870912 units to be cut"
        )
    );
    nothing_written(&c.path("baked"))
}

#[test]
fn point_without_tile() -> Result<()> {
    let c = Case::new()?;
    c.release(&Rows::new())?;
    c.area("tiny", &anchor_text(TOKYO, 1000.0)?)?;
    let settings = c.settings("bake", &[])?;
    c.fetch(&["tiny"], &settings)?;
    let [lon, lat] = Place::new(TOKYO).at(1000.0, 300.0);
    let ring = json!([[lon, lat], [lon + 1e-9, lat], [lon, lat + 1e-9]]);
    c.area(
        "tiny",
        &format!(
            "anchor = {}\npolygon = {}\n",
            terrabake_devkit::files::py_json(&json!(TOKYO))?,
            terrabake_devkit::files::py_json(&ring)?
        ),
    )?;
    let e = stop(&c, &bake_args(&c, "tiny", &settings))?;
    assert_eq!(e, "area tiny: its outline meets no tile");
    nothing_written(&c.path("baked"))
}

/// Settings that the bake refuses before it reads anything, each with its message.
#[test]
fn settings() -> Result<()> {
    let c = Case::new()?;
    c.area("synthetic", &anchor_text(TOKYO, 2000.0)?)?;
    type Changes<'a> = Vec<(&'a str, &'a str, Value)>;
    let cases: Vec<(Changes, &str, &str)> = vec![
        (
            vec![
                ("tiles", "size_m", json!(1000.0)),
                ("format", "block_m", json!(1500.0)),
                ("output", "join", json!(true)),
            ],
            "",
            "bake settings: with output.join, format.block_m (1500 m) must be a whole number of tile edges, tiles.size_m (1000 m)",
        ),
        (
            vec![("tiles", "margin_m", json!(2000.0))],
            "",
            "tiles.margin_m (2000 m) must cover twice heights.reach_m and heights.held_m (2 x 1400 m + 200 m)",
        ),
        (
            vec![("format", "zstd_level", json!(20))],
            "",
            "invalid zstd_level",
        ),
        (
            vec![("heights", "grade_motorway", json!(0.0))],
            "",
            "invalid height setting grade_motorway",
        ),
        (
            vec![("heights", "clearance_road_m", json!(-1.0))],
            "",
            "invalid height setting clearance_road_m",
        ),
        (
            vec![("walls", "wall_m", json!(0.0))],
            "",
            "invalid walls.wall_m",
        ),
        (
            vec![("green", "forest_source", json!("trees"))],
            "",
            "invalid green settings",
        ),
        (
            vec![("tolerance_m", "buildings", json!(-1.0))],
            "",
            "negative tolerance",
        ),
        (
            vec![("buildings", "min_area_m2", json!(-1.0))],
            "",
            "negative buildings.min_area_m2",
        ),
        (vec![("tiles", "chunk", json!(0))], "", "invalid chunk"),
        (
            vec![],
            "\n[infrastructure]\ntypes = [\"no_such_type\"]\n",
            "unknown infrastructure type no_such_type",
        ),
        (vec![], "", "unknown walls.no_such_key"),
    ];
    for (n, (changes, tail, message)) in cases.into_iter().enumerate() {
        let path = c.path(&format!("s{n}.toml"));
        let insert: &[(&str, &str)] = if message.starts_with("unknown walls") {
            &[("walls", "no_such_key = 1")]
        } else {
            &[]
        };
        let text = terrabake_devkit::files::settings_text(
            &terrabake_devkit::repo().join("bake.toml"),
            &changes,
            insert,
            tail,
        )?;
        fs::write(&path, text)?;
        let e = stop(&c, &bake_args(&c, "synthetic", &path))?;
        assert_eq!(e, message, "settings {n}");
    }
    nothing_written(&c.path("baked"))
}

/// Area files that the bake refuses, each with its message.
#[test]
fn areas() -> Result<()> {
    let c = Case::new()?;
    let settings = c.settings("bake", &[])?;
    let grid = c.settings("grid", &[("tiles", "mode", json!("grid"))])?;
    let cases: Vec<(&str, &Path, &str)> = vec![
        (
            "anchor = [139.753, 35.685]\nsize_m = [0, 1000]\n",
            &settings,
            "bad area size",
        ),
        (
            "anchor = [139.753, 35.685]\nbox = [10.0, 10.0, 11.0, 11.0]\n",
            &settings,
            "anchor outside box",
        ),
        (
            "anchor = [190.0, 35.685]\nsize_m = [1000, 1000]\n",
            &settings,
            "invalid anchor",
        ),
        (
            "polygon = [[1.0, 1.0], [2.0, 1.0], [2.0, 2.0]]\nsize_m = [1000, 1000]\n",
            &settings,
            "polygon and size_m are incompatible",
        ),
        (
            "tiles = [[8, 0, 0], [8, 0, 0]]\n",
            &grid,
            "invalid or duplicate grid tile",
        ),
        ("tiles = [[8, 0, 0]]\n", &settings, "expected grid tiles"),
    ];
    let mut wrong = vec![];
    for (n, (text, settings, message)) in cases.into_iter().enumerate() {
        let key = format!("a{n}");
        c.area(&key, text)?;
        // the fetch reads the area before it reads anything of the source
        let fetch = s(&[
            "fetch",
            &key,
            "--source",
            &c.s("none"),
            "--release",
            RELEASE,
            "--data-dir",
            &c.s("data"),
            "--areas-dir",
            &c.s("areas"),
            "--bake-settings",
            &settings.to_string_lossy(),
        ]);
        let e = stop(&c, &fetch)?;
        if e != message {
            wrong.push(format!("area {n}: {e:?}"));
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
    nothing_written(&c.path("data"))
}

/// The command line: an unknown command, flags another command reads, workers out of range.
#[test]
fn command_line() -> Result<()> {
    let c = Case::new()?;
    for (args, message) in [
        (
            s(&["bake", "x", "--workers", "0"]),
            "workers must be in 1..64",
        ),
        (s(&["bake", "../x"]), "invalid name ../x"),
    ] {
        assert_eq!(stop(&c, &args)?, message);
    }
    for (args, message) in [
        (
            s(&["no-such-command"]),
            "error: invalid value 'no-such-command'",
        ),
        (
            s(&["dump", "x", "--verify", "full"]),
            "error: dump does not take --verify\n",
        ),
        (
            s(&["bake", "x", "--area", "y"]),
            "error: bake does not take --area\n",
        ),
        (
            s(&["bake", "x", "--skip-credit-check"]),
            "error: bake does not take --skip-credit-check\n",
        ),
        (
            s(&["publish", "x", "y", "--area", "z", "--force"]),
            "error: publish does not take --force\n",
        ),
        (
            s(&["world", "run", "w", "--settings", "bake.toml"]),
            "error: world run does not take --settings\n",
        ),
    ] {
        let e = stop(&c, &args)?;
        assert!(e.starts_with(message), "{e}");
    }
    Ok(())
}

/// Joins refused: a set descriptor of another release, settings or tool, a tile of another
/// tool, damaged id files and source files; the joined files left as they were.
#[test]
fn joins() -> Result<()> {
    let case = runner::run(&cases::named("point-1000")?)?;
    let root = case.root().to_path_buf();
    let folder = root.join("baked/tiles");
    let set = folder.join("synthetic");
    let join: Vec<String> = {
        let mut a = s(&["join", "synthetic", "--ids"]);
        a.extend(case.args(&root.join("bake.toml"), "baked/tiles"));
        a
    };
    let before = hashes(&folder)?;
    let refuse = |path: &Path, data: Vec<u8>, message: &str| -> Result<()> {
        let original = fs::read(path)?;
        fs::write(path, data)?;
        let e = stop(&case, &join)?;
        fs::write(path, original)?;
        assert!(e.contains(message), "{message}: {e}");
        assert_eq!(hashes(&folder)?, before, "the set changed");
        Ok(())
    };
    let descriptor = set.join("set.json");
    for (field, wrong) in [
        ("release", json!("2099-02-01.0")),
        ("settings", json!({})),
        ("tool", json!({"version": "unknown"})),
    ] {
        let mut meta: Value = serde_json::from_str(&fs::read_to_string(&descriptor)?)?;
        meta["city"][field] = wrong;
        refuse(
            &descriptor,
            serde_json::to_vec(&meta)?,
            &format!("set {field}"),
        )?;
    }
    let ids_files = edits::files_ending(&set, ".ids.tsv")?;
    // a tile with two rows of one layer one after the other
    let (ids, lines, i) = ids_files
        .iter()
        .find_map(|p| {
            let text = fs::read_to_string(p).ok()?;
            let lines: Vec<String> = text.split_inclusive('\n').map(str::to_owned).collect();
            let i = (1..lines.len().saturating_sub(1))
                .find(|&i| lines[i].split('\t').next() == lines[i + 1].split('\t').next())?;
            Some((p.clone(), lines, i))
        })
        .expect("a same-layer pair");
    let joined = |l: &[String]| l.concat().into_bytes();
    refuse(
        &ids,
        [b"broken\n".to_vec(), joined(&lines[1..])].concat(),
        "header",
    )?;
    refuse(&ids, joined(&lines[..lines.len() - 1]), "missing id")?;
    let mut extra = lines.clone();
    extra[1] = format!("{}\textra\n", extra[1].trim_end());
    refuse(&ids, joined(&extra), "extra id fields")?;
    refuse(
        &ids,
        [joined(&lines), lines[1].clone().into_bytes()].concat(),
        "extra ids",
    )?;
    let mut layer = lines.clone();
    layer[1] = format!("junk\t{}", layer[1]);
    refuse(&ids, joined(&layer), "id layer")?;
    let mut swapped = lines.clone();
    swapped.swap(i, i + 1);
    refuse(&ids, joined(&swapped), "id index")?;
    let tile = PathBuf::from(ids.to_string_lossy().replace(".ids.tsv", ".city.parquet"));
    let other = terrabake_native::dev::rewrite_header(fs::read(&tile)?, "citymap", |h| {
        h["tool"] = json!({"version": "unknown"});
        Ok(())
    })?
    .expect("the header changes");
    refuse(&tile, other, "unsupported tool")?;
    nothing_written(&root.join("baked/none"))
}

use std::path::PathBuf;

/// Run the first `n` steps of a case (its edits included) in a folder of its own, its elevation
/// tiles served; the folder, the server and the case's definition.
fn steps(
    name: &str,
    n: usize,
) -> Result<(Case, Option<terrabake_devkit::server::Server>, cases::Def)> {
    use terrabake_devkit::cases::{Step, fill};
    let def = cases::named(name)?;
    let c = Case::new()?;
    def.write(c.root())?;
    let server = match &def.tiles {
        Some(t) => Some(terrabake_devkit::server::Server::routes(t.clone())?),
        None => None,
    };
    let base = server.as_ref().map(|s| s.base.clone()).unwrap_or_default();
    let terrain = c.path("terrain.toml");
    if terrain.exists() {
        fs::write(
            &terrain,
            fill(&fs::read_to_string(&terrain)?, c.root(), &base),
        )?;
    }
    for step in &def.steps[..n] {
        match step {
            Step::Run(a) => {
                let args: Vec<String> = a.iter().map(|x| fill(x, c.root(), &base)).collect();
                terrabake_devkit::case::native(&args)?;
            }
            Step::Edit(e, folder) => edits::apply(e, Path::new(&fill(folder, c.root(), &base)))?,
        }
    }
    Ok((c, server, def))
}

fn filled(c: &Case, def: &cases::Def, n: usize) -> Vec<String> {
    match &def.steps[n] {
        cases::Step::Run(a) => a.iter().map(|x| cases::fill(x, c.root(), "")).collect(),
        cases::Step::Edit(..) => panic!("step {n} is an edit"),
    }
}

/// A tile holding two nodes on one vertex: the join refuses it when it reads it and writes no
/// joined file.
#[test]
fn two_nodes() -> Result<()> {
    // the fold case: fetch, bake, (its edit), join
    let (c, _, def) = steps("join-equal-distance", 2)?;
    edits::apply("two_nodes", &c.path("baked"))?;
    let e = stop(&c, &filled(&c, &def, 3))?;
    assert_eq!(
        e,
        "fold: @/baked/fold/tiles/-1_0: row group 0 (layer segments, block 0): a feature's node vertices are not in increasing order"
    );
    assert!(!c.path("baked/fold.city.parquet").exists());
    Ok(())
}

/// Terrain stops: a terrain bake without city tiles, and one without a terrain fetch.
#[test]
fn terrain() -> Result<()> {
    // terrain-png: fetch, bake, fetch-terrain, (date), bake-terrain, join
    let (c, _server, def) = steps("terrain-png", 1)?;
    let e = stop(&c, &filled(&c, &def, 4))?;
    assert_eq!(
        e,
        "area tiny-tokyo: no city tiles and no joined city file in @/baked; the terrain bake takes the anchors of the city files: run `terrabake bake tiny-tokyo` first"
    );
    nothing_written(&c.path("baked"))?;
    let (c, _server, def) = steps("terrain-png", 2)?;
    let before = hashes(&c.path("baked"))?;
    let e = stop(&c, &filled(&c, &def, 4))?;
    assert_eq!(
        e,
        "tiny-tokyo: fetch @/data/raw/tiny-tokyo/terrain first: The system cannot find the path specified. (os error 3)"
    );
    assert_eq!(hashes(&c.path("baked"))?, before);
    Ok(())
}

/// The bake of the terrain at step `n` of a case, with one worker and with six, each into a
/// copy of the folder it bakes into: what each says when it stops, and the two folders.
fn one_and_six(c: &Case, def: &cases::Def, n: usize) -> Result<[(Option<String>, PathBuf); 2]> {
    let baked = c.s("baked");
    let copy = |workers: &str| -> Result<(Option<String>, PathBuf)> {
        let to = c.path(&format!("baked-{workers}"));
        for file in hashes(&c.path("baked"))?.keys() {
            let new = to.join(file);
            fs::create_dir_all(new.parent().unwrap())?;
            fs::copy(c.path("baked").join(file), new)?;
        }
        let mut args = filled(c, def, n);
        for a in &mut args {
            *a = a.replace("\\", "/").replace(
                &baked.replace('\\', "/"),
                &to.to_string_lossy().replace('\\', "/"),
            );
        }
        args.extend(s(&["--workers", workers]));
        let said = terrabake_devkit::case::native(&args).err();
        Ok((said.map(|e| e.to_string()), to))
    };
    Ok([copy("1")?, copy("6")?])
}

/// Terrain baked with one and with six workers: the same tiles and the same report, also in a
/// strip whose anchors take their points and sources from another area's terrain.
#[test]
fn terrain_with_one_and_six_workers() -> Result<()> {
    for name in [
        "terrain-webp",
        "terrain-edge",
        "terrain-grid",
        "terrain-anchors-far-tokyo",
        "terrain-anchors-tiny-tokyo",
    ] {
        let def = cases::named(name)?;
        let bakes = |s: &cases::Step| matches!(s, cases::Step::Run(a) if a[0] == "bake-terrain");
        let n = def.steps.iter().rposition(bakes).unwrap();
        let (c, _server, def) = steps(name, n)?;
        let [(one, a), (six, b)] = one_and_six(&c, &def, n)?;
        assert_eq!((one, six), (None, None), "{name}");
        let found = terrabake_devkit::tools::compare::compare(&a, &b)?;
        assert_eq!(found, Vec::<String>::new(), "{name}");
    }
    Ok(())
}

/// Elevation tiles the fetch did not ask for: one and six workers name the same one and leave
/// the set as it was.
#[test]
fn elevation_tile_not_fetched() -> Result<()> {
    let (c, _server, def) = steps("terrain-png", 4)?;
    let before = hashes(&c.path("baked"))?;
    let manifest = hashes(&c.path("data"))?
        .into_keys()
        .find(|f| f.contains("/terrain/") && f.ends_with("manifest.json"))
        .unwrap();
    let manifest = c.path("data").join(manifest);
    let mut m: Value = serde_json::from_str(&fs::read_to_string(&manifest)?)?;
    let finest = |t: &Value| t["zoom"] == 17;
    let mut taken = 0;
    for list in ["tiles", "absent"] {
        if let Some(tiles) = m[list].as_array_mut() {
            let all = tiles.len();
            tiles.retain(|t| !finest(t) || t["x"].as_i64().unwrap() % 2 == 0);
            taken += all - tiles.len();
        }
    }
    assert!(taken > 0);
    fs::write(&manifest, serde_json::to_vec(&m)?)?;
    let [(one, a), (six, b)] = one_and_six(&c, &def, 4)?;
    let one = one.unwrap();
    assert!(
        one.contains("which the fetch did not ask for); run `terrabake fetch-terrain"),
        "{one}"
    );
    assert_eq!(Some(one), six);
    assert_eq!(hashes(&a)?, before);
    assert_eq!(hashes(&b)?, before);
    Ok(())
}

/// A grid holding tiles of 1 000 m refuses a bake of 500 m into it.
#[test]
fn grid() -> Result<()> {
    let (c, _, def) = steps("grid", 2)?;
    let before = hashes(&c.path("baked"))?;
    let half = c.settings(
        "half",
        &[
            ("tiles", "mode", json!("grid")),
            ("tiles", "size_m", json!(500.0)),
        ],
    )?;
    let mut args = filled(&c, &def, 1);
    let at = args.iter().position(|a| a == "--settings").unwrap();
    args[at + 1] = half.to_string_lossy().into_owned();
    let e = stop(&c, &args)?;
    assert_eq!(e, "synthetic: @/baked/grid/set.json differs for size_m");
    assert_eq!(hashes(&c.path("baked"))?, before);
    Ok(())
}
