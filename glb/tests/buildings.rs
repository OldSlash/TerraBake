//! The houses of the golden files, corner by corner.
use serde_json::json;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};
use terrabake_glb::outline::{NO_AREA, NOT_WHOLE};
use terrabake_glb::write::{self, Form, LIMIT};
use terrabake_glb::{
    Cancel, City, Layer, buildings, city::Terrain, drape::Ground, roads::Roads, rules,
};

use terrabake_reader::{Part, Road, Row};

mod common;
mod corrected;
mod viewer;

/// A place and its colour.
type Corner = ([f64; 3], [u8; 3]);

const MILLIMETRE: f64 = 1e-3;

/// Every golden city file by its name, flat.
fn cities() -> Vec<(String, City)> {
    let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../testdata/golden");
    let mut names: Vec<String> = std::fs::read_dir(&folder)
        .expect("the golden files")
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter_map(|name| Some(name.strip_suffix(".city.parquet")?.to_owned()))
        .collect();
    names.sort();
    let read = |name: &String| {
        let bytes =
            std::fs::read(folder.join(format!("{name}.city.parquet"))).expect("a golden file");
        City::read(&bytes, None).unwrap_or_else(|e| panic!("{name}: {e:#}"))
    };
    names
        .iter()
        .map(|name| (name.clone(), read(name)))
        .collect()
}

/// Ground that rises to the east by half a metre a metre, over 200 m.
fn slope() -> Terrain {
    Terrain {
        cell: 5.,
        unit: 0.1,
        first: [0, 0],
        points: [41, 41],
        heights: (0..41 * 41).map(|n| n % 41 * 25).collect(),
        anchors: BTreeMap::new(),
    }
}

fn houses(city: &City) -> Layer {
    let (ground, cancel) = (Ground::new(city), Cancel::new());
    let roads = Roads::new(city, &ground, &cancel).expect("roads");
    buildings::layer(city, &roads.decks, &ground, &cancel).expect("houses")
}

/// The corners a GLB of the layer holds, read back out of its bytes, with their colours.
fn corners(city: &City, layer: &Layer, small: bool) -> Vec<Corner> {
    let form = Form {
        editable: city.editable,
        small: small.then_some(city.unit),
        threads: 1,
        limit: LIMIT,
        within: &[],
        cancel: &Cancel::new(),
    };
    let layers = vec![(layer.clone(), json!({}))];
    let written = write::glb(&json!({"version": "2.0"}), layers, &form).expect("a GLB");
    let of = |part: common::Part| {
        let colours = part.colours.expect("a colour per corner");
        let light = |[r, g, b, _]: [u8; 4]| [r, g, b];
        part.places.into_iter().zip(colours.into_iter().map(light))
    };
    let glb = common::Glb::parse(&written.bytes);
    glb.parts().into_iter().flat_map(of).collect()
}

/// Whether a house stands over a street by a correction, so that one sees it from beneath.
fn closed_beneath(row: &Row) -> bool {
    row.over > 0 && row.min > 0
}

#[test]
fn every_corner_is_the_city_files() {
    look_at_corners(false, MILLIMETRE);
}

/// 16 bits hold every place in the plane; a height on terrain is held to half a unit of the file.
#[test]
fn so_it_is_in_the_small_form() {
    look_at_corners(true, 0.05);
}

/// The houses' corners in the GLB against the city file: the same places within a millimetre, the
/// heights within `high` metres.
fn look_at_corners(small: bool, high: f64) {
    let mut seen = 0;
    for (name, city) in cities() {
        let layer = houses(&city);
        let rows: Vec<_> = city.layer("buildings").collect();
        assert_eq!(layer.drawn, rows.len(), "{name}: {:?}", layer.left_out);
        assert_eq!(layer.name, "buildings");
        let origin = city.origin_m();
        let mut open: BTreeMap<[i64; 2], Vec<Corner>> = BTreeMap::new();
        for corner in corners(&city, &layer, small) {
            let [x, _, z] = corner.0;
            open.entry([x, -z].map(|v| v.round() as i64))
                .or_default()
                .push(corner);
        }
        for row in rows {
            let height = |v: u16| f64::from(v) / 10.;
            let [walls, roof] = rules::house(row.height);
            let foot = height(row.min.min(row.height));
            for q in row.points() {
                // the place in the file, in metres from the system's origin
                let place = q.map(|v| f64::from(v) * city.unit);
                let mut wanted = vec![(height(row.height), roof)];
                if foot < height(row.height) {
                    wanted.extend([(height(row.height), walls), (foot, walls)]);
                }
                if closed_beneath(row) {
                    wanted.push((foot, rules::CONCRETE));
                }
                for (up, colour) in wanted {
                    let near = |c: &Corner| {
                        let [x, y, z] = c.0;
                        c.1 == colour
                            && (x + origin[0] - place[0]).abs() < MILLIMETRE
                            && (y - up).abs() < high
                            && (origin[1] - z - place[1]).abs() < MILLIMETRE
                    };
                    let mut found = false;
                    let at = city.at(q).map(|v| v.round() as i64);
                    for square in
                        (-1..=1).flat_map(|i| (-1..=1).map(move |j| [at[0] + i, at[1] + j]))
                    {
                        let Some(there) = open.get_mut(&square) else {
                            continue;
                        };
                        if let Some(k) = there.iter().position(near) {
                            there.swap_remove(k);
                            found = true;
                            break;
                        }
                    }
                    assert!(found, "{name}: no corner at {place:?}, {up} m high");
                    seen += 1;
                }
            }
        }
        let over: usize = open.values().map(Vec::len).sum();
        assert_eq!(over, 0, "{name}: corners the city file has not");
    }
    assert!(seen > 200, "{seen} corners looked at");
}

#[test]
fn walls_face_outward_and_roofs_up() {
    for (name, city) in cities() {
        let layer = houses(&city);
        let (mut up, mut down, mut sides, mut solid) = (0., 0., 0., 0.);
        for mesh in layer.patches.iter().map(|p| &p.mesh) {
            let shades = mesh.shades.as_deref().expect("a colour per corner");
            for t in &mesh.triangles {
                let beneath = shades[t[0] as usize] == rules::CONCRETE;
                let [a, b, c] = t.map(|k| mesh.places[k as usize]);
                let (u, v) = (
                    [0, 1, 2].map(|k| b[k] - a[k]),
                    [0, 1, 2].map(|k| c[k] - a[k]),
                );
                let normal = [
                    u[1] * v[2] - u[2] * v[1],
                    u[2] * v[0] - u[0] * v[2],
                    u[0] * v[1] - u[1] * v[0],
                ];
                if beneath {
                    down -= normal[1] / 2.;
                    continue;
                }
                assert!(normal[1] >= 0., "{name}: a triangle that looks down");
                up += normal[1] / 2.;
                if normal[1] == 0. {
                    // the area over the ground that the walls close in, by the theorem of Gauss
                    let middle = [0, 1, 2].map(|k| (a[k] + b[k] + c[k]) / 3.);
                    solid += (normal[0] * middle[0] + normal[2] * middle[2]) / 4.;
                    sides += (normal[0].powi(2) + normal[2].powi(2)).sqrt() / 2.;
                }
            }
        }
        let (mut area, mut under, mut wall, mut volume) = (0., 0., 0., 0.);
        for row in city.layer("buildings") {
            let high = f64::from(row.height - row.min.min(row.height)) / 10.;
            for part in &row.parts {
                let n = part.pts.len();
                let p: Vec<[f64; 2]> = part.pts.iter().map(|&q| city.at(q)).collect();
                let edges = || (0..n).map(|k| (p[k], p[(k + 1) % n]));
                let twice: f64 = edges().map(|(a, b)| a[0] * b[1] - a[1] * b[0]).sum();
                let own = if part.role == 1 {
                    -twice.abs() / 2.
                } else {
                    twice.abs() / 2.
                };
                area += own;
                under += if closed_beneath(row) { own } else { 0. };
                volume += own * high;
                wall += high
                    * edges()
                        .map(|(a, b)| ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt())
                        .sum::<f64>();
            }
        }
        for (what, got, wanted) in [
            ("roofs", up, area),
            ("undersides", down, under),
            ("walls", sides, wall),
            ("inside", solid, volume),
        ] {
            assert!(
                (got - wanted).abs() <= 1e-6 * wanted,
                "{name}: {what} {got} and not {wanted}"
            );
        }
    }
}

#[test]
fn a_house_that_cannot_be_filled_is_left_out_and_counted() {
    let house = |rings: &[&[[i32; 2]]]| Row {
        layer: 1,
        height: 90,
        parts: rings
            .iter()
            .enumerate()
            .map(|(n, ring)| Part {
                role: i8::from(n > 0),
                pts: ring.to_vec(),
            })
            .collect(),
        ..Row::default()
    };
    let square: &[[i32; 2]] = &[[0, 0], [100, 0], [100, 100], [0, 100]];
    let rows = vec![
        house(&[square]),
        // a court that crosses the outer ring, and an outline without area
        house(&[square, &[[50, 50], [50, 60], [150, 60], [150, 50]]]),
        house(&[&[[0, 0], [100, 0], [200, 0]]]),
        house(&[square, &[[20, 20], [20, 80], [80, 80], [80, 20]]]),
    ];
    let header = json!({"unit_m": 0.1, "extent_m": [0, 0, 2000, 2000]});
    let city = City::of_rows(header, rows, None).expect("a map");
    let layer = houses(&city);
    assert_eq!(layer.drawn, 2);
    let reasons: Vec<_> = layer.left_out.into_iter().collect();
    assert_eq!(reasons, [(NOT_WHOLE.0, 1), (NO_AREA.0, 1)]);
    // four walls and a roof of two triangles; eight walls and a roof of eight
    let triangles: usize = layer.patches.iter().map(|p| p.mesh.triangles.len()).sum();
    assert_eq!(triangles, 8 + 2 + 16 + 8);
}

/// A house of a rectangle in metres, its height in metres and where that comes from.
fn block([w, s, e, n]: [i32; 4], height: u16, source: u8) -> Row {
    let pts = [[w, s], [e, s], [e, n], [w, n]].map(|p| p.map(|v| 10 * v));
    Row {
        layer: 1,
        height: 10 * height,
        source,
        parts: vec![Part {
            role: 0,
            pts: pts.to_vec(),
        }],
        ..Row::default()
    }
}

#[test]
fn neighbours_and_steps_are_independent_in_an_editable_scene() {
    let header = json!({"unit_m": 0.1, "extent_m": [0, 0, 200, 200]});
    let rows = vec![
        block([10, 10, 70, 30], 6, 1),
        block([70, 10, 80, 30], 15, 1),
    ];
    let mut city = City::of_rows(header, rows, Some(slope())).unwrap();
    city.editable = true;
    let layer = houses(&city);
    assert_eq!(layer.patches.len(), 2);
    let form = Form {
        editable: true,
        small: None,
        threads: 2,
        limit: LIMIT,
        within: &[],
        cancel: &Cancel::new(),
    };
    let made = write::glb(&json!({"version":"2.0"}), vec![(layer, json!({}))], &form).unwrap();
    let glb = common::Glb::parse(&made.bytes);
    let parts = glb.parts();
    assert_eq!(parts.len(), 2);
    assert!(
        parts[0].triangles.len() > 10,
        "the first house climbs in steps"
    );
    for (i, [west, east]) in [[-90., -30.], [-30., -20.]].into_iter().enumerate() {
        assert_eq!(parts[i].node, format!("buildings_{i}"));
        let xs = parts[i].places.iter().map(|p| p[0]);
        assert_eq!(xs.clone().reduce(f64::min), Some(west));
        assert_eq!(xs.reduce(f64::max), Some(east));
        let x = glb.root["nodes"][i]["translation"][0].as_f64().unwrap();
        assert!((west..=east).contains(&x), "local pivot of house {i}");
    }
}

/// The feet and the roofs of one house on the slope: their heights with the west and the east end
/// of each, from west to east.
fn stands(row: Row) -> Vec<[f64; 4]> {
    let header = json!({"unit_m": 0.1, "extent_m": [0, 0, 200, 200]});
    let city = City::of_rows(header, vec![row], Some(slope())).expect("a map");
    let [ox, _] = city.origin_m();
    let layer = houses(&city);
    assert_eq!(layer.drawn, 1);
    let mut out: Vec<[f64; 4]> = vec![];
    for mesh in layer.patches.iter().map(|p| &p.mesh) {
        // the walls, each of two triangles
        let upright = |t: &&[u32; 3]| {
            let [a, b, c] = t.map(|k| mesh.places[k as usize][1]);
            a != b || b != c
        };
        let walls: Vec<_> = mesh.triangles.iter().filter(upright).collect();
        for t in walls.as_chunks::<2>().0 {
            let corners = t.iter().flat_map(|t| t.iter());
            let p = corners.map(|k| mesh.places[*k as usize]);
            let far =
                |k: usize, f: fn(f64, f64) -> f64, from: f64| p.clone().map(|p| p[k]).fold(from, f);
            let wall = [
                far(1, f64::min, f64::INFINITY),
                far(1, f64::max, f64::NEG_INFINITY),
                far(0, f64::min, f64::INFINITY) + ox,
                far(0, f64::max, f64::NEG_INFINITY) + ox,
            ];
            if wall[3] - wall[2] < 0.01 {
                continue; // it runs north
            }
            let near = |own: &[f64; 4]| (0..4).all(|k| (own[k] - wall[k]).abs() < 0.01);
            if !out.iter().any(near) {
                out.push(wall);
            }
        }
    }
    out.sort_by(|a, b| a[2].total_cmp(&b[2]));
    out
}

#[test]
fn a_house_around_a_yard_climbs_without_a_wall_across_it() {
    // open to the high side, 60 m by 60 m, its wings 15 m wide; the ground rises by 0.5 m a metre
    let ring = [
        [0, 0],
        [60, 0],
        [60, 15],
        [15, 15],
        [15, 45],
        [60, 45],
        [60, 60],
        [0, 60],
    ];
    let row = Row {
        layer: 1,
        height: 60,
        parts: vec![Part {
            role: 0,
            pts: ring.map(|p| p.map(|v| 10 * (v + 40))).to_vec(),
        }],
        ..Row::default()
    };
    let header = json!({"unit_m": 0.1, "extent_m": [0, 0, 200, 200]});
    let city = City::of_rows(header, vec![row], Some(slope())).expect("a map");
    let [ox, oy] = city.origin_m();
    let layer = houses(&city);
    let (mut roof, mut steps, mut long) = (0., 0, 0.);
    for mesh in layer.patches.iter().map(|p| &p.mesh) {
        for t in &mesh.triangles {
            let p = t.map(|k| mesh.places[k as usize]);
            let [a, b, c] = p.map(|[x, _, z]| [x + ox - 40., oy - z - 40.]);
            let twice = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
            if twice.abs() > 1e-6 {
                roof += twice / 2.;
                continue;
            }
            // half of a wall; one that runs north in the open or at a step
            let far = |k: usize| [a, b, c].map(|q| q[k]);
            let span =
                |v: [f64; 3]| [f64::min, f64::max].map(|f| v.into_iter().reduce(f).expect("three"));
            let ([west, east], [south, north]) = (span(far(0)), span(far(1)));
            if east - west < 0.01 && west > 0.01 && west < 59.99 && (west - 15.).abs() > 0.01 {
                let open = west > 15. && south < 44.99 && north > 15.01;
                assert!(!open, "a wall across the yard, {west} m from the front");
                steps += 1;
                long += (north - south) / 2.;
            }
        }
    }
    assert!((roof - 2250.).abs() < 1., "{roof} square metres of roof");
    // four cuts, the first through the front, the others through both wings: one wall at each, of two triangles
    assert_eq!(steps, 2 * (1 + 3 * 2));
    assert!(
        (long - (60. + 3. * 2. * 15.)).abs() < 0.1,
        "{long} m of walls at steps"
    );
}

#[test]
fn a_house_on_a_slope_shows_a_storey_above_it() {
    let near = |found: &[[f64; 4]], wanted: &[[f64; 4]]| {
        let same = |(a, b): (&[f64; 4], &[f64; 4])| (0..4).all(|k| (a[k] - b[k]).abs() < 0.011);
        assert!(
            found.len() == wanted.len() && found.iter().zip(wanted).all(same),
            "{found:.2?} and not {wanted:.2?}"
        );
    };
    // the ground rises from 20 to 25 m under it: a known height counts from the lowest ground,
    // an assumed one from the middle
    near(
        &stands(block([40, 40, 50, 50], 9, 0)),
        &[[20., 29., 40., 50.]],
    );
    near(
        &stands(block([40, 40, 50, 50], 9, 3)),
        &[[20., 31.5, 40., 50.]],
    );
    // a storey of a low one, and all of one lower than a storey
    near(
        &stands(block([40, 40, 50, 50], 4, 0)),
        &[[20., 27.5, 40., 50.]],
    );
    near(
        &stands(block([40, 40, 50, 50], 2, 0)),
        &[[20., 27., 40., 50.]],
    );
    // where the ground rises by 20 m under a low one, it climbs that in steps of some 6 m
    let steps = stands(block([40, 40, 80, 50], 6, 0));
    near(
        &steps,
        &[
            [20., 29.2, 40., 53.3],
            [26.65, 35.85, 53.3, 66.7],
            [33.35, 42.55, 66.7, 80.],
        ],
    );
    // and a high one does not
    near(
        &stands(block([40, 40, 80, 50], 30, 0)),
        &[[20., 50., 40., 80.]],
    );
}

/// A way of a kind and a class through places in metres, all as high, with one span over its whole length.
fn way(kind: i16, class: u8, points: [[i32; 2]; 2], high: i32, spans: Vec<i32>) -> Row {
    let pts = points.map(|p| p.map(|v| 10 * v)).to_vec();
    Row {
        layer: 2,
        kind,
        zs: if high == 0 { vec![] } else { vec![high; 2] },
        parts: vec![Part { role: 0, pts }],
        road: Some(Box::new(Road {
            class,
            spans,
            ..Road::default()
        })),
        ..Row::default()
    }
}

/// The feet and the tops in decimetres of the houses that stand otherwise than the data say, by their numbers.
fn stand_otherwise(rows: Vec<Row>) -> BTreeMap<usize, [u16; 2]> {
    let header = json!({"unit_m": 0.1, "extent_m": [0, 0, 200, 200]});
    let city = corrected::city(header, rows, None);
    let houses = city.layer("buildings").enumerate();
    let houses = houses.filter(|(_, row)| row.over > 0);
    houses.map(|(n, row)| (n, [row.min, row.height])).collect()
}

#[test]
fn a_roof_stands_above_its_street_and_shops_end_under_their_viaduct() {
    const ROOF: i16 = 8;
    let roof = |place, height, source| Row {
        kind: ROOF,
        ..block(place, height, source)
    };
    // for walking alone
    let street = way(1, 8, [[0, 45], [200, 45]], 0, vec![]);
    // the first two over the street, with an assumed and a known height, a shed beside it and a house on it
    let rows = vec![
        roof([10, 40, 60, 50], 3, 3),
        roof([70, 40, 90, 50], 9, 1),
        roof([10, 60, 15, 65], 3, 3),
        block([100, 40, 120, 50], 6, 4),
        street,
    ];
    assert_eq!(
        stand_otherwise(rows),
        BTreeMap::from([(0, [50, 80]), (1, [60, 90])])
    );
    // under rails 6.5 m up, on a deck 1.5 m thick: an assumed height gives way, a known one does not
    let rails = |y| {
        way(
            2,
            1,
            [[0, y], [200, y]],
            65,
            vec![rules::span::BRIDGE, 0, 0, 1],
        )
    };
    let rows = vec![
        block([10, 100, 50, 110], 12, 3),
        block([60, 100, 90, 110], 12, 1),
        rails(102),
        rails(106),
    ];
    assert_eq!(stand_otherwise(rows), BTreeMap::from([(0, [0, 48])]));
}

/// On the city files that `TERRABAKE_MAPS` lists as a PATH lists folders, with the terrain files
/// beside them.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn houses_of_maps_stand_as_the_viewers() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    std::thread::scope(|scope| {
        for city in std::env::split_paths(&maps) {
            let terrain = city.to_string_lossy().replace(".city.", ".terrain.");
            scope.spawn(move || stand_as_the_viewers(&city, Path::new(&terrain)));
        }
    });
}

/// Holds the corners of the houses of a map, at the foot and at the roof, to the viewer's.
fn stand_as_the_viewers(path: &Path, terrain: &Path) {
    let Some(made) = viewer::run("houses.mjs", &[path, terrain]) else {
        return;
    };
    let end = made.iter().position(|b| *b == b'\n').expect("a first line");
    let head: serde_json::Value = serde_json::from_slice(&made[..end]).expect("JSON");
    let theirs: [f64; 2] = serde_json::from_value(head["origin"].clone()).expect("an origin");
    let numbers: Vec<f64> = made[end + 1..]
        .as_chunks::<8>()
        .0
        .iter()
        .map(|b| f64::from_le_bytes(*b))
        .collect();
    let read = |path: &Path| std::fs::read(path).expect("a file");
    let city = City::read(&read(path), Some(&read(terrain))).expect("a city");
    let own = city.origin_m();
    let layer = houses(&city);
    // by the place in units of the file, the heights in centimetres
    let mut open: BTreeMap<[i64; 2], Vec<i64>> = BTreeMap::new();
    let whole = |v: f64, of: f64| (v / of).round() as i64;
    for [x, y, z] in layer.patches.iter().flat_map(|p| &p.mesh.places) {
        let at = [whole(*x, city.unit), whole(-z, city.unit)];
        open.entry(at).or_default().push(whole(*y, 0.01));
    }
    let corners = numbers.as_chunks::<4>().0;
    let mut off = vec![];
    for [x, y, foot, top] in corners {
        let p = [x + theirs[0] - own[0], y + theirs[1] - own[1]];
        let at = p.map(|v| whole(v, city.unit));
        for height in [foot, top] {
            // a place that a cut falls on between two units may lie at either
            let off_by = |h: &i64| (h - whole(*height, 0.01)).abs();
            let places = [0, -1, 1].map(|i| [0, -1, 1].map(|j| [at[0] + i, at[1] + j]));
            let found = places.as_flattened().iter().any(|place| {
                open.get_mut(place).is_some_and(|there| {
                    // the nearest: houses side by side may stand a centimetre apart
                    let near = there.iter().enumerate().filter(|(_, h)| off_by(h) <= 1);
                    let k = near.min_by_key(|(_, h)| off_by(h)).map(|(k, _)| k);
                    k.map(|k| there.swap_remove(k)).is_some()
                })
            });
            if !found {
                off.push((p, *height));
            }
        }
    }
    // where two steps of a house meet only the higher one has a wall
    let upright = |mesh: &terrabake_glb::mesh::Mesh| {
        let walls = mesh.triangles.iter().filter(|t| {
            let [a, b, c] = t.map(|k| mesh.places[k as usize][1]);
            a != b || b != c
        });
        walls.count() / 2
    };
    let walls: usize = layer.patches.iter().map(|p| upright(&p.mesh)).sum();
    println!(
        "{}: {walls} walls, {} the viewer's",
        path.display(),
        head["walls"]
    );
    println!(
        "{}: {} corners of houses, {} not the viewer's",
        path.display(),
        corners.len(),
        off.len()
    );
    assert!(
        off.is_empty(),
        "{}: {:.2?}",
        path.display(),
        &off[..off.len().min(5)]
    );
}
