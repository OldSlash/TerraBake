//! The houses: a wall over every edge of an outline from the foot to the top, and a flat roof with
//! its holes, in the colours of the viewer's plain look. On terrain it stands on the lowest ground
//! along its outline, and a storey of it shows above the highest; a low one on steep ground climbs
//! that in steps (the viewer's `houses.js`). No normals: a program then shades every face flat, as that look does.
use crate::{
    Cancel, City, Layer,
    drape::Ground,
    in_order,
    lines::Clearance,
    looks::{
        Skin, Style,
        fronts::{self, Skins},
        houses::{self, Facts},
    },
    mesh::{Mesh, Object, Paint, Patch, Square, square_of},
    net::{P, round},
    outline::{self, Failed},
    rules::{self, house as rule},
    sections::{self, Ring},
    water::Areas,
};
use anyhow::Result;
use std::collections::BTreeMap;
use terrabake_reader::{OVER_HALL, Row};

/// The colours stand at the corners, so the paint takes nothing from them.
const PAINT: Paint = Paint {
    colour: [255; 3],
    unlit: false,
    skin: Skin::Plain,
};
const DECIMETRES: f64 = 10.;

/// Every house of the map, by the squares that hold the middles of their boxes. A house with an
/// outline that cannot be filled is left out whole. `decks`: where bridges lie, in units (`Roads`); an
/// elevation model may have kept one as a ridge, which is no hill of a house.
pub fn layer(city: &City, decks: &Clearance, ground: &Ground, cancel: &Cancel) -> Result<Layer> {
    let mut squares: BTreeMap<[i32; 2], Vec<House>> = BTreeMap::new();
    let mut out = Layer {
        name: "buildings",
        ..Layer::default()
    };
    for (index, row) in city.layer("buildings").enumerate() {
        let over = (row.over > 0 && row.min > 0).then_some(match row.over {
            OVER_HALL => Over::Hall,
            _ => Over::Roof,
        });
        let Some([east, north]) = middle(city, row) else {
            *out.left_out.entry("without an outline").or_default() += 1;
            continue;
        };
        let [i, j] = square_of([east, north]);
        squares.entry([j, i]).or_default().push((index, row, over));
    }
    let squares: Vec<(Square, Vec<House>)> = squares
        .into_iter()
        .map(|([j, i], rows)| ([i, j], rows))
        .collect();
    let water = (!ground.dress().plain())
        .then(|| Areas::water(city))
        .flatten();
    let parts = in_order(&squares, city.threads, cancel, |(square, rows)| {
        let mut houses = Houses::default();
        let mut left_out: Vec<Failed> = vec![];
        let mut patches = vec![];
        let mut put = |object, mut houses: Houses| {
            for (paint, mesh) in std::mem::take(&mut houses.skins).0 {
                patches.push(Patch {
                    object,
                    square: *square,
                    paint,
                    mesh,
                });
            }
            if !houses.triangles.is_empty() {
                patches.push(Patch {
                    object,
                    square: *square,
                    paint: PAINT,
                    mesh: houses.mesh(),
                });
            }
        };
        for house in rows {
            houses.look = look(city, ground, water.as_ref(), house.1);
            left_out.extend(houses.add(city, (ground, decks), *house).err());
            if city.editable {
                put(Object::Row(house.0), std::mem::take(&mut houses));
            }
        }
        put(Object::Square, houses);
        Ok((patches, rows.len() - left_out.len(), left_out))
    })?;
    for (patches, drawn, left_out) in parts {
        out.drawn += drawn;
        for reason in left_out {
            *out.left_out.entry(reason.0).or_default() += 1;
        }
        out.patches.extend(patches);
    }
    Ok(out)
}

/// What a house is in the look of the map.
fn look(city: &City, ground: &Ground, water: Option<&Areas>, row: &Row) -> Option<houses::Look> {
    let dress = ground.dress();
    if dress.style == Style::Plain {
        return None;
    }
    let wet = |p: [f64; 2]| {
        let place = [0, 1].map(|k| (p[k] - city.origin[k] as f64) * city.unit);
        water.is_some_and(|water| water.holds(place))
    };
    houses::look(
        dress.style,
        &Facts::of(row, city.unit, wet),
        dress.high,
        city.unit,
    )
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

/// An outline with its holes, and its roof: triangles over its corners.
struct Polygon {
    rings: Vec<Vec<P>>,
    /// Of the outline of a step, by ring and edge, which step lies behind it (`sections`).
    beside: Vec<Vec<Option<usize>>>,
    roof: Vec<[u32; 3]>,
}

/// A house, and what it is where it stands over a street.
type House<'a> = (usize, &'a Row, Option<Over>);

/// The ground under houses and where bridges lie over it.
type Under<'a> = (&'a Ground, &'a Clearance);

/// How a house stands on the ground.
struct Stands {
    /// The lowest ground along its outline, in metres.
    base: f64,
    /// How much higher the highest is, in decimetres.
    rise: f64,
    /// What its roof stands higher than the file says, in decimetres, so that a storey of it shows
    /// above the highest ground along the outline and inside it too, or all of it where it is
    /// lower than that. A height that the file only assumes counts from the middle between the
    /// lowest and the highest ground, one that is known from the lowest.
    lift: f64,
}

/// The places along rings, `STEP_M` apart at most.
fn along<'a>(rings: impl Iterator<Item = &'a Vec<P>>) -> impl Iterator<Item = P> {
    rings.flat_map(|ring| {
        ring.iter().enumerate().flat_map(move |(v, &b)| {
            let a = ring[(v + ring.len() - 1) % ring.len()];
            let d = [b[0] - a[0], b[1] - a[1]];
            let longest = d[0].abs().max(d[1].abs());
            // whole units of the file are not whole metres to the last bit
            let pieces = (longest / rule::STEP_M - 1e-6).ceil() as usize;
            let between = (1..pieces)
                .map(move |k| [0, 1].map(|axis| a[axis] + d[axis] * k as f64 / pieces as f64));
            std::iter::once(b).chain(between)
        })
    })
}

/// Whether a place lies inside rings, by how often a line from it crosses them.
fn holds<'a>(rings: impl Iterator<Item = &'a Vec<P>>, p: P) -> bool {
    let crossed = rings.flat_map(|ring| {
        let before = ring.iter().cycle().skip(ring.len() - 1);
        ring.iter().zip(before).filter(|(b, a)| {
            (a[1] > p[1]) != (b[1] > p[1])
                && p[0] < a[0] + (p[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
        })
    });
    crossed.count() % 2 == 1
}

/// Of a house that stands over a street by a correction: what it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Over {
    /// A roof, which moves up with what is highest beneath it as a whole, so that a man can walk there still.
    Roof,
    /// A station, which stays beneath its tracks.
    Hall,
}

impl Stands {
    fn new(
        row: &Row,
        polygons: &[Polygon],
        (ground, decks): Under,
        over: Option<Over>,
        unit: f64,
    ) -> Stands {
        let rings = || polygons.iter().flat_map(|polygon| &polygon.rings);
        let level = Stands {
            base: 0.,
            rise: 0.,
            lift: 0.,
        };
        if ground.flat() {
            return level;
        }
        let none = (f64::INFINITY, f64::NEG_INFINITY);
        let beneath = |p: P| !decks.is_empty() && decks.covers(p.map(|v| v / unit));
        let (low, high) = along(rings()).fold(none, |(low, high), p| {
            let h = ground.height_at(p);
            // asked only for what would count
            let hill = h > high && !beneath(p);
            (low.min(h), if hill { h } else { high })
        });
        if low == f64::INFINITY {
            return level;
        }
        let high = high.max(low);
        // the last bits of a height hang on the order the streets were laid in
        let up = |m: f64| (DECIMETRES * m - 1e-3).ceil();
        let rise = up(high - low);
        if let Some(over) = over {
            let open = (f64::from(row.min) - rule::STOREY_DM) / DECIMETRES;
            let base = match over {
                Over::Roof => low.max(high - open),
                Over::Hall => low,
            };
            return Stands {
                base,
                rise: 0.,
                lift: 0.,
            };
        }
        let top = f64::from(row.height);
        let storey = top.min(rule::STOREY_DM);
        // a hill of its own that would come near its roof
        let reach = [f64::min, f64::max].map(|f| {
            let first = if f(0., 1.) == 0. {
                f64::INFINITY
            } else {
                f64::NEG_INFINITY
            };
            rings()
                .flatten()
                .fold([first; 2], |m, p| [0, 1].map(|k| f(m[k], p[k])))
        });
        let roof = high.max(low + (top - storey) / DECIMETRES);
        // in units of the file, in which a place on the outline lies on the same side of it as in the viewer
        let units = |p: P| p.map(|v| v / unit);
        let outline = std::cell::OnceCell::new();
        let hill = ground.highest_in(reach, roof, |p| {
            let outline: &Vec<Vec<P>> = outline.get_or_init(|| {
                let ring = |ring: &Vec<P>| ring.iter().map(|p| units(*p).map(round)).collect();
                rings().map(ring).collect()
            });
            !beneath(p) && holds(outline.iter(), units(p))
        });
        let most = up(if hill > roof { hill } else { high } - low);
        let assumed = row.source >= rule::ASSUMED && rise > rule::LEVEL_DM;
        let middle = if assumed { round(rise / 2.) } else { 0. };
        Stands {
            base: low,
            rise,
            lift: middle.max(most + storey - top).max(0.),
        }
    }

    /// The heights of the foot and of the roof of a house that stands so.
    fn span(&self, row: &Row) -> [f64; 2] {
        let [foot, top] = heights(row);
        [self.base + foot, self.base + top + self.lift / DECIMETRES]
    }
}

/// A house cut across the slope into some one above another. `None` where it is too shallow for
/// two, or where an outline crosses itself.
fn steps(city: &City, whole: &[Polygon], ground: &Ground, rise: f64) -> Option<Vec<Vec<Polygon>>> {
    // in units of the file, on whose places the corners of a step lie too
    let units = |p: P| p.map(|v| v / city.unit);
    // the way the ground rises, from a plane laid through that along the outline
    let places: Vec<[f64; 3]> = along(whole.iter().flat_map(|p| &p.rings))
        .map(|p| {
            let [x, y] = units(p);
            [x, y, ground.height_at(p)]
        })
        .collect();
    let count = places.len() as f64;
    let middle = [0, 1, 2].map(|k| places.iter().map(|p| p[k]).sum::<f64>() / count);
    let [mut xx, mut xy, mut yy, mut xh, mut yh] = [0.; 5];
    for p in &places {
        let [x, y, h] = [0, 1, 2].map(|k| p[k] - middle[k]);
        xx += x * x;
        xy += x * y;
        yy += y * y;
        xh += x * h;
        yh += y * h;
    }
    let way = [xh * yy - yh * xy, yh * xx - xh * xy];
    let length = (way[0] * way[0] + way[1] * way[1]).sqrt();
    if length.is_nan() || length <= 0. {
        return None;
    }
    let way = way.map(|v| v / length);
    let none = (f64::INFINITY, f64::NEG_INFINITY);
    let (low, high) = places
        .iter()
        .map(|p| p[0] * way[0] + p[1] * way[1])
        .fold(none, |(low, high), v| (low.min(v), high.max(v)));
    let deep = ((high - low) * city.unit / rule::DEEP_M).floor();
    let count = round(rise / rule::EACH_DM).min(rule::STEPS).min(deep);
    if count < 2. {
        return None;
    }
    let rings = whole.iter().flat_map(|polygon| &polygon.rings);
    let rings: Vec<Vec<P>> = rings
        .map(|ring| ring.iter().map(|p| units(*p).map(round)).collect())
        .collect();
    let lines: Vec<f64> = (1..count as usize)
        .map(|k| low + (high - low) * k as f64 / count)
        .collect();
    let sections = sections::cut(&rings, way, &lines, rule::NARROW_M / city.unit)?;
    let steps = sections
        .into_iter()
        .map(|rings| polygons_of(rings, city.unit).ok());
    steps.collect()
}

/// The outlines of a step, each outer ring with the holes behind it, and their roofs.
fn polygons_of(rings: Vec<Ring>, unit: f64) -> Result<Vec<Polygon>, Failed> {
    let mut out: Vec<Polygon> = vec![];
    for Ring {
        points,
        beside,
        hole,
    } in rings
    {
        let ring = points.iter().map(|p| p.map(|v| v * unit)).collect();
        match out.last_mut() {
            Some(last) if hole => {
                last.rings.push(ring);
                last.beside.push(beside);
            }
            _ => out.push(Polygon {
                rings: vec![ring],
                beside: vec![beside],
                roof: vec![],
            }),
        }
    }
    for polygon in &mut out {
        polygon.roof = outline::triangulate(&polygon.rings)?;
    }
    Ok(out)
}

#[derive(Default)]
struct Houses {
    /// Of a look: what the house at hand is, and all of them by their materials.
    look: Option<houses::Look>,
    skins: Skins,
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
            ..Mesh::default()
        }
    }

    /// The walls and the roof of a house, or nothing when one of its outlines cannot be filled.
    fn add(&mut self, city: &City, under: Under, (_, row, over): House) -> Result<(), Failed> {
        let mut polygons = vec![];
        for parts in outline::polygons(&row.parts) {
            let rings: Vec<Vec<P>> = row.parts[parts]
                .iter()
                .map(|part| part.pts.iter().map(|&q| city.at(q)).collect())
                .collect();
            let roof = outline::triangulate(&rings)?;
            polygons.push(Polygon {
                rings,
                beside: vec![],
                roof,
            });
        }
        let stands = Stands::new(row, &polygons, under, over, city.unit);
        if stands.rise > rule::STEEP_DM
            && 2. * f64::from(row.height) <= stands.rise
            && let Some(steps) = steps(city, &polygons, under.0, stands.rise)
        {
            let stands: Vec<Stands> = steps
                .iter()
                .map(|step| Stands::new(row, step, under, None, city.unit))
                .collect();
            let roofs: Vec<f64> = stands.iter().map(|s| s.span(row)[1]).collect();
            for (step, stands) in steps.into_iter().zip(&stands) {
                self.solid(row, (stands, under.0), step, &roofs);
            }
            return Ok(());
        }
        if over.is_some() {
            self.underside(stands.span(row)[0], &polygons, under.0);
        }
        self.solid(row, (&stands, under.0), polygons, &[]);
        Ok(())
    }

    /// What closes a house over a street from beneath, of concrete.
    fn underside(&mut self, foot: f64, polygons: &[Polygon], ground: &Ground) {
        for polygon in polygons {
            if self.look.is_some() {
                let corners = polygon.rings.iter().flatten();
                let concrete = ground.dress().paint(rules::CONCRETE, false).colour;
                let corner = |&[east, north]: &P| ([east, foot, -north], concrete, [0.; 2]);
                let turned = polygon.roof.iter().map(|[a, b, c]| [*a, *c, *b]);
                self.skins.piece(Skin::Matt, corners.map(corner), turned);
                continue;
            }
            let first = self.places.len() as u32;
            for &[east, north] in polygon.rings.iter().flatten() {
                self.places.push([east, foot, -north]);
                self.shades.push(rules::CONCRETE);
            }
            let turned = polygon.roof.iter().map(|[a, b, c]| [*a, *c, *b]);
            self.triangles.extend(turned.map(|t| t.map(|k| k + first)));
        }
    }

    /// Walls and roofs of a house, or of a step of one, from its foot to its roof. `steps`: the roofs of
    /// all steps of the house: where two meet the higher one alone has a wall.
    fn solid(
        &mut self,
        row: &Row,
        (stands, ground): (&Stands, &Ground),
        polygons: Vec<Polygon>,
        steps: &[f64],
    ) {
        let [foot, top] = stands.span(row);
        let [walls, roofs] = rules::house(row.height);
        for polygon in polygons {
            if let Some(look) = &self.look {
                let inner = |ring: usize, edge: usize| {
                    let beside = polygon.beside.get(ring);
                    let step = beside.and_then(|beside| beside[edge]);
                    step.is_some_and(|step| steps[step] >= top)
                };
                let body = fronts::Body {
                    rings: &polygon.rings,
                    roof: &polygon.roof,
                    foot,
                    top,
                    // only what stands on the ground is lifted by it
                    lift: if row.min == 0 {
                        stands.lift / DECIMETRES
                    } else {
                        0.
                    },
                    tall: f64::from(row.height) / DECIMETRES,
                    inner: &inner,
                };
                fronts::solid(&mut self.skins, ground.dress(), look, &body);
                continue;
            }
            if top > foot {
                for (k, ring) in polygon.rings.iter().enumerate() {
                    let beside = polygon.beside.get(k);
                    let inner = |edge: usize| {
                        let step = beside.and_then(|beside| beside[edge]);
                        step.is_some_and(|step| steps[step] >= top)
                    };
                    self.walls(ring, k == 0, [foot, top], walls, inner);
                }
            }
            let first = self.places.len() as u32;
            for &[east, north] in polygon.rings.iter().flatten() {
                self.places.push([east, top, -north]);
                self.shades.push(roofs);
            }
            self.triangles
                .extend(polygon.roof.iter().map(|t| t.map(|k| k + first)));
        }
    }

    /// A wall over every edge of a ring that is not `inner`, two corners for each of its points. The solid
    /// lies to the left of the way around: the outer ring runs counter-clockwise, a hole clockwise.
    fn walls(
        &mut self,
        ring: &[P],
        outer: bool,
        [foot, top]: [f64; 2],
        colour: [u8; 3],
        inner: impl Fn(usize) -> bool,
    ) {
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
            if ring[k as usize] == ring[next as usize] || inner(k as usize) {
                continue;
            }
            let (from, to) = if turned { (next, k) } else { (k, next) };
            let [a, b] = [from, to].map(|k| first + 2 * k);
            self.triangles.extend([[a, b, b + 1], [a, b + 1, a + 1]]);
        }
    }
}
