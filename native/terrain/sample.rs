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
/// The decoded elevation tiles a level keeps: the last ones asked for the first time.
const KEPT: usize = 32;
/// The pixels of an elevation tile as heights in metres.
type Pixels = Arc<Vec<f32>>;
/// The last decoded elevation tiles of a level, one store for all workers.
#[derive(Default)]
pub(super) struct Store(Mutex<Kept>);
#[derive(Default)]
struct Kept {
    /// per tile its pixels, none while the worker that asked first decodes them
    tiles: HashMap<Q, Arc<Mutex<Option<Pixels>>>>,
    order: VecDeque<Q>,
}
impl Store {
    /// The pixels of a tile, decoded once however many workers ask for it at a time.
    fn pixels(&self, tile: Q, decode: impl FnOnce() -> Result<Vec<f32>>) -> Result<Pixels> {
        let slot = {
            let mut kept = self.0.lock().expect("no worker panics holding the store");
            if let Some(slot) = kept.tiles.get(&tile) {
                slot.clone()
            } else {
                if kept.order.len() == KEPT
                    && let Some(oldest) = kept.order.pop_front()
                {
                    kept.tiles.remove(&oldest);
                }
                kept.order.push_back(tile);
                kept.tiles.entry(tile).or_default().clone()
            }
        };
        let mut pixels = slot.lock().expect("no worker panics decoding a tile");
        if let Some(pixels) = &*pixels {
            return Ok(pixels.clone());
        }
        Ok(pixels.insert(Arc::new(decode()?)).clone())
    }
}
/// What a worker has at hand of one level: the tiles of the last point's four pixels, so that
/// it asks the store only when it comes to another tile, and every tile its points read.
#[derive(Default)]
pub(super) struct Near {
    /// per pixel its tile, with the pixels of one that is stored
    tiles: [Option<(Q, Option<Pixels>)>; 4],
    pub(super) read: BTreeSet<Q>,
}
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
    pub(super) store: Store,
}
impl Level {
    /// The position of a point in the level's pixels.
    fn position(&self, frac: P) -> P {
        frac.map(|x| x * 2f64.powi(self.zoom) * self.px as f64 - 0.5)
    }
    /// The height of a point, None where one of its four pixels holds no data. A level asked
    /// over the whole region stops for any of their tiles it did not ask for.
    pub(super) fn sample(&self, frac: P, near: &mut Near) -> Result<Option<f64>> {
        let [x, y] = self.position(frac);
        let [i, j] = [x.floor() as i32, y.floor() as i32];
        let (u, v) = (x - i as f64, y - j as f64);
        let pixel = |k: usize| [i + (k % 2) as i32, j + (k / 2) as i32];
        for k in 0..4 {
            let tile = owner(pixel(k), self.px);
            if near.tiles[k].as_ref().is_some_and(|t| t.0 == tile) {
                continue;
            }
            near.read.insert(tile);
            let pixels = match self.files.get(&tile) {
                Some(Some(path)) => {
                    let mut at_hand = near.tiles.iter().flatten();
                    Some(match at_hand.find(|t| t.0 == tile) {
                        Some((_, Some(pixels))) => pixels.clone(),
                        _ => self.store.pixels(tile, || decode(path, self.px == 256))?,
                    })
                }
                None if self.strict => return Err(self.not_covered(tile).into()),
                // absent at the provider, or not asked at a coarser zoom: the next level
                _ => None,
            };
            near.tiles[k] = Some((tile, pixels));
        }
        let mut h = [0.; 4];
        for (k, a) in h.iter_mut().enumerate() {
            let Some((_, Some(pixels))) = &near.tiles[k] else {
                return Ok(None);
            };
            let [x, y] = pixel(k).map(|a| a.rem_euclid(self.px));
            *a = pixels[(y * self.px + x) as usize] as f64;
            if !a.is_finite() {
                return Ok(None);
            }
        }
        Ok(Some(
            (h[0] * (1. - u) + h[1] * u) * (1. - v) + (h[2] * (1. - u) + h[3] * u) * v,
        ))
    }
    pub(super) fn not_covered(&self, tile: Q) -> NotCovered {
        NotCovered {
            name: self.name.clone(),
            zoom: self.zoom,
            tile,
        }
    }
    /// The tiles whose pixels the bilinear sample of a point reads.
    pub(super) fn needed(&self, frac: P, into: &mut BTreeSet<Q>) {
        let [i, j] = self.position(frac).map(|v| v.floor() as i32);
        into.extend((0..4).map(|k| owner([i + k % 2, j + k / 2], self.px)));
    }
    /// How many of these tiles the fetch stored.
    fn stored(&self, tiles: &BTreeSet<Q>) -> usize {
        let stored = |t: &&Q| matches!(self.files.get(*t), Some(Some(_)));
        tiles.iter().filter(stored).count()
    }
}
/// What a part of a chunk's grid points read: per level the points it gave a height and the
/// elevation tiles the points that came to it read.
pub(super) struct Counts {
    pub(super) by_level: Vec<usize>,
    pub(super) read: Vec<BTreeSet<Q>>,
}
impl Counts {
    pub(super) fn new(levels: usize) -> Self {
        Self {
            by_level: vec![0; levels],
            read: vec![BTreeSet::new(); levels],
        }
    }
    pub(super) fn add(&mut self, other: Self) {
        for (a, b) in self.by_level.iter_mut().zip(other.by_level) {
            *a += b;
        }
        for (a, mut b) in self.read.iter_mut().zip(other.read) {
            a.append(&mut b);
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
    /// The grid points of a chunk, counted: the tiles stored of those read count as decoded, once
    /// for the chunk. A level asked over the whole region that lacks a tile the points read ends
    /// the count before it.
    pub(super) fn chunk(&mut self, levels: &[Level], counts: &Counts) {
        self.chunks += 1;
        let mut held = 0;
        for (n, l) in levels.iter().enumerate() {
            let read = &counts.read[n];
            if read.is_empty() {
                break;
            }
            if l.strict && read.iter().any(|t| !l.files.contains_key(t)) {
                return;
            }
            let stored = l.stored(read);
            self.decoded[n] += stored;
            held = held.max(stored);
            *self.by_level[n].get_or_insert(0) += counts.by_level[n];
        }
        self.held = self.held.max(held);
    }
    /// One sampling of anchor points: level by level, finest first, while points remain, every
    /// tile their pixels read decoded where it is stored. False where a level asked over the
    /// whole region lacks a tile they read (that sampling stops there). Each point comes with
    /// the level that gave it a height when the bake sampled it already (`NONE` for none),
    /// else with `UNKNOWN`, and is sampled here.
    pub(super) fn anchors(&mut self, levels: &[Level], mut open: Vec<(P, u8)>) -> Result<bool> {
        for (n, l) in levels.iter().enumerate() {
            if open.is_empty() {
                break;
            }
            let mut needed = BTreeSet::new();
            for &(f, _) in &open {
                l.needed(f, &mut needed);
            }
            if l.strict && needed.iter().any(|t| !l.files.contains_key(t)) {
                return Ok(false);
            }
            self.decoded[n] += l.stored(&needed);
            // the points this level gives a height leave; the others go on to the next
            let mut near = Near::default();
            let mut left = vec![];
            for (f, at) in open {
                let here = if at == UNKNOWN {
                    l.sample(f, &mut near)?.is_some()
                } else {
                    usize::from(at) == n
                };
                if !here {
                    left.push((f, at));
                }
            }
            open = left;
        }
        Ok(true)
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
/// An anchor point the bake has not sampled yet, and one no level gave a height.
pub(super) const UNKNOWN: u8 = u8::MAX;
pub(super) const NONE: u8 = u8::MAX - 1;

#[cfg(test)]
mod tests {
    use super::*;

    /// A level of `n` tiles in a row, each of one height of its own.
    fn level(dir: &Path, n: i32) -> Result<Level> {
        let mut files = HashMap::new();
        for x in 0..n {
            let path = dir.join(format!("{x}.png"));
            let mut png = png::Encoder::new(fs::File::create(&path)?, 256, 256);
            png.set_color(png::ColorType::Rgb);
            let pixel = [0, x as u8, 1];
            png.write_header()?
                .write_image_data(&pixel.repeat(256 * 256))?;
            files.insert([x, 0], Some(path));
        }
        Ok(Level {
            name: "dem_png z8".into(),
            zoom: 8,
            px: 256,
            source: 1,
            strict: true,
            files,
            store: Store::default(),
        })
    }
    fn kept(l: &Level) -> usize {
        l.store.0.lock().unwrap().tiles.len()
    }

    /// Points going back and forth over 128 tiles, on one thread and on eight that share the
    /// store: the same heights, and never more than 32 tiles kept.
    #[test]
    fn one_store_for_all_workers() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let n = 128;
        let level = level(dir.path(), n)?;
        let heights = |from: i32| -> Result<Vec<Option<f64>>> {
            let mut near = Near::default();
            let mut out = vec![];
            for i in (0..n).map(|i| (i + from) % n) {
                for x in (i - 7).max(0)..=i {
                    // the middle of the tile, and between its last pixel and the next tile's
                    out.push(level.sample([(x as f64 + 0.5) / 256., 0.5 / 256.], &mut near)?);
                    if x + 1 < n {
                        let border = [(x as f64 + 1.) / 256., 0.5 / 256.];
                        out.push(level.sample(border, &mut near)?);
                    }
                    assert!(kept(&level) <= KEPT);
                }
            }
            Ok(out)
        };
        let starts: Vec<i32> = (0..8).map(|w| w * 5).collect();
        let alone = starts
            .iter()
            .map(|&s| heights(s))
            .collect::<Result<Vec<_>>>()?;
        assert_eq!(alone[0][0], Some((1. * 0.01_f64) as f32 as f64));
        let together = pool(8)?.install(|| workers::in_order(&starts, |&s| heights(s)))?;
        assert_eq!(alone, together);
        assert_eq!(kept(&level), KEPT);
        Ok(())
    }

    #[test]
    fn a_tile_asked_for_at_once_is_decoded_once() -> Result<()> {
        let store = Store::default();
        let decoded = std::sync::atomic::AtomicUsize::new(0);
        pool(8)?.install(|| {
            workers::in_order(0..64, |_| {
                store.pixels([0, 0], || {
                    decoded.fetch_add(1, Ordering::Relaxed);
                    std::thread::sleep(std::time::Duration::from_millis(5));
                    Ok(vec![1.])
                })
            })
        })?;
        assert_eq!(decoded.into_inner(), 1);
        Ok(())
    }
}
