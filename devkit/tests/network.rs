//! Fetches against a local HTTP server: an S3-like bucket of a generated release with range
//! reads, ETags, a failed range and a dropped connection; the footer cache; a fetch's damaged
//! files; the catalog; the source files its boxes leave out, and the cases in which every
//! footer is read; the types by need; the base map; two fetches of one release; stalls
//! cancelled through the C ABI; the inspection.
use anyhow::Result;
use citybake_devkit::{
    case::{Case, native, native_error, native_json},
    files::{anchor_text, hashes},
    release::{Place, RELEASE, TOKYO, rich_rows},
    server::{Reply, Request, Server},
};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};

/// How a bucket server answers and what it counted.
#[derive(Default)]
struct Bucket {
    tag: Mutex<String>,
    /// fail the next range read of row groups with 503
    retry: AtomicBool,
    /// drop the next connection of an object read
    drop: AtomicBool,
    footer: AtomicUsize,
    groups: AtomicUsize,
    /// the bytes of failed answers
    failed: AtomicUsize,
    ranges: AtomicUsize,
    /// answer every collection of the catalogue with 503
    busy: AtomicBool,
    /// never answer a collection of the catalogue, and whether one was asked for
    stall: AtomicBool,
    stalled: AtomicBool,
}

/// An S3-like server of the files under `root`: a listing by prefix and range reads; beside
/// them the release catalogue, whose collections lie in `<root>/<release>/`.
fn bucket_server(root: PathBuf, b: Arc<Bucket>) -> Result<Server> {
    Server::start(move |r: &Request| {
        let tag = b.tag.lock().unwrap().clone();
        if r.path == "/" {
            let prefix = r.param("prefix").unwrap_or_default();
            let mut body = String::new();
            if let Ok(dir) = fs::read_dir(root.join(&prefix)) {
                let mut files: Vec<PathBuf> =
                    dir.filter_map(|e| e.ok().map(|e| e.path())).collect();
                files.sort();
                for p in files
                    .into_iter()
                    .filter(|p| p.extension().is_some_and(|e| e == "parquet"))
                {
                    let key = p
                        .strip_prefix(&root)
                        .unwrap()
                        .to_string_lossy()
                        .replace('\\', "/");
                    let size = p.metadata().unwrap().len();
                    let etag = if tag.is_empty() {
                        String::new()
                    } else {
                        format!("<ETag>{tag}</ETag>")
                    };
                    body.push_str(&format!(
                        "<Contents><Key>{key}</Key><Size>{size}</Size>{etag}</Contents>"
                    ));
                }
            }
            return Reply::ok(format!("<ListBucketResult>{body}</ListBucketResult>").into_bytes());
        }
        if r.path == "/catalog" {
            return if r.count == 1 {
                Reply::status(503, b"busy")
            } else {
                Reply::ok(format!("{{\"latest\": \"{RELEASE}\"}}").into_bytes())
            };
        }
        if r.path.ends_with("/collection.json") {
            if b.stall.load(Ordering::SeqCst) {
                b.stalled.store(true, Ordering::SeqCst);
                return Reply::StallHeaders {
                    limit: Duration::from_secs(10),
                };
            }
            if b.busy.load(Ordering::SeqCst) {
                return Reply::status(503, b"busy");
            }
            return fs::read(root.join(r.path.trim_start_matches('/')))
                .map_or(Reply::status(404, b"not found"), Reply::ok);
        }
        if b.drop.swap(false, Ordering::SeqCst) {
            return Reply::Drop;
        }
        let Ok(content) = fs::read(root.join(r.path.trim_start_matches('/'))) else {
            return Reply::status(404, b"not found");
        };
        let Some((a, z)) = r.range() else {
            return Reply::ok(content);
        };
        let n = content.len();
        let footer_len = u32::from_le_bytes(content[n - 8..n - 4].try_into().unwrap()) as usize;
        let footer = z + 1 == n || a + footer_len + 8 == n;
        if !footer && b.retry.swap(false, Ordering::SeqCst) {
            b.failed.fetch_add(5, Ordering::SeqCst);
            return Reply::status(503, b"retry");
        }
        let data = content[a..=z.min(n - 1)].to_vec();
        b.ranges.fetch_add(1, Ordering::SeqCst);
        let counter = if footer { &b.footer } else { &b.groups };
        counter.fetch_add(data.len(), Ordering::SeqCst);
        let mut reply = Reply::Answer {
            status: 206,
            headers: vec![("Content-Range".into(), format!("bytes {a}-{z}/{n}"))],
            body: data,
        };
        if !tag.is_empty() {
            reply = reply.with_header("ETag", &tag);
        }
        reply
    })
}

/// The shipped bake settings.
fn shipped() -> String {
    citybake_devkit::repo()
        .join("bake.toml")
        .to_string_lossy()
        .into_owned()
}

/// A case with the rich release in `bucket/<release>/` and the area `demo` (2 km around Tokyo's
/// anchor).
fn demo() -> Result<Case> {
    let c = Case::new()?;
    citybake_devkit::release::write_release(
        &c.path("bucket"),
        RELEASE,
        &rich_rows(&Place::new(TOKYO)),
        None,
    )?;
    c.area("demo", &anchor_text(TOKYO, 2000.0)?)?;
    Ok(c)
}

fn city_hashes(folder: &Path) -> Result<Vec<String>> {
    Ok(hashes(folder)?
        .into_iter()
        .filter(|(k, _)| k.ends_with(".city.parquet"))
        .map(|(_, v)| v)
        .collect())
}

/// Range reads of a versioned bucket: the footers are cached and read again when an object's
/// ETag or size changes, when the cache is damaged or when the bucket gives no ETag; a failed
/// range read is retried; every stage bakes the same tiles, and the fetch reports the bytes the
/// server sent.
#[test]
fn s3_ranges_footer_cache_and_retry() -> Result<()> {
    let c = demo()?;
    let b = Arc::new(Bucket::default());
    *b.tag.lock().unwrap() = "\"original\"".into();
    b.retry.store(true, Ordering::SeqCst);
    let server = bucket_server(c.root().to_path_buf(), b.clone())?;
    let source = format!("{}/bucket", server.base);
    // a world plan over the area reads the footers first and caches them
    let points = c.path("points.txt");
    fs::write(&points, "139.75 35.68\n")?;
    let world = citybake_devkit::world::world_file(
        &citybake_devkit::repo(),
        &c.path("world.toml"),
        &[("run", "keep_free_gb", serde_json::json!(0.0))],
    )?;
    let plan = native_json([
        "world",
        "plan",
        "cold",
        "--tiles",
        &points.to_string_lossy(),
        "--world",
        &world.to_string_lossy(),
        "--settings",
        &shipped(),
        "--data-dir",
        &c.s("city"),
        "--release",
        RELEASE,
        "--source",
        &source,
    ])?;
    assert!(plan["tiles"].as_u64().unwrap() > 0);
    let data = c.path("city/world");
    let mut first: Option<Vec<String>> = None;
    for stage in ["first", "repeat", "replace", "damage", "absent", "retry"] {
        match stage {
            "replace" => *b.tag.lock().unwrap() = "\"modified\"".into(),
            "damage" => {
                for f in citybake_devkit::edits::files_ending(&data, ".footer")? {
                    fs::write(f, b"damaged")?;
                }
            }
            "absent" => b.tag.lock().unwrap().clear(),
            "retry" => b.retry.store(true, Ordering::SeqCst),
            _ => {}
        }
        b.footer.store(0, Ordering::SeqCst);
        b.groups.store(0, Ordering::SeqCst);
        b.failed.store(0, Ordering::SeqCst);
        let m = native_json([
            "fetch",
            "demo",
            "--bake-settings",
            &shipped(),
            "--areas-dir",
            &c.s("areas"),
            "--data-dir",
            &data.to_string_lossy(),
            "--source",
            &source,
            "--catalog",
            &format!("{}/catalog", server.base),
            "--release",
            RELEASE,
            "--force",
        ])?;
        let baked = c.path(stage);
        native([
            "bake",
            "demo",
            "--areas-dir",
            &c.s("areas"),
            "--data-dir",
            &data.to_string_lossy(),
            "--baked-dir",
            &baked.to_string_lossy(),
            "--settings",
            &citybake_devkit::repo().join("bake.toml").to_string_lossy(),
        ])?;
        let tiles = city_hashes(&baked)?;
        assert!(!tiles.is_empty());
        assert_eq!(
            first.get_or_insert_with(|| tiles.clone()),
            &tiles,
            "{stage}: other tiles"
        );
        // the bytes the fetch counts are those the server sent, a failed answer's included
        let t = &m[0]["run"]["transfer"];
        let counted = t["footer_bytes"].as_u64().unwrap() + t["group_bytes"].as_u64().unwrap();
        let sent = b.footer.load(Ordering::SeqCst)
            + b.groups.load(Ordering::SeqCst)
            + b.failed.load(Ordering::SeqCst);
        assert_eq!(counted, sent as u64, "{stage}");
        assert!(
            t["footer_bytes"].as_u64().unwrap() >= b.footer.load(Ordering::SeqCst) as u64,
            "{stage}"
        );
        let hit = matches!(stage, "first" | "repeat");
        assert_eq!(
            t["footer_hits"].as_u64().unwrap() > 0,
            hit,
            "{stage}: footer hits"
        );
        assert_eq!(
            b.footer.load(Ordering::SeqCst) > 0,
            !hit,
            "{stage}: footers read"
        );
        let retries = m[0]["run"]["retries"].as_array().map_or(0, Vec::len);
        if matches!(stage, "first" | "retry") {
            assert_eq!(retries, 1, "{stage}: the failed range read retried");
        }
    }
    Ok(())
}

/// A fetch through the catalog, its first object read dropped; the same fetch again does
/// nothing; damaged fetched files stop the fetch and leave the manifest; a forced fetch from a
/// missing source keeps the earlier fetch; the fetch is baked and joined; two fetches of one
/// release write the same tables.
#[test]
fn catalog_drop_damage_and_force() -> Result<()> {
    let c = demo()?;
    let b = Arc::new(Bucket::default());
    b.drop.store(true, Ordering::SeqCst);
    let server = bucket_server(c.root().to_path_buf(), b.clone())?;
    let retry = c.path("retry.toml");
    fs::write(
        &retry,
        "[retries]\npauses_s=[0]\nclient_attempts=1\ntype_retries=1\ncatalog_retries=1\n",
    )?;
    let data = c.s("native");
    let fetch: Vec<String> = [
        "fetch",
        "demo",
        "--bake-settings",
        &shipped(),
        "--data-dir",
        &data,
        "--areas-dir",
        &c.s("areas"),
        "--catalog",
        &format!("{}/catalog", server.base),
        "--settings",
        &retry.to_string_lossy(),
        "--source",
        &format!("{}/bucket", server.base),
    ]
    .iter()
    .map(|s| (*s).to_owned())
    .collect();
    let start = Instant::now();
    let m = native_json(&fetch)?;
    assert!(
        start.elapsed() < Duration::from_secs(30),
        "the dropped connection held the fetch"
    );
    assert_eq!(m[0]["run"]["retries"].as_array().map(Vec::len), Some(2));
    assert_eq!(m[0]["types"].as_object().map(|t| t.len()), Some(7));
    assert!(b.ranges.load(Ordering::SeqCst) >= 10);
    assert_eq!(
        native_json(&fetch)?,
        Value::Array(vec![]),
        "the same fetch again"
    );
    let dest = c.path(&format!("native/raw/demo/{RELEASE}"));
    let manifest = fs::read(dest.join("manifest.json"))?;
    let building = dest.join("building.parquet");
    let original = fs::read(&building)?;
    fs::remove_file(&building)?;
    native_error(&fetch)?;
    assert!(!building.exists());
    assert_eq!(fs::read(dest.join("manifest.json"))?, manifest);
    fs::write(&building, &original[..original.len() - 1])?;
    native_error(&fetch)?;
    fs::write(&building, &original)?;
    let mut bad: Value = serde_json::from_slice(&manifest)?;
    bad["types"].as_object_mut().unwrap().remove("building");
    fs::write(dest.join("manifest.json"), serde_json::to_vec(&bad)?)?;
    native_error(&fetch)?;
    fs::write(dest.join("manifest.json"), &manifest)?;
    assert_eq!(native_json(&fetch)?, Value::Array(vec![]));
    let mut missing = fetch.clone();
    *missing.last_mut().unwrap() = c.s("missing");
    missing.push("--force".into());
    native_error(&missing)?;
    assert_eq!(fs::read(dest.join("manifest.json"))?, manifest);
    let settings = shipped();
    let areas = c.s("areas");
    let opts = [
        "--data-dir",
        &data,
        "--areas-dir",
        &areas,
        "--settings",
        &settings,
    ];
    native(["bake", "demo"].iter().chain(opts.iter()))?;
    native(["join", "demo"].iter().chain(opts.iter()))?;
    assert!(c.path("native/baked/demo.city.parquet").is_file());
    // a second fetch of the release from the folder: the same tables, byte for byte
    let local = |d: &str| -> Result<Value> {
        native_json([
            "fetch",
            "demo",
            "--bake-settings",
            &shipped(),
            "--data-dir",
            &c.s(d),
            "--areas-dir",
            &c.s("areas"),
            "--source",
            &c.s("bucket"),
            "--release",
            RELEASE,
        ])
    };
    local("again1")?;
    local("again2")?;
    let tables = |d: &str| -> Result<Vec<(String, String)>> {
        Ok(hashes(&c.path(&format!("{d}/raw/demo/{RELEASE}")))?
            .into_iter()
            .filter(|(k, _)| k.ends_with(".parquet"))
            .collect())
    };
    let (a, z) = (tables("again1")?, tables("again2")?);
    assert_eq!(a.len(), 7);
    assert_eq!(a, z, "two fetches of one release write other Parquet bytes");
    Ok(())
}

/// The seven types the bake reads.
const BAKED: [&str; 7] = [
    "building",
    "infrastructure",
    "land",
    "land_cover",
    "land_use",
    "segment",
    "water",
];

/// Fetch an area of the case into `<data>/raw/` with the shipped bake settings and `more`
/// arguments; the manifest.
fn fetch_into(c: &Case, area: &str, data: &str, source: &str, more: &[&str]) -> Result<Value> {
    let (settings, areas, data) = (shipped(), c.s("areas"), c.s(data));
    let mut args = vec!["fetch", area, "--release", RELEASE, "--source", source];
    args.extend(["--areas-dir", &areas, "--data-dir", &data]);
    if !more.contains(&"--bake-settings") {
        args.extend(["--bake-settings", &settings]);
    }
    args.extend(more);
    let m = native_json(args)?;
    Ok(m[0].clone())
}

/// The types of a manifest in the order of their names.
fn types(m: &Value) -> Vec<String> {
    let mut names: Vec<String> = m["types"].as_object().unwrap().keys().cloned().collect();
    names.sort();
    names
}

/// The SHA-256 of an area's raw files: the same bytes are the same rows in the same order.
fn raw_tables(c: &Case, area: &str, data: &str) -> Result<Vec<(String, String)>> {
    Ok(hashes(&c.path(&format!("{data}/raw/{area}/{RELEASE}")))?
        .into_iter()
        .filter(|(k, _)| k.ends_with(".parquet"))
        .collect())
}

/// A release in four files a type: the first far away, the second with the rich rows, the
/// third far away, the fourth ending at 180.0002°. Fetches whose catalogue chooses the files,
/// has no collection, has one that does not match the listed files or whose boxes do not hold
/// them, against the fetch from the folder, which reads every footer.
#[test]
fn files_chosen_by_the_catalogue() -> Result<()> {
    use citybake_devkit::release::{Rows, TYPES, collection, part_box, write_part};
    let c = Case::new()?;
    let rich = rich_rows(&Place::new(TOKYO));
    let parts: [(Rows, [f64; 4]); 4] = [
        (Rows::new(), [0.0, 0.0, 0.001, 0.001]),
        (rich, [139.75, 35.68, 139.751, 35.681]),
        (Rows::new(), [-71.0, 42.0, -70.9, 42.1]),
        (Rows::new(), [179.96, 9.99, 180.0002, 10.01]),
    ];
    for (i, (rows, far)) in parts.iter().enumerate() {
        let name = format!("part-{i:05}-a1.zstd.parquet");
        write_part(&c.path("bucket"), RELEASE, &name, rows, *far, None)?;
    }
    c.area("demo", &anchor_text(TOKYO, 2000.0)?)?;
    c.area("east", &anchor_text([179.97, 10.0], 1000.0)?)?;
    let mut reference = std::collections::BTreeMap::new();
    for area in ["demo", "east"] {
        let m = fetch_into(&c, area, "every", &c.s("bucket"), &[])?;
        assert!(m["box"][2].as_f64() > Some(if area == "east" { 180.0 } else { 139.7 }));
        for name in BAKED {
            assert!(m["types"][name]["rows"].as_u64() > Some(0), "{area} {name}");
            let files = &m["types"][name]["source_files"];
            assert_eq!(files["read"], 4);
            assert_eq!(files["all_read_because"], "the source is a local folder");
        }
        reference.insert(area, raw_tables(&c, area, "every")?);
    }
    let b = Arc::new(Bucket::default());
    let server = bucket_server(c.root().to_path_buf(), b.clone())?;
    let source = format!("{}/bucket", server.base);
    let catalog = format!("{}/catalog.json", server.base);
    let once = c.path("once.toml");
    fs::write(&once, "[retries]\npauses_s=[0]\ncatalog_retries=0\n")?;
    let small = c.path("small.toml");
    fs::write(
        &small,
        "[download]\nfooters_at_a_time=1\ngroups_at_a_time=1\nbatch_mib=1\nsort_memory_mb=128\n",
    )?;
    // what the catalogue does, the area, the files read, the files left out and a part of the
    // reason why every footer was read
    let cases = [
        ("boxes", "demo", 2, 2, None),
        ("limits", "demo", 2, 2, None),
        ("ends at 180", "east", 2, 2, None),
        (
            "a box too few",
            "demo",
            4,
            0,
            Some("the boxes of 3 files, 4 are listed"),
        ),
        ("absent", "demo", 4, 0, Some("HTTP 404")),
        ("busy", "demo", 4, 0, Some("503")),
        ("not JSON", "demo", 4, 0, Some("another layout")),
        ("six numbers", "demo", 4, 0, Some("another layout")),
        (
            "another number",
            "demo",
            4,
            0,
            Some("does not name part-00001"),
        ),
        ("a number twice", "demo", 4, 0, Some("names file 2 twice")),
        (
            "boxes of other files",
            "demo",
            4,
            0,
            Some("reaches outside its box"),
        ),
    ];
    for (n, (case, area, read, left_out, reason)) in cases.into_iter().enumerate() {
        for (name, theme) in TYPES {
            let mut boxes: Vec<[f64; 4]> = parts
                .iter()
                .map(|(rows, far)| part_box(rows, name, *far))
                .collect();
            // the catalogue stops at 180° where the footer reaches 180.0002°
            boxes[3][2] = 180.0;
            if case == "boxes of other files" {
                boxes.rotate_left(1);
            }
            let mut v = collection(RELEASE, name, &boxes);
            let links = v["links"].as_array_mut().unwrap();
            match case {
                "another number" => links[2]["href"] = "https://catalogue.example/9/9.json".into(),
                "a number twice" => links[2] = links[3].clone(),
                "a box too few" => {
                    v["extent"]["spatial"]["bbox"].as_array_mut().unwrap().pop();
                }
                "six numbers" => {
                    v["extent"]["spatial"]["bbox"][1] = serde_json::json!([0, 0, 0, 1, 1, 1]);
                }
                _ => {}
            }
            let path = c.path(&format!("{RELEASE}/{theme}/{name}/collection.json"));
            fs::create_dir_all(path.parent().unwrap())?;
            match case {
                "absent" => fs::remove_file(&path)?,
                "not JSON" => fs::write(&path, "<html></html>")?,
                _ => fs::write(&path, serde_json::to_vec(&v)?)?,
            }
        }
        b.busy.store(case == "busy", Ordering::SeqCst);
        b.footer.store(0, Ordering::SeqCst);
        let before = server.requests().len();
        let data = format!("data{n}");
        let settings = if case == "limits" { &small } else { &once };
        let settings = settings.to_string_lossy();
        let more = ["--catalog", &catalog, "--settings", &settings];
        let m = fetch_into(&c, area, &data, &source, &more)?;
        assert_eq!(raw_tables(&c, area, &data)?, reference[area], "{case}");
        for name in BAKED {
            let t = &m["types"][name];
            let files = &t["source_files"];
            assert_eq!(
                (&files["listed"], &files["read"], &files["left_out"]),
                (&4.into(), &read.into(), &left_out.into()),
                "{case}: {name}"
            );
            let plan = t["plan"].as_str().unwrap();
            let plan = fs::read_to_string(c.path(&format!("{data}/raw/{area}/{RELEASE}/{plan}")))?;
            assert!(
                plan.contains(&format!(
                    "\nfiles: 4\nfooters read: {read}, left out by the catalogue's boxes: \
                     {left_out}\n"
                )),
                "{case}: {plan}"
            );
            match reason {
                Some(text) => {
                    let why = files["all_read_because"].as_str().unwrap_or("");
                    assert!(why.contains(text), "{case}: {why}");
                    assert!(plan.contains(why), "{case}: {plan}");
                }
                None => {
                    assert!(files["all_read_because"].is_null(), "{case}: {files}");
                    assert!(!plan.contains("every footer read"), "{case}: {plan}");
                }
            }
        }
        // no request for a file left out nor for a type that was not asked for
        let asked: Vec<String> = server.requests()[before..]
            .iter()
            .map(|r| r.path.clone())
            .collect();
        for other in ["place", "connector", "building_part"] {
            assert!(!asked.iter().any(|p| p.contains(&format!("type={other}/"))));
        }
        let far = if area == "east" {
            "part-00001"
        } else {
            "part-00003"
        };
        for part in [far, "part-00002"] {
            assert_eq!(
                asked.iter().any(|p| p.contains(part)),
                reason.is_some(),
                "{case}: {part}"
            );
        }
        let counted = m["run"]["transfer"]["footer_bytes"].as_u64();
        assert_eq!(counted, Some(b.footer.load(Ordering::SeqCst) as u64));
    }
    Ok(())
}

/// The types of a fetch by need: the seven of the bake, each of the three others when
/// `fetch.toml` names it, `place` when a field needs it; an unknown name stopped before any
/// request; an existing fetch without a wanted type stopped and kept, one with more kept.
#[test]
fn types_by_need() -> Result<()> {
    let c = demo()?;
    let bucket = c.s("bucket");
    let with = |more: &str| -> Vec<String> {
        let mut v: Vec<String> = BAKED.iter().map(|s| (*s).to_owned()).collect();
        v.extend((!more.is_empty()).then(|| more.to_owned()));
        v.sort();
        v
    };
    let stored = |data: &str| -> Result<Vec<String>> {
        Ok(raw_tables(&c, "demo", data)?
            .into_iter()
            .map(|(k, _)| k.trim_end_matches(".parquet").to_owned())
            .collect())
    };
    let m = fetch_into(&c, "demo", "plain", &bucket, &[])?;
    assert_eq!(types(&m), with(""));
    assert_eq!(stored("plain")?, with(""));
    assert_eq!(m["settings"]["download"]["sort_memory_retry_mb"], 768);
    for name in ["building_part", "connector", "place"] {
        let file = c.path(&format!("{name}.toml"));
        fs::write(&file, format!("[types]\nextra = [\"{name}\"]\n"))?;
        let more = ["--settings", &file.to_string_lossy()];
        let m = fetch_into(&c, "demo", name, &bucket, &more)?;
        assert_eq!(types(&m), with(name));
        assert_eq!(stored(name)?, with(name));
    }
    for field in ["places", "operating_status"] {
        let bake = c.settings(field, &[("extras", field, true.into())])?;
        let more = ["--bake-settings", &bake.to_string_lossy()];
        let m = fetch_into(&c, "demo", field, &bucket, &more)?;
        assert_eq!(types(&m), with("place"), "{field}");
    }
    // another name, before any request
    let server = Server::start(|_: &Request| Reply::status(500, b""))?;
    let file = c.path("unknown.toml");
    fs::write(&file, "[types]\nextra = [\"connector\", \"sea\"]\n")?;
    let e = fetch_into(
        &c,
        "demo",
        "unknown",
        &format!("{}/bucket", server.base),
        &["--settings", &file.to_string_lossy()],
    )
    .unwrap_err()
    .to_string();
    assert!(e.contains("types.extra") && e.contains("sea"), "{e}");
    assert!(server.requests().is_empty());
    // the plain fetch lacks what places need; the fetch with places has more than the bake
    let manifest = c.path(&format!("plain/raw/demo/{RELEASE}/manifest.json"));
    let kept = fs::read(&manifest)?;
    let places = c.s("places.toml");
    let e = fetch_into(&c, "demo", "plain", &bucket, &["--bake-settings", &places])
        .unwrap_err()
        .to_string();
    for part in ["demo", "place", "--force"] {
        assert!(e.contains(part), "{e}");
    }
    assert_eq!(fs::read(&manifest)?, kept);
    assert_eq!(fetch_into(&c, "demo", "places", &bucket, &[])?, Value::Null);
    let more = ["--bake-settings", &places, "--force"];
    let m = fetch_into(&c, "demo", "plain", &bucket, &more)?;
    assert_eq!(types(&m), with("place"));
    Ok(())
}

/// A bake with a field of the places over a fetch without them stops, naming the area, the
/// field and `--force`, and leaves the output as it was; with the fields off it bakes the
/// files of a bake from a fetch that holds the places.
#[test]
fn places_need_their_type() -> Result<()> {
    let c = demo()?;
    let bucket = c.s("bucket");
    let on = |field| ("extras", field, Value::Bool(true));
    let places = c.settings("places", &[on("places")])?;
    let status = c.settings("status", &[on("operating_status")])?;
    let two = c.settings("two", &[on("places"), on("operating_status")])?;
    fetch_into(&c, "demo", "without", &bucket, &[])?;
    let more = ["--bake-settings", &places.to_string_lossy()];
    fetch_into(&c, "demo", "with", &bucket, &more)?;
    let bake = |data: &str, settings: &str| -> Vec<String> {
        let (areas, data) = (c.s("areas"), c.s(data));
        ["bake", "demo", "--areas-dir", &areas, "--data-dir", &data]
            .into_iter()
            .chain(["--settings", settings])
            .map(str::to_owned)
            .collect()
    };
    native(bake("without", &shipped()))?;
    native(bake("with", &shipped()))?;
    let files = |data: &str| -> Result<Vec<(String, String)>> {
        Ok(hashes(&c.path(&format!("{data}/baked")))?
            .into_iter()
            .filter(|(k, _)| !k.ends_with("report.json"))
            .collect())
    };
    let before = files("without")?;
    assert!(before.iter().any(|(k, _)| k.ends_with(".city.parquet")));
    assert_eq!(before, files("with")?);
    for (settings, fields) in [
        (&places, &["extras.places"][..]),
        (&status, &["extras.operating_status"]),
        (&two, &["extras.places", "extras.operating_status"]),
    ] {
        let settings = settings.to_string_lossy();
        let e = native_error(bake("without", &settings))?;
        for part in fields.iter().chain(&["demo", "--force"]) {
            assert!(e.contains(part), "{part}: {e}");
        }
        assert_eq!(files("without")?, before);
        native(bake("with", &settings))?;
    }
    Ok(())
}

/// The base map from a local server: ten files, the same answer when fetched again.
#[test]
fn basemap() -> Result<()> {
    let c = Case::new()?;
    let server = Server::start(|r: &Request| {
        let name = r.path.rsplit('/').next().unwrap_or("");
        let geometry = if name.contains("places") {
            r#"{"type": "Point", "coordinates": [139, 35]}"#
        } else if name.contains("land") && !name.contains("boundary") || name.contains("lakes") {
            r#"{"type": "Polygon", "coordinates": [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]]}"#
        } else {
            r#"{"type": "LineString", "coordinates": [[139, 35], [140, 36]]}"#
        };
        Reply::ok(
            format!(r#"{{"type": "FeatureCollection", "features": [{{"type": "Feature", "properties": {{"name": "Town", "ADM0_A3": "JPN"}}, "geometry": {geometry}}}]}}"#)
                .into_bytes(),
        )
    })?;
    let text = fs::read_to_string(citybake_devkit::repo().join("basemap.toml"))?.replace(
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v",
        &format!("{}/v", server.base),
    );
    let cfg = c.path("basemap.toml");
    fs::write(&cfg, text)?;
    let args = [
        "fetch-basemap",
        "--data-dir",
        &c.s("data"),
        "--settings",
        &cfg.to_string_lossy(),
    ];
    let out = native_json(args)?;
    assert_eq!(
        out["files"]
            .as_object()
            .map(|f| f.len())
            .or(out["files"].as_array().map(Vec::len)),
        Some(10)
    );
    assert_eq!(native_json(args)?, out);
    Ok(())
}

/// A fetch whose server stalls before its headers, or in a body, is cancelled through the C ABI
/// and ends cancelled; a second writer is admitted meanwhile. So is one whose catalogue stalls.
#[test]
fn stalls_cancelled() -> Result<()> {
    use citybake_native::dev::{cb_cancel, cb_poll, cb_release, cb_start};
    let c = demo()?;
    for body in [false, true] {
        let seen = Arc::new(AtomicBool::new(false));
        let s2 = seen.clone();
        let server = Server::start(move |_: &Request| {
            s2.store(true, Ordering::SeqCst);
            if body {
                Reply::StallBody {
                    length: 1000,
                    first: b"<".to_vec(),
                    limit: Duration::from_secs(10),
                }
            } else {
                Reply::StallHeaders {
                    limit: Duration::from_secs(10),
                }
            }
        })?;
        let args = [
            "fetch",
            "demo",
            "--bake-settings",
            &shipped(),
            "--areas-dir",
            &c.s("areas"),
            "--data-dir",
            &c.s("stall"),
            "--release",
            RELEASE,
            "--source",
            &format!("{}/bucket", server.base),
        ]
        .join("\0");
        // SAFETY: the buffer lives for the call.
        let job = unsafe { cb_start(args.as_ptr(), args.len()) };
        assert!(job != 0);
        let deadline = Instant::now() + Duration::from_secs(5);
        while !seen.load(Ordering::SeqCst) {
            assert!(Instant::now() < deadline, "no request reached the server");
            std::thread::sleep(Duration::from_millis(2));
        }
        let before = Instant::now();
        cb_cancel(job);
        let wait = |job: u64, expected: i32| {
            let deadline = Instant::now() + Duration::from_secs(2);
            while cb_poll(job) == 0 {
                assert!(Instant::now() < deadline, "the job did not end");
                std::thread::sleep(Duration::from_millis(2));
            }
            assert_eq!(cb_poll(job), expected);
            assert_eq!(cb_release(job), 1);
        };
        wait(job, 3);
        let other = ["bake", "no-such-area", "--data-dir", &c.s("stall")].join("\0");
        // SAFETY: as above.
        let second = unsafe { cb_start(other.as_ptr(), other.len()) };
        assert!(second != 0, "a second writer refused");
        wait(second, 2);
        println!(
            "stall {} cancelled in {:?}",
            if body { "in a body" } else { "before headers" },
            before.elapsed()
        );
        server.release();
    }
    cancelled_in_the_catalogue()
}

/// A fetch cancelled while it waits for a collection of the catalogue ends cancelled: it does
/// not go on to read every footer. Part of the test above, since the C ABI admits few jobs at
/// a time.
fn cancelled_in_the_catalogue() -> Result<()> {
    use citybake_native::dev::{cb_cancel, cb_poll, cb_release, cb_start};
    let c = demo()?;
    let b = Arc::new(Bucket::default());
    b.stall.store(true, Ordering::SeqCst);
    let server = bucket_server(c.root().to_path_buf(), b.clone())?;
    let args = [
        "fetch",
        "demo",
        "--bake-settings",
        &shipped(),
        "--areas-dir",
        &c.s("areas"),
        "--data-dir",
        &c.s("data"),
        "--release",
        RELEASE,
        "--source",
        &format!("{}/bucket", server.base),
        "--catalog",
        &format!("{}/catalog.json", server.base),
    ]
    .join("\0");
    // SAFETY: the buffer lives for the call.
    let job = unsafe { cb_start(args.as_ptr(), args.len()) };
    assert!(job != 0);
    let until = |done: &dyn Fn() -> bool, what: &str| {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !done() {
            assert!(Instant::now() < deadline, "{what}");
            std::thread::sleep(Duration::from_millis(2));
        }
    };
    until(
        &|| b.stalled.load(Ordering::SeqCst),
        "no collection asked for",
    );
    cb_cancel(job);
    until(&|| cb_poll(job) != 0, "the job did not end");
    assert_eq!(cb_poll(job), 3);
    assert_eq!(cb_release(job), 1);
    assert_eq!(b.footer.load(Ordering::SeqCst), 0, "footers read");
    assert!(!c.path(&format!("data/raw/demo/{RELEASE}")).exists());
    server.release();
    Ok(())
}

/// The inspection of a fetch: its figures beside the manifest; the fetch of the default types
/// names the three others and counts none of them, its other figures those of the fetch that
/// holds them.
#[test]
fn inspect() -> Result<()> {
    use citybake_devkit::release::{demo_rows, feature, osm};
    let c = Case::new()?;
    let p = Place::new(TOKYO);
    let mut rows = demo_rows(&p);
    let part = serde_json::json!({"building_id": "b-osm-1", "sources": osm("w2@1")});
    rows.insert(
        "building_part",
        vec![feature("part", p.rect(100.0, 100.0, 110.0, 110.0), part)],
    );
    let node = serde_json::json!({"sources": osm("n1@1")});
    rows.insert(
        "connector",
        vec![feature("v1", p.point(-300.0, 1500.0), node)],
    );
    c.release(&rows)?;
    c.area("demo", &anchor_text(TOKYO, 2000.0)?)?;
    let all = c.path("all.toml");
    fs::write(
        &all,
        "[types]\nextra = [\"place\", \"connector\", \"building_part\"]\n",
    )?;
    let all = all.to_string_lossy();
    let mut written = vec![];
    for (data, more) in [("full", &["--settings", &all][..]), ("default", &[])] {
        fetch_into(&c, "demo", data, &c.s("bucket"), more)?;
        let (data_dir, areas) = (c.s(data), c.s("areas"));
        let out = native_json([
            "inspect",
            "demo",
            "--data-dir",
            &data_dir,
            "--areas-dir",
            &areas,
        ])?;
        assert!(out.is_array());
        let path = c.path(&format!("{data}/raw/demo/{RELEASE}/inspection.json"));
        let v: Value = serde_json::from_str(&fs::read_to_string(&path)?)?;
        for k in ["geometry", "rows_per_type", "fetch", "queries"] {
            assert!(!v[k].is_null(), "inspection without {k}");
        }
        assert_eq!(v["rows_per_type"]["building"], 7);
        written.push(v);
    }
    let (mut full, default) = (written.remove(0), written.remove(0));
    let others = ["building_part", "connector", "place"];
    assert!(full["types_not_fetched"].is_null());
    assert_eq!(default["types_not_fetched"], serde_json::json!(others));
    // what the default fetch leaves out, and nothing else
    let removed = |v: &mut Value, key: &str| {
        assert!(v.as_object_mut().unwrap().remove(key).is_some(), "{key}");
    };
    for name in others {
        removed(&mut full["rows_per_type"], name);
    }
    for name in ["building_part_counts", "place_category"] {
        removed(&mut full["queries"], name);
    }
    for name in ["source_licence", "source_dataset"] {
        let rows = full["queries"][name].as_array_mut().unwrap();
        let count = rows.len();
        rows.retain(|r| !others.contains(&r[0].as_str().unwrap()));
        assert!(rows.len() < count, "{name}: no row of the three types");
    }
    assert_eq!(full["rows_per_type"], default["rows_per_type"]);
    assert_eq!(full["queries"], default["queries"]);
    assert_eq!(full["geometry"], default["geometry"]);
    assert_eq!(full["infrastructure"], default["infrastructure"]);
    assert!(!full["range_measure"].is_null() && default["range_measure"].is_null());
    Ok(())
}
