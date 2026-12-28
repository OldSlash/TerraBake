//! What a level alone comes to on made-up lines, baked in one tile of 10 km: heights in
//! decimetres at places along a line.
use super::*;

pub(in super::super) const RAIL: &str = "rail/standard_gauge";
const TRAM: &str = "rail/tram";
pub(in super::super) const STREET: &str = "road/residential";
pub(in super::super) const WALK: &str = "road/footway";

/// Lines by name: class, points in metres, level, whether it is a bridge, and the connectors
/// with the metres along the line.
#[derive(Default)]
pub(in super::super) struct Town {
    lines: Vec<Segment>,
}
impl Town {
    pub(in super::super) fn line(
        &mut self,
        id: &str,
        class: &str,
        pts: &[P],
        (level, bridge): (i32, bool),
        connectors: &[(&str, f64)],
    ) {
        let flags = if bridge {
            r#"[{"values":["is_bridge"]}]"#
        } else {
            ""
        };
        self.flagged(id, class, pts, (level, flags), connectors);
    }
    /// A tunnel along y = 1000.
    pub(in super::super) fn tunnel(
        &mut self,
        id: &str,
        class: &str,
        x: [f64; 2],
        level: i32,
        at: &[(&str, f64)],
    ) {
        let at: Vec<_> = at.iter().map(|c| (c.0, c.1 - x[0])).collect();
        let flags = r#"[{"values":["is_tunnel"]}]"#;
        self.flagged(id, class, &x.map(|x| [x, 1000.]), (level, flags), &at);
    }
    fn flagged(
        &mut self,
        id: &str,
        class: &str,
        pts: &[P],
        (level, flags): (i32, &str),
        connectors: &[(&str, f64)],
    ) {
        let s = settings::shipped().unwrap();
        let g = grid();
        let (subtype, class) = class.split_once('/').unwrap();
        let total: f64 = pts.windows(2).map(|w| len(w[0], w[1])).sum();
        let connectors: Vec<Value> = connectors
            .iter()
            .map(|(id, at)| json!({"connector_id": id, "at": at / total}))
            .collect();
        let fields = Attributes {
            subtype,
            class,
            subclass: "",
            flags,
            levels: &json!([{ "value": level }]).to_string(),
            widths: "",
            connectors: &json!(connectors).to_string(),
            access: "",
            lanes: vec![],
            structures: vec![],
        };
        let line: Vec<P> = pts.iter().map(|&p| g.inverse(p)).collect();
        let row = Row {
            id: id.into(),
            layer: 2,
            ..Row::default()
        };
        self.lines
            .push(parse(row, &line, &g, &s, &fields).expect("a segment"));
    }
    /// A line along y = 1000 from `x`, with a vertex at every connector.
    pub(in super::super) fn along(
        &mut self,
        id: &str,
        class: &str,
        x: [f64; 2],
        how: (i32, bool),
        at: &[(&str, f64)],
    ) {
        let mut pts = vec![x[0]];
        pts.extend(at.iter().map(|c| c.1).filter(|&c| c > x[0] && c < x[1]));
        pts.push(x[1]);
        let pts: Vec<P> = pts.into_iter().map(|x| [x, 1000.]).collect();
        let at: Vec<_> = at.iter().map(|c| (c.0, c.1 - x[0])).collect();
        self.line(id, class, &pts, how, &at);
    }
    /// A line of level 0 across y = 1000 at `x`, sharing the connector there if it has one.
    pub(in super::super) fn across(
        &mut self,
        id: &str,
        class: &str,
        x: f64,
        connector: Option<&str>,
    ) {
        let pts = [[x, 940.], [x, 1000.], [x, 1060.]];
        let at: Vec<_> = connector.iter().map(|&c| (c, 60.)).collect();
        self.line(id, class, &pts, (0, false), &at);
    }
    pub(in super::super) fn bake(self) -> Baked {
        let mut tiles = Tiles::from([([0, 0], vec![])]);
        let mut stats = report::Chunk::default();
        let s = settings::shipped().unwrap();
        let bridges = bridges::Bridges::default();
        bake(self.lines, &bridges, &grid(), &s, &mut tiles, &mut stats).unwrap();
        let mut lines = HashMap::new();
        for r in &tiles[&[0, 0]] {
            let pts: Vec<P> = r.parts[0]
                .pts
                .iter()
                .map(|p| xy(*p).map(|x| x / 10.))
                .collect();
            let zs = if r.zs.is_empty() {
                vec![0; pts.len()]
            } else {
                r.zs.clone()
            };
            lines.insert(r.id.to_string(), (pts, zs));
        }
        Baked { lines, stats }
    }
}
fn grid() -> Grid {
    Grid::new([137.64, 36.26], None, 10000., 0.1).unwrap()
}

pub(in super::super) struct Baked {
    lines: HashMap<String, (Vec<P>, Vec<i32>)>,
    stats: report::Chunk,
}
impl Baked {
    pub(in super::super) fn heights(&self, id: &str) -> &[i32] {
        &self.lines[id].1
    }
    /// The height of a line along y = 1000 at `x`.
    pub(in super::super) fn at(&self, id: &str, x: f64) -> f64 {
        let (pts, zs) = &self.lines[id];
        let i = pts.partition_point(|p| p[0] <= x).clamp(1, pts.len() - 1);
        let t = (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
        let [a, b] = [zs[i - 1], zs[i]].map(f64::from);
        a + (b - a) * t
    }
    /// The steepest metre per metre of a line, its heights rounded to decimetres.
    pub(in super::super) fn steepest(&self, id: &str) -> f64 {
        let (pts, zs) = &self.lines[id];
        (pts.windows(2).zip(zs.windows(2)))
            .map(|(p, z)| (f64::from((z[1] - z[0]).abs()) - 1.).max(0.) / 10. / len(p[0], p[1]))
            .fold(0., f64::max)
    }
    fn all_on_the_ground(&self) {
        for (id, (_, zs)) in &self.lines {
            assert!(zs.iter().all(|&z| z == 0), "{id}: {zs:?}");
        }
    }
}

#[test]
fn tram_in_a_street() {
    let mut town = Town::default();
    let names: Vec<String> = (1..10).map(|k| format!("c{k}")).collect();
    let at: Vec<(&str, f64)> = (names.iter().zip(1..))
        .map(|(n, k)| (n.as_str(), 100. * f64::from(k)))
        .collect();
    town.along("tram", TRAM, [0., 1000.], (1, false), &at);
    for &(name, x) in &at {
        town.across(&format!("street-{name}"), STREET, x, Some(name));
    }
    town.bake().all_on_the_ground();
}

#[test]
fn railway_on_a_bank() {
    // one track stands at its level, a tram has nothing that holds it up
    for (class, z) in [(RAIL, 65), (TRAM, 0)] {
        let mut town = Town::default();
        town.along("rail", class, [100., 900.], (1, false), &[]);
        let baked = town.bake();
        assert!(baked.heights("rail").iter().all(|&h| h == z), "{class}");
        let [_, lengths, _] = baked.stats.levels;
        assert!(
            (lengths[usize::from(z > 0)] - 800.).abs() < 0.2,
            "{lengths:?}"
        );
        assert_eq!(lengths[usize::from(z == 0)], 0.);
    }
}

#[test]
fn viaduct_without_a_bridge_flag() {
    // once as one segment and once as segments of 97 m
    for step in [2000., 97.] {
        let mut town = Town::default();
        let ends: Vec<f64> = (0..)
            .map(|k| f64::from(k) * step)
            .take_while(|&x| x < 2000.)
            .collect();
        for (k, &x) in ends.iter().enumerate() {
            let (a, b) = (format!("j{k}"), format!("j{}", k + 1));
            let to = (x + step).min(2000.);
            town.along(
                &format!("rail{k:02}"),
                TRAM,
                [x, to],
                (1, false),
                &[(&a, x), (&b, to)],
            );
        }
        for k in 0..5 {
            town.across(
                &format!("street{k}"),
                STREET,
                800. + 90. * f64::from(k),
                None,
            );
        }
        let baked = town.bake();
        let on = |x: f64| {
            let k = ends.iter().rposition(|&a| a <= x).unwrap();
            baked.at(&format!("rail{k:02}"), x)
        };
        for x in (800..=1160).step_by(10) {
            assert!(
                (on(f64::from(x)) - 65.).abs() < 0.6,
                "{x}: {}",
                on(f64::from(x))
            );
        }
        // 6.5 m at 3.5 % are 186 m
        for (x, z) in [
            (700., 30.),
            (1260., 30.),
            (612., 0.),
            (1348., 0.),
            (300., 0.),
        ] {
            assert!((on(x) - z).abs() <= 1., "{step}, {x}: {}", on(x));
        }
        for k in 0..ends.len() {
            assert!(baked.steepest(&format!("rail{k:02}")) < 0.0351);
        }
        let [_, [ground, held], _] = baked.stats.levels;
        assert!(
            (held - 731.4).abs() < 1. && (ground + held - 2000.).abs() < 0.2,
            "{held}"
        );
        assert_eq!(baked.stats.levels[0], [0., 0.]);
    }
}

#[test]
fn one_street_under_it() {
    let mut town = Town::default();
    town.along("rail", TRAM, [0., 2000.], (1, false), &[]);
    town.across("street", STREET, 900., None);
    let baked = town.bake();
    assert_eq!(baked.heights("rail"), [0, 0, 65, 0, 0]);
    assert!((baked.at("rail", 800.) - 30.).abs() < 1.);
    assert_eq!([600., 1200.].map(|x| baked.at("rail", x)), [0., 0.]);
    assert!(baked.steepest("rail") < 0.0351);
    assert_eq!(baked.heights("street"), [0, 0]);
}

#[test]
fn crossing_between_two_level_crossings() {
    let near = |d: f64| {
        let mut town = Town::default();
        let at = [("west", 500. - d), ("east", 500. + 60.)];
        town.along("tram", TRAM, [0., 1000.], (1, false), &at);
        town.across("street-west", STREET, 500. - d, Some("west"));
        town.across("street-east", STREET, 560., Some("east"));
        town.across("between", STREET, 500., None);
        town.bake()
    };
    near(60.).all_on_the_ground();
    // one of them farther than the climb, both within held_m
    near(195.).all_on_the_ground();
    // a street farther away does not count
    let baked = near(205.);
    assert_eq!(baked.at("tram", 500.), 65.);
    assert_eq!([295., 560.].map(|x| baked.at("tram", x)), [0., 0.]);
}

#[test]
fn walks_that_meet_it_do_not_count() {
    let mut town = Town::default();
    town.along(
        "rail",
        TRAM,
        [0., 1000.],
        (1, false),
        &[("west", 440.), ("east", 560.)],
    );
    town.across("path-west", WALK, 440., Some("west"));
    town.across("path-east", WALK, 560., Some("east"));
    town.across("street", STREET, 500., None);
    let baked = town.bake();
    assert_eq!(baked.at("rail", 500.), 65.);
    assert!(baked.steepest("rail") < 0.0351);
    assert_eq!(baked.heights("path-west").iter().max(), Some(&0));
}

#[test]
fn street_between_two_crossings() {
    let mut town = Town::default();
    town.along("rail", TRAM, [0., 2000.], (1, false), &[("level", 1060.)]);
    town.across("under-west", STREET, 980., None);
    town.across("under-east", STREET, 1140., None);
    town.across("street", STREET, 1060., Some("level"));
    let baked = town.bake();
    assert_eq!(
        [980., 1060., 1140.].map(|x| baked.at("rail", x)),
        [65., 0., 65.]
    );
    assert_eq!(baked.heights("street"), [0, 0]);
}

#[test]
fn a_bridge_at_one_end() {
    let mut town = Town::default();
    town.along("bridge", TRAM, [0., 300.], (1, true), &[("b", 300.)]);
    for k in 0..8 {
        let x = 300. + 100. * f64::from(k);
        let names = [k, k + 1].map(|k| {
            if k == 0 {
                "b".to_owned()
            } else {
                format!("r{k}")
            }
        });
        let at = [(names[0].as_str(), x), (names[1].as_str(), x + 100.)];
        town.along(&format!("rail{k}"), TRAM, [x, x + 100.], (1, false), &at);
    }
    let baked = town.bake();
    assert_eq!(baked.heights("bridge"), [65, 65]);
    assert_eq!(baked.heights("rail0"), [65, 30]);
    assert_eq!(baked.heights("rail1")[..2], [30, 0]);
    assert_eq!(baked.heights("rail3"), [0, 0]);
}

#[test]
fn between_two_bridges() {
    // held up over 180 m whatever meets it, and over 560 m if nothing on the ground does
    for (gap, path, middle) in [
        (180., true, 65.),
        (560., false, 65.),
        (560., true, 0.),
        (620., false, 0.),
    ] {
        let mut town = Town::default();
        town.along("west", TRAM, [0., 200.], (1, true), &[("w", 200.)]);
        let half = 200. + gap / 2.;
        let at = [("w", 200.), ("half", half), ("e", 200. + gap)];
        town.along("rail", TRAM, [200., 200. + gap], (1, false), &at);
        town.along(
            "east",
            TRAM,
            [200. + gap, 1000.],
            (1, true),
            &[("e", 200. + gap)],
        );
        if path {
            town.across("path", WALK, half, Some("half"));
        }
        let baked = town.bake();
        let z = baked.at("rail", half);
        assert!((z - middle).abs() <= 1.5, "{gap}: {z}");
        let bridges = baked.heights("west").iter().chain(baked.heights("east"));
        assert_eq!(bridges.min(), Some(&65));
    }
}

#[test]
fn from_a_bridge_to_an_end_that_nothing_meets() {
    // a walk over a lake: it has no ground to come down to, unless a path meets its end
    for (path, end) in [(false, 65), (true, 0)] {
        let mut town = Town::default();
        town.along("bridge", WALK, [0., 200.], (1, true), &[("b", 200.)]);
        town.along(
            "walk",
            WALK,
            [200., 320.],
            (1, false),
            &[("b", 200.), ("e", 320.)],
        );
        if path {
            town.along("path", WALK, [320., 400.], (0, false), &[("e", 320.)]);
        }
        let baked = town.bake();
        assert_eq!(baked.heights("walk").last(), Some(&end));
    }
}

#[test]
fn two_levels_alone_and_a_bridge_over_one() {
    let mut town = Town::default();
    town.along("low", TRAM, [0., 2000.], (1, false), &[]);
    // level 2 over level 1, which lies on the ground: over a railway on the ground
    town.line("high", TRAM, &[[500., 0.], [500., 2000.]], (2, false), &[]);
    // a bridge of the same level clears it as well
    town.line(
        "bridge",
        STREET,
        &[[1500., 900.], [1500., 1100.]],
        (1, true),
        &[],
    );
    let baked = town.bake();
    assert!(baked.heights("low").iter().all(|&z| z == 0));
    assert_eq!(baked.heights("high").iter().max(), Some(&75));
    assert_eq!(baked.heights("bridge").iter().max(), Some(&75));
    assert_eq!(baked.heights("bridge")[0], 65);
}

#[test]
fn a_walk_over_a_street() {
    let mut town = Town::default();
    town.along("z", WALK, [0., 100.], (0, false), &[("z", 100.)]);
    town.along(
        "a",
        WALK,
        [100., 480.],
        (1, false),
        &[("z", 100.), ("a", 480.)],
    );
    town.along(
        "b",
        WALK,
        [480., 520.],
        (1, false),
        &[("a", 480.), ("b", 520.)],
    );
    town.along("c", WALK, [520., 1000.], (0, false), &[("b", 520.)]);
    town.across("street", STREET, 500., None);
    let baked = town.bake();
    // 5 m over the street and a thin deck; on the ground 70 m farther at 8 %
    assert_eq!(baked.at("b", 500.), 56.);
    assert_eq!(baked.heights("a").first(), Some(&0));
    assert!((baked.at("a", 440.) - 8.).abs() <= 1. && baked.steepest("a") < 0.081);
    // where a walk on the ground begins, only its first edge slopes
    assert_eq!(baked.at("b", 520.), 40.);
    assert_eq!(baked.heights("c").last(), Some(&0));
}

#[test]
fn a_ramp_at_the_end_of_a_bridge() {
    // the bridge goes on as a stretch with only a level, a ramp of level 0 ends there too
    let mut town = Town::default();
    let motorway = "road/motorway";
    town.along("bridge", motorway, [0., 400.], (1, true), &[("end", 400.)]);
    town.along("on", motorway, [400., 1500.], (1, false), &[("end", 400.)]);
    town.line(
        "ramp",
        motorway,
        &[[100., 700.], [400., 1000.]],
        (0, false),
        &[("end", 300. * 2f64.sqrt())],
    );
    let baked = town.bake();
    assert_eq!(baked.heights("bridge"), [65, 65]);
    assert!((baked.at("on", 465.) - 32.5).abs() <= 1. && baked.at("on", 600.) == 0.);
    assert_eq!(baked.heights("ramp").last(), Some(&65));
}

#[test]
fn a_walk_beside_stairs_from_below() {
    let mut town = Town::default();
    town.along("walk", WALK, [0., 500.], (1, false), &[("top", 300.)]);
    let stairs = [[300., 1000.], [300., 1004.]];
    town.line("stairs", "road/steps", &stairs, (-1, false), &[("top", 0.)]);
    let baked = town.bake();
    assert_eq!(baked.heights("walk").iter().min(), Some(&0));
}

/// Four tracks side by side, `gap` apart. The first is a bridge from 500 to 1 000 m; streets cross
/// under all of them without connectors, at so many metres, and roads on the ground meet the
/// second track.
fn railway(gap: f64, under: &[f64], roads: &[f64]) -> Baked {
    let mut town = Town::default();
    for k in 0..4 {
        let y = 1000. + gap * f64::from(k);
        let id = format!("track{k}");
        if k == 0 {
            let bridge = [("a", 500.), ("b", 1000.)];
            town.line(
                "west",
                RAIL,
                &[[0., y], [500., y]],
                (1, false),
                &bridge[..1],
            );
            town.line(
                &id,
                RAIL,
                &[[500., y], [1000., y]],
                (1, true),
                &[("a", 0.), ("b", 500.)],
            );
            town.line(
                "east",
                RAIL,
                &[[1000., y], [2500., y]],
                (1, false),
                &[("b", 0.)],
            );
            continue;
        }
        let mut pts = vec![[0., y]];
        let mut at = vec![];
        if k == 1 {
            pts.extend(roads.iter().map(|&x| [x, y]));
            at.extend(roads.iter().map(|&x| ("road", x)));
        }
        pts.push([2500., y]);
        town.line(&id, RAIL, &pts, (1, false), &at);
    }
    for &x in roads {
        let y = 1000. + gap;
        town.line(
            "road",
            STREET,
            &[[x, y - 1.], [x, y], [x, y + 1.]],
            (0, false),
            &[("road", 1.)],
        );
    }
    for &x in under {
        town.line(
            &format!("under{x}"),
            STREET,
            &[[x, 900.], [x, 1100.]],
            (0, false),
            &[],
        );
    }
    town.bake()
}

#[test]
fn the_tracks_of_one_railway() {
    // judged one by one they would come down between the streets and beside the bridge
    let baked = railway(4., &[1500., 2000.], &[]);
    for id in ["west", "track0", "east", "track1", "track2", "track3"] {
        let zs = baked.heights(id);
        assert!(zs.iter().all(|&z| z == 65), "{id}: {zs:?}");
    }
    // farther apart each is a railway of its own: only the one a road meets comes down
    let baked = railway(12., &[], &[2000.]);
    assert_eq!(baked.at("track1", 2000.), 0.);
    for id in ["east", "track2", "track3"] {
        assert!(baked.heights(id).iter().all(|&z| z == 65), "{id}");
    }
}

#[test]
fn a_road_on_the_ground_that_meets_a_railway() {
    // it meets one track, and all of them come down to it over the 186 m that takes; a street
    // that crosses them there without a connector is a level crossing
    let baked = railway(4., &[2050.], &[2000.]);
    for id in ["east", "track1", "track2", "track3"] {
        let at = [2000., 2100., 1750., 2250.].map(|x| baked.at(id, x));
        assert!(at[0] == 0. && (at[1] - 35.).abs() <= 1.5, "{id}: {at:?}");
        assert_eq!(at[2..], [65., 65.], "{id}");
        assert!(baked.steepest(id) < 0.0351, "{id}");
    }
    assert_eq!(baked.heights("road").iter().max(), Some(&0));
    // beside a bridge they stay up, whatever meets one of them
    let baked = railway(4., &[], &[750.]);
    assert_eq!(baked.heights("track1").iter().min(), Some(&65));
}
