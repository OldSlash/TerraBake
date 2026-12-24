//! Trees: those mapped one by one, and on request the template trees of the forests.
//!
//! No file holds the template trees. The viewer places them by a rule in whole numbers, on a grid
//! counted from the origin of the coordinate system, and this module follows it to the unit: cell
//! (i, j) of the grid has one candidate at a place and of a size mixed from i and j. It becomes a
//! tree where it lies in a forest and on no road, rail, water, building or paved area.
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    in_order,
    lines::{self, Clearance},
    mesh::{Copies, Mesh, Paint},
    rules,
};
use anyhow::{Result, ensure};
use std::{collections::HashMap, sync::Arc};
use terrabake_reader::{Q, Row};

/// The mapped trees, all of one size; the file states none.
pub fn mapped(city: &City, ground: &Ground, cancel: &Cancel) -> Result<Layer> {
    cancel.check()?;
    let places: Vec<_> = city
        .layer("trees")
        .filter_map(|row| row.points().next())
        .map(|q| (stand(city, ground, q), 0., 1.))
        .collect();
    let drawn = places.len();
    Ok(Layer {
        name: "trees",
        copies: copies(places),
        drawn,
        ..Layer::default()
    })
}

/// The template trees of the forests.
pub fn template(city: &City, ground: &Ground, cancel: &Cancel) -> Result<Layer> {
    let places: Vec<_> = place(city, cancel)?
        .into_iter()
        .map(|tree| (stand(city, ground, tree.at), 0., tree.size))
        .collect();
    let drawn = places.len();
    Ok(Layer {
        name: "template_trees",
        copies: copies(places),
        drawn,
        ..Layer::default()
    })
}

fn stand(city: &City, ground: &Ground, q: Q) -> [f64; 3] {
    let [east, north] = city.at(q);
    [east, ground.height_at([east, north]), -north]
}

fn copies(places: Vec<([f64; 3], f64, f64)>) -> Vec<Copies> {
    if places.is_empty() {
        return vec![];
    }
    // the mesh has a colour at every corner
    let paint = Paint {
        colour: [255; 3],
        unlit: false,
    };
    vec![Copies {
        mesh: Arc::new(tree()),
        paint,
        places,
    }]
}

/// A tree of size 1 on the origin: a cone over a trunk. The viewer's has a lid at both ends of the
/// trunk as well, which nobody can see.
pub fn tree() -> Mesh {
    let ring = |sides: &[[f64; 2]], radius: f64, up: f64| {
        sides
            .iter()
            .map(|[x, z]| [radius * x, up, radius * z])
            .collect::<Vec<_>>()
    };
    let crown = ring(
        &rules::SEVEN_SIDES,
        rules::CROWN_RADIUS_M,
        rules::CROWN_FOOT_M,
    );
    let sides = crown.len() as u32;
    let mut places = crown;
    places.push([0., rules::CROWN_TOP_M, 0.]);
    let mut triangles: Vec<_> = (0..sides).map(|k| [sides, k, (k + 1) % sides]).collect();
    triangles.extend((1..sides - 1).map(|k| [0, k + 1, k]));
    let mut shades = vec![rules::TREE_COLOUR; places.len()];

    let first = places.len() as u32;
    let sides = rules::FIVE_SIDES.len() as u32;
    for up in [0., rules::TRUNK_TOP_M] {
        places.extend(ring(&rules::FIVE_SIDES, rules::TRUNK_RADIUS_M, up));
    }
    for k in 0..sides {
        let [a, b] = [first + k, first + (k + 1) % sides];
        triangles.extend([[a, b, a + sides], [a + sides, b, b + sides]]);
    }
    shades.resize(places.len(), rules::TRUNK_COLOUR);
    Mesh {
        places,
        triangles,
        shades: Some(shades),
    }
}

/// A template tree: its place in the file's units and its size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tree {
    pub at: Q,
    pub size: f64,
}

/// Every template tree of a map, in the order of the grid's cells: from south to north, then from
/// west to east.
pub fn place(city: &City, cancel: &Cancel) -> Result<Vec<Tree>> {
    let forests: Vec<&Row> = city
        .layer("green_areas")
        .filter(|row| row.kind == rules::FOREST_KIND)
        .collect();
    if forests.is_empty() {
        return Ok(vec![]);
    }
    let step = (rules::TREE_STEP_M / city.unit).round();
    ensure!(
        step >= 1. && (step * city.unit - rules::TREE_STEP_M).abs() <= 1e-9 * rules::TREE_STEP_M,
        "{} m between the template trees is no whole number of the file's unit of {} m",
        rules::TREE_STEP_M,
        city.unit
    );
    let step = step as i64;
    let taken = Taken::new(city, step);
    let found = in_order(&forests, city.threads, cancel, |row| {
        Ok(in_forest(row, step, &taken))
    })?;
    let mut trees: Vec<_> = found.into_iter().flatten().collect();
    trees.sort_by_key(|(cell, _)| *cell);
    Ok(trees.into_iter().map(|(_, tree)| tree).collect())
}

fn mix32(mut h: u32) -> u32 {
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}

/// The candidate of a cell of the grid, whose lines lie `step` units apart.
fn candidate(i: i64, j: i64, step: i64) -> ([i64; 2], f64) {
    // the cells of a map of 32-bit places are 32-bit numbers
    let h = mix32((i as u32).wrapping_mul(73_856_093) ^ (j as u32).wrapping_mul(19_349_663));
    let x = i * step + i64::from(h & 0xffff) * step / 65536;
    let y = j * step + i64::from(h >> 16) * step / 65536;
    ([x, y], 0.8 + 0.4 * f64::from(mix32(h) % 1024) / 1024.)
}

/// The trees of one forest, each with its cell as [j, i].
fn in_forest(row: &Row, step: i64, taken: &Taken) -> Vec<([i64; 2], Tree)> {
    let forest = Outline::new(row, step);
    let mut out = vec![];
    for j in forest.low[1].div_euclid(step)..=forest.high[1].div_euclid(step) {
        for i in forest.low[0].div_euclid(step)..=forest.high[0].div_euclid(step) {
            let (at, size) = candidate(i, j, step);
            if forest.holds(at, step) && !taken.holds(at, step) {
                out.push((
                    [j, i],
                    Tree {
                        at: at.map(|v| v as i32),
                        size,
                    },
                ));
            }
        }
    }
    out
}

/// A polygon or several, by the even-odd rule over all their rings, in the file's units.
struct Outline {
    low: [i64; 2],
    high: [i64; 2],
    /// The edges by the rows of the trees' grid that they reach into, from the row of `low` on,
    /// so that a place meets those of its own row alone.
    rows: Vec<Vec<[Q; 2]>>,
}

impl Outline {
    fn new(row: &Row, step: i64) -> Outline {
        let mut low = [i64::MAX; 2];
        let mut high = [i64::MIN; 2];
        for q in row.points() {
            for k in 0..2 {
                low[k] = low[k].min(q[k].into());
                high[k] = high[k].max(q[k].into());
            }
        }
        if low[0] > high[0] {
            return Outline {
                low: [0; 2],
                high: [-1; 2],
                rows: vec![],
            };
        }
        let first = low[1].div_euclid(step);
        let mut rows = vec![vec![]; (high[1].div_euclid(step) - first + 1) as usize];
        for part in &row.parts {
            for (k, &a) in part.pts.iter().enumerate() {
                let b = part.pts[(k + 1) % part.pts.len()];
                let of = |y: i32| (i64::from(y).div_euclid(step) - first) as usize;
                for edges in &mut rows[of(a[1].min(b[1]))..=of(a[1].max(b[1]))] {
                    edges.push([a, b]);
                }
            }
        }
        Outline { low, high, rows }
    }

    fn holds(&self, at: [i64; 2], step: i64) -> bool {
        if (0..2).any(|k| at[k] < self.low[k] || at[k] > self.high[k]) {
            return false;
        }
        let row = at[1].div_euclid(step) - self.low[1].div_euclid(step);
        self.rows[row as usize]
            .iter()
            .filter(|edge| crosses(**edge, at))
            .count()
            % 2
            == 1
    }
}

/// Whether an edge spans the place's north and passes east of it.
fn crosses([a, b]: [Q; 2], [x, y]: [i64; 2]) -> bool {
    let [[ax, ay], [bx, by]] = [a, b].map(|q| q.map(i64::from));
    if (ay > y) == (by > y) {
        return false;
    }
    let left = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    if by > ay { left < 0 } else { left > 0 }
}

/// Where no template tree stands.
struct Taken {
    /// Water, buildings and the surface kinds of land use.
    areas: Vec<Outline>,
    /// Which of them reach into a square of the map.
    squares: HashMap<[i64; 2], Vec<u32>>,
    /// Roads, rail and water lines, in the file's units.
    ribbons: Clearance,
}

/// The edge of a square of `Taken`, in units.
const CELL: i64 = 2000;
/// The same of its ribbons.
const RIBBON_CELL: f64 = 500.;

impl Taken {
    fn new(city: &City, step: i64) -> Taken {
        let surfaces = city
            .layer("land_use")
            .filter(|row| rules::is_surface(row.kind));
        let areas: Vec<_> = city
            .layer("water_areas")
            .chain(city.layer("buildings"))
            .chain(surfaces)
            .map(|row| Outline::new(row, step))
            .collect();
        let mut squares: HashMap<_, Vec<u32>> = HashMap::new();
        for (n, area) in areas.iter().enumerate() {
            let [x, y] =
                [0, 1].map(|k| area.low[k].div_euclid(CELL)..=area.high[k].div_euclid(CELL));
            for i in x {
                for j in y.clone() {
                    squares.entry([i, j]).or_default().push(n as u32);
                }
            }
        }
        Taken {
            areas,
            squares,
            ribbons: Clearance::new(ribbons(city), RIBBON_CELL),
        }
    }

    fn holds(&self, at: [i64; 2], step: i64) -> bool {
        let square = self.squares.get(&at.map(|v| v.div_euclid(CELL)));
        square.is_some_and(|own| own.iter().any(|&n| self.areas[n as usize].holds(at, step)))
            || self.ribbons.covers(at.map(|v| v as f64))
    }
}

/// The middle lines of the drawn roads, rails and water lines, edge by edge: both ends and half
/// the width, in the file's units.
fn ribbons(city: &City) -> Vec<([f64; 2], [f64; 2], f64)> {
    let place = |q: Q| q.map(f64::from);
    let mut out = vec![];
    for line in lines::lines(city) {
        for (part, track) in line.row.parts.iter().zip(&line.tracks) {
            for (edge, state) in part.pts.windows(2).zip(&track.states) {
                if !state.tunnel && !state.enclosed {
                    out.push((place(edge[0]), place(edge[1]), line.half(state) / city.unit));
                }
            }
        }
    }
    for row in city.layer("water_lines") {
        let half = rules::water_line_width(row.kind) / 2. / city.unit;
        for part in &row.parts {
            out.extend(
                part.pts
                    .windows(2)
                    .map(|p| (place(p[0]), place(p[1]), half)),
            );
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixing_and_candidates() {
        // values of the viewer's `mix32` and `treeCandidate`
        assert_eq!(mix32(0), 0);
        assert_eq!(mix32(1), 1_364_076_727);
        assert_eq!(candidate(0, 0, 200), ([0, 0], 0.8));
        assert_eq!(candidate(-3, 5, 200), ([-589, 1047], 1.09296875));
        assert_eq!(candidate(120, -77, 200), ([24118, -15208], 1.083203125));
    }
}
