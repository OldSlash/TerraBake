//! All roads and rails of a map as one net: their vertices, edges and heights one line after
//! another, as the joints of the lines are worked out from them.
//!
//! What is decided from it is decided as the viewer does it, so the arithmetic is written in the
//! viewer's order and gives the same bits.
use crate::{
    City,
    drape::Ground,
    lines::{self, End},
    rules::{self, span},
};
use std::{collections::HashMap, ops::Range};

/// So high over the land, in metres, lies a deck beside its foot at least, if the file has it that high.
const FOOT_OVER_M: f64 = 0.1;

/// A place or a way in the plane: east, north.
pub(crate) type P = [f64; 2];

/// The length of a way, to the last bit as the viewer's `Math.hypot` gives it.
pub(crate) fn hypot(x: f64, y: f64) -> f64 {
    let (x, y) = (x.abs(), y.abs());
    let most = x.max(y);
    if most == 0. {
        return 0.;
    }
    let (p, q) = (x / most, y / most);
    (p * p + q * q).sqrt() * most
}

/// `t` of the way from `a` to `b`.
pub(crate) fn between(a: f64, b: f64, t: f64) -> f64 {
    a + t * (b - a)
}

/// The place `t` of the way from `a` to `b`.
pub(crate) fn midway(a: P, b: P, t: f64) -> P {
    [between(a[0], b[0], t), between(a[1], b[1], t)]
}

/// To the nearest whole number, halves upward.
pub(crate) fn round(v: f64) -> f64 {
    let down = v.floor();
    if v - down >= 0.5 { down + 1. } else { down }
}

/// What holds of an edge: whether it lies in a tunnel, on a bridge, indoors or covered in the ground or a building, its
/// level (the one farthest from 0) and its width in metres (0: that of its class).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct State {
    pub tunnel: bool,
    pub bridge: bool,
    pub enclosed: bool,
    pub order: i32,
    pub width: f64,
    /// On which sides the deck goes on beyond the edge (`road_room`): 1 on the left, 2 on the
    /// right, and 4 or 8 more where a walk or rails lie there, a step above the carriageway.
    pub joined: u8,
    /// What a bridge is built as, a code of the format; 0 where the file does not say.
    pub structure: i32,
}
impl State {
    /// Whether the plain look leaves it out: tunnels, and what is indoors or covered.
    pub fn hidden(&self) -> bool {
        self.tunnel || self.enclosed
    }
}

/// How an edge lies.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Ground,
    Raised,
    Sunken,
}

/// Of the edge between two heights over the ground.
pub fn mode_of(a: f64, b: f64) -> Mode {
    if a < -1e-6 || b < -1e-6 {
        Mode::Sunken
    } else if a > 1e-6 || b > 1e-6 {
        Mode::Raised
    } else {
        Mode::Ground
    }
}

/// The states of the edges between `count` vertices by the spans of their line; `z`: the height of one of them over the
/// ground, of which the sign counts. What covers an edge hides it in the ground alone, and up in a building, where it is
/// no bridge: under a roof or a deck a street is one like any other.
pub(crate) fn states(spans: &[i32], count: usize, z: impl Fn(usize) -> f64) -> Vec<State> {
    let mut out = vec![State::default(); count.saturating_sub(1)];
    let mut covered = vec![];
    for &[kind, value, first, last] in spans.as_chunks::<{ span::FIELDS }>().0 {
        let first = usize::try_from(first).unwrap_or(0);
        let last = usize::try_from(last).unwrap_or(0).min(out.len());
        for edge in out.iter_mut().take(last).skip(first) {
            match kind {
                span::BRIDGE => edge.bridge = true,
                span::TUNNEL => edge.tunnel = true,
                span::ORDER if value.abs() > edge.order.abs() => edge.order = value,
                span::WIDTH => edge.width = f64::from(value) / 10.,
                span::INDOOR => edge.enclosed = true,
                span::STRUCTURE => edge.structure = value,
                _ => {}
            }
        }
        if kind == span::COVERED {
            covered.push(first..last);
        }
    }
    for e in covered.into_iter().flatten() {
        let ends = [z(e), z(e + 1)];
        let shut = |z: &f64| *z < 0. || (*z > 0. && !out[e].bridge);
        if ends.iter().any(shut) {
            out[e].enclosed = true;
        }
    }
    out
}

/// The spans of a line as the data have them, without the corrections of the file.
pub(crate) fn of_data(spans: &[i32]) -> Vec<i32> {
    let spans = spans.as_chunks::<{ span::FIELDS }>().0.iter();
    let own = spans.filter(|s| s[0] < span::BESIDE);
    own.flatten().copied().collect()
}

/// Half the width of an edge in metres: what the file states, else that of its class, halved again
/// for a one-way road (a class's width is that of both directions).
pub fn half_width(width: f64, state: &State, oneway: bool) -> f64 {
    if state.width > 0. {
        return state.width / 2.;
    }
    (if oneway { width / 2. } else { width }) / 2.
}

/// How wide a road may be that runs back beside itself, as in the turns of a mountain pass, in
/// metres: what its nearest stretch leaves it with a metre for a wall on both sides, or infinity
/// where it never does. Two stretches count from 60 m of road between them on, where they run
/// against one another. `parts` gives the points of each part of the road and whether the edge
/// after each lies on the ground.
pub(crate) fn room_in_turns<'a>(parts: impl Iterator<Item = (&'a [P], &'a [bool])>) -> f64 {
    let mut least = f64::INFINITY;
    for (points, lies) in parts.filter(|(points, _)| points.len() > 3) {
        // most ways never turn so far from where they began
        let way = |k: usize| [0, 1].map(|axis| points[k + 1][axis] - points[k][axis]);
        let [ox, oy] = way(0);
        let turned = (1..points.len() - 1).map(way).any(|[dx, dy]| {
            ox * dx + oy * dy < 0.25 * ((ox * ox + oy * oy) * (dx * dx + dy * dy)).sqrt()
        });
        if turned {
            least = least.min(nearest_back(points, lies));
        }
    }
    least - 2.
}

fn nearest_back(points: &[P], lies: &[bool]) -> f64 {
    // the beginnings, the directions and the lengths of the edges, and how far along the road they begin
    let mut edges: Vec<(P, P, f64, f64)> = vec![];
    let mut along = 0.;
    for (ends, lies) in points.windows(2).zip(lies) {
        let [a, b] = [ends[0], ends[1]];
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let long = hypot(dx, dy);
        if long > 0.5 && *lies {
            edges.push((a, [dx / long, dy / long], long, along));
        }
        along += long;
    }
    let mut least = f64::INFINITY;
    for (a, to, long, at) in &edges {
        let middle = [0, 1].map(|k| a[k] + to[k] * long / 2.);
        for (b, way, length, from) in &edges {
            if to[0] * way[0] + to[1] * way[1] > -0.9 {
                continue;
            }
            let off = [middle[0] - b[0], middle[1] - b[1]];
            let t = off[0] * way[0] + off[1] * way[1];
            if t >= 0. && t <= *length && (at + long / 2. - from - t).abs() >= 60. {
                least = least.min((off[1] * way[0] - off[0] * way[1]).abs());
            }
        }
    }
    least
}

/// A road or rail line of the net.
#[derive(Clone, Debug)]
pub struct Line {
    /// The number of its row in the layer of the file.
    pub number: usize,
    pub kind: i16,
    pub class: u8,
    pub subclass: u8,
    pub way: rules::Way,
    pub oneway: bool,
    pub parts: Range<usize>,
    pub vertices: Range<usize>,
    pub(crate) spans: Vec<i32>,
    /// It has no heights: all of it lies on the ground.
    pub flat: bool,
    anchorless: bool,
}
impl Line {
    pub fn rail(&self) -> bool {
        self.kind == rules::RAIL_KIND
    }
    /// Half the width of one of its edges in metres.
    pub fn half(&self, state: &State) -> f64 {
        half_width(self.way.width, state, self.oneway)
    }
}

/// One part of a line: its vertices, and its ends.
#[derive(Clone, Debug)]
pub struct Part {
    pub vertices: Range<usize>,
    /// Whether a tunnel may go on beyond its first and its last vertex.
    pub open: [bool; 2],
    pub(crate) ends: [End; 2],
}
impl Part {
    pub fn first(&self) -> usize {
        self.vertices.start
    }
    pub fn last(&self) -> usize {
        self.vertices.end - 1
    }
    /// Whether the line was cut at its first or its last vertex, so that it does not end there.
    pub fn cut(&self, end: usize) -> bool {
        self.ends[end].cut
    }
}

/// The lines of a map. A line, a part and a vertex are known by their numbers in these lists; an
/// edge has the number of the vertex before it.
#[derive(Clone, Debug)]
pub struct Net {
    /// A unit of `units` in metres.
    pub unit: f64,
    pub lines: Vec<Line>,
    pub parts: Vec<Part>,
    /// The vertices in units from the origin of the map, and in metres.
    pub units: Vec<P>,
    pub places: Vec<P>,
    /// Over the ground, in decimetres as the file has them, and in metres.
    pub(crate) zs: Vec<f64>,
    pub heights: Vec<f64>,
    /// Of every edge; after the last vertex of a line there is none, and nothing holds of it.
    pub edges: Vec<State>,
    /// The height of the ground under the vertices of walks that lie on the deck of a road, which is what
    /// that stands on (`road_room`).
    pub(crate) carried: HashMap<usize, f64>,
}

impl Net {
    /// The net of a map as the data have it, by which lines meet and go on: in a file with corrections too every line lies at
    /// its place in the data and is as wide as they state.
    pub fn new(city: &City) -> Net {
        let mut net = Net {
            unit: city.unit,
            lines: vec![],
            parts: vec![],
            units: vec![],
            places: vec![],
            zs: vec![],
            heights: vec![],
            edges: vec![],
            carried: HashMap::new(),
        };
        for line in lines::lines(city) {
            let first = net.units.len();
            let part = net.parts.len();
            for (own, track) in line.row.parts.iter().zip(&line.tracks) {
                let from = net.units.len();
                for (q, z) in own.pts.iter().zip(&track.zs) {
                    net.vertex(city.units(*q), f64::from(*z));
                }
                net.parts.push(Part {
                    vertices: from..net.units.len(),
                    open: track.open,
                    ends: track.ends,
                });
            }
            let road = line.row.road.as_ref();
            let spans = road.map_or_else(Vec::new, |road| of_data(&road.spans));
            let own = states(&spans, net.units.len() - first, |v| net.zs[first + v]);
            net.edges.extend(own);
            net.edges.resize(net.units.len(), State::default());
            net.lines.push(Line {
                number: line.number,
                kind: line.row.kind,
                class: road.map_or(0, |road| road.class),
                subclass: road.map_or(0, |road| road.subclass),
                way: line.way,
                oneway: road.is_some_and(|road| road.oneway),
                parts: part..net.parts.len(),
                vertices: first..net.units.len(),
                spans,
                flat: line.row.zs.len() != net.units.len() - first,
                anchorless: line.anchorless,
            });
        }
        net
    }

    /// Adds a vertex at a place in units and a height in decimetres; its edge is still to come.
    pub(crate) fn vertex(&mut self, at: P, z: f64) {
        self.units.push(at);
        self.places.push(at.map(|v| v * self.unit));
        self.zs.push(z);
        self.heights.push(z / 10.);
    }

    /// The number of the line before or after which no edge goes on is the last of the line.
    pub(crate) fn edge(&self, line: usize, edge: usize) -> Option<&State> {
        let Range { start, end } = self.lines[line].vertices;
        (start..end - 1).contains(&edge).then(|| &self.edges[edge])
    }

    /// What is known of the ground under the walks on the decks of roads.
    pub fn carried(&self) -> &HashMap<usize, f64> {
        &self.carried
    }
    pub fn carry(&mut self, carried: HashMap<usize, f64>) {
        self.carried = carried;
    }

    /// How an edge lies.
    pub fn mode(&self, edge: usize) -> Mode {
        mode_of(self.heights[edge], self.heights[edge + 1])
    }

    /// How long a line is in metres from one of its vertices to another one.
    pub(crate) fn length(&self, from: usize, to: usize) -> f64 {
        (from..to).fold(0., |sum, v| {
            let [a, b] = [self.places[v], self.places[v + 1]];
            sum + hypot(b[0] - a[0], b[1] - a[1])
        })
    }

    /// The height of the ground's line under every vertex of a line, in metres: it is tied to the
    /// ground where its height is 0, at the mouths of tunnels and at its ends, and between two such
    /// places it goes straight from the one height to the other. At an end cut off the ground the
    /// place beyond the cut counts, which the file names. `held`: vertices whose height is known,
    /// since they lie on another line; so is that of a walk's on the deck of a road.
    pub fn bases(&self, line: usize, ground: &Ground, held: &[(usize, f64)]) -> Vec<f64> {
        let own = &self.lines[line];
        let mut all = vec![];
        if !self.carried.is_empty() && !own.flat {
            let of = |v: usize| held.iter().find(|h| h.0 == v).map(|h| h.1);
            let carried = own.vertices.clone().filter_map(|v| {
                let h = self.carried.get(&v)?;
                Some((v, of(v).unwrap_or(*h)))
            });
            all.extend(carried);
        }
        if !all.is_empty() {
            let others = held.iter().filter(|h| !self.carried.contains_key(&h.0));
            all.extend(others);
        }
        let held = if all.is_empty() { held } else { &all };
        let mut out = Vec::with_capacity(own.vertices.len());
        for part in &self.parts[own.parts.clone()] {
            self.part_bases(own, part, ground, held, &mut out);
        }
        out
    }

    fn part_bases(
        &self,
        line: &Line,
        part: &Part,
        ground: &Ground,
        held: &[(usize, f64)],
        out: &mut Vec<f64>,
    ) {
        /// A tie: metres along the part, the height, and the vertex that lies there.
        type Tie = (f64, f64, Option<usize>);
        let (a, n) = (part.vertices.start, part.vertices.len());
        if n == 0 {
            return;
        }
        if ground.flat() {
            out.resize(out.len() + n, 0.);
            return;
        }
        let last = n - 1;
        let mut along = vec![0.; n];
        for i in 1..n {
            let [p, q] = [self.units[a + i - 1], self.units[a + i]];
            let way = [(q[0] - p[0]) * self.unit, (q[1] - p[1]) * self.unit];
            along[i] = along[i - 1] + hypot(way[0], way[1]);
        }
        let tunnel = |i: usize| i < last && self.edges[a + i].tunnel;
        // where a way on the ground ends or begins it lies at the height of that, else above it at what the terrain has
        let lies =
            |i: usize| i < last && !tunnel(i) && self.zs[a + i] == 0. && self.zs[a + i + 1] == 0.;
        let tie = |i: usize| -> Tie {
            let p = self.places[a + i];
            let height = if (i > 0 && lies(i - 1)) || lies(i) {
                ground.surface_at(p)
            } else {
                ground.anchor_at(p)
            };
            (along[i], height, Some(i))
        };
        let beyond = |side: usize| -> Option<Tie> {
            let (away, place) = part.ends[side].beyond.filter(|b| b.0 >= 0)?;
            let own = self.units[a + if side == 0 { 0 } else { last }];
            let away = away as f64 / 100.;
            let at = if side == 0 { -away } else { along[last] + away };
            let place = [0, 1].map(|k| (own[k] + place[k] as f64) * self.unit);
            Some((at, ground.anchor_height(place)?, None))
        };
        let known = |i: usize| held.iter().find(|(v, _)| *v == a + i).map(|(_, h)| *h);
        let mut ties: Vec<Tie> = Vec::new();
        ties.extend(beyond(0));
        let before = ties.len();
        let mut ruled = vec![false; n];
        for (i, ruled) in ruled.iter_mut().enumerate() {
            let (before, after) = (i > 0 && tunnel(i - 1), tunnel(i));
            let inside = i > 0 && i < last;
            let aloft = (i == 0 && part.ends[0].aloft) || (i == last && part.ends[1].aloft);
            *ruled = self.zs[a + i] == 0.
                || (inside && before != after)
                || (!inside && !before && !after && !aloft);
            if *ruled {
                let (at, ..) = tie(i);
                ties.push(known(i).map_or_else(|| tie(i), |h| (at, h, Some(i))));
            }
        }
        let some = ties.len() > before;
        for &(v, h) in held {
            if part.vertices.contains(&v) && !ruled[v - a] {
                ties.push((along[v - a], h, Some(v - a)));
            }
        }
        if line.anchorless && !some {
            for (side, i) in [0, last].into_iter().enumerate() {
                if !part.cut(side) && (side == 0 || last > 0) {
                    ties.push(tie(i));
                }
            }
        }
        ties.extend(beyond(1));
        ties.sort_by(|a, b| a.0.total_cmp(&b.0));
        if ties.is_empty() {
            ties.push(tie(0));
            if last > 0 {
                ties.push(tie(last));
            }
        }
        out.extend((0..n).map(|i| {
            let k = ties.partition_point(|tie| tie.0 <= along[i]);
            if k == 0 {
                return ties[0].1;
            }
            let (from, below, vertex) = ties[k - 1];
            let Some(&(to, above, _)) = ties.get(k) else {
                return below;
            };
            if vertex == Some(i) {
                return below;
            }
            let long = to - from;
            let t = if long > 0. {
                (along[i] - from) / long
            } else {
                0.
            };
            below + t * (above - below)
        }));
        // What rises from the ground does not dip into it before that falls away: where the way to the next anchor leads down
        // a bank, the street would end in the land on top of it.
        let own = out.len() - n;
        let mut ahead = 0..n;
        let mut back = (0..n).rev();
        let ways: [(&mut dyn Iterator<Item = usize>, usize); 2] = [(&mut ahead, 1), (&mut back, 0)];
        for (way, before) in ways {
            let mut on = false;
            for i in way {
                let z = self.zs[a + i] / 10.;
                if z == 0. {
                    on = true;
                    continue;
                }
                if !on {
                    continue;
                }
                let least = ground.surface_at(self.places[a + i]) + z.min(FOOT_OVER_M) - z;
                on = z > 0.
                    && !tunnel(i - before)
                    && known(i).is_none()
                    && least > out[own + i] + 0.05;
                if on {
                    out[own + i] = least;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lengths_and_rounding() {
        // values of the viewer's `Math.hypot` and `Math.round`
        assert_eq!(hypot(3., -4.), 5.);
        assert_eq!(hypot(0., 0.), 0.);
        assert_eq!(hypot(3.1, 0.7), 3.1780497164141406);
        assert_eq!([2.5, -2.5, 0.4, -0.6].map(round), [3., -2., 0., -1.]);
    }

    #[test]
    fn a_road_beside_itself() {
        let turns = |apart: f64| {
            let points = [
                [0., 0.],
                [100., 0.],
                [100. + apart / 2., apart / 2.],
                [100., apart],
                [0., apart],
            ];
            room_in_turns([(&points[..], &[true; 5][..])].into_iter())
        };
        assert!((turns(10.) - 8.).abs() < 1e-9);
        let straight = [[0., 0.], [50., 1.], [100., 0.], [150., 3.]];
        let room = room_in_turns([(&straight[..], &[true; 4][..])].into_iter());
        assert_eq!(room, f64::INFINITY);
    }
}
