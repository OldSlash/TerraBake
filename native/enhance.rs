//! The data enhancement of a whole map (`corrections` of the crate of the GLB export): a step of every join, and the command
//! `terrabake enhance`, which takes a joined city file written without it.
use super::{
    pipeline::{json_file, read_json},
    *,
};

/// The block grid of a joined file.
#[derive(Clone, Copy, Debug)]
pub struct Blocks {
    pub first: Q,
    pub last: Q,
    /// How many blocks lie side by side, and the edge of one in units.
    pub nx: i32,
    pub n: i32,
}
impl Blocks {
    /// As the header of a file tells it.
    fn of(h: &Value) -> Result<Blocks> {
        let unit = num(&h["unit_m"])?;
        let n = (num(&h["block_m"])? / unit).round() as i32;
        ensure!(n > 0, "invalid block grid");
        let extent = h["extent_m"].as_array().context("extent_m")?;
        let end = |k: usize| -> Result<i32> {
            let metres = num(extent.get(k).context("extent_m")?)?;
            Ok((metres / unit).round() as i32)
        };
        Ok(Blocks {
            first: serde_json::from_value(h["block_min"].clone()).context("block_min")?,
            last: owner([end(2)?, end(3)?], n),
            nx: serde_json::from_value(h["blocks_x"].clone()).context("blocks_x")?,
            n,
        })
    }
    /// The block a row belongs to, -1 for one that is larger than a block.
    pub fn block(&self, r: &Row) -> i32 {
        let (bb, n) = (bounds(r.points()), self.n);
        let p = owner(center(bb), n);
        if r.layer == 10 || (0..2).any(|k| bb[1][k] - bb[0][k] > n) {
            -1
        } else {
            (p[1].clamp(self.first[1], self.last[1]) - self.first[1]) * self.nx
                + p[0].clamp(self.first[0], self.last[0])
                - self.first[0]
        }
    }
    /// What the rows of a file are in the order of.
    pub fn place(&self, r: &Row) -> (i8, bool, u64, u64) {
        let b = r.block.max(0);
        let k = [b % self.nx, b / self.nx];
        let origin = [0, 1].map(|i| (self.first[i] + k[i]) * self.n);
        (
            r.layer,
            r.block < 0,
            morton(k, [0, 0]),
            morton(r.location(), origin),
        )
    }
}

/// Enhances the rows of a joined file, which are in its order, and notes it in the header. Gives them in that order again, with
/// what was done for the report.
pub fn rows(header: &mut Value, rows: Vec<Row>, blocks: &Blocks) -> Result<(Vec<Row>, Value)> {
    let threads = rayon::current_num_threads();
    let (mut rows, counts) =
        terrabake_glb::corrections::correct(header, rows, threads, &Default::default())?;
    // a tree beside its mapped place may lie in another block
    let trees = rows.partition_point(|r| r.layer < 6)..rows.partition_point(|r| r.layer <= 6);
    for r in &mut rows[trees.clone()] {
        r.block = blocks.block(r);
    }
    rows[trees].sort_by_cached_key(|r| blocks.place(r));
    Ok((rows, counts.report()))
}

const CITY: &str = ".city.parquet";
/// What the notice of a map or of a set gets to say.
const NOTED: &str = "\nThe data were enhanced after this was written (terrabake enhance): widths and places of roads, houses over streets\n\
    and trees. The counts above are those from before.\n";

/// `terrabake enhance <file>`: writes the map enhanced into another folder under its own name, with copies of what belongs to it. The
/// file itself stays.
pub fn run(args: &Args, file: &str, cancel: &AtomicBool) -> Result<Value> {
    let path = Path::new(file);
    if path.join(SET).is_file() {
        return set(args, path, cancel);
    }
    if path.file_name().is_some_and(|name| name == SET) {
        let folder = path.parent().filter(|p| !p.as_os_str().is_empty());
        return set(args, folder.unwrap_or(Path::new(".")), cancel);
    }
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let name = name
        .strip_suffix(CITY)
        .with_context(|| format!("{file} is no <name>{CITY}"))?;
    let from = path.parent().unwrap_or(Path::new(""));
    let out = match &args.out {
        Some(out) => out.clone(),
        None => from.join("enhanced"),
    };
    let target = out.join(format!("{name}{CITY}"));
    ensure!(
        args.force || !target.exists(),
        "{} is there already; --force writes over it",
        target.display()
    );
    let data = bytes::Bytes::from(fs::read(path)?);
    let (mut h, reader) = codec::inspect(data)?;
    ensure!(h["format"] == "citymap", "{file} is no city file");
    ensure!(
        h[ENHANCEMENT] != true,
        "the data of {file} are enhanced already"
    );
    ensure!(
        h["tile"].is_null(),
        "{file} is one tile of a set, which takes what lies around it: give the folder of the set"
    );
    if out.exists() {
        let same = fs::canonicalize(&out)?
            == fs::canonicalize(if from.as_os_str().is_empty() {
                Path::new(".")
            } else {
                from
            })?;
        ensure!(
            !same,
            "the map would be written over itself: choose another folder with --out"
        );
    }
    let graph = reader.schema().field_with_name("node_vertex").is_ok();
    let mut all = vec![];
    codec::rows(&h, reader, |_, _, row| {
        all.push(row);
        check(cancel)
    })?;
    let before = all.iter().filter(|r| r.layer == 6).count();
    let blocks = Blocks::of(&h)?;
    let (all, counts) = rows(&mut h, all, &blocks)?;
    let level = h["settings"]["zstd_level"].as_i64().context("zstd_level")? as i32;
    let bytes = codec::city(&all, h, graph, level)?;
    check(cancel)?;
    fs::create_dir_all(&out)?;
    fs::write(&target, &bytes)?;
    // what lies beside the map belongs to the new one too, but for the ids of its rows, which may stand elsewhere now
    for end in [
        "terrain.parquet",
        "terrain.NOTICE.txt",
        "terrain.report.json",
    ] {
        let own = format!("{name}.{end}");
        if from.join(&own).is_file() {
            fs::copy(from.join(&own), out.join(&own))?;
        }
    }
    let notice = from.join(format!("{name}.NOTICE.txt"));
    if notice.is_file() {
        let mut text = fs::read_to_string(&notice)?;
        text += NOTED;
        fs::write(out.join(format!("{name}.NOTICE.txt")), text)?;
    }
    let report = from.join(format!("{name}.report.json"));
    if report.is_file() {
        let mut report = read_json(&report)?;
        report[ENHANCEMENT] = counts.clone();
        if report["layers"]["trees"].is_object() {
            report["layers"]["trees"]["written"] =
                json!(all.iter().filter(|r| r.layer == 6).count());
        }
        json_file(&out.join(format!("{name}.report.json")), &report)?;
    }
    Ok(json!({
        "map": name, "written": target, "bytes": bytes.len(), "trees_before": before, ENHANCEMENT: counts,
    }))
}

const SET: &str = "set.json";
/// The tiles of a set are enhanced window by window, squares of so many metres, each with what lies so far around it: a street has its
/// place from what is beside it and where it goes on, so that the tiles of two windows agree where they meet.
const WINDOW_M: f64 = 8000.;
const AROUND_M: f64 = 3000.;
/// A set no wider than this is one window.
const WHOLE_M: f64 = 14_000.;
/// The layers the enhancement looks at: buildings, roads, water, trees and the heights that are named.
const SEEN: [i8; 6] = [1, 2, 3, 4, 6, 10];

/// The tiles of a folder by their column and row, in the order of a set.
fn tiles_of(folder: &Path) -> Result<Vec<Q>> {
    let mut out = vec![];
    for entry in fs::read_dir(folder)? {
        let name = entry?.file_name();
        let Some((i, j)) = (name.to_str())
            .and_then(|n| n.strip_suffix(CITY))
            .and_then(|n| n.split_once('_'))
        else {
            continue;
        };
        out.push([i.parse()?, j.parse()?]);
    }
    out.sort_unstable_by_key(|&[i, j]: &Q| (j, i));
    Ok(out)
}

/// A tile as it was read.
struct Tile {
    header: Value,
    rows: Vec<Row>,
    graph: bool,
}
fn tile(path: &Path) -> Result<Tile> {
    let data = bytes::Bytes::from(fs::read(path)?);
    let (header, reader) = codec::inspect(data)?;
    ensure!(header[ENHANCEMENT] != true, "its data are enhanced already");
    let graph = reader.schema().field_with_name("node_vertex").is_ok();
    let mut rows = vec![];
    codec::rows(&header, reader, |_, _, row| {
        rows.push(row);
        Ok(())
    })?;
    Ok(Tile {
        header,
        rows,
        graph,
    })
}
fn tile_path(folder: &Path, [i, j]: Q) -> PathBuf {
    folder.join(format!("{i}_{j}{CITY}"))
}

/// `terrabake enhance <folder of a set>`: writes the set with every tile enhanced into a folder of the same name. The set itself stays, for
/// a join and a later bake need its tiles as the data stand.
fn set(args: &Args, folder: &Path, cancel: &AtomicBool) -> Result<Value> {
    let home = fs::canonicalize(folder)?;
    let name = home.file_name().context("a set in no folder")?.to_owned();
    let out = match &args.out {
        Some(out) => out.clone(),
        None => folder.join("..").join("enhanced"),
    }
    .join(&name);
    let mut set = read_json(&folder.join(SET))?;
    ensure!(!set["city"].is_null(), "the set has no city tiles");
    ensure!(
        set[ENHANCEMENT] != true,
        "the data of the set are enhanced already"
    );
    ensure!(
        !out.exists() || fs::canonicalize(&out)? != home,
        "the set would be written over itself: choose another folder with --out"
    );
    ensure!(
        args.force || !out.join(SET).exists(),
        "{} is there already; --force writes over it",
        out.join(SET).display()
    );
    let size = num(&set["size_m"])?;
    let mut folders = vec![];
    if set["mode"] == "point" {
        folders.push("tiles".to_owned());
    } else {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            if entry.file_type()?.is_dir() {
                folders.push(entry.file_name().to_string_lossy().into_owned());
            }
        }
        folders.sort();
    }
    let (mut count, mut windows) = (0, 0);
    let mut sums: BTreeMap<&str, u64> = BTreeMap::new();
    for own in &folders {
        let (from, to) = (folder.join(own), out.join(own));
        let tiles = tiles_of(&from)?;
        if tiles.is_empty() {
            continue;
        }
        fs::create_dir_all(&to)?;
        let [lo, hi] = bounds(tiles.iter().copied());
        let whole = (0..2).all(|k| f64::from(hi[k] - lo[k] + 1) * size <= WHOLE_M);
        let side = ((WINDOW_M / size).round() as i32).max(1);
        let around = (AROUND_M / size).ceil() as i32;
        let mut groups: BTreeMap<Q, Vec<Q>> = BTreeMap::new();
        for &t in &tiles {
            let [i, j] = if whole { [0, 0] } else { owner(t, side) };
            groups.entry([j, i]).or_default().push(t);
        }
        for inside in groups.values() {
            check(cancel)?;
            let [a, b] = bounds(inside.iter().copied());
            let near = |t: &Q| (0..2).all(|k| t[k] >= a[k] - around && t[k] <= b[k] + around);
            let near: Vec<Q> = tiles.iter().copied().filter(near).collect();
            for made in window(&from, &near, inside, size, cancel)? {
                fs::write(tile_path(&to, made.at), made.bytes)?;
                count += 1;
                for (key, value) in made.done {
                    *sums.entry(key).or_default() += value;
                }
            }
            windows += 1;
        }
        for entry in fs::read_dir(&from)? {
            let own = entry?.file_name();
            if own.to_string_lossy().contains(".terrain.") {
                fs::copy(from.join(&own), to.join(&own))?;
            }
        }
    }
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let own = entry.file_name();
        if entry.file_type()?.is_file() && own != SET {
            fs::copy(entry.path(), out.join(&own))?;
        }
    }
    let notice = out.join("NOTICE.txt");
    if notice.is_file() {
        fs::write(&notice, fs::read_to_string(&notice)? + NOTED)?;
    }
    set[ENHANCEMENT] = true.into();
    json_file(&out.join(SET), &set)?;
    Ok(json!({
        "set": name.to_string_lossy(), "written": out, "tiles": count, "windows": windows, ENHANCEMENT: sums,
    }))
}

/// A tile written anew, and how much was done to its rows.
struct Made {
    at: Q,
    bytes: Vec<u8>,
    done: BTreeMap<&'static str, u64>,
}

/// The tiles `inside` a window enhanced; `near`: these and those around them.
fn window(
    folder: &Path,
    near: &[Q],
    inside: &[Q],
    size: f64,
    cancel: &AtomicBool,
) -> Result<Vec<Made>> {
    use rayon::prelude::*;
    let mut tiles: Vec<Tile> = near
        .par_iter()
        .map(|t| {
            let path = tile_path(folder, *t);
            tile(&path).with_context(|| path.display().to_string())
        })
        .collect::<Result<_>>()?;
    check(cancel)?;
    let unit = num(&tiles[0].header["unit_m"])?;
    let [lo, hi] = bounds(near.iter().copied());
    let extent = [lo[0], lo[1], hi[0] + 1, hi[1] + 1].map(|v| f64::from(v) * size);
    let mut header = json!({"unit_m": unit, "extent_m": extent});
    // the widths of lanes, where they are not as shipped
    let bridges = &tiles[0].header["settings"]["bridges"];
    if !bridges.is_null() {
        header["settings"] = json!({"bridges": bridges});
    }
    // the rows as a join would have them: the lines in one piece, and all in its order, each with the tile and the number
    // there of every row it is made of
    let mut at: Vec<(usize, usize)> = vec![];
    let mut all: Vec<(usize, Row, Vec<usize>)> = vec![];
    let mut keys: BTreeMap<u64, Vec<(usize, Row)>> = BTreeMap::new();
    for (n, tile) in tiles.iter().enumerate() {
        for (k, row) in tile.rows.iter().enumerate() {
            if !SEEN.contains(&row.layer) {
                continue;
            }
            let position = at.len();
            at.push((n, k));
            match row.line.filter(|_| row.layer == 2) {
                Some((key, _)) => keys.entry(key).or_default().push((position, row.clone())),
                None => all.push((position, row.clone(), vec![position])),
            }
        }
    }
    for pieces in keys.into_values() {
        let lines = join::lines_of(pieces).into_iter();
        all.extend(lines.map(|(row, of)| (of.iter().copied().min().unwrap_or(0), row, of)));
    }
    let block = num(&tiles[0].header["settings"]["block_m"])?;
    let n = (block / unit).round() as i32;
    let (first, last) = (
        owner([0, 1].map(|k| (extent[k] / unit).round() as i32), n),
        owner([2, 3].map(|k| (extent[k] / unit).round() as i32), n),
    );
    let blocks = Blocks {
        first,
        last,
        nx: last[0] - first[0] + 1,
        n,
    };
    for (_, row, _) in &mut all {
        row.block = blocks.block(row);
    }
    all.sort_by_cached_key(|(position, row, _)| (blocks.place(row), *position));
    let mut of: Vec<Vec<usize>> = Vec::with_capacity(all.len());
    let mut rows: Vec<Row> = Vec::with_capacity(all.len());
    for (_, row, pieces) in all {
        of.push(pieces);
        rows.push(row);
    }
    let threads = rayon::current_num_threads();
    let (made, _) =
        terrabake_glb::corrections::correct(&mut header, rows, threads, &Default::default())?;
    let mut made = made.into_iter().peekable();
    let mut done = vec![BTreeMap::new(); tiles.len()];
    let mut gone: Vec<Vec<usize>> = vec![vec![]; tiles.len()];
    for pieces in of {
        let (n, k) = at[pieces[0]];
        let old = &tiles[n].rows[k];
        let layer = old.layer;
        // a tree without room is left out: the next one is another's
        if layer == 6 {
            let at = old.points().next();
            let same = made.peek().is_some_and(|new| {
                let [x, y] = new.mapped.unwrap_or_default();
                new.layer == 6 && new.points().next().map(|p| [p[0] + x, p[1] + y]) == at
            });
            if !same {
                gone[n].push(k);
                *done[n].entry("trees_left_out").or_default() += 1;
                continue;
            }
        }
        let mut new = made.next().context("a row is missing")?;
        ensure!(new.layer == layer, "the rows lost their order");
        if let [_, _, ..] = pieces[..] {
            // a line in pieces: each gets what the whole of it got there
            let mut own: Vec<Row> = (pieces.iter())
                .map(|&p| tiles[at[p].0].rows[at[p].1].clone())
                .collect();
            crate::pieces::share(&new, &mut own.iter_mut().collect::<Vec<_>>(), unit);
            for (&p, row) in pieces.iter().zip(own) {
                let (n, k) = at[p];
                let spans = |r: &Row| r.road.as_ref().map_or(0, |road| road.spans.len());
                if spans(&row) != spans(&tiles[n].rows[k]) {
                    *done[n].entry("lines").or_default() += 1;
                }
                tiles[n].rows[k] = row;
            }
            continue;
        }
        let spans = |r: &Row| r.road.as_ref().map_or(0, |road| road.spans.len());
        let what = match layer {
            1 if new.over != 0 || !new.mouths.is_empty() => "houses",
            2 if spans(&new) != spans(old) => "lines",
            6 if new.mapped.is_some() => "trees_moved",
            _ => continue,
        };
        *done[n].entry(what).or_default() += 1;
        // what the tile knows of the row by itself stays
        (new.block, new.line) = (old.block, old.line);
        tiles[n].rows[k] = new;
    }
    gone.iter_mut().for_each(|rows| rows.sort_unstable());
    let of = near.iter().zip(tiles).zip(gone.into_iter().zip(done));
    let of: Vec<_> = of.filter(|((t, _), _)| inside.contains(t)).collect();
    of.into_par_iter()
        .map(|((t, mut tile), (gone, done))| {
            let mut n = 0;
            tile.rows.retain(|_| {
                n += 1;
                gone.binary_search(&(n - 1)).is_err()
            });
            tile.header[ENHANCEMENT] = true.into();
            let level = tile.header["settings"]["zstd_level"].as_i64();
            let level = level.context("zstd_level")? as i32;
            Ok(Made {
                at: *t,
                bytes: codec::city(&tile.rows, tile.header, tile.graph, level)?,
                done,
            })
        })
        .collect()
}
