//! Roads and rail as lines: how each is read from the file, how it is cut into stretches and at its ends,
//! and the ribbons of those on the ground.
use crate::{
    Cancel, City,
    drape::Ground,
    ground::Area,
    in_order,
    joints::{Corners, Cut, Joints, LEAST_M, Look, Only},
    mesh::Paint,
    net::{Mode, Net, P, State, half_width, hypot, midway, states},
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
        let states = states(spans, count);
        // heights of another number than the points mean the ground
        let flat = row.zs.len() != count;
        let z = |v: usize| if flat { 0 } else { row.z(v) };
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

/// The order of two lines of the same points: by their parts, then by what else the file says of them, in
/// the order of the columns' names.
fn by_content(a: &Row, b: &Row) -> Ordering {
    let parts = |row: &Row| -> Vec<_> { row.parts.iter().map(|p| (p.pts.len(), p.role)).collect() };
    let road = |row: &Row| {
        let road = row.road.as_ref();
        road.map(|r| (r.class, r.oneway, r.subclass, r.spans.clone()))
            .unwrap_or_default()
    };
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
            let alike = |s: &State| (s.tunnel, s.enclosed, s.bridge, s.width, s.joined);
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

/// How the plain look has a stretch: half its width, how far it lies from the lines as they have room at every
/// vertex, and the places before and after it by which its ends turn as if it went on.
struct Laid {
    half: f64,
    shift: Option<Vec<P>>,
    before: Option<P>,
    after: Option<P>,
}

/// The step in which the viewer holds how far one look lies from another: widths that differ by less are one.
const ASIDE_M: f64 = 1. / 256.;

/// The plain look's own of the vertices `from` to `to` of a part.
fn laid(roads: &Roads, line: usize, part: usize, stretch: &Stretch, flat: bool) -> Laid {
    let net = &roads.room;
    let (first, last) = (net.parts[part].first(), net.parts[part].last());
    let (from, to) = (stretch.from, stretch.to);
    let half = |look: Look| look.half(net, line, from);
    let [own, other, stated] = roads.looks.map(half);
    let like = [own, other]
        .into_iter()
        .find(|half| (half - stated).abs() < ASIDE_M);
    // a flat map's ribbons turn at the ends of a stretch as if they went on
    let next = |goes: bool, v: usize| (flat && goes).then(|| net.places[v]);
    let alike = Laid {
        half: like.unwrap_or(stated),
        shift: None,
        before: next(from > first, from.wrapping_sub(1)),
        after: next(to < last, to + 1),
    };
    let start = net.lines[line].vertices.start;
    let Some(was) = net.before.edges.get(&line) else {
        return alike;
    };
    // where the plain look goes on past an end with the same width, it turns there as it did
    let same = |edge: usize| was[edge - start] == was[from - start];
    let lies = |edge: usize| net.heights[edge] == 0. && net.heights[edge + 1] == 0.;
    let at = |v: usize| Look::Plain.place(net, v);
    let goes = |edge: usize| flat || (same(edge) && lies(edge));
    let before = (from > first && goes(from - 1)).then(|| at(from - 1));
    let after = (to < last && goes(to)).then(|| at(to + 1));
    let moved = (from..=to).any(|v| net.before.units.contains_key(&v));
    let shift = |v: usize| match net.before.units.get(&v) {
        Some(was) => [0, 1].map(|k| (was[k] - net.units[v][k]) * net.unit),
        None => [0.; 2],
    };
    if like.is_some() && !moved && (flat || (before.is_none() && after.is_none())) {
        return alike;
    }
    Laid {
        half: stated,
        shift: moved.then(|| (from..=to).map(shift).collect()),
        before,
        after,
    }
}

/// A place whose ground an end takes, and whether the piece beside it gets no points of its own, so that its
/// edges run straight from its corners.
#[derive(Clone, Copy, Default)]
struct Rest {
    at: Option<P>,
    whole: bool,
}

/// A line on the ground with its ends cut.
struct CutLine {
    places: Vec<P>,
    shift: Option<Vec<P>>,
    rests: [Rest; 2],
}

fn cut_line(places: Vec<P>, shift: Option<Vec<P>>, cuts: [Option<&Cut>; 2]) -> CutLine {
    let [start, end] = cuts;
    let rests = cuts.map(|cut| {
        cut.map_or(Rest::default(), |cut| Rest {
            at: cut.rest,
            whole: cut.guard,
        })
    });
    let as_is = |places, shift| CutLine {
        places,
        shift,
        rests,
    };
    if start.is_none() && end.is_none() {
        return as_is(places, shift);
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
        let on = |list: &[P]| {
            at.iter()
                .map(|&(k, t)| midway(list[k], list[k + 1], t))
                .collect()
        };
        return as_is(on(&places), shift.as_deref().map(on));
    }
    // the line keeps its vertices, only its ends lie a little farther in
    let mut own = places.clone();
    if let Some(cut) = start {
        own[0] = midway(places[0], places[1], cut.from / far);
    }
    if let Some(cut) = end {
        own[n] = midway(places[n], places[n - 1], cut.from / near);
    }
    as_is(own, shift)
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
            if off > worst {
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

/// A ribbon on the ground, level across: its left and its right edge at every cross-section, and the height
/// there; and where an end begins as wide as the way before, the corners of that width.
#[derive(Clone, Debug)]
pub struct Ribbon {
    /// In the viewer's drawing order (`rules::order`).
    pub order: u32,
    pub colour: rules::Colour,
    pub left: Vec<P>,
    pub right: Vec<P>,
    pub heights: Vec<f64>,
    pub wide: [Option<[P; 2]>; 2],
}

impl Ribbon {
    /// The wedges beside its own strip at an end that begins wider.
    fn wedges(&self) -> Vec<[(P, f64); 3]> {
        let n = self.left.len();
        let mut out = vec![];
        for (wide, narrow, next) in [(self.wide[0], 0, 1), (self.wide[1], n - 1, n - 2)] {
            for (corner, edge) in wide.into_iter().flatten().zip([&self.left, &self.right]) {
                let at = |k: usize| (edge[k], self.heights[k]);
                out.push([(corner, self.heights[narrow]), at(narrow), at(next)]);
            }
        }
        out
    }

    /// Its triangles: places and heights.
    pub fn triangles(&self) -> Vec<[(P, f64); 3]> {
        let at = |edge: &[P], k: usize| (edge[k], self.heights[k]);
        let strip = (0..self.left.len() - 1).flat_map(|k| {
            let [l0, l1] = [k, k + 1].map(|k| at(&self.left, k));
            let [r0, r1] = [k, k + 1].map(|k| at(&self.right, k));
            [[l0, r0, l1], [r0, r1, l1]]
        });
        strip.chain(self.wedges()).collect()
    }

    /// What it covers. On a flat map it is one area, or the pieces that a sharp bend folds; on terrain a piece
    /// between two cross-sections each, with the heights of its corners.
    fn areas(&self, flat: bool) -> Vec<Area> {
        let area = |(ring, heights): (Vec<P>, Vec<f64>)| Area {
            layer: "segments",
            order: self.order,
            paint: Paint {
                colour: self.colour,
                unlit: true,
            },
            rings: vec![ring],
            heights: if flat { vec![] } else { heights },
        };
        let wedges = self.wedges().into_iter().filter_map(triangle);
        if flat {
            let rings = outline_of(&self.left, &self.right);
            let strip = rings.into_iter().map(|ring| (ring, vec![]));
            return strip.chain(wedges).map(area).collect();
        }
        let at = |edge: &[P], k: usize| (edge[k], self.heights[k]);
        let strip = (0..self.left.len() - 1).flat_map(|k| {
            let ends = [k, k + 1];
            between(
                ends.map(|k| at(&self.left, k)),
                ends.map(|k| at(&self.right, k)),
            )
        });
        strip.chain(wedges).map(area).collect()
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
    let m = [(a[0] + b[0]) / 2., (a[1] + b[1]) / 2.];
    if (a[0] - m[0]) * nx + (a[1] - m[1]) * ny < half - 0.01 {
        a = [m[0] + half * nx, m[1] + half * ny];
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
) -> Ribbon {
    let net = &roads.room;
    let own = &net.lines[line];
    let flat = ground.flat();
    let Laid {
        half,
        shift,
        before,
        after,
    } = laid(roads, line, part, stretch, flat);
    let cuts = if own.rail() {
        [None, None]
    } else {
        ground_cuts(net, joints, line, part, stretch)
    };
    let places = net.places[stretch.from..=stretch.to].to_vec();
    let CutLine {
        places,
        shift,
        rests,
    } = cut_line(places, shift, [0, 1].map(|k| cuts[k].as_deref()));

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
    let mut middle = all.clone();
    if let Some(shift) = &shift {
        for (pair, by) in at.windows(2).zip(shift.windows(2)) {
            let (a, b) = (pair[0], pair[1]);
            let long = match length(way(all[a], all[b])) {
                0. => 1.,
                long => long,
            };
            for i in a..=b {
                let by = midway(by[0], by[1], length(way(all[a], all[i])) / long);
                middle[i] = [all[i][0] + by[0], all[i][1] + by[1]];
            }
        }
    }
    let lead = usize::from(before.is_some());
    let turns: Vec<P> = before
        .into_iter()
        .chain(middle.iter().copied())
        .chain(after)
        .collect();
    let turns = miters(&turns);
    let mut edges = [half, -half].map(|w| -> Vec<P> {
        let at = |(p, m): (&P, &P)| [p[0] + m[0] * w, p[1] + m[1] * w];
        middle.iter().zip(&turns[lead..]).map(at).collect()
    });
    // the end as one looks along the line
    let look = roads.looks.len() - 1;
    let seen = |pair: [P; 2], end: usize| if end == 1 { [pair[1], pair[0]] } else { pair };
    let last = all.len() - 1;
    let nexts = [(0, at[1]), (last, at[at.len() - 2])];
    let ends: [Option<&Corners>; 2] = [0, 1].map(|k| cuts[k].as_ref().map(|cut| cut.look(look)));
    for k in 0..2 {
        if let Some(own) = ends[k] {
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
    Ribbon {
        order: rules::order::ribbon(stretch.state.order, own.way.rank),
        colour: own.way.colour,
        left,
        right,
        heights,
        wide,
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
                .inner(line, v, back, 0.45 * long)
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
    let net = &roads.room;
    let count = net.lines.len();
    let shares: Vec<Range<usize>> = (0..count)
        .step_by(4096)
        .map(|from| from..(from + 4096).min(count))
        .collect();
    let found = in_order(&shares, threads, cancel, |share| {
        let mut joints = Joints::new(net, &roads.lying, &roads.looks, None, Only::Lying);
        let mut out = vec![];
        for line in share.clone() {
            for part in net.lines[line].parts.clone() {
                for stretch in stretches(net, part, |_| false) {
                    if stretch.mode == Mode::Ground && !stretch.state.hidden() {
                        out.push(ribbon(roads, &mut joints, line, part, &stretch, ground));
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
    out.sort_by_key(|area| area.order);
    Ok(out)
}

/// The middle lines of what lies on the ground of roads and rail, edge by edge: both ends and half the width
/// in metres.
pub(crate) fn pieces(net: &Net) -> Vec<(P, P, f64)> {
    let mut out = Vec::new();
    for line in &net.lines {
        for part in line.parts.clone() {
            for stretch in stretches(net, part, |_| false) {
                if stretch.mode == Mode::Ground && !stretch.state.hidden() {
                    let half = line.half(&stretch.state);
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
