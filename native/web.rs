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
pub fn staging(dir: &Path) -> Result<tempfile::TempDir> {
    let root = dir.parent().context("missing parent")?;
    fs::create_dir_all(root)?;
    Ok(tempfile::Builder::new()
        .prefix(".partial-")
        .tempdir_in(root)?)
}
pub fn publish(tmp: tempfile::TempDir, dir: &Path) -> Result<()> {
    let backup = staging(dir)?;
    let old = backup.path().join("old");
    if dir.exists() {
        ensure!(dir.is_dir() && !dir.is_symlink(), "unexpected destination");
        fs::rename(dir, &old)?
    }
    if let Err(e) = fs::rename(tmp.path(), dir) {
        if old.exists() && fs::rename(&old, dir).is_err() {
            bail!(
                "restore previous data from {} after {e}",
                backup.keep().display()
            )
        }
        return Err(e.into());
    }
    Ok(())
}
pub struct Reply {
    pub bytes: bytes::Bytes,
    pub etag: Value,
    pub modified: Value,
    pub status: u16,
}
pub struct Web<'a> {
    pub cache: PathBuf,
    pub hits: AtomicU64,
    footer: AtomicU64,
    groups: AtomicU64,
    client: Client,
    runtime: tokio::runtime::Runtime,
    pub cfg: Value,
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
        let mut cfg: Value = toml::from_str(include_str!("../fetch.toml"))?;
        if path.is_some() || p.exists() {
            let custom = read_toml(p)?;
            for (section, obj) in custom.as_object().context("invalid fetch settings")? {
                ensure!(cfg[section].is_object(), "unknown section {section}");
                for (k, v) in obj.as_object().context("invalid fetch section")? {
                    ensure!(!cfg[section][k].is_null(), "unknown fetch setting {k}");
                    cfg[section][k] = v.clone()
                }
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
        let mut builder =
            Client::builder().user_agent(concat!("citybake-native/", env!("CARGO_PKG_VERSION")));
        let connect = num(&cfg["timeouts"]["s3_connect_s"])?;
        if connect > 0. {
            builder = builder.connect_timeout(Duration::from_secs_f64(connect))
        }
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
            client: builder.build()?,
            runtime: tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()?,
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
