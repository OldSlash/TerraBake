//! How far roads lie beside their place in the data, and that they do so together where one goes on in the next.
//!
//! Every road finds its own room (`street_widths`, `road_room`), from one junction to the next. Each taken by itself, a road
//! would step to the side at every junction it runs through, and a roundabout, which the data cut at each of its arms, fall
//! apart into its pieces. So where roads go on in one another their ends share one shift, and from there each goes over to
//! its own.
use crate::net::{Net, P, hypot, round};
use std::{collections::HashMap, ops::Range};

/// A stretch of a line that lies beside its place in the data: its vertices `from` to `to` go so many metres to the left of
/// the way. Between two stretches of a line the shift goes over from the one to the other, evenly by the length of the way;
/// before the first and behind the last there is none.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shift {
    pub from: usize,
    pub to: usize,
    pub by: f64,
}

/// Shifts are whole centimetres, so that the file holds what was reckoned with.
const WHOLE_M: f64 = 0.01;
/// A road goes over from the shift of its end to its own within so many metres.
const OVER_M: f64 = 30.;
/// Between two ends that go on in one another, the least cosine of the turn.
const ON: f64 = 0.866;
/// An end that keeps its place, as that of a deck does, counts so many times as much as another.
const HELD: f64 = 1000.;
/// And one between houses so many times.
const TIGHT: f64 = 20.;
/// So often the ends are made even with one another: a street of many short pieces is even after that.
const ROUNDS: usize = 40;

/// A shift in whole centimetres, none where it is not worth it.
pub(crate) fn whole(by: f64) -> f64 {
    if by.abs() < 0.05 {
        return 0.;
    }
    round(by / WHOLE_M) * WHOLE_M
}

/// How far each of `count` vertices goes to the left; `long`: the way from a vertex to the next.
pub(crate) fn offsets(shifts: &[Shift], count: usize, long: impl Fn(usize) -> f64) -> Vec<f64> {
    let mut out = vec![0.; count];
    for own in shifts {
        out[own.from..=own.to].fill(own.by);
    }
    for two in shifts.windows(2) {
        let ([a, b], [from, to]) = ([two[0].by, two[1].by], [two[0].to, two[1].from]);
        if to <= from + 1 || a == b {
            if a == b && to > from + 1 {
                out[from + 1..to].fill(a);
            }
            continue;
        }
        let all: f64 = (from..to).map(&long).sum();
        let mut gone = 0.;
        for (v, own) in out.iter_mut().enumerate().take(to).skip(from + 1) {
            gone += long(v - 1);
            *own = a + (b - a) * (gone / all);
        }
    }
    out
}

/// Where a vertex lies that goes `by` metres to the left, square to the way from the vertex before it to the one behind it in
/// its part of the line. `units`: the places in the data, `unit`: one of them in metres.
pub(crate) fn aside(units: &[P], unit: f64, part: &Range<usize>, v: usize, by: f64) -> P {
    let (a, b) = (
        units[part.start.max(v.saturating_sub(1))],
        units[(part.end - 1).min(v + 1)],
    );
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let long = hypot(dx, dy);
    let [x, y] = units[v];
    if long == 0. || by == 0. {
        return [x, y];
    }
    [x - dy / long * by / unit, y + dx / long * by / unit]
}

/// Moves the vertices of a line: `units` are its places in the data, those of the whole net.
pub(crate) fn moved(net: &mut Net, units: &[P], line: usize, shifts: &[Shift]) {
    if shifts.is_empty() {
        return;
    }
    let (vertices, parts) = (
        net.lines[line].vertices.clone(),
        net.lines[line].parts.clone(),
    );
    let first = vertices.start;
    let long = |v: usize| {
        let (a, b) = (units[first + v], units[first + v + 1]);
        hypot(b[0] - a[0], b[1] - a[1])
    };
    let own = offsets(shifts, vertices.len(), long);
    for part in parts {
        let part = net.parts[part].vertices.clone();
        for v in part.clone() {
            net.units[v] = aside(units, net.unit, &part, v, own[v - first]);
            net.places[v] = net.units[v].map(|c| c * net.unit);
        }
    }
}

/// The end of a part of a road where others may go on.
struct End {
    line: usize,
    part: Range<usize>,
    /// Whether the part begins there.
    begins: bool,
    /// The way out of the place.
    way: P,
    /// It keeps its place.
    held: bool,
    /// Houses leave it no room to give way.
    tight: bool,
    /// The shift of the road there by itself, the last vertex from there on that has the same, how far that is, and how wide it is.
    own: f64,
    until: usize,
    long: f64,
    wide: f64,
    /// The place it shares with others and whether their left is its left; none where nothing goes on.
    shared: Option<(usize, bool)>,
    /// So far to its left of the others there it lies, as a carriageway of a road of both directions.
    aside: f64,
}
impl End {
    fn vertex(&self) -> usize {
        if self.begins {
            self.part.start
        } else {
            self.part.end - 1
        }
    }
    /// The way of the line there.
    fn along(&self) -> P {
        if self.begins {
            self.way
        } else {
            self.way.map(|c| -c)
        }
    }
}

/// The shifts of every line, its vertices counted from its first, where the ends of roads that go on in one another have one. `by`:
/// how far each vertex of the net goes to the left when every road is taken by itself; `tight`: which lines have no room beside them.
pub(crate) fn shared(net: &Net, by: &[f64], tight: &[bool]) -> Vec<Vec<Shift>> {
    let mut ends = ends(net, by, tight);
    let count = share(net, by, &mut ends);
    let evened = even(&ends, count);
    // the shift each end gets
    let of = |end: &End| {
        let (k, same) = end.shared.filter(|_| !end.held)?;
        let by = whole(if same { evened[k] } else { -evened[k] } + end.aside);
        ((by - end.own).abs() >= 2. * WHOLE_M).then_some(by)
    };
    let mut known: HashMap<usize, [Option<f64>; 2]> = HashMap::new();
    for end in &ends {
        if let Some(by) = of(end) {
            known.entry(end.part.start).or_default()[usize::from(!end.begins)] = Some(by);
        }
    }
    let mut out = Vec::with_capacity(net.lines.len());
    for line in &net.lines {
        let mut shifts: Vec<Shift> = vec![];
        for part in &net.parts[line.parts.clone()] {
            let own = part.vertices.clone();
            let ends = known.get(&own.start).copied().unwrap_or_default();
            stretches(net, by, own, ends, &mut shifts);
        }
        trim(&mut shifts);
        for own in &mut shifts {
            own.from -= line.vertices.start;
            own.to -= line.vertices.start;
        }
        out.push(shifts);
    }
    out
}

/// The stretches of a part of a line: at its ends the shifts they share, and its own from `OVER_M` behind them on, or from
/// where its first stretch ends.
fn stretches(
    net: &Net,
    by: &[f64],
    own: Range<usize>,
    ends: [Option<f64>; 2],
    out: &mut Vec<Shift>,
) {
    let mut far = vec![0.; own.len()];
    for v in 1..own.len() {
        far[v] = far[v - 1] + edge(net, own.start + v - 1).1;
    }
    let own_by = &by[own.clone()];
    let last = own.len() - 1;
    let like = |a: &f64, b: &f64| a == b;
    let first = own_by.chunk_by(like).next().map_or(0, <[f64]>::len);
    let tail = own.len() - own_by.chunk_by(like).next_back().map_or(0, <[f64]>::len);
    let one = first == own.len();
    let keeps = |v: usize| {
        let begin = ends[0].is_none() || far[v] >= OVER_M || v >= first || (v + 1 == first && !one);
        let end =
            ends[1].is_none() || far[last] - far[v] >= OVER_M || v < tail || (v == tail && !one);
        let is_end = (v == 0 && ends[0].is_some()) || (v == last && ends[1].is_some());
        begin && end && !is_end
    };
    let mut put = |v: usize, by: f64, new: bool| match out.last_mut() {
        Some(on) if !new && on.by == by && on.to + 1 == own.start + v => on.to += 1,
        _ => out.push(Shift {
            from: own.start + v,
            to: own.start + v,
            by,
        }),
    };
    if let Some(by) = ends[0] {
        put(0, by, true);
    }
    for (v, by) in own_by.iter().enumerate().filter(|(v, _)| keeps(*v)) {
        put(v, *by, false);
    }
    if let Some(by) = ends[1].filter(|_| last > 0) {
        put(last, by, false);
    }
}

/// Leaves out what need not be said: that there is no shift before the first stretch that has one and behind the last, but where the
/// shift goes over to none.
fn trim(shifts: &mut Vec<Shift>) {
    let idle = |own: &Shift, next: Option<&Shift>, gap: fn(&Shift, &Shift) -> bool| {
        own.by == 0. && next.is_none_or(|next| gap(own, next))
    };
    while shifts.last().is_some_and(|own| {
        idle(
            own,
            shifts.len().checked_sub(2).map(|k| &shifts[k]),
            |own, before| before.to + 1 == own.from,
        )
    }) {
        shifts.pop();
    }
    while shifts
        .first()
        .is_some_and(|own| idle(own, shifts.get(1), |own, next| own.to + 1 == next.from))
    {
        shifts.remove(0);
    }
}

/// The way of an edge and its length in metres.
fn edge(net: &Net, v: usize) -> (P, f64) {
    let (a, b) = (net.places[v], net.places[v + 1]);
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let long = hypot(dx, dy);
    let one = if long == 0. { 1. } else { long };
    ([dx / one, dy / one], long)
}

/// The ends of all roads that are seen.
fn ends(net: &Net, by: &[f64], tight: &[bool]) -> Vec<End> {
    let mut out = vec![];
    for (number, line) in net.lines.iter().enumerate() {
        if line.rail() || line.way.light {
            continue;
        }
        for part in &net.parts[line.parts.clone()] {
            let own = part.vertices.clone();
            if own.len() < 2 {
                continue;
            }
            for begins in [true, false] {
                let (v, e) = if begins {
                    (own.start, own.start)
                } else {
                    (own.end - 1, own.end - 2)
                };
                let state = &net.edges[e];
                if state.hidden() {
                    continue;
                }
                let (way, _) = edge(net, e);
                let like = |u: &usize| by[*u] == by[v];
                let until = if begins {
                    own.clone().take_while(like).last()
                } else {
                    own.clone().rev().take_while(like).last()
                }
                .unwrap_or(v);
                let long = (v.min(until)..v.max(until)).map(|v| edge(net, v).1).sum();
                out.push(End {
                    line: number,
                    part: own.clone(),
                    begins,
                    way: if begins { way } else { way.map(|c| -c) },
                    held: state.bridge,
                    tight: tight[number],
                    own: by[v],
                    until,
                    long,
                    wide: 2. * line.half(state),
                    shared: None,
                    aside: 0.,
                });
            }
        }
    }
    out
}

/// Which ends go on in one another: each gets the number of the place it shares with those. Gives how many there are, and lets a road
/// that runs through such a place without an end hold it there.
fn share(net: &Net, by: &[f64], ends: &mut Vec<End>) -> usize {
    let key = |v: usize| net.units[v].map(|c| (c + 0.).to_bits());
    let mut places: HashMap<[u64; 2], usize> = HashMap::new();
    let mut at: Vec<Vec<usize>> = vec![];
    for (k, end) in ends.iter().enumerate() {
        let place = *places.entry(key(end.vertex())).or_insert(at.len());
        if place == at.len() {
            at.push(vec![]);
        }
        at[place].push(k);
    }
    // the roads that run through
    for (number, line) in net.lines.iter().enumerate() {
        if line.rail() || line.way.light {
            continue;
        }
        for part in &net.parts[line.parts.clone()] {
            let own = part.vertices.clone();
            let inner = own.start + 1..(own.end - 1).max(own.start + 1);
            for (v, &by) in (inner.clone()).zip(&by[inner]) {
                let Some(&place) = places.get(&key(v)) else {
                    continue;
                };
                if net.edges[v].hidden() {
                    continue;
                }
                at[place].push(ends.len());
                ends.push(End {
                    line: number,
                    part: v..v + 1,
                    begins: true,
                    way: edge(net, v).0,
                    held: true,
                    tight: false,
                    own: by,
                    until: v,
                    long: 0.,
                    wide: 2. * line.half(&net.edges[v]),
                    shared: None,
                    aside: 0.,
                });
            }
        }
    }
    let mut count = 0;
    for own in &at {
        // those that go on in one another, directly or by a third
        let mut group: Vec<usize> = (0..own.len()).collect();
        for j in 1..own.len() {
            for i in 0..j {
                let (a, b) = (&ends[own[i]], &ends[own[j]]);
                let turn = a.way[0] * b.way[0] + a.way[1] * b.way[1];
                let through = a.part.len() == 1 || b.part.len() == 1;
                if turn < -ON || (through && turn > ON) {
                    let (from, to) = (group[i].max(group[j]), group[i].min(group[j]));
                    group
                        .iter_mut()
                        .filter(|g| **g == from)
                        .for_each(|g| *g = to);
                }
            }
        }
        for root in 0..own.len() {
            let all: Vec<usize> = (0..own.len())
                .filter(|&k| group[k] == root)
                .map(|k| own[k])
                .collect();
            if all.len() < 2 || all.iter().all(|&k| ends[k].held) {
                continue;
            }
            if forks(net, ends, &all) {
                let Some(halves) = halves(net, ends, &all) else {
                    continue;
                };
                for (k, aside) in halves {
                    ends[k].aside = aside;
                }
            }
            let first = ends[all[0]].along();
            for &k in &all {
                let way = ends[k].along();
                let same = way[0] * first[0] + way[1] * first[1] > 0.;
                ends[k].shared = Some((count, same));
            }
            count += 1;
        }
    }
    count
}

/// Whether a road of both directions parts into its carriageways there: each of these keeps to its own half.
fn forks(net: &Net, ends: &[End], all: &[usize]) -> bool {
    let one = |k: &&usize| net.lines[ends[**k].line].oneway && ends[**k].part.len() > 1;
    let ones: Vec<&End> = all.iter().filter(one).map(|&k| &ends[k]).collect();
    ones.iter().enumerate().any(|(i, a)| {
        ones[..i].iter().any(|b| {
            let side = a.way[0] * b.way[0] + a.way[1] * b.way[1];
            side > 0. && a.begins != b.begins
        })
    })
}

/// How far to its left either carriageway lies of the road of both directions that parts into the two: in the middle of its half of that.
/// None where more meet, or where it is not plain which half is whose.
fn halves(net: &Net, ends: &[End], all: &[usize]) -> Option<[(usize, f64); 2]> {
    let &[a, b, c] = all else {
        return None;
    };
    let one = |k: usize| net.lines[ends[k].line].oneway;
    let (whole, a, b) = match [one(a), one(b), one(c)] {
        [false, true, true] => (a, b, c),
        [true, false, true] => (b, a, c),
        [true, true, false] => (c, a, b),
        _ => return None,
    };
    let [x, y] = ends[whole].way;
    // how far each turns to the left of the way on, as a sine
    let turn = |k: usize| y * ends[k].way[0] - x * ends[k].way[1];
    let side = |k: usize| x * ends[k].way[0] + y * ends[k].way[1] < 0.;
    if !(side(a) && side(b)) || (turn(a) - turn(b)).abs() < 0.02 {
        return None;
    }
    let far = ends[whole].wide / 4.;
    let of = |k: usize, other: usize| {
        let left = turn(k) > turn(other);
        (k, if left == ends[k].begins { far } else { -far })
    };
    Some([of(a, b), of(b, a)])
}

/// The shift of each shared place, to the left of the first end there: that of the roads that meet, wide ones and those that lie long by
/// it before others; a short piece between two such places has no say of its own.
fn even(ends: &[End], count: usize) -> Vec<f64> {
    let mut far: HashMap<(usize, bool), usize> = HashMap::new();
    for (k, end) in ends
        .iter()
        .enumerate()
        .filter(|(_, end)| end.part.len() > 1)
    {
        far.insert((end.part.start, end.begins), k);
    }
    let mut out = vec![0.; count];
    for round in 0..=ROUNDS {
        let mut sums = vec![[0.; 2]; count];
        for end in ends {
            let Some((place, same)) = end.shared else {
                continue;
            };
            let mut wants = end.own - end.aside;
            let mut says = end.wide;
            if end.tight {
                says *= TIGHT;
            }
            if end.held {
                says *= HELD;
            } else if end.long < 2. * OVER_M {
                let part = (end.long / (2. * OVER_M)).max(0.02);
                // the other end of a road that has one shift all along
                let other = (end.until != end.vertex() && end.until == end.other())
                    .then(|| far.get(&(end.part.start, !end.begins)))
                    .flatten()
                    .filter(|k| ends[**k].aside == 0. && end.aside == 0.)
                    .and_then(|k| ends[*k].shared.map(|own| (own, ends[*k].held)));
                match other.filter(|_| round > 0) {
                    Some(((place, same), false)) => {
                        let there = if same { out[place] } else { -out[place] };
                        wants = part * end.own + (1. - part) * there;
                    }
                    _ => says *= part,
                }
            }
            let own = &mut sums[place];
            own[0] += says * if same { wants } else { -wants };
            own[1] += says;
        }
        for (out, [sum, all]) in out.iter_mut().zip(sums) {
            *out = sum / all;
        }
    }
    out
}

impl End {
    /// The vertex at the other end of its part.
    fn other(&self) -> usize {
        if self.begins {
            self.part.end - 1
        } else {
            self.part.start
        }
    }
}
