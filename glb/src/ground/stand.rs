//! The pieces of a square as meshes at their heights.
//!
//! What lies on the ground stands on its mesh; a road of a map on terrain lies level across, at the
//! heights its corners give. Where a road's edge is less than `rules::LEVEL_FACE_M` from what
//! lies beside it, that is put at the road's height; every other step between two pieces is closed
//! by an upright strip, so that the surface has no gap seen from the side either.
use super::{
    Corner, Look, Outline, PER_M, SIZE,
    cut::{APART, Cut, Edge, Kind, NONE, P},
};
use crate::{
    drape::Ground,
    mesh::{Mesh, Object, Paint, Patch, Square},
    rules,
};
use std::collections::{BTreeMap, HashMap};

/// How a piece stands.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Stand {
    /// On the ground's mesh.
    Lying,
    /// At its own heights.
    Level,
    /// Not at all: the ground is open there, down from these heights.
    Open,
}

/// The outlines and looks that the kinds of a cut name.
pub(super) struct Named<'a> {
    pub looks: &'a [Look],
    pub separate: &'a HashMap<(u32, Object), u32>,
    pub outlines: &'a [Outline],
    pub ground: &'a Ground,
}

/// Heights are whole numbers of this many to a metre, so that two pieces that reckon the height of
/// a common point each from its own corners agree.
const PARTS_OF_M: f64 = 1024.;

pub(super) fn rounded(height: f64) -> f64 {
    // no height of -0, which is another number bit for bit
    (height * PARTS_OF_M).round() / PARTS_OF_M + 0.
}

/// Twice the area of a triangle in square millimetres, more than 0 when it turns to the left.
fn twice(a: [i64; 2], b: [i64; 2], c: [i64; 2]) -> f64 {
    ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) as f64
}

/// The height at a place of a piece with three or four corners: of the plane through the first
/// three, or through the first, the third and the fourth. Beside the piece it is held to the
/// heights of its corners.
fn between(corners: &[Corner], p: [i64; 2]) -> f64 {
    if let Some((_, height)) = corners.iter().find(|c| c.0 == p) {
        return *height;
    }
    let of = |[a, b, c]: [usize; 3]| {
        let [(a, ha), (b, hb), (c, hc)] = [corners[a], corners[b], corners[c]];
        let all = twice(a, b, c);
        (all != 0.).then(|| (twice(b, c, p) * ha + twice(c, a, p) * hb + twice(a, b, p) * hc) / all)
    };
    let mut halves = [[0, 1, 2], [0, 2, corners.len() - 1]];
    if corners.len() == 4 {
        let [a, b, c] = [0, 1, 2].map(|k| corners[k].0);
        if (twice(a, c, p) > 0.) != (twice(a, c, b) > 0.) {
            halves.reverse();
        }
    }
    let [low, high] = corners.iter().fold([f64::MAX, f64::MIN], |[low, high], c| {
        [low.min(c.1), high.max(c.1)]
    });
    let height = halves.into_iter().find_map(of).unwrap_or(low);
    rounded(height.clamp(low, high))
}

impl Named<'_> {
    fn face(&self, look: u32) -> u32 {
        let owner = self.looks[look as usize].object;
        self.separate
            .get(&(Look::FACE, owner))
            .copied()
            .unwrap_or(Look::FACE)
    }

    fn outline(&self, kind: Kind) -> &Outline {
        &self.outlines[(kind & !APART) as usize]
    }
    fn stand(&self, kind: Kind) -> Stand {
        if kind < APART {
            Stand::Lying
        } else {
            self.outline(kind).stand
        }
    }
    fn look(&self, kind: Kind) -> u32 {
        if kind < APART {
            kind
        } else {
            self.outline(kind).look
        }
    }
}

/// The two ends of an edge in millimetres from the origin.
type Ends = [[i64; 2]; 2];
/// What lies on one side of an edge: its heights at the ends and its kind.
type Side = ([f64; 2], Kind);
/// An edge on the rim of a square with what lies on its inner side.
pub(super) type Rim = (Ends, Side);

/// The meshes of one square.
pub(super) struct Standing<'a> {
    named: &'a Named<'a>,
    from: [i64; 2],
    square: Square,
    /// By look.
    meshes: BTreeMap<u32, Mesh>,
    /// The corners of the strips by look, place and height.
    corners: HashMap<(u32, [i64; 2], u64), u32>,
}

impl<'a> Standing<'a> {
    pub fn new(named: &'a Named<'a>, square: Square) -> Self {
        Standing {
            named,
            from: square.map(|n| i64::from(n) * SIZE),
            square,
            meshes: BTreeMap::new(),
            corners: HashMap::new(),
        }
    }

    /// Stand the pieces of a cut, close the steps between them, and give the edges on the rim whose
    /// other side a neighbour has.
    pub fn pieces(&mut self, cut: &Cut) -> Vec<Rim> {
        let heights = Heights::new(self, cut);
        let mut triangles: Vec<(u32, Kind, [u32; 3])> = cut
            .triangles()
            .into_iter()
            .filter(|(kind, _)| self.named.stand(*kind) != Stand::Open)
            .map(|(kind, corners)| (self.named.look(kind), kind, corners))
            .collect();
        triangles.sort_by_key(|t| t.0);
        // of every point the vertex made last: its look, its height and its number
        let mut last = vec![(u32::MAX, 0., 0); cut.points().len()];
        for (look, kind, corners) in triangles {
            let corners = corners.map(|n| {
                let height = heights.of(kind, n);
                let at = &mut last[n as usize];
                if (at.0, at.1) != (look, height) {
                    let place = self.place(cut.points()[n as usize]);
                    *at = (look, height, self.vertex(look, place, height));
                }
                at.2
            });
            self.mesh(look).triangles.push(corners);
        }
        let mut rims = vec![];
        if self.named.ground.flat() {
            return rims;
        }
        let size = SIZE as i32;
        for e in cut.edges() {
            if e.below == e.above {
                continue;
            }
            let ends = [e.a, e.b].map(|n| cut.points()[n as usize]);
            let side = |kind: Kind| ([heights.of(kind, e.a), heights.of(kind, e.b)], kind);
            match (e.below, e.above) {
                (NONE, kind) | (kind, NONE) => {
                    let on_rim = |k: usize| {
                        ends[0][k] == ends[1][k] && (ends[0][k] == 0 || ends[0][k] == size)
                    };
                    if on_rim(0) || on_rim(1) {
                        rims.push((ends.map(|p| self.place(p)), side(kind)));
                    }
                }
                (below, above) => {
                    self.step(ends.map(|p| self.place(p)), side(below), side(above));
                }
            }
        }
        rims
    }

    /// Close the step along an edge between what lies to its right and to its left.
    pub fn step(&mut self, ends: Ends, right: Side, left: Side) {
        let [r, l] = [right, left].map(|s| self.named.stand(s.1));
        match [r, l] {
            [Stand::Open, Stand::Open] => return,
            [Stand::Open, _] => return self.beside_an_opening(ends, right.1, left, true),
            [_, Stand::Open] => return self.beside_an_opening(ends, left.1, right, false),
            _ => {}
        }
        let gap = (0..2).map(|k| (right.0[k] - left.0[k]).abs());
        let gap = gap.fold(0., f64::max);
        let look = match [r, l] {
            [Stand::Lying, Stand::Level] | [Stand::Level, Stand::Lying]
                if gap >= rules::LEVEL_FACE_M =>
            {
                let level = if r == Stand::Level { right } else { left };
                self.named.face(self.named.look(level.1))
            }
            [Stand::Lying, Stand::Level] => self.named.look(left.1),
            [Stand::Level, Stand::Lying] => self.named.look(right.1),
            // what is drawn earlier goes on under the other
            _ => self.named.look(right.1.min(left.1)),
        };
        if right.0[0] + right.0[1] <= left.0[0] + left.0[1] {
            self.strip(look, ends, right.0, left.0);
        } else {
            let [a, b] = ends;
            let turned = |h: [f64; 2]| [h[1], h[0]];
            self.strip(look, [b, a], turned(left.0), turned(right.0));
        }
    }

    /// The walls of a trench stand between its floor and its rims: lead what lies beside its
    /// opening down to the rims or up to the floor. `left`: whether that lies to the left of the edge.
    fn beside_an_opening(&mut self, ends: Ends, opening: Kind, beside: Side, left: bool) {
        // seen from the opening the edge runs to the right when that lies to its right
        let (mut ends, mut height) = (ends, beside.0);
        if !left {
            ends.reverse();
            height.reverse();
        }
        let named = self.named;
        let opening = named.outline(opening);
        let rims = ends.map(|p| between(&opening.corners, p));
        let look = match named.look(beside.1) {
            Look::BARE => opening.look,
            look => look,
        };
        self.strip(look, ends, rims, [0, 1].map(|k| height[k].max(rims[k])));
        if !opening.floor.is_empty() {
            let floor = ends.map(|p| between(&opening.floor, p));
            let [a, b] = ends;
            // seen from what lies beside it
            self.strip(
                named.face(opening.look),
                [b, a],
                [height[1], height[0]],
                [floor[1].max(height[1]), floor[0].max(height[0])],
            );
        }
    }

    /// An upright strip over an edge that runs to the right for who looks at it.
    fn strip(&mut self, look: u32, ends: Ends, low: [f64; 2], high: [f64; 2]) {
        if low == high {
            return;
        }
        let mut corner = |k: usize, height: f64| {
            let key = (look, ends[k], height.to_bits());
            let known = self.corners.get(&key).copied();
            known.unwrap_or_else(|| {
                let made = self.vertex(look, ends[k], height);
                self.corners.insert(key, made);
                made
            })
        };
        let foot = [0, 1].map(|k| corner(k, low[k]));
        let top = [0, 1].map(|k| (high[k] != low[k]).then(|| corner(k, high[k])));
        let triangles = &mut self.mesh(look).triangles;
        if let Some(b) = top[1] {
            triangles.push([foot[0], foot[1], b]);
        }
        if let Some(a) = top[0] {
            triangles.push([foot[0], top[1].unwrap_or(foot[1]), a]);
        }
    }

    /// The meshes, each with its look.
    pub fn patches(self) -> Vec<(u32, Patch)> {
        let Standing {
            named,
            square,
            meshes,
            ..
        } = self;
        let one = |(n, mesh): (u32, Mesh)| {
            let look = named.looks[n as usize];
            let paint = Paint {
                colour: rules::shown(look.colour, 1., look.palette),
                unlit: look.unlit,
            };
            let patch = Patch {
                object: look.object,
                square,
                paint,
                mesh,
            };
            (n, patch)
        };
        meshes.into_iter().map(one).collect()
    }

    /// A place in millimetres from the origin.
    fn place(&self, p: P) -> [i64; 2] {
        [0, 1].map(|k| self.from[k] + i64::from(p[k]))
    }

    fn mesh(&mut self, look: u32) -> &mut Mesh {
        let shaded = self.named.looks[look as usize].shaded && !self.named.ground.flat();
        self.meshes.entry(look).or_insert_with(|| Mesh {
            shades: shaded.then(Vec::new),
            ..Mesh::default()
        })
    }

    fn vertex(&mut self, number: u32, place: [i64; 2], height: f64) -> u32 {
        let [x, y] = place.map(|v| v as f64 / PER_M);
        let (looks, ground) = (self.named.looks, self.named.ground);
        let mesh = self.mesh(number);
        mesh.places.push([x, height, 0. - y]);
        if let Some(shades) = &mut mesh.shades {
            let look = looks[number as usize];
            shades.push(rules::shown(
                look.colour,
                ground.shade_at([x, y]),
                look.palette,
            ));
        }
        mesh.places.len() as u32 - 1
    }
}

/// The heights of the points of a cut, by kind.
struct Heights<'a> {
    named: &'a Named<'a>,
    /// Every point in millimetres from the origin.
    places: Vec<[i64; 2]>,
    /// What lies on the ground, at every point.
    lying: Vec<f64>,
    /// Of level pieces where they take another's height.
    moved: HashMap<(u32, Kind), f64>,
}

impl<'a> Heights<'a> {
    fn new(standing: &Standing<'a>, cut: &Cut) -> Self {
        let named = standing.named;
        let places: Vec<[i64; 2]> = cut.points().iter().map(|p| standing.place(*p)).collect();
        let mut out = Heights {
            named,
            lying: vec![0.; places.len()],
            places,
            moved: HashMap::new(),
        };
        if named.ground.flat() {
            return out;
        }
        for (at, p) in out.lying.iter_mut().zip(&out.places) {
            *at = named.ground.height_at(p.map(|v| v as f64 / PER_M));
        }
        // the level pieces around every point that something else touches as well
        let level = |kind: Kind| kind != NONE && named.stand(kind) == Stand::Level;
        let mut around: Vec<(u32, Kind)> = cut
            .edges()
            .iter()
            .filter(|e| e.below != e.above)
            .flat_map(|Edge { a, b, below, above }| {
                [(*a, *below), (*a, *above), (*b, *below), (*b, *above)]
            })
            .filter(|(_, kind)| level(*kind))
            .collect();
        around.sort_unstable();
        around.dedup();
        for here in around.chunk_by(|a, b| a.0 == b.0) {
            let v = here[0].0;
            let near = |a: f64, b: f64| (a - b).abs() < rules::LEVEL_FACE_M;
            // the one drawn last keeps its height
            let top = out.of(here[here.len() - 1].1, v);
            for (_, kind) in here {
                if near(out.of(*kind, v), top) {
                    out.moved.insert((v, *kind), top);
                }
            }
            let ground = out.lying[v as usize];
            let beside = here.iter().map(|(_, kind)| out.of(*kind, v)).rev();
            if let Some(height) = beside.into_iter().find(|h| near(*h, ground)) {
                out.lying[v as usize] = height;
            }
        }
        out
    }

    fn of(&self, kind: Kind, point: u32) -> f64 {
        if kind < APART {
            return self.lying[point as usize];
        }
        if self.named.ground.flat() {
            return 0.;
        }
        let own = || {
            between(
                &self.named.outline(kind).corners,
                self.places[point as usize],
            )
        };
        self.moved.get(&(point, kind)).copied().unwrap_or_else(own)
    }
}
