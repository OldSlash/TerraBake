//! Whether a place lies in the water.
use crate::City;
use terrabake_reader::Row;

/// The areas of water of a map.
pub struct Water {
    areas: Vec<Area>,
    unit: f64,
}

/// One area of water: its box, and its edges by the bands of it from south to north they lie in: a bay has a
/// hundred thousand edges, and a line across it meets a few.
struct Area {
    low: [f64; 2],
    high: [f64; 2],
    bands: Vec<Vec<[[f64; 2]; 2]>>,
}
impl Area {
    fn new(city: &City, row: &Row) -> Option<Self> {
        let rings = row.parts.iter().map(|part| {
            let points = part.pts.iter().map(|q| city.units(*q));
            points.collect::<Vec<_>>()
        });
        let rings: Vec<_> = rings.collect();
        let all = || rings.iter().flatten();
        let most = |k: usize| all().fold(f64::NEG_INFINITY, |a, p| a.max(p[k]));
        let least = |k: usize| all().fold(f64::INFINITY, |a, p| a.min(p[k]));
        let count = all().count();
        if count == 0 {
            return None;
        }
        let mut out = Self {
            low: [least(0), least(1)],
            high: [most(0), most(1)],
            bands: vec![vec![]; (count >> 3).clamp(1, 1024)],
        };
        for ring in &rings {
            for (k, a) in ring.iter().enumerate() {
                let b = &ring[k.checked_sub(1).unwrap_or(ring.len() - 1)];
                if a[1] != b[1] {
                    for band in out.band(a[1].min(b[1]))..=out.band(a[1].max(b[1])) {
                        out.bands[band].push([*a, *b]);
                    }
                }
            }
        }
        Some(out)
    }
    fn band(&self, y: f64) -> usize {
        let part = (y - self.low[1]) / (self.high[1] - self.low[1]);
        ((part * self.bands.len() as f64) as usize).min(self.bands.len() - 1)
    }
    fn holds(&self, p @ [x, y]: [f64; 2]) -> bool {
        if (0..2).any(|k| p[k] < self.low[k] || p[k] > self.high[k]) {
            return false;
        }
        let crossed = self.bands[self.band(y)].iter().filter(|[a, b]| {
            (a[1] > y) != (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]
        });
        crossed.count() % 2 == 1
    }
}

impl Water {
    /// The areas of water of a map; none where it has none.
    pub fn new(city: &City) -> Option<Self> {
        let areas = city.layer("water_areas");
        let areas: Vec<Area> = areas.filter_map(|row| Area::new(city, row)).collect();
        (!areas.is_empty()).then_some(Self {
            areas,
            unit: city.unit,
        })
    }
    /// A place in metres.
    pub fn holds(&self, p: [f64; 2]) -> bool {
        let p = p.map(|v| v / self.unit);
        self.areas.iter().any(|area| area.holds(p))
    }
}
