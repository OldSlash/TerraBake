//! Local tile lists and streaming world selections share the planner's strip grid.
use super::*;
use sha2::{Digest, Sha256};
pub type Tile = [i32; 3];
const MAX_TILES: usize = 128;
pub const EDGES: [u32; 7] = [1000, 2000, 4000, 8000, 12000, 16000, 20000];

fn edge(body: &Value) -> Result<f64> {
    let default = size()?;
    let Some(v) = body.get("size_m") else {
        return Ok(default);
    };
    let n = num(v)?;
    ensure!(
        n == default || EDGES.iter().any(|&e| e as f64 == n),
        refusal(Cause::TileSize { size: n }, "unsupported world tile size")
    );
    Ok(n)
}

pub fn size() -> Result<f64> {
    let edge = num(&read_toml(Path::new("world.toml"))?["tiles"]["size_m"])?;
    ensure!(
        (100.0..=20000.0).contains(&edge),
        "interactive tile size must be 100–20000 m"
    );
    Ok(edge)
}

/// Writes the tiles of the strips, with this edge, into a bake settings file and reads it.
fn layout(file: &mut Value, edge: f64) -> Result<settings::Bake> {
    file["tiles"]["mode"] = json!("grid");
    file["tiles"]["size_m"] = json!(edge);
    file["output"]["join"] = json!(false);
    let s = settings::bake(file.clone())?;
    // Grid coordinates are stored as signed 32-bit integers.
    ensure!(
        s.format.unit_m >= 0.005,
        refusal(
            Cause::UnitSmall { least: 0.005 },
            "unit too small for world grid"
        )
        .on(&["bake.format.unit_m"])
    );
    Ok(s)
}

pub fn city(baked: &Path, [k, i, j]: Tile) -> PathBuf {
    baked
        .join("grid")
        .join(k.to_string())
        .join(format!("{i}_{j}.city.parquet"))
}

fn published(path: &Path, g: &Grid, t: Q) -> bool {
    let Ok(data) = fs::read(path) else {
        return false;
    };
    let Ok((h, _)) = codec::inspect(data.into()) else {
        return false;
    };
    h["format"] == "citymap"
        && h["tile"] == g.tile(t)
        && h["system"] == g.system()
        && h["unit_m"].as_f64() == Some(g.unit)
        && join::read_sources(&path.with_extension("").with_extension(""), &h, None).is_ok()
}

/// The output folder of a request. Where it names none: that of every bake for the configured edge, and a
/// folder of its own for any other edge, and for the configured one too where the grid there has another.
fn destination(api: &Api, body: &Value) -> Result<PathBuf> {
    let dir = match body["baked_dir"].as_str() {
        None | Some("") => {
            let dir = api.data.join("baked");
            let n = edge(body)?;
            let held = pipeline::read_json(&dir.join("grid/set.json")).unwrap_or_default();
            if n == size()? && held["size_m"].as_f64().is_none_or(|edge| edge == n) {
                dir
            } else {
                dir.join(format!("world-{n}m"))
            }
        }
        Some(path) => PathBuf::from(path),
    };
    under(&api.data, &dir)?;
    under(&api.data, &dir.join("grid"))?;
    Ok(dir)
}

pub fn viewport(api: &Api, body: &Value) -> Result<Value> {
    only(body, &["box", "baked_dir", "unit_m", "size_m"])?;
    let [w, s, e, n]: [f64; 4] = serde_json::from_value(body["box"].clone())?;
    ensure!(
        -180. <= w && w < e && e <= 180. && -85.052 <= s && s < n && n <= 85.052,
        refusal(Cause::Request {}, "invalid viewport")
    );
    let edge = edge(body)?;
    let mut file = read_toml(Path::new("bake.toml"))?;
    if let Some(unit) = body.get("unit_m") {
        file["format"]["unit_m"] = unit.clone();
    }
    let cfg = layout(&mut file, edge)?;
    let baked = destination(api, body)?;
    let grid = Grid::new([0.5, 0.], Some(0), edge, cfg.format.unit_m)?;
    let meta = pipeline::prior(&baked.join("grid"), &grid)?;
    let mut result =
        json!({"size_m":edge,"limit":MAX_TILES,"zoom":false,"cells":[],"baked_dir":posix(&baked)});
    // Bound work before densification, including tall and narrow windows.
    let width = 112000. * (e - w) * 0f64.clamp(s, n).to_radians().cos() / edge;
    let height = 112000. * (n - s) / edge;
    if width > 80. || height > 80. || width * height > 2400. {
        result["zoom"] = json!(true);
        return Ok(result);
    }
    let mut cells = Vec::new();
    for (g, tiles) in grids(&json!({"box":[w,s,e,n]}), &cfg)? {
        let k = g.strip.unwrap();
        under(&api.data, &baked.join("grid").join(k.to_string()))?;
        for t @ [i, j] in tiles {
            let id = [k, i, j];
            let [l, b, r, u] = g.extent(t, t, 0.);
            let corners = [[l, b], [r, b], [r, u], [l, u]].map(|p| g.inverse(p));
            let path = city(&baked, id);
            let exists = path.is_file() && !path.is_symlink();
            let done = exists && meta["city"].is_object() && published(&path, &g, t);
            cells.push(json!({"id":id,"corners":corners,"exists":exists,"done":done}));
        }
    }
    result["cells"] = Value::Array(cells);
    Ok(result)
}

pub fn prepare(api: &Api, body: &Value) -> Result<preview::Prepared> {
    only(
        body,
        &[
            "world",
            "mask",
            "omit",
            "again",
            "replace",
            "size_m",
            "baked_dir",
            "preset",
            "changes",
            "unset",
            "options",
        ],
    )?;
    let edge = edge(body)?;
    ensure!(
        body["size_m"].as_f64() == Some(edge),
        refusal(Cause::Request {}, "missing world tile size")
    );
    let mut asked = config::resolve(&api.data, body, false)?;
    asked.bake = layout(&mut asked.files["bake"], edge)?;
    let s = &asked.bake;
    let baked = destination(api, body)?;
    if body.get("mask").is_some() {
        let selection = world::regions::Mask::read(body, s)?;
        let base = Grid::new([0.5, 0.], Some(0), edge, s.format.unit_m)?;
        pipeline::prior(&baked.join("grid"), &base)?;
        for k in selection.strips() {
            under(&api.data, &baked.join("grid").join(k.to_string()))?;
        }
        ensure!(
            body["replace"] == true,
            refusal(
                Cause::ReplaceRegion {},
                "confirm regional bake and replacement of outdated tiles"
            )
            .at(409)
        );
        let key = format!(
            "region-{}",
            &web::sha(serde_json::to_string(body)?.as_bytes())[..16]
        );
        return Ok(preview::Prepared {
            asked,
            baked,
            entries: vec![("selection".into(), key, json!({}))],
            steps: vec!["world".into()],
        });
    }
    ensure!(
        body.get("omit").is_none() && body.get("again").is_none(),
        refusal(Cause::Request {}, "expected regional mask")
    );
    let tiles: Vec<Tile> = serde_json::from_value(body["world"].clone())?;
    ensure!(
        (1..=MAX_TILES).contains(&tiles.len()),
        refusal(
            Cause::TileCount { most: MAX_TILES },
            format!("select 1–{MAX_TILES} tiles")
        )
    );
    let set: BTreeSet<_> = tiles.iter().copied().collect();
    let hash = Sha256::digest(serde_json::to_vec(&(edge, &set))?);
    let key = format!("world-{}", &format!("{hash:x}")[..20]);
    let doc = json!({"name":key,"tiles":tiles});
    let area = areas::normalize(&doc)?;
    let mut min = [180_f64, 90.];
    let mut max = [-180_f64, -90.];
    for (g, ts) in grids(&area, s)? {
        let k = g.strip.unwrap();
        pipeline::prior(&baked.join("grid"), &g)?;
        for t @ [i, j] in ts {
            ensure!(
                i.unsigned_abs() as f64 * edge <= 56000. + edge
                    && j.unsigned_abs() as f64 * edge <= 9500000. + edge,
                refusal(Cause::TileOutside {}, "invalid tile address")
            );
            let [w, s, e, n] = g.bbox(g.extent(t, t, 0.));
            ensure!(
                w < k as f64 + 1. && e > k as f64 && s < 85.052 && n > -85.052,
                refusal(Cause::TileOutside {}, "tile outside strip")
            );
            min = [min[0].min(w), min[1].min(s)];
            max = [max[0].max(e), max[1].max(n)];
            let path = under(&api.data, &city(&baked, [k, i, j]))?;
            ensure!(
                body["replace"] == true || !path.exists(),
                refusal(
                    Cause::ReplaceTiles {},
                    "confirm replacement of published tiles"
                )
                .at(409)
            );
        }
    }
    let span = (max[0] - min[0]) * 0f64.clamp(min[1], max[1]).to_radians().cos();
    ensure!(
        span.max(max[1] - min[1]) <= 1.,
        refusal(
            Cause::SelectionWide { km: 110 },
            "selection spans over 110 km, bake smaller groups"
        )
    );
    Ok(preview::Prepared {
        asked,
        baked,
        entries: vec![("selection".into(), key, doc)],
        steps: vec!["fetch".into(), "bake".into()],
    })
}
