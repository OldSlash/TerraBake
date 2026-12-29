//! What a level above 0 without a bridge flag means for the height. A stretch of it lies on the
//! ground, unless it is held up: between two places at most `held_m` apart along the line, at each
//! of which it crosses over a lower line or joins a bridge, with no street on the ground between
//! them. Up to `FAR` times as far apart it
//! is held up where nothing on the ground meets it, so that it has none to come down to; there an
//! end that nothing meets counts as one of the two places. A crossing between two streets on the
//! ground too near for the line to climb over it lies on the ground too. A railway stands at its
//! level unless a road on the ground meets it, and so do the tracks of a tram side by side
//! (`railway`).
//!
//! How far it looks, for a height may depend on the network within the margin only: a crossing is
//! judged by the streets within `held_m` of it, a railway by the roads within `held_m` along its
//! tracks and `ACROSS_M` across them, and a stretch by two of these at most `FAR` times `held_m`
//! apart. `bake` takes what this is more than `held_m` from the way a bound travels on from such a
//! stretch, so that all of it lies within twice `reach_m` and `held_m`. The streets on the ground
//! come first, from the connectors alone, then the crossings and the railways, then what is held: no
//! result depends on an order.
//!
//! A bridge whose level the data do not say is judged by the same places (`unsaid`).
use super::*;
use railway::Verdict;

pub(super) mod railway;

/// How many times `held_m` two places may lie apart that hold up a stretch without ground to come
/// down to.
const FAR: f64 = 3.;
/// How far a target looks, in metres.
pub(super) fn look(held_m: f64) -> f64 {
    (FAR + 1.) * held_m + railway::ACROSS_M + order::SHORT_M
}
/// Two places nearer than this are one: a little more than the distance within which `insert`
/// takes an existing vertex.
const SAME_PLACE_M: f64 = 0.06;

/// A place where two edges of different lines cross without a shared connector.
pub(super) struct Meeting {
    /// The level of the upper line: the heights are settled from the lowest up. Of one level those
    /// come last in which a deck passes over a stretch on the ground.
    pub order: (i32, bool),
    /// The line and the edge.
    pub upper: (usize, usize),
    pub lower: (usize, usize),
    pub point: P,
}

/// Roads, rail or walks: a stretch goes on through lines of its own kind.
pub(super) fn kind(l: &Segment) -> usize {
    if l.row.kind == 2 {
        1
    } else if l.light {
        2
    } else {
        0
    }
}

/// The class `tram` of `classes.json`.
const TRAM: u8 = 6;
pub(super) fn is_tram(l: &Segment) -> bool {
    kind(l) == 1 && l.row.road.as_ref().is_some_and(|r| r.class == TRAM)
}

/// The class `light_rail`, whose tracks lie in streets as those of a tram do.
const LIGHT_RAIL: u8 = 4;
pub(super) fn in_street(l: &Segment) -> bool {
    is_tram(l) || kind(l) == 1 && l.row.road.as_ref().is_some_and(|r| r.class == LIGHT_RAIL)
}

/// What meets at a node that a stretch with only a level touches.
#[derive(Clone, Copy, Default)]
struct Node {
    /// the edges with only a level, by kind
    alone: [u32; 3],
    /// all edges that meet here, and whether one of them lies on the ground or below it
    edges: u32,
    low: bool,
    /// roads and railways on the ground, and the roads among them
    streets: u32,
    roads: u32,
    /// decks by their own flags, heavy and light, and whether one runs on through the node
    decks: [u32; 2],
    through: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Place {
    Free,
    Ground,
    /// a bridge goes on from here
    Bridge,
    /// a lower line crosses under it, or the tracks of a railway stand from here on
    Up,
    /// an end that nothing meets
    End,
}
/// Whether a line goes on from a place as something other than it came.
fn holds(p: Place) -> bool {
    matches!(p, Place::Ground | Place::Bridge | Place::Up)
}
impl Node {
    fn place(&self, kind: usize) -> Place {
        // a footbridge holds up walks only
        let [heavy, light] = self.decks;
        let decks = if kind == 2 { heavy + light } else { heavy };
        // the end of a bridge comes down where streets on the ground meet (`pins`)
        let lands = !self.through
            && (heavy == 1 && light == 0 && self.streets >= 2
                || heavy == 0 && light > 0 && self.streets >= 1);
        if decks > 0 && !lands {
            Place::Bridge
        } else if self.streets > 0 && (self.alone[kind] >= 2 || decks > 0) {
            Place::Ground
        } else if self.edges == 1 {
            Place::End
        } else {
            Place::Free
        }
    }
}

/// A piece of an edge between two vertices or places inside it.
struct Piece {
    ends: [usize; 2],
    /// the line and the edge, and the piece's ends in metres from the edge's first vertex
    edge: (usize, usize),
    part: railway::Part,
}
impl Piece {
    fn length(&self) -> f64 {
        self.part[1] - self.part[0]
    }
}
/// The stretches with only a level as a graph. Its vertices are the nodes they touch, one for
/// each kind, then the crossings inside their edges.
#[derive(Default)]
struct Graph {
    pieces: Vec<Piece>,
    /// the pieces at each vertex
    at: Vec<Vec<usize>>,
}
/// The two nearest places from which a way arrives, with its length; no two the same place.
type Arrivals = [Option<(f64, usize)>; 2];

impl Graph {
    /// Such edges of the lines `own` with the places inside them, which are in order.
    fn of(
        lines: &[Segment],
        own: &[usize],
        such: impl Fn(&Edge) -> bool,
        inside: &[Inside],
        vertex: impl Fn(usize, usize) -> usize,
        vertices: usize,
    ) -> Self {
        let mut graph = Self {
            pieces: vec![],
            at: vec![vec![]; vertices],
        };
        let mut next = inside.iter().peekable();
        for &k in own {
            let l = &lines[k];
            for (j, _) in l.edges.iter().enumerate().filter(|(_, e)| such(e)) {
                let mut from = (vertex(l.ids[j], kind(l)), 0.);
                let mut to = |v: usize, at: f64| {
                    for end in [from.0, v] {
                        if graph.at[end].last() != Some(&graph.pieces.len()) {
                            graph.at[end].push(graph.pieces.len());
                        }
                    }
                    graph.pieces.push(Piece {
                        ends: [from.0, v],
                        edge: (k, j),
                        part: [from.1, at],
                    });
                    from = (v, at);
                };
                while let Some(c) = next.next_if(|c| (c.line, c.edge) == (k, j)) {
                    to(c.vertex, c.at);
                }
                let end = len(l.pts[j], l.pts[j + 1]);
                to(vertex(l.ids[j + 1], kind(l)), end);
            }
        }
        graph
    }
    /// For each piece, for each of its ends, the nearest places whose ways arrive there through
    /// the piece, none longer than `limit`. No way turns back or goes on through a place where
    /// `stops`.
    fn arrivals(&self, starts: &[bool], stops: &[bool], limit: f64) -> Vec<[Arrivals; 2]> {
        #[derive(PartialEq)]
        struct Way(f64, usize, usize);
        impl Eq for Way {}
        impl PartialOrd for Way {
            fn partial_cmp(&self, b: &Self) -> Option<Cmp> {
                Some(self.cmp(b))
            }
        }
        impl Ord for Way {
            fn cmp(&self, b: &Self) -> Cmp {
                (b.0.total_cmp(&self.0)).then_with(|| (b.1, b.2).cmp(&(self.1, self.2)))
            }
        }
        let mut found = vec![[[None; 2]; 2]; self.pieces.len()];
        let mut heap = BinaryHeap::new();
        // a way over a piece, away from the vertex
        let out = |heap: &mut BinaryHeap<Way>, vertex: usize, piece: usize, way: f64, from| {
            let ends = self.pieces[piece].ends;
            let way = way + self.pieces[piece].length();
            if way <= limit {
                // both ways round a piece that ends where it starts
                for (side, _) in ends.iter().enumerate().filter(|&(_, &v)| v == vertex) {
                    heap.push(Way(way, 2 * piece + 1 - side, from));
                }
            }
        };
        for (v, pieces) in self.at.iter().enumerate().filter(|&(v, _)| starts[v]) {
            for &p in pieces {
                out(&mut heap, v, p, 0., v);
            }
        }
        while let Some(Way(way, end, from)) = heap.pop() {
            let (piece, side) = (end / 2, end % 2);
            let known: &mut Arrivals = &mut found[piece][side];
            match known {
                [None, _] => known[0] = Some((way, from)),
                [Some((_, first)), None] if *first != from => known[1] = Some((way, from)),
                _ => continue,
            }
            let v = self.pieces[piece].ends[side];
            if !stops[v] {
                for &p in self.at[v].iter().filter(|&&p| p != piece) {
                    out(&mut heap, v, p, way, from);
                }
            }
        }
        found
    }
    /// The ways that arrive at the vertex through each of its pieces.
    fn arriving<'a>(
        &'a self,
        found: &'a [[Arrivals; 2]],
        vertex: usize,
    ) -> impl Iterator<Item = (usize, f64, usize)> + 'a {
        self.at[vertex].iter().flat_map(move |&p| {
            (0..2)
                .filter(move |&side| self.pieces[p].ends[side] == vertex)
                .flat_map(move |side| found[p][side].into_iter().flatten())
                .map(move |(way, from)| (p, way, from))
        })
    }
}

/// A place inside an edge: a crossing, or where the tracks of a railway begin to stand.
struct Inside {
    line: usize,
    edge: usize,
    /// metres from the edge's first vertex
    at: f64,
    vertex: usize,
}

/// Lays the stretches with only a level on the ground where nothing holds them up: their edges
/// become ground at height 0, an edge that changes inside gets a vertex there. Of the `meetings`
/// those go away whose upper line lies on the ground between two streets; the edges of the others,
/// and of the lines of `equal` level, follow the vertices added. Gives whether a line got a vertex,
/// at how many places a crossing lies on the ground, and the number of nodes with the vertices added.
pub(super) fn settle(
    lines: &mut [Segment],
    nodes: usize,
    meetings: &mut Vec<Meeting>,
    equal: &mut [Meeting],
    held_m: f64,
) -> (bool, usize, usize) {
    // the nodes these stretches touch
    let mut number = vec![u32::MAX; nodes];
    let mut seen: Vec<Node> = vec![];
    let mut own = vec![];
    for (i, l) in lines.iter().enumerate() {
        let k = kind(l);
        for (j, _) in l.edges.iter().enumerate().filter(|(_, e)| e.alone) {
            if own.last() != Some(&i) {
                own.push(i);
            }
            for &id in &l.ids[j..=j + 1] {
                let n = &mut number[id];
                if *n == u32::MAX {
                    *n = seen.len() as u32;
                    seen.push(Node::default());
                }
                let n = &mut seen[*n as usize];
                n.alone[k] += 1;
            }
        }
    }
    if own.is_empty() {
        return (false, 0, nodes);
    }
    // what else meets there
    for l in lines.iter() {
        for (i, &id) in l.ids.iter().enumerate() {
            let Some(n) = seen.get_mut(number[id] as usize) else {
                continue;
            };
            // a bridge as low as its road holds nothing up
            let deck = |e: &&Edge| e.cat == DECK && !e.alone && !e.low;
            let edges = &l.edges[i.saturating_sub(1)..(i + 1).min(l.edges.len())];
            let decks = edges.iter().filter(deck).count();
            n.edges += edges.len() as u32;
            n.low |= edges.iter().any(|e| e.cat != DECK || e.low);
            if !l.steps {
                n.decks[usize::from(l.light)] += decks as u32;
                n.through |= decks == 2;
            }
            if !l.light {
                let ground = edges.iter().filter(|e| e.cat == GROUND).count() as u32;
                n.streets += ground;
                n.roads += if kind(l) == 0 { ground } else { 0 };
            }
        }
    }
    let vertex = |id: usize, kind: usize| number[id] as usize * 3 + kind;

    // the crossings under them: at a vertex, or inside an edge
    let mut place: Vec<Place> = seen
        .iter()
        .flat_map(|n| (0..3).map(|k| n.place(k)))
        .collect();
    // how far the line runs from the ground up over the highest of the lines it crosses there
    let mut climb = vec![f64::NEG_INFINITY; place.len()];
    let mut inside: Vec<Inside> = vec![];
    // the vertex of each meeting whose upper line has only a level
    let mut vertices = vec![None; meetings.len()];
    let upper_at = |lines: &[Segment], m: &Meeting| len(lines[m.upper.0].pts[m.upper.1], m.point);
    let mut order: Vec<usize> = (0..meetings.len())
        .filter(|&i| {
            let (k, m) = meetings[i].upper;
            lines[k].edges[m].alone
        })
        .collect();
    order.sort_by(|&a, &b| {
        let [x, y] = [&meetings[a], &meetings[b]];
        (x.upper.cmp(&y.upper))
            .then(upper_at(lines, x).total_cmp(&upper_at(lines, y)))
            .then(a.cmp(&b))
    });
    for i in order {
        let m = &meetings[i];
        let (k, e) = m.upper;
        let (u, l) = (&lines[k], &lines[m.lower.0]);
        let at = upper_at(lines, m);
        let v = if at <= SAME_PLACE_M {
            vertex(u.ids[e], kind(u))
        } else if len(u.pts[e], u.pts[e + 1]) - at <= SAME_PLACE_M {
            vertex(u.ids[e + 1], kind(u))
        } else if let Some(last) = inside.last()
            && (last.line, last.edge) == m.upper
            && at - last.at <= SAME_PLACE_M
        {
            last.vertex
        } else {
            inside.push(Inside {
                line: k,
                edge: e,
                at,
                vertex: place.len(),
            });
            place.push(Place::Free);
            climb.push(f64::NEG_INFINITY);
            place.len() - 1
        };
        vertices[i] = Some(v);
        // over the lower line as it lies when it has only a level itself: on the ground
        let lower = &l.edges[m.lower.1];
        let below = if lower.alone { 0. } else { lower.target };
        climb[v] = climb[v].max((below + l.clearance + u.thickness) / u.grade);
    }

    // beneath a bridge of its own level such a stretch lies on the ground
    let firsts = place.len();
    for m in equal.iter() {
        for (own, other) in [(m.upper, m.lower), (m.lower, m.upper)] {
            let ([k, o], e) = ([own.0, other.0].map(|k| &lines[k]), own.1);
            let rails = kind(k) == 1 && kind(o) == 1;
            if !k.edges[e].alone
                || !o.edges[other.1].bridge
                || rails
                || order::joined(lines, own, other, m.point)
            {
                continue;
            }
            inside.push(Inside {
                line: own.0,
                edge: e,
                at: len(k.pts[e], m.point),
                vertex: place.len(),
            });
            place.push(Place::Ground);
            climb.push(f64::NEG_INFINITY);
        }
    }
    if place.len() > firsts {
        inside
            .sort_by(|a, b| ((a.line, a.edge).cmp(&(b.line, b.edge))).then(a.at.total_cmp(&b.at)));
    }
    let graph = Graph::of(lines, &own, |e| e.alone, &inside, vertex, place.len());

    // the crossings between two streets too near to climb over them
    let ground: Vec<bool> = place.iter().map(|&p| p == Place::Ground).collect();
    let stops: Vec<bool> = place.iter().map(|&p| holds(p)).collect();
    let streets = graph.arrivals(&ground, &stops, held_m);
    for v in (0..place.len()).filter(|&v| climb[v] > f64::NEG_INFINITY) {
        if !holds(place[v]) {
            let ways: Vec<_> = graph.arriving(&streets, v).collect();
            let near = ways.iter().any(|&(p, way, from)| {
                way < climb[v] && (ways.iter()).any(|&(q, _, other)| q != p && other != from)
            });
            place[v] = if near { Place::Ground } else { Place::Up };
        }
    }

    // the railways, which come down where a road on the ground is near
    let roads: Vec<bool> = (ground.iter().enumerate())
        .map(|(v, &g)| g && seen.get(v / 3).is_none_or(|n| n.roads > 0))
        .collect();
    let ways = graph.arrivals(&roads, &roads, held_m);
    let mut down = BTreeMap::<(usize, usize), Vec<railway::Part>>::new();
    for (p, piece) in graph.pieces.iter().enumerate() {
        let (k, j) = piece.edge;
        if kind(&lines[k]) != 1 {
            continue;
        }
        // as far as the track takes to come down, and a metre more, so that the tracks beside it are
        // free that far too; no farther than it may look
        let run = (lines[k].edges[j].target / lines[k].grade + 1.).min(held_m);
        let [a, b] = piece.ends.map(|v| {
            let ways = graph.arriving(&ways, v).filter(|w| w.0 != p);
            let near = ways.map(|w| w.1).fold(run, f64::min);
            if roads[v] { run } else { run - near }
        });
        let [from, to] = piece.part;
        for part in [[from, (from + a).min(to)], [(to - b).max(from), to]] {
            if part[1] > part[0] {
                down.entry(piece.edge).or_default().push(part);
            }
        }
    }
    let railways = railway::judge(lines, &down);
    for c in &inside {
        if let Some(r) = railways.get(&(c.line, c.edge)) {
            if Verdict::within(&r.up, c.at) {
                place[c.vertex] = Place::Up;
            } else if Verdict::within(&r.down, c.at) {
                place[c.vertex] = Place::Ground;
            }
        }
    }
    // where they begin to stand they hold the line up beyond
    let crossings = inside.len();
    for (&(k, j), r) in &railways {
        let (l, length) = (&lines[k], len(lines[k].pts[j], lines[k].pts[j + 1]));
        for &at in r.up.as_flattened() {
            let v = if at <= SAME_PLACE_M {
                vertex(l.ids[j], 1)
            } else if at >= length - SAME_PLACE_M {
                vertex(l.ids[j + 1], 1)
            } else {
                let first = inside[..crossings].partition_point(|c| (c.line, c.edge) < (k, j));
                let known = (inside[first..crossings].iter())
                    .take_while(|c| (c.line, c.edge) == (k, j))
                    .find(|c| (c.at - at).abs() <= SAME_PLACE_M);
                known.map(|c| c.vertex).unwrap_or_else(|| {
                    place.push(Place::Free);
                    inside.push(Inside {
                        line: k,
                        edge: j,
                        at,
                        vertex: place.len() - 1,
                    });
                    place.len() - 1
                })
            };
            if !holds(place[v]) {
                place[v] = Place::Up;
            }
        }
    }
    inside.sort_by(|a, b| ((a.line, a.edge).cmp(&(b.line, b.edge))).then(a.at.total_cmp(&b.at)));
    climb.resize(place.len(), f64::NEG_INFINITY);
    let flat = (climb.iter().zip(&place))
        .filter(|&(&c, &p)| c > f64::NEG_INFINITY && p == Place::Ground)
        .count();
    let graph = Graph::of(lines, &own, |e| e.alone, &inside, vertex, place.len());

    // what lies between two places that hold it up; farther apart too, and from one of them to an
    // end that nothing meets, where nothing on the ground meets it that it could come down to
    let up = |p: Place| matches!(p, Place::Bridge | Place::Up);
    let ways = |starts: &dyn Fn(usize) -> bool, limit: f64| {
        let starts: Vec<bool> = (0..place.len()).map(starts).collect();
        let stops: Vec<bool> = (place.iter().zip(&starts))
            .map(|(&p, &s)| s || holds(p) || p == Place::End)
            .collect();
        let ways = graph.arrivals(&starts, &stops, limit);
        (starts, stops, ways)
    };
    let far = FAR * held_m;
    let two = ways(&|v| up(place[v]), held_m);
    let ends = ways(&|v| up(place[v]) || place[v] == Place::End, far);
    let low = |v: usize| seen.get(v / 3).is_some_and(|n| n.low) && !up(place[v]);
    let ground = ways(&low, far);
    // the ways that come to each end of a piece from beyond it
    let beyond = |p: usize, (starts, stops, ways): &(Vec<bool>, Vec<bool>, Vec<_>)| {
        graph.pieces[p].ends.map(|v| -> Vec<(f64, usize)> {
            if starts[v] {
                vec![(0., v)]
            } else if stops[v] {
                vec![]
            } else {
                let ways = graph.arriving(ways, v);
                ways.filter(|w| w.0 != p).map(|w| (w.1, w.2)).collect()
            }
        })
    };
    let between = |p: usize, ways: &(Vec<bool>, Vec<bool>, Vec<_>), most: f64| {
        let [a, b] = beyond(p, ways);
        a.iter().any(|x| {
            b.iter().any(|y| {
                let ends = [x.1, y.1].iter().all(|&v| place[v] == Place::End);
                x.1 != y.1 && !ends && x.0 + graph.pieces[p].length() + y.0 <= most
            })
        })
    };
    let held: Vec<bool> = (graph.pieces.iter().enumerate())
        .map(|(p, piece)| {
            let middle = (piece.part[0] + piece.part[1]) / 2.;
            // a railway is judged already
            if let Some(r) = railways.get(&piece.edge) {
                if Verdict::within(&r.up, middle) {
                    return true;
                } else if Verdict::within(&r.down, middle) {
                    return false;
                }
            }
            between(p, &two, held_m)
                || between(p, &ends, far) && beyond(p, &ground).iter().all(|w| w.is_empty())
        })
        .collect();

    // the edges as they are now; one that changes inside is parted there
    let mut parted = HashMap::new();
    let mut count = nodes;
    let mut pieces = graph.pieces.iter().zip(&held).peekable();
    for &k in &own {
        let mut breaks: Vec<(usize, f64)> = vec![];
        let mut edges = vec![];
        for (j, e) in lines[k].edges.iter().enumerate() {
            let laid = |up: bool| Edge {
                cat: if up { DECK } else { GROUND },
                target: if up { e.target } else { 0. },
                ..*e
            };
            if !e.alone {
                edges.push(*e);
                continue;
            }
            let mut last = None;
            while let Some((piece, &up)) = pieces.next_if(|(p, _)| p.edge == (k, j)) {
                if last != Some(up) {
                    if last.is_some() {
                        breaks.push((j, piece.part[0]));
                    }
                    edges.push(laid(up));
                    last = Some(up);
                }
            }
        }
        let l = &mut lines[k];
        l.edges = edges;
        if !breaks.is_empty() {
            let at = cumulative(&l.pts, len);
            let (pts, _, ids) = insert(
                &l.pts,
                &at,
                breaks.iter().map(|&(j, x)| at[j] + x).collect(),
                0.05,
            );
            debug_assert_eq!(pts.len(), l.edges.len() + 1);
            // a vertex added is a node of its own
            let mut all: Vec<usize> = (count..count + pts.len()).collect();
            count += pts.len();
            for (&at, &id) in ids.iter().zip(&l.ids) {
                all[at] = id;
            }
            l.ids = all;
            parted.insert(k, (std::mem::replace(&mut l.pts, pts), breaks));
            remap(l, &ids);
        }
    }

    // the meetings on the new edges, at a vertex added the higher of the two
    let new_edge = |lines: &[Segment], (k, j): (usize, usize), point: P| {
        let Some((pts, breaks)) = parted.get(&k) else {
            return (k, j);
        };
        let at = len(pts[j], point);
        let before = breaks.partition_point(|b| b.0 < j);
        let mut edge = j + before;
        for b in breaks[before..].iter().filter(|b| b.0 == j) {
            if at > b.1 + SAME_PLACE_M
                || at > b.1 - SAME_PLACE_M && lines[k].edges[edge].cat == GROUND
            {
                edge += 1;
            }
        }
        (k, edge)
    };
    let mut stays = vertices
        .iter()
        .map(|v| v.is_none_or(|v| place[v] != Place::Ground));
    meetings.retain(|_| stays.next().unwrap_or(true));
    for m in meetings.iter_mut().chain(equal) {
        m.upper = new_edge(lines, m.upper, m.point);
        m.lower = new_edge(lines, m.lower, m.point);
    }
    (!parted.is_empty(), flat, count)
}

/// The longest edge of a bridge whose level the data do not say: it has one height.
const EDGE_M: f64 = 25.;

/// Divides the long edges of such bridges, whose height may change within them. Vertices at which none
/// does go again as the line is simplified.
pub(super) fn divide(lines: &mut [Segment]) {
    for l in lines {
        if l.edges.iter().all(|e| !e.unsaid) {
            continue;
        }
        let at = cumulative(&l.pts, len);
        let mut places = vec![];
        for (j, _) in l.edges.iter().enumerate().filter(|(_, e)| e.unsaid) {
            let length = at[j + 1] - at[j];
            let parts = (length / EDGE_M).ceil();
            places.extend((1..parts as usize).map(|k| at[j] + length * k as f64 / parts));
        }
        if places.is_empty() {
            continue;
        }
        let (pts, _, ids) = insert(&l.pts, &at, places, 0.05);
        l.pts = pts;
        remap(l, &ids);
        let edges = ids.windows(2).zip(&l.edges);
        l.edges = edges
            .flat_map(|(w, e)| std::iter::repeat_n(*e, w[1] - w[0]))
            .collect();
    }
}

/// Gives the bridges whose level the data do not say the height of one level, `up`, between two places
/// at most `FAR` times `held_m` apart along them, at each of which one crosses over a road or a railway
/// or joins a higher deck. Elsewhere they keep the height of a low bridge, also where a deck of a level
/// goes over them, and a crossing that stands alone raises them as any deck. Gives the number of lines
/// raised.
pub(super) fn unsaid(
    lines: &mut [Segment],
    nodes: usize,
    meetings: &[Meeting],
    held_m: f64,
    up: f64,
) -> usize {
    let such = |e: &Edge| e.unsaid && !e.low;
    let own: Vec<usize> = (0..lines.len())
        .filter(|&k| lines[k].edges.iter().any(such))
        .collect();
    if own.is_empty() {
        return 0;
    }
    let mut number = vec![u32::MAX; nodes];
    let mut place = vec![];
    for &k in &own {
        let l = &lines[k];
        for (j, _) in l.edges.iter().enumerate().filter(|(_, e)| such(e)) {
            for &id in &l.ids[j..=j + 1] {
                if number[id] == u32::MAX {
                    number[id] = place.len() as u32 / 3;
                    place.extend([Place::Free; 3]);
                }
            }
        }
    }
    let vertex = |id: usize, kind: usize| number[id] as usize * 3 + kind;
    for l in lines.iter() {
        for (j, e) in l.edges.iter().enumerate().filter(|(_, e)| !such(e)) {
            for &id in l.ids[j..=j + 1]
                .iter()
                .filter(|&&id| number[id] != u32::MAX)
            {
                let p = &mut place[vertex(id, kind(l))];
                if e.cat == DECK && !e.low {
                    *p = Place::Bridge;
                } else if *p == Place::Free {
                    *p = Place::Ground;
                }
            }
        }
    }
    let mut inside: Vec<(Inside, Place)> = vec![];
    let over = meetings.iter().filter(|m| !lines[m.lower.0].light);
    let over = over.map(|m| (m.upper, m.point, Place::Up));
    let beneath = meetings.iter().map(|m| (m.lower, m.point, Place::Ground));
    for ((k, e), point, how) in over.chain(beneath) {
        let l = &lines[k];
        if !such(&l.edges[e]) {
            continue;
        }
        let at = len(l.pts[e], point);
        if at <= SAME_PLACE_M || len(l.pts[e], l.pts[e + 1]) - at <= SAME_PLACE_M {
            let end = usize::from(at > SAME_PLACE_M);
            place[vertex(l.ids[e + end], kind(l))] = how;
        } else {
            let place = Inside {
                line: k,
                edge: e,
                at,
                vertex: 0,
            };
            inside.push((place, how));
        }
    }
    inside.sort_by(|(a, _), (b, _)| {
        ((a.line, a.edge).cmp(&(b.line, b.edge))).then(a.at.total_cmp(&b.at))
    });
    let mut all = vec![];
    for (mut c, how) in inside {
        c.vertex = place.len();
        place.push(how);
        all.push(c);
    }
    let graph = Graph::of(lines, &own, such, &all, vertex, place.len());
    let starts: Vec<bool> = (place.iter())
        .map(|p| matches!(p, Place::Up | Place::Bridge))
        .collect();
    let stops: Vec<bool> = place.iter().map(|&p| holds(p)).collect();
    let ways = graph.arrivals(&starts, &stops, FAR * held_m);
    let mut raised = BTreeSet::new();
    for (p, piece) in graph.pieces.iter().enumerate() {
        // the ways that come to each end of the piece from beyond it
        let [a, b] = piece.ends.map(|v| -> Vec<(f64, usize)> {
            if starts[v] {
                vec![(0., v)]
            } else if stops[v] {
                vec![]
            } else {
                let ways = graph.arriving(&ways, v).filter(|w| w.0 != p);
                ways.map(|w| (w.1, w.2)).collect()
            }
        });
        let near = |x: &(f64, usize), y: &(f64, usize)| {
            x.1 != y.1 && x.0 + piece.length() + y.0 <= FAR * held_m
        };
        if a.iter().any(|x| b.iter().any(|y| near(x, y))) {
            raised.insert(piece.edge);
        }
    }
    let mut count = BTreeSet::new();
    for (k, j) in raised {
        let e = &mut lines[k].edges[j];
        e.target = e.target.max(up);
        count.insert(k);
    }
    count.len()
}

/// The metres of a line's stretches with only a level that lie on the ground and those above it,
/// in the tiles: `pts` and `heights` as they are drawn, `ids` the line's vertices among them.
pub(super) fn lengths(
    l: &Segment,
    (pts, heights, ids): &(Vec<P>, Vec<f64>, Vec<usize>),
    size: f64,
    tiles: &Tiles,
) -> [f64; 2] {
    let mut out = [0.; 2];
    for (j, _) in l.edges.iter().enumerate().filter(|(_, e)| e.alone) {
        for i in ids[j]..ids[j + 1] {
            let up = heights[i..=i + 1].iter().any(|z| z.abs() > 1e-9);
            let (a, b) = (pts[i], pts[i + 1]);
            // cut at the tiles' borders
            let mut cuts = vec![0., 1.];
            for k in 0..2 {
                let [from, to] = [a[k].min(b[k]), a[k].max(b[k])].map(|x| x / size);
                let borders = (from.floor() as i32 + 1)..(to.ceil() as i32);
                cuts.extend(borders.map(|t| (f64::from(t) * size - a[k]) / (b[k] - a[k])));
            }
            cuts.sort_by(f64::total_cmp);
            for w in cuts.windows(2) {
                let middle = lerp(a, b, (w[0] + w[1]) / 2.);
                if tiles.contains_key(&middle.map(|x| (x / size).floor() as i32)) {
                    out[usize::from(up)] += (w[1] - w[0]) * len(a, b);
                }
            }
        }
    }
    out
}

#[cfg(test)]
pub(super) mod tests;
