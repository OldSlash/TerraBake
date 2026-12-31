//! A GLB read back by its byte layout, with nothing of the crate that wrote it.
#![allow(dead_code, reason = "each test file uses its own part")]
use serde_json::Value;
use std::path::PathBuf;

pub struct Glb {
    pub root: Value,
    pub binary: Vec<u8>,
}

/// A primitive with its places in the world.
pub struct Part {
    /// The name of the node right under the scene.
    pub layer: String,
    /// The name of the node that holds the mesh.
    pub node: String,
    pub places: Vec<[f64; 3]>,
    pub colours: Option<Vec<[u8; 4]>>,
    /// Where the vertices lie in the texture.
    pub coords: Option<Vec<[f32; 2]>>,
    pub triangles: Vec<[u32; 3]>,
    pub material: Value,
}

fn word(bytes: &[u8], at: usize) -> usize {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap()) as usize
}

impl Glb {
    pub fn parse(bytes: &[u8]) -> Glb {
        assert_eq!(&bytes[..4], b"glTF");
        assert_eq!(word(bytes, 4), 2);
        assert_eq!(word(bytes, 8), bytes.len());
        let json = word(bytes, 12);
        assert_eq!(&bytes[16..20], b"JSON");
        assert_eq!(json % 4, 0);
        let root = serde_json::from_slice(&bytes[20..20 + json]).unwrap();
        let mut binary = vec![];
        let at = 20 + json;
        if at < bytes.len() {
            assert_eq!(word(bytes, at) + at + 8, bytes.len());
            assert_eq!(&bytes[at + 4..at + 8], b"BIN\0");
            binary = bytes[at + 8..].to_vec();
        }
        Glb { root, binary }
    }

    /// The bytes of every element of an accessor.
    fn elements(&self, number: &Value) -> Vec<&[u8]> {
        let accessor = &self.root["accessors"][index(number)];
        let view = &self.root["bufferViews"][index(&accessor["bufferView"])];
        let number = |v: &Value| v.as_u64().unwrap_or(0) as usize;
        let width = match accessor["componentType"].as_u64().unwrap() {
            5120 | 5121 => 1,
            5122 | 5123 => 2,
            5125 | 5126 => 4,
            other => panic!("component type {other}"),
        };
        let size = width
            * match accessor["type"].as_str().unwrap() {
                "SCALAR" => 1,
                "VEC2" => 2,
                "VEC3" => 3,
                "VEC4" => 4,
                other => panic!("type {other}"),
            };
        let stride = view["byteStride"].as_u64().map_or(size, |s| s as usize);
        let from = number(&view["byteOffset"]) + number(&accessor["byteOffset"]);
        let end = number(&view["byteOffset"]) + number(&view["byteLength"]);
        assert_eq!(from % width, 0);
        (0..number(&accessor["count"]))
            .map(|n| {
                let at = from + n * stride;
                assert!(at + size <= end, "an element beyond its view");
                &self.binary[at..at + size]
            })
            .collect()
    }

    /// Every primitive of the scene, copies each on its own.
    pub fn parts(&self) -> Vec<Part> {
        let mut out = vec![];
        for layer in self.root["scenes"][0]["nodes"].as_array().unwrap() {
            let name = self.root["nodes"][index(layer)]["name"].as_str().unwrap();
            self.walk(index(layer), name, &|p| p, &mut out);
        }
        out
    }

    fn walk(
        &self,
        number: usize,
        layer: &str,
        above: &dyn Fn([f64; 3]) -> [f64; 3],
        out: &mut Vec<Part>,
    ) {
        let node = &self.root["nodes"][number];
        let list = |key: &str| -> Option<Vec<f64>> {
            serde_json::from_value(node.get(key)?.clone()).unwrap()
        };
        let shift = list("translation").unwrap_or(vec![0.; 3]);
        let size = list("scale").unwrap_or(vec![1.; 3]);
        let turn = list("rotation").unwrap_or(vec![0., 0., 0., 1.]);
        assert!((turn.iter().map(|v| v * v).sum::<f64>() - 1.).abs() < 1e-5);
        assert_eq!(
            [turn[0], turn[2]],
            [0.; 2],
            "turned about the vertical only"
        );
        // Twice the quarter turns: the sine and the cosine.
        let (sine, cosine) = (2. * turn[1] * turn[3], 1. - 2. * turn[1] * turn[1]);
        let here = |p: [f64; 3]| {
            let [x, y, z] = [p[0] * size[0], p[1] * size[1], p[2] * size[2]];
            above([
                x * cosine + z * sine + shift[0],
                y + shift[1],
                z * cosine - x * sine + shift[2],
            ])
        };
        if let Some(mesh) = node.get("mesh") {
            for p in self.root["meshes"][index(mesh)]["primitives"]
                .as_array()
                .unwrap()
            {
                out.push(self.part(p, layer, node["name"].as_str().unwrap_or(""), &here));
            }
        }
        for child in node["children"].as_array().into_iter().flatten() {
            self.walk(index(child), layer, &here, out);
        }
    }

    fn part(
        &self,
        p: &Value,
        layer: &str,
        node: &str,
        here: &dyn Fn([f64; 3]) -> [f64; 3],
    ) -> Part {
        let places = &p["attributes"]["POSITION"];
        let accessor = &self.root["accessors"][index(places)];
        let whole = accessor["componentType"] == 5122;
        let own: Vec<[f64; 3]> = self
            .elements(places)
            .iter()
            .map(|b| {
                [0, 1, 2].map(|k| match whole {
                    true => f64::from(i16::from_le_bytes(b[2 * k..2 * k + 2].try_into().unwrap())),
                    false => f64::from(f32::from_le_bytes(b[4 * k..4 * k + 4].try_into().unwrap())),
                })
            })
            .collect();
        for k in 0..3 {
            let all = own.iter().map(|p| p[k]);
            assert_eq!(
                all.clone().fold(f64::INFINITY, f64::min),
                accessor["min"][k]
            );
            assert_eq!(all.fold(f64::NEG_INFINITY, f64::max), accessor["max"][k]);
        }
        let numbers: Vec<u32> = self
            .elements(&p["indices"])
            .iter()
            .map(|b| match b.len() {
                2 => u32::from(u16::from_le_bytes((*b).try_into().unwrap())),
                _ => u32::from_le_bytes((*b).try_into().unwrap()),
            })
            .collect();
        assert!(numbers.iter().all(|n| (*n as usize) < own.len()));
        let coords = p["attributes"].get("TEXCOORD_0").map(|c| {
            let elements = self.elements(c);
            let float = |b: &[u8]| f32::from_le_bytes(b.try_into().unwrap());
            let coords: Vec<[f32; 2]> = elements
                .iter()
                .map(|b| [float(&b[..4]), float(&b[4..])])
                .collect();
            assert_eq!(coords.len(), own.len());
            coords
        });
        let colours = p["attributes"].get("COLOR_0").map(|c| {
            let all: Vec<[u8; 4]> = self
                .elements(c)
                .iter()
                .map(|b| (*b).try_into().unwrap())
                .collect();
            assert_eq!(all.len(), own.len());
            all
        });
        Part {
            layer: layer.into(),
            node: node.into(),
            places: own.into_iter().map(here).collect(),
            colours,
            coords,
            triangles: numbers.as_chunks::<3>().0.to_vec(),
            material: self.root["materials"][index(&p["material"])].clone(),
        }
    }
}

impl Part {
    /// The area of the triangles seen from above, those facing down counted as negative.
    pub fn area_above(&self) -> f64 {
        let area = |t: &[u32; 3]| {
            let [a, b, c] = t.map(|n| self.places[n as usize]);
            ((b[0] - a[0]) * (a[2] - c[2]) - (c[0] - a[0]) * (a[2] - b[2])) / 2.
        };
        self.triangles.iter().map(area).sum()
    }
}

fn index(v: &Value) -> usize {
    v.as_u64().expect("a number of an entry") as usize
}

/// A file of the project's test data.
pub fn golden(name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../testdata/golden")
        .join(name);
    std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}
