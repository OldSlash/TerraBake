//! The bake cases of `terrabake_devkit::cases`: each baked (and joined) from its generated input,
//! its files checked against `testdata/expected/<case>.json`, then baked again with four workers
//! to the same files. `TERRABAKE_RECORD=1` records the expected outputs again;
//! `TERRABAKE_CASE=<name>` runs one case.
use anyhow::{Context, Result, ensure};
use std::{collections::BTreeMap, fs, path::Path, sync::Mutex};
use terrabake_devkit::{
    case::Case,
    cases::{self, Def},
    edits::{baked_ids, files_ending, segment_heights},
    expected::is_report,
    files::hashes,
    runner,
};

/// A map baked without the data enhancement and enhanced afterwards (`terrabake enhance`) is the one baked with it, `wanted`; what cannot be
/// enhanced is refused, and nothing is written over.
fn enhanced_afterwards(plain: &Path, name: &str, wanted: &[u8]) -> Result<()> {
    let file = plain.join(name);
    let before = fs::read(&file)?;
    let (h, _) = terrabake_native::read_city(before.clone())?;
    ensure!(
        h["data_enhancement"] == false,
        "it is enhanced from the first"
    );
    let folder = plain.with_file_name("enhanced");
    let run = |file: &Path, out: &Path| -> Result<()> {
        let argv = [
            Path::new("terrabake"),
            Path::new("enhance"),
            file,
            Path::new("--out"),
            out,
        ];
        let args = terrabake_native::Args::read(argv.map(Path::as_os_str))?;
        terrabake_native::run(&args, &false.into()).map(|_| ())
    };
    run(&file, &folder)?;
    ensure!(
        fs::read(folder.join(name))? == wanted,
        "it differs from the map baked enhanced"
    );
    ensure!(fs::read(&file)? == before, "the map itself was changed");
    ensure!(folder.join("synthetic.NOTICE.txt").is_file(), "no notice");
    let refused = |file: &Path, out: &Path, why: &str| -> Result<()> {
        let e = run(file, out).err().context("it was not refused")?;
        ensure!(format!("{e:#}").contains(why), "{e:#}");
        Ok(())
    };
    refused(&file, &folder, "--force")?;
    refused(&file, plain, "there already")?;
    refused(
        &folder.join(name),
        &folder.join("twice"),
        "enhanced already",
    )
}

/// The tiles of a set enhanced (`terrabake enhance <folder>`) hold the houses and the trees of the map joined and enhanced, `wanted`, and say something of
/// every road that says it.
fn enhanced_tiles(set: &Path, wanted: &[terrabake_native::Row]) -> Result<()> {
    let out = set.with_file_name("sets");
    let run = |argv: &[&std::ffi::OsStr]| -> Result<()> {
        let args = terrabake_native::Args::read(argv)?;
        terrabake_native::run(&args, &false.into()).map(|_| ())
    };
    let argv = [
        "terrabake".as_ref(),
        "enhance".as_ref(),
        set.as_os_str(),
        "--out".as_ref(),
        out.as_os_str(),
    ];
    run(&argv)?;
    let made = out.join("synthetic");
    let mut rows = vec![];
    for tile in files_ending(&made, ".city.parquet")? {
        let (h, own) = terrabake_native::read_city(fs::read(&tile)?)?;
        ensure!(h["data_enhancement"] == true, "a tile does not say it");
        rows.extend(own);
    }
    for layer in [1, 6] {
        let told = |rows: &[terrabake_native::Row]| {
            let of = rows.iter().filter(|r| r.layer == layer);
            let mut of: Vec<_> = of
                .map(|r| {
                    (
                        r.points().collect::<Vec<_>>(),
                        r.min,
                        r.height,
                        r.over,
                        r.mouths.clone(),
                        r.mapped,
                    )
                })
                .collect();
            of.sort();
            of
        };
        ensure!(
            told(&rows) == told(wanted),
            "layer {layer} differs from the joined map"
        );
    }
    let widths = |rows: &[terrabake_native::Row]| -> std::collections::BTreeSet<i32> {
        let roads = rows.iter().filter_map(|r| r.road.as_ref());
        roads
            .flat_map(|road| road.spans.as_chunks::<4>().0)
            .filter(|s| s[0] == terrabake_reader::SPAN_WIDTH)
            .map(|s| s[1])
            .collect()
    };
    ensure!(
        widths(&rows) == widths(wanted),
        "other widths: {:?}, {:?}",
        widths(&rows),
        widths(wanted)
    );
    // twice is refused, and what is there is not written over
    ensure!(run(&argv).is_err(), "it wrote over the set");
    let twice = out.join("twice");
    let again = [
        "terrabake".as_ref(),
        "enhance".as_ref(),
        made.as_os_str(),
        "--out".as_ref(),
        twice.as_os_str(),
    ];
    let e = run(&again)
        .err()
        .context("an enhanced set was not refused")?;
    ensure!(format!("{e:#}").contains("enhanced already"), "{e:#}");
    Ok(())
}

/// The checks of a case beyond its files.
fn checks(name: &str, case: &Case) -> Result<()> {
    let baked = case.path("baked");
    match name {
        n if n.starts_with("point-") => {
            let joined = baked.join("tiles/synthetic.city.parquet");
            let (h, _) = terrabake_native::read_city(fs::read(&joined)?)?;
            ensure!(h["layers"]["segments"] == 2, "joined file without segments");
            let a = fs::read(baked.join("tiles/synthetic.city.parquet"))?;
            let b = fs::read(baked.join("joined/synthetic.city.parquet"))?;
            ensure!(
                a == b,
                "joined city file differs with and without identifiers"
            );
            ensure!(files_ending(&baked.join("joined"), ".ids.tsv")?.is_empty());
            ensure!(files_ending(&baked.join("joined"), ".sources.parquet")?.is_empty());
        }
        "corrections" => {
            let name = "synthetic.city.parquet";
            let data = fs::read(baked.join(name))?;
            let (h, rows) = terrabake_native::read_city(data.clone())?;
            ensure!(h["data_enhancement"] == true, "the header does not say it");
            ensure!(
                data == fs::read(case.path("again").join(name))?,
                "the join of the tiles differs from the bake that joins"
            );
            let ids = fs::read_to_string(baked.join("synthetic.ids.tsv"))?;
            ensure!(ids.lines().count() == rows.len() + 1, "an id per feature");
            enhanced_afterwards(&case.path("plain"), name, &data)?;
            enhanced_tiles(&case.path("again/synthetic"), &rows)?;
            let some = [
                (rows.iter()).any(|r| {
                    r.road.as_ref().is_some_and(|road| {
                        (road.spans.as_chunks::<4>().0.iter())
                            .any(|s| s[0] == terrabake_reader::SPAN_SHIFT)
                    })
                }),
                rows.iter().any(|r| r.over > 0 && r.min > 0),
                rows.iter().filter(|r| !r.mouths.is_empty()).count() == 1,
                rows.iter().filter(|r| r.mapped.is_some()).count() == 1,
            ];
            ensure!(some == [true; 4], "line, roof, passage, tree: {some:?}");
            for tile in files_ending(&baked.join("synthetic"), ".city.parquet")? {
                let (h, _) = terrabake_native::read_city(fs::read(&tile)?)?;
                ensure!(h["data_enhancement"] == false, "a tile holds corrections");
            }
        }
        "wide-chunk" => {
            let ids = baked_ids(&baked)?;
            for id in ["b-edge", "t-edge", "rp-edge"] {
                ensure!(ids.contains(id), "{id} at the chunk's north edge not held");
            }
        }
        "infra" => {
            let tile = files_ending(&baked, ".city.parquet")?;
            let (h, _) = terrabake_native::read_city(fs::read(&tile[0])?)?;
            ensure!(
                h["settings"]["infrastructure"]["types"] == serde_json::json!(["power", "tower"])
            );
        }
        "along" => {
            let z = segment_heights(&baked)?;
            let on: Vec<i32> = z["s-on"].concat();
            let top = *on.iter().max().unwrap();
            let at = on.iter().position(|&v| v == 75);
            ensure!(
                top == 75 && (at == Some(0) || at == Some(on.len() - 1)),
                "s-on {on:?}"
            );
            // nothing holds its level up
            ensure!(z["s-beside"].concat().into_iter().all(|v| v == 0));
        }
        "parts" => {
            let ids = baked_ids(&baked)?;
            ensure!(!ids.contains("s-two") && ids.contains("s-one"));
        }
        "hump" => {
            let top = segment_heights(&baked)?["s-long"]
                .concat()
                .into_iter()
                .max();
            ensure!(top == Some(75), "hump top {top:?}");
        }
        "levels" => {
            let all = segment_heights(&baked)?;
            for (id, heights) in &all {
                let z = if ["r-viaduct", "r-bank"].contains(&id.as_str()) {
                    65
                } else {
                    0
                };
                ensure!(
                    heights.concat().into_iter().all(|v| v == z),
                    "{id} {heights:?}"
                );
            }
            let report = fs::read_to_string(baked.join("levels/report.json"))?;
            let report: serde_json::Value = serde_json::from_str(&report)?;
            let m = &report["figures"]["segments"]["heights"]["level_without_bridge_m"];
            // the viaduct and the bank; the tram
            let [up, down] = ["held_up", "on_the_ground"].map(|k| m["rail"][k].as_f64());
            let near = |a: Option<f64>, b: f64| a.is_some_and(|a| (a - b).abs() < 1.0);
            ensure!(near(up, 2600.0) && near(down, 1200.0), "{m}");
            ensure!(m["roads"]["held_up"] == 0.0 && m["walks"]["on_the_ground"] == 0.0);
        }
        "bridges" => {
            let z = segment_heights(&baked)?;
            let top = |id: &str| z[id].concat().into_iter().max();
            // the walk comes down with its road, and the stairs end at the walk
            ensure!(top("s-deck") == Some(65) && top("s-walk") == Some(65));
            ensure!(
                z["s-walk"].concat().iter().any(|&v| v < 20),
                "{:?}",
                z["s-walk"]
            );
            ensure!(top("s-stairs") <= Some(65), "{:?}", z["s-stairs"]);
            let mut widths = std::collections::BTreeSet::new();
            for tile in files_ending(&baked, ".city.parquet")? {
                let (_, rows) = terrabake_native::read_city(fs::read(&tile)?)?;
                for road in rows.iter().filter_map(|r| r.road.as_ref()) {
                    let spans = road.spans.as_chunks::<4>().0.iter();
                    widths.extend(spans.filter(|s| s[0] == 4).map(|s| s[1]));
                }
            }
            // five lanes, and two in place of the 30.5 m
            ensure!(widths.iter().copied().eq([75, 173]), "{widths:?}");
            let report = fs::read_to_string(baked.join("bridges/report.json"))?;
            let report: serde_json::Value = serde_json::from_str(&report)?;
            let figures = &report["figures"]["segments"];
            let m = &figures["bridge_road_width_m"];
            let near = |k: &str, b: f64| m[k].as_f64().is_some_and(|a| (a - b).abs() < 1.0);
            let ok = near("from_lanes", 300.0)
                && near("stated_and_replaced_by_lanes", 800.0)
                && near("lanes_not_known", 800.0);
            ensure!(ok, "{m}");
            ensure!(figures["bridge_rows_without_a_number_of_lanes"] == 1);
        }
        "outline-sliver" => {
            let strips: Vec<String> = fs::read_dir(baked.join("grid"))?
                .filter_map(|e| e.ok())
                .filter(|e| e.path().is_dir())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .collect();
            ensure!(strips == ["8"], "strips {strips:?}");
        }
        "outline-line" => {
            ensure!(baked.join("grid/9/-39_5207.city.parquet").is_file());
        }
        _ => {}
    }
    polygons_valid(&baked)
}

/// Every polygon a case wrote in a city file: each ring of three points or more with an
/// area, and each polygon, a shell with its holes, valid.
fn polygons_valid(baked: &Path) -> Result<()> {
    for file in files_ending(baked, ".city.parquet")? {
        let (_, rows) = terrabake_native::read_city(fs::read(&file)?)?;
        for (n, r) in rows.iter().enumerate() {
            if !matches!(r.layer, 1 | 3 | 5 | 8 | 11) {
                continue;
            }
            let mut polygons: Vec<Vec<Vec<[f64; 2]>>> = vec![];
            for p in r.parts.iter().filter(|p| p.role <= 1) {
                let twice: i128 = p
                    .pts
                    .iter()
                    .zip(p.pts.iter().cycle().skip(1))
                    .map(|(a, b)| a[0] as i128 * b[1] as i128 - b[0] as i128 * a[1] as i128)
                    .sum();
                ensure!(
                    p.pts.len() >= 3 && twice != 0,
                    "{}: row {n} of layer {}: a ring without area",
                    file.display(),
                    r.layer
                );
                let ring = p.pts.iter().map(|q| [q[0] as f64, q[1] as f64]).collect();
                match polygons.last_mut() {
                    Some(last) if p.role == 1 => last.push(ring),
                    _ => polygons.push(vec![ring]),
                }
            }
            for polygon in &polygons {
                ensure!(
                    terrabake_native::dev::valid_polygon(polygon),
                    "{}: row {n} of layer {}: an invalid polygon",
                    file.display(),
                    r.layer
                );
            }
        }
    }
    Ok(())
}

fn tiles_of(folder: &Path) -> Result<BTreeMap<String, String>> {
    Ok(hashes(folder)?
        .into_iter()
        .filter(|(k, _)| k.ends_with(".city.parquet") && !is_report(k))
        .collect())
}

#[test]
fn bake_cases() -> Result<()> {
    let only = std::env::var("TERRABAKE_CASE").ok();
    let defs: Vec<Def> = cases::all()?
        .into_iter()
        .filter(|d| {
            only.as_deref()
                .is_none_or(|n| n.split(',').any(|n| n == d.name))
        })
        .collect();
    let failed = Mutex::new(Vec::<String>::new());
    let worlds = Mutex::new(BTreeMap::<String, BTreeMap<String, String>>::new());
    let next = Mutex::new(0usize);
    std::thread::scope(|s| {
        for _ in 0..4 {
            s.spawn(|| {
                loop {
                    let n = {
                        let mut n = next.lock().unwrap();
                        *n += 1;
                        *n - 1
                    };
                    let Some(def) = defs.get(n) else { break };
                    let result = runner::run(def).and_then(|case| {
                        checks(&def.name, &case).with_context(|| def.name.clone())?;
                        if def.name.starts_with("world-") {
                            worlds
                                .lock()
                                .unwrap()
                                .insert(def.name.clone(), tiles_of(&case.path("baked"))?);
                        }
                        Ok(())
                    });
                    if let Err(e) = result {
                        failed.lock().unwrap().push(format!("{}: {e:#}", def.name));
                    }
                }
            });
        }
    });
    let failed = failed.into_inner().unwrap();
    assert!(
        failed.is_empty(),
        "{} of {} cases failed:\n{}",
        failed.len(),
        defs.len(),
        failed.join("\n")
    );
    let worlds = worlds.into_inner().unwrap();
    if worlds.len() == 3 {
        let mut it = worlds.values();
        let first = it.next().unwrap();
        assert_eq!(first.len(), 6, "six world tiles");
        assert!(it.all(|w| w == first), "the world's runs wrote other tiles");
    }
    Ok(())
}
