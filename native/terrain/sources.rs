//! A terrain fetch open for sampling, and the sources of its points.
use super::*;

pub(super) struct Fetch {
    pub(super) levels: Vec<Level>,
    pub(super) sources: Vec<Value>,
    // Finest source and all entries to credit in each zoom-12 cell.
    coverage: HashMap<Q, (i8, u128)>,
    pub(super) listed: u128,
    /// The level the last point sampled with a source took its height from.
    pub(super) last: usize,
    /// The last point sampled: its position in the tiles' frame and the level that gave
    /// it a height, with a source or without, None where none did.
    pub(super) found: (P, Option<usize>),
    /// The four points of the last anchor cell sampled, each with the level that gave it
    /// a height (`UNKNOWN` where the cell's sampling stopped before it).
    pub(super) corners: Vec<(P, u8)>,
}
pub(super) fn table_entry<'a>(key: &str, table: &'a Value) -> Option<(&'a String, &'a Value)> {
    table["sources"]
        .as_object()
        .unwrap()
        .iter()
        .filter(|(k, _)| {
            k.as_str() == key
                || k.strip_suffix('*')
                    .is_some_and(|prefix| key.starts_with(prefix))
        })
        .min_by_key(|(k, _)| SOURCES.find(&format!("[sources.\"{k}\"]")))
}
pub(super) fn source(key: &str, m: &Value, table: &Value) -> (usize, Value) {
    let listing = &m["coverage"]["sources"][key];
    let entry = table_entry(key, table);
    if let Some((name, e)) = entry {
        let mut v = json!({"key":key});
        for k in [
            "name",
            "producer",
            "kind",
            "resolution_m",
            "datum",
            "licence",
            "credit",
        ] {
            v[k] = e[k].clone();
        }
        if v["resolution_m"].is_null() {
            v["resolution_m"] = listing["resolution"].clone();
        }
        return (
            SOURCES
                .find(&format!("[sources.\"{name}\"]"))
                .unwrap_or(usize::MAX),
            v,
        );
    }
    let name = listing["name"].as_str().unwrap_or(key);
    let producer = listing["producer"]
        .as_str()
        .or(m["provider"]["name"].as_str())
        .unwrap_or("provider");
    let licence = listing["license"]
        .as_str()
        .unwrap_or("not stated by the provider");
    let mut credit = format!("{name} by {producer}");
    if listing["license"].is_string() {
        credit.push_str(&format!(", {licence}"));
    }
    (
        usize::MAX,
        json!({"key":key,"name":name,"producer":producer,"kind":"bare-earth","datum":"not stated by the provider","licence":licence,"credit":credit,"resolution_m":listing["resolution"].as_f64().unwrap_or(0.)}),
    )
}
impl Fetch {
    pub(super) fn open(folder: &Path, m: &Value, cancel: &AtomicBool) -> Result<Self> {
        let gsi = m["provider"]["name"] == "gsi";
        ensure!(
            gsi || m["provider"]["name"] == "mapterhorn",
            "unknown elevation provider"
        );
        let table: Value = toml::from_str(SOURCES)?;
        let mut specs = vec![];
        let mut keys = BTreeSet::new();
        let tiles = m["tiles"].as_array().context("tiles")?;
        if gsi {
            let provider = m["settings"]["providers"]
                .as_array()
                .context("providers")?
                .iter()
                .find(|p| p["name"] == "gsi")
                .context("GSI")?;
            for l in provider["levels"].as_array().context("levels")? {
                let src = l["source"].as_str().context("source")?;
                keys.insert(src);
                specs.push((
                    l["zoom"].as_i64().context("zoom")?,
                    l["layer"].as_str().context("layer")?,
                    src,
                ));
            }
        } else {
            keys.extend(
                m["coverage"]["sources"]
                    .as_object()
                    .context("missing coverage")?
                    .keys()
                    .map(String::as_str),
            );
            let zooms = tiles
                .iter()
                .filter_map(|t| t["zoom"].as_i64())
                .collect::<BTreeSet<_>>();
            for z in zooms.into_iter().rev() {
                specs.push((z, "", ""));
            }
        }
        let mut entries = keys
            .into_iter()
            .map(|k| source(k, m, &table))
            .collect::<Vec<_>>();
        entries.sort_by_key(|e| e.0);
        ensure!(entries.len() <= 127, "too many sources");
        let sources = entries.into_iter().map(|e| e.1).collect::<Vec<_>>();
        let index = |key: &str| {
            sources
                .iter()
                .position(|e| e["key"] == key)
                .map_or(0, |i| i as i8 + 1)
        };
        let mut levels = vec![];
        let mut coverage = HashMap::new();
        for (zoom, layer, key) in specs {
            ensure!((0..=22).contains(&zoom), "invalid zoom");
            let mut files = HashMap::new();
            for t in tiles
                .iter()
                .chain(m["absent"].as_array().into_iter().flatten())
            {
                if t["zoom"] != zoom || gsi && t["level"] != layer {
                    continue;
                }
                check(cancel)?;
                let path = if let Some(file) = t["file"].as_str() {
                    ensure!(
                        Path::new(file)
                            .components()
                            .all(|c| matches!(c, std::path::Component::Normal(_))),
                        "bad tile path"
                    );
                    let p = folder.join(file);
                    raw::verify(&p, t)?;
                    Some(p)
                } else {
                    None
                };
                files.insert(
                    [
                        t["x"].as_i64().context("x")? as i32,
                        t["y"].as_i64().context("y")? as i32,
                    ],
                    path,
                );
            }
            levels.push(Level {
                name: if gsi {
                    format!("{layer} z{zoom}")
                } else {
                    format!("mapterhorn z{zoom}")
                },
                zoom: zoom as i32,
                source: index(key),
                px: if gsi { 256 } else { 512 },
                strict: gsi || levels.is_empty(),
                files,
                cache: HashMap::new(),
                order: VecDeque::new(),
            });
        }
        if !gsi {
            for (k, v) in m["coverage"]["tiles"]
                .as_object()
                .context("coverage tiles")?
            {
                let fields = k.split('/').collect::<Vec<_>>();
                ensure!(
                    fields.len() == 3 && fields[0] == "12",
                    "invalid coverage key"
                );
                let mut names = v
                    .as_array()
                    .context("source ids")?
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>();
                let res = |k: &str| {
                    m["coverage"]["sources"][k]["resolution"]
                        .as_f64()
                        .unwrap_or(f64::INFINITY)
                };
                names.sort_by(|a, b| res(a).total_cmp(&res(b)).then(a.cmp(b)));
                if let Some(k) = names.first() {
                    let mask = names
                        .iter()
                        .fold(0u128, |bits, n| bits | (1u128 << index(n)));
                    coverage.insert([fields[1].parse()?, fields[2].parse()?], (index(k), mask));
                }
            }
        }
        ensure!(!levels.is_empty(), "no elevation tiles");
        Ok(Self {
            levels,
            sources,
            coverage,
            listed: 0,
            last: 0,
            found: ([0., 0.], None),
            corners: Vec::with_capacity(4),
        })
    }
    /// The tile the stop names when the grid points of a chunk's tiles reach past the
    /// fetch: level by level, finest first, of the tiles the points still without a height
    /// read, the first in (x, y) order that a level asked over the whole region lacks.
    pub(super) fn first_uncovered(
        &mut self,
        g: &Grid,
        piece: &[Q],
        k: i32,
        cell: f64,
    ) -> Result<Option<NotCovered>> {
        let [lo, hi] = bounds(piece.iter().copied());
        let mut open = vec![];
        for j in lo[1] * k..=(hi[1] + 1) * k {
            for i in lo[0] * k..=(hi[0] + 1) * k {
                open.push(Self::frac(g, [i, j], cell));
            }
        }
        for l in &mut self.levels {
            if open.is_empty() {
                break;
            }
            if l.strict {
                let mut needed = BTreeSet::new();
                for &frac in &open {
                    l.needed(frac, &mut needed);
                }
                if let Some(&tile) = needed.iter().find(|t| !l.files.contains_key(*t)) {
                    return Ok(Some(NotCovered {
                        name: l.name.clone(),
                        zoom: l.zoom,
                        tile,
                    }));
                }
            }
            let mut left = vec![];
            for frac in open {
                if l.sample(frac)?.is_none() {
                    left.push(frac);
                }
            }
            open = left;
        }
        Ok(None)
    }
    pub(super) fn frac(g: &Grid, p: Q, cell: f64) -> P {
        let [lon, lat] = g.inverse(p.map(|v| v as f64 * cell));
        let lat = lat.clamp(-MAX_LATITUDE, MAX_LATITUDE);
        let (sin, cos) = math::sincos(lat.to_radians());
        [
            (lon + 180.) / 360.,
            (1. - math::asinh(sin / cos) / std::f64::consts::PI) * 0.5,
        ]
    }
    /// Name the sources the zoom-12 tile of a point lists; its finest source, or 0.
    fn list(&mut self, frac: P) -> i8 {
        if !self.coverage.is_empty()
            && let Some(&(source, mask)) =
                self.coverage.get(&frac.map(|v| (v * 4096.).floor() as i32))
        {
            self.listed |= mask;
            return source;
        }
        0
    }
    /// The four points of an anchor cell sampled from the fetch, every point's zoom-12 tile
    /// named first; None when the fetch does not cover one of them.
    pub(super) fn cell(
        &mut self,
        g: &Grid,
        c: Q,
        cell: f64,
        unit: f64,
    ) -> Result<Option<[Sample; 4]>> {
        let corners: [Q; 4] =
            std::array::from_fn(|i| [c[0] + (i % 2) as i32, c[1] + (i / 2) as i32]);
        for p in corners {
            self.list(Self::frac(g, p, cell));
        }
        let mut v = [(0, -1); 4];
        // the corners as the report's figures take them: sampled here, else to sample
        self.corners.clear();
        for p in corners {
            self.corners.push((Self::frac(g, p, cell), UNKNOWN));
        }
        for (n, (z, p)) in v.iter_mut().zip(corners).enumerate() {
            match self.sample(g, p, cell, unit) {
                Ok(sample) => *z = sample,
                Err(e) if e.is::<NotCovered>() => return Ok(None),
                Err(e) => return Err(e),
            }
            self.corners[n].1 = self.found.1.map_or(NONE, |n| n as u8);
        }
        Ok(Some(v))
    }
    pub(super) fn sample(&mut self, g: &Grid, p: Q, cell: f64, unit: f64) -> Result<Sample> {
        let frac = Self::frac(g, p, cell);
        self.found = (frac, None);
        let finest = self.list(frac);
        for (n, l) in self.levels.iter_mut().enumerate() {
            if let Some(h) = l.sample(frac)? {
                self.found.1 = Some(n);
                let src = if l.source == 0 { finest } else { l.source };
                if src > 0 {
                    ensure!((h / unit).abs() < (1 << 30) as f64, "height overflow");
                    self.last = n;
                    return Ok(((h / unit).round() as i32, src));
                }
                break;
            }
        }
        Ok((0, 0))
    }
}
pub(super) fn credits(entries: &[Value]) -> String {
    let mut words = vec![];
    for s in entries {
        if let Some(c) = s["credit"].as_str()
            && !words.contains(&c)
        {
            words.push(c);
        }
    }
    words.join("; ")
}

pub(super) fn entry_without_points(v: &Value) -> Value {
    let mut e = v.clone();
    if let Some(o) = e.as_object_mut() {
        o.remove("points");
    }
    e
}

/// Sources in the order of the table of credits, then by key.
pub(super) fn ordered(sources: &mut [Value]) -> Result<()> {
    let table: Value = toml::from_str(SOURCES)?;
    sources.sort_by_cached_key(|v| {
        let k = v["key"].as_str().unwrap_or_default();
        (source(k, &Value::Null, &table).0, k.to_owned())
    });
    Ok(())
}

/// The sources of a terrain file into its header (`h`), each with its count of points
/// (`counts`, by position in `sources` plus one), in the table's order for a joined file: those
/// with points, used by an anchor or `listed` (a bit per position plus one); the index of each
/// position in that list.
pub(super) fn source_table(
    h: &mut Value,
    sources: &[Value],
    counts: &[usize],
    extra: &[(Q, [Sample; 4])],
    listed: u128,
) -> Result<Vec<i8>> {
    let tile = h["tile"].is_object();
    let mut table = vec![];
    let mut index = vec![0i8; counts.len()];
    let mut order = (0..sources.len()).collect::<Vec<_>>();
    if !tile {
        let definitions: Value = toml::from_str(SOURCES)?;
        order.sort_by_cached_key(|&i| {
            let key = sources[i]["key"].as_str().unwrap_or("");
            (source(key, &Value::Null, &definitions).0, key.to_string())
        });
    }
    for i in order {
        let s = &sources[i];
        if listed & (1u128 << (i + 1)) != 0
            || counts[i + 1] > 0
            || extra
                .iter()
                .any(|(_, p)| p.iter().any(|a| a.1 == i as i8 + 1))
        {
            let mut entry = s.clone();
            entry["points"] = json!(counts[i + 1]);
            table.push(entry);
            index[i + 1] = table.len() as i8;
        }
    }
    h["attribution"] = json!(credits(&table));
    h["sources"] = Value::Array(table);
    if !extra.is_empty() {
        h["anchor_cells"] = json!(extra.iter().flat_map(|x| x.0).collect::<Vec<_>>());
        h["anchor_heights"] = json!(
            extra
                .iter()
                .flat_map(|x| x.1.map(|v| v.0))
                .collect::<Vec<_>>()
        );
        h["anchor_sources"] = json!(
            extra
                .iter()
                .flat_map(|x| x.1.map(|v| if v.1 < 0 { -1 } else { index[v.1 as usize] }))
                .collect::<Vec<_>>()
        );
    }
    Ok(index)
}
