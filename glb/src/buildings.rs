//! The houses: a wall over every edge of an outline from the foot to the top, and a flat roof with
//! its holes, in the colours of the viewer's plain look. A house on terrain stands on the lowest
//! ground under its corners. No normals: a program then shades every face flat, as that look does.
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    in_order,
    mesh::{Mesh, Paint, Patch, Square, square_of},
    outline::{self, Failed},
    rules,
};
use anyhow::Result;
use std::collections::BTreeMap;
use terrabake_reader::Row;

/// The colours stand at the corners, so the paint takes nothing from them.
const PAINT: Paint = Paint {
    colour: [255; 3],
    unlit: false,
};
const DECIMETRES: f64 = 10.;

/// Every house of the map, by the squares that hold the middles of their boxes. A house with an
/// outline that cannot be filled is left out whole.
pub fn layer(city: &City, ground: &Ground, cancel: &Cancel) -> Result<Layer> {
    let mut squares: BTreeMap<[i32; 2], Vec<&Row>> = BTreeMap::new();
    let mut out = Layer {
        name: "buildings",
        ..Layer::default()
    };
    for row in city.layer("buildings") {
        let Some([east, north]) = middle(city, row) else {
            *out.left_out.entry("without an outline").or_default() += 1;
            continue;
        };
        let [i, j] = square_of([east, north]);
        squares.entry([j, i]).or_default().push(row);
    }
    let squares: Vec<(Square, Vec<&Row>)> = squares
        .into_iter()
        .map(|([j, i], rows)| ([i, j], rows))
        .collect();
    let parts = in_order(&squares, city.threads, cancel, |(square, rows)| {
        let mut houses = Houses::default();
        let mut left_out: Vec<Failed> = vec![];
        for row in rows {
            left_out.extend(houses.add(city, ground, row).err());
        }
        let patch = Patch {
            square: *square,
            paint: PAINT,
            mesh: houses.mesh(),
        };
        Ok((patch, rows.len() - left_out.len(), left_out))
    })?;
    for (patch, drawn, left_out) in parts {
        out.drawn += drawn;
        for reason in left_out {
            *out.left_out.entry(reason.0).or_default() += 1;
        }
        if !patch.mesh.triangles.is_empty() {
            out.patches.push(patch);
        }
    }
    Ok(out)
}

/// The middle of the box around a house in metres from the origin.
fn middle(city: &City, row: &Row) -> Option<[f64; 2]> {
    let mut points = row.points();
    let first = points.next()?;
    let (low, high) = points.fold((first, first), |(low, high), q| {
        (
            [0, 1].map(|k| low[k].min(q[k])),
            [0, 1].map(|k| high[k].max(q[k])),
        )
    });
    let [a, b] = [city.at(low), city.at(high)];
    Some([(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.])
}

/// Heights of the foot and the top of a house over the ground in metres, as the viewer takes them:
/// the foot never above the top.
fn heights(row: &Row) -> [f64; 2] {
    [row.min.min(row.height), row.height].map(|v| f64::from(v) / DECIMETRES)
}

#[derive(Default)]
struct Houses {
    places: Vec<[f64; 3]>,
    shades: Vec<[u8; 3]>,
    triangles: Vec<[u32; 3]>,
}

impl Houses {
    fn mesh(self) -> Mesh {
        Mesh {
            places: self.places,
            triangles: self.triangles,
            shades: Some(self.shades),
        }
    }

    /// The walls and the roof of a house, or nothing when one of its outlines cannot be filled.
    fn add(&mut self, city: &City, ground: &Ground, row: &Row) -> Result<(), Failed> {
        let mut polygons = vec![];
        for parts in outline::polygons(&row.parts) {
            let rings: Vec<Vec<[f64; 2]>> = row.parts[parts]
                .iter()
                .map(|part| part.pts.iter().map(|&q| city.at(q)).collect())
                .collect();
            let roof = outline::triangulate(&rings)?;
            polygons.push((rings, roof));
        }
        let stands = polygons
            .iter()
            .flat_map(|(rings, _)| rings.iter().flatten())
            .map(|&p| ground.height_at(p))
            .fold(f64::INFINITY, f64::min);
        let [foot, top] = heights(row).map(|v| v + stands);
        let [walls, roofs] = rules::house(row.height);
        for (rings, roof) in polygons {
            if top > foot {
                for (k, ring) in rings.iter().enumerate() {
                    self.walls(ring, k == 0, [foot, top], walls);
                }
            }
            let first = self.places.len() as u32;
            for &[east, north] in rings.iter().flatten() {
                self.places.push([east, top, -north]);
                self.shades.push(roofs);
            }
            self.triangles
                .extend(roof.iter().map(|t| t.map(|k| k + first)));
        }
        Ok(())
    }

    /// A wall over every edge of a ring, two corners for each of its points. The solid lies to the
    /// left of the way around: the outer ring runs counter-clockwise, a hole clockwise.
    fn walls(&mut self, ring: &[[f64; 2]], outer: bool, [foot, top]: [f64; 2], colour: [u8; 3]) {
        let first = self.places.len() as u32;
        let n = ring.len() as u32;
        for &[east, north] in ring {
            self.places.push([east, foot, -north]);
            self.places.push([east, top, -north]);
        }
        self.shades.resize(self.places.len(), colour);
        let turned = (outline::twice_area(ring) > 0.) != outer;
        for k in 0..n {
            let next = (k + 1) % n;
            if ring[k as usize] == ring[next as usize] {
                continue;
            }
            let (from, to) = if turned { (next, k) } else { (k, next) };
            let [a, b] = [from, to].map(|k| first + 2 * k);
            self.triangles.extend([[a, b, b + 1], [a, b + 1, a + 1]]);
        }
    }
}
