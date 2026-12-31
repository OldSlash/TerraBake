//! What a house is in a look: the kind of its front, its colours and what its roof carries, from its place, its height
//! and its size, by the rules of the viewer's shaders (`modelHouses` of `model-paint.js`, `naturalHouses` of
//! `natural.js`). They reckon in 32 bits there, and so does this. A test holds both to one another.
use super::Style;
use crate::trees::mix32;
use terrabake_reader::{Q, Row};

type Rgb = [u8; 3];

/// What is known of a house (`factsOf` of `mesh.js`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Facts {
    /// Its first corner in units from the system's origin.
    pub at: [i32; 2],
    /// In decimetres.
    pub height: u32,
    pub kind: u32,
    pub source: u32,
    /// Higher than four times its width.
    pub slim: bool,
    /// How many of 90, 260 and (over) 2200 square metres all its outlines cover.
    pub natural: u32,
    /// How many of 14, 160, 260 and (over) 320, 900 and 1500 the first one covers.
    pub model: u32,
    /// It covers little of the square around it, reaches over 34 m, over 60 m, and is a tower that stands in water.
    pub long: bool,
    pub wide: bool,
    pub wider: bool,
    pub wet: bool,
}

fn double_area(ring: &[Q]) -> f64 {
    let Some(&[x, y]) = ring.first() else {
        return 0.;
    };
    let from = |q: Q| {
        [
            f64::from(q[0]) - f64::from(x),
            f64::from(q[1]) - f64::from(y),
        ]
    };
    let edges = (0..ring.len()).map(|k| (from(ring[k]), from(ring[(k + 1) % ring.len()])));
    edges.map(|(a, b)| a[0] * b[1] - b[0] * a[1]).sum()
}

impl Facts {
    /// `is_wet`: whether a place in units of the file lies in the water, asked for towers alone.
    pub fn of(row: &Row, unit: f64, is_wet: impl Fn([f64; 2]) -> bool) -> Facts {
        const HOLE: i8 = 1;
        let Some(first) = row.parts.first().map(|part| &part.pts[..]) else {
            return Facts::default();
        };
        let square = unit * unit;
        let outer = row.parts.iter().enumerate();
        let outer = outer.filter(|(n, part)| *n == 0 || part.role != HOLE);
        let all: f64 = outer
            .map(|(_, part)| double_area(&part.pts).abs() / 2. * square)
            .sum();
        let area = double_area(first).abs() / 2. * square;
        let at = first[0];
        let far = |q: &Q| {
            let [x, y] = [0, 1].map(|k| f64::from(q[k]) - f64::from(at[k]));
            (x * x + y * y).sqrt()
        };
        let size = first.iter().map(far).fold(0., f64::max) * unit;
        let height = f64::from(row.height) / 10.;
        let count = |list: &[bool]| list.iter().filter(|v| **v).count() as u32;
        let wet = height > 12. && area < 160. && {
            let n = first.len() as f64;
            is_wet([0, 1].map(|k| first.iter().map(|q| f64::from(q[k])).sum::<f64>() / n))
        };
        Facts {
            at,
            height: u32::from(row.height),
            kind: row.kind as u32 & 15,
            source: u32::from(row.source) & 7,
            slim: height > 4. * all.sqrt(),
            natural: count(&[all >= 90., all >= 260., all > 2200.]),
            model: count(&[
                area >= 14.,
                area >= 160.,
                area >= 260.,
                area > 320.,
                area > 900.,
                area > 1500.,
            ]),
            long: area < size * size * 0.06,
            wide: size > 34.,
            wider: size > 60.,
            wet,
        }
    }
}

/// How a house looks. The colours are those the viewer's shader writes: of the model look linear light, of the natural one as
/// they show (`Dress` makes light of them).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Look {
    pub walls: Rgb,
    pub roof: Rgb,
    /// Of the model look the number of the cut of its walls, of the natural one the type.
    pub front: u32,
    /// Of the model look what the roof carries (`ROOF`), of the natural one a number from 0 to 15 drawn by lot.
    pub more: u32,
}

/// The cuts of walls of the model look by their numbers, in the order of `model-buildings.js`: the width of a bay in metres.
pub const CUTS: [(&str, f64); 10] = [
    ("blank", 0.),
    ("house", 3.4),
    ("flats", 3.6),
    ("ribbon", 4.2),
    ("frame", 5.),
    ("civic", 4.6),
    ("hall", 7.5),
    ("piers", 4.4),
    ("bands", 11.),
    ("grid", 6.4),
];
const BLANK: u32 = 0;
const HOUSE: u32 = 1;
const FLATS: u32 = 2;
const RIBBON: u32 = 3;
const FRAME: u32 = 4;
const CIVIC: u32 = 5;
const HALL: u32 = 6;
const PIERS: u32 = 7;
const BANDS: u32 = 8;
const GRID: u32 = 9;

/// What a roof of the model look carries.
pub mod roof {
    pub const PLAIN: u32 = 0;
    /// A low parapet.
    pub const LOW: u32 = 1;
    pub const PANELS: u32 = 2;
    pub const PLANT: u32 = 3;
}

/// The types of the natural look.
pub mod kind {
    pub const HOUSE: u32 = 0;
    pub const CONCRETE: u32 = 1;
    pub const BRICK: u32 = 2;
    pub const GLASS: u32 = 3;
    pub const HALL: u32 = 4;
    pub const RIBBON: u32 = 5;
    pub const STONE: u32 = 6;
}

const fn hex(v: u32) -> Rgb {
    [(v >> 16) as u8, (v >> 8) as u8, v as u8]
}

const WALLS: [Rgb; 11] = [
    hex(0xddd1be),
    hex(0xd9caaf),
    hex(0xe0d8ca),
    hex(0xd2bf9f),
    hex(0xd9c5a9),
    hex(0xc8b492),
    hex(0xc9c6bd),
    hex(0xc6ab8b),
    hex(0xd9d5cc),
    hex(0xcfb79a),
    hex(0xbdb6a6),
];
const ROOFS: [Rgb; 11] = [
    hex(0xfbf6ec),
    hex(0xf8efe0),
    hex(0xfdfaf4),
    hex(0xf3e8d5),
    hex(0xf7ecd9),
    hex(0xeedfc7),
    hex(0xe4e2da),
    hex(0xdecdb2),
    hex(0xf4f2ec),
    hex(0xe9d6bb),
    hex(0xd6d1c4),
];
const CLAY: [Rgb; 5] = [
    hex(0xcda78e),
    hex(0xc39c84),
    hex(0xd2b299),
    hex(0xc4a691),
    hex(0xd6bda3),
];
const SHED: [Rgb; 2] = [hex(0xa4a9a5), hex(0xbfc2ba)];
const SHAFT: [Rgb; 2] = [hex(0xbfb8a9), hex(0xd8d2c4)];
/// Wall and roof of the houses whose use the data state, by their kind.
const BOARDS: [(u32, [Rgb; 2]); 9] = [
    (2, [hex(0xcbb99f), hex(0xe7dcc8)]),
    (2, [hex(0xb9b5a9), hex(0xd8d4c8)]),
    (3, [hex(0xb4b1a6), hex(0xcdccc2)]),
    (3, [hex(0xa8a9a2), hex(0xc2c5bf)]),
    (4, [hex(0xc8b294), hex(0xdac8ab)]),
    (4, [hex(0xd2c4a9), hex(0xd5bc9d)]),
    (5, [hex(0xc3a48b), hex(0xbd9880)]),
    (6, [hex(0xaeb0a8), hex(0xc3c8c4)]),
    (7, [hex(0xb89b78), hex(0xcfb591)]),
];

/// The hash of a building, from its first corner.
fn place_hash([x, y]: [i32; 2]) -> u32 {
    mix32((x as u32).wrapping_mul(73_856_093) ^ (y as u32).wrapping_mul(19_349_663))
}
fn block_seed([x, y]: [i32; 2]) -> u32 {
    mix32((x as u32).wrapping_mul(40503) ^ (y as u32).wrapping_mul(73_856_093))
}
fn unit_of(h: u32) -> f32 {
    (h >> 8) as f32 / 16_777_216.
}
fn bytes(colour: [f32; 3]) -> Rgb {
    colour.map(|v| (v.min(255.) + 0.5) as u8)
}

/// A house of the model look.
pub fn model(facts: &Facts) -> Look {
    let Facts {
        height,
        kind,
        model: area,
        ..
    } = *facts;
    let (hash, seed) = (place_hash(facts.at), block_seed(facts.at));
    let linear = |c: Rgb| c.map(|v| f32::from(super::linear(v)));
    let shaft = area < 2 && height > if facts.wet { 120 } else { 700 };
    let narrow = shaft || facts.long;
    let tone = 0.95 + 0.05 * (hash >> 24 & 15) as f32 / 15.;
    let toned = |c: Rgb| linear(c).map(|v| v * tone);
    let mut n = hash % WALLS.len() as u32;
    if height > 600 {
        n %= 3;
    }
    let mut walls = toned(WALLS[n as usize]);
    let mut roof = ROOFS[n as usize];
    let clay = match height {
        _ if facts.wide => 0.,
        0..120 => 0.24,
        120..250 => 0.1,
        250..450 => 0.03,
        _ => 0.,
    };
    if ((hash >> 8 & 1023) as f32) / 1024. < clay {
        roof = CLAY[((hash >> 20) % CLAY.len() as u32) as usize];
    }
    let mut roof = toned(roof);
    let own = || BOARDS.iter().filter(|(of, _)| *of == kind);
    let count = own().count() as u32;
    if count > 0
        && height < 450
        && hash >> 5 & 1 == 1
        && let Some((_, [wall, top])) = own().nth(((hash >> 6) % count) as usize)
    {
        let (wall, top) = (*wall, *top);
        (walls, roof) = (toned(wall), toned(top));
    }
    if height < 140 && facts.wider && facts.long {
        (walls, roof) = (linear(SHED[0]), linear(SHED[1]));
    }
    if shaft {
        (walls, roof) = (linear(SHAFT[0]), linear(SHAFT[1]));
    }
    let more = if narrow || height < 26 {
        roof::PLAIN
    } else if area < 4 {
        roof::LOW
    } else if seed >> 4 & 3 != 0 && height > 90 {
        roof::PLANT
    } else {
        roof::PANELS
    };
    let one = |four: [u32; 4]| four[(seed & 3) as usize];
    let front = if narrow || height < 26 || area == 0 || kind == 8 || kind == 5 {
        BLANK
    } else if height > 450 {
        one([PIERS, BANDS, GRID, FRAME])
    } else if matches!(kind, 3 | 6 | 7) {
        HALL
    } else if kind == 4 {
        CIVIC
    } else if kind == 2 || height > 260 || area > 4 {
        if height < 90 && area == 6 {
            HALL
        } else {
            one([RIBBON, FRAME, FLATS, CIVIC])
        }
    } else if height < 110 && area < 3 {
        HOUSE
    } else {
        one([FLATS, FLATS, HOUSE, FRAME])
    };
    Look {
        walls: bytes(walls),
        roof: bytes(roof),
        front,
        more,
    }
}

const RENDER: [Rgb; 8] = [
    [220, 212, 197],
    [226, 221, 210],
    [204, 188, 163],
    [213, 201, 181],
    [190, 180, 167],
    [210, 192, 164],
    [194, 200, 204],
    [200, 176, 156],
];
const CONCRETE: [Rgb; 7] = [
    [182, 176, 166],
    [204, 198, 186],
    [156, 156, 154],
    [212, 202, 184],
    [174, 158, 136],
    [194, 176, 148],
    [148, 150, 152],
];
const BRICK: [Rgb; 5] = [
    [150, 104, 86],
    [166, 122, 100],
    [130, 90, 76],
    [176, 140, 114],
    [146, 116, 100],
];
const GLASS: [Rgb; 7] = [
    [92, 118, 140],
    [134, 152, 164],
    [98, 124, 122],
    [124, 112, 96],
    [74, 86, 100],
    [108, 136, 152],
    [106, 120, 130],
];
const METAL: [Rgb; 4] = [
    [186, 190, 190],
    [168, 178, 184],
    [196, 190, 176],
    [156, 170, 176],
];
const STONE: [Rgb; 3] = [[172, 160, 138], [160, 148, 130], [182, 172, 150]];
const FLAT_ROOFS: [Rgb; 8] = [
    [128, 130, 130],
    [106, 112, 118],
    [140, 139, 135],
    [156, 155, 150],
    [98, 104, 112],
    [132, 126, 117],
    [118, 118, 116],
    [116, 121, 114],
];
const HOUSE_ROOFS: [Rgb; 9] = [
    [82, 86, 94],
    [108, 88, 78],
    [118, 102, 92],
    [80, 90, 104],
    [100, 100, 100],
    [122, 92, 78],
    [112, 107, 101],
    [90, 99, 109],
    [70, 76, 86],
];
const METAL_ROOFS: [Rgb; 4] = [
    [146, 152, 154],
    [126, 136, 142],
    [150, 145, 134],
    [112, 128, 136],
];
const LODGE: [Rgb; 5] = [
    [110, 98, 85],
    [132, 121, 105],
    [96, 86, 77],
    [140, 132, 119],
    [120, 110, 97],
];
const LODGE_ROOFS: [Rgb; 5] = [
    [78, 66, 61],
    [66, 70, 70],
    [60, 71, 65],
    [74, 69, 65],
    [83, 70, 63],
];

/// A smooth value over the plane, one step per 900 m.
fn region(at: [i32; 2], unit: f64) -> f32 {
    let step = (900. / unit + 0.5).floor() as i32;
    let cell = at.map(|v| v.div_euclid(step));
    let f = [0, 1].map(|k| (at[k] - cell[k] * step) as f32 / step as f32);
    let f = f.map(|v| v * v * (3. - 2. * v));
    let [x, y] = [cell[0] + 7919, cell[1] - 104_729];
    let own = |i: i32, j: i32| unit_of(place_hash([x + i, y + j]));
    let mix = |a: f32, b: f32, t: f32| a * (1. - t) + b * t;
    mix(
        mix(own(0, 0), own(1, 0), f[0]),
        mix(own(0, 1), own(1, 1), f[0]),
        f[1],
    )
}

/// A house of the natural look; `high`: on a map of mountains.
pub fn natural(facts: &Facts, high: bool, unit: f64) -> Look {
    let Facts {
        height,
        natural: area,
        ..
    } = *facts;
    let hash = place_hash(facts.at);
    let quarter = region(facts.at, unit);
    let a = unit_of(mix32(hash ^ 0x9e37_79b9));
    let b = unit_of(mix32(hash ^ 0x7f4a_7c15));
    let floors = facts.source == 2;
    let mut front = if !floors && area == 0 && facts.slim {
        kind::STONE
    } else if height >= 600 {
        match a {
            _ if a < 0.55 => kind::GLASS,
            _ if a < 0.8 => kind::RIBBON,
            _ => kind::CONCRETE,
        }
    } else if height >= 300 {
        match a {
            _ if a < 0.24 => kind::GLASS,
            _ if a < 0.5 => kind::RIBBON,
            _ if a < 0.62 + 0.25 * quarter => kind::BRICK,
            _ => kind::CONCRETE,
        }
    } else if area == 3 && height < 160 {
        if a < 0.75 { kind::HALL } else { kind::CONCRETE }
    } else if area < 2 && height < 110 {
        kind::HOUSE
    } else {
        match a {
            _ if a < 0.04 + 0.36 * quarter * quarter => kind::BRICK,
            _ if a < 0.86 => kind::CONCRETE,
            _ => kind::RIBBON,
        }
    };
    let (walls, roofs): (&[Rgb], &[Rgb]);
    if high {
        if front != kind::STONE {
            front = if area < 2 {
                kind::HOUSE
            } else {
                kind::CONCRETE
            };
        }
        (walls, roofs) = if front == kind::STONE {
            (&STONE[..], &STONE[..])
        } else {
            (&LODGE[..], &LODGE_ROOFS[..])
        };
    } else {
        walls = match front {
            kind::HOUSE if a < 0.03 + 0.3 * quarter * quarter => &BRICK,
            kind::HOUSE => &RENDER,
            kind::CONCRETE if b < 0.4 => &RENDER,
            kind::BRICK => &BRICK,
            kind::GLASS => &GLASS,
            kind::HALL if b < 0.5 => &METAL,
            kind::STONE => &STONE,
            _ => &CONCRETE,
        };
        roofs = match front {
            kind::HOUSE => &HOUSE_ROOFS,
            kind::HALL => &METAL_ROOFS,
            kind::STONE => &STONE,
            _ => &FLAT_ROOFS,
        };
    }
    let pick = |list: &[Rgb], h: u32| {
        let n = (unit_of(mix32(h)) * list.len() as f32) as usize;
        list[n.min(list.len() - 1)]
    };
    // a street's houses are of an age: the district sets how light and how warm they are
    let tone = 0.90 + 0.12 * unit_of(mix32(hash ^ 0x2545_f491)) + 0.12 * (quarter - 0.5);
    let warm = 0.07 * (0.5 - (2. * quarter - 1.).abs());
    let toned = |c: Rgb| {
        let by = [1. + warm, 1., 1. - warm];
        bytes([0, 1, 2].map(|k| f32::from(c[k]) * (tone * by[k])))
    };
    Look {
        walls: toned(pick(walls, hash ^ 0x94d0_49bb)),
        roof: toned(pick(roofs, hash ^ 0x1b87_3593)),
        front,
        more: hash >> 28,
    }
}

/// A house in a look; `None` in the plain one, which has no kinds.
pub fn look(style: Style, facts: &Facts, high: bool, unit: f64) -> Option<Look> {
    match style {
        Style::Plain => None,
        Style::Model => Some(model(facts)),
        Style::Natural => Some(natural(facts, high, unit)),
    }
}
