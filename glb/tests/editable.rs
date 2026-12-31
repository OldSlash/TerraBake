//! The objects of an editable scene against the rows of the city file they name, and against the
//! grouped scene of the same map.
mod common;
use common::{Glb, golden};
use std::{collections::BTreeMap, path::Path};
use terrabake_glb::{Cancel, City, Export, Options, export};

/// How far an object may reach beyond the box of its row, in metres: what lies flat and houses not
/// at all, but for the rounding to millimetres and to 32 bits; lines by half their width.
fn reach(layer: &str) -> f64 {
    match layer {
        "buildings" | "land_use" | "green_areas" | "water_areas" => 0.002,
        "trees" => 5.,
        _ => 40.,
    }
}

fn made(city: &[u8], terrain: Option<&[u8]>, editable: bool, small: bool) -> Export {
    let options = Options {
        editable,
        small,
        source: false,
        ..Options::default()
    };
    export(city, terrain, &options, &Cancel::new()).unwrap()
}

/// The area of all triangles by layer, whichever way they face.
fn areas(glb: &Glb) -> BTreeMap<String, f64> {
    let mut out = BTreeMap::new();
    for part in glb.parts() {
        let area = |t: &[u32; 3]| {
            let [a, b, c] = t.map(|n| part.places[n as usize]);
            let [u, v] = [b, c].map(|p| [0, 1, 2].map(|k| p[k] - a[k]));
            let cross = [0, 1, 2].map(|k| {
                let (i, j) = ((k + 1) % 3, (k + 2) % 3);
                u[i] * v[j] - u[j] * v[i]
            });
            cross.iter().map(|x| x * x).sum::<f64>().sqrt() / 2.
        };
        *out.entry(part.layer.clone()).or_insert(0.) +=
            part.triangles.iter().map(area).sum::<f64>();
    }
    out
}

/// Every object lies where its row does, and all together show what the grouped scene shows.
fn hold(name: &str, city: &[u8], terrain: Option<&[u8]>) {
    let grouped = areas(&Glb::parse(&made(city, terrain, false, false).bytes));
    let map = City::read(city, terrain).unwrap();
    let step = |glb: &Glb| {
        let nodes = glb.root["nodes"].as_array().unwrap();
        let steps = nodes.iter().filter_map(|n| n["scale"][1].as_f64());
        steps.fold(0., f64::max)
    };
    let coarse = step(&Glb::parse(&made(city, terrain, false, true).bytes));
    for small in [false, true] {
        let glb = Glb::parse(&made(city, terrain, true, small).bytes);
        // an area over the whole map must not make the heights of all else coarser
        assert!(
            !small || step(&glb) <= coarse,
            "{name}: {} for {coarse}",
            step(&glb)
        );
        let rows: BTreeMap<&str, (&str, usize)> = glb.root["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|node| {
                let extras = &node["extras"];
                let index = extras["feature_index"].as_u64()? as usize;
                Some((node["name"].as_str()?, (extras["layer"].as_str()?, index)))
            })
            .collect();
        let mut boxes: BTreeMap<&str, Vec<[f64; 4]>> = BTreeMap::new();
        for &(layer, _) in rows.values() {
            boxes.entry(layer).or_insert_with(|| {
                let of = |row: &terrabake_reader::Row| {
                    let all = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
                    row.points().map(|q| map.at(q)).fold(all, |b, [x, y]| {
                        [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)]
                    })
                };
                map.layer(layer).map(of).collect()
            });
        }
        for part in glb.parts() {
            let Some(&(layer, index)) = rows.get(part.node.as_str()) else {
                continue;
            };
            assert_eq!(part.layer, layer);
            let [w, s, e, n] = boxes[layer][index];
            // the small form rounds what is not on the grid of the file
            let far = reach(layer) + if small { 0.05 } else { 0. };
            for [x, _, z] in part.places {
                let beyond = (w - x).max(x - e).max(s + z).max(-z - n);
                assert!(
                    beyond <= far,
                    "{name}: {} reaches {beyond} m beyond its row",
                    part.node
                );
            }
        }
        let editable = areas(&glb);
        assert_eq!(
            grouped.keys().collect::<Vec<_>>(),
            editable.keys().collect::<Vec<_>>(),
            "{name}"
        );
        for (layer, whole) in &grouped {
            let apart = (editable[layer] - whole).abs();
            let room = whole * if small { 1e-2 } else { 1e-4 } + 0.1;
            assert!(
                apart <= room,
                "{name}, small {small}: {layer} has {} m2 for {whole}",
                editable[layer]
            );
        }
    }
}

#[test]
fn objects_lie_where_their_rows_do() {
    for name in [
        "buildings",
        "corrected",
        "full",
        "green",
        "handmade",
        "infrastructure",
        "joined",
        "land_use",
        "segments",
        "tile_anchors",
    ] {
        let ground = (name == "tile_anchors").then(|| golden(&format!("{name}.terrain.parquet")));
        let city = golden(&format!("{name}.city.parquet"));
        hold(name, &city, None);
        if ground.is_some() {
            hold(name, &city, ground.as_deref());
        }
    }
}

/// The same of the city files that `TERRABAKE_MAPS` lists as a PATH lists folders, on their terrain.
#[test]
#[ignore = "needs maps, named by TERRABAKE_MAPS"]
fn objects_of_maps_lie_where_their_rows_do() {
    let maps = std::env::var_os("TERRABAKE_MAPS").expect("TERRABAKE_MAPS");
    for city in std::env::split_paths(&maps) {
        let name = city.to_string_lossy().into_owned();
        let ground = name.replace(".city.", ".terrain.");
        let read = |path: &Path| std::fs::read(path).expect("a file");
        let ground = Path::new(&ground)
            .exists()
            .then(|| read(Path::new(&ground)));
        hold(&name, &read(&city), ground.as_deref());
    }
}
