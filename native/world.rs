//! Disk-backed world planning and incremental strip-grid execution.
pub(super) mod regions;
use super::*;
use acquire::{Box4, Group, TYPES};
use geos::{Geom, Geometry};
use pipeline::{json_file, read_json};
use rayon::prelude::*;
use std::fmt::Write;
use web::{Web, leaf, string};
type Tile = [i32; 3];
type Block = [i32; 4];
type Selection = (BTreeSet<Tile>, usize, String, Vec<Box4>);
const GB: f64 = 1e9;
fn world_settings(path: &Path) -> Result<Value> {
    let v = read_toml(path)?;
    let default: Value = toml::from_str(include_str!("../world.toml"))?;
    let tables = default.as_object().unwrap();
    web::keys(&v, &tables.keys().map(String::as_str).collect::<Vec<_>>())?;
    let mut out = json!({});
    for (section, map) in tables {
        let map = map.as_object().unwrap();
        web::keys(
            &v[section],
            &map.keys().map(String::as_str).collect::<Vec<_>>(),
        )?;
        for (k, expected) in map {
            let x = &v[section][k];
            if expected.is_number() {
                let n = num(x)?;
                ensure!(
                    n > 0. || n == 0. && matches!(k.as_str(), "keep_free_gb" | "coast_margin_deg"),
                    "invalid {section}.{k}"
                );
                if expected.is_u64() {
                    ensure!(
                        x.as_u64().is_some_and(|z| z < i32::MAX as u64),
                        "expected positive integer for {section}.{k}"
                    )
                }
            } else if expected.is_string() {
                string(x)?;
            } else {
                for code in x.as_array().context("exclude must be an array")? {
                    let s = string(code)?;
                    ensure!(
                        s.len() == 3 && s.chars().all(|c| c.is_ascii_uppercase()),
                        "invalid excluded country"
                    )
                }
            }
            let label = match k.as_str() {
                "size_m" => "tile_m",
                "size_deg" => "cell_deg",
                "name" => "land_name",
                "url" => "land_url",
                "version" => "land_version",
                "land" => "land_file",
                "minor_islands" => "islands_file",
                "countries" => "countries_file",
                k => k,
            };
            out[label] = x.clone()
        }
    }
    let cell = num(&out["cell_deg"])?;
    ensure!(
        cell.recip().round() * cell == 1.,
        "cell size must divide a degree"
    );
    ensure!(
        num(&out["smallest_deg"])? <= num(&out["block_deg"])?,
        "invalid block size"
    );
    Ok(out)
}
pub(super) fn settings_of(text: &str, w: &Value) -> Result<Value> {
    let mut s: Value = toml::from_str(text)?;
    s["tiles"]["mode"] = json!("grid");
    s["tiles"]["size_m"] = w["tile_m"].clone();
    validate_settings(&mut s)?;
    ensure!(s["output"]["join"] == false, "world bake may not join");
    Grid::new([0., 0.], Some(0), &s)?;
    Ok(s)
}
fn points(path: &Path) -> Result<Vec<Vec<String>>> {
    Ok(fs::read_to_string(path)?
        .lines()
        .filter_map(|l| {
            let s = l.split('#').next()?.trim();
            (!s.is_empty()).then(|| s.split_whitespace().map(str::to_string).collect())
        })
        .collect())
}
fn point(a: &[String]) -> Result<P> {
    ensure!(a.len() == 2, "expected longitude latitude");
    let p = [a[0].parse::<f64>()?, a[1].parse::<f64>()?];
    ensure!(
        p[0].abs() <= 180. && p[1].abs() <= 90.,
        "invalid coordinates"
    );
    Ok(p)
}
fn grid(strip: i32, s: &Value) -> Result<Grid> {
    ensure!((-180..180).contains(&strip), "bad strip");
    Grid::new([strip as f64 + 0.5, 0.], Some(strip), s)
}
fn tile_file(path: &Path, s: &Value) -> Result<BTreeSet<Tile>> {
    let mut out = BTreeSet::new();
    for a in points(path)? {
        let t = if a.len() == 3 {
            let strip = a[0].parse()?;
            grid(strip, s)?;
            [strip, a[1].parse()?, a[2].parse()?]
        } else {
            let p = point(&a)?;
            let strip = (p[0].floor() as i32).min(179);
            let g = grid(strip, s)?;
            let [i, j] = owner(quant(g.forward(p), g.unit.recip()), g.n);
            [strip, i, j]
        };
        out.insert(t);
    }
    Ok(out)
}
fn outlines(root: &Path, w: &Value, web: &Web<'_>) -> Result<PathBuf> {
    let name = leaf(string(&w["land_name"])?)?;
    let version = leaf(string(&w["land_version"])?)?;
    let dir = root.join(format!("{name}-{version}"));
    fs::create_dir_all(&dir)?;
    let mut m = json!({"source":name,"version":version,"files":{},"fetched_at":web::now()});
    for k in ["land_file", "islands_file", "countries_file"] {
        let file = leaf(string(&w[k])?)?;
        let path = dir.join(file);
        let url = string(&w["land_url"])?
            .replace("{version}", version)
            .replace("{file}", file);
        if !path.exists() {
            // `run.lock` guards the world folder, so the partial name is fixed.
            let r = web.download(&url, file, num(&w["timeout_s"])?)?;
            let partial = dir.join(format!(".{file}.partial"));
            fs::write(&partial, &r.bytes)?;
            fs::rename(&partial, &path)?;
        }
        m["files"][file] =
            json!({"url":url,"bytes":path.metadata()?.len(),"sha256":web::hash(&path)?});
    }
    json_file(&dir.join("manifest.json"), &m)?;
    Ok(dir)
}
fn features(folder: &Path, w: &Value, key: &str) -> Result<BTreeMap<String, Vec<Geometry>>> {
    let v = read_json(&folder.join(leaf(string(&w[key])?)?))?;
    let mut map = BTreeMap::<String, Vec<Geometry>>::new();
    for f in v["features"]
        .as_array()
        .context("expected GeoJSON features")?
    {
        if f["geometry"].is_null() {
            continue;
        }
        let code = if key == "countries_file" {
            f["properties"][string(&w["country_field"])?]
                .as_str()
                .unwrap_or("")
        } else {
            ""
        };
        let g = Geometry::new_from_geojson(&f["geometry"].to_string())?;
        map.entry(code.to_owned())
            .or_default()
            .push(if g.is_valid()? { g } else { g.make_valid()? });
    }
    Ok(map)
}
fn meeting(
    out: &mut BTreeSet<Q>,
    boxes: &[Box4],
    shape: &Geometry,
    excluded: Option<&Geometry>,
    w: &Value,
    cancel: &AtomicBool,
) -> Result<()> {
    let size = num(&w["cell_deg"])?;
    let m = num(&w["coast_margin_deg"])?;
    let land = shape.to_prepared_geom()?;
    let skip = excluded.map(|g| g.to_prepared_geom()).transpose()?;
    for &[west, south, east, north] in boxes {
        for i in (west.max(-180.) / size).floor() as i32..(east.min(180.) / size).ceil() as i32 {
            check(cancel)?;
            for j in (south.max(-90.) / size).floor() as i32..(north.min(90.) / size).ceil() as i32
            {
                let (x, y) = (i as f64 * size, j as f64 * size);
                let rect = Geometry::create_rectangle(x - m, y - m, x + size + m, y + size + m)?;
                if !land.intersects(&rect)? {
                    continue;
                }
                if let (Some(other), Some(prep)) = (excluded, &skip)
                    && prep.intersects(&rect)?
                    && (prep.covers(&rect)?
                        || shape.intersection(&rect)?.difference(other)?.area()? == 0.)
                {
                    continue;
                }
                out.insert([i, j]);
            }
        }
    }
    Ok(())
}
fn select(args: &Args, root: &Path, w: &Value, s: &Value, web: &Web<'_>) -> Result<Selection> {
    let size = num(&w["cell_deg"])?;
    let mut cells = BTreeSet::new();
    let mut tiles = BTreeSet::new();
    let mut outline = "none (tiles and cells from files)".to_owned();
    let mut boxes = vec![];
    for text in &args.boxes {
        let b: Box4 = text
            .replace(',', " ")
            .split_whitespace()
            .map(str::parse)
            .collect::<std::result::Result<Vec<f64>, _>>()?
            .try_into()
            .map_err(|_| anyhow::anyhow!("expected W S E N"))?;
        ensure!(
            -180. <= b[0]
                && b[0] < b[2]
                && b[2] <= 180.
                && -90. <= b[1]
                && b[1] < b[3]
                && b[3] <= 90.,
            "invalid box"
        );
        boxes.push(b)
    }
    let default = boxes.is_empty()
        && args.countries.is_empty()
        && args.tiles.is_none()
        && args.cells.is_none();
    if default || !boxes.is_empty() || !args.countries.is_empty() {
        let folder = outlines(root, w, web)?;
        outline = format!(
            "{} {}: {}, {}, {} (field {}), coast margin {}°",
            string(&w["land_name"])?,
            string(&w["land_version"])?,
            string(&w["land_file"])?,
            string(&w["islands_file"])?,
            string(&w["countries_file"])?,
            string(&w["country_field"])?,
            w["coast_margin_deg"]
        );
        let countries = features(&folder, w, "countries_file")?;
        let country = |code: &str| -> Result<Geometry> {
            let v = countries
                .get(code)
                .with_context(|| format!("unknown country {code}"))?;
            Ok(Geometry::create_geometry_collection(
                v.iter()
                    .map(Geom::clone)
                    .collect::<std::result::Result<_, _>>()?,
            )?
            .unary_union()?)
        };
        if default || !boxes.is_empty() {
            let mut land = vec![];
            for k in ["land_file", "islands_file"] {
                land.extend(features(&folder, w, k)?.into_values().flatten())
            }
            let land = Geometry::create_geometry_collection(land)?;
            let excluded = w["exclude"]
                .as_array()
                .unwrap()
                .iter()
                .map(|k| country(string(k)?))
                .collect::<Result<Vec<_>>>()?;
            let mask = if excluded.is_empty() {
                None
            } else {
                Some(Geometry::create_geometry_collection(excluded)?.unary_union()?)
            };
            let all = [[-180., -90., 180., 90.]];
            meeting(
                &mut cells,
                if default { &all } else { &boxes },
                &land,
                mask.as_ref(),
                w,
                web.cancel,
            )?
        }
        for code in &args.countries {
            let g = country(&code.to_uppercase())?;
            let d = num(&w["coast_margin_deg"])?;
            meeting(
                &mut cells,
                &[[
                    g.get_x_min()? - d,
                    g.get_y_min()? - d,
                    g.get_x_max()? + d,
                    g.get_y_max()? + d,
                ]],
                &g,
                None,
                w,
                web.cancel,
            )?
        }
    }
    if let Some(p) = &args.cells {
        for a in points(p)? {
            let [x, y] = point(&a)?;
            let q = quant([x, y], size.recip());
            ensure!(
                x < 180.
                    && y < 90.
                    && (x / size - q[0] as f64).abs() < 1e-9
                    && (y / size - q[1] as f64).abs() < 1e-9,
                "not a cell corner"
            );
            cells.insert(q);
        }
    }
    let list = cells.into_iter().collect::<Vec<_>>();
    for chunk in list.chunks(1024) {
        let groups = chunk
            .par_iter()
            .map(|&[i, j]| -> Result<Vec<Tile>> {
                check(web.cancel)?;
                let [x, y] = [i as f64 * size, j as f64 * size];
                let bbox = [
                    x,
                    y.max(-89.999999999),
                    (x + size).min(180.),
                    (y + size).min(89.999999999),
                ];
                let mut out = vec![];
                for (g, ts) in grids(&json!({"box":bbox}), s)? {
                    let k = g.strip.context("world planning requires grid mode")?;
                    out.extend(ts.into_iter().map(|[i, j]| [k, i, j]))
                }
                Ok(out)
            })
            .collect::<Result<Vec<_>>>()?;
        tiles.extend(groups.into_iter().flatten());
    }
    if let Some(p) = &args.tiles {
        tiles.extend(tile_file(p, s)?)
    }
    if let Some(p) = &args.skip_tiles {
        for t in tile_file(p, s)? {
            tiles.remove(&t);
        }
    }
    ensure!(!tiles.is_empty(), "choice holds no tile");
    Ok((tiles, list.len(), outline, boxes))
}
struct Index {
    footer: u64,
    groups: Vec<Group>,
}
fn footers(root: &Path, web: &Web<'_>, release: &str, source: &str) -> Result<Index> {
    let dir = root.join("footers").join(release);
    fs::create_dir_all(&dir)?;
    let mut index = Index {
        footer: 0,
        groups: vec![],
    };
    for kind @ (_, name, _) in TYPES {
        check(web.cancel)?;
        let file = dir.join(format!(
            "{name}-{}.json",
            &web::sha(source.as_bytes())[..16]
        ));
        let scan: acquire::Scan = if !source.contains("://") && file.is_file() {
            serde_json::from_reader(std::io::BufReader::new(fs::File::open(file)?))?
        } else {
            let scan = acquire::scan(web, source, release, kind, &[], None)?;
            let partial = file.with_file_name(format!(
                ".{}.partial",
                file.file_name().unwrap().to_string_lossy()
            ));
            let mut out = std::io::BufWriter::new(fs::File::create(&partial)?);
            serde_json::to_writer(&mut out, &scan)?;
            std::io::Write::flush(&mut out)?;
            drop(out);
            fs::rename(&partial, file)?;
            scan
        };
        index.footer += scan.footer;
        index.groups.extend(scan.groups)
    }
    Ok(index)
}
struct Piece {
    block: Block,
    tiles: Vec<Tile>,
    bytes: u64,
}
struct Planner<'a> {
    s: &'a Value,
    index: Index,
    limit: f64,
    small: i32,
    cancel: &'a AtomicBool,
    parts: Vec<Piece>,
}
impl Planner<'_> {
    fn visit(&mut self, b: Block, members: Vec<(Tile, P)>) -> Result<()> {
        if members.is_empty() {
            return Ok(());
        }
        check(self.cancel)?;
        let [w, s, e, n] = b;
        let (width, height) = (e - w, n - s);
        let mut by = BTreeMap::<i32, Vec<Q>>::new();
        for &([k, i, j], _) in &members {
            by.entry(k).or_default().push([i, j])
        }
        let mut boxes = vec![];
        for (k, points) in by {
            let g = grid(k, self.s)?;
            let [lo, hi] = bounds(points.into_iter());
            boxes.push(acquire::border(
                &g,
                g.extent(lo, hi, num(&self.s["tiles"]["margin_m"])?),
                100.,
            ))
        }
        let bytes = self.index.footer
            + self
                .index
                .groups
                .iter()
                .filter(|g| boxes.iter().any(|b| g.hit(b)))
                .map(|g| g.bytes)
                .sum::<u64>();
        if bytes as f64 <= self.limit || width.max(height) <= self.small {
            self.parts.push(Piece {
                block: b,
                tiles: members.into_iter().map(|m| m.0).collect(),
                bytes,
            });
            return Ok(());
        }
        let axis = usize::from(height > width);
        let mid = b[axis] + (b[axis + 2] - b[axis] + 1) / 2;
        let mut left = b;
        let mut right = b;
        left[axis + 2] = mid;
        right[axis] = mid;
        let (a, c) = members.into_iter().partition(|m| m.1[axis] < mid as f64);
        self.visit(left, a)?;
        self.visit(right, c)
    }
}
fn area_text(key: &str, tiles: &[Tile]) -> String {
    let mut text = format!("name = \"{key}\"\ntiles = [\n");
    for t in tiles {
        writeln!(text, "  {t:?},").unwrap()
    }
    text.push_str("]\n");
    text
}
fn plan(args: &Args, name: &str, root: &Path, dir: &Path, cancel: &AtomicBool) -> Result<Value> {
    ensure!(
        args.force || !dir.exists(),
        "plan already exists, use --force"
    );
    let web = Web::new(args, cancel)?;
    let w = world_settings(&args.world)?;
    let text = fs::read_to_string(args.settings.as_deref().unwrap_or(Path::new("bake.toml")))?;
    let s = settings_of(&text, &w)?;
    let (tiles, cells, outline, boxes) = select(args, root, &w, &s, &web)?;
    let release = if let Some(r) = &args.release {
        leaf(r)?.to_owned()
    } else {
        acquire::latest(&web, &args.catalog)?
    };
    let index = footers(root, &web, &release, &args.source)?;
    let edge = num(&w["tile_m"])?;
    let size = num(&w["block_deg"])? as i32;
    let mut planner = Planner {
        s: &s,
        index,
        small: num(&w["smallest_deg"])? as i32,
        limit: num(&w["download_gb"])? * GB,
        cancel,
        parts: vec![],
    };
    let mut blocks = BTreeMap::<(i32, i32), Vec<(Tile, P)>>::new();
    let mut grids = HashMap::new();
    let count = tiles.len();
    for t @ [strip, i, j] in tiles {
        if let std::collections::hash_map::Entry::Vacant(v) = grids.entry(strip) {
            v.insert(grid(strip, &s)?);
        }
        let [x, y] = grids[&strip].inverse([(i as f64 + 0.5) * edge, (j as f64 + 0.5) * edge]);
        let x = x.min(179.999999);
        let key = (
            ((y + 90.) / size as f64).floor() as i32,
            ((x + 180.) / size as f64).floor() as i32,
        );
        blocks.entry(key).or_default().push((t, [x, y]))
    }
    for ((j, i), members) in blocks {
        let w = i * size - 180;
        let s = j * size - 90;
        planner.visit([w, s, w + size, s + size], members)?
    }
    let tmp = web::staging(dir)?;
    let folder = tmp.path();
    fs::create_dir(folder.join("areas"))?;
    let km2 = count as f64 * (edge / 1000.).powi(2);
    let mut pieces = vec![];
    let download = planner.parts.iter().map(|p| p.bytes).sum::<u64>();
    let low = (km2 * num(&w["bytes_per_km2_low"])?).round_ties_even() as u64;
    let high = (km2 * num(&w["bytes_per_km2_high"])?).round_ties_even() as u64;
    let mut summary = format!(
        "Plan {name}, release {release}\n{count} tiles of {edge} m covering {km2:.0} km² from {cells} cells\n{outline}\n{} pieces, {:.3} GB download including {} footer bytes per piece\nEstimated output {low} to {high} bytes\n\nPiece | block (W S E N) | tiles | download GB\n",
        planner.parts.len(),
        download as f64 / GB,
        planner.index.footer
    );
    for (i, p) in planner.parts.into_iter().enumerate() {
        let key = format!("{name}-{:04}", i + 1);
        let over = p.bytes as f64 > planner.limit;
        fs::write(
            folder.join("areas").join(format!("{key}.toml")),
            area_text(&key, &p.tiles),
        )?;
        pieces.push(json!({"key":key,"block":p.block,"tiles":p.tiles.len(),"download_bytes":p.bytes,"over_limit":over}));
        writeln!(
            summary,
            "{key} | {:?} | {} | {:.3}{}",
            p.block,
            p.tiles.len(),
            p.bytes as f64 / GB,
            if over { " (over the limit)" } else { "" }
        )?;
    }
    let default = boxes.is_empty()
        && args.countries.is_empty()
        && args.tiles.is_none()
        && args.cells.is_none();
    let plan = json!({"name":name,"release":release,"source":args.source,"tile_m":edge,"cell_deg":w["cell_deg"],"cells":cells,"tiles":count,"km2":km2,"outline":outline,
 "choice":{"default_rule":default,"boxes":boxes,"countries":args.countries.iter().map(|c|c.to_uppercase()).collect::<Vec<_>>(),"cells_file":args.cells,"tiles_file":args.tiles,"skip_file":args.skip_tiles},
 "transfer":web.transfer(),"footer_bytes":planner.index.footer,"download_bytes":download,"estimate":{"low_bytes":low,"high_bytes":high,"basis":"bytes per km² of 4 km tiles of Kamikōchi and Bangkok"},"world":w,"tool":tool(),"made_at":web::now(),"pieces":pieces});
    json_file(&folder.join("plan.json"), &plan)?;
    json_file(&folder.join("catalog.json"), &json!({"latest":release}))?;
    fs::write(folder.join("bake.toml"), text)?;
    fs::write(folder.join("summary.txt"), summary)?;
    check(cancel)?;
    web::publish(tmp, dir)?;
    Ok(plan)
}
fn complete(
    baked: &Path,
    [strip, i, j]: Tile,
    release: &str,
    settings: &Value,
    config: &Value,
) -> bool {
    let Ok(grid) = Grid::new([strip as f64 + 0.5, 0.], Some(strip), config) else {
        return false;
    };
    let path = baked
        .join("grid")
        .join(strip.to_string())
        .join(format!("{i}_{j}"));
    let Ok(data) = fs::read(path.with_extension("city.parquet")) else {
        return false;
    };
    let Ok((h, _)) = codec::inspect(data.into()) else {
        return false;
    };
    pipeline::verify_components(&path, &h, &grid, [i, j], release, settings, config).is_ok()
}
fn execute(args: &Args, root: &Path, dir: &Path, cancel: &AtomicBool) -> Result<Value> {
    execute_with(args, root, dir, cancel, |_, _, _| Ok(()))
}
fn execute_with(
    args: &Args,
    root: &Path,
    dir: &Path,
    cancel: &AtomicBool,
    mut update: impl FnMut(&str, &[Tile], usize) -> Result<()>,
) -> Result<Value> {
    ensure!(args.pieces != Some(0), "--pieces must be positive");
    let plan = read_json(&dir.join("plan.json"))?;
    let w = &plan["world"];
    let s = settings_of(&fs::read_to_string(dir.join("bake.toml"))?, w)?;
    let wanted = pipeline::header_settings(&s);
    let release = leaf(string(&plan["release"])?)?;
    let mut a = args.clone();
    a.data_dir = root.to_owned();
    a.areas_dir = vec![dir.join("areas")];
    a.release = Some(release.into());
    a.settings = None;
    a.catalog = dir.join("catalog.json").to_string_lossy().into_owned();
    a.source = string(&plan["source"])?.into();
    let baked = a.out();
    let markers = dir.join("done");
    fs::create_dir_all(&markers)?;
    let step = w["chunks_per_step"]
        .as_u64()
        .filter(|&n| n > 0)
        .context("invalid step size")? as usize;
    let pieces = plan["pieces"].as_array().context("missing pieces")?;
    if args.again {
        for p in pieces {
            let f = markers.join(leaf(string(&p["key"])?)?);
            if f.is_file() {
                fs::remove_file(f)?
            }
        }
    }
    let mut worked = 0;
    let mut done = 0;
    let mut written = 0;
    let mut finished = 0;
    let mut skipped = 0;
    // The areas of the steps, named after the plan; `run.lock` already guards the folder.
    let plan_name = dir.file_name().context("plan folder")?.to_string_lossy();
    let tmp = web::Staging::new(&root.join(format!("{plan_name}.run")))?;
    for (index, p) in pieces.iter().enumerate() {
        check(cancel)?;
        let key = string(&p["key"])?;
        ensure!(
            key == format!("{}-{:04}", string(&plan["name"])?, index + 1),
            "invalid piece"
        );
        safe_key(key)?;
        let marker = markers.join(key);
        let area = read_toml(&a.areas_path().join(format!("{key}.toml")))?;
        let ts: Vec<Tile> = serde_json::from_value(area["tiles"].clone())?;
        ensure!(
            ts.len() as u64 == p["tiles"].as_u64().context("bad tile count")?,
            "piece changed"
        );
        // A marker naming the plan's release was written after every tile of the piece
        // passed the full check: the piece counts as done and no tile of it is read, unless
        // the run is asked to check marked pieces again.
        let marked = fs::read_to_string(&marker).is_ok_and(|m| m.trim_end() == release);
        if marked && !args.recheck {
            done += ts.len();
            update("published", &ts, done)?;
            finished += 1;
            skipped += 1;
            continue;
        }
        let present = |t: Tile| complete(&baked, t, release, &wanted, &s);
        let missing = ts
            .iter()
            .copied()
            .filter(|&t| args.again || !present(t))
            .collect::<BTreeSet<_>>();
        if marked && !missing.is_empty() {
            fs::remove_file(&marker)?;
        }
        let raw = root.join("raw").join(key).join(release);
        if !missing.is_empty() {
            if args.pieces.is_some_and(|n| worked >= n) {
                break;
            }
            worked += 1;
            if !raw.join("manifest.json").is_file() {
                let need = num(&p["download_bytes"])? * num(&w["raw_per_download"])?
                    + num(&w["keep_free_gb"])? * GB;
                ensure!(
                    fs2::available_space(root)? as f64 >= need,
                    "not enough free space for {key} including reserve"
                );
            }
            a.command = "fetch".into();
            a.settings = a.fetch_settings.clone();
            update("fetch", &[], done)?;
            acquire::fetch(&a, &s, &[key.to_owned()], cancel)?;
            let mut chunks = vec![];
            for (g, ts) in grids(&area, &s)? {
                for chunk in pipeline::chunks(&ts, num(&s["tiles"]["chunk"])? as usize) {
                    chunks.push(
                        chunk
                            .into_iter()
                            .map(|[i, j]| [g.strip.unwrap(), i, j])
                            .collect::<Vec<_>>(),
                    )
                }
            }
            let mut job = a.clone();
            job.command = "bake".into();
            job.areas_dir = vec![tmp.path().to_owned()];
            let mut current = ts.len() - missing.len();
            for group in chunks.chunks(step) {
                let selected = group
                    .iter()
                    .flatten()
                    .copied()
                    .filter(|t| missing.contains(t))
                    .collect::<Vec<_>>();
                if selected.is_empty() {
                    continue;
                }
                fs::write(
                    tmp.path().join(format!("{key}.toml")),
                    area_text(key, &selected),
                )?;
                update("bake", &selected, done + current)?;
                pipeline::bake(&job, &s, key, cancel)?;
                current += selected.len();
                written += selected.len();
            }
            ensure!(
                ts.iter().all(|&t| present(t)),
                "incomplete publication for {key}"
            );
        }
        check(cancel)?;
        if !args.keep_raw
            && raw.is_dir()
            && !raw.is_symlink()
            && raw.join("manifest.json").is_file()
        {
            let m = read_json(&raw.join("manifest.json"))?;
            ensure!(
                m["area"] == key && m["release"] == release,
                "foreign raw folder"
            );
            fs::remove_dir_all(&raw)?;
        }
        if !(marked && missing.is_empty()) {
            fs::write(marker, format!("{release}\n"))?;
        }
        done += ts.len();
        update("published", &ts, done)?;
        finished += 1;
    }
    Ok(
        json!({"tiles":plan["tiles"],"done":done,"baked":written,"pieces_done":finished,"pieces_skipped":skipped}),
    )
}
pub fn run(args: &Args, cancel: &AtomicBool) -> Result<Value> {
    let [step, name] = args.areas.as_slice() else {
        bail!("world plan NAME or world run NAME")
    };
    validate_name(name)?;
    let root = args.data_dir.join("world");
    let dir = root.join("plans").join(name);
    let _lock = lock_world(&root)?;
    let n = if step == "plan" { 8 } else { args.workers };
    rayon::ThreadPoolBuilder::new()
        .num_threads(n)
        .build()?
        .install(|| match step.as_str() {
            "plan" => plan(args, name, &root, &dir, cancel),
            "run" => execute(args, &root, &dir, cancel),
            _ => bail!("expected plan or run"),
        })
}

pub(super) fn validate_name(name: &str) -> Result<()> {
    ensure!(
        !name.is_empty()
            && !name.starts_with('-')
            && name
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'),
        "invalid plan name"
    );
    Ok(())
}

#[test]
fn marked_pieces_count_as_done_without_a_tile_read() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().join("world");
    let dir = root.join("plans").join("w");
    fs::create_dir_all(dir.join("areas"))?;
    fs::create_dir_all(dir.join("done"))?;
    let w = world_settings(Path::new("world.toml"))?;
    let release = "2099-01-01.0";
    let pieces: Vec<(String, Vec<Tile>)> = vec![
        ("w-0001".into(), vec![[135, 1, 2], [135, 1, 3]]),
        ("w-0002".into(), vec![[135, 2, 2], [135, 2, 3], [135, 2, 4]]),
    ];
    for (key, ts) in &pieces {
        fs::write(
            dir.join("areas").join(format!("{key}.toml")),
            area_text(key, ts),
        )?;
        fs::write(dir.join("done").join(key), format!("{release}\n"))?;
    }
    let listed = pieces
        .iter()
        .map(|(key, ts)| json!({"key":key,"tiles":ts.len(),"download_bytes":1}))
        .collect::<Vec<_>>();
    json_file(
        &dir.join("plan.json"),
        &json!({"name":"w","release":release,"source":"none","tiles":5,"world":w,"pieces":listed}),
    )?;
    fs::write(dir.join("bake.toml"), include_str!("../bake.toml"))?;
    let args = Args::try_parse_from(["citybake-rs", "world", "run", "w"])?;
    let mut seen = vec![];
    let cancel = AtomicBool::new(false);
    let out = execute_with(&args, &root, &dir, &cancel, |phase, ts, done| {
        seen.push((phase.to_owned(), ts.len(), done));
        Ok(())
    })?;
    // what the panel's progress shows: each skipped piece counted as published and done
    assert_eq!(
        seen,
        [("published".into(), 2, 2), ("published".into(), 3, 5)]
    );
    assert_eq!(out["done"], 5);
    assert_eq!(out["baked"], 0);
    assert_eq!(out["pieces_skipped"], 2);
    // no tile was looked for, no raw folder made, and the markers are as they were
    assert!(!root.join("baked").exists() && !root.join("raw").exists());
    for (key, _) in &pieces {
        assert_eq!(
            fs::read_to_string(dir.join("done").join(key))?,
            format!("{release}\n")
        );
    }
    Ok(())
}

pub(super) fn lock_world(root: &Path) -> Result<fs::File> {
    fs::create_dir_all(root)?;
    let lock = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .read(true)
        .open(root.join("run.lock"))?;
    fs2::FileExt::try_lock_exclusive(&lock).context("another world operation is running")?;
    Ok(lock)
}
