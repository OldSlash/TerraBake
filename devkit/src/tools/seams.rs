//! `terrabake-dev seams <grid folder> [--json <path>]`: the seams of a grid folder of tiles,
//! every border between two tiles of the same strip that the grid holds.
//!
//! The grid folder is `grid/` of a baked folder: its `set.json` gives the tile edge and the
//! unit, its strip folders (`<strip>/<i>_<j>.city.parquet`) the tiles. Tile (i, j) of a strip
//! covers x from i to i + 1 tile edges and y from j to j + 1 in the strip's coordinates. Two
//! checks, strip by strip:
//!
//! - Cut ends meet. A cut end of a line piece (layers `segments`, `water_lines`, `walls`) in
//!   one tile meets, in a tile across the border it lies on, a cut start of the same line
//!   (key) at the same point, with the same cut code, height and spans of one vertex and a
//!   distance along the line not smaller than the ending piece's; and every cut start is met
//!   by such an end.
//! - Anchors. The `cut_anchors` and `anchorless_rows` in each tile's header equal those the
//!   bake's own seam pass computes from the segment pieces of the strip's tiles that hold the
//!   line.
//!
//! A border whose neighbour tile is not in the grid is open: a cut end on it that nothing
//! meets is counted apart, not as a failure, and so is an anchor difference on a line with a
//! cut end off the ground beside a missing tile. Strips are separate systems and no line is
//! joined across a strip border, so what lies at strip borders is not checked.
//!
//! Tiles are read row after row (by j, then i); a meeting point is checked once every tile
//! touching it has been read, and the pieces of one line are resolved once no cut end of them
//! waits for a tile not yet read, so that a strip is never held whole.
//!
//! Prints the counts per strip and in all, then every failure with both tiles, the layer, the
//! line key and the point (in units of the strip's coordinates). Exits 1 when anything
//! fails, 0 otherwise, 2 when the folder is not a grid.
use super::{Json, option, py_float, py_path};
use anyhow::{Context, Result, bail, ensure};
use bytes::Bytes;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    ffi::OsString,
    path::{Path, PathBuf},
    process::ExitCode,
};
use terrabake_native::dev::{SeamRows, cut_ends, seams};
use terrabake_reader::{Row, codec};

/// The line layers: code and name.
const LINE_LAYERS: [(i8, &str); 3] = [(2, "segments"), (4, "water_lines"), (7, "walls")];
const STRIP_BORDERS: &str =
    "not checked: strips are separate systems and no line is joined across them";
const SET: &str = "set.json";
const CITY: &str = ".city.parquet";
const NO_ANCHOR: [i32; 3] = [-1, 0, 0];

/// A tile of a strip: (i, j).
pub type Tile = (i32, i32);
type Point = (i32, i32);
type CutKey = (&'static str, u64, Point, u8);

/// A cut end or start of a line piece: its tile, layer, key, point, cut code, height, the
/// piece's distance along its line in decimetres and its spans of one vertex there.
#[derive(Clone, Debug)]
struct Cut {
    tile: Tile,
    layer: &'static str,
    key: u64,
    point: Point,
    code: u8,
    height: i32,
    distance: u32,
    singles: Vec<(i32, i32)>,
}

/// A segment row with a cut end off the ground.
#[derive(Clone, Debug)]
struct Piece {
    tile: Tile,
    row: usize,
    key: u64,
    ends: [Point; 2],
    needs: [bool; 2],
}

/// The counts of a strip or of the whole grid.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Counts {
    pub tiles: usize,
    pub borders_checked: usize,
    pub borders_open: usize,
    pub cut_ends_checked: usize,
    pub cut_ends_open: usize,
    pub cut_ends_off_ground: usize,
    pub anchors_compared: usize,
    pub anchors_open: usize,
    pub failing_borders: usize,
    pub failures: usize,
}

impl Counts {
    fn add(&mut self, o: &Counts) {
        self.tiles += o.tiles;
        self.borders_checked += o.borders_checked;
        self.borders_open += o.borders_open;
        self.cut_ends_checked += o.cut_ends_checked;
        self.cut_ends_open += o.cut_ends_open;
        self.cut_ends_off_ground += o.cut_ends_off_ground;
        self.anchors_compared += o.anchors_compared;
        self.anchors_open += o.anchors_open;
        self.failing_borders += o.failing_borders;
        self.failures += o.failures;
    }

    fn json(&self) -> Json {
        let n = |v: usize| Json::Int(v as i128);
        Json::obj(vec![
            ("tiles", n(self.tiles)),
            ("borders_checked", n(self.borders_checked)),
            ("borders_open", n(self.borders_open)),
            ("cut_ends_checked", n(self.cut_ends_checked)),
            ("cut_ends_open", n(self.cut_ends_open)),
            ("cut_ends_off_ground", n(self.cut_ends_off_ground)),
            ("anchors_compared", n(self.anchors_compared)),
            ("anchors_open", n(self.anchors_open)),
            ("failing_borders", n(self.failing_borders)),
            ("failures", n(self.failures)),
        ])
    }

    /// The counts as one line of text.
    pub fn text(&self) -> String {
        format!(
            "{} tiles; borders checked {}, open {}, failing {}; cut ends checked {}, at open \
             borders {}; cut ends off the ground {}, anchors equal {}, differing beside a \
             missing tile {}; failures {}",
            self.tiles,
            self.borders_checked,
            self.borders_open,
            self.failing_borders,
            self.cut_ends_checked,
            self.cut_ends_open,
            self.cut_ends_off_ground,
            self.anchors_compared,
            self.anchors_open,
            self.failures
        )
    }
}

/// A failure, or an anchor difference beside a missing tile: the tiles named `strip/i_j`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Failure {
    pub strip: i32,
    pub tiles: Vec<String>,
    pub layer: String,
    pub key: Option<u64>,
    pub point: Option<[i32; 2]>,
    pub problem: String,
}

impl Failure {
    fn json(&self) -> Json {
        Json::obj(vec![
            ("strip", Json::int(self.strip)),
            (
                "tiles",
                Json::List(self.tiles.iter().map(Json::str).collect()),
            ),
            ("layer", Json::str(&self.layer)),
            ("key", self.key.map_or(Json::Null, Json::int)),
            (
                "point",
                self.point.map_or(Json::Null, |p| {
                    Json::List(p.iter().map(|&v| Json::int(v)).collect())
                }),
            ),
            ("problem", Json::str(&self.problem)),
        ])
    }

    /// The failure as the tool prints it.
    pub fn text(&self) -> String {
        let layer = if self.layer.is_empty() {
            "-"
        } else {
            &self.layer
        };
        let key = self.key.map_or("None".into(), |k| k.to_string());
        let point = self
            .point
            .map_or("None".into(), |p| format!("[{}, {}]", p[0], p[1]));
        format!(
            "FAIL tiles {}, layer {layer}, key {key}, point {point}: {}",
            self.tiles.join(", "),
            self.problem
        )
    }
}

/// The seams of a grid folder.
#[derive(Clone, Debug)]
pub struct Outcome {
    pub grid: String,
    pub edge: i32,
    pub unit_m: f64,
    pub strips: Vec<(i32, Counts)>,
    pub total: Counts,
    pub failures: Vec<Failure>,
    pub open_differences: Vec<Failure>,
}

impl Outcome {
    /// The JSON the tool writes.
    pub fn json(&self) -> Json {
        Json::obj(vec![
            ("grid", Json::str(&self.grid)),
            ("edge_units", Json::int(self.edge)),
            ("unit_m", Json::Float(self.unit_m)),
            (
                "strips",
                Json::Obj(
                    self.strips
                        .iter()
                        .map(|(s, c)| (s.to_string(), c.json()))
                        .collect(),
                ),
            ),
            ("total", self.total.json()),
            (
                "failures",
                Json::List(self.failures.iter().map(Failure::json).collect()),
            ),
            (
                "open_differences",
                Json::List(self.open_differences.iter().map(Failure::json).collect()),
            ),
            ("strip_borders", Json::str(STRIP_BORDERS)),
        ])
    }
}

/// The tiles whose closed square holds a point.
fn touching(p: Point, edge: i32) -> Vec<Tile> {
    let (x, y) = p;
    let mut columns = vec![x.div_euclid(edge)];
    if x.rem_euclid(edge) == 0 {
        columns.push(x.div_euclid(edge) - 1);
    }
    let mut rows = vec![y.div_euclid(edge)];
    if y.rem_euclid(edge) == 0 {
        rows.push(y.div_euclid(edge) - 1);
    }
    let mut out = vec![];
    for &i in &columns {
        for &j in &rows {
            out.push((i, j));
        }
    }
    out
}

fn tile_name(strip: i32, t: Tile) -> String {
    format!("{strip}/{}_{}", t.0, t.1)
}

fn point(q: [i32; 2]) -> Point {
    (q[0], q[1])
}

/// The cut ends and the cut starts of a line row with a key.
fn cuts_of(tile: Tile, layer: &'static str, r: &Row) -> (Option<Cut>, Option<Cut>) {
    let Some((key, distance)) = r.line else {
        return (None, None);
    };
    if r.cuts == [0, 0] || r.parts.is_empty() || r.parts[0].pts.is_empty() {
        return (None, None);
    }
    let pts = &r.parts[0].pts;
    let last = pts.len() - 1;
    let spans: &[i32] = r.road.as_ref().map_or(&[], |road| &road.spans);
    let singles = |at: i32| {
        let mut v: Vec<(i32, i32)> = spans
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|s| s[2] == at && s[3] == at)
            .map(|s| (s[0], s[1]))
            .collect();
        v.sort_unstable();
        v
    };
    let cut = |side: usize| Cut {
        tile,
        layer,
        key,
        point: point(if side == 0 { pts[0] } else { pts[last] }),
        code: r.cuts[side],
        height: r.z(if side == 0 { 0 } else { last }),
        distance,
        singles: singles(if side == 0 { 0 } else { last as i32 }),
    };
    let end = (r.cuts[1] != 0).then(|| cut(1));
    let start = (r.cuts[0] != 0).then(|| cut(0));
    (end, start)
}

/// A tile's header and its line rows (segments, water lines, walls) in file order.
fn read_lines(path: &Path) -> Result<(Value, Vec<Row>)> {
    let data = std::fs::read(path)?;
    let (h, reader) = codec::inspect(Bytes::from(data))?;
    let groups: Vec<usize> = h["row_groups"]
        .as_array()
        .context("row_groups")?
        .iter()
        .enumerate()
        .filter(|(_, g)| matches!(g["layer"].as_i64(), Some(2 | 4 | 7)))
        .map(|(i, _)| i)
        .collect();
    let mut rows = vec![];
    for b in reader.with_row_groups(groups).build()? {
        let b = b?;
        for i in 0..b.num_rows() {
            rows.push(codec::decode(&b, i)?);
        }
    }
    Ok((h, rows))
}

fn integers(v: &Value) -> Vec<i64> {
    v.as_array()
        .map(|a| a.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default()
}

fn list_text(values: &[i32]) -> String {
    let parts: Vec<String> = values.iter().map(i32::to_string).collect();
    format!("[{}]", parts.join(", "))
}

/// The check of one strip, fed its tiles row after row.
struct StripCheck {
    strip: i32,
    present: BTreeSet<Tile>,
    edge: i32,
    unit: f64,
    counts: Counts,
    failures: Vec<Failure>,
    open_differences: Vec<Failure>,
    /// the meeting check: cut ends and starts by (layer, key, point, code)
    ends: BTreeMap<CutKey, Vec<Cut>>,
    starts: BTreeMap<CutKey, Vec<Cut>>,
    /// the anchors: by line key, the pieces with a cut end off the ground, every row the
    /// bake's seam pass takes (with heights), and the last tile row the key waits for
    pieces: BTreeMap<u64, Vec<Piece>>,
    rows: BTreeMap<u64, Vec<(Tile, usize, Row)>>,
    wait: BTreeMap<u64, i32>,
    open_keys: BTreeSet<u64>,
    stored: HashMap<(Tile, usize, usize), [i32; 3]>,
    stored_rows: HashMap<Tile, BTreeSet<usize>>,
    left: HashMap<Tile, usize>,
}

impl StripCheck {
    fn new(strip: i32, present: BTreeSet<Tile>, edge: i32, unit: f64) -> Self {
        let mut counts = Counts {
            tiles: present.len(),
            ..Counts::default()
        };
        for &(i, j) in &present {
            for (di, dj) in [(1, 0), (0, 1)] {
                if present.contains(&(i + di, j + dj)) {
                    counts.borders_checked += 1;
                }
            }
            for (di, dj) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                if !present.contains(&(i + di, j + dj)) {
                    counts.borders_open += 1;
                }
            }
        }
        Self {
            strip,
            present,
            edge,
            unit,
            counts,
            failures: vec![],
            open_differences: vec![],
            ends: BTreeMap::new(),
            starts: BTreeMap::new(),
            pieces: BTreeMap::new(),
            rows: BTreeMap::new(),
            wait: BTreeMap::new(),
            open_keys: BTreeSet::new(),
            stored: HashMap::new(),
            stored_rows: HashMap::new(),
            left: HashMap::new(),
        }
    }

    fn failure(
        &self,
        tiles: &[Tile],
        layer: &str,
        key: Option<u64>,
        p: Option<Point>,
        problem: String,
    ) -> Failure {
        Failure {
            strip: self.strip,
            tiles: tiles.iter().map(|&t| tile_name(self.strip, t)).collect(),
            layer: layer.to_owned(),
            key,
            point: p.map(|(x, y)| [x, y]),
            problem,
        }
    }

    fn fail(
        &mut self,
        tiles: &[Tile],
        layer: &str,
        key: Option<u64>,
        p: Option<Point>,
        problem: String,
    ) {
        let f = self.failure(tiles, layer, key, p, problem);
        self.failures.push(f);
    }

    fn across(&self, tile: Tile, p: Point) -> Vec<Tile> {
        touching(p, self.edge)
            .into_iter()
            .filter(|&t| t != tile)
            .collect()
    }

    fn add_tile(&mut self, tile: Tile, path: &Path) {
        let (header, rows) = match read_lines(path) {
            Ok(v) => v,
            Err(e) => {
                self.fail(
                    &[tile],
                    "",
                    None,
                    None,
                    format!("the tile cannot be read: {e:#}"),
                );
                return;
            }
        };
        for (code, name) in LINE_LAYERS {
            for r in rows.iter().filter(|r| r.layer == code) {
                let (end, start) = cuts_of(tile, name, r);
                if let Some(c) = end {
                    self.ends
                        .entry((c.layer, c.key, c.point, c.code))
                        .or_default()
                        .push(c);
                }
                if let Some(c) = start {
                    self.starts
                        .entry((c.layer, c.key, c.point, c.code))
                        .or_default()
                        .push(c);
                }
            }
        }
        let segments: Vec<Row> = rows.into_iter().filter(|r| r.layer == 2).collect();
        self.add_segments(tile, segments, &header);
    }

    fn add_segments(&mut self, tile: Tile, segments: Vec<Row>, header: &Value) {
        let mut found = vec![];
        for (row, r) in segments.iter().enumerate() {
            let Some((key, _)) = r.line else { continue };
            if r.cuts == [0, 0] || r.zs.is_empty() {
                continue;
            }
            let last = r.zs.len() - 1;
            let needs = [
                r.cuts[0] != 0 && r.zs[0] != 0,
                r.cuts[1] != 0 && r.zs[last] != 0,
            ];
            if needs == [false, false] {
                continue;
            }
            let pts = &r.parts[0].pts;
            found.push(Piece {
                tile,
                row,
                key,
                ends: [point(pts[0]), point(pts[pts.len() - 1])],
                needs,
            });
        }
        let anchors = integers(&header["cut_anchors"]);
        let listed: BTreeSet<usize> = integers(&header["anchorless_rows"])
            .into_iter()
            .map(|r| r as usize)
            .collect();
        let needed: usize = found
            .iter()
            .map(|p| p.needs.iter().filter(|n| **n).count())
            .sum();
        if anchors.len() != 3 * needed {
            self.fail(
                &[tile],
                "segments",
                None,
                None,
                format!(
                    "cut_anchors holds {} integers for {needed} cut ends off the ground",
                    anchors.len()
                ),
            );
            return;
        }
        let rows_found: BTreeSet<usize> = found.iter().map(|p| p.row).collect();
        let stray: Vec<String> = listed
            .difference(&rows_found)
            .map(usize::to_string)
            .collect();
        if !stray.is_empty() {
            self.fail(
                &[tile],
                "segments",
                None,
                None,
                format!(
                    "anchorless_rows lists rows [{}] that hold no cut end off the ground",
                    stray.join(", ")
                ),
            );
        }
        let mut n = 0;
        for p in &found {
            for side in 0..2 {
                if !p.needs[side] {
                    continue;
                }
                let v = &anchors[3 * n..3 * n + 3];
                self.stored
                    .insert((tile, p.row, side), [v[0] as i32, v[1] as i32, v[2] as i32]);
                n += 1;
                if self
                    .across(tile, p.ends[side])
                    .iter()
                    .any(|t| !self.present.contains(t))
                {
                    self.open_keys.insert(p.key);
                }
            }
        }
        // every row the bake's seam pass takes, and the tile rows its line waits for: those of
        // the tiles across each of its cut points, on the ground or not
        for (row, r) in segments.into_iter().enumerate() {
            let Some((key, _)) = r.line else { continue };
            if r.zs.is_empty() {
                continue;
            }
            let pts = &r.parts[0].pts;
            let mut wait = self.wait.get(&key).copied().unwrap_or(tile.1).max(tile.1);
            for side in 0..2 {
                if r.cuts[side] == 0 {
                    continue;
                }
                let at = point(if side == 0 {
                    pts[0]
                } else {
                    pts[pts.len() - 1]
                });
                for t in self.across(tile, at) {
                    if self.present.contains(&t) {
                        wait = wait.max(t.1);
                    }
                }
            }
            self.wait.insert(key, wait);
            self.rows.entry(key).or_default().push((tile, row, r));
        }
        if !found.is_empty() {
            self.stored_rows.insert(tile, listed);
            self.left.insert(tile, found.len());
        }
        for p in found {
            self.pieces.entry(p.key).or_default().push(p);
        }
        self.counts.cut_ends_off_ground += needed;
    }

    /// Check what no tile still to be read can change: after tile row `row`, or all.
    fn row_done(&mut self, row: Option<i32>) {
        self.meet(row);
        self.anchor(row);
    }

    fn meet(&mut self, row: Option<i32>) {
        let mut keys: BTreeSet<CutKey> = self.ends.keys().copied().collect();
        keys.extend(self.starts.keys().copied());
        for found in keys {
            let p = found.2;
            if row.is_some_and(|r| p.1.div_euclid(self.edge) > r) {
                continue;
            }
            let mut ends = self.ends.remove(&found).unwrap_or_default();
            let mut open_starts = self.starts.remove(&found).unwrap_or_default();
            let mut lone: Vec<(&str, Cut)> = vec![];
            ends.sort_by_key(|c| (c.distance, c.tile));
            for end in ends {
                let mut order: Vec<usize> = (0..open_starts.len()).collect();
                order.sort_by_key(|&k| (open_starts[k].distance, open_starts[k].tile));
                let matched = order.into_iter().find(|&k| {
                    let s = &open_starts[k];
                    s.tile != end.tile
                        && s.height == end.height
                        && s.distance >= end.distance
                        && s.singles == end.singles
                });
                match matched {
                    Some(k) => {
                        open_starts.remove(k);
                        self.counts.cut_ends_checked += 2;
                    }
                    None => lone.push(("ends", end)),
                }
            }
            lone.extend(open_starts.into_iter().map(|s| ("starts", s)));
            for (how, cut) in lone {
                let others = self.across(cut.tile, cut.point);
                if others.iter().all(|t| self.present.contains(t)) {
                    self.counts.cut_ends_checked += 1;
                    let singles: Vec<String> = cut
                        .singles
                        .iter()
                        .map(|(k, v)| format!("({k}, {v})"))
                        .collect();
                    let mut tiles = vec![cut.tile];
                    tiles.extend(others);
                    self.fail(
                        &tiles,
                        cut.layer,
                        Some(cut.key),
                        Some(cut.point),
                        format!(
                            "a piece {how} there (cut code {}, height {}, distance {} dm, spans \
                             of one vertex [{}]) and no piece of another tile meets it alike",
                            cut.code,
                            cut.height,
                            cut.distance,
                            singles.join(", ")
                        ),
                    );
                } else {
                    self.counts.cut_ends_open += 1;
                }
            }
        }
    }

    fn anchor(&mut self, row: Option<i32>) {
        let ready: Vec<u64> = self
            .wait
            .iter()
            .filter(|(_, w)| row.is_none_or(|r| **w <= r))
            .map(|(k, _)| *k)
            .collect();
        for key in ready {
            self.wait.remove(&key);
            let rows = self.rows.remove(&key).unwrap_or_default();
            let pieces = self.pieces.remove(&key).unwrap_or_default();
            let is_open = self.open_keys.remove(&key);
            if !pieces.is_empty() {
                self.compare(rows, pieces, is_open);
            }
        }
    }

    /// Compare the stored anchors of one line's pieces with those the bake's seam pass gives
    /// for the rows of the line.
    fn compare(&mut self, rows: Vec<(Tile, usize, Row)>, group: Vec<Piece>, is_open: bool) {
        let mut chains = SeamRows::new();
        for (t, i, r) in rows {
            chains.entry([t.0, t.1]).or_default().push((i, r));
        }
        let result = seams(&chains, self.unit);
        let mut computed: HashMap<(Tile, usize, usize), [i32; 3]> = HashMap::new();
        let mut listed: HashMap<Tile, BTreeSet<usize>> = HashMap::new();
        for (t, list) in &chains {
            let tile = (t[0], t[1]);
            let Some(s) = result.get(t) else { continue };
            listed.insert(tile, s.missing.iter().copied().collect());
            let mut n = 0;
            for (i, r) in list {
                for (_, _, side) in cut_ends(r) {
                    if let Some(v) = s.anchors.get(3 * n..3 * n + 3) {
                        computed.insert((tile, *i, side), [v[0], v[1], v[2]]);
                    }
                    n += 1;
                }
            }
        }
        for p in &group {
            let tile = p.tile;
            for side in 0..2 {
                if !p.needs[side] {
                    continue;
                }
                let stored = self
                    .stored
                    .remove(&(tile, p.row, side))
                    .unwrap_or(NO_ANCHOR);
                let got = computed
                    .get(&(tile, p.row, side))
                    .copied()
                    .unwrap_or(NO_ANCHOR);
                let at = p.ends[side];
                if stored == got {
                    self.counts.anchors_compared += 1;
                    continue;
                }
                let problem = format!(
                    "row {}, cut {}: cut_anchors holds {}, the joined line gives {}{}",
                    p.row,
                    if side == 0 { "start" } else { "end" },
                    list_text(&stored),
                    list_text(&got),
                    if got == NO_ANCHOR { " (no anchor)" } else { "" }
                );
                let mut tiles = vec![tile];
                tiles.extend(self.across(tile, at));
                self.difference(&tiles, p, at, problem, is_open);
            }
            let stored_listed = self
                .stored_rows
                .get(&tile)
                .is_some_and(|rows| rows.contains(&p.row));
            let is_listed = listed.get(&tile).is_some_and(|rows| rows.contains(&p.row));
            if stored_listed != is_listed {
                let problem = format!(
                    "row {}: anchorless_rows {} it, the joined line {} ground anchor",
                    p.row,
                    if stored_listed {
                        "lists"
                    } else {
                        "does not list"
                    },
                    if is_listed { "has no" } else { "has a" }
                );
                self.difference(&[tile], p, p.ends[0], problem, is_open);
            }
            if let Some(n) = self.left.get_mut(&tile) {
                *n -= 1;
                if *n == 0 {
                    self.left.remove(&tile);
                    self.stored_rows.remove(&tile);
                }
            }
        }
    }

    fn difference(
        &mut self,
        tiles: &[Tile],
        piece: &Piece,
        at: Point,
        problem: String,
        is_open: bool,
    ) {
        if is_open {
            self.counts.anchors_open += 1;
            let f = self.failure(tiles, "segments", Some(piece.key), Some(at), problem);
            self.open_differences.push(f);
        } else {
            self.fail(tiles, "segments", Some(piece.key), Some(at), problem);
        }
    }

    fn finish(&mut self) -> Counts {
        self.row_done(None);
        let borders: BTreeSet<Vec<String>> = self
            .failures
            .iter()
            .map(|f| {
                let mut two: Vec<String> = f.tiles.iter().take(2).cloned().collect();
                two.sort();
                two
            })
            .collect();
        self.counts.failing_borders = borders.len();
        self.counts.failures = self.failures.len();
        self.counts
    }
}

/// The tile edge in units and the unit of a grid folder, from its `set.json`.
fn grid_fields(grid: &Path) -> Result<(i32, f64)> {
    let path = grid.join(SET);
    let data: Value = serde_json::from_str(&std::fs::read_to_string(&path)?)?;
    ensure!(
        data["mode"] == "grid",
        "{} is not the set file of a grid",
        py_path(&path)
    );
    let unit = data["unit_m"].as_f64().context("unit_m")?;
    let size = data["size_m"].as_f64().context("size_m")?;
    ensure!(
        unit.is_finite() && unit > 0.,
        "the coordinate unit must be a positive number of metres, not {}",
        py_float(unit)
    );
    let scaled = size * (1.0 / unit);
    if !(scaled.is_finite() && scaled >= 1. && scaled == scaled.floor()) {
        bail!(
            "the tile edge of {} m is not a whole number of coordinate units of {} m",
            py_float(size),
            py_float(unit)
        );
    }
    Ok((scaled as i32, unit))
}

/// The strip folders of a grid folder, by strip number.
fn strips_of(grid: &Path) -> Result<Vec<(i32, PathBuf)>> {
    let mut found = vec![];
    for entry in std::fs::read_dir(grid)? {
        let p = entry?.path();
        let name = p
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let digits = name.trim_start_matches('-');
        if p.is_dir()
            && !digits.is_empty()
            && digits.chars().all(|c| c.is_ascii_digit())
            && let Ok(strip) = name.parse()
        {
            found.push((strip, p));
        }
    }
    found.sort();
    Ok(found)
}

/// The (i, j) of every city tile of a strip folder, sorted by j, then i.
fn tile_places(folder: &Path) -> Result<Vec<Tile>> {
    let mut found = vec![];
    for entry in std::fs::read_dir(folder)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        let Some(stem) = name.strip_suffix(CITY) else {
            continue;
        };
        let parts: Vec<&str> = stem.split('_').collect();
        if let [i, j] = parts[..]
            && let (Ok(i), Ok(j)) = (i.parse(), j.parse())
        {
            found.push((i, j));
        }
    }
    found.sort_by_key(|&(i, j)| (j, i));
    Ok(found)
}

/// The seams of every strip of a grid folder; `log` takes a line per strip.
pub fn check_grid(grid: &Path, log: &mut dyn FnMut(String)) -> Result<Outcome> {
    let (edge, unit) = grid_fields(grid)?;
    let mut out = Outcome {
        grid: py_path(grid),
        edge,
        unit_m: unit,
        strips: vec![],
        total: Counts::default(),
        failures: vec![],
        open_differences: vec![],
    };
    for (strip, folder) in strips_of(grid)? {
        let places = tile_places(&folder)?;
        if places.is_empty() {
            continue;
        }
        let mut check = StripCheck::new(strip, places.iter().copied().collect(), edge, unit);
        let mut row = None;
        for &(i, j) in &places {
            if let Some(r) = row
                && j != r
            {
                check.row_done(Some(r));
            }
            row = Some(j);
            check.add_tile((i, j), &folder.join(format!("{i}_{j}{CITY}")));
        }
        let counts = check.finish();
        out.strips.push((strip, counts));
        out.total.add(&counts);
        out.failures.append(&mut check.failures);
        out.open_differences.append(&mut check.open_differences);
        log(format!("strip {strip}: {}", counts.text()));
    }
    Ok(out)
}

pub fn main(args: &[OsString]) -> Result<ExitCode> {
    let (json, rest) = option(args, "json")?;
    let [grid] = &rest[..] else {
        eprintln!("usage: terrabake-dev seams <grid folder> [--json <path>]");
        return Ok(ExitCode::from(2));
    };
    let grid = PathBuf::from(grid);
    if !grid.join(SET).is_file() {
        eprintln!("{} holds no {SET}: not a grid folder", py_path(&grid));
        return Ok(ExitCode::from(2));
    }
    let outcome = check_grid(&grid, &mut |line| println!("{line}"))?;
    println!(
        "all {} strips: {}",
        outcome.strips.len(),
        outcome.total.text()
    );
    println!("strip borders: {STRIP_BORDERS}");
    for f in &outcome.failures {
        println!("{}", f.text());
    }
    if let Some(path) = json {
        let path = PathBuf::from(path);
        if let Some(parent) = path.parent()
            && !parent.as_os_str().is_empty()
        {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&path, outcome.json().text())?;
    }
    Ok(if outcome.failures.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    })
}
