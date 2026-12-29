//! What each rule of the joints does to small maps made up here: which lines meet, who goes on, how
//! strips and decks are cut, and what stays as it is.
use serde_json::json;
use terrabake_glb::{
    Cancel, City, Layer,
    city::Terrain,
    decks,
    drape::Ground,
    lines,
    meets::{self, Does},
    net::Net,
    road_room,
    roads::Roads,
    rules::{self, span},
};
use terrabake_reader::{Part, Row};

mod corrected;

const PRIMARY: u8 = 3;
const SECONDARY: u8 = 4;
const RESIDENTIAL: u8 = 6;
const FOOTWAY: u8 = 11;
const MOTORWAY: u8 = 1;
const TRUNK: u8 = 2;
const PATH: u8 = 13;

/// A road of points east, north and high in metres.
#[derive(Clone)]
struct Road {
    points: Vec<[f64; 3]>,
    class: u8,
    rail: bool,
    oneway: bool,
    spans: Vec<i32>,
    cuts: [u8; 2],
}

fn road(points: &[[f64; 3]]) -> Road {
    Road {
        points: points.to_vec(),
        class: PRIMARY,
        rail: false,
        oneway: false,
        spans: vec![],
        cuts: [0, 0],
    }
}
/// One on the ground.
fn street(points: &[[f64; 2]]) -> Road {
    road(&points.iter().map(|[x, y]| [*x, *y, 0.]).collect::<Vec<_>>())
}
/// One on a bridge 6.5 m high.
fn bridge(points: &[[f64; 2]]) -> Road {
    let high: Vec<_> = points.iter().map(|[x, y]| [*x, *y, 6.5]).collect();
    road(&high).on_a_bridge()
}
impl Road {
    fn edges(&self) -> i32 {
        self.points.len() as i32 - 1
    }
    fn class(mut self, class: u8) -> Road {
        self.class = class;
        self
    }
    fn on_a_bridge(self) -> Road {
        let edges = self.edges();
        self.with(span::BRIDGE, 0, 0, edges)
    }
    fn one_way(mut self) -> Road {
        self.oneway = true;
        self
    }
    fn wide(self, metres: f64) -> Road {
        let edges = self.edges();
        self.with(span::WIDTH, (metres * 10.) as i32, 0, edges)
    }
    fn with(mut self, kind: i32, value: i32, from: i32, to: i32) -> Road {
        self.spans.extend([kind, value, from, to]);
        self
    }
    fn row(&self) -> Row {
        let units = |v: f64| (v * 10.).round() as i32;
        let zs: Vec<i32> = self.points.iter().map(|p| units(p[2])).collect();
        Row {
            layer: 2,
            kind: if self.rail { 2 } else { 1 },
            parts: vec![Part {
                role: 0,
                pts: self
                    .points
                    .iter()
                    .map(|p| [units(p[0]), units(p[1])])
                    .collect(),
            }],
            road: Some(Box::new(terrabake_reader::Road {
                class: self.class,
                oneway: self.oneway,
                spans: self.spans.clone(),
                ..Default::default()
            })),
            zs: if zs.iter().any(|z| *z != 0) {
                zs
            } else {
                vec![]
            },
            cuts: self.cuts,
            ..Row::default()
        }
    }
}

/// A map of 2 x 2 km around the origin; `height`: that of its ground at (east, north), else it is flat.
struct Map {
    city: City,
    ground: Ground,
    roads: Roads,
}
fn map_on(roads: &[Road], height: Option<&dyn Fn(f64, f64) -> f64>) -> Map {
    let header = json!({"unit_m": 0.1, "extent_m": [-1000., -1000., 1000., 1000.]});
    let terrain = height.map(|height| {
        let at = |n: usize| n as f64 * 20. - 1000.;
        let heights = (0..101 * 101).map(|k| height(at(k % 101), at(k / 101)));
        Terrain {
            cell: 20.,
            unit: 0.1,
            first: [-50, -50],
            points: [101, 101],
            heights: heights.map(|h| (h * 10.).round() as i32).collect(),
            anchors: Default::default(),
        }
    });
    let rows = roads.iter().map(Road::row).collect();
    let city = corrected::city(header, rows, terrain);
    let ground = Ground::new(&city);
    let roads = Roads::new(&city, &ground, &Cancel::new()).expect("roads");
    Map {
        city,
        ground,
        roads,
    }
}
fn map(roads: &[Road]) -> Map {
    map_on(roads, None)
}

type Triangle = [[f64; 3]; 3];
impl Map {
    /// The strips on the ground, as triangles of places east, north and up.
    fn strips(&self) -> Vec<Triangle> {
        let strips = lines::strips(&self.roads, &self.ground, 1, &Cancel::new());
        let strips = strips.expect("strips");
        let all = strips.iter().flat_map(|strip| strip.triangles());
        all.map(|t| t.map(|([x, y], z)| [x, y, z])).collect()
    }
    fn decks(&self) -> Layer {
        let made = decks::layers(&self.city, &self.roads, &self.ground, &Cancel::new());
        made.expect("decks").0.remove(0)
    }
    /// The triangles of a colour of what stands.
    fn bodies(&self, colour: [u8; 3]) -> Vec<Triangle> {
        let layer = self.decks();
        let own = layer.patches.iter().filter(|p| p.paint.colour == colour);
        let faces = own.flat_map(|p| {
            let place = |i: u32| {
                let [x, up, z] = p.mesh.places[i as usize];
                [x, -z, up]
            };
            p.mesh.triangles.iter().map(move |t| t.map(place))
        });
        faces.collect()
    }
    /// Those of the ways over the bridges, whatever their class.
    fn tops(&self, classes: &[u8]) -> Vec<Triangle> {
        let mut out = vec![];
        for class in classes {
            let colour = rules::way_of(1, *class).colour;
            out.extend(self.bodies(rules::bridge_tint(colour)));
            out.extend(self.bodies(colour));
        }
        out
    }
    /// Whether the point that a place lies at is joined off the ground.
    fn joined(&self, x: f64, y: f64) -> bool {
        let (net, table) = (&self.roads.net, &self.roads.table);
        let at = net
            .places
            .iter()
            .position(|p| (p[0] - x).hypot(p[1] - y) < 0.01);
        let point = table
            .points
            .member_at(at.expect("a vertex"))
            .expect("a point");
        table.joined[table.points.point_of(point)]
    }
}

/// How often a place is covered.
fn covers(list: &[Triangle], x: f64, y: f64) -> usize {
    let inside = |t: &&Triangle| {
        let side =
            |a: [f64; 3], b: [f64; 3]| (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
        let sides = [side(t[0], t[1]), side(t[1], t[2]), side(t[2], t[0])];
        sides.iter().all(|s| *s > 0.) || sides.iter().all(|s| *s < 0.)
    };
    list.iter().filter(inside).count()
}
/// Places about a point, none of them on a round number.
fn about(x: f64, y: f64, r: f64) -> Vec<[f64; 2]> {
    let steps = (2. * r / 0.37) as i32;
    let at = |from: f64, k: i32, off: f64| from - r + off + 0.37 * f64::from(k);
    (0..steps)
        .flat_map(|i| (0..steps).map(move |j| [at(x, i, 0.0131), at(y, j, 0.0173)]))
        .collect()
}
/// Whether a place lies within the square strip between two others, `half` metres to either side.
fn within(a: [f64; 2], b: [f64; 2], half: f64, x: f64, y: f64) -> bool {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let long = dx.hypot(dy);
    let s = ((x - a[0]) * dx + (y - a[1]) * dy) / long;
    let off = ((x - a[0]) * dy - (y - a[1]) * dx) / long;
    s > 0.02 && s < long - 0.02 && off.abs() < half - 0.02
}
fn near(a: f64, b: f64) -> bool {
    (a - b).abs() < 0.01
}
/// Whether the foot or the top of an upright sheet runs over a place.
fn stands_at(list: &[Triangle], x: f64, y: f64) -> bool {
    list.iter().any(|t| {
        (0..3).any(|k| {
            let (a, b) = (t[k], t[(k + 1) % 3]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let long = dx * dx + dy * dy;
            let s = if long > 0. {
                ((x - a[0]) * dx + (y - a[1]) * dy) / long
            } else {
                -1.
            };
            (0. ..=1.).contains(&s) && (a[0] + s * dx - x).hypot(a[1] + s * dy - y) < 0.01
        })
    })
}

// ---------------------------------------------------------------- which lines meet

/// Of every meeting point its members: line, vertex of the line, way along the edge, what it does.
fn members(roads: &[Road]) -> Vec<Vec<(usize, usize, f32, Does)>> {
    let rows = roads.iter().map(Road::row).collect();
    let header = json!({"unit_m": 0.1, "extent_m": [-1000., -1000., 1000., 1000.]});
    let net = Net::new(&City::of_rows(header, rows, None).expect("a map"));
    let points = meets::points(&net);
    let one = |k: usize| {
        let own = &points.members[points.of(k)];
        let own = own.iter().map(|m| {
            let vertex = m.vertex - net.lines[m.line].vertices.start;
            (m.line, vertex, (m.along * 100.).round() / 100., m.does)
        });
        own.collect()
    };
    (0..points.len()).map(one).collect()
}

#[test]
fn lines_meet_end_to_end_on_a_vertex_and_on_the_middle_of_an_edge() {
    let found = members(&[
        street(&[[0., 0.], [50., 0.], [100., 0.]]),
        street(&[[25., -40.], [25., 0.6]]),
        street(&[[50., 0.], [50., 60.]]),
        street(&[[75., -40.], [75., -1.5]]), // beside an edge
        street(&[[100., 0.], [100., 80.]]),
    ]);
    use Does::{End, Start, Through};
    let wanted = [
        vec![(0, 0, 0.5, Through), (1, 1, 0., End)],
        vec![(0, 1, 0., Through), (2, 0, 0., Start)],
        vec![(0, 2, 0., End), (4, 0, 0., Start)],
    ];
    assert_eq!(found.len(), wanted.len());
    for mut point in found {
        point.sort_by_key(|m| m.0);
        assert!(wanted.contains(&point), "{point:?}");
    }
}

#[test]
fn what_lies_at_another_height_does_not_meet() {
    let deck = bridge(&[[0., 0.], [100., 0.]]);
    let over = |z: f64| members(&[deck.clone(), road(&[[50., -40., z], [50., 0., z]])]).len();
    assert_eq!([over(0.), over(6.1), over(6.3)], [0, 0, 1]);
    // nor does a road that crosses without an end, but two decks at one height do
    let across = [[50., -40.], [50., 40.]];
    assert_eq!(members(&[deck.clone(), street(&across)]).len(), 0);
    let found = members(&[deck, bridge(&across)]);
    assert_eq!(found.len(), 1);
    assert!(found[0].iter().all(|m| m.2 == 0.5 && m.3 == Does::Through));
}

#[test]
fn an_end_cut_at_the_border_is_none_and_a_line_does_not_meet_itself() {
    let mut cut = street(&[[0., 0.], [50., 0.]]);
    cut.cuts = [0, 2];
    assert_eq!(members(&[cut, street(&[[50., 0.], [50., 60.]])]).len(), 0);
    // a vertex that is there twice, and a hook at the end
    assert_eq!(
        members(&[road(&[
            [84., 113., 13.],
            [113., 94., 13.],
            [113., 94., 13.]
        ])])
        .len(),
        0
    );
    assert_eq!(
        members(&[street(&[[94.1, 90.6], [108.4, 122.5], [108.9, 121.4]])]).len(),
        0
    );
    // but a line may end on itself farther back
    let ring = street(&[[0., 0.], [60., 0.], [60., 40.], [30., 40.], [30., 0.]]);
    assert_eq!(members(&[ring]).len(), 1);
}

#[test]
fn points_stay_where_they_are_when_a_deck_gets_more_vertices() {
    let roads = [
        street(&[[0., 0.], [40., 0.]]),
        road(&[[40., 0., 0.], [140., 0., 6.5], [240., 0., 6.5]]).on_a_bridge(),
        road(&[[90., 40., 6.5], [90., 20., 6.5], [215., 0., 6.5]]),
        bridge(&[[140., 0.], [140., 60.]]),
    ];
    let header = json!({"unit_m": 0.1, "extent_m": [-1000., -1000., 1000., 1000.]});
    let rows = roads.iter().map(Road::row).collect();
    let net = Net::new(&City::of_rows(header, rows, None).expect("a map"));
    let points = meets::points(&net);
    let (more, added) = road_room::with_points(&net);
    assert!(more.units.len() > net.units.len());
    let there = meets::with_added(&points, &net, &more, &added);
    for (a, b) in points.members.iter().zip(&there.members) {
        let at = |net: &Net, m: &meets::Member| {
            let next = if m.along == 0. {
                m.vertex
            } else {
                m.vertex + 1
            };
            let (p, q) = (net.places[m.vertex], net.places[next]);
            [0, 1].map(|k| p[k] + f64::from(m.along) * (q[k] - p[k]))
        };
        let ([ax, ay], [bx, by]) = (at(&net, a), at(&more, b));
        assert!(near(ax, bx) && near(ay, by), "{a:?} {b:?}");
    }
}

// ---------------------------------------------------------------- on the ground

#[test]
fn a_bend_between_two_ends_has_no_notch() {
    let list = map(&[
        street(&[[0., 0.], [50., 0.]]),
        street(&[[50., 0.], [80., 40.]]),
    ])
    .strips();
    // the outer corner lies on the line that halves the angle, as inside one line
    let one = map(&[street(&[[0., 0.], [50., 0.], [80., 40.]])]).strips();
    for [x, y] in about(50., 0., 14.) {
        assert_eq!(covers(&list, x, y), covers(&one, x, y), "{x}, {y}");
    }
}

#[test]
fn a_wide_road_comes_down_to_a_narrow_one() {
    let wide = street(&[[0., 0.], [50., 0.]]);
    let narrow = street(&[[50., 0.], [100., 0.]]).wide(6.);
    let list = map(&[wide, narrow]).strips();
    // 7 m on either side come down to 3 over 8 m
    for ([x, y], n) in [
        ([50.2, 6.7], 1),
        ([54., 4.9], 1),
        ([54., -4.9], 1),
        ([54., 5.1], 0),
        ([57.9, 2.9], 1),
        ([58.1, 3.2], 0),
    ] {
        assert_eq!(covers(&list, x, y), n, "{x}, {y}");
    }
    // inside one line whose width changes over twice as long a way, and nothing lies twice
    let one = street(&[[0., 0.], [50., 0.], [100., 0.]]);
    let one = one.with(span::WIDTH, 140, 0, 1).with(span::WIDTH, 60, 1, 2);
    let one = map(&[one]).strips();
    for ([x, y], n) in [
        ([58., 4.9], 1),
        ([58., 5.1], 0),
        ([65., 3.1], 1),
        ([66.2, 3.1], 0),
    ] {
        assert_eq!(covers(&one, x, y), n, "{x}, {y}");
    }
    for [x, y] in about(50., 0., 20.) {
        assert!(covers(&list, x, y) <= 1 && covers(&one, x, y) <= 1);
    }
}

#[test]
fn a_taper_is_no_longer_than_twelve_metres_and_none_where_it_would_come_down_by_more_than_nine() {
    let reach = |from: f64, to: f64| {
        let roads = [
            street(&[[0., 0.], [100., 0.]]).class(MOTORWAY).wide(from),
            street(&[[100., 0.], [300., 0.]]).class(MOTORWAY).wide(to),
        ];
        let list = map(&roads).strips();
        let beside = (0..400).map(|k| 100.05 + 0.1 * f64::from(k));
        let last = beside.rev().find(|x| covers(&list, *x, to / 2. + 0.05) > 0);
        last.map_or(0., |x| x - 100.)
    };
    assert!((reach(20., 4.) - 12.).abs() < 0.3, "{}", reach(20., 4.));
    assert_eq!(reach(21., 2.5), 0.);
}

#[test]
fn a_side_street_reaches_under_the_edge_of_the_wider_one_and_no_farther() {
    let main = street(&[[0., 0.], [50., 0.], [100., 0.]]); // 14 m wide, and the other one 16
    for end in [[95., 40.], [10., 35.]] {
        let side = street(&[[50., 0.], end]).class(TRUNK);
        let list = map(&[main.clone(), side]).strips();
        for [x, y] in about(50., 0., 24.) {
            let on = within([0., 0.], [100., 0.], 7., x, y) || within([50., 0.], end, 8., x, y);
            assert!(!on || covers(&list, x, y) > 0, "nothing at {x}, {y}");
            // half a metre in under the edge
            assert!(y > 6.4 || covers(&list, x, y) < 2, "twice at {x}, {y}");
        }
    }
}

#[test]
fn an_end_that_lies_closed_under_a_wider_road_stays_square() {
    let main = street(&[[-60., 0.], [0., 0.], [60., 0.]]);
    let square = |side: Road| {
        let alone = map(std::slice::from_ref(&side)).strips();
        let both = map(&[main.clone(), side]).strips();
        alone.iter().all(|t| both.contains(t))
    };
    assert!(square(street(&[[0., 0.], [5., 40.]]).class(RESIDENTIAL)));
    assert!(square(street(&[[0., 0.], [0., 40.]]).class(FOOTWAY)));
    assert!(
        square(street(&[[0., 0.], [0., 40.]])),
        "of its own class, straight across"
    );
    assert!(
        !square(street(&[[0., 0.], [40., 9.]])),
        "of its own class, a wedge along it"
    );
    let narrow = street(&[[-60., 0.], [0., 0.], [60., 0.]]).wide(5.);
    let wider = street(&[[0., 0.], [30., 30.]]).class(SECONDARY);
    let alone = map(std::slice::from_ref(&wider)).strips();
    let both = map(&[narrow, wider]).strips();
    assert!(!alone.iter().all(|t| both.contains(t)), "wider");
}

#[test]
fn a_street_that_ends_where_two_walks_meet_is_not_cut_for_them() {
    let street = street(&[[90.1, 101.1], [122.5, 104.2]]).class(RESIDENTIAL);
    let walks = [
        [[73.8, 102.], [125.7, 108.3], [122.5, 104.2]],
        [[77.4, 95.7], [120.7, 100.7], [122.5, 104.2]],
    ]
    .map(|points| self::street(&points).class(PATH));
    let alone = map(std::slice::from_ref(&street)).strips();
    let all = map(&[street, walks[0].clone(), walks[1].clone()]).strips();
    assert!(alone.iter().all(|t| all.contains(t)));
}

#[test]
fn who_goes_on_does_not_depend_on_the_order_of_the_lines() {
    let lines = [
        [[-50., 0.], [0., 0.]],
        [[0., 0.], [50., 0.]],
        [[0., -50.], [0., 0.]],
        [[0., 0.], [0., 50.]],
        [[0., 0.], [40., 40.]],
    ];
    let shapes = |order: [usize; 5]| {
        let mut list = map(&order.map(|n| street(&lines[n]))).strips();
        list.sort_by(|a, b| a.partial_cmp(b).expect("numbers"));
        list
    };
    let wanted = shapes([0, 1, 2, 3, 4]);
    for order in [[4, 3, 2, 1, 0], [2, 0, 3, 1, 4], [3, 1, 4, 0, 2]] {
        assert_eq!(shapes(order), wanted);
    }
}

#[test]
fn an_end_takes_the_height_of_the_road_it_lies_under() {
    // the ground climbs by four metres in ten across the main road
    let height = |_: f64, y: f64| 100. + 0.4 * y;
    let main = street(&[[-60., 0.], [0., 0.], [60., 0.]]);
    let side = street(&[[0., 0.], [40., 12.]]).class(SECONDARY);
    let list = map_on(&[main, side], Some(&height)).strips();
    // the corners of the end lie under the edge of the main road, which is level across
    let ends = list
        .iter()
        .flatten()
        .filter(|p| p[0] < 35. && p[1] > 5. && p[1] < 6.99);
    assert!(ends.clone().count() > 0);
    for p in ends {
        assert!(near(p[2], 100.), "{p:?}");
    }
}

#[test]
fn a_line_goes_round_a_sharp_turn_as_wide_as_before_and_has_no_wider_beginning_where_a_deck_begins()
{
    let taper = |points: &[[f64; 2]], high: bool, bridges: bool, [x, y]: [f64; 2]| {
        // (of a class so wide that what the file states is believed)
        let mut own = if high {
            bridge(points)
        } else {
            street(points).class(TRUNK)
        };
        if bridges {
            own.spans = vec![span::BRIDGE, 0, 1, 2];
        }
        let own = own.with(span::WIDTH, 160, 0, 1).with(span::WIDTH, 80, 1, 2);
        let map = map(&[own]);
        let list = if high {
            map.tops(&[PRIMARY])
        } else {
            map.strips()
        };
        covers(&list, x, y) > 0
    };
    // beside the narrower stretch, a little behind where it begins
    let straight = [[0., 0.], [50., 0.], [100., 0.]];
    assert!(taper(&straight, false, false, [52., 6.]));
    let turn = [[0., 0.], [50., 0.], [50., 60.]];
    assert!(taper(&turn, false, false, [56.5, 1.]));
    // round it, so without the outer corner, and as narrow as ever farther on
    assert!(!taper(&turn, false, false, [57., -7.]));
    assert!(!taper(&turn, false, false, [55., 30.]));
    // two that lie side by side stay as they are
    let hairpin = [[0., 0.], [50., 0.], [5., 12.]];
    assert!(!taper(&hairpin, false, false, [51., 6.]));
    assert!(taper(&straight, true, false, [52., 6.]));
    assert!(!taper(&straight, true, true, [52., 6.]));
}

// ---------------------------------------------------------------- off the ground

#[test]
fn decks_that_share_a_point_are_one_surface_with_one_outline() {
    let cases: [&[&[[f64; 2]]]; 4] = [
        &[&[[0., 0.], [40., 0.]], &[[40., 0.], [60., 35.]]],
        &[&[[0., 0.], [40., 0.], [80., 0.]], &[[40., 0.], [40., 40.]]],
        &[
            &[[0., 0.], [40., 0.]],
            &[[40., 0.], [80., 10.]],
            &[[40., 0.], [80., -18.]],
        ],
        &[&[[0., 0.], [120., 0.]], &[[40., 0.], [160., 42.]]],
    ];
    for (n, lines) in cases.into_iter().enumerate() {
        let roads: Vec<Road> = lines.iter().map(|points| bridge(points)).collect();
        let map = map(&roads);
        assert!(map.joined(40., 0.) || n == 3, "case {n}");
        // where there are corners one surface lies in place of the decks, which end a little within it
        let tops = map.tops(&[PRIMARY]);
        let surface = n == 1 || n == 2;
        assert_eq!(tops.len() > 100, surface, "case {n}");
        assert!(!surface || covers(&tops, 41.3, 1.1) == 1);
        // (its corners are those of a grid)
        let half = if surface { 6.9 } else { 7. };
        let places = about(40., 0., 26.);
        let mut twice = 0;
        for &[x, y] in &places {
            let on = lines
                .iter()
                .any(|points| points.windows(2).any(|p| within(p[0], p[1], half, x, y)));
            let count = covers(&tops, x, y);
            assert!(!on || count > 0, "case {n}: a gap at {x}, {y}");
            twice += usize::from(count > 1);
        }
        assert!(
            if surface { 60 } else { 500 } * twice <= places.len(),
            "case {n}: {twice} places lie twice"
        );
        // a parapet has a deck on one side of it alone
        for t in map.bodies(rules::PARAPET) {
            let (a, b) = if near(t[0][2], 6.5) && near(t[1][2], 6.5) {
                (t[0], t[1])
            } else {
                (t[1], t[2])
            };
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let long = dx.hypot(dy);
            if long < 0.5 || ((a[0] + b[0]) / 2. - 40.).hypot((a[1] + b[1]) / 2.) > 26. {
                continue;
            }
            let (x, y) = ((a[0] + b[0]) / 2., (a[1] + b[1]) / 2.);
            // (the outline of a surface cuts its corners, by less than its grid is wide)
            let by = if surface { 0.47 } else { 0.06 };
            let (nx, ny) = (dy / long * by, -dx / long * by);
            let sides = [covers(&tops, x + nx, y + ny), covers(&tops, x - nx, y - ny)];
            assert_eq!(
                sides.iter().filter(|n| **n > 0).count(),
                1,
                "case {n}: at {x}, {y}"
            );
        }
    }
}

#[test]
fn a_way_into_a_deck_is_open_and_the_edge_beside_it_railed() {
    let map = map(&[
        bridge(&[[0., 0.], [40., 0.], [80., 0.]]),
        bridge(&[[40., 0.], [40., 40.]]).class(FOOTWAY),
    ]);
    let rails = map.bodies(rules::PARAPET);
    for ([x, y], railed) in [
        ([38.9, 7.], true),
        ([39.1, 7.], false),
        ([40.9, 7.], false),
        ([41.1, 7.], true),
        ([40., -7.], true),
        ([39., 7.2], true),
        ([41., 7.2], true),
        ([39., 6.], false),
    ] {
        assert_eq!(stands_at(&rails, x, y), railed, "{x}, {y}");
    }
}

#[test]
fn two_decks_that_cross_at_one_height_leave_their_parapets_out() {
    let walk = |points: &[[f64; 2]]| bridge(points).class(FOOTWAY);
    let map = map(&[
        walk(&[[0., 0.], [80., 0.]]),
        walk(&[[40., -30.], [40., 30.]]),
    ]);
    let rails = map.bodies(rules::PARAPET);
    assert!(!rails.is_empty());
    for [x, y, _] in rails.iter().flatten() {
        assert!((x - 40.).abs() > 0.99 || y.abs() > 0.99, "{x}, {y}");
    }
}

/// The lowest and the highest place of the sheets that stand across the way at an east.
fn across(map: &Map, x: f64) -> Option<(f64, f64)> {
    let mut all = map.bodies(rules::CONCRETE);
    all.extend(map.bodies(rules::PARAPET));
    let own = all
        .iter()
        .filter(|t| t.iter().all(|p| near(p[0], x)) && t.iter().any(|p| !near(p[1], t[0][1])));
    let heights: Vec<f64> = own.flatten().map(|p| p[2]).collect();
    let low = heights.iter().copied().reduce(f64::min)?;
    Some((low, heights.iter().copied().reduce(f64::max)?))
}

#[test]
fn an_end_is_closed_as_far_as_what_goes_on_leaves_it_open() {
    let deck = bridge(&[[0., 0.], [40., 0.]]);
    assert_eq!(across(&map(std::slice::from_ref(&deck)), 40.), None);
    // under a bridge the ramp that follows is closed up to its underside: they turn, so they are joined
    let ramp = road(&[[40., 0., 6.5], [120., 30., 0.]]);
    let joint = map(&[deck.clone(), ramp]);
    assert!(joint.joined(40., 0.));
    let sheets = joint.bodies(rules::CONCRETE);
    let end = sheets.iter().filter(|t| {
        t.iter().all(|p| (p[0] - 40.).abs() < 2.)
            && t.iter().any(|p| p[1] > 5.)
            && t.iter().any(|p| p[1] < -5.)
    });
    let top = end.flatten().map(|p| p[2]).fold(0., f64::max);
    assert!((top - 5.).abs() < 0.2, "{top}");
    // a wide deck that goes on as a walk is closed on either side of it, with a parapet
    let walk = road(&[[40., 0., 6.5], [80., 0., 6.5]])
        .on_a_bridge()
        .class(FOOTWAY);
    let bent = road(&[[0., 12., 6.5], [40., 0., 6.5]]).on_a_bridge();
    let closed = map(&[bent, walk]);
    assert!(closed.joined(40., 0.));
    let rails = closed.bodies(rules::PARAPET);
    let beside = rails.iter().flatten().filter(|p| (p[0] - 40.).abs() < 2.5);
    assert!(beside.clone().any(|p| p[1] > 1.2 && p[2] > 7.4));
    assert!(beside.clone().any(|p| p[1] < -1.2 && p[2] > 7.4));
}

#[test]
fn trenches_are_open_into_one_another_and_dark_only_where_a_tunnel_goes_on() {
    let portals = |lines: &[Road]| map(lines).bodies(rules::PORTAL).len() / 2;
    let first = road(&[[0., 0., 0.], [60., 0., -6.5]]);
    assert_eq!(portals(std::slice::from_ref(&first)), 1);
    let on = [[60., 0., -6.5], [120., 0., -8.]];
    let tunnel = road(&on).with(span::TUNNEL, 0, 0, 1);
    assert_eq!(portals(&[first.clone(), tunnel]), 1);
    let trench = road(&[[60., 0., -6.5], [120., 40., 0.]]);
    let both = map(&[first.clone(), trench]);
    assert_eq!(both.bodies(rules::PORTAL).len(), 0);
    // nor does a wall stand between them
    let inside = |t: &&Triangle| {
        t.iter().all(|p| (p[0] - 60.).abs() < 3.)
            && t.iter().any(|p| p[1] > 5.)
            && t.iter().any(|p| p[1] < -5.)
    };
    assert_eq!(both.bodies(rules::TRENCH).iter().filter(inside).count(), 0);
}

#[test]
fn stairs_begin_at_the_edge_of_a_landing() {
    let steps = |x: f64| {
        road(&[[0., 0., 6.5], [x, 0., 0.]])
            .on_a_bridge()
            .class(FOOTWAY)
    };
    let walk = bridge(&[[0., 0.], [0., 30.]]).class(FOOTWAY);
    let map = map(&[steps(-9.), steps(9.), walk]);
    let main = map.roads.table.main[0];
    let lines = main.map(|out| map.roads.table.points.members[out / 2].line);
    // the walk is one of the two that go on; the lines lie by their first points and then by the others
    let walk = map
        .roads
        .net
        .lines
        .iter()
        .position(|line| map.roads.net.places[line.vertices.end - 1] == [0., 30.]);
    assert!(lines.contains(&walk.expect("the walk")), "{lines:?}");
}

#[test]
fn railways_are_drawn_as_their_lines_are() {
    let mut rail = bridge(&[[0., 0.], [40., 0.]]);
    (rail.rail, rail.class) = (true, 1);
    let mut next = bridge(&[[40., 0.], [60., 35.]]);
    (next.rail, next.class) = (true, 1);
    let faces = |roads: &[Road]| {
        let layer = map(roads).decks();
        layer
            .patches
            .iter()
            .map(|p| p.mesh.triangles.len())
            .sum::<usize>()
    };
    let alone = faces(std::slice::from_ref(&rail)) + faces(std::slice::from_ref(&next));
    let concrete = |roads: &[Road]| map(roads).bodies(rules::CONCRETE);
    let both = [rail.clone(), next.clone()];
    assert_eq!(faces(&both), alone);
    let all = concrete(&both);
    assert!(concrete(&[rail]).iter().all(|t| all.contains(t)));
}

#[test]
fn off_the_ground_a_point_stays_as_it_is_without_a_fault_or_where_a_joint_would_bring_one() {
    let walk = |points: &[[f64; 2]]| bridge(points).class(FOOTWAY);
    // two decks in one line, and a ramp square off a road it lies on
    let line = [
        bridge(&[[0., 0.], [60., 0.]]),
        bridge(&[[60., 0.], [120., 0.]]),
    ];
    assert!(!map(&line).joined(60., 0.));
    let main = street(&[[-60., 0.], [0., 0.], [60., 0.]]);
    let ramp = road(&[[0., 0., 0.], [0., 60., 5.]]).class(RESIDENTIAL);
    assert!(!map(&[main, ramp]).joined(0., 0.));
    // a bend, and a walk that comes into another whose parapet stands across it
    let bend = [walk(&[[0., 0.], [30., 0.]]), walk(&[[30., 0.], [50., 20.]])];
    assert!(map(&bend).joined(30., 0.));
    let tee = [
        walk(&[[0., 0.], [30., 0.], [60., 0.]]),
        walk(&[[30., 0.], [30., 30.]]),
    ];
    assert!(map(&tee).joined(30., 0.));
    // a deck that goes on into one more than nine metres narrower on either side
    let far = |width: f64| {
        let on = bridge(&[[60., 0.], [120., 20.]]).wide(width);
        map(&[bridge(&[[0., 0.], [60., 0.]]).wide(60.), on]).joined(60., 0.)
    };
    assert_eq!([far(44.), far(40.)], [true, false]);
}

#[test]
fn a_joint_that_takes_away_more_than_it_mends_is_taken_back() {
    let level = |_: f64, _: f64| 0.;
    // a road that falls away from a deck to the ground on both sides cannot cover the place it cuts out of it
    let cross = |z: f64| {
        let deck = |points: [[f64; 3]; 2]| road(&points).on_a_bridge().wide(17.);
        let roads = [
            deck([[0., -80., 9.], [0., 0., 9.]]),
            deck([[0., 0., 9.], [0., 80., 9.]]),
            road(&[[-60., 0., z], [-7., 0., z], [0., 0., 9.]]).wide(14.),
            road(&[[0., 0., 9.], [7., 0., z], [60., 0., z]]).wide(14.),
        ];
        map_on(&roads, Some(&level)).joined(0., 0.)
    };
    assert_eq!([cross(1.), cross(9.)], [false, true]);
    // a stair that turns off a walk so steeply that a slanted end would stand beside it as a step
    let turn = |z: f64| {
        let walk = road(&[[-40., 0., 6.], [0., 0., 6.]])
            .on_a_bridge()
            .class(FOOTWAY);
        let on = road(&[[0., 0., 6.], [0., 6., z]])
            .on_a_bridge()
            .class(FOOTWAY);
        map_on(&[walk, on], Some(&level)).joined(0., 0.)
    };
    assert_eq!([turn(5.8), turn(0.5)], [true, false]);
}

#[test]
fn a_deck_that_begins_on_another_has_its_height_on_terrain_too() {
    // the ground falls away by two metres under the middle of the first one
    let valley = |x: f64, _: f64| if (-90. ..=90.).contains(&x) { 28. } else { 30. };
    let heights = |long: f64| {
        let walk = |points: &[[f64; 2]]| bridge(points).class(FOOTWAY);
        let main = walk(&[[-100., 0.], [0., 0.], [100., 0.]]);
        let map = map_on(&[main, walk(&[[0., 0.], [0., long]])], Some(&valley));
        // the lowest place near the point
        let tops = map.tops(&[FOOTWAY]);
        let own = tops
            .iter()
            .flatten()
            .filter(|p| p[0].abs() < 1.1 && p[1] < 5.);
        own.map(|p| p[2]).fold(f64::MAX, f64::min)
    };
    assert!((heights(60.) - 36.5).abs() < 0.5, "{}", heights(60.));
    // one too short to climb there stays on its own ground, apart from it
    assert!((heights(12.) - 34.5).abs() < 0.5, "{}", heights(12.));
}

#[test]
fn a_ramp_leaves_a_road_at_the_height_the_road_has_there() {
    // the ground climbs by a metre in ten along the street
    let height = |x: f64, _: f64| 100. + 0.1 * x;
    let roads = [
        street(&[[-80., 0.], [0., 0.]]),
        road(&[[0., 0., 0.], [80., 20., 6.]]),
    ];
    let map = map_on(&roads, Some(&height));
    assert!(map.joined(0., 0.));
    let list = map.tops(&[PRIMARY]);
    let end = list.iter().flatten().filter(|p| p[0].abs() < 1.5);
    assert!(end.clone().count() > 0);
    for p in end {
        assert!(near(p[2], 100.), "{p:?}");
    }
}

#[test]
fn no_pier_stands_where_the_end_of_a_deck_is_cut_away() {
    // a wide deck, and a walk that comes in under it at a flat angle, with a pier due on its last metres; near its end
    // the two are one deck, with one row of piers
    let main = bridge(&[[-200., 0.], [0., 0.], [200., 0.]]).wide(20.);
    let walk = bridge(&[[-200., -16.], [0., 0.]]).class(FOOTWAY);
    let piers = |roads: &[Road]| map(roads).bodies(rules::PIER_COLOUR).len() / 8;
    let (both, main_alone, walk_alone) = (
        piers(&[main.clone(), walk.clone()]),
        piers(std::slice::from_ref(&main)),
        piers(std::slice::from_ref(&walk)),
    );
    assert!(
        both < main_alone + walk_alone,
        "{both} of {main_alone} and {walk_alone}"
    );
    assert!(both >= main_alone, "{both} of {main_alone}");
}

#[test]
fn the_ends_of_moved_carriageways_come_together_where_they_are_joined() {
    // two bridges end to end; a walk beside the first moves its line in the looks that give a road its room
    let roads = [
        bridge(&[[0., 0.], [60., 0.]]),
        bridge(&[[60., 0.], [120., 0.]]),
        bridge(&[[0., 6.], [60., 6.]]).class(FOOTWAY),
    ];
    let map = map(&roads);
    let moved = |v: usize| map.roads.net.places[v][1].abs() > 0.1;
    let line = map.roads.net.lines[0].vertices.clone();
    assert!(line.clone().all(moved));
    // the walk joins the deck, and the second bridge begins where the first ends
    let all = map.tops(&[PRIMARY, FOOTWAY]);
    for x in [20., 59.9, 60.1, 100.] {
        assert!(covers(&all, x, 0.03) > 0, "nothing at {x}");
    }
    let across = (0..9).map(|k| 4.2 + 0.31 * f64::from(k));
    assert!(across.into_iter().all(|y| covers(&all, 30.013, y) > 0));
}

#[test]
fn a_crossing_on_a_bridge_has_a_floor_and_walks_lie_beneath_its_lanes() {
    // two roads that cross, and a walk around one corner that goes on over the lanes of the one
    let map = map(&[
        bridge(&[[-80., 0.], [0., 0.], [16., 0.], [80., 0.]]),
        bridge(&[[0., -80.], [0., 0.], [0., 16.], [0., 80.]]),
        bridge(&[[16., -30.], [16., 0.], [16., 16.], [0., 16.]]).class(FOOTWAY),
    ]);
    let walk = map.tops(&[FOOTWAY]);
    let lanes = map.tops(&[PRIMARY]);
    // the corner is closed, beside the round corner of the roads in the colour of the walk; what lies outside it is open
    assert!(covers(&walk, 13.1, 13.2) > 0 && covers(&lanes, 8.1, 8.2) > 0);
    // where the roads meet there is one surface alone
    assert!(covers(&lanes, 0.1, 0.2) == 1 && covers(&lanes, 5.1, -4.2) == 1);
    assert!(covers(&walk, 20.1, 20.2) == 0 && covers(&lanes, 20.1, 20.2) == 0);
    // over the lanes there is no walk
    for y in [-6., -3.1, 0.2, 3.1, 6.] {
        assert!(
            covers(&walk, 16.1, y) == 0 && covers(&lanes, 16.1, y) > 0,
            "{y}"
        );
    }
    assert!(covers(&walk, 16.1, -10.) > 0);
    // no railing within it, and one along the outer edge of the walk
    let rails = map.bodies(rules::PARAPET);
    let near_to = |x: f64, y: f64| {
        rails.iter().any(|t| {
            let [low, high] = [0, 1].map(|end| {
                [0, 1].map(|k| {
                    let all = t.map(|p| p[k]);
                    if end == 0 {
                        all[0].min(all[1]).min(all[2])
                    } else {
                        all[0].max(all[1]).max(all[2])
                    }
                })
            });
            let at = [x, y];
            (0..2).all(|k| low[k] - 0.05 <= at[k] && at[k] <= high[k] + 0.05)
        })
    };
    assert!(!near_to(15., 11.) && !near_to(7., 11.) && !near_to(11., 15.));
    assert!(near_to(17., 11.) && near_to(11., 17.));
}

#[test]
fn where_a_deck_of_both_directions_parts_each_carriageway_begins_at_its_half() {
    let ends = |wide: f64, turn: f64| {
        let roads = [
            bridge(&[[200., 0.], [0., 0.]]).wide(wide),
            bridge(&[[0., 0.], [-150., -turn]]).wide(7.).one_way(),
            bridge(&[[-150., turn], [0., 0.]]).wide(7.).one_way(),
        ];
        let net = map(&roads).roads.net;
        let own = |line: usize| net.places[net.lines[line].vertices.clone()].to_vec();
        // (the lines lie in the order of their first places)
        [own(1), own(0)]
    };
    let [out, back] = ends(14., 20.);
    assert!(near(out[0][0], 0.) && near(out[0][1], -3.5), "{:?}", out[0]);
    let last = back[back.len() - 1];
    assert!(near(last[0], 0.) && near(last[1], 3.5), "{last:?}");
    // from 60 m on as the file has it
    assert!(near(out[2][1], out[2][0] * 20. / 150.), "{:?}", out[2]);
    // not where they are far narrower than the deck or as wide, and not at a crossing, which has a surface of its own
    for [out, _] in [ends(20., 20.), ends(8., 20.), ends(14., 120.)] {
        assert!(near(out[0][1], 0.), "{:?}", out[0]);
    }
}
