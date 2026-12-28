//! The ground a bridge over a cut or a valley stands on.
//!
//! The file says how high a deck lies over level ground: it climbs so far that what runs beneath it has room. Where
//! the elevation data has the cut in which that runs, the room is there already, and the deck lies as level as its
//! streets. And the pieces of one crossing, each on the ground beneath its own ends, would stand at as many heights
//! as there are pieces. So the decks that hang together, over at most `FAR_M`, have one ground: it lies at that of
//! the streets where they come down to it, and between these places it runs as a sheet held at them would. Over it
//! they are as high as the file says; but where the land beneath most of the bridge lies lower than the streets, by
//! so much lower as that does, if what they cross over still has room, and what leads up to it.
//!
//! The arithmetic is written in the viewer's order.
use crate::{
    drape::Ground,
    meets::Points,
    net::{Net, P, hypot},
};
use std::collections::HashMap;

/// The longest way across decks that hang together and have one ground.
const FAR_M: f64 = 400.;
/// So much lower than the streets the land beneath is a cut, and the share of the bridge that lies over it.
const DEEP_M: f64 = 2.;
const SHARE: f64 = 0.5;
/// At which a deck comes down on either side of what it crosses over.
const GRADE: f64 = 0.05;
/// From the surface of what runs beneath to that of the deck: roads, railways, walks.
const ROOM_M: [f64; 3] = [5., 6., 2.5];
/// A deck lies at least so high over the land, if the file has it that high.
const OVER_M: f64 = 0.1;
const CELL_M: f64 = 32.;
const EXACT_M: f64 = 1e-3;
const SWEEPS: usize = 400;
const NONE: usize = usize::MAX;

/// A stretch of a line off the ground, by its vertices.
struct Run {
    from: usize,
    to: usize,
    /// Whether the line goes on on the ground before and after it, and which of its ends lie at a point.
    ground: [bool; 2],
    meets: [bool; 2],
    bad: bool,
    bridge: bool,
}

/// The runs that hang together.
struct Group {
    runs: Vec<usize>,
    points: Vec<usize>,
    /// Where they come down to the streets: the vertex, that on the ground, and its height.
    ties: Vec<(usize, usize, f64)>,
    depth: f64,
}

/// Per vertex its run.
fn raised(net: &Net) -> (Vec<usize>, Vec<Run>) {
    let mut of = vec![NONE; net.units.len()];
    let mut runs = vec![];
    for line in net.lines.iter().filter(|line| !line.flat) {
        for part in &net.parts[line.parts.clone()] {
            if part.vertices.is_empty() {
                continue;
            }
            let (a, b) = (part.first(), part.last());
            let mut v = a;
            while v <= b {
                if net.heights[v] <= 0. {
                    v += 1;
                    continue;
                }
                let mut to = v;
                while to < b && net.heights[to + 1] > 0. {
                    to += 1;
                }
                let ground = [v > a, to < b];
                let low = [
                    if ground[0] {
                        net.heights[v - 1] < 0.
                    } else {
                        part.cut(0)
                    },
                    if ground[1] {
                        net.heights[to + 1] < 0.
                    } else {
                        part.cut(1)
                    },
                ];
                let edges = &net.edges[v..to];
                of[v..=to].fill(runs.len());
                runs.push(Run {
                    from: v,
                    to,
                    ground,
                    meets: [false; 2],
                    bad: low[0] || low[1] || edges.iter().any(|e| e.tunnel),
                    bridge: edges.iter().any(|e| e.bridge),
                });
                v = to + 1;
            }
        }
    }
    (of, runs)
}

/// The bases of the vertices of such decks, in metres. `points`: where the lines meet.
pub fn bases(net: &Net, ground: &Ground, points: &Points) -> HashMap<usize, f64> {
    let (of, mut runs) = raised(net);
    let mut out = HashMap::new();
    if runs.is_empty() {
        return out;
    }
    // the runs that meet, off the ground, are one
    let mut parent: Vec<usize> = (0..runs.len()).collect();
    fn root(parent: &mut [usize], mut k: usize) -> usize {
        while parent[k] != k {
            parent[k] = parent[parent[k]];
            k = parent[k];
        }
        k
    }
    // of a member the run it lies in
    let run_of = |m: usize| {
        let member = &points.members[m];
        let run = of[member.vertex];
        let whole = member.along == 0. || of.get(member.vertex + 1) == Some(&run);
        (run != NONE && whole).then_some(run)
    };
    let mut raised_points = vec![];
    for k in 0..points.len() {
        let mut first = None;
        for m in points.of(k) {
            let Some(run) = run_of(m) else { continue };
            let one = *first.get_or_insert(run);
            let (a, b) = (root(&mut parent, one), root(&mut parent, run));
            parent[a.max(b)] = a.min(b);
            let member = &points.members[m];
            if member.along == 0. {
                runs[run].meets[0] |= member.vertex == runs[run].from;
                runs[run].meets[1] |= member.vertex == runs[run].to;
            }
        }
        if let Some(run) = first {
            raised_points.push((k, run));
        }
    }
    let mut order = vec![];
    let mut groups: HashMap<usize, Group> = HashMap::new();
    let mut group_of = vec![0; runs.len()];
    for (k, group) in group_of.iter_mut().enumerate() {
        let r = root(&mut parent, k);
        *group = r;
        let known = groups.entry(r).or_insert_with(|| {
            order.push(r);
            Group {
                runs: vec![],
                points: vec![],
                ties: vec![],
                depth: 0.,
            }
        });
        known.runs.push(k);
    }
    for (k, run) in raised_points {
        if let Some(group) = groups.get_mut(&group_of[run]) {
            group.points.push(k);
        }
    }
    let chosen: Vec<usize> = (order.into_iter())
        .filter(|r| {
            groups
                .get_mut(r)
                .is_some_and(|group| over_a_cut(net, ground, &runs, group))
        })
        .collect();
    if chosen.is_empty() {
        return out;
    }
    let mut own = vec![false; runs.len()];
    for r in &chosen {
        groups[r].runs.iter().for_each(|&k| own[k] = true);
    }
    let needs = needs(net, ground, &runs, &of, &group_of, &own);
    for r in &chosen {
        let group = &groups[r];
        let sheet = sheet(net, &runs, group, points, &run_of);
        let vertices = || group.runs.iter().flat_map(|&k| runs[k].from..=runs[k].to);
        let from: Vec<(P, f64)> = vertices()
            .filter_map(|v| Some((net.places[v], *needs.get(&v)?)))
            .collect();
        for v in vertices() {
            let (z, base, p) = (net.heights[v], sheet[&v], net.places[v]);
            let mut high = base
                .max(base + z - group.depth)
                .max(ground.surface_at(p) + z.min(OVER_M));
            for (q, need) in &from {
                high = high.max(need - GRADE * hypot(p[0] - q[0], p[1] - q[1]));
            }
            out.insert(v, high.min(base + z) - z);
        }
    }
    out
}

/// Whether a group is a bridge most of which lies over land lower than its streets; gives it its ties and how much
/// lower that is.
fn over_a_cut(net: &Net, ground: &Ground, runs: &[Run], group: &mut Group) -> bool {
    let own = || group.runs.iter().map(|&k| &runs[k]);
    if own().any(|run| run.bad) || !own().any(|run| run.bridge) {
        return false;
    }
    let mut low = [f64::INFINITY; 2];
    let mut high = [f64::NEG_INFINITY; 2];
    for v in own().flat_map(|run| run.from..=run.to) {
        for k in 0..2 {
            low[k] = low[k].min(net.units[v][k]);
            high[k] = high[k].max(net.units[v][k]);
        }
    }
    if hypot(high[0] - low[0], high[1] - low[1]) * net.unit > FAR_M {
        return false;
    }
    let mut ties = vec![];
    for run in own() {
        for (side, v) in [run.from, run.to].into_iter().enumerate() {
            if run.ground[side] {
                let next = if side == 0 { v - 1 } else { v + 1 };
                ties.push((v, next, ground.surface_at(net.places[next])));
            } else if !run.meets[side] {
                ties.push((v, v, ground.anchor_at(net.places[v])));
            }
        }
    }
    if ties.is_empty() {
        return false;
    }
    let streets = ties.iter().fold(0., |sum, tie| sum + tie.2) / ties.len() as f64;
    let (mut all, mut deep, mut depth) = (0., 0., 0.);
    for run in own() {
        for v in (run.from..run.to).filter(|&v| net.edges[v].bridge) {
            let [a, b] = [net.units[v], net.units[v + 1]];
            let long = hypot(b[0] - a[0], b[1] - a[1]) * net.unit;
            all += long;
            let middle = [0, 1].map(|k| (a[k] + b[k]) / 2. * net.unit);
            let down = streets - ground.surface_at(middle);
            if down >= DEEP_M {
                deep += long;
                depth += down * long;
            }
        }
    }
    group.ties = ties;
    group.depth = if deep > 0. { depth / deep } else { 0. };
    deep >= SHARE * all
}

/// How high the surface of the decks of the runs `own` must lie over what they cross over, for both ends of every edge
/// that does.
fn needs(
    net: &Net,
    ground: &Ground,
    runs: &[Run],
    of: &[usize],
    group_of: &[usize],
    own: &[bool],
) -> HashMap<usize, f64> {
    let cell = CELL_M / net.unit;
    let cells = |v: usize| {
        let [a, b] = [net.units[v], net.units[v + 1]];
        let low = [0, 1].map(|k| (a[k].min(b[k]) / cell).floor() as i64);
        let high = [0, 1].map(|k| (a[k].max(b[k]) / cell).floor() as i64);
        (low[0]..=high[0]).flat_map(move |i| (low[1]..=high[1]).map(move |j| [i, j]))
    };
    let mut squares: HashMap<[i64; 2], Vec<usize>> = HashMap::new();
    for run in runs
        .iter()
        .zip(own)
        .filter(|(_, own)| **own)
        .map(|(run, _)| run)
    {
        for v in (run.from..run.to).filter(|&v| net.edges[v].bridge) {
            for square in cells(v) {
                squares.entry(square).or_default().push(v);
            }
        }
    }
    let mut out: HashMap<usize, f64> = HashMap::new();
    for line in &net.lines {
        for part in &net.parts[line.parts.clone()] {
            for v in part.vertices.start..part.vertices.end.saturating_sub(1) {
                let state = &net.edges[v];
                if state.tunnel || state.enclosed {
                    continue;
                }
                for &u in cells(v).filter_map(|square| squares.get(&square)).flatten() {
                    let [a, b] = [net.units[u], net.units[u + 1]];
                    let [p, q] = [net.units[v], net.units[v + 1]];
                    let [ax, ay, bx, by] = [b[0] - a[0], b[1] - a[1], q[0] - p[0], q[1] - p[1]];
                    let across = ax * by - ay * bx;
                    if across == 0. {
                        continue;
                    }
                    let [cx, cy] = [p[0] - a[0], p[1] - a[1]];
                    let (s, t) = ((cx * by - cy * bx) / across, (cx * ay - cy * ax) / across);
                    let inside = (0. ..=1.).contains(&s) && (0. ..=1.).contains(&t);
                    if !inside || of[v] != NONE && group_of[of[v]] == group_of[of[u]] {
                        continue;
                    }
                    let height = |v: usize, t: f64| {
                        net.heights[v] + t * (net.heights[v + 1] - net.heights[v])
                    };
                    let (low, high) = (height(v, t), height(u, s));
                    if low > high - 0.5 {
                        continue;
                    }
                    let room = ROOM_M[if line.rail() {
                        1
                    } else if line.way.light {
                        2
                    } else {
                        0
                    }];
                    let at = [(p[0] + t * bx) * net.unit, (p[1] + t * by) * net.unit];
                    let need = ground.surface_at(at) + low + room;
                    for end in [u, u + 1] {
                        let known = out.entry(end).or_insert(need);
                        *known = known.max(need);
                    }
                }
            }
        }
    }
    out
}

/// The ground under the vertices of a group: at its ties that of the streets, elsewhere the mean of its neighbours by
/// how near they are, as a sheet that is held at the ties.
fn sheet(
    net: &Net,
    runs: &[Run],
    group: &Group,
    points: &Points,
    run_of: &impl Fn(usize) -> Option<usize>,
) -> HashMap<usize, f64> {
    fn find(same: &[usize], mut k: usize) -> usize {
        while same[k] != k {
            k = same[k];
        }
        k
    }
    let mut number = HashMap::new();
    let mut vertices = vec![];
    for v in group.runs.iter().flat_map(|&k| runs[k].from..=runs[k].to) {
        number.insert(v, vertices.len());
        vertices.push(v);
    }
    let mut same: Vec<usize> = (0..vertices.len()).collect();
    // the vertices at one point are one; a line that goes on through it in the middle of an edge is tied to it
    let mut middle = vec![];
    for &k in &group.points {
        let mut first: Option<usize> = None;
        let from = middle.len();
        for m in points.of(k).filter(|&m| run_of(m).is_some()) {
            let member = &points.members[m];
            if member.along != 0. {
                middle.push((0, member.vertex, f64::from(member.along)));
                continue;
            }
            let n = find(&same, number[&member.vertex]);
            if let Some(first) = first {
                same[first.max(n)] = first.min(n);
            }
            first = Some(first.map_or(n, |first| first.min(n)));
        }
        let first = first.unwrap_or_else(|| {
            same.push(same.len());
            same.len() - 1
        });
        middle[from..].iter_mut().for_each(|own| own.0 = first);
    }
    let away = |v: usize, w: usize| {
        let [a, b] = [net.units[v], net.units[w]];
        hypot(b[0] - a[0], b[1] - a[1]) * net.unit
    };
    let mut links = vec![];
    let mut link = |a: usize, b: usize, long: f64| {
        let (i, j) = (find(&same, a), find(&same, b));
        if i != j {
            links.push((i, j, 1. / long.max(0.1)));
        }
    };
    for run in group.runs.iter().map(|&k| &runs[k]) {
        for v in run.from..run.to {
            link(number[&v], number[&(v + 1)], away(v, v + 1));
        }
    }
    for &(k, v, t) in &middle {
        let long = away(v, v + 1);
        link(k, number[&v], t * long);
        link(k, number[&(v + 1)], (1. - t) * long);
    }
    let count = same.len();
    let (mut weight, mut pull) = (vec![0.; count], vec![0.; count]);
    let mut near: Vec<Vec<(usize, f64)>> = vec![vec![]; count];
    for &(i, j, w) in &links {
        near[i].push((j, w));
        near[j].push((i, w));
        weight[i] += w;
        weight[j] += w;
    }
    let mut mean = 0.;
    for &(v, tie, height) in &group.ties {
        let w = 1. / away(v, tie).max(0.1);
        let i = find(&same, number[&v]);
        weight[i] += w;
        pull[i] += w * height;
        mean += height / group.ties.len() as f64;
    }
    let mut at = vec![mean; count];
    for _ in 0..SWEEPS {
        let mut most = 0f64;
        for i in 0..count {
            if same[i] != i || weight[i] == 0. {
                continue;
            }
            let sum = near[i].iter().fold(pull[i], |sum, &(j, w)| sum + w * at[j]);
            // a little farther than that, which comes to the end sooner
            let step = 1.6 * (sum / weight[i] - at[i]);
            at[i] += step;
            most = most.max(step.abs());
        }
        if most < EXACT_M {
            break;
        }
    }
    let height = |(v, n): (usize, usize)| (v, at[find(&same, n)]);
    number.into_iter().map(height).collect()
}
