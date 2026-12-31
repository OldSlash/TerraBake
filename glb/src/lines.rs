//! Roads and rail as lines: how each is read from the file, how it is cut into stretches and at its ends,
//! and the ribbons of those on the ground.
use crate::{
    Cancel, City,
    drape::Ground,
    ground::{Area, Chart},
    in_order,
    joints::{Corners, Cut, Joints, LEAST_M, Look, Only, is_round, way::round_end},
    junctions,
    looks::Style,
    mesh::Paint,
    net::{Mode, Net, P, State, half_width, hypot, midway, of_data, states},
    roads::Roads,
    rules::{self, span},
};
use std::{cmp::Ordering, collections::HashMap, ops::Range};
use terrabake_reader::{Q, Row, codec};

/// The length of a way.
pub(crate) fn length([x, y]: P) -> f64 {
    hypot(x, y)
}
fn way(a: P, b: P) -> P {
    [b[0] - a[0], b[1] - a[1]]
}

// ---------------------------------------------------------------- the lines of the file

/// One part of a line.
#[derive(Clone, Debug, Default)]
pub struct Track {
    /// Over the ground in decimetres, a number for every point.
    pub(crate) zs: Vec<i32>,
    /// One for every edge.
    pub states: Vec<State>,
    /// Whether a tunnel may go on beyond its first and its last point.
    pub(crate) open: [bool; 2],
    pub(crate) ends: [End; 2],
}
/// An end of a way: whether the line was cut there, and off the ground, and the anchor beyond the cut:
/// its distance in centimetres and its place in the file's units.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct End {
    pub cut: bool,
    pub aloft: bool,
    pub beyond: Option<(i64, [i64; 2])>,
}

/// A road or rail line of the file.
#[derive(Clone, Debug)]
pub struct Line<'a> {
    pub row: &'a Row,
    /// The number of its row in the layer.
    pub number: usize,
    pub way: rules::Way,
    pub tracks: Vec<Track>,
    /// Nothing ties it to the ground but its own ends.
    pub(crate) anchorless: bool,
}
impl Line<'_> {
    /// Half the width of an edge in metres.
    pub fn half(&self, state: &State) -> f64 {
        let oneway = self.row.road.as_ref().is_some_and(|road| road.oneway);
        half_width(self.way.width, state, oneway)
    }
}

/// Whether a span of kind tunnel holds the vertex `v` alone: at a cut end it says that a tunnel begins
/// or ends exactly there.
fn mouth(row: &Row, v: usize) -> bool {
    row.road.as_ref().is_some_and(|road| {
        road.spans
            .as_chunks::<{ span::FIELDS }>()
            .0
            .iter()
            .any(|s| s[0] == span::TUNNEL && s[2] == s[3] && usize::try_from(s[2]) == Ok(v))
    })
}

/// The roads and rails of a city, in the viewer's order of features: by their first point, then by the
/// others.
pub fn lines(city: &City) -> Vec<Line<'_>> {
    let list = |key: &str| {
        let numbers = city.header[key].as_array();
        numbers.map_or_else(Vec::new, |v| {
            v.iter().filter_map(|n| n.as_i64()).collect::<Vec<_>>()
        })
    };
    let anchors = list(codec::CUT_ANCHORS);
    let mut anchors = anchors.as_chunks::<3>().0.iter();
    let anchorless = list(codec::ANCHORLESS_ROWS);
    let mut out = Vec::new();
    for (number, row) in city.layer("segments").enumerate() {
        let count = row.points().count();
        let spans = row.road.as_ref().map_or(&[][..], |road| &road.spans);
        // heights of another number than the points mean the ground
        let flat = row.zs.len() != count;
        let z = |v: usize| if flat { 0 } else { row.z(v) };
        let states = states(spans, count, |v| f64::from(z(v)));
        let mut beyond = |cut: u8, v: usize| {
            let aloft = cut != 0 && !flat && z(v) != 0;
            End {
                cut: cut != 0,
                aloft,
                beyond: if aloft {
                    anchors.next().map(|a| (a[0], [a[1], a[2]]))
                } else {
                    None
                },
            }
        };
        let ends = [
            beyond(row.cuts[0], 0),
            beyond(row.cuts[1], count.saturating_sub(1)),
        ];
        let class = row.road.as_ref().map_or(0, |road| road.class);
        let mut tracks = Vec::with_capacity(row.parts.len());
        let mut at = 0;
        for (p, part) in row.parts.iter().enumerate() {
            let n = part.pts.len();
            let mut track = Track {
                zs: (at..at + n).map(z).collect(),
                states: states
                    [at.min(states.len())..(at + n).saturating_sub(1).max(at).min(states.len())]
                    .to_vec(),
                open: [true; 2],
                ends: [End::default(); 2],
            };
            if p == 0 {
                track.ends[0] = ends[0];
                track.open[0] = !ends[0].cut || mouth(row, at);
            }
            if p + 1 == row.parts.len() {
                track.ends[1] = ends[1];
                track.open[1] = !ends[1].cut || mouth(row, at + n - 1);
            }
            tracks.push(track);
            at += n;
        }
        out.push(Line {
            row,
            number,
            way: rules::way_of(row.kind, class),
            tracks,
            anchorless: anchorless.contains(&(number as i64)),
        });
    }
    let first = |line: &Line| line.row.points().next().unwrap_or_default();
    out.sort_by(|a, b| {
        let points = |line: &Line| line.row.points().collect::<Vec<Q>>();
        first(a)
            .cmp(&first(b))
            .then_with(|| {
                let (p, q) = (points(a), points(b));
                let n = p.len().min(q.len());
                p[..n].cmp(&q[..n]).then(p.len().cmp(&q.len()))
            })
            .then_with(|| by_content(a.row, b.row))
    });
    out
}

/// The order of two lines of the same points: by their parts, then by what else the data say of them, in
/// the order of the columns' names, and at last by what the bake has corrected.
fn by_content(a: &Row, b: &Row) -> Ordering {
    let parts = |row: &Row| -> Vec<_> { row.parts.iter().map(|p| (p.pts.len(), p.role)).collect() };
    let road = |row: &Row| {
        let road = row.road.as_ref();
        road.map(|r| (r.class, r.oneway, r.subclass, of_data(&r.spans)))
            .unwrap_or_default()
    };
    fn all(row: &Row) -> &[i32] {
        row.road.as_ref().map_or(&[], |road| &road.spans)
    }
    let ((class, oneway, subclass, spans), other) = (road(a), road(b));
    let start = |row: &Row| row.line.map(|line| line.1);
    a.parts
        .len()
        .cmp(&b.parts.len())
        .then_with(|| parts(a).cmp(&parts(b)))
        .then(a.kind.cmp(&b.kind))
        .then(class.cmp(&other.0))
        .then(a.cuts[1].cmp(&b.cuts[1]))
        .then(a.cuts[0].cmp(&b.cuts[0]))
        .then(a.line.map(|line| line.0).cmp(&b.line.map(|line| line.0)))
        .then(oneway.cmp(&other.1))
        .then(start(a).cmp(&start(b)))
        .then_with(|| spans.cmp(&other.3))
        .then(subclass.cmp(&other.2))
        .then_with(|| a.zs.cmp(&b.zs))
        .then_with(|| all(a).cmp(all(b)))
}

// ---------------------------------------------------------------- stretches and their stations

/// Edges of one kind in turn: the vertices `from` to `to` of the net, both included.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stretch {
    pub from: usize,
    pub to: usize,
    pub mode: Mode,
    /// Of its first edge.
    pub state: State,
}

/// The stretches of a part. `broken`: whether a line off the ground is cut at a vertex of its own by
/// another one that goes on there.
pub fn stretches(net: &Net, part: usize, broken: impl Fn(usize) -> bool) -> Vec<Stretch> {
    let Range { start, end } = net.parts[part].vertices;
    let mut out: Vec<Stretch> = Vec::new();
    for edge in start..end.saturating_sub(1) {
        let (state, mode) = (net.edges[edge], net.mode(edge));
        if let Some(last) = out.last_mut() {
            let alike = |s: &State| {
                (
                    s.tunnel,
                    s.enclosed,
                    s.bridge,
                    s.width,
                    s.structure,
                    s.joined,
                )
            };
            let same = last.mode == mode && alike(&last.state) == alike(&state);
            if same && (mode == Mode::Ground || !broken(edge)) {
                last.to = edge + 1;
                continue;
            }
        }
        out.push(Stretch {
            from: edge,
            to: edge + 1,
            mode,
            state,
        });
    }
    out
}

/// The places in metres along a line cut at its ends at which it has a cross-section, of those of its
/// vertices, `along`, and of its cuts.
pub(crate) fn stations(along: &[f64], [start, end]: [Option<&Cut>; 2]) -> Vec<f64> {
    let long = along[along.len() - 1];
    let first = start.map_or(0., |cut| cut.from);
    let last = long - end.map_or(0., |cut| cut.from);
    let least = match start {
        Some(cut) if cut.keep => first + LEAST_M,
        Some(cut) => cut.clear + LEAST_M,
        None => 0.,
    };
    let most = match end {
        Some(cut) if cut.keep => last - LEAST_M,
        Some(cut) => long - cut.clear - LEAST_M,
        None => long,
    };
    let guards = |cut: Option<&Cut>| match cut {
        Some(Cut {
            stops: Some(stops), ..
        }) => stops.clone(),
        Some(cut) if cut.guard => vec![cut.clear],
        _ => vec![],
    };
    let ends = guards(end).into_iter().map(|s| long - s).rev();
    let mut own = guards(start)
        .into_iter()
        .chain(ends)
        .filter(|s| *s > first && *s < last)
        .peekable();
    let mut out = vec![first];
    for &s in &along[1..along.len() - 1] {
        if s <= least || s >= most {
            continue;
        }
        while let Some(guard) = own.next_if(|guard| *guard < s - LEAST_M) {
            out.push(guard);
        }
        if own.peek().is_none_or(|guard| *guard >= s + LEAST_M) {
            out.push(s);
        }
    }
    out.extend(own);
    out.push(last);
    out
}

/// For places along a line the number of the vertex before each, and how far between it and the next one it
/// lies.
pub(crate) fn along_line(along: &[f64], stations: &[f64]) -> Vec<(usize, f64)> {
    let mut k = 0;
    let one = |s: &f64| {
        while k + 2 < along.len() && along[k + 1] <= *s {
            k += 1;
        }
        let long = along[k + 1] - along[k];
        let t = if long > 0. {
            ((s - along[k]) / long).clamp(0., 1.)
        } else {
            0.
        };
        (k, t)
    };
    stations.iter().map(one).collect()
}

/// Metres along a line at each of its places.
pub(crate) fn measured(places: &[P]) -> Vec<f64> {
    let mut out = vec![0.];
    for pair in places.windows(2) {
        out.push(out[out.len() - 1] + length(way(pair[0], pair[1])));
    }
    out
}

// ---------------------------------------------------------------- outlines

/// For every point of a line the way to the left edge of a ribbon along it, for a metre of half its
/// width: the edges lie at `p + half * m` and `p - half * m`.
pub fn miters(points: &[P]) -> Vec<P> {
    let n = points.len();
    let mut ways: Vec<Option<P>> = points
        .windows(2)
        .map(|p| {
            let [x, y] = way(p[0], p[1]);
            let long = length([x, y]);
            (long > 0.).then(|| [x / long, y / long])
        })
        .collect();
    // an edge of no length takes the direction of its neighbour
    let first = ways.iter().flatten().next().copied().unwrap_or([1., 0.]);
    let mut before = first;
    for way in &mut ways {
        before = *way.get_or_insert(before);
    }
    let edge = |i: usize| ways.get(i).copied().flatten().unwrap_or(first);
    (0..n)
        .map(|i| {
            let a = edge(i.saturating_sub(1));
            let b = edge(i.min(n.saturating_sub(2)));
            let sum = [-(a[1] + b[1]), a[0] + b[0]];
            let long = length(sum);
            let left = if long < 1e-9 {
                [-a[1], a[0]]
            } else {
                [sum[0] / long, sum[1] / long]
            };
            // the miter's length over the half width: 1 / cos of half the turn, limited
            let cos = left[0] * -a[1] + left[1] * a[0];
            let scale = (1. / cos.max(1e-6)).min(rules::MITER_LIMIT);
            left.map(|v| v * scale)
        })
        .collect()
}

/// Twice the area of a triangle, more than 0 when it turns to the left.
fn turn(a: P, b: P, c: P) -> f64 {
    let (p, q) = (way(a, b), way(a, c));
    p[0] * q[1] - p[1] * q[0]
}

/// The outline of a ribbon along `points`: rings that all turn to the left and together cover just what
/// the viewer's triangles do. One ring, but where a sharp bend folds the ribbon.
pub fn outline(points: &[P], half: f64) -> Vec<Vec<P>> {
    let edge = |side: f64| {
        let at = move |(p, m): (&P, P)| [p[0] + side * half * m[0], p[1] + side * half * m[1]];
        points
            .iter()
            .zip(miters(points))
            .map(at)
            .collect::<Vec<P>>()
    };
    outline_of(&edge(1.), &edge(-1.))
}

/// The same of a ribbon between its left and its right edge.
fn outline_of(left: &[P], right: &[P]) -> Vec<Vec<P>> {
    let mut rings = Vec::new();
    let (mut from, mut all) = (0, 0.);
    let mut close = |from: usize, to: usize, area: f64| {
        if area > 0. {
            let mut ring = right[from..=to].to_vec();
            ring.extend(left[from..=to].iter().rev());
            ring.dedup();
            rings.push(ring);
        }
    };
    let mut folded = Vec::new();
    for i in 0..left.len().saturating_sub(1) {
        let triangles = [
            [left[i], right[i], left[i + 1]],
            [right[i], right[i + 1], left[i + 1]],
        ];
        let areas = triangles.map(|[a, b, c]| turn(a, b, c));
        if areas.iter().all(|&area| area >= 0.) {
            all += areas[0] + areas[1];
            continue;
        }
        close(from, i, all);
        all = 0.;
        from = i + 1;
        folded.extend(triangles.into_iter().filter_map(turned));
    }
    close(from, left.len().saturating_sub(1), all);
    rings.extend(folded);
    rings
}

/// A triangle as a ring that turns to the left; none where it has no area.
fn turned([a, b, c]: [P; 3]) -> Option<Vec<P>> {
    match turn(a, b, c) {
        area if area > 0. => Some(vec![a, b, c]),
        area if area < 0. => Some(vec![a, c, b]),
        _ => None,
    }
}

/// The strip between two cross-sections: its four corners, right at the first, right and left at the second,
/// left at the first; or its triangles, where a sharp bend turns one over. Every ring turns to the left;
/// beside it what belongs to each corner.
pub(crate) fn between<T: Copy>(
    [l0, l1]: [(P, T); 2],
    [r0, r1]: [(P, T); 2],
) -> Vec<(Vec<P>, Vec<T>)> {
    let areas = [[l0, r0, l1], [r0, r1, l1]].map(|t| turn(t[0].0, t[1].0, t[2].0));
    if areas.iter().all(|&area| area > 0.) {
        return vec![[r0, r1, l1, l0].into_iter().unzip()];
    }
    [[l0, r0, l1], [r0, r1, l1]]
        .into_iter()
        .filter_map(triangle)
        .collect()
}

/// A triangle with what belongs to its corners, turning to the left; none where it has no area.
pub(crate) fn triangle<T: Copy>([a, b, c]: [(P, T); 3]) -> Option<(Vec<P>, Vec<T>)> {
    match turn(a.0, b.0, c.0) {
        area if area > 0. => Some([a, b, c].into_iter().unzip()),
        area if area < 0. => Some([a, c, b].into_iter().unzip()),
        _ => None,
    }
}

// ---------------------------------------------------------------- ribbons on the ground

/// How the plain look has a stretch: half its width, and the places before and after it by which its ends turn as if
/// it went on.
struct Laid {
    half: f64,
    before: Option<P>,
    after: Option<P>,
}

/// The step in which the viewer holds how far one look lies from another: widths that differ by less are one.
const ASIDE_M: f64 = 1. / 256.;

/// The plain look's own of the vertices `from` to `to` of a part.
fn laid(roads: &Roads, line: usize, part: usize, stretch: &Stretch, flat: bool) -> Laid {
    let net = &roads.net;
    let (first, last) = (net.parts[part].first(), net.parts[part].last());
    let (from, to) = (stretch.from, stretch.to);
    let half = |look: Look| look.half(net, line, from);
    let [own, other, stated] = roads.looks.map(half);
    let like = [own, other]
        .into_iter()
        .find(|half| (half - stated).abs() < ASIDE_M);
    // a flat map's ribbons turn at the ends of a stretch as if they went on
    let next = |goes: bool, v: usize| (flat && goes).then(|| net.places[v]);
    Laid {
        half: like.unwrap_or(stated),
        before: next(from > first, from.wrapping_sub(1)),
        after: next(to < last, to + 1),
    }
}

/// A place whose ground an end takes, and whether the piece beside it gets no points of its own, so that its
/// edges run straight from its corners; and the places its left and its right corner lie by, for so many metres.
#[derive(Clone, Copy, Default)]
struct Rest {
    at: Option<P>,
    whole: bool,
    sides: Option<([P; 2], f64)>,
}

/// A line on the ground with its ends cut.
struct CutLine {
    places: Vec<P>,
    rests: [Rest; 2],
}

fn cut_line(places: Vec<P>, cuts: [Option<&Cut>; 2], leans: [Option<([P; 2], f64)>; 2]) -> CutLine {
    let mut out = cut_ends(places, cuts, leans);
    // an end that goes round a turn has a second cross-section in the same place
    let round = |cut: Option<&Cut>| cut.is_some_and(|cut| cut.looks[0].turn.is_some());
    if round(cuts[0]) {
        out.places.insert(0, out.places[0]);
    }
    if round(cuts[1]) {
        out.places.push(out.places[out.places.len() - 1]);
    }
    out
}

fn cut_ends(places: Vec<P>, cuts: [Option<&Cut>; 2], leans: [Option<([P; 2], f64)>; 2]) -> CutLine {
    let [start, end] = cuts;
    let rests = [0, 1].map(|k| {
        let own = cuts[k].and_then(|cut| cut.sides).map(|sides| (sides, 0.));
        // as one looks along the line
        let seen = |([l, r], hold): ([P; 2], f64)| (if k == 1 { [r, l] } else { [l, r] }, hold);
        Rest {
            at: cuts[k].and_then(|cut| cut.rest),
            whole: cuts[k].is_some_and(|cut| cut.guard),
            sides: own.or(leans[k]).map(seen),
        }
    });
    if start.is_none() && end.is_none() {
        return CutLine { places, rests };
    }
    let n = places.len() - 1;
    let far = length(way(places[0], places[1]));
    let near = length(way(places[n - 1], places[n]));
    let clear = cuts.map(|cut| cut.map_or(0., |cut| cut.clear));
    let guard = cuts.iter().flatten().any(|cut| cut.guard);
    let both = clear[0] + if n == 1 { clear[1] } else { 0. };
    if guard || both > far - 0.1 || clear[1] > near - 0.1 {
        let along = measured(&places);
        let at = along_line(&along, &stations(&along, cuts));
        let at = at.iter();
        let places = at.map(|&(k, t)| midway(places[k], places[k + 1], t));
        return CutLine {
            places: places.collect(),
            rests,
        };
    }
    // the line keeps its vertices, only its ends lie a little farther in
    let mut own = places.clone();
    if let Some(cut) = start {
        own[0] = midway(places[0], places[1], cut.from / far);
    }
    if let Some(cut) = end {
        own[n] = midway(places[n], places[n - 1], cut.from / near);
    }
    CutLine { places: own, rests }
}

/// The places along an edge where the viewer gives a level road on terrain a point of its own: every
/// 5 m at most, and of those as few as keep the surface and the drawn ground within 0.1 m of a straight
/// line between two of them; each with the surface's height. `(a, .., b]`.
fn bends(a: P, b: P, whole: bool, ground: &Ground) -> Vec<(P, f64)> {
    let long = length(way(a, b));
    let n = ((long / rules::LEVEL_SPACING_M - 1e-9).ceil() as usize).max(1);
    let at = |k: usize| {
        let t = k as f64 / n as f64;
        if k == n { b } else { midway(a, b, t) }
    };
    let places: Vec<(P, [f64; 2])> = (0..=n)
        .map(|k| (at(k), [ground.surface_at(at(k)), ground.height_at(at(k))]))
        .collect();
    let mut kept = vec![false; n + 1];
    kept[n] = true;
    let mut open = if whole { vec![] } else { vec![(0, n)] };
    while let Some((from, to)) = open.pop() {
        let (mut worst, mut found) = (rules::LEVEL_BEND_M, 0);
        for k in from + 1..to {
            let t = (k - from) as f64 / (to - from) as f64;
            let off = |c: usize| {
                (places[k].1[c] - places[from].1[c] - t * (places[to].1[c] - places[from].1[c]))
                    .abs()
            };
            let off = off(0).max(off(1));
            // one of two as far off, by what the last bits say, is no farther: heights and places are in
            // round numbers, and so is no such difference
            if off > worst + 1.37e-5 {
                (worst, found) = (off, k);
            }
        }
        if found > 0 {
            kept[found] = true;
            open.extend([(from, found), (found, to)]);
        }
    }
    places
        .into_iter()
        .zip(kept)
        .skip(1)
        .filter_map(|((p, [height, _]), kept)| kept.then_some((p, height)))
        .collect()
}

/// A line on the ground with each of its sharp turns there three times, for the three cross-sections with which
/// a strip goes round it, and the numbers of the first of them.
fn with_rounds(places: Vec<P>, half: f64) -> (Vec<P>, Vec<usize>) {
    let mut out: Vec<P> = Vec::with_capacity(places.len());
    let mut rounds = vec![];
    for (i, &at) in places.iter().enumerate() {
        out.push(at);
        if i == 0 || i + 1 == places.len() {
            continue;
        }
        let (a, b) = (way(places[i - 1], at), way(at, places[i + 1]));
        let long = length(a) * length(b);
        if long == 0. {
            continue;
        }
        let cosine = (a[0] * b[0] + a[1] * b[1]) / long;
        if is_round(1. / f64::midpoint(1., cosine).max(1e-6).sqrt(), half) {
            rounds.push(out.len() - 1);
            out.extend([at, at]);
        }
    }
    (out, rounds)
}

/// The edges of a line that has a turn three times from the place `i` on: the inner corner stays, the outer one
/// goes in a circle.
fn go_round(places: &[P], half: f64, i: usize, edges: &mut [Vec<P>; 2]) {
    let at = places[i];
    let before = places[..i].iter().rev().find(|p| **p != at);
    let after = places[i + 3..].iter().find(|p| **p != at);
    let (Some(&before), Some(&after)) = (before, after) else {
        return;
    };
    let unit = |a: P, b: P| {
        let (own, long) = (way(a, b), length(way(a, b)));
        own.map(|v| v / long)
    };
    let (seam, on) = round_end(at, unit(before, at), unit(at, after), half);
    let (_, [l, r]) = round_end(at, unit(after, at), unit(at, before), half);
    for (k, [left, right]) in [(i, [r, l]), (i + 1, seam), (i + 2, on)] {
        edges[0][k] = left;
        edges[1][k] = right;
    }
}

/// A level line whose ends may lean: its points, their own heights, those of its two edges, and where its vertices
/// are among them.
struct Leaning<'a> {
    all: &'a mut Vec<P>,
    own: &'a mut Vec<f64>,
    both: &'a mut [Vec<f64>; 2],
    at: &'a mut [usize],
}
impl Leaning<'_> {
    fn reverse(&mut self) {
        self.all.reverse();
        self.own.reverse();
        self.both.iter_mut().for_each(|heights| heights.reverse());
        let last = self.all.len() - 1;
        self.at.iter_mut().for_each(|v| *v = last - *v);
    }

    /// The same from its other end.
    fn turned(mut self, lean: impl FnOnce(Leaning)) {
        self.reverse();
        lean(Leaning {
            all: self.all,
            own: self.own,
            both: self.both,
            at: self.at,
        });
        self.reverse();
    }

    /// The two corners of its first end lie as high as what it meets, `sides`, and so does the way that lies under
    /// that, `hold` metres, which has a cross-section where it comes out; from there on it goes over to its own
    /// height, level across. Where that would be steep only the end itself leans, or nothing.
    fn lean_to(mut self, sides: [f64; 2], hold: f64) {
        if !self.leans(sides, hold) && hold > 0. {
            self.leans(sides, 0.);
        }
    }

    /// Whether it had room for that.
    fn leans(&mut self, sides: [f64; 2], hold: f64) -> bool {
        let Leaning { all, own, both, at } = self;
        let along = measured(all);
        let long = along[along.len() - 1];
        if hold > 0.45 * long {
            return false;
        }
        // its own height where it comes out
        let mut i = 0;
        while hold > 0. && along[i + 1] < hold {
            i += 1;
        }
        let edge = along[i + 1] - along[i];
        let t = if hold > 0. {
            (hold - along[i]) / if edge == 0. { 1. } else { edge }
        } else {
            0.
        };
        let height = own[i]
            + if t == 0. {
                0.
            } else {
                t * (own[i + 1] - own[i])
            };
        let most = (sides[0] - height).abs().max((sides[1] - height).abs());
        if most < rules::LEVEL_LEAN_M {
            return true;
        }
        if rules::LEVEL_STEEP * most > 0.45 * long - hold {
            return false;
        }
        if hold - along[i] > 0.5 && along[i + 1] - hold > 0.5 {
            all.insert(i + 1, midway(all[i], all[i + 1], t));
            for heights in both.iter_mut().chain([&mut **own]) {
                heights.insert(i + 1, height);
            }
            for v in at.iter_mut().filter(|v| **v > i) {
                *v += 1;
            }
        }
        let reach = (rules::LEVEL_LEAN_FOR * most).min(0.45 * long - hold);
        for (k, s) in measured(all).into_iter().enumerate() {
            if s >= hold + reach {
                break;
            }
            let share = ((hold + reach - s) / reach).min(1.);
            for (heights, side) in both.iter_mut().zip(sides) {
                heights[k] += share * (side - own[k]);
            }
        }
        true
    }
}

/// A ribbon on the ground, level across: its left and its right edge at every cross-section, and the heights
/// of both there; and where an end begins as wide as the way before, the corners of that width.
#[derive(Clone, Debug)]
pub struct Ribbon {
    /// Row in the segments layer before the network sort.
    pub feature: usize,
    /// In the viewer's drawing order (`rules::order`).
    pub order: u32,
    pub paint: Paint,
    pub left: Vec<P>,
    pub right: Vec<P>,
    pub heights: [Vec<f64>; 2],
    pub wide: [Option<[P; 2]>; 2],
    /// Half its width in metres.
    pub half: f64,
    /// Where it has no lane lines, in metres along it, and its paint there.
    pub unlined: (Vec<[f64; 2]>, Paint),
}

impl Ribbon {
    /// The wedges beside its own strip at an end that begins wider.
    fn wedges(&self) -> Vec<[(P, f64); 3]> {
        let n = self.left.len();
        let mut out = vec![];
        for (wide, narrow, next) in [(self.wide[0], 0, 1), (self.wide[1], n - 1, n - 2)] {
            let edges = [&self.left, &self.right].into_iter().zip(&self.heights);
            for (corner, (edge, heights)) in wide.into_iter().flatten().zip(edges) {
                let at = |k: usize| (edge[k], heights[k]);
                out.push([(corner, heights[narrow]), at(narrow), at(next)]);
            }
        }
        out
    }

    /// Its triangles: places and heights.
    pub fn triangles(&self) -> Vec<[(P, f64); 3]> {
        let strip = (0..self.left.len() - 1).flat_map(|k| {
            let [l0, l1] = [k, k + 1].map(|k| (self.left[k], self.heights[0][k]));
            let [r0, r1] = [k, k + 1].map(|k| (self.right[k], self.heights[1][k]));
            [[l0, r0, l1], [r0, r1, l1]]
        });
        strip.chain(self.wedges()).collect()
    }

    /// What it covers. On a flat map it is one area, or the pieces that a sharp bend folds; on terrain a piece
    /// between two cross-sections each, with the heights of its corners.
    fn areas(&self, flat: bool) -> Vec<Area> {
        let area = |(ring, heights): (Vec<P>, Vec<f64>), chart: Option<Chart>, k: usize| Area {
            layer: "segments",
            object: crate::mesh::Object::Row(self.feature),
            order: self.order,
            paint: self.paint_at(k),
            rings: vec![ring],
            heights: if flat { vec![] } else { heights },
            chart,
        };
        // a texture runs along the way, piece by piece
        let painted = self.paint.skin.picture().is_some();
        let along = self.along();
        let chart = |k: usize| painted.then(|| self.chart(k, along[k])).flatten();
        let count = self.left.len();
        let ends = self.wedges().into_iter().enumerate();
        let wedges = ends.filter_map(|(n, wedge)| {
            let k = if n < 2 && self.wide[0].is_some() {
                0
            } else {
                count - 2
            };
            Some(area(triangle(wedge)?, chart(k), k))
        });
        if flat && !painted {
            let rings = outline_of(&self.left, &self.right);
            let strip = rings.into_iter().map(|ring| (ring, vec![]));
            return strip.map(|own| area(own, None, 0)).chain(wedges).collect();
        }
        let strip = (0..count - 1).flat_map(|k| {
            let ends = [k, k + 1];
            let pieces = between(
                ends.map(|k| (self.left[k], self.heights[0][k])),
                ends.map(|k| (self.right[k], self.heights[1][k])),
            );
            pieces
                .into_iter()
                .map(move |own| (own, k))
                .collect::<Vec<_>>()
        });
        let strip = strip.map(|(own, k)| area(own, chart(k), k));
        strip.chain(wedges).collect()
    }

    /// Its paint from a cross-section to the next.
    fn paint_at(&self, k: usize) -> Paint {
        let (none, bare) = &self.unlined;
        if none.is_empty() {
            return self.paint;
        }
        let along = self.along();
        let middle = (along[k] + along[k + 1]) / 2.;
        match none.iter().any(|[a, b]| (*a..*b).contains(&middle)) {
            true => *bare,
            false => self.paint,
        }
    }

    /// How far along the middle every cross-section lies.
    fn along(&self) -> Vec<f64> {
        let middle = |k: usize| midway(self.left[k], self.right[k], 0.5);
        let mut out = vec![0.; self.left.len()];
        for k in 1..out.len() {
            out[k] = out[k - 1] + length(way(middle(k - 1), middle(k)));
        }
        out
    }

    /// How a texture lies on the piece from a cross-section to the next, `s` metres along; none where that has no length.
    fn chart(&self, k: usize, s: f64) -> Option<Chart> {
        let [a, b] = [k, k + 1].map(|k| midway(self.left[k], self.right[k], 0.5));
        let long = length(way(a, b));
        (long > 1e-6).then(|| Chart {
            from: a,
            way: way(a, b).map(|v| v / long),
            s,
            half: self.half,
        })
    }
}

/// From the corners of an end, that of the place `i`, the edges go straight to the next cross-section, that of
/// `to`; where the line turns so sharply there that its corners are cut short, on along its own edges, `half`
/// metres from its middle.
fn straighten(
    places: &[P],
    half: f64,
    corners: [P; 2],
    (i, to): (usize, usize),
    edges: &mut [Vec<P>; 2],
) {
    let along = way(places[i], places[to]);
    let long = match length(along) {
        0. => 1.,
        long => long,
    };
    let by = if to > i { 1. } else { -1. };
    let [nx, ny] = [-by * along[1] / long, by * along[0] / long];
    let [mut a, mut b] = [edges[0][to], edges[1][to]];
    let m = places[to];
    if (a[0] - m[0]) * nx + (a[1] - m[1]) * ny < half - 0.01 {
        a = [m[0] + half * nx, m[1] + half * ny];
    }
    if (m[0] - b[0]) * nx + (m[1] - b[1]) * ny < half - 0.01 {
        b = [m[0] - half * nx, m[1] - half * ny];
    }
    let between: Vec<usize> = if to > i {
        (i..to).collect()
    } else {
        (to + 1..=i).collect()
    };
    for k in between {
        let t = length(way(places[i], places[k])) / long;
        edges[0][k] = midway(corners[0], a, t);
        edges[1][k] = midway(corners[1], b, t);
    }
}

/// The ribbon of a stretch on the ground as the plain look has it.
fn ribbon(
    roads: &Roads,
    joints: &mut Joints,
    line: usize,
    part: usize,
    stretch: &Stretch,
    ground: &Ground,
    unlined: &HashMap<usize, Vec<[f64; 2]>>,
) -> Ribbon {
    let net = &roads.net;
    let own = &net.lines[line];
    let flat = ground.flat();
    let Laid {
        half,
        before,
        after,
    } = laid(roads, line, part, stretch, flat);
    let cuts = if own.rail() {
        [None, None]
    } else {
        ground_cuts(net, joints, line, part, stretch)
    };
    // on terrain a square end leans all the same
    let ends = [
        (stretch.from, net.parts[part].first()),
        (stretch.to, net.parts[part].last()),
    ];
    let leans = [0, 1].map(|k| {
        let own = !flat && !own.rail() && cuts[k].is_none() && ends[k].0 == ends[k].1;
        let own = own && !net.parts[part].cut(k);
        own.then(|| joints.leans_on(ends[k].0, k == 1)).flatten()
    });
    let places = net.places[stretch.from..=stretch.to].to_vec();
    let CutLine { places, rests } = cut_line(places, [0, 1].map(|k| cuts[k].as_deref()), leans);
    let (places, rounds) = with_rounds(places, half);

    // level across, with the points the ground asks for; `at`: where the vertices are among them
    let (mut all, mut heights, mut at) = (vec![places[0]], vec![0.; places.len()], vec![0]);
    if flat {
        all.clone_from(&places);
        at = (0..places.len()).collect();
    } else {
        heights = vec![ground.surface_at(places[0])];
        for (k, pair) in places.windows(2).enumerate() {
            let whole = (k == 0 && rests[0].whole) || (k + 2 == places.len() && rests[1].whole);
            for (p, height) in bends(pair[0], pair[1], whole, ground) {
                all.push(p);
                heights.push(height);
            }
            at.push(all.len() - 1);
        }
        let last = heights.len() - 1;
        for (k, rest) in [0, last].into_iter().zip(rests) {
            if let Some(place) = rest.at {
                heights[k] = ground.surface_at(place);
            }
        }
    }
    let mut both = [heights.clone(), heights.clone()];
    if !flat {
        for (end, rest) in rests.into_iter().enumerate() {
            let Some((sides, hold)) = rest.sides else {
                continue;
            };
            let sides = sides.map(|p| ground.surface_at(p));
            let line = Leaning {
                all: &mut all,
                own: &mut heights,
                both: &mut both,
                at: &mut at,
            };
            if end == 0 {
                line.lean_to(sides, hold);
            } else {
                line.turned(|line| line.lean_to(sides, hold));
            }
        }
    }
    let lead = usize::from(before.is_some());
    let turns: Vec<P> = before
        .into_iter()
        .chain(all.iter().copied())
        .chain(after)
        .collect();
    let turns = miters(&turns);
    let mut edges = [half, -half].map(|w| -> Vec<P> {
        let at = |(p, m): (&P, &P)| [p[0] + m[0] * w, p[1] + m[1] * w];
        all.iter().zip(&turns[lead..]).map(at).collect()
    });
    // the end as one looks along the line
    let look = roads.looks.len() - 1;
    let seen = |pair: [P; 2], end: usize| if end == 1 { [pair[1], pair[0]] } else { pair };
    let last = all.len() - 1;
    let nexts = [(0, at[1]), (last, at[at.len() - 2])];
    let ends: [Option<&Corners>; 2] = [0, 1].map(|k| cuts[k].as_ref().map(|cut| cut.look(look)));
    for &k in &rounds {
        go_round(&all, half, at[k], &mut edges);
    }
    for k in 0..2 {
        if let Some(own) = ends[k] {
            if let Some(turn) = own.turn {
                let next = if k == 0 {
                    (1, at[2])
                } else {
                    (last - 1, at[at.len() - 3])
                };
                straighten(&all, half, seen(turn, k), next, &mut edges);
            }
            straighten(&all, half, seen(own.at, k), nexts[k], &mut edges);
        }
    }
    // an end that begins as wide as the way before keeps its own strip, and a wedge on either side
    let mut wide = [None; 2];
    for k in 0..2 {
        if let Some(own) = ends[k].and_then(|own| own.own) {
            let ([l, r], i) = (seen(own, k), nexts[k].0);
            wide[k] = Some([
                std::mem::replace(&mut edges[0][i], l),
                std::mem::replace(&mut edges[1][i], r),
            ]);
        }
    }
    let [left, right] = edges;
    let dress = ground.dress();
    let plain = Paint {
        colour: own.way.colour,
        unlit: true,
        ..Paint::default()
    };
    // told from the start of the stretch
    let from = net.length(net.parts[part].vertices.start, stretch.from);
    let none = unlined.get(&part).into_iter().flatten();
    let none = none.map(|gap| gap.map(|s| s - from)).collect();
    Ribbon {
        feature: own.number,
        order: rules::order::ribbon(stretch.state.order, own.way.rank),
        paint: dress.way(&own.way, own.rail(), own.oneway, half, plain),
        left,
        right,
        heights: both,
        wide,
        half,
        unlined: (none, dress.crossing(&own.way, plain)),
    }
}

/// How a stretch on the ground is cut at its two ends: by what its line meets there, or where it goes on from a
/// wider one.
fn ground_cuts(
    net: &Net,
    joints: &mut Joints,
    line: usize,
    part: usize,
    stretch: &Stretch,
) -> [Option<std::rc::Rc<Cut>>; 2] {
    let own = &net.parts[part];
    let long = net.length(stretch.from, stretch.to);
    [(stretch.from, own.first()), (stretch.to, own.last())]
        .into_iter()
        .enumerate()
        .map(|(end, (v, last))| {
            let back = end == 1;
            if v == last {
                return if own.cut(end) {
                    None
                } else {
                    joints.cut(v, back)
                };
            }
            let before = &net.edges[if back { v } else { v - 1 }];
            if before.hidden() {
                return None;
            }
            joints
                .inner(line, v, back, 0.45 * long, false)
                .map(std::rc::Rc::new)
        })
        .collect::<Vec<_>>()
        .try_into()
        .unwrap_or_default()
}

/// The ribbons of the roads and rails on the ground as the viewer's plain look has them, in the order of the
/// lines.
pub fn strips(
    roads: &Roads,
    ground: &Ground,
    threads: usize,
    cancel: &Cancel,
) -> anyhow::Result<Vec<Ribbon>> {
    let net = &roads.net;
    let count = net.lines.len();
    let shares: Vec<Range<usize>> = (0..count)
        .step_by(4096)
        .map(|from| from..(from + 4096).min(count))
        .collect();
    let paved = junctions::paved(roads);
    let unlined = match ground.dress().style {
        Style::Natural => junctions::unlined(roads),
        _ => HashMap::new(),
    };
    let found = in_order(&shares, threads, cancel, |share| {
        let mut joints = Joints::new(net, &roads.table, &roads.looks, None, Only::Lying);
        joints.paved = Some(&paved);
        let mut out = vec![];
        for line in share.clone() {
            for part in net.lines[line].parts.clone() {
                for stretch in stretches(net, part, |_| false) {
                    if stretch.mode == Mode::Ground && !stretch.state.hidden() {
                        out.push(ribbon(
                            roads,
                            &mut joints,
                            line,
                            part,
                            &stretch,
                            ground,
                            &unlined,
                        ));
                    }
                }
            }
        }
        Ok(out)
    })?;
    Ok(found.into_iter().flatten().collect())
}

/// The roads and rails on the ground in the viewer's drawing order: lower levels first, then lesser
/// classes, and of classes of one rank the later line over the earlier. On a flat map an area is a stretch, or
/// the pieces of one that a sharp bend folds; on terrain it is a piece between two cross-sections, with the
/// heights of its corners.
pub fn ribbons(
    roads: &Roads,
    ground: &Ground,
    threads: usize,
    cancel: &Cancel,
) -> anyhow::Result<Vec<Area>> {
    let strips = strips(roads, ground, threads, cancel)?;
    let mut out: Vec<Area> = strips
        .iter()
        .flat_map(|strip| strip.areas(ground.flat()))
        .collect();
    out.extend(junctions::areas(roads, ground));
    out.sort_by_key(|area| area.order);
    Ok(out)
}

/// The middle lines of what lies on the ground of roads and rail, edge by edge: both ends and half the width
/// in metres, and `more`.
pub(crate) fn pieces(net: &Net, more: f64) -> Vec<(P, P, f64)> {
    let mut out = Vec::new();
    for line in &net.lines {
        for part in line.parts.clone() {
            for stretch in stretches(net, part, |_| false) {
                if stretch.mode == Mode::Ground && !stretch.state.hidden() {
                    let half = line.half(&stretch.state) + more;
                    let places = net.places[stretch.from..=stretch.to].windows(2);
                    out.extend(places.map(|p| (p[0], p[1], half)));
                }
            }
        }
    }
    out
}

/// Tells whether a place lies on one of many ribbons.
#[derive(Debug)]
pub struct Clearance {
    cell: f64,
    pieces: Vec<([f64; 2], [f64; 2], f64)>,
    cells: HashMap<[i64; 2], Vec<usize>>,
}
impl Clearance {
    /// `size`: the edge of the squares it sorts them into, in whatever they are measured in.
    pub fn new(pieces: Vec<([f64; 2], [f64; 2], f64)>, size: f64) -> Self {
        let mut cells: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
        let cell = |v: f64| (v / size).floor() as i64;
        for (number, (a, b, half)) in pieces.iter().enumerate() {
            for x in cell(a[0].min(b[0]) - half)..=cell(a[0].max(b[0]) + half) {
                for y in cell(a[1].min(b[1]) - half)..=cell(a[1].max(b[1]) + half) {
                    cells.entry([x, y]).or_default().push(number);
                }
            }
        }
        Self {
            cell: size,
            pieces,
            cells,
        }
    }
    /// Whether there is no ribbon at all.
    pub fn is_empty(&self) -> bool {
        self.pieces.is_empty()
    }
    /// Whether the place lies within half a ribbon's width of its middle line.
    pub fn covers(&self, p: [f64; 2]) -> bool {
        let cell = p.map(|v| (v / self.cell).floor() as i64);
        self.cells.get(&cell).is_some_and(|numbers| {
            numbers.iter().any(|&k| {
                let (a, b, half) = self.pieces[k];
                let along = way(a, b);
                let from = way(a, p);
                let long = along[0] * along[0] + along[1] * along[1];
                let t = if long > 0. {
                    ((from[0] * along[0] + from[1] * along[1]) / long).clamp(0., 1.)
                } else {
                    0.
                };
                let off = [t * along[0] - from[0], t * along[1] - from[1]];
                off[0] * off[0] + off[1] * off[1] <= half * half
            })
        })
    }
}
