//! What stands on the ground but houses and roads: walls, lines in the air, towers, trees; on maps
//! made up here, and on the golden files beside what the viewer draws of them.
use serde_json::json;
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};
use terrabake_glb::{
    Cancel, City, Layer,
    city::Terrain,
    drape::Ground,
    ground::Area,
    mesh::Mesh,
    roads::Roads,
    rules, structures,
    trees::{self, Paved, Tree},
    walls,
};
use terrabake_reader::{Part, Q, Road, Row};

mod viewer;

const GREEN: i8 = 5;
const BUILDINGS: i8 = 1;
const SEGMENTS: i8 = 2;
const WATER_AREAS: i8 = 3;
const WATER_LINES: i8 = 4;
const TREES: i8 = 6;
const WALLS: i8 = 7;
const LAND_USE: i8 = 8;
const INFRASTRUCTURE: i8 = 11;
const POWER_LINE: i16 = 86;
const POWER_TOWER: i16 = 88;

/// A map of 4 x 4 km around its origin, in units of 0.1 m.
fn map(mut rows: Vec<Row>, terrain: Option<Terrain>) -> City {
    rows.sort_by_key(|row| row.layer);
    let header = json!({"unit_m": 0.1, "extent_m": [-2000, -2000, 2000, 2000]});
    City::of_rows(header, rows, terrain).expect("a map")
}

fn row(layer: i8, kind: i16, height: u16, parts: &[(i8, &[Q])]) -> Row {
    let parts = parts
        .iter()
        .map(|(role, pts)| Part {
            role: *role,
            pts: pts.to_vec(),
        })
        .collect();
    let road = (layer == SEGMENTS).then(|| {
        Box::new(Road {
            class: 1,
            ..Road::default()
        })
    });
    Row {
        layer,
        kind,
        height,
        parts,
        road,
        ..Row::default()
    }
}

/// Ground that rises 1 m in 10 to the east and 1 m in 20 to the north, 100 m high in the middle.
fn slope() -> Terrain {
    let points = [401, 401];
    let height = |n: usize| 1000 + 10 * ((n % 401) as i32 - 200) + 5 * ((n / 401) as i32 - 200);
    Terrain {
        cell: 10.,
        unit: 0.1,
        first: [-200, -200],
        points,
        heights: (0..points[0] * points[1]).map(height).collect(),
        anchors: BTreeMap::new(),
    }
}

fn mapped_trees(city: &City, ground: &Ground, cancel: &Cancel) -> anyhow::Result<Layer> {
    let roads = Roads::new(city, ground, cancel)?;
    trees::mapped(city, &roads, &Paved::new(&roads), ground, cancel)
}
fn template_trees(city: &City, ground: &Ground, cancel: &Cancel) -> anyhow::Result<Layer> {
    let roads = Roads::new(city, ground, cancel)?;
    trees::template(city, &Paved::new(&roads), ground, cancel)
}
fn placed(city: &City) -> Vec<Tree> {
    let cancel = Cancel::new();
    let roads = Roads::new(city, &Ground::new(city), &cancel).expect("roads");
    trees::place(city, &Paved::new(&roads), &cancel).expect("trees")
}

/// The walls, of which none is the parapet of a bridge.
fn all_walls(city: &City, ground: &Ground, cancel: &Cancel) -> anyhow::Result<Layer> {
    walls::layer(city, &BTreeSet::new(), ground, cancel)
}

fn on(city: &City, what: fn(&City, &Ground, &Cancel) -> anyhow::Result<Layer>) -> Layer {
    what(city, &Ground::new(city), &Cancel::new()).expect("a layer")
}

fn normal(mesh: &Mesh, triangle: &[u32; 3]) -> [f64; 3] {
    let [a, b, c] = triangle.map(|i| mesh.places[i as usize]);
    let [p, q] = [b, c].map(|v| [0, 1, 2].map(|k| v[k] - a[k]));
    [
        p[1] * q[2] - p[2] * q[1],
        p[2] * q[0] - p[0] * q[2],
        p[0] * q[1] - p[1] * q[0],
    ]
}

/// Whether every face of a body that bulges nowhere inwards is seen from outside.
fn faces_out(mesh: &Mesh, middle: [f64; 3]) -> bool {
    mesh.triangles.iter().all(|t| {
        let n = normal(mesh, t);
        let a = mesh.places[t[0] as usize];
        (0..3).map(|k| n[k] * (a[k] - middle[k])).sum::<f64>() > 0.
    })
}

fn near(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn a_straight_wall_is_a_body_seen_from_outside() {
    let city = map(
        vec![row(WALLS, 2, 30, &[(0, &[[100, 0], [300, 0], [300, 0]])])],
        None,
    );
    let layer = on(&city, all_walls);
    let [patch] = &layer.patches[..] else {
        panic!("one patch")
    };
    assert_eq!(patch.paint.colour, rules::CONCRETE);
    assert!(!patch.paint.unlit);
    // a top, two sides and two ends over eight corners
    assert_eq!(
        (patch.mesh.places.len(), patch.mesh.triangles.len()),
        (8, 10)
    );
    assert!(faces_out(&patch.mesh, [20., 1.5, 0.]));
    for p in &patch.mesh.places {
        assert!(p[0] == 10. || p[0] == 30.);
        assert!(p[1] == 0. || p[1] == 3.);
        assert!(near(p[2].abs(), 0.4));
    }
}

#[test]
fn cut_ends_stay_open_and_a_ring_has_none() {
    let mut cut = row(WALLS, 1, 20, &[(0, &[[0, 0], [100, 0], [200, 50]])]);
    cut.cuts = [0, 2];
    let layer = on(&map(vec![cut], None), all_walls);
    assert_eq!(layer.patches[0].mesh.triangles.len(), 2 * 6 + 2);

    let ring = [[0, 0], [200, 0], [200, 200], [0, 200], [0, 0]];
    let layer = on(
        &map(vec![row(WALLS, 3, 60, &[(0, &ring)])], None),
        all_walls,
    );
    let mesh = &layer.patches[0].mesh;
    assert_eq!(mesh.triangles.len(), 4 * 6);
    assert_eq!(layer.patches[0].paint.colour, rules::STONE);
    // square corners all around, the first of them as well
    for p in &mesh.places {
        for v in [p[0], -p[2]] {
            assert!(
                [-1.25, 1.25, 18.75, 21.25]
                    .iter()
                    .any(|edge| near(v, *edge)),
                "{p:?}"
            );
        }
    }
}

#[test]
fn walls_stand_on_the_slope_under_every_corner() {
    let city = map(
        vec![row(WALLS, 1, 20, &[(0, &[[0, 0], [1000, 0]])])],
        Some(slope()),
    );
    let ground = Ground::new(&city);
    let layer = on(&city, all_walls);
    for (n, p) in layer.patches[0].mesh.places.iter().enumerate() {
        let foot = 100. + 0.1 * p[0] - 0.05 * p[2];
        assert!((ground.height_at([p[0], -p[2]]) - foot).abs() < 1e-3);
        let over = if n % 4 < 2 { 0. } else { 2. };
        assert!((p[1] - foot - over).abs() < 1e-3, "{p:?}");
    }
}

#[test]
fn a_long_wall_goes_into_the_squares_its_edges_lie_in() {
    let line: Vec<Q> = (-8..=8).map(|k| [1000 * k, 10]).collect();
    let layer = on(
        &map(vec![row(WALLS, 1, 20, &[(0, &line)])], None),
        all_walls,
    );
    let squares: Vec<_> = layer.patches.iter().map(|p| p.square).collect();
    assert_eq!(squares, [[-1, 0], [0, 0]]);
    let faces: usize = layer.patches.iter().map(|p| p.mesh.triangles.len()).sum();
    assert_eq!(faces, 16 * 6 + 4);
    assert_eq!((layer.drawn, layer.left_out.len()), (1, 0));
}

#[test]
fn every_wall_is_counted_once() {
    let line: &[Q] = &[[0, 0], [100, 0]];
    let rows = vec![
        row(WALLS, 1, 20, &[(0, line), (0, line)]),
        row(WALLS, 1, 0, &[(0, line)]),
        row(WALLS, rules::CLIFF_KIND, 0, &[(0, line)]),
    ];
    let city = map(rows, None);
    let layer = on(&city, all_walls);
    assert_eq!((layer.name, layer.drawn), ("walls", 2));
    assert_eq!(layer.left_out, BTreeMap::from([("without a height", 1)]));
    let bands = walls::cliffs(&city, &Ground::new(&city)).expect("bands");
    let [band] = &bands[..] else {
        panic!("one band")
    };
    assert_eq!((band.layer, band.order), ("walls", rules::order::CLIFFS));
    assert_eq!(band.paint.colour, rules::CLIFF_COLOUR);
    assert!(band.paint.unlit);
    let norths: Vec<_> = band.rings[0].iter().map(|p| p[1]).collect();
    assert!(norths.iter().all(|n| near(n.abs(), 1.)), "{norths:?}");
}

#[test]
fn lines_hang_and_towers_stand() {
    let rows = vec![
        row(
            INFRASTRUCTURE,
            POWER_LINE,
            0,
            &[(2, &[[0, 0], [500, 0], [500, 500]])],
        ),
        row(INFRASTRUCTURE, POWER_TOWER, 0, &[(3, &[[1000, 1000]])]),
        row(INFRASTRUCTURE, POWER_TOWER, 420, &[(3, &[[2000, 2000]])]),
        row(INFRASTRUCTURE, 1, 0, &[(3, &[[0, 0]])]),
    ];
    let layer = on(&map(rows, None), structures::layer);
    assert_eq!(layer.drawn, 3);
    assert_eq!(layer.left_out.values().sum::<usize>(), 1);
    let of = |colour| {
        let patch = layer
            .patches
            .iter()
            .find(|p| p.paint.colour == colour)
            .expect("a patch");
        assert!(!patch.paint.unlit);
        &patch.mesh
    };
    let line = of(rules::CABLES[0].3);
    assert_eq!((line.places.len(), line.triangles.len()), (6, 4));
    assert!(line.places.iter().all(|p| p[1] == 18.));
    assert!(line.triangles.iter().all(|t| normal(line, t)[1] > 0.));

    let towers = of(rules::TOWER_COLOUR);
    assert_eq!((towers.places.len(), towers.triangles.len()), (16, 20));
    for (k, middle, height) in [(0, [100., 15., -100.], 30.), (1, [200., 21., -200.], 42.)] {
        let own = Mesh {
            places: towers.places[8 * k..8 * k + 8].to_vec(),
            triangles: towers.triangles[10 * k..10 * k + 10]
                .iter()
                .map(|t| t.map(|i| i - 8 * k as u32))
                .collect(),
            shades: None,
        };
        assert!(faces_out(&own, middle));
        assert_eq!(own.places.iter().map(|p| p[1]).fold(0., f64::max), height);
    }
}

#[test]
fn flat_structures_come_with_their_holes_in_the_viewers_order() {
    let square = |x: i32, w: i32| [[x, x], [x + w, x], [x + w, x + w], [x, x + w]];
    let code = |kind: &str, class: &str| {
        (1..=300)
            .find(|c| rules::infrastructure(*c) == (kind, class))
            .expect("a code")
    };
    let rows = vec![
        row(
            INFRASTRUCTURE,
            code("pier", "pier"),
            0,
            &[(0, &square(500, 100))],
        ),
        row(
            INFRASTRUCTURE,
            code("transit", "platform"),
            0,
            &[
                (0, &square(0, 100)),
                (1, &square(20, 10)),
                (0, &square(200, 50)),
            ],
        ),
        row(
            INFRASTRUCTURE,
            code("transit", "bus_stop"),
            0,
            &[(0, &square(0, 100))],
        ),
    ];
    let city = map(rows, None);
    let areas = structures::flat(&city, &Ground::new(&city)).expect("areas");
    let seen: Vec<_> = areas
        .iter()
        .map(|a| (a.rings.len(), a.paint.colour))
        .collect();
    let [platform, pier] = [rules::WORKS[3].1, rules::WORKS[1].1];
    assert_eq!(seen, [(2, platform), (1, platform), (1, pier)]);
    assert!(
        areas
            .iter()
            .all(|a| a.order == rules::order::WORKS && a.paint.unlit)
    );
    assert_eq!(areas[0].rings[1][0], [2., 2.]);
    assert_eq!(on(&city, structures::layer).drawn, 2);
}

#[test]
fn a_tree_is_seen_from_outside_and_eight_metres_high() {
    let tree = trees::tree();
    let shades = tree.shades.clone().expect("a colour per corner");
    assert_eq!(shades.len(), tree.places.len());
    let part = |colour: [u8; 3]| Mesh {
        triangles: tree
            .triangles
            .iter()
            .copied()
            .filter(|t| shades[t[0] as usize] == colour)
            .collect(),
        ..tree.clone()
    };
    assert!(faces_out(&part(rules::TREE_COLOUR), [0., 3., 0.]));
    assert!(faces_out(&part(rules::TRUNK_COLOUR), [0., 1., 0.]));
    assert_eq!(tree.places.iter().map(|p| p[1]).fold(0., f64::max), 8.);
}

#[test]
fn mapped_trees_stand_on_the_ground() {
    let rows = vec![
        row(TREES, 0, 0, &[(0, &[[100, 200]])]),
        row(TREES, 0, 0, &[(0, &[[-50, 0]])]),
    ];
    let layer = on(&map(rows, Some(slope())), mapped_trees);
    assert_eq!(
        (layer.name, layer.drawn, layer.copies.len()),
        ("trees", 2, 1)
    );
    let places = &layer.copies[0].places;
    assert_eq!([places[0].0[0], places[0].0[2]], [10., -20.]);
    assert!((places[0].0[1] - 102.).abs() < 1e-3 && (places[1].0[1] - 99.5).abs() < 1e-3);
    assert!(
        places
            .iter()
            .all(|(_, turn, size)| (*turn, *size) == (0., 1.))
    );
    assert!(on(&map(vec![], None), mapped_trees).copies.is_empty());
}

#[test]
fn a_mapped_tree_stands_beside_the_road_and_in_no_house() {
    let tree = |at: Q| row(TREES, 0, 0, &[(0, &[at])]);
    let square: &[Q] = &[[2000, 80], [2400, 80], [2400, 900], [2000, 900]];
    // 20 m wide, as the file states, so that it does not give way to the house
    let mut motorway = row(SEGMENTS, 1, 0, &[(0, &[[-5000, 0], [5000, 0]])]);
    motorway.road = Some(Box::new(Road {
        class: 1,
        spans: vec![rules::span::WIDTH, 200, 0, 1],
        ..Road::default()
    }));
    let city = map(
        vec![
            row(BUILDINGS, 0, 100, &[(0, square)]),
            motorway,
            tree([100, 90]),
            tree([-100, -60]),
            tree([500, 104]),
            tree([2200, 95]), // with a house in place of its nearer edge
            tree([2200, 400]),
        ],
        None,
    );
    let layer = on(&city, mapped_trees);
    let places = &layer.copies[0].places;
    let at = |k: usize| [places[k].0[0], -places[k].0[2]].map(|v| (v * 10.).round() as i32);
    assert_eq!(
        [at(0), at(1), at(2)],
        [[100, 105], [-100, -105], [500, 104]]
    );
    assert_eq!((layer.drawn, places.len()), (3, 3));
    assert_eq!(layer.left_out.values().sum::<usize>(), 2);
}

#[test]
fn template_trees_keep_off_what_the_viewer_keeps_them_off() {
    let square = |x: i32, y: i32, w: i32| [[x, y], [x + w, y], [x + w, y + w], [x, y + w]];
    let forest = || {
        row(
            GREEN,
            rules::FOREST_KIND,
            0,
            &[(0, &square(-5000, -5000, 10000))],
        )
    };
    let bare = placed(&map(vec![forest()], None));
    // one in every cell of 20 x 20 m that lies in the forest whole
    assert_eq!(bare.len(), 50 * 50);
    assert_eq!(
        bare.iter().map(|t| t.at).collect::<BTreeSet<_>>().len(),
        bare.len()
    );

    let mut tunnel = row(SEGMENTS, 1, 0, &[(0, &[[-5000, 4000], [5000, 4000]])]);
    tunnel.road.as_mut().expect("a road").spans = vec![rules::span::TUNNEL, 1, 0, 1];
    let city = map(
        vec![
            forest(),
            row(BUILDINGS, 0, 100, &[(0, &square(100, 100, 1000))]),
            row(SEGMENTS, 1, 0, &[(0, &[[-5000, 3000], [5000, 3000]])]),
            tunnel,
            row(
                WATER_AREAS,
                0,
                0,
                &[
                    (0, &square(-3000, -3000, 1000)),
                    (1, &square(-2800, -2800, 500)),
                ],
            ),
            row(WATER_LINES, 1, 0, &[(0, &[[-4000, -5000], [-4000, 5000]])]),
            row(LAND_USE, 8, 0, &[(0, &square(2000, -3000, 1000))]),
            row(LAND_USE, 1, 0, &[(0, &square(-1000, -1000, 1000))]),
        ],
        None,
    );
    let within = |[x, y]: Q, [x0, y0, w]: [i32; 3]| {
        (x0 + 1..x0 + w).contains(&x) && (y0 + 1..y0 + w).contains(&y)
    };
    let kept = |[x, y]: Q| {
        !(within([x, y], [100, 100, 1000])
            || (y - 3000).abs() <= 104 // a motorway, 20 m wide, and a trunk
            || (within([x, y], [-3000, -3000, 1000]) && !within([x, y], [-2800, -2800, 500]))
            || (x + 4000).abs() <= 60 // a river, 12 m wide
            || within([x, y], [2000, -3000, 1000]))
    };
    let left = placed(&city);
    let want: Vec<_> = bare.iter().copied().filter(|t| kept(t.at)).collect();
    assert!(want.len() < bare.len() - 100);
    assert_eq!(left, want);
    let layer = on(&city, template_trees);
    assert_eq!((layer.name, layer.drawn), ("template_trees", want.len()));
}

// ------------------------------------------------ beside the viewer

/// How far a corner may lie from the viewer's, in metres: that one holds its places in 32 bits and
/// asks for the ground at the rounded place.
const ROOM_M: f64 = 2e-3;

/// The square metres a ring encloses.
fn enclosed(ring: &[[f64; 2]]) -> f64 {
    let from = ring[0];
    let twice: f64 = ring
        .windows(2)
        .map(|p| {
            let [a, b] = [0, 1].map(|n| [0, 1].map(|k| p[n][k] - from[k]));
            a[0] * b[1] - a[1] * b[0]
        })
        .sum();
    (twice / 2.).abs()
}

/// The same of areas without their holes, by colour.
fn outlined(areas: &[Area]) -> BTreeMap<[u8; 3], f64> {
    let mut out = BTreeMap::new();
    for area in areas {
        let own =
            enclosed(&area.rings[0]) - area.rings[1..].iter().map(|r| enclosed(r)).sum::<f64>();
        *out.entry(area.paint.colour).or_insert(0.) += own;
    }
    out
}

/// What stands on one map beside what the viewer draws there: a line of numbers, or `None` where
/// Node is missing.
fn beside_the_viewer(file: &Path, terrain: Option<&Path>) -> Option<String> {
    let read = |path: &Path| std::fs::read(path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
    let city = City::read(&read(file), terrain.map(read).as_deref()).expect("a map");
    let names = [
        "city/walls",
        "city/structures:lines",
        "city/structures:towers",
        "plain/trees",
        "city/cliffs",
        "city/works",
    ];
    let theirs = viewer::parts(&city, [Some(file), terrain], &names)?;
    let ground = Ground::new(&city);
    let roads = Roads::new(&city, &ground, &Cancel::new()).expect("roads");
    let parapets = walls::parapets(&city, &roads.net);
    let walls = walls::layer(&city, &parapets, &ground, &Cancel::new()).expect("walls");
    let works = on(&city, structures::layer);
    let (towers, lines): (Vec<_>, Vec<_>) = works
        .patches
        .iter()
        .partition(|p| p.paint.colour == rules::TOWER_COLOUR);
    let ours = [
        viewer::of_patches(&walls.patches),
        viewer::of_patches(lines),
        viewer::of_patches(towers),
    ];
    let mut said = vec![];
    for (k, own) in ours.iter().enumerate() {
        let found = viewer::compare(own, &theirs.triangles(k), ROOM_M);
        assert!(
            found.only_ours.is_empty() && found.only_theirs.is_empty(),
            "{}: {}: {} triangles equal, {} only in the library (first {:?}), {} only in the \
             viewer (first {:?})",
            file.display(),
            names[k],
            found.same,
            found.only_ours.len(),
            found.only_ours.first(),
            found.only_theirs.len(),
            found.only_theirs.first()
        );
        said.push(format!(
            "{} {} triangles, {:.2} mm",
            names[k],
            found.same,
            1e3 * found.farthest
        ));
    }

    let viewers = theirs.trees(3);
    let own = on(&city, template_trees);
    let own = own.copies.first().map_or(&[][..], |copies| &copies.places);
    assert_eq!(own.len(), viewers.len(), "{}: trees", file.display());
    let mut farthest = 0f64;
    for ((place, _, size), (at, large)) in own.iter().zip(viewers) {
        farthest = (0..3)
            .map(|k| (place[k] - at[k]).abs())
            .fold(farthest, f64::max);
        assert!(
            (size - large).abs() < 1e-6,
            "{}: {place:?} is {size}, not {large}",
            file.display()
        );
    }
    assert!(
        farthest < ROOM_M,
        "{}: a tree stands {farthest} m off",
        file.display()
    );
    said.push(format!(
        "{} {}, {:.2} mm",
        names[3],
        own.len(),
        1e3 * farthest
    ));
    // what lies flat is cut into the ground later; here its outlines cover as much, colour by
    // colour, as the viewer's triangles do before that one cuts them along its ground
    if terrain.is_none() {
        let under = Ground::new(&city);
        for (k, areas) in [
            (4, walls::cliffs(&city, &under)),
            (5, structures::flat(&city, &under)),
        ] {
            let own = outlined(&areas.expect("areas"));
            let mut viewers = BTreeMap::new();
            for t in theirs.triangles(k) {
                let ring = t.corners.map(|[x, _, z]| [x, -z]);
                *viewers.entry(t.colour).or_insert(0.) += enclosed(&ring);
            }
            assert!(
                own.keys().eq(viewers.keys()),
                "{}: {own:?}, {viewers:?}",
                names[k]
            );
            for (colour, own) in &own {
                let off = (own / viewers[colour] - 1.).abs();
                said.push(format!("{} {own:.1} m2, off by {off:.1e}", names[k]));
                assert!(off < 1e-3, "{}: {}", file.display(), said.join("; "));
            }
        }
    }
    let ground = if terrain.is_some() {
        "on terrain"
    } else {
        "flat"
    };
    let name = file.file_name().expect("a name").to_string_lossy();
    Some(format!("{name} {ground}: {}", said.join("; ")))
}

#[test]
fn golden_maps_equal_the_viewers() {
    std::thread::scope(|scope| {
        for name in [
            "walls",
            "infrastructure",
            "green",
            "land_use",
            "joined",
            "tile_grid",
        ] {
            scope.spawn(move || {
                let file = viewer::golden(&format!("{name}.city.parquet"));
                if let Some(said) = beside_the_viewer(&file, None) {
                    println!("{said}");
                }
            });
        }
    });
}

/// The same on the city files that `TERRABAKE_MAPS` lists as a PATH lists folders, each flat and,
/// where its terrain file lies beside it, on terrain.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn maps_equal_the_viewers() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    std::thread::scope(|scope| {
        for file in std::env::split_paths(&maps) {
            scope.spawn(move || {
                let name = file
                    .to_string_lossy()
                    .replace(".city.parquet", ".terrain.parquet");
                let terrain = PathBuf::from(name);
                for under in [None, terrain.exists().then_some(&*terrain)] {
                    println!("{}", beside_the_viewer(&file, under).expect("Node"));
                }
            });
        }
    });
}

#[test]
fn a_wall_along_a_deck_over_water_is_no_wall() {
    let line = |y: i32| row(WALLS, 1, 20, &[(0, &[[100, y], [2100, y]])]);
    let mut bridge = row(SEGMENTS, 1, 0, &[(0, &[[100, 0], [2100, 0]])]);
    bridge.zs = vec![65, 65];
    bridge.road = Some(Box::new(Road {
        class: 3,
        spans: vec![1, 1, 0, 1, 4, 160, 0, 1],
        ..Default::default()
    }));
    let ring: &[Q] = &[
        [600, -900],
        [1600, -900],
        [1600, 900],
        [600, 900],
        [600, -900],
    ];
    let water = row(WATER_AREAS, 1, 0, &[(1, ring)]);
    let count = |rows: Vec<Row>| {
        let city = map(rows, None);
        let ground = Ground::new(&city);
        let roads = Roads::new(&city, &ground, &Cancel::new()).expect("roads");
        walls::parapets(&city, &roads.net)
    };
    // the first at the edge of the deck, the second far from it
    let found = count(vec![line(85), line(300), bridge.clone(), water]);
    assert_eq!(found.into_iter().collect::<Vec<_>>(), [0]);
    assert!(count(vec![line(85), bridge]).is_empty());
}
