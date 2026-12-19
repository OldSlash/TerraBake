//! Fetches against a local HTTP server: an S3-like bucket of a generated release with range
//! reads, ETags, a failed range and a dropped connection; the footer cache; a fetch's damaged
//! files; the catalog; the base map; two fetches of one release; stalls cancelled through the
//! C ABI.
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
}

/// An S3-like server of the files under `root`: a listing by prefix and range reads.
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
    assert_eq!(m[0]["types"].as_object().map(|t| t.len()), Some(10));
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
    assert_eq!(a.len(), 10);
    assert_eq!(a, z, "two fetches of one release write other Parquet bytes");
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
/// and ends cancelled; a second writer is admitted meanwhile.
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
    Ok(())
}

/// The inspection of a fetch: its figures beside the manifest.
#[test]
fn inspect() -> Result<()> {
    let c = demo()?;
    native([
        "fetch",
        "demo",
        "--bake-settings",
        &shipped(),
        "--data-dir",
        &c.s("data"),
        "--areas-dir",
        &c.s("areas"),
        "--source",
        &c.s("bucket"),
        "--release",
        RELEASE,
    ])?;
    let out = native_json([
        "inspect",
        "demo",
        "--data-dir",
        &c.s("data"),
        "--areas-dir",
        &c.s("areas"),
    ])?;
    let path = c.path(&format!("data/raw/demo/{RELEASE}/inspection.json"));
    let written: Value = serde_json::from_str(&fs::read_to_string(&path)?)?;
    for k in ["geometry", "rows_per_type", "fetch", "queries"] {
        assert!(!written[k].is_null(), "inspection without {k}");
    }
    assert_eq!(written["rows_per_type"]["building"], 7);
    assert!(out.is_array());
    Ok(())
}
