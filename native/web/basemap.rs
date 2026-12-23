//! The base map of the panel: Natural Earth's files, checked and published as one folder.
use super::*;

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
