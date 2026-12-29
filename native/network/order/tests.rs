//! Bridges that cross on one level, or nothing, on made-up lines: heights in decimetres.
use super::super::levels::tests::{Baked, RAIL, STREET, Town, WALK};

const MOTORWAY: &str = "road/motorway";

/// A road along y = 1000 with a bridge of level `level` from `x[1]` to `x[2]`, in three segments.
fn with_bridge(town: &mut Town, id: &str, class: &str, x: [f64; 4], level: i32) {
    let [a, b] = ["a", "b"].map(|end| format!("{id}-{end}"));
    let part = |k: usize| format!("{id}-{k}");
    town.along(&part(0), class, [x[0], x[1]], (0, false), &[(&a, x[1])]);
    town.along(
        &part(1),
        class,
        [x[1], x[2]],
        (level, true),
        &[(&a, x[1]), (&b, x[2])],
    );
    town.along(&part(2), class, [x[2], x[3]], (0, false), &[(&b, x[2])]);
}
fn highest(baked: &Baked, id: &str) -> i32 {
    baked.heights(id).iter().copied().max().unwrap()
}

#[test]
fn a_road_over_a_brook_stays_level() {
    for level in [0, 1, 2] {
        let mut town = Town::default();
        with_bridge(&mut town, "road", STREET, [500., 700., 720., 900.], level);
        let baked = town.bake();
        assert_eq!(highest(&baked, "road-1"), 1, "a deck, level {level}");
        assert!((0..3).all(|k| highest(&baked, &format!("road-{k}")) <= 1));
    }
}

#[test]
fn a_short_bridge_over_a_path_stays_up() {
    let mut town = Town::default();
    with_bridge(&mut town, "road", STREET, [500., 700., 720., 900.], 1);
    town.across("path", WALK, 710., None);
    assert!(town.bake().at("road-1", 710.) >= 40.);
}

#[test]
fn a_long_bridge_over_nothing_stays_up() {
    let mut town = Town::default();
    with_bridge(&mut town, "road", STREET, [300., 600., 700., 1000.], 1);
    assert_eq!(town.bake().at("road-1", 650.), 65.);
}

#[test]
fn a_railway_on_a_bank_goes_on_over_a_brook() {
    let mut town = Town::default();
    town.along("rail-0", RAIL, [100., 700.], (1, false), &[("a", 700.)]);
    town.along(
        "rail-1",
        RAIL,
        [700., 720.],
        (1, true),
        &[("a", 700.), ("b", 720.)],
    );
    town.along("rail-2", RAIL, [720., 1300.], (1, false), &[("b", 720.)]);
    let baked = town.bake();
    assert!((0..3).all(|k| baked.heights(&format!("rail-{k}")).iter().all(|&z| z == 65)));
}

#[test]
fn a_footbridge_with_stairs_alone_is_as_high_as_they_climb() {
    let mut town = Town::default();
    town.along(
        "deck",
        WALK,
        [500., 520.],
        (1, true),
        &[("a", 500.), ("b", 520.)],
    );
    town.along(
        "west",
        "road/steps",
        [494., 500.],
        (0, false),
        &[("a", 500.)],
    );
    town.along(
        "east",
        "road/steps",
        [520., 526.],
        (0, false),
        &[("b", 520.)],
    );
    assert_eq!(town.bake().at("deck", 510.), 30.);
}

#[test]
fn an_overpass_beside_a_stream() {
    // the motorway has a bridge over a stream 30 m from the overpass that crosses it
    let mut town = Town::default();
    with_bridge(
        &mut town,
        "motorway",
        MOTORWAY,
        [100., 730., 750., 1500.],
        1,
    );
    let y = [600., 960., 1040., 1400.];
    let part = |k: usize| [[700., y[k]], [700., y[k + 1]]];
    town.line("over-0", STREET, &part(0), (0, false), &[("s", 360.)]);
    town.line(
        "over-1",
        STREET,
        &[[700., 960.], [700., 1000.], [700., 1040.]],
        (1, true),
        &[("s", 0.), ("n", 80.)],
    );
    town.line("over-2", STREET, &part(2), (0, false), &[("n", 0.)]);
    let baked = town.bake();
    assert_eq!(baked.at("motorway-0", 700.), 0.);
    assert_eq!(highest(&baked, "over-1"), 65);
}

#[test]
fn a_viaduct_without_a_level_goes_over_the_streets() {
    let mut town = Town::default();
    town.along("rail", RAIL, [100., 3000.], (0, true), &[]);
    for (k, x) in [300., 420., 600.].into_iter().enumerate() {
        town.across(&format!("street-{k}"), STREET, x, None);
    }
    town.across("path", WALK, 2500., None);
    let baked = town.bake();
    for x in [300., 360., 420., 500., 600.] {
        assert!(baked.at("rail", x) >= 65., "{x}");
    }
    // over a path alone it is as high as that needs, and where it crosses nothing a low bridge
    assert_eq!(baked.at("rail", 2500.), 40.);
    assert_eq!(baked.at("rail", 1500.), 30.);
}

#[test]
fn two_bridges_of_one_level_that_cross() {
    let cross = |class: [&str; 2], long: f64| {
        let mut town = Town::default();
        with_bridge(&mut town, "a", class[0], [200., 700., 800., 1300.], 1);
        let half = long / 2.;
        town.line(
            "b",
            class[1],
            &[[750., 1000. - half], [750., 1000.3], [750., 1000. + half]],
            (1, true),
            &[],
        );
        town.bake()
    };
    // the longer one goes over, with room for what is beneath
    let baked = cross([STREET, MOTORWAY], 400.);
    assert_eq!(highest(&baked, "b"), 130);
    assert_eq!(baked.at("a-1", 750.), 65.);
    let baked = cross([STREET, WALK], 60.);
    assert_eq!(baked.at("a-1", 750.), 105.);
    // two railways cross at one height
    let baked = cross([RAIL, RAIL], 400.);
    assert_eq!([highest(&baked, "a-1"), highest(&baked, "b")], [65; 2]);
}

#[test]
fn a_bridge_that_ends_at_the_crossing_lies_beneath() {
    // that of the street ends 5 m beside the crossing, over a stream; the shorter one goes over
    let mut town = Town::default();
    with_bridge(&mut town, "street", STREET, [200., 660., 755., 1300.], 1);
    town.line(
        "over",
        STREET,
        &[[750., 965.], [750., 1000.3], [750., 1035.]],
        (1, true),
        &[],
    );
    let baked = town.bake();
    assert!(highest(&baked, "over") > highest(&baked, "street-1"));
}

#[test]
fn a_ramp_does_not_climb_beneath_another_bridge() {
    // the road goes on to a bridge of level 2 that begins 60 m behind the one that crosses it
    let mut town = Town::default();
    town.along("low", MOTORWAY, [100., 760.], (0, false), &[("a", 760.)]);
    town.along("high", MOTORWAY, [760., 1600.], (2, true), &[("a", 760.)]);
    town.line(
        "over",
        STREET,
        &[[700., 700.], [700., 1000.3], [700., 1300.]],
        (1, true),
        &[],
    );
    let baked = town.bake();
    assert_eq!(baked.at("low", 700.), 0.);
    assert!(baked.steepest("low") < 0.051 && baked.steepest("high") < 0.051);
    assert_eq!(baked.at("high", 1300.), 130.);
}

#[test]
fn a_viaduct_keeps_its_height_to_the_last_street_before_a_tunnel() {
    let bake = |street: Option<f64>| {
        let mut town = Town::default();
        town.along("deck", RAIL, [100., 1000.], (1, true), &[("p", 1000.)]);
        town.tunnel("tunnel", RAIL, [1000., 1600.], -1, &[("p", 1000.)]);
        if let Some(x) = street {
            town.across("street", STREET, x, None);
        }
        town.bake()
    };
    // without a street it comes down at its grade
    assert!((bake(None).at("deck", 950.) + 47.5).abs() < 1.);
    let baked = bake(Some(950.));
    assert!(baked.at("deck", 950.) >= 64. && baked.at("deck", 700.) >= 64.);
    assert_eq!(baked.at("deck", 1000.), -65.);
    // where even a steep fall leaves too little way it lies as high as that allows
    let near = bake(Some(990.)).at("deck", 990.);
    assert!((-35. ..=-25.).contains(&near), "{near}");
}

#[test]
fn a_road_that_goes_down_beneath_a_bridge_goes_on_down() {
    // its tunnel begins 40 m behind the bridge
    let mut town = Town::default();
    town.along("low", MOTORWAY, [100., 740.], (0, false), &[("a", 740.)]);
    town.tunnel("tunnel", MOTORWAY, [740., 1200.], -1, &[("a", 740.)]);
    town.line(
        "over",
        STREET,
        &[[700., 700.], [700., 1000.3], [700., 1300.]],
        (1, true),
        &[],
    );
    assert!((town.bake().at("low", 700.) + 45.).abs() < 1.);
}

#[test]
fn no_wall_between_two_bridges_beneath_a_third() {
    // on the ground for 20 m beneath the crossing road, on bridges before and behind
    let mut town = Town::default();
    town.along("a", RAIL, [100., 690.], (1, true), &[("a", 690.)]);
    town.along(
        "b",
        RAIL,
        [690., 710.],
        (0, false),
        &[("a", 690.), ("b", 710.)],
    );
    town.along("c", RAIL, [710., 1300.], (1, true), &[("b", 710.)]);
    town.line(
        "over",
        STREET,
        &[[700., 700.], [700., 1000.3], [700., 1300.]],
        (2, true),
        &[],
    );
    let baked = town.bake();
    assert!(["a", "b", "c"].iter().all(|l| baked.steepest(l) <= 0.036));
}

#[test]
fn a_footbridge_that_shares_a_connector_with_the_track_beneath() {
    let mut town = Town::default();
    town.along("rail", RAIL, [300., 1100.], (0, false), &[("x", 700.)]);
    town.line(
        "walk",
        WALK,
        &[[700., 950.], [700., 1000.], [700., 1050.]],
        (1, true),
        &[("x", 50.)],
    );
    let baked = town.bake();
    assert_eq!([baked.at("rail", 700.), baked.at("rail", 690.)], [0.; 2]);
    assert!(highest(&baked, "walk") >= 65);
}

#[test]
fn a_viaduct_before_a_tunnel_that_comes_down_to_a_junction() {
    // the deck crosses a street on its way to a tunnel, and ends at a junction on the other side
    let mut town = Town::default();
    town.along(
        "lead",
        STREET,
        [600., 640.],
        (0, false),
        &[("s", 600.), ("a", 640.)],
    );
    town.across("side", STREET, 600., Some("s"));
    town.along(
        "deck",
        STREET,
        [640., 760.],
        (1, true),
        &[("a", 640.), ("p", 760.)],
    );
    town.tunnel("tunnel", STREET, [760., 1200.], -1, &[("p", 760.)]);
    town.across("street", STREET, 700., None);
    let baked = town.bake();
    assert!(baked.steepest("lead") <= 0.09, "{}", baked.steepest("lead"));
}

#[test]
fn a_ramp_that_leaves_a_deck_beneath_another() {
    // it leaves 5 m before the place where a third deck crosses it, and comes down at its grade
    let mut town = Town::default();
    town.along("deck", MOTORWAY, [100., 1500.], (2, true), &[("a", 700.)]);
    let far = [1100., 1000. - 200.];
    town.line(
        "ramp",
        MOTORWAY,
        &[[700., 1000.], far],
        (0, false),
        &[("a", 0.)],
    );
    town.line(
        "over",
        STREET,
        &[[705., 600.], [705., 999.], [705., 1400.]],
        (3, true),
        &[],
    );
    let baked = town.bake();
    assert_eq!(baked.at("deck", 700.), 130.);
    assert!(baked.steepest("ramp") <= 0.051);
}

#[test]
fn a_railway_with_only_a_level_beneath_a_bridge_of_that_level() {
    // two tracks of level 1 beside one another; both come down beneath the road's bridge
    let mut town = Town::default();
    town.along("a", RAIL, [100., 1900.], (1, false), &[]);
    town.line("b", RAIL, &[[100., 1004.], [1900., 1004.]], (1, false), &[]);
    town.line(
        "over",
        STREET,
        &[[1000., 700.], [1000., 1000.3], [1000., 1300.]],
        (1, true),
        &[],
    );
    let baked = town.bake();
    assert_eq!([baked.at("a", 1000.), baked.at("b", 1000.)], [0.; 2]);
    assert_eq!([baked.at("a", 400.), baked.at("b", 1600.)], [65.; 2]);
    assert!(highest(&baked, "over") >= 75 && baked.steepest("a") < 0.036);
}

#[test]
fn a_viaduct_without_a_level_beneath_a_flyover_stays_low() {
    let mut town = Town::default();
    town.along("rail", RAIL, [100., 3900.], (0, true), &[]);
    let y = [[2000., 900.], [2000., 1000.3], [2000., 1100.]];
    town.line("flyover", STREET, &y, (1, true), &[]);
    for (k, x) in [1700., 1850., 2150., 2300.].into_iter().enumerate() {
        town.across(&format!("street-{k}"), STREET, x, None);
    }
    let baked = town.bake();
    assert_eq!(
        [baked.at("rail", 2000.), baked.at("rail", 1850.)],
        [30., 65.]
    );
    // 3.0 m, 6.0 m of room over a railway and the deck
    assert_eq!(highest(&baked, "flyover"), 105);
}

#[test]
fn the_height_between_two_bridges_runs_out_along_the_way() {
    // a bridge of level 1 with a walk of its height, and 60 m on one of level 3
    let mut town = Town::default();
    town.line(
        "low",
        STREET,
        &[[600., 1000.], [700., 1000.]],
        (1, true),
        &[("a", 100.)],
    );
    town.line(
        "walk",
        WALK,
        &[[600., 1004.], [700., 1004.]],
        (1, true),
        &[],
    );
    town.along(
        "ramp",
        STREET,
        [700., 760.],
        (0, false),
        &[("a", 700.), ("b", 704.), ("c", 760.)],
    );
    town.along("high", STREET, [760., 1100.], (3, true), &[("c", 760.)]);
    let baked = town.bake();
    // 13 m over 60 m: as evenly as it can
    assert!(baked.steepest("ramp") < 0.23, "{}", baked.steepest("ramp"));
}

#[test]
fn a_bridge_between_two_junctions_goes_from_bank_to_bank() {
    // one line, whose bridge begins and ends where streets on the ground meet it: too short to climb to its height
    for long in [40., 90.] {
        let mut town = Town::default();
        let ends = [600., 600. + long];
        for (id, x) in ["c", "d"].into_iter().zip(ends) {
            town.across(&format!("street-{id}"), STREET, x, Some(id));
        }
        with_bridge(&mut town, "road", STREET, [500., ends[0], ends[1], 900.], 1);
        let baked = town.bake();
        let middle = baked.at("road-1", 600. + long / 2.);
        assert!(middle >= 1., "{long}: {middle}");
    }
}
