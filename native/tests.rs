use super::*;

fn settings_fixture() -> settings::Bake {
    settings::shipped().unwrap()
}

/// The shipped bake settings file with `[section] key` set to `value`.
fn settings_file(section: &str, key: &str, value: Value) -> Result<Value> {
    let mut file: Value = toml::from_str(include_str!("../bake.toml"))?;
    file[section][key] = value;
    Ok(file)
}

#[test]
fn projection_sample() -> Result<()> {
    let g = Grid::new([137.64, 36.26], None, 1000., 0.1)?;
    assert_eq!(g.forward(g.anchor), [0., 0.]);
    assert_eq!(
        g.bbox([-1000., -1000., 0., 0.]),
        [
            137.62887242002404,
            36.25098752998269,
            137.64,
            36.25999999999973
        ]
    );
    // a point exactly 90 degrees of longitude away
    let g = Grid::new([83.21333, 53.16972], None, 1000., 0.1)?;
    let far = g.forward([173.2133299, 52.9381707]);
    assert!(far.iter().all(|v| v.is_finite()), "{far:?}");
    Ok(())
}

#[test]
fn strips_and_signed_grid() -> Result<()> {
    let mut s = settings_fixture();
    s.tiles.mode = settings::Mode::Grid;
    let sets = grids(&json!({"tiles":[[-71,3,-2],[4,0,1],[4,0,1]]}), &s)?;
    assert_eq!(sets.len(), 2);
    assert_eq!(sets[0].0.anchor, [-70.5, 0.]);
    assert_eq!(sets[1].1, [[0, 1]]);
    assert_eq!(owner([-1, -10000], 10000), [-1, -1]);
    assert_eq!(morton([1, 2], [0, 0]), 9);
    assert_eq!(quant([0.25, -0.25], 10.), [3, -3]);
    assert_eq!(geometry::crossing([-1, -3], [1, 0], 0, 0), [0, -2]);
    assert_eq!(geometry::crossing([1, 0], [-1, -3], 0, 0), [0, -2]);
    Ok(())
}

#[test]
fn read_box_reaches_the_north_edge_of_a_wide_chunk() -> Result<()> {
    // 8 x 8 tiles of 4 km, 32 km wide and centred on the meridian of strip 8, at 47° N
    let g = Grid::new([8.5, 0.], Some(8), 4000., 0.1)?;
    let j0 = (g.forward([8.5, 47.])[1] / 4000.).floor() as i32 - 4;
    let (lo, hi) = ([-4, j0], [3, j0 + 7]);
    let corners = g.bbox(g.extent(lo, hi, 10.));
    let read = raw::read_box(&g, lo, hi, 10.);
    assert!(acquire::contains(read, corners));
    // metres along the meridian from the corner box's north to the read box's
    let beyond = g.forward([8.5, read[3]])[1] - g.forward([8.5, corners[3]])[1];
    assert!(beyond > 10., "{beyond} m");
    Ok(())
}

/// A raw row of the reading tests: its id and its box as xmin, ymin, xmax, ymax, or no box.
type BoxedRow = (String, Option<[Option<f64>; 4]>);

/// A raw file of the type `ty` with the columns the bake reads, one row group per entry of
/// `groups`. Segments are the line `line` gives for their id; the other types have no geometry.
fn raw_file<'a>(
    path: &Path,
    ty: &str,
    groups: &[Vec<BoxedRow>],
    line: impl Fn(&str) -> &'a [u8],
) -> Result<()> {
    use arrow_array::*;
    use arrow_schema::{DataType as D, Field, Schema};
    use std::sync::Arc;
    let dataset = D::Struct(vec![Field::new("dataset", D::Utf8, true)].into());
    let mut columns = vec![
        ("subtype", D::Utf8),
        ("class", D::Utf8),
        (
            "sources",
            D::List(Arc::new(Field::new("item", dataset, true))),
        ),
    ];
    columns.extend(match ty {
        "building" => vec![
            ("height", D::Float64),
            ("num_floors", D::Int32),
            ("min_height", D::Float64),
            ("has_parts", D::Boolean),
            ("is_underground", D::Boolean),
        ],
        "segment" => [
            "subclass",
            "road_flags_json",
            "rail_flags_json",
            "connectors_json",
            "access_restrictions_json",
            "level_rules_json",
            "width_rules_json",
        ]
        .map(|k| (k, D::Utf8))
        .to_vec(),
        "infrastructure" => {
            let pair = D::Struct(
                vec![
                    Field::new("key", D::Utf8, false),
                    Field::new("value", D::Utf8, true),
                ]
                .into(),
            );
            let tags = D::Map(Arc::new(Field::new("key_value", pair, false)), false);
            vec![
                ("height", D::Float64),
                ("level", D::Int32),
                ("source_tags", tags),
            ]
        }
        "land" => vec![("elevation", D::Int32)],
        "land_cover" => vec![(
            "cartography",
            D::Struct(vec![Field::new("min_zoom", D::Int32, true)].into()),
        )],
        _ => vec![],
    });
    let corners = ["xmin", "ymin", "xmax", "ymax"].map(|k| Field::new(k, D::Float64, true));
    let mut fields = vec![
        Field::new("id", D::Utf8, false),
        Field::new("geometry_wkb", D::Binary, true),
        Field::new("bbox", D::Struct(corners.to_vec().into()), true),
    ];
    fields.extend(columns.iter().map(|(k, t)| Field::new(*k, t.clone(), true)));
    let schema = Arc::new(Schema::new(fields));
    let mut writer =
        parquet::arrow::ArrowWriter::try_new(fs::File::create(path)?, schema.clone(), None)?;
    for rows in groups {
        let n = rows.len();
        let boxed = Int32Array::from_iter(rows.iter().map(|(_, b)| b.map(|_| 0)));
        let sides = (0..4)
            .map(|k| {
                let side = rows.iter().map(|(_, b)| b.and_then(|b| b[k]));
                Arc::new(Float64Array::from_iter(side)) as ArrayRef
            })
            .collect();
        let geometry = rows
            .iter()
            .map(|(id, _)| (ty == "segment").then(|| line(id)));
        let mut arrays: Vec<ArrayRef> = vec![
            Arc::new(StringArray::from_iter_values(rows.iter().map(|(id, _)| id))),
            Arc::new(BinaryArray::from_iter(geometry)),
            Arc::new(StructArray::try_new(
                corners.to_vec().into(),
                sides,
                boxed.nulls().cloned(),
            )?),
        ];
        for (k, t) in &columns {
            arrays.push(if ty == "segment" && *k == "subtype" {
                Arc::new(StringArray::from_iter_values(std::iter::repeat_n(
                    "road", n,
                )))
            } else {
                new_null_array(t, n)
            });
        }
        writer.write(&RecordBatch::try_new(schema.clone(), arrays)?)?;
        writer.flush()?;
    }
    writer.close()?;
    Ok(())
}

#[test]
fn rows_are_taken_by_their_box() -> Result<()> {
    let tmp = pipeline::Stage::new(Path::new("target"), "rows-by-box")?;
    let s = settings_fixture();
    let g = Grid::new([137.64, 36.26], None, 1000., 0.1)?;
    let mut line = vec![1, 2, 0, 0, 0, 2, 0, 0, 0];
    for x in [400., 600.] {
        line.extend(g.inverse([x, 500.]).into_iter().flat_map(f64::to_le_bytes));
    }
    for (ty, layers) in TYPES {
        // the box the bake reads the type in: the tile, for segments with the margin
        let [w0, s0, e0, n0] = g.extent([0, 0], [0, 0], if ty == "segment" { 3000. } else { 0. });
        let [w, south, e, north] =
            acquire::border(&g, [w0 - 10., s0 - 10., e0 + 10., n0 + 10.], 100.);
        let (x, y) = ((w + e) / 2., (south + north) / 2.);
        let row = |id: &str, b: [f64; 4]| (id.to_owned(), Some(b.map(Some)));
        let inside = |id: &str| row(id, [x, y, x, y]);
        let edges = vec![
            inside("inside"),
            row("around", [w - 1., south - 1., e + 1., north + 1.]),
            row("on west", [w - 1., y, w, y]),
            row("off west", [w - 1., y, w.next_down(), y]),
            row("on east", [e, y, e + 1., y]),
            row("off east", [e.next_up(), y, e + 1., y]),
            row("on south", [x, south - 1., x, south]),
            row("off south", [x, south - 1., x, south.next_down()]),
            row("on north", [x, north, x, north + 1.]),
            row("off north", [x, north.next_up(), x, north + 1.]),
            row("on the corner", [w - 1., south - 1., w, south]),
            row("no number", [f64::NAN, y, x, y]),
        ];
        // the statistics of the first of these leave it out, those of the second do not
        let east = vec![
            row("east 1", [e + 1., y, e + 1., y]),
            row("east 2", [e + 2., y, e + 2., y]),
        ];
        let sides = vec![
            row("west", [w - 1., y, w - 1., y]),
            row("east", [e + 1., y, e + 1., y]),
        ];
        let nulls = vec![
            inside("before null"),
            ("null before a row outside".into(), None),
            row("outside", [w - 1., y, w - 1., y]),
            ("null before a row inside".into(), None),
            inside("after null"),
            ("null xmin".into(), Some([None, Some(y), Some(x), Some(y)])),
            ("null at the end".into(), None),
        ];
        // more than one batch, every seventh row inside
        let many = (0..5000)
            .map(|i| match i % 7 {
                0 => inside(&format!("many {i}")),
                _ => row(&format!("many {i}"), [e + 1., y, e + 1., y]),
            })
            .collect();
        let path = tmp.0.join(format!("{ty}.parquet"));
        raw_file(&path, ty, &[edges, east, sides, nulls, many], |_| &line)?;
        let mut tiles = Tiles::from([([0, 0], vec![])]);
        let cancel = AtomicBool::new(false);
        let found = raw::run(&[(ty, path)], &mut tiles, &g, &s, layers, &cancel)?;

        let taken = [
            "inside",
            "around",
            "on west",
            "on east",
            "on south",
            "on north",
            "on the corner",
            "before null",
            // a missing number reads as what the reader left in its place: the null row's
            // slot holds the numbers of a row after it, a slot past them 0
            "null before a row inside",
            "after null",
            "null xmin",
        ];
        let many = (0..5000).step_by(7).map(|i| format!("many {i}"));
        let mut expected: Vec<String> = taken.map(String::from).into_iter().chain(many).collect();
        assert_eq!(
            found.read[ty],
            json!({"rows": expected.len(), "row_groups": 5, "row_groups_read": 4, "rows_in_groups_read": 5021}),
            "{ty}"
        );
        if ty == "segment" {
            // the network is baked in the order of the ids
            expected.sort();
            let rows: Vec<_> = tiles[&[0, 0]].iter().map(|r| r.id.to_string()).collect();
            assert_eq!(rows, expected);
        } else if ty != "building" {
            // one label per row and layer; a building without a geometry has none
            let mut keys: Vec<_> = found.labels.iter().map(|(_, k, _)| *k).collect();
            keys.dedup();
            let expected: Vec<_> = expected.iter().map(|id| key(id)).collect();
            assert_eq!(keys, expected, "{ty}");
        }
    }
    Ok(())
}

/// Two rows that cannot be read, in one batch and in two: with one worker and with eight the
/// first in the reading order is named, and so are the rows of a file without a fault in it.
#[test]
fn the_first_bad_row_is_named_whatever_the_workers() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let s = settings_fixture();
    let g = Grid::new([137.64, 36.26], None, 1000., 0.1)?;
    let mut line = vec![1, 2, 0, 0, 0, 2, 0, 0, 0];
    for x in [400., 600.] {
        line.extend(g.inverse([x, 500.]).into_iter().flat_map(f64::to_le_bytes));
    }
    let [x, y] = g.inverse([500., 500.]);
    let rows: Vec<BoxedRow> = (0..9000)
        .map(|i| (format!("row {i}"), Some([x, y, x, y].map(Some))))
        .collect();
    let read = |path: &Path, workers: usize| {
        pool(workers)?.install(|| {
            let mut tiles = Tiles::from([([0, 0], vec![])]);
            let files = [("segment", path.to_owned())];
            raw::run(&files, &mut tiles, &g, &s, &[2], &AtomicBool::new(false))?;
            Ok::<_, anyhow::Error>(tiles[&[0, 0]].iter().map(|r| r.id.clone()).collect())
        })
    };
    let path = tmp.path().join("good.parquet");
    raw_file(&path, "segment", std::slice::from_ref(&rows), |_| &line)?;
    let one: Vec<_> = read(&path, 1)?;
    assert_eq!(one.len(), rows.len());
    assert_eq!(one, read(&path, 8)?);
    for bad in [["row 300", "row 4000"], ["row 4000", "row 4100"]] {
        let path = tmp.path().join("bad.parquet");
        raw_file(&path, "segment", std::slice::from_ref(&rows), |id| {
            if bad.contains(&id) { &[1] } else { &line }
        })?;
        let said = |workers| {
            read(&path, workers)
                .map(|_| ())
                .map_err(|e| format!("{e:#}"))
        };
        let one = said(1).unwrap_err();
        assert!(one.contains(&format!("feature {}: ", bad[0])), "{one}");
        for _ in 0..20 {
            assert_eq!(said(8).unwrap_err(), one);
        }
    }
    Ok(())
}

/// The threads of a terrain bake: the flag as given, else 6, at most one per processor.
#[test]
fn workers_of_a_terrain_bake() -> Result<()> {
    let processors = std::thread::available_parallelism()?.get();
    let threads = |flag: &[&str]| -> Result<usize> {
        let argv = ["terrabake", "bake-terrain", "a"].iter().chain(flag);
        Ok(Args::read(argv)?.threads())
    };
    assert_eq!(threads(&[])?, 6.min(processors));
    assert_eq!(threads(&["--workers", "1"])?, 1);
    assert_eq!(threads(&["--workers", "64"])?, 64);
    Ok(())
}

fn segment() -> Row {
    Row {
        layer: 2,
        kind: 1,
        parts: vec![Part {
            role: 0,
            pts: vec![[-10, 6], [0, 6], [10, 6]],
        }],
        road: Some(Box::new(Road {
            nodes: vec![(0, 12), (1, 18), (2, 12)],
            spans: vec![1, 0, 0, 2],
            ..Road::default()
        })),
        zs: vec![0, 35, 0],
        id: "crossing".into(),
        ..Row::default()
    }
}

#[test]
fn cuts_keep_original_vertex_and_find_remote_anchor() -> Result<()> {
    let g = Grid::new([0., 0.], None, 1000., 0.1)?;
    let mut tiles = Tiles::from([([-1, 0], vec![]), ([0, 0], vec![])]);
    lines::cut(&mut tiles, &g, segment(), &[0., 1., 2.]);
    assert_eq!(tiles[&[-1, 0]][0].cuts, [0, 2]);
    assert_eq!(tiles[&[0, 0]][0].cuts, [2, 0]);
    let chains = tiles
        .into_iter()
        .map(|(t, r)| (t, lines::retain(r)))
        .collect();
    let seams = lines::seams(&chains, g.unit);
    assert_eq!(seams[&[-1, 0]].anchors, [100, 10, 0]);
    assert_eq!(seams[&[0, 0]].anchors, [100, -10, 0]);
    Ok(())
}

fn city_header() -> Value {
    let g = Grid::new([0., 0.], None, 1000., 0.1).unwrap();
    json!({"system": g.system(), "extent_m": [0,0,1000,1000], "unit_m": g.unit,
        "block_m": 1000, "block_min": [0,0], "blocks_x": 1})
}

#[test]
fn graph_round_trip_and_corruption() -> Result<()> {
    let mut rows = vec![segment()];
    number_nodes(&mut rows);
    let mut bytes = codec::city(&rows, city_header(), true, 3)?;
    let (h, reloaded) = read_city(bytes.clone())?;
    let r = &reloaded[0];
    assert_eq!(r.road.as_ref().unwrap().nodes, [(0, 0), (1, 1), (2, 0)]);
    assert_eq!(r.zs, [0, 35, 0]);
    assert_eq!(r.parts[0].pts, rows[0].parts[0].pts);
    let pos = h["row_groups"][0]["start"].as_u64().unwrap() as usize;
    bytes[pos] ^= 1;
    assert!(
        read_city(bytes)
            .unwrap_err()
            .to_string()
            .contains("checksum")
    );
    assert!(read_city(b"PAR1".to_vec()).is_err());
    Ok(())
}

#[test]
fn raw_integrity_and_rollback() -> Result<()> {
    let tmp = pipeline::Stage::new(Path::new("target"), "raw-integrity")?;
    let p = tmp.0.join("old");
    fs::write(&p, b"preserve")?;
    let manifest = json!({"types":{"building":{"file":"building.parquet","sha256":"not-valid"}}});
    fs::write(tmp.0.join("building.parquet"), b"corrupt")?;
    let error = raw::files(&tmp.0, &manifest, &[1], &AtomicBool::new(false)).unwrap_err();
    assert!(error.to_string().contains("SHA-256"));
    let staged = pipeline::Stage::new(&tmp.0, "staged")?;
    fs::create_dir(staged.0.join("old"))?;
    fs::write(staged.0.join("old/new"), b"new")?;
    let held = tmp.0.join("held");
    fs::write(&held, b"held")?;
    assert!(staged.publish(&tmp.0, vec![held.clone()]).is_err());
    assert_eq!(fs::read(&held)?, b"held");
    assert_eq!(fs::read(&p)?, b"preserve");
    Ok(())
}

#[test]
fn abi_lifecycle_and_partial_copy() -> Result<()> {
    let tmp = pipeline::Stage::new(Path::new("target"), "abi-copy")?;
    let p = tmp.0.join("東京.parquet");
    // A load decodes the file whole: its node numbers must first appear as 0, 1, 2.
    let mut rows = vec![segment()];
    number_nodes(&mut rows);
    let data = codec::city(&rows, city_header(), true, 1)?;
    fs::write(&p, &data)?;
    assert_eq!(ffi::tb_abi_version(), 1);
    let input = format!("load\0{}", p.display());
    // SAFETY: the request buffer remains valid until tb_start returns.
    let id = unsafe { ffi::tb_start(input.as_ptr(), input.len()) };
    assert_ne!(id, 0);
    let start = std::time::Instant::now();
    while ffi::tb_poll(id) == 0 {
        assert!(start.elapsed().as_secs() < 15);
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    assert_eq!(ffi::tb_poll(id), 1);
    assert_eq!(ffi::tb_size(id), data.len() as u64);
    let mut dst = [0; 7];
    // SAFETY: dst is writable for its entire length.
    let n = unsafe { ffi::tb_copy(id, (data.len() - 4) as u64, dst.as_mut_ptr(), dst.len()) };
    assert_eq!(n, 4);
    assert_eq!(&dst[..4], b"PAR1");
    assert_eq!(ffi::tb_release(id), 1);
    assert_eq!(ffi::tb_poll(id), -1);
    assert_eq!(ffi::tb_cancel(id), -1);
    assert_eq!(ffi::tb_release(id), -1);
    Ok(())
}

#[test]
fn cancellation_and_invalid_arguments() -> Result<()> {
    let args = Args::try_parse_from(["cb", "bake", "city", "--workers", "0"])?;
    assert!(run(&args, &AtomicBool::new(false)).is_err());
    let args = Args::try_parse_from(["cb", "load", "unused"])?;
    assert_eq!(
        run(&args, &AtomicBool::new(true)).unwrap_err().to_string(),
        "cancelled"
    );
    let args = Args::try_parse_from(["cb", "bake", "x", "--layers", "segments,segments"])?;
    assert!(args.layers(&settings_fixture()).is_err());
    Ok(())
}

/// Every command with every flag: one the command does not read is refused as a usage error
/// that names both, even where it repeats its default, and every other is taken.
#[test]
fn a_flag_a_command_does_not_read_is_refused() -> Result<()> {
    let grammar = Args::command();
    let commands = grammar
        .get_arguments()
        .find(|a| a.get_id() == "command")
        .context("no command")?
        .get_possible_values();
    for c in commands {
        assert!(
            READS.iter().any(|r| r.0 == c.get_name()),
            "{}",
            c.get_name()
        );
    }
    let flags: Vec<_> = grammar.get_arguments().map(argument_name).collect();
    for (command, reads) in READS {
        for name in reads {
            assert!(flags.iter().any(|f| f == name), "{command}: no flag {name}");
        }
        let mut taken = 0;
        for a in grammar.get_arguments().filter(|a| a.get_id() != "command") {
            let name = argument_name(a);
            let mut argv = vec!["terrabake"];
            argv.extend(command.split(' '));
            let default = a.get_default_values().first().and_then(|v| v.to_str());
            let choice = a
                .get_possible_values()
                .first()
                .map(|v| v.get_name().to_owned());
            let value = choice.as_deref().or(default).unwrap_or("7");
            if name != "NAME" {
                argv.push(&name);
            }
            if a.get_action().takes_values() {
                argv.push(value);
            }
            match Args::read(&argv) {
                Ok(_) => {
                    assert!(
                        reads.contains(&name.as_str()) || name == "--debug",
                        "{argv:?}"
                    );
                    taken += 1;
                }
                Err(e) => {
                    assert!(!reads.contains(&name.as_str()), "{argv:?}: {e}");
                    // names and --all exclude each other for every command
                    let message = if name == "--all" && command.contains(' ') {
                        "error: the argument '[AREAS]...' cannot be used with '--all'\n".into()
                    } else {
                        format!("error: {command} does not take {name}\n")
                    };
                    assert!(e.to_string().starts_with(&message), "{argv:?}: {e}");
                    assert!(e.to_string().contains("Usage: terrabake"), "{e}");
                    assert_eq!((e.exit_code(), e.use_stderr()), (2, true));
                }
            }
        }
        println!(
            "{command}: {taken} of {}",
            grammar.get_arguments().count() - 1
        );
        assert_eq!(taken, reads.len() + 1, "{command}");
    }
    Ok(())
}

/// The workers of a bake: the flag as given, then `[run] workers`, then the built-in 8, the
/// last two at most one per processor; out of range they are refused.
#[test]
fn workers_from_the_flag_the_settings_and_the_built_in_value() -> Result<()> {
    let processors = std::thread::available_parallelism()?.get();
    let settings = |run: Value| -> Result<settings::Bake> {
        let mut file: Value = toml::from_str(include_str!("../bake.toml"))?;
        file["run"] = run;
        settings::bake(file)
    };
    let two = settings(json!({"workers": 2}))?;
    assert_eq!(bake_workers(None, &two), 2.min(processors));
    assert_eq!(bake_workers(Some(3), &two), 3);
    assert_eq!(bake_workers(Some(64), &two), 64);
    let most = settings(json!({"workers": 64}))?;
    assert_eq!(bake_workers(None, &most), 64.min(processors));
    for left_out in [Value::Null, json!({})] {
        let s = settings(left_out)?;
        assert_eq!(s.run.workers, 8);
        assert_eq!(bake_workers(None, &s), 8.min(processors));
        assert_eq!(bake_workers(Some(1), &s), 1);
    }
    for bad in [
        json!({"workers": 0}),
        json!({"workers": 65}),
        json!({"workers": 2.0}),
        json!({"workers": "2"}),
        json!({"threads": 2}),
    ] {
        let e = settings(bad.clone()).unwrap_err().to_string();
        assert!(e.contains("run."), "{bad}: {e}");
    }
    for n in ["0", "65"] {
        let args = Args::try_parse_from(["cb", "bake", "x", "--workers", n])?;
        let e = run(&args, &AtomicBool::new(false)).unwrap_err();
        assert_eq!(e.to_string(), "workers must be in 1..64");
    }
    // neither a tile's header nor a report's settings name them
    let header = pipeline::header_settings(&two);
    let report = pipeline::report_settings(&header, &two);
    assert!(header["run"].is_null() && report["run"].is_null());
    Ok(())
}

#[test]
fn settings_validate_defaults_and_reject_invalid_modes() -> Result<()> {
    let minimal = settings::bake(
        json!({"tolerance_m":{"buildings":0.3,"segments":1.0,"green":2.0,"water":1.0}}),
    )?;
    assert!(minimal.buildings.class_height_m.is_empty());
    assert_eq!(
        pipeline::header_settings(&minimal)["segments"]["road_classes"],
        "all"
    );
    for (section, k, v) in [
        ("segments", "road_classes", json!(["bad road"])),
        ("green", "forest_source", json!("unknown")),
        ("output", "join", json!(1)),
        ("tiles", "chunk", json!(0)),
        ("format", "unit_m", json!(-1.0)),
        ("heights", "reach_m", json!(2400.)),
        ("walls", "unused", json!(2.)),
        // sections that passed over a key they do not know
        ("format", "unit", json!(0.1)),
        ("buildings", "level_height", json!(3.)),
        ("segments", "roads", json!(["footway"])),
        ("tool", "url", json!("https://example.org")),
        // a section the program does not know
        ("tile", "mode", json!("grid")),
    ] {
        let e = settings::bake(settings_file(section, k, v)?)
            .err()
            .with_context(|| format!("{section}.{k} accepted"))?;
        println!("{section}.{k}: {e:#}");
    }
    Ok(())
}

/// The keys of `[extras]` are the names the files and the reader know, in their order.
#[test]
fn extras_settings_name_the_fields_of_the_file() -> Result<()> {
    let extras = settings_fixture().extras;
    assert_eq!(
        extras.fields().map(|(name, _)| name),
        terrabake_reader::extras::FIELDS
    );
    for name in terrabake_reader::extras::FIELDS {
        let s = settings::bake(settings_file("extras", name, json!(true))?)?;
        assert_eq!(s.extras.on().collect::<Vec<_>>(), [name]);
    }
    Ok(())
}

#[test]
fn set_report_tracks_features_across_chunks() -> Result<()> {
    let s = settings_fixture();
    let g = Grid::new([137.64, 36.26], None, 1000., 0.1)?;
    let mut set = report::Set::default();
    set.workers = 2;
    for i in 0..3 {
        let mut stats = report::Chunk::default();
        stats.input(2, "road", "outside the tiles", 0);
        stats.input(2, "ferry", "ferry route", 0);
        let mut rows = vec![];
        if i > 0 {
            rows.push(Row {
                id: "road".into(),
                ..segment()
            });
        }
        set.chunk(stats, &Tiles::from([([i, 0], rows)]), &g, &s, 0.)?;
    }
    let mut r = json!({"rows":{"segments":2},"tiles":3});
    set.finish(&mut r, &[2], &g, &s, 3.);
    assert!(r["estimate"]["key"].is_null());
    assert_eq!(r["estimate"]["tiles"], 3);
    // three chunks of one tile, 49 km² with the margin, two workers
    assert_eq!(r["estimate"]["workers"], 2);
    let chunk = 0.55e6 + 49. * 0.60e6;
    assert_eq!(r["estimate"]["chunk_bytes"], chunk);
    assert_eq!(r["estimate"]["peak_bytes"], 146e6 + chunk + 3e6);
    let seconds = 3. * (0.082 + 49. * 0.0098) * (0.3 + 0.7 / 2.);
    assert!((r["estimate"]["seconds"].as_f64().unwrap() - seconds).abs() < 1e-9);
    let roads = &r["layers"]["segments"];
    assert_eq!(roads["read"], 2);
    assert_eq!(roads["written"], 1);
    assert_eq!(
        roads["dropped"],
        json!({"ferry route":1,"class not baked":0,"wrong geometry type":0,
            "no length after rounding":0,"outside the tiles":0})
    );
    assert_eq!(roads["rows_in_tiles"], 2);
    assert!(r["figures"]["graph"].is_null());
    assert_eq!(r["chunks"].as_array().unwrap().len(), 3);
    assert_eq!(report::tile_sizes(vec![5, 9, 3, 10], 1)["median_bytes"], 7.);
    Ok(())
}

#[test]
fn all_native_commands_and_invalid_area_inputs() -> Result<()> {
    for key in [
        "fetch",
        "fetch-basemap",
        "fetch-towns",
        "fetch-terrain",
        "bake",
        "bake-terrain",
        "join",
        "inspect",
        "dump",
        "stats",
        "world",
        "load",
        "serve",
    ] {
        let args = Args::try_parse_from(["terrabake", key])?;
        assert!(run(&args, &AtomicBool::new(true)).is_err());
    }
    assert!(Args::try_parse_from(["cb", "fetch", "city", "--all"]).is_err());
    assert!(safe_key("../home").is_err());
    assert!(web::leaf("release/sub").is_err());
    assert!(areas::normalize(&json!({"name":"x","box":[25,25,20,30]})).is_err());
    assert!(areas::normalize(&json!({"name":"x","tiles":[[0,0,0],[0,0,0]]})).is_err());
    Ok(())
}

#[test]
fn json_formats() -> Result<()> {
    let value = json!({"title":"© 水🌍\u{7f}","scale":[-0.0,1.0,1e-4,1.5e-5,-1e-5,1e-7,1e16]});
    assert_eq!(
        canonical::header(&value)?,
        r#"{"scale": [-0.0, 1.0, 0.0001, 1.5e-05, -1e-05, 1e-07, 1e+16], "title": "\u00a9 \u6c34\ud83c\udf0d\u007f"}"#
    );
    assert_eq!(
        canonical::set(&json!({"title":"©", "a":[]}))?,
        "{\n \"a\": [],\n \"title\": \"©\"\n}\n".as_bytes()
    );
    Ok(())
}

#[test]
fn reject_mismatched_arrow_schema() -> Result<()> {
    use arrow_array::{ArrayRef, Int32Array, RecordBatch};
    use std::sync::Arc;
    let batch =
        RecordBatch::try_from_iter([("n", Arc::new(Int32Array::from(vec![1])) as ArrayRef)])?;
    let mut writer = arrow_writer::Writer::new(batch.schema(), None)?;
    let other = RecordBatch::new_empty(Arc::new(arrow_schema::Schema::empty()));
    assert!(writer.push(other).is_err());
    writer.push(batch)?;
    let data = writer.finish(None, |data| Ok(data.to_vec()))?;
    assert!(data.starts_with(b"PAR1") && data.ends_with(b"PAR1"));
    Ok(())
}

/// A map file holds ZSTD pages of PLAIN values without a dictionary, one row group per push
/// ending where the push's bytes end, no page index, the Arrow schema and the one key-value
/// pair; the level reaches the compressor (Parquet does not store it).
#[test]
fn map_file_metadata() -> Result<()> {
    use arrow_array::{ArrayRef, BooleanArray, Int32Array, ListArray, RecordBatch, types};
    use parquet::{
        basic::{Compression, Encoding},
        file::reader::{FileReader, SerializedFileReader},
    };
    use std::sync::Arc;
    let batch = |n: i32| -> Result<RecordBatch> {
        let ints = Int32Array::from_iter_values((0..n).map(|i| (i * 7919) % 1000));
        let lists = ListArray::from_iter_primitive::<types::Int32Type, _, _>(
            (0..n).map(|i| Some(vec![Some(i), Some(i % 13)])),
        );
        let flags = BooleanArray::from_iter((0..n).map(|i| Some(i % 3 == 0)));
        Ok(RecordBatch::try_from_iter([
            ("n", Arc::new(ints) as ArrayRef),
            ("xs", Arc::new(lists) as ArrayRef),
            ("f", Arc::new(flags) as ArrayRef),
        ])?)
    };
    let write = |level: i32| -> Result<(Vec<u8>, Vec<usize>)> {
        let mut w = arrow_writer::Writer::new(batch(1)?.schema(), Some(level))?;
        let mut ends = vec![];
        for n in [30_000, 5] {
            ends.push(w.push(batch(n)?)?.len());
        }
        Ok((w.finish(Some(("citymap", "{}")), |d| Ok(d.to_vec()))?, ends))
    };
    let (data, ends) = write(19)?;
    let file = SerializedFileReader::new(bytes::Bytes::from(data.clone()))?;
    let meta = file.metadata();
    assert_eq!(meta.num_row_groups(), 2);
    let mut start = 4;
    for (g, (rows, end)) in meta
        .row_groups()
        .iter()
        .zip([(30_000, ends[0]), (5, ends[1])])
    {
        assert_eq!(g.num_rows(), rows);
        for c in g.columns() {
            assert!(matches!(c.compression(), Compression::ZSTD(_)));
            assert_eq!(c.dictionary_page_offset(), None);
            assert!(
                c.encodings()
                    .all(|e| e == Encoding::PLAIN || e == Encoding::RLE)
            );
            assert!(c.encodings().any(|e| e == Encoding::PLAIN));
            assert_eq!(c.column_index_offset(), None);
            assert_eq!(c.offset_index_offset(), None);
            let (at, len) = c.byte_range();
            assert!(at as usize >= start && (at + len) as usize <= end);
        }
        start = end;
    }
    let kv = meta.file_metadata().key_value_metadata().unwrap();
    let keys: Vec<_> = kv.iter().map(|k| k.key.as_str()).collect();
    assert_eq!(keys, ["ARROW:schema", "citymap"]);
    // the seams step's header rewrite keeps every group's bytes and a footer that reads
    let new = codec::rewrite_header(data.clone(), "citymap", |h| {
        h["seams"] = json!(1);
        Ok(())
    })?
    .unwrap();
    assert_eq!(new[..ends[1]], data[..ends[1]]);
    assert_eq!(codec::file_header(&new, "citymap")?, json!({"seams": 1}));
    // and writes the rest of the footer as it was: taking the change back gives the file back
    let back = codec::rewrite_header(new.clone(), "citymap", |h| {
        h.as_object_mut().unwrap().remove("seams");
        Ok(())
    })?
    .unwrap();
    assert!(back == data);
    let again = SerializedFileReader::new(bytes::Bytes::from(new))?;
    let rows: Vec<_> = again
        .metadata()
        .row_groups()
        .iter()
        .map(|g| g.num_rows())
        .collect();
    assert_eq!(rows, [30_000, 5]);
    assert_eq!(again.get_row_iter(None)?.count(), 30_005);
    let (fast, _) = write(1)?;
    assert_ne!(fast, data);
    assert!(data.len() < fast.len());
    Ok(())
}

#[test]
fn stats_round_the_original_float() {
    assert_eq!(analysis::round(14.9625, 3), 14.963);
    assert_eq!(analysis::round(2.675, 2), 2.67);
    assert_eq!(analysis::round(0.125, 2), 0.12);
}

/// The dump of every golden city file equals the golden dump beside it, also for the file
/// holding layer code 99 and the one whose segment rows lack the columns they do not need.
#[test]
fn golden_city_dumps() -> Result<()> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("testdata/golden");
    let mut dumped = 0;
    for entry in fs::read_dir(&dir)? {
        let path = entry?.path();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let Some(stem) = name.strip_suffix(".city.parquet") else {
            continue;
        };
        let (_, text) = analysis::summarize(fs::read(&path)?, true, &AtomicBool::new(false))?;
        let golden = fs::read_to_string(dir.join(format!("{stem}.dump")))?;
        assert!(
            text == golden,
            "the dump of {name} differs from {stem}.dump"
        );
        dumped += 1;
    }
    assert_eq!(dumped, 20);
    Ok(())
}

/// The dumps of the reader's fixtures (line columns stored signed, a row group of 0 rows, the
/// snapshot tile) equal the dumps beside them.
#[test]
fn reader_fixture_dumps() -> Result<()> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("testdata/reader");
    for stem in ["signed_lines", "empty_group", "snapshot_tile"] {
        let data = fs::read(dir.join(format!("{stem}.city.parquet")))?;
        let (_, text) = analysis::summarize(data, true, &AtomicBool::new(false))?;
        let expected = fs::read_to_string(dir.join(format!("{stem}.dump")))?;
        assert!(
            text == expected,
            "the dump of {stem} differs from {stem}.dump"
        );
    }
    Ok(())
}
