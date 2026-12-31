//! The file by its byte layout, and what it says about the map.
mod common;
use common::{Glb, golden};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc};
use terrabake_glb::{
    Cancel, Layer, Options, export,
    mesh::{Copies, Mesh, Paint, Patch},
    write::{self, Form, LIMIT},
};

const GREY: Paint = Paint {
    colour: [0x80, 0x80, 0x80],
    unlit: false,
    skin: terrabake_glb::looks::Skin::Plain,
};
const GROUND: Paint = Paint {
    colour: [0xe1, 0xe4, 0xdf],
    unlit: true,
    skin: terrabake_glb::looks::Skin::Plain,
};

/// A square of 10 m with its south-west corner at (x, y), at height h.
fn tile(x: f64, y: f64, h: f64) -> Mesh {
    Mesh {
        places: [[x, y], [x + 10., y], [x + 10., y + 10.], [x, y + 10.]]
            .map(|[x, y]| [x, h, -y])
            .to_vec(),
        triangles: vec![[0, 1, 2], [0, 2, 3]],
        ..Mesh::default()
    }
}

fn patch(square: [i32; 2], paint: Paint, mesh: Mesh) -> Patch {
    Patch {
        object: Default::default(),
        square,
        paint,
        mesh,
    }
}

fn written(layers: Vec<Layer>, small: Option<f64>, threads: usize) -> Vec<u8> {
    let cancel = Cancel::new();
    let form = Form {
        editable: false,
        small,
        threads,
        limit: LIMIT,
        within: &[],
        cancel: &cancel,
    };
    let layers = layers.into_iter().map(|l| (l, json!({}))).collect();
    write::glb(&json!({"version":"2.0"}), layers, &form)
        .unwrap()
        .bytes
}

fn layer(name: &'static str, patches: Vec<Patch>) -> Layer {
    Layer {
        name,
        patches,
        ..Layer::default()
    }
}

#[test]
fn layers_squares_and_paints() {
    let far = tile(-4000., 2100., 12.3);
    let layers = vec![
        layer(
            "ground",
            vec![
                patch([0, 0], GROUND, tile(0., 0., 0.)),
                patch([0, 0], GROUND, tile(10., 0., 0.)),
                patch([-2, 1], GROUND, far.clone()),
            ],
        ),
        layer("buildings", vec![patch([0, 0], GREY, tile(5., 5., 7.))]),
        layer("walls", vec![]),
    ];
    let bytes = written(layers, None, 3);
    let glb = Glb::parse(&bytes);
    assert_eq!(glb.root["extensionsUsed"], json!(["KHR_materials_unlit"]));
    assert!(glb.root.get("extensionsRequired").is_none());
    let names: Vec<_> = glb.root["scenes"][0]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| glb.root["nodes"][n.as_u64().unwrap() as usize]["name"].clone())
        .collect();
    assert_eq!(names, ["ground", "buildings", "walls"]);
    let parts = glb.parts();
    let nodes: Vec<_> = parts.iter().map(|p| p.node.as_str()).collect();
    assert_eq!(nodes, ["ground 0 0", "ground -2 1", "buildings 0 0"]);
    // Two squares side by side share the two corners between them.
    assert_eq!(parts[0].places.len(), 6);
    assert_eq!(parts[0].area_above(), 200.);
    assert_eq!(parts[2].area_above(), 100.);
    for (held, given) in parts[1].places.iter().zip(&far.places) {
        assert!(held.iter().zip(given).all(|(a, b)| (a - b).abs() < 1e-3));
    }
    assert!(parts[0].material["extensions"]["KHR_materials_unlit"].is_object());
    assert!(parts[2].material.get("extensions").is_none());
    let grey = &parts[2].material["pbrMetallicRoughness"];
    let light = grey["baseColorFactor"][0].as_f64().unwrap();
    assert_eq!(light, 128. / 255.);
    assert_eq!(grey["metallicFactor"], 0.);
}

/// A primitive names its vertices with 16 bits: more of them make another one.
#[test]
fn many_vertices_in_several_primitives() {
    let mut strip = Mesh::default();
    for n in 0..40_000 {
        let x = f64::from(n) / 8.;
        strip.places.push([x, 0., 0.]);
        strip.places.push([x, 0., -1.]);
        if n > 0 {
            let k = 2 * n as u32;
            strip.triangles.push([k - 2, k, k + 1]);
            strip.triangles.push([k - 2, k + 1, k - 1]);
        }
    }
    let area = 39_999. / 8.;
    let layers = vec![layer("ground", vec![patch([0, 0], GROUND, strip)])];
    let glb = Glb::parse(&written(layers, None, 1));
    let parts = glb.parts();
    let sizes: Vec<_> = parts.iter().map(|p| p.places.len()).collect();
    assert_eq!(sizes, [65_534, 14_468]);
    let found: f64 = parts.iter().map(common::Part::area_above).sum();
    assert_eq!(found, area);
}

#[test]
fn shades_as_they_are_under_white() {
    let mut mesh = tile(0., 0., 0.);
    mesh.shades = Some(vec![[200, 100, 50], [100, 50, 0], [255, 100, 50], [0; 3]]);
    let layers = vec![layer("ground", vec![patch([0, 0], GROUND, mesh)])];
    let glb = Glb::parse(&written(layers, None, 1));
    let part = &glb.parts()[0];
    let factor = &part.material["pbrMetallicRoughness"]["baseColorFactor"];
    assert_eq!(*factor, json!([1., 1., 1., 1.]));
    let colours = part.colours.as_ref().unwrap();
    let given = [[200, 100, 50], [100, 50, 0], [255, 100, 50], [0; 3]];
    assert_eq!(*colours, given.map(|[r, g, b]| [r, g, b, 255]));
}

#[test]
fn small_form_in_whole_units() {
    let house = Mesh {
        places: vec![
            [-1999.9, 0., -0.1],
            [-1234.5, 0., -0.1],
            [-1234.5, 87.65, -1999.9],
        ],
        triangles: vec![[0, 1, 2]],
        ..Mesh::default()
    };
    let mut wide = house.clone();
    wide.places[1][0] = 9000.;
    let layers = |mesh: &Mesh| vec![layer("buildings", vec![patch([-1, 0], GREY, mesh.clone())])];
    let glb = Glb::parse(&written(layers(&house), Some(0.1), 1));
    assert_eq!(
        glb.root["extensionsRequired"],
        json!(["KHR_mesh_quantization"])
    );
    let part = &glb.parts()[0];
    for (held, given) in part.places.iter().zip(&house.places) {
        assert!(held.iter().zip(given).all(|(a, b)| (a - b).abs() < 1e-9));
    }
    assert_eq!(glb.root["bufferViews"][0]["byteStride"], 8);
    let scale = nodes(&glb)[0]["children"][0].as_u64().unwrap() as usize;
    assert_eq!(glb.root["nodes"][scale]["scale"], json!([0.05, 0.01, 0.05]));
    // Too wide for 16 bits: the square's node stays in metres.
    let glb = Glb::parse(&written(layers(&wide), Some(0.1), 1));
    assert_eq!(glb.root["bufferViews"][0]["byteStride"], 12);
    assert!((glb.parts()[0].places[1][0] - 9000.).abs() < 1e-3);
}

#[test]
fn copies_share_a_mesh() {
    let quarter = 1.; // the tangent of 45 degrees: a turn by 90
    let copies = |paint| Copies {
        mesh: Arc::new(tile(0., 0., 0.)),
        paint,
        places: vec![([100., 5., -200.], 0., 1.), ([-7., 1., 3.], quarter, 2.)],
    };
    let trees = Layer {
        name: "trees",
        copies: vec![copies(GREY), copies(GROUND)],
        ..Layer::default()
    };
    let glb = Glb::parse(&written(vec![trees], None, 1));
    assert_eq!(glb.root["meshes"].as_array().unwrap().len(), 1);
    let parts = glb.parts();
    assert_eq!(parts.len(), 4);
    let near = |p: [f64; 3], q: [f64; 3]| p.iter().zip(q).all(|(a, b)| (a - b).abs() < 1e-5);
    // In the order of the squares: the second copy lies south of the origin.
    assert!(near(parts[0].places[0], [-7., 1., 3.]));
    // Its corner 10 m east of the first stands 20 m north of it.
    assert!(
        near(parts[0].places[1], [-7., 1., -17.]),
        "{:?}",
        parts[0].places
    );
    assert!(near(parts[2].places[2], [110., 5., -210.]));
}

/// The report's layers against the city file's, and what the nodes say.
#[test]
fn counts_place_and_credits() {
    for (name, terrain) in [
        ("full", false),
        ("handmade", false),
        ("infrastructure", false),
        ("tile_anchors", true),
        ("tile_grid", false),
    ] {
        let city = golden(&format!("{name}.city.parquet"));
        let heights = terrain.then(|| golden(&format!("{name}.terrain.parquet")));
        let cancel = Cancel::new();
        let made = export(&city, heights.as_deref(), &Options::default(), &cancel).unwrap();
        let glb = Glb::parse(&made.bytes);
        let read = terrabake_glb::City::read(&city, heights.as_deref()).unwrap();
        let mut held: BTreeMap<&str, usize> = BTreeMap::new();
        for row in &read.rows {
            *held.entry(row.name()).or_default() += 1;
        }
        for (layer, rows) in held {
            let told = &made.report["layers"][layer];
            let left: u64 = told["left_out"]
                .as_object()
                .unwrap()
                .values()
                .map(|n| n.as_u64().unwrap())
                .sum();
            assert_eq!(told["in_city_file"], rows, "{name} {layer}");
            assert_eq!(
                told["features"].as_u64().unwrap() + left,
                rows as u64,
                "{name} {layer}: {told}"
            );
            let node = nodes(&glb).into_iter().find(|n| n["name"] == layer);
            if let Some(node) = node {
                assert_eq!(node["extras"]["features"], told["features"]);
            }
        }
        let map = &glb.root["asset"]["extras"]["terrabake"];
        assert_eq!(map["system"], read.header["system"]);
        assert_eq!(map["terrain"], terrain);
        let mut credit = read.header["attribution"].as_str().unwrap().to_owned();
        if let Some(h) = &read.terrain_header {
            credit = format!("{credit}\n{}", h["attribution"].as_str().unwrap());
        }
        assert_eq!(glb.root["asset"]["copyright"], credit);
        let notices: Vec<_> = made.notices.iter().map(|(name, _)| name.as_str()).collect();
        let both = ["NOTICE.txt", "terrain.NOTICE.txt"];
        assert_eq!(notices, both[..1 + usize::from(terrain)]);
        for ((_, text), line) in made.notices.iter().zip(credit.lines()) {
            assert!(text.contains(line));
        }
    }
}

fn nodes(glb: &Glb) -> Vec<&Value> {
    glb.root["scenes"][0]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| &glb.root["nodes"][n.as_u64().unwrap() as usize])
        .collect()
}

/// The city file and the terrain file as they are, before all shapes, and the same scene
/// without them.
#[test]
fn the_files_it_was_made_from_lie_within() {
    let city = golden("tile_anchors.city.parquet");
    let heights = golden("tile_anchors.terrain.parquet");
    for terrain in [None, Some(heights.as_slice())] {
        let [whole, bare] = [true, false].map(|source| {
            let options = Options {
                source,
                ..Options::default()
            };
            let made = export(&city, terrain, &options, &Cancel::new()).unwrap();
            Glb::parse(&made.bytes)
        });
        let within = &whole.root["asset"]["extras"]["terrabake"]["source"];
        let held = |key: &str| {
            let view = &whole.root["bufferViews"][within[key].as_u64()? as usize];
            let [from, length] =
                ["byteOffset", "byteLength"].map(|k| view[k].as_u64().unwrap() as usize);
            Some(&whole.binary[from..from + length])
        };
        assert_eq!(held("city"), Some(city.as_slice()));
        assert_eq!(held("terrain"), terrain);
        assert!(bare.root["asset"]["extras"]["terrabake"]["source"].is_null());
        assert_eq!(whole.root["nodes"], bare.root["nodes"]);
        let [ours, theirs] = [&whole, &bare].map(Glb::parts);
        assert_eq!(ours.len(), theirs.len());
        for (a, b) in ours.iter().zip(&theirs) {
            assert_eq!((&a.layer, &a.places), (&b.layer, &b.places));
            assert_eq!(a.triangles, b.triangles);
        }
    }
}

#[test]
fn threads_do_not_change_a_byte() {
    for (small, name, terrain) in [
        (false, "full", None),
        (true, "full", None),
        (
            false,
            "tile_anchors",
            Some(golden("tile_anchors.terrain.parquet")),
        ),
    ] {
        let city = golden(&format!("{name}.city.parquet"));
        let [one, eight] = [1, 8].map(|threads| {
            let options = Options {
                small,
                trees: true,
                threads,
                ..Options::default()
            };
            export(&city, terrain.as_deref(), &options, &Cancel::new())
                .unwrap()
                .bytes
        });
        assert!(one == eight, "{name}, small: {small}");
    }
}

#[test]
fn editable_objects_have_their_own_geometry() {
    use std::collections::BTreeSet;
    let mut covered = BTreeSet::new();
    for name in [
        "buildings",
        "full",
        "green",
        "walls",
        "segments",
        "infrastructure",
        "tile_anchors",
    ] {
        let city = golden(&format!("{name}.city.parquet"));
        let heights = (name == "tile_anchors").then(|| golden("tile_anchors.terrain.parquet"));
        for small in [false, true] {
            let make = |threads, source| {
                let options = Options {
                    editable: true,
                    small,
                    trees: true,
                    source,
                    threads,
                    ..Options::default()
                };
                export(&city, heights.as_deref(), &options, &Cancel::new()).unwrap()
            };
            let made = make(1, false);
            assert!(made.bytes == make(8, false).bytes, "{name}");
            let glb = Glb::parse(&made.bytes);
            let map = &glb.root["asset"]["extras"]["terrabake"];
            assert_eq!(map["editable"], true);
            assert!(map.get("source").is_none());
            assert_eq!(
                glb.root["nodes"],
                Glb::parse(&make(2, true).bytes).root["nodes"]
            );
            let mut meshes = BTreeSet::new();
            let mut positions = BTreeSet::new();
            let mut names = BTreeSet::new();
            for root in nodes(&glb) {
                let layer = root["name"].as_str().unwrap();
                let children = root["children"].as_array().map_or(&[][..], Vec::as_slice);
                let counts = &made.report["objects"][layer];
                assert_eq!(counts["total"], children.len());
                let mut rows = 0;
                for child in children {
                    let node = &glb.root["nodes"][child.as_u64().unwrap() as usize];
                    let title = node["name"].as_str().unwrap();
                    assert!(names.insert(title), "{name} {title}");
                    let mesh = node["mesh"].as_u64().unwrap() as usize;
                    assert!(meshes.insert(mesh), "{name} {title}");
                    let data = &glb.root["meshes"][mesh];
                    assert_eq!(data["name"], title);
                    for part in data["primitives"].as_array().unwrap() {
                        assert!(positions.insert(part["attributes"]["POSITION"].as_u64().unwrap()));
                    }
                    if layer == "ground" {
                        continue;
                    }
                    let extras = &node["extras"];
                    assert_eq!(extras["layer"], layer);
                    if let Some(index) = extras["feature_index"].as_u64() {
                        assert!(
                            index
                                < made.report["layers"][layer]["in_city_file"]
                                    .as_u64()
                                    .unwrap()
                        );
                        assert_eq!(title, format!("{layer}_{index}"));
                        rows += 1;
                        covered.insert(layer.to_owned());
                    } else {
                        assert!(extras["generated"].is_string(), "{name} {title}");
                    }
                }
                assert_eq!(counts["from_features"], rows);
                if layer == "buildings" || layer == "trees" {
                    assert_eq!(made.report["layers"][layer]["features"], rows);
                }
            }
            // Decode every accessor, including quantized positions and indices.
            assert!(!glb.parts().is_empty());
        }
    }
    for layer in [
        "buildings",
        "segments",
        "trees",
        "walls",
        "green_areas",
        "infrastructure",
    ] {
        assert!(covered.contains(layer), "{layer}");
    }
}

#[test]
fn refused_and_cancelled() {
    let city = golden("full.city.parquet");
    let told = |terrain: Option<&[u8]>, options: &Options, cancel: &Cancel| {
        format!(
            "{:#}",
            export(&city, terrain, options, cancel).expect_err("refused")
        )
    };
    let options = Options::default();
    let little = Options {
        limit: 1000,
        ..options
    };
    let text = told(None, &little, &Cancel::new());
    assert!(text.contains("4 GiB") && text.contains("tiles"), "{text}");
    let text = told(
        Some(&golden("tile_grid.terrain.parquet")),
        &options,
        &Cancel::new(),
    );
    assert!(text.contains("another area"), "{text}");
    let stopped = Cancel::new();
    stopped.cancel();
    assert!(told(None, &options, &stopped).contains("cancelled"));
}
