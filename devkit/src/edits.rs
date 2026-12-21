//! Edits of baked or fetched files between the steps of a case: tiles changed as a damaged or
//! hand-made set would hold them, a fetch's date fixed so that its outputs do not change with
//! the day, a world plan changed.
use anyhow::{Context, Result, bail, ensure};
use citybake_native::{Row, dev::city_file, read_city};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};

/// The date every terrain fetch of a case is given.
pub const FETCH_DATE: &str = "2099-01-02";

/// Apply the edit `name` to `folder`.
pub fn apply(name: &str, folder: &Path) -> Result<()> {
    match name {
        "equal_distance" => equal_distance(folder),
        "part_without_area" => part_without_area(folder),
        "two_nodes" => two_nodes(folder),
        "terrain_part" => terrain_part(folder),
        "terrain_date" => terrain_date(folder),
        "terrain_tiles" => terrain_tiles(folder),
        "mark_tiles" => mark_tiles(folder),
        "deck_tile" => deck_tile(folder),
        "world_joint" => world_joint(folder),
        "world_reverse" => world_reverse(folder),
        "plan_choice" => plan_choice(folder),
        _ => bail!("no edit {name}"),
    }
}

/// Every file under a folder whose name ends with `suffix`, in path order.
pub fn files_ending(folder: &Path, suffix: &str) -> Result<Vec<PathBuf>> {
    let mut out = vec![];
    let mut stack = vec![folder.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for e in fs::read_dir(&dir)? {
            let p = e?.path();
            if p.is_dir() {
                stack.push(p);
            } else if p.to_string_lossy().ends_with(suffix) {
                out.push(p);
            }
        }
    }
    out.sort();
    Ok(out)
}

/// The rows of the tile files holding `id` in `layer`, by city file: their row numbers in the
/// layer, from the tiles' id files.
pub fn rows_of(folder: &Path, layer: &str, id: &str) -> Result<BTreeMap<PathBuf, Vec<usize>>> {
    let mut found = BTreeMap::new();
    for ids in files_ending(folder, ".ids.tsv")? {
        for line in fs::read_to_string(&ids)?.lines().skip(1) {
            let f: Vec<&str> = line.split('\t').collect();
            if f.len() == 3 && f[0] == layer && f[2] == id {
                let city =
                    PathBuf::from(ids.to_string_lossy().replace(".ids.tsv", ".city.parquet"));
                found
                    .entry(city)
                    .or_insert_with(Vec::new)
                    .push(f[1].parse()?);
            }
        }
    }
    Ok(found)
}

/// The code of a layer name.
fn code(layer: &str) -> i8 {
    worldmaps_reader::LAYERS
        .iter()
        .position(|n| *n == layer)
        .map_or(-1, |i| i as i8)
}

/// Write a city tile again, through the baker's writer, with `change` applied to the rows of
/// one layer (the rows of that layer in file order).
pub fn edit_tile(path: &Path, layer: &str, change: impl FnOnce(&mut Vec<&mut Row>)) -> Result<()> {
    let (mut h, mut rows) = read_city(fs::read(path)?)?;
    let l = code(layer);
    {
        let mut of: Vec<&mut Row> = rows.iter_mut().filter(|r| r.layer == l).collect();
        change(&mut of);
    }
    let graph = h["settings"]["segments"]["graph"] == true;
    let level = h["settings"]["zstd_level"].as_i64().context("zstd level")? as i32;
    for k in ["row_groups", "format", "format_version", "layers"] {
        h.as_object_mut().context("header")?.remove(k);
    }
    fs::write(path, city_file(&rows, h, graph, level)?)?;
    Ok(())
}

/// The road's pieces east and back west given the same start distance: the west tile's last
/// piece takes the distance of the east tile's piece.
fn equal_distance(folder: &Path) -> Result<()> {
    let found = rows_of(folder, "segments", "s-fold")?;
    let (west, rows) = found
        .iter()
        .find(|(_, r)| r.len() == 2)
        .context("no tile with two pieces")?;
    let (east, east_rows) = found
        .iter()
        .find(|(p, _)| p != &west)
        .context("no east tile")?;
    let (_, east_all) = read_city(fs::read(east)?)?;
    let seg: Vec<&Row> = east_all.iter().filter(|r| r.layer == 2).collect();
    let value = seg[east_rows[0]].line.context("east piece has a key")?.1;
    let (_, west_all) = read_city(fs::read(west)?)?;
    let wseg: Vec<&Row> = west_all.iter().filter(|r| r.layer == 2).collect();
    let back = *rows
        .iter()
        .max_by_key(|&&r| wseg[r].line.map_or(0, |l| l.1))
        .unwrap();
    edit_tile(west, "segments", |rows| {
        if let Some(l) = rows[back].line.as_mut() {
            l.1 = value;
        }
    })
}

/// A second, different node on the first vertex of the road's first piece in the tile holding
/// two of its pieces.
fn two_nodes(folder: &Path) -> Result<()> {
    let found = rows_of(folder, "segments", "s-fold")?;
    let (path, rows) = found
        .iter()
        .find(|(_, r)| r.len() == 2)
        .context("no tile with two pieces")?;
    let (_, all) = read_city(fs::read(path)?)?;
    let seg: Vec<&Row> = all.iter().filter(|r| r.layer == 2).collect();
    let first = *rows
        .iter()
        .min_by_key(|&&r| seg[r].line.map_or(0, |l| l.1))
        .unwrap();
    let top = seg
        .iter()
        .filter_map(|r| r.road.as_ref())
        .flat_map(|r| r.nodes.iter().map(|n| n.1))
        .max()
        .unwrap_or(0);
    edit_tile(path, "segments", |rows| {
        if let Some(road) = rows[first].road.as_mut() {
            road.nodes.insert(0, (0, top + 1));
        }
    })
}

/// The park's east piece drawn without area: its points on the border x = 0, spread evenly
/// between its lowest and highest y.
fn part_without_area(folder: &Path) -> Result<()> {
    for (path, rows) in rows_of(folder, "land_use", "lu-across")? {
        let (_, all) = read_city(fs::read(&path)?)?;
        let lu: Vec<&Row> = all.iter().filter(|r| r.layer == 8).collect();
        if lu[rows[0]].parts[0].pts[0][0] < 0 {
            continue; // the west piece stays
        }
        let row = rows[0];
        edit_tile(&path, "land_use", |rows| {
            let pts = &mut rows[row].parts[0].pts;
            let low = pts.iter().map(|p| p[1]).min().unwrap();
            let high = pts.iter().map(|p| p[1]).max().unwrap();
            let n = pts.len();
            // numpy's linspace: k steps from the low end, the last point the high end
            let step = f64::from(high - low) / (n.max(2) - 1) as f64;
            for (k, p) in pts.iter_mut().enumerate() {
                let y = if k + 1 == n && n > 1 {
                    f64::from(high)
                } else {
                    k as f64 * step + f64::from(low)
                };
                p[0] = 0;
                p[1] = y.round_ties_even() as i32;
            }
        })?;
    }
    Ok(())
}

/// A terrain part in the grid's `set.json`, as a terrain bake of other areas leaves it: the
/// fields of the golden terrain tile `tile_west`.
fn terrain_part(folder: &Path) -> Result<()> {
    let golden = crate::repo().join("testdata/golden/tile_west.terrain.parquet");
    let h = citybake_native::dev::file_header(&fs::read(golden)?, "cityterrain")?;
    let part: serde_json::Map<String, Value> =
        ["cell_m", "height_unit_m", "settings", "provider", "tool"]
            .iter()
            .map(|k| ((*k).to_owned(), h[*k].clone()))
            .collect();
    let sets = files_ending(folder, "set.json")?;
    ensure!(sets.len() == 1, "expected one set.json");
    let mut meta: Value = serde_json::from_str(&fs::read_to_string(&sets[0])?)?;
    meta["terrain"] = Value::Object(part);
    fs::write(&sets[0], citybake_native::dev::canonical_set(&meta)?)?;
    Ok(())
}

/// Every terrain fetch under a data folder given the date `FETCH_DATE`: its folder named so and
/// its manifest's date and time set to it.
fn terrain_date(folder: &Path) -> Result<()> {
    for manifest in files_ending(folder, "manifest.json")? {
        let dir = manifest.parent().context("no parent")?;
        if dir.parent().and_then(|p| p.file_name()) != Some("terrain".as_ref()) {
            continue;
        }
        let mut m: Value = serde_json::from_str(&fs::read_to_string(&manifest)?)?;
        m["date"] = json!(FETCH_DATE);
        m["fetched_at"] = json!(format!("{FETCH_DATE}T03:04:05Z"));
        fs::write(&manifest, serde_json::to_vec_pretty(&m)?)?;
        let target = dir.with_file_name(FETCH_DATE);
        if target != dir {
            fs::rename(dir, &target)?;
        }
    }
    Ok(())
}

/// The tiles a terrain fetch stored and those it found absent, from each terrain manifest
/// under the data folder beside `baked`, written to `<area>.terrain-fetch.json` in `baked`.
fn terrain_tiles(baked: &Path) -> Result<()> {
    let data = baked.parent().context("no parent")?.join("data");
    fs::create_dir_all(baked)?;
    for manifest in files_ending(&data, "manifest.json")? {
        let m: Value = serde_json::from_str(&fs::read_to_string(&manifest)?)?;
        if m.get("tiles").is_none() {
            continue;
        }
        let list = |k: &str| -> Vec<Value> {
            let mut v: Vec<Value> = m[k]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .map(|t| {
                    json!([
                        t["zoom"],
                        t["x"],
                        t["y"],
                        t.get("sha256").cloned().unwrap_or(Value::Null)
                    ])
                })
                .collect();
            v.sort_by_key(|t| t.to_string());
            v
        };
        let area = m["area"].as_str().unwrap_or("area");
        fs::write(
            baked.join(format!("{area}.terrain-fetch.json")),
            serde_json::to_vec_pretty(&json!({"tiles": list("tiles"), "absent": list("absent")}))?,
        )?;
    }
    Ok(())
}

/// The (i, j) of the city tiles in a strip folder.
fn strip_tiles(strip: &Path) -> Result<Vec<(i64, i64)>> {
    let mut out = vec![];
    for p in files_ending(strip, ".city.parquet")? {
        let name = p
            .file_name()
            .context("name")?
            .to_string_lossy()
            .into_owned();
        let stem = name.trim_end_matches(".city.parquet");
        let (i, j) = stem.split_once('_').context("tile name")?;
        out.push((i.parse()?, j.parse()?));
    }
    out.sort_unstable();
    Ok(out)
}

/// The city tiles of strip 139 now in `baked`, written to `marked-tiles.json` beside it: the
/// tiles of the area baked first.
fn mark_tiles(baked: &Path) -> Result<()> {
    let tiles = strip_tiles(&baked.join("grid/139"))?;
    fs::write(
        baked
            .parent()
            .context("no parent")?
            .join("marked-tiles.json"),
        serde_json::to_vec(&tiles)?,
    )?;
    Ok(())
}

/// The east tile of the area baked second in strip 139 (tiles of 100 m, unit 0.1 m) replaced
/// by a deck from the ground at the tile's centre to a cut at 8 m on its east border, its
/// anchor beyond the cut in the first tile of the marked area on that row of tiles, half a tile
/// into it.
fn deck_tile(baked: &Path) -> Result<()> {
    use crate::citymap::{city_bytes, layer};
    let strip = baked.join("grid/139");
    let marked: Vec<(i64, i64)> = serde_json::from_slice(&fs::read(
        baked
            .parent()
            .context("no parent")?
            .join("marked-tiles.json"),
    )?)?;
    let own: Vec<(i64, i64)> = strip_tiles(&strip)?
        .into_iter()
        .filter(|t| !marked.contains(t))
        .collect();
    let east = *own.iter().max().context("no tile")?;
    let target = marked
        .iter()
        .filter(|t| t.1 == east.1)
        .min()
        .context("no marked tile on the row")?;
    let edge = 1000i64; // 100 m in units of 0.1 m
    let dx = (target.0 - east.0 - 1) * edge + edge / 2;
    let s = json!({"tiles": {"size_m": 100.0}, "format": {"unit_m": 0.1}});
    let g = citybake_native::dev::Grid::new([139.5, 0.0], Some(139), &s)?;
    let t = [east.0 as i32, east.1 as i32];
    let ext = g.extent(t, t, 0.0);
    let h = json!({
        "unit_m": g.unit, "block_m": g.size, "system": g.system(), "extent_m": ext,
        "box": g.bbox(ext), "block_min": t, "blocks_x": 1, "tile": g.tile(t),
        "release": crate::release::RELEASE, "license": "ODbL-1.0", "attribution": "test",
        "tool": {"name": "citybake", "version": "test"}, "settings": {},
        "cut_anchors": [10 * dx.abs(), dx, 0],
    });
    let (x0, y0) = (east.0 * edge, east.1 * edge);
    let half = edge / 2;
    let mut deck = layer(
        2,
        vec![(
            0,
            1,
            vec![(0, vec![(x0 + half, y0 + half), (x0 + edge, y0 + half)])],
        )],
    );
    deck.column("class", &[3])
        .column("subclass", &[0])
        .flags("oneway", &[false])
        .pieces(&[(Some(77), Some(0), 0, 1)])
        .list("spans", vec![vec![1, 0, 0, 1]])
        .list("zs", vec![vec![0, 80]]);
    fs::write(
        strip.join(format!("{}_{}.city.parquet", east.0, east.1)),
        city_bytes(&h, &[deck], 19)?,
    )?;
    Ok(())
}

fn plan_folder(data: &Path) -> PathBuf {
    data.join("world").join("plans").join("w")
}

/// The world plan of one piece of all six tiles.
fn world_joint(data: &Path) -> Result<()> {
    let folder = plan_folder(data);
    let path = folder.join("plan.json");
    let mut plan: Value = serde_json::from_str(&fs::read_to_string(&path)?)?;
    let first = plan["pieces"][0].clone();
    plan["pieces"] = json!([first]);
    plan["pieces"][0]["tiles"] = json!(6);
    let tiles = crate::cases::six_tiles()?;
    fs::write(
        folder.join("areas").join("w-0001.toml"),
        format!(
            "name = \"w-0001\"\ntiles = {}\n",
            crate::files::py_json(&json!(tiles))?
        ),
    )?;
    fs::write(&path, serde_json::to_vec(&plan)?)?;
    Ok(())
}

/// The world plan's two pieces in the other order.
fn world_reverse(data: &Path) -> Result<()> {
    let areas = plan_folder(data).join("areas");
    let (a, b) = (areas.join("w-0001.toml"), areas.join("w-0002.toml"));
    let (x, y) = (fs::read(&a)?, fs::read(&b)?);
    fs::write(&a, y)?;
    fs::write(&b, x)?;
    Ok(())
}

/// The choice of the world plan as outputs of a case: its summary and its areas copied into
/// `<baked>/plan/`, from the data folder beside it (`data` for `baked`, `data4` for `baked4`).
fn plan_choice(baked: &Path) -> Result<()> {
    let name = baked
        .file_name()
        .context("no folder name")?
        .to_string_lossy()
        .replace("baked", "data");
    let plan = plan_folder(&baked.with_file_name(name));
    let out = baked.join("plan");
    fs::create_dir_all(out.join("areas"))?;
    fs::copy(plan.join("summary.txt"), out.join("summary.txt"))?;
    for area in files_ending(&plan.join("areas"), ".toml")? {
        let file = area.file_name().context("no file name")?;
        fs::copy(&area, out.join("areas").join(file))?;
    }
    Ok(())
}

/// The heights in decimetres of every segment row under a folder, by identifier.
pub fn segment_heights(folder: &Path) -> Result<BTreeMap<String, Vec<Vec<i32>>>> {
    let mut out: BTreeMap<String, Vec<Vec<i32>>> = BTreeMap::new();
    for ids in files_ending(folder, ".ids.tsv")? {
        let city = PathBuf::from(ids.to_string_lossy().replace(".ids.tsv", ".city.parquet"));
        let (_, rows) = read_city(fs::read(&city)?)?;
        let seg: Vec<&Row> = rows.iter().filter(|r| r.layer == 2).collect();
        for line in fs::read_to_string(&ids)?.lines().skip(1) {
            let f: Vec<&str> = line.split('\t').collect();
            if f.len() == 3 && f[0] == "segments" {
                out.entry(f[2].to_owned())
                    .or_default()
                    .push(seg[f[1].parse::<usize>()?].zs.clone());
            }
        }
    }
    Ok(out)
}

/// Every identifier the id files under a folder name.
pub fn baked_ids(folder: &Path) -> Result<std::collections::BTreeSet<String>> {
    let mut out = std::collections::BTreeSet::new();
    for ids in files_ending(folder, ".ids.tsv")? {
        for line in fs::read_to_string(&ids)?.lines().skip(1) {
            if let Some(id) = line.split('\t').nth(2) {
                out.insert(id.to_owned());
            }
        }
    }
    Ok(out)
}
