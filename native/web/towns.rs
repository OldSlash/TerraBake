//! The fetch of the list of towns: GeoNames' files, checked and published as one folder.
use super::*;

pub fn towns(args: &Args, cancel: &AtomicBool) -> Result<Value> {
    let s = read_toml(args.settings.as_deref().unwrap_or(Path::new("towns.toml")))?;
    keys(&s, &["source", "files", "requests"])?;
    keys(&s["source"], &["name", "licence", "url"])?;
    keys(&s["files"], &["towns", "regions"])?;
    keys(&s["requests"], &["timeout_s"])?;
    let source = leaf(string(&s["source"]["name"])?)?;
    let licence = string(&s["source"]["licence"])?;
    let url = string(&s["source"]["url"])?;
    let timeout = num(&s["requests"]["timeout_s"])?;
    let files = [
        ("towns", leaf(string(&s["files"]["towns"])?)?),
        ("regions", leaf(string(&s["files"]["regions"])?)?),
    ];
    ensure!(
        url.contains("{file}") && timeout > 0. && files[0].1 != files[1].1,
        "bad settings of the towns"
    );
    let web = Web::new(args, cancel)?;
    let dir = args.data_dir.join("towns").join(source);
    if !args.force
        && let Ok(m) = pipeline::read_json(&dir.join("manifest.json"))
        && let Some(items) = m["files"].as_array()
        && files.iter().all(|&(kind, f)| {
            items.iter().any(|v| {
                v["name"] == f && v["kind"] == kind && raw::verify(&dir.join(f), v).is_ok()
            })
        })
    {
        return Ok(m);
    }
    let tmp = staging(&dir)?;
    let start = Instant::now();
    let mut entries = vec![];
    for (kind, f) in files {
        let u = url.replace("{file}", f);
        let r = web.download(&u, f, timeout)?;
        let count = match kind {
            "towns" => crate::towns::check_towns(&r.bytes),
            _ => crate::towns::check_regions(&r.bytes),
        }
        .with_context(|| f.to_string())?;
        fs::write(tmp.path().join(f), &r.bytes)?;
        entries.push(json!({"kind":kind,"name":f,"url":u,"bytes":r.bytes.len(),"sha256":sha(&r.bytes),"etag":r.etag,"last_modified":r.modified,"rows":count}));
    }
    let m = json!({"source":source,"licence":licence,"url":url,"fetched_at":now(),"tool":tool(),"settings":s,"fetch_settings":web.cfg,"files":entries,"run":{"requests":entries.len(),"seconds":start.elapsed().as_secs_f64(),"retries":web.retries()}});
    pipeline::json_file(&tmp.path().join("manifest.json"), &m)?;
    check(cancel)?;
    publish(tmp, &dir)?;
    Ok(m)
}
