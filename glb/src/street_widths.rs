//! How wide the streets on the ground are: the bake works it out (`corrections`) and the file holds it.
//!
//! The width a line states is often that of the whole street from house to house, with its other
//! carriageway and the median; some state far too little, and most state none, so that their class is all
//! that is known. What lies beside the line tells more: the kerb is a little before a mapped walk, the way
//! to another carriageway is shared with it, and no roadway runs through a house. Each side is looked at by
//! itself, so a line that is not in the middle of its street is moved there (`road_room`), and a street is
//! as wide all the way between two junctions.
use crate::{
    City,
    net::{Line, Net, P, State, hypot},
    rings,
};
use std::collections::{HashMap, HashSet};

/// So far off a walk is one of this street, in metres.
const WALK_M: [f64; 2] = [2., 16.];
/// The kerb lies this share of the way before its line, but at least and at most so many metres.
const KERB: f64 = 0.2;
const VERGE_M: [f64; 2] = [1., 2.5];
/// More than so many usual half widths off, a walk goes its own way.
const ODD: f64 = 2.3;
/// How far off another road is looked for.
const REACH_M: f64 = 25.;
/// Of its way a street has a walk or a road beside it so far, or it counts as none.
const SEEN: f64 = 0.5;
/// Left between the two carriageways of a street at most: half of what their lines lie farther apart than the
/// second, or none where that is less than the third.
const STRIP_M: [f64; 3] = [2., 6., 0.5];
/// Between two places a street is looked at.
const STEP_M: f64 = 20.;
/// A shorter edge tells nothing where there are longer ones.
const SHORT_M: f64 = 4.;
/// Of the width of its class for both directions a street of one direction has so much, a carriageway of a
/// motorway or a ramp, and any other at least, half.
const ONE: f64 = 0.8;
const HALF: f64 = 0.5;
/// Of a stated width that is the whole street's so much is roadway; at most so much of its class's for one
/// direction, for one of a small street, in which cars are parked, and for both.
const STATED: f64 = 2. / 3.;
const MOST: f64 = 0.85;
const SMALL: f64 = 1.2;
const BOTH: f64 = 1.7;
/// From so many times half the least width on a stated one is doubted as too wide, that of an expressway from the second
/// on; and where walks leave so many times as much room as too narrow.
const DOUBT: [f64; 2] = [1.05, 1.25];
const LESS: f64 = 1.5;
/// On the outer side of an expressway.
const SHOULDER_M: f64 = 2.2;
/// A narrower strip beside a motorway is paved, and one before its other carriageway, along so much of its way.
const FILL_M: [f64; 2] = [5., 8.];
const ALL_ALONG: f64 = 0.9;
/// From the middle line of a viaduct along a street to the side of its columns and what is clear before them.
const COLUMN_M: f64 = 1.4;
/// Of its least half width a street has so much beside rails and columns: nearer ones lie in it, or stand over it.
const KEEP: f64 = 0.8;
/// A shorter stretch that goes straight on in a longer one has the walks of the crossing beside it, and not its own.
const BRIEF_M: f64 = 40.;
/// So many streets on from here a walk may tell of the kerb, and the cosine of the turn up to which a street goes
/// on in another.
const HOPS: usize = 3;
const STRAIGHT: f64 = 0.95;
/// Between a roadway and a house; and one that reaches farther over the middle line is none beside the street.
const HOUSE_M: f64 = 0.4;
/// What the way down to an underpass takes on either side of where it begins.
const STAIRS_M: f64 = 1.5;
const OVER_M: f64 = 1.;
/// Of its class's width a street keeps between houses, and one of one direction; and any.
const LEAST: [f64; 2] = [0.43, 0.3];
const NARROW_M: f64 = 2.5;
/// The least cosine between lines that run side by side.
const ALONG: f64 = 0.97;
/// How far a walk and a road may lie above or below a street and still be beside it.
const LEVEL_M: f64 = 1.5;
const APART_M: f64 = 4.5;
/// A bed of rails is drawn a little wider than its class.
const BED: f64 = 1.15;
/// The kind of an outbuilding.
const ROOF: i16 = 8;
/// The subclass of a ramp.
const LINK: u8 = 1;
/// Of the squares the lines and the houses are looked for in, in metres.
const CELL_M: f64 = 50.;
const LOT_M: f64 = 24.;

/// What is known of a class of roads, half widths in metres but for `whole`, that of both directions.
struct Class {
    name: &'static str,
    street: bool,
    small: bool,
    express: bool,
    whole: f64,
    oneway: bool,
    /// The least one it has where the file states none, and what such a street has.
    base: f64,
    usual: f64,
    /// What it keeps between houses.
    least: f64,
}
impl Class {
    fn of(line: &Line) -> Class {
        let (name, whole, oneway) = (line.way.name, line.way.width, line.oneway);
        let small = matches!(name, "residential" | "unclassified" | "living_street");
        let express = matches!(name, "motorway" | "trunk");
        // of the other ways for cars, drives and tracks, walks tell nothing
        let street = small || express || matches!(name, "primary" | "secondary" | "tertiary");
        let base = (if oneway { HALF * whole } else { whole }) / 2.;
        // what is known of an expressway or a ramp is its lanes alone
        let usual = if oneway && street && name != "motorway" && line.subclass != LINK {
            ONE * whole / 2.
        } else {
            base
        };
        Class {
            name,
            street,
            small,
            express,
            whole,
            oneway,
            base,
            usual,
            least: NARROW_M.max(LEAST[usize::from(oneway)] * whole),
        }
    }
}

/// What a line is to the street beside it.
#[derive(Clone, Copy, PartialEq)]
enum What {
    Road,
    Walk,
    /// Half the width of their bed.
    Rails(f64),
}
fn what(line: &Line) -> Option<What> {
    match line {
        line if line.rail() => Some(What::Rails(BED * line.way.width / 2.)),
        line if line.way.name == "footway" => Some(What::Walk),
        line => (!line.way.light).then_some(What::Road),
    }
}

/// Beside which side of which road a side runs, and how far apart their lines are along most of the way and half of it.
type Next = Option<(usize, usize, [f64; 2])>;

/// Two lines are one street where they have one class, are both ramps or neither, and run in as many directions.
fn code(line: &Line) -> (u8, bool, bool) {
    (line.class, line.subclass == LINK, line.oneway)
}

/// The room of the streets of a map.
#[derive(Clone, Debug, Default)]
pub struct Sides {
    /// How far every road on the ground reaches to the left and to the right of its line, in metres; both 0 where it
    /// stays as it is.
    pub reach: Vec<[f64; 2]>,
    /// Whether houses stand so near that it has no room to give way.
    pub tight: Vec<bool>,
}

/// How far the roads of a map reach.
pub fn street_widths(net: &Net, city: &City) -> Sides {
    let count = net.lines.len();
    let whats: Vec<Option<What>> = net.lines.iter().map(what).collect();
    let classes: Vec<Class> = net.lines.iter().map(Class::of).collect();
    let mut kerbs = vec![[-1f64; 2]; count];
    let mut limits = vec![[f64::INFINITY; 2]; count];
    let mut twins = vec![[false; 2]; count];
    let mut next: Vec<[Next; 2]> = vec![[None; 2]; count];
    let mut stated = vec![0.; count];
    let mut looked = vec![false; count];
    let mut longs = vec![0.; count];
    let beside = Beside::new(net, &whats);
    for f in 0..count {
        if whats[f] != Some(What::Road) {
            continue;
        }
        let own = &classes[f];
        let Some(seen) = beside.look(f, own) else {
            continue;
        };
        looked[f] = true;
        stated[f] = seen.stated;
        longs[f] = seen.long;
        if seen.places.is_empty() {
            continue;
        }
        for side in 0..2 {
            let walk = seen.walk(side).filter(|_| own.street);
            if let Some(walk) = walk {
                let kerb = walk - VERGE_M[1].min(VERGE_M[0].max(KERB * walk));
                if kerb <= ODD * own.usual {
                    kerbs[f][side] = kerb;
                }
            }
            let mut most = seen.rails(side, own.base * KEEP);
            if let Some((far, edge, turned)) = seen.road(side, 0.5) {
                let by = beside.edges[edge].line;
                let other = &classes[by];
                let twin = own.oneway && other.oneway && turned;
                twins[f][side] = twin;
                let mut aparts = [0.; 2];
                if own.name == "motorway" {
                    let wide = seen.road(side, ALL_ALONG).map_or(-1., |road| road.0);
                    aparts = [wide, far];
                }
                next[f][side] = Some((by, if turned { side } else { 1 - side }, aparts));
                let strip = if twin && own.name != "motorway" {
                    strip(far)
                } else {
                    0.
                };
                most = most.min((far - strip) * own.base / (own.base + other.base));
            }
            limits[f][side] = most;
        }
    }
    drop(beside);
    let ends = Ends::new(net, &looked);
    ends.leave_brief(&mut kerbs, &longs);
    ends.tell_on(&mut kerbs, &limits);
    let mut out = vec![[0.; 2]; count];
    // what is only assumed gives way to houses
    for f in 0..count {
        if looked[f] {
            let (sides, assumed) = sides(&classes[f], stated[f], kerbs[f], limits[f], twins[f]);
            out[f] = sides;
            looked[f] = assumed;
        }
    }
    ends.even(&mut out, &looked, Some(&longs));
    let doubted = |f: usize| looked[f] && stated[f] > 0. && classes[f].name == "motorway";
    pave(doubted, &stated, &next, &mut out);
    let tight = beside_houses(net, city, &looked, &classes, &ends, &mut out);
    rings::even(net, &mut out);
    Sides { reach: out, tight }
}

/// The two sides of one street, as far as walks, other roads and a stated width tell them, and whether they are
/// only assumed, and not stated.
fn sides(
    own: &Class,
    stated: f64,
    kerbs: [f64; 2],
    limits: [f64; 2],
    twins: [bool; 2],
) -> ([f64; 2], bool) {
    let [a, b] = kerbs;
    let told = if a > 0. && b > 0. {
        a + b
    } else if a > 0. || b > 0. {
        2. * a.max(b)
    } else {
        0.
    };
    let wide = stated > 0. && stated / 2. > own.base * DOUBT[usize::from(own.express)];
    let put = |left: f64, right: f64| [left.min(limits[0]), right.min(limits[1])];
    // a narrower one is believed, unless walks lie far beyond it, which beside an expressway they do: such a road stays as
    // it is but beside others
    if stated > 0. && !wide && (own.express || told <= LESS * stated) {
        let half = stated / 2.;
        if limits[0] >= half && limits[1] >= half {
            return ([0.; 2], false);
        }
        return (put(half, half), false);
    }
    let twin = twins[0] || twins[1];
    // what is roadway of a stated width: of the whole street's two carriageways have a share each
    let cap = own.whole
        * match (own.oneway, own.small) {
            (true, true) => SMALL,
            (true, false) => MOST,
            _ => BOTH,
        };
    let lanes = if wide {
        let share = STATED * stated / if twin { 2. } else { 1. };
        (2. * own.base).max(share.min(cap))
    } else {
        2. * if stated > 0. && own.express {
            own.base
        } else {
            own.usual
        }
    };
    // (a walk beside an expressway says little of its kerb: there is a shoulder and a verge)
    if own.express && stated > 0. {
        let side = |k: usize| lanes / 2. + if twin && !twins[k] { SHOULDER_M } else { 0. };
        return (put(side(0), side(1)), true);
    }
    if a > 0. && b > 0. {
        return (put(a, b), true);
    }
    if !(a > 0. || b > 0.) || !own.street {
        return (put(lanes / 2., lanes / 2.), true);
    }
    let (k, j) = if a > 0. { (0, 1) } else { (1, 0) };
    let mut kerb = kerbs[k];
    let other = if wide {
        own.base.max(lanes - kerb)
    } else if twins[j] {
        // the line of a carriageway lies in its middle where no width tells otherwise
        kerb = kerb.min(own.base.max(limits[j]));
        kerb.max(own.base)
    } else {
        own.base.min(kerb).max(kerb.min(cap - kerb))
    };
    let sides = if k == 1 {
        put(other, kerb)
    } else {
        put(kerb, other)
    };
    (sides, true)
}

/// How wide a strip is left between two carriageways whose lines lie so far apart.
fn strip(far: f64) -> f64 {
    let [most, from, least] = STRIP_M;
    let strip = most.min((far - from) / 2.);
    if strip < least { 0. } else { strip }
}

/// A narrow strip beside a motorway is pavement: a shoulder, a barrier, the wedge before a ramp. `doubted`: whether
/// a road is such a one whose stated width does not count, and that would leave one.
fn pave(doubted: impl Fn(usize) -> bool, stated: &[f64], next: &[[Next; 2]], out: &mut [[f64; 2]]) {
    let mut more = vec![];
    for (f, sides) in next.iter().enumerate() {
        for (side, beside) in sides.iter().enumerate() {
            let Some((by, facing, aparts)) = *beside else {
                continue;
            };
            // a road that stays as it is has no sides here
            let far = if out[by] == [0.; 2] {
                stated[by] / 2.
            } else {
                out[by][facing]
            };
            if !doubted(f) || far == 0. {
                continue;
            }
            // two that run against one another have the same side towards each other
            let most = FILL_M[usize::from(side == facing)];
            let strips = aparts.map(|apart| apart - out[f][side] - far);
            let Some(strip) = strips.into_iter().find(|s| *s > 0. && *s <= most) else {
                continue;
            };
            let back = next[by][facing].is_some_and(|(to, on, _)| (to, on) == (f, side));
            let half = doubted(by) && back;
            more.push((f, side, if half { strip / 2. } else { strip }));
        }
    }
    for (f, side, strip) in more {
        out[f][side] += strip;
    }
}

/// An edge of a walk, a road or rails.
struct Edge {
    line: usize,
    from: P,
    to: P,
    long: f64,
    heights: [f64; 2],
    what: What,
}

/// The lines a street may have beside it, by the squares they lie in.
struct Beside<'a> {
    net: &'a Net,
    edges: Vec<Edge>,
    squares: HashMap<[i64; 2], Vec<usize>>,
}

/// A place along a street: how long a way it stands for, and by its two sides how far off the nearest walk, road
/// and rails are, with the edge of that road and whether it runs against this one.
struct Place {
    way: f64,
    walks: [f64; 2],
    roads: [f64; 2],
    tracks: [f64; 2],
    edges: [(usize, bool); 2],
}

/// What a street has beside it.
struct Seen {
    /// The width the file states along most of it.
    stated: f64,
    long: f64,
    places: Vec<Place>,
}

fn square(at: P, size: f64) -> [i64; 2] {
    at.map(|v| (v / size).floor() as i64)
}

impl<'a> Beside<'a> {
    fn new(net: &'a Net, whats: &[Option<What>]) -> Beside<'a> {
        let mut out = Beside {
            net,
            edges: vec![],
            squares: HashMap::new(),
        };
        for (number, (line, what)) in net.lines.iter().zip(whats).enumerate() {
            let Some(what) = *what else { continue };
            for part in &net.parts[line.parts.clone()] {
                for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                    if net.edges[v].hidden() {
                        continue;
                    }
                    let (a, b) = (net.places[v], net.places[v + 1]);
                    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
                    let long = hypot(dx, dy);
                    if long < 0.2 {
                        continue;
                    }
                    let to = [dx / long, dy / long];
                    // (as the viewer has its end again from these)
                    let end = [a[0] + to[0] * long, a[1] + to[1] * long];
                    let low = square([a[0].min(end[0]), a[1].min(end[1])], CELL_M);
                    let high = square([a[0].max(end[0]), a[1].max(end[1])], CELL_M);
                    for x in low[0]..=high[0] {
                        for y in low[1]..=high[1] {
                            let own = out.squares.entry([x, y]).or_default();
                            own.push(out.edges.len());
                        }
                    }
                    out.edges.push(Edge {
                        line: number,
                        from: a,
                        to,
                        long,
                        heights: [net.heights[v], net.heights[v + 1]],
                        what,
                    });
                }
            }
        }
        out
    }

    /// What lies beside a road; none where it has no stretch on the ground whose width may be another.
    fn look(&self, number: usize, own: &Class) -> Option<Seen> {
        let net = self.net;
        let line = &net.lines[number];
        let first = line.vertices.start;
        let states = &net.edges[line.vertices.clone()];
        let long = |v: usize| {
            let (a, b) = (net.units[v], net.units[v + 1]);
            hypot(b[0] - a[0], b[1] - a[1]) * net.unit
        };
        let mut open = vec![];
        for part in &net.parts[line.parts.clone()] {
            let edges = part.vertices.start..part.vertices.end.saturating_sub(1);
            open.extend(edges.filter(|v| is_open(states, v - first)));
        }
        if open.is_empty() {
            return None;
        }
        // the stated widths and how long each is, in the order they come
        let mut widths: Vec<(f64, f64)> = vec![];
        for &v in &open {
            let (width, long) = (net.edges[v].width, long(v));
            match widths.iter_mut().find(|own| own.0 == width) {
                Some(own) => own.1 += long,
                None => widths.push((width, long)),
            }
        }
        let mut most = (0., -1.);
        for own in widths {
            if own.1 > most.1 {
                most = own;
            }
        }
        let mut seen = Seen {
            stated: most.0,
            long: 0.,
            places: vec![],
        };
        // a drive as wide as its class shares nothing
        if !own.street && seen.stated <= 0. {
            return Some(seen);
        }
        let longest = open.iter().map(|&v| long(v)).fold(-1., f64::max);
        let least = SHORT_M.min(longest);
        let reach = if own.oneway { REACH_M } else { WALK_M[1] };
        for v in open {
            let length = long(v);
            if length < least || length < 0.2 {
                continue;
            }
            let (a, b) = (net.units[v], net.units[v + 1]);
            let to = [0, 1].map(|k| (b[k] - a[k]) * net.unit / length);
            let heights = [net.heights[v], net.heights[v + 1]];
            self.beside(number, net.places[v], to, length, heights, reach, &mut seen);
        }
        Some(seen)
    }

    /// The places along one edge.
    #[allow(clippy::too_many_arguments)]
    fn beside(
        &self,
        number: usize,
        [ax, ay]: P,
        [dx, dy]: P,
        length: f64,
        [low, high]: [f64; 2],
        reach: f64,
        seen: &mut Seen,
    ) {
        let n = (length / STEP_M).ceil();
        let from = seen.places.len();
        for _ in 0..n as usize {
            seen.places.push(Place {
                way: length / n,
                walks: [f64::INFINITY; 2],
                roads: [f64::INFINITY; 2],
                tracks: [f64::INFINITY; 2],
                edges: [(0, false); 2],
            });
        }
        seen.long += length;
        let (bx, by) = (ax + dx * length, ay + dy * length);
        let to = square([ax.max(bx) + reach, ay.max(by) + reach], CELL_M);
        let begin = square([ax.min(bx) - reach, ay.min(by) - reach], CELL_M);
        for x in begin[0]..=to[0] {
            for y in begin[1]..=to[1] {
                for &k in self.squares.get(&[x, y]).map_or(&[][..], Vec::as_slice) {
                    let edge = &self.edges[k];
                    let cosine = edge.to[0] * dx + edge.to[1] * dy;
                    if (cosine < ALONG && cosine > -ALONG) || edge.line == number {
                        continue;
                    }
                    let (px, py) = (edge.from[0] - ax, edge.from[1] - ay);
                    // from where to where along this edge the other lies
                    let start = px * dx + py * dy;
                    let end = start + cosine * edge.long;
                    if (start < 0. && end < 0.) || (start > length && end > length) {
                        continue;
                    }
                    let across = py * dx - px * dy;
                    // so far it comes nearer in a metre
                    let lean = (edge.to[1] * dx - edge.to[0] * dy) / cosine;
                    for (s, place) in seen.places[from..].iter_mut().enumerate() {
                        let at = (s as f64 + 0.5) * length / n;
                        let along = (at - start) / cosine;
                        if along < 0. || along > edge.long {
                            continue;
                        }
                        let off = across + lean * (at - start);
                        let far = off.abs();
                        if far < 1. || far > reach {
                            continue;
                        }
                        let [h, h1] = edge.heights;
                        let own = h + along / edge.long * (h1 - h);
                        let higher = own - low - at / length * (high - low);
                        let side = usize::from(off <= 0.);
                        // what runs high above the street and along it stands on columns beside its roadway
                        if higher > APART_M && edge.what != What::Walk {
                            if far - COLUMN_M < place.tracks[side] {
                                place.tracks[side] = far - COLUMN_M;
                            }
                            continue;
                        }
                        let level = if edge.what == What::Road {
                            APART_M
                        } else {
                            LEVEL_M
                        };
                        if higher.abs() > level {
                            continue;
                        }
                        match edge.what {
                            What::Walk => {
                                let one = (WALK_M[0]..=WALK_M[1]).contains(&far);
                                if one && far < place.walks[side] {
                                    place.walks[side] = far;
                                }
                            }
                            What::Rails(half) => {
                                if far - half < place.tracks[side] {
                                    place.tracks[side] = far - half;
                                }
                            }
                            What::Road => {
                                if far < place.roads[side] {
                                    place.roads[side] = far;
                                    place.edges[side] = (k, cosine < 0.);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

impl Seen {
    /// The value that `part` of the way has at most, and its place; none where less than half of the way has one.
    fn middle(&self, value: impl Fn(&Place) -> Option<f64>, part: f64) -> Option<(f64, &Place)> {
        let some = self.places.iter();
        let mut found: Vec<(f64, &Place)> = some.filter_map(|p| value(p).map(|v| (v, p))).collect();
        let sum = found.iter().fold(0., |sum, (_, place)| sum + place.way);
        if sum == 0. || sum < SEEN * self.long {
            return None;
        }
        found.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut half = 0.;
        let at = found.iter().position(|(_, place)| {
            half += place.way;
            half >= sum * part
        });
        Some(found[at.unwrap_or(found.len() - 1)])
    }

    /// How far off a walk goes along a side with no road before it.
    fn walk(&self, side: usize) -> Option<f64> {
        let of = |p: &Place| (p.walks[side] < p.roads[side]).then_some(p.walks[side]);
        self.middle(of, 0.5).map(|found| found.0)
    }

    /// How far off the next road goes along a side with no walk before it, its edge and whether it runs against this one.
    fn road(&self, side: usize, part: f64) -> Option<(f64, usize, bool)> {
        let of = |p: &Place| {
            let far = p.roads[side];
            (far < f64::INFINITY && far <= p.walks[side]).then_some(far)
        };
        let (far, place) = self.middle(of, part)?;
        let (edge, turned) = place.edges[side];
        Some((far, edge, turned))
    }

    /// How much room rails or the columns of a viaduct leave on a side, infinity where there are none or where they lie
    /// nearer than `least`.
    fn rails(&self, side: usize, least: f64) -> f64 {
        let of = |p: &Place| (p.tracks[side] < f64::INFINITY).then_some(p.tracks[side]);
        match self.middle(of, 0.5) {
            Some((far, _)) if far >= least => far - HOUSE_M,
            _ => f64::INFINITY,
        }
    }
}

/// Whether the width of an edge may be another than the file says: it lies on the ground, is seen, and is not the
/// last stretch before a bridge, which has the width of that. `states`: of the line, one for its last vertex too.
pub(crate) fn is_open(states: &[State], e: usize) -> bool {
    let state = &states[e];
    if state.bridge || state.hidden() {
        return false;
    }
    if state.width <= 0. {
        return true;
    }
    let edges = &states[..states.len().saturating_sub(1)];
    let on = |own: &&State| own.width == state.width;
    let bridge = |mut way: Box<dyn Iterator<Item = &State> + '_>| {
        way.find(|own| own.width != state.width || own.bridge)
            .as_ref()
            .is_some_and(on)
    };
    !bridge(Box::new(edges[..e].iter().rev())) && !bridge(Box::new(edges[e + 1..].iter()))
}

/// Which streets go on in which.
struct Ends {
    /// Where one goes straight on, over junctions too: line, line, and whether they run against one another.
    pairs: Vec<(usize, usize, bool)>,
    /// Between two junctions: of every line the one they all count by, and whether it runs against that.
    first: Vec<(usize, bool)>,
    /// Those that are not alone there.
    some: Vec<usize>,
}
impl Ends {
    fn new(net: &Net, looked: &[bool]) -> Ends {
        // the ends by their places, and the places in the order they come
        let mut places: HashMap<[u64; 2], usize> = HashMap::new();
        let mut at: Vec<Vec<(usize, usize, P)>> = vec![];
        let mut pairs = vec![];
        for (f, line) in net.lines.iter().enumerate() {
            if !looked[f] {
                continue;
            }
            for part in &net.parts[line.parts.clone()] {
                if part.vertices.len() < 2 {
                    continue;
                }
                for end in 0..2 {
                    let (v, w) = if end == 1 {
                        (part.last(), part.last() - 1)
                    } else {
                        (part.first(), part.first() + 1)
                    };
                    let (from, to) = (net.units[v], net.units[w]);
                    let (dx, dy) = (to[0] - from[0], to[1] - from[1]);
                    let long = match hypot(dx, dy) {
                        0. => 1.,
                        long => long,
                    };
                    let place = *places
                        .entry(from.map(|c| (c + 0.).to_bits()))
                        .or_insert(at.len());
                    if place == at.len() {
                        at.push(vec![]);
                    }
                    for (other, own, way) in at[place].iter().rev() {
                        if *other == f || code(&net.lines[*other]) != code(line) {
                            continue;
                        }
                        if (way[0] * dx + way[1] * dy) / long < -STRAIGHT {
                            pairs.push((*other, f, *own == end));
                        }
                    }
                    at[place].push((f, end, [dx / long, dy / long]));
                }
            }
        }
        let mut first: Vec<(usize, bool)> = (0..net.lines.len()).map(|f| (f, false)).collect();
        let root = |first: &[(usize, bool)], f: usize| {
            let (mut on, mut turned) = (f, false);
            while first[on].0 != on {
                turned ^= first[on].1;
                on = first[on].0;
            }
            (on, turned)
        };
        for own in &at {
            let &[(g, last, _), (f, end, _)] = own.as_slice() else {
                continue;
            };
            if code(&net.lines[f]) != code(&net.lines[g]) {
                continue;
            }
            let (a, b) = (root(&first, f), root(&first, g));
            if a.0 != b.0 {
                let turned = a.1 ^ b.1 ^ (end == last);
                first[a.0.max(b.0)] = (a.0.min(b.0), turned);
            }
        }
        let mut some = vec![];
        for f in 0..first.len() {
            if first[f].0 != f {
                first[f] = root(&first, f);
            }
        }
        let mut heads = vec![];
        for (f, (head, _)) in first.iter().enumerate() {
            if *head != f {
                some.push(f);
                if !heads.contains(head) {
                    heads.push(*head);
                }
            }
        }
        some.extend(heads);
        Ends { pairs, first, some }
    }

    /// What the walks beside short stretches say does not count where a longer one goes straight on from there.
    fn leave_brief(&self, kerbs: &mut [[f64; 2]], longs: &[f64]) {
        for &(f, g, _) in &self.pairs {
            for (f, other) in [(f, g), (g, f)] {
                if longs[f] < BRIEF_M && longs[other] >= BRIEF_M {
                    kerbs[f] = [-1.; 2];
                }
            }
        }
    }

    /// Where walks say nothing of a side, those beside the same street before and behind it do: from one stretch to the next,
    /// `HOPS` times at most.
    fn tell_on(&self, kerbs: &mut [[f64; 2]], limits: &[[f64; 2]]) {
        for _ in 0..HOPS {
            let mut told: Vec<(usize, usize)> = vec![];
            let mut sums: HashMap<(usize, usize), (f64, f64)> = HashMap::new();
            let mut tell = |from: (usize, usize), to: (usize, usize)| {
                if kerbs[from.0][from.1] < 0. || kerbs[to.0][to.1] >= 0. {
                    return;
                }
                let own = sums.entry(to).or_insert_with(|| {
                    told.push(to);
                    (0., 0.)
                });
                own.0 += kerbs[from.0][from.1];
                own.1 += 1.;
            };
            for &(f, g, turned) in &self.pairs {
                for side in 0..2 {
                    let (i, j) = ((f, side), (g, if turned { 1 - side } else { side }));
                    tell(i, j);
                    tell(j, i);
                }
            }
            for to in told {
                let (sum, count) = sums[&to];
                // a side towards another road ends there
                kerbs[to.0][to.1] = (sum / count).min(limits[to.0][to.1]);
            }
        }
    }

    /// The lines of a street between two junctions get one value on either side: by the way each stands for, or, without
    /// `longs`, the least of them. Only those of `which` count.
    fn even(&self, sides: &mut [[f64; 2]], which: &[bool], longs: Option<&[f64]>) {
        let mut known: HashMap<usize, [f64; 3]> = HashMap::new();
        for &f in &self.some {
            if !which[f] || longs.is_some_and(|longs| longs[f] == 0.) {
                continue;
            }
            let (at, turned) = self.first[f];
            let (l, r) = (
                sides[f][usize::from(turned)],
                sides[f][usize::from(!turned)],
            );
            if let Some(longs) = longs {
                let own = [l * longs[f], r * longs[f], longs[f]];
                let all = known.entry(at).or_insert([0.; 3]);
                for (all, own) in all.iter_mut().zip(own) {
                    *all += own;
                }
            } else {
                let all = known.entry(at).or_insert([l, r, 1.]);
                *all = [all[0].min(l), all[1].min(r), 1.];
            }
        }
        for &f in &self.some {
            let (at, turned) = self.first[f];
            let Some(all) = known.get(&at).filter(|_| which[f]) else {
                continue;
            };
            sides[f][usize::from(turned)] = all[0] / all[2];
            sides[f][usize::from(!turned)] = all[1] / all[2];
        }
    }
}

/// Every street whose width is only assumed (`assumed`) ends before the houses beside it, all of it, and moves over
/// where that leaves it less than the least of its class. Gives which of them do.
fn beside_houses(
    net: &Net,
    city: &City,
    assumed: &[bool],
    classes: &[Class],
    ends: &Ends,
    out: &mut [[f64; 2]],
) -> Vec<bool> {
    // the edges of these streets on the ground, by the squares each may reach
    let mut edges: Vec<(usize, P, P, f64)> = vec![];
    let mut squares: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
    for (f, line) in net.lines.iter().enumerate().filter(|(f, _)| assumed[*f]) {
        let first = line.vertices.start;
        let own = &net.edges[line.vertices.clone()];
        let reach = out[f][0].max(out[f][1]) + HOUSE_M;
        for part in &net.parts[line.parts.clone()] {
            for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                let high = net.heights[v] != 0. || net.heights[v + 1] != 0.;
                if high || !is_open(own, v - first) {
                    continue;
                }
                let (a, b) = (net.places[v], net.places[v + 1]);
                let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
                let long = hypot(dx, dy);
                if long < 0.2 {
                    continue;
                }
                let low = square([a[0].min(b[0]) - reach, a[1].min(b[1]) - reach], LOT_M);
                let high = square([a[0].max(b[0]) + reach, a[1].max(b[1]) + reach], LOT_M);
                for x in low[0]..=high[0] {
                    for y in low[1]..=high[1] {
                        squares.entry([x, y]).or_default().push(edges.len());
                    }
                }
                edges.push((f, a, [dx / long, dy / long], long));
            }
        }
    }
    // how far each side may reach
    let mut room = out.to_vec();
    let houses = city.layer("buildings").filter_map(|house| {
        // a roof stands over the street, and so does what begins higher up
        let ring = (house.parts.first()).filter(|part| !part.pts.is_empty())?;
        (house.kind != ROOF && house.min == 0).then(|| -> Vec<P> {
            (ring.pts.iter())
                .map(|&q| city.units(q).map(|v| v * net.unit))
                .collect()
        })
    });
    for walls in stairs(net).into_iter().chain(houses) {
        let low = walls.iter().fold([f64::INFINITY; 2], |low, p| {
            [0, 1].map(|k| low[k].min(p[k]))
        });
        let high = walls.iter().fold([f64::NEG_INFINITY; 2], |high, p| {
            [0, 1].map(|k| high[k].max(p[k]))
        });
        let (from, to) = (square(low, LOT_M), square(high, LOT_M));
        let mut near: Vec<usize> = (from[0]..=to[0])
            .flat_map(|x| (from[1]..=to[1]).map(move |y| [x, y]))
            .filter_map(|own| squares.get(&own))
            .flatten()
            .copied()
            .collect();
        near.sort_unstable();
        near.dedup();
        let middle = [0, 1].map(|k| (low[k] + high[k]) / 2.);
        let [wide, tall] = [0, 1].map(|k| (high[k] - low[k]) / 2.);
        // what it leaves the sides of the streets beside it, and in which it stands
        let mut rooms: Vec<(usize, usize, f64)> = vec![];
        let mut over: Vec<usize> = vec![];
        for k in near {
            let (f, a, to, long) = edges[k];
            // by its box: whether it lies beside the edge, and can come nearer to the line than the side may reach as yet
            let (px, py) = (middle[0] - a[0], middle[1] - a[1]);
            let (sine, cosine) = (to[1].abs(), to[0].abs());
            let along = px * to[0] + py * to[1];
            let reach = cosine * wide + sine * tall;
            if along + reach < 0. || along - reach > long {
                continue;
            }
            let across = py * to[0] - px * to[1];
            let off = across.abs() - (sine * wide + cosine * tall + HOUSE_M);
            if off > 0. && off > room[f][usize::from(across <= 0.)] {
                continue;
            }
            let Some([low, high]) = reach_of(&walls, a, to, long) else {
                continue;
            };
            // one that stands over the middle of the road is no house beside it
            if (-low).min(high) > OVER_M {
                over.push(f);
            } else if high > -low {
                rooms.push((f, 0, low - HOUSE_M));
            } else {
                rooms.push((f, 1, -high - HOUSE_M));
            }
        }
        for (f, side, left) in rooms {
            if left < room[f][side] && !over.contains(&f) {
                room[f][side] = left;
            }
        }
    }
    ends.even(&mut room, assumed, None);
    let mut tight = vec![false; out.len()];
    for f in (0..out.len()).filter(|&f| assumed[f]) {
        if room[f][0] < out[f][0] || room[f][1] < out[f][1] {
            out[f] = fit_between(room[f], classes[f].least, out[f]);
            tight[f] = true;
        }
    }
    tight
}

/// Where walks go down to an underpass, each as the walls of a small house of its own, which no roadway runs over.
fn stairs(net: &Net) -> Vec<Vec<P>> {
    let key = |v: usize| net.units[v].map(f64::to_bits);
    let mut mouths = vec![];
    // of the tunnels that end with their line: whether it goes on in the open is known by the others there
    let mut ends = HashSet::new();
    let walks = || {
        net.lines
            .iter()
            .filter(|line| line.way.light && !line.rail())
    };
    let parts = |line: &Line| {
        net.parts[line.parts.clone()]
            .iter()
            .map(|part| part.vertices.clone())
    };
    for own in walks().flat_map(parts).filter(|own| own.len() > 1) {
        let last = own.end - 1;
        mouths.extend(
            (own.start + 1..last).filter(|&v| net.edges[v - 1].tunnel != net.edges[v].tunnel),
        );
        if net.edges[own.start].tunnel {
            ends.insert(key(own.start));
        }
        if net.edges[last - 1].tunnel {
            ends.insert(key(last));
        }
    }
    for own in walks().flat_map(parts).filter(|own| own.len() > 1) {
        let last = own.end - 1;
        for (v, edge) in [(own.start, own.start), (last, last - 1)] {
            if !net.edges[edge].tunnel && ends.remove(&key(v)) {
                mouths.push(v);
            }
        }
    }
    let half = STAIRS_M / net.unit;
    let square = |v: usize| {
        let [x, y] = net.units[v];
        [[-half, -half], [half, -half], [half, half], [-half, half]]
            .map(|[dx, dy]| [(x + dx) * net.unit, (y + dy) * net.unit])
            .to_vec()
    };
    mouths.into_iter().map(square).collect()
}

/// How far to the left of a line, at least and at most, the walls of a house reach along one edge of it.
fn reach_of(walls: &[P], [ax, ay]: P, [dx, dy]: P, long: f64) -> Option<[f64; 2]> {
    let (mut low, mut high) = (f64::INFINITY, f64::NEG_INFINITY);
    let at = |p: &P| {
        let (ux, uy) = (p[0] - ax, p[1] - ay);
        (ux * dx + uy * dy, uy * dx - ux * dy)
    };
    let (mut s, mut p) = at(walls.last()?);
    for wall in walls {
        let (t, q) = at(wall);
        if !((s < 0. && t < 0.) || (s > long && t > long)) {
            let (mut a, mut b) = (p, q);
            if s != t {
                let lean = (q - p) / (t - s);
                a = p + lean * (0f64.max(long.min(s)) - s);
                b = p + lean * (0f64.max(long.min(t)) - s);
            }
            low = low.min(a).min(b);
            high = high.max(a).max(b);
        }
        (s, p) = (t, q);
    }
    (low <= high).then_some([low, high])
}

/// The sides of a street that reached so far, between houses that leave it `room`: no narrower than the least, or than it
/// was, over to where there is more room, and then into the houses on both sides.
fn fit_between(room: [f64; 2], least: f64, was: [f64; 2]) -> [f64; 2] {
    let wish = least.min(was[0] + was[1]);
    let (mut l, mut r) = (room[0].min(was[0]), room[1].min(was[1]));
    if l + r < wish {
        l = room[0].min(wish - r);
    }
    if l + r < wish {
        r = room[1].min(wish - l);
    }
    let more = 0f64.max(wish - l - r) / 2.;
    [l + more, r + more]
}
