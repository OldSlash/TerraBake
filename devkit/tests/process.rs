//! A run killed while it writes leaves nothing once it is run again, and a second run started
//! meanwhile stops naming what is being written: a fetch from a slow local bucket, killed at
//! its start and with three types finished, which the next one takes over, a world run from
//! it, a forced fetch over an earlier one killed in the renames of its publication, a
//! terrain fetch from a slow tile server, a base map fetch from a slow server, and, from the
//! fetch of Kamikochi in `data/raw/` when it is there, a bake, a publication, a terrain bake, a
//! join and a bake over an earlier one killed while it moves its files into place. Each result
//! equals that of an undisturbed run. The runs are processes of `terrabake-dev native`.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
use terrabake_devkit::{
    case::Case,
    elevation::{self, JAPAN, Routes},
    files::{anchor_text, bake_file},
    release::{Place, RELEASE, TOKYO, rich_rows, write_release},
    server::{Reply, Request, Server},
};

const DEV: &str = env!("CARGO_BIN_EXE_terrabake-dev");
const DELAY: Duration = Duration::from_millis(250);

/// Every file under a folder with its SHA-256, folders as `/`.
fn tree(folder: &Path) -> Result<BTreeMap<String, String>> {
    let mut out = BTreeMap::new();
    let mut stack = vec![folder.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in fs::read_dir(&d)? {
            let p = e?.path();
            let rel = p.strip_prefix(folder)?.to_string_lossy().replace('\\', "/");
            if p.is_dir() {
                out.insert(rel, "/".into());
                stack.push(p);
            } else {
                out.insert(rel, format!("{:x}", Sha256::digest(fs::read(&p)?)));
            }
        }
    }
    Ok(out)
}

/// A fetch manifest or a world plan without what changes from run to run.
fn steady(path: &Path) -> Result<Value> {
    let mut m: Value = serde_json::from_str(&fs::read_to_string(path)?)?;
    let o = m.as_object_mut().context("manifest")?;
    for key in ["fetched_at", "made_at", "run"] {
        o.remove(key);
    }
    if let Some(types) = m["types"].as_object_mut() {
        for t in types.values_mut() {
            if let Some(t) = t.as_object_mut() {
                t.remove("run_seconds");
            }
        }
    }
    Ok(m)
}

/// The trees under two folders hold the same paths and bytes, reports left out, manifests and
/// plans compared without their times; the number of files.
fn same(left: &Path, right: &Path) -> Result<usize> {
    let (a, b) = (tree(left)?, tree(right)?);
    ensure!(
        a.keys().collect::<Vec<_>>() == b.keys().collect::<Vec<_>>(),
        "other paths: {:?} | {:?}",
        a.keys().filter(|k| !b.contains_key(*k)).collect::<Vec<_>>(),
        b.keys().filter(|k| !a.contains_key(*k)).collect::<Vec<_>>()
    );
    for (k, v) in &a {
        if k.ends_with("report.json") {
            continue;
        }
        if k.ends_with("manifest.json") || k.ends_with("plan.json") {
            let (l, r) = (steady(&left.join(k))?, steady(&right.join(k))?);
            ensure!(l == r, "{k}: {l} | {r}");
        } else {
            ensure!(v == &b[k], "{k}");
        }
    }
    Ok(a.values().filter(|v| *v != "/").count())
}

fn spawn(args: &[String]) -> Result<Child> {
    Ok(Command::new(DEV)
        .arg("native")
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()?)
}

fn run_ok(args: &[String]) -> Result<()> {
    let out = Command::new(DEV).arg("native").args(args).output()?;
    ensure!(
        out.status.success(),
        "{args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    Ok(())
}

#[cfg(windows)]
#[link(name = "ntdll")]
unsafe extern "system" {
    fn NtSuspendProcess(handle: *mut std::ffi::c_void) -> i32;
}

/// Stop a process where it is, still holding its locks, until it is killed.
fn suspend(child: &Child) {
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        // SAFETY: the handle is the child's own, open while `child` lives.
        let status = unsafe { NtSuspendProcess(child.as_raw_handle()) };
        assert_eq!(status, 0, "the process was not suspended");
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill")
            .args(["-STOP", &child.id().to_string()])
            .status();
    }
}

/// When the first run counts as caught in its writing.
enum Ready {
    /// its lock is held
    Lock,
    /// it has moved an earlier file into the backup of its staged folder
    Backup,
    /// it has moved the earlier destination aside to `.<name>.old`
    Old,
    /// it has recorded its third type, water, as finished
    Record,
}

/// Run `args` (with `@` for the folder) undisturbed in `quiet`, then in `loud` caught while it
/// writes (`held` the lock, relative to the folder), a second run stopping naming `busy`, the
/// first killed and the run made again; compare what each leaves under `result`.
#[allow(clippy::too_many_arguments)]
fn check(
    name: &str,
    args: &[&str],
    held: &str,
    busy: &str,
    quiet: &Path,
    loud: &Path,
    result: &str,
    ready: Ready,
    slow: &AtomicBool,
) -> Result<()> {
    let at = |d: &Path| -> Vec<String> {
        let root = d.to_string_lossy().into_owned();
        args.iter().map(|a| a.replace('@', &root)).collect()
    };
    run_ok(&at(quiet)).context(format!("{name}: undisturbed"))?;
    slow.store(true, Ordering::SeqCst);
    let lock = loud.join(held);
    let stem = lock
        .file_name()
        .unwrap()
        .to_string_lossy()
        .trim_end_matches(".lock")
        .to_owned();
    let partial = lock.with_file_name(format!("{stem}.partial"));
    let backup = partial.join(".backup");
    let record = partial.join(".fetch/water.json");
    let old = lock.with_file_name(format!("{stem}.old"));
    let caught = || match ready {
        Ready::Lock => lock.exists(),
        Ready::Backup => {
            backup.is_dir() && fs::read_dir(&backup).is_ok_and(|mut d| d.next().is_some())
        }
        Ready::Old => old.exists(),
        Ready::Record => record.exists(),
    };
    let pause = !matches!(ready, Ready::Lock);
    let mut first = spawn(&at(loud))?;
    let deadline = Instant::now() + Duration::from_secs(60);
    while !caught() {
        if let Some(status) = first.try_wait()? {
            anyhow::bail!("{name}: the first run ended ({status}) before it was caught");
        }
        ensure!(Instant::now() < deadline, "{name}: never caught");
        if !pause {
            std::thread::sleep(Duration::from_millis(2));
        }
    }
    if pause {
        suspend(&first);
    }
    let second = Command::new(DEV).arg("native").args(at(loud)).output()?;
    ensure!(
        first.try_wait()?.is_none(),
        "{name}: the first run ended before the second"
    );
    let stopped = String::from_utf8_lossy(&second.stderr).into_owned();
    ensure!(
        !second.status.success() && stopped.contains(busy),
        "{name}: {busy} | {stopped}"
    );
    first.kill()?;
    first.wait()?;
    slow.store(false, Ordering::SeqCst);
    run_ok(&at(loud)).context(format!("{name}: run again"))?;
    let files = same(&quiet.join(result), &loud.join(result)).context(name.to_owned())?;
    println!(
        "{name}: second run stopped ({}); run again: {files} files as undisturbed",
        stopped.trim().lines().last().unwrap_or("")
    );
    Ok(())
}

/// An S3-like bucket of the files under `root`, each range read waiting while `slow`.
fn slow_bucket(root: PathBuf, slow: Arc<AtomicBool>) -> Result<Server> {
    Server::start(move |r: &Request| {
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
                    body.push_str(&format!(
                        "<Contents><Key>{key}</Key><Size>{}</Size></Contents>",
                        p.metadata().unwrap().len()
                    ));
                }
            }
            return Reply::ok(format!("<ListBucketResult>{body}</ListBucketResult>").into_bytes());
        }
        if slow.load(Ordering::SeqCst) {
            std::thread::sleep(DELAY);
        }
        let content = fs::read(root.join(r.path.trim_start_matches('/'))).unwrap_or_default();
        let (a, z) = r.range().unwrap_or((0, content.len().saturating_sub(1)));
        Reply::Answer {
            status: 206,
            headers: vec![],
            body: content[a..=z.min(content.len() - 1)].to_vec(),
        }
    })
}

#[test]
fn killed_runs_leave_nothing() -> Result<()> {
    let c = Case::new()?;
    let slow = Arc::new(AtomicBool::new(false));
    let repo = terrabake_devkit::repo();
    write_release(
        &c.path("bucket/bucket"),
        RELEASE,
        &rich_rows(&Place::new(TOKYO)),
        None,
    )?;
    c.area("demo", &anchor_text(TOKYO, 2000.0)?)?;
    let shipped = repo.join("bake.toml").to_string_lossy().into_owned();
    // a fetch from a slow bucket
    let server = slow_bucket(c.path("bucket"), slow.clone())?;
    let source = format!("{}/bucket", server.base);
    let areas = c.s("areas");
    // a catalogue without collections, so that every footer is read
    let catalog = c.s("catalog.json");
    let fetch = [
        "fetch",
        "demo",
        "--release",
        RELEASE,
        "--data-dir",
        "@",
        "--areas-dir",
        &areas,
        "--source",
        &source,
        "--catalog",
        &catalog,
        "--bake-settings",
        &shipped,
    ];
    let held = format!("raw/demo/.{RELEASE}.lock");
    check(
        "fetch",
        &fetch,
        &held,
        "fetch of demo",
        &c.path("f1"),
        &c.path("f2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    // killed once three types are finished: the next one takes them over
    check(
        "fetch, three types finished",
        &fetch,
        &held,
        "fetch of demo",
        &c.path("t1"),
        &c.path("t2"),
        ".",
        Ready::Record,
        &slow,
    )?;
    let manifest = fs::read(c.path(&format!("t2/raw/demo/{RELEASE}/manifest.json")))?;
    let manifest: Value = serde_json::from_slice(&manifest)?;
    ensure!(
        manifest["run"]["taken_over"] == serde_json::json!(["building", "segment", "water"]),
        "{}",
        manifest["run"]
    );
    // the same fetch forced over the earlier one, killed once the earlier one is moved aside;
    // small files added to the earlier fetch lengthen its removal
    for d in ["f1", "f2"] {
        let pad = c.path(&format!("{d}/raw/demo/{RELEASE}/pad"));
        fs::create_dir_all(&pad)?;
        for k in 0..500 {
            fs::write(pad.join(format!("{k}.txt")), b"")?;
        }
    }
    let force: Vec<&str> = fetch.iter().copied().chain(["--force"]).collect();
    check(
        "publication, final renames",
        &force,
        &held,
        "fetch of demo",
        &c.path("f1"),
        &c.path("f2"),
        ".",
        Ready::Old,
        &slow,
    )?;
    // a world run from the same bucket, killed in its first piece's fetch
    let world = terrabake_devkit::world::world_file(
        &repo,
        &c.path("world.toml"),
        &[
            ("tiles", "size_m", serde_json::json!(1000.0)),
            ("pieces", "download_gb", serde_json::json!(100.0)),
            ("pieces", "block_deg", serde_json::json!(1)),
            ("pieces", "smallest_deg", serde_json::json!(1)),
            ("run", "chunks_per_step", serde_json::json!(1)),
            ("run", "keep_free_gb", serde_json::json!(0.0)),
        ],
    )?;
    let bake = bake_file(
        &repo,
        &c.path("bake.toml"),
        &[("tiles", "chunk", serde_json::json!(1))],
    )?;
    let tiles = c.path("tiles.txt");
    fs::write(
        &tiles,
        format!(
            "{} {}\n{} {}\n",
            TOKYO[0],
            TOKYO[1],
            TOKYO[0] + 0.012,
            TOKYO[1]
        ),
    )?;
    for d in ["w1", "w2"] {
        run_ok(
            &[
                "world",
                "plan",
                "w",
                "--tiles",
                &tiles.to_string_lossy(),
                "--world",
                &world.to_string_lossy(),
                "--settings",
                &bake.to_string_lossy(),
                "--source",
                &source,
                "--release",
                RELEASE,
                "--data-dir",
                &c.s(d),
            ]
            .map(str::to_owned),
        )?;
    }
    let held = format!("world/raw/w-0001/.{RELEASE}.lock");
    check(
        "world run",
        &["world", "run", "w", "--data-dir", "@"],
        &held,
        "another world operation",
        &c.path("w1"),
        &c.path("w2"),
        "world",
        Ready::Lock,
        &slow,
    )?;
    drop(server);
    // a terrain fetch from a slow tile server
    let mut routes = Routes::new();
    elevation::serve_japan(&mut routes, JAPAN.bbox, None, None)?;
    let s2 = slow.clone();
    let tiles_server = Server::start(move |r: &Request| {
        if s2.load(Ordering::SeqCst) {
            std::thread::sleep(DELAY);
        }
        match routes.get(&r.path) {
            Some(b) => Reply::ok(b.clone()),
            None => Reply::status(404, b"not found"),
        }
    })?;
    let terrain = c.path("terrain.toml");
    fs::write(
        &terrain,
        elevation::settings_text(&tiles_server.base, false, "zoom = 15", 5.0),
    )?;
    let tiny = bake_file(
        &repo,
        &c.path("bake-100.toml"),
        &[("tiles", "size_m", serde_json::json!(100.0))],
    )?;
    fs::write(c.path(&format!("areas/{}.toml", JAPAN.key)), JAPAN.text())?;
    let date = chrono_date();
    let held = format!("raw/{}/terrain/.{date}.lock", JAPAN.key);
    let dem = [
        "fetch-terrain",
        JAPAN.key,
        "--data-dir",
        "@",
        "--areas-dir",
        &areas,
        "--settings",
        &terrain.to_string_lossy(),
        "--bake-settings",
        &tiny.to_string_lossy(),
    ];
    check(
        "fetch-terrain",
        &dem,
        &held,
        "terrain fetch of",
        &c.path("t1"),
        &c.path("t2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    drop(tiles_server);
    // a base map fetch from a slow server
    let s3 = slow.clone();
    let basemap_server = Server::start(move |r: &Request| {
        if s3.load(Ordering::SeqCst) {
            std::thread::sleep(DELAY);
        }
        let name = r.path.rsplit('/').next().unwrap_or("");
        let g = if name.contains("places") {
            r#"{"type": "Point", "coordinates": [139, 35]}"#
        } else if name.contains("land") && !name.contains("boundary") || name.contains("lakes") {
            r#"{"type": "Polygon", "coordinates": [[[139, 35], [140, 35], [140, 36], [139, 36], [139, 35]]]}"#
        } else {
            r#"{"type": "LineString", "coordinates": [[139, 35], [140, 36]]}"#
        };
        Reply::ok(format!(r#"{{"type": "FeatureCollection", "features": [{{"type": "Feature", "properties": {{"name": "Town", "ADM0_A3": "JPN"}}, "geometry": {g}}}]}}"#).into_bytes())
    })?;
    let basemap = c.path("basemap.toml");
    fs::write(
        &basemap,
        fs::read_to_string(repo.join("basemap.toml"))?.replace(
            "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v",
            &format!("{}/v", basemap_server.base),
        ),
    )?;
    let base = [
        "fetch-basemap",
        "--data-dir",
        "@",
        "--settings",
        &basemap.to_string_lossy(),
    ];
    check(
        "fetch-basemap",
        &base,
        "basemap/.natural-earth-5.1.2.lock",
        "another process is writing",
        &c.path("m1"),
        &c.path("m2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    drop(basemap_server);
    // a fetch of the towns from a slow server
    let s4 = slow.clone();
    let archive = terrabake_devkit::towns::archive()?;
    let towns_server = Server::start(move |r: &Request| {
        if s4.load(Ordering::SeqCst) {
            std::thread::sleep(DELAY);
        }
        if r.path.ends_with(".zip") {
            Reply::ok(archive.clone())
        } else {
            Reply::ok(terrabake_devkit::towns::REGIONS.into())
        }
    })?;
    let towns = terrabake_devkit::towns::settings(&towns_server.base, &c.path("towns.toml"))?;
    check(
        "fetch-towns",
        &[
            "fetch-towns",
            "--data-dir",
            "@",
            "--settings",
            &towns.to_string_lossy(),
        ],
        "towns/.geonames.lock",
        "another process is writing",
        &c.path("n1"),
        &c.path("n2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    drop(towns_server);
    // a bake, a publication, a terrain bake and a join of Kamikochi from its fetch
    let data = repo.join("data");
    if !data.join("raw/kamikochi").is_dir() {
        println!(
            "no fetch of kamikochi in data/raw/: the bake, publication, terrain bake and join of it not run"
        );
        return Ok(());
    }
    let data = data.to_string_lossy().into_owned();
    let areas = repo.join("areas").to_string_lossy().into_owned();
    let city = [
        "bake",
        "kamikochi",
        "--ids",
        "--data-dir",
        &data,
        "--areas-dir",
        &areas,
        "--settings",
        &shipped,
        "--baked-dir",
        "@",
    ];
    check(
        "bake",
        &city,
        ".kamikochi.lock",
        "bake of kamikochi",
        &c.path("b1"),
        &c.path("b2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    let b1 = c.s("b1");
    let publish = [
        "publish",
        "@",
        "set1",
        "--area",
        "kamikochi",
        "--data-dir",
        &data,
        "--areas-dir",
        &areas,
        "--settings",
        &shipped,
        "--baked-dir",
        &b1,
        "--workers",
        "1",
    ];
    check(
        "publish",
        &publish,
        ".set1.lock",
        "publication of set1",
        &c.path("p1"),
        &c.path("p2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    let terrain_settings = repo.join("terrain.toml").to_string_lossy().into_owned();
    // the terrain bake takes the anchors of the city tiles: each in a copy of the bake
    for d in ["e1", "e2"] {
        copy_tree(&c.path("b1"), &c.path(d))?;
    }
    let dem = [
        "bake-terrain",
        "kamikochi",
        "--data-dir",
        &data,
        "--areas-dir",
        &areas,
        "--settings",
        &terrain_settings,
        "--bake-settings",
        &shipped,
        "--baked-dir",
        "@",
    ];
    check(
        "bake-terrain",
        &dem,
        ".kamikochi.terrain.lock",
        "terrain bake of kamikochi",
        &c.path("e1"),
        &c.path("e2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    for d in ["j1", "j2"] {
        copy_tree(&c.path("b1"), &c.path(d))?;
    }
    let join = [
        "join",
        "kamikochi",
        "--data-dir",
        &data,
        "--areas-dir",
        &areas,
        "--settings",
        &shipped,
        "--terrain-settings",
        &terrain_settings,
        "--baked-dir",
        "@",
    ];
    check(
        "join",
        &join,
        ".kamikochi.join.lock",
        "join of kamikochi",
        &c.path("j1"),
        &c.path("j2"),
        ".",
        Ready::Lock,
        &slow,
    )?;
    check(
        "bake, final renames",
        &city,
        ".kamikochi.lock",
        "bake of kamikochi",
        &c.path("b1"),
        &c.path("b2"),
        ".",
        Ready::Backup,
        &slow,
    )?;
    Ok(())
}

fn copy_tree(from: &Path, to: &Path) -> Result<()> {
    for (rel, v) in tree(from)? {
        let target = to.join(&rel);
        if v == "/" {
            fs::create_dir_all(&target)?;
        } else {
            fs::create_dir_all(target.parent().unwrap())?;
            fs::copy(from.join(&rel), &target)?;
        }
    }
    Ok(())
}

/// Today's date in UTC, as the terrain fetch names its folder.
fn chrono_date() -> String {
    let days = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        / 86_400;
    // civil from days (Howard Hinnant's algorithm)
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}
