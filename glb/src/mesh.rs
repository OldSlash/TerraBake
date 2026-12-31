//! What the layers hand to the writer: triangles, their colour and the square they lie in.
use crate::looks::Skin;
use std::{collections::BTreeMap, sync::Arc};

/// The edge of a square in metres.
pub const SQUARE_M: f64 = 2000.;

/// Places in metres from the origin (x east, y up, z south) and the triangles over them,
/// counter-clockwise seen from outside or from above.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mesh {
    pub places: Vec<[f64; 3]>,
    pub triangles: Vec<[u32; 3]>,
    /// A colour per vertex, as `Paint` has it; it takes the place of the paint's.
    pub shades: Option<Vec<[u8; 3]>>,
    /// Where every vertex lies in the texture of the paint: to the right and down, 1 the whole of it.
    pub coords: Option<Vec<[f32; 2]>>,
    /// The way every vertex faces; without them the faces are flat.
    pub normals: Option<Vec<[f32; 3]>>,
}

impl Mesh {
    /// Add the triangles of another mesh. Both hold shades, coordinates and normals or neither does; an empty
    /// mesh takes what the other one has.
    pub fn append(&mut self, other: Mesh) {
        if self.places.is_empty() && self.triangles.is_empty() {
            *self = other;
            return;
        }
        let from = u32::try_from(self.places.len()).expect("a mesh of 2^32 vertices");
        self.places.extend(other.places);
        self.triangles
            .extend(other.triangles.iter().map(|t| t.map(|i| i + from)));
        if let (Some(all), Some(more)) = (&mut self.shades, other.shades) {
            all.extend(more);
        }
        if let (Some(all), Some(more)) = (&mut self.coords, other.coords) {
            all.extend(more);
        }
        if let (Some(all), Some(more)) = (&mut self.normals, other.normals) {
            all.extend(more);
        }
    }
}

/// A square of `SQUARE_M`, counted from the origin: `[floor(east / 2000), floor(north / 2000)]`.
pub type Square = [i32; 2];

/// The square that holds a point (east, north) in metres from the origin.
pub fn square_of([east, north]: [f64; 2]) -> Square {
    [
        (east / SQUARE_M).floor() as i32,
        (north / SQUARE_M).floor() as i32,
    ]
}

/// A colour in bytes that stand for `byte / 255` of linear light, as the viewer's vertices and
/// a GLB have it, and whether a program is to show it as it is: `unlit` holds for what lies on
/// the ground.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Paint {
    pub colour: [u8; 3],
    pub unlit: bool,
    /// What a look has beside the colour.
    pub skin: Skin,
}

/// What a colour per vertex is multiplied with.
pub const WHITE: [u8; 3] = [255; 3];

/// The owner of a visible piece. Row numbers are local to the input layer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Object {
    /// Group by square, including the bare ground of an editable scene.
    #[default]
    Square,
    /// One input feature, including any pieces in other squares.
    Row(usize),
    /// Geometry shared by several features or created by the drawing rules.
    Generated(&'static str, usize),
}

/// The triangles of one paint in one square.
#[derive(Clone, Debug)]
pub struct Patch {
    pub object: Object,
    pub square: Square,
    pub paint: Paint,
    pub mesh: Mesh,
}

/// One mesh placed many times: the place, the turn about the vertical as the tangent of half
/// its angle (0: not turned; counter-clockwise seen from above) and the size (1: as the mesh).
#[derive(Clone, Debug)]
pub struct Copies {
    pub mesh: Arc<Mesh>,
    pub paint: Paint,
    pub places: Vec<([f64; 3], f64, f64)>,
}

/// A layer as the file holds it, under the name the city format gives it.
///
/// `drawn` counts the features of the city file's layer that are in it, `left_out` the others
/// by reason. A layer may come in several parts of one name; they are put together, and only
/// one of them counts.
#[derive(Clone, Debug, Default)]
pub struct Layer {
    pub name: &'static str,
    pub patches: Vec<Patch>,
    pub copies: Vec<Copies>,
    pub drawn: usize,
    pub left_out: BTreeMap<&'static str, usize>,
}
