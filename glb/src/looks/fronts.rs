//! The walls and the roof of a house in a look, with where every corner lies in the textures.
//!
//! A front is one picture: it repeats along the wall in whole bays, so that no window is cut at a corner, and holds one
//! over another the walls of one storey, of two and so on. A wall is a rectangle over that of its storeys, a higher one
//! some over one another. What has no pattern, a base on a slope or a small roof, lies on the white spot of the same picture,
//! so that most houses are of one material.
use super::{
    Dress, Skin, Style,
    houses::{CUTS, Look, kind, roof},
    lifted,
    pictures::{Layout, Picture},
};
use crate::{
    mesh::{Mesh, Paint, WHITE},
    net::P,
    outline,
    rules::Colour,
};
use std::collections::BTreeMap;

/// The triangles of a house by their materials.
#[derive(Debug, Default)]
pub struct Skins(pub BTreeMap<Paint, Mesh>);

/// A corner: its place, its colour and where it lies in the texture.
type Corner = ([f64; 3], Colour, [f64; 2]);

fn painted(skin: Skin) -> Paint {
    Paint {
        colour: WHITE,
        unlit: false,
        skin,
    }
}

impl Skins {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    fn mesh(&mut self, skin: Skin) -> &mut Mesh {
        self.0.entry(painted(skin)).or_insert_with(|| Mesh {
            shades: Some(vec![]),
            coords: skin.picture().map(|_| vec![]),
            ..Mesh::default()
        })
    }

    fn corner(mesh: &mut Mesh, (place, colour, [u, v]): Corner) -> u32 {
        mesh.places.push(place);
        if let Some(shades) = &mut mesh.shades {
            shades.push(colour);
        }
        if let Some(coords) = &mut mesh.coords {
            coords.push([u as f32, v as f32]);
        }
        mesh.places.len() as u32 - 1
    }

    /// A flat piece: its corners and triangles between them.
    pub fn piece(
        &mut self,
        skin: Skin,
        corners: impl Iterator<Item = Corner>,
        triangles: impl Iterator<Item = [u32; 3]>,
    ) {
        let mesh = self.mesh(skin);
        let first = mesh.places.len() as u32;
        for corner in corners {
            Self::corner(mesh, corner);
        }
        mesh.triangles
            .extend(triangles.map(|t| t.map(|k| k + first)));
    }
}

/// A house, or a step of one, as it is to be drawn.
pub struct Body<'a> {
    /// The outline and the holes in it, in metres.
    pub rings: &'a [Vec<P>],
    /// The triangles of the roof over all their corners.
    pub roof: &'a [[u32; 3]],
    /// Heights in metres.
    pub foot: f64,
    pub top: f64,
    /// How much of its height a slope has added.
    pub lift: f64,
    /// How high the house is by the file.
    pub tall: f64,
    /// Whether the edge of a ring has no wall, by the number of the ring and of the corner it begins at.
    pub inner: &'a dyn Fn(usize, usize) -> bool,
}

/// A part of a wall from one height over its foot to another, and where these lie in the picture.
#[derive(Clone, Copy, Debug)]
struct Part {
    up: [f64; 2],
    v: [f64; 2],
}

/// The most storeys over the ground floor that a front of the model look has in one piece.
fn most(layout: &Layout) -> usize {
    layout.walls.last().map_or(0, |wall| wall.storeys)
}

/// A wall of the model look (`cutWall` of `model.js`): how high its base is, and the parts over that.
fn cut_wall(layout: &Layout, high: f64, lift: f64) -> (f64, Vec<Part>) {
    const BAND: f64 = 0.35;
    let (storey, floor, metre) = (layout.storey, layout.ground, layout.metre);
    let base = lift % if storey > 5. { 3.6 } else { storey };
    let own = high - base;
    let ground = if own < floor + storey {
        (own * 0.94).min(floor + 1.)
    } else {
        floor
    };
    let room = own - ground - BAND * storey;
    let storeys = (room / storey + 0.4).floor().max(0.) as usize;
    let most = most(layout);
    let foot = layout.walls[storeys.min(most)].foot;
    let at = |storeys: f64| (foot - (floor + storeys * storey) * metre).max(0.);
    if storeys <= most {
        let part = Part {
            up: [base, high],
            v: [foot, at(storeys as f64 + BAND)],
        };
        return (base, vec![part]);
    }
    let each = room / storeys as f64;
    let up = |storeys: usize| base + ground + storeys as f64 * each;
    let mut parts = vec![Part {
        up: [base, up(most)],
        v: [foot, at(most as f64)],
    }];
    let mut done = most;
    while storeys - done > most {
        parts.push(Part {
            up: [up(done), up(done + most)],
            v: [at(0.), at(most as f64)],
        });
        done += most;
    }
    parts.push(Part {
        up: [up(done), high],
        v: [at((most + done - storeys) as f64), at(most as f64 + BAND)],
    });
    (base, parts)
}

/// Metres of plain wall under the first storey of the natural look.
const FOOT_M: f64 = 0.25;

/// A wall of the natural look (`buildingVertex` of `natural-materials.js`), whose storeys are `storey` metres high.
fn natural_wall(
    layout: &Layout,
    front: &str,
    storey: f64,
    high: f64,
    lift: f64,
) -> (f64, Vec<Part>) {
    let storeys = ((high - 0.5) / storey).floor().max(1.) as usize;
    let base = (high - FOOT_M - storeys as f64 * storey).clamp(0., lift);
    let walls: Vec<_> = layout.walls.iter().filter(|w| w.kind == front).collect();
    let most = walls.len();
    let foot = walls[storeys.min(most) - 1].foot;
    let v = |up: f64| (foot - up * layout.metre).max(0.);
    let row = |n: usize| FOOT_M + n as f64 * storey;
    if storeys <= most {
        let part = Part {
            up: [base, high],
            v: [foot, v(high - base)],
        };
        return (base, vec![part]);
    }
    let mut parts = vec![Part {
        up: [base, base + row(most)],
        v: [foot, v(row(most))],
    }];
    // the shops of the ground floor are there once
    let again = most - 2;
    let mut done = most;
    while storeys - done > again {
        parts.push(Part {
            up: [base + row(done), base + row(done + again)],
            v: [v(row(2)), v(row(most))],
        });
        done += again;
    }
    let from = row(most + done - storeys);
    parts.push(Part {
        up: [base + row(done), high],
        v: [v(from), v(from + high - base - row(done))],
    });
    (base, parts)
}

/// How a wall is laid out: its picture, the bays along it that lie in one width of that, how wide a bay is about, its
/// base and its parts.
struct Front {
    skin: Skin,
    bays: f64,
    bay: f64,
    base: f64,
    parts: Vec<Part>,
}

/// The picture of a cut of the model look.
fn cut_of(front: u32) -> Option<Picture> {
    [
        Picture::ModelHouse,
        Picture::ModelFlats,
        Picture::ModelRibbon,
        Picture::ModelFrame,
        Picture::ModelCivic,
        Picture::ModelHall,
        Picture::ModelPiers,
        Picture::ModelBands,
        Picture::ModelGrid,
    ]
    .get((front as usize).checked_sub(1)?)
    .copied()
}

/// The front of a wall `long` metres long.
fn front(style: Style, look: &Look, body: &Body, long: f64) -> Front {
    let high = body.top - body.foot;
    let plain = Front {
        skin: Skin::Matt,
        bays: 1.,
        bay: f64::INFINITY,
        base: 0.,
        parts: vec![Part {
            up: [0., high],
            v: [0.; 2],
        }],
    };
    if style == Style::Model {
        let Some(picture) = cut_of(look.front) else {
            return plain;
        };
        let layout = picture.layout();
        let (base, parts) = cut_wall(layout, high, body.lift);
        return Front {
            skin: Skin::Picture(picture),
            bays: layout.bays,
            bay: CUTS[look.front as usize].1,
            base,
            parts,
        };
    }
    let lot = f64::from(look.more) / 15.;
    let (picture, name, bay, storey) = match look.front {
        kind::HOUSE => (Picture::House, "house", 3.4 + lot, 2.8),
        kind::CONCRETE if lot <= 0.5 => (Picture::Offices, "offices", 2.9 + lot, 3.3),
        // flats: balconies along the long sides, small windows on the short ones
        kind::CONCRETE if long > 13. => (Picture::Flats, "balconies", 6. + lot, 3.),
        kind::CONCRETE => (Picture::Flats, "small", 2.9 + lot, 3.3),
        kind::BRICK => (Picture::Brick, "brick", 2.5 + 0.5 * lot, 3.4),
        kind::GLASS => (Picture::Glass, "glass", 1.5 + 0.6 * lot, 3.9),
        kind::HALL => (Picture::Hall, "hall", 6., 5.),
        kind::RIBBON => (Picture::Ribbon, "ribbon", 4.5, 3.6),
        _ => return plain,
    };
    let layout = picture.layout();
    let (base, parts) = natural_wall(layout, name, storey, high, body.lift);
    Front {
        skin: Skin::Picture(picture),
        bays: layout.bays,
        bay,
        base,
        parts,
    }
}

/// The cosine of the bend at which another wall begins (`STRAIGHT` of `blocks.js`): 25 degrees.
const STRAIGHT: f64 = 0.906_307_787_036_65;

/// Whether a ring turns so much at a corner that another wall begins there.
fn bends(ring: &[P], k: usize) -> bool {
    let n = ring.len();
    let [a, b, c] = [ring[(k + n - 1) % n], ring[k], ring[(k + 1) % n]];
    let (u, v) = ([b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]);
    let long = |d: P| (d[0] * d[0] + d[1] * d[1]).sqrt();
    u[0] * v[0] + u[1] * v[1] <= STRAIGHT * long(u) * long(v)
}

fn between([ax, ay]: P, [bx, by]: P) -> f64 {
    ((bx - ax) * (bx - ax) + (by - ay) * (by - ay)).sqrt()
}

/// Where along the wall in bays every edge of a ring begins and ends, by the corner it begins at. In the model look
/// the openings sit evenly between two bends, in the natural one each edge has its own.
fn bays(style: Style, ring: &[P], bay: impl Fn(f64) -> f64) -> Vec<[f64; 2]> {
    let n = ring.len();
    let long: Vec<f64> = (0..n)
        .map(|k| between(ring[k], ring[(k + 1) % n]))
        .collect();
    let mut out = vec![[0.; 2]; n];
    if style == Style::Natural {
        for (own, long) in out.iter_mut().zip(long) {
            // told in decimetres
            let long = (10. * long + 0.5).floor() / 10.;
            *own = [0., (long / bay(long) + 0.35).floor()];
        }
        return out;
    }
    let first = (0..n).find(|k| bends(ring, *k)).unwrap_or(0);
    let mut from = 0;
    while from < n {
        let run = (from + 1..n)
            .find(|k| bends(ring, (first + k) % n))
            .unwrap_or(n);
        let whole: f64 = (from..run).map(|k| long[(first + k) % n]).sum();
        let count = (whole / bay(whole) + 0.5).floor();
        let mut before = 0.;
        for k in from..run {
            let k = (first + k) % n;
            let share = |s: f64| if whole > 0. { s / whole * count } else { 0. };
            out[k] = [share(before), share(before + long[k])];
            before += long[k];
        }
        from = run;
    }
    out
}

/// Of a colour so much of its light.
fn toned(colour: Colour, by: f64) -> Colour {
    lifted(colour, by)
}

/// Adds the walls and the roof of a house.
pub fn solid(out: &mut Skins, dress: &Dress, look: &Look, body: &Body) {
    // the shader of the model look gives light, that of the natural one what shows
    let light = |c: Colour| match dress.style {
        Style::Model => c,
        _ => dress.light(c),
    };
    let (walls, top) = (light(look.walls), light(look.roof));
    if body.top > body.foot {
        for (r, ring) in body.rings.iter().enumerate() {
            wall(out, dress.style, look, body, (r, ring), walls);
        }
    }
    roofs(out, dress.style, look, body, top);
}

fn wall(
    out: &mut Skins,
    style: Style,
    look: &Look,
    body: &Body,
    (r, ring): (usize, &[P]),
    colour: Colour,
) {
    let n = ring.len();
    let turned = (outline::twice_area(ring) > 0.) != (r == 0);
    let own = bays(style, ring, |long| front(style, look, body, long).bay);
    // most walls of a house are alike
    let mut last: Option<(bool, Front)> = None;
    for k in 0..n {
        let ends = [ring[k], ring[(k + 1) % n]];
        if ends[0] == ends[1] || (body.inner)(r, k) {
            continue;
        }
        let long = (10. * between(ends[0], ends[1]) + 0.5).floor() / 10.;
        if last
            .as_ref()
            .is_none_or(|(is_long, _)| *is_long != (long > 13.))
        {
            last = Some((long > 13., front(style, look, body, long)));
        }
        let Some((_, front)) = &last else { continue };
        let white = [0.5, front.skin.picture().map_or(0., |p| p.layout().white)];
        let mut put = |[low, high]: [f64; 2], colour: Colour, v: Option<[f64; 2]>| {
            if high - low < 1e-6 {
                return;
            }
            let corner = |end: usize, side: usize| {
                let [east, north] = ends[end];
                let up = body.foot + [low, high][side];
                let at = v.map_or(white, |v| [own[k][end] / front.bays, v[side]]);
                ([east, up, -north], colour, at)
            };
            // seen from outside the edge runs from the left to the right
            let [a, b] = if turned { [1, 0] } else { [0, 1] };
            let corners = [corner(a, 0), corner(b, 0), corner(b, 1), corner(a, 1)];
            out.piece(
                front.skin,
                corners.into_iter(),
                [[0, 1, 2], [0, 2, 3]].into_iter(),
            );
        };
        if front.base > 0. {
            let stone = match style {
                Style::Model => toned(colour, 0.82),
                _ => {
                    let mean = [0.30, 0.28, 0.25];
                    super::bytes(
                        [0, 1, 2].map(|c| f64::from(colour[c]) / 255. * 0.8 * 0.3 + mean[c] * 0.7),
                    )
                }
            };
            put([0., front.base], stone, None);
        }
        for part in &front.parts {
            put(part.up, colour, Some(part.v));
        }
    }
}

/// The rectangle around a ring along its longest edge (`alongLongestEdge` of `mesh.js`).
struct Box2 {
    way: P,
    least: P,
    size: P,
}
impl Box2 {
    fn around(ring: &[P]) -> Box2 {
        let (mut best, mut way) = (-1., [1., 0.]);
        for k in 0..ring.len() {
            let (p, q) = (ring[k], ring[(k + 1) % ring.len()]);
            let long = between(p, q);
            if long > best {
                best = long;
                let over = if long == 0. { 1. } else { long };
                way = [(q[0] - p[0]) / over, (q[1] - p[1]) / over];
            }
        }
        let mut out = Box2 {
            way,
            least: [f64::INFINITY; 2],
            size: [0.; 2],
        };
        let mut most = [f64::NEG_INFINITY; 2];
        for p in ring {
            let at = out.turned(*p);
            for k in 0..2 {
                out.least[k] = out.least[k].min(at[k]);
                most[k] = most[k].max(at[k]);
            }
        }
        out.size = [0, 1].map(|k| most[k] - out.least[k]);
        out
    }
    fn turned(&self, [x, y]: P) -> P {
        [
            x * self.way[0] + y * self.way[1],
            y * self.way[0] - x * self.way[1],
        ]
    }
    /// In metres from its corner, along its longest edge and across.
    fn at(&self, p: P) -> P {
        let at = self.turned(p);
        [at[0] - self.least[0], at[1] - self.least[1]]
    }
}

/// The way to the sun of the natural look over the plane: east and north.
const SUN: P = [-0.83, -0.47];

/// How wide the light edge of a roof is, and how much lighter it and how much darker the roof behind it is.
struct Rim {
    wide: f64,
    edge: f64,
    behind: f64,
}

fn roofs(out: &mut Skins, style: Style, look: &Look, body: &Body, colour: Colour) {
    let Some(ring) = body.rings.first() else {
        return;
    };
    let own = Box2::around(ring);
    let lot = f64::from(look.more) / 15.;
    let square = body.rings.len() == 1 && ring.len() == 4;
    let on = |picture: Picture, metres: f64| {
        let more = 3. * lot;
        let lift = picture.layout().lift;
        let at = move |p: P| p.map(|v| v / metres + more);
        (Skin::Picture(picture), lifted(colour, lift), Some(at))
    };
    let wide = if body.tall > 30. { 0.8 } else { 0.55 };
    let mut rim = Some(Rim {
        wide,
        edge: 1.10,
        behind: 0.95,
    });
    let walls = front(style, look, body, f64::INFINITY).skin;
    let white = [0.5, walls.picture().map_or(0., |p| p.layout().white)];
    if style == Style::Model {
        let picture = match look.more {
            roof::PANELS if square => Some((Picture::ModelPanels, [6., 6.])),
            roof::PLANT if square => Some((Picture::ModelPlant, own.size)),
            roof::PANELS | roof::PLANT => Some((Picture::ModelSeams, [4.8, 4.8])),
            _ => None,
        };
        match look.more {
            roof::PLAIN => rim = None,
            roof::LOW => rim = rim.map(|own| Rim { wide: 0.30, ..own }),
            _ => {}
        }
        let at = |p: P| {
            let at = own.at(p);
            match picture {
                None => white,
                // the seams run along the longest edge
                Some((Picture::ModelSeams, _)) => [at[1] / 4.8, 0.5],
                Some((_, size)) => [0, 1].map(|k| at[k] / if size[k] > 0. { size[k] } else { 1. }),
            }
        };
        let skin = picture.map_or(walls, |(picture, _)| Skin::Picture(picture));
        return top(out, skin, body, colour, rim, at);
    }
    if look.front == kind::HOUSE {
        // laid from eave to eave across the shorter side, the lit half toward the sun
        let strip = Picture::House.layout().strips[usize::from(lot <= 0.25)];
        let (along, across) = if own.size[0] >= own.size[1] {
            (0, 1)
        } else {
            (1, 0)
        };
        let [x, y] = own.way;
        let way = if across == 1 { [-y, x] } else { [x, y] };
        let away = way[0] * SUN[0] + way[1] * SUN[1] < 0.;
        let at = |p: P| {
            let at = own.at(p);
            let size = own.size[across];
            let share = if size > 0. { at[across] / size } else { 0.5 };
            let share = if away { share } else { 1. - share };
            [
                at[along] / 8. + lot,
                strip.from + share * (strip.to - strip.from),
            ]
        };
        let colour = lifted(colour, strip.lift);
        return top(out, Skin::Picture(Picture::House), body, colour, None, at);
    }
    let picture = match look.front {
        kind::HALL => Picture::Sheet,
        _ if (lot * 5.7).fract() < 0.55 => Picture::Membrane,
        _ => Picture::Gravel,
    };
    let (skin, colour, at) = on(picture, 16.);
    rim = rim.map(|own| Rim {
        edge: 1.25,
        behind: 0.96,
        ..own
    });
    top(out, skin, body, colour, rim, |p| {
        at.map_or([0.; 2], |at| at(own.at(p)))
    });
}

/// A roof, with a light edge where there is room for one.
fn top(
    out: &mut Skins,
    skin: Skin,
    body: &Body,
    colour: Colour,
    rim: Option<Rim>,
    at: impl Fn(P) -> [f64; 2],
) {
    let corner = |p: P, colour: Colour| ([p[0], body.top, -p[1]], colour, at(p));
    let corners = || body.rings.iter().flatten().copied();
    let inner = rim.as_ref().and_then(|rim| inset(body.rings, rim.wide));
    let (Some(rim), Some((inner, triangles))) = (rim, inner) else {
        out.piece(
            skin,
            corners().map(|p| corner(p, colour)),
            body.roof.iter().copied(),
        );
        return;
    };
    let count = corners().count() as u32;
    let outer = corners().map(|p| corner(p, toned(colour, rim.edge)));
    let behind = inner.iter().flatten();
    let behind = behind.map(|p| corner(*p, toned(colour, rim.behind)));
    let mut edges = vec![];
    let mut first = 0;
    for (r, ring) in body.rings.iter().enumerate() {
        let n = ring.len() as u32;
        let turned = (outline::twice_area(ring) > 0.) != (r == 0);
        for k in 0..n {
            let (a, b) = (first + k, first + (k + 1) % n);
            let (a, b) = if turned { (b, a) } else { (a, b) };
            edges.extend([[a, b, b + count], [a, b + count, a + count]]);
        }
        first += n;
    }
    let within = triangles.into_iter().map(|t| t.map(|k| k + count));
    out.piece(
        skin,
        outer.chain(behind).collect::<Vec<_>>().into_iter(),
        edges.into_iter().chain(within),
    );
}

/// Rings and the triangles over all their corners.
type Filled = (Vec<Vec<P>>, Vec<[u32; 3]>);

/// Rings so many metres inside of others; none where there is no room for them.
fn inset(rings: &[Vec<P>], wide: f64) -> Option<Filled> {
    let mut out = Vec::with_capacity(rings.len());
    for (r, ring) in rings.iter().enumerate() {
        let n = ring.len();
        let turned = (outline::twice_area(ring) > 0.) != (r == 0);
        let side = if turned { -wide } else { wide };
        let way = |k: usize| {
            let (p, q) = (ring[k % n], ring[(k + 1) % n]);
            let long = between(p, q);
            (long > 0.).then(|| [(q[0] - p[0]) / long, (q[1] - p[1]) / long])
        };
        let mut own = Vec::with_capacity(n);
        for (k, corner) in ring.iter().enumerate() {
            let (a, b) = (way(k + n - 1)?, way(k)?);
            let sum = [-a[1] - b[1], a[0] + b[0]];
            let square = sum[0] * sum[0] + sum[1] * sum[1];
            // at a sharp corner it would go far in
            if square < 0.6 {
                return None;
            }
            own.push([0, 1].map(|c| corner[c] + sum[c] * 2. * side / square));
        }
        // an edge that turned round had no room
        for k in 0..n {
            let ([px, py], [qx, qy]) = (own[k], own[(k + 1) % n]);
            let way = way(k)?;
            if (qx - px) * way[0] + (qy - py) * way[1] <= 0. {
                return None;
            }
        }
        out.push(own);
    }
    let triangles = outline::triangulate(&out).ok()?;
    let points: Vec<P> = out.iter().flatten().copied().collect();
    let area = |[a, b, c]: [u32; 3]| {
        let [a, b, c] = [a, b, c].map(|k| points[k as usize]);
        ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).abs()
    };
    let filled: f64 = triangles.iter().copied().map(area).sum();
    let mut whole = 0.;
    for (r, ring) in out.iter().enumerate() {
        let own = outline::twice_area(ring).abs();
        whole += if r == 0 { own } else { -own };
    }
    // rings that cross one another cover more or less than they enclose
    ((filled - whole).abs() <= 1e-6 * whole.abs().max(1.)).then_some((out, triangles))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(high: f64, lift: f64) -> (f64, Vec<Part>) {
        cut_wall(Picture::ModelHouse.layout(), high, lift)
    }

    /// The parts of a wall lie on one another from its base to its top.
    fn whole(parts: &[Part], from: f64, to: f64) {
        assert!((parts[0].up[0] - from).abs() < 1e-9);
        assert!((parts[parts.len() - 1].up[1] - to).abs() < 1e-9);
        for pair in parts.windows(2) {
            assert!((pair[0].up[1] - pair[1].up[0]).abs() < 1e-9);
        }
        for part in parts {
            assert!(
                part.up[1] > part.up[0] && part.v[1] < part.v[0],
                "{from} to {to}: {part:?}"
            );
            assert!(
                part.v.iter().all(|v| (0. ..1.).contains(v)),
                "{from} to {to}: {part:?}"
            );
        }
    }

    #[test]
    fn walls_of_every_height() {
        for tenths in 5..4000 {
            let high = f64::from(tenths) / 10.;
            for (_, bay) in CUTS.iter().skip(1) {
                assert!(*bay > 0.);
            }
            for front in 1..10 {
                let layout = cut_of(front).unwrap().layout();
                let (base, parts) = cut_wall(layout, high, 0.);
                assert_eq!(base, 0.);
                whole(&parts, 0., high);
            }
            for (picture, name, storey) in [
                (Picture::House, "house", 2.8),
                (Picture::Flats, "small", 3.3),
                (Picture::Hall, "hall", 5.),
                (Picture::Glass, "glass", 3.9),
            ] {
                let (_, parts) = natural_wall(picture.layout(), name, storey, high, 0.);
                whole(&parts, 0., high);
            }
        }
    }

    #[test]
    fn a_base_on_a_slope() {
        // 9 m on level ground and 4 m more by the slope: one more storey, and the rest of the four is the base
        let (base, parts) = model(13., 4.);
        assert!((base - 1.1).abs() < 1e-9);
        whole(&parts, base, 13.);
        let (base, _) = natural_wall(Picture::House.layout(), "house", 2.8, 10., 3.);
        assert!((base - 1.35).abs() < 1e-9);
    }

    #[test]
    fn whole_bays_to_a_wall() {
        let ring = [[0., 0.], [20., 0.], [20., 9.], [0., 9.]];
        for style in [Style::Model, Style::Natural] {
            for [a, b] in bays(style, &ring, |_| 3.4) {
                assert_eq!([a.fract(), b.fract()], [0., 0.]);
                assert!(b > a);
            }
        }
        // a wall with a corner that hardly bends is one
        let ring = [[0., 0.], [10., 0.5], [20., 0.], [20., 9.], [0., 9.]];
        let own = bays(Style::Model, &ring, |_| 3.4);
        assert_eq!(own[0][1], own[1][0]);
        assert_eq!(own[1][1], 6.);
    }

    #[test]
    fn a_rim_has_room_or_is_none() {
        let square = vec![vec![[0., 0.], [10., 0.], [10., 10.], [0., 10.]]];
        let (rings, triangles) = inset(&square, 0.5).unwrap();
        assert_eq!(rings[0][0], [0.5, 0.5]);
        assert_eq!(triangles.len(), 2);
        assert!(inset(&[vec![[0., 0.], [10., 0.], [10., 0.8], [0., 0.8]]], 0.5).is_none());
    }
}
