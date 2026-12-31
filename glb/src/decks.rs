//! What of roads and rail is raised over the ground or sunk into it: decks with their undersides,
//! sides, parapets and piers, ramps, trenches with their portals and the openings above them, cut
//! where they meet. Tunnels, and what is indoors or covered, are not drawn.
use crate::{
    Cancel, City, Layer,
    deck_floor::{Floors, Laid},
    drape::Ground,
    ground::{Opening, Openings},
    joints::{Climb, Cover, Cut, Joints, Look, Only, on_border},
    junctions::Crossings,
    lines::{self, Clearance, Stretch, along_line, measured, miters, stations, stretches},
    looks::{self, Bearer, Dress},
    mesh::{Mesh, Object, Paint, Patch, Square, square_of},
    net::{Line, Mode, Net, P, State, between, midway},
    piers::{self, Around, Pier, Shape},
    roads::Roads,
    rules,
    water::Areas,
};
use anyhow::Result;
use std::{
    collections::{BTreeMap, HashMap},
    rc::Rc,
};

/// Half as wide as the railing of a surface piers keep off, which count as lying so far down in its slab: the end of no deck, and
/// at no height the decimetres of the file give anything else.
const OUTLINE_M: f64 = 0.1;
const OUTLINE_LOW_M: f64 = 1.05;

/// Triangles by the square of the map and the colour, points of one place once.
#[derive(Default)]
struct Sheets {
    object: Object,
    /// The look, and who runs on what is drawn.
    dress: Dress,
    bearer: Bearer,
    sheets: BTreeMap<(Object, Square, Paint), Sheet>,
}
#[derive(Default)]
struct Sheet {
    mesh: Mesh,
    known: HashMap<([u64; 3], [u32; 2]), u32>,
}

/// What a face is painted with.
#[derive(Clone, Copy)]
enum Coat {
    /// A part of the body, by its colour in the plain look.
    Part([u8; 3]),
    /// The surface people and trains go on, so many metres wide.
    Way(Paint, f64),
}
impl From<[u8; 3]> for Coat {
    fn from(colour: [u8; 3]) -> Coat {
        Coat::Part(colour)
    }
}
impl Coat {
    /// Of the sides of a surface: its colour without what is painted on it.
    fn side(self) -> Coat {
        match self {
            Coat::Way(paint, wide) => Coat::Way(looks::untextured(paint), wide),
            part => part,
        }
    }
}

/// Where a corner of a surface lies on its way: how far across from its right edge, 0 to 1, and along in metres.
type OnWay = [f64; 2];

/// A place: east, north, height.
type Place = [f64; 3];

/// From which side a face is seen.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Seen {
    Above,
    Below,
}

impl Sheets {
    fn face(&mut self, square: Square, coat: Coat, corners: [Place; 3], on: Option<[OnWay; 3]>) {
        // no face where it has no area, as at the foot of a ramp
        let [u, v] = [1, 2].map(|k| [0, 1, 2].map(|c| corners[k][c] - corners[0][c]));
        if [(0, 1), (1, 2), (2, 0)]
            .iter()
            .all(|&(p, q)| u[p] * v[q] == u[q] * v[p])
        {
            return;
        }
        let (paint, wide) = match coat {
            Coat::Part(colour) => (self.dress.part(colour, self.bearer), 0.),
            Coat::Way(paint, wide) => (paint, wide),
        };
        let picture = paint.skin.picture();
        let Sheet { mesh, known } = self.sheets.entry((self.object, square, paint)).or_default();
        let triangle = [0, 1, 2].map(|k| {
            let [east, north, up] = corners[k];
            let coord = picture.map(|picture| match on {
                Some(on) => looks::along(picture, on[k][0], wide, on[k][1]),
                None => looks::on_plane(picture, [east, north]),
            });
            // + 0.: the two zeros are one place
            let place = [east + 0., up + 0., 0. - north];
            let key = (
                place.map(f64::to_bits),
                coord.unwrap_or_default().map(f32::to_bits),
            );
            *known.entry(key).or_insert_with(|| {
                mesh.places.push(place);
                if let Some(coord) = coord {
                    mesh.coords.get_or_insert_default().push(coord);
                }
                (mesh.places.len() - 1) as u32
            })
        });
        mesh.triangles.push(triangle);
    }

    /// A triangle seen from above or from below; in a sharp bend it is turned over.
    fn floor(
        &mut self,
        square: Square,
        coat: impl Into<Coat>,
        [a, b, c]: [Place; 3],
        on: Option<[OnWay; 3]>,
        seen: Seen,
    ) {
        let turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        let (corners, on) = if (turn >= 0.) == (seen == Seen::Above) {
            ([a, b, c], on)
        } else {
            ([b, a, c], on.map(|[a, b, c]| [b, a, c]))
        };
        self.face(square, coat.into(), corners, on);
    }

    /// A triangle seen from the side that `out` points to: east, north, up.
    fn seen(&mut self, square: Square, coat: impl Into<Coat>, [a, b, c]: [Place; 3], out: Place) {
        let [u, v] = [b, c].map(|p| [0, 1, 2].map(|k| p[k] - a[k]));
        let normal = [(1, 2), (2, 0), (0, 1)].map(|(p, q)| u[p] * v[q] - u[q] * v[p]);
        let toward = (0..3).map(|k| normal[k] * out[k]).sum::<f64>();
        let corners = if toward < 0. { [b, a, c] } else { [a, b, c] };
        self.face(square, coat.into(), corners, None);
    }

    /// An upright sheet between two places, each with a lower and an upper height, seen from the side that
    /// `from` points to.
    fn wall(&mut self, square: Square, coat: impl Into<Coat>, ends: [(P, [f64; 2]); 2], from: P) {
        let coat = coat.into().side();
        let [(p, _), (q, _)] = ends;
        let behind = (q[1] - p[1]) * from[0] - (q[0] - p[0]) * from[1] < 0.;
        let [[a0, b0], [a1, b1]] =
            ends.map(|([east, north], heights)| heights.map(|up| [east, north, up]));
        for [p, q, r] in [[a0, a1, b0], [b0, a1, b1]] {
            let corners = if behind { [q, p, r] } else { [p, q, r] };
            self.face(square, coat, corners, None);
        }
    }

    fn patches(self) -> Vec<Patch> {
        let patch = |((object, square, paint), Sheet { mesh, .. })| Patch {
            object,
            square,
            paint,
            mesh,
        };
        self.sheets.into_iter().map(patch).collect()
    }
}

/// A cross-section: the left and the right edge, the height of either over the ground's line, the height of
/// that line, and how far along the stretch it stands.
#[derive(Clone, Copy, Debug)]
struct Section {
    at: [P; 2],
    up: [f64; 2],
    middle: P,
    base: f64,
    s: f64,
}
impl Section {
    /// The section so far on the way to another one.
    fn toward(&self, to: &Self, t: f64) -> Self {
        let mix = |a: f64, b: f64| between(a, b, t);
        Self {
            at: [0, 1].map(|k| midway(self.at[k], to.at[k], t)),
            up: [0, 1].map(|k| mix(self.up[k], to.up[k])),
            middle: midway(self.middle, to.middle, t),
            base: mix(self.base, to.base),
            s: mix(self.s, to.s),
        }
    }
    fn level(&self) -> f64 {
        (self.up[0] + self.up[1]) / 2.
    }
}

/// The cross-sections of a stretch, with what its two ends have beside them.
struct Strip {
    sections: Vec<Section>,
    /// Where an end begins as wide as the way before, the corners of its own width.
    core: [Option<[P; 2]>; 2],
    /// What lies between an end and the bent edge it meets: place and height over the ground's line.
    lip: [Vec<Place>; 2],
}

/// A face of a strip as a surface: its corners with the height over the ground's line and the height of
/// that, the edge it lies beside, and where its corners lie on the way.
type Facet = ([(P, f64, f64); 3], usize, [OnWay; 3]);

impl Strip {
    /// The triangles of the surface of the strip.
    fn facets(&self) -> Vec<Facet> {
        let n = self.sections.len();
        // the way's own width, where an end is wider than that
        let own = |k: usize| {
            let end = match k {
                0 => self.core[0],
                k if k + 1 == n => self.core[1],
                _ => None,
            };
            let section = &self.sections[k];
            let at = end.unwrap_or(section.at);
            [0, 1].map(|side| (at[side], section.up[side], section.base))
        };
        let mut out = vec![];
        for k in 0..n - 1 {
            let ([l0, r0], [l1, r1]) = (own(k), own(k + 1));
            let [s0, s1] = [k, k + 1].map(|k| self.sections[k].s);
            let on = [
                [[1., s0], [0., s0], [1., s1]],
                [[0., s0], [0., s1], [1., s1]],
            ];
            out.extend([([l0, r0, l1], k, on[0]), ([r0, r1, l1], k, on[1])]);
        }
        for (end, narrow, next, edge) in [(0, 0, 1, 0), (1, n - 1, n - 2, n - 2)] {
            let section = &self.sections[narrow];
            let corner = |side: usize| (section.at[side], section.up[side], section.base);
            if self.core[end].is_some() {
                for side in 0..2 {
                    let across = 1. - side as f64;
                    let on = [narrow, narrow, next].map(|k| [across, self.sections[k].s]);
                    out.push(([corner(side), own(narrow)[side], own(next)[side]], edge, on));
                }
            }
            let mut lip: Vec<_> = self.lip[end]
                .iter()
                .map(|[x, y, up]| ([*x, *y], *up, section.base))
                .collect();
            if end == 1 {
                lip.reverse();
            }
            lip.push(corner(1));
            if !self.lip[end].is_empty() {
                out.extend(
                    lip.windows(2)
                        .map(|pair| ([corner(0), pair[0], pair[1]], edge, [[0.1, section.s]; 3])),
                );
            }
        }
        out
    }

    /// What of it lies outside the stretches `covered`, each from its place on the left and on the right edge to another, as
    /// strips of their own that end along the edge of what covers it.
    fn uncovered(&self, covered: &[Covered]) -> Vec<Strip> {
        let last = self.sections.len() - 1;
        let [first, end] = [self.sections[0].s, self.sections[last].s];
        let at = |[l, r]: [f64; 2]| {
            let place = |s: f64| {
                let beyond = self.sections.iter().position(|own| own.s >= s);
                let n = beyond.unwrap_or(last).max(1);
                let (a, b) = (&self.sections[n - 1], &self.sections[n]);
                let t = if b.s > a.s {
                    (s - a.s) / (b.s - a.s)
                } else {
                    0.
                };
                a.toward(b, t.clamp(0., 1.))
            };
            let (left, right, middle) = (place(l), place(r), place((l + r) / 2.));
            Section {
                at: [left.at[0], right.at[1]],
                up: [
                    left.up[0] + left.base - middle.base,
                    right.up[1] + right.base - middle.base,
                ],
                s: (l + r) / 2.,
                ..middle
            }
        };
        let least = |ends: [f64; 2]| ends[0].min(ends[1]);
        let most = |ends: [f64; 2]| ends[0].max(ends[1]);
        let mut out = vec![];
        let mut put = |from: Option<[f64; 2]>, to: Option<[f64; 2]>| {
            let low = from.map_or(first - 1., most);
            let high = to.map_or(end + 1., least);
            if high - low <= 0.05 {
                return;
            }
            let inside = |own: &&Section| own.s > low + 1e-3 && own.s < high - 1e-3;
            let mut sections: Vec<Section> = from.map(at).into_iter().collect();
            sections.extend(self.sections.iter().filter(inside));
            sections.extend(to.map(at));
            if sections.len() > 1 {
                out.push(Strip {
                    sections,
                    core: [
                        self.core[0].filter(|_| from.is_none()),
                        self.core[1].filter(|_| to.is_none()),
                    ],
                    lip: [
                        if from.is_none() {
                            self.lip[0].clone()
                        } else {
                            vec![]
                        },
                        if to.is_none() {
                            self.lip[1].clone()
                        } else {
                            vec![]
                        },
                    ],
                });
            }
        };
        let mut from = None;
        for &[start, stop] in covered {
            if most(stop) <= first || least(start) >= end {
                continue;
            }
            if least(start) > first + 0.05 {
                put(from, Some(start));
            }
            from = Some(stop);
        }
        if from.is_none_or(|from| least(from) < end - 0.05) {
            put(from, None);
        }
        out
    }

    /// The direction of the way at an edge.
    fn along(&self, edge: usize) -> P {
        let [a, b] = [edge, edge + 1].map(|k| self.sections[k].middle);
        [b[0] - a[0], b[1] - a[1]]
    }

    fn square(&self, edge: usize) -> Square {
        let [a, b] = [edge, edge + 1].map(|k| self.sections[k].middle);
        square_of([(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.])
    }
}

/// A stretch with what draws it.
struct Body<'a> {
    sheets: &'a mut Sheets,
    strip: &'a Strip,
}
impl Body<'_> {
    /// A surface as wide as the stretch.
    fn floor(&mut self, coat: impl Into<Coat>, up: impl Fn(f64) -> f64, seen: Seen) {
        let coat = coat.into();
        for (corners, edge, on) in self.strip.facets() {
            let corners = corners.map(|([x, y], z, base)| [x, y, up(z) + base]);
            self.sheets
                .floor(self.strip.square(edge), coat, corners, Some(on), seen);
        }
    }

    /// An upright sheet along the left or the right edge between two heights, seen from outside or, `inward`,
    /// from the middle; but where another way comes in: `gaps`, from where to where along the stretch.
    fn wall(
        &mut self,
        coat: impl Into<Coat>,
        side: usize,
        inward: bool,
        heights: impl Fn(f64) -> [f64; 2],
        gaps: &[[f64; 2]],
    ) {
        let coat = coat.into();
        let sections = &self.strip.sections;
        let end = sections[sections.len() - 1].s;
        let mut gaps = gaps.to_vec();
        gaps.sort_by(|a, b| a[0].total_cmp(&b[0]));
        gaps.push([end, end]);
        let whole = gaps.len() == 1;
        let mut from = sections[0].s;
        for [a, b] in gaps {
            let to = a.min(end);
            if whole {
                for k in 0..sections.len() - 1 {
                    self.piece(
                        coat,
                        side,
                        inward,
                        &heights,
                        k,
                        [sections[k], sections[k + 1]],
                    );
                }
            } else if to - from > 0.02 {
                let inner = (0..sections.len())
                    .filter(|&k| sections[k].s > from + 1e-3 && sections[k].s < to - 1e-3)
                    .map(|k| (k, sections[k]));
                let mut at = vec![self.section_at(from)];
                at.extend(inner);
                let (last, until) = self.section_at(to);
                for (n, (k, own)) in at.iter().enumerate() {
                    let (_, next) = at.get(n + 1).copied().unwrap_or((last, until));
                    self.piece(coat, side, inward, &heights, *k, [*own, next]);
                }
            }
            from = from.max(b);
        }
    }

    /// The section at a place along the stretch, and the edge it lies on.
    fn section_at(&self, s: f64) -> (usize, Section) {
        let sections = &self.strip.sections;
        let n = sections
            .iter()
            .position(|own| own.s >= s)
            .unwrap_or(0)
            .max(1);
        let (a, b) = (&sections[n - 1], &sections[n]);
        let t = if b.s > a.s {
            (s - a.s) / (b.s - a.s)
        } else {
            0.
        };
        (n - 1, a.toward(b, t))
    }

    fn piece(
        &mut self,
        coat: Coat,
        side: usize,
        inward: bool,
        heights: &impl Fn(f64) -> [f64; 2],
        edge: usize,
        ends: [Section; 2],
    ) {
        let edge = edge.min(self.strip.sections.len() - 2);
        let [dx, dy] = self.strip.along(edge);
        // to the left, or to the right
        let from = if (side == 0) != inward {
            [-dy, dx]
        } else {
            [dy, -dx]
        };
        let ends = ends.map(|own| (own.at[side], heights(own.up[side]).map(|up| up + own.base)));
        self.sheets.wall(self.strip.square(edge), coat, ends, from);
    }

    /// An upright sheet across the way at its first or its last section, between two places of it, each with
    /// its height; seen from beyond the end or, `inward`, from the stretch.
    fn across(
        &mut self,
        coat: impl Into<Coat>,
        end: usize,
        inward: bool,
        places: [(P, f64); 2],
        heights: impl Fn(f64) -> [f64; 2],
    ) {
        let last = self.strip.sections.len() - 1;
        let (section, edge) = if end == 0 { (0, 0) } else { (last, last - 1) };
        let base = self.strip.sections[section].base;
        let along = self.strip.along(edge);
        let from = if (end == 1) != inward {
            along
        } else {
            along.map(|v| -v)
        };
        let ends = places.map(|(p, up)| (p, heights(up).map(|up| up + base)));
        self.sheets.wall(self.strip.square(edge), coat, ends, from);
    }

    /// The corners of an end with their heights.
    fn end(&self, end: usize) -> [(P, f64); 2] {
        let sections = &self.strip.sections;
        let own = &sections[if end == 0 { 0 } else { sections.len() - 1 }];
        [0, 1].map(|side| (own.at[side], own.up[side]))
    }
}

/// How thick decks are, of roads and rail and of light ways.
pub(crate) struct Thickness {
    pub deck: f64,
    pub light: f64,
}
impl Thickness {
    pub fn new(city: &City) -> Self {
        let heights = &city.header["settings"]["heights"];
        let read = |key: &str, other: f64| heights[key].as_f64().unwrap_or(other);
        Self {
            deck: read("deck_thickness_m", rules::DECK_THICKNESS_M),
            light: read("light_deck_thickness_m", rules::LIGHT_DECK_THICKNESS_M),
        }
    }
    fn of(&self, line: &Line) -> f64 {
        if line.way.light {
            self.light
        } else {
            self.deck
        }
    }
}

/// The four sides of a pier; its top lies at the deck and its foot on the ground. What hangs, a head or a beam, is seen from
/// beneath too, and a beam from above.
fn stand(pier: &Pier, sheets: &mut Sheets) {
    let [x, y] = pier.along;
    let corner = |along: f64, across: f64| {
        let (a, c) = (along * pier.size[0] / 2., across * pier.size[1] / 2.);
        [pier.at[0] + a * x - c * y, pier.at[1] + a * y + c * x]
    };
    let corners = [(1., 1.), (-1., 1.), (-1., -1.), (1., -1.)];
    let sides = [[-y, x], [-x, -y], [y, -x], [x, y]];
    for (k, out) in sides.into_iter().enumerate() {
        let ends = [corners[k], corners[(k + 1) % 4]];
        let ends = ends.map(|(a, c)| (corner(a, c), [pier.bottom, pier.top]));
        sheets.wall(square_of(pier.at), rules::PIER_COLOUR, ends, out);
    }
    let seen: &[(f64, f64)] = match pier.shape {
        Shape::Column => &[],
        Shape::Head => &[(pier.bottom, -1.)],
        Shape::Beam => &[(pier.bottom, -1.), (pier.top, 1.)],
    };
    for &(up, out) in seen {
        let [a, b, c, d] = corners.map(|(a, c)| {
            let [east, north] = corner(a, c);
            [east, north, up]
        });
        for face in [[a, b, c], [a, c, d]] {
            let square = square_of(pier.at);
            sheets.seen(square, rules::PIER_COLOUR, face, [0., 0., out]);
        }
    }
}

/// The two ends of a stretch as they are cut; none where one is square.
type Ends = [Option<Rc<Cut>>; 2];

/// How far a carriageway lies below the walks and rails of one deck with it.
fn sunk(line: &Line, state: &State) -> f64 {
    if state.joined != 0 && state.bridge && !line.way.light && !line.rail() {
        rules::SUNK_M
    } else {
        0.
    }
}

/// The cross-sections of a stretch `half` as wide on either side and `sunk` metres lower, cut at its ends. `miters`: of every vertex of its
/// part; `bases`: the ground's line under its own.
fn strip(
    net: &Net,
    part: usize,
    stretch: &Stretch,
    (half, sunk): (f64, f64),
    miters: &[P],
    bases: Option<&[f64]>,
    cuts: &Ends,
) -> Strip {
    let (from, to) = (stretch.from, stretch.to);
    let places = &net.places[from..=to];
    let along = measured(places);
    let ends = cuts.each_ref().map(Option::as_deref);
    // a line that is not cut has a cross-section at every vertex, at one that is there twice too
    let last = along.len() - 1;
    let stations: Vec<(usize, f64)> = match ends {
        [None, None] => (0..last).map(|k| (k, 0.)).chain([(last - 1, 1.)]).collect(),
        _ => along_line(&along, &stations(&along, ends)),
    };
    let miters = &miters[from - net.parts[part].first()..];
    let section = |(k, t): (usize, f64)| {
        let (a, b) = (places[k], places[k + 1]);
        let long = match along[k + 1] - along[k] {
            0. => 1.,
            long => long,
        };
        // a cross-section between two vertices is square to the way
        let out = match t {
            0. => miters[k],
            1. => miters[k + 1],
            _ => [-(b[1] - a[1]) / long, (b[0] - a[0]) / long],
        };
        let middle = midway(a, b, t);
        let side = |w: f64| [middle[0] + out[0] * w, middle[1] + out[1] * w];
        let up = between(net.heights[from + k], net.heights[from + k + 1], t) - sunk;
        Section {
            at: [side(half), side(-half)],
            up: [up; 2],
            middle,
            base: bases.map_or(0., |bases| between(bases[k], bases[k + 1], t)),
            s: between(along[k], along[k + 1], t),
        }
    };
    let mut out = Strip {
        sections: stations.into_iter().map(section).collect(),
        core: [None; 2],
        lip: [vec![], vec![]],
    };
    let long = along[last];
    for (end, cut) in ends.iter().enumerate() {
        if let Some(climb) = cut.and_then(|cut| cut.climb) {
            // the other end of a short piece stays where it is, or it would stand off what goes on there
            let room = long - ends[1 - end].map_or(0., |other| other.from);
            out.climb(end, long, climb, room);
        }
    }
    for (end, cut) in ends.iter().enumerate() {
        if let Some(cut) = cut {
            out.cut(end, long, cut);
        }
    }
    out
}

/// How a ramp is lifted where the land lies over it (`Strip::lift`): so far apart it is looked, on so many lines beside one
/// another up to so many half widths from its middle, so far over the land it lies then, so steeply it comes up to that,
/// how far its two ends stay, where it is cut for what it meets, and how steeply they let it.
const LIFT_STEP_M: f64 = 2.;
const LIFT_LINES: usize = 5;
const LIFT_OFF: f64 = 0.9;
const LIFT_OVER_M: f64 = 0.08;
const LIFT_GRADE: f64 = 0.1;
const LIFT_STAY_M: f64 = 4.;
const LIFT_END: f64 = 0.3;

impl Strip {
    /// Lifts a ramp to over the land it runs through: between the ground at its foot and the deck it leads to the data have a
    /// straight line, and the terrain an embankment or a wall that would cover it.
    fn lift(&mut self, net: &Net, stretch: &Stretch, bases: &[f64], half: f64, ground: &Ground) {
        // how far along, and how far the land there lies over the line
        let mut places: Vec<(f64, f64)> = vec![];
        let mut at = 0.;
        for (k, v) in (stretch.from..stretch.to).enumerate() {
            let (a, b) = (net.places[v], net.places[v + 1]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let long = crate::net::hypot(dx, dy);
            if long == 0. {
                continue;
            }
            let low = net.heights[v] + bases[k];
            let rise = net.heights[v + 1] + bases[k + 1] - low;
            let n = (long / LIFT_STEP_M).ceil();
            for i in usize::from(!places.is_empty())..=n as usize {
                let t = i as f64 / n;
                let (x, y) = (a[0] + t * dx, a[1] + t * dy);
                let land = (0..LIFT_LINES)
                    .map(|line| {
                        let across = 2. * line as f64 / (LIFT_LINES - 1) as f64 - 1.;
                        let off = LIFT_OFF * half * across / long;
                        ground.height_at([x - off * dy, y + off * dx])
                    })
                    .fold(f64::NEG_INFINITY, f64::max);
                places.push((at + t * long, (land + LIFT_OVER_M - low - t * rise).max(0.)));
            }
            at += long;
        }
        if places.iter().all(|&(_, over)| over <= LIFT_OVER_M) {
            return;
        }
        let lifts: Vec<f64> = (places.iter())
            .map(|&(s, _)| {
                // (no steeper within a step: what lies highest between two places is seen at one of them alone)
                let more = |&(other, over): &(f64, f64)| {
                    over - LIFT_GRADE * ((other - s).abs() - LIFT_STEP_M).max(0.)
                };
                let more = places.iter().map(more).fold(0., f64::max);
                let end = LIFT_END * (s.min(at - s) - LIFT_STAY_M);
                more.min(end).max(0.)
            })
            .collect();
        let lift_at = |s: f64| {
            let k = (1..places.len() - 1)
                .find(|&k| places[k].0 >= s)
                .unwrap_or(places.len() - 1);
            let (from, to) = (places[k - 1].0, places[k].0);
            between(
                lifts[k - 1],
                lifts[k],
                ((s - from) / (to - from)).clamp(0., 1.),
            )
        };
        let lifted = |k: usize| {
            lifts[k.saturating_sub(1)..(k + 2).min(lifts.len())]
                .iter()
                .any(|&l| l > 0.)
        };
        let mut sections: Vec<Section> = vec![];
        for (i, &q) in self.sections.iter().enumerate() {
            if let Some(p) = i.checked_sub(1).map(|i| self.sections[i]) {
                for (k, &(s, _)) in places.iter().enumerate() {
                    if s > p.s + 0.5 && s < q.s - 0.5 && lifted(k) {
                        sections.push(p.toward(&q, (s - p.s) / (q.s - p.s)));
                    }
                }
            }
            sections.push(q);
        }
        for own in &mut sections {
            let more = lift_at(own.s);
            own.up = own.up.map(|up| up + more);
        }
        self.sections = sections;
    }

    /// Lets a walk follow the surface of a crossing on a bridge: `drapes`: the way along the part and the heights of its edges there,
    /// `at`: how far along that the strip begins.
    fn drape(&mut self, drapes: &[Vec<[f64; 3]>], at: f64) {
        for places in drapes {
            let (first, last) = (places[0][0] - at, places[places.len() - 1][0] - at);
            // the sections the strip has, its ends among them
            for own in &mut self.sections {
                if own.s < first - 0.3 || own.s > last + 0.3 {
                    continue;
                }
                let mut i = 0;
                while i + 2 < places.len() && places[i + 1][0] - at < own.s {
                    i += 1;
                }
                let (p, q) = (places[i], places[i + 1]);
                let t = ((own.s - p[0] + at) / (q[0] - p[0])).clamp(0., 1.);
                own.up = [1, 2].map(|k| p[k] + t * (q[k] - p[k]) - own.base);
            }
            for [s, left, right] in places {
                let s = s - at;
                let n = self.sections.iter().position(|own| own.s >= s);
                let Some(n) = n.filter(|&n| n > 0 && self.sections[n].s - s >= 0.01) else {
                    continue;
                };
                let (p, q) = (&self.sections[n - 1], &self.sections[n]);
                let t = if q.s > p.s {
                    (s - p.s) / (q.s - p.s)
                } else {
                    0.
                };
                let mut own = p.toward(q, t);
                own.up = [left - own.base, right - own.base];
                own.s = s;
                self.sections.insert(n, own);
            }
        }
    }
}

/// Metres from an end of a stretch that is `long` to a place `s` metres along it.
fn away(end: usize, long: f64, s: f64) -> f64 {
    if end == 0 { s } else { long - s }
}

impl Strip {
    /// Leads an end from the height of what it meets to its own, within `room` metres.
    fn climb(&mut self, end: usize, long: f64, climb: Climb, room: f64) {
        let to = climb.to.min(room).max(climb.from + 0.01);
        for own in &mut self.sections {
            let part = (to - away(end, long, own.s)) / (to - climb.from);
            let more = climb.by * part.clamp(0., 1.);
            own.up = own.up.map(|up| up + more);
        }
    }

    /// Puts the corners of a cut end in their places.
    fn cut(&mut self, end: usize, long: f64, cut: &Cut) {
        let corners = cut.look(0);
        let point = if end == 0 { 0 } else { self.sections.len() - 1 };
        // the left corner as one sees it from the point is the right one along the line at its end
        let seen = |side: usize| if end == 0 { side } else { 1 - side };
        if !cut.keep {
            let own = &mut self.sections[point];
            own.at = [0, 1].map(|side| corners.at[seen(side)]);
            self.core[end] = corners.own.map(|own| [0, 1].map(|side| own[seen(side)]));
            if let Some(heights) = cut.heights {
                own.up = [0, 1].map(|side| heights[seen(side)] - own.base);
            }
            return;
        }
        // beside the nearer corner the other edge has not begun
        for (n, own) in self.sections.iter_mut().enumerate() {
            let s = away(end, long, own.s);
            for side in 0..2 {
                let to = seen(side);
                if (n != point || cut.begun) && s > corners.s[to] {
                    continue;
                }
                if cut.far == Some(to) && !corners.border.is_empty() {
                    let [x, y, z] = on_border(&corners.border, s);
                    (own.at[side], own.up[side]) = ([x, y], z - own.base);
                    continue;
                }
                own.at[side] = corners.at[to];
                if let Some(heights) = cut.heights {
                    own.up[side] = heights[to] - own.base;
                }
            }
        }
        if !cut.begun {
            let base = self.sections[point].base;
            let lip = corners.lip.iter().zip(&cut.lip);
            self.lip[end] = lip.map(|([x, y], z)| [*x, *y, z - base]).collect();
        }
    }
}

/// A cut as the stretch sees it that begins `by` metres farther on; none where the cut does not reach it.
fn shifted(cut: &Rc<Cut>, by: f64) -> Option<Rc<Cut>> {
    if by == 0. {
        return Some(cut.clone());
    }
    if !cut.keep || cut.clear <= by {
        return None;
    }
    let mut out = Cut::clone(cut);
    out.begun = cut.from < by;
    out.from = (cut.from - by).max(0.);
    out.clear -= by;
    for look in &mut out.looks {
        look.s = look.s.map(|s| s - by);
        look.leaves = look.leaves.map(|s| s - by);
        look.border.iter_mut().for_each(|place| place[0] -= by);
    }
    if let Some(climb) = &mut out.climb {
        climb.from -= by;
        climb.to -= by;
    }
    if let Some(stops) = &mut out.stops {
        stops.iter_mut().for_each(|s| *s -= by);
    }
    Some(Rc::new(out))
}

/// How a stretch off the ground is cut at its two ends: by what its line meets there or a little farther on, or
/// where it goes on from a wider one; none where nothing of it is left.
fn cuts(
    net: &Net,
    joints: &mut Joints,
    line: usize,
    part: usize,
    stretch: &Stretch,
) -> Option<Ends> {
    let own = &net.parts[part];
    let long = net.length(stretch.from, stretch.to);
    let mut out = [None, None];
    for (end, (v, last)) in [(stretch.from, own.first()), (stretch.to, own.last())]
        .into_iter()
        .enumerate()
    {
        let back = end == 1;
        let mut at = v;
        while at != last && !joints.broken_at(at) {
            at = if back { at + 1 } else { at - 1 };
        }
        let cut = if at == last && own.cut(end) {
            None
        } else {
            joints.cut(at, back)
        };
        out[end] = if at == v {
            cut
        } else {
            let by = net.length(at.min(v), at.max(v));
            let reaches = cut.filter(|cut| cut.keep).and_then(|cut| shifted(&cut, by));
            let before = &net.edges[if back { v } else { v - 1 }];
            reaches.or_else(|| {
                let inner =
                    (!before.hidden()).then(|| joints.inner(line, v, back, 0.45 * long, true));
                inner.flatten().map(Rc::new)
            })
        };
    }
    let gone = |cut: &Option<Rc<Cut>>| {
        cut.as_ref()
            .is_some_and(|cut| cut.keep && cut.from > long - 0.05)
    };
    (!out.iter().any(gone)).then_some(out)
}

/// Where the left and the right edge of a stretch are left out: from where to where in metres along it.
type Gaps = [Vec<[f64; 2]>; 2];

/// A stretch of a strip that lies beneath another way: where it begins on the left and on the right edge, and where it ends.
type Covered = [[f64; 2]; 2];

/// Where both edges of a line lie beneath another, of the stretches of either.
fn beneath([left, right]: &Gaps) -> Vec<Covered> {
    let mut out = vec![];
    for [a, b] in left {
        for [c, d] in right {
            if b.min(*d) - a.max(*c) > 0.05 {
                out.push([[*a, *c], [*b, *d]]);
            }
        }
    }
    out.sort_by(|p, q| p[0][0].total_cmp(&q[0][0]));
    out
}

/// What the stretches of an edge leave of it, before the first and after the last too.
fn outside(stretches: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut stretches = stretches.to_vec();
    stretches.sort_by(|a, b| a[0].total_cmp(&b[0]));
    let mut from = f64::NEG_INFINITY;
    let mut out = vec![];
    for [a, b] in stretches {
        if a > from {
            out.push([from, a]);
        }
        from = from.max(b);
    }
    out.push([from, f64::INFINITY]);
    out
}

/// Where the edges of a stretch have not begun, since its ends are cut along those of others: on the left and on
/// the right, from where to where along it.
fn unbegun(cuts: &Ends, long: f64) -> Gaps {
    let mut out = [vec![], vec![]];
    for (end, cut) in cuts.iter().enumerate() {
        let Some(cut) = cut.as_ref().filter(|cut| cut.keep) else {
            continue;
        };
        for (side, out) in out.iter_mut().enumerate() {
            let s = cut.look(0).leaves[if end == 0 { side } else { 1 - side }];
            if s > 0. {
                out.push(if end == 0 { [0., s] } else { [long - s, long] });
            }
        }
    }
    out
}

/// Where the drawn ground bends on the way from one place to another, as parts of that way from 0 to
/// 1: on the lines of its squares and on their diagonals. Its grid: the step and the first point.
fn over_ground(a: P, b: P, (step, corner): (f64, P)) -> Vec<f64> {
    let places = [a, b].map(|p| {
        let (x, y) = ((p[0] - corner[0]) / step, (p[1] - corner[1]) / step);
        [x, y, x - y]
    });
    let mut cuts = vec![0., 1.];
    let [a, b] = places;
    for (from, to) in a.into_iter().zip(b) {
        let mut line = from.min(to).floor() + 1.;
        while line < from.max(to) {
            cuts.push((line - from) / (to - from));
            line += 1.;
        }
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    cuts
}

/// How far from a cross-section under the ground to one over it a trench is open: up to where its floor is no
/// lower than the drawn ground at either edge.
fn open_to(a: &Section, b: &Section, ground: &Ground) -> f64 {
    let level = a.level() / (a.level() - b.level());
    let Some((step, corner, _)) = ground.grid() else {
        return level;
    };
    let step = step / ground.parts() as f64;
    let over = |t: f64| {
        [0, 1].map(|k| {
            let at = midway(a.at[k], b.at[k], t);
            between(a.up[k] + a.base, b.up[k] + b.base, t) - ground.height_at(at)
        })
    };
    let mut cuts = vec![level, 1.];
    for k in 0..2 {
        let bends = over_ground(a.at[k], b.at[k], (step, corner));
        cuts.extend(bends.into_iter().filter(|t| *t > level));
    }
    cuts.sort_by(f64::total_cmp);
    for pair in cuts.windows(2) {
        let (from, to) = (over(pair[0]), over(pair[1]));
        // where both have come up: the later of the two places
        let up = (0..2).try_fold(pair[0], |t, k| match (from[k] >= 0., to[k] >= 0.) {
            (true, _) => Some(t),
            (_, true) => {
                let part = from[k] / (from[k] - to[k]);
                Some(t.max(pair[0] + (pair[1] - pair[0]) * part))
            }
            _ => None,
        });
        if let Some(t) = up.filter(|&t| over(t).iter().all(|&v| v > -1e-6)) {
            return t;
        }
    }
    1.
}

/// The parts of the way between two cross-sections where the floor is lower than the drawn ground at either edge: a
/// line that is under its own level may still pass high over a bank that falls away. The whole way on a flat map.
fn under_ground(a: &Section, b: &Section, ground: &Ground) -> Vec<[f64; 2]> {
    let Some((step, corner, _)) = ground.grid() else {
        return vec![[0., 1.]];
    };
    let step = step / ground.parts() as f64;
    let over = |k: usize, t: f64| {
        let floor = between(a.up[k] + a.base, b.up[k] + b.base, t);
        floor - ground.height_at(midway(a.at[k], b.at[k], t))
    };
    let mut cuts = vec![];
    for k in 0..2 {
        let bends = over_ground(a.at[k], b.at[k], (step, corner));
        for pair in bends.windows(2) {
            let [from, to] = [pair[0], pair[1]].map(|t| over(k, t));
            if (from < 0.) != (to < 0.) {
                cuts.push(pair[0] + (pair[1] - pair[0]) * (from / (from - to)));
            }
        }
        cuts.extend(bends);
    }
    cuts.sort_by(f64::total_cmp);
    let mut out: Vec<[f64; 2]> = vec![];
    for pair in cuts.windows(2).filter(|pair| pair[1] - pair[0] > 1e-6) {
        let middle = (pair[0] + pair[1]) / 2.;
        if (0..2).all(|k| over(k, middle) > -1e-6) {
            continue;
        }
        match out.last_mut() {
            Some(last) if pair[0] - last[1] < 1e-6 => last[1] = pair[1],
            _ => out.push([pair[0], pair[1]]),
        }
    }
    if let Some(last) = out.last_mut().filter(|last| last[1] > 1. - 1e-6) {
        last[1] = 1.;
    }
    if let Some(first) = out.first_mut().filter(|first| first[0] < 1e-6) {
        first[0] = 0.;
    }
    out
}

/// The openings of a trench in the ground, a piece between two cross-sections, on terrain with the heights of
/// the upper rim and of the floor. Where the floor is over the ground, that goes on under it.
fn open(strip: &Strip, ground: &Ground, object: Object, out: &mut Openings) {
    let n = strip.sections.len();
    let mut put = |(ring, heights): (Vec<P>, Vec<[f64; 2]>)| {
        let [rims, floors] = [0, 1].map(|k| {
            if ground.flat() {
                vec![]
            } else {
                heights.iter().map(|h| h[k]).collect()
            }
        });
        out.push(Opening {
            object,
            ring,
            rims,
            floors,
        });
    };
    let corner = |own: &Section, side: usize| (own.at[side], [own.base, own.up[side] + own.base]);
    for (k, pair) in strip.sections.windows(2).enumerate() {
        let (mut a, mut b) = (pair[0], pair[1]);
        for (end, own) in [(0, &mut a), (1, &mut b)] {
            if let Some(core) =
                strip.core[end].filter(|_| k + end == if end == 0 { 0 } else { n - 1 })
            {
                own.at = core;
            }
        }
        // a trench that comes up over the ground before its end is open no farther
        if a.level() > 0. && b.level() > 0. {
            continue;
        }
        if b.level() > 0. {
            b = a.toward(&b, open_to(&a, &b, ground));
        } else if a.level() > 0. {
            a = b.toward(&a, open_to(&b, &a, ground));
        }
        for [from, to] in under_ground(&a, &b, ground) {
            let from = if from > 0. { a.toward(&b, from) } else { a };
            let to = if to < 1. { a.toward(&b, to) } else { b };
            let side = |k: usize| [corner(&from, k), corner(&to, k)];
            lines::between(side(0), side(1))
                .into_iter()
                .for_each(&mut put);
        }
    }
    // the wedges and what lies between an end and the edge it meets
    for (corners, ..) in strip.facets().into_iter().skip(2 * (n - 1)) {
        if corners.iter().all(|(_, up, _)| *up <= 0.) {
            let corners = corners.map(|(p, up, base)| (p, [base, up + base]));
            lines::triangle(corners).into_iter().for_each(&mut put);
        }
    }
}

/// Draws the lines of a map off the ground.
struct Drawer<'a> {
    net: &'a Net,
    ground: &'a Ground,
    joints: Joints<'a>,
    thickness: Thickness,
    sheets: Sheets,
    openings: Openings,
    decks: Vec<piers::Deck>,
    floors: Floors,
}

impl Drawer<'_> {
    /// The surfaces of the crossings up on bridges, in the colour of their widest road, and the floor between their walks in that
    /// of these. The piers of other decks keep off their outlines as off a track beneath them.
    fn floor(&mut self, city: &City) {
        let thick = self.thickness.deck;
        for (
            index,
            Laid {
                line,
                paved,
                surface,
            },
        ) in std::mem::take(&mut self.floors.laid)
            .into_iter()
            .enumerate()
        {
            self.sheets.object = city.object(Object::Generated("crossing", index));
            self.sheets.bearer = Bearer::Road;
            let way = if paved {
                rules::way_of(1, rules::FOOTWAY)
            } else {
                self.net.lines[line].way
            };
            let plain = Paint {
                colour: rules::bridge_tint(way.colour),
                ..Paint::default()
            };
            let top = Coat::Way(self.sheets.dress.crossing(&way, plain), 0.);
            let place = |n: usize, by: f64| -> Place {
                let [x, y, up] = surface.places[n];
                [x, y, up + by]
            };
            for corners in &surface.index {
                let square = square_of([place(corners[0], 0.)[0], place(corners[0], 0.)[1]]);
                let sheets = &mut self.sheets;
                sheets.floor(
                    square,
                    top,
                    corners.map(|n| place(n, 0.)),
                    None,
                    Seen::Above,
                );
                let under = corners.map(|n| place(n, -thick));
                sheets.floor(square, rules::CONCRETE, under, None, Seen::Below);
            }
            for (line, bare) in &surface.sides {
                self.decks.push(piers::Deck {
                    ramp: true,
                    covered: false,
                    places: line
                        .iter()
                        .map(|&n| [place(n, 0.)[0], place(n, 0.)[1]])
                        .collect(),
                    tops: line.iter().map(|&n| place(n, -OUTLINE_LOW_M)[2]).collect(),
                    thick,
                    half: OUTLINE_M,
                    lanes: 0.,
                    rail: true,
                    light: false,
                    bare: [0.; 2],
                    structure: 0,
                });
                for (ends, _) in line.windows(2).zip(bare).filter(|(_, bare)| **bare) {
                    let [a, b] = [ends[0], ends[1]].map(|n| place(n, 0.));
                    let square = square_of([a[0], a[1]]);
                    let from = [b[1] - a[1], a[0] - b[0]];
                    for (colour, low, high) in [
                        (rules::CONCRETE, -thick, 0.),
                        (rules::PARAPET, 0., rules::PARAPET_M),
                    ] {
                        let ends = [a, b].map(|p| ([p[0], p[1]], [p[2] + low, p[2] + high]));
                        self.sheets.wall(square, colour, ends, from);
                    }
                }
            }
        }
    }

    fn part(&mut self, line: usize, part: usize) {
        let net = self.net;
        let own = &net.lines[line];
        let rail = own.rail();
        let joints = &self.joints;
        let stretches = stretches(net, part, |v| !rail && joints.broken_at(v));
        let mut laid = None;
        let mut mouths = None;
        let mut within = None;
        for (number, stretch) in stretches.iter().enumerate() {
            if stretch.state.tunnel && !rail && !own.way.light {
                self.tunnel(own, stretch);
            }
            if stretch.state.hidden() || stretch.mode == Mode::Ground {
                continue;
            }
            // railways are drawn line by line
            let cuts = if rail {
                Some([None, None])
            } else {
                cuts(net, &mut self.joints, line, part, stretch)
            };
            let Some(mut cuts) = cuts else {
                continue;
            };
            // an end in place of which the surface of a crossing lies has no corners cut for what it meets
            let long = net.length(stretch.from, stretch.to);
            let at = net.length(net.parts[part].vertices.start, stretch.from);
            let hidden: Vec<[f64; 2]> = if rail || !stretch.state.bridge {
                vec![]
            } else {
                let own = self.floors.hidden(part).iter();
                own.map(|span| span.map(|s| s - at)).collect()
            };
            for (cut, s) in cuts.iter_mut().zip([0., long]) {
                if hidden.iter().any(|[p, q]| s > p - 0.01 && s < q + 0.01) {
                    *cut = None;
                }
            }
            let vertices = &net.parts[part].vertices;
            let (miters, bases) = laid.get_or_insert_with(|| {
                (
                    miters(&net.places[vertices.clone()]),
                    self.joints.base(line),
                )
            });
            let first = own.vertices.start;
            let bases = bases
                .as_deref()
                .map(|bases| &bases[stretch.from - first..=stretch.to - first]);
            let mut strip = strip(
                net,
                part,
                stretch,
                (own.half(&stretch.state), sunk(own, &stretch.state)),
                miters,
                bases,
                &cuts,
            );
            let ramp = stretch.mode == Mode::Raised && !stretch.state.bridge && !rail;
            if let Some(bases) = bases.filter(|_| ramp) {
                strip.lift(net, stretch, bases, own.half(&stretch.state), self.ground);
            }
            if own.way.light && stretch.state.bridge {
                strip.drape(self.floors.drapes(part), at);
            }
            let mut none = unbegun(&cuts, long);
            let hidden: Vec<[f64; 2]> = (hidden.into_iter())
                .filter(|[p, q]| *q > 0. && *p < long)
                .collect();
            none.iter_mut().for_each(|none| none.extend(&hidden));
            // where its edges are open for others that come in
            let mut gaps = none.clone();
            // and where a parapet would stand within a deck that meets this one
            let mut inner = Gaps::default();
            // and where a walk lies in a road or in tracks, which are drawn over it as on the ground
            let mut covered = vec![];
            if !rail && (stretch.mode == Mode::Sunken || stretch.state.bridge) {
                let mouths = mouths.get_or_insert_with(|| self.joints.mouths(line, part));
                for (gaps, mouths) in gaps.iter_mut().zip(mouths) {
                    gaps.extend(mouths.iter().map(|mouth| mouth.map(|s| s - at)));
                }
                if stretch.state.bridge {
                    let within = within.get_or_insert_with(|| {
                        let mut within = self.joints.within(line, part);
                        for (edges, open) in within.edges.iter_mut().zip(self.floors.open(part)) {
                            edges.extend(open);
                        }
                        within
                    });
                    let to = at + long;
                    for (inner, within) in inner.iter_mut().zip(&within.edges) {
                        let own = within.iter().filter(|[p, q]| *q > at && *p < to);
                        inner.extend(own.map(|gap| gap.map(|s| s - at)));
                    }
                    if own.way.light {
                        let from = |ends: [f64; 2]| ends.map(|s| s - at);
                        covered = beneath(&within.under);
                        covered.iter_mut().for_each(|own| *own = own.map(from));
                    }
                    if !hidden.is_empty() {
                        let apart = |[a, b]: &Covered| {
                            let (from, to) = (a[0].min(a[1]), b[0].max(b[1]));
                            !hidden.iter().any(|[p, q]| from < q + 1. && to > p - 1.)
                        };
                        covered.retain(apart);
                        covered.extend(hidden.iter().map(|[p, q]| [[*p; 2], [*q; 2]]));
                        covered.sort_by(|p, q| p[0][0].total_cmp(&q[0][0]));
                    }
                }
            }
            if stretch.mode == Mode::Raised {
                self.raised(
                    own,
                    stretch,
                    &strip,
                    &cuts,
                    (&none, &gaps, &inner, &covered),
                    bases.is_some(),
                );
                self.pier_deck(own, stretch, bases, &cuts);
            } else {
                let beside = [
                    number.checked_sub(1).map(|n| &stretches[n]),
                    stretches.get(number + 1),
                ];
                self.sunken(own, part, stretch, beside, &strip, &cuts, &gaps);
                self.pier_deck(own, stretch, bases, &cuts);
            }
        }
    }

    /// What a stretch is painted with, from above; `deck`: as a bridge.
    fn surface(&self, line: &Line, stretch: &Stretch, deck: bool) -> Coat {
        let colour = if deck {
            rules::bridge_tint(line.way.colour)
        } else {
            line.way.colour
        };
        let plain = Paint {
            colour,
            ..Paint::default()
        };
        let half = line.half(&stretch.state);
        let dress = &self.sheets.dress;
        let paint = dress.way(&line.way, line.rail(), line.oneway, half, plain);
        Coat::Way(paint, 2. * half)
    }

    /// A deck, open below or on sides down to the ground.
    fn raised(
        &mut self,
        line: &Line,
        stretch: &Stretch,
        strip: &Strip,
        cuts: &Ends,
        (none, gaps, inner, covered): (&Gaps, &Gaps, &Gaps, &[Covered]),
        on_ground: bool,
    ) {
        let bridge = stretch.state.bridge;
        let seen = if covered.is_empty() {
            vec![]
        } else {
            strip.uncovered(covered)
        };
        let seen: Vec<&Strip> = if covered.is_empty() {
            vec![strip]
        } else {
            seen.iter().collect()
        };
        let covered_on = |side: usize| covered.iter().map(move |[p, q]| [p[side], q[side]]);
        let top = self.surface(line, stretch, bridge);
        // a walk lies on what it crosses in one plane, and tracks over the surface of a crossing
        let over = match line.way.name {
            _ if !bridge => 0.,
            _ if line.way.light => rules::WALK_M,
            "tram" | "light_rail" => rules::RAIL_M,
            _ => 0.,
        };
        for strip in &seen {
            let sheets = &mut self.sheets;
            Body { sheets, strip }.floor(top, |up| up + over, Seen::Above);
        }
        let mut body = Body {
            sheets: &mut self.sheets,
            strip,
        };
        // a deck has an underside; a ramp of a road or rail stands on sides down to the ground, that of a
        // light way is a thin deck, open below
        let slab = bridge || line.way.light;
        let thick = self.thickness.of(line);
        // over the ground of a terrain a deck has its slab wherever it hangs, and in the ground nobody sees it
        let bottom = |up: f64| match (slab, bridge && on_ground) {
            (true, true) => up - thick,
            (true, false) => (up - thick).max(0.),
            _ => 0.,
        };
        for (side, (none, inner)) in none.iter().zip(inner).enumerate() {
            let flank = |up: f64| [bottom(up), up + over];
            let gaps = [none.as_slice(), inner.as_slice()].concat();
            body.wall(rules::CONCRETE, side, false, flank, &gaps);
            // within another deck only a step of some centimetres shows of it: a line of concrete there would blink
            if !inner.is_empty() {
                let mut gaps = [none.as_slice(), &outside(inner)].concat();
                gaps.extend(covered_on(side));
                body.wall(top, side, false, flank, &gaps);
            }
        }
        if slab {
            for strip in &seen {
                let sheets = &mut *body.sheets;
                Body { sheets, strip }.floor(rules::CONCRETE, bottom, Seen::Below);
            }
        }
        // the tracks of a viaduct are lines side by side: no parapet between them
        let railed = bridge && !line.rail();
        for (end, cut) in cuts.iter().enumerate() {
            let Some(cut) = cut.as_ref().filter(|cut| !cut.begun) else {
                continue;
            };
            // closed as far as nothing goes on from it
            let under = match cut.cover {
                Some(Cover::Light) => self.thickness.light,
                Some(Cover::Slab) => self.thickness.deck,
                _ => 0.,
            };
            let places = body.end(end);
            if cut.closed || under > 0. {
                let face = |up: f64| {
                    let top = if cut.closed {
                        up
                    } else {
                        (up - under).max(bottom(up))
                    };
                    [bottom(up), top]
                };
                if places
                    .iter()
                    .any(|(_, up)| face(*up)[1] - face(*up)[0] >= 0.01)
                {
                    body.across(rules::CONCRETE, end, false, places, face);
                }
            }
            // a wide deck that goes on narrow is closed on either side of the narrow one
            if let Some(narrow) = cut.look(0).narrow {
                let colour = if railed {
                    rules::PARAPET
                } else {
                    rules::CONCRETE
                };
                let over = if railed { rules::PARAPET_M } else { 0. };
                for (side, (p, up)) in places.into_iter().enumerate() {
                    let q = narrow[if end == 0 { side } else { 1 - side }];
                    body.across(colour, end, false, [(p, up), (q, up)], |up| {
                        [bottom(up), up + over]
                    });
                }
            }
        }
        if railed {
            for (side, gaps) in gaps.iter().enumerate() {
                // where the deck goes on beyond the edge a kerb stands, and beside what lies higher nothing
                let bit = 1 << side;
                if stretch.state.joined & (4 * bit) != 0 {
                    continue;
                }
                if stretch.state.joined & bit != 0 {
                    let kerb = |up: f64| [up, up + rules::KERB_M];
                    let gaps: Vec<_> = gaps.iter().copied().chain(covered_on(side)).collect();
                    body.wall(rules::PARAPET, side, false, kerb, &gaps);
                } else {
                    let rail = |up: f64| [up, up + rules::PARAPET_M];
                    let gaps = [gaps.as_slice(), inner[side].as_slice()].concat();
                    body.wall(rules::PARAPET, side, false, rail, &gaps);
                }
            }
        }
    }

    /// A trench with its walls and what ends it. `beside`: the stretches of its line before and after it.
    #[expect(
        clippy::too_many_arguments,
        reason = "all of it is of this one stretch"
    )]
    fn sunken(
        &mut self,
        line: &Line,
        part: usize,
        stretch: &Stretch,
        beside: [Option<&Stretch>; 2],
        strip: &Strip,
        cuts: &Ends,
        gaps: &Gaps,
    ) {
        let net = self.net;
        let top = self.surface(line, stretch, false);
        let mut body = Body {
            sheets: &mut self.sheets,
            strip,
        };
        body.floor(top, |up| up, Seen::Above);
        for (side, gaps) in gaps.iter().enumerate() {
            body.wall(rules::TRENCH, side, true, |up| [up.min(0.), 0.], gaps);
        }
        open(strip, self.ground, body.sheets.object, &mut self.openings);
        let own = &net.parts[part];
        let ends = [(stretch.from, own.first()), (stretch.to, own.last())];
        for (end, (v, last)) in ends.into_iter().enumerate() {
            let places = body.end(end);
            let wall = |up: f64| [up, 0.];
            // a dark portal where a tunnel goes on, inside the line or beyond its end
            let goes_on = match beside[end].filter(|_| v != last) {
                Some(next) => next.state.tunnel,
                None => own.open[end] && (line.rail() || self.joints.only_tunnel(v)),
            };
            if goes_on && net.heights[v] < -0.05 {
                body.across(rules::PORTAL, end, true, [places[1], places[0]], wall);
                continue;
            }
            // the viewer leaves the trench open here and paints what is seen through it; in a file a wall
            // ends it, as far as no trench goes on
            let [(l, low), (r, high)] = places;
            if low.max(high) >= 0. {
                continue;
            }
            let half = line.half(&stretch.state);
            let narrow = if v == last {
                match &cuts[end] {
                    // another line goes on, as wide or narrower
                    Some(cut) => match cut.look(0).narrow {
                        Some(narrow) if end == 1 => [narrow[1], narrow[0]],
                        Some(narrow) => narrow,
                        None => continue,
                    },
                    None if !line.rail() && !self.joints.only_tunnel(v) => continue,
                    None => [midway(l, r, 0.5); 2],
                }
            } else {
                let next =
                    beside[end].filter(|next| next.mode == Mode::Sunken && !next.state.hidden());
                let part = next.map_or(0., |next| line.half(&next.state)) / half;
                if part >= 1. {
                    continue;
                }
                let middle = midway(l, r, 0.5);
                [midway(middle, l, part), midway(middle, r, part)]
            };
            body.across(rules::TRENCH, end, true, [(l, low), (narrow[0], low)], wall);
            body.across(
                rules::TRENCH,
                end,
                true,
                [(narrow[1], high), (r, high)],
                wall,
            );
        }
    }

    /// What the piers of a bridge deck are placed by; what is no bridge has none and keeps those of others off.
    fn pier_deck(&mut self, line: &Line, stretch: &Stretch, bases: Option<&[f64]>, cuts: &Ends) {
        let net = self.net;
        let bare = cuts.each_ref().map(|cut| {
            let own = cut.as_ref().filter(|cut| cut.keep).map(|cut| cut.look(0).s);
            own.map_or(0., |[l, r]| ((l + r) / 2.).max(0.))
        });
        let vertices = stretch.from..=stretch.to;
        let sunk = sunk(line, &stretch.state);
        let base = |v: usize| bases.map_or(0., |bases| bases[v - stretch.from]);
        self.decks.push(piers::Deck {
            ramp: !(stretch.state.bridge && stretch.mode == Mode::Raised),
            covered: false,
            places: net.places[vertices.clone()].to_vec(),
            tops: vertices.map(|v| net.heights[v] - sunk + base(v)).collect(),
            thick: self.thickness.of(line),
            half: line.half(&stretch.state),
            lanes: line.half(&State::default()).min(line.half(&stretch.state)),
            rail: line.rail(),
            light: line.way.light,
            bare,
            structure: stretch.state.structure,
        });
    }

    /// Where a road is a tunnel, which a row of frames may go on above.
    fn tunnel(&mut self, line: &Line, stretch: &Stretch) {
        let vertices = stretch.from..=stretch.to;
        let half = line.half(&stretch.state);
        self.decks.push(piers::Deck {
            ramp: true,
            covered: true,
            places: self.net.places[vertices.clone()].to_vec(),
            tops: self.net.heights[vertices].to_vec(),
            thick: self.thickness.of(line),
            half,
            lanes: half,
            rail: false,
            light: false,
            bare: [0.; 2],
            structure: 0,
        });
    }
}

/// Why nothing of a line is drawn; none where something is.
fn left_out(net: &Net, line: &Line) -> Option<&'static str> {
    let edges = net.parts[line.parts.clone()].iter();
    let mut edges = edges.flat_map(|part| part.vertices.start..part.vertices.end.saturating_sub(1));
    let mut states = edges.by_ref().map(|edge| &net.edges[edge]);
    let all: Vec<_> = states.by_ref().collect();
    if all.iter().any(|state| !state.hidden()) {
        return None;
    }
    Some(if all.iter().any(|state| state.tunnel) {
        "in a tunnel"
    } else if all.is_empty() {
        "without length"
    } else {
        "indoors or covered"
    })
}

/// The decks, ramps, trenches and piers, and the openings of the trenches in the ground. The counts are
/// those of the whole layer, its ribbons on the ground included.
pub fn layers(
    city: &City,
    roads: &Roads,
    ground: &Ground,
    cancel: &Cancel,
) -> Result<(Vec<Layer>, Openings)> {
    let mut layer = Layer {
        name: "segments",
        ..Layer::default()
    };
    let net = &roads.net;
    let on = (!ground.flat()).then_some(ground);
    let mut joints = Joints::new(net, &roads.table, &[Look::Stated], on, Only::Standing);
    if on.is_some() {
        joints.hang();
    }
    let crossings = Crossings::new(roads);
    let floors = Floors::new(net, &roads.table.points, &crossings, |line| {
        joints.base_alone(line)
    });
    let mut drawer = Drawer {
        net,
        ground,
        joints,
        floors,
        thickness: Thickness::new(city),
        sheets: Sheets {
            dress: *ground.dress(),
            ..Sheets::default()
        },
        openings: vec![],
        decks: vec![],
    };
    for (number, line) in net.lines.iter().enumerate() {
        cancel.check()?;
        match left_out(net, line) {
            None => layer.drawn += 1,
            Some(reason) => *layer.left_out.entry(reason).or_default() += 1,
        }
        if !line.flat {
            drawer.sheets.object = city.object(Object::Row(line.number));
            drawer.sheets.bearer = Bearer::of(&line.way, line.rail());
            for part in line.parts.clone() {
                drawer.part(number, part);
            }
        }
    }
    drawer.floor(city);
    let Drawer {
        mut sheets,
        openings,
        decks,
        ..
    } = drawer;
    sheets.bearer = Bearer::Road;
    if !decks.is_empty() {
        let ways = Clearance::new(lines::pieces(net, piers::CLEAR_M), 50.);
        let ribbons = lines::pieces(net, 0.);
        let boxes = decks.iter().flat_map(|deck| {
            deck.places.windows(2).map(|ends| {
                [
                    (f64::min as fn(f64, f64) -> f64, -piers::AROUND_M),
                    (f64::max, piers::AROUND_M),
                ]
                .map(|(f, more)| [0, 1].map(|k| f(ends[0][k], ends[1][k]) + more))
            })
        });
        let supports = city
            .layer("road_points")
            .filter(|row| row.kind >= rules::SUPPORT_KIND);
        let supports: Vec<P> = supports
            .flat_map(|row| row.points().next())
            .map(|q| city.at(q))
            .collect();
        let (piers, bodies) = piers::piers(
            &decks,
            &Around {
                ways: &ways,
                ribbons: &ribbons,
                ground,
                water: Areas::water(city).as_ref(),
                houses: Areas::houses(city, boxes, &roads.openings.halls).as_ref(),
                supports: &supports,
            },
        );
        for (index, pier) in piers.into_iter().enumerate() {
            sheets.object = city.object(Object::Generated("pier", index));
            stand(&pier, &mut sheets);
        }
        for face in bodies {
            sheets.object = city.object(Object::Generated("arch", face.bridge));
            sheets.seen(square_of(face.at), rules::CONCRETE, face.corners, face.out);
        }
    }
    for (index, mouth) in roads.openings.mouths.iter().enumerate() {
        sheets.object = city.object(Object::Generated("portal", index));
        // from the lowest ground on, so that nothing shows beneath it
        let ground = mouth.line.iter().map(|p| ground.height_at(*p));
        let foot = mouth.foot + ground.fold(f64::INFINITY, f64::min);
        let from = mouth.into.map(|v| -v);
        for ends in mouth.line.windows(2) {
            let ends = [ends[0], ends[1]];
            let middle = midway(ends[0], ends[1], 0.5);
            let ends = ends.map(|p| (p, [foot, foot + mouth.high]));
            sheets.wall(square_of(middle), rules::PORTAL, ends, from);
        }
    }
    layer.patches = sheets.patches();
    Ok((vec![layer], openings))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_trench_that_comes_up_is_open_no_farther() {
        // 6 m under the ground at 0 m, on it at 60 m, and a last piece of 1 m wholly over it
        let section = |s: f64, up: f64| Section {
            at: [[s, 7.], [s, -7.]],
            up: [up; 2],
            middle: [s, 0.],
            base: 0.,
            s,
        };
        let strip = Strip {
            sections: vec![section(0., -6.), section(100., 4.), section(101., 4.01)],
            core: [None; 2],
            lip: [vec![], vec![]],
        };
        let mut openings = vec![];
        open(&strip, &Ground::over(None), Object::Square, &mut openings);
        let ends = openings.iter().flat_map(|o| &o.ring).map(|p| p[0]);
        let [from, to] = ends.fold([f64::MAX, f64::MIN], |[a, b], x| [a.min(x), b.max(x)]);
        assert!(
            from.abs() < 1e-9 && (to - 60.).abs() < 1e-9,
            "{from} to {to}"
        );
    }
}
