//! A railway with only a level stands at its level, whatever crosses under it, except near a road on
//! the ground that meets it. Tracks of one level side by side are one railway and stand at one
//! height: all of them come down to a road that meets one of them. Where one of the tracks has a
//! bridge flag, all stay up beside it. A tram runs in streets: its tracks are judged so only where
//! they lie side by side, a single one is a line like any other.
use super::*;

/// The most between two tracks side by side: 94 % of the raised track of Tokyo and Osaka has its
/// nearest neighbour within it.
const GAP_M: f64 = 10.;
/// What holds for one track holds for the next, so many times at the most.
const PASSES: usize = 5;
/// How far across the railway a height comes from at the most.
pub(super) const ACROSS_M: f64 = GAP_M * PASSES as f64;
/// The cosine of the largest angle between two tracks side by side, 15 degrees.
const PARALLEL: f64 = 0.966;
/// What is missing beside a track at its bends, on their outer side, at the most.
const BEND_M: f64 = 3.;

/// A part of an edge, in metres from its first vertex.
pub(super) type Part = [f64; 2];

/// What a railway makes of an edge with only a level.
pub(super) struct Verdict {
    /// where it stands at its level
    pub up: Vec<Part>,
    /// where it comes down to a road on the ground
    pub down: Vec<Part>,
}
impl Verdict {
    pub fn within(parts: &[Part], at: f64) -> bool {
        parts.iter().any(|p| (p[0]..=p[1]).contains(&at))
    }
}

/// Parts no farther than `gap` from one another made one, in their order.
fn joined(mut parts: Vec<Part>, gap: f64) -> Vec<Part> {
    parts.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    let mut out: Vec<Part> = vec![];
    for p in parts {
        match out.last_mut() {
            Some(last) if p[0] <= last[1] + gap => last[1] = last[1].max(p[1]),
            _ => out.push(p),
        }
    }
    out
}
/// The parts, both in their order, without the others.
fn without(parts: &[Part], others: &[Part]) -> Vec<Part> {
    let mut out = vec![];
    for &whole in parts {
        let mut from = whole[0];
        let mut keep = |part: Part| {
            if part == whole || part[1] - part[0] > BEND_M {
                out.push(part);
            }
        };
        for o in others.iter().filter(|o| o[1] > whole[0] && o[0] < whole[1]) {
            keep([from, o[0]]);
            from = o[1];
        }
        keep([from, whole[1]]);
    }
    out
}

/// The part of the edge a-b beside the edge p-q: opposite it and within `GAP_M`.
fn opposite([a, b]: [P; 2], [p, q]: [P; 2]) -> Option<Part> {
    let (l, m) = (len(a, b), len(p, q));
    let way = |s: P, e: P, l: f64| [(e[0] - s[0]) / l, (e[1] - s[1]) / l];
    let (u, v) = (way(a, b, l), way(p, q, m));
    let dot = |x: P, y: P| x[0] * y[0] + x[1] * y[1];
    if dot(u, v).abs() < PARALLEL {
        return None;
    }
    // where on a-b a place, given by how it changes along the edge, lies between two bounds
    let from = [a[0] - p[0], a[1] - p[1]];
    let within = |start: f64, change: f64, [low, high]: Part| -> Option<Part> {
        if change.abs() < 1e-12 {
            return (low..=high).contains(&start).then_some([0., l]);
        }
        let [x, y] = [(low - start) / change, (high - start) / change];
        Some([x.min(y), x.max(y)])
    };
    let side = [-v[1], v[0]];
    let along = within(dot(from, v), dot(u, v), [0., m])?;
    let across = within(dot(from, side), dot(u, side), [-GAP_M, GAP_M])?;
    let [from, to] = [
        along[0].max(across[0]).max(0.),
        along[1].min(across[1]).min(l),
    ];
    let whole = [
        if from < BEND_M { 0. } else { from },
        if to > l - BEND_M { l } else { to },
    ];
    (to - from > SAME_PLACE_M).then_some(whole)
}

/// An edge of a track above level 0, with only its level or a deck by its flags.
struct Track {
    line: usize,
    ends: [P; 2],
    level: i32,
    alone: bool,
    tram: bool,
}
impl Track {
    fn part(&self, [from, to]: Part) -> [P; 2] {
        let l = len(self.ends[0], self.ends[1]);
        [from, to].map(|x| lerp(self.ends[0], self.ends[1], x / l))
    }
    /// The cells of 50 m within `GAP_M` of a stretch.
    fn cells([a, b]: [P; 2]) -> impl Iterator<Item = Q> {
        let of = |k: usize, by: f64| {
            let edge = if by < 0. {
                a[k].min(b[k])
            } else {
                a[k].max(b[k])
            };
            ((edge + by) / 50.).floor() as i32
        };
        let [w, s, e, n] = [of(0, -GAP_M), of(1, -GAP_M), of(0, GAP_M), of(1, GAP_M)];
        (w..=e).flat_map(move |x| (s..=n).map(move |y| [x, y]))
    }
}

/// What each railway makes of its edges with only a level, by line and edge. `down`: the parts of
/// such edges near a road on the ground that meets their track.
pub(super) fn judge(
    lines: &[Segment],
    down: &BTreeMap<(usize, usize), Vec<Part>>,
) -> BTreeMap<(usize, usize), Verdict> {
    let mut tracks = vec![];
    let mut edges = vec![];
    for (k, l) in lines.iter().enumerate().filter(|(_, l)| kind(l) == 1) {
        for (j, e) in l.edges.iter().enumerate() {
            if e.cat == DECK && e.level > 0 {
                edges.push((k, j));
                tracks.push(Track {
                    line: k,
                    ends: [l.pts[j], l.pts[j + 1]],
                    level: e.level,
                    alone: e.alone,
                    tram: is_tram(l),
                });
            }
        }
    }
    let mut index = HashMap::<Q, Vec<usize>>::new();
    for (i, t) in tracks.iter().enumerate().filter(|(_, t)| t.alone) {
        for cell in Track::cells(t.ends) {
            index.entry(cell).or_default().push(i);
        }
    }
    // the parts of tracks with only a level beside a part of another track of their level
    let beside = |i: usize, part: Part| -> Vec<(usize, Part)> {
        let t = &tracks[i];
        let stretch = t.part(part);
        let near: BTreeSet<usize> = (Track::cells(stretch).filter_map(|c| index.get(&c)))
            .flatten()
            .copied()
            .collect();
        (near.into_iter())
            .filter(|&n| tracks[n].line != t.line && tracks[n].level == t.level)
            .filter_map(|n| Some((n, opposite(tracks[n].ends, stretch)?)))
            .collect()
    };
    let whole = |i: usize| [0., len(tracks[i].ends[0], tracks[i].ends[1])];
    // from track to track across the railway
    let spread = |mut parts: Vec<Vec<Part>>, mut fresh: Vec<(usize, Part)>| {
        for _ in 0..PASSES {
            let mut found = BTreeMap::<usize, Vec<Part>>::new();
            for (i, part) in fresh.drain(..) {
                for (n, part) in beside(i, part) {
                    found.entry(n).or_default().push(part);
                }
            }
            for (n, new) in found {
                let new = joined(new, BEND_M);
                let known = &mut parts[n];
                fresh.extend(new.iter().filter_map(|&p| {
                    let old = known
                        .iter()
                        .any(|k| k[0] <= p[0] + SAME_PLACE_M && p[1] <= k[1] + SAME_PLACE_M);
                    (!old).then_some((n, p))
                }));
                known.extend(new);
                *known = joined(std::mem::take(known), BEND_M);
            }
            if fresh.is_empty() {
                break;
            }
        }
        parts
    };

    let none = vec![vec![]; tracks.len()];
    // where another track lies beside a tram's
    let mut body = none.clone();
    for i in 0..tracks.len() {
        for (n, part) in beside(i, whole(i)) {
            body[n].push(part);
        }
    }
    let flagged = |i: &usize| !tracks[*i].alone;
    let firm = (0..tracks.len()).filter(flagged).map(|i| (i, whole(i)));
    let firm = spread(none.clone(), firm.collect());
    let mut low = none;
    let mut fresh = vec![];
    for (i, edge) in edges.iter().enumerate() {
        for &part in down.get(edge).into_iter().flatten() {
            low[i].push(part);
            fresh.push((i, part));
        }
    }
    let low = spread(low, fresh);
    let mut out = BTreeMap::new();
    for (i, edge) in edges.into_iter().enumerate() {
        let own = if !tracks[i].alone {
            vec![]
        } else if tracks[i].tram {
            joined(std::mem::take(&mut body[i]), BEND_M)
        } else {
            vec![whole(i)]
        };
        if !own.is_empty() {
            let low = without(&joined(low[i].clone(), BEND_M), &firm[i]);
            let up = without(&own, &low);
            let down = without(&low, &without(&[whole(i)], &own));
            out.insert(edge, Verdict { up, down });
        }
    }
    out
}
