//! The tables of `rules.rs` equal those of the viewer's plain look, read from its modules.
use serde_json::{Map, Value, json};
use terrabake_glb::{
    rules::{self, order},
    structures::{Drawn, drawn},
    trees,
};

mod viewer;

/// The library's tables under the names that `tables.mjs` gives the viewer's.
fn ours() -> Map<String, Value> {
    let mut out = Map::new();
    let mut put = |name: &str, value: Value| {
        assert!(out.insert(name.to_owned(), value).is_none(), "{name} twice");
    };

    put("step of the ground", json!(rules::TERRAIN_STEP_M));
    put("colour of the ground", json!(rules::GROUND_COLOUR));
    put("colour of cut and fill faces", json!(rules::FACE_COLOUR));
    put(
        "bounds of the shade",
        json!([rules::SHADE_MIN, rules::SHADE_MAX]),
    );
    put(
        "level roads: spacing, bend, face",
        json!([
            rules::LEVEL_SPACING_M,
            rules::LEVEL_BEND_M,
            rules::LEVEL_FACE_M
        ]),
    );
    put(
        "mouths: lean, lean for, steep",
        json!([
            rules::LEVEL_LEAN_M,
            rules::LEVEL_LEAN_FOR,
            rules::LEVEL_STEEP
        ]),
    );
    use rules::{house, mouth, over, shape, under};
    put(
        "the shaped ground",
        json!([
            shape::SQUARE_M,
            shape::FLAT_M,
            shape::STILL_M,
            shape::EVEN_M,
            shape::LIES_M,
            shape::BESIDE_M,
            shape::BLEND_M,
            shape::SIDE,
            shape::DEEP_M,
            shape::FAR_M,
            shape::ACROSS,
            shape::RIM,
            shape::NEAR_M,
            shape::UNDER_M,
            shape::BRINK_M,
            shape::BANK_LOW_M,
            shape::STEP_M,
            shape::OFF_M,
            shape::BANK_M,
            shape::SHORE_M,
            shape::SLOPE_M,
            shape::FINE_M,
        ]),
    );
    put(
        "houses on a slope",
        json!([
            house::STOREY_DM,
            house::LEVEL_DM,
            house::STEP_M,
            house::STEEP_DM,
            house::EACH_DM,
            house::STEPS,
            house::DEEP_M,
            house::NARROW_M,
        ]),
    );
    put(
        "houses over a street",
        json!([
            over::ROOF,
            over::HALL,
            over::RAILS_M,
            over::HIGH,
            over::ROOM,
            over::WALK,
            over::SLAB,
            over::THICK,
            over::CELL_M,
        ]),
    );
    put(
        "houses under a deck",
        json!([
            under::SHARE,
            under::LOW,
            under::RAMP,
            under::GAP,
            under::ENDS
        ]),
    );
    put(
        "mouths of passages",
        json!([
            mouth::ROAD,
            mouth::WALK,
            mouth::RAIL,
            mouth::ABOVE,
            mouth::LEAST,
            mouth::WIDE_M,
            mouth::SKIMS,
            mouth::REACH_M,
            mouth::END_M,
            mouth::OFF_M,
            mouth::BEND,
        ]),
    );
    for [east, north] in [
        [0., 0.],
        [0.5, 0.],
        [0., 0.5],
        [-0.2, 0.1],
        [3., 3.],
        [-1., -1.],
    ] {
        put(
            &format!("shade of a slope {east} east, {north} north"),
            json!(shade(east, north)),
        );
    }
    for (name, palette) in [
        ("ground", rules::PALETTE_GROUND),
        ("water", rules::PALETTE_WATER),
        ("green", rules::PALETTE_GREEN),
        ("land", rules::PALETTE_LAND),
    ] {
        put(&format!("palette: {name}"), json!(palette));
    }
    for (name, own) in [
        ("ground", order::GROUND),
        ("base kinds of land use", order::LAND_USE_BASE),
        ("parks and grass", order::GREEN),
        ("forest", order::FOREST),
        ("surface kinds of land use", order::LAND_USE_SURFACE),
        ("cliffs", order::CLIFFS),
        ("water", order::WATER),
        // one more than the water lines, which the viewer draws before them at the same number
        ("flat structures", order::WORKS - 1),
        ("ribbons", order::RIBBONS),
    ] {
        put(&format!("order: {name}"), json!(f64::from(own) / 100_000.));
    }

    put("kinds of land use", json!(rules::LAND_USE.len()));
    for (code, (name, colour)) in rules::LAND_USE.into_iter().enumerate() {
        put(
            &format!("land use {code}"),
            json!([name, colour, rules::is_surface(code as i16)]),
        );
    }
    put("kinds of water lines", json!(rules::WATER_LINES.len()));
    for (code, (name, width)) in rules::WATER_LINES.into_iter().enumerate() {
        put(&format!("water line {code}"), json!([name, width]));
    }
    put("colour of water", json!(rules::WATER_COLOUR));
    put("colour of parks", json!(rules::PARK_COLOUR));
    put("colour of forests", json!(rules::FOREST_COLOUR));
    put("kind of a forest", json!(rules::FOREST_KIND));

    use rules::span;
    put(
        "kinds of spans",
        json!([
            span::BRIDGE,
            span::TUNNEL,
            span::ORDER,
            span::WIDTH,
            span::INDOOR,
            span::COVERED
        ]),
    );
    put("numbers of a span", json!(span::FIELDS));
    for (kind, group, table) in [
        (1, "road", &rules::ROADS[..]),
        (rules::RAIL_KIND, "rail", &rules::RAILS[..]),
    ] {
        put(&format!("classes of {group}"), json!(table.len()));
        for (code, way) in table.iter().enumerate() {
            assert_eq!(rules::way_of(kind, code as u8), *way);
            let tint = rules::bridge_tint(way.colour);
            put(
                &format!("{group} {code}"),
                json!([
                    way.name, way.name, way.width, way.colour, way.rank, way.light, tint
                ]),
            );
        }
    }
    put("limit of a mitre", json!(rules::MITER_LIMIT));
    put("height of a parapet", json!(rules::PARAPET_M));
    put("lowest underside with piers", json!(rules::PIER_MIN_M));
    put(
        "spacing of piers: road, rail, light",
        json!([
            rules::PIER_SPACING_ROAD_M,
            rules::PIER_SPACING_RAIL_M,
            rules::PIER_SPACING_LIGHT_M
        ]),
    );
    {
        use rules::arches::*;
        put(
            "arches: span, steel, least, low, old stone, open, high, beam, storey",
            json!([
                SPAN, STEEL, LEAST_M, LOW_M, MASONRY_M, OPEN_M, HIGH_M, BEAM, STOREY_M
            ]),
        );
    }
    put(
        "thickness of decks",
        json!([rules::DECK_THICKNESS_M, rules::LIGHT_DECK_THICKNESS_M]),
    );
    put(
        "concrete, parapet, trench, portal",
        json!([
            rules::CONCRETE,
            rules::PARAPET,
            rules::TRENCH,
            rules::PORTAL
        ]),
    );
    put(
        "pier of a road and of rails along the deck",
        json!([rules::PIER_ALONG_ROAD_M, rules::PIER_ALONG_RAIL_M]),
    );
    assert_eq!(rules::PIER_COLOUR, [rules::PIER_COLOUR[0]; 3]);
    put("colour of a pier", json!(rules::PIER_COLOUR[0]));

    let [[wall_low, wall_high], [roof_low, roof_high]] = [rules::HOUSE_WALLS, rules::HOUSE_ROOFS];
    put(
        "height of the lightest house, and the colours from low to high of walls and roof",
        json!([
            rules::HOUSE_LIGHT_DM,
            wall_low,
            wall_high,
            roof_low,
            roof_high
        ]),
    );

    put("kinds of walls", json!(rules::WALLS.len() + 1));
    for (code, (name, width, colour)) in rules::WALLS.into_iter().enumerate() {
        put(&format!("wall {code}"), json!([name, width, colour]));
    }
    put(
        &format!("wall {}", rules::CLIFF_KIND),
        json!(["cliff", rules::CLIFF_WIDTH_M, rules::CLIFF_COLOUR]),
    );
    let codes: usize = rules::INFRASTRUCTURE
        .iter()
        .map(|(_, classes)| classes.len() + 1)
        .sum();
    for code in 1..=codes as i16 + 1 {
        let (kind, class) = rules::infrastructure(code);
        let parts = [0, 1, 2, 3].map(|role| match drawn(code, role) {
            None => Value::Null,
            Some(Drawn::Area { colour }) => json!(["area", 0, 0, colour]),
            Some(Drawn::Line {
                height,
                width,
                colour,
            }) => json!(["line", width, height, colour]),
            Some(Drawn::Tower { height }) => json!(["tower", 0, height, rules::TOWER_COLOUR]),
        });
        put(&format!("structure {code}"), json!([kind, class, parts]));
    }
    put("width of a tower", json!(rules::TOWER_WIDTH_M));
    put("colour of a tower", json!(rules::TOWER_COLOUR));

    put("step of the template trees", json!(rules::TREE_STEP_M));
    let trunks = [
        rules::TRUNK_ROOM_M,
        rules::TREE_BESIDE_M,
        rules::TREE_UNDER_M,
    ];
    put("room of a trunk", json!(trunks));
    put("corners of a tree", corners_of_a_tree());
    out
}

/// The shade of a slope that rises so much for every metre to the east and to the north.
fn shade(east: f64, north: f64) -> f64 {
    let length = |v: [f64; 3]| v.iter().map(|c| c * c).sum::<f64>().sqrt();
    let sun = rules::SUN.map(|c| c / length(rules::SUN));
    let facing = (-east * sun[0] - north * sun[1] + sun[2]) / length([east, north, 1.]);
    (1. + rules::SHADE_GAIN * (facing - sun[2])).clamp(rules::SHADE_MIN, rules::SHADE_MAX)
}

/// Place and colour of every corner, each once, in the order of the numbers.
fn corners_of_a_tree() -> Value {
    let mesh = trees::tree();
    let shades = mesh.shades.expect("a colour per corner");
    let round = |v: f64| (v * 1e4).round() / 1e4 + 0.;
    let mut corners: Vec<Vec<f64>> = mesh
        .places
        .iter()
        .zip(shades)
        .map(|(p, c)| p.map(round).into_iter().chain(c.map(f64::from)).collect())
        .collect();
    corners.sort_by(|a, b| a.partial_cmp(b).expect("numbers"));
    corners.dedup();
    json!(corners)
}

/// Equal values, numbers to within a millionth.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Number(a), Value::Number(b)) => a
            .as_f64()
            .zip(b.as_f64())
            .is_some_and(|(a, b)| (a - b).abs() < 1e-6),
        _ => a == b,
    }
}

#[test]
fn tables_equal_the_viewers() {
    let Some(made) = viewer::run("tables.mjs", &[]) else {
        return;
    };
    let theirs: Map<String, Value> = serde_json::from_slice(&made).expect("JSON");
    let ours = ours();
    let mut differ = vec![];
    for (name, viewer) in &theirs {
        match ours.get(name) {
            None => differ.push(format!("{name}: the library has none, the viewer {viewer}")),
            Some(own) if !same(own, viewer) => {
                differ.push(format!(
                    "{name}: the library has {own}, the viewer {viewer}"
                ));
            }
            Some(_) => {}
        }
    }
    let gone = ours.keys().filter(|name| !theirs.contains_key(*name));
    differ.extend(gone.map(|name| format!("{name}: the viewer has none")));
    assert!(
        differ.is_empty(),
        "{} of {} rules of the plain look differ from the viewer's:\n{}",
        differ.len(),
        theirs.len(),
        differ.join("\n")
    );
}
