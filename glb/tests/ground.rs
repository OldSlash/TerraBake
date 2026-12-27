//! The ground and what lies on it beside the viewer's own: the heights of the drawn ground, and
//! what shows on top at every place. Runs the viewer's modules under Node.
mod viewer;

use std::{collections::BTreeMap, path::Path};
use terrabake_glb::{
    Cancel, City, Layer,
    city::Terrain,
    decks,
    drape::Ground,
    ground::ground,
    lines,
    roads::Roads,
    rules::{self, shown},
    structures, walls,
};

use terrabake_reader::{Part, Row};

const PLACES: usize = 1500;

/// What the viewer draws: the origin of its places, its layers and all its numbers.
struct Theirs {
    origin: [f64; 2],
    layers: Vec<(String, usize)>,
    numbers: Vec<f64>,
}

fn theirs(city: &Path, terrain: Option<&Path>, side: usize) -> Option<Theirs> {
    let side = side.to_string();
    let terrain = terrain.unwrap_or(Path::new("-"));
    let made = viewer::run("ground.mjs", &[city, terrain, Path::new(&side)])?;
    let end = made.iter().position(|b| *b == b'\n').expect("a first line");
    let head: serde_json::Value = serde_json::from_slice(&made[..end]).expect("JSON");
    let number = |b: &[u8; 8]| f64::from_le_bytes(*b);
    Some(Theirs {
        origin: serde_json::from_value(head["origin"].clone()).expect("an origin"),
        layers: serde_json::from_value(head["layers"].clone()).expect("layers"),
        numbers: made[end + 1..]
            .as_chunks::<8>()
            .0
            .iter()
            .map(number)
            .collect(),
    })
}

fn cut(city: &City) -> Vec<Layer> {
    let on = Ground::new(city);
    let roads = Roads::new(city, &on, &Cancel::new()).expect("roads");
    let mut areas = lines::ribbons(&roads, &on, 1, &Cancel::new()).expect("ribbons");
    areas.extend(walls::cliffs(city, &on).expect("cliffs"));
    areas.extend(structures::flat(city, &on).expect("flat structures"));
    let (_, openings) = decks::layers(city, &roads, &on, &Cancel::new()).expect("decks");
    ground(city, &on, areas, openings, &Cancel::new()).expect("the ground")
}

/// The numbers of the places of a map, `PLACES` a side, that a triangle covers.
fn covered(extent: [f64; 4], corners: [[f64; 2]; 3], mut found: impl FnMut(usize)) {
    // places lie beside round numbers, where edges run
    let of = |p: [f64; 2]| {
        [0, 1].map(|k| (p[k] - extent[k]) / (extent[k + 2] - extent[k]) * PLACES as f64 - 0.381_966)
    };
    let t = corners.map(of);
    let held = |v: f64| v.ceil().clamp(0., PLACES as f64) as usize;
    let rows = t.iter().map(|p| p[1]);
    for row in held(rows.clone().fold(f64::MAX, f64::min))..held(rows.fold(f64::MIN, f64::max)) {
        let y = row as f64;
        let mut ends = [f64::MAX, f64::MIN];
        for k in 0..3 {
            let (a, b) = (t[k], t[(k + 1) % 3]);
            if (a[1] <= y) != (b[1] <= y) {
                // the same number for the edge taken the other way round
                let (a, b) = if a[1] < b[1] { (a, b) } else { (b, a) };
                let x = a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]);
                ends = [ends[0].min(x), ends[1].max(x)];
            }
        }
        for column in held(ends[0])..held(ends[1]) {
            found(row * PLACES + column);
        }
    }
}

type Shown = (String, [u8; 3]);

#[test]
fn what_shows_on_top_is_the_viewers() {
    let names = [
        "full",
        "green",
        "land_use",
        "infrastructure",
        "segments",
        "joined",
        "tile_grid",
    ];
    for name in names {
        shows_on_top(&viewer::golden(&format!("{name}.city.parquet")));
    }
}

/// The same of the city files that `TERRABAKE_MAPS` lists as a PATH lists folders.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn what_shows_on_top_of_maps_is_the_viewers() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    std::thread::scope(|scope| {
        for file in std::env::split_paths(&maps) {
            scope.spawn(move || shows_on_top(&file));
        }
    });
}

/// How far beside its place an edge may lie, in metres: the viewer holds how far the plain look has an edge
/// from another one in steps of 4 mm.
const ROOM_M: f64 = 0.004;

/// Holds what shows on top of a map to the viewer: no place is covered twice, and what covers it is what the
/// viewer shows there or right beside it.
fn shows_on_top(path: &Path) {
    let name = path.file_name().expect("a name").to_string_lossy();
    let Some(theirs) = theirs(path, None, 0) else {
        return;
    };
    let city = City::read(&std::fs::read(path).expect("a map"), None).expect("a city");
    let own = city.origin_m();
    let shift = [0, 1].map(|k| theirs.origin[k] - own[k]);
    let bare: Shown = ("ground".into(), shown([255; 3], 1., rules::PALETTE_GROUND));
    let mut kinds: Vec<Shown> = vec![(String::new(), [0; 3]), bare];
    let mut number = |kind: Shown| {
        let at = kinds.iter().position(|k| *k == kind);
        at.unwrap_or_else(|| {
            kinds.push(kind);
            kinds.len() - 1
        })
    };
    let mut found = vec![0; PLACES * PLACES];
    let mut times = vec![0; PLACES * PLACES];
    for layer in cut(&city) {
        for patch in &layer.patches {
            let kind = number((layer.name.to_owned(), patch.paint.colour));
            for t in &patch.mesh.triangles {
                let corners = t.map(|n| {
                    let [x, _, z] = patch.mesh.places[n as usize];
                    [x, -z]
                });
                covered(city.extent, corners, |at| {
                    found[at] = kind;
                    times[at] += 1;
                });
            }
        }
    }
    let twice = times.iter().filter(|n| **n > 1).count();
    assert_eq!(twice, 0, "{name}: places that two surfaces cover");
    // what the viewer shows, moved so far
    let mut wanted = |by: [f64; 2]| {
        let mut wanted = vec![1; PLACES * PLACES];
        let mut triangles = theirs.numbers.as_chunks::<7>().0.iter();
        for (layer, count) in &theirs.layers {
            for t in triangles.by_ref().take(*count) {
                let [_, red, green, blue] = (t[6] as u32).to_be_bytes();
                let colour = if layer.is_empty() {
                    [0; 3]
                } else {
                    [red, green, blue]
                };
                let kind = number((layer.clone(), colour));
                let corners =
                    [0, 2, 4].map(|k| [t[k] + shift[0] + by[0], t[k + 1] + shift[1] + by[1]]);
                covered(city.extent, corners, |at| wanted[at] = kind);
            }
        }
        wanted
    };
    let differ = |places: &[usize], wanted: &[usize]| -> Vec<usize> {
        let differs = |at: &usize| found[*at] != wanted[*at];
        places.iter().copied().filter(differs).collect()
    };
    let all: Vec<usize> = (0..found.len()).collect();
    let as_it_is = wanted([0.; 2]);
    let there = differ(&all, &as_it_is);
    let mut left = there.clone();
    for x in [-1., 0., 1.] {
        for y in [-1., 0., 1.] {
            if !left.is_empty() && [x, y] != [0.; 2] {
                left = differ(&left, &wanted([x * ROOM_M, y * ROOM_M]));
            }
        }
    }
    let more = left.len();
    let place = |at: &usize| {
        let of = |n: usize, k: usize| {
            let wide = city.extent[k + 2] - city.extent[k];
            city.extent[k] + (n as f64 + 0.381_966) / PLACES as f64 * wide
        };
        let [own, other] = [found[*at], as_it_is[*at]].map(|kind| &kinds[kind]);
        ([of(at % PLACES, 0), of(at / PLACES, 1)], own, other)
    };
    // Where the floor of a trench comes up over the ground the viewer's opening goes on under it, here the
    // ground does. What else differs is no road.
    left.retain(|at| {
        let (_, own, other) = place(at);
        !other.0.is_empty() && (own.0 == "segments" || other.0 == "segments")
    });
    println!(
        "{name}: {} of {} places differ, {more} by more than an edge, {} of roads",
        there.len(),
        found.len(),
        left.len()
    );
    let first: Vec<_> = left.iter().take(5).map(place).collect();
    assert!(
        left.is_empty(),
        "{name}: {} places differ: {first:.2?}",
        left.len()
    );
}

#[test]
fn water_is_level_under_a_bridge_and_falls_along_a_river() {
    // a slope of 800 m that rises to the north, a river down it with a bridge the model kept, 20 m
    // high, and a pond beside it with a mound in it
    let area = |[w, s, e, n]: [i32; 4], layer: i8| Row {
        layer,
        kind: 1,
        parts: vec![Part {
            role: 0,
            pts: [[w, s], [e, s], [e, n], [w, n]]
                .map(|p| p.map(|v| 10 * v))
                .to_vec(),
        }],
        ..Row::default()
    };
    let course = Row {
        layer: 4,
        kind: 1,
        parts: vec![Part {
            role: 0,
            pts: vec![[3500, 7900], [3500, 100]],
        }],
        ..Row::default()
    };
    let height = |x: i64, y: i64| {
        let bridge = (300..=400).contains(&x) && (395..=405).contains(&y);
        let mound = (550..=560).contains(&x) && (550..=560).contains(&y);
        y as f64 / 100. + if bridge { 20. } else { 0. } + if mound { 5. } else { 0. }
    };
    let terrain = Terrain {
        cell: 5.,
        unit: 0.1,
        first: [0, 0],
        points: [161, 161],
        heights: (0..161 * 161)
            .map(|n| (10. * height(n % 161 * 5, n / 161 * 5)).round() as i32)
            .collect(),
        anchors: BTreeMap::new(),
    };
    let header = serde_json::json!({"unit_m": 0.1, "extent_m": [0, 0, 800, 800]});
    let rows = vec![
        area([300, 0, 400, 800], 3),
        area([500, 500, 600, 600], 3),
        course,
    ];
    let city = City::of_rows(header, rows, Some(terrain)).expect("a map");
    let ground = Ground::new(&city);
    let at = |x: f64, y: f64| {
        let [ox, oy] = city.origin_m();
        ground.height_at([x - ox, y - oy])
    };
    let mut before = f64::NEG_INFINITY;
    for y in (20..=780).step_by(20) {
        let y = f64::from(y);
        let level = at(350., y);
        assert!(level >= before && level < y / 100. + 1., "{level} m at {y}");
        assert!((at(320., y) - at(380., y)).abs() < 0.5);
        before = level;
    }
    let pond = at(520., 520.);
    for x in (505..=575).step_by(10) {
        for y in (505..=575).step_by(10) {
            assert!(
                (at(f64::from(x), f64::from(y)) - pond).abs() < 1e-3,
                "{x} {y}"
            );
        }
    }
}

#[test]
fn the_ground_is_the_viewers() {
    let [city, terrain] =
        ["city", "terrain"].map(|kind| viewer::golden(&format!("tile_anchors.{kind}.parquet")));
    lies_as_the_viewers(&city, &terrain, 200, 1e-9);
}

/// The same of the city files that `TERRABAKE_MAPS` lists as a PATH lists folders, with the terrain
/// files beside them.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn the_ground_of_maps_is_the_viewers() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    std::thread::scope(|scope| {
        for city in std::env::split_paths(&maps) {
            let terrain = city.to_string_lossy().replace(".city.", ".terrain.");
            scope.spawn(move || lies_as_the_viewers(&city, Path::new(&terrain), 1000, HIGH_M));
        }
    });
}

/// How far apart two heights may lie, in metres: the mesh is laid through the streets of a whole map in
/// sums of 32 bits, whose last ones hang on the order of the streets.
const HIGH_M: f64 = 1e-3;

/// Holds the drawn ground, the surface under the streets and the shade to the viewer's at `side`
/// times as many places over a map, within `room` metres.
fn lies_as_the_viewers(path: &Path, terrain: &Path, side: usize, room: f64) {
    let Some(theirs) = theirs(path, Some(terrain), side) else {
        return;
    };
    let read = |path: &Path| std::fs::read(path).expect("a file");
    let city = City::read(&read(path), Some(&read(terrain))).expect("a city");
    let own = city.origin_m();
    let on = Ground::new(&city);
    let triangles: usize = theirs.layers.iter().map(|l| l.1).sum();
    let places = theirs.numbers[7 * triangles..].as_chunks::<5>().0;
    assert_eq!(places.len(), side * side);
    assert!(
        places.iter().any(|p| p[4] != 1.),
        "a level terrain shows nothing"
    );
    let mut farthest = 0f64;
    for [x, y, height, surface, shade] in places {
        let p = [x + theirs.origin[0] - own[0], y + theirs.origin[1] - own[1]];
        let found = [on.height_at(p), on.surface_at(p), on.shade_at(p)];
        for (found, wanted) in found.into_iter().zip([height, surface, shade]) {
            assert!(
                (found - wanted).abs() < room,
                "{}: at {p:?}: {found}, {wanted}",
                path.display()
            );
            farthest = farthest.max((found - wanted).abs());
        }
    }
    println!("{}: the ground within {farthest:.1e} m", path.display());
}
