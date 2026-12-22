//! Heights of grid points from the levels of a terrain fetch, finest first.
use super::*;

/// A grid point needs a tile that the fetch did not ask for, at a level it asks over its
/// whole region.
#[derive(Debug)]
pub(super) struct NotCovered {
    pub(super) name: String,
    pub(super) zoom: i32,
    pub(super) tile: Q,
}
impl std::fmt::Display for NotCovered {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let Self {
            name,
            zoom,
            tile: [x, y],
        } = self;
        write!(
            f,
            "level {name} needs tile {zoom}/{x}/{y}, which the fetch did not ask for"
        )
    }
}
impl std::error::Error for NotCovered {}
/// The latitude past which Web Mercator tiles hold no more rows; a point beyond it takes the
/// tiles' first or last row.
pub(super) const MAX_LATITUDE: f64 = 85.0511287798066;
pub(super) struct Level {
    /// The name of the level: `<layer> z<zoom>` for GSI, `mapterhorn z<zoom>`.
    pub(super) name: String,
    pub(super) zoom: i32,
    pub(super) px: i32,
    pub(super) source: i8,
    /// The fetch asked this level over its whole region, so a tile it does not list stops
    /// the bake: every GSI level and the finest Mapterhorn zoom. A coarser Mapterhorn zoom is
    /// asked only under an absent tile and beside it; a tile it does not list holds no data.
    pub(super) strict: bool,
    pub(super) files: HashMap<Q, Option<PathBuf>>,
    pub(super) cache: HashMap<Q, Vec<f32>>,
    pub(super) order: VecDeque<Q>,
}
impl Level {
    pub(super) fn sample(&mut self, frac: P) -> Result<Option<f64>> {
        let [x, y] = frac.map(|x| x * 2f64.powi(self.zoom) * self.px as f64 - 0.5);
        let [i, j] = [x.floor() as i32, y.floor() as i32];
        let (u, v) = (x - i as f64, y - j as f64);
        // a level asked over the whole region stops for any of the four pixels' tiles it did
        // not ask for, as every tile the points read is checked; four pixels in one
        // tile (most points) are checked by the loop below
        if self.strict && owner([i, j], self.px) != owner([i + 1, j + 1], self.px) {
            for k in 0..4 {
                let tile = owner([i + k % 2, j + k / 2], self.px);
                if !self.files.contains_key(&tile) {
                    return Err(NotCovered {
                        name: self.name.clone(),
                        zoom: self.zoom,
                        tile,
                    }
                    .into());
                }
            }
        }
        let mut h = [0.; 4];
        for (k, a) in h.iter_mut().enumerate() {
            let p = [i + (k % 2) as i32, j + (k / 2) as i32];
            let tile = owner(p, self.px);
            let path = match self.files.get(&tile) {
                Some(Some(path)) => path,
                // absent at the provider, or not asked at a coarser zoom: the next level
                Some(None) => return Ok(None),
                None if self.strict => {
                    return Err(NotCovered {
                        name: self.name.clone(),
                        zoom: self.zoom,
                        tile,
                    }
                    .into());
                }
                None => return Ok(None),
            };
            let pixels = if let Some(pixels) = self.cache.get(&tile) {
                pixels
            } else {
                let pixels = decode(path, self.px == 256)?;
                if self.order.len() == 32 {
                    self.cache.remove(&self.order.pop_front().unwrap());
                }
                self.order.push_back(tile);
                self.cache.entry(tile).or_insert(pixels)
            };
            let [x, y] = p.map(|a| a.rem_euclid(self.px));
            *a = pixels[(y * self.px + x) as usize] as f64;
            if !a.is_finite() {
                return Ok(None);
            }
        }
        Ok(Some(
            (h[0] * (1. - u) + h[1] * u) * (1. - v) + (h[2] * (1. - u) + h[3] * u) * v,
        ))
    }
    /// The tiles whose pixels the bilinear sample of a point reads.
    pub(super) fn needed(&self, frac: P, into: &mut BTreeSet<Q>) {
        self.needed_after(frac, into, &mut [None; 4]);
    }
    /// As `needed`, a tile given just before by the same corner not added again.
    fn needed_after(&self, frac: P, into: &mut BTreeSet<Q>, last: &mut [Option<Q>; 4]) {
        let [x, y] = frac.map(|x| x * 2f64.powi(self.zoom) * self.px as f64 - 0.5);
        let [i, j] = [x.floor() as i32, y.floor() as i32];
        for (k, seen) in last.iter_mut().enumerate() {
            let tile = owner([i + k as i32 % 2, j + k as i32 / 2], self.px);
            if *seen != Some(tile) {
                into.insert(tile);
                *seen = Some(tile);
            }
        }
    }
}
/// The figures of a bake's sampling and its terrain report: per level the points it gave a
/// height (None for a level no point reached) and the elevation tiles it decoded, the most
/// tiles of one level held at once, the anchors' points, the chunks and the borders of two
/// tiles compared.
pub(super) struct Sampling {
    pub(super) names: Vec<String>,
    pub(super) by_level: Vec<Option<usize>>,
    pub(super) decoded: Vec<usize>,
    pub(super) held: usize,
    pub(super) around: usize,
    pub(super) chunks: usize,
    pub(super) borders: usize,
}
impl Sampling {
    pub(super) fn new(levels: &[Level]) -> Self {
        Self {
            names: levels.iter().map(|l| l.name.clone()).collect(),
            by_level: vec![None; levels.len()],
            decoded: vec![0; levels.len()],
            held: 0,
            around: 0,
            chunks: 0,
            borders: 0,
        }
    }
    /// One sampling of the points: level by level, finest first, while points remain, every
    /// tile their pixels read decoded where it is stored; the points found counted by level
    /// when `count`. None where a level asked over the whole region lacks a tile they read
    /// (that sampling stops there), else the most tiles of one level. Each point comes with
    /// the level that gave it a height when the bake sampled it already (`NONE` for none),
    /// else with `UNKNOWN`, and is sampled here.
    pub(super) fn sample(
        &mut self,
        levels: &mut [Level],
        mut open: Vec<(P, u8)>,
        count: bool,
    ) -> Result<Option<usize>> {
        let mut held = 0;
        for (n, l) in levels.iter_mut().enumerate() {
            if open.is_empty() {
                break;
            }
            // the tiles the open points read, gathered over parts of the points at once
            let level: &Level = l;
            let gather = |part: &[(P, u8)]| {
                let mut found = BTreeSet::new();
                let mut last = [None; 4];
                for &(f, _) in part {
                    level.needed_after(f, &mut found, &mut last);
                }
                found
            };
            let needed = if open.len() > 1 << 16 {
                use rayon::prelude::*;
                open.par_chunks(1 << 16)
                    .map(gather)
                    .reduce(BTreeSet::new, |mut a, b| {
                        a.extend(b);
                        a
                    })
            } else {
                gather(&open)
            };
            if l.strict && needed.iter().any(|t| !l.files.contains_key(t)) {
                return Ok(None);
            }
            let stored = needed
                .iter()
                .filter(|t| matches!(l.files.get(*t), Some(Some(_))))
                .count();
            self.decoded[n] += stored;
            held = held.max(stored);
            // the points this level gives a height leave; the others go on to the next
            let before = open.len();
            let mut failed = None;
            open.retain(|&(f, at)| {
                let here = if at == UNKNOWN {
                    match l.sample(f) {
                        Ok(v) => v.is_some(),
                        Err(e) => {
                            failed.get_or_insert(e);
                            false
                        }
                    }
                } else {
                    usize::from(at) == n
                };
                !here
            });
            if let Some(e) = failed {
                return Err(e);
            }
            if count {
                *self.by_level[n].get_or_insert(0) += before - open.len();
            }
        }
        Ok(Some(held))
    }
    pub(super) fn add(&mut self, other: &Self) {
        for (a, b) in self.by_level.iter_mut().zip(&other.by_level) {
            if let Some(n) = b {
                *a.get_or_insert(0) += n;
            }
        }
        for (a, b) in self.decoded.iter_mut().zip(&other.decoded) {
            *a += b;
        }
        self.held = self.held.max(other.held);
        self.around += other.around;
        self.chunks += other.chunks;
        self.borders += other.borders;
    }
}
/// A point the bake has not sampled yet, and one no level gave a height.
pub(super) const UNKNOWN: u8 = u8::MAX;
pub(super) const NONE: u8 = u8::MAX - 1;

#[test]
fn sample_across_cached_tiles() -> Result<()> {
    let dir = tempfile::tempdir_in("target")?;
    let path = dir.path().join("dem.png");
    let mut png = png::Encoder::new(fs::File::create(&path)?, 256, 256);
    png.set_color(png::ColorType::Rgb);
    png.write_header()?
        .write_image_data(&vec![1; 256 * 256 * 3])?;
    let mut level = Level {
        name: "dem_png z8".into(),
        zoom: 8,
        px: 256,
        source: 1,
        strict: true,
        files: (0..128).map(|x| ([x, 0], Some(path.clone()))).collect(),
        cache: HashMap::new(),
        order: VecDeque::new(),
    };
    let mut misses = 0;
    for i in 0..128 {
        for x in (i - 7).max(0)..=i {
            misses += usize::from(!level.cache.contains_key(&[x, 0]));
            let point = [(x as f64 + 0.5) / 256., 0.5 / 256.];
            assert_eq!(level.sample(point)?, Some(657.93_f32 as f64));
            assert!(level.cache.len() <= 32);
        }
    }
    assert_eq!(misses, 128);
    Ok(())
}
