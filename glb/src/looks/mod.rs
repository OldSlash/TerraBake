//! The looks of the viewer that a file can have besides the plain one: how each thing is painted, by which texture and in
//! which colour. The shapes are those of the plain look (`rules`); what differs is told here.
//!
//! A colour of a look is written as the viewer has it, as it shows, and becomes linear light as its shaders make it. A
//! program multiplies it with the texture, whose own light the colour makes good (`Layout::lift`).
use crate::{
    mesh::Paint,
    rules::{self, Colour, Way},
};
use anyhow::{Result, bail};

pub mod fronts;
pub mod houses;
pub mod land;
pub mod pictures;
pub mod trees;

use pictures::Picture;

/// The look of a file.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Style {
    /// One flat colour a surface.
    #[default]
    Plain,
    /// Daylight on windows, asphalt, rock and foliage.
    Natural,
    /// An architectural model of card and wood.
    Model,
}

impl Style {
    pub const ALL: [Style; 3] = [Style::Plain, Style::Natural, Style::Model];

    /// The name the viewer's address has for it.
    pub fn name(self) -> &'static str {
        match self {
            Style::Plain => "plain",
            Style::Natural => "natural",
            Style::Model => "model",
        }
    }

    /// The look of a name.
    ///
    /// # Errors
    ///
    /// For a name that is none.
    pub fn named(name: &str) -> Result<Style> {
        match Style::ALL.into_iter().find(|style| style.name() == name) {
            Some(style) => Ok(style),
            None => bail!("no look is called {name:?}: there are plain, natural and model"),
        }
    }
}

/// What a surface is like beside its colour.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Skin {
    /// As the plain look has it.
    #[default]
    Plain,
    /// Lit and rough, without a texture.
    Matt,
    /// Smooth.
    Water,
    Picture(Picture),
}

impl Skin {
    pub fn picture(self) -> Option<Picture> {
        match self {
            Skin::Picture(picture) => Some(picture),
            _ => None,
        }
    }
}

/// The fifth root of a number from 0 to 1, by whole steps of multiplying and dividing, so that it is the same on every
/// system.
fn fifth_root(v: f64) -> f64 {
    if v <= 0. {
        return 0.;
    }
    // from above it comes down to the root and stays there
    let mut root = 1f64.max(v);
    loop {
        let next = (4. * root + v / (root * root * root * root)) / 5.;
        if next >= root {
            return root;
        }
        root = next;
    }
}

/// A byte of a colour as it shows as linear light, as screens have it (`linear` of `model-paint.js`).
pub fn linear(v: u8) -> u8 {
    let c = f64::from(v) / 255.;
    let light = if c <= 0.04045 {
        c / 12.92
    } else {
        let c = (c + 0.055) / 1.055;
        let root = fifth_root(c);
        c * c * root * root
    };
    (255. * light + 0.5) as u8
}

/// The same as the shaders of the natural look do it: to the power of 2.2.
pub fn daylight(v: f64) -> f64 {
    let c = (v / 255.).clamp(0., 1.);
    c * c * fifth_root(c)
}

/// Linear light as bytes.
pub fn bytes(light: [f64; 3]) -> Colour {
    light.map(|v| (255. * v.clamp(0., 1.) + 0.5) as u8)
}

/// A colour that a texture is to give back.
pub fn lifted(colour: Colour, by: f64) -> Colour {
    colour.map(|v| (f64::from(v) * by + 0.5).min(255.) as u8)
}

const fn hex(v: u32) -> Colour {
    [(v >> 16) as u8, (v >> 8) as u8, v as u8]
}

/// The colours of the natural look: roads by their class, those of mountains, rail, the boards of a walk, the faces beside
/// a road (`natural.js`).
pub mod natural {
    use super::Colour;
    pub const ROADS: [(&str, Colour); 17] = [
        ("motorway", [84, 87, 93]),
        ("trunk", [87, 90, 95]),
        ("primary", [91, 93, 97]),
        ("secondary", [96, 98, 101]),
        ("tertiary", [102, 103, 105]),
        ("residential", [112, 112, 112]),
        ("unclassified", [112, 112, 112]),
        ("living_street", [124, 122, 119]),
        ("service", [126, 124, 121]),
        ("pedestrian", [156, 152, 144]),
        ("track", [134, 124, 104]),
        ("cycleway", [134, 124, 116]),
        ("footway", [140, 138, 126]),
        ("steps", [142, 139, 131]),
        ("path", [136, 128, 106]),
        ("bridleway", [130, 121, 98]),
        ("unknown", [122, 121, 118]),
    ];
    pub const TRAILS: [(&str, Colour); 7] = [
        ("track", [112, 102, 86]),
        ("cycleway", [114, 105, 90]),
        ("footway", [114, 105, 89]),
        ("steps", [112, 104, 90]),
        ("path", [109, 99, 82]),
        ("bridleway", [108, 97, 80]),
        ("pedestrian", [130, 122, 108]),
    ];
    pub const BOARDS: Colour = [106, 96, 82];
    pub const RAIL: Colour = [106, 99, 92];
    pub const FACE: Colour = [132, 129, 122];
    /// The roads whose lanes are painted.
    pub const MARKED: [&str; 5] = ["motorway", "trunk", "primary", "secondary", "tertiary"];
    /// The kinds of land use in the order of their codes, and whether a kind is built on.
    pub const LAND: [(&str, Colour, bool); 24] = [
        ("other", [146, 144, 138], true),
        ("residential", [148, 144, 135], true),
        ("commercial", [154, 154, 153], true),
        ("industrial", [137, 140, 143], true),
        ("education", [156, 149, 128], true),
        ("medical", [158, 156, 151], true),
        ("religious", [150, 146, 130], true),
        ("cemetery", [122, 132, 106], false),
        ("sport", [98, 126, 82], false),
        ("playground", [172, 157, 126], false),
        ("plaza", [164, 157, 146], false),
        ("parking", [104, 106, 110], false),
        ("construction", [139, 133, 122], true),
        ("garden", [96, 116, 72], false),
        ("transport", [118, 114, 108], true),
        ("military", [136, 142, 112], false),
        ("entertainment", [164, 159, 150], true),
        ("agriculture", [156, 158, 100], false),
        ("shrub", [110, 128, 78], false),
        ("sand", [208, 194, 158], false),
        ("wetland", [112, 130, 92], false),
        ("rock", [132, 129, 124], false),
        ("scree", [164, 160, 152], false),
        ("glacier", [236, 241, 246], false),
    ];
}

/// The colours of the model look by those of the plain one, as the viewer repaints it (`paintTable` of `model-paint.js`);
/// of two for one colour the later holds.
pub mod model {
    use super::{Colour, hex};
    use crate::rules;
    pub const GROUND: Colour = hex(0xb1ac9f);
    pub const FACE: Colour = hex(0xa19c90);
    pub const RAIL: Colour = hex(0x99938a);
    pub const PARK: Colour = hex(0xb1cb88);
    pub const FOREST: Colour = hex(0x74a058);
    const DECK: Colour = hex(0xa2a6a2);
    const DECK_WALK: Colour = hex(0xcfcabd);
    const ROADS: [(&str, u32); 17] = [
        ("motorway", 0x8f9796),
        ("trunk", 0x8f9796),
        ("primary", 0x8f9796),
        ("secondary", 0x949b9a),
        ("tertiary", 0x999f9d),
        ("residential", 0xa0a5a1),
        ("unclassified", 0xa0a5a1),
        ("living_street", 0xa3a7a2),
        ("service", 0xa7a8a0),
        ("pedestrian", 0xc4c0b4),
        ("track", 0xbdb5a0),
        ("cycleway", 0xb8b4a7),
        ("footway", 0xbdb9ac),
        ("steps", 0xb8b3a6),
        ("path", 0xbfb7a2),
        ("bridleway", 0xbfb7a2),
        ("unknown", 0xa7a8a0),
    ];
    pub const LAND: [(&str, u32); 24] = [
        ("other", 0xb0ac9f),
        ("residential", 0xb3ae9f),
        ("commercial", 0xb7afa2),
        ("industrial", 0xa8a8a3),
        ("education", 0xb5ad97),
        ("medical", 0xb8aca3),
        ("religious", 0xb3ae98),
        ("cemetery", 0xa2b18d),
        ("sport", 0x93b683),
        ("playground", 0xb7ae93),
        ("plaza", 0xc6c1b4),
        ("parking", 0x9da19f),
        ("construction", 0xb9b2a1),
        ("garden", 0xa5c086),
        ("transport", 0xa29f97),
        ("military", 0xaba898),
        ("entertainment", 0xb7ab9d),
        ("agriculture", 0xbcc48e),
        ("shrub", 0x97b277),
        ("sand", 0xdccba4),
        ("wetland", 0x9cc09c),
        ("rock", 0xbcae9b),
        ("scree", 0xc7baa5),
        ("glacier", 0xfbf8f1),
    ];
    const REST: [(Colour, u32); 15] = [
        (rules::CONCRETE, 0xb9b4a8),
        (rules::PARAPET, 0xd6d1c5),
        (rules::TRENCH, 0x899290),
        (rules::PORTAL, 0x7f8886),
        (rules::STONE, 0xcfc0a6),
        (rules::CLIFF_COLOUR, 0xb5a288),
        (rules::WORKS[0].1, 0xc4c0b4),
        (rules::WORKS[1].1, 0xd8c6a4),
        (rules::WORKS[2].1, 0xb5b0a4),
        (rules::WORKS[3].1, 0xd5d0c3),
        (rules::CABLES[0].3, 0x8e9594),
        (rules::CABLES[1].3, 0x8e9594),
        (rules::TOWER_COLOUR, 0xa9aeab),
        // the viewer's piers are of the concrete of their deck
        (rules::PIER_COLOUR, 0xb9b4a8),
        (rules::GROUND_COLOUR, 0xb1ac9f),
    ];

    /// The colour of the look, as it shows, for one of the plain look; one without a colour of its own stays as it is.
    pub fn of(plain: Colour) -> Option<Colour> {
        let named = |list: &[(&str, u32)], name: &str| {
            let found = list.iter().find(|(own, _)| *own == name);
            found.or(list.last()).map(|(_, v)| hex(*v))
        };
        let mut out = None;
        let mut put = |from: Colour, to: Option<Colour>| {
            if from == plain && to.is_some() {
                out = to;
            }
        };
        for way in rules::ROADS.iter().chain(&rules::RAILS) {
            let rail = rules::RAILS.contains(way);
            let own = if rail {
                Some(RAIL)
            } else {
                named(&ROADS, way.name)
            };
            put(way.colour, own);
            let deck = if way.light { DECK_WALK } else { DECK };
            put(
                rules::bridge_tint(way.colour),
                Some(if rail { RAIL } else { deck }),
            );
        }
        for (name, colour) in rules::LAND_USE {
            put(colour, named(&LAND, name));
        }
        put(rules::PARK_COLOUR, Some(PARK));
        put(rules::FOREST_COLOUR, Some(FOREST));
        for (from, to) in REST {
            put(from, Some(hex(to)));
        }
        put(rules::FACE_COLOUR, Some(FACE));
        out
    }
}

/// Who runs on a deck or in a trench, by which its sides are painted.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Bearer {
    #[default]
    Road,
    Light,
    Rail,
}

impl Bearer {
    pub fn of(way: &Way, rail: bool) -> Bearer {
        match (rail, way.light) {
            (true, _) => Bearer::Rail,
            (_, true) => Bearer::Light,
            _ => Bearer::Road,
        }
    }
}

/// How the things of a map are painted in its look.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Dress {
    pub style: Style,
    /// A map of mountains.
    pub high: bool,
}

impl Dress {
    pub fn plain(&self) -> bool {
        self.style == Style::Plain
    }

    /// Of a colour that shows so: linear light.
    pub fn light(&self, shown: Colour) -> Colour {
        match self.style {
            Style::Plain => shown,
            Style::Natural => bytes(shown.map(|v| daylight(f64::from(v)))),
            Style::Model => shown.map(linear),
        }
    }

    /// The paint of what the plain look has in this colour. `unlit`: it lies on the ground, which a look lights as all else but
    /// a program that takes the ground apart may want to know.
    pub fn paint(&self, plain: Colour, unlit: bool) -> Paint {
        if self.plain() {
            return Paint {
                colour: plain,
                unlit,
                ..Paint::default()
            };
        }
        let shown = match self.style {
            Style::Model => model::of(plain).unwrap_or(plain),
            _ if plain == rules::FACE_COLOUR => natural::FACE,
            _ => plain,
        };
        self.matt(shown, unlit)
    }

    fn matt(&self, shown: Colour, unlit: bool) -> Paint {
        Paint {
            colour: self.light(shown),
            unlit,
            skin: Skin::Matt,
        }
    }

    /// The same of the sides, the floor and the parapets under who runs there.
    pub fn part(&self, plain: Colour, on: Bearer) -> Paint {
        match (self.style, on) {
            (Style::Natural, Bearer::Rail) => self.matt(natural::RAIL, false),
            (Style::Natural, Bearer::Light) if self.high => self.matt(natural::BOARDS, false),
            // of the tracks of a viaduct only the sides are of their colour: nothing else is seen of them
            (Style::Model, Bearer::Rail) if plain == rules::CONCRETE => {
                self.matt(model::RAIL, false)
            }
            _ => self.paint(plain, false),
        }
    }

    /// The surface of a road or of rails `half` metres to either side of its middle, `plain` its colour in the plain look.
    pub fn way(&self, way: &Way, rail: bool, oneway: bool, half: f64, plain: Paint) -> Paint {
        let shown = match self.style {
            Style::Plain => return plain,
            Style::Model => {
                let own = self.paint(plain.colour, plain.unlit);
                let track = if rail { Some(Picture::ModelRail) } else { None };
                return textured(own, track);
            }
            Style::Natural if rail => natural::RAIL,
            Style::Natural => {
                let named = |list: &[(&str, Colour)]| {
                    let found = list.iter().find(|(name, _)| *name == way.name);
                    found.map(|(_, colour)| *colour)
                };
                let trail = self.high.then(|| named(&natural::TRAILS)).flatten();
                trail.or(named(&natural::ROADS)).unwrap_or([122, 121, 118])
            }
        };
        let marked = natural::MARKED.contains(&way.name);
        let picture = match way.name {
            _ if rail => Picture::Rail,
            "steps" => Picture::Stairs,
            _ if marked && half > 2.75 => lanes(half, oneway),
            _ => Picture::Asphalt,
        };
        textured(self.matt(shown, plain.unlit), Some(picture))
    }

    /// The surface of a crossing, in the colour of its widest road and without lines.
    pub fn crossing(&self, way: &Way, plain: Paint) -> Paint {
        self.way(way, false, false, 0., plain)
    }
}

/// A paint with a texture, whose light its colour makes good.
pub fn textured(paint: Paint, picture: Option<Picture>) -> Paint {
    match picture {
        None => paint,
        Some(picture) => Paint {
            colour: lifted(paint.colour, picture.layout().lift),
            skin: Skin::Picture(picture),
            ..paint
        },
    }
}

/// The same paint without its texture.
pub fn untextured(paint: Paint) -> Paint {
    match paint.skin.picture() {
        None => paint,
        Some(picture) => Paint {
            colour: lifted(paint.colour, 1. / picture.layout().lift),
            skin: Skin::Matt,
            ..paint
        },
    }
}

/// The lane lines of a road (`laid` of `natural-materials.js`).
fn lanes(half: f64, oneway: bool) -> Picture {
    if oneway {
        return match (((2. * half - 1.) / 3.25).floor() as i64).clamp(2, 6) {
            2 => Picture::Oneway2,
            3 => Picture::Oneway3,
            4 => Picture::Oneway4,
            5 => Picture::Oneway5,
            _ => Picture::Oneway6,
        };
    }
    if half <= 5.4 {
        return Picture::Dashed;
    }
    match (((half - 0.5) / 3.25).floor() as i64).clamp(1, 4) {
        1 => Picture::Both2,
        2 => Picture::Both4,
        3 => Picture::Both6,
        _ => Picture::Both8,
    }
}

/// Where in a texture a place of a way lies: `across` it from its right edge (0) to its left one (1), `wide` metres, and
/// `along` it in metres.
pub fn along(picture: Picture, across: f64, wide: f64, along: f64) -> [f32; 2] {
    let (u, v) = match picture {
        Picture::ModelRail => (across, along / 4.),
        Picture::Rail => (across, along / 3.2),
        Picture::Stairs => (across, along / 1.2),
        Picture::Asphalt => (across * wide / 16., along / 16.),
        // two dashes
        _ => (across, along / 20.),
    };
    [u as f32, v as f32]
}

/// Whether a texture lies along a way, and not on the plane.
pub fn runs_along(picture: Picture) -> bool {
    use Picture as P;
    matches!(
        picture,
        P::ModelRail
            | P::Rail
            | P::Stairs
            | P::Asphalt
            | P::Dashed
            | P::Both2
            | P::Both4
            | P::Both6
            | P::Both8
            | P::Oneway2
            | P::Oneway3
            | P::Oneway4
            | P::Oneway5
            | P::Oneway6
    )
}

/// Where in a texture a place on the plane lies, in metres east and north.
pub fn on_plane(picture: Picture, [east, north]: [f64; 2]) -> [f32; 2] {
    let metres = match picture {
        Picture::Grass => 24.,
        Picture::Woods => 96.,
        Picture::Rock => 64.,
        Picture::Stones => 32.,
        _ => 16.,
    };
    [(east / metres) as f32, (-north / metres) as f32]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours_become_light_as_in_the_viewer() {
        // values of the viewer's `linear`
        assert_eq!([0, 10, 128, 200, 255].map(linear), [0, 1, 55, 147, 255]);
        for v in 0..=255u8 {
            let exact = (f64::from(v) / 255.).powf(2.2);
            assert!((daylight(f64::from(v)) - exact).abs() < 1e-12);
        }
    }

    #[test]
    fn names_of_looks() {
        for style in Style::ALL {
            assert_eq!(Style::named(style.name()).unwrap(), style);
        }
        assert!(Style::named("realistic").is_err());
    }

    #[test]
    fn lanes_by_width() {
        assert_eq!(lanes(5., false), Picture::Dashed);
        assert_eq!(lanes(7., false), Picture::Both4);
        assert_eq!(lanes(5., true), Picture::Oneway2);
        assert_eq!(lanes(30., true), Picture::Oneway6);
    }
}
