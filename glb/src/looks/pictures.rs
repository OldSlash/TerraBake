//! The textures of the looks. `viewer/tools/glb-textures.mjs` makes them from the viewer's own patterns; the crate holds
//! them as they are, and `layout.json` beside them tells what lies where in each.
use serde_json::Value;
use std::{collections::HashMap, sync::OnceLock};

macro_rules! pictures {
    ($($name:ident = $file:literal),* $(,)?) => {
        /// A texture, by what it shows.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub enum Picture { $($name),* }
        impl Picture {
            pub const ALL: &[Picture] = &[$(Picture::$name),*];
            /// Its name in the file and in `layout.json`.
            pub fn name(self) -> &'static str {
                match self { $(Picture::$name => $file),* }
            }
            /// The PNG file.
            pub fn file(self) -> &'static [u8] {
                match self { $(Picture::$name => include_bytes!(concat!("../../textures/", $file, ".png"))),* }
            }
        }
    };
}

pictures! {
    ModelHouse = "model-house",
    ModelFlats = "model-flats",
    ModelRibbon = "model-ribbon",
    ModelFrame = "model-frame",
    ModelCivic = "model-civic",
    ModelHall = "model-hall",
    ModelPiers = "model-piers",
    ModelBands = "model-bands",
    ModelGrid = "model-grid",
    ModelSeams = "model-seams",
    ModelPanels = "model-panels",
    ModelPlant = "model-plant",
    ModelRail = "model-rail",
    House = "natural-house",
    Flats = "natural-flats",
    Offices = "natural-offices",
    Brick = "natural-brick",
    Glass = "natural-glass",
    Hall = "natural-hall",
    Ribbon = "natural-ribbon",
    Membrane = "natural-membrane",
    Gravel = "natural-gravel",
    Sheet = "natural-sheet",
    Dashed = "natural-dashed",
    Both2 = "natural-both-2",
    Both4 = "natural-both-4",
    Both6 = "natural-both-6",
    Both8 = "natural-both-8",
    Oneway2 = "natural-oneway-2",
    Oneway3 = "natural-oneway-3",
    Oneway4 = "natural-oneway-4",
    Oneway5 = "natural-oneway-5",
    Oneway6 = "natural-oneway-6",
    Rail = "natural-rail",
    Stairs = "natural-stairs",
    Asphalt = "natural-asphalt",
    Yard = "natural-yard",
    Paving = "natural-paving",
    Grass = "natural-grass",
    Woods = "natural-woods",
    Rock = "natural-rock",
    Stones = "natural-stones",
    Bays = "natural-bays",
    Bough = "natural-bough",
    Spray = "natural-spray",
}

/// What lies in a picture.
#[derive(Clone, Debug)]
pub struct Layout {
    /// What a colour is multiplied with so that the picture gives it back on the whole.
    pub lift: f64,
    /// Of a front: where it is white, how much of the picture a metre up the wall takes, its walls by their
    /// storeys, and the bays of its width.
    pub white: f64,
    pub metre: f64,
    pub walls: Vec<Wall>,
    pub strips: Vec<Strip>,
    pub bays: f64,
    /// The heights of the ground floor and of a storey in metres, of a front of the model look.
    pub ground: f64,
    pub storey: f64,
}

/// A wall in a front: how many storeys it has, how high it reaches, and where in the picture its foot lies.
#[derive(Clone, Debug)]
pub struct Wall {
    pub kind: String,
    pub storeys: usize,
    pub metres: f64,
    pub foot: f64,
}

/// A roof in a front, from the eave toward the sun to the other one.
#[derive(Clone, Copy, Debug)]
pub struct Strip {
    pub from: f64,
    pub to: f64,
    pub lift: f64,
}

impl Layout {
    fn read(entry: &Value) -> Layout {
        let number = |of: &Value, key: &str| of[key].as_f64().unwrap_or(0.);
        let list = |key: &str| entry[key].as_array().into_iter().flatten();
        Layout {
            lift: number(entry, "lift"),
            white: number(entry, "white"),
            metre: number(entry, "metre"),
            walls: list("walls")
                .map(|wall| Wall {
                    kind: wall["kind"].as_str().unwrap_or_default().to_owned(),
                    storeys: number(wall, "storeys") as usize,
                    metres: number(wall, "metres"),
                    foot: number(wall, "foot"),
                })
                .collect(),
            strips: list("strips")
                .map(|strip| Strip {
                    from: number(strip, "from"),
                    to: number(strip, "to"),
                    lift: number(strip, "lift"),
                })
                .collect(),
            bays: number(entry, "bays"),
            ground: number(entry, "ground"),
            storey: number(entry, "storey"),
        }
    }
}

impl Picture {
    pub fn layout(self) -> &'static Layout {
        static ALL: OnceLock<HashMap<String, Layout>> = OnceLock::new();
        let all = ALL.get_or_init(|| {
            let text = include_str!("../../textures/layout.json");
            let all: HashMap<String, Value> =
                serde_json::from_str(text).expect("layout.json is made with the pictures");
            let one = |(name, entry): (String, Value)| (name, Layout::read(&entry));
            all.into_iter().map(one).collect()
        });
        &all[self.name()]
    }

    /// A front's walls lie over one another: it repeats along the wall alone.
    pub fn repeats_up(self) -> bool {
        self.layout().walls.is_empty() && self != Picture::Spray && self != Picture::Bough
    }

    /// Foliage: what of the picture is not there is cut out.
    pub fn cut_out(self) -> bool {
        matches!(self, Picture::Bough | Picture::Spray)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_picture_is_a_png_with_a_layout() {
        for picture in Picture::ALL {
            assert_eq!(&picture.file()[1..4], b"PNG", "{}", picture.name());
            assert!(picture.layout().lift >= 1., "{}", picture.name());
        }
    }
}
