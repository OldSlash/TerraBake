//! Scan release metadata once per type. Splice selected compressed groups
//! without decoding the nested columns or fetching non-intersecting groups.
use super::*;
#[cfg(not(target_arch = "wasm32"))]
use db::Statements;
#[cfg(target_arch = "wasm32")]
use ordered::Statements;
use parquet::{
    column::writer::ColumnCloseResult,
    file::{
        metadata::{FileMetaData, ParquetMetaDataReader, RowGroupMetaData},
        properties::WriterProperties,
        statistics::Statistics,
        writer::SerializedFileWriter,
    },
};
use rayon::prelude::*;
use settings::Bake;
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
            include_str!(concat!("../resources/sql/fetch_", $n, ".sql")),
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
/// The types a fetch takes only on request; the seven others are those the bake reads.
pub const OPTIONAL: [&str; 3] = ["building_part", "connector", "place"];
/// The types of a fetch: those the bake reads, `place` when the bake settings `s` turn on a
/// field read from it, and those `[types] extra` of the fetch settings names.
fn wanted(s: &Bake, cfg: &settings::Fetch) -> Vec<(&'static str, &'static str, &'static str)> {
    let extra = &cfg.types.extra;
    TYPES
        .into_iter()
        .filter(|(_, name, _)| {
            !OPTIONAL.contains(name)
                || *name == "place" && !extras::of_place(&s.extras).is_empty()
                || extra.iter().any(|v| v == name)
        })
        .collect()
}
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
pub fn region(area: &Value, s: &Bake, margin: Option<f64>) -> Result<(Value, Box4)> {
    let m = margin.unwrap_or(s.tiles.margin_m);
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
        json!({"mode":s.tiles.mode,"size_m":s.tiles.size_m,"unit_m":s.format.unit_m,"margin_m":m,"outline_step_m":100.,"parts":parts,"box":b}),
        b,
    ))
}
pub fn latest(web: &Web<'_>, catalog: &str) -> Result<String> {
    let v: Value = if catalog.starts_with("https://") || catalog.starts_with("http://") {
        serde_json::from_slice(
            &web.download(catalog, "catalog", web.cfg.timeouts.catalog_s.get())?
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
/// The address of a remote release root's server and the root's folder on it.
fn address(source: &str, region: &str) -> Result<(String, String)> {
    if let Some(s) = source.strip_prefix("s3://") {
        let (bucket, dir) = s.split_once('/').unwrap_or((s, ""));
        web::leaf(bucket)?;
        return Ok((
            format!("https://{bucket}.s3.{region}.amazonaws.com/"),
            dir.to_string(),
        ));
    }
    let url = web::request_url(source)?;
    Ok((
        url.origin().ascii_serialization() + "/",
        url.path().trim_matches('/').into(),
    ))
}
fn list(web: &Web<'_>, source: &str, suffix: &str) -> Result<Vec<File>> {
    let mut files = vec![];
    if source.starts_with("s3://")
        || source.starts_with("http://")
        || source.starts_with("https://")
    {
        let (base, root) = address(source, &web.cfg.download.region)?;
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
            let timeout = web.cfg.timeouts.s3_request_s.get();
            let res = web.download(url.as_str(), "S3 list", timeout)?;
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
    fn name(&self) -> &str {
        self.key.rsplit('/').next().unwrap_or_default()
    }
    /// The number in the file's name: 206 of `part-00206-...`.
    fn number(&self) -> Option<u64> {
        let rest = self.name().strip_prefix("part-")?;
        let end = rest.find(|c: char| !c.is_ascii_digit());
        rest[..end.unwrap_or(rest.len())].parse().ok()
    }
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
                    web.cfg.timeouts.s3_request_s.get(),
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
/// Which of a type's files had their footer read.
#[derive(Default)]
pub struct Choice {
    pub read: usize,
    /// left out because the catalogue's box of the file lies outside every region
    pub left_out: usize,
    /// why every footer was read when the catalogue's boxes did not choose
    pub all_because: Option<String>,
}
#[derive(Default, serde::Serialize, serde::Deserialize)]
pub struct Scan {
    pub footer: u64,
    pub groups: Vec<Group>,
    pub files: usize,
    pub scanned: usize,
    pub plan: String,
    pub bytes: u64,
    /// the bytes a fetch asks for the row groups: from a group's first column to its last
    #[serde(skip)]
    pub asked: u64,
    #[serde(skip)]
    pub choice: Choice,
}
/// A type's collection in the release catalogue: the box of the whole type, then one per
/// file, and in the same order the links of the files' items. A type of one file has one box.
#[derive(serde::Deserialize)]
struct Collection {
    extent: Extent,
    links: Vec<Link>,
}
#[derive(serde::Deserialize)]
struct Extent {
    spatial: Spatial,
}
#[derive(serde::Deserialize)]
struct Spatial {
    bbox: Vec<Box4>,
}
#[derive(serde::Deserialize)]
struct Link {
    rel: String,
    href: String,
}
/// Degrees by which a file's box in the catalogue is widened on every side: five times the
/// most a footer was seen to reach outside it.
const WIDER: f64 = 0.001;
/// The widened box of each listed file of a type, from the collection beside the release
/// catalogue. An error says why the boxes cannot be used.
fn file_boxes(
    web: &Web<'_>,
    catalog: &str,
    release: &str,
    (theme, name, _): (&str, &str, &str),
    files: &[File],
) -> Result<Vec<Box4>> {
    let path = format!("{release}/{theme}/{name}/collection.json");
    let bytes = if catalog.starts_with("https://") || catalog.starts_with("http://") {
        let url = web::request_url(catalog)?.join(&path)?;
        let timeout = web.cfg.timeouts.catalog_s.get();
        web.download(url.as_str(), "catalog", timeout)?.bytes
    } else {
        let root = Path::new(catalog).parent().unwrap_or(Path::new(""));
        fs::read(root.join(&path))
            .with_context(|| format!("no {path} beside the catalogue"))?
            .into()
    };
    let collection: Collection =
        serde_json::from_slice(&bytes).context("the collection has another layout")?;
    let boxes = match collection.extent.spatial.bbox.as_slice() {
        [whole] if files.len() == 1 => std::slice::from_ref(whole),
        [_, each @ ..] => each,
        [] => bail!("the collection has no box"),
    };
    ensure!(
        boxes.len() == files.len(),
        "the collection gives the boxes of {} files, {} are listed",
        boxes.len(),
        files.len()
    );
    let mut items = HashMap::new();
    let links = collection.links.iter().filter(|l| l.rel == "item");
    for (i, link) in links.enumerate() {
        let number: u64 = link
            .href
            .rsplit('/')
            .next()
            .and_then(|f| f.strip_suffix(".json")?.parse().ok())
            .with_context(|| format!("no file number in the collection's link {}", link.href))?;
        ensure!(
            items.insert(number, i).is_none(),
            "the collection names file {number} twice"
        );
    }
    ensure!(
        items.len() == files.len(),
        "the collection names {} files, {} are listed",
        items.len(),
        files.len()
    );
    files
        .iter()
        .map(|f| {
            // a number taken by one file is not there for a second
            let i = f
                .number()
                .and_then(|n| items.remove(&n))
                .with_context(|| format!("the collection does not name {}", f.name()))?;
            let [w, s, e, n] = boxes[i];
            ensure!(w <= e && s <= n, "the box of {} is not one", f.name());
            Ok([w - WIDER, s - WIDER, e + WIDER, n + WIDER])
        })
        .collect()
}
/// What the choice of row groups and their splicing need of a file's footer.
struct Footer {
    bytes: u64,
    groups: Vec<Group>,
    hits: Vec<(usize, RowGroupMetaData)>,
    file: FileMetaData,
}
/// Read the footers of a type's files and, with a `target`, splice the row groups that meet
/// one of `boxes` into it in release order. With a `catalog`, the footers of a remote
/// release's files outside every box are left out by the catalogue's boxes, when these match
/// the listed files and hold every footer that is read.
pub fn scan(
    web: &Web<'_>,
    source: &str,
    release: &str,
    kind: (&str, &str, &str),
    boxes: &[Box4],
    catalog: Option<&str>,
    target: Option<&Path>,
) -> Result<Scan> {
    let (theme, name, _) = kind;
    let files = list(web, source, &format!("{release}/theme={theme}/type={name}"))?;
    let mut out = Scan {
        files: files.len(),
        ..Default::default()
    };
    let mut limits = None;
    if let Some(catalog) = catalog {
        if !files[0].remote {
            out.choice.all_because = Some("the source is a local folder".into());
        } else {
            match file_boxes(web, catalog, release, kind, &files) {
                Ok(b) => limits = Some(b),
                Err(e) => {
                    check(web.cancel)?;
                    out.choice.all_because = Some(format!("{e:#}"));
                }
            }
        }
    }
    let hit = |b: &Group| boxes.iter().any(|r| b.hit(r));
    let read = |chosen: &[usize], footers: &mut BTreeMap<usize, Footer>| -> Result<()> {
        for chunk in chosen.chunks(web.cfg.download.footers_at_a_time) {
            let part = chunk
                .par_iter()
                .map(|&i| {
                    let (meta, bytes) = files[i].footer(web)?;
                    let groups: Vec<_> = meta.row_groups().iter().map(Group::from).collect();
                    let hits = (0..groups.len())
                        .filter(|&g| hit(&groups[g]))
                        .map(|g| (g, meta.row_group(g).clone()))
                        .collect();
                    let file = meta.file_metadata().clone();
                    Ok((
                        i,
                        Footer {
                            bytes,
                            groups,
                            hits,
                            file,
                        },
                    ))
                })
                .collect::<Result<Vec<_>>>()?;
            footers.extend(part);
        }
        Ok(())
    };
    // The first file gives the schema and the metadata of the work file, wherever it lies.
    let (near, far): (Vec<usize>, Vec<usize>) = (0..files.len()).partition(|&i| {
        i == 0
            || limits.as_ref().is_none_or(|l: &Vec<Box4>| {
                hit(&Group {
                    bbox: l[i],
                    bytes: 0,
                })
            })
    });
    let mut footers = BTreeMap::new();
    read(&near, &mut footers)?;
    // One footer outside its file's box makes every box of the type doubtful: all footers are
    // read before a row group is chosen.
    if let Some(l) = &limits
        && let Some((&i, _)) = footers
            .iter()
            .find(|(i, f)| f.groups.iter().any(|g| !contains(l[**i], g.bbox)))
    {
        out.choice.all_because = Some(format!(
            "{} reaches outside its box in the catalogue",
            files[i].name()
        ));
        read(&far, &mut footers)?;
    }
    out.choice.read = footers.len();
    out.choice.left_out = files.len() - footers.len();
    let mut writer = match target {
        Some(t) => {
            let info = &footers[&0].file;
            let props = WriterProperties::builder()
                .set_key_value_metadata(info.key_value_metadata().cloned())
                .build();
            Some(SerializedFileWriter::new(
                fs::File::create(t)?,
                info.schema_descr().root_schema_ptr(),
                Arc::new(props),
            )?)
        }
        None => None,
    };
    for (i, footer) in footers {
        let f = &files[i];
        out.footer += footer.bytes;
        let of = footer.groups.len();
        let mut ranges = vec![];
        for (idx, row) in &footer.hits {
            check(web.cancel)?;
            out.scanned += 1;
            out.bytes += footer.groups[*idx].bytes;
            let mut lo = u64::MAX;
            let mut hi = 0;
            for c in row.columns() {
                let (start, size) = c.byte_range();
                lo = lo.min(start);
                hi = hi.max(start.checked_add(size).context("invalid range")?);
            }
            ensure!(lo < hi, "empty group");
            out.asked += hi - lo;
            ranges.push((row, lo, hi));
        }
        out.groups.extend(footer.groups);
        // Schedule independent requests concurrently, retaining at most one batch of
        // compressed ranges or one oversized group. Append in release order so ties in the
        // SQL sort remain reproducible.
        if let Some(writer) = &mut writer {
            let mut pending = ranges.as_slice();
            let d = &web.cfg.download;
            while !pending.is_empty() {
                let mut count = 1;
                let mut bytes = pending[0].2 - pending[0].1;
                for &(_, lo, hi) in pending[1..].iter().take(d.groups_at_a_time - 1) {
                    bytes += hi - lo;
                    if bytes > d.batch_mib * 1024 * 1024 {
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
                for (&(row, lo, _), buf) in batch.iter().zip(buffers) {
                    check(web.cancel)?;
                    let mut rg = writer.next_row_group()?;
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
        }
        if !footer.hits.is_empty() {
            let chosen: Vec<_> = footer.hits.iter().map(|h| h.0).collect();
            out.plan
                .push_str(&format!("{}: row groups {chosen:?} of {of}\n", f.key))
        }
    }
    if let Some(w) = writer {
        w.close()?;
    }
    out.bytes += out.footer;
    let mut chosen = String::new();
    if catalog.is_some() {
        chosen = format!(
            "footers read: {}, left out by the catalogue's boxes: {}\n",
            out.choice.read, out.choice.left_out
        );
        if let Some(reason) = &out.choice.all_because {
            chosen.push_str(&format!("every footer read because: {reason}\n"));
        }
    }
    out.plan = format!(
        "type: {name}\nfiles: {}\n{chosen}row groups scanned: {} / {}\nbytes read (row groups fetched plus footers): {}\nfilter: {boxes:?}\n\n{}",
        out.files,
        out.scanned,
        out.groups.len(),
        out.bytes,
        out.plan
    );
    Ok(out)
}
/// The folder in an area's staged one that says what the fetch is for (`fetch.json`) and holds
/// the manifest's entry of each finished type (`<type>.json`), for the next fetch to go on
/// from when this one breaks. A whole fetch leaves it before it is published.
const RECORDS: &str = ".fetch";

struct Pending {
    dir: PathBuf,
    tmp: web::Staging,
    /// the manifest; its `types` are the finished ones
    meta: Value,
    bbox: Box4,
    /// what must be equal for a finished type to be taken over
    purpose: Vec<u8>,
    /// the types taken over from a broken fetch
    taken_over: Vec<String>,
}
impl Pending {
    fn finished(&self) -> impl Iterator<Item = (&String, &Value)> {
        self.meta["types"].as_object().into_iter().flatten()
    }
    fn lacks(&self, name: &str) -> bool {
        self.meta["types"][name].is_null()
    }
    /// Write a record under a temporary name, so that a killed fetch leaves no half of one.
    fn record(&self, name: &str, data: &[u8]) -> Result<()> {
        let folder = self.tmp.path().join(RECORDS);
        let partial = folder.join(format!(".{name}"));
        fs::write(&partial, data)?;
        Ok(fs::rename(partial, folder.join(format!("{name}.json")))?)
    }
    /// Remove what is not of a finished type from the staged folder, and record the rest.
    fn tidy(&self) -> Result<()> {
        let root = self.tmp.path();
        let folders = [root.join("plans"), root.join(RECORDS)];
        for folder in &folders {
            fs::create_dir_all(folder)?;
        }
        for folder in [root]
            .into_iter()
            .chain(folders.iter().map(PathBuf::as_path))
        {
            for entry in fs::read_dir(folder)? {
                let p = entry?.path();
                let stem = p.file_stem().unwrap_or_default();
                let kept = folders.contains(&p)
                    || p == folders[1].join("fetch.json")
                    || self.finished().any(|(name, _)| stem == name.as_str());
                if !kept {
                    web::remove(&p)?;
                }
            }
        }
        self.record("fetch", &self.purpose)?;
        for (name, entry) in self.finished() {
            self.record(name, &serde_json::to_vec(entry)?)?;
        }
        Ok(())
    }
    /// Take over the types that a broken fetch with the same purpose finished and whose files
    /// are as it wrote them; remove everything else it left.
    fn resume(&mut self, types: &[(&str, &'static str, &str)]) -> Result<()> {
        let root = self.tmp.path().to_owned();
        let records = root.join(RECORDS);
        if fs::read(records.join("fetch.json")).is_ok_and(|b| b == self.purpose) {
            for &(_, name, _) in types {
                let entry = pipeline::read_json(&records.join(format!("{name}.json")));
                let digest = web::hash(&root.join(format!("{name}.parquet")));
                if let (Ok(entry), Ok(digest)) = (entry, digest)
                    && entry["sha256"] == digest
                    && root.join("plans").join(format!("{name}.txt")).is_file()
                {
                    self.meta["types"][name] = entry;
                    self.taken_over.push(name.to_owned());
                }
            }
        }
        self.tidy()
    }
}
/// Leave the finished types of a broken fetch on the disk for the next one, and name their
/// folders in its error.
fn keep(jobs: Vec<Pending>, error: anyhow::Error) -> anyhow::Error {
    let mut kept = vec![];
    for mut p in jobs {
        // the next fetch takes the whole fetch that --force was to replace
        if p.finished().next().is_none() || p.dir.exists() || p.tidy().is_err() {
            continue;
        }
        p.tmp.retain();
        let names: Vec<_> = p.finished().map(|(name, _)| name.as_str()).collect();
        let bytes: u64 = p
            .finished()
            .filter_map(|(_, t)| t["file_bytes"].as_u64())
            .sum();
        kept.push(format!(
            "{} ({}; {:.1} MB)",
            p.tmp.path().display(),
            names.join(", "),
            bytes as f64 / 1e6
        ));
    }
    if kept.is_empty() {
        return error;
    }
    let kept = kept.join(" and ");
    error.context(format!(
        "fetch again to go on from the finished types in {kept}"
    ))
}
/// Remove what broken fetches left of the release folder `dir`, when it is whole, and of other
/// releases beside it. A folder another process is writing stays.
fn clear(dir: &Path) {
    for entry in fs::read_dir(dir.with_file_name(""))
        .into_iter()
        .flatten()
        .flatten()
    {
        let name = entry.file_name();
        let left = name
            .to_str()
            .and_then(|n| n.strip_prefix('.')?.strip_suffix(".partial"));
        if let Some(left) = left.map(|n| dir.with_file_name(n))
            && (left != *dir || dir.exists())
        {
            // the staged folder, emptied, goes with the value that holds its lock
            drop(web::staging(&left));
        }
    }
}
/// The release asked for, else the catalogue's newest.
fn release(args: &Args, web: &Web<'_>) -> Result<String> {
    match &args.release {
        Some(r) => Ok(web::leaf(r)?.into()),
        None => latest(web, &args.catalog),
    }
}
/// What a fetch of the areas with `--force` asks for: the bytes and the row groups of each type.
/// Nothing is written but the footers it reads, into the cache every fetch uses.
pub fn sizes(args: &Args, s: &Bake, areas: &[String], cancel: &AtomicBool) -> Result<Value> {
    let web = Web::new(args, cancel)?;
    let mut boxes = vec![];
    for name in areas {
        let area = areas::load(&args.areas_path().join(format!("{name}.toml")))?;
        boxes.push(region(&area, s, args.margin)?.1);
    }
    let release = release(args, &web)?;
    let catalog = Some(args.catalog.as_str());
    let pool = pool(web.cfg.download.footers_at_a_time)?;
    let mut types = json!({});
    let (mut bytes, mut groups) = (0, 0);
    for kind @ (_, name, _) in wanted(s, &web.cfg) {
        let found = pool
            .install(|| scan(&web, &args.source, &release, kind, &boxes, catalog, None))
            .with_context(|| format!("size of {name}"))?;
        types[name] = json!({"bytes":found.asked,"row_groups":found.scanned});
        bytes += found.asked;
        groups += found.scanned;
    }
    Ok(
        json!({"areas":areas,"release":release,"types":types,"total":{"bytes":bytes,"row_groups":groups}}),
    )
}
pub fn fetch(args: &Args, s: &Bake, areas: &[String], cancel: &AtomicBool) -> Result<Value> {
    let mut jobs = vec![];
    match fetch_into(args, s, areas, cancel, &mut jobs) {
        Ok(reports) => Ok(json!(reports)),
        Err(e) => Err(keep(jobs, e)),
    }
}
/// Fetch the areas, each held in `jobs` from the opening of its staged folder to its
/// publication; their manifests.
fn fetch_into(
    args: &Args,
    s: &Bake,
    areas: &[String],
    cancel: &AtomicBool,
    jobs: &mut Vec<Pending>,
) -> Result<Vec<Value>> {
    let web = Web::new(args, cancel)?;
    let types = wanted(s, &web.cfg);
    let mut pending = vec![];
    for name in areas {
        let a = areas::load(&args.areas_path().join(format!("{name}.toml")))?;
        let (r, b) = region(&a, s, args.margin)?;
        pending.push((name, a, r, b))
    }
    let release = release(args, &web)?;
    let raw = args.data_dir.join("raw");
    let clock = Instant::now();
    let started = web::now();
    // the statement of a type settles its rows and their order
    let digests: BTreeMap<_, _> = types
        .iter()
        .map(|&(_, name, sql)| (name, web::sha(sql.as_bytes())))
        .collect();
    for (name, a, r, bbox) in pending {
        let dir = raw.join(name).join(&release);
        clear(&dir);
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
            for &(_, ty, _) in &types {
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
        let tmp = if args.force {
            web::staging(&dir)
        } else {
            web::Staging::open(&dir)
        };
        let tmp = tmp.with_context(|| format!("fetch of {name}"))?;
        let mut outline = if a["tiles"].is_array() {
            json!({"tiles":a["tiles"],"box":a["box"]})
        } else {
            json!({"anchor":a["anchor"],"polygon":a["polygon"],"size_m":a["size_m"],"box":a["box"]})
        };
        if outline["box"].is_null() {
            outline["box"] = json!(bbox)
        }
        let meta = json!({"area":name,"name":a["name"].as_str().unwrap_or(name),"outline":outline,"box":bbox,"region":r,"release":release,"catalog":args.catalog,"source":args.source,"fetched_at":started,"tool":tool(),"spatial_extension":false,"access":if args.source.contains("://"){"anonymous S3, no credentials"}else{"local files"},"settings":web.cfg,"types":{}});
        let purpose = json!({"release":release,"source":args.source,"box":bbox,"region":meta["region"],"types":digests,"tool":tool()});
        jobs.push(Pending {
            dir,
            tmp,
            meta,
            bbox,
            purpose: serde_json::to_vec(&purpose)?,
            taken_over: vec![],
        });
        jobs.last_mut().unwrap().resume(&types)?;
    }
    if jobs.is_empty() {
        return Ok(vec![]);
    }
    // The shared scan and DuckDB's spill files live in the first area's staging folder,
    // under its lock, and leave it before it is published.
    let work = jobs[0].tmp.path().join(".work");
    let limits = &web.cfg.download;
    let statements = Statements::new(&work, args.threads(), limits)?;
    let source = work.join("read.parquet");
    let mut total = 0;
    let pool = pool(limits.footers_at_a_time.max(limits.groups_at_a_time))?;
    for kind @ (_, name, template) in types {
        // The boxes choose the row groups read, not the rows of an area: its own statement
        // takes those, in an order that no other area's rows change.
        let lacking = jobs.iter().filter(|p| p.lacks(name));
        let boxes: Vec<_> = lacking.map(|p| p.bbox).collect();
        if boxes.is_empty() {
            continue;
        }
        let mut take = || -> Result<u64> {
            let t = Instant::now();
            let scan = pool.install(|| {
                let catalog = Some(args.catalog.as_str());
                scan(
                    &web,
                    &args.source,
                    &release,
                    kind,
                    &boxes,
                    catalog,
                    Some(&source),
                )
            })?;
            for p in jobs.iter_mut().filter(|p| p.lacks(name)) {
                check(cancel)?;
                let path = p.tmp.path().join(format!("{name}.parquet"));
                statements.run((name, template), &source, p.bbox, &path, cancel)?;
                let rows = ParquetMetaDataReader::new()
                    .parse_and_finish(&raw::open(&path)?)?
                    .file_metadata()
                    .num_rows();
                let plan = format!("plans/{name}.txt");
                fs::write(p.tmp.path().join(&plan), &scan.plan)?;
                let entry = json!({"file":format!("{name}.parquet"),"rows":rows,"sha256":web::hash(&path)?,"file_bytes":path.metadata()?.len(),"source_files":{"listed":scan.files,"read":scan.choice.read,"left_out":scan.choice.left_out,"all_read_because":scan.choice.all_because},"run_seconds":t.elapsed().as_secs_f64(),"run_bytes_read":scan.bytes,"run_arrow_bytes":0,"run_arrow_peak_bytes":0,"plan":plan});
                p.record(name, &serde_json::to_vec(&entry)?)?;
                p.meta["types"][name] = entry;
            }
            Ok(scan.bytes)
        };
        total += take().with_context(|| format!("fetch {name}"))?;
    }
    let names = jobs
        .iter()
        .map(|p| p.meta["area"].clone())
        .collect::<Vec<_>>();
    let version = statements.version();
    drop(statements);
    fs::remove_dir_all(&work)?;
    let mut reports = vec![];
    while let Some(p) = jobs.first_mut() {
        p.meta["duckdb"] = version.clone();
        p.meta["run"] = json!({"areas":names,"seconds":clock.elapsed().as_secs_f64(),"transfer":web.transfer(),"bytes_read":total,"arrow_peak_bytes":0,"retries":web.retries(),"note":"Compressed groups and footer bytes shared by areas. Native splicing bypasses the Arrow allocator."});
        if !p.taken_over.is_empty() {
            p.meta["run"]["taken_over"] = json!(p.taken_over);
        }
        pipeline::json_file(&p.tmp.path().join("manifest.json"), &p.meta)?;
        check(cancel)?;
        fs::remove_dir_all(p.tmp.path().join(RECORDS))?;
        p.tmp.publish(&p.dir)?;
        reports.push(jobs.remove(0).meta);
    }
    Ok(reports)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "reads the public Overture catalogue and a remote Parquet footer"]
    fn public_release() -> Result<()> {
        let args = Args::try_parse_from(["terrabake", "fetch", "kamikochi"])?;
        let cancel = AtomicBool::new(false);
        let mut web = Web::new(&args, &cancel)?;
        web.cfg.retries.client_attempts = 2;
        web.cfg.retries.type_retries = 0;
        web.cfg.timeouts.s3_request_s = (&json!(30)).try_into()?;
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
    fn bucket_address_in_the_region_of_the_settings() -> Result<()> {
        let args = Args::try_parse_from(["terrabake", "fetch", "kamikochi"])?;
        let shipped = settings::fetch(json!({}))?;
        assert_eq!(shipped.download.region, "us-west-2");
        let at = |region: &str| address(&args.source, region);
        let host = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/";
        assert_eq!(at("us-west-2")?, (host.into(), "release".into()));
        assert!(
            at("eu-north-1")?
                .0
                .ends_with(".s3.eu-north-1.amazonaws.com/")
        );
        Ok(())
    }
    #[test]
    fn region_contains_midpoints() -> Result<()> {
        let a =
            areas::normalize(&json!({"name":"demo","anchor":[139.75,35.68],"size_m":[2000,2000]}))?;
        let s = settings::shipped()?;
        let (r, b) = region(&a, &s, Some(0.))?;
        assert_eq!(r["parts"][0]["tiles"], json!({"i":[-1,0],"j":[-1,0]}));
        assert!(contains(b, serde_json::from_value(a["box"].clone())?));
        assert!(region(&a, &s, Some(-1.)).is_err());
        Ok(())
    }
}
