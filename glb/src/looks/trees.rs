//! The trees of the looks: round crowns and cones of a few faces on the model, conifers and broadleaf trees whose foliage is cut
//! out of a picture in the natural look. A tree stands many times in one of a few meshes; which one, how large and
//! how turned comes from the number of its place, as in the viewer (`model-trees.js`, `natural-trees.js`).
use super::{Skin, Style, bytes, daylight, linear, pictures::Picture};
use crate::{
    math,
    mesh::{Copies, Mesh, Paint, WHITE},
    rules::Colour,
    trees::mix32,
};
use std::{collections::BTreeMap, f64::consts::PI, sync::Arc};

/// A tree: where it stands in metres from the origin (east, up, south), the number drawn from its place, whether it is mapped, and
/// the place from the system's origin by which stands have one tone.
#[derive(Clone, Copy, Debug)]
pub struct Tree {
    pub at: [f64; 3],
    pub seed: u32,
    pub mapped: bool,
    pub place: [f64; 2],
}

/// Where a copy stands, how it is turned and how large it is (`Copies`).
type Standing = ([f64; 3], f64, f64);

/// Tones a kind of tree comes in.
const TONES: usize = 3;
/// Ways a tree may be turned.
const TURNS: u32 = 16;

fn mix(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [0, 1, 2].map(|k| a[k] + (b[k] - a[k]) * t)
}
fn smooth(a: f64, b: f64, v: f64) -> f64 {
    let t = ((v - a) / (b - a)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}

/// The copies of the trees of a look, by kind and tone. `high`: on a map of mountains, `climb` of them.
pub fn copies(style: Style, high: bool, trees: impl Iterator<Item = Tree>) -> Vec<Copies> {
    let mut sorted: BTreeMap<(bool, usize), Vec<Standing>> = BTreeMap::new();
    for tree in trees {
        let h = tree.seed;
        let part = |shift: u32| f64::from(h >> shift & 255) / 255.;
        let (conifer, size, hue) = match style {
            Style::Model => {
                let kind = f64::from(mix32(h ^ 0x51ed_270b) & 1023) / 1024.;
                let conifer = if tree.mapped {
                    (h >> 18).is_multiple_of(12)
                } else {
                    // the kinds keep together
                    let own = super::land::patch(tree.place, 170.);
                    let share = if high {
                        0.62 + 0.0004 * (tree.at[1] - 1500.)
                    } else {
                        0.2
                    };
                    kind * 0.5 + own * 0.5 < share
                };
                let size = if tree.mapped {
                    0.62 + 0.5 * part(0)
                } else {
                    (0.8 + 0.4 * part(0)) * (0.5 + 0.7 * super::land::patch(tree.place, 68.)) * 1.2
                };
                let hue = 0.62 * super::land::patch(tree.place, 140.) + 0.38 * part(8);
                (conifer, size, hue)
            }
            _ => {
                let tall = part(8);
                let group = super::land::patch(tree.place, 90.);
                let share = match (tree.mapped, high) {
                    (true, _) => 0.08,
                    (_, false) => 0.04 + 0.62 * smooth(0.60, 0.74, group),
                    (_, true) => {
                        let cold = 0.62 * smooth(1450., 2050., tree.at[1]);
                        0.05 + 0.90 * smooth(0.52, 0.66, group + cold)
                    }
                };
                let conifer = part(0) < share;
                let base = if tree.mapped {
                    8.6
                } else if high {
                    (11. + 5. * super::land::patch(tree.place, 60.))
                        * (1. - 0.42 * smooth(1700., 2450., tree.at[1]))
                } else {
                    7.6 + 4.2 * super::land::patch(tree.place, 60.)
                };
                let own = 0.56 + 0.46 * tall + 0.34 * tall * tall * tall * tall;
                let size = base * own * if conifer { 1.18 } else { 0.98 };
                let hue = 0.68 * super::land::patch(tree.place, 55.) + 0.32 * part(16);
                (conifer, size, hue)
            }
        };
        let tone = ((hue * TONES as f64) as usize).min(TONES - 1);
        // no half turn, whose half has no tangent
        let turn = f64::from(h >> 24 & (TURNS - 1)) + 0.5;
        let turn = math::tan(PI * (turn / f64::from(TURNS) - 0.5));
        sorted
            .entry((conifer, tone))
            .or_default()
            .push((tree.at, turn, size));
    }
    let one = |((conifer, tone), places)| {
        let (mesh, skin) = shape(style, conifer, tone);
        Copies {
            mesh: Arc::new(mesh),
            paint: Paint {
                colour: WHITE,
                unlit: false,
                skin,
            },
            places,
        }
    };
    sorted.into_iter().map(one).collect()
}

/// A tree of size 1: metres in the model look, one metre high in the natural one.
pub fn shape(style: Style, conifer: bool, tone: usize) -> (Mesh, Skin) {
    let t = (tone as f64 + 0.5) / TONES as f64;
    match style {
        Style::Model => (crown(conifer, t), Skin::Matt),
        _ if conifer => (fir(t), Skin::Picture(Picture::Bough)),
        _ => (broadleaf(t), Skin::Picture(Picture::Spray)),
    }
}

/// Puts a mesh together, a corner at a time.
#[derive(Default)]
struct Pen {
    mesh: Mesh,
}
impl Pen {
    fn new(coords: bool) -> Pen {
        Pen {
            mesh: Mesh {
                shades: Some(vec![]),
                coords: coords.then(Vec::new),
                normals: Some(vec![]),
                ..Mesh::default()
            },
        }
    }
    fn corner(
        &mut self,
        place: [f64; 3],
        normal: [f64; 3],
        colour: Colour,
        coord: [f64; 2],
    ) -> u32 {
        let Mesh {
            places,
            shades,
            coords,
            normals,
            ..
        } = &mut self.mesh;
        places.push(place);
        let long = normal.iter().map(|v| v * v).sum::<f64>().sqrt();
        let long = if long > 0. { long } else { 1. };
        if let Some(normals) = normals {
            normals.push(normal.map(|v| (v / long) as f32));
        }
        if let Some(shades) = shades {
            shades.push(colour);
        }
        if let Some(coords) = coords {
            coords.push(coord.map(|v| v as f32));
        }
        places.len() as u32 - 1
    }

    /// A body of rings [height, radius] of so many corners, a radius of 0 for a point; `from` the first ring up or down.
    fn body(
        &mut self,
        rings: &[[f64; 2]],
        sides: u32,
        colour: impl Fn(f64) -> Colour,
        coord: impl Fn(u32, usize) -> [f64; 2],
        round: bool,
    ) {
        let first = self.mesh.places.len() as u32;
        for (n, &[y, r]) in rings.iter().enumerate() {
            for s in 0..sides {
                let turn =
                    (f64::from(s) + if round { n as f64 % 2. / 2. } else { 0. }) / f64::from(sides);
                let (sin, cos) = math::sincos(2. * PI * turn);
                // how the side leans there
                let (below, above) = (
                    rings[n.saturating_sub(1)],
                    rings[(n + 1).min(rings.len() - 1)],
                );
                let lean = [above[0] - below[0], below[1] - above[1]];
                let long = (lean[0] * lean[0] + lean[1] * lean[1]).sqrt().max(1e-9);
                let normal = [cos * lean[0] / long, lean[1] / long, sin * lean[0] / long];
                let normal = if r == 0. {
                    [0., if n == 0 { -1. } else { 1. }, 0.]
                } else {
                    normal
                };
                self.corner([r * cos, y, r * sin], normal, colour(y), coord(s, n));
            }
        }
        for n in 0..rings.len() as u32 - 1 {
            for s in 0..sides {
                let [a, b] = [s, (s + 1) % sides].map(|s| first + n * sides + s);
                let [c, d] = [a + sides, b + sides];
                // a ring and the next stand half a side apart
                if rings[n as usize][1] > 0. {
                    self.mesh.triangles.push(if round && n % 2 == 1 {
                        [a, d, b]
                    } else {
                        [a, c, b]
                    });
                }
                if rings[n as usize + 1][1] > 0. {
                    self.mesh.triangles.push(if round && n % 2 == 1 {
                        [a, c, d]
                    } else {
                        [b, c, d]
                    });
                }
            }
        }
    }
}

fn card(shown: u32) -> [f64; 3] {
    super::hex(shown).map(|v| f64::from(linear(v)) / 255.)
}

/// A crown of the model look over a short trunk.
fn crown(conifer: bool, t: f64) -> Mesh {
    let mut pen = Pen::new(false);
    let (tone, wide, tall) = if conifer {
        (mix(card(0x477457), card(0x6a9468), t), 3.5, 15.5)
    } else {
        (mix(card(0x5b8754), card(0x86a767), t), 3.9, 8.4)
    };
    let trunk = bytes(card(0xa98a68));
    pen.body(
        &[[0., 0.1 * wide], [0.3 * tall, 0.1 * wide]],
        3,
        |_| trunk,
        |_, _| [0.; 2],
        false,
    );
    // darker toward its foot, as less light comes there
    let colour = |y: f64| {
        let light = 0.80 + 0.30 * smooth(0.1, 0.95, y / tall);
        bytes(tone.map(|v| v * light))
    };
    let rings: &[[f64; 2]] = if conifer {
        &[[0.06, 0.], [0.07, 1.], [0.36, 0.68], [0.68, 0.34], [1., 0.]]
    } else {
        &[
            [0.12, 0.],
            [0.24, 0.62],
            [0.50, 0.95],
            [0.78, 0.70],
            [0.97, 0.],
        ]
    };
    let rings: Vec<_> = rings.iter().map(|[y, r]| [y * tall, r * wide]).collect();
    pen.body(
        &rings,
        if conifer { 6 } else { 7 },
        colour,
        |_, _| [0.; 2],
        true,
    );
    pen.mesh
}

fn shows(c: [i32; 3]) -> [f64; 3] {
    c.map(|v| daylight(f64::from(v)))
}
/// A number from 0 to 1 that is drawn for some things of a tree (`hash01` of `natural-textures.js`).
fn drawn(i: u32, j: u32, k: u32) -> f64 {
    let h = i.wrapping_mul(73_856_093) ^ j.wrapping_mul(19_349_663) ^ k.wrapping_mul(83_492_791);
    f64::from(mix32(h)) / 4_294_967_296.
}
/// A place of the pictures of foliage that is whole, for trunks and the dark inside of a crown.
const INSIDE: [f64; 2] = [0.5, 0.5];

/// A conifer: skirts of drooping boughs, each narrower than the one below, round a dark core.
fn fir(t: f64) -> Mesh {
    let mut pen = Pen::new(true);
    // (light comes through foliage, which a program does not know)
    let tone = mix(shows([34, 60, 44]), shows([76, 98, 58]), t).map(|v| 1.2 * v);
    let lift = Picture::Bough.layout().lift;
    let shade = move |light: f64| bytes(tone.map(|v| v * lift * light));
    let bark = bytes(shows([104, 90, 74]));
    // the foliage is whole near the trunk, at the head of its picture
    let whole = [0.25 / 3., 0.10];
    pen.body(
        &[[0., 0.020], [0.16, 0.018]],
        3,
        |_| bark,
        |_, _| whole,
        false,
    );
    pen.body(
        &[[0.09, 0.105], [0.90, 0.]],
        5,
        |_| shade(0.34),
        |_, _| whole,
        false,
    );
    let tiers = 7;
    for n in 0..tiers {
        let low = 0.085 + 0.80 * f64::from(n) / f64::from(tiers - 1);
        let wide = 0.255 * (1. - low) * (0.90 + 0.26 * drawn(n, 1, 801)) + 0.016;
        let top = (low + 0.075 + 0.55 * wide + if n == tiers - 1 { 0.05 } else { 0. }).min(1.);
        let sides = if n < 4 { 7 } else { 5 };
        let repeat = if n < 3 { 2. } else { 1. };
        let first = pen.mesh.places.len() as u32;
        for s in 0..=sides {
            let k = s % sides;
            let turn = (f64::from(k) + 0.5 * f64::from(n % 2)) / f64::from(sides);
            let (sin, cos) = math::sincos(2. * PI * turn);
            let far = wide * (0.84 + 0.34 * drawn(k, n, 811));
            let u = f64::from(s) / f64::from(sides) * repeat + 0.37 * f64::from(n);
            let inside = shade(0.30 + 0.3 * low);
            pen.corner(
                [0.1 * wide * cos, top, 0.1 * wide * sin],
                [0.5 * cos, 0.9, 0.5 * sin],
                inside,
                [u, 0.04],
            );
            let down = low - 0.02 * drawn(k, n, 821);
            let light = (0.86 + 0.34 * low) * (0.78 + 0.44 * drawn(k, n, 823));
            pen.corner(
                [far * cos, down, far * sin],
                [cos, 0.55, sin],
                shade(light),
                [u, 1.],
            );
        }
        for s in 0..sides {
            let a = first + 2 * s;
            pen.mesh
                .triangles
                .extend([[a, a + 2, a + 1], [a + 2, a + 3, a + 1]]);
        }
    }
    pen.mesh
}

/// A broadleaf tree: sprays of leaves all over an uneven crown, round a dark core.
fn broadleaf(t: f64) -> Mesh {
    let mut pen = Pen::new(true);
    let tone = mix(shows([44, 68, 44]), shows([78, 92, 58]), t).map(|v| 1.4 * v);
    let lift = Picture::Spray.layout().lift;
    let shade = move |light: f64| bytes(tone.map(|v| v * lift * light));
    let bark = bytes(shows([104, 90, 74]));
    pen.body(
        &[[0., 0.026], [0.36, 0.020]],
        3,
        |_| bark,
        |_, _| INSIDE,
        false,
    );
    let core = [
        [0.25, 0.10],
        [0.42, 0.30],
        [0.64, 0.30],
        [0.80, 0.16],
        [0.86, 0.],
    ];
    pen.body(
        &core,
        7,
        |y| shade(0.46 + 0.4 * y),
        |s, n| [0.34 + 0.32 * f64::from(s % 2), 0.34 + 0.32 * (n % 2) as f64],
        false,
    );
    // limbs of uneven height and reach, each with its own head of leaves
    let heads = [
        [0.02, 0.74, 0.03, 0.21],
        [0.21, 0.63, 0.07, 0.20],
        [-0.11, 0.60, 0.20, 0.20],
        [-0.21, 0.65, -0.06, 0.20],
        [0.07, 0.58, -0.22, 0.20],
        [0.18, 0.47, 0.21, 0.17],
        [-0.20, 0.45, -0.20, 0.17],
    ];
    const EACH: u32 = 8;
    for k in 0..EACH * heads.len() as u32 {
        let [hx, hy, hz, reach] = heads[(k / EACH) as usize];
        // spread over a head from its top to its shaded underside
        let up = 1. - 1.45 * (f64::from(k % EACH) + 0.4) / f64::from(EACH);
        let flat = (1. - up * up).sqrt();
        let (sin, cos) = math::sincos(2.39996 * f64::from(k) + 0.9 * drawn(k, 1, 831));
        let way = [flat * cos, up, flat * sin];
        let far = reach * (0.72 + 0.30 * drawn(k, 2, 831));
        let at = [
            hx + far * way[0],
            hy + 0.85 * far * way[1],
            hz + far * way[2],
        ];
        let size = 0.104 + 0.040 * drawn(k, 3, 831);
        // each lies along the crown's surface, tilted a little its own way
        let unit = |v: [f64; 3]| {
            let long = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
            v.map(|c| c / if long > 0. { long } else { 1. })
        };
        let cross = |a: [f64; 3], b: [f64; 3]| {
            [
                a[1] * b[2] - a[2] * b[1],
                a[2] * b[0] - a[0] * b[2],
                a[0] * b[1] - a[1] * b[0],
            ]
        };
        let face = unit([
            way[0] + 0.9 * (drawn(k, 4, 831) - 0.5),
            way[1] + 0.35,
            way[2] + 0.9 * (drawn(k, 5, 831) - 0.5),
        ]);
        let right = cross([0., 1., 0.], face);
        let level = right.iter().map(|v| v * v).sum::<f64>() < 0.01;
        let right = if level { [1., 0., 0.] } else { unit(right) };
        let over = cross(face, right);
        let (s, c) = math::sincos(2. * PI * drawn(k, 6, 831));
        let first = pen.mesh.places.len() as u32;
        for [p, q] in [[-1., -1.], [1., -1.], [1., 1.], [-1., 1.]] {
            let (u, v) = (size * (p * c - q * s), size * (p * s + q * c));
            let [x, y, z] = [0, 1, 2].map(|n| at[n] + right[n] * u + over[n] * v);
            // lit as part of the whole crown and of its head
            let normal = [
                x + 1.3 * (x - hx) + 0.12 * face[0],
                0.9 * (y - 0.48) + 1.3 * (y - hy) + 0.12 * face[1],
                z + 1.3 * (z - hz) + 0.12 * face[2],
            ];
            let light =
                (0.42 + 0.50 * smooth(0.26, 0.82, y) + 0.24 * smooth(-0.6, 0.9, (y - hy) / reach))
                    * (0.84 + 0.32 * drawn(k, 7, 831));
            pen.corner(
                [x, y, z],
                normal,
                shade(light),
                [(p + 1.) / 2., (q + 1.) / 2.],
            );
        }
        pen.mesh
            .triangles
            .extend([[first, first + 1, first + 2], [first, first + 2, first + 3]]);
    }
    pen.mesh
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trees_of_every_look_are_whole() {
        for style in [Style::Model, Style::Natural] {
            for conifer in [false, true] {
                let (mesh, skin) = shape(style, conifer, 1);
                let n = mesh.places.len();
                assert_eq!(mesh.normals.as_ref().unwrap().len(), n);
                assert_eq!(mesh.coords.is_some(), skin.picture().is_some());
                assert!(mesh.triangles.iter().flatten().all(|v| (*v as usize) < n));
                let top = mesh.places.iter().map(|p| p[1]).fold(0., f64::max);
                assert!(top > 0.8 && mesh.places.iter().all(|p| p[1] >= 0.));
                // the corners of a face go round as seen from where its normals point
                let normals = mesh.normals.as_ref().unwrap();
                let turned = mesh.triangles.iter().filter(|t| {
                    let [a, b, c] = t.map(|v| mesh.places[v as usize]);
                    let [u, v] = [b, c].map(|p| [0, 1, 2].map(|k| p[k] - a[k]));
                    let face = [0, 1, 2].map(|k| {
                        let (i, j) = ((k + 1) % 3, (k + 2) % 3);
                        u[i] * v[j] - u[j] * v[i]
                    });
                    let own = t.map(|v| normals[v as usize]);
                    (0..3)
                        .map(|k| face[k] * f64::from(own[0][k] + own[1][k] + own[2][k]))
                        .sum::<f64>()
                        < 0.
                });
                let turned = turned.count();
                assert!(
                    turned * 12 <= mesh.triangles.len(),
                    "{style:?} {conifer}: {turned} of {}",
                    mesh.triangles.len()
                );
            }
        }
    }
}
