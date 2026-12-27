//! The size warning: about how much memory and time the bake of an area takes, by its chunks
//! and workers. The figures come from the measured bake of one test area, so they are a guide:
//! another machine or another density of the data moves them.
use super::*;
use std::io::Write;

/// The bake the figures were measured on, as the warning names it.
const BASIS: &str = "Osaka, 100 km², four chunks, 2026-12-27, release build on the owner's machine";
/// Of a chunk with one worker: per km² of its tiles, every layer but the segments; per km² of
/// the tiles widened by the margin, the network the segments read.
const TILES_SECONDS: f64 = 0.082;
const NETWORK_SECONDS: f64 = 0.0098;
/// The memory of a chunk by the same two areas, fitted on its peak, which its network sets.
const TILES_BYTES: f64 = 0.55e6;
const NETWORK_BYTES: f64 = 0.60e6;
/// The memory of the process beside the chunk it holds.
const PROCESS_BYTES: f64 = 146e6;
/// What each worker after the first adds to the peak.
const WORKER_BYTES: f64 = 3e6;
/// The part of the time that more workers do not shorten.
const SERIAL: f64 = 0.30;
const EARTH_RADIUS_M: f64 = 6_371_000.;

/// What one chunk takes: its memory, and its time with one worker.
pub struct Chunk {
    pub bytes: f64,
    pub seconds: f64,
}

/// What a bake takes, its chunks added one by one.
#[derive(Default)]
pub struct Bake {
    pub tiles: usize,
    pub chunks: usize,
    /// The memory of the largest chunk.
    pub chunk_bytes: f64,
    /// The time of all chunks with one worker.
    one_worker_seconds: f64,
    /// The largest east-west distance of a tile corner from its grid's central meridian.
    pub farthest_m: f64,
}

impl Bake {
    /// The bake of an area, by the chunks the bake takes.
    pub fn of(area: &Value, s: &settings::Bake) -> Result<Self> {
        let mut out = Self::default();
        for (g, ts) in grids(area, s)? {
            for chunk in pipeline::chunks(&ts, s.tiles.chunk) {
                let bounds = bounds(chunk.iter().copied());
                out.add(&g, bounds, chunk.len(), s.tiles.margin_m);
            }
        }
        Ok(out)
    }

    /// Add a chunk of `tiles` tiles between the columns and rows `lo` and `hi`.
    pub fn add(&mut self, g: &Grid, [lo, hi]: [Q; 2], tiles: usize, margin: f64) -> Chunk {
        let [w, s, e, n] = g.extent(lo, hi, margin);
        let network = (e - w) * (n - s) / 1e6;
        let area = tiles as f64 * (g.size / 1000.).powi(2);
        let chunk = Chunk {
            bytes: TILES_BYTES * area + NETWORK_BYTES * network,
            seconds: TILES_SECONDS * area + NETWORK_SECONDS * network,
        };
        self.tiles += tiles;
        self.chunks += 1;
        self.chunk_bytes = self.chunk_bytes.max(chunk.bytes);
        self.one_worker_seconds += chunk.seconds;
        self.farthest_m = self
            .farthest_m
            .max((w + margin).abs())
            .max((e - margin).abs());
        chunk
    }

    /// The workers share the work inside one chunk at a time.
    pub fn seconds(&self, workers: usize) -> f64 {
        self.one_worker_seconds * (SERIAL + (1. - SERIAL) / workers.max(1) as f64)
    }

    /// One chunk is held whatever the workers.
    pub fn peak_bytes(&self, workers: usize) -> f64 {
        PROCESS_BYTES + self.chunk_bytes + workers.saturating_sub(1) as f64 * WORKER_BYTES
    }

    /// The scale distortion at the farthest tile corner, in centimetres per kilometre.
    pub fn distortion_cm_per_km(&self) -> f64 {
        self.farthest_m.powi(2) / (2. * EARTH_RADIUS_M.powi(2)) * 1e5
    }

    /// Half a coordinate unit in centimetres: a distortion above it is told.
    fn half_unit_cm(unit_m: f64) -> f64 {
        unit_m / 2. * 100.
    }

    /// The figures of the size warning, which the panel words itself.
    pub fn figures(&self, unit_m: f64, workers: usize) -> Value {
        json!({
            "workers": workers,
            "peak_bytes": self.peak_bytes(workers),
            "seconds": self.seconds(workers),
            "distortion_cm_per_km": self.distortion_cm_per_km(),
            "farthest_m": self.farthest_m,
            "half_unit_cm": Self::half_unit_cm(unit_m),
        })
    }

    /// The size warning of the area `name` of `km2` km² in units of `unit_m`: the whole line
    /// the commands print.
    pub fn warning(&self, name: &str, km2: f64, unit_m: f64, workers: usize) -> String {
        let plural = |n: usize, one: &str| {
            format!(
                "{} {one}{}",
                grouped(n as f64, 0),
                if n == 1 { "" } else { "s" }
            )
        };
        let seconds = self.seconds(workers);
        let time = if seconds < 120. {
            format!("{:.0} s", seconds.max(1.))
        } else {
            format!("{} min", grouped(seconds / 60., 0))
        };
        let distortion = self.distortion_cm_per_km();
        let digits = if distortion < 1. { 2 } else { 1 };
        let half_unit_cm = Self::half_unit_cm(unit_m);
        let note = if distortion > half_unit_cm {
            format!(", more than half the coordinate unit per km ({half_unit_cm} cm)")
        } else {
            String::new()
        };
        format!(
            "terrabake: warning: area {name}: {} km², {} in {}, {}; the bake takes about {:.2} GB \
             of memory at its peak and about {time}, both estimates from the bake of {BASIS}; \
             distortion {distortion:.digits$} cm per km at {:.1} km from the central meridian{note}",
            grouped(km2, 1),
            plural(self.tiles, "tile"),
            plural(self.chunks, "chunk"),
            plural(workers, "worker"),
            self.peak_bytes(workers) / 1e9,
            self.farthest_m / 1000.,
        )
    }
}

/// A number with its thousands apart: `10 000.0`.
fn grouped(v: f64, decimals: usize) -> String {
    let text = format!("{v:.decimals$}");
    let whole = text.find('.').unwrap_or(text.len());
    let mut out = String::with_capacity(text.len() + whole / 3);
    for (i, c) in text.char_indices() {
        if i > 0 && i < whole && (whole - i).is_multiple_of(3) {
            out.push(' ');
        }
        out.push(c);
    }
    out
}

/// Print the size warning of an area to standard error, before its fetch or its bake.
pub fn warn(name: &str, area: &Value, s: &settings::Bake, workers: usize) -> Result<()> {
    let km2 = num(&areas::preview(area, s)?["km2"])?;
    let line = Bake::of(area, s)?.warning(name, km2, s.format.unit_m, workers);
    // a closed standard error does not stop the command
    let _ = writeln!(std::io::stderr().lock(), "{line}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An area of `size` metres a side round Tokyo's anchor and the shipped settings.
    fn square(size: f64) -> Result<(Value, settings::Bake)> {
        let area = areas::normalize(
            &json!({"name":"Tokyo","anchor":[139.7528,35.6852],"size_m":[size,size]}),
        )?;
        Ok((area, settings::shipped()?))
    }

    fn near(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-9 * b.abs(), "{a} is not {b}");
    }

    #[test]
    fn a_chunk_of_8_by_8_tiles() -> Result<()> {
        let g = Grid::new([139.7528, 35.6852], None, 1000., 0.1)?;
        let mut bake = Bake::default();
        let chunk = bake.add(&g, [[0, 0], [7, 7]], 64, 3000.);
        near(chunk.bytes, 0.55e6 * 64. + 0.60e6 * 196.);
        assert_eq!(format!("{:.2}", chunk.bytes / 1e9), "0.15");
        near(chunk.seconds, 0.082 * 64. + 0.0098 * 196.);
        Ok(())
    }

    #[test]
    fn workers_shorten_the_time_and_raise_the_peak() -> Result<()> {
        let (area, s) = square(10000.)?;
        let bake = Bake::of(&area, &s)?;
        assert_eq!((bake.tiles, bake.chunks), (100, 4));
        near(bake.seconds(8) / bake.seconds(1), 0.3 + 0.7 / 8.);
        near(bake.peak_bytes(8) - bake.peak_bytes(1), 7. * 3e6);
        let table = [1, 2, 4, 8].map(|w| {
            let (t, m) = (bake.seconds(w), bake.peak_bytes(w));
            (format!("{t:.1}"), (m / 1e6).floor())
        });
        let want = [("12.9", 232.), ("8.4", 235.), ("6.1", 241.), ("5.0", 253.)];
        assert_eq!(table, want.map(|(t, m)| (t.to_owned(), m)));
        Ok(())
    }

    #[test]
    fn more_chunks_of_the_same_size_take_the_same_memory() -> Result<()> {
        let of = |size: f64| -> Result<Bake> {
            let (area, s) = square(size)?;
            Bake::of(&area, &s)
        };
        let (few, many) = (of(16_000.)?, of(100_000.)?);
        assert_eq!((few.chunks, many.chunks), (4, 169));
        near(few.chunk_bytes, many.chunk_bytes);
        for workers in [1, 8] {
            near(few.peak_bytes(workers), many.peak_bytes(workers));
        }
        assert!(many.seconds(8) > 30. * few.seconds(8));
        Ok(())
    }

    #[test]
    fn the_line_of_an_area() -> Result<()> {
        let line = |size: f64, km2: f64, workers: usize| -> Result<String> {
            let (area, s) = square(size)?;
            Ok(Bake::of(&area, &s)?.warning("a", km2, 0.1, workers))
        };
        let tokyo = line(10000., 100., 8)?;
        assert!(tokyo.starts_with("terrabake: warning: area a: "));
        for part in [
            "100.0 km², 100 tiles in 4 chunks, 8 workers;",
            "about 0.25 GB of memory at its peak and about 5 s, both estimates",
            "Osaka, 100 km², four chunks, 2026-12-27",
            "0.03 cm per km at 5.0 km from the central meridian",
        ] {
            assert!(tokyo.contains(part), "{part}: {tokyo}");
        }
        assert!(tokyo.ends_with("meridian") && !tokyo.contains('\n'));
        let large = line(100_000., 10_000., 1)?;
        for part in [
            "10 000.0 km², 10 000 tiles in 169 chunks, 1 worker;",
            "3.1 cm per km at 50.0 km from the central meridian",
        ] {
            assert!(large.contains(part), "{part}: {large}");
        }
        let wide = line(140_000., 19_600., 4)?;
        assert!(
            wide.ends_with(
                "6.0 cm per km at 70.0 km from the central meridian, more than half the \
                 coordinate unit per km (5 cm)"
            ),
            "{wide}"
        );
        Ok(())
    }
}
