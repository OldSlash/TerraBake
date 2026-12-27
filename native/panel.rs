//! Loopback-only static viewer and bake API. All worker execution is native.
use super::*;
use std::{
    io::{Read, Seek, Write},
    time::Duration,
};
use tiny_http::{Header, Request, Response, Server};
use web::string;
mod config;
mod jobs;
mod preview;
mod world_grid;
pub const STEPS: [&str; 5] = ["fetch", "fetch-terrain", "bake", "bake-terrain", "join"];
/// The steps that run alone and take no area. What follows `fetch-` names the settings file of each and
/// its folder under the data folder.
const ALONE: [&str; 2] = ["fetch-basemap", "fetch-towns"];
fn alone(step: &str) -> Option<&str> {
    ALONE.contains(&step).then(|| &step["fetch-".len()..])
}
const LIMIT: usize = 2_000_000;
struct Api {
    data: PathBuf,
    folders: Vec<PathBuf>,
    jobs: jobs::Queue,
    towns: towns::Kept,
}
fn valid(s: &str) -> Result<()> {
    ensure!(
        !s.is_empty()
            && !s.starts_with('-')
            && s.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'),
        refusal(Cause::Name {}, "invalid name")
    );
    Ok(())
}
/// The refusal of a request no page of the project makes.
fn odd(said: impl Into<String>) -> Refusal {
    refusal(Cause::Request {}, said)
}
fn only(v: &Value, keys: &[&str]) -> Result<()> {
    for k in v
        .as_object()
        .with_context(|| odd("expected JSON object"))?
        .keys()
    {
        ensure!(
            keys.contains(&k.as_str()),
            odd(format!("unknown field {k}"))
        )
    }
    Ok(())
}
/// What an answer holds in the place of an area, a preset or a fetch that cannot be used.
fn told(e: &anyhow::Error) -> Value {
    refusal::answer(e).1
}
fn posix(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}
fn under(base: &Path, p: &Path) -> Result<PathBuf> {
    let folder = posix(base);
    let said = format!("path must lie under {folder}");
    ensure!(
        p.starts_with(base) && p != base && !p.is_absolute(),
        refusal(Cause::FolderOutside { folder }, said).at(403)
    );
    let bad = |said: &str| refusal(Cause::Path {}, said).at(403);
    let mut out = PathBuf::new();
    for c in p.components() {
        let std::path::Component::Normal(k) = c else {
            bail!(bad("invalid path"))
        };
        let part = k.to_string_lossy();
        ensure!(
            !part.contains(':') && !part.ends_with(['.', ' ']),
            bad("invalid path")
        );
        out.push(k);
        ensure!(!out.is_symlink(), bad("symlinks forbidden"));
        if out.exists() {
            let path = out.canonicalize()?;
            ensure!(
                path.starts_with(Path::new(".").canonicalize()?),
                bad("outside served root")
            )
        }
    }
    Ok(out)
}
fn paths(p: &Path) -> Vec<PathBuf> {
    let mut items = fs::read_dir(p)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok().map(|x| x.path()))
        .filter(|f| !f.is_symlink())
        .collect::<Vec<_>>();
    items.sort();
    items
}
fn atomic(path: &Path, b: &[u8]) -> Result<()> {
    let d = path.parent().context("missing directory")?;
    fs::create_dir_all(d)?;
    let mut t = tempfile::NamedTempFile::new_in(d)?;
    t.write_all(b)?;
    // A concurrent reader or virus scanner can briefly hold the old name
    // without delete sharing. Retry the same temp file, never truncate it.
    for attempt in 0..=6 {
        match t.persist(path) {
            Ok(_) => break,
            Err(e) if attempt < 6 && matches!(e.error.raw_os_error(), Some(5 | 32 | 33)) => {
                t = e.file;
                std::thread::sleep(Duration::from_millis(5 << attempt));
            }
            Err(e) => return Err(e.into()),
        }
    }
    Ok(())
}
impl Api {
    fn folders(&self) -> Value {
        json!(self.folders.iter().enumerate().map(|(i,p)|json!({"index":i,"path":posix(p),"writable":under(&self.data,p).is_ok()})).collect::<Vec<_>>())
    }
    fn info(&self) -> Value {
        json!({"tool":"terrabake","version":env!("CARGO_PKG_VERSION"),"server":"terrabake serve","data_dir":posix(&self.data),"baked_dir":posix(&self.data.join("baked")),"area_folders":self.folders(),"settings_files":{"bake":"bake.toml","fetch":"fetch.toml","terrain":"terrain.toml","basemap":"basemap.toml","towns":"towns.toml"},"steps":STEPS,"basemap_step":ALONE[0],"towns_step":ALONE[1],"world_size_m":world_grid::size().ok(),"world_edges":world_grid::EDGES})
    }
    fn basemap(&self) -> Result<Value> {
        let mut out = json!({"basemap":null,"settings":null});
        match read_toml(Path::new("basemap.toml")) {
            Ok(s) => out["settings"] = s,
            Err(e) => out["settings_error"] = told(&e),
        }
        let mut latest = String::new();
        for dir in paths(&self.data.join("basemap")) {
            if dir.file_name().unwrap().to_string_lossy().starts_with('.') {
                continue;
            }
            let Ok(m) = pipeline::read_json(&dir.join("manifest.json")) else {
                continue;
            };
            let Some(files) = m["files"].as_array().filter(|v| !v.is_empty()) else {
                continue;
            };
            let Some(at) = m["fetched_at"].as_str() else {
                continue;
            };
            if at < latest.as_str() {
                continue;
            }
            let mut scales = vec![];
            let mut ok = true;
            for scale in ["50m", "10m"] {
                let mut v = json!({"scale":scale,"files":{}});
                let mut size = 0;
                for t in files.iter().filter(|f| f["scale"] == scale) {
                    let p = dir.join(web::leaf(string(&t["name"])?)?);
                    let n = t["bytes"].as_u64().unwrap_or(0);
                    if p.metadata().map(|m| m.len()).ok() != Some(n) {
                        ok = false;
                        break;
                    }
                    size += n;
                    v["files"][string(&t["kind"])?] = json!(posix(&p))
                }
                if size > 0 {
                    v["bytes"] = json!(size);
                    scales.push(v)
                }
            }
            if ok && !scales.is_empty() {
                latest = at.into();
                out["basemap"] = json!({"folder":posix(&dir),"source":m["source"],"version":m["version"],"fetched_at":at,"scales":scales})
            }
        }
        Ok(out)
    }
    fn area(&self, i: usize, key: &str, method: &str, body: &Value) -> Result<Value> {
        let unknown = || refusal(Cause::AreaFolder {}, "unknown area folder").at(404);
        let folder = self.folders.get(i).with_context(unknown)?;
        valid(key)?;
        let writable = under(&self.data, folder).is_ok();
        let path = under(folder, &folder.join(format!("{key}.toml")))?;
        if method != "GET" {
            ensure!(
                writable,
                refusal(Cause::AreaReadOnly {}, "area folder is read only").at(403)
            );
        }
        if method == "PUT" {
            only(body, &["name", "box", "anchor", "size_m", "polygon"])?;
            areas::normalize(body)?;
            atomic(&path, toml::to_string(body)?.as_bytes())?;
        }
        let area = key.to_owned();
        ensure!(
            path.is_file(),
            refusal(Cause::AreaMissing { area }, format!("unknown area {key}")).at(404)
        );
        if method == "DELETE" {
            fs::remove_file(&path)?;
            return Ok(json!({"removed":posix(&path)}));
        }
        let mut out = json!({"folder":posix(folder),"index":i,"key":key,"writable":writable});
        let result = (|| -> Result<()> {
            out["file"] = read_toml(&path)?;
            let a = areas::normalize(&out["file"])?;
            let info = areas::preview(&a, &settings::shipped()?)?;
            for k in ["name", "anchor", "size_m", "box"] {
                out[k] = info[k].clone()
            }
            Ok(())
        })();
        if let Err(e) = result {
            out["error"] = told(&e)
        }
        Ok(out)
    }
    /// What the viewer keeps on this computer, its language: with `body` written first. A file that
    /// cannot be read, or holds something else, keeps nothing.
    fn viewer(&self, body: Option<&Value>) -> Result<Value> {
        let path = under(&self.data, &self.data.join("viewer.json"))?;
        let code = |v: &Value| {
            v["language"]
                .as_str()
                .filter(|s| {
                    (2..=16).contains(&s.len())
                        && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                })
                .map(str::to_owned)
        };
        if let Some(body) = body {
            only(body, &["language"])?;
            let language = code(body)
                .with_context(|| refusal(Cause::ViewerLanguage {}, "invalid language code"))?;
            let kept = json!({"language":language});
            atomic(&path, format!("{kept:#}\n").as_bytes())?;
        }
        let kept = pipeline::read_json(&path).unwrap_or_default();
        Ok(json!({"language":code(&kept)}))
    }
    fn route(&self, method: &str, url: &str, body: &Value) -> Result<Value> {
        let (path, query) = url.split_once('?').unwrap_or((url, ""));
        let parts = path
            .trim_matches('/')
            .split('/')
            .skip(1)
            .collect::<Vec<_>>();
        match (method, parts.as_slice()) {
            ("GET", ["info"]) => Ok(self.info()),
            ("GET", ["viewer"]) => self.viewer(None),
            ("PUT", ["viewer"]) => self.viewer(Some(body)),
            ("GET", ["settings"]) => config::describe(),
            ("GET", ["basemap"]) => self.basemap(),
            ("GET", ["towns"]) => {
                let asked =
                    url::form_urlencoded::parse(query.as_bytes()).collect::<HashMap<_, _>>();
                let countries = asked
                    .get("countries")
                    .map(|c| c.split(',').collect::<Vec<_>>());
                let name = asked.get("name").map(AsRef::as_ref);
                Ok(self
                    .towns
                    .answer(&self.data, name, &countries.unwrap_or_default()))
            }
            ("GET", ["areas"]) => {
                let mut entries = vec![];
                for (i, folder) in self.folders.iter().enumerate() {
                    for path in paths(folder) {
                        if path.extension().is_some_and(|v| v == "toml")
                            && let Some(k) = path.file_stem().and_then(|p| p.to_str())
                            && let Ok(a) = self.area(i, k, "GET", body)
                        {
                            entries.push(a)
                        }
                    }
                }
                Ok(json!({"folders":self.folders(),"areas":entries}))
            }
            ("GET" | "PUT" | "DELETE", ["areas", i, key]) => {
                self.area(i.parse().unwrap_or(usize::MAX), key, method, body)
            }
            ("GET", ["presets"]) => {
                let mut presets = vec![];
                for p in paths(&self.data.join("presets")) {
                    if p.extension().is_some_and(|e| e == "toml")
                        && let Some(k) = p.file_stem().and_then(|s| s.to_str())
                        && valid(k).is_ok()
                    {
                        presets.push(
                            config::preset(&self.data, k)
                                .unwrap_or_else(|e| json!({"name":k,"error":told(&e)})),
                        )
                    }
                }
                Ok(json!({"presets":presets}))
            }
            ("GET", ["presets", k]) => config::preset(&self.data, k),
            ("PUT", ["presets", k]) => config::put_preset(&self.data, k, body),
            ("DELETE", ["presets", k]) => {
                let p = config::preset_path(&self.data, k)?;
                ensure!(p.is_file(), config::no_preset(k));
                fs::remove_file(p)?;
                Ok(json!({"removed":k}))
            }
            ("POST", ["world", "grid"]) => world_grid::viewport(self, body),
            ("POST", ["check"]) => preview::check_run(self, body),
            ("POST", ["runs"]) => self.jobs.submit(self, body),
            ("GET", ["runs"]) => Ok(self.jobs.list()),
            ("GET", ["runs", name]) => self.jobs.get(name),
            ("GET", ["runs", name, "log"]) => self.jobs.log(
                name,
                url::form_urlencoded::parse(query.as_bytes())
                    .find(|(k, _)| k == "from")
                    .and_then(|(_, v)| v.parse().ok())
                    .unwrap_or(0),
            ),
            ("POST", ["runs", name, "stop"]) => self.jobs.stop(name),
            _ => bail!(missing("unknown API")),
        }
    }
    fn http(&self, r: &mut Request, port: u16) -> Result<Answer> {
        let get = matches!(r.method().as_str(), "GET" | "HEAD");
        let header = |key: &'static str| {
            r.headers()
                .iter()
                .find(|h| h.field.equiv(key))
                .map(|h| h.value.as_str())
                .unwrap_or("")
        };
        let allowed = |s: &str| {
            ["localhost", "127.0.0.1", "[::1]"]
                .iter()
                .any(|h| s == format!("{h}:{port}") || port == 80 && s == *h)
        };
        let forbidden = |said: &str| refusal(Cause::Forbidden {}, said).at(403);
        ensure!(
            allowed(&header("Host").to_lowercase()),
            forbidden("invalid Host")
        );
        if !get {
            ensure!(
                header("Origin")
                    .strip_prefix("http://")
                    .is_some_and(allowed)
                    && header("Content-Type")
                        .split(';')
                        .next()
                        .unwrap()
                        .trim()
                        .eq_ignore_ascii_case("application/json"),
                forbidden("expected same-origin JSON")
            )
        }
        let url = r.url().to_owned();
        let method = r.method().as_str().to_owned();
        ensure!(r.body_length().unwrap_or(0) <= LIMIT, too_large());
        let mut b = vec![];
        if !get {
            r.as_reader().take((LIMIT + 1) as u64).read_to_end(&mut b)?;
        }
        self.respond(&method, &url, &b)
    }
    fn respond(&self, method: &str, url: &str, b: &[u8]) -> Result<Answer> {
        let get = matches!(method, "GET" | "HEAD");
        ensure!(b.len() <= LIMIT, too_large());
        let path = url.split('?').next().unwrap();
        if path == "/api" || path.starts_with("/api/") {
            let body = if b.is_empty() {
                json!({})
            } else {
                serde_json::from_slice(b).with_context(|| odd("expected JSON"))?
            };
            let result = self.route(if get { "GET" } else { method }, url, &body);
            // the page gets a code: what is wrong in words stands in the console alone
            if let Err(e) = &result {
                eprintln!("terrabake serve: {method} {path}: {e:#}");
            }
            return Ok(Answer::Json(result?));
        }
        ensure!(get, missing("unknown route"));
        let name = if matches!(path, "/" | "/viewer" | "/viewer/") {
            "viewer/index.html".into()
        } else {
            url::form_urlencoded::parse(path.trim_start_matches('/').as_bytes())
                .next()
                .with_context(|| missing("file"))?
                .0
                .into_owned()
        };
        let p = under(Path::new(""), Path::new(&name))?;
        ensure!(
            p.starts_with("viewer")
                || p.starts_with(&self.data)
                || self.folders.iter().any(|f| p.starts_with(f))
                || matches!(
                    name.as_str(),
                    "bake.toml"
                        | "terrain.toml"
                        | "fetch.toml"
                        | "basemap.toml"
                        | "towns.toml"
                        | "DATA-LICENSE.md"
                        | "THIRD-PARTY-NOTICES.md"
                ),
            missing("outside served content")
        );
        if p.is_dir() && p.starts_with(&self.data) {
            let mut listing = String::new();
            for path in paths(&p) {
                let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                    continue;
                };
                if name.starts_with('.') || under(&self.data, &path).is_err() {
                    continue;
                }
                let encoded = url::form_urlencoded::byte_serialize(name.as_bytes())
                    .collect::<String>()
                    .replace('+', "%20");
                let suffix = if path.is_dir() { "/" } else { "" };
                listing.push_str(&format!(
                    "<a href=\"{encoded}{suffix}\">{encoded}{suffix}</a>\n"
                ));
            }
            return Ok(Answer::Listing(listing));
        }
        ensure!(p.is_file(), missing("no file"));
        let mime = match p.extension().and_then(|s| s.to_str()).unwrap_or("") {
            "js" | "mjs" => "text/javascript",
            "wasm" => "application/wasm",
            "html" => "text/html; charset=utf-8",
            "css" => "text/css",
            "svg" => "image/svg+xml",
            "json" | "geojson" => "application/json",
            "png" => "image/png",
            "webp" => "image/webp",
            "toml" | "txt" | "md" | "tsv" => "text/plain; charset=utf-8",
            _ => "application/octet-stream",
        };
        Ok(Answer::File(fs::File::open(p)?, mime))
    }
}
enum Answer {
    Listing(String),
    Json(Value),
    File(fs::File, &'static str),
}
fn reply(req: Request, result: Result<Answer>) {
    let content = |s: &str| Header::from_bytes("Content-Type", s).unwrap();
    let cache = Header::from_bytes("Cache-Control", "no-store").unwrap();
    let (status, v) = match result {
        Ok(Answer::Json(v)) => (200, v),
        Ok(Answer::Listing(html)) => {
            let _ = req.respond(
                Response::from_string(html)
                    .with_header(content("text/html; charset=utf-8"))
                    .with_header(cache),
            );
            return;
        }
        Ok(Answer::File(f, mime)) => {
            let _ = req.respond(
                Response::from_file(f)
                    .with_header(content(mime))
                    .with_header(cache),
            );
            return;
        }
        Err(e) => refusal::answer(&e),
    };
    let _ = req.respond(
        Response::from_data(v.to_string())
            .with_status_code(status)
            .with_header(content("application/json; charset=utf-8"))
            .with_header(cache),
    );
}
pub fn serve(args: &Args, cancel: &AtomicBool) -> Result<Vec<u8>> {
    let bind = if args.bind == "localhost" {
        "127.0.0.1"
    } else {
        args.bind.trim_matches(['[', ']'])
    };
    let ip = bind.parse::<std::net::IpAddr>()?;
    ensure!(ip.is_loopback(), "loopback only");
    let relative = |p: &Path| -> Result<PathBuf> {
        let path = if p.is_absolute() {
            p.canonicalize()?
                .strip_prefix(Path::new(".").canonicalize()?)?
                .to_owned()
        } else {
            p.to_owned()
        };
        under(Path::new(""), &path)
    };
    let data = relative(&args.data_dir)?;
    fs::create_dir_all(under(&data, &data.join("baked"))?)?;
    let folders = if args.areas_dir.is_empty() {
        vec![PathBuf::from("areas"), data.join("areas-extra")]
    } else {
        args.areas_dir
            .iter()
            .map(|p| relative(p))
            .collect::<Result<Vec<_>>>()?
    };
    let server = Server::http((ip, args.port)).map_err(|e| anyhow::anyhow!(e.to_string()))?;
    let addr = server.server_addr().to_ip().context("missing port")?;
    let (jobs, thread) = jobs::Queue::new(&data)?;
    let api = Api {
        data,
        folders,
        jobs,
        towns: Default::default(),
    };
    let result = (|| -> Result<()> {
        println!("terrabake serve: http://{addr}/viewer/index.html");
        std::io::stdout().flush()?;
        while !cancel.load(Ordering::Relaxed) {
            if let Some(mut req) = server.recv_timeout(Duration::from_millis(100))? {
                let response = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    api.http(&mut req, addr.port())
                }))
                .unwrap_or_else(|_| Err(broken()));
                reply(req, response);
            }
        }
        Ok(())
    })();
    api.jobs.stop_all();
    drop(api);
    let _ = thread.join();
    result?;
    check(cancel)?;
    Ok(vec![])
}

fn missing(said: &str) -> Refusal {
    refusal(Cause::Missing {}, said).at(404)
}
fn too_large() -> Refusal {
    refusal(Cause::TooLarge {}, "request too large").at(413)
}
/// The answer to a request that ended the code that worked on it.
fn broken() -> anyhow::Error {
    let reason = "request failed".to_owned();
    refusal(Cause::Internal { reason }, "request failed")
        .at(500)
        .into()
}

/// Direct adapter for the desktop webview. No listening socket or browser process.
pub struct DesktopPanel {
    api: Option<Api>,
    worker: Option<std::thread::JoinHandle<()>>,
}

impl DesktopPanel {
    pub fn open() -> Result<Self> {
        let data = under(Path::new(""), Path::new("data"))?;
        fs::create_dir_all(under(&data, &data.join("baked"))?)?;
        let folders = vec![PathBuf::from("areas"), data.join("areas-extra")];
        let (jobs, worker) = jobs::Queue::new(&data)?;
        Ok(Self {
            api: Some(Api {
                data,
                folders,
                jobs,
                towns: Default::default(),
            }),
            worker: Some(worker),
        })
    }

    pub fn request(&self, method: &str, url: &str, body: &[u8]) -> (u16, &'static str, Vec<u8>) {
        let (code, mime, bytes, _) = self.request_part(method, url, body, None);
        (code, mime, bytes)
    }

    /// The same of a part of a file, `range` its first byte and the last one asked for: 206, and
    /// the text of the answer's `Content-Range`. What is no file is given whole.
    pub fn request_part(
        &self,
        method: &str,
        url: &str,
        body: &[u8],
        range: Option<(u64, u64)>,
    ) -> (u16, &'static str, Vec<u8>, Option<String>) {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            self.api.as_ref().unwrap().respond(method, url, body)
        }))
        .unwrap_or_else(|_| Err(broken()));
        let (code, value) = match result {
            Ok(Answer::Json(value)) => (200, value),
            Ok(Answer::Listing(s)) => {
                return (200, "text/html; charset=utf-8", s.into_bytes(), None);
            }
            Ok(Answer::File(f, mime)) => {
                if method == "HEAD" {
                    return (200, mime, vec![], None);
                }
                match read_part(f, range) {
                    Ok((bytes, None)) => return (200, mime, bytes, None),
                    Ok((bytes, part)) => return (206, mime, bytes, part),
                    Err(e) => refusal::answer(&e.into()),
                }
            }
            Err(e) => refusal::answer(&e),
        };
        (
            code,
            "application/json; charset=utf-8",
            value.to_string().into_bytes(),
            None,
        )
    }
}

/// The bytes of a file, or those from one to another and which they are; a range that begins
/// behind its end is passed over.
fn read_part(
    mut f: fs::File,
    range: Option<(u64, u64)>,
) -> std::io::Result<(Vec<u8>, Option<String>)> {
    let mut bytes = Vec::new();
    let size = f.metadata()?.len();
    let Some((from, to)) = range.filter(|&(from, to)| from <= to && from < size) else {
        f.read_to_end(&mut bytes)?;
        return Ok((bytes, None));
    };
    let to = to.min(size - 1);
    f.seek(std::io::SeekFrom::Start(from))?;
    f.take(to - from + 1).read_to_end(&mut bytes)?;
    Ok((bytes, Some(format!("bytes {from}-{to}/{size}"))))
}
impl Drop for DesktopPanel {
    fn drop(&mut self) {
        if let Some(api) = self.api.take() {
            api.jobs.stop_all();
        }
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_of_a_file_says_which_it_is() {
        let folder = tempfile::tempdir().expect("a folder");
        let path = folder.path().join("map.glb");
        fs::write(&path, [0, 1, 2, 3, 4, 5]).expect("a file");
        let part = |range| read_part(fs::File::open(&path).expect("the file"), range).expect("it");
        let said = |text: &str| Some(text.to_owned());
        assert_eq!(part(None), (vec![0, 1, 2, 3, 4, 5], None));
        assert_eq!(part(Some((1, 3))), (vec![1, 2, 3], said("bytes 1-3/6")));
        assert_eq!(part(Some((4, 99))), (vec![4, 5], said("bytes 4-5/6")));
        assert_eq!(part(Some((6, 9))).1, None);
        assert_eq!(part(Some((3, 2))).0.len(), 6);
    }
}
