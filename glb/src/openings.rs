//! How buildings and ways share a place: the street stays open beneath
//! a roof or a station that stands above it, shops beneath a viaduct end under it, and a passage the
//! file marks through a house has a mouth in its wall.
//!
//! The file seldom says on which level a building stands, and of many it knows no height; what runs
//! through the outline tells which it is. No building goes, none gets another outline, and a height the
//! file knows stays.
//!
//! The bake finds this (`Found`) and the file holds it, from which a map is drawn (`Openings`).
use crate::{
    City,
    net::{Line, Net, P, State, hypot, round},
    rules::{RAIL_KIND, house::ASSUMED, mouth, over, span, under},
};
use anyhow::Result;
use std::collections::{HashMap, HashSet};
use terrabake_reader::{OVER_HALL, Q, Row, codec::MOUTH_HEAD};

/// The dark mouth of a passage in the wall of a house.
#[derive(Clone, Debug)]
pub struct Mouth {
    /// Along the wall, a little before it, in metres.
    pub line: Vec<P>,
    /// Its foot over the ground and its height, in metres.
    pub foot: f64,
    pub high: f64,
    /// Which way the passage goes in.
    pub into: P,
}

/// What stays open under the buildings and through them, as the file has it.
#[derive(Debug, Default)]
pub struct Openings {
    /// The stations over a street, by their numbers in their layer, beneath which the piers of the tracks stand.
    pub halls: HashSet<usize>,
    pub mouths: Vec<Mouth>,
}

impl Openings {
    pub fn new(city: &City) -> Openings {
        let mut out = Openings::default();
        for (number, row) in city.layer("buildings").enumerate() {
            if row.over == OVER_HALL {
                out.halls.insert(number);
            }
            let mut list = &row.mouths[..];
            while let Some((mouth, rest)) = read(city, row, list) {
                out.mouths.push(mouth);
                list = rest;
            }
        }
        out
    }
}

/// The first mouth of a list of the file, and what follows it.
fn read<'a>(city: &City, row: &Row, list: &'a [i32]) -> Option<(Mouth, &'a [i32])> {
    let (&[n, foot, high, _, east, north], rest) = list.split_first_chunk::<MOUTH_HEAD>()?;
    let (places, rest) = rest.split_at_checked(2 * usize::try_from(n).ok()?)?;
    let from = city.at(row.points().next()?);
    let line = places.as_chunks::<2>().0.iter();
    let at = |p: &[i32; 2]| [0, 1].map(|k| from[k] + f64::from(p[k]) / PLACES_PER_M);
    let mouth = Mouth {
        line: line.map(at).collect(),
        foot: f64::from(foot) / 10.,
        high: f64::from(high) / 10.,
        into: [east, north].map(|v| f64::from(v) / 1000.),
    };
    Some((mouth, rest))
}

/// The places of a mouth are given in millimetres.
const PLACES_PER_M: f64 = 1000.;

/// What a class of a railway has more in a mouth than its number, for roads have the same numbers.
const RAIL_CLASSES: i32 = 100;

/// A mouth the bake found, in the wall of a house.
#[derive(Clone, Debug)]
pub struct Found {
    /// The house by its number in its layer.
    pub house: usize,
    /// The class of the way in the file.
    class: i32,
    /// Along the wall, a little before it, in units from the origin of the map.
    line: Vec<P>,
    /// In decimetres.
    foot: f64,
    high: f64,
    into: P,
}

impl Found {
    /// As the file stores it, in the wall of a house whose first corner is `from`.
    ///
    /// # Errors
    ///
    /// Where a number is beyond 32 bits.
    pub fn stored(&self, city: &City, from: Q) -> Result<Vec<i32>> {
        let from = city.units(from);
        let [east, north] = self.into.map(|v| round(1000. * v));
        let head = [round(self.foot), round(self.high)];
        let mut out = vec![i32::try_from(self.line.len())?];
        out.extend(head.map(|v| v as i32));
        out.extend([self.class, east as i32, north as i32]);
        for at in &self.line {
            out.extend([0, 1].map(|k| round((at[k] - from[k]) * city.unit * PLACES_PER_M) as i32));
        }
        Ok(out)
    }
}

/// What the bake finds of the buildings of a map and the ways through them.
#[derive(Debug, Default)]
pub struct Corrected {
    /// The feet and the tops in decimetres of the buildings that stand otherwise than the data say, by their numbers in their
    /// layer.
    pub houses: HashMap<usize, [u16; 2]>,
    /// Those of them that are stations over a street.
    pub halls: HashSet<usize>,
    pub mouths: Vec<Found>,
}

type Square = [i64; 2];

fn square(p: P, cell: f64) -> Square {
    p.map(|v| (v / cell).floor() as i64)
}

/// The squares a box lies in.
fn squares([low, high]: [P; 2], cell: f64) -> impl Iterator<Item = Square> {
    let [a, b] = [square(low, cell), square(high, cell)];
    (a[0]..=b[0]).flat_map(move |x| (a[1]..=b[1]).map(move |y| [x, y]))
}

/// The squares the way between two places leads through, about.
fn mark(set: &mut HashSet<Square>, a: P, b: P, cell: f64) {
    let d = [b[0] - a[0], b[1] - a[1]];
    let n = (2. * d[0].abs().max(d[1].abs()) / cell).ceil() + 1.;
    set.extend((0..=n as usize).map(|k| {
        let t = k as f64;
        square([0, 1].map(|axis| a[axis] + d[axis] * t / n), cell)
    }));
}

/// A passage: an edge of a way marked as a tunnel or as covered, in units. The first and the last of a passage go on a little: `from` and
/// `to` say which share of the edge has the mark.
struct Passage {
    ends: [P; 2],
    from: f64,
    to: f64,
    /// How far it is from the edge's beginning back to the beginning of the passage, and from there on to its end, in metres;
    /// endless where another passage begins.
    since: f64,
    until: f64,
    /// Its height over the ground in decimetres.
    z: f64,
    half: f64,
    high: f64,
    /// The class of the way as a mouth has it.
    class: i32,
}

/// A house something may be the matter with.
struct One<'a> {
    number: usize,
    row: &'a Row,
    rings: Vec<Vec<P>>,
    roof: bool,
    hall: bool,
    street: f64,
    walk: f64,
    rails: f64,
    decks: f64,
    under: Vec<[f64; 2]>,
    tracks: Vec<[f64; 2]>,
    bridge: f64,
    level: f64,
    open: bool,
    top: f64,
}

/// Where a way meets a wall: the share of the way, the ring and the corner after which the wall begins.
type Cut = (f64, usize, usize);

impl One<'_> {
    /// Where the way between two places meets the walls, in order, and whether it begins inside.
    fn crossings(&self, [a, b]: [P; 2]) -> (Vec<Cut>, bool) {
        let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        let mut cuts = vec![];
        let mut odd = false;
        for (r, ring) in self.rings.iter().enumerate() {
            for v in 0..ring.len() {
                let w = (v + ring.len() - 1) % ring.len();
                let (p, q) = (ring[w], ring[v]);
                // on which side of the way its two ends lie
                let [c0, c1] = [p, q].map(|e| dx * (e[1] - a[1]) - dy * (e[0] - a[0]));
                if (c0 > 0.) == (c1 > 0.) {
                    continue;
                }
                let t = c0 / (c0 - c1);
                let s = ((p[0] + t * (q[0] - p[0]) - a[0]) * dx
                    + (p[1] + t * (q[1] - p[1]) - a[1]) * dy)
                    / (dx * dx + dy * dy);
                if s <= 0. {
                    odd = !odd;
                } else if s < 1. {
                    cuts.push((s, r, w));
                }
            }
        }
        cuts.sort_by(|a, b| a.0.total_cmp(&b.0));
        (cuts, odd)
    }

    fn holds(&self, p: P) -> bool {
        let mut odd = false;
        for ring in &self.rings {
            for v in 0..ring.len() {
                let (a, b) = (ring[(v + ring.len() - 1) % ring.len()], ring[v]);
                if (a[1] > p[1]) != (b[1] > p[1])
                    && p[0] < a[0] + (p[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
                {
                    odd = !odd;
                }
            }
        }
        odd
    }

    /// The square units its outlines enclose.
    fn size(&self) -> f64 {
        let mut size = 0.;
        for ring in &self.rings {
            for v in 0..ring.len() {
                let (w, v) = (ring[(v + ring.len() - 1) % ring.len()], ring[v]);
                size += (w[0] - v[0]) * (v[1] + w[1]) / 2.;
            }
        }
        size.abs()
    }

    /// The wall from a place of it on, `at` from the corner `w` on, as far as `rest` with its outline or against it: places with the
    /// way across the wall there. It goes round slight bends and ends at a corner.
    fn wall(&self, (r, w): (usize, usize), at: f64, mut rest: f64, along: bool) -> Vec<[P; 2]> {
        let ring = &self.rings[r];
        let count = ring.len();
        let across = |a: usize, b: usize| {
            let (a, b) = (ring[a], ring[b]);
            let l = hypot(b[0] - a[0], b[1] - a[1]);
            ([(b[1] - a[1]) / l, -(b[0] - a[0]) / l], l)
        };
        let dir = if along { 1. } else { -1. };
        let (mut w, mut v) = (w, (w + 1) % count);
        let ([mut nx, mut ny], l) = across(w, v);
        let mut from = [0, 1].map(|k| ring[w][k] + (ring[v][k] - ring[w][k]) * at / l);
        let mut left = if along { l - at } else { at };
        let mut out = vec![];
        for _ in 0..count {
            let to = ring[if along { v } else { w }];
            if left >= rest {
                let end = [from[0] - dir * ny * rest, from[1] + dir * nx * rest];
                out.push([end, [nx, ny]]);
                break;
            }
            rest -= left;
            let next = if along {
                (v, (v + 1) % count)
            } else {
                ((w + count - 1) % count, w)
            };
            let ([mx, my], m) = across(next.0, next.1);
            let straight = mx * nx + my * ny;
            if straight.is_nan() || straight <= mouth::BEND {
                out.push([to, [nx, ny]]);
                break;
            }
            let bent = [(nx + mx) / (1. + straight), (ny + my) / (1. + straight)];
            out.push([to, bent]);
            from = to;
            (w, v) = next;
            (nx, ny, left) = (mx, my, m);
        }
        out
    }
}

/// The underside of decks, each with how much it covers, as it lies over nearly all of them, for a ramp
/// beside them may be lower.
fn underside(decks: &mut [[f64; 2]]) -> f64 {
    let mut less = under::RAMP * decks.iter().map(|d| d[1]).sum::<f64>();
    decks.sort_by(|a, b| a[0].total_cmp(&b[0]));
    let found = decks.iter().find(|d| {
        less -= d[1];
        less <= 0.
    });
    found.map_or(0., |d| d[0]).floor()
}

/// Whether some of a line's edges have a span of a kind.
fn marked(line: &Line, kinds: &[i32]) -> Vec<bool> {
    let mut out = vec![false; line.vertices.len()];
    for &[kind, _, first, last] in line.spans.as_chunks::<{ span::FIELDS }>().0 {
        if kinds.contains(&kind) {
            let [first, last] = [first, last].map(|v| usize::try_from(v).unwrap_or(0));
            let last = last.min(out.len());
            out[first.min(last)..last].fill(true);
        }
    }
    out
}

/// The edges of a line: the number of the vertex each begins at.
fn edges<'a>(net: &'a Net, line: &'a Line) -> impl Iterator<Item = usize> + 'a {
    let parts = &net.parts[line.parts.clone()];
    parts
        .iter()
        .flat_map(|part| part.vertices.start..part.vertices.end.saturating_sub(1))
}

fn passages(net: &Net) -> Vec<Passage> {
    let key = |p: P| p.map(f64::to_bits);
    // how many passages end at a place
    let mut ends: HashMap<[u64; 2], usize> = HashMap::new();
    // the passages, each the edges of one after another, and whether a cover marks them
    let mut runs: Vec<(Vec<Passage>, bool)> = vec![];
    for line in net.lines.iter().filter(|line| !line.spans.is_empty()) {
        let tunnel = marked(line, &[span::TUNNEL]);
        let covered = marked(line, &[span::COVERED]);
        // 1 a tunnel, 2 covered
        let mark = |v: usize| {
            let e = v - line.vertices.start;
            let sunk = net.heights[v] < 0. || net.heights[v + 1] < 0.;
            match (tunnel[e], covered[e]) {
                _ if sunk => 0,
                (true, _) => 1,
                (_, true) => 2,
                _ => 0,
            }
        };
        let high = if line.rail() {
            mouth::RAIL
        } else if line.way.light {
            mouth::WALK
        } else {
            mouth::ROAD
        };
        let class = match line.kind {
            RAIL_KIND => RAIL_CLASSES + i32::from(line.class),
            _ => i32::from(line.class),
        };
        for part in &net.parts[line.parts.clone()] {
            let mut before = 0;
            for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                let own = mark(v);
                let [a, b] = [net.units[v], net.units[v + 1]];
                if own == 0 || a == b {
                    // an edge without length ends no passage
                    before = if own == 0 { 0 } else { before };
                    continue;
                }
                if own != before {
                    runs.push((vec![], own == 2));
                }
                before = own;
                let half = line.half(&net.edges[v]);
                let run = &mut runs.last_mut().expect("just begun").0;
                run.push(Passage {
                    ends: [a, b],
                    from: 0.,
                    to: 1.,
                    since: f64::NEG_INFINITY,
                    until: 0.,
                    z: net.zs[v].min(net.zs[v + 1]),
                    half,
                    high,
                    class,
                });
            }
        }
    }
    for (run, _) in &runs {
        for end in [run[0].ends[0], run[run.len() - 1].ends[1]] {
            *ends.entry(key(end)).or_default() += 1;
        }
    }
    let single = |p: P| ends[&key(p)] == 1;
    let reach = mouth::REACH_M / net.unit;
    let mut out = vec![];
    for (mut run, covered) in runs {
        let last = run.len() - 1;
        let open = [single(run[0].ends[0]), single(run[last].ends[1])];
        let long = |p: &Passage| {
            let [a, b] = p.ends;
            hypot(b[0] - a[0], b[1] - a[1])
        };
        if !covered {
            let mut sum = if open[0] { 0. } else { f64::INFINITY };
            for one in &mut run {
                one.since = sum;
                sum += long(one) * net.unit;
            }
            let mut sum = if open[1] { 0. } else { f64::INFINITY };
            for one in run.iter_mut().rev() {
                sum += long(one) * net.unit;
                one.until = sum;
            }
        }
        for (k, one) in run.iter_mut().enumerate() {
            let long = long(one);
            let more = [open[0] && k == 0, open[1] && k == last]
                .map(|on| if on { reach / long } else { 0. });
            let all = 1. + more[0] + more[1];
            let [a, b] = one.ends;
            one.ends = [
                [0, 1].map(|c| a[c] - more[0] * (b[c] - a[c])),
                [0, 1].map(|c| b[c] + more[1] * (b[c] - a[c])),
            ];
            one.from = more[0] / all;
            one.to = (1. + more[0]) / all;
        }
        out.extend(run);
    }
    out
}

/// Houses by the squares their boxes lie in, each asked for once along a way.
struct Beside {
    cell: f64,
    squares: HashMap<Square, Vec<usize>>,
}

impl Beside {
    fn of(&self, [a, b]: [P; 2]) -> Vec<usize> {
        let low = [0, 1].map(|k| a[k].min(b[k]));
        let high = [0, 1].map(|k| a[k].max(b[k]));
        let mut out: Vec<usize> = vec![];
        for own in squares([low, high], self.cell) {
            for &k in self.squares.get(&own).into_iter().flatten() {
                if !out.contains(&k) {
                    out.push(k);
                }
            }
        }
        out
    }
}

impl Corrected {
    /// Of a map by its lines as the data have them. `thickness`: of decks and of those of light ways in metres.
    pub fn new(city: &City, net: &Net, thickness: [f64; 2]) -> Corrected {
        let cell = over::CELL_M / net.unit;
        let passages = passages(net);
        let mut passed = HashSet::new();
        for p in &passages {
            let [a, b] = p.ends;
            let low = [0, 1].map(|k| a[k].min(b[k]));
            passed.extend(squares([low, [0, 1].map(|k| a[k].max(b[k]))], cell));
        }
        // the squares in which decks lie, and the ends of railways up there
        let mut decked = HashSet::new();
        let mut ends: HashMap<[u64; 2], Option<P>> = HashMap::new();
        for line in &net.lines {
            if line.flat || line.spans.is_empty() {
                continue;
            }
            for v in edges(net, line) {
                if 10. * net.heights[v].min(net.heights[v + 1]) >= over::HIGH {
                    mark(&mut decked, net.units[v], net.units[v + 1], cell);
                }
            }
            if !line.rail() {
                continue;
            }
            for part in &net.parts[line.parts.clone()] {
                for v in [part.first(), part.last()] {
                    if 10. * net.heights[v] >= over::HIGH {
                        let p = net.units[v];
                        ends.entry(p.map(f64::to_bits))
                            .and_modify(|end| *end = None)
                            .or_insert(Some(p));
                    }
                }
            }
        }
        // the roofs, what else may stand on a viaduct, and the houses beside a passage
        let mut some: Vec<One> = vec![];
        let mut beside = Beside {
            cell,
            squares: HashMap::new(),
        };
        for (number, row) in city.layer("buildings").enumerate() {
            let mut points = row.points().map(|q| city.units(q));
            let Some(first) = points.next() else { continue };
            let (low, high) = points.fold((first, first), |(low, high), p| {
                (
                    [0, 1].map(|k| low[k].min(p[k])),
                    [0, 1].map(|k| high[k].max(p[k])),
                )
            });
            let roof = row.kind == over::OUTBUILDING;
            let assumed = !roof && row.source >= ASSUMED;
            let hall = assumed && squares([low, high], cell).any(|own| decked.contains(&own));
            let near = roof || hall || squares([low, high], cell).any(|own| passed.contains(&own));
            if !near {
                continue;
            }
            for own in squares([low, high], cell) {
                beside.squares.entry(own).or_default().push(some.len());
            }
            let ring = |part: &terrabake_reader::Part| {
                part.pts.iter().map(|&q| city.units(q)).collect::<Vec<P>>()
            };
            some.push(One {
                number,
                row,
                rings: row.parts.iter().map(ring).collect(),
                roof,
                hall,
                street: 0.,
                walk: 0.,
                rails: 0.,
                decks: 0.,
                under: vec![],
                tracks: vec![],
                bridge: 0.,
                level: 0.,
                open: row.min > 0,
                top: f64::from(row.height),
            });
        }
        for line in &net.lines {
            ways(net, line, thickness, &beside, &mut some);
        }
        let mut out = Corrected::default();
        for one in &mut some {
            let Some([foot, top]) = stands(one, &ends, net.unit) else {
                continue;
            };
            let over = foot > 0.;
            if over && !one.roof {
                out.halls.insert(one.number);
            }
            one.open = over;
            one.top = top;
            out.houses.insert(one.number, [foot as u16, top as u16]);
        }
        out.mouths = mouths(&passages, &beside, &some, net.unit);
        out
    }
}

/// How much of the ways of a line lies in the outlines of houses, on the ground, up on bridges and beneath them.
fn ways(net: &Net, line: &Line, thickness: [f64; 2], beside: &Beside, some: &mut [One]) {
    if line.rail() && line.flat {
        return;
    }
    let mut covers = None;
    for v in edges(net, line) {
        let [low, high] = [f64::min, f64::max].map(|f| f(net.heights[v], net.heights[v + 1]));
        let lies = !line.rail() && low == 0. && high == 0.;
        if !lies && 10. * low < over::HIGH {
            continue;
        }
        let way = [net.units[v], net.units[v + 1]];
        let state: &State = &net.edges[v];
        if state.hidden() {
            continue;
        }
        for k in beside.of(way) {
            let one = &mut some[k];
            if !one.roof && !one.hall {
                continue;
            }
            let (cuts, odd) = one.crossings(way);
            let (mut sum, mut from, mut inside) = (0., 0., odd);
            for s in cuts.iter().map(|cut| cut.0).chain([1.]) {
                if inside {
                    sum += s - from;
                }
                inside = !inside;
                from = s;
            }
            if sum == 0. {
                continue;
            }
            let long = sum * hypot(way[1][0] - way[0][0], way[1][1] - way[0][1]) * net.unit;
            let wide = long * 2. * line.half(state);
            if lies {
                *(if line.way.light {
                    &mut one.walk
                } else {
                    &mut one.street
                }) += wide;
                continue;
            }
            if line.rail() {
                one.rails += long;
            }
            if !state.bridge {
                continue;
            }
            if one.roof {
                let covers = covers.get_or_insert_with(|| marked(line, &[span::COVERED]));
                if covers[v - line.vertices.start] {
                    one.bridge += wide;
                    let room = if line.way.light {
                        over::WALK
                    } else {
                        over::ROOM
                    };
                    one.level = one.level.max(10. * high + room);
                }
                continue;
            }
            one.decks += wide;
            let deck = [
                10. * low - 10. * thickness[usize::from(line.way.light)],
                wide,
            ];
            one.under.push(deck);
            if line.rail() {
                one.tracks.push(deck);
            }
        }
    }
}

/// The foot and the top of a house in decimetres, where they are others than the file's: over a street, or under a deck (foot 0).
fn stands(one: &mut One, ends: &HashMap<[u64; 2], Option<P>>, unit: f64) -> Option<[f64; 2]> {
    let some = one.street + one.walk + one.decks + one.bridge > 0.;
    if !some || one.open || !(one.roof || one.hall) {
        return None;
    }
    let size = one.size() * unit * unit;
    let share = (one.street + one.walk + one.bridge) / size;
    let least = if one.roof { over::ROOF } else { over::HALL };
    if share < least || (!one.roof && one.rails < over::RAILS_M) {
        if one.roof || one.decks / size < under::SHARE {
            return None;
        }
        let top = underside(&mut one.under) - under::GAP;
        if top < under::LOW - under::GAP || one.top <= top {
            return None;
        }
        // railways that end in it: the hall of a terminus, over its tracks
        let dead = ends.values().flatten().filter(|end| one.holds(**end));
        return (dead.count() < under::ENDS).then_some([0., top]);
    }
    // over what lies highest in it
    let ground = if one.street > 0. {
        over::ROOM
    } else {
        over::WALK
    };
    let bridge = if one.bridge / size < over::ROOF {
        0.
    } else {
        one.level.ceil()
    };
    let foot = ground.max(bridge);
    if one.row.source >= ASSUMED {
        let top = (foot + one.top).max(underside(&mut one.tracks));
        return Some([foot, top]);
    }
    let thin = one.top - over::SLAB;
    if thin < over::WALK || (foot > over::ROOM && foot > thin) {
        return None;
    }
    Some([foot.max(one.top - over::THICK).min(thin), one.top])
}

fn mouths(passages: &[Passage], beside: &Beside, some: &[One], unit: f64) -> Vec<Found> {
    let mut out = vec![];
    for passage in passages {
        let near: Vec<&One> = beside
            .of(passage.ends)
            .into_iter()
            .map(|k| &some[k])
            .filter(|one| !one.open)
            .collect();
        for one in &near {
            let (cuts, odd) = one.crossings(passage.ends);
            for k in 0..cuts.len() {
                out.extend(mouth_at(passage, one, &near, (&cuts, k, odd), unit));
            }
        }
    }
    out
}

/// The mouth where a passage goes through the k-th wall it meets of a house, if it is one.
fn mouth_at(
    passage: &Passage,
    one: &One,
    near: &[&One],
    (cuts, k, odd): (&[Cut], usize, bool),
    unit: f64,
) -> Option<Found> {
    let [a, b] = passage.ends;
    let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    let long = hypot(dx, dy);
    let (s, r, w) = cuts[k];
    // the way goes out of the house there
    let leaves = odd == (k % 2 == 0);
    // before the mark begins only the wall of the house it begins in counts
    let (from, to) = (passage.from, passage.to);
    let first = cuts[k + 1..].iter().all(|cut| cut.0 >= from);
    let last = cuts[..k].iter().all(|cut| cut.0 <= to);
    if (s < from && (leaves || !first)) || (s > to && !(leaves && last)) {
        return None;
    }
    let gone = (s - from) * long * unit;
    if passage.since + gone > mouth::END_M && passage.until - gone > mouth::END_M {
        return None;
    }
    let top = passage.high.min(one.top - passage.z - mouth::ABOVE);
    if top < mouth::LEAST {
        return None;
    }
    let ring = &one.rings[r];
    let (p, q) = (ring[w], ring[(w + 1) % ring.len()]);
    let [wx, wy] = [q[0] - p[0], q[1] - p[1]];
    let wall = hypot(wx, wy);
    let turn = dx * wy - dy * wx;
    let sine = turn.abs() / long / wall;
    if sine < mouth::SKIMS {
        return None;
    }
    // the place just before it
    let out = if leaves { 1. } else { -1. };
    let place = [a[0] + s * dx, a[1] + s * dy];
    let before = [
        place[0] + out * dx / long * 0.5 / unit,
        place[1] + out * dy / long * 0.5 / unit,
    ];
    if near
        .iter()
        .any(|other| other.number != one.number && other.holds(before))
    {
        return None;
    }
    let at = ((place[0] - p[0]) * wx + (place[1] - p[1]) * wy) / wall;
    let wide = passage.half / sine / unit;
    let mut line = one.wall((r, w), at, wide, false);
    line.reverse();
    line.extend(one.wall((r, w), at, wide, true));
    let length: f64 = line
        .windows(2)
        .map(|ends| {
            let [[a, _], [b, _]] = [ends[0], ends[1]];
            hypot(b[0] - a[0], b[1] - a[1])
        })
        .sum();
    if length * unit < mouth::WIDE_M {
        return None;
    }
    // a little before the wall, round slight bends of it
    let off = (turn * out).signum() * mouth::OFF_M / unit;
    let before = |[p, n]: &[P; 2]| [0, 1].map(|k| p[k] + off * n[k]);
    Some(Found {
        house: one.number,
        class: passage.class,
        line: line.iter().map(before).collect(),
        foot: passage.z,
        high: top,
        into: [-out * dx / long, -out * dy / long],
    })
}
