//! Shared HTTP policy and publication of complete download directories.
use super::*;
use reqwest::Client;
use sha2::{Digest, Sha256};
use std::{
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering::Relaxed},
    },
    time::{Duration, Instant},
};
/// Canonicalize international domain names using the Windows system tables.
/// Leave the path, query and fragment to the URL parser.
pub fn request_url(raw: &str) -> Result<url::Url> {
    #[cfg(windows)]
    if !raw.is_ascii()
        && let Some((scheme, rest)) = raw.split_once("://")
    {
        let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
        let authority = &rest[..end];
        let host_port = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
        let host = host_port.split(':').next().unwrap_or_default();
        if !host.is_ascii() {
            #[link(name = "normaliz")]
            unsafe extern "system" {
                fn IdnToAscii(
                    flags: u32,
                    source: *const u16,
                    n: i32,
                    target: *mut u16,
                    size: i32,
                ) -> i32;
            }
            let src = host.encode_utf16().collect::<Vec<_>>();
            let mut buf = [0u16; 256];
            // SAFETY: the input length excludes any terminator. The fixed
            // output buffer has room for a fully qualified DNS name.
            let n = unsafe {
                IdnToAscii(
                    0,
                    src.as_ptr(),
                    src.len().try_into()?,
                    buf.as_mut_ptr(),
                    buf.len() as i32,
                )
            };
            ensure!(n > 0, "invalid international host");
            let ascii = String::from_utf16(&buf[..n as usize])?;
            let offset = authority.len() - host_port.len();
            return Ok(url::Url::parse(&format!(
                "{scheme}://{}{}{}",
                &rest[..offset],
                ascii,
                &rest[offset + host.len()..]
            ))?);
        }
    }
    Ok(url::Url::parse(raw)?)
}

#[cfg(all(windows, test))]
#[test]
fn international_host_and_path() -> Result<()> {
    let u = request_url("https://bücher.example:8000/東京?x=1")?;
    assert_eq!(u.host_str(), Some("xn--bcher-kva.example"));
    assert_eq!(u.path(), "/%E6%9D%B1%E4%BA%AC");
    assert_eq!(u.port(), Some(8000));
    Ok(())
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}
pub fn sha(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
pub fn hash(path: &Path) -> Result<String> {
    let mut h = Sha256::new();
    std::io::copy(&mut fs::File::open(path)?, &mut h)?;
    Ok(format!("{:x}", h.finalize()))
}
pub fn leaf(s: &str) -> Result<&str> {
    ensure!(
        !s.is_empty()
            && !s.starts_with('.')
            && !s.ends_with('.')
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)),
        "invalid file name {s}"
    );
    Ok(s)
}
/// Hold `.<name>.lock` beside `dest` exclusively, `name` being the last part of `dest`. The
/// operating system drops the lock when the process ends, however it ends.
pub fn hold(dest: &Path) -> Result<(PathBuf, fs::File)> {
    let root = dest.parent().context("missing parent")?;
    let name = dest
        .file_name()
        .and_then(|s| s.to_str())
        .context("invalid staging name")?;
    fs::create_dir_all(root)?;
    let lock = root.join(format!(".{name}.lock"));
    let file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .read(true)
        .open(&lock)
        .with_context(|| format!("another process is writing {}", dest.display()))?;
    fs2::FileExt::try_lock_exclusive(&file)
        .with_context(|| format!("another process is writing {}", dest.display()))?;
    Ok((lock, file))
}
fn remove(path: &Path) -> std::io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}
/// A folder staged beside its destination under a name fixed by what it stages,
/// `.<name>.partial`, while this process holds `.<name>.lock`. Holding the lock proves that no
/// live process owns a folder of that name, so a leftover of a stopped run is removed first;
/// a destination a stopped publication moved to `.<name>.old` is put back. The folder (unless
/// published or kept) and the lock file are removed when the value is dropped.
pub struct Staging {
    path: PathBuf,
    old: PathBuf,
    lock: PathBuf,
    _file: fs::File,
    keep: bool,
}
impl Staging {
    pub fn new(dest: &Path) -> Result<Self> {
        let (lock, file) = hold(dest)?;
        let name = dest.file_name().unwrap().to_string_lossy();
        let root = dest.parent().unwrap();
        let path = root.join(format!(".{name}.partial"));
        let old = root.join(format!(".{name}.old"));
        remove(&path)?;
        if fs::symlink_metadata(&old).is_ok() {
            if fs::symlink_metadata(dest).is_err() {
                fs::rename(&old, dest)?
            } else {
                remove(&old)?
            }
        }
        fs::create_dir(&path)?;
        Ok(Self {
            path,
            old,
            lock,
            _file: file,
            keep: false,
        })
    }
    pub fn path(&self) -> &Path {
        &self.path
    }
    /// Leave the staged folder on the disk when this value is dropped.
    pub fn retain(&mut self) {
        self.keep = true
    }
}
impl Drop for Staging {
    fn drop(&mut self) {
        if !self.keep {
            let _ = remove(&self.path);
        }
        let _ = fs::remove_file(&self.lock);
    }
}
pub fn staging(dir: &Path) -> Result<Staging> {
    Staging::new(dir)
}
pub fn publish(mut tmp: Staging, dir: &Path) -> Result<()> {
    let old = tmp.old.clone();
    if dir.exists() {
        ensure!(dir.is_dir() && !dir.is_symlink(), "unexpected destination");
        fs::rename(dir, &old)?
    }
    if let Err(e) = fs::rename(tmp.path(), dir) {
        if old.exists() && fs::rename(&old, dir).is_err() {
            tmp.retain();
            bail!("restore previous data from {} after {e}", old.display())
        }
        return Err(e.into());
    }
    remove(&old)?;
    Ok(())
}
/// Seconds to connect when `timeouts.s3_connect_s` is 0.
pub const CONNECT_S: f64 = 30.;
/// Seconds to wait for the next data of a response when `timeouts.s3_request_s` is 0. The
/// limit is per read, so a long download whose data keeps arriving is not cut.
pub const WAIT_S: f64 = 120.;
fn client(connect: Duration, wait: Duration) -> Result<Client> {
    Ok(Client::builder()
        .user_agent(concat!("citybake-native/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(connect)
        .read_timeout(wait)
        .build()?)
}
pub struct Reply {
    pub bytes: bytes::Bytes,
    pub etag: Value,
    pub modified: Value,
    pub status: u16,
}
/// `[download]` of `fetch.toml`.
#[derive(serde::Deserialize)]
pub struct Download {
    pub footers_at_a_time: usize,
    pub groups_at_a_time: usize,
    pub batch_mib: u64,
    pub sort_memory_mb: u64,
    pub sort_memory_retry_mb: u64,
    pub region: String,
}
/// The settings of the fetch: the built-in values with those of `custom` over them, each
/// checked and refused by its name.
pub fn fetch_settings(custom: &Value) -> Result<Value> {
    let mut cfg: Value = toml::from_str(include_str!("../fetch.toml"))?;
    for (section, obj) in custom.as_object().context("invalid fetch settings")? {
        ensure!(cfg[section].is_object(), "unknown section {section}");
        for (k, v) in obj.as_object().context("invalid fetch section")? {
            ensure!(!cfg[section][k].is_null(), "unknown fetch setting {k}");
            cfg[section][k] = v.clone()
        }
    }
    let r = &cfg["retries"];
    for k in ["client_attempts", "type_retries", "catalog_retries"] {
        ensure!(
            r[k].as_u64()
                .is_some_and(|i| i >= u64::from(k == "client_attempts")),
            "invalid retries.{k}"
        )
    }
    let pauses = r["pauses_s"].as_array().context("missing pauses")?;
    ensure!(
        !pauses.is_empty() || r["type_retries"] == 0 && r["catalog_retries"] == 0,
        "missing pauses"
    );
    for v in pauses
        .iter()
        .chain(cfg["timeouts"].as_object().unwrap().values())
    {
        ensure!(
            Duration::try_from_secs_f64(num(v)?).is_ok(),
            "invalid timeout"
        )
    }
    let d = &cfg["download"];
    for (k, least, most) in [
        ("footers_at_a_time", 1, Some(64)),
        ("groups_at_a_time", 1, Some(64)),
        ("batch_mib", 1, Some(1024)),
        ("sort_memory_mb", 128, None),
        ("sort_memory_retry_mb", 128, None),
    ] {
        let v = &d[k];
        ensure!(
            v.as_u64()
                .is_some_and(|n| n >= least && most.is_none_or(|m| n <= m)),
            "download.{k} must be a whole number {}, not {v}",
            most.map_or(format!("of {least} or more"), |m| format!(
                "from {least} to {m}"
            ))
        )
    }
    ensure!(
        d["sort_memory_retry_mb"].as_u64() >= d["sort_memory_mb"].as_u64(),
        "download.sort_memory_retry_mb ({}) must not be below sort_memory_mb ({})",
        d["sort_memory_retry_mb"],
        d["sort_memory_mb"]
    );
    ensure!(
        d["region"].as_str().is_some_and(|s| !s.is_empty()
            && s.bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')),
        "download.region must be lower-case letters, digits and hyphens, not {}",
        d["region"]
    );
    for v in cfg["types"]["extra"]
        .as_array()
        .context("types.extra must be a list of type names")?
    {
        ensure!(
            v.as_str().is_some_and(|s| acquire::OPTIONAL.contains(&s)),
            "types.extra: unknown type {v}, it takes {}",
            acquire::OPTIONAL.join(", ")
        )
    }
    Ok(cfg)
}
pub struct Web<'a> {
    pub cache: PathBuf,
    pub hits: AtomicU64,
    footer: AtomicU64,
    groups: AtomicU64,
    client: Client,
    runtime: tokio::runtime::Runtime,
    pub cfg: Value,
    pub limits: Download,
    log: Mutex<Vec<Value>>,
    pub cancel: &'a AtomicBool,
}
impl<'a> Web<'a> {
    pub fn new(args: &Args, cancel: &'a AtomicBool) -> Result<Self> {
        let path = if args.command == "fetch" {
            &args.settings
        } else {
            &args.fetch_settings
        };
        let p = path.as_deref().unwrap_or(Path::new("fetch.toml"));
        let cfg = fetch_settings(&if path.is_some() || p.exists() {
            read_toml(p)?
        } else {
            json!({})
        })?;
        // 0 means the baker's own limits, never none: a client without them waits on a
        // stalled peer for ever.
        let limit = |key: &str, own: f64| -> Result<Duration> {
            let v = num(&cfg["timeouts"][key])?;
            Ok(Duration::from_secs_f64(if v > 0. { v } else { own }))
        };
        let client = client(
            limit("s3_connect_s", CONNECT_S)?,
            limit("s3_request_s", WAIT_S)?,
        )?;
        Ok(Self {
            cache: if args.command == "world" {
                args.data_dir.join("world")
            } else {
                args.data_dir.clone()
            }
            .join("source-footers"),
            hits: AtomicU64::new(0),
            footer: AtomicU64::new(0),
            groups: AtomicU64::new(0),
            client,
            runtime: tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()?,
            limits: serde_json::from_value(cfg["download"].clone())?,
            cfg,
            log: Mutex::new(vec![]),
            cancel,
        })
    }
    pub fn transfer(&self) -> Value {
        json!({"footer_hits":self.hits.load(Relaxed),"footer_bytes":self.footer.load(Relaxed),"group_bytes":self.groups.load(Relaxed)})
    }
    pub fn retries(&self) -> Value {
        let mut l = self.log.lock().unwrap().clone();
        l.sort_by_key(|v| (v["type"].to_string(), v["attempt"].as_u64()));
        json!(l)
    }
    // Keep one in-flight future across timer ticks. Dropping it cancels both
    // the wait for headers and the body read, without a detached worker.
    fn request(&self, req: reqwest::RequestBuilder, what: &str) -> Result<reqwest::Result<Reply>> {
        self.runtime.block_on(async {
            let mut pending = std::pin::pin!(async {
                let mut res = req.send().await?;
                let status = res.status().as_u16();
                let counter = match what {
                    "Parquet footer" => Some(&self.footer),
                    "Parquet range" => Some(&self.groups),
                    _ => None,
                };
                let mut bytes = bytes::BytesMut::new();
                if let Some(counter) = counter {
                    while let Some(chunk) = res.chunk().await? {
                        counter.fetch_add(chunk.len() as u64, Relaxed);
                        if status == 206 {
                            bytes.extend_from_slice(&chunk);
                        }
                    }
                }
                if status != 404 {
                    res.error_for_status_ref()?;
                }
                let field = |k: &str| json!(res.headers().get(k).and_then(|s| s.to_str().ok()));
                Ok(Reply {
                    etag: field("etag"),
                    modified: field("last-modified"),
                    status,
                    bytes: if counter.is_some() {
                        bytes.freeze()
                    } else {
                        res.bytes().await?
                    },
                })
            });
            loop {
                check(self.cancel)?;
                if let Ok(result) =
                    tokio::time::timeout(Duration::from_millis(50), pending.as_mut()).await
                {
                    check(self.cancel)?;
                    return Ok(result);
                }
            }
        })
    }
    pub fn get(
        &self,
        url: &str,
        what: &str,
        timeout: f64,
        range: Option<(u64, u64)>,
    ) -> Result<Reply> {
        self.get_checked(url, what, timeout, range, None)
    }
    pub fn get_checked(
        &self,
        url: &str,
        what: &str,
        timeout: f64,
        range: Option<(u64, u64)>,
        etag: Option<&str>,
    ) -> Result<Reply> {
        let r = &self.cfg["retries"];
        let count = r[if what == "catalog" {
            "catalog_retries"
        } else {
            "type_retries"
        }]
        .as_u64()
        .unwrap();
        let pauses = r["pauses_s"].as_array().unwrap();
        let attempts = if range.is_some() || what == "S3 list" {
            r["client_attempts"].as_u64().unwrap()
        } else {
            1
        };
        let parsed = request_url(url)?;
        let timeout = Duration::try_from_secs_f64(timeout)?;
        let mut attempt = 0;
        loop {
            check(self.cancel)?;
            let mut req = self.client.get(parsed.clone());
            if !timeout.is_zero() {
                req = req.timeout(timeout)
            }
            if let Some((a, b)) = range {
                req = req.header("Range", format!("bytes={a}-{b}"))
            }
            if let Some(tag) = etag {
                req = req.header("If-Match", tag);
            }
            match self.request(req, what)? {
                Ok(v) => {
                    if let Some((a, b)) = range {
                        ensure!(
                            v.status == 206 && v.bytes.len() as u64 == b - a + 1,
                            "invalid byte range response for {what}"
                        )
                    }
                    if let (Some(expected), Some(actual)) = (etag, v.etag.as_str()) {
                        ensure!(expected == actual, "source changed during fetch");
                    }
                    return Ok(v);
                }
                Err(e) => {
                    let transient = e.status().map_or_else(
                        // A pooled connection can be closed by S3 before it sends headers.
                        // reqwest reports that as a request error, not a connect error.
                        || {
                            e.is_connect()
                                || e.is_timeout()
                                || e.is_body()
                                || e.is_decode()
                                || (e.is_request() && !e.is_builder() && !e.is_redirect())
                        },
                        |s| matches!(s.as_u16(), 429 | 500 | 502 | 503 | 504),
                    );
                    if !transient
                        || attempt / attempts >= count && attempt % attempts == attempts - 1
                    {
                        return Err(e).context(what.to_string());
                    }
                    attempt += 1;
                    let pause = if attempt % attempts == 0 {
                        num(&pauses[((attempt / attempts - 1) as usize).min(pauses.len() - 1)])?
                    } else {
                        0.1
                    };
                    self.log.lock().unwrap().push(json!({"type":what,"attempt":attempt,"error":e.to_string(),"pause_seconds":pause}));
                    let start = Instant::now();
                    let d = Duration::from_secs_f64(pause);
                    while let Some(rem) = d.checked_sub(start.elapsed()) {
                        check(self.cancel)?;
                        std::thread::sleep(rem.min(Duration::from_millis(100)))
                    }
                }
            }
        }
    }
    pub fn download(&self, url: &str, what: &str, timeout: f64) -> Result<Reply> {
        let r = self.get(url, what, timeout, None)?;
        ensure!(r.status == 200, "{what}: HTTP {} from {url}", r.status);
        Ok(r)
    }
}
pub fn keys(v: &Value, expected: &[&str]) -> Result<()> {
    let obj = v.as_object().context("expected table")?;
    ensure!(
        obj.len() == expected.len() && expected.iter().all(|k| obj.contains_key(*k)),
        "expected settings {expected:?}"
    );
    Ok(())
}
pub fn string(v: &Value) -> Result<&str> {
    v.as_str()
        .filter(|s| !s.trim().is_empty())
        .context("expected non-empty text")
}
fn coords(v: &Value, depth: u8) -> Result<()> {
    if depth == 0 {
        let [x, y] = pair(v)?;
        ensure!(x.abs() <= 180. && y.abs() <= 90., "invalid coordinates")
    } else {
        for p in v.as_array().context("coordinates must be nested lists")? {
            coords(p, depth - 1)?
        }
    }
    Ok(())
}
fn geojson(bytes: &[u8], kind: &str) -> Result<usize> {
    let v: Value = serde_json::from_slice(bytes)?;
    ensure!(
        v["type"] == "FeatureCollection",
        "expected FeatureCollection"
    );
    let f = v["features"]
        .as_array()
        .filter(|a| !a.is_empty())
        .context("no features")?;
    for item in f {
        let g = &item["geometry"];
        let d = match (kind, string(&g["type"])?) {
            ("land" | "lakes", "Polygon") => 2,
            ("land" | "lakes", "MultiPolygon") => 3,
            ("borders" | "rivers", "LineString") => 1,
            ("borders" | "rivers", "MultiLineString") => 2,
            ("places", "Point") => 0,
            _ => bail!("unexpected {kind} geometry"),
        };
        coords(&g["coordinates"], d)?;
        if kind == "places" {
            string(&item["properties"]["name"])?;
        }
    }
    Ok(f.len())
}
pub fn basemap(args: &Args, cancel: &AtomicBool) -> Result<Value> {
    let s = read_toml(
        args.settings
            .as_deref()
            .unwrap_or(Path::new("basemap.toml")),
    )?;
    keys(&s, &["source", "requests", "scales"])?;
    keys(&s["source"], &["name", "version", "url"])?;
    keys(&s["requests"], &["timeout_s"])?;
    keys(&s["scales"], &["50m", "10m"])?;
    let source = leaf(string(&s["source"]["name"])?)?;
    let version = leaf(string(&s["source"]["version"])?)?;
    let url = string(&s["source"]["url"])?;
    let timeout = num(&s["requests"]["timeout_s"])?;
    ensure!(
        url.contains("{version}") && url.contains("{file}") && timeout > 0.,
        "bad basemap settings"
    );
    let mut files = vec![];
    let mut seen = BTreeSet::new();
    for scale in ["50m", "10m"] {
        let kinds = ["land", "lakes", "rivers", "borders", "places"];
        keys(&s["scales"][scale], &kinds)?;
        for k in kinds {
            let name = leaf(string(&s["scales"][scale][k])?)?;
            ensure!(
                name.ends_with(".geojson") && seen.insert(name),
                "invalid base map file"
            );
            files.push((scale, k, name))
        }
    }
    let web = Web::new(args, cancel)?;
    let dir = args
        .data_dir
        .join("basemap")
        .join(format!("{source}-{version}"));
    if !args.force
        && let Ok(m) = pipeline::read_json(&dir.join("manifest.json"))
        && let Some(items) = m["files"].as_array()
        && files.iter().all(|&(a, k, f)| {
            items.iter().any(|v| {
                v["name"] == f
                    && v["scale"] == a
                    && v["kind"] == k
                    && raw::verify(&dir.join(f), v).is_ok()
            })
        })
    {
        return Ok(m);
    }
    let tmp = staging(&dir)?;
    let start = Instant::now();
    let mut entries = vec![];
    for (scale, kind, f) in files {
        let u = url.replace("{version}", version).replace("{file}", f);
        let r = web.download(&u, f, timeout)?;
        let count = geojson(&r.bytes, kind).with_context(|| f.to_string())?;
        fs::write(tmp.path().join(f), &r.bytes)?;
        entries.push(json!({"scale":scale,"kind":kind,"name":f,"url":u,"bytes":r.bytes.len(),"sha256":sha(&r.bytes),"etag":r.etag,"last_modified":r.modified,"features":count}));
    }
    let m = json!({"source":source,"version":version,"url":url,"fetched_at":now(),"tool":tool(),"settings":s,"fetch_settings":web.cfg,"files":entries,"run":{"requests":entries.len(),"seconds":start.elapsed().as_secs_f64(),"retries":web.retries()}});
    pipeline::json_file(&tmp.path().join("manifest.json"), &m)?;
    check(cancel)?;
    publish(tmp, &dir)?;
    Ok(m)
}

#[test]
fn staging_under_a_fixed_name_behind_a_lock() -> Result<()> {
    let root = tempfile::tempdir()?;
    let dest = root.path().join("2026-01-01");
    let names = || -> Result<Vec<String>> {
        let mut v = fs::read_dir(root.path())?
            .map(|e| Ok(e?.file_name().to_string_lossy().into_owned()))
            .collect::<Result<Vec<_>>>()?;
        v.sort();
        Ok(v)
    };
    // leftovers of a killed run: a partial folder, and the old destination moved aside
    fs::create_dir_all(root.path().join(".2026-01-01.partial/tiles"))?;
    fs::create_dir(root.path().join(".2026-01-01.old"))?;
    fs::write(root.path().join(".2026-01-01.old/manifest.json"), b"old")?;
    fs::write(root.path().join(".2026-01-01.lock"), b"")?;
    let first = staging(&dest)?;
    assert_eq!(fs::read(dest.join("manifest.json"))?, b"old");
    assert_eq!(fs::read_dir(first.path())?.count(), 0);
    let second = staging(&dest).err().context("a second writer must stop")?;
    assert!(format!("{second:#}").contains("another process is writing"));
    fs::write(first.path().join("manifest.json"), b"new")?;
    publish(first, &dest)?;
    assert_eq!(fs::read(dest.join("manifest.json"))?, b"new");
    assert_eq!(names()?, ["2026-01-01"]);
    drop(staging(&dest)?);
    assert_eq!(names()?, ["2026-01-01"]);
    Ok(())
}

#[cfg(test)]
mod limits {
    use super::*;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};

    const LIMIT: Duration = Duration::from_millis(400);

    /// A server on a loopback port that answers `connections` connections with `answer` and
    /// returns how many it accepted.
    fn server(
        connections: usize,
        answer: fn(TcpStream),
    ) -> Result<(String, std::thread::JoinHandle<usize>)> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let url = format!("http://{}/part.parquet", listener.local_addr()?);
        let handle = std::thread::spawn(move || {
            let mut n = 0;
            for stream in listener.incoming().take(connections) {
                let mut stream = stream.unwrap();
                let mut seen = vec![];
                let mut b = [0u8; 1024];
                while !seen.windows(4).any(|w| w == b"\r\n\r\n") {
                    let k = stream.read(&mut b).unwrap();
                    if k == 0 {
                        break;
                    }
                    seen.extend_from_slice(&b[..k]);
                }
                n += 1;
                std::thread::spawn(move || answer(stream));
            }
            n
        });
        Ok((url, handle))
    }

    fn web(cancel: &AtomicBool) -> Result<Web<'_>> {
        let args = Args::try_parse_from(["citybake", "fetch", "kamikochi"])?;
        let mut web = Web::new(&args, cancel)?;
        web.cfg["retries"] =
            json!({"client_attempts":2,"type_retries":1,"catalog_retries":0,"pauses_s":[0]});
        web.client = client(LIMIT, LIMIT)?;
        Ok(web)
    }

    #[test]
    fn shipped_settings_give_the_own_limits() -> Result<()> {
        let cfg: Value = toml::from_str(include_str!("../fetch.toml"))?;
        assert_eq!(cfg["timeouts"]["s3_connect_s"], 0);
        assert_eq!(cfg["timeouts"]["s3_request_s"], 0);
        assert_eq!((CONNECT_S, WAIT_S), (30., 120.));
        Ok(())
    }

    #[test]
    fn download_section_left_out_gives_the_defaults() -> Result<()> {
        let own = json!({"footers_at_a_time":12,"groups_at_a_time":8,"batch_mib":32,"sort_memory_mb":384,"sort_memory_retry_mb":768,"region":"us-west-2"});
        for custom in [
            json!({}),
            json!({"download":{}}),
            json!({"retries":{"type_retries":1}}),
        ] {
            let cfg = fetch_settings(&custom)?;
            assert_eq!(cfg["download"], own, "{custom}");
            assert_eq!(cfg["types"], json!({"extra":[]}), "{custom}");
        }
        // one key set leaves the others at their defaults
        let cfg = fetch_settings(&json!({"download":{"batch_mib":64}}))?;
        assert_eq!(cfg["download"]["batch_mib"], 64);
        assert_eq!(cfg["download"]["groups_at_a_time"], 8);
        Ok(())
    }

    #[test]
    fn download_and_types_refused_by_name() -> Result<()> {
        let accepted = [
            ("footers_at_a_time", json!([1, 64])),
            ("groups_at_a_time", json!([1, 64])),
            ("batch_mib", json!([1, 1024])),
            ("sort_memory_mb", json!([128, 768])),
            ("sort_memory_retry_mb", json!([384, 100000])),
            ("region", json!(["eu-north-1", "x"])),
        ];
        let refused = [
            ("footers_at_a_time", json!([0, 65, -1, 1.5, "12", true])),
            ("groups_at_a_time", json!([0, 65, -1, 1.5, "8"])),
            ("batch_mib", json!([0, 1025, -1, 0.5, "32"])),
            ("sort_memory_mb", json!([0, 127, -1, 200.5, "384"])),
            ("sort_memory_retry_mb", json!([127, 383, -1, 800.5, "768"])),
            ("region", json!(["", "US-WEST-2", "a.b", "a/b", "a b", 2])),
        ];
        for (key, values) in accepted {
            for v in values.as_array().unwrap() {
                let cfg = fetch_settings(&json!({"download":{key:v}}))
                    .with_context(|| format!("{key} {v}"))?;
                assert_eq!(&cfg["download"][key], v);
            }
        }
        for (key, values) in refused {
            for v in values.as_array().unwrap() {
                let e = fetch_settings(&json!({"download":{key:v}}))
                    .expect_err(&format!("{key} {v} accepted"));
                let e = e.to_string();
                assert!(e.starts_with(&format!("download.{key} ")), "{v}: {e}");
            }
        }
        // the second try's memory is judged against the first's, whichever of them is set
        let e = fetch_settings(&json!({"download":{"sort_memory_mb":1000}})).unwrap_err();
        assert!(e.to_string().starts_with("download.sort_memory_retry_mb "));
        for v in [json!(["building"]), json!(["sea"]), json!([1])] {
            let e = fetch_settings(&json!({"types":{"extra":v}})).unwrap_err();
            assert!(e.to_string().starts_with("types.extra"), "{v}: {e}");
        }
        assert!(fetch_settings(&json!({"types":{"extra":"place"}})).is_err());
        assert!(fetch_settings(&json!({"download":{"threads":1}})).is_err());
        Ok(())
    }

    #[test]
    fn stalled_peer_ends_each_attempt_at_the_limit() -> Result<()> {
        // Accept the range request, send nothing, hold the connection open.
        let (url, accepted) = server(4, |s| {
            std::thread::sleep(Duration::from_secs(5));
            drop(s)
        })?;
        let cancel = AtomicBool::new(false);
        let web = web(&cancel)?;
        let start = Instant::now();
        let e = web
            .get(&url, "Parquet range", 0., Some((0, 99)))
            .err()
            .context("a stalled request must fail")?;
        let took = start.elapsed();
        let log = web.retries();
        println!("{e:#} after {took:?}; retries {log}");
        assert_eq!(e.to_string(), "Parquet range");
        assert!(format!("{e:#}").contains("timed out"));
        // two attempts per read, one read again: four attempts, three of them retried
        assert_eq!(accepted.join().unwrap(), 4);
        let log = log.as_array().unwrap();
        assert_eq!(log.len(), 3);
        assert!(log.iter().all(|v| v["type"] == "Parquet range"));
        assert!(took >= LIMIT * 4 && took < LIMIT * 4 + Duration::from_secs(3));
        Ok(())
    }

    #[test]
    fn steady_download_longer_than_the_limit_is_not_cut() -> Result<()> {
        // 40 pieces of 25 bytes, one every tenth of the limit: four limits in all.
        let (url, accepted) = server(1, |mut s| {
            s.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 1000\r\nContent-Range: bytes 0-999/1000\r\n\r\n").unwrap();
            for _ in 0..40 {
                std::thread::sleep(LIMIT / 10);
                s.write_all(&[7u8; 25]).unwrap();
            }
        })?;
        let cancel = AtomicBool::new(false);
        let web = web(&cancel)?;
        let start = Instant::now();
        let r = web.get(&url, "Parquet range", 0., Some((0, 999)))?;
        let took = start.elapsed();
        println!("{} bytes in {took:?}", r.bytes.len());
        assert_eq!(r.bytes.len(), 1000);
        assert!(took > LIMIT * 3);
        assert_eq!(web.retries(), json!([]));
        assert_eq!(accepted.join().unwrap(), 1);
        Ok(())
    }
}
