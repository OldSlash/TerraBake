//! Runs beyond one bake: the C ABI's jobs (loads, the handle cap, one writer at a time), the
//! reader's job API, a world run resumed and rechecked, publications and their refusals, and
//! the panel's requests against a server of its own.
use anyhow::{Context, Result};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use terrabake_devkit::{
    case::{Case, native, native_error, native_json},
    cases, edits,
    files::{anchor_text, hashes},
    golden,
    release::{Place, TOKYO, rich_rows},
    runner,
};

fn wait(job: u64, deadline: Instant) -> i32 {
    use terrabake_native::dev::tb_poll;
    loop {
        let s = tb_poll(job);
        if s != 0 {
            return s;
        }
        assert!(Instant::now() < deadline, "the job did not end");
        std::thread::sleep(Duration::from_millis(1));
    }
}

fn start(request: &str) -> u64 {
    // SAFETY: the buffer lives for the call.
    unsafe { terrabake_native::dev::tb_start(request.as_ptr(), request.len()) }
}

/// Loads of every golden file, four times each, four jobs at a time, copied in pieces of
/// 4 096 bytes and equal to the files; 32 failed jobs kept and the 33rd refused; a bake holding
/// the writer's place while `stats` runs beside it, a second bake refused, the bake cancelled.
#[test]
fn abi_jobs() -> Result<()> {
    use terrabake_native::dev::{tb_cancel, tb_copy, tb_poll, tb_release, tb_size};
    let golden = terrabake_devkit::repo().join("testdata/golden");
    let mut expected = vec![];
    for e in fs::read_dir(&golden)? {
        let p = e?.path();
        let n = p.to_string_lossy().into_owned();
        if n.ends_with(".city.parquet") || n.ends_with(".terrain.parquet") {
            expected.push((format!("load\0{n}"), fs::read(&p)?));
        }
    }
    expected.sort();
    let mut pending: std::collections::VecDeque<usize> =
        (0..4).flat_map(|_| 0..expected.len()).collect();
    let mut running: Vec<(u64, usize)> = vec![];
    let mut completed = std::collections::BTreeSet::new();
    let deadline = Instant::now() + Duration::from_secs(60);
    while !pending.is_empty() || !running.is_empty() {
        assert!(Instant::now() < deadline);
        while let Some(&k) = pending.front() {
            if running.len() >= 4 {
                break;
            }
            let job = start(&expected[k].0);
            if job == 0 {
                break;
            }
            pending.pop_front();
            running.push((job, k));
        }
        running.retain(|&(job, k)| {
            let state = tb_poll(job);
            if state == 0 {
                return true;
            }
            let want = &expected[k].1;
            let n = tb_size(job) as usize;
            assert!(state == 1 && n == want.len());
            let mut out = vec![0u8; n];
            for pos in (0..n).step_by(4096) {
                let count = (n - pos).min(4096);
                // SAFETY: out is writable from pos for count bytes.
                let got = unsafe { tb_copy(job, pos as u64, out[pos..].as_mut_ptr(), count) };
                assert_eq!(got, count);
            }
            assert_eq!(&out, want);
            // SAFETY: as above.
            assert_eq!(unsafe { tb_copy(job, n as u64, out.as_mut_ptr(), n) }, 0);
            assert_eq!(tb_release(job), 1);
            assert_eq!((tb_cancel(job), tb_poll(job)), (-1, -1));
            completed.insert(job);
            false
        });
        std::thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(completed.len(), 4 * expected.len());
    // failed jobs are kept until released: 32 of them, then no handle
    let mut handles = vec![];
    for _ in 0..32 {
        let job = start("load\0");
        assert!(job != 0);
        assert_eq!(wait(job, deadline), 2);
        assert!(tb_size(job) > 0);
        handles.push(job);
    }
    assert_eq!(start("load\0"), 0);
    for job in handles {
        assert_eq!(tb_release(job), 1);
    }
    // one writer at a time; a command that writes nothing runs beside it
    let c = Case::new()?;
    c.release(&rich_rows(&Place::new(TOKYO)))?;
    c.area("big", &anchor_text(TOKYO, 16000.0)?)?;
    let settings = c.settings("bake", &[("tiles", "size_m", json!(250.0))])?;
    c.fetch(&["big"], &settings)?;
    let mut bake = vec!["bake".to_owned(), "big".to_owned()];
    bake.extend(c.args(&settings, "baked"));
    bake.extend(["--workers".to_owned(), "1".to_owned()]);
    let bake = bake.join("\0");
    let job = start(&bake);
    assert!(job != 0);
    let stats = format!(
        "stats\0{}",
        golden.join("tile_point.city.parquet").display()
    );
    let reader = start(&stats);
    assert!(reader != 0, "stats refused while a bake runs");
    assert_eq!(wait(reader, Instant::now() + Duration::from_secs(30)), 1);
    assert!(tb_size(reader) > 0);
    assert_eq!(tb_release(reader), 1);
    assert_eq!(tb_poll(job), 0, "the bake ended before the stats");
    assert_eq!(start(&bake), 0, "a second bake started");
    tb_cancel(job);
    assert_eq!(
        wait(job, Instant::now() + Duration::from_secs(120)),
        3,
        "the bake not cancelled"
    );
    assert_eq!(tb_release(job), 1);
    Ok(())
}

unsafe extern "C" {
    fn tbr_start(
        data: *const u8,
        len: usize,
        path: i32,
        mask: u32,
        extra: *const u8,
        extra_len: usize,
        fields: u32,
    ) -> u64;
    fn tbr_poll(id: u64) -> i32;
    fn tbr_cancel(id: u64) -> i32;
    fn tbr_release(id: u64) -> i32;
    fn tbr_size(id: u64) -> u64;
    fn tbr_copy(id: u64, offset: u64, dst: *mut u8, capacity: usize) -> usize;
    fn tbr_abi_version() -> u32;
}

/// The reader's job API: reads of a tile with every layer, of one with the road graph, of an
/// empty tile and of a damaged one, from bytes and from a path, some cancelled; the input
/// buffer may be overwritten once a job starts; a released job is unknown.
#[test]
fn reader_jobs() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let golden = terrabake_devkit::repo().join("testdata/golden");
    let mixed = fs::read(golden.join("tile_point.city.parquet"))?;
    let (h, _) = terrabake_native::read_city(mixed.clone())?;
    let mut damaged = mixed.clone();
    damaged[h["row_groups"][0]["start"].as_u64().unwrap() as usize] ^= 1;
    let cases = [
        ("mixed", mixed.clone()),
        ("graph", fs::read(golden.join("tile_graph.city.parquet"))?),
        ("empty", golden::empty_tile()?),
        ("damaged", damaged),
    ];
    for (name, data) in &cases {
        fs::write(dir.path().join(format!("{name}.city.parquet")), data)?;
    }
    // SAFETY: plain calls of the reader's exported functions with valid spans.
    unsafe {
        assert_eq!(tbr_abi_version(), 1);
        assert_eq!(
            tbr_start(std::ptr::null(), 0, 0, 1, std::ptr::null(), 0, 0),
            0
        );
        for attempt in 0..72 {
            let name = ["mixed", "graph", "empty", "damaged", "mixed", "mixed"][attempt % 6];
            let disk = attempt % 6 == 4;
            let path = dir.path().join(format!("{name}.city.parquet"));
            let mut src = if disk {
                path.to_string_lossy().into_owned().into_bytes()
            } else {
                fs::read(&path)?
            };
            let job = tbr_start(
                src.as_ptr(),
                src.len(),
                i32::from(disk),
                2047,
                std::ptr::null(),
                0,
                0,
            );
            assert!(job != 0);
            src.iter_mut().for_each(|b| *b = 0);
            let stopped = attempt % 6 == 5;
            if stopped {
                tbr_cancel(job);
            }
            let deadline = Instant::now() + Duration::from_secs(30);
            let state = loop {
                let s = tbr_poll(job);
                if s != 0 {
                    break s;
                }
                assert!(Instant::now() < deadline);
                std::thread::sleep(Duration::from_millis(1));
            };
            if stopped {
                assert!(state == 1 || state == 3);
            } else {
                assert_eq!(state, if name == "damaged" { 2 } else { 1 }, "{name}");
            }
            let n = tbr_size(job) as usize;
            let mut buf = vec![0u8; n];
            assert_eq!(tbr_copy(job, n as u64 + 10, buf.as_mut_ptr(), n), 0);
            assert_eq!(tbr_copy(job, 0, buf.as_mut_ptr(), n), n);
            if state == 1 {
                assert!(f64::from_le_bytes(buf[..8].try_into()?) > 0.0);
            }
            assert_eq!(tbr_release(job), 1);
            assert_eq!(tbr_poll(job), -1);
            assert_eq!(tbr_release(job), -1);
        }
    }
    Ok(())
}

/// The six-tile world run, then: a tile of a marked piece deleted is left alone; `--recheck`
/// bakes it again and marks the piece again; a finished plan rechecked bakes nothing and keeps
/// its markers.
#[test]
fn world_resume() -> Result<()> {
    let def = cases::named("world-forward")?;
    let c = Case::new()?;
    def.write(c.root())?;
    native([
        "world",
        "plan",
        "w",
        "--tiles",
        &c.s("tiles.txt"),
        "--world",
        &c.s("world.toml"),
        "--settings",
        &c.s("bake.toml"),
        "--source",
        &c.s("bucket"),
        "--release",
        terrabake_devkit::release::RELEASE,
        "--data-dir",
        &c.s("data"),
    ])?;
    let run = |extra: &[&str]| -> Result<Value> {
        let mut a = vec!["world", "run", "w", "--data-dir"];
        let d = c.s("data");
        a.push(&d);
        a.extend(extra);
        native_json(a)
    };
    run(&[])?;
    let grid = c.path("data/world/baked/grid");
    // without the flag its bakes take the workers of the plan's settings
    let workers = 8.min(std::thread::available_parallelism()?.get());
    let reports = edits::files_ending(&grid, ".report.json")?;
    assert!(!reports.is_empty());
    for report in reports {
        let report: Value = serde_json::from_slice(&fs::read(report)?)?;
        assert_eq!(report["estimate"]["workers"], json!(workers));
    }
    let first = edits::files_ending(&grid, ".city.parquet")?.remove(0);
    fs::remove_file(&first)?;
    let got = run(&[])?;
    assert!(!first.exists());
    assert_eq!(
        (
            got["baked"].as_u64(),
            got["pieces_skipped"].as_u64(),
            got["done"].as_u64()
        ),
        (Some(0), Some(2), Some(6))
    );
    // in a process of its own, whose standard error holds no size warning of its bakes
    let out = std::process::Command::new(env!("CARGO_BIN_EXE_terrabake-dev"))
        .args(["native", "world", "run", "w", "--recheck", "--data-dir"])
        .arg(c.path("data"))
        .output()?;
    let said = String::from_utf8_lossy(&out.stderr).into_owned();
    assert!(out.status.success() && !said.contains("warning"), "{said}");
    let got: Value = serde_json::from_slice(&out.stdout)?;
    assert!(first.exists());
    assert_eq!(
        (got["baked"].as_u64(), got["pieces_skipped"].as_u64()),
        (Some(1), Some(0))
    );
    let done = c.path("data/world/plans/w/done");
    let stamps = |d: &Path| -> Result<Vec<std::time::SystemTime>> {
        let mut v = vec![];
        for e in fs::read_dir(d)? {
            v.push(e?.metadata()?.modified()?);
        }
        Ok(v)
    };
    let before = stamps(&done)?;
    let got = run(&["--recheck"])?;
    assert_eq!(
        (got["baked"].as_u64(), got["pieces_skipped"].as_u64()),
        (Some(0), Some(0))
    );
    assert_eq!(stamps(&done)?, before, "the markers were written again");
    Ok(())
}

/// A publication of the six-tile world, and the publications refused: the dataset there
/// already, an unsafe id, a root inside the working set, a missing or truncated tile file, a
/// damaged row group, a notice without its credit, extras the plan's settings do not ask for.
/// A refused publication leaves nothing in the root.
#[test]
fn publication() -> Result<()> {
    let case = runner::run(&cases::named("world-forward")?)?;
    let data = case.path("data");
    let baked = case.path("baked");
    let root = case.path("published");
    let plan = [
        "--plan",
        "w",
        "--data-dir",
        &data.to_string_lossy(),
        "--baked-dir",
        &baked.to_string_lossy(),
    ]
    .map(str::to_owned);
    let publish = |name: &str, at: &Path| -> Vec<String> {
        let mut a = vec![
            "publish".to_owned(),
            at.to_string_lossy().into_owned(),
            name.to_owned(),
        ];
        a.extend(plan.iter().cloned());
        a
    };
    let before = hashes(&baked)?;
    let manifest = native_json(publish("first", &root))?;
    assert_eq!(manifest["tiles"], 6);
    assert_eq!(
        hashes(&baked)?,
        before,
        "the publication changed the working set"
    );
    let reject = |args: Vec<String>, reason: &str| -> Result<()> {
        let e = native_error(&args)?;
        assert!(e.contains(reason), "{reason}: {e}");
        if root.exists() {
            let hidden: Vec<_> = fs::read_dir(&root)?
                .filter_map(|e| e.ok())
                .filter(|e| e.file_name().to_string_lossy().starts_with('.'))
                .collect();
            assert!(hidden.is_empty(), "a refused publication left {hidden:?}");
        }
        Ok(())
    };
    reject(publish("first", &root), "already exists")?;
    reject(publish("../unsafe", &root), "invalid dataset ID")?;
    reject(
        publish("bad", &baked.join("grid/sub")),
        "inside working set",
    )?;
    assert!(!baked.join("grid/sub").exists());
    let strip = baked.join("grid/135");
    for suffix in ["sources", "city"] {
        let file = edits::files_ending(&strip, &format!(".{suffix}.parquet"))?.remove(0);
        let original = fs::read(&file)?;
        fs::remove_file(&file)?;
        reject(publish("bad", &root), "missing tile component")?;
        fs::write(&file, &original[..original.len() - 10])?;
        reject(publish("bad", &root), "tile 135/")?;
        fs::write(&file, original)?;
    }
    let (path, start) = edits::files_ending(&strip, ".city.parquet")?
        .into_iter()
        .find_map(|p| {
            let (h, _) = terrabake_native::read_city(fs::read(&p).ok()?).ok()?;
            let g = h["row_groups"]
                .as_array()?
                .iter()
                .find(|g| g["layer"] == 1)?
                .clone();
            Some((p, g["start"].as_u64()? as usize))
        })
        .context("no tile with buildings")?;
    let original = fs::read(&path)?;
    let mut damaged = original.clone();
    damaged[start] ^= 1;
    fs::write(&path, damaged)?;
    reject(publish("bad", &root), "checksum mismatch in layer 1")?;
    fs::write(&path, original)?;
    let notice = baked.join("grid/NOTICE.txt");
    let kept = fs::read(&notice)?;
    fs::write(&notice, b"")?;
    reject(
        publish("bad", &root),
        "inconsistent NOTICE.txt: missing credit reference",
    )?;
    fs::write(&notice, kept)?;
    assert!(!root.join("bad").exists());
    let second = native_json(publish("second", &root))?;
    assert_eq!(second["tiles"], 6);
    // the same files but the manifest, which names its dataset
    let files = |d: &str| -> Result<Vec<(String, String)>> {
        Ok(hashes(&root.join(d))?
            .into_iter()
            .filter(|(k, _)| k != "manifest.json")
            .collect())
    };
    assert_eq!(files("first")?, files("second")?);
    Ok(())
}

// ------------------------------------------------------------------------- the panel

/// A small HTTP client: the status and the body of one request.
fn http(
    method: &str,
    url: &str,
    body: Option<&Value>,
    origin: Option<&str>,
) -> Result<(u16, Vec<u8>)> {
    use std::io::{Read, Write};
    let rest = url.strip_prefix("http://").context("http only")?;
    let (host, path) = rest
        .split_once('/')
        .map_or((rest, "/".to_owned()), |(h, p)| (h, format!("/{p}")));
    let mut s = std::net::TcpStream::connect(host)?;
    s.set_read_timeout(Some(Duration::from_secs(120)))?;
    let data = body.map(|b| b.to_string().into_bytes()).unwrap_or_default();
    let mut head = format!(
        "{method} {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n",
        data.len()
    );
    if let Some(o) = origin {
        head.push_str(&format!("Origin: {o}\r\n"));
    }
    head.push_str("\r\n");
    s.write_all(head.as_bytes())?;
    s.write_all(&data)?;
    let mut all = vec![];
    s.read_to_end(&mut all)?;
    let end = all
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .context("no header end")?;
    let header = String::from_utf8_lossy(&all[..end]).into_owned();
    let status: u16 = header
        .split_whitespace()
        .nth(1)
        .context("status")?
        .parse()?;
    let mut body = all[end + 4..].to_vec();
    if header
        .to_ascii_lowercase()
        .contains("transfer-encoding: chunked")
    {
        let mut out = vec![];
        let mut rest = &body[..];
        loop {
            let line_end = rest
                .windows(2)
                .position(|w| w == b"\r\n")
                .context("chunk")?;
            let size = usize::from_str_radix(std::str::from_utf8(&rest[..line_end])?.trim(), 16)?;
            if size == 0 {
                break;
            }
            out.extend(&rest[line_end + 2..line_end + 2 + size]);
            rest = &rest[line_end + 4 + size..];
        }
        body = out;
    }
    Ok((status, body))
}

struct Panel {
    base: String,
    child: std::process::Child,
    root: PathBuf,
}

impl Drop for Panel {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Panel {
    fn call(&self, path: &str, data: Option<Value>, method: &str, status: u16) -> Result<Value> {
        let (s, body) = http(
            method,
            &format!("{}/api/{path}", self.base),
            data.as_ref(),
            Some(&self.base),
        )?;
        assert_eq!(
            s,
            status,
            "{method} {path}: {}",
            String::from_utf8_lossy(&body)
        );
        Ok(serde_json::from_slice(&body).unwrap_or(Value::Null))
    }
    fn get(&self, path: &str) -> Result<Value> {
        self.call(path, None, "GET", 200)
    }
    fn post(&self, path: &str, data: Value) -> Result<Value> {
        self.call(path, Some(data), "POST", 200)
    }
    fn wait(&self, run: &str) -> Result<Value> {
        for _ in 0..1200 {
            let r = self.get(&format!("runs/{run}"))?;
            if !matches!(r["state"].as_str(), Some("waiting" | "running")) {
                return Ok(r);
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        anyhow::bail!("run {run} did not finish")
    }
}

/// A copy of what the panel serves from its working folder: the shipped settings, the areas
/// and the viewer, with a catalogue, a run interrupted by an earlier process and the demo
/// release.
fn panel(c: &Case) -> Result<Panel> {
    let root = c.path("panel");
    let repo = terrabake_devkit::repo();
    for f in [
        "bake.toml",
        "terrain.toml",
        "fetch.toml",
        "basemap.toml",
        "towns.toml",
        "world.toml",
    ] {
        fs::create_dir_all(&root)?;
        fs::copy(repo.join(f), root.join(f))?;
    }
    for folder in ["areas", "viewer"] {
        let mut stack = vec![repo.join(folder)];
        while let Some(d) = stack.pop() {
            for e in fs::read_dir(&d)? {
                let p = e?.path();
                let rel = p.strip_prefix(&repo)?;
                if p.is_dir() {
                    stack.push(p);
                } else {
                    let to = root.join(rel);
                    fs::create_dir_all(to.parent().unwrap())?;
                    fs::copy(&p, to)?;
                }
            }
        }
    }
    fs::write(root.join("catalog.json"), r#"{"latest": "2099-01-01.0"}"#)?;
    let interrupted = root.join("data/runs/20000101-000000-1");
    fs::create_dir_all(&interrupted)?;
    fs::write(
        interrupted.join("run.json"),
        r#"{"state":"running","steps":[{"state":"running"}]}"#,
    )?;
    let mut child = std::process::Command::new(env!("CARGO_BIN_EXE_terrabake-dev"))
        .args(["native", "serve", "--port", "0"])
        .current_dir(&root)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()?;
    let mut line = String::new();
    std::io::BufRead::read_line(
        &mut std::io::BufReader::new(child.stdout.take().unwrap()),
        &mut line,
    )?;
    let url = line.split_whitespace().last().context("no address")?;
    let base = url.split("/viewer/").next().unwrap().to_owned();
    Ok(Panel { base, child, root })
}

/// Run a command of the native baker in the panel's folder and give what it says on standard
/// error, line by line; `said` holds the text as it arrives.
fn said_by(p: &Panel, args: &[&str], said: &std::sync::Mutex<String>) -> Result<Vec<String>> {
    use std::io::BufRead;
    said.lock().unwrap().clear();
    let mut child = std::process::Command::new(env!("CARGO_BIN_EXE_terrabake-dev"))
        .arg("native")
        .args(args)
        .current_dir(&p.root)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .spawn()?;
    let mut lines = vec![];
    for line in std::io::BufReader::new(child.stderr.take().unwrap()).lines() {
        let line = line?;
        said.lock().unwrap().push_str(&line);
        lines.push(line);
    }
    child.wait()?;
    Ok(lines)
}

/// The size warning stands on standard error before a fetch's first request (the server
/// answers none until it has read the line) and before a bake reads a raw file (it stops at
/// a damaged one, with the line said), and holds the figures the panel's check gives for the
/// same settings and workers.
#[test]
fn size_warning_first_and_with_the_figures_of_the_panel() -> Result<()> {
    use std::sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    };
    use terrabake_devkit::server::{Reply, Server};
    let c = Case::new()?;
    c.release(&rich_rows(&Place::new(TOKYO)))?;
    let p = panel(&c)?;
    let area = json!({"name": "Test area", "anchor": TOKYO, "size_m": [10000, 10000]});
    p.call("areas/1/test", Some(area), "PUT", 200)?;
    // the parts of the line that hold the figures of the check, rounded as the line rounds them
    let checked = |workers: Option<u64>| -> Result<Vec<String>> {
        let options = json!({"bake": {"workers": workers}});
        let areas = json!([{"key": "test", "folder": "data/areas-extra"}]);
        let answer = p.post("check", json!({"areas": areas, "options": options}))?;
        let area = &answer["areas"][0];
        assert!(area["warning"].is_null(), "a sentence in the answer");
        let figure = |name: &str| area["expected"][name].as_f64().context("no figure");
        Ok(vec![
            format!("area test: {:.1} km²", area["km2"].as_f64().context("km2")?),
            format!("{} tiles in {} chunks", area["tiles"], area["chunks"]),
            format!(" {} workers;", figure("workers")?),
            format!("about {:.2} GB", figure("peak_bytes")? / 1e9),
            format!("and about {:.0} s", figure("seconds")?),
            format!("{:.2} cm per km", figure("distortion_cm_per_km")?),
            format!("at {:.1} km from", figure("farthest_m")? / 1000.),
        ])
    };
    let holds = |line: &str, parts: &[String]| {
        assert!(line.starts_with("terrabake: warning: "), "{line}");
        for part in parts {
            assert!(line.contains(part.as_str()), "{part}: {line}");
        }
    };
    let shown = checked(None)?;

    let said = Arc::new(Mutex::new(String::new()));
    let (asked, late) = (
        Arc::new(AtomicUsize::new(0)),
        Arc::new(AtomicBool::new(false)),
    );
    let (heard, count, silent) = (said.clone(), asked.clone(), late.clone());
    let server = Server::start(move |_| {
        count.fetch_add(1, Ordering::SeqCst);
        let deadline = Instant::now() + Duration::from_secs(10);
        while !heard.lock().unwrap().contains("terrabake: warning:") {
            if Instant::now() > deadline {
                silent.store(true, Ordering::SeqCst);
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        Reply::status(404, b"no catalogue")
    })?;
    let catalog = format!("{}/catalog", server.base);
    let (areas, bucket) = (["--areas-dir", "data/areas-extra"], c.s("bucket"));
    let fetch = [["fetch", "test"], areas].concat();
    let lines = said_by(&p, &[&fetch[..], &["--catalog", &catalog]].concat(), &said)?;
    assert!(asked.load(Ordering::SeqCst) > 0, "no request: {lines:?}");
    assert!(!late.load(Ordering::SeqCst), "a request before the warning");
    holds(&lines[0], &shown);
    let line = lines[0].clone();
    assert!(lines.len() == 2 && lines[1].contains("404"), "{lines:?}");

    let release = terrabake_devkit::release::RELEASE;
    let from = ["--source", &bucket, "--release", release];
    let lines = said_by(&p, &[&fetch[..], &from[..]].concat(), &said)?;
    assert_eq!(lines, [line.as_str()]);
    let raw = p.root.join(format!("data/raw/test/{release}"));
    for file in fs::read_dir(&raw)? {
        let file = file?.path();
        if file.extension().is_some_and(|e| e == "parquet") {
            fs::write(file, b"damaged")?;
        }
    }
    let bake = [["bake", "test"], areas].concat();
    let lines = said_by(&p, &bake, &said)?;
    assert_eq!(lines[0], line);
    assert!(
        lines.len() == 2 && lines[1].contains("SHA-256"),
        "{lines:?}"
    );
    let three = checked(Some(3))?;
    let lines = said_by(&p, &[&bake[..], &["--workers", "3"]].concat(), &said)?;
    assert!(lines[0].contains(" 4 chunks, 3 workers;"), "{}", lines[0]);
    holds(&lines[0], &three);
    Ok(())
}

/// The list of towns through the panel: none at first, then fetched by a run of the single step, searched
/// without a new start of the server, and none again once a file of it is damaged.
#[test]
fn town_list_fetched_and_searched() -> Result<()> {
    use terrabake_devkit::server::{Reply, Request, Server};
    let c = Case::new()?;
    let p = panel(&c)?;
    let archive = terrabake_devkit::towns::archive()?;
    let server = Server::start(move |r: &Request| {
        if r.path.ends_with(".zip") {
            Reply::ok(archive.clone())
        } else {
            Reply::ok(terrabake_devkit::towns::REGIONS.into())
        }
    })?;
    terrabake_devkit::towns::settings(&server.base, &p.root.join("towns.toml"))?;
    let none = json!({"list": null, "towns": []});
    assert_eq!(p.get("towns")?, none);
    assert_eq!(p.get("towns?name=boston")?, none);
    let step = p.get("info")?["towns_step"].clone();
    assert_eq!(step, "fetch-towns");
    let area = json!([{"key": "tokyo", "folder": "areas"}]);
    for (steps, areas) in [
        (json!([step, "bake"]), json!([])),
        (json!([step, "fetch-basemap"]), json!([])),
        (json!([step]), area),
    ] {
        let body = json!({"steps": steps, "areas": areas});
        p.call("runs", Some(body), "POST", 400)?;
    }
    let run = p.post("runs", json!({"steps": [step], "options": {}}))?;
    let done = p.wait(run["run"].as_str().context("run")?)?;
    assert_eq!(done["state"], "done", "{done}");
    assert_eq!(done["steps"][0]["outputs"], json!(["data/towns/geonames"]));
    assert!(!done["settings_files"]["towns"].is_null());
    assert!(done["settings_files"]["basemap"].is_null());

    let list = p.get("towns")?;
    assert_eq!(list["list"]["source"], "geonames");
    assert_eq!(list["towns"], json!([]));
    let found = p.get("towns?name=boston")?;
    let boston = json!({"name": "Boston", "region": "Massachusetts", "country": "US",
        "lat": 42.35843, "lon": -71.05977, "people": 653_833});
    assert_eq!(found["towns"][0], boston);
    assert_eq!(found["towns"].as_array().map(Vec::len), Some(2));
    let there = p.get("towns?name=boston&countries=GB,UA")?["towns"].clone();
    assert_eq!(
        (&there[0]["country"], &there[1]),
        (&json!("GB"), &Value::Null)
    );
    // "банк"
    let cyrillic = p.get("towns?name=%D0%B1%D0%B0%D0%BD%D0%BA")?["towns"].clone();
    assert_eq!(cyrillic[0]["name"], "Bangkok");
    // the same size, another content
    let regions = p.root.join("data/towns/geonames/admin1CodesASCII.txt");
    let text = fs::read_to_string(&regions)?;
    fs::write(&regions, text.replace("Massachusetts", "massachusetts"))?;
    assert_eq!(p.get("towns?name=boston")?, none);
    fs::remove_file(&regions)?;
    assert_eq!(p.get("towns")?, none);
    Ok(())
}

/// The world grid of the configured edge beside a grid baked with another: it takes a folder of its own where
/// none is named, and is refused where the other's is.
#[test]
fn world_grid_beside_a_grid_of_another_edge() -> Result<()> {
    let c = Case::new()?;
    let p = panel(&c)?;
    let view = json!({"box": [139.60, 35.60, 139.88, 35.82]});
    let of = |edge: f64| -> Result<Value> {
        let held = p.root.join("data/baked/grid/set.json");
        fs::create_dir_all(held.parent().unwrap())?;
        let set = json!({"mode": "grid", "size_m": edge, "unit_m": 0.1});
        fs::write(held, set.to_string())?;
        p.post("world/grid", view.clone())
    };
    for (edge, folder) in [(1000.0, "data/baked/world-4000m"), (4000.0, "data/baked")] {
        let answer = of(edge)?;
        assert_eq!(answer["size_m"], 4000.0);
        assert_eq!(answer["baked_dir"], folder);
        assert!(answer["cells"].as_array().is_some_and(|c| !c.is_empty()));
    }
    of(1000.0)?;
    let mut named = view.clone();
    named["baked_dir"] = json!("data/baked");
    let refused = p.call("world/grid", Some(named), "POST", 400)?;
    assert_eq!(refused["code"], "grid_differs", "{refused}");
    Ok(())
}

/// The panel's requests: pages, the interrupted run, information, settings, the base map,
/// areas and presets with their checks of origin and values, a run of fetch, bake and join
/// from a local release, a failed run, the world grid and a run of two of its tiles with its
/// refusals, and a queued and a running run stopped.
#[test]
fn panel_requests() -> Result<()> {
    let c = Case::new()?;
    terrabake_devkit::release::write_release(
        &c.path("release"),
        terrabake_devkit::release::RELEASE,
        &rich_rows(&Place::new(TOKYO)),
        None,
    )?;
    let p = panel(&c)?;
    let (s, page) = http("GET", &format!("{}/viewer/index.html", p.base), None, None)?;
    assert!(s == 200 && String::from_utf8_lossy(&page).contains("html"));
    assert_eq!(p.get("runs/20000101-000000-1")?["state"], "interrupted");
    let info = p.get("info")?;
    assert_eq!(info["steps"].as_array().map(Vec::len), Some(5));
    assert!(
        p.get("settings")?["files"]["bake"]
            .as_array()
            .map_or(0, Vec::len)
            > 10
    );
    assert!(!p.get("basemap")?["settings"]["scales"].is_null());
    assert!(p.get("areas")?["areas"].as_array().map_or(0, Vec::len) >= 5);
    assert_eq!(
        p.get("areas/0/kamikochi")?["anchor"],
        json!([137.64, 36.26])
    );
    let area = json!({"name": "Test area", "anchor": [139.75, 35.68], "size_m": [2000, 2000]});
    let refused = p.call("areas/0/test", Some(area.clone()), "PUT", 403)?;
    assert_eq!(refused["code"], "area_read_only", "{refused}");
    // a rule between settings: its values, and every setting it ties
    let check = |changes: Value| -> Result<Value> {
        let body = json!({"areas": [{"inline": area}], "changes": changes});
        p.call("check", Some(body), "POST", 400)
    };
    let margin = check(json!({"bake.tiles.margin_m": 2000}))?;
    assert_eq!(margin["code"], "margin", "{margin}");
    assert_eq!(margin["values"]["margin"], 2000.0);
    let tied = ["tiles.margin_m", "heights.reach_m", "heights.held_m"];
    assert_eq!(margin["paths"], json!(tied.map(|k| format!("bake.{k}"))));
    assert!(margin["error"].is_null(), "a sentence in the answer");
    let chunk = check(json!({"bake.tiles.chunk": 0}))?;
    let path = "bake.tiles.chunk";
    assert_eq!(
        chunk,
        json!({"code": "setting_value", "values": {"setting": path}, "paths": [path]})
    );
    // what cannot be used stands in its list with its code
    fs::create_dir_all(p.root.join("data/areas-extra"))?;
    fs::write(p.root.join("data/areas-extra/broken.toml"), "name = 5")?;
    assert_eq!(p.get("areas/1/broken")?["error"]["code"], "area_name");
    fs::write(p.root.join("data/areas-extra/broken.toml"), "name =")?;
    assert_eq!(p.get("areas/1/broken")?["error"]["code"], "file");
    fs::remove_file(p.root.join("data/areas-extra/broken.toml"))?;
    // the language of the viewer
    let kept = p.root.join("data/viewer.json");
    assert_eq!(p.get("viewer")?, json!({"language": null}));
    assert!(!kept.exists());
    let set = |v: Value, status: u16| p.call("viewer", Some(v), "PUT", status);
    assert_eq!(
        set(json!({"language": "zh-Hant"}), 200)?["language"],
        "zh-Hant"
    );
    let text = fs::read_to_string(&kept)?;
    assert_eq!(
        serde_json::from_str::<Value>(&text)?,
        json!({"language": "zh-Hant"})
    );
    for bad in [
        json!({"language": "../x"}),
        json!({"language": 5}),
        json!({}),
        json!({"language": "de", "more": 1}),
    ] {
        set(bad, 400)?;
    }
    assert_eq!(fs::read_to_string(&kept)?, text);
    let german = json!({"language": "de"});
    let address = format!("{}/api/viewer", p.base);
    let other = Some("http://example.test");
    assert_eq!(http("PUT", &address, Some(&german), other)?.0, 403);
    assert_eq!(p.get("viewer")?["language"], "zh-Hant");
    fs::write(&kept, "{")?;
    assert_eq!(p.get("viewer")?, json!({"language": null}));
    fs::remove_file(&kept)?;
    let (s, _) = http(
        "PUT",
        &format!("{}/api/areas/1/test", p.base),
        Some(&area),
        None,
    )?;
    assert_eq!(s, 403, "a write without the panel's origin");
    assert_eq!(
        p.call("areas/1/test", Some(area.clone()), "PUT", 200)?["file"],
        area
    );
    p.call(
        "presets/mine",
        Some(json!({"changes": {"bake.tiles.chunk": 0}})),
        "PUT",
        400,
    )?;
    let preset = json!({"changes": {"bake.tiles.chunk": 3}, "options": {"bake": {"ids": true, "workers": 2}}});
    assert_eq!(
        p.call("presets/mine", Some(preset.clone()), "PUT", 200)?["changes"],
        preset["changes"]
    );
    assert_eq!(p.get("presets")?["presets"][0]["name"], "mine");
    assert_eq!(p.get("presets/mine")?["options"], preset["options"]);
    // an option given as none is saved as left out
    let none = json!({"options": {"bake": {"ids": true, "workers": null}}});
    let saved = p.call("presets/none", Some(none), "PUT", 200)?;
    assert_eq!(saved["options"], json!({"bake": {"ids": true}}));
    let options = json!({"fetch": {"source": c.s("release"), "catalog": "catalog.json"}});
    let req = json!({
        "steps": ["fetch", "bake", "join"],
        "areas": [{"key": "test", "folder": "data/areas-extra"}],
        "preset": "mine",
        "options": options,
    });
    let mut outside = req.clone();
    outside["baked_dir"] = json!("data/../other");
    p.call("check", Some(outside), "POST", 403)?;
    assert_eq!(p.post("check", req.clone())?["areas"][0]["tiles"], 4);
    assert!(
        !p.post("check", json!({"areas": [{"inline": area}]}))?["areas"][0]["inline"].is_null()
    );
    let name = p.post("runs", req.clone())?["run"]
        .as_str()
        .context("run")?
        .to_owned();
    let done = p.wait(&name)?;
    assert_eq!(done["state"], "done", "{done}");
    assert!(
        done["steps"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| !s["outputs"].is_null() && !s["reports"].is_null())
    );
    // the bake steps get `--workers` only from a run that gives the option
    let workers = |run: &Value| -> Vec<Option<Value>> {
        let bakes = run["steps"].as_array().unwrap().iter();
        bakes
            .filter(|s| s["step"] == "bake")
            .map(|s| {
                let argv = s["argv"].as_array().unwrap();
                let at = argv.iter().position(|a| a == "--workers")?;
                Some(argv[at + 1].clone())
            })
            .collect()
    };
    assert_eq!(workers(&done), [Some(json!("2"))]);
    assert_eq!(
        p.post("check", req.clone())?["areas"][0]["fetch"]["covers"],
        true
    );
    assert!(
        p.get(&format!("runs/{name}/log?from=2"))?["next"]
            .as_u64()
            .unwrap_or(0)
            > 2
    );
    assert!(p.root.join("data/baked/test.city.parquet").exists());
    assert_eq!(p.get("runs")?["runs"][0]["name"], json!(name));
    let mut bad = req.clone();
    bad["steps"] = json!(["fetch"]);
    bad["options"] = json!({"fetch": {"catalog": "missing.json"}});
    let failed = p.post("runs", bad)?["run"].as_str().unwrap().to_owned();
    assert_eq!(p.wait(&failed)?["state"], "failed");
    // a fetch without a file of land names the folder of the types before it in the run's log
    // and in its step, which counts none of them as written
    p.call("areas/1/short", Some(area), "PUT", 200)?;
    let release = terrabake_devkit::release::RELEASE;
    let rows = rich_rows(&Place::new(TOKYO));
    terrabake_devkit::release::write_release(&c.path("short"), release, &rows, None)?;
    fs::remove_dir_all(c.path(&format!("short/{release}/theme=base/type=land")))?;
    let mut bad = req.clone();
    bad["steps"] = json!(["fetch"]);
    bad["areas"][0]["key"] = json!("short");
    bad["options"] = json!({"fetch": {"source": c.s("short"), "catalog": "catalog.json"}});
    let failed = p.post("runs", bad)?["run"].as_str().unwrap().to_owned();
    let failed_run = p.wait(&failed)?;
    assert_eq!(failed_run["state"], "failed");
    let step = &failed_run["steps"][0];
    assert_eq!(step["outputs"], json!([]));
    let named = format!(".{release}.partial (building, segment, water; ");
    for text in [
        &step["tail"],
        &p.get(&format!("runs/{failed}/log?from=0"))?["text"],
    ] {
        assert!(text.to_string().contains(&named), "{text}");
    }
    // the world grid and a run of two of its tiles
    let view = json!({"box": [139.60, 35.60, 139.88, 35.82]});
    let cells = p.post("world/grid", view.clone())?["cells"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(!cells.is_empty() && cells.iter().all(|c| c["done"] == false));
    assert_eq!(
        p.post("world/grid", json!({"box": [-180, -80, 180, 80]}))?["zoom"],
        true
    );
    let across = p.post("world/grid", json!({"box": [139.94, 35.6, 140.06, 35.8]}))?;
    let strips: std::collections::BTreeSet<i64> = across["cells"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["id"][0].as_i64().unwrap())
        .collect();
    assert_eq!(strips, [139, 140].into());
    let middle = cells[cells.len() / 2]["id"][2].clone();
    let mut row: Vec<Value> = cells
        .iter()
        .filter(|c| c["id"][2] == middle)
        .map(|c| c["id"].clone())
        .collect();
    row.sort_by_key(|v| v.to_string());
    let selected = vec![row[0].clone(), row[2].clone()];
    let request = json!({"world": selected, "size_m": 4000, "options": options});
    for bad in [
        json!([]),
        json!([row[0], row[0]]),
        json!([[139, 2147483647i64, 0]]),
        json!([[180, 0, 1]]),
    ] {
        let mut r = request.clone();
        r["world"] = bad;
        p.call("runs", Some(r), "POST", 400)?;
    }
    let mut r = request.clone();
    r["size_m"] = json!(123);
    p.call("runs", Some(r), "POST", 400)?;
    let mut too_many = request.clone();
    too_many["world"] = json!((0..129).map(|i| json!([139, 1, i])).collect::<Vec<_>>());
    assert_eq!(
        p.call("runs", Some(too_many), "POST", 400)?,
        json!({"code": "tile_count", "values": {"most": 128}, "paths": []})
    );
    let mut outside = view.clone();
    outside["baked_dir"] = json!("../outside");
    p.call("world/grid", Some(outside), "POST", 403)?;
    for replace in [false, true] {
        if replace {
            p.call("runs", Some(request.clone()), "POST", 409)?;
        }
        let mut r = request.clone();
        r["replace"] = json!(replace);
        let run = p.post("runs", r)?["run"].as_str().unwrap().to_owned();
        let done = p.wait(&run)?;
        assert_eq!(done["state"], "done", "{done}");
        assert_eq!(workers(&done), [None, None]);
        let tiles: Vec<Value> = done["steps"].as_array().unwrap()[1..]
            .iter()
            .map(|s| s["tile"].clone())
            .collect();
        assert_eq!(tiles, selected);
        let after = p.post("world/grid", view.clone())?["cells"]
            .as_array()
            .cloned()
            .unwrap();
        let mut finished: Vec<Value> = after
            .iter()
            .filter(|c| c["done"] == true)
            .map(|c| c["id"].clone())
            .collect();
        finished.sort_by_key(|v| v.to_string());
        assert_eq!(finished, selected);
    }
    // a queued run and a running run stopped while a catalogue read hangs
    let seen = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let s2 = seen.clone();
    let hang = terrabake_devkit::server::Server::start(move |_| {
        s2.store(true, std::sync::atomic::Ordering::SeqCst);
        terrabake_devkit::server::Reply::StallHeaders {
            limit: Duration::from_secs(15),
        }
    })?;
    let mut job = req.clone();
    job["steps"] = json!(["fetch"]);
    job["options"] = json!({"fetch": {"catalog": format!("{}/catalog", hang.base)}});
    let active = p.post("runs", job)?["run"].as_str().unwrap().to_owned();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !seen.load(std::sync::atomic::Ordering::SeqCst) {
        assert!(Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(5));
    }
    let mut queued_req = req.clone();
    queued_req["steps"] = json!(["bake"]);
    let queued = p.post("runs", queued_req)?["run"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(p.get(&format!("runs/{queued}"))?["state"], "waiting");
    p.post(&format!("runs/{queued}/stop"), json!({}))?;
    assert_eq!(p.wait(&queued)?["state"], "stopped");
    let before = Instant::now();
    p.post(&format!("runs/{active}/stop"), json!({}))?;
    assert_eq!(p.wait(&active)?["state"], "stopped");
    assert!(before.elapsed() < Duration::from_secs(3));
    hang.release();
    p.call("presets/mine", Some(json!({})), "DELETE", 200)?;
    p.call("areas/1/test", Some(json!({})), "DELETE", 200)?;
    p.call("areas/1/test", None, "GET", 404)?;
    Ok(())
}
