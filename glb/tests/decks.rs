//! Roads and rail over, on and under the ground: made-up lines and the golden files.
use anyhow::Result;
use serde_json::json;
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};
use terrabake_glb::{
    Cancel, City, Layer, buildings,
    city::Terrain,
    decks::layers,
    drape::Ground,
    ground::{Area, Openings},
    lines::{self, outline},
    mesh::{Mesh, Paint},
    roads::Roads,
    rules,
};
use terrabake_reader::{Part, Q, Road, Row};

mod corrected;
mod viewer;

const PRIMARY: u8 = 3;
const RESIDENTIAL: u8 = 6;
const STEPS: u8 = 12;
const STANDARD_GAUGE: u8 = 1;

/// A line of one part: kind, class, points in units of 0.1 m, spans, heights in decimetres.
fn row(kind: i16, class: u8, points: &[Q], spans: &[i32], zs: &[i32]) -> Row {
    Row {
        layer: 2,
        kind,
        parts: vec![Part {
            role: 0,
            pts: points.to_vec(),
        }],
        road: Some(Box::new(Road {
            class,
            spans: spans.to_vec(),
            ..Road::default()
        })),
        zs: zs.to_vec(),
        ..Row::default()
    }
}

/// Points along the x axis, so many metres from its start.
fn along(metres: &[i32]) -> Vec<Q> {
    metres.iter().map(|x| [x * 10, 0]).collect()
}

/// A map of 2 x 2 km around the origin. `slope`: its ground's height in metres at (east, north).
fn city(rows: Vec<Row>, slope: Option<fn(f64, f64) -> f64>) -> City {
    let header = json!({"unit_m": 0.1, "extent_m": [-1000., -1000., 1000., 1000.]});
    let terrain = slope.map(|slope| Terrain {
        cell: 5.,
        unit: 0.01,
        first: [-200, -200],
        points: [401, 401],
        heights: (0..401 * 401)
            .map(|k| {
                (slope((k % 401) as f64 * 5. - 1000., (k / 401) as f64 * 5. - 1000.) * 100.).round()
                    as i32
            })
            .collect(),
        anchors: Default::default(),
    });
    corrected::city(header, rows, terrain)
}

fn roads(city: &City) -> Roads {
    Roads::new(city, &Ground::new(city), &Cancel::new()).expect("roads")
}

fn ribbons(city: &City) -> Result<Vec<Area>> {
    lines::ribbons(&roads(city), &Ground::new(city), 1, &Cancel::new())
}

fn decks(city: &City) -> (Layer, Openings) {
    let on = Ground::new(city);
    let (mut found, openings) = layers(city, &roads(city), &on, &Cancel::new()).expect("decks");
    assert_eq!(found.len(), 1);
    (found.remove(0), openings)
}

#[test]
fn editable_ribbons_keep_the_input_number_across_the_cut() -> Result<()> {
    use terrabake_glb::{ground::ground, mesh::Object};
    // Input order is the reverse of network order. The second segment crosses x = 0.
    let mut city = city(
        vec![
            row(1, RESIDENTIAL, &along(&[20, 40]), &[], &[]),
            row(1, RESIDENTIAL, &along(&[-20, 20]), &[], &[]),
        ],
        None,
    );
    city.editable = true;
    let layers = ground(
        &city,
        &Ground::new(&city),
        ribbons(&city)?,
        vec![],
        &Cancel::new(),
    )?;
    let roads = layers.iter().find(|l| l.name == "segments").unwrap();
    for (n, [west, east]) in [[20., 40.], [-20., 20.]].into_iter().enumerate() {
        let xs = roads
            .patches
            .iter()
            .filter(|p| p.object == Object::Row(n))
            .flat_map(|p| p.mesh.places.iter().map(|point| point[0]));
        assert_eq!(xs.clone().reduce(f64::min), Some(west));
        assert_eq!(xs.reduce(f64::max), Some(east));
    }
    Ok(())
}

/// The faces of a colour: their corners, their way outwards (as long as the area) and whether they are
/// unlit.
fn faces(layer: &Layer, colour: [u8; 3]) -> Vec<([[f64; 3]; 3], [f64; 3], bool)> {
    let of = layer.patches.iter().filter(|p| p.paint.colour == colour);
    of.flat_map(|p| {
        p.mesh.triangles.iter().map(|t| {
            let at = t.map(|i| p.mesh.places[i as usize]);
            let [u, v] = [1, 2].map(|k| [0, 1, 2].map(|c| at[k][c] - at[0][c]));
            let out = [(1, 2), (2, 0), (0, 1)].map(|(a, b)| (u[a] * v[b] - u[b] * v[a]) / 2.);
            (at, out, p.paint.unlit)
        })
    })
    .collect()
}

fn near(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-6
}

/// The area of a ring, more than 0 when it turns to the left.
fn area(ring: &[[f64; 2]]) -> f64 {
    let next = |k: usize| ring[(k + 1) % ring.len()];
    (0..ring.len())
        .map(|k| (ring[k][0] * next(k)[1] - next(k)[0] * ring[k][1]) / 2.)
        .sum()
}

#[test]
fn ribbon_on_the_ground() -> Result<()> {
    // two streets of a class 14 m wide that go on in one another, of which the file states less
    let stated = |points: &[[i32; 2]], width: i32| {
        let last = points.len() as i32 - 1;
        let spans = [rules::span::WIDTH, width, 0, last];
        row(1, PRIMARY, points, &spans, &[])
    };
    let wide = stated(&along(&[0, 10, 20]), 75);
    let narrow = stated(&along(&[20, 30, 40, 50]), 55);
    let city = city(vec![wide, narrow], None);
    let areas = ribbons(&city)?;
    let mut sizes: Vec<f64> = areas.iter().map(|a| area(&a.rings[0])).collect();
    sizes.sort_by(f64::total_cmp);
    // the narrower one begins as wide as the other and comes down to its width by a metre on either side in two: a wedge
    // beside its end
    assert_eq!(sizes.len(), 4, "{sizes:?}");
    for (size, wanted) in sizes.iter().zip([1., 1., 20. * 7.5, 30. * 5.5]) {
        assert!(near(*size, wanted), "{sizes:?}");
    }
    assert!(areas.iter().all(|a| a.paint
        == Paint {
            colour: [246, 200, 110],
            unlit: true,
            ..Paint::default()
        }));
    let (layer, openings) = decks(&city);
    assert!(layer.patches.is_empty() && openings.is_empty());
    assert_eq!(
        (layer.name, layer.drawn, layer.left_out.len()),
        ("segments", 2, 0)
    );
    Ok(())
}

#[test]
fn drawing_order() -> Result<()> {
    let street = row(1, RESIDENTIAL, &along(&[0, 100]), &[], &[]);
    let below = row(
        1,
        PRIMARY,
        &[[0, 10], [1000, 10]],
        &[rules::span::ORDER, -1, 0, 1],
        &[],
    );
    let rail = row(2, STANDARD_GAUGE, &[[0, 20], [1000, 20]], &[], &[]);
    let city = city(vec![rail, street, below], None);
    let colours: Vec<_> = ribbons(&city)?.iter().map(|a| a.paint.colour).collect();
    // the level first, then the rank of the class
    assert_eq!(colours, [[246, 200, 110], [255, 255, 255], [90, 90, 100]]);
    Ok(())
}

#[test]
fn folded_ribbon_covers_its_triangles() {
    // a hairpin of short edges and a wide road: the inner side folds
    let points = [[0., 0.], [30., 0.], [32., 2.], [30., 4.], [0., 4.]];
    let rings = outline(&points, 5.);
    assert!(rings.len() > 1);
    assert!(rings.iter().all(|ring| area(ring) > 0.));
    // a straight one is a single ring
    let rings = outline(&[[0., 0.], [10., 0.], [30., 0.]], 2.);
    assert_eq!(rings.len(), 1);
    assert!(near(area(&rings[0]), 120.));
}

#[test]
fn deck_is_a_body_seen_from_outside() {
    let line = row(
        1,
        PRIMARY,
        &along(&[0, 10, 20, 30, 40, 50, 60]),
        &[rules::span::BRIDGE, 0, 2, 5],
        &[0, 0, 35, 70, 70, 70, 0],
    );
    let (layer, openings) = decks(&city(vec![line], None));
    assert!(openings.is_empty());
    // the tops of the bridge and of its two ramps
    let deck = faces(&layer, rules::bridge_tint([246, 200, 110]));
    assert!(deck.iter().all(|(_, out, unlit)| out[1] > 0. && !unlit));
    assert!(near(deck.iter().map(|f| f.1[1]).sum(), 30. * 14.));
    let ramps = faces(&layer, [246, 200, 110]);
    assert!(near(ramps.iter().map(|f| f.1[1]).sum(), 20. * 14.));
    // the underside looks down, 1.5 m below; the sides look away from the middle
    let concrete = faces(&layer, rules::CONCRETE);
    let under: Vec<_> = concrete.iter().filter(|f| f.1[1].abs() > 1e-9).collect();
    assert!(near(under.iter().map(|f| f.1[1]).sum(), -30. * 14.));
    assert!(
        under
            .iter()
            .flat_map(|f| f.0)
            .any(|p| near(p[1], 7. - rules::DECK_THICKNESS_M))
    );
    let sides = concrete.iter().filter(|f| f.1[1].abs() < 1e-9);
    assert!(sides.clone().count() > 0);
    for (at, out, _) in sides {
        assert!(
            near(at[0][2].abs(), 7.) && at[0][2] * out[2] > 0.,
            "{at:?} {out:?}"
        );
    }
    // parapets along the bridge alone, 1 m high
    let parapets = faces(&layer, rules::PARAPET);
    assert_eq!(parapets.len(), 2 * 2 * 3);
    assert!(
        parapets.iter().all(|(at, out, _)| at[0][2] * out[2] > 0.
            && at.iter().all(|p| (20. ..=50.).contains(&p[0])))
    );
    assert!(near(
        parapets
            .iter()
            .flat_map(|f| f.0)
            .map(|p| p[1])
            .fold(0., f64::max),
        8.
    ));
}

#[test]
fn ways_differ_in_what_carries_them() {
    // steps of a footbridge: a thin deck, open below; tracks on a viaduct: no parapets
    let steps = row(1, STEPS, &along(&[0, 6, 13]), &[], &[65, 33, 0]);
    let (layer, _) = decks(&city(vec![steps], None));
    let concrete = faces(&layer, rules::CONCRETE);
    let at_top: Vec<f64> = concrete
        .iter()
        .flat_map(|f| f.0)
        .filter(|p| near(p[0], 0.))
        .map(|p| p[1])
        .collect();
    assert!(
        at_top
            .iter()
            .all(|y| near(*y, 6.5) || near(*y, 6.5 - rules::LIGHT_DECK_THICKNESS_M)),
        "{at_top:?}"
    );
    let track = row(
        2,
        STANDARD_GAUGE,
        &along(&[0, 10, 20]),
        &[rules::span::BRIDGE, 0, 0, 2],
        &[70, 70, 70],
    );
    let (layer, _) = decks(&city(vec![track], None));
    assert!(faces(&layer, rules::PARAPET).is_empty());
    assert!(!faces(&layer, rules::CONCRETE).is_empty());
}

#[test]
fn trench_with_its_portal_and_opening() {
    let line = row(
        1,
        PRIMARY,
        &along(&[0, 10, 20, 30, 40, 50, 60]),
        &[rules::span::TUNNEL, 0, 4, 6],
        &[0, 0, 0, -30, -65, -80, -80],
    );
    let (layer, openings) = decks(&city(vec![line], None));
    assert!(near(
        openings.iter().map(|o| area(&o.ring)).sum(),
        20. * 14.
    ));
    // the portal: at 40 m, from the floor to the ground, seen from the trench
    let portal = faces(&layer, rules::PORTAL);
    assert_eq!(portal.len(), 2);
    for (at, out, _) in &portal {
        assert!(
            at.iter()
                .all(|p| near(p[0], 40.) && (-6.5..=0.).contains(&p[1]))
                && out[0] < 0.
        );
    }
    assert!(near(portal.iter().map(|f| -f.1[0]).sum(), 6.5 * 14.));
    // the walls look into the trench, the floor up; nothing of the tunnel is there
    for (at, out, _) in faces(&layer, rules::TRENCH) {
        assert!(at[0][2] * out[2] < 0.);
    }
    let floor = faces(&layer, [246, 200, 110]);
    assert!(near(floor.iter().map(|f| f.1[1]).sum(), 20. * 14.));
    assert!(
        layer
            .patches
            .iter()
            .flat_map(|p| &p.mesh.places)
            .all(|p| p[0] <= 40.)
    );
}

#[test]
fn tunnel_beyond_a_cut_end() {
    // a cut end below the ground has a portal only where a tunnel begins exactly there
    let portals = |cuts: [u8; 2], spans: &[i32]| {
        let mut line = row(
            1,
            RESIDENTIAL,
            &along(&[0, 50, 100]),
            spans,
            &[-65, -65, -65],
        );
        line.cuts = cuts;
        faces(&decks(&city(vec![line], None)).0, rules::PORTAL).len() / 2
    };
    assert_eq!(portals([0, 0], &[]), 2);
    assert_eq!(portals([1, 0], &[]), 1);
    assert_eq!(portals([0, 2], &[rules::span::TUNNEL, 0, 2, 2]), 2);
    assert_eq!(portals([0, 2], &[]), 1);
}

/// A bridge of a kind 300 m long over a valley that is 40 m deep, or 10 m, as wide as `deck` states.
fn over_a_valley(kind: i32, deep: bool) -> Layer {
    let spans = [
        [rules::span::BRIDGE, 0, 0, 3],
        [rules::span::WIDTH, 100, 0, 3],
        [rules::span::STRUCTURE, kind, 0, 3],
    ];
    let deck = row(
        1,
        PRIMARY,
        &along(&[-150, -140, 140, 150]),
        spans.as_flattened(),
        &[0, 5, 5, 0],
    );
    let valley = |x: f64, deep: f64| 100. - deep * ((150. - x.abs()) / 30.).clamp(0., 1.);
    let slope: fn(f64, f64) -> f64 = if deep {
        |x, _| 100. - 40. * ((150. - x.abs()) / 30.).clamp(0., 1.)
    } else {
        |x, _| 100. - 10. * ((150. - x.abs()) / 30.).clamp(0., 1.)
    };
    assert!((slope(20., 0.) - valley(20., if deep { 40. } else { 10. })).abs() < 1e-9);
    decks(&city(vec![deck], Some(slope))).0
}

#[test]
fn arches_are_bodies_seen_from_outside() {
    for (kind, deep) in [(1, false), (1, true), (7, true), (8, false)] {
        let layer = over_a_valley(kind, deep);
        assert!(
            faces(&layer, rules::PIER_COLOUR).is_empty(),
            "piers beside the arches"
        );
        // what hangs beneath the slab in the middle of the valley
        let body: Vec<_> = faces(&layer, rules::CONCRETE)
            .into_iter()
            .filter(|(at, ..)| {
                at.iter().all(|p| p[0].abs() < 100.) && at.iter().any(|p| p[1] < 98.)
            })
            .collect();
        assert!(body.len() > 100, "{} faces", body.len());
        let outer = body
            .iter()
            .flat_map(|(at, ..)| at)
            .fold(0f64, |most, p| most.max(p[2].abs()));
        // the sides at the edge look away from the bridge
        let sides = || {
            body.iter().filter(|(at, ..)| {
                at.iter()
                    .all(|p| near(p[2].abs(), outer) && near(p[2], at[0][2]))
            })
        };
        assert!(sides().count() >= 4);
        assert!(sides().all(|(at, out, _)| at[0][2] * out[2] > 0.));
        // and what is no side looks down or along the bridge, but for the backs of the ribs
        let ribs = body.iter().any(|(_, out, _)| out[1] > 1e-3);
        assert_eq!(ribs, (kind, deep) == (1, true) || kind == 8);
    }
}

#[test]
fn a_high_beam_bridge_has_fewer_piers() {
    let count =
        |kind: i32, deep: bool| faces(&over_a_valley(kind, deep), rules::PIER_COLOUR).len() / 8;
    assert!(count(3, true) < count(0, true));
    assert!(
        faces(&over_a_valley(3, true), rules::CONCRETE)
            .iter()
            .all(|(at, ..)| at[0][1] > 98.)
    );
}

#[test]
fn piers_keep_off_the_street_below() {
    let deck = row(
        1,
        PRIMARY,
        &along(&[0, 100]),
        &[rules::span::BRIDGE, 0, 0, 1],
        &[100, 100],
    );
    let street = row(1, RESIDENTIAL, &[[600, -300], [600, 300]], &[], &[]);
    let (layer, _) = decks(&city(vec![deck, street], None));
    let sides = faces(&layer, rules::PIER_COLOUR);
    // at 30 m and at 90 m, the one at 60 m would stand on the street: a column and a head on it, closed below
    assert_eq!(sides.len(), 2 * (4 + 5) * 2);
    let (under, head) = (10. - rules::DECK_THICKNESS_M, 1.2);
    for (at, out, _) in &sides {
        let middle = if at[0][0] < 60. { 30. } else { 90. };
        assert!((at[0][0] - middle) * out[0] >= 0. && at[0][2] * out[2] >= 0.);
        assert!(out[1] <= 0.);
        let foot = at.iter().any(|p| near(p[1], 0.));
        let across = at.iter().map(|p| p[2].abs()).fold(0., f64::max);
        for p in at {
            assert!(near(p[1], under - head) || near(p[1], if foot { 0. } else { under }));
        }
        // the head reaches to the edges of the deck, the column does not
        assert!(near(across, if foot { 2.8 } else { 7. }), "{across}");
    }
    // none under a deck whose underside is no more than 3 m high
    let low = row(
        1,
        PRIMARY,
        &along(&[0, 100]),
        &[rules::span::BRIDGE, 0, 0, 1],
        &[40, 40],
    );
    assert!(faces(&decks(&city(vec![low], None)).0, rules::PIER_COLOUR).is_empty());
}

#[test]
fn rails_above_a_street_with_a_trench_stand_on_frames() {
    let street = |z: i32| {
        let side = |y: i32| {
            let line = [[0, y], [2000, y]];
            row(1, RESIDENTIAL, &line, &[], &[])
        };
        let trench = row(1, PRIMARY, &along(&[0, 200]), &[], &[z, z]);
        let bridge = [rules::span::BRIDGE, 0, 0, 1];
        let rails = row(2, STANDARD_GAUGE, &along(&[0, 200]), &bridge, &[200, 200]);
        decks(&city(vec![rails, trench, side(140), side(-140)], None)).0
    };
    // the trench 7 m to either side, a gap, and a carriageway of 7 m behind it
    let kerb = 14. + 3.5;
    let under = 20. - rules::DECK_THICKNESS_M;
    let layer = street(-60);
    let of = faces(&layer, rules::PIER_COLOUR);
    let beams: Vec<_> = of
        .iter()
        .filter(|(at, ..)| at.iter().all(|p| p[1] > 1.))
        .collect();
    // four sides, the underside and the top, for it reaches far beyond the deck; every 30 m
    assert_eq!(beams.len(), 7 * 12);
    for (at, ..) in &beams {
        assert!(at.iter().all(|p| p[1] <= under + 1e-6));
        assert!(at.iter().all(|p| p[2].abs() > kerb + 2.2));
    }
    // the columns behind the kerbs alone, none in the street
    let columns = of
        .iter()
        .filter(|(at, ..)| at.iter().any(|p| near(p[1], 0.)));
    assert_eq!(columns.clone().count(), 7 * 2 * 8);
    for (at, ..) in columns {
        assert!(at.iter().all(|p| (kerb..kerb + 3.3).contains(&p[2].abs())));
    }
    // over a street on the ground there is none
    let level = street(0);
    let wide = |(at, ..): &([[f64; 3]; 3], [f64; 3], bool)| at.iter().any(|p| p[2].abs() > 7.);
    assert!(!faces(&level, rules::PIER_COLOUR).iter().any(wide));
}

#[test]
fn rails_stand_farther_apart_above_a_street_than_on_their_own_ground() {
    // how far along the columns stand under rails 300 m long, with a carriageway so far to either side
    let columns = |sides: &[i32]| {
        let side = |&y: &i32| row(1, RESIDENTIAL, &[[0, y], [3000, y]], &[], &[]);
        let bridge = [rules::span::BRIDGE, 0, 0, 1];
        let rails = row(2, STANDARD_GAUGE, &along(&[0, 300]), &bridge, &[140, 140]);
        let rows = std::iter::once(rails).chain(sides.iter().map(side));
        let (layer, _) = decks(&city(rows.collect(), None));
        let mut at: Vec<_> = faces(&layer, rules::PIER_COLOUR)
            .iter()
            .filter(|(at, ..)| at.iter().any(|p| near(p[1], 0.)))
            .map(|(at, ..)| (at.iter().map(|p| p[0]).sum::<f64>() / 3. / 3.).round() as i32)
            .collect();
        at.dedup();
        at.sort_unstable();
        at.dedup();
        at
    };
    // the carriageways, 7 m wide, reach beneath the track or end beside it
    let (above, beside) = (columns(&[50, -50]), columns(&[90, -90]));
    assert_eq!(above.len(), 10, "{above:?}");
    assert_eq!(beside, columns(&[]));
    assert_eq!(beside.len(), 25, "{beside:?}");
}

#[test]
fn ends_of_a_deck_lie_on_the_ground() {
    // ground that rises by a tenth to the east: the deck's line goes from the ground at its one end to
    // that at the other
    let line = row(
        1,
        PRIMARY,
        &along(&[0, 50, 100, 150]),
        &[rules::span::BRIDGE, 0, 1, 2],
        &[0, 60, 60, 0],
    );
    let (layer, _) = decks(&city(vec![line], Some(|east, _| 100. + east / 10.)));
    for (at, _, _) in faces(&layer, rules::bridge_tint([246, 200, 110])) {
        assert!(at.iter().all(|p| near(p[1], 106. + p[0] / 10.)), "{at:?}");
    }
}

#[test]
fn opening_has_the_rim_of_its_trench() {
    // ground that rises by a tenth to the east: the trench's walls reach up to its line on the ground
    let line = row(
        1,
        PRIMARY,
        &along(&[0, 40, 80, 120]),
        &[],
        &[0, -30, -30, 0],
    );
    let (layer, openings) = decks(&city(vec![line], Some(|east, _| 100. + east / 10.)));
    assert_eq!(openings.len(), 3);
    for opening in &openings {
        assert_eq!(opening.ring.len(), opening.rims.len());
        for (p, rim) in opening.ring.iter().zip(&opening.rims) {
            assert!(
                near(*rim, 100. + p[0] / 10.) && near(p[1].abs(), 7.),
                "{p:?} {rim}"
            );
        }
    }
    // the floor runs from the ground to 3 m under it and back
    let deepest = openings
        .iter()
        .flat_map(|o| o.ring.iter().zip(&o.floors))
        .map(|(p, y)| y - p[0] / 10.)
        .fold(f64::MAX, f64::min);
    assert!(near(deepest, 97.) && openings.iter().all(|o| o.floors.len() == o.ring.len()));
    let highest = faces(&layer, rules::TRENCH)
        .iter()
        .flat_map(|f| f.0)
        .map(|p| p[1] - p[0] / 10.)
        .fold(0., f64::max);
    assert!(near(highest, 100.));
}

#[test]
fn no_opening_where_the_floor_is_over_the_ground() {
    // 3 m under its own level all the way, across a hollow 20 m deep from 50 to 70 m
    let line = row(
        1,
        PRIMARY,
        &along(&[0, 40, 80, 120]),
        &[],
        &[-30, -30, -30, -30],
    );
    let hollow = |east: f64, _: f64| 100. - 20. * ((10. - (east - 60.).abs()) / 5.).clamp(0., 1.);
    let city = city(vec![line], Some(hollow));
    let (_, openings) = decks(&city);
    let ground = Ground::new(&city);
    let mut open = 0.;
    for opening in &openings {
        open += area(&opening.ring);
        let middle = [0, 1].map(|k| {
            let all = opening.ring.iter().map(|p| p[k]);
            all.sum::<f64>() / opening.ring.len() as f64
        });
        let floor = opening.floors.iter().sum::<f64>() / opening.floors.len() as f64;
        assert!(floor < ground.height_at(middle), "{middle:?} {floor}");
    }
    // the drawn ground has squares of 20 m: it falls from 40 to 60 m, and from 43 to 77 m the floor is in the air
    assert!((open - 86. * 14.).abs() < 0.1, "{open}");
}

#[test]
fn ground_closes_where_the_floor_comes_up() {
    // from 3 m under the ground to 6 m over it, 90 m apart: open for the first 30 m
    let line = row(1, PRIMARY, &along(&[0, 50, 140]), &[], &[-30, -30, 60]);
    let (_, openings) = decks(&city(vec![line.clone()], None));
    let ends = |openings: &Openings| {
        let all = openings.iter().flat_map(|o| &o.ring).map(|p| p[0]);
        (
            all.clone().fold(f64::MAX, f64::min),
            all.fold(f64::MIN, f64::max),
        )
    };
    assert_eq!(ends(&openings), (0., 80.));
    assert!(near(
        openings.iter().map(|o| area(&o.ring)).sum(),
        80. * 14.
    ));
    // on ground that rises to the north it stays open until both edges of the floor are out of it
    let (_, openings) = decks(&city(vec![line], Some(|_, north| 100. + north / 10.)));
    let (west, east) = ends(&openings);
    assert!(near(west, 0.) && (east - 87.).abs() < 0.01, "{east}");
}

#[test]
fn ribbon_lies_level_across_on_terrain() -> Result<()> {
    // over ground that rises by a tenth to the north and falls from the crest of a hill
    let hill: fn(f64, f64) -> f64 = |east, north| 100. + north / 10. - (east - 60.).abs() / 5.;
    let line = row(1, PRIMARY, &along(&[0, 120]), &[], &[]);
    let city = city(vec![line], Some(hill));
    let areas = ribbons(&city)?;
    let ground = Ground::new(&city);
    assert!(areas.len() > 1);
    let mut covered = 0.;
    for piece in &areas {
        let ring = &piece.rings[0];
        assert_eq!(ring.len(), piece.heights.len());
        covered += area(ring);
        for (p, height) in ring.iter().zip(&piece.heights) {
            // both edges as high as the ground under the middle line, which is even over the crest
            let under = ground.surface_at([p[0], 0.]);
            assert!((height - under).abs() < 0.011, "{p:?} {height}");
            assert!((under - hill(p[0], 0.)).abs() < 2.5, "{p:?} {under}");
        }
    }
    assert!(near(covered, 120. * 14.));
    // two pieces in turn share their corners to the bit
    for pair in areas.windows(2) {
        assert_eq!(
            (pair[0].rings[0][1], pair[0].heights[1]),
            (pair[1].rings[0][0], pair[1].heights[0])
        );
        assert_eq!(
            (pair[0].rings[0][2], pair[0].heights[2]),
            (pair[1].rings[0][3], pair[1].heights[3])
        );
    }
    Ok(())
}

#[test]
fn golden_file() -> Result<()> {
    let bytes = std::fs::read("../testdata/golden/segments.city.parquet")?;
    let city = City::read(&bytes, None)?;
    let (layer, openings) = decks(&city);
    assert_eq!(layer.drawn, 3);
    assert_eq!(
        layer.left_out.into_iter().collect::<Vec<_>>(),
        [("in a tunnel", 1), ("indoors or covered", 1)]
    );
    assert!(openings.is_empty());
    // the origin is the middle of the map, 1 km from its corner; the rail deck is 7 m high
    let places = layer.patches.iter().flat_map(|p| &p.mesh.places);
    assert!(places.clone().all(|p| (-1010. ..=-930.).contains(&p[0])));
    assert!(near(places.map(|p| p[1]).fold(0., f64::max), 7.5));
    // of the footway in two parts, the first lies on the ground, the second partly on a bridge
    assert_eq!(
        ribbons(&city)?
            .iter()
            .filter(|a| a.paint.colour == [210, 160, 150])
            .count(),
        2
    );
    Ok(())
}

/// The faces that close the houses over a street from beneath: the library has them with the houses, the viewer among its bodies.
fn undersides(city: &City) -> Vec<viewer::Triangle> {
    let (ground, cancel) = (Ground::new(city), Cancel::new());
    let roads = roads(city);
    let houses = buildings::layer(city, &roads.decks, &ground, &cancel).expect("houses");
    let of = |mesh: &Mesh| {
        let shades = mesh.shades.clone().unwrap_or_default();
        let own = mesh.triangles.iter();
        let own = own.filter(|t| shades[t[0] as usize] == rules::CONCRETE);
        let corners = |t: &[u32; 3]| t.map(|k| mesh.places[k as usize]);
        own.map(|t| viewer::Triangle {
            corners: corners(t),
            colour: rules::CONCRETE,
        })
        .collect::<Vec<_>>()
    };
    houses.patches.iter().flat_map(|p| of(&p.mesh)).collect()
}

/// Whether everything the viewer's own steps make of the decks, ramps, trenches and portals of a map is where
/// the library has it: how many triangles there are; none where Node is missing.
fn beside_the_viewer(file: &Path, terrain: Option<&Path>) -> Result<Option<usize>> {
    let grid = terrain.map(std::fs::read).transpose()?;
    let city = City::read(&std::fs::read(file)?, grid.as_deref())?;
    let names = ["plain/standing:bodies", "plain/standing:piers"];
    let Some(parts) = viewer::parts(&city, [Some(file), terrain], &names) else {
        return Ok(None);
    };
    let theirs = parts.triangles(0);
    let piers = parts.trees(1);
    let (layer, _) = decks(&city);
    // the piers are a list of their own in the viewer, the rims of trenches none at all
    let own =
        |p: &&terrabake_glb::mesh::Patch| !p.paint.unlit && p.paint.colour != rules::PIER_COLOUR;
    let area = |t: &viewer::Triangle| {
        let [u, v] = [1, 2].map(|k| [0, 1, 2].map(|c| t.corners[k][c] - t.corners[0][c]));
        let twice = [(1, 2), (2, 0), (0, 1)].map(|(a, b)| u[a] * v[b] - u[b] * v[a]);
        twice.iter().map(|v| v * v).sum::<f64>().sqrt() / 2.
    };
    let large = |list: Vec<viewer::Triangle>, least: f64| -> Vec<_> {
        list.into_iter().filter(|t| area(t) > least).collect()
    };
    let ours = large(viewer::of_patches(layer.patches.iter().filter(own)), 1e-3);
    let theirs = large(theirs, 1e-3);
    let found = viewer::compare(&ours, &theirs, 0.001);
    // slivers may be larger than the least on one side alone, which holds its places in 32 bits; and the
    // viewer leaves the end of a trench open where nothing goes on
    let mut only = large(found.only_ours, 1e-2);
    only.retain(|t| t.colour != rules::TRENCH);
    // the undersides are cut into other triangles, over the same corners
    let below = undersides(&city);
    let corner = |p: &[f64; 3]| p.map(|v| (v * 100.).round() as i64);
    let known: HashSet<[i64; 3]> = below.iter().flat_map(|t| &t.corners).map(corner).collect();
    // a centimetre more or less, for the last bits
    let there = |p: &[f64; 3]| {
        (0..27).any(|k| {
            let step = [k / 9, k / 3 % 3, k % 3];
            let at = corner(p);
            known.contains(&[0, 1, 2].map(|c| at[c] + step[c] - 1))
        })
    };
    let (faces, missing): (Vec<_>, Vec<_>) = found
        .only_theirs
        .into_iter()
        .partition(|t| t.colour == rules::CONCRETE && t.corners.iter().all(there));
    let sum = |list: &[viewer::Triangle]| list.iter().map(area).sum::<f64>();
    let (own_faces, their_faces) = (sum(&below), sum(&faces));
    assert!(
        (own_faces - their_faces).abs() <= 1e-3 * own_faces,
        "undersides: {own_faces} m2 here, {their_faces} m2 in the viewer"
    );
    let missing = large(missing, 1e-2);
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    assert!(
        only.is_empty() && missing.is_empty(),
        "{name} {terrain:?}: {} only here {:?}, {} only in the viewer {:?}",
        only.len(),
        only.first(),
        missing.len(),
        missing.first()
    );
    let own = viewer::piers_of(&layer.patches);
    let other: Vec<_> = piers
        .iter()
        .map(|(at, high)| viewer::pier(*at, *high))
        .collect();
    let stood = viewer::compare(&own, &other, 2e-3);
    assert!(
        stood.only_ours.is_empty() && stood.only_theirs.is_empty(),
        "{name} {terrain:?}: piers: {} only here {:?}, {} only in the viewer {:?}",
        stood.only_ours.len(),
        stood.only_ours.first(),
        stood.only_theirs.len(),
        stood.only_theirs.first()
    );
    println!(
        "{name}, terrain {}: {} triangles, at most {:.6} m off, {} piers, {own_faces:.0} m2 under houses",
        terrain.is_some(),
        found.same,
        found.farthest,
        stood.same
    );
    Ok(Some(found.same))
}

/// Whatever the golden files hold of decks, ramps, trenches and portals, among them lines cut at the
/// border of a tile with their anchors beyond it, is where the viewer has it.
#[test]
fn golden_files_beside_the_viewer() -> Result<()> {
    let mut all = 0;
    for (name, on_terrain) in [
        ("segments", false),
        ("joined", false),
        ("full", false),
        ("tile_anchors", false),
        ("tile_anchors", true),
        ("tile_point", false),
    ] {
        let file = viewer::golden(&format!("{name}.city.parquet"));
        let terrain = on_terrain.then(|| viewer::golden(&format!("{name}.terrain.parquet")));
        let Some(same) = beside_the_viewer(&file, terrain.as_deref())? else {
            return Ok(());
        };
        all += same;
    }
    assert!(all > 100, "{all}");
    Ok(())
}

/// The same of the city files that `TERRABAKE_MAPS` lists as a PATH lists folders, each flat and,
/// where its terrain file lies beside it, on terrain.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn maps_beside_the_viewer() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    std::thread::scope(|scope| {
        for file in std::env::split_paths(&maps) {
            scope.spawn(move || {
                let name = file.to_string_lossy().replace(".city.", ".terrain.");
                let terrain = PathBuf::from(name);
                for under in [None, terrain.exists().then_some(&*terrain)] {
                    beside_the_viewer(&file, under).expect("a map");
                }
            });
        }
    });
}
