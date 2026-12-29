//! The rules of the viewer's plain look: every width, height, thickness, spacing and colour by
//! which a map becomes surfaces. A test reads the viewer's own modules and holds these tables to
//! them (`tests/rules.rs`), so a change of the plain look fails there until it is made here too.
//!
//! A colour is written as the viewer gives it to a vertex: three bytes that stand for `byte / 255`
//! of linear light. A GLB takes the same number as it is.

pub type Colour = [u8; 3];

// ---------------------------------------------------------------- the ground

/// Metres between the points of the drawn ground.
pub const TERRAIN_STEP_M: f64 = 20.0;
pub const GROUND_COLOUR: Colour = [233, 230, 223];
/// The faces beside a road that lies higher or lower than the ground.
pub const FACE_COLOUR: Colour = [186, 184, 178];
/// The shade of a slope: `1 + SHADE_GAIN * (facing - SUN[2])`, held between the two bounds.
pub const SHADE_MIN: f64 = 0.45;
pub const SHADE_MAX: f64 = 1.2;
pub const SHADE_GAIN: f64 = 1.2;
/// The way to the sun, not yet of length 1: east, north, up.
pub const SUN: [f64; 3] = [-0.5, -0.35, 1.0];

/// Roads and rail that lie level across on the terrain.
pub const LEVEL_SPACING_M: f64 = 5.0;
pub const LEVEL_BEND_M: f64 = 0.1;
pub const LEVEL_FACE_M: f64 = 0.5;
/// The least step at a corner of a mouth that is closed, no multiple of the unit of the heights, at which a last bit
/// would decide, and for every metre of it so many metres until the street
/// has its own height again.
pub const LEVEL_LEAN_M: f64 = 0.08;
pub const LEVEL_LEAN_FOR: f64 = 15.;
/// The least of that: a shorter street keeps its own height.
pub const LEVEL_STEEP: f64 = 5.;

/// The ground shaped for what lies on it (`shape`), in metres.
pub mod shape {
    /// Where 96 of 100 heights of a square of this size lie within `FLAT_M`, only the water is
    /// shaped.
    pub const SQUARE_M: f64 = 2000.0;
    pub const FLAT_M: f64 = 16.0;
    /// A water whose levels differ by less is level.
    pub const STILL_M: f64 = 2.0;
    /// Each way over which the height of a street is evened out.
    pub const EVEN_M: f64 = 20.0;
    /// Where the ground differs by less from a street's height on both sides, it is left as it is.
    pub const LIES_M: f64 = 0.15;
    /// Beside a street that lie at its height too, and farther out over which the ground goes back
    /// to its own.
    pub const BESIDE_M: f64 = 2.5;
    pub const BLEND_M: f64 = 6.0;
    /// No street has a hump or a pit with both sides so steep, so high or deep and at most so wide: near a bridge the
    /// elevation model has kept a part of it, or left a hole. Up to where the ground beside it is steeper than
    /// `RIM` it goes.
    pub const SIDE: f64 = 0.2;
    pub const DEEP_M: f64 = 1.5;
    pub const FAR_M: f64 = 160.0;
    /// The sine of the angle from which on a way crosses another and does not run along it.
    pub const ACROSS: f64 = 0.5;
    pub const RIM: f64 = 0.1;
    /// From where a deck begins, and beside a deck, that are near it.
    pub const NEAR_M: f64 = 150.0;
    pub const UNDER_M: f64 = 10.0;
    /// Within so many metres before a deck a way falls from the edge of what the deck crosses, by so many at least.
    pub const BRINK_M: f64 = 25.0;
    pub const BANK_LOW_M: f64 = 1.0;
    /// At most between the places of a street or a shore.
    pub const STEP_M: f64 = 10.0;
    /// What the mesh may leave a street by, and how high a bank may stand above its water, before
    /// its squares are cut finer.
    pub const OFF_M: f64 = 0.3;
    pub const BANK_M: f64 = 1.0;
    /// From the water on over which a bank lies at its level, and farther out over which it rises.
    pub const SHORE_M: f64 = 5.0;
    pub const SLOPE_M: f64 = 10.0;
    /// Between the points of a finer square.
    pub const FINE_M: f64 = 10.0;
    /// Squares of the mesh each way of the blocks in which the viewer draws the ground, along
    /// whose borders the sides of finer squares are straight.
    pub const BLOCK: usize = 32;
}

/// How a house stands on a slope (`buildings`), in decimetres.
pub mod house {
    /// How much of it shows above the highest ground along its outline at least.
    pub const STOREY_DM: f64 = 25.0;
    /// Ground that rises by less under it is level.
    pub const LEVEL_DM: f64 = 20.0;
    /// At most between the places of an outline where the ground is looked at, in metres.
    pub const STEP_M: f64 = 10.0;
    /// Where the ground rises by more, a house less than half as high climbs in steps: about how
    /// much each climbs, how many there are at most, and their least depth in metres.
    pub const STEEP_DM: f64 = 120.0;
    pub const EACH_DM: f64 = 60.0;
    pub const STEPS: f64 = 5.0;
    pub const DEEP_M: f64 = 6.0;
    /// A piece of a step less wide than that, in metres, goes with its neighbour.
    pub const NARROW_M: f64 = 1.5;
    /// From this number on the source of a height says that nobody knows it.
    pub const ASSUMED: u8 = 3;
}

/// Of a building over a street, heights in decimetres.
pub mod over {
    /// The kind of a roof, a shelter, a garage.
    pub const OUTBUILDING: i16 = 8;
    /// The share of a roof that streets beneath it cover at least, and of a station on a viaduct.
    pub const ROOF: f64 = 0.1;
    pub const HALL: f64 = 0.3;
    /// Metres of a railway that run through a station high up, and how high at least.
    pub const RAILS_M: f64 = 10.0;
    pub const HIGH: f64 = 25.0;
    /// What is open over a street and over a walk.
    pub const ROOM: f64 = 50.0;
    pub const WALK: f64 = 25.0;
    /// The least a roof is thick, and the most where its height is known.
    pub const SLAB: f64 = 8.0;
    pub const THICK: f64 = 30.0;
    /// Of the grids.
    pub const CELL_M: f64 = 40.0;
}

/// Of a building under a deck, heights in decimetres.
pub mod under {
    /// Of its outline that lies beneath decks at least.
    pub const SHARE: f64 = 0.4;
    /// How high they are over the ground at least, and between the roof and them.
    pub const LOW: f64 = 25.0;
    pub const GAP: f64 = 2.0;
    /// The share of them that may lie lower than what is taken for their height.
    pub const RAMP: f64 = 0.1;
    /// So many railways that end in a building make it the hall of a terminus, over its tracks.
    pub const ENDS: usize = 2;
}

/// Of the mouth of a passage through a building, heights in decimetres.
pub mod mouth {
    /// How high it is of a street, of a walk and of rails.
    pub const ROAD: f64 = 45.0;
    pub const WALK: f64 = 30.0;
    pub const RAIL: f64 = 55.0;
    /// Of wall over it at least; a lower one than `LEAST` is none, nor a narrower one than `WIDE_M`.
    pub const ABOVE: f64 = 5.0;
    pub const LEAST: f64 = 20.0;
    pub const WIDE_M: f64 = 1.2;
    /// The sine between way and wall: less, and it runs along the wall.
    pub const SKIMS: f64 = 0.35;
    /// How far inside a house the mark of a passage may begin, and how far from the end of a tunnel its mouth lies.
    pub const REACH_M: f64 = 6.0;
    pub const END_M: f64 = 10.0;
    /// Before the wall.
    pub const OFF_M: f64 = 0.1;
    /// The cosine of the turn at which a wall ends.
    pub const BEND: f64 = 0.7;
}

/// What the plain look multiplies the colours of a flat layer with, as linear light.
pub const PALETTE_GROUND: [f64; 3] = [0.7529422167708612, 0.775822218312646, 0.7379104087672317];
pub const PALETTE_WATER: [f64; 3] = [0.08437621153575764, 0.4178850708380236, 0.5271151256969157];
pub const PALETTE_GREEN: [f64; 3] = [0.3371636150376657, 0.6866853124288864, 0.46778379610254284];
/// Of the base kinds of land use alone; the surface kinds are drawn in their own colours.
pub const PALETTE_LAND: [f64; 3] = [0.6724431569510133, 0.8387990117372213, 0.7991027380100881];
pub const PALETTE_NONE: [f64; 3] = [1.0; 3];

/// A colour as the plain look shows it: times the shade of the slope, at most 1, and then times
/// the palette of its layer.
pub fn shown(colour: Colour, shade: f64, palette: [f64; 3]) -> Colour {
    let one = |k: usize| {
        let light = (f64::from(colour[k]) / 255.0 * shade).min(1.0) * palette[k];
        (light * 255.0 + 0.5).floor().clamp(0.0, 255.0) as u8
    };
    [one(0), one(1), one(2)]
}

/// The drawing order of what lies flat on the ground: the viewer's, a hundred thousand times, with
/// room for the order within a layer.
pub mod order {
    pub const GROUND: u32 = 0;
    pub const LAND_USE_BASE: u32 = 50_000;
    /// Parks and grass.
    pub const GREEN: u32 = 100_000;
    pub const FOREST: u32 = 200_000;
    pub const LAND_USE_SURFACE: u32 = 250_000;
    pub const CLIFFS: u32 = 275_000;
    pub const WATER: u32 = 300_000;
    pub const WATER_LINES: u32 = 350_000;
    /// The flat structures. The viewer gives them the number of the water lines and draws them
    /// after those.
    pub const WORKS: u32 = 350_001;
    /// Ribbons of roads and rail of level 0; `ribbon` counts from here.
    pub const RIBBONS: u32 = 1_000_000;

    /// Land use of a kind code: within its group a higher code lies over a lower one.
    pub fn land_use(kind: i16) -> u32 {
        let group = if super::is_surface(kind) {
            LAND_USE_SURFACE
        } else {
            LAND_USE_BASE
        };
        group + kind.max(0) as u32
    }

    /// A ribbon by its level (the order span of its stretch) and the rank of its class.
    pub fn ribbon(level: i32, rank: u32) -> u32 {
        RIBBONS.saturating_add_signed(level.clamp(-500, 500) * 1000) + rank
    }
}

// ---------------------------------------------------------------- land use, green, water

const BUILT: Colour = [222, 217, 208];
/// Name and colour of every kind of land use, by its code.
pub const LAND_USE: [(&str, Colour); 24] = [
    ("other", [228, 224, 216]),
    ("residential", BUILT),
    ("commercial", BUILT),
    ("industrial", BUILT),
    ("education", [240, 228, 196]),
    ("medical", [242, 216, 214]),
    ("religious", [226, 216, 232]),
    ("cemetery", [176, 196, 184]),
    ("sport", [150, 200, 160]),
    ("playground", [240, 206, 150]),
    ("plaza", [218, 214, 224]),
    ("parking", [200, 200, 208]),
    ("construction", [218, 206, 182]),
    ("garden", [204, 226, 184]),
    ("transport", [214, 210, 218]),
    ("military", [224, 204, 196]),
    ("entertainment", [238, 214, 228]),
    ("agriculture", [234, 232, 194]),
    ("shrub", [194, 214, 170]),
    ("sand", [238, 228, 194]),
    ("wetland", [184, 212, 206]),
    ("rock", [170, 168, 164]),
    ("scree", [202, 200, 196]),
    ("glacier", [250, 252, 255]),
];
/// The surface kinds: drawn over the green, and no template tree stands on them.
pub const SURFACE_KINDS: [&str; 4] = ["sport", "playground", "plaza", "parking"];

fn of_code<T: Copy>(table: &[T], code: i16) -> Option<T> {
    usize::try_from(code)
        .ok()
        .and_then(|k| table.get(k))
        .copied()
}

/// Name and colour of a kind of land use; a code past the table counts as `other`.
pub fn land_use(kind: i16) -> (&'static str, Colour) {
    of_code(&LAND_USE, kind).unwrap_or(LAND_USE[0])
}

pub fn is_surface(kind: i16) -> bool {
    SURFACE_KINDS.contains(&land_use(kind).0)
}

/// The kind code of a forest among the green areas; parks and grass share the other colour.
pub const FOREST_KIND: i16 = 3;
pub const PARK_COLOUR: Colour = [188, 218, 160];
pub const FOREST_COLOUR: Colour = [126, 170, 112];

pub const WATER_COLOUR: Colour = [143, 184, 224];
/// Name and width in metres of every kind of water line, by its code.
pub const WATER_LINES: [(&str, f64); 7] = [
    ("unknown", 3.0),
    ("river", 12.0),
    ("stream", 3.0),
    ("canal", 6.0),
    ("drain", 1.5),
    ("ditch", 1.5),
    ("other", 3.0),
];

/// How wide a water line of a kind is drawn, in metres.
pub fn water_line_width(kind: i16) -> f64 {
    of_code(&WATER_LINES, kind).unwrap_or(WATER_LINES[0]).1
}

/// A ground with a point higher than so many metres is drawn as a mountain by the model look.
pub const MOUNTAIN_M: f64 = 400.0;

// ---------------------------------------------------------------- roads and rail

/// How a class of road or rail is drawn: its width in metres (of a road in both directions), its
/// colour, its rank in the drawing order (minor first), and whether it is a light way, whose decks
/// are thin.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Way {
    pub name: &'static str,
    pub width: f64,
    pub colour: Colour,
    pub rank: u32,
    pub light: bool,
}

const fn way(name: &'static str, width: f64, colour: Colour, rank: u32) -> Way {
    Way {
        name,
        width,
        colour,
        rank,
        light: false,
    }
}

const fn light(name: &'static str, width: f64, colour: Colour, rank: u32) -> Way {
    Way {
        name,
        width,
        colour,
        rank,
        light: true,
    }
}

/// The classes of roads, by their code.
pub const ROADS: [Way; 17] = [
    way("unknown", 5.0, [235, 235, 230], 3),
    way("motorway", 20.0, [226, 122, 82], 16),
    way("trunk", 16.0, [236, 152, 90], 15),
    way("primary", 14.0, [246, 200, 110], 14),
    way("secondary", 12.0, [250, 226, 150], 13),
    way("tertiary", 10.0, [255, 255, 255], 12),
    way("residential", 7.0, [255, 255, 255], 11),
    way("living_street", 6.0, [250, 250, 245], 10),
    way("unclassified", 7.0, [255, 255, 255], 11),
    way("service", 5.0, [246, 246, 240], 9),
    way("pedestrian", 4.0, [228, 226, 236], 8),
    light("footway", 2.0, [210, 160, 150], 7),
    light("steps", 2.0, [200, 130, 120], 7),
    light("path", 1.5, [180, 140, 100], 4),
    way("track", 3.0, [196, 170, 120], 5),
    light("cycleway", 2.0, [150, 170, 220], 6),
    way("bridleway", 1.5, [160, 140, 90], 4),
];
/// The classes of rail, by their code.
pub const RAILS: [Way; 8] = [
    way("unknown", 3.0, [110, 110, 110], 17),
    way("standard_gauge", 4.0, [90, 90, 100], 17),
    way("narrow_gauge", 3.0, [90, 90, 100], 17),
    way("subway", 4.0, [110, 90, 140], 17),
    way("light_rail", 3.5, [100, 100, 130], 17),
    way("monorail", 3.0, [100, 110, 140], 17),
    way("tram", 3.0, [120, 110, 130], 17),
    way("funicular", 3.0, [110, 100, 100], 17),
];
/// The kind code of rail in the segment layer; every other kind is drawn as a road.
pub const RAIL_KIND: i16 = 2;

/// How a segment is drawn, by its kind and its class code.
pub fn way_of(kind: i16, class: u8) -> Way {
    let table: &[Way] = if kind == RAIL_KIND { &RAILS } else { &ROADS };
    *table.get(usize::from(class)).unwrap_or(&table[0])
}

/// The class of the walks, whose colour the floor between the decks of a crossing has.
pub const FOOTWAY: u8 = 11;

/// The colour of a way on a bridge.
pub fn bridge_tint(colour: Colour) -> Colour {
    let mix = |c: u8, with: u32| ((3 * u32::from(c) + with + 2) / 4) as u8;
    [mix(colour[0], 200), mix(colour[1], 120), mix(colour[2], 60)]
}

/// The kinds of spans.
pub mod span {
    /// What a bridge is built as.
    pub const STRUCTURE: i32 = 7;
    pub const BRIDGE: i32 = 1;
    pub const TUNNEL: i32 = 2;
    pub const ORDER: i32 = 3;
    pub const WIDTH: i32 = 4;
    pub const INDOOR: i32 = 5;
    pub const COVERED: i32 = 6;
    /// The kinds that hold corrections (`corrections`), the first the least of them: on which sides the deck goes on beyond an
    /// edge (`State::joined`), the corrected width, how far a stretch lies to the left of its place in the data, and how far
    /// a vertex then lies east and north of there.
    pub use terrabake_reader::{
        SPAN_BESIDE as BESIDE, SPAN_EAST as EAST, SPAN_NORTH as NORTH, SPAN_SHIFT as SHIFT,
        SPAN_WIDTH as CORRECTED,
    };
    /// The last three are given in centimetres, so many metres.
    pub const FINE_M: f64 = 0.01;
    /// Numbers of a span: kind, value, first vertex, last vertex.
    pub const FIELDS: usize = 4;
}

/// The first kind of road points that are what a bridge stands on.
pub const SUPPORT_KIND: i16 = 4;

/// The bodies of bridges of arches, in metres where nothing else is said.
pub mod arches {
    /// Of the height of the deck: how long an arch is where no supports are mapped, and at least.
    pub const SPAN: f64 = 2.5;
    /// The same of steel or concrete.
    pub const STEEL: f64 = 5.;
    pub const LEAST_M: f64 = 6.;
    /// With less room beneath a deck there is no arch.
    pub const LOW_M: f64 = 1.5;
    /// The longest of old stone.
    pub const MASONRY_M: f64 = 30.;
    /// A bridge with an arch longer than this has ribs with posts, any other side walls.
    pub const OPEN_M: f64 = 60.;
    /// A bridge higher than this over water wider than an arch is of steel, whatever the data say.
    pub const HIGH_M: f64 = 20.;
    /// Of its height: the step between the piers of a beam bridge on land.
    pub const BEAM: f64 = 2.75;
    /// Between the columns of a deck that stands on another of the same bridge.
    pub const STOREY_M: f64 = 8.;
}

/// How far the corner of a ribbon may reach over its half width.
pub const MITER_LIMIT: f64 = 2.5;
pub const PARAPET_M: f64 = 1.0;
/// Where a deck goes on beyond the edge.
pub const KERB_M: f64 = 0.2;
/// So far a carriageway lies below the walks and rails beside it on one deck, in the looks that draw it as
/// wide as it has room.
pub const SUNK_M: f64 = 0.12;
/// A walk on a deck lies so far over tracks and lanes at its height.
pub const WALK_M: f64 = 0.03;
/// And tracks that run in streets, over the surface of a crossing, as on the ground.
pub const RAIL_M: f64 = 0.09;
/// The lowest underside of a deck that gets piers.
pub const PIER_MIN_M: f64 = 3.0;
pub const PIER_SPACING_ROAD_M: f64 = 30.0;
pub const PIER_SPACING_RAIL_M: f64 = 12.0;
pub const PIER_SPACING_LIGHT_M: f64 = 15.0;
/// A pier along the deck; across, it is so much of the deck's half width, and at least the least.
pub const PIER_ALONG_ROAD_M: f64 = 1.5;
pub const PIER_ALONG_RAIL_M: f64 = 1.2;
/// Of decks, where the file's header does not say.
pub const DECK_THICKNESS_M: f64 = 1.5;
pub const LIGHT_DECK_THICKNESS_M: f64 = 0.6;
pub const CONCRETE: Colour = [176, 174, 168];
pub const PARAPET: Colour = [206, 204, 198];
pub const TRENCH: Colour = [150, 148, 142];
pub const PORTAL: Colour = [36, 36, 42];
/// The viewer gives piers 0.69 of white.
pub const PIER_COLOUR: Colour = [176, 176, 176];

// ---------------------------------------------------------------- buildings

/// The height of a building in decimetres from which it is of the lightest colour.
pub const HOUSE_LIGHT_DM: f64 = 1500.0;
/// The walls of the lowest and of the highest building, and the roofs.
pub const HOUSE_WALLS: [Colour; 2] = [[176, 168, 155], [228, 224, 215]];
pub const HOUSE_ROOFS: [Colour; 2] = [[205, 198, 186], [246, 243, 236]];

/// The colours of the walls and of the roof of a building so many decimetres high.
pub fn house(height_dm: u16) -> [Colour; 2] {
    let t = (f64::from(height_dm) / HOUSE_LIGHT_DM).min(1.0);
    [HOUSE_WALLS, HOUSE_ROOFS].map(|[low, high]| {
        let mix = |k: usize| {
            let (a, b) = (f64::from(low[k]), f64::from(high[k]));
            (a * (1.0 - t) + b * t + 0.5).floor() as u8
        };
        [mix(0), mix(1), mix(2)]
    })
}

// ---------------------------------------------------------------- walls and cliffs

pub const STONE: Colour = [168, 160, 144];
pub const CLIFF_KIND: i16 = 4;
pub const CLIFF_COLOUR: Colour = [96, 92, 88];
pub const CLIFF_WIDTH_M: f64 = 2.0;
/// Name, width in metres and colour of every kind of wall, by its code; a cliff is no body.
pub const WALLS: [(&str, f64, Colour); 4] = [
    ("unknown", 0.4, CONCRETE),
    ("wall", 0.4, CONCRETE),
    ("retaining_wall", 0.8, CONCRETE),
    ("city_wall", 2.5, STONE),
];

/// Width and colour of a wall by its kind.
pub fn wall(kind: i16) -> (f64, Colour) {
    let (_, width, colour) = of_code(&WALLS, kind).unwrap_or(WALLS[0]);
    (width, colour)
}

// ---------------------------------------------------------------- structures

/// The types of the infrastructure layer with their classes. Codes run from 1 through the table: a
/// type's first code is its `other`, then its classes follow.
pub const INFRASTRUCTURE: [(&str, &[&str]); 18] = [
    (
        "aerialway",
        &[
            "aerialway_station",
            "cable_car",
            "chair_lift",
            "pylon",
            "zip_line",
        ],
    ),
    (
        "airport",
        &[
            "airport",
            "airport_gate",
            "apron",
            "helipad",
            "heliport",
            "international_airport",
            "runway",
            "seaplane_airport",
            "stopway",
            "taxilane",
            "taxiway",
        ],
    ),
    (
        "barrier",
        &[
            "barrier",
            "block",
            "bollard",
            "bump_gate",
            "cable_barrier",
            "chain",
            "cycle_barrier",
            "ditch",
            "entrance",
            "fence",
            "full-height_turnstile",
            "gate",
            "guard_rail",
            "hampshire_gate",
            "handrail",
            "hedge",
            "height_restrictor",
            "jersey_barrier",
            "kerb",
            "lift_gate",
            "planter",
            "sally_port",
            "stile",
            "swing_gate",
            "toll_booth",
        ],
    ),
    (
        "bridge",
        &[
            "aqueduct",
            "boardwalk",
            "bridge",
            "bridge_support",
            "cantilever",
            "covered",
            "movable",
            "trestle",
            "viaduct",
        ],
    ),
    (
        "communication",
        &[
            "communication_line",
            "communication_tower",
            "mobile_phone_tower",
        ],
    ),
    ("emergency", &["fire_hydrant"]),
    ("manhole", &["drain", "manhole", "sewer"]),
    (
        "pedestrian",
        &[
            "artwork",
            "atm",
            "bench",
            "information",
            "pedestrian_crossing",
            "post_box",
            "toilets",
            "vending_machine",
            "viewpoint",
        ],
    ),
    ("pier", &["pier"]),
    (
        "power",
        &[
            "cable",
            "catenary_mast",
            "connection",
            "generator",
            "insulator",
            "minor_line",
            "plant",
            "portal",
            "power_line",
            "power_pole",
            "power_tower",
            "substation",
            "switch",
            "terminal",
            "transformer",
        ],
    ),
    ("quay", &["quay"]),
    ("recreation", &["camp_site", "roller_coaster"]),
    (
        "tower",
        &[
            "bell_tower",
            "defensive",
            "lighting",
            "minaret",
            "observation",
            "siren",
            "watchtower",
        ],
    ),
    (
        "transit",
        &[
            "bicycle_parking",
            "bicycle_rental",
            "bus_station",
            "bus_stop",
            "ferry_terminal",
            "motorcycle_parking",
            "parking",
            "parking_entrance",
            "parking_space",
            "platform",
            "railway_halt",
            "railway_station",
            "stop_position",
            "subway_station",
        ],
    ),
    (
        "transportation",
        &[
            "charging_station",
            "milestone",
            "motorway_junction",
            "street_cabinet",
            "street_lamp",
            "traffic_signals",
        ],
    ),
    (
        "utility",
        &[
            "gasometer",
            "pipeline",
            "reservoir_covered",
            "silo",
            "storage_tank",
            "utility_pole",
            "water_tower",
        ],
    ),
    (
        "waste_management",
        &["recycling", "waste_basket", "waste_disposal"],
    ),
    (
        "water",
        &["breakwater", "dam", "drinking_water", "fountain", "weir"],
    ),
];

/// Type and class of a kind code of the infrastructure layer; `other` twice for a code past the
/// table.
pub fn infrastructure(code: i16) -> (&'static str, &'static str) {
    let Some(mut left) = usize::try_from(code)
        .ok()
        .and_then(|code| code.checked_sub(1))
    else {
        return ("other", "other");
    };
    for (name, classes) in INFRASTRUCTURE {
        if left <= classes.len() {
            return (
                name,
                if left == 0 {
                    "other"
                } else {
                    classes[left - 1]
                },
            );
        }
        left -= classes.len() + 1;
    }
    ("other", "other")
}

/// Colours of the areas that are drawn: by type, and a platform by its class.
pub const WORKS: [(&str, Colour); 4] = [
    ("bridge", [188, 184, 174]),
    ("pier", [176, 168, 154]),
    ("quay", [182, 176, 164]),
    ("platform", [206, 202, 192]),
];
/// Type, height over the ground and width in metres, and colour of the lines that are drawn.
pub const CABLES: [(&str, f64, f64, Colour); 2] = [
    ("power", 18.0, 0.6, [58, 58, 66]),
    ("aerialway", 10.0, 0.5, [92, 90, 96]),
];
/// The height in metres of a tower that states none, by its class or its type.
pub const TOWERS: [(&str, f64); 3] = [("power_tower", 30.0), ("pylon", 20.0), ("tower", 25.0)];
pub const TOWER_WIDTH_M: f64 = 1.6;
pub const TOWER_COLOUR: Colour = [118, 118, 126];

// ---------------------------------------------------------------- trees

/// Metres between the lines of the template trees' grid.
pub const TREE_STEP_M: f64 = 20.0;
/// Half the breadth a trunk keeps free beside a way, how far a mapped tree is moved off one at most, and from
/// which height on a deck leaves room for a tree beneath it, in metres.
pub const TRUNK_ROOM_M: f64 = 0.4;
pub const TREE_BESIDE_M: f64 = 6.0;
pub const TREE_UNDER_M: f64 = 8.0;
pub const TREE_COLOUR: Colour = [70, 120, 62];
pub const TRUNK_COLOUR: Colour = [110, 84, 60];
/// A tree of size 1: a cone of seven sides over a trunk of five, 8 m high in all.
pub const CROWN_RADIUS_M: f64 = 2.2;
pub const CROWN_FOOT_M: f64 = 2.0;
pub const CROWN_TOP_M: f64 = 8.0;
pub const TRUNK_RADIUS_M: f64 = 0.35;
pub const TRUNK_TOP_M: f64 = 2.0;
/// The corners of a regular outline of radius 1, x and z, the first to the south.
pub const SEVEN_SIDES: [[f64; 2]; 7] = [
    [0.0, 1.0],
    [0.7818314824680298, 0.6234898018587336],
    [0.9749279121818236, -0.2225209339563144],
    [0.4338837391175581, -0.9009688679024191],
    [-0.4338837391175581, -0.9009688679024191],
    [-0.9749279121818236, -0.2225209339563144],
    [-0.7818314824680298, 0.6234898018587336],
];
pub const FIVE_SIDES: [[f64; 2]; 5] = [
    [0.0, 1.0],
    [0.9510565162951535, 0.30901699437494745],
    [0.5877852522924731, -0.8090169943749475],
    [-0.5877852522924731, -0.8090169943749475],
    [-0.9510565162951535, 0.30901699437494745],
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_of_structures() {
        assert_eq!(infrastructure(0), ("other", "other"));
        assert_eq!(infrastructure(1), ("aerialway", "other"));
        assert_eq!(infrastructure(5), ("aerialway", "pylon"));
        assert_eq!(infrastructure(6), ("aerialway", "zip_line"));
        assert_eq!(infrastructure(7), ("airport", "other"));
        let all: usize = INFRASTRUCTURE
            .iter()
            .map(|(_, classes)| classes.len() + 1)
            .sum();
        assert_eq!(infrastructure(all as i16), ("water", "weir"));
        assert_eq!(infrastructure(all as i16 + 1), ("other", "other"));
        assert_eq!(infrastructure(-1), ("other", "other"));
    }

    #[test]
    fn order_within_layers() {
        assert!(order::land_use(1) < order::land_use(23));
        assert!(order::land_use(23) < order::GREEN);
        assert!(order::land_use(8) > order::FOREST);
        assert!(order::ribbon(-1, 17) < order::ribbon(0, 3));
        assert!(order::ribbon(-500, 0) > order::WORKS);
        assert!(order::ribbon(0, 17) < order::ribbon(1, 3));
    }
}
