//! The viewer beside the library: its modules run under Node, so that the plain look here is held
//! to the plain look there.
//!
//! The viewer is `../viewer`, or the folder that `TERRABAKE_VIEWER` names.
#![allow(dead_code)] // every test takes what it needs
use std::{
    collections::HashMap,
    io::ErrorKind,
    path::{Path, PathBuf},
    process::Command,
};
use terrabake_glb::{
    City,
    mesh::{Mesh, Patch},
    rules,
};

fn root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
}

/// A golden file of the repository.
pub fn golden(name: &str) -> PathBuf {
    root().join("../testdata/golden").join(name)
}

/// What a script beside this file writes; `None`, with a line that says so, where Node is missing.
pub fn run(script: &str, arguments: &[&Path]) -> Option<Vec<u8>> {
    let viewer = std::env::var_os("TERRABAKE_VIEWER")
        .map_or_else(|| root().join("../viewer"), PathBuf::from);
    let made = Command::new("node")
        .arg(root().join("tests/viewer").join(script))
        .arg(&viewer)
        .args(arguments)
        .output();
    match made {
        Err(error) if error.kind() == ErrorKind::NotFound => {
            println!("SKIPPED: node is not on the PATH, so nothing was compared with the viewer");
            None
        }
        Err(error) => panic!("node does not start: {error}"),
        Ok(done) => {
            let said = String::from_utf8_lossy(&done.stderr);
            assert!(
                done.status.success(),
                "{script} on {}:\n{said}",
                viewer.display()
            );
            Some(done.stdout)
        }
    }
}

/// A triangle: its corners in metres from the origin and its colour.
#[derive(Clone, Copy, Debug)]
pub struct Triangle {
    pub corners: [[f64; 3]; 3],
    pub colour: [u8; 3],
}

/// Parts of the plain look of a map, as `meshes.mjs` writes them.
pub struct Parts {
    lists: Vec<Vec<f32>>,
    /// From the origin of the library's places to that of the viewer's: east, north.
    shift: [f64; 2],
}

/// The parts of a map by their names, of a city file and, on terrain, its terrain file; `None`
/// where Node is missing.
pub fn parts(city: &City, files: [Option<&Path>; 2], names: &[&str]) -> Option<Parts> {
    let mut arguments = files.map(|path| path.unwrap_or(Path::new("-"))).to_vec();
    arguments.extend(names.iter().map(Path::new));
    let made = run("meshes.mjs", &arguments)?;
    let end = made.iter().position(|b| *b == b'\n').expect("a first line");
    let head: serde_json::Value = serde_json::from_slice(&made[..end]).expect("JSON");
    let own = city.origin_m();
    let shift = [0, 1].map(|k| head["origin"][k].as_f64().expect("a number") - own[k]);
    let numbers = made[end + 1..].as_chunks::<4>().0;
    let mut rest = numbers.iter().map(|b| f32::from_le_bytes(*b));
    let counts = head["counts"].as_array().expect("a list");
    let list = |n: &serde_json::Value| {
        rest.by_ref()
            .take(n.as_u64().expect("a count") as usize)
            .collect()
    };
    Some(Parts {
        lists: counts.iter().map(list).collect(),
        shift,
    })
}

/// Parts of a map that are made of triangles, in the order of their names.
pub fn triangles(
    city: &City,
    files: [Option<&Path>; 2],
    names: &[&str],
) -> Option<Vec<Vec<Triangle>>> {
    let parts = parts(city, files, names)?;
    Some((0..names.len()).map(|part| parts.triangles(part)).collect())
}

impl Parts {
    /// A part of triangles, by its place among the names.
    pub fn triangles(&self, part: usize) -> Vec<Triangle> {
        let one = |n: &[f32; 12]| Triangle {
            corners: [0, 3, 6].map(|k| self.moved([n[k], n[k + 1], n[k + 2]])),
            colour: [n[9], n[10], n[11]].map(|c| c as u8),
        };
        self.lists[part]
            .as_chunks::<12>()
            .0
            .iter()
            .map(one)
            .collect()
    }

    /// A part of trees: their places and sizes.
    pub fn trees(&self, part: usize) -> Vec<([f64; 3], f64)> {
        let one = |n: &[f32; 4]| (self.moved([n[0], n[1], n[2]]), n[3].into());
        self.lists[part]
            .as_chunks::<4>()
            .0
            .iter()
            .map(one)
            .collect()
    }

    fn moved(&self, place: [f32; 3]) -> [f64; 3] {
        let [x, y, z] = place.map(f64::from);
        [x + self.shift[0], y, z - self.shift[1]]
    }
}

/// The triangles of patches of one colour each.
pub fn of_patches<'a>(patches: impl IntoIterator<Item = &'a Patch>) -> Vec<Triangle> {
    patches
        .into_iter()
        .flat_map(|patch| {
            patch.mesh.triangles.iter().map(|t| Triangle {
                corners: t.map(|i| patch.mesh.places[i as usize]),
                colour: patch.paint.colour,
            })
        })
        .collect()
}

/// A pier as a triangle: of its middle from its foot to its top.
pub fn pier([x, foot, z]: [f64; 3], height: f64) -> Triangle {
    Triangle {
        corners: [[x, foot, z], [x, foot + height, z], [x + 1., foot, z]],
        colour: rules::PIER_COLOUR,
    }
}

/// The piers of patches, each of which is four sides of two triangles; what hangs is closed below and above too.
pub fn piers_of(patches: &[Patch]) -> Vec<Triangle> {
    let own = patches
        .iter()
        .filter(|patch| patch.paint.colour == rules::PIER_COLOUR);
    let of_mesh = |mesh: &Mesh| -> Vec<Triangle> {
        let one = |sides: &[[u32; 3]; 8]| {
            let places = || {
                sides
                    .as_flattened()
                    .iter()
                    .map(|i| mesh.places[*i as usize])
            };
            let [low, high] = [f64::min as fn(f64, f64) -> f64, f64::max]
                .map(|by| [0, 1, 2].map(|k| places().map(|p| p[k]).reduce(by).unwrap_or(0.)));
            let middle = |k: usize| (low[k] + high[k]) / 2.;
            pier([middle(0), low[1], middle(2)], high[1] - low[1])
        };
        let upright = |t: &&[u32; 3]| {
            let [a, b, c] = t.map(|i| mesh.places[i as usize][1]);
            a != b || b != c
        };
        let sides: Vec<_> = mesh.triangles.iter().filter(upright).copied().collect();
        sides.as_chunks::<8>().0.iter().map(one).collect()
    };
    own.flat_map(|patch| of_mesh(&patch.mesh)).collect()
}

/// What two sets of triangles have in common and what not.
#[derive(Debug, Default)]
pub struct Compared {
    pub same: usize,
    pub only_ours: Vec<Triangle>,
    pub only_theirs: Vec<Triangle>,
    /// The farthest that a corner lies from the viewer's, in metres.
    pub farthest: f64,
}

/// Pair the triangles of the library with those of the viewer: the same colour and every corner
/// within `room` metres of its own, whichever corner is the first and whichever way they turn.
pub fn compare(ours: &[Triangle], theirs: &[Triangle], room: f64) -> Compared {
    let middle = |t: &Triangle| [0, 1, 2].map(|k| t.corners.iter().map(|c| c[k]).sum::<f64>() / 3.);
    let cell = |v: f64| v.floor() as i64;
    let mut cells: HashMap<[i64; 3], Vec<usize>> = HashMap::new();
    for (n, triangle) in theirs.iter().enumerate() {
        cells.entry(middle(triangle).map(cell)).or_default().push(n);
    }
    let mut used = vec![false; theirs.len()];
    let mut out = Compared::default();
    for triangle in ours {
        let at = middle(triangle);
        let around = |k: usize| cell(at[k] - room)..=cell(at[k] + room);
        let mut best: Option<(f64, usize)> = None;
        for x in around(0) {
            for y in around(1) {
                for z in around(2) {
                    for &n in cells.get(&[x, y, z]).map_or(&[][..], Vec::as_slice) {
                        let off = apart(triangle, &theirs[n]);
                        if !used[n] && off <= room && best.is_none_or(|(least, _)| off < least) {
                            best = Some((off, n));
                        }
                    }
                }
            }
        }
        match best {
            Some((off, n)) => {
                used[n] = true;
                out.same += 1;
                out.farthest = out.farthest.max(off);
            }
            None => out.only_ours.push(*triangle),
        }
    }
    out.only_theirs = theirs
        .iter()
        .zip(used)
        .filter(|(_, used)| !used)
        .map(|(t, _)| *t)
        .collect();
    out
}

/// How far the farthest corner of one triangle lies from its own of the other, in the best of the
/// six ways to lay them on one another; without end where the colours differ.
fn apart(a: &Triangle, b: &Triangle) -> f64 {
    if a.colour != b.colour {
        return f64::INFINITY;
    }
    let off = |p: [f64; 3], q: [f64; 3]| {
        (0..3)
            .map(|k| (p[k] - q[k]) * (p[k] - q[k]))
            .sum::<f64>()
            .sqrt()
    };
    [
        [0, 1, 2],
        [1, 2, 0],
        [2, 0, 1],
        [0, 2, 1],
        [2, 1, 0],
        [1, 0, 2],
    ]
    .into_iter()
    .map(|way| {
        (0..3)
            .map(|k| off(a.corners[k], b.corners[way[k]]))
            .fold(0., f64::max)
    })
    .fold(f64::INFINITY, f64::min)
}
