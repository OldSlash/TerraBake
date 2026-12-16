use super::*;
use acquire::{Box4, contains};
pub struct Prepared {
    pub config: Value,
    pub options: Value,
    pub baked: PathBuf,
    pub entries: Vec<(String, String, Value)>,
    pub steps: Vec<String>,
}
pub fn prepare(api: &Api, v: &Value, preview: bool) -> Result<Prepared> {
    only(
        v,
        &[
            "areas",
            "steps",
            "preset",
            "changes",
            "unset",
            "options",
            "baked_dir",
        ],
    )?;
    let mut steps = vec![];
    if let Some(a) = v.get("steps") {
        for k in a.as_array().context("expected steps")? {
            let k = string(k)?;
            ensure!(STEPS.contains(&k) || k == BASE, "unknown step {k}");
            steps.push(k.to_owned())
        }
    }
    if steps.is_empty() {
        ensure!(preview, "a run needs at least one step");
        steps = STEPS.map(str::to_owned).to_vec()
    }
    let base = steps.iter().any(|s| s == BASE);
    ensure!(!base || steps.len() == 1, "fetch-basemap must run alone");
    if base {
        read_toml(Path::new("basemap.toml"))?;
    }
    let (config, options) = config::resolve(
        &api.data,
        v,
        !preview && steps.iter().any(|k| k.ends_with("-terrain"))
            || v["steps"].as_array().is_some_and(|a| {
                a.iter()
                    .any(|k| k == "fetch-terrain" || k == "bake-terrain")
            }),
    )?;
    let mut s = config["bake"].clone();
    validate_settings(&mut s)?;
    let baked = match v["baked_dir"].as_str() {
        None | Some("") => api.data.join("baked"),
        Some(p) => PathBuf::from(p),
    };
    let baked = under(&api.data, &baked)?;
    let mut entries = vec![];
    let mut keys = BTreeSet::new();
    if let Some(a) = v.get("areas") {
        for r in a.as_array().context("areas must be a list")? {
            let folder = r["folder"].as_str().unwrap_or("");
            let inline = !r["inline"].is_null();
            let key = r["key"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or(if inline { "new-area" } else { "" });
            valid(key)?;
            ensure!(keys.insert(key), "duplicate area {key}");
            let area = if inline {
                ensure!(preview, "inline areas are only allowed for checks");
                areas::normalize(&r["inline"])?
            } else {
                ensure!(
                    api.folders.iter().any(|p| posix(p) == folder),
                    "unknown area folder"
                );
                areas::load(&under(
                    Path::new(folder),
                    &Path::new(folder).join(format!("{key}.toml")),
                )?)?
            };
            ensure!(
                s["tiles"]["mode"] == "grid" || area["anchor"].is_array(),
                "point mode needs an anchor"
            );
            entries.push((folder.to_owned(), key.to_owned(), area));
        }
    }
    ensure!(
        base == entries.is_empty(),
        "fetch-basemap takes no area and other steps require areas"
    );
    Ok(Prepared {
        config,
        options,
        baked,
        entries,
        steps,
    })
}
fn terrain(
    m: &Value,
    cfg: &Value,
    edge: f64,
    area: &Value,
    s: &Value,
    path: &Path,
) -> Result<Value> {
    let cell = num(&cfg["grid"]["cell_m"])?;
    let (named, _) = elevation::region(area, s, cell)?;
    let mut sources = BTreeSet::new();
    if let Some(obj) = m["coverage"]["sources"].as_object() {
        sources.extend(obj.keys().cloned())
    } else if let Some(ps) = m["settings"]["providers"].as_array() {
        for p in ps {
            if p["name"] == m["provider"]["name"]
                && let Some(levels) = p["levels"].as_array()
            {
                sources.extend(
                    levels
                        .iter()
                        .filter_map(|l| l["source"].as_str().map(str::to_owned)),
                )
            }
        }
    }
    let table: Value = toml::from_str(include_str!("../../src/citybake_cli/terrain_sources.toml"))?;
    let unknown = sources
        .iter()
        .filter(|k| {
            !table["sources"].as_object().unwrap().keys().any(|n| {
                n == *k
                    || n.strip_suffix('*')
                        .is_some_and(|prefix| k.starts_with(prefix))
            })
        })
        .collect::<Vec<_>>();
    let mut out = json!({"date":m["date"],"folder":posix(path),"covers":elevation::covers(m,&named),"sources":sources,"uncredited_sources":unknown,"recommendation":null});
    let rec = elevation::recommendation(&m["recommendation"]["sources"], edge);
    if let Some(d) = rec["spacing_m"].as_f64() {
        out["recommendation"] = json!({"spacing_m":d,"source":rec["source"],"resolution_m":rec["data_resolution_m"],"tile_edge_m":edge,"finer":cell<d})
    }
    if m["provider"]["name"] == "mapterhorn"
        && let Some(provider) = cfg["providers"]
            .as_array()
            .and_then(|a| a.iter().find(|p| p["name"] == "mapterhorn"))
    {
        let lat = 0f64
            .clamp(num(&m["region"][1])?, num(&m["region"][3])?)
            .abs();
        let (z, choice) = elevation::choose(provider, &m["coverage"]["sources"], cell, lat)?;
        let old = m["zoom"]["asked"].as_u64().unwrap_or(0);
        out["zoom"] = choice;
        out["needs_force"] = if old < (z as u64) {
            json!({"asked":old,"now":z})
        } else {
            Value::Null
        };
    }
    Ok(out)
}
pub fn check_run(api: &Api, body: &Value) -> Result<Value> {
    let plan = prepare(api, body, true)?;
    let mut s = plan.config["bake"].clone();
    validate_settings(&mut s)?;
    let mut out = vec![];
    let edge = num(&s["tiles"]["size_m"])?;
    let margin = num(&s["tiles"]["margin_m"])?;
    for (idx, (folder, key, a)) in plan.entries.iter().enumerate() {
        let mut entry = areas::preview(a, &s)?;
        entry["folder"] = json!(folder);
        entry["key"] = json!(key);
        entry["inline"] = json!(!body["areas"][idx]["inline"].is_null());
        let (region, bbox) = acquire::region(a, &s, None)?;
        let mut shapes = vec![];
        let mut parts = vec![];
        let mut tiles = 0;
        let mut chunks = 0;
        let mut peak = 0f64;
        let mut seconds = 0.;
        let mut far = 0f64;
        let mut replaces = BTreeSet::new();
        let has = |k: &str| plan.steps.iter().any(|n| n == k);
        for (i, (g, mut ts)) in grids(a, &s)?.into_iter().enumerate() {
            ts.sort();
            tiles += ts.len();
            for chunk in pipeline::chunks(&ts, num(&s["tiles"]["chunk"])? as usize) {
                chunks += 1;
                let [lo, hi] = bounds(chunk.iter().copied());
                let [w, s, e, n] = g.extent(lo, hi, margin);
                let net = (e - w) * (n - s) / 1e6;
                let area = chunk.len() as f64 * edge * edge / 1e6;
                seconds += 0.146 * area + 0.123 * net;
                peak = peak.max(6.29 * area + 1.79 * net);
                far = far.max((w + margin).abs()).max((e - margin).abs())
            }
            let squares = ts
                .iter()
                .map(|&t| {
                    let [w, s, e, n] = g.extent(t, t, 0.);
                    [[w, s], [e, s], [e, n], [w, n]].map(|p| g.inverse(p))
                })
                .collect::<Vec<_>>();
            let mut sh = json!({"mode":g.mode(),"system":g.system(),"tiles":ts,"squares":squares});
            if let Some(k) = g.strip {
                sh["strip"] = json!(k)
            }
            shapes.push(sh);
            let part = &region["parts"][i];
            let extent: Box4 = serde_json::from_value(part["extent_m"].clone())?;
            parts.push(json!({"box":part["box"],"ring":areas::ring(&g,extent)}));
            let dir = if g.strip.is_some() {
                plan.baked.join("grid").join(g.folder())
            } else {
                plan.baked.join(key)
            };
            let terrain_dir = if g.strip.is_some() {
                dir.clone()
            } else {
                dir.join("tiles")
            };
            if has("bake") && dir.is_dir()
                || has("bake-terrain")
                    && paths(&terrain_dir)
                        .iter()
                        .any(|f| posix(f).ends_with(".terrain.parquet"))
            {
                replaces.insert(posix(&dir) + "/");
            }
        }
        for (step, suffix) in [("bake", "city"), ("bake-terrain", "terrain")] {
            let target = plan.baked.join(format!("{key}.{suffix}.parquet"));
            if target.is_file() && (has("join") || has(step) && s["output"]["join"] == true) {
                replaces.insert(posix(&target));
            }
        }
        entry["replaces"] = json!(replaces);
        entry["tiles"] = json!(tiles);
        entry["chunks"] = json!(chunks);
        if has("bake")
            && let Some(message) = pipeline::extras_warning(&s)
        {
            entry["extras_warning"] = json!(message);
        }
        entry["warning"] = json!(format!(
            "{key}: {tiles} tiles of {edge} m in {chunks} chunks, margin {margin} m. Reference estimate {peak:.1} MB per chunk and {seconds:.1} s based on Osaka. Distortion {:.3} cm per km at {:.1} km from the central meridian.",
            50000. * (far / 6371000.).powi(2),
            far / 1000.
        ));
        entry["grids"] = Value::Array(shapes);
        entry["fetch_region"] = json!({"box":bbox,"parts":parts});
        let root = api.data.join("raw").join(key);
        entry["fetch"] = if let Ok((path, m)) = raw::latest(&root) {
            json!({"release":m["release"],"folder":posix(&path),"covers":serde_json::from_value(m["box"].clone()).is_ok_and(|b|contains(b,bbox))})
        } else {
            Value::Null
        };
        entry["terrain_fetch"] = if let Ok((path, m)) = raw::latest(&root.join("terrain")) {
            terrain(&m, &plan.config["terrain"], edge, a, &s, &path)
                .unwrap_or_else(|e| json!({"error":e.to_string()}))
        } else {
            Value::Null
        };
        out.push(entry)
    }
    Ok(json!({"areas":out,"baked_dir":posix(&plan.baked),"steps":plan.steps}))
}
