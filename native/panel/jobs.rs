//! Serialized native runs. The channel carries immutable input snapshots,
//! cancellation is shared with the CLI and the managed job service.
use super::*;
use std::{
    io::{Read, Seek, SeekFrom, Write},
    sync::{Arc, Mutex, mpsc},
    time::{Instant, SystemTime},
};
type Tokens = Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>;
pub struct Queue {
    folder: PathBuf,
    tokens: Tokens,
    send: mpsc::Sender<Task>,
}
struct Task {
    data: PathBuf,
    folder: PathBuf,
    record: Value,
    cancel: Arc<AtomicBool>,
}
fn save(folder: &Path, r: &Value) -> Result<()> {
    atomic(&folder.join("run.json"), &serde_json::to_vec_pretty(r)?)
}
fn finish(r: &mut Value, state: &str) {
    r["state"] = json!(state);
    r["ended"] = json!(web::now());
    if let Some(steps) = r["steps"].as_array_mut() {
        for s in steps {
            if s["state"] == "waiting" {
                s["state"] = json!("skipped")
            } else if s["state"] == "running" {
                s["state"] = json!(state)
            }
        }
    }
}
fn valid_run(s: &str) -> bool {
    let fields = s.split('-').collect::<Vec<_>>();
    fields.len() == 3
        && fields[0].len() == 8
        && fields[1].len() == 6
        && fields
            .iter()
            .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
}
impl Queue {
    pub fn new(data: &Path) -> Result<(Self, std::thread::JoinHandle<()>)> {
        let folder = under(data, &data.join("runs"))?;
        fs::create_dir_all(&folder)?;
        let lock = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .read(true)
            .open(folder.join("server.lock"))?;
        fs2::FileExt::try_lock_exclusive(&lock).context("another server owns the run directory")?;
        for dir in paths(&folder) {
            if !dir.is_symlink()
                && dir
                    .file_name()
                    .and_then(|s| s.to_str())
                    .is_some_and(valid_run)
                && let Ok(mut r) = pipeline::read_json(&dir.join("run.json"))
                && matches!(r["state"].as_str(), Some("waiting" | "running"))
            {
                finish(&mut r, "interrupted");
                save(&dir, &r)?
            }
        }
        let (send, rx) = mpsc::channel::<Task>();
        let tokens: Tokens = Default::default();
        let worker = tokens.clone();
        let thread = std::thread::Builder::new()
            .name("map-panel".into())
            .spawn(move || {
                let _lock = lock;
                for mut task in rx {
                    let name = task.record["name"].as_str().unwrap().to_owned();
                    if !task.cancel.load(Ordering::Relaxed) {
                        let result =
                            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| task.work()));
                        let state = match result {
                            Ok(Ok(())) => "done",
                            Ok(Err(_)) if task.cancel.load(Ordering::Relaxed) => "stopped",
                            Ok(Err(e)) => {
                                task.record["error"] = json!(format!("{e:#}"));
                                "failed"
                            }
                            Err(_) => "failed",
                        };
                        finish(&mut task.record, state);
                        if let Err(e) = save(&task.folder, &task.record) {
                            eprintln!("save {name}: {e}")
                        }
                    }
                    worker.lock().unwrap().remove(&name);
                }
            })?;
        Ok((
            Self {
                folder,
                tokens,
                send,
            },
            thread,
        ))
    }
    pub fn stop_all(&self) {
        for t in self.tokens.lock().unwrap().values() {
            t.store(true, Ordering::Relaxed)
        }
    }
    fn path(&self, name: &str) -> Result<PathBuf> {
        ensure!(
            valid_run(name),
            refusal(Cause::RunMissing {}, "unknown run").at(404)
        );
        under(&self.folder, &self.folder.join(name))
    }
    pub fn get(&self, name: &str) -> Result<Value> {
        let path = self.path(name)?.join("run.json");
        ensure!(
            path.is_file(),
            refusal(Cause::RunMissing {}, format!("no run {name}")).at(404)
        );
        pipeline::read_json(&path)
    }
    pub fn list(&self) -> Value {
        let mut out = vec![];
        for dir in paths(&self.folder).into_iter().rev() {
            if let Some(name) = dir.file_name().and_then(|s| s.to_str())
                && let Ok(r) = self.get(name)
            {
                let a = &r["request"];
                let areas = a["areas"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|v| &v["key"])
                    .collect::<Vec<_>>();
                out.push(json!({"name":name,"state":r["state"],"asked":r["asked"],"started":r["started"],"ended":r["ended"],"areas":areas,"steps":a["steps"],"preset":a["preset"]}))
            }
        }
        json!({"runs":out})
    }
    pub fn stop(&self, name: &str) -> Result<Value> {
        let mut r = self.get(name)?;
        let token = self
            .tokens
            .lock()
            .unwrap()
            .get(name)
            .cloned()
            .with_context(|| refusal(Cause::RunNotActive {}, "run is not active").at(409))?;
        token.store(true, Ordering::Relaxed);
        if r["state"] == "waiting" {
            finish(&mut r, "stopped");
            save(&self.path(name)?, &r)?
        }
        // The worker owns the final status. Keep the HTTP loop available for polling.
        Ok(json!({"state":self.get(name)?["state"]}))
    }
    pub fn log(&self, name: &str, from: usize) -> Result<Value> {
        let r = self.get(name)?;
        let mut f = fs::File::open(self.path(name)?.join("log.txt"))?;
        let size = f.metadata()?.len() as usize;
        let start = from.min(size);
        f.seek(SeekFrom::Start(start as u64))?;
        let mut b = vec![];
        f.take((size - start) as u64).read_to_end(&mut b)?;
        if let Err(e) = std::str::from_utf8(&b)
            && e.error_len().is_none()
        {
            b.truncate(e.valid_up_to())
        }
        Ok(
            json!({"text":String::from_utf8_lossy(&b),"from":from,"next":start+b.len(),"size":size,"state":r["state"]}),
        )
    }
    pub fn submit(&self, api: &Api, body: &Value) -> Result<Value> {
        let world = body.get("world").is_some();
        let p = if world {
            world_grid::prepare(api, body)?
        } else {
            preview::prepare(api, body, false)?
        };
        let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S").to_string();
        let name = (1..)
            .map(|i| format!("{stamp}-{i}"))
            .find(|n| !self.folder.join(n).exists())
            .unwrap();
        let dir = self.path(&name)?;
        let stage = web::staging(&dir)?;
        let root = stage.path();
        let mut files = json!({});
        let single = alone(&p.steps[0]);
        for file in ["bake", "terrain", "fetch"].into_iter().chain(single) {
            let path = format!("{file}.toml");
            if single == Some(file) {
                fs::copy(&path, root.join(&path))?;
            } else {
                fs::write(root.join(&path), toml::to_string(&p.asked.files[file])?)?
            }
            files[file] = json!(posix(&dir.join(path)));
        }
        let regional = body.get("mask").is_some();
        for (folder, key, doc) in p.entries.iter().filter(|_| !regional) {
            let rel = Path::new(folder).join(format!("{key}.toml"));
            let target = root.join("areas").join(&rel);
            fs::create_dir_all(target.parent().unwrap())?;
            if world {
                fs::write(target, toml::to_string(doc)?)?;
            } else {
                fs::copy(&rel, target)?;
            }
        }
        let mut commands = String::new();
        let mut steps = vec![];
        if regional {
            fs::copy("world.toml", root.join("world.toml"))?;
            files["world"] = json!(posix(&dir.join("world.toml")));
            let argv = region_args(&p, &dir, &api.data, body["again"] == true);
            commands.push_str("World selection saved in run.json");
            steps.push(
                json!({"step":"world","area":p.entries[0].1,"folder":"selection","command":commands,
                "argv":argv,"state":"waiting","outputs":[],"reports":[],"tail":[]}),
            );
        }
        for step in STEPS
            .into_iter()
            .chain(ALONE)
            .filter(|k| p.steps.iter().any(|s| s == k))
        {
            let mut refs = vec![];
            if world && step == "bake" {
                let (_, key, doc) = &p.entries[0];
                for (index, tile) in doc["tiles"].as_array().unwrap().iter().enumerate() {
                    let folder = format!("tile-{index}");
                    let path = root.join("areas").join(&folder);
                    fs::create_dir_all(&path)?;
                    fs::write(
                        path.join(format!("{key}.toml")),
                        toml::to_string(&json!({"name":key,"tiles":[tile]}))?,
                    )?;
                    refs.push((folder, key.as_str(), Some(tile)));
                }
            } else if alone(step).is_some() {
                refs.push((String::new(), "", None))
            } else {
                refs.extend(
                    p.entries
                        .iter()
                        .map(|(f, k, _)| (f.clone(), k.as_str(), None)),
                );
            }
            for (folder, key, tile) in refs {
                let argv = step_args(&p, &dir, &api.data, step, key, &folder);
                let command = format!(
                    "terrabake {}",
                    argv.iter()
                        .map(|s| if s.contains(' ') {
                            format!("\"{s}\"")
                        } else {
                            s.clone()
                        })
                        .collect::<Vec<_>>()
                        .join(" ")
                );
                commands.push_str(&command);
                commands.push('\n');
                steps.push(json!({"tile":tile,"step":step,"area":key,"folder":folder,"command":command,"argv":argv,"state":"waiting","started":null,"ended":null,"seconds":null,"exit_code":null,"outputs":[],"reports":[],"tail":[]}));
            }
        }
        fs::write(root.join("commands.txt"), commands)?;
        fs::write(root.join("log.txt"), [])?;
        let mut request = body.clone();
        if world {
            request["areas"] = json!([{"key":p.entries[0].1,"folder":"selection"}]);
            request["steps"] = json!(p.steps);
        }
        let r = json!({"name":name,"state":"waiting","asked":web::now(),"started":null,"ended":null,"tool":format!("terrabake-native {}",env!("CARGO_PKG_VERSION")),"request":request,"settings_files":files,"baked_dir":posix(&p.baked),"steps":steps});
        save(root, &r)?;
        web::publish(stage, &dir)?;
        let cancel = Arc::new(AtomicBool::new(false));
        self.tokens
            .lock()
            .unwrap()
            .insert(name.clone(), cancel.clone());
        self.send
            .send(Task {
                folder: dir,
                data: api.data.clone(),
                record: r.clone(),
                cancel,
            })
            .map_err(|_| anyhow::anyhow!("runner closed"))?;
        let mut result = r;
        result["run"] = json!(name);
        Ok(result)
    }
}
/// The arguments of the bake of a region of the world, whose settings files are in the run's
/// folder `dir`.
fn region_args(p: &preview::Prepared, dir: &Path, data: &Path, again: bool) -> Vec<String> {
    let mut argv = vec![
        "world".to_owned(),
        "--data-dir".into(),
        posix(data),
        "--baked-dir".into(),
        posix(&p.baked),
        "--world".into(),
        posix(&dir.join("world.toml")),
        "--settings".into(),
        posix(&dir.join("bake.toml")),
        "--fetch-settings".into(),
        posix(&dir.join("fetch.toml")),
    ];
    argv.extend(config::option_args(&p.asked.options, "fetch"));
    argv.extend(config::option_args(&p.asked.options, "bake"));
    if again {
        argv.push("--again".into());
    }
    argv
}
/// The arguments of one step over the area `key`, whose file is in the folder `folder` of the
/// run's `areas`.
fn step_args(
    p: &preview::Prepared,
    dir: &Path,
    data: &Path,
    step: &str,
    key: &str,
    folder: &str,
) -> Vec<String> {
    let mut argv = vec![step.to_owned()];
    if alone(step).is_none() {
        argv.extend([
            key.to_owned(),
            "--areas-dir".into(),
            posix(&dir.join("areas").join(folder)),
        ])
    }
    argv.extend(["--data-dir".into(), posix(data)]);
    let mut file =
        |flag: &str, k: &str| argv.extend([flag.to_owned(), posix(&dir.join(format!("{k}.toml")))]);
    file(
        "--settings",
        match step {
            "fetch" => "fetch",
            "fetch-terrain" | "bake-terrain" => "terrain",
            _ => alone(step).unwrap_or("bake"),
        },
    );
    if matches!(step, "fetch" | "fetch-terrain" | "bake-terrain") {
        file("--bake-settings", "bake")
    }
    if step == "fetch-terrain" || alone(step).is_some() {
        file("--fetch-settings", "fetch")
    }
    if step == "join" {
        file("--terrain-settings", "terrain")
    }
    if !step.starts_with("fetch") {
        argv.extend(["--baked-dir".into(), posix(&p.baked)])
    }
    argv.extend(config::option_args(&p.asked.options, step));
    argv
}
impl Task {
    fn work(&mut self) -> Result<()> {
        let mut log = fs::OpenOptions::new()
            .append(true)
            .open(self.folder.join("log.txt"))?;
        self.record["state"] = json!("running");
        self.record["started"] = json!(web::now());
        for i in 0..self.record["steps"].as_array().unwrap().len() {
            check(&self.cancel)?;
            let baked = PathBuf::from(string(&self.record["baked_dir"])?);
            let replace = self.record["request"]["replace"] == true;
            let step = &mut self.record["steps"][i];
            step["state"] = json!("running");
            step["started"] = json!(web::now());
            if !replace && step["tile"].is_array() {
                let tile = serde_json::from_value(step["tile"].clone())?;
                ensure!(
                    !world_grid::city(&baked, tile).exists(),
                    "tile published while queued, confirm replacement"
                );
            }
            let argv: Vec<String> = serde_json::from_value(step["argv"].clone())?;
            writeln!(log, "$ {}", string(&step["command"])?)?;
            save(&self.folder, &self.record)?;
            let clock = Instant::now();
            let start = SystemTime::now();
            let res = Args::read(std::iter::once("terrabake".to_owned()).chain(argv))
                .map_err(|e| anyhow::anyhow!(e.to_string()))
                .and_then(|a| {
                    if a.command != "world" {
                        return run(&a, &self.cancel);
                    }
                    let request = self.record["request"].clone();
                    let done = pool(a.threads())?.install(|| {
                        world::regions::bake(&a, &request, &self.cancel, |status| {
                            self.record["progress"] = status;
                            save(&self.folder, &self.record)
                        })
                    })?;
                    self.record["progress"] = done.clone();
                    output(done)
                });
            let time = clock.elapsed().as_secs_f64();
            let ok = res.is_ok();
            let code = i32::from(!ok);
            let body = match res {
                Ok(v) => String::from_utf8_lossy(&v).into_owned(),
                Err(e) => format!("{e:#}"),
            };
            writeln!(log, "{body}\n[exit {code} after {time:.1} s]")?;
            let step = &mut self.record["steps"][i];
            let state = if ok {
                "done"
            } else if self.cancel.load(Ordering::Relaxed) {
                "stopped"
            } else {
                "failed"
            };
            step["ended"] = json!(web::now());
            step["state"] = json!(state);
            step["exit_code"] = json!(code);
            step["seconds"] = json!(analysis::round(time, 1));
            if step["step"] == "world" {
                let published = self.record["progress"]["published"]
                    .as_object()
                    .into_iter()
                    .flat_map(|m| m.keys())
                    .map(|k| posix(&baked.join("grid").join(k)))
                    .collect::<Vec<_>>();
                self.record["steps"][i]["outputs"] = json!(published);
            } else if step["tile"].is_array() {
                if ok {
                    let tile = serde_json::from_value(step["tile"].clone())?;
                    let target = world_grid::city(&baked, tile);
                    ensure!(target.is_file(), "tile was not published");
                    step["outputs"] = json!([posix(target.parent().unwrap())]);
                    let report = self.folder.join("reports").join(format!("tile-{i}.json"));
                    fs::create_dir_all(report.parent().unwrap())?;
                    fs::copy(
                        baked
                            .join("grid")
                            .join(format!("{}.report.json", string(&step["area"])?)),
                        &report,
                    )?;
                    step["reports"] = json!([posix(&report)]);
                }
            } else {
                collect(&self.data, &self.folder, &baked, step, start)?;
            }
            if !ok {
                self.record["steps"][i]["tail"] = json!(
                    body.lines()
                        .rev()
                        .take(20)
                        .collect::<Vec<_>>()
                        .into_iter()
                        .rev()
                        .collect::<Vec<_>>()
                );
                bail!("{body}")
            }
            save(&self.folder, &self.record)?;
        }
        Ok(())
    }
}
fn collect(data: &Path, dir: &Path, baked: &Path, r: &mut Value, start: SystemTime) -> Result<()> {
    let step = string(&r["step"])?;
    let key = r["area"].as_str().unwrap();
    let mut files = vec![];
    if step.starts_with("fetch") {
        let root = match step {
            "fetch" => data.join("raw").join(key),
            "fetch-terrain" => data.join("raw").join(key).join("terrain"),
            _ => data.join(alone(step).context("unknown fetch")?),
        };
        files.extend(paths(&root).iter().map(|p| p.join("manifest.json")))
    } else {
        for f in ["set.json", "report.json", "terrain.report.json"] {
            files.push(baked.join(key).join(f))
        }
        for f in [
            "city.parquet",
            "terrain.parquet",
            "report.json",
            "terrain.report.json",
        ] {
            files.push(baked.join(format!("{key}.{f}")))
        }
        files.push(baked.join("grid").join(format!("{key}.report.json")));
        for d in paths(&baked.join("grid")) {
            if d.is_dir() {
                files.push(d.join("terrain.report.json"))
            }
        }
    }
    let mut outputs = BTreeSet::new();
    let mut reports = vec![];
    for p in files {
        if !p.is_file() || p.metadata()?.modified()? + std::time::Duration::from_millis(500) < start
        {
            continue;
        }
        let f = p.file_name().unwrap().to_string_lossy();
        if f == "set.json" || f.ends_with(".parquet") {
            outputs.insert(posix(&p));
        }
        if f == "manifest.json" || f.ends_with("report.json") {
            let target = dir.join("reports").join(step).join(&p);
            fs::create_dir_all(target.parent().unwrap())?;
            fs::copy(&p, &target)?;
            reports.push(posix(&target));
            if f == "manifest.json" {
                outputs.insert(posix(p.parent().unwrap()));
            }
            if p.starts_with(baked.join("grid")) {
                for strip in paths(&baked.join("grid")) {
                    if strip.is_dir() {
                        outputs.insert(posix(&strip));
                    }
                }
            }
        }
    }
    r["outputs"] = json!(outputs);
    r["reports"] = json!(reports);
    Ok(())
}

/// Every step, and the bake of a region, with every option the settings description lists set
/// to another value than its default: no flag is refused, and each option is among them.
#[test]
fn no_step_is_refused_for_a_flag() -> Result<()> {
    let described = config::SCHEMA["options"].as_object().unwrap();
    let mut options = json!({ALONE[0]: {"force": true}, ALONE[1]: {"force": true}});
    for (step, fields) in described {
        for f in fields.as_array().unwrap() {
            let value = match string(&f["kind"])? {
                "bool" => json!(true),
                "whole" => json!(3),
                "number" => json!(2500.),
                "text" => json!("elsewhere"),
                "names" => f["choices"].clone(),
                kind => bail!("no value for the kind {kind}"),
            };
            options[step][string(&f["name"])?] = value;
        }
    }
    let p = preview::Prepared {
        asked: config::resolve(Path::new("data"), &json!({"options": options}), false)?,
        baked: "data/baked".into(),
        entries: vec![],
        steps: vec![],
    };
    let (dir, data) = (Path::new("data/runs/r"), Path::new("data"));
    let read = |argv: Vec<String>, steps: &[&str]| -> Result<()> {
        for f in steps.iter().flat_map(|k| described[*k].as_array().unwrap()) {
            let flag = string(&f["flag"])?;
            ensure!(argv.iter().any(|a| a == flag), "{argv:?} lacks {flag}");
        }
        let given = std::iter::once("terrabake".to_owned()).chain(argv.clone());
        Args::read(given).with_context(|| format!("{argv:?}"))?;
        Ok(())
    };
    for step in STEPS {
        read(step_args(&p, dir, data, step, "demo", "areas"), &[step])?;
    }
    for step in ALONE {
        let argv = step_args(&p, dir, data, step, "", "");
        assert_eq!(argv.last().map(String::as_str), Some("--force"));
        read(argv, &[])?;
    }
    read(region_args(&p, dir, data, true), &["fetch", "bake"])
}
