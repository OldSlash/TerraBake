//! Whether a place lies in one of many areas: in the water, or in a house.
use crate::City;
use std::collections::{HashMap, HashSet};
use terrabake_reader::Row;

/// Metres of the squares the areas are looked up by.
const SQUARE_M: f64 = 200.;

/// The areas of a layer.
pub struct Areas {
    areas: Vec<Area>,
    squares: HashMap<[i64; 2], Vec<usize>>,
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

/// The squares a box from `low` to `high` lies in.
fn squares(low: [f64; 2], high: [f64; 2], size: f64) -> impl Iterator<Item = [i64; 2]> {
    let [from, to] = [low, high].map(|p| p.map(|v| (v / size).floor() as i64));
    (from[0]..=to[0]).flat_map(move |x| (from[1]..=to[1]).map(move |y| [x, y]))
}

impl Areas {
    /// The areas of water of a map; none where it has none.
    pub fn water(city: &City) -> Option<Self> {
        Self::of(city, city.layer("water_areas"))
    }
    /// The houses near some boxes, each its lowest and its highest corner in metres, but for those `left_out` by their numbers;
    /// none where there are none.
    pub fn houses(
        city: &City,
        near: impl Iterator<Item = [[f64; 2]; 2]>,
        left_out: &HashSet<usize>,
    ) -> Option<Self> {
        let near: HashSet<[i64; 2]> = near
            .flat_map(|[low, high]| squares(low, high, SQUARE_M))
            .collect();
        let size = SQUARE_M / city.unit;
        let rows = city.layer("buildings").enumerate();
        let rows = rows.filter(|(n, _)| !left_out.contains(n));
        let rows = rows.map(|(_, row)| row).filter(|row| {
            let mut points = row.points().map(|q| city.units(q));
            points.next().is_some_and(|first| {
                let (low, high) = points.fold((first, first), |(low, high), p| {
                    (
                        [0, 1].map(|k| low[k].min(p[k])),
                        [0, 1].map(|k| high[k].max(p[k])),
                    )
                });
                squares(low, high, size).any(|own| near.contains(&own))
            })
        });
        Self::of(city, rows)
    }
    fn of<'a>(city: &City, rows: impl Iterator<Item = &'a Row>) -> Option<Self> {
        let areas: Vec<Area> = rows.filter_map(|row| Area::new(city, row)).collect();
        let mut by: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
        for (k, area) in areas.iter().enumerate() {
            for own in squares(area.low, area.high, SQUARE_M / city.unit) {
                by.entry(own).or_default().push(k);
            }
        }
        (!areas.is_empty()).then_some(Self {
            areas,
            squares: by,
            unit: city.unit,
        })
    }
    /// Whether one holds a place in metres.
    pub fn holds(&self, p: [f64; 2]) -> bool {
        let p = p.map(|v| v / self.unit);
        let own = p.map(|v| (v / (SQUARE_M / self.unit)).floor() as i64);
        let near = self.squares.get(&own).into_iter().flatten();
        near.into_iter().any(|&k| self.areas[k].holds(p))
    }
}
