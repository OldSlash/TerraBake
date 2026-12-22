//! Disk-backed world planning and incremental strip-grid execution.
pub(super) mod regions;
use super::*;
use acquire::{Box4, Group, TYPES};
use pipeline::{json_file, read_json};
use planar::Polygon;
use rayon::prelude::*;
use settings::Bake;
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
/// The bake settings `text` for tiles of the world's strips, with the tile edge of the world
/// settings `w`.
pub(super) fn settings_of(text: &str, w: &Value) -> Result<Bake> {
    let mut s = settings::bake(toml::from_str(text)?)?;
    ensure!(!s.output.join, "world bake may not join");
    s.tiles.mode = settings::Mode::Grid;
    s.tiles.size_m = num(&w["tile_m"])?;
    s.check()?;
    grid(0, &s)?;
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
fn grid(strip: i32, s: &Bake) -> Result<Grid> {
    ensure!((-180..180).contains(&strip), "bad strip");
    let anchor = [strip as f64 + 0.5, 0.];
    Grid::new(anchor, Some(strip), s.tiles.size_m, s.format.unit_m)
}
fn tile_file(path: &Path, s: &Bake) -> Result<BTreeSet<Tile>> {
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
fn features(folder: &Path, w: &Value, key: &str) -> Result<BTreeMap<String, Vec<Polygon>>> {
    let v = read_json(&folder.join(leaf(string(&w[key])?)?))?;
    let mut map = BTreeMap::<String, Vec<Polygon>>::new();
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
        let g = planar::from_geojson(&f["geometry"])?;
        let polys: Vec<Polygon> = planar::polygons(&g).into_iter().cloned().collect();
        map.entry(code.to_owned())
            .or_default()
            .extend(if planar::valid(&polys) {
                polys
            } else {
                planar::repair(&polys)
            });
    }
    Ok(map)
}
/// The box of a cell widened by the margin: west, south, east, north.
fn cell_box(i: i32, j: i32, size: f64, m: f64) -> [f64; 4] {
    let (x, y) = (i as f64 * size, j as f64 * size);
    [x - m, y - m, x + size + m, y + size + m]
}
/// Whether the closed segment a-b meets the box: closed, or open when `open`. They are apart
/// when a line separates them: one of the box's sides or the segment's own line.
fn segment_meets_box(a: P, b: P, [w, s, e, n]: [f64; 4], open: bool) -> bool {
    let apart = |lo: f64, hi: f64, min: f64, max: f64| {
        if open {
            hi <= min || lo >= max
        } else {
            hi < min || lo > max
        }
    };
    if apart(a[0].min(b[0]), a[0].max(b[0]), w, e) || apart(a[1].min(b[1]), a[1].max(b[1]), s, n) {
        return false;
    }
    let sides = [[w, s], [e, s], [e, n], [w, n]].map(|c| planar::side(a, b, c));
    !(if open {
        sides.iter().all(|&o| o >= 0) || sides.iter().all(|&o| o <= 0)
    } else {
        sides.iter().all(|&o| o > 0) || sides.iter().all(|&o| o < 0)
    })
}
/// The cells of a range that meet polygons: a cell's box, widened by the margin, meets them
/// when an edge meets the box or the box's centre lies inside one of them (a box that no edge
/// meets lies wholly inside or outside each polygon). With `open`, also the cells whose open
/// box an edge enters, which a box covered by the polygons has none of.
struct Cells {
    i0: i32,
    j0: i32,
    width: usize,
    /// per cell: an edge meets its closed box (1), its open box (2), its centre is inside (4)
    state: Vec<u8>,
}
impl Cells {
    fn new(
        [i0, i1, j0, j1]: [i32; 4],
        size: f64,
        m: f64,
        polys: &[Polygon],
        cancel: &AtomicBool,
    ) -> Result<Self> {
        let width = (i1 - i0).max(0) as usize;
        let height = (j1 - j0).max(0) as usize;
        let mut state = vec![0u8; width * height];
        let at = |i: i32, j: i32| (j - j0) as usize * width + (i - i0) as usize;
        let ci = |v: f64| (v.floor() as i64).clamp(i64::from(i0), i64::from(i1) - 1) as i32;
        let cj = |v: f64| (v.floor() as i64).clamp(i64::from(j0), i64::from(j1) - 1) as i32;
        let mut rows: Vec<Vec<(usize, f64)>> = vec![vec![]; height];
        if width == 0 || height == 0 {
            return Ok(Self {
                i0,
                j0,
                width,
                state,
            });
        }
        for (k, poly) in polys.iter().enumerate() {
            check(cancel)?;
            for r in planar::rings(poly) {
                for v in r.windows(2) {
                    let (a, b) = (v[0], v[1]);
                    if a == b {
                        continue;
                    }
                    let (xa, xb) = (a[0].min(b[0]), a[0].max(b[0]));
                    let (ya, yb) = (a[1].min(b[1]), a[1].max(b[1]));
                    for j in cj((ya - m) / size - 1.)..=cj((yb + m) / size + 1.) {
                        for i in ci((xa - m) / size - 1.)..=ci((xb + m) / size + 1.) {
                            let c = at(i, j);
                            let bx = cell_box(i, j, size, m);
                            if state[c] & 1 == 0 && segment_meets_box(a, b, bx, false) {
                                state[c] |= 1;
                            }
                            if state[c] & 2 == 0 && segment_meets_box(a, b, bx, true) {
                                state[c] |= 2;
                            }
                        }
                    }
                    // where the edge crosses the line of the centres of a row
                    if a[1] != b[1] {
                        for j in cj(ya / size - 1.5)..=cj(yb / size + 0.5) {
                            let yc = (f64::from(j) + 0.5) * size;
                            if (a[1] > yc) != (b[1] > yc) {
                                let x = a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
                                rows[(j - j0) as usize].push((k, x));
                            }
                        }
                    }
                }
            }
        }
        // the centres inside a polygon, row by row, by the parity of the crossings to their
        // west; a centre near a crossing lies in a box the edge meets
        for (n, mut xs) in rows.into_iter().enumerate() {
            let j = j0 + n as i32;
            xs.sort_by(|p, q| p.0.cmp(&q.0).then(p.1.total_cmp(&q.1)));
            for one in xs.chunk_by(|p, q| p.0 == q.0) {
                for pair in one.chunks(2) {
                    let [(_, x0), (_, x1)] = pair else { continue };
                    let first = ((x0 / size - 0.5).ceil() as i64).max(i64::from(i0));
                    let last = ((x1 / size - 0.5).floor() as i64).min(i64::from(i1) - 1);
                    for i in first..=last {
                        let centre = (i as f64 + 0.5) * size;
                        if centre > *x0 && centre < *x1 {
                            state[at(i as i32, j)] |= 4;
                        }
                    }
                }
            }
        }
        Ok(Self {
            i0,
            j0,
            width,
            state,
        })
    }
    fn get(&self, i: i32, j: i32) -> u8 {
        self.state[(j - self.j0) as usize * self.width + (i - self.i0) as usize]
    }
    /// Whether the cell's closed box meets the polygons.
    fn meets(&self, i: i32, j: i32) -> bool {
        self.get(i, j) & 5 != 0
    }
    /// Whether the polygons cover the cell's box: its centre lies inside one of them and no
    /// edge enters the open box, so the box lies wholly inside that one.
    fn covers(&self, i: i32, j: i32) -> bool {
        self.get(i, j) & 6 == 4
    }
}
/// A ring cut to a closed box, side by side; the parts it keeps wind around every point of the
/// box as the ring does.
fn ring_in_box(ring: &[P], [w, s, e, n]: [f64; 4]) -> Vec<P> {
    let mut pts = ring.to_vec();
    if pts.len() > 1 && pts.first() == pts.last() {
        pts.pop();
    }
    for (k, x, low) in [(0, w, true), (0, e, false), (1, s, true), (1, n, false)] {
        let keep = |p: P| if low { p[k] >= x } else { p[k] <= x };
        let mut next = Vec::with_capacity(pts.len());
        for i in 0..pts.len() {
            let (a, b) = (pts[i], pts[(i + 1) % pts.len()]);
            if keep(a) {
                next.push(a);
            }
            if (a[k] < x) != (b[k] < x) && a[k] != x && b[k] != x {
                let t = (x - a[k]) / (b[k] - a[k]);
                let mut p = [0.; 2];
                p[k] = x;
                p[1 - k] = a[1 - k] + t * (b[1 - k] - a[1 - k]);
                next.push(p);
            }
        }
        pts = next;
        if pts.len() < 3 {
            return vec![];
        }
    }
    pts
}
/// The rings of polygons turned for the non-zero rule (shells counter-clockwise, holes
/// clockwise), each with its box.
fn boxed_rings(polys: &[Polygon]) -> Vec<(Vec<P>, [f64; 4])> {
    planar::turned_rings(polys)
        .into_iter()
        .map(|r| {
            let b = extent(&r);
            (r, b)
        })
        .collect()
}
/// Whether the land in a box, less the mask, has no area; both as `boxed_rings` gives them.
fn bare(land: &[(Vec<P>, [f64; 4])], mask: &[(Vec<P>, [f64; 4])], bx: [f64; 4]) -> bool {
    let cut = |rings: &[(Vec<P>, [f64; 4])]| -> Vec<Vec<P>> {
        rings
            .iter()
            .filter(|(_, [w, s, e, n])| !(*e < bx[0] || *w > bx[2] || *n < bx[1] || *s > bx[3]))
            .map(|(r, _)| ring_in_box(r, bx))
            .filter(|r| r.len() > 2)
            .collect()
    };
    let left = planar::float_overlay(
        &cut(land),
        &cut(mask),
        planar::OverlayRule::Difference,
        planar::FillRule::NonZero,
    );
    planar::from_float(left)
        .iter()
        .map(planar::area)
        .sum::<f64>()
        == 0.
}
fn meeting(
    out: &mut BTreeSet<Q>,
    boxes: &[Box4],
    shape: &[Polygon],
    excluded: Option<&[Polygon]>,
    w: &Value,
    cancel: &AtomicBool,
) -> Result<()> {
    let size = num(&w["cell_deg"])?;
    let m = num(&w["coast_margin_deg"])?;
    let mut rings = None;
    for &[west, south, east, north] in boxes {
        let range = [
            (west.max(-180.) / size).floor() as i32,
            (east.min(180.) / size).ceil() as i32,
            (south.max(-90.) / size).floor() as i32,
            (north.min(90.) / size).ceil() as i32,
        ];
        let land = Cells::new(range, size, m, shape, cancel)?;
        let skip = excluded
            .map(|x| Cells::new(range, size, m, x, cancel))
            .transpose()?;
        for i in range[0]..range[1] {
            check(cancel)?;
            for j in range[2]..range[3] {
                if !land.meets(i, j) {
                    continue;
                }
                if let (Some(other), Some(cells)) = (excluded, &skip)
                    && cells.meets(i, j)
                    && (cells.covers(i, j) || {
                        let (land, mask) =
                            rings.get_or_insert_with(|| (boxed_rings(shape), boxed_rings(other)));
                        bare(land, mask, cell_box(i, j, size, m))
                    })
                {
                    continue;
                }
                out.insert([i, j]);
            }
        }
    }
    Ok(())
}
fn select(args: &Args, root: &Path, w: &Value, s: &Bake, web: &Web<'_>) -> Result<Selection> {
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
        let country = |code: &str| -> Result<Vec<Polygon>> {
            let v = countries
                .get(code)
                .with_context(|| format!("unknown country {code}"))?;
            Ok(planar::union(v))
        };
        if default || !boxes.is_empty() {
            let mut land = vec![];
            for k in ["land_file", "islands_file"] {
                land.extend(features(&folder, w, k)?.into_values().flatten())
            }
            // the excluded countries as read, not merged: a union is an overlay over their whole
            // extent, whose grid (2^-22° for the world) moves their edges off the coast and the
            // pole they share with the land; `bare` merges them in each box at the box's scale
            let mut excluded = vec![];
            for k in w["exclude"].as_array().unwrap() {
                let code = string(k)?;
                excluded.extend(
                    countries
                        .get(code)
                        .with_context(|| format!("unknown country {code}"))?
                        .iter()
                        .cloned(),
                );
            }
            let mask = (!excluded.is_empty()).then_some(excluded);
            let all = [[-180., -90., 180., 90.]];
            meeting(
                &mut cells,
                if default { &all } else { &boxes },
                &land,
                mask.as_deref(),
                w,
                web.cancel,
            )?
        }
        for code in &args.countries {
            let g = country(&code.to_uppercase())?;
            let d = num(&w["coast_margin_deg"])?;
            let points: Vec<P> = g.iter().flat_map(planar::rings).flatten().collect();
            let [west, south, east, north] = extent(&points);
            meeting(
                &mut cells,
                &[[west - d, south - d, east + d, north + d]],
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
            let scan = acquire::scan(web, source, release, kind, &[], None, None)?;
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
    s: &'a Bake,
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
            let extent = g.extent(lo, hi, self.s.tiles.margin_m);
            boxes.push(acquire::border(&g, extent, 100.))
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
    config: &Bake,
) -> bool {
    let Ok(grid) = grid(strip, config) else {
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
    let extras = &config.extras;
    pipeline::verify_components(&path, &h, &grid, [i, j], release, settings, extras).is_ok()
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
                for chunk in pipeline::chunks(&ts, s.tiles.chunk) {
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
            let pool = rayon::ThreadPoolBuilder::new()
                .num_threads(bake_workers(args.workers, &s))
                .build()?;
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
                pool.install(|| pipeline::bake(&job, &s, key, cancel))?;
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
    let n = if step == "plan" { 8 } else { args.threads() };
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
    let args = Args::try_parse_from(["citybake", "world", "run", "w"])?;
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
