//! The layers as one glTF 2.0 binary file: a node per layer, below it a node and a mesh per
//! square or editable object, and a primitive per paint.
use crate::{
    Cancel, Layer, in_order,
    looks::{Skin, pictures::Picture},
    mesh::{Copies, Mesh, Object, Paint, Patch, SQUARE_M, Square, WHITE, square_of},
};
use anyhow::{Context, Result, ensure};
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    ops::Range,
    sync::{Arc, Mutex},
};

/// What a GLB can hold: its length stands in 32 bits.
pub const LIMIT: u64 = u32::MAX as u64;

const FLOAT: u32 = 5126;
const SHORT: u32 = 5122;
const BYTE: u32 = 5121;
const INDEX: u32 = 5123;
const SIGNED: u32 = 5120;

/// How the file is written.
pub struct Form<'a> {
    /// The unit of the city file in metres, for places in 16-bit whole numbers of a part of it;
    /// `None` for 32-bit floats.
    pub small: Option<f64>,
    /// Give every copy its own geometry and use local coordinates for features.
    pub editable: bool,
    pub threads: usize,
    /// The most bytes the file may have.
    pub limit: u64,
    /// Files to lie in it as they are, before all else: the views 0, 1 and so on.
    pub within: &'a [&'a [u8]],
    pub cancel: &'a Cancel,
}

/// A written file and how much is in it.
#[derive(Debug)]
pub struct Written {
    pub bytes: Vec<u8>,
    pub vertices: u64,
    pub triangles: u64,
    /// The textures in it.
    pub textures: usize,
    /// Selectable objects by layer in the editable form, after clipping and packing.
    pub objects: BTreeMap<&'static str, Value>,
}

/// Write layers, each with the `extras` of its node, under an `asset` entry.
pub fn glb(asset: &Value, layers: Vec<(Layer, Value)>, form: &Form) -> Result<Written> {
    let mut file = File::default();
    for bytes in form.within {
        file.hold(bytes);
    }
    let mut pieces = vec![];
    let mut copies = vec![];
    for (n, (layer, extras)) in layers.into_iter().enumerate() {
        file.layers.push((layer.name, extras));
        gather(n, layer.patches, &mut pieces);
        copies.push(layer.copies);
    }
    file.materials(&pieces, &copies);
    file.pictures();
    let mut squares = squares(&pieces);
    if form.small.is_some() || form.editable {
        let bounds = in_order(&squares, form.threads, form.cancel, |s| {
            let all = pieces[s.pieces.clone()].iter().map(Piece::bounds);
            Ok(all.fold(Bounds::NONE, |a, b| a.with(b.low).with(b.high)))
        })?;
        for (group, b) in squares.iter_mut().zip(&bounds) {
            if group.object != Object::Square {
                // An editor rotates the shape about its own centre. Whole metres keep
                // translations exact even for neighbours that share an edge.
                group.pivot = [0, 1, 2].map(|k| ((b.low[k] + b.high[k]) * 0.5).round() + 0.);
            }
        }
        if let Some(unit) = form.small {
            frame(&mut squares, &bounds, unit);
        }
    }
    let frames = squares
        .iter()
        .flat_map(|s| s.pieces.clone().map(move |_| s));
    let work: Vec<_> = pieces
        .into_iter()
        .zip(frames)
        .map(|(p, frame)| (Mutex::new(Some(p)), frame))
        .collect();
    let packed = in_order(&work, form.threads, form.cancel, |(piece, group)| {
        // The triangles as the layer gave them are let go as soon as they are packed.
        let piece = piece.lock().expect("taken once").take();
        let piece = piece.context("a piece packed twice")?;
        Ok(pack(&piece, group.frame.as_ref(), group.pivot))
    })?;
    drop(work);
    let mut order = packed.into_iter();
    for (n, copies) in copies.iter().enumerate() {
        let of_layer = squares.iter().filter(|s| s.layer == n);
        file.layer(n, of_layer, &mut order, copies, form)?;
    }
    form.cancel.check()?;
    file.finish(asset, form)
}

/// The triangles of one layer, object and paint.
struct Piece {
    layer: usize,
    object: Object,
    square: Square,
    paint: Paint,
    /// Whether its vertices have colours of their own; its paint is white then.
    shaded: bool,
    patches: Vec<Patch>,
}

impl Piece {
    fn bounds(&self) -> Bounds {
        let places = self.patches.iter().flat_map(|p| &p.mesh.places);
        places.fold(Bounds::NONE, |b, p| b.with(*p))
    }
}

/// The paint of a mesh as the file gives it.
fn paint_of(paint: Paint, mesh: &Mesh) -> (Paint, bool) {
    match mesh.shades {
        Some(_) => (
            Paint {
                colour: WHITE,
                ..paint
            },
            true,
        ),
        None => (paint, false),
    }
}

/// Keep all the paints of an object together, even where it crosses a square boundary.
/// The grouped form stays in square order (south to north, then west to east).
fn gather(layer: usize, patches: Vec<Patch>, out: &mut Vec<Piece>) {
    let mut all: BTreeMap<_, Vec<Patch>> = BTreeMap::new();
    for patch in patches {
        if patch.mesh.triangles.is_empty() {
            continue;
        }
        let [i, j] = match patch.object {
            Object::Square => patch.square,
            _ => [0, 0],
        };
        let paint = paint_of(patch.paint, &patch.mesh);
        all.entry((patch.object, j, i, paint))
            .or_default()
            .push(patch);
    }
    let pieces = all
        .into_iter()
        .map(|((object, j, i, (paint, shaded)), patches)| Piece {
            object,
            layer,
            square: [i, j],
            paint,
            shaded,
            patches,
        });
    out.extend(pieces);
}

/// The lowest and the highest of every coordinate.
#[derive(Clone, Copy, Debug)]
struct Bounds {
    low: [f64; 3],
    high: [f64; 3],
}

impl Bounds {
    const NONE: Bounds = Bounds {
        low: [f64::INFINITY; 3],
        high: [f64::NEG_INFINITY; 3],
    };

    fn with(self, p: [f64; 3]) -> Bounds {
        Bounds {
            low: [0, 1, 2].map(|k| self.low[k].min(p[k])),
            high: [0, 1, 2].map(|k| self.high[k].max(p[k])),
        }
    }
}

/// How whole numbers become metres: `middle + number * step`.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Frame {
    middle: [f64; 3],
    step: [f64; 3],
}

/// All the pieces of a single node and its mesh.
struct Group {
    layer: usize,
    object: Object,
    pivot: [f64; 3],
    square: Square,
    pieces: Range<usize>,
    /// `None`: places in metres.
    frame: Option<Frame>,
}

/// The largest whole number a place is written as.
const MOST: f64 = 32767.;

fn squares(pieces: &[Piece]) -> Vec<Group> {
    let mut out: Vec<Group> = vec![];
    for (n, piece) in pieces.iter().enumerate() {
        match out.last_mut() {
            Some(g)
                if (g.layer, g.object, g.square) == (piece.layer, piece.object, piece.square) =>
            {
                g.pieces.end = n + 1;
            }
            _ => out.push(Group {
                layer: piece.layer,
                object: piece.object,
                pivot: [0.; 3],
                square: piece.square,
                pieces: n..n + 1,
                frame: None,
            }),
        }
    }
    out
}

/// Give every square whose places fit into 16-bit whole numbers a middle and steps.
fn frame(squares: &mut [Group], bounds: &[Bounds], unit: f64) {
    // Whole parts of the file's unit, so that nothing the file holds is rounded, and as many of
    // them as leave half a square of room on every side for what reaches out of its own.
    let parts = (MOST * unit / (0.75 * SQUARE_M)).floor().max(1.);
    let step = unit / parts;
    // One step of heights for the whole file, so that what meets at a square's border and what
    // stands on the ground keep the same height: a tenth of a unit, or as much more as the
    // square with the most relief needs. An object may span the whole map: it then stays in metres
    // and does not make the heights of all others coarser.
    let relief = squares
        .iter()
        .zip(bounds)
        .filter(|(group, _)| group.object == Object::Square)
        .map(|(_, b)| b.high[1] - b.low[1])
        .fold(0., f64::max);
    let mut rise = unit / 10.;
    while relief > 2. * (MOST - 1.) * rise {
        rise *= 2.;
    }
    for (group, Bounds { low, high }) in squares.iter_mut().zip(bounds) {
        let [i, j] = if group.object == Object::Square {
            group.square.map(|v| (f64::from(v) + 0.5) * SQUARE_M)
        } else {
            [group.pivot[0], -group.pivot[2]].map(|v| (v / step).round() * step)
        };
        let height = (((low[1] + high[1]) / 2.) / rise).round() * rise;
        let frame = Frame {
            middle: [i, height, -j],
            step: [step, rise, step],
        };
        // What reaches too far out of its square stays in metres.
        let fits = [low, high]
            .iter()
            .all(|p| (0..3).all(|k| ((p[k] - frame.middle[k]) / frame.step[k]).abs() < MOST));
        group.frame = fits.then_some(frame);
    }
}

/// A piece as it goes into the file: every vertex once.
struct Packed {
    paint: Paint,
    /// The bits of three 32-bit floats, or three whole numbers.
    places: Vec<[u32; 3]>,
    whole: bool,
    bounds: Bounds,
    colours: Option<Vec<[u8; 3]>>,
    /// The bits of two and of three 32-bit floats.
    coords: Option<Vec<[u32; 2]>>,
    normals: Option<Vec<[u32; 3]>>,
    triangles: Vec<[u32; 3]>,
}

/// A vertex as the file tells it from others.
#[derive(Clone, Copy, Default, PartialEq)]
struct Vertex {
    place: [u32; 3],
    shade: Option<[u8; 3]>,
    coord: Option<[u32; 2]>,
    normal: Option<[u32; 3]>,
}

/// The most vertices of a primitive: the largest number of 16 bits names none. Many primitives
/// of so many vertices are smaller than one with numbers of 32 bits.
const VERTICES: usize = u16::MAX as usize;

/// The triangles of a piece in as few primitives as hold them.
fn pack(piece: &Piece, frame: Option<&Frame>, pivot: [f64; 3]) -> Vec<Packed> {
    let first = piece.patches.first().map(|p| &p.mesh);
    let (coords, normals) = first.map_or((false, false), |mesh| {
        (mesh.coords.is_some(), mesh.normals.is_some())
    });
    let empty = || Packed {
        paint: piece.paint,
        places: vec![],
        whole: frame.is_some(),
        bounds: Bounds::NONE,
        colours: piece.shaded.then(Vec::new),
        coords: coords.then(Vec::new),
        normals: normals.then(Vec::new),
        triangles: vec![],
    };
    let vertices = piece.patches.iter().map(|p| p.mesh.places.len()).sum();
    let mut seen = Seen::new(VERTICES.min(vertices));
    let mut out = vec![];
    let mut part = empty();
    for patch in &piece.patches {
        let mesh = &patch.mesh;
        let mut numbers = vec![NONE; mesh.places.len()];
        for corners in &mesh.triangles {
            let corners = corners.map(|v| v as usize);
            if part.places.len() + 3 > VERTICES && corners.iter().any(|v| numbers[*v] == NONE) {
                out.push(std::mem::replace(&mut part, empty()));
                numbers.fill(NONE);
                seen.slots.fill(NONE);
            }
            let [a, b, c] = corners.map(|v| {
                if numbers[v] == NONE {
                    let bits = |v: f32| (v + 0.).to_bits();
                    let vertex = Vertex {
                        place: place(mesh.places[v], frame, pivot),
                        shade: mesh.shades.as_ref().map(|s| s[v]),
                        coord: mesh.coords.as_ref().map(|c| c[v].map(bits)),
                        normal: mesh.normals.as_ref().map(|n| n[v].map(bits)),
                    };
                    numbers[v] = seen.number(&mut part, vertex);
                }
                numbers[v]
            });
            // Corners that fall together leave no area.
            if a != b && b != c && c != a {
                part.triangles.push([a, b, c]);
            }
        }
    }
    out.push(part);
    out.retain(|p| !p.triangles.is_empty());
    for part in &mut out {
        part.bounds = part.places.iter().fold(Bounds::NONE, |b, p| {
            b.with(p.map(|v| match part.whole {
                true => f64::from(v as i32),
                false => f64::from(f32::from_bits(v)),
            }))
        });
    }
    out
}

/// A place as the file holds it; a negative zero becomes a zero.
fn place(p: [f64; 3], frame: Option<&Frame>, pivot: [f64; 3]) -> [u32; 3] {
    match frame {
        None => [0, 1, 2].map(|k| ((p[k] - pivot[k]) as f32 + 0.).to_bits()),
        Some(f) => [0, 1, 2].map(|k| ((p[k] - f.middle[k]) / f.step[k]).round() as i32 as u32),
    }
}

/// No vertex.
const NONE: u32 = u32::MAX;

/// The vertices of a primitive so far, found by all that is known of them.
struct Seen {
    slots: Vec<u32>,
}

impl Seen {
    fn new(vertices: usize) -> Seen {
        Seen {
            slots: vec![NONE; (vertices * 2).next_power_of_two().max(2)],
        }
    }

    /// The number of a vertex, which is added to the primitive when it is new.
    fn number(&mut self, part: &mut Packed, vertex: Vertex) -> u32 {
        let [r, g, b] = vertex.shade.unwrap_or_default();
        let colour = u32::from_le_bytes([r, g, b, 0]);
        let [x, y, z] = vertex.place;
        let more = vertex.coord.into_iter().flatten();
        let more = more.chain(vertex.normal.into_iter().flatten());
        let mut hash = 0u64;
        for bits in [x, y, z, colour].into_iter().chain(more) {
            hash = (hash ^ u64::from(bits)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
            hash ^= hash >> 29;
        }
        let mask = self.slots.len() - 1;
        let mut at = hash as usize & mask;
        loop {
            let held = self.slots[at];
            if held == NONE {
                self.slots[at] = part.places.len() as u32;
                part.push(vertex);
                return self.slots[at];
            }
            if part.vertex(held as usize) == vertex {
                return held;
            }
            at = (at + 1) & mask;
        }
    }
}

impl Packed {
    fn vertex(&self, n: usize) -> Vertex {
        Vertex {
            place: self.places[n],
            shade: self.colours.as_ref().map(|c| c[n]),
            coord: self.coords.as_ref().map(|c| c[n]),
            normal: self.normals.as_ref().map(|c| c[n]),
        }
    }

    fn push(&mut self, vertex: Vertex) {
        self.places.push(vertex.place);
        if let (Some(all), Some(own)) = (&mut self.colours, vertex.shade) {
            all.push(own);
        }
        if let (Some(all), Some(own)) = (&mut self.coords, vertex.coord) {
            all.push(own);
        }
        if let (Some(all), Some(own)) = (&mut self.normals, vertex.normal) {
            all.push(own);
        }
    }
}

/// The parts of the file as they come together.
#[derive(Default)]
struct File {
    layers: Vec<(&'static str, Value)>,
    objects: BTreeMap<&'static str, Value>,
    /// Per paint, without colours per vertex or with them: the number of its material.
    materials: BTreeMap<(Paint, bool), usize>,
    /// Per texture in use the number of its image, and the views that hold these.
    pictures: BTreeMap<Picture, usize>,
    images: Vec<Value>,
    data: Vec<Block>,
    /// The bytes of `data` so far.
    size: u64,
    accessors: Vec<Value>,
    views: Vec<Value>,
    meshes: Vec<Value>,
    nodes: Vec<Value>,
    vertices: u64,
    triangles: u64,
}

/// Bytes of the binary chunk.
enum Block {
    Bytes(Vec<u8>),
    /// Zeros up to a whole multiple of four.
    Pad(u64),
}

/// The views of a layer: places as floats and as whole numbers, colours, indices, coordinates in a texture, normals as
/// floats and as bytes.
type Views = [View; 7];

/// One kind of numbers of a layer: a view of the file with a stretch per piece.
struct View {
    bytes: Vec<u8>,
    component: u32,
    kind: &'static str,
    stride: Option<usize>,
    target: u32,
}

impl View {
    fn new(component: u32, kind: &'static str, stride: Option<usize>) -> View {
        View {
            bytes: vec![],
            component,
            kind,
            stride,
            target: if stride.is_some() { 34962 } else { 34963 },
        }
    }
}

/// Both the name in the outliner and the metadata survive a shapes-only export.
fn identify(node: &mut Map<String, Value>, layer: &str, object: Object) -> String {
    match object {
        Object::Row(index) => {
            node.insert(
                "extras".into(),
                json!({"layer":layer, "feature_index":index}),
            );
            format!("{layer}_{index}")
        }
        Object::Generated(kind, index) => {
            node.insert(
                "extras".into(),
                json!({"layer":layer, "generated":kind, "index":index}),
            );
            format!("{layer}_{kind}_{index}")
        }
        Object::Square => unreachable!("a square has a name from its coordinates"),
    }
}

impl File {
    /// A view of bytes that no part of the scene uses.
    fn hold(&mut self, bytes: &[u8]) {
        let length = bytes.len() as u64;
        let pad = length.next_multiple_of(4) - length;
        self.views
            .push(json!({"buffer": 0, "byteLength": length, "byteOffset": self.size}));
        self.data.push(Block::Bytes(bytes.to_vec()));
        self.data.push(Block::Pad(pad));
        self.size += length + pad;
    }

    /// The materials of the paints in use, in the order of the paints.
    fn materials(&mut self, pieces: &[Piece], copies: &[Vec<Copies>]) {
        let copies = copies.iter().flatten().filter(|c| !c.places.is_empty());
        self.materials = pieces
            .iter()
            .map(|p| (p.paint, p.shaded))
            .chain(copies.map(|c| paint_of(c.paint, &c.mesh)))
            .map(|key| (key, 0))
            .collect();
        for (n, number) in self.materials.values_mut().enumerate() {
            *number = n;
        }
    }

    /// The textures of the materials in use.
    fn pictures(&mut self) {
        let used = self.materials.keys();
        let used: BTreeSet<Picture> = used.filter_map(|(paint, _)| paint.skin.picture()).collect();
        for (n, picture) in used.into_iter().enumerate() {
            self.images.push(json!({
                "name": picture.name(), "mimeType": "image/png", "bufferView": self.views.len(),
            }));
            self.hold(picture.file());
            self.pictures.insert(picture, n);
        }
    }

    /// The nodes, meshes and numbers of one layer, below its own node.
    fn layer<'a>(
        &mut self,
        n: usize,
        squares: impl Iterator<Item = &'a Group>,
        packed: &mut std::vec::IntoIter<Vec<Packed>>,
        copies: &[Copies],
        form: &Form,
    ) -> Result<()> {
        let (name, extras) = self.layers[n].clone();
        let mut views = [
            View::new(FLOAT, "VEC3", Some(12)),
            View::new(SHORT, "VEC3", Some(8)),
            View::new(BYTE, "VEC4", Some(4)),
            View::new(INDEX, "SCALAR", None),
            View::new(FLOAT, "VEC2", Some(8)),
            View::new(FLOAT, "VEC3", Some(12)),
            View::new(SIGNED, "VEC3", Some(4)),
        ];
        let mut children = vec![];
        for group in squares {
            form.cancel.check()?;
            let parts: Vec<Value> = packed
                .by_ref()
                .take(group.pieces.len())
                .flatten()
                .map(|p| self.primitive(&p, &mut views, form))
                .collect();
            if parts.is_empty() {
                continue;
            }
            let [i, j] = group.square;
            let mut node = Map::new();
            let title = match group.object {
                Object::Square => format!("{name} {i} {j}"),
                object => identify(&mut node, name, object),
            };
            node.insert("name".into(), json!(title));
            node.insert("mesh".into(), json!(self.meshes.len()));
            if let Some(frame) = group.frame {
                node.insert("translation".into(), json!(frame.middle));
                node.insert("scale".into(), json!(frame.step));
            } else if group.object != Object::Square {
                node.insert("translation".into(), json!(group.pivot));
            }
            self.meshes.push(json!({"name":title,"primitives":parts}));
            children.push(self.node(node));
        }
        children.extend(self.copies(name, copies, &mut views, form)?);
        if form.editable {
            let mut features = 0;
            let mut generated = 0;
            for &index in &children {
                let data = &self.nodes[index]["extras"];
                features += usize::from(data["feature_index"].is_number());
                generated += usize::from(data["generated"].is_string());
            }
            self.objects.insert(
                name,
                json!({
                    "total": children.len(), "from_features": features, "generated": generated,
                }),
            );
        }
        self.close(views);
        let mut node = Map::new();
        node.insert("name".into(), json!(name));
        node.insert("extras".into(), extras);
        if !children.is_empty() {
            node.insert("children".into(), json!(children));
        }
        self.layers[n].1 = json!(self.node(node));
        Ok(())
    }

    fn node(&mut self, node: Map<String, Value>) -> usize {
        self.nodes.push(Value::Object(node));
        self.nodes.len() - 1
    }

    /// In a grouped scene the copies share a mesh. In an editable scene even the
    /// accessors are separate so that changing one tree's vertices affects only it.
    fn copies(
        &mut self,
        name: &str,
        all: &[Copies],
        views: &mut Views,
        form: &Form,
    ) -> Result<Vec<usize>> {
        let all: Vec<&Copies> = all
            .iter()
            .filter(|c| !c.places.is_empty() && !c.mesh.triangles.is_empty())
            .collect();
        let mut squares: BTreeMap<[i32; 2], Vec<usize>> = BTreeMap::new();
        let mut individual = vec![];
        for same in all.chunk_by(|a, b| a.places == b.places) {
            let packed: Vec<Packed> = same
                .iter()
                .flat_map(|c| {
                    let (paint, shaded) = paint_of(c.paint, &c.mesh);
                    let piece = Piece {
                        object: Object::Square,
                        layer: 0,
                        square: [0, 0],
                        paint,
                        shaded,
                        patches: vec![Patch {
                            object: Default::default(),
                            square: [0, 0],
                            paint,
                            mesh: Arc::unwrap_or_clone(c.mesh.clone()),
                        }],
                    };
                    pack(&piece, None, [0.; 3])
                })
                .collect();
            if packed.is_empty() {
                continue;
            }
            let shared = self.meshes.len();
            for &([x, y, z], turn, size) in &same[0].places {
                form.cancel.check()?;
                let mut node = Map::new();
                let mesh = if form.editable {
                    self.meshes.len()
                } else {
                    shared
                };
                if mesh == self.meshes.len() {
                    let title = if form.editable {
                        let index = individual.len();
                        let object = if name == "trees" {
                            Object::Row(index)
                        } else {
                            Object::Generated("tree", index)
                        };
                        let title = identify(&mut node, name, object);
                        node.insert("name".into(), json!(title));
                        title
                    } else {
                        format!("{name} copy")
                    };
                    let parts = packed.iter().map(|p| self.primitive(p, views, form));
                    let parts: Vec<_> = parts.collect();
                    self.meshes.push(json!({"name":title,"primitives":parts}));
                }
                node.insert("mesh".into(), json!(mesh));
                node.insert(
                    "translation".into(),
                    json!([x, y, z].map(|v| rounded(v, 1e4))),
                );
                if turn != 0. {
                    let length = (1. + turn * turn).sqrt();
                    let quarter = [0., turn / length, 0., 1. / length];
                    node.insert("rotation".into(), json!(quarter.map(|v| rounded(v, 1e7))));
                }
                if size != 1. {
                    node.insert("scale".into(), json!([size; 3].map(|v| rounded(v, 1e4))));
                }
                let [i, j] = square_of([x, -z]);
                let number = self.node(node);
                if form.editable {
                    individual.push(number);
                } else {
                    squares.entry([j, i]).or_default().push(number);
                }
            }
        }
        if form.editable {
            return Ok(individual);
        }
        Ok(squares
            .into_iter()
            .map(|([j, i], children)| {
                let mut node = Map::new();
                node.insert("name".into(), json!(format!("{name} copies {i} {j}")));
                node.insert("children".into(), json!(children));
                self.node(node)
            })
            .collect())
    }

    /// One primitive: its stretches in the views of its layer and the entries that name them.
    fn primitive(&mut self, p: &Packed, views: &mut Views, form: &Form) -> Value {
        let base = self.views.len();
        self.vertices += p.places.len() as u64;
        self.triangles += p.triangles.len() as u64;
        let mut attributes = Map::new();
        let at = usize::from(p.whole);
        let start = views[at].bytes.len();
        for place in &p.places {
            if p.whole {
                for v in place {
                    views[at]
                        .bytes
                        .extend_from_slice(&(*v as i32 as i16).to_le_bytes());
                }
                views[at].bytes.extend_from_slice(&[0, 0]);
            } else {
                for v in place {
                    views[at].bytes.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        attributes.insert(
            "POSITION".into(),
            json!(self.accessor(base + at, &views[at], start, p.places.len(), Some(p.bounds))),
        );
        if let Some(colours) = &p.colours {
            let start = views[2].bytes.len();
            for [r, g, b] in colours {
                views[2].bytes.extend_from_slice(&[*r, *g, *b, 255]);
            }
            attributes.insert(
                "COLOR_0".into(),
                json!(self.accessor(base + 2, &views[2], start, colours.len(), None)),
            );
        }
        if let Some(coords) = &p.coords {
            let start = views[4].bytes.len();
            for v in coords.iter().flatten() {
                views[4].bytes.extend_from_slice(&v.to_le_bytes());
            }
            attributes.insert(
                "TEXCOORD_0".into(),
                json!(self.accessor(base + 4, &views[4], start, coords.len(), None)),
            );
        }
        if let Some(normals) = &p.normals {
            let at = if form.small.is_some() { 6 } else { 5 };
            let start = views[at].bytes.len();
            for normal in normals {
                if at == 6 {
                    let whole = normal.map(|v| (f32::from_bits(v) * 127.).round() as i8 as u8);
                    views[at].bytes.extend_from_slice(&whole);
                    views[at].bytes.push(0);
                } else {
                    for v in normal {
                        views[at].bytes.extend_from_slice(&v.to_le_bytes());
                    }
                }
            }
            attributes.insert(
                "NORMAL".into(),
                json!(self.accessor(base + at, &views[at], start, normals.len(), None)),
            );
        }
        let start = views[3].bytes.len();
        for v in p.triangles.iter().flatten() {
            views[3].bytes.extend_from_slice(&(*v as u16).to_le_bytes());
        }
        let indices = self.accessor(base + 3, &views[3], start, 3 * p.triangles.len(), None);
        let material = self.materials[&(p.paint, p.colours.is_some())];
        json!({"attributes":attributes,"indices":indices,"material":material})
    }

    /// An accessor over a stretch of a view; the views of a layer are numbered from `base` as
    /// if none were empty, which `close` puts right.
    fn accessor(
        &mut self,
        view: usize,
        given: &View,
        start: usize,
        count: usize,
        bounds: Option<Bounds>,
    ) -> usize {
        let mut entry = Map::new();
        entry.insert("bufferView".into(), json!(view));
        entry.insert("byteOffset".into(), json!(start));
        entry.insert("componentType".into(), json!(given.component));
        entry.insert("count".into(), json!(count));
        entry.insert("type".into(), json!(given.kind));
        if given.component == BYTE || given.component == SIGNED {
            entry.insert("normalized".into(), json!(true));
        }
        if let Some(Bounds { low, high }) = bounds {
            entry.insert("min".into(), json!(low));
            entry.insert("max".into(), json!(high));
        }
        self.accessors.push(Value::Object(entry));
        self.accessors.len() - 1
    }

    /// Take the views of a layer into the file, without the empty ones.
    fn close(&mut self, views: Views) {
        let base = self.views.len();
        let mut numbers = [0; 7];
        for (view, number) in views.into_iter().zip(&mut numbers) {
            *number = self.views.len();
            if view.bytes.is_empty() {
                continue;
            }
            let length = view.bytes.len() as u64;
            let mut entry = Map::new();
            entry.insert("buffer".into(), json!(0));
            entry.insert("byteLength".into(), json!(length));
            entry.insert("byteOffset".into(), json!(self.size));
            entry.insert("target".into(), json!(view.target));
            if let Some(stride) = view.stride {
                entry.insert("byteStride".into(), json!(stride));
            }
            self.views.push(Value::Object(entry));
            let pad = length.next_multiple_of(4) - length;
            self.data.push(Block::Bytes(view.bytes));
            self.data.push(Block::Pad(pad));
            self.size += length + pad;
        }
        for entry in self.accessors.iter_mut().rev() {
            let view = entry["bufferView"].as_u64().unwrap_or_default() as usize;
            if view < base {
                break;
            }
            entry["bufferView"] = json!(numbers[view - base]);
        }
    }

    fn finish(self, asset: &Value, form: &Form) -> Result<Written> {
        let fits = |size: u64| {
            ensure!(
                size <= form.limit,
                "the GLB would have {:.2} GiB, and a GLB holds at most 4 GiB: export the tiles of \
                 the set one by one, or a smaller area",
                size as f64 / f64::from(1 << 30),
            );
            Ok(())
        };
        fits(self.size)?;
        let roots: Vec<&Value> = self.layers.iter().map(|(_, node)| node).collect();
        let mut root = json!({
            "asset": asset,
            "scene": 0,
            "scenes": [{"name": "map", "nodes": roots}],
        });
        root["nodes"] = Value::Array(self.nodes);
        let materials: Vec<Value> = self
            .materials
            .keys()
            .map(|&(paint, shaded)| material(paint, shaded, &self.pictures))
            .collect();
        // one repeats both ways, the other to the side alone
        let textures: Vec<Value> = (self.pictures.iter())
            .map(|(picture, n)| {
                let sampler = if picture.repeats_up() { 0 } else { 1 };
                json!({"sampler": sampler, "source": n})
            })
            .collect();
        let samplers: Vec<Value> = [REPEAT, CLAMP]
            .into_iter()
            .filter(|_| !textures.is_empty())
            .map(|up| json!({"magFilter": 9729, "minFilter": 9987, "wrapS": REPEAT, "wrapT": up}))
            .collect();
        let count = textures.len();
        for (key, list) in [
            ("materials", materials),
            ("textures", textures),
            ("images", self.images),
            ("samplers", samplers),
            ("meshes", self.meshes),
            ("accessors", self.accessors),
            ("bufferViews", self.views),
        ] {
            if !list.is_empty() {
                root[key] = Value::Array(list);
            }
        }
        if self.size > 0 {
            root["buffers"] = json!([{"byteLength": self.size}]);
        }
        let mut extensions = vec![];
        if self
            .materials
            .keys()
            .any(|(paint, _)| paint.unlit && paint.skin == Skin::Plain)
        {
            extensions.push("KHR_materials_unlit");
        }
        if form.small.is_some() {
            extensions.push("KHR_mesh_quantization");
            root["extensionsRequired"] = json!(["KHR_mesh_quantization"]);
        }
        if !extensions.is_empty() {
            root["extensionsUsed"] = json!(extensions);
        }
        let mut text = serde_json::to_vec(&root)?;
        drop(root);
        text.resize(text.len().next_multiple_of(4), b' ');
        let binary = if self.size > 0 { 8 + self.size } else { 0 };
        let total = 12 + 8 + text.len() as u64 + binary;
        fits(total)?;
        let length = |n: u64| Ok::<_, anyhow::Error>(u32::try_from(n)?.to_le_bytes());
        let mut bytes = Vec::with_capacity(usize::try_from(total)?);
        bytes.extend_from_slice(b"glTF");
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&length(total)?);
        bytes.extend_from_slice(&length(text.len() as u64)?);
        bytes.extend_from_slice(b"JSON");
        bytes.append(&mut text);
        if self.size > 0 {
            bytes.extend_from_slice(&length(self.size)?);
            bytes.extend_from_slice(b"BIN\0");
        }
        for block in self.data {
            form.cancel.check()?;
            match block {
                Block::Bytes(b) => bytes.extend_from_slice(&b),
                Block::Pad(n) => bytes.resize(bytes.len() + n as usize, 0),
            }
        }
        Ok(Written {
            bytes,
            vertices: self.vertices,
            triangles: self.triangles,
            textures: count,
            objects: self.objects,
        })
    }
}

const REPEAT: u32 = 10497;
const CLAMP: u32 = 33071;

/// The material of a surface of a look: lit, by its texture, rough but for glass and water.
fn dressed(paint: Paint, shaded: bool, pictures: &BTreeMap<Picture, usize>) -> Value {
    let light = paint.colour.map(|v| f64::from(v) / 255.);
    let roughness = match paint.skin {
        Skin::Water => 0.15,
        Skin::Picture(Picture::Glass) => 0.3,
        Skin::Picture(Picture::Sheet) => 0.6,
        _ => 1.,
    };
    let picture = paint.skin.picture();
    let on = if paint.unlit { "ground " } else { "" };
    let kind = match (paint.skin, picture) {
        (_, Some(picture)) => picture.name(),
        (Skin::Water, _) => "water",
        _ => "matt",
    };
    let [r, g, b] = paint.colour;
    let mut out = json!({
        "name": if shaded { format!("{on}{kind}") } else { format!("{on}{kind} {r} {g} {b}") },
        "doubleSided": true,
        "pbrMetallicRoughness": {
            "baseColorFactor": [light[0], light[1], light[2], 1.],
            "metallicFactor": 0.,
            "roughnessFactor": roughness,
        },
    });
    if paint.unlit {
        // told to who wants to take the ground apart; it is lit all the same
        out["extras"] = json!({"ground": true});
    }
    if let Some(picture) = picture {
        out["pbrMetallicRoughness"]["baseColorTexture"] = json!({"index": pictures[&picture]});
        if picture.cut_out() {
            out["alphaMode"] = json!("MASK");
            out["alphaCutoff"] = json!(0.5);
        }
    }
    out
}

/// The material of a paint: matt, seen from both sides, in its colour or, shaded, in the
/// colours of the vertices.
fn material(paint: Paint, shaded: bool, pictures: &BTreeMap<Picture, usize>) -> Value {
    if paint.skin != Skin::Plain {
        return dressed(paint, shaded, pictures);
    }
    let [r, g, b] = paint.colour;
    let light = paint.colour.map(|v| f64::from(v) / 255.);
    let kind = if paint.unlit { "ground" } else { "standing" };
    let mut out = json!({
        "name": if shaded { format!("{kind}, shaded") } else { format!("{kind} {r} {g} {b}") },
        "doubleSided": true,
        "pbrMetallicRoughness": {
            "baseColorFactor": [light[0], light[1], light[2], 1.],
            "metallicFactor": 0.,
            "roughnessFactor": 1.,
        },
    });
    if paint.unlit {
        out["extensions"] = json!({"KHR_materials_unlit": {}});
    }
    out
}

/// A number with few digits, for the many nodes of copies.
fn rounded(v: f64, parts: f64) -> f64 {
    (v * parts).round() / parts + 0.
}
