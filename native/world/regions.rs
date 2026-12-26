//! Stream a geographic bitmap through the same piece planner and publisher as the CLI.
//! At most one strip segment and the release footprint index are resident.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};

const WIDTH: usize = 1440;
const HEIGHT: usize = 720;
const ROWS: usize = 16;

#[derive(Default)]
struct Band {
    rows: [u8; ROWS],
    extra: Vec<Tile>,
}

pub struct Mask {
    bands: BTreeMap<(i32, usize), Band>,
    omit: BTreeSet<Tile>,
}

impl Mask {
    pub fn read(body: &Value, s: &Bake) -> Result<Self> {
        let bytes = STANDARD.decode(string(&body["mask"])?)?;
        ensure!(
            bytes.len() == WIDTH * HEIGHT / 8,
            "expected quarter-degree world mask"
        );
        let mut bands = BTreeMap::<(i32, usize), Band>::new();
        for (y, row) in bytes.as_chunks::<{ WIDTH / 8 }>().0.iter().enumerate() {
            for (x, &v) in row.iter().enumerate().filter(|(_, b)| **b != 0) {
                for half in 0..2 {
                    let part = (v >> (half * 4)) & 15;
                    if part == 0 {
                        continue;
                    }
                    let k = (2 * x + half) as i32 - 180;
                    bands.entry((k, y / ROWS)).or_default().rows[y % ROWS] = part;
                }
            }
        }
        let mut seen = BTreeSet::new();
        let mut omit = BTreeSet::new();
        for field in ["world", "omit"] {
            let tiles: Vec<Tile> = serde_json::from_value(body[field].clone())?;
            ensure!(
                tiles.len() <= 20000,
                refusal(
                    Cause::TileEdits { most: 20000 },
                    "too many individual overrides"
                )
            );
            for t @ [k, i, j] in tiles {
                ensure!(seen.insert(t), "duplicate or conflicting tile override");
                let g = grid(k, s)?;
                ensure!(
                    i.unsigned_abs() as f64 * g.size <= 56000. + g.size
                        && j.unsigned_abs() as f64 * g.size <= 9500000. + g.size,
                    refusal(Cause::TileOutside {}, "invalid tile address")
                );
                let [w, b, e, n] = g.bbox(g.extent([i, j], [i, j], 0.));
                ensure!(
                    w < k as f64 + 1. && e > k as f64 && b < 85.052 && n > -85.052,
                    refusal(Cause::TileOutside {}, "tile outside strip")
                );
                if field == "omit" {
                    omit.insert(t);
                } else {
                    let band = (((n + b) * 0.5 + 90.) * 4.) as usize / ROWS;
                    bands.entry((k, band)).or_default().extra.push(t);
                }
            }
        }
        ensure!(
            !bands.is_empty(),
            refusal(Cause::NoRegion {}, "select a region before baking")
        );
        Ok(Self { bands, omit })
    }

    pub fn strips(&self) -> BTreeSet<i32> {
        self.bands.keys().map(|(k, _)| *k).collect()
    }

    fn tiles(&self, k: i32, y: usize, s: &Bake, cancel: &AtomicBool) -> Result<BTreeSet<Tile>> {
        let band = &self.bands[&(k, y)];
        let mut tiles: BTreeSet<_> = band.extra.iter().copied().collect();
        for (row, &bits) in band.rows.iter().enumerate() {
            check(cancel)?;
            let south = (y * ROWS + row) as f64 / 4. - 90.;
            let mut x = 0;
            while x < 4 {
                if bits & (1 << x) == 0 {
                    x += 1;
                    continue;
                }
                let start = x;
                while x < 4 && bits & (1 << x) != 0 {
                    x += 1;
                }
                let bbox = [
                    k as f64 + start as f64 / 4.,
                    south.max(-89.999999999),
                    k as f64 + x as f64 / 4.,
                    (south + 0.25).min(89.999999999),
                ];
                for (_, ts) in grids(&json!({"box":bbox}), s)? {
                    tiles.extend(ts.into_iter().map(|[i, j]| [k, i, j]));
                }
            }
        }
        tiles.retain(|t| !self.omit.contains(t));
        Ok(tiles)
    }
}

/// The bake settings without `[run]`, which changes no tile: a band's folder is named by them,
/// so that a run with another number of workers finds the pieces already baked.
fn without_run(text: &str) -> Result<String> {
    let mut s: Value = toml::from_str(text)?;
    s.as_object_mut().context("invalid settings")?.remove("run");
    Ok(toml::to_string(&s)?)
}

/// The callback receives small state changes, never the whole territory.
pub fn bake(
    args: &Args,
    request: &Value,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Value) -> Result<()>,
) -> Result<Value> {
    let root = args.data_dir.join("world");
    fs::create_dir_all(&root)?;
    let lock = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .read(true)
        .open(root.join("run.lock"))?;
    fs2::FileExt::try_lock_exclusive(&lock).context("another world operation is running")?;
    let mut w = world_settings(&args.world)?;
    w["tile_m"] = request["size_m"].clone();
    let text = fs::read_to_string(
        args.settings
            .as_ref()
            .context("missing bake configuration")?,
    )?;
    let s = settings_of(&text, &w)?;
    let named_by = without_run(&text)?;
    let mask = Mask::read(request, &s)?;
    let total = mask.bands.len();
    progress(json!({"phase":"catalog","bands":total,"done":0,"finished":0}))?;
    let web = Web::new(args, cancel)?;
    let release = acquire::latest(&web, &args.catalog)?;
    let mut planner = Planner {
        s: &s,
        index: footers(&root, &web, &release, &args.source)?,
        small: num(&w["smallest_deg"])? as i32,
        limit: num(&w["download_gb"])? * GB,
        cancel,
        parts: vec![],
    };
    let mut done = 0usize;
    let mut downloaded = 0u64;
    let mut previous = BTreeSet::new();
    let mut last = None;
    let mut published = BTreeMap::<i32, Tile>::new();
    let edge = num(&w["tile_m"])?;
    for (index, &(k, y)) in mask.bands.keys().enumerate() {
        check(cancel)?;
        let south = (y * ROWS / 4) as i32 - 90;
        let block = [k, south, k + 1, south + 4];
        let mut status = json!({"phase":"plan","bands":total,"finished":index,"block":block,"done":done,"release":release,"published":published,"download_bytes":downloaded});
        progress(status.clone())?;
        let tiles = mask.tiles(k, y, &s, cancel)?;
        let g = grid(k, &s)?;
        let mut members = Vec::new();
        for &tile @ [_, i, j] in &tiles {
            if last == Some((k, y)) && previous.contains(&tile) {
                continue;
            }
            members.push((
                tile,
                g.inverse([(i as f64 + 0.5) * edge, (j as f64 + 0.5) * edge]),
            ));
        }
        previous = tiles;
        last = Some((k, y + 1));
        let count = members.len();
        if count == 0 {
            continue;
        }
        planner.visit(block, members)?;
        let digest = web::sha(&serde_json::to_vec(&(
            &args.source,
            edge,
            planner.parts.iter().map(|p| &p.tiles).collect::<Vec<_>>(),
            args.margin,
            s.tiles.margin_m,
            args.out(),
            &named_by,
        ))?);
        let name = format!("region-{}", &digest[..20]);
        // The band's plan and its markers stay in `regions/<name>`, named after what the band
        // bakes and where, so that the same request made again skips the marked pieces.
        let dir = root.join("regions").join(&name);
        let folder = dir.as_path();
        fs::create_dir_all(folder.join("areas"))?;
        let mut pieces = vec![];
        for (n, piece) in planner.parts.drain(..).enumerate() {
            let key = format!("{name}-{:04}", n + 1);
            fs::write(
                folder.join("areas").join(format!("{key}.toml")),
                area_text(&key, &piece.tiles),
            )?;
            downloaded += piece.bytes;
            pieces.push(json!({"key":key,"block":piece.block,"tiles":piece.tiles.len(),"download_bytes":piece.bytes}));
        }
        let plan = json!({"name":name,"release":release,"source":args.source,"tiles":count,"world":w,"pieces":pieces});
        json_file(&folder.join("plan.json"), &plan)?;
        fs::write(folder.join("bake.toml"), &text)?;
        status["download_bytes"] = json!(downloaded);
        execute_with(args, &root, folder, cancel, |phase, ts, complete| {
            status["phase"] = json!(phase);
            status["done"] = json!(done + complete);
            status["active"] = if phase == "bake" {
                json!(ts)
            } else {
                json!([])
            };
            if phase == "published"
                && let Some(&first) = ts.first()
            {
                published.entry(k).or_insert(first);
                status["published"] = json!(published);
            }
            progress(status.clone())
        })?;
        done += count;
    }
    ensure!(done > 0, "selection contains no tiles");
    Ok(
        json!({"phase":"done","bands":total,"finished":total,"done":done,"release":release,"published":published,"download_bytes":downloaded}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workers_do_not_rename_a_band() -> Result<()> {
        // as the panel writes the settings of a run
        let written = |workers: Option<u64>| -> Result<String> {
            let mut s: Value = toml::from_str(include_str!("../../bake.toml"))?;
            match workers {
                Some(n) => s["run"]["workers"] = json!(n),
                None => drop(s.as_object_mut().unwrap().remove("run")),
            }
            Ok(toml::to_string(&s)?)
        };
        let none = written(None)?;
        assert_eq!(without_run(&none)?, none);
        for n in [1, 4] {
            assert_eq!(without_run(&written(Some(n))?)?, none);
        }
        assert_ne!(without_run(&none.replace("chunk = 8", "chunk = 4"))?, none);
        Ok(())
    }

    #[test]
    fn fill_erase_override_and_poles() -> Result<()> {
        let w = world_settings(Path::new("world.toml"))?;
        let s = settings_of(include_str!("../../bake.toml"), &w)?;
        let mut bytes = vec![255; WIDTH * HEIGHT / 8];
        let mut body = json!({"mask":STANDARD.encode(&bytes),"world":[],"omit":[]});
        let earth = Mask::read(&body, &s)?;
        let cancel = AtomicBool::new(false);
        assert_eq!(earth.bands.len(), 360 * 45);
        for (k, y) in [(-180, 0), (179, 44), (0, 22)] {
            assert!(!earth.tiles(k, y, &s, &cancel)?.is_empty());
        }
        bytes.fill(0);
        bytes[360 * (WIDTH / 8) + 90] = 1;
        body["mask"] = json!(STANDARD.encode(&bytes));
        let selected = Mask::read(&body, &s)?;
        assert_eq!(selected.bands.len(), 1);
        let mut expected = selected.tiles(0, 22, &s, &cancel)?;
        let erased = expected.pop_first().unwrap();
        let extra = [0, 2, 1];
        expected.insert(extra);
        body["omit"] = json!([erased]);
        body["world"] = json!([extra]);
        let edited = Mask::read(&body, &s)?;
        assert_eq!(edited.tiles(0, 22, &s, &cancel)?, expected);
        body["world"] = json!([erased]);
        assert!(Mask::read(&body, &s).is_err());
        Ok(())
    }
}
