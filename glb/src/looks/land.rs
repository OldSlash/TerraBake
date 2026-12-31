//! The ground of a look: which colour and which texture a place of it has, by what lies there, its height and its slope.
//!
//! The viewer works this out for every pixel (`groundFragment` of `natural-materials.js`, `land` and `water` of
//! `model.js`); a file has it at the points of the ground's mesh, every 20 m, and between them the colour goes over. The
//! patterns that are finer than that are textures. The noise is that of whole numbers, no sines.
use super::{Dress, Skin, Style, bytes, daylight, lifted, model, natural, pictures::Picture};
use crate::{
    City,
    rules::{self, Colour},
    shape::{Mesh, over_triangle},
    trees::mix32,
    water::Areas,
};

/// What lies on the ground at a place.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Cover {
    /// Something of one colour: a road, a face.
    #[default]
    Flat,
    Bare,
    /// Land use of a kind, whose longest edge runs so many sixteenths of a half turn from the east.
    Land(i16, u8),
    Meadow,
    Forest,
    Water,
    /// Water mapped as a line.
    Stream,
    /// The gravel beside the waters of a mountain.
    Bank,
}

impl Cover {
    pub fn wet(self) -> bool {
        matches!(self, Cover::Water | Cover::Stream)
    }
}

/// A place of the ground.
#[derive(Clone, Copy, Debug)]
pub struct Spot {
    /// In metres from the origin of the map: east, north and up.
    pub at: [f64; 2],
    pub height: f64,
    /// East, north, up.
    pub normal: [f64; 3],
    /// On the line between water and land.
    pub shore: bool,
}

type Light = [f64; 3];

fn mix(a: Light, b: Light, t: f64) -> Light {
    [0, 1, 2].map(|k| a[k] + (b[k] - a[k]) * t)
}
fn times(a: Light, by: f64) -> Light {
    a.map(|v| v * by)
}
fn smooth(a: f64, b: f64, v: f64) -> f64 {
    let t = ((v - a) / (b - a)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}
fn shows(c: [i32; 3]) -> Light {
    c.map(|v| daylight(f64::from(v)))
}
/// Of a colour of the model look, as it shows.
fn card(v: u32) -> Light {
    super::hex(v).map(|v| f64::from(super::linear(v)) / 255.)
}
fn own(c: Colour) -> Light {
    c.map(|v| f64::from(v) / 255.)
}

/// A smooth value from 0 to 1 over the plane, one step per `size` metres (`patch` of `natural.js`).
pub fn patch([x, y]: [f64; 2], size: f64) -> f64 {
    let [gx, gy] = [x, y].map(|v| (v / size).floor());
    let ease = |t: f64| t * t * (3. - 2. * t);
    let [fx, fy] = [ease(x / size - gx), ease(y / size - gy)];
    let at = |i: i64, j: i64| {
        let (x, y) = (gx as i64 + i + 7919, gy as i64 + j - 104_729);
        let h = (x as u32).wrapping_mul(73_856_093) ^ (y as u32).wrapping_mul(19_349_663);
        f64::from(mix32(h)) / 4_294_967_296.
    };
    (at(0, 0) * (1. - fx) + at(1, 0) * fx) * (1. - fy) + (at(0, 1) * (1. - fx) + at(1, 1) * fx) * fy
}

/// The lowest the snow line lies by itself (`snow-line.js`), and the part of an area that may lie above its own.
const LOWEST_M: f64 = 2580.;
const SHARE: f64 = 0.15;

/// The summer snow line of some heights.
fn snow_line(heights: &[f32]) -> f64 {
    let mut above: Vec<usize> = vec![];
    for h in heights
        .iter()
        .map(|h| f64::from(*h))
        .filter(|h| *h >= LOWEST_M)
    {
        let k = ((h - LOWEST_M) / 10.) as usize;
        if above.len() <= k {
            above.resize(k + 1, 0);
        }
        above[k] += 1;
    }
    let mut higher: usize = above.iter().sum();
    let mut k = 0;
    while higher as f64 > SHARE * heights.len() as f64 {
        higher -= above[k];
        k += 1;
    }
    LOWEST_M + 10. * k as f64
}

/// A field with a number for every node of a grid.
#[derive(Debug)]
struct Field {
    corner: [f64; 2],
    step: f64,
    size: [usize; 2],
    values: Vec<f32>,
}

impl Field {
    fn at(&self, p: [f64; 2]) -> f64 {
        let [nx, ny] = self.size;
        if nx < 2 || ny < 2 {
            return self.values.first().map_or(0., |v| f64::from(*v));
        }
        let place = |k: usize, n: usize| {
            let g = ((p[k] - self.corner[k]) / self.step).clamp(0., (n - 1) as f64);
            let i = (g as usize).min(n - 2);
            (i, g - i as f64)
        };
        let ((i, fx), (j, fy)) = (place(0, nx), place(1, ny));
        let v = |i: usize, j: usize| f64::from(self.values[j * nx + i]);
        (v(i, j) * (1. - fx) + v(i + 1, j) * fx) * (1. - fy)
            + (v(i, j + 1) * (1. - fx) + v(i + 1, j + 1) * fx) * fy
    }
}

/// The mean over so many nodes on every side, `passes` times; beyond the rim counts what lies on it.
fn blur(values: &mut [f32], [nx, ny]: [usize; 2], radius: usize, passes: usize) {
    let share = 1. / (2 * radius + 1) as f64;
    let mut line = vec![0f64; nx.max(ny)];
    for _ in 0..passes {
        for axis in 0..2 {
            let (count, n, step, next) = if axis == 0 {
                (ny, nx, 1, nx)
            } else {
                (nx, ny, nx, 1)
            };
            for row in 0..count {
                let at = |k: usize| row * next + k * step;
                for (k, v) in line[..n].iter_mut().enumerate() {
                    *v = f64::from(values[at(k)]);
                }
                let held = |k: i64| line[k.clamp(0, n as i64 - 1) as usize];
                let r = radius as i64;
                let mut sum: f64 = (-r..=r).map(held).sum();
                for k in 0..n as i64 {
                    values[at(k as usize)] = (sum * share) as f32;
                    sum += held(k + r + 1) - held(k - r);
                }
            }
        }
    }
}

/// What the ground of a look is painted by.
pub struct Land {
    dress: Dress,
    /// The map's origin, so that the noise stays with the ground.
    origin: [f64; 2],
    snow: f64,
    /// How much higher than usual the zones of wood, meadow and rock lie.
    climb: f64,
    /// Of a mountain: how rocky a place is, 0 on the line between green and rock; loose rock, 0 to 1.
    rock: Option<Field>,
    loose: Option<Field>,
    /// The share of the ground around that houses cover.
    town: Option<Field>,
    /// Metres from the shore in the water, 0 on land.
    deep: Option<Field>,
    water: Option<Areas>,
}

impl Land {
    pub(crate) fn new(city: &City, mesh: Option<&Mesh>, dress: Dress) -> Land {
        let mountain = mesh.filter(|_| dress.high);
        let snow = mountain.map_or(LOWEST_M, |mesh| snow_line(&mesh.heights));
        let climb = snow - LOWEST_M;
        let natural = dress.style == Style::Natural;
        Land {
            dress,
            origin: city.origin_m(),
            snow,
            climb,
            rock: mountain.filter(|_| !natural).map(|mesh| rock(mesh, climb)),
            loose: mountain.filter(|_| natural).map(|mesh| loose(mesh, climb)),
            town: (natural && !dress.high).then(|| town(city)),
            deep: mesh.and_then(|mesh| deep(city, mesh)),
            water: Areas::water(city),
        }
    }

    /// The colour at a place in linear light, before a texture takes from it.
    fn light(&self, cover: Cover, spot: &Spot) -> Light {
        // a river drawn as a line over its own water is that water
        let cover = match (cover, &self.water) {
            (Cover::Stream, Some(water)) if water.holds(spot.at) => Cover::Water,
            _ => cover,
        };
        match (self.dress.style, self.dress.high) {
            (Style::Model, false) => self.table(cover, spot),
            (Style::Model, true) => self.carved(cover, spot),
            (_, false) => self.city(cover, spot),
            (_, true) => self.mountain(cover, spot),
        }
    }

    /// The colour of a place as the file has it under a texture.
    pub fn colour(&self, cover: Cover, skin: Skin, spot: &Spot) -> Colour {
        let colour = bytes(self.light(cover, spot));
        skin.picture()
            .map_or(colour, |own| lifted(colour, own.layout().lift))
    }

    /// The texture of a triangle by its middle.
    pub fn skin(&self, cover: Cover, spot: &Spot) -> Skin {
        if cover.wet() {
            return Skin::Water;
        }
        if self.dress.style == Style::Model {
            return Skin::Matt;
        }
        Skin::Picture(if self.dress.high {
            let Zones { rock, loose, .. } = self.zones(cover, spot);
            match cover {
                Cover::Bank => Picture::Stones,
                _ if rock > 0.25 => Picture::Rock,
                _ if loose > 0.25 => Picture::Stones,
                Cover::Forest => Picture::Woods,
                _ => Picture::Grass,
            }
        } else {
            match cover {
                Cover::Forest => Picture::Woods,
                Cover::Meadow => Picture::Grass,
                Cover::Land(kind, _) => match rules::land_use(kind).0 {
                    "parking" => Picture::Bays,
                    "plaza" => Picture::Paving,
                    "rock" => Picture::Rock,
                    "scree" => Picture::Stones,
                    name if built(name) => Picture::Yard,
                    "playground" | "sand" | "glacier" => Picture::Gravel,
                    _ => Picture::Grass,
                },
                _ if self.green(spot) > 0.6 => Picture::Grass,
                _ => Picture::Yard,
            }
        })
    }

    // ------------------------------------------------------------ the model look

    /// Of a city: every cover in its one colour, the water by how far out it lies.
    fn table(&self, cover: Cover, spot: &Spot) -> Light {
        let named = |kind: i16| card(model::LAND[land_code(kind)].1);
        let of = |shown: Colour| own(self.dress.light(shown));
        match cover {
            Cover::Land(kind, _) => named(kind),
            Cover::Meadow => of(model::PARK),
            Cover::Forest => of(model::FOREST),
            Cover::Water => self.resin(spot),
            Cover::Stream => card(0x69bcc0),
            Cover::Bare | Cover::Flat | Cover::Bank => of(model::GROUND),
        }
    }

    /// Water as poured resin: light where it is shallow, deep out in the open.
    fn resin(&self, spot: &Spot) -> Light {
        let Some(deep) = &self.deep else {
            return card(0x4aa9b4);
        };
        let out = if spot.shore { 0. } else { deep.at(spot.at) };
        // one less a falling power of e, near enough: 1 - 1 / (1 + x + x^2 / 2)
        let x = out / 9.;
        let shade = mix(
            card(0x6cc4c5),
            card(0x4fb0b9),
            1. - 1. / (1. + x + x * x / 2.),
        );
        mix(shade, card(0x2f8a9e), smooth(25., 130., out))
    }

    /// Of a mountain: rock where it is steep, snow high up, each in one clean colour, the green in soft washes.
    fn carved(&self, cover: Cover, spot: &Spot) -> Light {
        if cover.wet() {
            return if cover == Cover::Stream {
                card(0x69bcc0)
            } else {
                self.resin(spot)
            };
        }
        if cover == Cover::Bank {
            return card(0xcfc5ae);
        }
        let at = [0, 1].map(|k| spot.at[k] + self.origin[k]);
        let tone = 0.5 + 0.75 * (patch(at, 64.) - 0.5) + 0.2 * (patch([at[1], at[0]], 21.) - 0.5);
        let broad = patch(at, 170.);
        let rock = self.rock.as_ref().map_or(-1., |field| field.at(spot.at))
            + (tone - 0.5) * 0.020
            + (patch(at, 38.) - 0.5) * 0.026;
        let high = spot.height - self.climb;
        let up = smooth(1560., 1900., high);
        let mut base = match cover {
            Cover::Forest => mix(card(0x69885a), card(0x5c7b62), up),
            Cover::Land(kind, _) => card(model::LAND[land_code(kind)].1),
            _ => mix(card(0xa9bd84), card(0x98b07f), up),
        };
        if !matches!(cover, Cover::Land(..)) {
            let above = smooth(2060., 2330., high + 60. * (broad - 0.5));
            base = mix(base, card(0xabb189), above);
        }
        base = times(base, 1. + (tone - 0.5) * 0.10 + (broad - 0.5) * 0.12);
        let stone = times(
            mix(card(0x8d867b), card(0x726c63), smooth(0.03, 0.12, rock)),
            1. + (tone - 0.5) * 0.22 + (broad - 0.5) * 0.16,
        );
        let turf = 0.55 * smooth(0.56, 0.70, tone) * (1. - smooth(0.04, 0.10, rock));
        let stone = mix(stone, card(0x7c8064), turf);
        let scrub = smooth(-0.036, -0.002, rock);
        base = mix(
            base,
            times(card(0x8f926c), 1. + (tone - 0.5) * 0.16),
            0.6 * scrub,
        );
        base = mix(base, stone, smooth(-0.012, 0.012, rock));
        let ice = matches!(cover, Cover::Land(kind, _) if rules::land_use(kind).0 == "glacier");
        let over = spot.height - self.snow - 220. - rock * 450. + 60. * (tone - 0.5);
        let snow = smooth(-14., 24., over) * (1. - 0.8 * smooth(0.075, 0.115, rock));
        base = mix(base, card(0xeef0f0), if ice { 1. } else { snow });
        base
    }

    // ------------------------------------------------------------ the natural look

    fn noise(&self, spot: &Spot, size: f64) -> f64 {
        patch([0, 1].map(|k| spot.at[k] + self.origin[k]), size)
    }

    fn grass(&self, spot: &Spot) -> Light {
        let t = 0.5 + (self.noise(spot, 256.) - 0.5) * 0.7 + (self.noise(spot, 34.) - 0.5) * 0.8;
        mix(shows([74, 98, 56]), shows([114, 126, 80]), t.clamp(0., 1.))
    }

    /// How green the bare ground of a city is: where no houses stand it is a lawn, and among them where a lot leaves
    /// room for one.
    fn green(&self, spot: &Spot) -> f64 {
        let town = self.town.as_ref().map_or(0.2, |field| field.at(spot.at));
        let lot = smooth(0.60, 0.74, self.noise(spot, 42.)) * (1. - 0.6 * smooth(0.34, 0.60, town));
        lot.max(smooth(
            0.10,
            0.03,
            town + (self.noise(spot, 256.) - 0.5) * 0.06,
        ))
    }

    /// The yards behind the houses, from pale slabs to asphalt to gravel.
    fn yard(&self, spot: &Spot) -> Light {
        let lot = self.noise(spot, 42.);
        let yard = mix(
            shows([153, 152, 149]),
            shows([135, 137, 138]),
            smooth(0.20, 0.32, lot),
        );
        // (between houses less light comes down than on a street)
        times(
            mix(yard, shows([143, 138, 128]), smooth(0.42, 0.56, lot)),
            0.76,
        )
    }

    fn water(&self, spot: &Spot) -> Light {
        let out = match &self.deep {
            Some(deep) if !spot.shore => deep.at(spot.at),
            Some(_) => 0.,
            None => 60.,
        };
        if self.dress.high {
            let shallow = 1. - smooth(0., 45., out);
            // (with some of the sky in it, for a program without one shows none)
            let body = mix(
                shows([22, 74, 84]),
                shows([102, 136, 118]),
                0.35 + 0.5 * shallow,
            );
            return mix(body, shows([88, 168, 190]), 0.45);
        }
        let deep = mix(
            shows([22, 52, 68]),
            shows([32, 70, 82]),
            self.noise(spot, 256.),
        );
        let body = mix(shows([60, 88, 86]), deep, smooth(0., 30., out));
        mix(body, shows([108, 150, 196]), 0.24)
    }

    fn city(&self, cover: Cover, spot: &Spot) -> Light {
        match cover {
            Cover::Water => self.water(spot),
            Cover::Stream => mix(shows([48, 78, 80]), shows([108, 150, 196]), 0.2),
            Cover::Meadow => self.grass(spot),
            Cover::Forest => times(mix(shows([42, 68, 38]), shows([86, 104, 58]), 0.35), 0.9),
            Cover::Land(kind, _) => {
                let (name, colour, is_built) = natural::LAND[land_code(kind)];
                let shown = shows(colour.map(i32::from));
                let of = shows([146, 144, 138]);
                if is_built {
                    let yard = self.yard(spot);
                    let own = [0, 1, 2].map(|k| yard[k] * shown[k] / of[k]);
                    return mix(own, self.grass(spot), 0.85 * self.green(spot));
                }
                let worn = 0.86 + 0.18 * self.noise(spot, 34.) + 0.12 * self.noise(spot, 256.);
                times(shown, if name == "parking" { 1. } else { worn })
            }
            Cover::Bare | Cover::Flat | Cover::Bank => {
                mix(self.yard(spot), self.grass(spot), 0.85 * self.green(spot))
            }
        }
    }

    /// What of a mountain is rock, loose rock, scrub and snow, each from 0 to 1.
    fn zones(&self, cover: Cover, spot: &Spot) -> Zones {
        let [coarse, grain, middle, broad] =
            [256., 32., 17., 128.].map(|size| self.noise(spot, size));
        let variation = (coarse - 0.5) * 0.65 + (grain - 0.5) * 0.28;
        let slope = 1. - spot.normal[2];
        let wood = cover == Cover::Forest;
        let (from, to) = if wood { (0.25, 0.45) } else { (0.15, 0.40) };
        let h = spot.height + variation * 390.;
        let climbed = h - self.climb;
        let steep = smooth(from, to, slope + variation * 0.15).max(smooth(2280., 2650., climbed));
        let edge = 1. - (2. * steep - 1.).abs();
        let grown = steep + ((middle - 0.5) * 0.75 + (broad - 0.5) * 0.5) * edge;
        let rocky = if wood { 0.36 } else { 0.275 };
        let barren = smooth(2230., 2620., climbed);
        let lies = self.loose.as_ref().map_or(0., |field| field.at(spot.at));
        let ragged = lies
            + (middle - 0.5) * 0.42
            + (grain - 0.5) * 0.16
            + 0.60 * barren * smooth(0.035, 0.13, slope);
        Zones {
            variation,
            high: smooth(1850., 2490., climbed),
            scrub: smooth(-0.17, 0.17, grown - 0.24 + (middle - 0.5) * 0.3),
            loose: smooth(0.40, 0.58, ragged),
            rock: smooth(-0.035, 0.035, slope - rocky + (middle - 0.5) * 0.24)
                * smooth(0.24, 0.36, grown),
            barren,
            // (the way to the south, on which snow melts, is less north)
            snow: smooth(
                self.snow,
                self.snow + 400.,
                h - slope * 1500. + spot.normal[1] * 180.,
            ),
        }
    }

    fn mountain(&self, cover: Cover, spot: &Spot) -> Light {
        if cover.wet() {
            return self.water(spot);
        }
        if cover == Cover::Bank {
            return times(shows([158, 154, 144]), 0.86 + 0.28 * self.noise(spot, 17.));
        }
        let zones = self.zones(cover, spot);
        let v = zones.variation;
        let meadow = mix([0.200, 0.290, 0.118], [0.42, 0.41, 0.205], 0.4 + v);
        let pine = mix([0.030, 0.090, 0.042], [0.138, 0.232, 0.084], 0.46 + v);
        let stone = mix([0.112, 0.122, 0.145], [0.372, 0.348, 0.312], 0.47 + v);
        let mut base = match cover {
            Cover::Forest => times(pine, 0.52),
            Cover::Land(kind, _) => {
                let (.., colour, _) = natural::LAND[land_code(kind)];
                shows(colour.map(i32::from))
            }
            _ => times(meadow, 0.62),
        };
        base = mix(base, [0.25, 0.25, 0.15], zones.high * 0.66);
        let scrub = [0.10, 0.115, 0.058];
        let loose = times(mix(stone, [0.43, 0.418, 0.395], 0.72), 0.95);
        let thin = [0, 1, 2].map(|k| loose[k] * [0.62, 0.64, 0.52][k]);
        base = mix(base, mix(scrub, thin, 0.68 * zones.barren), zones.scrub);
        base = mix(base, loose, zones.loose);
        base = mix(base, mix(stone, [0.262, 0.250, 0.228], 0.5), zones.rock);
        mix(base, [0.78, 0.85, 0.91], zones.snow)
    }
}

struct Zones {
    variation: f64,
    high: f64,
    scrub: f64,
    loose: f64,
    rock: f64,
    barren: f64,
    snow: f64,
}

fn land_code(kind: i16) -> usize {
    usize::try_from(kind)
        .ok()
        .filter(|k| *k < natural::LAND.len())
        .unwrap_or(0)
}
fn built(name: &str) -> bool {
    natural::LAND
        .iter()
        .any(|(own, _, built)| *own == name && *built)
}

/// The slope of a mesh at a node: 1 less how far its normal rises.
fn steepness(mesh: &Mesh, i: usize, j: usize) -> f64 {
    let [nx, ny] = mesh.points;
    let h = |i: usize, j: usize| f64::from(mesh.heights[j * nx + i]);
    let east = h((i + 1).min(nx - 1), j) - h(i.saturating_sub(1), j);
    let north = h(i, (j + 1).min(ny - 1)) - h(i, j.saturating_sub(1));
    let [e, n] = [east, north].map(|v| v / (2. * mesh.step));
    1. - 1. / (e * e + n * n + 1.).sqrt()
}

/// Where the ground is bare rock (`rockPixels` of `model-fields.js`): steep ground, the sooner the higher it lies and the more it
/// stands out as a ridge.
fn rock(mesh: &Mesh, climb: f64) -> Field {
    let [nx, ny] = mesh.points;
    let nodes = || (0..ny).flat_map(move |j| (0..nx).map(move |i| (i, j)));
    let mut steep: Vec<f32> = nodes().map(|(i, j)| steepness(mesh, i, j) as f32).collect();
    let around = |metres: f64| ((metres / mesh.step).round() as usize).max(1);
    let mut mean = mesh.heights.clone();
    blur(&mut mean, mesh.points, around(130.), 2);
    blur(&mut steep, mesh.points, around(50.), 2);
    for (k, v) in steep.iter_mut().enumerate() {
        let h = f64::from(mesh.heights[k]);
        let ridge = h - f64::from(mean[k]);
        let more = ((h - climb - 1950.) * 0.00008).clamp(-0.05, 0.05)
            + (ridge * 0.0012).clamp(-0.03, 0.03)
            - 0.245;
        *v = (f64::from(*v) + more) as f32;
    }
    blur(&mut steep, mesh.points, 1, 1);
    Field {
        corner: mesh.corner,
        step: mesh.step,
        size: mesh.points,
        values: steep,
    }
}

/// Where loose rock lies (`loosePixels` of `natural.js`): it falls from what is too steep to hold it, goes down by the steepest ways
/// and comes to rest where the slope is no steeper than it lies.
fn loose(mesh: &Mesh, climb: f64) -> Field {
    let [nx, ny] = mesh.points;
    let mut order: Vec<usize> = (0..mesh.heights.len()).collect();
    order.sort_by(|a, b| mesh.heights[*b].total_cmp(&mesh.heights[*a]).then(a.cmp(b)));
    let mut load = vec![0f64; order.len()];
    let mut values = vec![0f32; order.len()];
    for k in order {
        let (i, j) = (k % nx, k / nx);
        let own = f64::from(mesh.heights[k]);
        // back from how far the normal rises to how steep it is
        let rises = 1. - steepness(mesh, i, j);
        let steep = (1. / (rises * rises) - 1.).max(0.).sqrt();
        let all = load[k] + smooth(0.95, 1.5, steep);
        if all < 1e-3 {
            continue;
        }
        let lies = smooth(0.34, 0.56, steep) * (1. - smooth(0.98, 1.3, steep));
        let bare = 0.05 + 0.50 * smooth(1750., 2350., own - climb);
        let x = all * lies * bare;
        values[k] = (1. - 1. / (1. + x + x * x / 2. + x * x * x / 6.)) as f32;
        let goes = all * 0.965 * smooth(0.18, 0.60, steep);
        if goes < 1e-3 {
            continue;
        }
        let mut share = [0f64; 9];
        for (n, share) in share.iter_mut().enumerate() {
            let (di, dj) = (n as i64 % 3 - 1, n as i64 / 3 - 1);
            let (a, b) = (i as i64 + di, j as i64 + dj);
            let inside = a >= 0 && b >= 0 && a < nx as i64 && b < ny as i64;
            if n == 4 || !inside {
                continue;
            }
            let far = ((di * di + dj * dj) as f64).sqrt();
            let drop = (own - f64::from(mesh.heights[b as usize * nx + a as usize])) / far;
            if drop > 0. {
                // to the power of 1.75
                *share = drop * drop.sqrt() * drop.sqrt().sqrt();
            }
        }
        let sum: f64 = share.iter().sum();
        for (n, share) in share.iter().enumerate().filter(|(_, share)| **share > 0.) {
            let at = (j + n / 3 - 1) * nx + (i + n % 3) - 1;
            load[at] += goes * share / sum;
        }
    }
    Field {
        corner: mesh.corner,
        step: mesh.step,
        size: mesh.points,
        values,
    }
}

/// The share of the ground that houses cover, evened out over some hundred metres.
fn town(city: &City) -> Field {
    const STEP_M: f64 = 40.;
    let [west, south, east, north] = city.extent;
    let size = [east - west, north - south].map(|v| (v / STEP_M).ceil() as usize + 1);
    let mut values = vec![0f32; size[0] * size[1]];
    for row in city.layer("buildings") {
        let Some(first) = row.parts.first().filter(|part| !part.pts.is_empty()) else {
            continue;
        };
        let ring: Vec<[f64; 2]> = first.pts.iter().map(|q| city.at(*q)).collect();
        let n = ring.len() as f64;
        let middle = [0, 1].map(|k| ring.iter().map(|p| p[k]).sum::<f64>() / n);
        let area = crate::outline::twice_area(&ring).abs() / 2.;
        let at = |k: usize| {
            let from = [west, south][k];
            (((middle[k] - from) / STEP_M).round().max(0.) as usize).min(size[k] - 1)
        };
        values[at(1) * size[0] + at(0)] += (area / (STEP_M * STEP_M)) as f32;
    }
    blur(&mut values, size, 2, 2);
    Field {
        corner: [west, south],
        step: STEP_M,
        size,
        values,
    }
}

/// How far out in the water the nodes of a mesh lie; none where there is none.
fn deep(city: &City, mesh: &Mesh) -> Option<Field> {
    let water = Areas::water(city)?;
    let [nx, ny] = mesh.points;
    let at = |k: usize| {
        [
            mesh.corner[0] + (k % nx) as f64 * mesh.step,
            mesh.corner[1] + (k / nx) as f64 * mesh.step,
        ]
    };
    let mut values: Vec<f32> = (0..nx * ny)
        .map(|k| {
            if water.holds(at(k)) {
                f32::INFINITY
            } else {
                0.
            }
        })
        .collect();
    let (one, askew) = (mesh.step as f32, (mesh.step * 1.4) as f32);
    // from the south-west to the north-east and back: the least way to a node on land
    let mut pass = |back: bool| {
        for n in 0..nx * ny {
            let k = if back { nx * ny - 1 - n } else { n };
            let (i, j) = (k % nx, k / nx);
            let near = [
                (-1i64, 0i64, one),
                (0, -1, one),
                (-1, -1, askew),
                (1, -1, askew),
            ];
            for (di, dj, far) in near {
                let (di, dj) = if back { (-di, -dj) } else { (di, dj) };
                let (a, b) = (i as i64 + di, j as i64 + dj);
                if a >= 0 && b >= 0 && a < nx as i64 && b < ny as i64 {
                    let other = values[b as usize * nx + a as usize] + far;
                    values[k] = values[k].min(other);
                }
            }
        }
    };
    pass(false);
    pass(true);
    // the shore lies about half a step before the first node in the water
    for v in &mut values {
        *v = if v.is_finite() {
            (*v - one / 2.).max(0.)
        } else {
            500.
        };
    }
    Some(Field {
        corner: mesh.corner,
        step: mesh.step,
        size: mesh.points,
        values,
    })
}

/// The slope of a mesh at a place: east, north, up.
pub(crate) fn normal(mesh: &Mesh, [x, y]: [f64; 2]) -> [f64; 3] {
    let [nx, ny] = mesh.points;
    if nx < 2 || ny < 2 {
        return [0., 0., 1.];
    }
    let at = |i: usize, j: usize| {
        let h = |i: usize, j: usize| f64::from(mesh.heights[j * nx + i]);
        let east = h((i + 1).min(nx - 1), j) - h(i.saturating_sub(1), j);
        let north = h(i, (j + 1).min(ny - 1)) - h(i, j.saturating_sub(1));
        [east, north].map(|v| -v / (2. * mesh.step))
    };
    let place = |k: usize, v: f64, n: usize| {
        let g = ((v - mesh.corner[k]) / mesh.step).clamp(0., (n - 1) as f64);
        let i = (g as usize).min(n - 2);
        (i, g - i as f64)
    };
    let ((i, fx), (j, fy)) = (place(0, x, nx), place(1, y, ny));
    let corners = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
    let [e, n] = [0, 1].map(|k| over_triangle(corners.map(|c| c[k]), [fx, fy]));
    let long = (e * e + n * n + 1.).sqrt();
    [e / long, n / long, 1. / long]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_blur_keeps_the_mean() {
        let mut values = vec![0f32; 81];
        values[40] = 81.;
        blur(&mut values, [9, 9], 1, 2);
        assert!((values.iter().sum::<f32>() - 81.).abs() < 1e-3);
        assert!(values[40] < 20.);
    }

    #[test]
    fn the_snow_line_of_low_land_is_the_lowest() {
        assert_eq!(snow_line(&[10., 2000.]), LOWEST_M);
        assert_eq!(snow_line(&[3000.; 10]), 3010.);
    }
}
