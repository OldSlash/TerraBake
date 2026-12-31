//! Walls as thin bodies that stand on the ground along their lines, and cliffs as bands on it.
use crate::mesh::Object;
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    ground::Area,
    lines::{length, miters, outline},
    mesh::{Mesh, Paint, Patch, Square, square_of},
    net::{Net, P, midway},
    rules,
    water::Areas,
};
use anyhow::Result;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use terrabake_reader::{Q, Row};

const LAYER: &str = "walls";

/// So near the edge of a deck a wall runs along it, and with so much of its length.
const BESIDE_M: f64 = 1.5;
const OF_LENGTH: f64 = 0.7;
/// One that lies over water for so much of its length may be farther from the deck, which is often drawn
/// narrower than its bridge. Three of five places are so much, whatever the last bits say.
const FAR_M: f64 = 8.;
const OVER_WATER: f64 = 0.6 - 1e-6;
/// The least cosine between a wall and the deck it runs along.
const ALONG: f64 = 0.97;
/// Between the places of a wall that are looked at, and over so much water no wall stands on the ground.
const STEP_M: f64 = 4.;

/// The walls that are the parapet of a bridge, which its deck has already: they run along a deck, at its edge
/// or on it, over most of their length, and over water, where no wall stands on the ground.
pub fn parapets(city: &City, net: &Net) -> BTreeSet<usize> {
    let mut out = BTreeSet::new();
    let Some(water) = Areas::water(city) else {
        return out;
    };
    // the edges of the decks: both ends and half the width, by squares
    let mut decks = vec![];
    for line in &net.lines {
        for part in &net.parts[line.parts.clone()] {
            for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                let state = &net.edges[v];
                if state.bridge && !state.hidden() {
                    decks.push((net.places[v], net.places[v + 1], line.half(state)));
                }
            }
        }
    }
    let square = |v: f64| (v / 50.).floor() as i64;
    let mut squares: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
    for (k, (a, b, half)) in decks.iter().enumerate() {
        let more = half + FAR_M;
        for x in square(a[0].min(b[0]) - more)..=square(a[0].max(b[0]) + more) {
            for y in square(a[1].min(b[1]) - more)..=square(a[1].max(b[1]) + more) {
                squares.entry([x, y]).or_default().push(k);
            }
        }
    }
    let along = |p: P, way: P, beside: f64| {
        let near = squares.get(&p.map(square)).into_iter().flatten();
        near.map(|&k| &decks[k]).any(|(a, b, half)| {
            let e = [b[0] - a[0], b[1] - a[1]];
            let long = length(e);
            let v = [p[0] - a[0], p[1] - a[1]];
            let s = (v[0] * e[0] + v[1] * e[1]) / if long == 0. { 1. } else { long };
            (e[0] * way[0] + e[1] * way[1]).abs() > ALONG * long
                && (-beside..=long + beside).contains(&s)
                && (v[0] * e[1] - v[1] * e[0]).abs() < (half + beside) * long
        })
    };
    for (n, row) in city.layer(LAYER).enumerate() {
        if row.kind == rules::CLIFF_KIND {
            continue;
        }
        let (mut whole, mut on, mut wet, mut over) = (0., 0., 0., 0.);
        for part in &row.parts {
            let places: Vec<P> = part.pts.iter().map(|q| city.at(*q)).collect();
            for ends in places.windows(2) {
                let way = [ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]];
                let long = length(way);
                if long == 0. {
                    continue;
                }
                let count = (long / STEP_M + 0.5).floor().max(1.);
                for i in 0..count as usize {
                    let p = midway(ends[0], ends[1], (i as f64 + 0.5) / count);
                    whole += long / count;
                    let way = way.map(|v| v / long);
                    if !along(p, way, FAR_M) {
                        continue;
                    }
                    let in_water = water.holds(p);
                    if in_water {
                        over += long / count;
                    }
                    if along(p, way, BESIDE_M) {
                        on += long / count;
                        if in_water {
                            wet += long / count;
                        }
                    }
                }
            }
        }
        if on > OF_LENGTH * whole && wet > STEP_M || over > OVER_WATER * whole {
            out.insert(n);
        }
    }
    out
}

/// The walls, a body of its own for every part of a line. The cliffs count here too.
/// `parapets`: those that are not drawn, by their number (`parapets`).
pub fn layer(
    city: &City,
    parapets: &BTreeSet<usize>,
    ground: &Ground,
    cancel: &Cancel,
) -> Result<Layer> {
    let mut patches = Patches::default();
    let mut layer = Layer {
        name: LAYER,
        ..Layer::default()
    };
    for (n, row) in city.layer(LAYER).enumerate() {
        if n % 1024 == 0 {
            cancel.check()?;
        }
        let cliff = row.kind == rules::CLIFF_KIND;
        if parapets.contains(&n) {
            *layer.left_out.entry("the parapet of a bridge").or_default() += 1;
            continue;
        }
        if !cliff && row.height == 0 {
            *layer.left_out.entry("without a height").or_default() += 1;
            continue;
        }
        if !cliff {
            patches.object = city.object(Object::Row(n));
            body(row, city, ground, &mut patches);
        }
        layer.drawn += 1;
    }
    layer.patches = patches.finish();
    Ok(layer)
}

/// The cliffs: dark bands along their lines, flat on the ground.
pub fn cliffs(city: &City, _: &Ground) -> Result<Vec<Area>> {
    let paint = Paint {
        colour: rules::CLIFF_COLOUR,
        unlit: true,
    };
    let bands = city
        .layer(LAYER)
        .enumerate()
        .filter(|(_, row)| row.kind == rules::CLIFF_KIND)
        .flat_map(|(index, row)| row.parts.iter().map(move |part| (index, part)))
        .flat_map(|(index, part)| {
            let line = line_of(city, &part.pts);
            let rings = if line.len() > 1 {
                outline(&line, rules::CLIFF_WIDTH_M / 2.)
            } else {
                vec![]
            };
            rings.into_iter().map(move |ring| (index, ring))
        })
        .map(|(index, ring)| Area {
            object: Object::Row(index),
            layer: LAYER,
            order: rules::order::CLIFFS,
            paint,
            rings: vec![ring],
            heights: vec![],
        });
    Ok(bands.collect())
}

/// The points of a line in metres, without those that lie on the one before.
pub(crate) fn line_of(city: &City, points: &[Q]) -> Vec<[f64; 2]> {
    let mut out: Vec<_> = points.iter().map(|&q| city.at(q)).collect();
    out.dedup();
    out
}

/// The body of every part of a wall. The lines of a tile may be cut: at a cut end, where the
/// neighbour goes on, no face closes the body.
fn body(row: &Row, city: &City, ground: &Ground, patches: &mut Patches) {
    let height = f64::from(row.height) / 10.;
    let (width, colour) = rules::wall(row.kind);
    let last = row.parts.len().saturating_sub(1);
    for (p, part) in row.parts.iter().enumerate() {
        let line = line_of(city, &part.pts);
        if line.len() < 2 {
            continue;
        }
        let ends = [p != 0 || row.cuts[0] == 0, p != last || row.cuts[1] == 0];
        let corners = corners(&line, width / 2., height, ground);
        let closed = line.len() > 2 && line[0] == line[line.len() - 1];
        faces(
            &line,
            &corners,
            ends.map(|own| own && !closed),
            Paint {
                colour,
                unlit: false,
            },
            patches,
        );
    }
}

/// The four corners of a body at every point of its line: on the ground to the left and to the
/// right, and as far above each of them as the wall is high.
fn corners(line: &[[f64; 2]], half: f64, height: f64, ground: &Ground) -> Vec<[[f64; 3]; 4]> {
    let n = line.len();
    let ways = if n > 2 && line[0] == line[n - 1] {
        // a closed line joins its last edge to its first
        let mut round = Vec::with_capacity(n + 2);
        round.push(line[n - 2]);
        round.extend_from_slice(line);
        round.push(line[1]);
        miters(&round)[1..=n].to_vec()
    } else {
        miters(line)
    };
    line.iter()
        .zip(ways)
        .map(|(p, way)| {
            let [x, y] = way.map(|v| v * half);
            let [left, right] = [[p[0] + x, p[1] + y], [p[0] - x, p[1] - y]];
            let at = |[east, north]: [f64; 2], over: f64| {
                [east, ground.height_at([east, north]) + over, -north]
            };
            [
                at(left, 0.),
                at(right, 0.),
                at(left, height),
                at(right, height),
            ]
        })
        .collect()
}

/// The top and the two sides along the line, and a face at each end that has one. The edges go to
/// the squares of the map that hold their middles.
fn faces(
    line: &[[f64; 2]],
    corners: &[[[f64; 3]; 4]],
    ends: [bool; 2],
    paint: Paint,
    patches: &mut Patches,
) {
    let last = line.len() - 2;
    for (square, edges) in runs(line) {
        let mesh = patches.mesh(square, paint);
        let first = mesh.places.len() as u32;
        mesh.places
            .extend(corners[edges.start..=edges.end].iter().flatten());
        for k in 0..edges.len() as u32 {
            // the corners of the edge's start and of its end
            let [a, b] = [first + 4 * k, first + 4 * k + 4];
            mesh.triangles.extend([
                [a + 2, a + 3, b + 2],
                [a + 3, b + 3, b + 2],
                [a, a + 2, b],
                [a + 2, b + 2, b],
                [a + 1, b + 1, a + 3],
                [a + 3, b + 1, b + 3],
            ]);
        }
        if ends[0] && edges.start == 0 {
            let a = first;
            mesh.triangles
                .extend([[a, a + 1, a + 2], [a + 2, a + 1, a + 3]]);
        }
        if ends[1] && edges.end == last + 1 {
            let a = first + 4 * edges.len() as u32;
            mesh.triangles
                .extend([[a, a + 2, a + 1], [a + 2, a + 3, a + 1]]);
        }
    }
}

/// The edges of a line, in runs whose middles lie in one square: `start` the first edge, `end` the
/// one after the last, which is the point the run ends at.
pub(crate) fn runs(line: &[[f64; 2]]) -> Vec<(Square, std::ops::Range<usize>)> {
    let mut out: Vec<(Square, std::ops::Range<usize>)> = vec![];
    for (e, edge) in line.windows(2).enumerate() {
        let square = square_of([0, 1].map(|k| (edge[0][k] + edge[1][k]) / 2.));
        match out.last_mut() {
            Some((own, edges)) if *own == square => edges.end = e + 1,
            _ => out.push((square, e..e + 1)),
        }
    }
    out
}

/// The meshes of a layer while it is worked out, by square and paint.
#[derive(Default)]
pub(crate) struct Patches {
    pub(crate) object: Object,
    meshes: BTreeMap<(Object, Square, Paint), Mesh>,
}

impl Patches {
    pub(crate) fn mesh(&mut self, square: Square, paint: Paint) -> &mut Mesh {
        self.meshes.entry((self.object, square, paint)).or_default()
    }

    pub(crate) fn finish(self) -> Vec<Patch> {
        let patch = |((object, square, paint), mesh)| Patch {
            object,
            square,
            paint,
            mesh,
        };
        self.meshes.into_iter().map(patch).collect()
    }
}
