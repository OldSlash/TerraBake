//! The large structures of the infrastructure layer: areas of bridges, piers, quays and platforms
//! flat on the ground, power and ropeway lines as ribbons in the air, towers as square columns.
//! The plain look draws nothing for the rest of the layer.
use crate::mesh::Object;
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    ground::Area,
    lines::miters,
    mesh::{Paint, square_of},
    rules,
    walls::{Patches, line_of, runs},
};
use anyhow::Result;
use terrabake_reader::{Part, Row};

const LAYER: &str = "infrastructure";
/// The roles of the parts of a row.
const OUTER: i8 = 0;
const HOLE: i8 = 1;
const LINE: i8 = 2;
const POINT: i8 = 3;

/// What is drawn of a structure.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Drawn {
    Area {
        colour: rules::Colour,
    },
    Line {
        height: f64,
        width: f64,
        colour: rules::Colour,
    },
    /// `height`: of a tower whose file states none.
    Tower {
        height: f64,
    },
}

/// What is drawn of a kind whose parts have a role; `None`: nothing.
pub fn drawn(kind: i16, role: i8) -> Option<Drawn> {
    let (kind, class) = rules::infrastructure(kind);
    match role {
        OUTER => rules::WORKS
            .into_iter()
            .find(|(name, _)| *name == if class == "platform" { class } else { kind })
            .map(|(_, colour)| Drawn::Area { colour }),
        LINE => rules::CABLES
            .into_iter()
            .find(|(name, ..)| *name == kind)
            .map(|(_, height, width, colour)| Drawn::Line {
                height,
                width,
                colour,
            }),
        // "tower" is a type, the others are classes; a class goes before a type
        POINT => [class, if kind == "tower" { kind } else { "" }]
            .into_iter()
            .find_map(|name| rules::TOWERS.into_iter().find(|(own, _)| *own == name))
            .map(|(_, height)| Drawn::Tower { height }),
        _ => None,
    }
}

fn of_row(row: &Row) -> Option<Drawn> {
    row.parts
        .first()
        .and_then(|part| drawn(row.kind, part.role))
}

/// The lines and towers. The areas, which lie on the ground, count here too.
pub fn layer(city: &City, ground: &Ground, cancel: &Cancel) -> Result<Layer> {
    let mut patches = Patches::default();
    let mut layer = Layer {
        name: LAYER,
        ..Layer::default()
    };
    for (n, row) in city.layer(LAYER).enumerate() {
        if n % 1024 == 0 {
            cancel.check()?;
        }
        patches.object = city.object(Object::Row(n));
        match of_row(row) {
            None => {
                *layer
                    .left_out
                    .entry("of a kind that is not drawn")
                    .or_default() += 1;
                continue;
            }
            Some(Drawn::Area { .. }) => {}
            Some(Drawn::Line {
                height,
                width,
                colour,
            }) => {
                for part in &row.parts {
                    let line = line_of(city, &part.pts);
                    cable(&line, width / 2., height, colour, ground, &mut patches);
                }
            }
            Some(Drawn::Tower { height }) => {
                let height = if row.height > 0 {
                    f64::from(row.height) / 10.
                } else {
                    height
                };
                if let Some(q) = row.points().next() {
                    column(city.at(q), height, ground, &mut patches);
                }
            }
        }
        layer.drawn += 1;
    }
    layer.patches = patches.finish();
    Ok(layer)
}

/// The areas, in the order the viewer draws them: by their first point.
pub fn flat(city: &City, _: &Ground) -> Result<Vec<Area>> {
    let mut rows: Vec<_> = city
        .layer(LAYER)
        .enumerate()
        .filter_map(|(index, row)| match of_row(row) {
            Some(Drawn::Area { colour }) => Some((row, colour, index)),
            _ => None,
        })
        .collect();
    rows.sort_by(|(a, ..), (b, ..)| a.points().cmp(b.points()));
    let ring = |part: &Part| part.pts.iter().map(|&q| city.at(q)).collect::<Vec<_>>();
    let mut out: Vec<Area> = vec![];
    for (row, colour, index) in rows {
        let mut own = false;
        for part in &row.parts {
            match out.last_mut() {
                Some(area) if own && part.role == HOLE => area.rings.push(ring(part)),
                _ => out.push(Area {
                    object: Object::Row(index),
                    layer: LAYER,
                    order: rules::order::WORKS,
                    paint: Paint {
                        colour,
                        unlit: true,
                    },
                    rings: vec![ring(part)],
                    heights: vec![],
                }),
            }
            own = true;
        }
    }
    Ok(out)
}

/// A line in the air: a flat ribbon, each of its edges as high over the ground below it.
fn cable(
    line: &[[f64; 2]],
    half: f64,
    height: f64,
    colour: rules::Colour,
    ground: &Ground,
    patches: &mut Patches,
) {
    if line.len() < 2 {
        return;
    }
    let ways = miters(line);
    let edge = |i: usize, side: f64| {
        let [east, north] = [0, 1].map(|k| line[i][k] + side * half * ways[i][k]);
        [east, height + ground.height_at([east, north]), -north]
    };
    for (square, edges) in runs(line) {
        let mesh = patches.mesh(
            square,
            Paint {
                colour,
                unlit: false,
            },
        );
        let first = mesh.places.len() as u32;
        mesh.places
            .extend((edges.start..=edges.end).flat_map(|i| [edge(i, 1.), edge(i, -1.)]));
        for k in 0..edges.len() as u32 {
            let a = first + 2 * k;
            mesh.triangles
                .extend([[a, a + 1, a + 2], [a + 1, a + 3, a + 2]]);
        }
    }
}

/// A tower: four sides and a top, each corner standing on the ground below it.
fn column([east, north]: [f64; 2], height: f64, ground: &Ground, patches: &mut Patches) {
    let mesh = patches.mesh(
        square_of([east, north]),
        Paint {
            colour: rules::TOWER_COLOUR,
            unlit: false,
        },
    );
    let first = mesh.places.len() as u32;
    let half = rules::TOWER_WIDTH_M / 2.;
    for (x, y) in [(-half, -half), (half, -half), (half, half), (-half, half)] {
        let foot = ground.height_at([east + x, north + y]);
        mesh.places
            .extend([foot, foot + height].map(|up| [east + x, up, -(north + y)]));
    }
    for k in 0..4 {
        let [a, b] = [first + 2 * k, first + 2 * ((k + 1) % 4)];
        mesh.triangles.extend([[a, b, a + 1], [a + 1, b, b + 1]]);
    }
    mesh.triangles
        .extend([[1, 3, 5], [1, 5, 7]].map(|t| t.map(|i| first + i)));
}
