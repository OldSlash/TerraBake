//! Tile coverage, PMTiles v3 and requests for both elevation providers.
use super::*;
use acquire::{Box4, border, contains, union};
use rayon::prelude::*;
use settings::{Bake, Service};
use std::f64::consts::TAU;
use std::{io::Read, time::Instant};
use web::Web;

fn pad([w, s, e, n]: Box4, m: f64) -> Box4 {
    let (sin, cos) = math::sincos(((s + n) * 0.5).to_radians());
    let ecc = 0.0066943799901413165;
    let r = (1. - ecc * sin * sin).sqrt();
    let dx = (m * r / (6378137. * cos)).to_degrees();
    let dy = (m * r * r * r / (6378137. * (1. - ecc))).to_degrees();
    [w - dx, s - dy, e + dx, n + dy]
}
fn indices(boxes: &[Box4], z: u32, m: f64) -> BTreeSet<(i32, i32)> {
    let mut result = BTreeSet::new();
    let scale = 1i32 << z;
    let index = |v: f64| ((v * scale as f64).floor() as i32).clamp(0, scale - 1);
    let x = |a: f64| index((a + 180.) / 360.);
    let y = |a: f64| {
        index(
            0.5 - math::atanh(math::sincos(a.clamp(-85.05112878, 85.05112878).to_radians()).0)
                / TAU,
        )
    };
    for b in boxes {
        let [w, s, e, n] = pad(*b, m);
        for i in x(w)..=x(e) {
            for j in y(n)..=y(s) {
                result.insert((i, j));
            }
        }
    }
    result
}
fn tile_id(mut x: i32, mut y: i32) -> usize {
    let mut d = ((1 << 24) - 1) / 3;
    for i in (0..12).rev() {
        let k = 1 << i;
        let a = i32::from(x & k != 0);
        let b = i32::from(y & k != 0);
        d += k * k * ((3 * a) ^ b);
        if b == 0 {
            if a == 1 {
                x = k - 1 - x;
                y = k - 1 - y
            }
            std::mem::swap(&mut x, &mut y)
        }
    }
    d as usize
}
fn slice(b: &[u8], offset: usize, len: usize, method: u8) -> Result<Vec<u8>> {
    let v = b
        .get(offset..offset.checked_add(len).context("PMTiles offset overflow")?)
        .context("PMTiles range")?;
    if method == 1 {
        return Ok(v.into());
    }
    ensure!(method == 2, "unknown PMTiles compression");
    let mut out = vec![];
    flate2::read::GzDecoder::new(v)
        .take(64 << 20)
        .read_to_end(&mut out)?;
    Ok(out)
}
#[derive(Default, Clone, Copy)]
struct Entry {
    id: usize,
    run: usize,
    len: usize,
    offset: usize,
}
fn directory(data: &[u8]) -> Result<Vec<Entry>> {
    let mut it = data.iter();
    let mut next = || -> Result<usize> {
        let mut n = 0;
        for shift in (0..64).step_by(7) {
            let &b = it.next().context("short PMTiles varint")?;
            n |= ((b & 127) as usize) << shift;
            if b < 128 {
                return Ok(n);
            }
        }
        bail!("bad PMTiles varint")
    };
    let n = next()?;
    ensure!(n <= data.len() / 4, "bad PMTiles count");
    let mut a = vec![Entry::default(); n];
    let mut id = 0usize;
    for t in &mut a {
        id = id.checked_add(next()?).context("bad PMTiles id")?;
        t.id = id
    }
    for t in &mut a {
        t.run = next()?
    }
    for t in &mut a {
        t.len = next()?
    }
    let mut end = 0;
    for t in &mut a {
        t.offset = next()?.checked_sub(1).unwrap_or(end);
        end = t.offset.checked_add(t.len).context("bad PMTiles length")?
    }
    Ok(a)
}
fn coverage(b: &[u8], boxes: &[Box4], m: f64) -> Result<Value> {
    ensure!(
        b.len() >= 127 && &b[..8] == b"PMTiles\x03",
        "expected PMTiles v3"
    );
    let u = |k: usize| u64::from_le_bytes(b[k..k + 8].try_into().unwrap()) as usize;
    let root = directory(&slice(b, u(8), u(16), b[97])?)?;
    let mut leaves = HashMap::new();
    let mut sources = json!({});
    let mut tiles = json!({});
    for (x, y) in indices(boxes, 12, m) {
        let id = tile_id(x, y);
        let mut entries = &root;
        for level in 0..4 {
            let Some(i) = entries.partition_point(|t| t.id <= id).checked_sub(1) else {
                break;
            };
            let t = entries[i];
            if t.run == 0 {
                ensure!(level < 3, "PMTiles nested too deeply");
                if let std::collections::hash_map::Entry::Vacant(v) = leaves.entry(t.offset) {
                    v.insert(directory(&slice(
                        b,
                        u(40).saturating_add(t.offset),
                        t.len,
                        b[97],
                    )?)?);
                }
                entries = &leaves[&t.offset];
                continue;
            }
            if id - t.id < t.run {
                let data: Value = serde_json::from_slice(&slice(
                    b,
                    u(56).saturating_add(t.offset),
                    t.len,
                    b[98],
                )?)?;
                let items = data.as_object().context("invalid coverage tile")?;
                tiles[format!("12/{x}/{y}")] = json!(items.keys().collect::<BTreeSet<_>>());
                for (k, item) in items {
                    if sources[k].is_null() {
                        for f in ["name", "producer", "license", "resolution", "website"] {
                            sources[k][f] = item[f].clone()
                        }
                    }
                }
            }
            break;
        }
    }
    Ok(json!({"sources":sources,"tiles":tiles}))
}
/// The edge of a pixel of zoom `z` at a latitude, in metres, for tiles of `px` pixels.
pub fn pixel(z: u32, lat: f64, px: f64) -> f64 {
    TAU * 6378137. * math::sincos(lat.to_radians()).1 / (px * (1 << z) as f64)
}
/// The zoom to ask Mapterhorn for and how it was chosen: `by_hand` where the settings name
/// one, else the coarsest from `min` to `max` fine enough for grid points `cell` metres apart
/// and for the finest of the sources.
pub fn choose(
    (min, max, by_hand): (u32, Option<u32>, Option<u32>),
    sources: &Value,
    cell: f64,
    lat: f64,
) -> Result<(u32, Value)> {
    let fine = sources
        .as_object()
        .context("bad sources")?
        .values()
        .filter_map(|v| v["resolution"].as_f64())
        .min_by(f64::total_cmp)
        .unwrap_or(0.);
    let rule = max.map(|max| {
        (min..=max)
            .find(|&z| pixel(z, lat, 512.) <= cell.max(fine) * 0.5)
            .unwrap_or(max)
    });
    let asked = by_hand.or(rule).context("missing max_zoom")?;
    ensure!(asked >= min, "zoom below min_zoom");
    Ok((
        asked,
        json!({"asked":asked,"rule":rule,"set_by_hand":by_hand.is_some()}),
    ))
}
pub fn recommendation(sources: &Value, edge: f64) -> Value {
    let Some((key, s)) = sources.as_object().and_then(|m| {
        m.iter().min_by(|a, b| {
            a.1["data_resolution_m"]
                .as_f64()
                .partial_cmp(&b.1["data_resolution_m"].as_f64())
                .unwrap()
        })
    }) else {
        return Value::Null;
    };
    let data = s["data_resolution_m"].as_f64().unwrap_or(edge);
    let mut d = ((2. * data - 1e-9).ceil().max(1.)) * 0.5;
    while d < edge && ((edge / d).round() * d - edge).abs() > 1e-9 * edge {
        d += 0.5
    }
    json!({"source":key,"data_resolution_m":data,"tile_edge_m":edge,"spacing_m":d.min(edge),"sources":sources})
}
pub fn covers(old: &Value, named: &Value) -> bool {
    let v = &old["area_tiles"];
    v["mode"] == named["mode"]
        && v["size_m"].as_f64() == named["size_m"].as_f64()
        && named["grids"].as_array().is_some_and(|gs| {
            gs.iter().all(|g| {
                v["grids"].as_array().is_some_and(|items| {
                    items.iter().any(|a| {
                        a["system"] == g["system"]
                            && a["strip"] == g["strip"]
                            && a["tiles"].as_array().is_some_and(|ts| {
                                g["tiles"]
                                    .as_array()
                                    .unwrap()
                                    .iter()
                                    .all(|t| ts.contains(t))
                            })
                    })
                })
            })
        })
}
pub fn region(a: &Value, s: &Bake, cell: f64) -> Result<(Value, Vec<Box4>)> {
    let mut boxes = vec![];
    let mut named = vec![];
    for (g, ts) in grids(a, s)? {
        let steps = (g.size / cell).round();
        ensure!(
            (1.0..1e7).contains(&steps) && (steps * cell - g.size).abs() <= 1e-9 * g.size,
            "cell_m must divide tile size"
        );
        for &t in &ts {
            boxes.push(border(&g, g.extent(t, t, 0.), cell))
        }
        // the manifest names the tiles sorted by i, then j
        let mut ts = ts;
        ts.sort_unstable();
        let mut entry = json!({"system":g.system(),"tiles":ts});
        if let Some(k) = g.strip {
            entry["strip"] = json!(k)
        }
        named.push(entry)
    }
    Ok((
        json!({"mode":s.tiles.mode,"size_m":s.tiles.size_m,"grids":named}),
        boxes,
    ))
}
pub fn fetch(args: &Args, s: &Bake, name: &str, cancel: &AtomicBool) -> Result<Value> {
    let path = args.settings.as_deref();
    let cfg = settings::terrain(read_toml(path.unwrap_or(Path::new("terrain.toml")))?)?;
    let cell = cfg.grid.cell_m.get();
    let margin = (3. * cell).max(50.);
    let timeout = cfg.requests.timeout_s.get();

    let area = areas::load(&args.areas_path().join(format!("{name}.toml")))?;
    let (named, boxes) = region(&area, s, cell)?;
    let b = pad(union(boxes.iter().copied()), margin);
    let provider = cfg
        .providers
        .iter()
        .find(|p| p.boxes().any(|r| contains(r, b)))
        .context("no terrain provider covers region")?;
    let lat = 0f64.clamp(b[1], b[3]).abs();
    let web = Web::new(args, cancel)?;
    let start = Instant::now();
    let now = web::now();
    let date = &now[..10];
    let dir = args
        .data_dir
        .join("raw")
        .join(name)
        .join("terrain")
        .join(date);
    if !args.force
        && let Ok(old) = pipeline::read_json(&dir.join("manifest.json"))
        && covers(&old, &named)
        && old["provider"]["name"] == provider.name()
        && match &provider.service {
            Service::Gsi { .. } => true,
            Service::Mapterhorn(p) => {
                let (z, _) = choose(p.zooms(), &old["coverage"]["sources"], cell, lat)?;
                old["zoom"]["asked"].as_u64().unwrap_or(0) >= z.into()
            }
        }
    {
        return Ok(old);
    }
    let tmp = web::staging(&dir).with_context(|| format!("terrain fetch of {name}"))?;
    let mut meta = json!({"area":name,"name":area["name"].as_str().unwrap_or(name),"box":area["box"],"region":b,"area_tiles":named,"provider":{"name":provider.name(),"version":null},"date":date,"fetched_at":now,"tool":tool(),"settings":cfg,"fetch_settings":web.cfg,"margin_m":margin});
    let mut pending = BTreeSet::new();
    let mut requests = 0;
    let mut found = json!({});
    let table: Value = toml::from_str(include_str!("../resources/terrain_sources.toml"))?;
    let mut insert = |layer: &str, z: u32| {
        for (x, y) in indices(&boxes, z, margin) {
            pending.insert((layer.to_string(), z, x, y));
        }
    };
    // a tile Mapterhorn does not serve is taken from a coarser one, down to this zoom
    let mut coarsest = None;
    match &provider.service {
        Service::Gsi { levels } => {
            for l in levels {
                insert(&l.layer, l.zoom);
            }
        }
        Service::Mapterhorn(p) => {
            let version: Value = serde_json::from_slice(
                &web.download(&p.version, "Mapterhorn version", timeout)?
                    .bytes,
            )?;
            ensure!(!version["version"].is_null(), "missing version");
            meta["provider"]["version"] = version["version"].clone();
            let r = web.download(&p.coverage_index, "Mapterhorn coverage index", timeout)?;
            requests += 2;
            let mut cov = coverage(&r.bytes, &boxes, margin)?;
            cov["index"] = json!(p.coverage_index);
            cov["etag"] = r.etag;
            cov["last_modified"] = r.modified;
            let sources = &cov["sources"];
            let (z, choice) = choose(p.zooms(), sources, cell, lat)?;
            meta["zoom"] = choice;
            let pix = pixel(p.max_zoom.unwrap_or(z), lat, 512.);
            for (k, v) in sources.as_object().unwrap() {
                let f = v["resolution"].as_f64().unwrap_or(0.);
                found[k] = json!({"resolution_m":f,"pixel_m":pix,"data_resolution_m":f.max(pix)})
            }
            meta["coverage"] = cov;
            coarsest = Some(p.min_zoom);
            insert("mapterhorn", z)
        }
    }
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(cfg.requests.at_a_time)
        .build()?;
    let mut stored = vec![];
    let mut absent = vec![];
    while !pending.is_empty() {
        requests += pending.len();
        let batch = std::mem::take(&mut pending).into_iter().collect::<Vec<_>>();
        let replies = pool.install(|| {
            batch
                .par_iter()
                .map(|(layer, z, x, y)| -> Result<Value> {
                    let path = provider
                        .url
                        .replace("{layer}", layer)
                        .replace("{z}", &z.to_string())
                        .replace("{x}", &x.to_string())
                        .replace("{y}", &y.to_string());
                    let r = web.get(&path, &format!("tile {layer} {z}/{x}/{y}"), timeout, None)?;
                    let mut entry = json!({"level":layer,"zoom":z,"x":x,"y":y});
                    if r.status == 404 {
                        return Ok(entry);
                    }
                    ensure!(r.status == 200, "bad tile reply");
                    let ext = if coarsest.is_none() { "png" } else { "webp" };
                    let file = format!("tiles/{layer}/{z}/{x}/{y}.{ext}");
                    let dest = tmp.path().join(&file);
                    fs::create_dir_all(dest.parent().unwrap())?;
                    fs::write(dest, &r.bytes)?;
                    entry["file"] = json!(file);
                    entry["bytes"] = json!(r.bytes.len());
                    entry["sha256"] = json!(web::sha(&r.bytes));
                    entry["etag"] = r.etag;
                    entry["last_modified"] = r.modified;
                    Ok(entry)
                })
                .collect::<Result<Vec<_>>>()
        })?;
        let gaps = batch
            .iter()
            .zip(&replies)
            .filter(|(_, e)| e["file"].is_null())
            .map(|(&(_, z, x, y), _)| (z, x, y))
            .collect::<BTreeSet<_>>();
        for ((layer, z, x, y), entry) in batch.into_iter().zip(replies) {
            if entry["file"].is_null() {
                if let Some(coarsest) = coarsest {
                    ensure!(z > coarsest, "no Mapterhorn tile {z}/{x}/{y}");
                    pending.insert((layer, z - 1, x / 2, y / 2));
                }
                absent.push(entry)
            } else {
                // the coarser tile under a stored tile that shares an edge or a corner with
                // an absent one, so that its points beside the absent tile find their pixels
                if coarsest.is_some_and(|c| z > c)
                    && (-1..=1).any(|dx: i64| {
                        (-1..=1).any(|dy: i64| {
                            gaps.contains(&(z, (x as i64 + dx) as _, (y as i64 + dy) as _))
                        })
                    })
                {
                    pending.insert((layer.clone(), z - 1, x / 2, y / 2));
                }
                stored.push(entry)
            }
        }
    }
    if let Service::Gsi { levels } = &provider.service {
        for l in levels {
            if stored.iter().any(|t| t["level"] == l.layer) {
                let res = table["sources"][&l.source]["resolution_m"]
                    .as_f64()
                    .unwrap_or(0.);
                let pix = pixel(l.zoom, lat, 256.);
                found[&l.source] =
                    json!({"resolution_m":res,"pixel_m":pix,"data_resolution_m":res.max(pix)})
            }
        }
    }
    meta["recommendation"] = recommendation(&found, s.tiles.size_m);
    meta["tiles"] = Value::Array(stored);
    meta["absent"] = Value::Array(absent);
    meta["run"] = json!({"requests":requests,"seconds":start.elapsed().as_secs_f64(),"retries":web.retries()});
    pipeline::json_file(&tmp.path().join("manifest.json"), &meta)?;
    check(cancel)?;
    web::publish(tmp, &dir)?;
    Ok(meta)
}
