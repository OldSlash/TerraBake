//! Where the lines of the net meet.
//!
//! The file names no meeting points: two lines meet where the end of one lies at the place of a
//! vertex of the other, at the same height. The lines are simplified to a metre, which drops the
//! vertex of a line that goes straight on through a junction, so an end within a metre of the
//! middle of an edge lies on it too, and two roads off the ground that cross at one height meet
//! where they cross. What shares no place, or lies a step higher or lower, does not meet.
use crate::net::{Net, P, hypot};

/// Heights that differ by more than so many metres do not meet.
pub(crate) const LEVEL_M: f64 = 0.3;
/// So near to the middle of an edge, in metres, an end lies on it.
const REACH_M: f64 = 1.;
/// Metres of a cell of the grid the ends are looked for in.
const CELL_M: f64 = 32.;
/// A line does not meet itself nearer than so many metres along it.
const OWN_M: f64 = 10.;
/// The same as `LEVEL_M` in the file's decimetres.
const LEVEL: f64 = 10. * LEVEL_M + 1e-6;

/// The kind of a line that is a road; another one that crosses it off the ground does not meet it.
const ROAD_KIND: i16 = 1;

/// What a line does at a meeting point.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Does {
    /// It goes on through it.
    Through,
    /// It begins there.
    Start,
    End,
}

/// A line at a meeting point.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Member {
    pub line: usize,
    pub part: usize,
    pub vertex: usize,
    /// How far on the way from its vertex to the next one it lies, 0 to 1; 32 bits, as the viewer
    /// keeps it.
    pub along: f32,
    pub does: Does,
}

/// The meeting points: the point `k` has the members `starts[k]..starts[k + 1]`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Points {
    pub starts: Vec<usize>,
    pub members: Vec<Member>,
    /// Of every vertex the member that lies there, and of every member its point.
    at: Vec<u32>,
    point: Vec<u32>,
}
impl Points {
    /// `vertices`: how many the net has.
    fn new(starts: Vec<usize>, members: Vec<Member>, vertices: usize) -> Points {
        let mut at = vec![u32::MAX; vertices];
        let mut point = vec![0; members.len()];
        for (k, own) in starts.windows(2).enumerate() {
            for m in own[0]..own[1] {
                point[m] = k as u32;
                if members[m].along == 0. {
                    at[members[m].vertex] = m as u32;
                }
            }
        }
        Points {
            starts,
            members,
            at,
            point,
        }
    }
    /// The member that lies at a vertex.
    pub fn member_at(&self, vertex: usize) -> Option<usize> {
        let m = self.at[vertex];
        (m != u32::MAX).then_some(m as usize)
    }
    /// The point of a member.
    pub fn point_of(&self, member: usize) -> usize {
        self.point[member] as usize
    }
    pub fn len(&self) -> usize {
        self.starts.len().saturating_sub(1)
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    /// The numbers of the members of a point.
    pub fn of(&self, point: usize) -> std::ops::Range<usize> {
        self.starts[point]..self.starts[point + 1]
    }
}

/// Mixes the two numbers of a cell or a place.
fn spread(i: f64, j: f64) -> u32 {
    let k =
        (i as i64 as u32).wrapping_mul(0x9e37_79b1) ^ (j as i64 as u32).wrapping_mul(0x85eb_ca6b);
    k ^ (k >> 15)
}

/// Places by their coordinates: 0, 1, 2, ... in the order they come.
struct Places {
    slots: Vec<u32>,
    /// A bit for every place by its mixed coordinates: most vertices are at none, which is seen
    /// without looking for them.
    some: Vec<u32>,
    at: Vec<P>,
}
impl Places {
    fn new(room: usize) -> Places {
        Places {
            slots: vec![0; (2 * room).next_power_of_two().max(1024)],
            some: vec![0; 1 << 15],
            at: vec![],
        }
    }
    /// The slot a place has, or the free one it would take.
    fn slot(&self, p: P) -> usize {
        let mask = self.slots.len() - 1;
        let mut k = spread(p[0], p[1]) as usize & mask;
        while self.slots[k] != 0 && self.at[self.slots[k] as usize - 1] != p {
            k = (k + 1) & mask;
        }
        k
    }
    fn bit(p: P) -> (usize, u32) {
        let h = spread(p[0], p[1]);
        ((h >> 5) as usize & 32767, 1 << (h & 31))
    }
    fn add(&mut self, p: P) -> usize {
        let k = self.slot(p);
        if self.slots[k] == 0 {
            self.at.push(p);
            self.slots[k] = self.at.len() as u32;
            let (word, bit) = Self::bit(p);
            self.some[word] |= bit;
        }
        self.slots[k] as usize - 1
    }
    fn find(&self, p: P) -> Option<usize> {
        let (word, bit) = Self::bit(p);
        if self.some[word] & bit == 0 {
            return None;
        }
        (self.slots[self.slot(p)] as usize).checked_sub(1)
    }
}

/// Numbers by the cell of a grid, the last one put into a cell first. Two cells may share a list.
struct Cells {
    heads: Vec<u32>,
    /// A number and, one more, the place of the one put in before it.
    list: Vec<(usize, u32)>,
}
impl Cells {
    fn new() -> Cells {
        Cells {
            heads: vec![0; 65536],
            list: vec![],
        }
    }
    fn put(&mut self, i: f64, j: f64, value: usize) {
        let head = &mut self.heads[spread(i, j) as usize & 65535];
        self.list.push((value, *head));
        *head = self.list.len() as u32;
    }
    fn of(&self, i: f64, j: f64) -> impl Iterator<Item = usize> + '_ {
        let mut next = self.heads[spread(i, j) as usize & 65535];
        std::iter::from_fn(move || {
            let (value, before) = *self.list.get((next as usize).checked_sub(1)?)?;
            next = before;
            Some(value)
        })
    }
}

/// The cells between two places along an axis.
fn cells(from: f64, to: f64) -> impl Iterator<Item = f64> {
    (from as i64..=to as i64).map(|n| n as f64)
}

/// A member while the places are gathered: with its height in decimetres and, one more, the number
/// of the member at the same place that came before it.
struct Found {
    member: Member,
    height: f64,
    before: u32,
}

/// The lines at every place.
struct Gathered<'a> {
    net: &'a Net,
    places: Places,
    /// Of every place its last member and one more, and whether a line ends there.
    heads: Vec<u32>,
    ends: Vec<bool>,
    found: Vec<Found>,
}

impl Gathered<'_> {
    fn join(&mut self, place: usize, member: Member, height: f64) {
        let before = self.heads[place];
        self.found.push(Found {
            member,
            height,
            before,
        });
        self.heads[place] = self.found.len() as u32;
    }

    /// The members of a place, the last one first.
    fn at(&self, place: usize) -> impl Iterator<Item = (usize, &Found)> {
        let mut next = self.heads[place];
        std::iter::from_fn(move || {
            let m = (next as usize).checked_sub(1)?;
            let found = &self.found[m];
            next = found.before;
            Some((m, found))
        })
    }

    /// The way along a line from its vertex `w` to a place on its edge `v`.
    fn way(&self, w: usize, v: usize, t: f64) -> f64 {
        let long = |n: usize| {
            let [a, b] = [self.net.units[n], self.net.units[n + 1]];
            hypot(b[0] - a[0], b[1] - a[1])
        };
        let (range, part) = if w <= v {
            (w..v, t)
        } else {
            (v + 1..w, 1. - t)
        };
        range.fold(part * long(v), |sum, n| sum + long(n))
    }

    /// Whether an end at the place lies at that height, and the line is not there already: it may
    /// end on itself, but not `t` along an edge that it reaches within `OWN_M` of its end, as a hook
    /// at its end does.
    fn meets(&self, place: usize, line: usize, edge: usize, t: f64, height: f64) -> bool {
        let mut level = false;
        for (
            _,
            Found {
                member, height: h, ..
            },
        ) in self.at(place)
        {
            let w = member.vertex;
            let ends = member.does != Does::Through;
            if member.line == line
                && (!ends
                    || w == edge
                    || w == edge + 1
                    || self.way(w, edge, t) < OWN_M / self.net.unit)
            {
                return false;
            }
            level |= ends && (h - height).abs() <= LEVEL;
        }
        level
    }

    /// The lines that pass an end in the middle of an edge, and have no vertex there.
    fn near_edges(&mut self) {
        let cell = CELL_M / self.net.unit;
        let reach = REACH_M / self.net.unit;
        let mut grid = Cells::new();
        for (place, p) in self.places.at.iter().enumerate() {
            if self.ends[place] {
                grid.put((p[0] / cell).floor(), (p[1] / cell).floor(), place);
            }
        }
        let net = self.net;
        for (line, own) in net.lines.iter().enumerate() {
            for part in own.parts.clone() {
                let vertices = net.parts[part].vertices.clone();
                for v in vertices.start..vertices.end.saturating_sub(1) {
                    self.near_edge(&grid, (cell, reach), line, part, v);
                }
            }
        }
    }

    fn near_edge(
        &mut self,
        grid: &Cells,
        (cell, reach): (f64, f64),
        line: usize,
        part: usize,
        v: usize,
    ) {
        let net = self.net;
        let ([ax, ay], [bx, by]) = (net.units[v], net.units[v + 1]);
        let (dx, dy) = (bx - ax, by - ay);
        let long = dx * dx + dy * dy;
        if long == 0. {
            return;
        }
        let i0 = ((ax.min(ax + dx) - reach) / cell).floor();
        let i1 = ((ax.max(ax + dx) + reach) / cell).floor();
        for i in cells(i0, i1) {
            // the part of the edge over this column of cells
            let (mut y0, mut y1) = (ay, ay + dy);
            if dx != 0. && i1 > i0 {
                let s = dx.signum();
                let side =
                    |i: f64, by: f64| ay + dy * ((i * cell + by * reach - ax) / dx).clamp(0., 1.);
                y0 = side(if s > 0. { i } else { i + 1. }, -s);
                y1 = side(if s > 0. { i + 1. } else { i }, s);
            }
            let j1 = ((y0.max(y1) + reach) / cell).floor();
            for j in cells(((y0.min(y1) - reach) / cell).floor(), j1) {
                for place in grid.of(i, j) {
                    let [px, py] = self.places.at[place];
                    let (px, py) = (px - ax, py - ay);
                    let t = (px * dx + py * dy) / long;
                    let off = px * dy - py * dx;
                    if t <= 0. || t >= 1. || off * off > reach * reach * long {
                        continue;
                    }
                    let height = net.zs[v] + t * (net.zs[v + 1] - net.zs[v]);
                    if self.meets(place, line, v, t, height) {
                        let member = Member {
                            line,
                            part,
                            vertex: v,
                            along: t as f32,
                            does: Does::Through,
                        };
                        self.join(place, member, height);
                    }
                }
            }
        }
    }

    /// The members of a place that lie at one height are a point of their own.
    fn by_height(self) -> Points {
        let mut starts = vec![0];
        let mut members = Vec::with_capacity(self.found.len());
        let mut here: Vec<(f64, usize)> = vec![];
        for place in 0..self.heads.len() {
            here.clear();
            here.extend(self.at(place).map(|(m, found)| (found.height, m)));
            if here.len() < 2 {
                continue;
            }
            // from the lowest to the highest, and of those at one height the first that came
            here.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            for level in here.chunk_by(|a, b| b.0 - a.0 <= LEVEL) {
                if level.len() > 1 {
                    let own = level.iter().map(|(_, m)| self.found[*m].member);
                    members.extend(own);
                    starts.push(members.len());
                }
            }
        }
        Points::new(starts, members, self.net.units.len())
    }
}

/// Where the middles of two edges of roads off the ground cross at one height: the place, the
/// member there and its height, both lines in turn.
fn crossings(net: &Net, places: &mut Places) -> Vec<(usize, Member, f64)> {
    let mut edges: Vec<(usize, usize, usize)> = vec![]; // line, part and vertex
    for (line, own) in net.lines.iter().enumerate() {
        if own.flat || own.kind != ROAD_KIND {
            continue;
        }
        for part in own.parts.clone() {
            let vertices = net.parts[part].vertices.clone();
            for v in vertices.start..vertices.end.saturating_sub(1) {
                if !net.edges[v].hidden() && (net.zs[v] != 0. || net.zs[v + 1] != 0.) {
                    edges.push((line, part, v));
                }
            }
        }
    }
    let cell = CELL_M / net.unit;
    let mut grid = Cells::new();
    let mut out = vec![];
    for n in 0..edges.len() {
        let v = edges[n].2;
        let (a, b) = (net.units[v], net.units[v + 1]);
        let range = |k: usize| {
            let from = (a[k].min(b[k]) / cell).floor();
            cells(from, (a[k].max(b[k]) / cell).floor())
        };
        for i in range(0) {
            for j in range(1) {
                for m in grid.of(i, j) {
                    if let Some((p, own)) = crossing(net, edges[m], edges[n], [i, j]) {
                        let place = places.add(p);
                        out.extend(own.map(|(member, height)| (place, member, height)));
                    }
                }
                grid.put(i, j, n);
            }
        }
    }
    out
}

type Crossing = (P, [(Member, f64); 2]);

/// Where two edges cross in the cell `at`, if they do at one height and not beside a vertex, where
/// the lines meet or do not.
fn crossing(
    net: &Net,
    (f, p, v): (usize, usize, usize),
    (g, q, w): (usize, usize, usize),
    at: P,
) -> Option<Crossing> {
    if f == g {
        return None;
    }
    let cell = CELL_M / net.unit;
    let reach = REACH_M / net.unit;
    let way = |v: usize| {
        let (a, b) = (net.units[v], net.units[v + 1]);
        (b[0] - a[0], b[1] - a[1])
    };
    let ((dx, dy), (ex, ey)) = (way(v), way(w));
    let (a, b) = (net.units[v], net.units[w]);
    let (cx, cy) = (b[0] - a[0], b[1] - a[1]);
    let area = dx * ey - dy * ex;
    let (long, wide) = (hypot(dx, dy), hypot(ex, ey));
    if area.abs() < 0.1 * long * wide {
        return None;
    }
    let t = (cx * ey - cy * ex) / area;
    let u = (cx * dy - cy * dx) / area;
    if t.min(1. - t) * long < reach || u.min(1. - u) * wide < reach {
        return None;
    }
    let place = [a[0] + t * dx, a[1] + t * dy];
    if place.map(|v| (v / cell).floor()) != at {
        return None; // told in the cell it lies in
    }
    let height = |v: usize, t: f64| net.zs[v] + t * (net.zs[v + 1] - net.zs[v]);
    let (h, k) = (height(v, t), height(w, u));
    if (h - k).abs() > LEVEL {
        return None;
    }
    let member = |line, part, vertex, along: f64| Member {
        line,
        part,
        vertex,
        along: along as f32,
        does: Does::Through,
    };
    Some((place, [(member(f, p, v, t), h), (member(g, q, w, u), k)]))
}

/// The meeting points of a net.
pub fn points(net: &Net) -> Points {
    // the places where a line begins or ends, and the vertices of what is off the ground
    let aloft: usize = net
        .lines
        .iter()
        .filter(|line| !line.flat)
        .map(|line| line.vertices.len())
        .sum();
    let mut places = Places::new(2 * net.parts.len() + 2 * aloft);
    for part in &net.parts {
        if part.vertices.len() < 2 {
            continue;
        }
        let (a, b) = (part.first(), part.last());
        if !part.cut(0) {
            places.add(net.units[a]);
        }
        if !part.cut(1) {
            places.add(net.units[b]);
        }
        for v in a + 1..b {
            if net.zs[v] != 0. {
                places.add(net.units[v]);
            }
        }
    }
    let crossed = crossings(net, &mut places);
    let count = places.at.len();
    let mut all = Gathered {
        net,
        places,
        heads: vec![0; count],
        ends: vec![false; count],
        found: vec![],
    };
    for (line, own) in net.lines.iter().enumerate() {
        for number in own.parts.clone() {
            all.vertices_of(line, number);
        }
    }
    all.near_edges();
    for (place, member, height) in crossed {
        all.join(place, member, height);
    }
    all.by_height()
}

impl Gathered<'_> {
    /// Joins the vertices of a part to the places they lie at.
    fn vertices_of(&mut self, line: usize, number: usize) {
        let net = self.net;
        let part = &net.parts[number];
        if part.vertices.len() < 2 {
            return;
        }
        let (a, b) = (part.first(), part.last());
        for v in a..=b {
            let Some(place) = self.places.find(net.units[v]) else {
                continue;
            };
            if (v == a && part.cut(0)) || (v == b && part.cut(1)) {
                continue;
            }
            // a vertex that is there twice is one place of its line: the end, if it is one
            let inside = v > a && v < b;
            if (inside && net.units[v] == net.units[v - 1])
                || (inside && (v..b).all(|v| net.units[v] == net.units[v + 1]))
            {
                continue;
            }
            let does = match v {
                _ if v == a => Does::Start,
                _ if v == b => Does::End,
                _ => Does::Through,
            };
            self.ends[place] |= does != Does::Through;
            let member = Member {
                line,
                part: number,
                vertex: v,
                along: 0.,
                does,
            };
            self.join(place, member, net.zs[v]);
        }
    }
}

/// The same points in a net whose lines got more vertices, at equal distances along their edges:
/// `added[line]`, the place each vertex the line had takes among those it has now; empty for a
/// line that got none.
pub fn with_added(points: &Points, before: &Net, after: &Net, added: &[Vec<usize>]) -> Points {
    let mut members = points.members.clone();
    for member in &mut members {
        let own = member.vertex - before.lines[member.line].vertices.start;
        let from = after.lines[member.line].vertices.start;
        let places = &added[member.line];
        if places.is_empty() {
            member.vertex = from + own;
            continue;
        }
        let along = f64::from(member.along);
        let pieces = if along == 0. {
            1
        } else {
            places[own + 1] - places[own]
        };
        let n = (along * pieces as f64).floor().min((pieces - 1) as f64);
        member.vertex = from + places[own] + n as usize;
        member.along = (along * pieces as f64 - n) as f32;
    }
    Points::new(points.starts.clone(), members, after.units.len())
}
