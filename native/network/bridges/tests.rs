//! Bridges on made-up lines, baked in one tile of 10 km: widths and heights in decimetres.
use super::*;

const ROAD: &str = "primary";
const WALK: &str = "footway";
const STEPS: &str = "steps";

/// Lines by name: class, points in metres, level and whether it is a bridge, with the connectors at
/// their ends and in between by the metres along the line.
#[derive(Default)]
struct Town {
    lines: Vec<Segment>,
    bridges: Bridges,
}
impl Town {
    fn line(&mut self, id: &str, class: &str, pts: &[P], level: i32, joins: &[(&str, f64)]) {
        self.wide(id, class, pts, level, joins, "", &[]);
    }
    /// A railway, its class with "rail/" before it.
    fn rail(&mut self, id: &str, class: &str, pts: &[P], level: i32, joins: &[(&str, f64)]) {
        self.line(id, &format!("rail/{class}"), pts, level, joins);
    }
    #[allow(clippy::too_many_arguments)]
    fn wide(
        &mut self,
        id: &str,
        class: &str,
        pts: &[P],
        level: i32,
        joins: &[(&str, f64)],
        widths: &str,
        lanes: &[Lanes],
    ) {
        let s = settings::shipped().unwrap();
        let g = grid();
        let total: f64 = pts.windows(2).map(|w| len(w[0], w[1])).sum();
        let joins: Vec<Value> = joins
            .iter()
            .map(|(id, at)| json!({"connector_id": id, "at": at / total}))
            .collect();
        let rail = class.strip_prefix("rail/");
        let fields = Attributes {
            subtype: if rail.is_some() { "rail" } else { "road" },
            class: rail.unwrap_or(class),
            subclass: "",
            flags: if level > 0 {
                r#"[{"values":["is_bridge"]}]"#
            } else {
                ""
            },
            levels: &json!([{ "value": level }]).to_string(),
            widths,
            connectors: &json!(joins).to_string(),
            access: "",
            lanes: lanes.to_vec(),
            structures: vec![],
        };
        let line: Vec<P> = pts.iter().map(|&p| g.inverse(p)).collect();
        let row = Row {
            id: id.into(),
            layer: 2,
            ..Row::default()
        };
        let line = parse(row, &line, &g, &s, &fields).expect("a segment");
        self.lines.push(line);
    }
    /// A road over a river from (0, 1000) to (300, 1000): a bridge of `level` between two streets on
    /// the ground, which side streets meet at its ends.
    fn river(&mut self, level: i32) {
        let deck = [[0., 1000.], [150., 1000.], [300., 1000.]];
        self.line("deck", ROAD, &deck, level, &[("a", 0.), ("b", 300.)]);
        for (end, x, to) in [("a", 0., -200.), ("b", 300., 500.)] {
            let id = format!("street-{end}");
            self.line(&id, ROAD, &[[x, 1000.], [to, 1000.]], 0, &[(end, 0.)]);
            let id = format!("side-{end}");
            let side = [[x, 1000.], [x, 1200.]];
            self.line(&id, "residential", &side, 0, &[(end, 0.)]);
        }
    }
    /// The outline of a bridge: a box.
    fn outline(&mut self, [x0, y0, x1, y1]: [f64; 4]) {
        let ring = vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
        self.bridges.outlines.extend(Outline::new(vec![ring], 1));
    }
    fn bake(self) -> HashMap<String, Line> {
        let mut tiles = Tiles::from([([0, 0], vec![])]);
        let mut stats = report::Chunk::default();
        let s = settings::shipped().unwrap();
        super::super::bake(
            self.lines,
            &self.bridges,
            &grid(),
            &s,
            &mut tiles,
            &mut stats,
        )
        .unwrap();
        let mut lines = HashMap::new();
        for r in &tiles[&[0, 0]] {
            let pts = r.parts[0].pts.iter().map(|p| xy(*p).map(|x| x / 10.));
            let pts: Vec<P> = pts.collect();
            let zs = if r.zs.is_empty() {
                vec![0; pts.len()]
            } else {
                r.zs.clone()
            };
            let spans = r.road.as_ref().unwrap().spans.clone();
            lines.insert(r.id.to_string(), (pts, zs, spans));
        }
        lines
    }
}
fn grid() -> Grid {
    Grid::new([137.64, 36.26], None, 10000., 0.1).unwrap()
}
type Line = (Vec<P>, Vec<i32>, Vec<i32>);
/// The height in metres of a line from west to east at `x`.
fn at((pts, zs, _): &Line, x: f64) -> f64 {
    let i = pts.partition_point(|p| p[0] <= x).clamp(1, pts.len() - 1);
    let t = (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
    let [a, b] = [zs[i - 1], zs[i]].map(|z| f64::from(z) / 10.);
    a + (b - a) * t
}
/// The width spans of a line: value, first and last vertex.
fn widths((_, _, spans): &Line) -> Vec<[i32; 3]> {
    let spans = spans.as_chunks::<4>().0.iter();
    let widths = spans.filter(|s| s[0] == WIDTH);
    widths.map(|s| [s[1], s[2], s[3]]).collect()
}

#[test]
fn the_width_of_a_bridge_road_comes_from_its_lanes() {
    let rules = settings::shipped().unwrap().bridges;
    let bridge = (BRIDGE, 0, 0.2, 0.8);
    let width = |stated: Option<i32>, lanes: &[Lanes]| {
        let mut spans = vec![bridge];
        spans.extend(stated.map(|w| (WIDTH, w, 0., 1.)));
        let metres = widen(&mut spans, lanes, 1000., &rules);
        let kept = spans.into_iter().filter(|s| s.0 == WIDTH);
        (kept.map(|s| (s.1, s.2, s.3)).collect::<Vec<_>>(), metres)
    };
    // five lanes one way, and on for 30 m on the ground
    let (spans, metres) = width(None, &[(0.2, 0.8, 5)]);
    assert_eq!(
        spans.iter().map(|s| s.0).collect::<Vec<_>>(),
        [173, 173, 173]
    );
    assert!((spans[0].1 - 0.17).abs() < 1e-9 && (spans[2].2 - 0.83).abs() < 1e-9);
    assert_eq!(metres.map(|m| m.round()), [600., 0., 0., 0.]);
    // a ramp of one lane
    assert_eq!(width(None, &[(0.2, 0.8, 1)]).0[1].0, 43);
    // no lanes known: as before
    let (spans, metres) = width(Some(90), &[]);
    assert_eq!((spans, metres[3].round()), (vec![(90, 0., 1.)], 600.));
    assert_eq!(width(None, &[]).0, []);
    // the width of the whole street gives way, on the bridge alone
    let (spans, metres) = width(Some(305), &[(0.2, 0.8, 2)]);
    assert_eq!(spans, [(305, 0., 0.2), (75, 0.2, 0.8), (305, 0.8, 1.)]);
    assert_eq!(metres[2].round(), 600.);
    // one that fits stays
    let (spans, metres) = width(Some(80), &[(0.2, 0.8, 2)]);
    assert_eq!((spans, metres[1].round()), (vec![(80, 0., 1.)], 600.));
}

#[test]
fn walks_beside_a_roadway_have_its_height() {
    let mut town = Town::default();
    town.river(3);
    for (id, y) in [("north", 1010.), ("south", 990.)] {
        town.line(id, WALK, &[[2., y], [298., y]], 3, &[]);
    }
    // a footbridge of its own, farther off
    town.line("alone", WALK, &[[0., 960.], [300., 960.]], 3, &[]);
    let lines = town.bake();
    let deck = &lines["deck"];
    assert!(at(deck, 150.) > 8. && at(deck, 0.) == 0., "{:?}", deck.1);
    for id in ["north", "south"] {
        for k in 1..30 {
            let x = 10. * f64::from(k);
            let (a, b) = (at(&lines[id], x), at(deck, x));
            assert!((a - b).abs() <= 0.11, "{id} at {x}: {a}, the road {b}");
        }
    }
    assert!(lines["alone"].1.iter().all(|&z| z == 195));
}

#[test]
fn an_outline_holds_a_walk_farther_off_or_a_level_lower() {
    for (y, level) in [(1016., 2), (1007., 1)] {
        let mut town = Town::default();
        town.river(2);
        town.line("walk", WALK, &[[2., y], [298., y]], level, &[]);
        town.outline([-5., 985., 305., 1020.]);
        let lines = town.bake();
        for x in [20., 90., 150., 260.] {
            let (a, b) = (at(&lines["walk"], x), at(&lines["deck"], x));
            assert!(
                (a - b).abs() <= 0.11,
                "level {level} at {x}: {a}, the road {b}"
            );
        }
    }
    // a road of its own level on the outline is the walk's, not the one above it
    let mut town = Town::default();
    town.river(2);
    town.line("lower", ROAD, &[[0., 1004.], [300., 1004.]], 1, &[]);
    town.line("walk", WALK, &[[0., 1012.], [300., 1012.]], 1, &[]);
    town.outline([-5., 985., 305., 1020.]);
    let lines = town.bake();
    assert_eq!(at(&lines["walk"], 150.), at(&lines["lower"], 150.));
}

#[test]
fn the_edges_in_an_outline_say_what_it_is_built_as() {
    let spans = |outline: bool| {
        let mut town = Town::default();
        town.river(1);
        if outline {
            town.outline([-5., 960., 305., 1040.]);
        }
        let deck = &town.bake()["deck"];
        let spans = deck.2.as_chunks::<4>().0.iter();
        spans.filter(|s| s[0] == STRUCTURE).count()
    };
    assert_eq!((spans(false), spans(true)), (0, 1));
}
#[test]
fn a_walk_on_a_bridge_does_not_hold_the_street_beneath() {
    let mut town = Town::default();
    let walk = [[0., 1000.], [50., 1000.], [100., 1000.]];
    town.line("walk", "footway", &walk, 1, &[("c", 50.)]);
    let street = [[50., 900.], [50., 1000.], [50., 1100.]];
    town.line("street", "residential", &street, 0, &[("c", 100.)]);
    let baked = town.bake();
    assert!(baked["street"].1.iter().all(|&z| z == 0));
}
#[test]
fn a_railway_on_a_bridge_does_not_hold_the_streets_that_meet_beneath() {
    let mut town = Town::default();
    let street = |town: &mut Town, id: &str, to: P| {
        town.line(id, "residential", &[[50., 1000.], to], 0, &[("c", 0.)]);
    };
    street(&mut town, "north", [50., 1100.]);
    street(&mut town, "south", [50., 900.]);
    town.rail(
        "rail",
        "standard_gauge",
        &[[-300., 1000.], [50., 1000.], [400., 1000.]],
        2,
        &[("c", 350.)],
    );
    let baked = town.bake();
    for id in ["north", "south"] {
        assert!(
            baked[id].1.iter().all(|&z| z == 0),
            "{id}: {:?}",
            baked[id].1
        );
    }
    assert!(at(&baked["rail"], 50.) > 4.);
}
#[test]
fn two_carriageways_are_one_deck_by_an_outline_alone() {
    let town = |outline: bool, y: f64| {
        let mut town = Town::default();
        town.river(3);
        let two = [[0., y], [150., y], [300., y]];
        let joins = [("c", 0.), ("d", 300.)];
        // of a class that climbs more steeply, so that it lies higher
        town.wide("two", "secondary", &two, 2, &joins, "", &[(0., 1., 2)]);
        for (end, x) in [("c", 0.), ("d", 300.)] {
            let on = if end == "c" { -200. } else { 500. };
            for (name, to) in [("side", [x, y + 200.]), ("on", [on, y])] {
                let id = format!("{name}-{end}");
                town.line(&id, "secondary", &[[x, y], to], 0, &[(end, 0.)]);
            }
        }
        if outline {
            town.outline([-5., 960., 305., 1030.]);
        }
        town.bake()
    };
    let apart = town(false, 1016.);
    assert!(at(&apart["two"], 150.) > at(&apart["deck"], 150.) + 0.5);
    assert_eq!(widths(&apart["two"])[0][0], 75);
    let one = town(true, 1016.);
    for x in [30., 150., 270.] {
        let (a, b) = (at(&one["two"], x), at(&one["deck"], x));
        assert!((a - b).abs() <= 0.11, "at {x}: {a}, the first {b}");
    }
    // the strip between them, 16 m less the halves of 7.5 and 14 m, is shared out
    assert_eq!(widths(&one["two"])[0][0], 128);
    assert_eq!(widths(&one["deck"])[0][0], 193);
    // one over the other: a bridge of two storeys
    let storeys = town(true, 1004.);
    assert_eq!(storeys["two"].1, town(false, 1004.)["two"].1);
}

#[test]
fn a_walk_goes_by_no_expressway_and_by_no_two_heights() {
    // nearer than its road an expressway of the same level that climbs to one two levels up
    let ramp = |class: &str, outline: bool| {
        let mut town = Town::default();
        town.river(1);
        town.line("walk", WALK, &[[2., 1012.], [298., 1012.]], 1, &[]);
        town.line(
            "ramp",
            class,
            &[[0., 1020.], [150., 1020.]],
            1,
            &[("m", 150.)],
        );
        town.line(
            "high",
            class,
            &[[150., 1020.], [300., 1020.]],
            3,
            &[("m", 0.)],
        );
        if outline {
            town.outline([-5., 985., 305., 1032.]);
        }
        town.bake()
    };
    let lines = ramp("motorway", false);
    assert!(at(&lines["ramp"], 140.) > 15., "{:?}", lines["ramp"].1);
    for x in [20., 90., 150., 260.] {
        let (a, b) = (at(&lines["walk"], x), at(&lines["deck"], x));
        assert!((a - b).abs() <= 0.11, "at {x}: {a}, the road {b}");
    }
    // whatever it goes by, it never jumps
    for lines in [ramp("motorway", true), ramp(ROAD, true), ramp(ROAD, false)] {
        let (pts, zs, _) = &lines["walk"];
        for (p, z) in pts.windows(2).zip(zs.windows(2)) {
            let rise = f64::from((z[1] - z[0]).abs()) / 10.;
            assert!(rise <= 0.25 * len(p[0], p[1]) + 0.6, "{pts:?} {zs:?}");
        }
    }
}

#[test]
fn stairs_drawn_over_their_bridge_end_at_its_sidewalk() {
    let mut town = Town::default();
    town.river(1);
    let walk = [[2., 1010.], [150., 1010.], [298., 1010.]];
    town.line("walk", WALK, &walk, 1, &[("top", 148.)]);
    // a link of level 2 from the walk, and the stairs down from it: 2 up, 1 below
    town.line(
        "link",
        WALK,
        &[[150., 1010.], [150., 1013.]],
        2,
        &[("top", 0.), ("turn", 3.)],
    );
    let stairs = [[150., 1013.], [156., 1013.]];
    town.line("upper", STEPS, &stairs, 2, &[("turn", 0.), ("landing", 6.)]);
    let stairs = [[156., 1013.], [156., 1030.]];
    town.line(
        "lower",
        STEPS,
        &stairs,
        1,
        &[("landing", 0.), ("foot", 17.)],
    );
    town.line(
        "path",
        WALK,
        &[[100., 1030.], [156., 1030.], [200., 1030.]],
        0,
        &[("foot", 56.)],
    );
    let lines = town.bake();
    let top = (at(&lines["walk"], 150.) * 10.).round() as i32;
    assert_eq!(top, 65);
    for id in ["link", "upper", "lower"] {
        assert!(
            lines[id].1.iter().all(|&z| z <= top),
            "{id} {:?}",
            lines[id].1
        );
    }
    assert_eq!(lines["link"].1, [65, 65]);
    // as short, but over a road of level 1: it clears it
    let mut town = Town::default();
    town.river(1);
    let over = [[150., 985.], [150., 1013.]];
    town.line("over", ROAD, &over, 2, &[("a2", 0.), ("b2", 28.)]);
    for (id, y) in [("a2", 985.), ("b2", 1013.)] {
        let on = [[150., y], [250., y]];
        town.line(&format!("on-{id}"), ROAD, &on, 1, &[(id, 0.)]);
    }
    let lines = town.bake();
    assert!(
        lines["over"].1.iter().all(|&z| z == 130),
        "{:?}",
        lines["over"].1
    );
}

#[test]
fn a_crossing_of_short_pieces_on_a_bridge_is_level() {
    // two roads that meet on a bridge, and a walk that crosses one of them on it
    let mut town = Town::default();
    town.line(
        "west",
        "secondary",
        &[[-60., 0.], [0., 0.]],
        1,
        &[("w", 0.), ("m", 60.)],
    );
    town.line(
        "east",
        "secondary",
        &[[0., 0.], [14., 0.], [60., 0.]],
        1,
        &[("m", 0.), ("c", 14.), ("e", 60.)],
    );
    town.line(
        "north",
        "secondary",
        &[[0., 0.], [0., 10.], [0., 60.]],
        1,
        &[("m", 0.), ("d", 10.), ("n", 60.)],
    );
    // from the one road over the corner to the other
    town.line(
        "walk",
        "footway",
        &[[14., 0.], [14., 5.], [12., 10.], [0., 10.]],
        1,
        &[("c", 0.), ("d", 22.)],
    );
    for (id, at) in [("w", [-60., 0.]), ("e", [60., 0.]), ("n", [0., 60.])] {
        let [x, y] = at;
        town.line(
            &format!("street-{id}"),
            "residential",
            &[[x - 40., y - 1.], at, [x + 40., y + 1.]],
            0,
            &[(id, 40.01)],
        );
    }
    let lines = town.bake();
    let (_, zs, _) = &lines["walk"];
    let ends = [zs[0], zs[zs.len() - 1]];
    let [low, high] = [ends[0].min(ends[1]), ends[0].max(ends[1])];
    assert!(high < 60, "the roads lie lower than a level there");
    assert!(zs.iter().all(|z| (low..=high).contains(z)), "{zs:?}");
}

#[test]
fn a_light_railway_on_its_own_viaduct_goes_by_no_road() {
    // 5 m beside a road that comes down; once by itself, once with a walk that crosses its tracks on the bridge
    for crossed in [false, true] {
        let mut town = Town::default();
        town.line(
            "road",
            "secondary",
            &[[0., 0.], [60., 0.], [120., 0.]],
            1,
            &[("s", 0.), ("x", 60.)],
        );
        town.line(
            "street",
            "residential",
            &[[0., -50.], [0., 0.], [0., 50.]],
            0,
            &[("s", 50.)],
        );
        town.rail(
            "rail",
            "light_rail",
            &[[-400., 8.], [60., 8.], [500., 8.]],
            1,
            if crossed { &[("y", 460.)] } else { &[] },
        );
        if crossed {
            town.line(
                "walk",
                "footway",
                &[[60., 0.], [60., 8.]],
                1,
                &[("x", 0.), ("y", 8.)],
            );
        }
        let lines = town.bake();
        let z = at(&lines["rail"], 60.);
        assert!(if crossed { z < 6. } else { z >= 6.5 }, "{crossed} {z}");
    }
}

#[test]
fn a_walk_beside_a_bridge_between_two_junctions_goes_from_bank_to_bank() {
    // both lie on the ground at either end, where a street crosses them, and share one height
    let mut town = Town::default();
    town.line(
        "west",
        "primary",
        &[[-100., 0.], [0., 0.]],
        0,
        &[("a", 100.)],
    );
    town.line(
        "road",
        "primary",
        &[[0., 0.], [40., 0.]],
        1,
        &[("a", 0.), ("b", 40.)],
    );
    town.line("east", "primary", &[[40., 0.], [140., 0.]], 0, &[("b", 0.)]);
    for (id, x, on, beside) in [("quay-w", 0., "a", "c"), ("quay-e", 40., "b", "d")] {
        let quay = [[x, -60.], [x, 0.], [x, 8.], [x, 60.]];
        town.line(id, "residential", &quay, 0, &[(on, 60.), (beside, 68.)]);
    }
    town.line(
        "walk",
        "footway",
        &[[0., 8.], [40., 8.]],
        1,
        &[("c", 0.), ("d", 40.)],
    );
    let lines = town.bake();
    for id in ["road", "walk"] {
        let z = at(&lines[id], 20.);
        assert!(z >= 0.1 - 1e-9, "{id}: {z}");
    }
}
