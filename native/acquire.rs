//! Scan release metadata once per type. Splice selected compressed groups
//! without decoding the nested columns or fetching non-intersecting groups.
use super::*;
use db::{Db, quote};
use parquet::{
    column::writer::ColumnCloseResult,
    file::{
        metadata::{ParquetMetaDataReader, RowGroupMetaData},
        properties::WriterProperties,
        statistics::Statistics,
        writer::SerializedFileWriter,
    },
};
use rayon::prelude::*;
use std::{
    io::{Read, Seek, SeekFrom},
    sync::Arc,
    time::Instant,
};
use web::{Web, string};
pub type Box4 = [f64; 4];
macro_rules! kind {
    ($t:literal,$n:literal) => {
        (
            $t,
            $n,
            include_str!(concat!("../src/citybake_cli/sql/fetch_", $n, ".sql")),
        )
    };
}
pub const TYPES: [(&str, &str, &str); 10] = [
    kind!("buildings", "building"),
    kind!("buildings", "building_part"),
    kind!("transportation", "segment"),
    kind!("transportation", "connector"),
    kind!("base", "water"),
    kind!("places", "place"),
    kind!("base", "land"),
    kind!("base", "land_cover"),
    kind!("base", "land_use"),
    kind!("base", "infrastructure"),
];
pub fn union(iter: impl IntoIterator<Item = Box4>) -> Box4 {
    iter.into_iter()
        .fold([180., 90., -180., -90.], |[a, b, c, d], [w, s, e, n]| {
            [a.min(w), b.min(s), c.max(e), d.max(n)]
        })
}
pub fn border(g: &Grid, [w, s, e, n]: Box4, step: f64) -> Box4 {
    let pts = [[w, s], [e, s], [e, n], [w, n], [w, s]];
    union(pts.windows(2).flat_map(|p| {
        let count = (len(p[0], p[1]) / step).ceil() as usize;
        (0..count).map(move |i| {
            let [x, y] = g.inverse(lerp(p[0], p[1], i as f64 / count as f64));
            [x, y, x, y]
        })
    }))
}
pub fn contains(a: Box4, b: Box4) -> bool {
    (0..2).all(|i| a[i] <= b[i] + 1e-10 && a[i + 2] >= b[i + 2] - 1e-10)
}
pub fn region(area: &Value, s: &Value, margin: Option<f64>) -> Result<(Value, Box4)> {
    let m = margin.unwrap_or(num(&s["tiles"]["margin_m"])?);
    ensure!(m.is_finite() && m >= 0., "invalid margin");
    let mut parts = vec![];
    let mut boxes = vec![];
    for (g, ts) in grids(area, s)? {
        let [lo, hi] = bounds(ts.into_iter());
        let ext = g.extent(lo, hi, m);
        let b = border(&g, ext, 100.);
        parts.push(json!({"strip":g.strip,"tiles":{"i":[lo[0],hi[0]],"j":[lo[1],hi[1]]},"extent_m":ext,"box":b}));
        boxes.push(b);
    }
    let b = union(boxes);
    Ok((
        json!({"mode":s["tiles"]["mode"],"size_m":s["tiles"]["size_m"],"unit_m":s["format"]["unit_m"],"margin_m":m,"outline_step_m":100.,"parts":parts,"box":b}),
        b,
    ))
}
pub fn latest(web: &Web<'_>, catalog: &str) -> Result<String> {
    let v: Value = if catalog.starts_with("https://") || catalog.starts_with("http://") {
        serde_json::from_slice(
            &web.download(catalog, "catalog", num(&web.cfg["timeouts"]["catalog_s"])?)?
                .bytes,
        )?
    } else {
        pipeline::read_json(Path::new(catalog))?
    };
    Ok(web::leaf(string(&v["latest"])?)?.to_string())
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Page {
    #[serde(default)]
    contents: Vec<Object>,
    next_continuation_token: Option<String>,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Object {
    key: String,
    size: u64,
    #[serde(default, rename = "ETag")]
    etag: String,
}
struct File {
    key: String,
    size: u64,
    remote: bool,
    tag: Option<String>,
}
fn list(web: &Web<'_>, source: &str, suffix: &str) -> Result<Vec<File>> {
    let mut files = vec![];
    if source.starts_with("s3://")
        || source.starts_with("http://")
        || source.starts_with("https://")
    {
        let (base, root) = if let Some(s) = source.strip_prefix("s3://") {
            let (bucket, dir) = s.split_once('/').unwrap_or((s, ""));
            web::leaf(bucket)?;
            (
                format!("https://{bucket}.s3.us-west-2.amazonaws.com/"),
                dir.to_string(),
            )
        } else {
            let url = web::request_url(source)?;
            (
                url.origin().ascii_serialization() + "/",
                url.path().trim_matches('/').into(),
            )
        };
        let prefix = format!("{}/{suffix}/", root.trim_end_matches('/'))
            .trim_start_matches('/')
            .to_string();
        let mut token = None::<String>;
        loop {
            let mut url = url::Url::parse(&base)?;
            url.query_pairs_mut()
                .append_pair("list-type", "2")
                .append_pair("prefix", &prefix);
            if let Some(t) = &token {
                url.query_pairs_mut().append_pair("continuation-token", t);
            }
            let res = web.download(
                url.as_str(),
                "S3 list",
                num(&web.cfg["timeouts"]["s3_request_s"])?,
            )?;
            let page: Page = quick_xml::de::from_reader(res.bytes.as_ref())?;
            for item in page.contents {
                if item.key.starts_with(&prefix) && item.key.ends_with(".parquet") {
                    files.push(File {
                        key: format!("{base}{}", item.key),
                        size: item.size,
                        remote: true,
                        tag: (item.etag.starts_with('"')
                            && item.etag.ends_with('"')
                            && item.etag.len() > 2)
                            .then_some(item.etag),
                    })
                }
            }
            if page.next_continuation_token.is_none() {
                break;
            }
            ensure!(token != page.next_continuation_token, "repeated page");
            token = page.next_continuation_token;
        }
    } else {
        for entry in fs::read_dir(Path::new(source).join(suffix))
            .with_context(|| format!("release folder {suffix}"))?
        {
            let p = entry?.path();
            if p.extension().is_some_and(|e| e == "parquet") {
                files.push(File {
                    size: p.metadata()?.len(),
                    key: p.to_string_lossy().into_owned(),
                    remote: false,
                    tag: None,
                })
            }
        }
    }
    ensure!(!files.is_empty(), "no Parquet files in {suffix}");
    files.sort_by(|a, b| a.key.cmp(&b.key));
    Ok(files)
}
impl File {
    fn read(&self, web: &Web<'_>, start: u64, end: u64, footer: bool) -> Result<bytes::Bytes> {
        ensure!(start < end && end <= self.size, "bad byte offsets");
        if self.remote {
            return Ok(web
                .get_checked(
                    &self.key,
                    if footer {
                        "Parquet footer"
                    } else {
                        "Parquet range"
                    },
                    num(&web.cfg["timeouts"]["s3_request_s"])?,
                    Some((start, end - 1)),
                    self.tag.as_deref(),
                )?
                .bytes);
        }
        let mut f = fs::File::open(&self.key)?;
        f.seek(SeekFrom::Start(start))?;
        let mut b = vec![0; (end - start) as usize];
        f.read_exact(&mut b)?;
        Ok(b.into())
    }
    fn footer(&self, web: &Web<'_>) -> Result<(parquet::file::metadata::ParquetMetaData, u64)> {
        check(web.cancel)?;
        let end = self.size;
        ensure!(end >= 12, "short parquet");
        let cached = self.tag.as_ref().map(|tag| {
            let key = web::sha(format!("{}\0{end}\0{tag}", self.key).as_bytes());
            web.cache.join(format!("{key}.footer"))
        });
        if let Some(p) = &cached
            && p.metadata()
                .is_ok_and(|m| m.len() <= end + 64 && m.len() <= 64 + 128 * 1024 * 1024)
            && let Ok(record) = fs::read(p)
            && record.len() > 64
            && let (hash, b) = record.split_at(64)
            && b.len() as u64 <= end - 12
            && hash == web::sha(b).as_bytes()
            && let Ok(meta) = Self::decode(b, end)
        {
            web.hits.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            return Ok((meta, b.len() as u64));
        }
        let start = end.saturating_sub(if self.remote { 65536 } else { 8 });
        let tail = self.read(web, start, end, true)?;
        let h = &tail[tail.len() - 8..];
        ensure!(&h[4..] == b"PAR1", "invalid Parquet magic");
        let n = u32::from_le_bytes(h[..4].try_into()?) as u64;
        ensure!(n <= end - 12, "invalid footer length");
        let b = if n + 8 <= tail.len() as u64 {
            tail.slice(tail.len() - 8 - n as usize..tail.len() - 8)
        } else {
            // Reuse the suffix already in hand. Large release footers otherwise
            // transfer the same final 64 KiB twice for every object.
            let head = self.read(web, end - n - 8, start, true)?;
            let mut parts = Vec::with_capacity(n as usize);
            parts.extend_from_slice(&head);
            parts.extend_from_slice(&tail[..tail.len() - 8]);
            parts.into()
        };
        let meta = Self::decode(&b, end)?;
        if let Some(p) = cached
            && n <= 128 * 1024 * 1024
        {
            // The cache is shared by every fetch: its partial file has a fixed name and is
            // written under its lock; a footer another process is caching is left to it.
            if let Ok((lock, _held)) = web::hold(&p) {
                let partial = p.with_file_name(format!(
                    ".{}.partial",
                    p.file_name().unwrap().to_string_lossy()
                ));
                let mut record = web::sha(&b).into_bytes();
                record.extend_from_slice(&b);
                let written = fs::write(&partial, record)
                    .map_err(anyhow::Error::from)
                    .and_then(|()| check(web.cancel))
                    .and_then(|()| Ok(fs::rename(&partial, p)?));
                let _ = fs::remove_file(&partial);
                let _ = fs::remove_file(lock);
                written?;
            }
        }
        Ok((meta, n))
    }
    fn decode(b: &[u8], size: u64) -> Result<parquet::file::metadata::ParquetMetaData> {
        let meta = ParquetMetaDataReader::decode_metadata(b)?;
        for g in meta.row_groups() {
            for c in g.columns() {
                let start = c.dictionary_page_offset().unwrap_or(c.data_page_offset());
                ensure!(
                    start >= 4
                        && c.compressed_size() >= 0
                        && (start as u64 + c.compressed_size() as u64) <= size - 8 - b.len() as u64,
                    "bad source column range"
                );
            }
        }
        Ok(meta)
    }
}
#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Group {
    pub bbox: Box4,
    pub bytes: u64,
}
impl Group {
    pub fn hit(&self, b: &Box4) -> bool {
        (0..2).all(|i| self.bbox[i] <= b[i + 2] && self.bbox[i + 2] >= b[i])
    }
    fn from(r: &RowGroupMetaData) -> Self {
        let mut b = [-f64::MAX, -f64::MAX, f64::MAX, f64::MAX];
        let mut bytes = 0;
        for c in r.columns() {
            bytes += c.compressed_size() as u64;
            let k = match c.column_path().string().as_str() {
                "bbox.xmin" => 0,
                "bbox.ymin" => 1,
                "bbox.xmax" => 2,
                "bbox.ymax" => 3,
                _ => continue,
            };
            let val = match c.statistics() {
                Some(Statistics::Float(v)) => {
                    if k < 2 { v.min_opt() } else { v.max_opt() }.map(|&x| x as f64)
                }
                Some(Statistics::Double(v)) => {
                    if k < 2 { v.min_opt() } else { v.max_opt() }.copied()
                }
                _ => None,
            };
            if let Some(x) = val.filter(|x| x.is_finite()) {
                b[k] = x
            }
        }
        Self { bbox: b, bytes }
    }
}
#[derive(Default, serde::Serialize, serde::Deserialize)]
pub struct Scan {
    pub footer: u64,
    pub groups: Vec<Group>,
    pub files: usize,
    pub scanned: usize,
    pub plan: String,
    pub bytes: u64,
}
pub fn scan(
    web: &Web<'_>,
    source: &str,
    release: &str,
    kind: (&str, &str, &str),
    boxes: &[Box4],
    target: Option<&Path>,
) -> Result<Scan> {
    let (theme, name, _) = kind;
    let files = list(web, source, &format!("{release}/theme={theme}/type={name}"))?;
    let mut out = Scan {
        files: files.len(),
        ..Default::default()
    };
    let mut writer = None;
    for chunk in files.chunks(12) {
        let metas = chunk
            .par_iter()
            .map(|f| f.footer(web))
            .collect::<Result<Vec<_>>>()?;
        for (f, (meta, n)) in chunk.iter().zip(metas) {
            out.footer += n;
            let info = meta.file_metadata();
            if let Some(t) = target
                && writer.is_none()
            {
                let props = WriterProperties::builder()
                    .set_key_value_metadata(info.key_value_metadata().cloned())
                    .build();
                writer = Some(SerializedFileWriter::new(
                    fs::File::create(t)?,
                    info.schema_descr().root_schema_ptr(),
                    Arc::new(props),
                )?);
            }
            let mut chosen = vec![];
            let mut ranges = vec![];
            for (idx, row) in meta.row_groups().iter().enumerate() {
                let group = Group::from(row);
                let hit = boxes.iter().any(|b| group.hit(b));
                out.groups.push(group);
                if !hit {
                    continue;
                }
                check(web.cancel)?;
                chosen.push(idx);
                out.scanned += 1;
                out.bytes += out.groups.last().unwrap().bytes;
                if writer.is_none() {
                    continue;
                }
                let mut lo = u64::MAX;
                let mut hi = 0;
                for c in row.columns() {
                    let (start, size) = c.byte_range();
                    lo = lo.min(start);
                    hi = hi.max(start.checked_add(size).context("invalid range")?);
                }
                ensure!(lo < hi, "empty group");
                ranges.push((idx, lo, hi));
            }
            // Schedule independent requests concurrently, retaining at most
            // 32 MiB of compressed ranges or one oversized group. Append in
            // release order so ties in the SQL sort remain reproducible.
            let mut pending = ranges.as_slice();
            while !pending.is_empty() {
                let mut count = 1;
                let mut bytes = pending[0].2 - pending[0].1;
                for &(_, lo, hi) in pending.iter().skip(1).take(7) {
                    bytes += hi - lo;
                    if bytes > 32 * 1024 * 1024 {
                        break;
                    }
                    count += 1;
                }
                let (batch, rest) = pending.split_at(count);
                pending = rest;
                let buffers = batch
                    .par_iter()
                    .map(|&(_, lo, hi)| f.read(web, lo, hi, false))
                    .collect::<Result<Vec<_>>>()?;
                for (&(idx, lo, _), buf) in batch.iter().zip(buffers) {
                    check(web.cancel)?;
                    let row = meta.row_group(idx);
                    let mut rg = writer.as_mut().unwrap().next_row_group()?;
                    for c in row.columns() {
                        let metadata = c
                            .clone()
                            .into_builder()
                            .set_data_page_offset(c.data_page_offset() - lo as i64)
                            .set_dictionary_page_offset(
                                c.dictionary_page_offset().map(|d| d - lo as i64),
                            )
                            .build()?;
                        rg.append_column(
                            &buf,
                            ColumnCloseResult {
                                bytes_written: c.compressed_size() as _,
                                rows_written: row.num_rows() as _,
                                metadata,
                                bloom_filter: None,
                                column_index: None,
                                offset_index: None,
                            },
                        )?;
                    }
                    rg.close()?;
                }
            }
            if !chosen.is_empty() {
                out.plan.push_str(&format!(
                    "{}: row groups {chosen:?} of {}\n",
                    f.key,
                    meta.num_row_groups()
                ))
            }
        }
    }
    if let Some(w) = writer {
        w.close()?;
    }
    out.bytes += out.footer;
    out.plan = format!(
        "type: {name}\nfiles: {}\nrow groups scanned: {} / {}\nbytes read (row groups fetched plus footers): {}\nfilter: {boxes:?}\n\n{}",
        out.files,
        out.scanned,
        out.groups.len(),
        out.bytes,
        out.plan
    );
    Ok(out)
}
struct Pending {
    dir: PathBuf,
    tmp: web::Staging,
    meta: Value,
    bbox: Box4,
}
pub fn fetch(args: &Args, s: &Value, areas: &[String], cancel: &AtomicBool) -> Result<Value> {
    let web = Web::new(args, cancel)?;
    let mut pending = vec![];
    for name in areas {
        let a = areas::load(&args.areas_path().join(format!("{name}.toml")))?;
        let (r, b) = region(&a, s, args.margin)?;
        pending.push((name, a, r, b))
    }
    let release = match &args.release {
        Some(r) => web::leaf(r)?.into(),
        None => latest(&web, &args.catalog)?,
    };
    let raw = args.data_dir.join("raw");
    let clock = Instant::now();
    let started = web::now();
    let mut jobs = vec![];
    for (name, a, r, bbox) in pending {
        let dir = raw.join(name).join(&release);
        if dir.exists() && !args.force {
            let old = pipeline::read_json(&dir.join("manifest.json"))?;
            ensure!(
                contains(serde_json::from_value(old["box"].clone())?, bbox),
                "area {name} exceeds fetch, use --force"
            );
            ensure!(
                old["area"] == *name && old["release"] == release,
                "foreign raw cache for {name}"
            );
            for (_, ty, _) in TYPES {
                ensure!(
                    old["types"][ty].is_object(),
                    "missing {ty} in manifest for {name}, fetch again with --force"
                );
            }
            raw::files(&dir, &old, &[], cancel).with_context(|| {
                format!("invalid raw cache for {name}, fetch again with --force")
            })?;
            continue;
        }
        let tmp = web::staging(&dir).with_context(|| format!("fetch of {name}"))?;
        fs::create_dir(tmp.path().join("plans"))?;
        let mut outline = if a["tiles"].is_array() {
            json!({"tiles":a["tiles"],"box":a["box"]})
        } else {
            json!({"anchor":a["anchor"],"polygon":a["polygon"],"size_m":a["size_m"],"box":a["box"]})
        };
        if outline["box"].is_null() {
            outline["box"] = json!(bbox)
        }
        let meta = json!({"area":name,"name":a["name"].as_str().unwrap_or(name),"outline":outline,"box":bbox,"region":r,"release":release,"catalog":args.catalog,"source":args.source,"fetched_at":started,"tool":tool(),"spatial_extension":false,"access":if args.source.contains("://"){"anonymous S3, no credentials"}else{"local files"},"settings":web.cfg,"types":{}});
        jobs.push(Pending {
            dir,
            tmp,
            meta,
            bbox,
        });
    }
    if jobs.is_empty() {
        return Ok(json!([]));
    }
    // The shared scan and DuckDB's spill files live in the first area's staging folder,
    // under its lock, and leave it before it is published.
    let work = jobs[0].tmp.path().join(".work");
    let db = Db::new(&work.join("duckdb"), args.workers)?;
    db.exec("SET memory_limit='384MB'")?;
    db.exec(include_str!("../src/citybake_cli/sql/place_key.sql"))?;
    let boxes: Vec<_> = jobs.iter().map(|p| p.bbox).collect();
    let source = work.join("read.parquet");
    let mut total = 0;
    let pool = rayon::ThreadPoolBuilder::new().num_threads(12).build()?;
    for kind @ (_, name, template) in TYPES {
        let t = Instant::now();
        let scan = pool
            .install(|| scan(&web, &args.source, &release, kind, &boxes, Some(&source)))
            .with_context(|| format!("fetch {name}"))?;
        total += scan.bytes;
        for p in &mut jobs {
            check(cancel)?;
            let path = p.tmp.path().join(format!("{name}.parquet"));
            let mut sql = template.to_string();
            for (key, value) in ["west", "south", "east", "north"].into_iter().zip(p.bbox) {
                sql = sql.replace(&format!("${{{key}}}"), &value.to_string())
            }
            sql = sql.replace("${files}", &quote(&source));
            let copy = format!(
                "COPY ({sql}) TO {} (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 16384)",
                quote(&path)
            );
            if let Err(error) = db.exec(&copy) {
                if !error.to_string().contains("Out of Memory") {
                    return Err(error);
                }
                // Some large nested columns cannot spill every sort buffer.
                check(cancel)?;
                if path.exists() {
                    fs::remove_file(&path)?;
                }
                db.exec("SET memory_limit='768MB'")?;
                db.exec(&copy)?;
                db.exec("SET memory_limit='384MB'")?;
            }
            let rows = ParquetMetaDataReader::new()
                .parse_and_finish(&fs::File::open(&path)?)?
                .file_metadata()
                .num_rows();
            let plan = format!("plans/{name}.txt");
            fs::write(p.tmp.path().join(&plan), &scan.plan)?;
            p.meta["types"][name] = json!({"file":format!("{name}.parquet"),"rows":rows,"sha256":web::hash(&path)?,"file_bytes":path.metadata()?.len(),"run_seconds":t.elapsed().as_secs_f64(),"run_bytes_read":scan.bytes,"run_arrow_bytes":0,"run_arrow_peak_bytes":0,"plan":plan});
        }
    }
    let names = jobs
        .iter()
        .map(|p| p.meta["area"].clone())
        .collect::<Vec<_>>();
    let version = db.version();
    drop(db);
    fs::remove_dir_all(&work)?;
    let mut reports = vec![];
    for mut p in jobs {
        p.meta["duckdb"] = json!(version);
        p.meta["run"] = json!({"areas":names,"seconds":clock.elapsed().as_secs_f64(),"transfer":web.transfer(),"bytes_read":total,"arrow_peak_bytes":0,"retries":web.retries(),"note":"Compressed groups and footer bytes shared by areas. Native splicing bypasses the Arrow allocator."});
        pipeline::json_file(&p.tmp.path().join("manifest.json"), &p.meta)?;
        check(cancel)?;
        web::publish(p.tmp, &p.dir)?;
        reports.push(p.meta);
    }
    Ok(json!(reports))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "reads the public Overture catalogue and a remote Parquet footer"]
    fn public_release() -> Result<()> {
        let args = Args::try_parse_from(["citybake-rs", "fetch", "kamikochi"])?;
        let cancel = AtomicBool::new(false);
        let mut web = Web::new(&args, &cancel)?;
        web.cfg["retries"]["client_attempts"] = json!(2);
        web.cfg["retries"]["type_retries"] = json!(0);
        web.cfg["timeouts"]["s3_request_s"] = json!(30);
        let release = latest(&web, &args.catalog)?;
        let files = list(
            &web,
            &args.source,
            &format!("{release}/theme=buildings/type=building"),
        )?;
        let (meta, n) = files[0].footer(&web)?;
        assert!(meta.num_row_groups() > 0);
        let group = Group::from(meta.row_group(0));
        assert!(group.bytes > 0 && group.bbox[0].abs() <= 180.);
        println!(
            "{release}: {} building files, first footer {n} bytes, first group {:?}",
            files.len(),
            group.bbox
        );
        Ok(())
    }
    #[test]
    fn region_contains_midpoints() -> Result<()> {
        let a =
            areas::normalize(&json!({"name":"demo","anchor":[139.75,35.68],"size_m":[2000,2000]}))?;
        let s = toml::from_str(include_str!("../bake.toml"))?;
        let (r, b) = region(&a, &s, Some(0.))?;
        assert_eq!(r["parts"][0]["tiles"], json!({"i":[-1,0],"j":[-1,0]}));
        assert!(contains(b, serde_json::from_value(a["box"].clone())?));
        assert!(region(&a, &s, Some(-1.)).is_err());
        Ok(())
    }
}
