//! The houses of the golden files, corner by corner.
use serde_json::json;
use std::{collections::BTreeMap, path::PathBuf};
use terrabake_glb::outline::{NO_AREA, NOT_WHOLE};
use terrabake_glb::write::{self, Form, LIMIT};
use terrabake_glb::{Cancel, City, Layer, buildings, city::Terrain, drape::Ground, rules};

use terrabake_reader::{Part, Row};

mod common;

/// A place and its colour.
type Corner = ([f64; 3], [u8; 3]);

const MILLIMETRE: f64 = 1e-3;

/// Every golden city file by its name: flat, and on a slope with steps in it.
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
    let flat = names.iter().map(|name| (name.clone(), read(name)));
    let steep = names.iter().map(|name| {
        let mut city = read(name);
        city.terrain = Some(slope(&city));
        (format!("{name} on a slope"), city)
    });
    flat.chain(steep).collect()
}

/// Ground that rises to the east and to the north, with a step at every fourth point.
fn slope(city: &City) -> Terrain {
    let cell = 10.;
    let origin = city.origin_m();
    let low = [0, 1].map(|k| ((city.extent[k] + origin[k]) / cell).floor() as i64 - 1);
    let high = [0, 1].map(|k| ((city.extent[k + 2] + origin[k]) / cell).ceil() as i64 + 1);
    let points = [0, 1].map(|k| (high[k] - low[k] + 1) as usize);
    let height = |n: usize| {
        let (i, j) = (n % points[0], n / points[0]);
        (100 + 13 * i + 7 * j + if (i + j) % 4 == 0 { 40 } else { 0 }) as i32
    };
    Terrain {
        cell,
        unit: 0.1,
        first: low,
        points,
        heights: (0..points[0] * points[1]).map(height).collect(),
        anchors: BTreeMap::new(),
    }
}

fn houses(city: &City) -> Layer {
    buildings::layer(city, &Ground::new(city), &Cancel::new()).expect("houses")
}

/// The corners a GLB of the layer holds, read back out of its bytes, with their colours.
fn corners(city: &City, layer: &Layer, small: bool) -> Vec<Corner> {
    let form = Form {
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
        let ground = Ground::new(&city);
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
            let base = row
                .points()
                .map(|q| ground.height_at(city.at(q)))
                .fold(f64::INFINITY, f64::min);
            let [walls, roof] = rules::house(row.height);
            let foot = height(row.min.min(row.height));
            for q in row.points() {
                // the place in the file, in metres from the system's origin
                let place = q.map(|v| f64::from(v) * city.unit);
                let mut wanted = vec![(height(row.height), roof)];
                if foot < height(row.height) {
                    wanted.extend([(height(row.height), walls), (foot, walls)]);
                }
                for (up, colour) in wanted {
                    let near = |c: &Corner| {
                        let [x, y, z] = c.0;
                        c.1 == colour
                            && (x + origin[0] - place[0]).abs() < MILLIMETRE
                            && (y - base - up).abs() < high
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
                    assert!(found, "{name}: no corner at {place:?}, {up} m over {base}");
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
        let (mut up, mut sides, mut solid) = (0., 0., 0.);
        for mesh in layer.patches.iter().map(|p| &p.mesh) {
            for t in &mesh.triangles {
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
        let (mut area, mut wall, mut volume) = (0., 0., 0.);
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
                volume += own * high;
                wall += high
                    * edges()
                        .map(|(a, b)| ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt())
                        .sum::<f64>();
            }
        }
        for (what, got, wanted) in [
            ("roofs", up, area),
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
