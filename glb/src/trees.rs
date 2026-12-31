//! Trees: those mapped one by one, and on request the template trees of the forests.
//!
//! No file holds the template trees. The viewer places them by a rule in whole numbers, on a grid
//! counted from the origin of the coordinate system, and this module follows it to the unit: cell
//! (i, j) of the grid has one candidate at a place and of a size mixed from i and j. It becomes a
//! tree where it lies in a forest and on no road, rail, water, building or paved area, a trunk's breadth beside
//! the ways.
//!
//! A mapped tree is a real one, but the ways beside it are drawn as wide as their class: one trunk in six stands in
//! a roadway, on a walk or on rails. The bake (`corrections`) sets it at the nearest place that is free of all that is
//! paved on its own level, of houses and of water; one without such a place near by is left out of the file.
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    in_order,
    joints::Look,
    junctions,
    lines::Clearance,
    looks::trees as looks,
    math,
    mesh::{Copies, Mesh, Paint},
    net::{P, hypot},
    roads::Roads,
    rules,
};
use anyhow::{Result, ensure};
use std::{cell::Cell, collections::HashMap, sync::Arc};
use terrabake_reader::{Q, Row};

/// The mapped trees, all of one size; the file states none.
pub fn mapped(city: &City, ground: &Ground) -> Layer {
    let rows = city.layer("trees");
    let trees = rows.filter_map(|row| row.points().next().map(|q| (row, q)));
    let places: Vec<_> = trees
        .map(|(_, q)| (stand(city, ground, q), 0., 1.))
        .collect();
    let drawn = places.len();
    let copies = if ground.dress().plain() {
        copies(places)
    } else {
        let rows = city.layer("trees");
        let trees = rows.filter_map(|row| row.points().next().map(|q| (row, q)));
        // the number of a tree is that of the place it is mapped at
        let from = |row: &Row, q: Q| match row.mapped {
            Some(by) => [0, 1].map(|k| q[k] + by[k]),
            None => q,
        };
        let trees = trees.map(|(row, q)| looks::Tree {
            at: stand(city, ground, q),
            seed: seed(from(row, q)),
            mapped: true,
            place: q.map(|v| f64::from(v) * city.unit),
        });
        dressed(ground, trees)
    };
    Layer {
        name: "trees",
        drawn,
        copies,
        ..Layer::default()
    }
}

/// Where the mapped trees are in the file, in metres.
pub fn places(city: &City) -> Vec<P> {
    let trees = city.layer("trees");
    trees
        .filter_map(|row| row.points().next())
        .map(|q| city.at(q))
        .collect()
}

/// The edge of the squares that the ways and the surfaces of the junctions are sorted into, in metres.
const SQUARE_M: f64 = 16.;
fn square(at: P) -> [i64; 2] {
    at.map(|v| (v / SQUARE_M).floor() as i64)
}
/// The numbers of some things by the squares their boxes reach into.
fn squares(boxes: impl Iterator<Item = [P; 2]>) -> HashMap<[i64; 2], Vec<u32>> {
    let mut out: HashMap<_, Vec<u32>> = HashMap::new();
    for (n, [low, high]) in boxes.enumerate() {
        let (low, high) = (square(low), square(high));
        for i in low[0]..=high[0] {
            for j in low[1]..=high[1] {
                out.entry([i, j]).or_default().push(n as u32);
            }
        }
    }
    out
}

/// The surfaces of the junctions, to ask by place, and the drawn roads and rails with a trunk beside them, edge by edge in
/// units from the origin of the map.
pub struct Paved {
    rings: Vec<Vec<P>>,
    squares: HashMap<[i64; 2], Vec<u32>>,
    ways: Vec<Piece>,
}
impl Paved {
    pub fn new(roads: &Roads) -> Paved {
        let rings = junctions::rings(roads);
        let of = |ring: &Vec<P>, end: f64, more: fn(f64, f64) -> f64| {
            [0, 1].map(|k| ring.iter().map(|p| p[k]).fold(end, more))
        };
        let boxes = rings.iter().map(|ring| {
            [
                of(ring, f64::INFINITY, f64::min),
                of(ring, f64::NEG_INFINITY, f64::max),
            ]
        });
        let squares = squares(boxes);
        let net = &roads.net;
        let mut ways = vec![];
        for line in &net.lines {
            for part in &net.parts[line.parts.clone()] {
                for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                    let state = &net.edges[v];
                    if !state.hidden() {
                        let half = line.half(state) / net.unit + rules::TRUNK_ROOM_M / net.unit;
                        ways.push((net.units[v], net.units[v + 1], half));
                    }
                }
            }
        }
        Paved {
            rings,
            squares,
            ways,
        }
    }
    fn holds(&self, [x, y]: P) -> bool {
        let within = |ring: &[P]| {
            let edges = (0..ring.len()).map(|k| (ring[k], ring[(k + ring.len() - 1) % ring.len()]));
            let crossed = edges.filter(|(a, b)| {
                (a[1] > y) != (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]
            });
            crossed.count() % 2 == 1
        };
        let near = self.squares.get(&square([x, y]));
        near.is_some_and(|own| own.iter().any(|&n| within(&self.rings[n as usize])))
    }
}

/// A way a trunk stands clear of: an edge of its middle line, half its width with that of the trunk, and how
/// much of that it gives up where there is no other room, as beside a walk.
struct Way {
    from: P,
    to: P,
    half: f64,
    gives: f64,
}
impl Way {
    /// The place on its middle nearest to another, and the way it goes there.
    fn foot(&self, [x, y]: P) -> (P, P) {
        let [ax, ay] = self.from;
        let [ex, ey] = [self.to[0] - ax, self.to[1] - ay];
        let long = hypot(ex, ey);
        if long == 0. {
            return (self.from, [1., 0.]);
        }
        let t = (((x - ax) * ex + (y - ay) * ey) / (long * long)).clamp(0., 1.);
        ([ax + t * ex, ay + t * ey], [ex / long, ey / long])
    }
}

/// The ways of all looks, each as wide as the widest of them draws it, but for tunnels and decks so high that
/// a tree has room beneath.
fn ways(roads: &Roads) -> Vec<Way> {
    let net = &roads.net;
    let mut out = vec![];
    for (number, line) in net.lines.iter().enumerate() {
        for part in &net.parts[line.parts.clone()] {
            for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                let high = net.heights[v].min(net.heights[v + 1]) >= rules::TREE_UNDER_M;
                if net.edges[v].hidden() || high {
                    continue;
                }
                let half = |look: &Look| look.half(net, number, v);
                let widest = roads.looks.iter().map(half).fold(0., f64::max);
                out.push(Way {
                    from: net.places[v],
                    to: net.places[v + 1],
                    half: rules::TRUNK_ROOM_M + widest,
                    gives: if line.way.light {
                        rules::TRUNK_ROOM_M
                    } else {
                        0.
                    },
                });
            }
        }
    }
    out
}

/// Of every mapped tree, in the order of the file, the place where it stands in units of the file; none where
/// there is no room for it.
///
/// # Errors
///
/// Once `cancel` is set.
pub fn standing(
    city: &City,
    roads: &Roads,
    paved: &Paved,
    cancel: &Cancel,
) -> Result<Vec<Option<Q>>> {
    let trees: Vec<_> = city
        .layer("trees")
        .filter_map(|row| row.points().next())
        .collect();
    if trees.is_empty() {
        return Ok(vec![]);
    }
    let ways = ways(roads);
    let near = squares(ways.iter().map(|way| {
        let more = way.half + rules::TREE_BESIDE_M;
        let ends = |end: fn(f64, f64) -> f64| [0, 1].map(|k| end(way.from[k], way.to[k]));
        [
            ends(f64::min).map(|v| v - more),
            ends(f64::max).map(|v| v + more),
        ]
    }));
    cancel.check()?;
    let areas = city.layer("water_areas").chain(city.layer("buildings"));
    let taken = Taken::new(
        areas.map(|row| Outline::new(row, CELL)).collect(),
        streams(city),
    );
    let one = |q: &Q| {
        let own = near
            .get(&square(city.at(*q)))
            .map_or(&[][..], Vec::as_slice);
        let own: Vec<&Way> = own.iter().map(|&n| &ways[n as usize]).collect();
        Ok(beside(city, *q, &own, paved, &taken))
    };
    in_order(&trees, city.threads, cancel, one)
}

/// The place of one mapped tree among the ways near it.
fn beside(city: &City, q: Q, ways: &[&Way], paved: &Paved, taken: &Taken) -> Option<Q> {
    let unit = city.unit;
    let start = city.units(q).map(|v| v as i64);
    let metres = |at: [i64; 2]| at.map(|v| v as f64 * unit);
    let from = metres(start);
    let file = |at: [i64; 2]| [0, 1].map(|k| at[k] - start[k] + i64::from(q[k]));
    // where a kerb and a walk leave no room for the whole trunk it stands at the edge of the walk
    [0., 1.].into_iter().find_map(|tight| {
        let half = |way: &Way| way.half - tight * way.gives;
        let stands = |at: [i64; 2]| {
            let [x, y] = metres(at);
            let on = |way: &&Way| {
                let ([px, py], _) = way.foot([x, y]);
                (x - px) * (x - px) + (y - py) * (y - py) < half(way) * half(way)
            };
            !ways.iter().any(on) && !paved.holds([x, y]) && !taken.holds(file(at), CELL)
        };
        if stands(start) {
            return Some(q);
        }
        // the nearest free place, of two alike the one farther west, then south
        let most = (rules::TREE_BESIDE_M / unit) * (rules::TREE_BESIDE_M / unit);
        let best: Cell<Option<(i64, [i64; 2])>> = Cell::new(None);
        let ask = |to: P| {
            let at = to.map(|v| (v / unit + 0.5).floor() as i64);
            let way = [at[0] - start[0], at[1] - start[1]];
            let far = way[0] * way[0] + way[1] * way[1];
            let nearer = best.get().is_none_or(|own| (far, at) < own);
            if far as f64 <= most && nearer && stands(at) {
                best.set(Some((far, at)));
            }
        };
        // out over either edge of the ways near by
        for way in ways {
            let ([px, py], [dx, dy]) = way.foot(from);
            let out = half(way) + SPARE_M;
            ask([px - dy * out, py + dx * out]);
            ask([px + dy * out, py - dx * out]);
        }
        for ring in 1..=(rules::TREE_BESIDE_M / RINGS_M) as usize {
            if best.get().is_some() {
                break;
            }
            let radius = ring as f64 * RINGS_M;
            for n in 0..RING {
                let turn = n as f64 * 2. * std::f64::consts::PI / RING as f64;
                let (sin, cos) = math::sincos(turn);
                ask([from[0] + radius * cos, from[1] + radius * sin]);
            }
        }
        best.get().map(|(_, at)| file(at).map(|v| v as i32))
    })
}
/// So far beyond the edge a tree is set, for its place is one of the file's grid.
const SPARE_M: f64 = 0.1;
/// Where no edge near by leads out: places on circles so far apart, so many on each.
const RINGS_M: f64 = 0.5;
const RING: usize = 16;

/// The template trees of the forests.
pub fn template(city: &City, paved: &Paved, ground: &Ground, cancel: &Cancel) -> Result<Layer> {
    let trees = place(city, paved, cancel)?;
    let drawn = trees.len();
    let copies = if ground.dress().plain() {
        let places = trees.into_iter();
        let places = places.map(|tree| (stand(city, ground, tree.at), 0., tree.size));
        copies(places.collect())
    } else {
        let trees = trees.into_iter().map(|tree| looks::Tree {
            at: stand(city, ground, tree.at),
            seed: seed(tree.at),
            mapped: false,
            place: tree.at.map(|v| f64::from(v) * city.unit),
        });
        dressed(ground, trees)
    };
    Ok(Layer {
        name: "template_trees",
        copies,
        drawn,
        ..Layer::default()
    })
}

/// The trees of a look.
fn dressed(ground: &Ground, trees: impl Iterator<Item = looks::Tree>) -> Vec<Copies> {
    let dress = ground.dress();
    looks::copies(dress.style, dress.high, trees)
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
        ..Paint::default()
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
        ..Mesh::default()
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
pub fn place(city: &City, paved: &Paved, cancel: &Cancel) -> Result<Vec<Tree>> {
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
    let surfaces = city
        .layer("land_use")
        .filter(|row| rules::is_surface(row.kind));
    let areas = city.layer("water_areas").chain(city.layer("buildings"));
    let taken = Taken::new(
        areas
            .chain(surfaces)
            .map(|row| Outline::new(row, step))
            .collect(),
        ribbons(city, paved),
    );
    let found = in_order(&forests, city.threads, cancel, |row| {
        Ok(in_forest(row, step, &taken))
    })?;
    let mut trees: Vec<_> = found.into_iter().flatten().collect();
    trees.retain(|(_, tree)| !paved.holds(city.at(tree.at)));
    trees.sort_by_key(|(cell, _)| *cell);
    Ok(trees.into_iter().map(|(_, tree)| tree).collect())
}

pub(crate) fn mix32(mut h: u32) -> u32 {
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}

/// The number the shape of a tree comes from that is mapped at a place of the file.
pub fn seed([x, y]: Q) -> u32 {
    mix32((x as u32).wrapping_mul(73_856_093) ^ (y as u32).wrapping_mul(19_349_663))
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
    fn new(areas: Vec<Outline>, ribbons: Vec<Piece>) -> Taken {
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
            ribbons: Clearance::new(ribbons, RIBBON_CELL),
        }
    }

    fn holds(&self, at: [i64; 2], step: i64) -> bool {
        let square = self.squares.get(&at.map(|v| v.div_euclid(CELL)));
        square.is_some_and(|own| own.iter().any(|&n| self.areas[n as usize].holds(at, step)))
            || self.ribbons.covers(at.map(|v| v as f64))
    }
}

/// An edge of a middle line: both ends and half the width, in the file's units.
type Piece = ([f64; 2], [f64; 2], f64);

/// Those of the drawn water lines.
fn streams(city: &City) -> Vec<Piece> {
    let place = |q: Q| q.map(f64::from);
    let mut out = vec![];
    for row in city.layer("water_lines") {
        let half = rules::water_line_width(row.kind) / 2. / city.unit;
        for part in &row.parts {
            let edges = part.pts.windows(2);
            out.extend(edges.map(|p| (place(p[0]), place(p[1]), half)));
        }
    }
    out
}

/// Those of the drawn roads and rails with a trunk beside them, and of the water lines.
fn ribbons(city: &City, paved: &Paved) -> Vec<Piece> {
    let place = |p: P| [0, 1].map(|k| p[k] + city.origin[k] as f64);
    let ways = paved.ways.iter();
    let mut out: Vec<Piece> = ways
        .map(|(a, b, half)| (place(*a), place(*b), *half))
        .collect();
    out.extend(streams(city));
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
