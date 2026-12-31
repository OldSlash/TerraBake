//! The one surface of the ground: the bare ground and all that lies flat on it, each cut out of
//! what lies under it in the order the viewer draws them, so that a program without that order
//! shows the same.
//!
//! The work is done square by square of 2 000 m on whole millimetres (`cut`). Two squares cut
//! what lies over their common edge at the same points of it, so they meet without a gap. On
//! terrain what lies on the ground is cut along the squares and diagonals of its mesh as well and
//! stands at its height; roads and rail lie level across at heights of their own (`stand`).
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    in_order, lines,
    looks::{Skin, land::Cover},
    math,
    mesh::{Object, Paint, Patch, SQUARE_M, Square},
    rules,
};
use anyhow::Result;
use cut::{APART, Cut, Lines, NONE, P, Shape};
use stand::{Named, Rim, Stand, Standing};
use std::{
    collections::{BTreeMap, HashMap},
    sync::Mutex,
};
use terrabake_reader::Row;

mod cut;
mod stand;

/// What lies flat on the ground, in the viewer's drawing order, later over earlier.
pub struct Area {
    pub object: Object,
    pub layer: &'static str,
    pub order: u32,
    pub paint: Paint,
    /// `[east, north]` in metres from the origin: ring 0 outside, the others holes in it. A place
    /// that ring 0 winds around at all is filled, so it may cross itself and run either way.
    pub rings: Vec<Vec<[f64; 2]>>,
    /// Empty: it lies on the drawn ground. Else it has one ring of three or four points and stands
    /// at these heights in metres at them, level between: `0 1 2` and `0 2 3` are its triangles.
    pub heights: Vec<f64>,
    /// How the texture of its paint lies on it, where that runs along a way.
    pub chart: Option<Chart>,
}

/// A piece of a way that a texture runs along.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Chart {
    /// The middle of its start, in metres from the origin, and the way it goes.
    pub from: [f64; 2],
    pub way: [f64; 2],
    /// How far along the whole way it begins, and half the width of that, in metres.
    pub s: f64,
    pub half: f64,
}

impl Chart {
    /// How far across from the right edge a place lies, 0 to 1, and how far along in metres.
    fn at(&self, p: [f64; 2]) -> [f64; 2] {
        let [x, y] = [0, 1].map(|k| p[k] - self.from[k]);
        let [dx, dy] = self.way;
        let across = (dx * y - dy * x) / (2. * self.half);
        [0.5 + across, self.s + x * dx + y * dy]
    }
}

/// An outline in which the ground is open over a trench.
pub struct Opening {
    pub object: Object,
    pub ring: Vec<[f64; 2]>,
    /// On terrain the heights to which the walls of the trench reach at its three or four points;
    /// what lies higher beside it is led down to them. Empty on a flat map.
    pub rims: Vec<f64>,
    /// The heights of the floor at the same points; what lies lower beside it is led up to them.
    /// May be empty.
    pub floors: Vec<f64>,
}

pub type Openings = Vec<Opening>;

/// Millimetres in a metre and in a square's edge.
const PER_M: f64 = 1000.;
const SIZE: i64 = (SQUARE_M * PER_M) as i64;

/// How what lies on the ground is painted.
#[derive(Clone, Copy, PartialEq)]
struct Look {
    object: Object,
    layer: &'static str,
    /// Before the layer's palette.
    colour: rules::Colour,
    unlit: bool,
    palette: [f64; 3],
    /// Whether the slope it lies on darkens it.
    shaded: bool,
    /// Of a look: what lies there, by which it is painted, and else what it is like beside its colour.
    cover: Cover,
    skin: Skin,
}

impl Look {
    /// The numbers of the first looks: the bare ground, the strip beside a road that lies higher or
    /// lower than the ground, and the walls of a trench.
    const BARE: u32 = 0;
    const FACE: u32 = 1;
    const TRENCH: u32 = 2;
}

/// An outline in whole millimetres from the origin.
struct Outline {
    order: u32,
    look: u32,
    stand: Stand,
    chart: Option<Chart>,
    rings: Vec<Vec<[i64; 2]>>,
    /// Of one with heights: its points and the height at each.
    corners: Vec<Corner>,
    /// Of an opening over a floor: the same with the floor's heights.
    floor: Vec<Corner>,
    /// West, south, east, north.
    bounds: [i64; 4],
}

/// A point in millimetres from the origin and its height in metres.
type Corner = ([i64; 2], f64);

/// Points with their heights; none where no heights are given.
fn corners(ring: &[[f64; 2]], heights: &[f64]) -> Vec<Corner> {
    let one = |(p, h): (&[f64; 2], &f64)| (millimetres(*p), stand::rounded(*h));
    ring.iter().zip(heights).map(one).collect()
}

/// All that lies on the ground.
#[derive(Default)]
struct Lying {
    /// Whether a look paints things by what they are; the plain one goes by their colours alone.
    dressed: bool,
    looks: Vec<Look>,
    /// Palette entries stay few even when many objects use one paint.
    palette: Vec<u32>,
    separate: HashMap<(u32, Object), u32>,
    outlines: Vec<Outline>,
}

fn millimetres(p: [f64; 2]) -> [i64; 2] {
    p.map(|v| (v * PER_M).round() as i64)
}

impl Lying {
    fn look(&mut self, look: Look) -> u32 {
        if let Some(&n) = self
            .palette
            .iter()
            .find(|&&n| self.looks[n as usize] == look)
        {
            return n;
        }
        let n = self.looks.len() as u32;
        self.looks.push(look);
        self.palette.push(n);
        n
    }

    /// The cutter discards edges with the same kind on both sides. Keep the boundary
    /// between neighbours of the same paint when their shapes must remain separate.
    fn owned(&mut self, look: u32, object: Object) -> u32 {
        if object == Object::Square {
            return look;
        }
        *self.separate.entry((look, object)).or_insert_with(|| {
            let n = self.looks.len() as u32;
            self.looks.push(Look {
                object,
                ..self.looks[look as usize]
            });
            n
        })
    }

    /// Add an outline that lies on the ground; `false` when it holds no area.
    fn add(&mut self, order: u32, look: u32, rings: &[Vec<[f64; 2]>]) -> bool {
        self.stand(order, look, Stand::Lying, rings, &[])
    }

    /// Add an outline; `false` when it holds no area.
    fn stand(
        &mut self,
        order: u32,
        look: u32,
        stand: Stand,
        rings: &[Vec<[f64; 2]>],
        heights: &[f64],
    ) -> bool {
        let mut whole = Vec::with_capacity(rings.len());
        for (k, ring) in rings.iter().enumerate() {
            let mut ring: Vec<[i64; 2]> = ring.iter().copied().map(millimetres).collect();
            ring.dedup();
            while ring.len() > 1 && ring.first() == ring.last() {
                ring.pop();
            }
            if ring.len() > 2 {
                whole.push(ring);
            } else if k == 0 {
                return false;
            }
        }
        let mut bounds = [i64::MAX, i64::MAX, i64::MIN, i64::MIN];
        for p in whole.iter().take(1).flatten() {
            for k in 0..2 {
                bounds[k] = bounds[k].min(p[k]);
                bounds[k + 2] = bounds[k + 2].max(p[k]);
            }
        }
        if bounds[0] >= bounds[2] || bounds[1] >= bounds[3] {
            return false;
        }
        self.outlines.push(Outline {
            order,
            look,
            stand,
            chart: None,
            rings: whole,
            corners: corners(&rings[0], heights),
            floor: vec![],
            bounds,
        });
        true
    }

    /// The bare ground: as far as the terrain's mesh goes, or the map.
    fn floor(&mut self, extent: [f64; 4], ground: &Ground) {
        let ([w, s, e, n], colour, palette) = match ground.grid() {
            Some((step, [w, s], points)) => {
                let [e, n] = [(w, points[0]), (s, points[1])]
                    .map(|(from, points)| from + step * points.saturating_sub(1) as f64);
                ([w, s, e, n], rules::GROUND_COLOUR, rules::PALETTE_NONE)
            }
            None => (extent, [255; 3], rules::PALETTE_GROUND),
        };
        let bare = Look {
            object: Object::Square,
            layer: "ground",
            colour,
            unlit: true,
            palette,
            shaded: true,
            cover: Cover::Bare,
            skin: Skin::Plain,
        };
        let upright = |colour| {
            let paint = ground.dress().paint(colour, true);
            Look {
                object: Object::Square,
                layer: "segments",
                colour: paint.colour,
                unlit: paint.unlit,
                palette: rules::PALETTE_NONE,
                shaded: false,
                cover: Cover::Flat,
                skin: paint.skin,
            }
        };
        // in the order of `Look`'s numbers
        self.looks = vec![bare, upright(rules::FACE_COLOUR), upright(rules::TRENCH)];
        self.palette = vec![Look::BARE, Look::FACE, Look::TRENCH];
        let ring = vec![[w, s], [e, s], [e, n], [w, n]];
        self.add(rules::order::GROUND, Look::BARE, &[ring]);
    }

    /// The polygons of a layer, each feature in the look `of` gives it.
    fn polygons(&mut self, city: &City, name: &'static str, of: impl Fn(&Row) -> Drawn) -> Layer {
        let mut layer = Layer {
            name,
            ..Layer::default()
        };
        for (index, row) in city.layer(name).enumerate() {
            let (order, colour, palette, cover) = of(row);
            let look = self.flat(name, colour, palette, cover);
            let look = self.owned(look, city.object(Object::Row(index)));
            let mut polygons: Vec<Vec<Vec<[f64; 2]>>> = vec![];
            for part in &row.parts {
                let ring = part.pts.iter().map(|q| city.at(*q)).collect();
                match polygons.last_mut() {
                    Some(polygon) if part.role == HOLE => polygon.push(ring),
                    _ => polygons.push(vec![ring]),
                }
            }
            let mut any = false;
            for rings in &polygons {
                any |= self.add(order, look, rings);
            }
            count(&mut layer, any, "without an area");
        }
        layer
    }

    /// The water lines, each as wide as its kind.
    fn water_lines(&mut self, city: &City) -> Layer {
        let mut layer = Layer {
            name: "water_lines",
            ..Layer::default()
        };
        let look = self.flat(
            "water_lines",
            rules::WATER_COLOUR,
            rules::PALETTE_WATER,
            Cover::Stream,
        );
        for (index, row) in city.layer("water_lines").enumerate() {
            let look = self.owned(look, city.object(Object::Row(index)));
            let half = rules::water_line_width(row.kind) / 2.;
            let mut any = false;
            for part in row.parts.iter().filter(|part| part.pts.len() > 1) {
                let points: Vec<[f64; 2]> = part.pts.iter().map(|q| city.at(*q)).collect();
                for ring in lines::outline(&points, half) {
                    any |= self.add(rules::order::WATER_LINES, look, &[ring]);
                }
            }
            count(&mut layer, any, "without a length");
        }
        layer
    }

    /// The gravel beside the waters of a mountain, a band along every shore.
    fn banks(&mut self, city: &City) {
        const WIDE_M: f64 = 7.;
        let look = self.flat(
            "ground",
            rules::GROUND_COLOUR,
            rules::PALETTE_NONE,
            Cover::Bank,
        );
        let areas = city.layer("water_areas").map(|row| (row, true));
        let lines = city.layer("water_lines").map(|row| (row, false));
        for (row, closed) in areas.chain(lines) {
            let half = if closed {
                0.
            } else {
                rules::water_line_width(row.kind) / 2.
            };
            for part in &row.parts {
                let mut points: Vec<[f64; 2]> = part.pts.iter().map(|q| city.at(*q)).collect();
                points.extend(points.first().copied().filter(|_| closed));
                points.dedup();
                if points.len() > 1 {
                    for ring in lines::outline(&points, half + WIDE_M) {
                        self.add(rules::order::WATER - 1, look, &[ring]);
                    }
                }
            }
        }
    }

    fn flat(
        &mut self,
        layer: &'static str,
        colour: rules::Colour,
        palette: [f64; 3],
        cover: Cover,
    ) -> u32 {
        self.look(Look {
            object: Object::Square,
            layer,
            colour,
            unlit: true,
            palette,
            shaded: true,
            cover: if self.dressed { cover } else { Cover::Flat },
            skin: Skin::Plain,
        })
    }

    /// What touches a square, cut off at its rim, in the order of drawing.
    fn within(&self, square: Square) -> Vec<Shape> {
        let from = square.map(|n| i64::from(n) * SIZE);
        let reaches = |o: &Outline| {
            (0..2).all(|k| o.bounds[k] <= from[k] + SIZE && o.bounds[k + 2] >= from[k])
        };
        self.outlines
            .iter()
            .enumerate()
            .filter(|(_, o)| reaches(o))
            .map(|(n, o)| Shape {
                kind: match o.stand {
                    Stand::Lying if o.chart.is_none() => o.look,
                    Stand::Open if o.corners.is_empty() => NONE,
                    _ => APART | n as u32,
                },
                rings: o.rings.iter().map(|ring| cut_off(ring, from)).collect(),
            })
            .filter(|shape| shape.rings[0].len() > 2)
            .collect()
    }

    /// The squares anything lies in, in order.
    fn squares(&self) -> Vec<Square> {
        let mut out = std::collections::BTreeSet::new();
        for o in &self.outlines {
            let [w, s, e, n] = o.bounds;
            for j in s.div_euclid(SIZE)..=(n - 1).div_euclid(SIZE) {
                for i in w.div_euclid(SIZE)..=(e - 1).div_euclid(SIZE) {
                    out.insert([i as i32, j as i32]);
                }
            }
        }
        out.into_iter().collect()
    }
}

/// The drawing order, the colour and the palette of a feature, and what it is in a look.
type Drawn = (u32, rules::Colour, [f64; 3], Cover);

/// The way the longest edge of an outline runs, a quarter turn in 16 steps (`landTurn` of `natural.js`).
fn turn_of(row: &Row) -> u8 {
    let Some(ring) = row.parts.first().map(|part| &part.pts) else {
        return 0;
    };
    let edges = (0..ring.len()).map(|k| {
        let (p, q) = (ring[k], ring[(k + 1) % ring.len()]);
        [0, 1].map(|k| f64::from(q[k]) - f64::from(p[k]))
    });
    let long = |d: &[f64; 2]| d[0] * d[0] + d[1] * d[1];
    let mut best = [0., 0.];
    for edge in edges {
        if long(&edge) > long(&best) {
            best = edge;
        }
    }
    let steps = math::atan2(-best[1], best[0]) / (std::f64::consts::PI / 32.);
    (steps.round() as i64).rem_euclid(16) as u8
}

/// The role of a part that is a hole in the polygon before it.
const HOLE: i8 = 1;

fn count(layer: &mut Layer, drawn: bool, reason: &'static str) {
    if drawn {
        layer.drawn += 1;
    } else {
        *layer.left_out.entry(reason).or_default() += 1;
    }
}

/// The part of a ring in the square whose south-west corner is `from`, in millimetres from it. A
/// part that lies outside is led along the rim. The edges are cut by the meridians first, then by
/// the parallels, so that a neighbour, who does the same, cuts them at the same millimetre.
fn cut_off(ring: &[[i64; 2]], from: [i64; 2]) -> Vec<P> {
    let mut ring: Vec<[i64; 2]> = ring
        .iter()
        .map(|p| [p[0] - from[0], p[1] - from[1]])
        .collect();
    for k in 0..2 {
        for (bound, side) in [(0, 1), (SIZE, -1)] {
            if ring.iter().all(|p| (p[k] - bound) * side >= 0) {
                continue;
            }
            let mut kept = Vec::with_capacity(ring.len() + 2);
            let mut before = ring[ring.len() - 1];
            for &p in &ring {
                let inside = (p[k] - bound) * side >= 0;
                if inside != ((before[k] - bound) * side >= 0) {
                    kept.push(crossing(before, p, k, bound));
                }
                if inside {
                    kept.push(p);
                }
                before = p;
            }
            ring = kept;
            if ring.is_empty() {
                return vec![];
            }
        }
    }
    let mut ring: Vec<P> = ring.iter().map(|p| p.map(|v| v as i32)).collect();
    ring.dedup();
    ring
}

/// Where the edge from `a` to `b` meets the line on which axis `k` is `bound`, to the nearest
/// millimetre, halves upward.
fn crossing(a: [i64; 2], b: [i64; 2], k: usize, bound: i64) -> [i64; 2] {
    let other = 1 - k;
    let (mut num, mut den) = ((b[other] - a[other]) * (bound - a[k]), b[k] - a[k]);
    if den < 0 {
        (num, den) = (-num, -den);
    }
    let mut out = [bound; 2];
    out[other] = a[other] + (2 * num + den).div_euclid(2 * den);
    out
}

/// The ground and what lies on it, as layers of patches that cover every place once.
///
/// Counts are given for land use, green areas and both water layers, which are taken from the
/// city here; whoever gives other `areas` counts them.
pub fn ground(
    city: &City,
    ground: &Ground,
    areas: Vec<Area>,
    openings: Openings,
    cancel: &Cancel,
) -> Result<Vec<Layer>> {
    use rules::order;
    let mut lying = Lying {
        dressed: ground.land().is_some(),
        ..Lying::default()
    };
    lying.floor(city.extent, ground);
    let mut layers = vec![Layer {
        name: "ground",
        ..Layer::default()
    }];
    layers.push(lying.polygons(city, "land_use", |row| {
        let palette = if rules::is_surface(row.kind) {
            rules::PALETTE_NONE
        } else {
            rules::PALETTE_LAND
        };
        (
            order::land_use(row.kind),
            rules::land_use(row.kind).1,
            palette,
            Cover::Land(row.kind, turn_of(row)),
        )
    }));
    layers.push(lying.polygons(city, "green_areas", |row| {
        let (order, colour, cover) = if row.kind == rules::FOREST_KIND {
            (order::FOREST, rules::FOREST_COLOUR, Cover::Forest)
        } else {
            (order::GREEN, rules::PARK_COLOUR, Cover::Meadow)
        };
        (order, colour, rules::PALETTE_GREEN, cover)
    }));
    layers.push(lying.polygons(city, "water_areas", |_| {
        (
            order::WATER,
            rules::WATER_COLOUR,
            rules::PALETTE_WATER,
            Cover::Water,
        )
    }));
    layers.push(lying.water_lines(city));
    if ground.land().is_some() && ground.dress().high {
        lying.banks(city);
    }
    for area in &areas {
        let look = lying.look(Look {
            object: Object::Square,
            layer: area.layer,
            colour: area.paint.colour,
            unlit: area.paint.unlit,
            palette: rules::PALETTE_NONE,
            shaded: area.order < order::ribbon(-500, 0),
            cover: Cover::Flat,
            skin: area.paint.skin,
        });
        let stand = if area.heights.is_empty() {
            Stand::Lying
        } else {
            Stand::Level
        };
        let owner = city.object(area.object);
        let look = lying.owned(look, owner);
        if stand == Stand::Level {
            lying.owned(Look::FACE, owner);
        }
        if lying.stand(area.order, look, stand, &area.rings, &area.heights)
            && let Some(outline) = lying.outlines.last_mut()
        {
            outline.chart = area.chart;
        }
    }
    drop(areas);
    // the walls and floor of a trench are drawn over all that lies flat
    for Opening {
        object,
        ring,
        rims,
        floors,
    } in &openings
    {
        let owner = city.object(*object);
        let trench = lying.owned(Look::TRENCH, owner);
        lying.owned(Look::FACE, owner);
        let rings = std::slice::from_ref(ring);
        if lying.stand(u32::MAX, trench, Stand::Open, rings, rims)
            && let Some(opening) = lying.outlines.last_mut()
        {
            opening.floor = corners(ring, floors);
        }
    }
    lay(lying, ground, city.threads, cancel, layers)
}

/// Cut all outlines by one another and add their patches to the layers of their names.
fn lay(
    mut lying: Lying,
    ground: &Ground,
    threads: usize,
    cancel: &Cancel,
    mut layers: Vec<Layer>,
) -> Result<Vec<Layer>> {
    // of one number the later over the earlier
    lying.outlines.sort_by_key(|o| o.order);
    let mesh = ground
        .grid()
        .map(|(step, first, _)| (millimetres([step, 0.])[0], millimetres(first)));
    let squares = lying.squares();
    let finer = finer(ground);
    let cuts = in_order(&squares, threads, cancel, |square| {
        let lines = mesh.map(|(step, first)| Lines {
            first: [0, 1].map(|k| (first[k] - i64::from(square[k]) * SIZE).rem_euclid(step) as i32),
            step: step as i32,
        });
        let more = finer.get(square).map_or(&[][..], Vec::as_slice);
        Ok(Cut::new(&lying.within(*square), lines, more, SIZE as i32))
    })?;
    let rims: BTreeMap<Square, Vec<P>> = squares
        .iter()
        .zip(&cuts)
        .map(|(square, cut)| (*square, cut.on_rim()))
        .collect();
    let named = Named {
        looks: &lying.looks,
        separate: &lying.separate,
        outlines: &lying.outlines,
        ground,
    };
    let work: Vec<_> = squares.iter().copied().zip(cuts).map(Mutex::new).collect();
    let pieces = in_order(&work, threads, cancel, |work| {
        let mut work = work.lock().expect("a square is worked on once");
        let (square, cut) = &mut *work;
        cut.meet(neighbours(&rims, *square));
        let mut standing = Standing::new(&named, *square);
        let rims = standing.pieces(cut);
        cut.clear();
        Ok((standing.patches(), rims))
    })?;
    let (mut patches, rims): (Vec<_>, Vec<_>) = pieces.into_iter().unzip();
    patches.push(seams(&named, rims.into_iter().flatten()));
    for (look, patch) in patches.into_iter().flatten() {
        let name = lying.looks[look as usize].layer;
        match layers.iter_mut().find(|l| l.name == name) {
            Some(layer) => layer.patches.push(patch),
            None => layers.push(Layer {
                name,
                patches: vec![patch],
                ..Layer::default()
            }),
        }
    }
    Ok(layers)
}

/// The lines by which some squares of the ground's mesh are cut finer, by the squares of the map
/// they lie in, as places in these.
fn finer(ground: &Ground) -> BTreeMap<Square, Vec<[P; 2]>> {
    let mut out: BTreeMap<Square, Vec<[P; 2]>> = BTreeMap::new();
    let Some((step, first, _)) = ground.grid() else {
        return out;
    };
    let parts = ground.parts();
    let (step, first) = (millimetres([step, 0.])[0], millimetres(first));
    let part = step / parts as i64;
    for square in ground.finer() {
        let [x, y] = [0, 1].map(|k| first[k] + square[k] as i64 * step);
        let inside = (1..parts as i64).flat_map(|n| {
            let far = step - n * part;
            [
                [[n * part, 0], [n * part, step]],
                [[0, n * part], [step, n * part]],
                [[n * part, 0], [step, far]],
                [[0, n * part], [far, step]],
            ]
        });
        for ends in inside {
            let [a, b] = ends.map(|[u, v]| [x + u, y + v]);
            let [from, to] = [a, b].map(|p| p.map(|v| v.div_euclid(SIZE)));
            for j in from[1]..=to[1] {
                for i in from[0]..=to[0] {
                    if let Some(ends) = held([a, b], [i * SIZE, j * SIZE]) {
                        out.entry([i as i32, j as i32]).or_default().push(ends);
                    }
                }
            }
        }
    }
    out
}

/// The part of a line of the mesh, level, upright or a diagonal, that lies in the square of the
/// map from `corner` on, as places in it.
fn held([a, b]: [[i64; 2]; 2], corner: [i64; 2]) -> Option<[P; 2]> {
    let way = [0, 1].map(|k| i64::from(b[k] > a[k]));
    let length = (b[0] - a[0]).max(b[1] - a[1]);
    let (mut from, mut to) = (0, length);
    for k in 0..2 {
        let at = a[k] - corner[k];
        if way[k] == 1 {
            from = from.max(-at);
            to = to.min(SIZE - at);
        } else if !(0..=SIZE).contains(&at) {
            return None;
        }
    }
    let at = |t: i64| [0, 1].map(|k| (a[k] - corner[k] + way[k] * t) as i32);
    (from < to).then(|| [at(from), at(to)])
}

/// The steps between two squares: where what lies on both sides of an edge of their common rim
/// stands at two heights.
fn seams(named: &Named, rims: impl Iterator<Item = Rim>) -> Vec<(u32, Patch)> {
    let mut met: BTreeMap<[[i64; 2]; 2], _> = BTreeMap::new();
    let mut steps: BTreeMap<Square, Standing> = BTreeMap::new();
    for (ends, side) in rims {
        let Some(before) = met.remove(&ends) else {
            met.insert(ends, side);
            continue;
        };
        // the squares come from south to north, and from west to east: of an edge to the north
        // the first lies to the left, of one to the east to the right
        let (right, left) = if ends[0][0] == ends[1][0] {
            (side, before)
        } else {
            (before, side)
        };
        let square = ends[0].map(|v| v.div_euclid(SIZE) as i32);
        steps
            .entry(square)
            .or_insert_with(|| Standing::new(named, square))
            .step(ends, right, left);
    }
    steps.into_values().flat_map(Standing::patches).collect()
}

/// The points that the four neighbours of a square use on their common edges, as places in it.
fn neighbours(rims: &BTreeMap<Square, Vec<P>>, [i, j]: Square) -> Vec<P> {
    let size = SIZE as i32;
    let mut out = vec![];
    for (axis, by) in [(0, -1), (0, 1), (1, -1), (1, 1)] {
        let mut square = [i, j];
        square[axis] += by;
        // the neighbour to the east has the common edge on its west
        let (theirs, own) = if by > 0 { (0, size) } else { (size, 0) };
        let rim = rims.get(&square).map_or(&[][..], Vec::as_slice);
        out.extend(rim.iter().filter(|p| p[axis] == theirs).map(|p| {
            let mut p = *p;
            p[axis] = own;
            p
        }));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::city::Terrain;
    use std::collections::HashMap;

    type Ring = Vec<[f64; 2]>;

    fn square(west: f64, south: f64, side: f64) -> Ring {
        rectangle(west, south, west + side, south + side)
    }
    fn rectangle(w: f64, s: f64, e: f64, n: f64) -> Ring {
        vec![[w, s], [e, s], [e, n], [w, n]]
    }

    /// Outlines by layer and order over a floor, cut; `openings` are the layer "".
    fn cut_up(
        ground: &Ground,
        extent: [f64; 4],
        areas: &[(&'static str, u32, Vec<Ring>)],
        threads: usize,
    ) -> Vec<Layer> {
        let mut lying = Lying::default();
        lying.floor(extent, ground);
        for (name, order, rings) in areas {
            if name.is_empty() {
                assert!(lying.stand(u32::MAX, Look::TRENCH, Stand::Open, rings, &[]));
            } else {
                let look = lying.flat(name, [100, 100, 100], rules::PALETTE_NONE, Cover::Flat);
                lying.add(*order, look, rings);
            }
        }
        lay(lying, ground, threads, &Cancel::new(), vec![]).unwrap()
    }

    fn hills() -> Ground {
        let points = [641, 641];
        let heights = (0..points[1])
            .flat_map(|j| (0..points[0]).map(move |i| [i as i32, j as i32]))
            .map(|[i, j]| (i * 7919 + j * 104_729).rem_euclid(97) + i / 3)
            .collect();
        Ground::over(Some(&Terrain {
            cell: 5.,
            unit: 0.1,
            first: [-323, -318],
            points,
            heights,
            anchors: BTreeMap::new(),
        }))
    }

    /// The area of every layer in square metres as seen from above, after it is sure that no
    /// triangle looks down, that every edge of one is that of exactly one other, turned round,
    /// or of the outer rim, and that upright edges cancel out. `rim` is the length of all rims.
    fn whole(layers: &[Layer], rim: f64) -> BTreeMap<&'static str, f64> {
        let mut out = BTreeMap::new();
        let mut edges: HashMap<[([i64; 2], u64); 2], i32> = HashMap::new();
        let mut upright: BTreeMap<[i64; 2], f64> = BTreeMap::new();
        for layer in layers {
            for patch in &layer.patches {
                let mesh = &patch.mesh;
                for t in &mesh.triangles {
                    let p = t.map(|n| {
                        let [x, h, z] = mesh.places[n as usize];
                        (millimetres([x, -z]), h)
                    });
                    let [a, b, c] = p.map(|p| p.0);
                    let twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
                    assert!(twice >= 0, "a triangle upside down: {p:?}");
                    assert!(twice > 0 || rises(&p), "a triangle without an area: {p:?}");
                    *out.entry(layer.name).or_insert(0.) += twice as f64 / 2e6;
                    for k in 0..3 {
                        let (from, to) = (p[k], p[(k + 1) % 3]);
                        if from.0 == to.0 {
                            *upright.entry(from.0).or_default() += to.1 - from.1;
                        } else {
                            let key = [from, to].map(|p| (p.0, p.1.to_bits()));
                            *edges.entry(key).or_default() += 1;
                        }
                    }
                }
            }
        }
        assert!(
            upright.values().all(|h| h.abs() < 1e-9),
            "an open upright edge"
        );
        let mut open = 0.;
        for ([a, b], n) in &edges {
            assert_eq!(*n, 1, "two triangles on one side of {a:?} {b:?}");
            if !edges.contains_key(&[*b, *a]) {
                let [x, y] = [0, 1].map(|k| (b.0[k] - a.0[k]) as f64 / PER_M);
                open += (x * x + y * y).sqrt();
            }
        }
        assert!((open - rim).abs() < 0.01, "rims of {open} m, not {rim} m");
        out
    }

    /// Whether the corners of an upright triangle lie in one line.
    fn rises(p: &[([i64; 2], f64); 3]) -> bool {
        (0..3).any(|k| {
            let (a, b, c) = (p[k], p[(k + 1) % 3], p[(k + 2) % 3]);
            a.0 == b.0 && a.1 != b.1 && c.0 != a.0
        })
    }

    fn near(found: f64, wanted: f64) {
        assert!(
            (found - wanted).abs() < 1e-3 * wanted.abs().max(1.) / 10.,
            "{found}, not {wanted}"
        );
    }

    const MAP: [f64; 4] = [-1500., -1500., 1500., 1500.];

    #[test]
    fn road_across_a_park() {
        let ground = Ground::over(None);
        let areas = [
            ("park", 1, vec![square(100., 100., 400.)]),
            ("road", 9, vec![rectangle(0., 290., 1000., 300.)]),
        ];
        let layers = cut_up(&ground, MAP, &areas, 2);
        let area = whole(&layers, 12_000.);
        near(area["park"], 400. * 390.);
        near(area["road"], 10_000.);
        near(area["ground"], 9e6 - 400. * 390. - 10_000.);
    }

    #[test]
    fn lake_with_islands() {
        for ground in [Ground::over(None), hills()] {
            let mut islands = vec![square(100., 100., 300.)];
            islands.extend((0..20).map(|n| {
                let [i, j] = [n % 5, n / 5].map(|v| f64::from(v) * 50. + 110.3);
                let mut ring = square(i, j, 7.7);
                if n % 2 == 0 {
                    ring.reverse();
                }
                ring
            }));
            let (extent, rim) = match ground.grid() {
                Some(_) => (3200. * 3200., 4. * 3200.),
                None => (9e6, 12_000.),
            };
            let area = whole(&cut_up(&ground, MAP, &[("lake", 1, islands)], 3), rim);
            near(area["lake"], 9e4 - 20. * 7.7 * 7.7);
            near(area["ground"], extent - area["lake"]);
        }
    }

    #[test]
    fn opening_of_a_trench() {
        let ground = Ground::over(None);
        let areas = [
            ("park", 1, vec![square(-50., -50., 100.)]),
            ("", 0, vec![rectangle(-80., -5., 80., 5.)]),
            ("road", 9, vec![rectangle(-3., -100., 3., 100.)]),
        ];
        let area = whole(&cut_up(&ground, MAP, &areas, 1), 12_000. + 2. * 170.);
        near(area["park"], 1e4 - 100. * 10. - 6. * 90.);
        near(area["road"], 6. * 190.);
        near(area.values().sum::<f64>(), 9e6 - 1600.);
    }

    /// Rises to the north by a tenth.
    fn slope() -> Ground {
        Ground::over(Some(&Terrain {
            cell: 5.,
            unit: 0.1,
            first: [-40, -40],
            points: [81, 81],
            heights: (0..81 * 81).map(|n| n / 81 * 5).collect(),
            anchors: BTreeMap::new(),
        }))
    }

    /// Roads that lie level across at the ground's height under their middle, by the corners of
    /// their pieces from west to east.
    fn level(ground: &Ground, names: &[(&'static str, [f64; 4])], open: &[[f64; 6]]) -> Vec<Layer> {
        let mut lying = Lying::default();
        lying.floor(MAP, ground);
        let mut order = 0;
        for (name, [w, s, e, n]) in names {
            let look = lying.flat(name, [100, 100, 100], rules::PALETTE_NONE, Cover::Flat);
            let height = |y: f64| ground.surface_at([*w, y]);
            order += 1;
            // to the east if longer that way, else to the north
            for k in 0..10 {
                let at = |k: i32, a: f64, b: f64| a + (b - a) * f64::from(k) / 10.;
                let (ring, heights) = if e - w > n - s {
                    let (a, b) = (at(k, *w, *e), at(k + 1, *w, *e));
                    let ring = vec![[a, *s], [b, *s], [b, *n], [a, *n]];
                    (ring, [height((s + n) / 2.); 4])
                } else {
                    let (a, b) = (at(k, *s, *n), at(k + 1, *s, *n));
                    let ring = vec![[*e, a], [*e, b], [*w, b], [*w, a]];
                    (ring, [height(a), height(b), height(b), height(a)])
                };
                assert!(lying.stand(order, look, Stand::Level, &[ring], &heights));
            }
        }
        for [w, s, e, n, rim, floor] in open {
            let ring = [rectangle(*w, *s, *e, *n)];
            assert!(lying.stand(u32::MAX, Look::TRENCH, Stand::Open, &ring, &[*rim; 4]));
            lying.outlines.last_mut().unwrap().floor = corners(&ring[0], &[*floor; 4]);
        }
        lay(lying, ground, 4, &Cancel::new(), vec![]).unwrap()
    }

    #[test]
    fn level_roads_on_a_slope() {
        let ground = slope();
        // one to the east: its edges lie half a metre under and over the ground
        let layers = level(&ground, &[("road", [-61.3, 100., 61.3, 110.])], &[]);
        let area = whole(&layers, 1600.);
        near(area["road"], 1226.);
        near(area.values().sum::<f64>(), 160_000.);
        let faces: Vec<&Patch> = layers
            .iter()
            .filter(|l| l.name == "segments")
            .flat_map(|l| &l.patches)
            .collect();
        assert!(faces.iter().all(|p| p.paint.colour == rules::FACE_COLOUR));
        assert!(!faces.is_empty());
        // one to the north lies on the slope itself: nothing to close
        let layers = level(&ground, &[("road", [-5., -61.3, 5., 61.3])], &[]);
        near(whole(&layers, 1600.)["road"], 1226.);
        assert!(layers.iter().all(|l| l.name != "segments"));
        // both, one over the other, and a third along the border of the squares
        let roads = [
            ("a", [-61.3, 100., 61.3, 110.]),
            ("b", [-50., 50., -40., 160.]),
            ("c", [0., 20., 6., 190.]),
        ];
        let area = whole(&level(&ground, &roads, &[]), 1600.);
        near(area["a"], 1226. - 100. - 60.);
        near(area["b"], 1100.);
        near(area["c"], 1020.);
    }

    #[test]
    fn rims_and_floor_of_a_trench() {
        // the ground stands at 10 to 11 m around the opening
        let ground = slope();
        let strips = |rim: f64, floor: f64| {
            let layers = level(&ground, &[], &[[-30., -100., 30., -90., rim, floor]]);
            let mut found: Vec<([u8; 3], f64, f64)> = vec![];
            for layer in layers.iter().filter(|l| l.name == "segments") {
                for patch in &layer.patches {
                    let heights = patch.mesh.places.iter().map(|p| p[1]);
                    let low = heights.clone().fold(f64::MAX, f64::min);
                    let high = heights.fold(f64::MIN, f64::max);
                    match found.iter_mut().find(|f| f.0 == patch.paint.colour) {
                        Some(f) => (f.1, f.2) = (f.1.min(low), f.2.max(high)),
                        None => found.push((patch.paint.colour, low, high)),
                    }
                }
            }
            found
        };
        // walls lower than the ground: it is led down to them
        assert_eq!(strips(10., 5.), [(rules::TRENCH, 10., 11.)]);
        // walls that reach over it, a floor under it: the walls close all
        assert_eq!(strips(12., 5.), []);
        // a floor over the ground: it is led up to that
        assert_eq!(strips(13., 12.), [(rules::FACE_COLOUR, 10., 12.)]);
    }

    #[test]
    fn border_of_a_square() {
        // edges over it, on it, beside it by a millimetre, and corners on it from one side alone
        let ground = Ground::over(None);
        let areas = [
            ("a", 1, vec![vec![[-10.003, 3.], [17.77, 5.1], [-3., 40.9]]]),
            ("b", 2, vec![rectangle(-20., 50., 0., 70.)]),
            ("c", 3, vec![rectangle(0., 60., 20., 80.)]),
            ("d", 4, vec![rectangle(-20., 100., 0.001, 120.)]),
            ("e", 5, vec![vec![[0., 130.], [-9., 137.], [-9., 124.]]]),
            (
                "f",
                6,
                vec![vec![[-0.001, 150.], [0.002, 190.333], [0., 199.]]],
            ),
            ("g", 7, vec![vec![[-7., -7.], [9., 0.], [0., 9.]]]),
        ];
        let area = whole(&cut_up(&ground, MAP, &areas, 4), 12_000.);
        near(area["b"], 400.);
        near(area["c"], 400.);
        near(area["e"], 9. * 13. / 2.);
        near(area.values().sum::<f64>(), 9e6);
    }

    #[test]
    fn outlines_that_cross_themselves() {
        let ground = Ground::over(None);
        let bow = vec![[0., 0.], [10., 10.], [10., 0.], [0., 10.]];
        let twice: Ring = [square(100., 0., 10.), square(100., 0., 10.)].concat();
        let hook = vec![
            [200., 0.],
            [230., 0.],
            [230., 10.],
            [210., -5.],
            [200., 10.],
        ];
        let areas = [("bow", 1, vec![bow]), ("twice", 1, vec![twice])];
        let area = whole(&cut_up(&ground, MAP, &areas, 1), 12_000.);
        near(area["bow"], 50.);
        near(area["twice"], 100.);
        let area = whole(
            &cut_up(&ground, MAP, &[("hook", 1, vec![hook])], 1),
            12_000.,
        );
        assert!(area["hook"] > 0.);
    }

    #[test]
    fn without_an_area() {
        let mut lying = Lying::default();
        assert!(!lying.add(1, 0, &[vec![[0., 0.], [5., 5.]]]));
        assert!(!lying.add(1, 0, &[vec![[0., 0.], [5., 0.], [2., 0.]]]));
        assert!(!lying.add(1, 0, &[]));
        assert!(lying.outlines.is_empty());
    }

    /// Numbers that look like chance, the same in every run.
    struct Chance(u32);
    impl Chance {
        fn next(&mut self, below: u32) -> u32 {
            self.0 = self.0.wrapping_mul(1_103_515_245).wrapping_add(12345);
            (self.0 >> 8) % below
        }
        fn place(&mut self, from: f64, side: f64) -> f64 {
            from + f64::from(self.next(1 << 20)) / f64::from(1 << 20) * side
        }
    }

    fn holds(ring: &[[f64; 2]], [x, y]: [f64; 2]) -> bool {
        let mut winds = 0;
        let mut a = ring[ring.len() - 1];
        for &b in ring {
            if (a[1] > y) != (b[1] > y) {
                let left = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]);
                if (left > 0.) == (b[1] > a[1]) && left != 0. {
                    winds += if b[1] > a[1] { 1 } else { -1 };
                }
            }
            a = b;
        }
        winds != 0
    }

    #[test]
    fn many_overlaps_add_up() {
        const NAMES: [&str; 5] = ["a", "b", "c", "d", "e"];
        for (seed, ground) in [(1, Ground::over(None)), (2, hills()), (3, hills())] {
            let mut chance = Chance(seed);
            let areas: Vec<(&'static str, u32, Vec<Ring>)> = (0..150)
                .map(|n| {
                    let n = n as usize;
                    // dense around the corner of four squares
                    let side = if n.is_multiple_of(10) { 900. } else { 60. };
                    let at = [0, 1].map(|_| chance.place(-side, side));
                    let corners = 3 + chance.next(9);
                    let outer: Ring = (0..corners)
                        .map(|_| at.map(|v| chance.place(v, side)))
                        .collect();
                    let hole = square(at[0] + side / 4., at[1] + side / 4., side / 3.);
                    let order = chance.next(50);
                    (NAMES[n % 5], order, vec![outer, hole])
                })
                .collect();
            let layers = cut_up(&ground, MAP, &areas, 8);
            let (size, rim) = match ground.grid() {
                Some(_) => (3200. * 3200., 4. * 3200.),
                None => (9e6, 12_000.),
            };
            let area = whole(&layers, rim);
            near(area.values().sum::<f64>(), size);
            // what shows at a place is the one drawn last there
            let triangles: Vec<(&str, Ring)> = layers
                .iter()
                .flat_map(|l| l.patches.iter().map(move |p| (l.name, p)))
                .flat_map(|(name, patch)| {
                    let mesh = &patch.mesh;
                    let corner = |n: u32| {
                        let [x, _, z] = mesh.places[n as usize];
                        [x, -z]
                    };
                    let ring = move |t: &[u32; 3]| (name, t.map(corner).to_vec());
                    mesh.triangles.iter().map(ring).collect::<Vec<_>>()
                })
                .filter(|(_, t)| {
                    (0..2).all(|k| t.iter().any(|p| p[k] > -60.) && t.iter().any(|p| p[k] < 60.))
                })
                .collect();
            let mut order: Vec<&(&str, u32, Vec<Ring>)> = areas.iter().collect();
            order.sort_by_key(|a| a.1);
            let mut wrong = 0;
            for _ in 0..1000 {
                let p = [0, 1].map(|_| chance.place(-60., 120.));
                let shown = order
                    .iter()
                    .rev()
                    .find(|a| holds(&a.2[0], p) && !holds(&a.2[1], p))
                    .map_or("ground", |a| a.0);
                let found: Vec<&str> = triangles
                    .iter()
                    .filter(|t| holds(&t.1, p))
                    .map(|t| t.0)
                    .collect();
                assert_eq!(found.len(), 1, "at {p:?}");
                wrong += usize::from(found[0] != shown);
            }
            // an edge may lie some millimetres beside its place
            assert!(wrong <= 1, "{wrong} places of 1000 show another layer");
            let once = cut_up(&ground, MAP, &areas, 1);
            assert_eq!(format!("{layers:?}"), format!("{once:?}"));
        }
    }
}
