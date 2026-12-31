//! The looks of the viewer in a GLB: the rules against the viewer's own, and what the file has of them.
mod common;
mod viewer;
use common::{Glb, golden};
use serde_json::Value;
use std::{collections::BTreeSet, fs, path::Path};
use terrabake_glb::{
    Cancel, City, Export, Options, Style, export,
    looks::{
        self, Dress, Skin,
        houses::{self, Facts, Look},
        pictures::Picture,
    },
    mesh::Paint,
    rules,
};

const LOOKS: [Style; 2] = [Style::Natural, Style::Model];

/// A city file and the terrain file with it.
type Map = (Vec<u8>, Option<Vec<u8>>);

fn made(map: &Map, options: Options) -> Export {
    export(&map.0, map.1.as_deref(), &options, &Cancel::new()).unwrap()
}

/// A flat map of all layers, one on terrain, and tiles of a city and of mountains where they are baked.
fn maps() -> Vec<Map> {
    let mut out = vec![
        (golden("full.city.parquet"), None),
        (
            golden("tile_anchors.city.parquet"),
            Some(golden("tile_anchors.terrain.parquet")),
        ),
    ];
    for area in ["boston", "kamikochi"] {
        let tile =
            Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../data/baked/{area}/tiles/0_0"));
        let read = |end: &str| fs::read(format!("{}.{end}.parquet", tile.display()));
        match (read("city"), read("terrain")) {
            (Ok(city), Ok(terrain)) => out.push((city, Some(terrain))),
            _ => println!("SKIPPED: a tile of {area}, which is not baked here"),
        }
    }
    out
}

/// The facts of a house as the viewer packs them.
fn facts(at: [i32; 2], height: u32, flags: u32) -> Facts {
    let is = |bit: u32| flags >> bit & 1 == 1;
    Facts {
        at,
        height,
        kind: flags & 15,
        source: flags >> 4 & 7,
        slim: is(7),
        natural: flags >> 8 & 3,
        model: flags >> 10 & 7,
        long: is(13),
        wide: is(14),
        wider: is(15),
        wet: is(16),
    }
}

fn near(ours: [u8; 3], theirs: [u8; 3]) -> bool {
    ours.iter().zip(theirs).all(|(a, b)| a.abs_diff(b) <= 1)
}

/// Houses by lot, drawn by the viewer's shaders (`viewer/tools/house-looks.mjs`).
#[test]
fn houses_as_the_shaders_draw_them() {
    let text = include_str!("houses.json");
    let recorded: Value = serde_json::from_str(text).unwrap();
    let unit = recorded["unit"].as_f64().unwrap();
    let mut fronts = [BTreeSet::new(), BTreeSet::new(), BTreeSet::new()];
    for line in recorded["houses"].as_array().unwrap() {
        let v: Vec<i64> = serde_json::from_value(line.clone()).unwrap();
        let facts = facts([v[0] as i32, v[1] as i32], v[2] as u32, v[3] as u32);
        let ours = [
            houses::model(&facts),
            houses::natural(&facts, false, unit),
            houses::natural(&facts, true, unit),
        ];
        for (n, own) in ours.into_iter().enumerate() {
            let [walls, roof] = [4, 5].map(|k| (v[2 * n + k] as u32).to_le_bytes());
            let theirs = Look {
                walls: [walls[0], walls[1], walls[2]],
                roof: [roof[0], roof[1], roof[2]],
                front: u32::from(walls[3]) & 15,
                // the model look writes what the roof carries, the natural one its lot
                more: if n == 0 {
                    u32::from(roof[3] & 31) - 16
                } else {
                    u32::from(walls[3]) >> 4
                },
            };
            assert_eq!(
                [own.front, own.more],
                [theirs.front, theirs.more],
                "{n} {facts:?}"
            );
            assert!(
                near(own.walls, theirs.walls) && near(own.roof, theirs.roof),
                "{n} {facts:?}: {own:?} for {theirs:?}"
            );
            fronts[n].insert(own.front);
        }
    }
    assert_eq!(
        fronts.map(|own| own.len()),
        [10, 7, 3],
        "not every kind was met"
    );
}

fn told(city: Option<&str>) -> Option<Value> {
    let city = city.map(viewer::golden);
    let arguments: Vec<&Path> = city.iter().map(|p| p.as_path()).collect();
    let said = viewer::run("looks.mjs", &arguments)?;
    Some(serde_json::from_slice(&said).unwrap())
}

#[test]
fn what_is_known_of_a_house() {
    for name in [
        "buildings.city.parquet",
        "tile_point.city.parquet",
        "corrected.city.parquet",
    ] {
        let Some(told) = told(Some(name)) else { return };
        let city = City::read(&golden(name), None).unwrap();
        let theirs = told["facts"].as_array().unwrap();
        assert_eq!(theirs.len(), city.layer("buildings").count(), "{name}");
        // the viewer has them in another order
        let key = |own: &Facts| (own.at, own.height, own.kind, own.natural, own.model);
        let all = city.layer("buildings");
        let mut ours: Vec<Facts> = all
            .map(|row| Facts::of(row, city.unit, |_| false))
            .collect();
        let mut theirs: Vec<Facts> = (theirs.iter())
            .map(|own| {
                let v: Vec<i64> = serde_json::from_value(own.clone()).unwrap();
                facts(
                    [v[0] as i32, v[1] as i32],
                    v[2] as u32 & 0xffff,
                    v[3] as u32,
                )
            })
            .collect();
        ours.sort_by_key(key);
        theirs.sort_by_key(key);
        assert_eq!(ours, theirs, "{name}");
    }
}

/// The colours of everything the viewer paints by its kind.
#[test]
fn colours_as_in_the_viewer() {
    let Some(told) = told(None) else { return };
    let rgb = |v: &Value| -> [u8; 3] { serde_json::from_value(v.clone()).unwrap() };
    for (name, colour) in looks::natural::ROADS {
        assert_eq!(rgb(&told["roads"][name]), colour, "{name}");
    }
    assert_eq!(rgb(&told["rail"]), looks::natural::RAIL);
    assert_eq!(rgb(&told["face"]), looks::natural::FACE);
    // the lowest two bits of the blue say what the shader paints there
    for (name, [r, g, b], built) in looks::natural::LAND {
        let [x, y, z] = rgb(&told["land"][name]);
        assert_eq!([x, y, z >> 2], [r, g, b >> 2], "{name}");
        assert!(!built || z & 3 == 3, "{name}");
    }
    let kinds = told["kinds"].as_array().unwrap();
    for (n, kind) in kinds.iter().enumerate() {
        let (name, plain) = (kind["name"].as_str().unwrap(), rgb(&kind["colour"]));
        let model = rgb(&told["model"][n]);
        if name == "water" || name == "side/rail" {
            // water has a shader of its own, and the sides of a viaduct are told by who runs there
            continue;
        }
        let dress = Dress {
            style: Style::Model,
            high: false,
        };
        assert_eq!(dress.paint(plain, false).colour, model, "{name}");
    }
}

#[test]
fn roads_have_the_colour_of_their_class_under_the_texture() {
    let dress = Dress {
        style: Style::Natural,
        high: false,
    };
    for way in rules::ROADS {
        for (oneway, half) in [(false, way.width / 2.), (true, way.width / 4.)] {
            let paint = dress.way(&way, false, oneway, half, Paint::default());
            let picture = paint.skin.picture().unwrap();
            let shown = looks::natural::ROADS
                .iter()
                .find(|(name, _)| *name == way.name)
                .unwrap()
                .1;
            let light = dress.light(shown).map(f64::from);
            let given = paint.colour.map(|v| f64::from(v) / picture.layout().lift);
            assert!(
                light.iter().zip(given).all(|(a, b)| (a - b).abs() <= 1.),
                "{}",
                way.name
            );
        }
    }
}

fn used(glb: &Glb) -> BTreeSet<usize> {
    let materials = glb.root["materials"].as_array().unwrap();
    let of = |m: &Value| m["pbrMetallicRoughness"]["baseColorTexture"]["index"].as_u64();
    materials
        .iter()
        .filter_map(of)
        .map(|n| n as usize)
        .collect()
}

#[test]
fn a_file_holds_the_textures_it_uses() {
    let cases = LOOKS
        .iter()
        .flat_map(|style| [(*style, false), (*style, true)]);
    for (style, small) in cases {
        for map in maps() {
            let options = Options {
                style,
                small,
                trees: true,
                ..Options::default()
            };
            let made = made(&map, options);
            let glb = Glb::parse(&made.bytes);
            assert_eq!(
                glb.root["asset"]["extras"]["terrabake"]["style"],
                style.name()
            );
            assert_eq!(made.report["style"], style.name());
            let list = |key: &str| glb.root[key].as_array().cloned().unwrap_or_default();
            let (textures, images) = (list("textures"), list("images"));
            let all: BTreeSet<usize> = (0..textures.len()).collect();
            assert_eq!(used(&glb), all);
            for (texture, image) in textures.iter().zip(&images) {
                let name = image["name"].as_str().unwrap();
                let own = Picture::ALL.iter().find(|p| p.name() == name).unwrap();
                let view = &glb.root["bufferViews"][image["bufferView"].as_u64().unwrap() as usize];
                let at = view["byteOffset"].as_u64().unwrap() as usize;
                assert_eq!(&glb.binary[at..at + own.file().len()], own.file(), "{name}");
                assert!(texture["sampler"].as_u64().unwrap() < 2);
            }
            // nothing needs an extension but the small form
            let needed = glb.root["extensionsRequired"].as_array();
            assert_eq!(needed.is_some(), small);
            let parts = glb.parts();
            assert!(!parts.is_empty());
            for part in &parts {
                let textured = part.material["pbrMetallicRoughness"].get("baseColorTexture");
                assert!(part.material.get("extensions").is_none(), "a look is lit");
                assert_eq!(textured.is_some(), part.coords.is_some());
            }
        }
    }
}

#[test]
fn a_look_leaves_the_shapes() {
    let area = |glb: &Glb, layer: &str| -> f64 {
        glb.parts()
            .iter()
            .filter(|p| p.layer == layer)
            .map(|p| p.area_above())
            .sum()
    };
    for map in maps() {
        let plain = Glb::parse(&made(&map, Options::default()).bytes);
        for style in LOOKS {
            let own = Glb::parse(
                &made(
                    &map,
                    Options {
                        style,
                        ..Options::default()
                    },
                )
                .bytes,
            );
            for layer in [
                "buildings",
                "segments",
                "water_areas",
                "walls",
                "infrastructure",
            ] {
                let (a, b) = (area(&plain, layer), area(&own, layer));
                let least = 1e-4 * a.abs().max(1000.);
                assert!(
                    (a - b).abs() <= least,
                    "{} {layer}: {a} and {b}",
                    style.name()
                );
            }
        }
    }
}

#[test]
fn threads_do_not_matter() {
    for map in maps() {
        for (style, editable) in [(Style::Natural, false), (Style::Model, true)] {
            let of = |threads| {
                let options = Options {
                    style,
                    editable,
                    threads,
                    trees: true,
                    ..Options::default()
                };
                made(&map, options).bytes
            };
            assert!(of(1) == of(8), "{}", style.name());
        }
    }
}

#[test]
fn an_editable_house_has_vertices_of_its_own() {
    for style in LOOKS {
        let options = Options {
            style,
            editable: true,
            ..Options::default()
        };
        let glb = Glb::parse(&made(&(golden("full.city.parquet"), None), options).bytes);
        let mut seen = BTreeSet::new();
        let meshes = glb.root["meshes"].as_array().unwrap();
        for mesh in meshes {
            let name = mesh["name"].as_str().unwrap();
            let own: BTreeSet<u64> = mesh["primitives"]
                .as_array()
                .unwrap()
                .iter()
                .flat_map(|p| {
                    p["attributes"]
                        .as_object()
                        .unwrap()
                        .values()
                        .chain([&p["indices"]])
                })
                .map(|v| v.as_u64().unwrap())
                .collect();
            for number in own {
                assert!(seen.insert(number), "{name} shares an accessor");
            }
            if name.starts_with("buildings_") {
                assert!(
                    mesh["primitives"][0]["attributes"].get("COLOR_0").is_some(),
                    "{name}"
                );
            }
        }
    }
}

#[test]
fn names_that_are_no_look() {
    assert!(Style::named("natura").is_err());
    assert_eq!(Skin::default(), Skin::Plain);
}
