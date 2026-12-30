//! A deck as wide on its way as the road on it stays the same.
//!
//! The width of a deck is that of its lanes, or, where two carriageways lie in one outline of a bridge, up to
//! its middle; and the outline ends where somebody drew its end, often in the middle of a viaduct. There, and at short
//! pieces between two others, the width jumps though nothing changes on the road. So a wider stretch goes on beside a narrower
//! one that is not much longer, up to the next junction, and a short piece is as wide as the deck it lies in. A width that is
//! known never gives way to that of a class, which is a guess. What a deck then has room for is asked afterwards
//! (`road_room`). Where the lanes change the drawing leads one width into the other.
use crate::net::{Net, Part, hypot, round};
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};

/// A shorter stretch between two others, in metres, has no width of its own; nor has one at a junction, where a road often has more
/// lanes for those who turn, that is shorter than the second.
const BRIEF_M: f64 = 30.;
const BRIEF_END_M: f64 = 12.;
/// A stretch goes on beside another at least so long, and so many times as long as itself.
const STEADY_M: f64 = 60.;
const FARTHER: f64 = 2.;
/// Nor beside one longer than this: what a tile gets must not hang on what lies far from it.
const FARTHER_M: f64 = 600.;
/// It is at most so many times as wide: more is another road.
const WIDER: f64 = 1.75;
/// Widths of one stretch differ by less from one edge to the next, in metres.
const ALIKE_M: f64 = 1.;
const SAME_M: f64 = 0.05;
/// So far beyond a bridge the bake gives the road on the ground the width of the bridge, in metres.
const GROUND_M: f64 = 30.;

/// How the bake makes the width of a deck of its number of lanes: so many metres a lane and on either side.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Lanes {
    lane: f64,
    shoulder: f64,
}
impl Lanes {
    /// By the header of a map, which names them where they are not as shipped.
    pub(crate) fn of(header: &Value) -> Lanes {
        let of = |key: &str, shipped| {
            let own = header["settings"]["bridges"][key].as_f64();
            own.filter(|metres| *metres > 0.).unwrap_or(shipped)
        };
        Lanes {
            lane: of("lane_m", 3.25),
            shoulder: of("shoulder_m", 0.5),
        }
    }

    /// Whether a width is one the bake gives a number of lanes.
    fn give(self, wide: f64) -> bool {
        let lanes = round((wide - 2. * self.shoulder) / self.lane);
        lanes >= 1. && (wide - lanes * self.lane - 2. * self.shoulder).abs() < 0.051
    }
}

/// A stretch of one width: how many edges, how long, how wide, whether that is only the width of its class, and whether it was
/// looked at and stays.
#[derive(Clone, Copy, Debug)]
struct Run {
    edges: usize,
    long: f64,
    wide: f64,
    guess: bool,
    stays: bool,
}

/// An edge of a road and its line.
type Edge = (usize, usize);

/// The new widths of the edges of decks that get one, and of the ground right beyond them, by the number of the edge.
pub(crate) fn evened(net: &Net, lanes: Lanes) -> Vec<(usize, f64)> {
    let mut out = vec![];
    for way in ways(net) {
        let wide = |&(edge, line): &Edge| 2. * net.lines[line].half(&net.edges[edge]);
        let mut runs: Vec<Run> = vec![];
        for edge in &way {
            let run = Run {
                edges: 1,
                long: long(net, edge.0),
                wide: wide(edge),
                guess: net.edges[edge.0].width == 0.,
                stays: false,
            };
            add(&mut runs, run);
        }
        if runs.len() < 2 {
            continue;
        }
        let runs = carried_on(without_brief(runs), lanes);
        let widths = runs
            .iter()
            .flat_map(|run| std::iter::repeat_n(run.wide, run.edges));
        for (edge, width) in way.iter().zip(widths) {
            if (width - wide(edge)).abs() >= SAME_M {
                out.push((edge.0, width));
                beyond(net, *edge, width, &mut out);
            }
        }
    }
    // (of ground between two bridges the first counts)
    out.sort_by_key(|(edge, _)| *edge);
    out.dedup_by_key(|(edge, _)| *edge);
    out
}

/// How long an edge is, in metres.
fn long(net: &Net, edge: usize) -> f64 {
    let [a, b] = [net.places[edge], net.places[edge + 1]];
    hypot(b[0] - a[0], b[1] - a[1])
}

/// The part of its line an edge lies in.
fn part_of(net: &Net, (edge, line): Edge) -> Option<&Part> {
    let mut parts = net.parts[net.lines[line].parts.clone()].iter();
    parts.find(|part| part.vertices.contains(&edge))
}

/// The ground beside an edge of a deck that gets a width, as far as it had that of the deck.
fn beyond(net: &Net, edge: Edge, width: f64, out: &mut Vec<(usize, f64)>) {
    let Some(part) = part_of(net, edge) else {
        return;
    };
    let was = net.edges[edge.0].width;
    let alike = |e: usize| !net.edges[e].bridge && was > 0. && net.edges[e].width == was;
    let before = (part.first()..edge.0).rev();
    let behind = edge.0 + 1..part.last();
    for own in [before.collect::<Vec<_>>(), behind.collect()] {
        let mut far = 0.;
        for e in own.into_iter().take_while(|e| alike(*e)) {
            far += long(net, e);
            if far > GROUND_M + ALIKE_M {
                break;
            }
            out.push((e, width));
        }
    }
}

/// Adds a run to others, to the last where that is as wide.
fn add(runs: &mut Vec<Run>, run: Run) {
    match runs.last_mut() {
        Some(last) if (last.wide - run.wide).abs() < SAME_M && last.guess == run.guess => {
            last.edges += run.edges;
            last.long += run.long;
            last.stays = false;
        }
        _ => runs.push(run),
    }
}

/// The runs with every short one as wide as that of its neighbours that is nearer to its own width, the shortest first.
fn without_brief(mut runs: Vec<Run>) -> Vec<Run> {
    loop {
        let brief = |k: &usize| {
            let end = *k == 0 || k + 1 == runs.len();
            !runs[*k].stays && runs[*k].long < if end { BRIEF_END_M } else { BRIEF_M }
        };
        let brief = (0..runs.len()).filter(brief);
        let Some(k) = brief.min_by(|&a, &b| runs[a].long.total_cmp(&runs[b].long)) else {
            return runs;
        };
        let off = |n: &usize| (runs[*n].wide - runs[k].wide).abs();
        let beside = [k.checked_sub(1), (k + 1 < runs.len()).then_some(k + 1)];
        // what is known does not give way to a guess
        let nearest = beside.into_iter().flatten();
        let nearest = nearest.filter(|n| runs[k].guess || !runs[*n].guess);
        // (of two as near the narrower, whichever way the deck is gone along)
        let order = |a: &usize, b: &usize| {
            let wider = runs[*a].wide.total_cmp(&runs[*b].wide);
            off(a).total_cmp(&off(b)).then(wider)
        };
        let Some(n) = nearest.min_by(order) else {
            runs[k].stays = true;
            continue;
        };
        (runs[k].wide, runs[k].guess) = (runs[n].wide, runs[n].guess);
        let mut next = Vec::with_capacity(runs.len());
        runs.into_iter().for_each(|run| add(&mut next, run));
        runs = next;
    }
}

/// The runs with those that are as wide as their lanes made as wide as a wider one beside them that is known and no number of lanes.
fn carried_on(runs: Vec<Run>, lanes: Lanes) -> Vec<Run> {
    let mut out = runs.clone();
    let wider = |run: &Run| !run.guess && !lanes.give(run.wide);
    for (k, run) in runs.iter().enumerate() {
        if run.guess || !lanes.give(run.wide) {
            continue;
        }
        let from = |mut n: usize, step: isize| -> Option<f64> {
            let first = *runs.get(n)?;
            if !wider(&first) || first.wide <= run.wide || first.wide > WIDER * run.wide {
                return None;
            }
            // with what goes on from there about as wide
            let (mut long, mut last) = (first.long, first.wide);
            while let Some(next) = n.checked_add_signed(step).and_then(|n| runs.get(n)) {
                if !wider(next) || (next.wide - last).abs() >= ALIKE_M {
                    break;
                }
                n = n.saturating_add_signed(step);
                (long, last) = (long + next.long, next.wide);
            }
            (long >= STEADY_M && run.long <= FARTHER_M.min(FARTHER * long)).then_some(first.wide)
        };
        let sides = [k.checked_sub(1).and_then(|n| from(n, -1)), from(k + 1, 1)];
        // of two the narrower, which is wider than it was in any case
        if let Some(wide) = sides.into_iter().flatten().min_by(f64::total_cmp) {
            out[k].wide = wide;
        }
    }
    out
}

/// A place as a key.
type Place = [u64; 2];

/// The decks of roads from one junction to the next: their edges in the order of the way, with their lines.
fn ways(net: &Net) -> Vec<Vec<Edge>> {
    let deck = |edge: usize| net.edges[edge].bridge && !net.edges[edge].hidden();
    let key = |v: usize| -> Place { net.units[v].map(f64::to_bits) };
    let roads = || {
        let roads = net.lines.iter().enumerate();
        let roads = roads.filter(|(_, line)| !line.rail() && !line.way.light);
        roads.flat_map(|(k, line)| {
            let parts = net.parts[line.parts.clone()].iter();
            let parts = parts.filter(|part| part.vertices.len() > 1);
            parts.map(move |part| (k, part))
        })
    };
    // the ends of roads by their places: the vertex and its edge; and the places roads run through, how many
    let mut ends: HashMap<Place, Vec<(usize, Edge)>> = HashMap::new();
    let mut through: HashMap<Place, usize> = HashMap::new();
    for (line, part) in roads() {
        for (v, edge) in [(part.first(), part.first()), (part.last(), part.last() - 1)] {
            ends.entry(key(v)).or_default().push((v, (edge, line)));
        }
        // (a point that lies there twice is one)
        let own: HashSet<Place> = (part.first() + 1..part.last()).map(key).collect();
        for place in own {
            *through.entry(place).or_default() += 1;
        }
    }
    // the edge that goes on from an edge at its first or its last vertex, and the vertex one leaves that by
    let next = |(edge, line): Edge, v: usize| -> Option<(Edge, usize)> {
        let part = part_of(net, (edge, line))?;
        let others = through.get(&key(v)).copied().unwrap_or(0);
        if v != part.first() && v != part.last() {
            let (other, out) = if v == edge {
                (edge - 1, edge - 1)
            } else {
                (edge + 1, edge + 2)
            };
            let alone = others == 1 && !ends.contains_key(&key(v));
            return (alone && deck(other)).then_some(((other, line), out));
        }
        let [a, b] = ends.get(&key(v))?[..] else {
            return None;
        };
        let (at, other) = if a == (v, (edge, line)) { b } else { a };
        let alike = net.lines[other.1].oneway == net.lines[line].oneway;
        let out = if at == other.0 { at + 1 } else { other.0 };
        (others == 0 && alike && other.0 != edge && deck(other.0)).then_some((other, out))
    };
    let mut seen = vec![false; net.edges.len()];
    let mut out = vec![];
    for (line, part) in roads() {
        for edge in part.first()..part.last() {
            if seen[edge] || !deck(edge) {
                continue;
            }
            seen[edge] = true;
            let mut way = VecDeque::from([(edge, line)]);
            for forth in [true, false] {
                let (mut at, mut v) = ((edge, line), if forth { edge + 1 } else { edge });
                while let Some((other, leaves)) = next(at, v) {
                    if std::mem::replace(&mut seen[other.0], true) {
                        break;
                    }
                    if forth {
                        way.push_back(other);
                    } else {
                        way.push_front(other);
                    }
                    (at, v) = (other, leaves);
                }
            }
            out.push(way.into());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// The widths of runs of so many metres, by the lanes as shipped; a width under 0 is that of a class.
    fn widths(runs: &[(f64, f64)]) -> Vec<f64> {
        let runs = runs.iter().map(|&(long, wide)| Run {
            edges: 1,
            long,
            wide: wide.abs(),
            guess: wide < 0.,
            stays: false,
        });
        let runs = carried_on(without_brief(runs.collect()), Lanes::of(&Value::Null));
        let of = |run: &Run| std::iter::repeat_n(run.wide, run.edges);
        runs.iter().flat_map(of).collect()
    }

    #[test]
    fn a_width_goes_on_where_an_outline_ends() {
        // the deck over a river and the viaduct beyond it
        assert_eq!(widths(&[(149., 7.5), (207., 12.5)]), [12.5, 12.5]);
        assert_eq!(widths(&[(203., 12.5), (257., 7.5)]), [12.5, 12.5]);
        // a viaduct far longer than that keeps its own, and so does another road
        assert_eq!(widths(&[(70., 12.5), (257., 7.5)]), [12.5, 7.5]);
        assert_eq!(widths(&[(207., 12.5), (149., 4.3)]), [12.5, 4.3]);
        // and a road with more lanes than before
        assert_eq!(widths(&[(200., 10.8), (200., 7.5)]), [10.8, 7.5]);
    }

    #[test]
    fn a_short_piece_is_as_wide_as_its_deck() {
        let pieces = [(62., 7.5), (3., 9.9), (3., 7.5), (5., 9.8), (62., 7.5)];
        assert_eq!(widths(&pieces), [7.5; 5]);
        assert_eq!(widths(&[(85., 7.5), (5., 16.8)]), [7.5, 7.5]);
        // more lanes before a crossing stay
        assert_eq!(widths(&[(21., 16.8), (65., 10.8)]), [16.8, 10.8]);
        // a bridge of one short piece stays as it is
        assert_eq!(widths(&[(5., 9.9)]), [9.9]);
    }

    #[test]
    fn the_width_of_a_class_takes_nothing_from_a_known_one() {
        assert_eq!(widths(&[(200., -10.), (300., 7.5)]), [10., 7.5]);
        assert_eq!(widths(&[(200., -2.5), (5., 7.5)]), [2.5, 7.5]);
        assert_eq!(widths(&[(200., 7.5), (5., -2.5), (200., 7.5)]), [7.5; 3]);
    }

    #[test]
    fn widths_by_lanes_are_known_by_the_settings_of_the_map() {
        let shipped = Lanes::of(&Value::Null);
        assert!(
            [4.3, 7.5, 10.8, 14., 17.3, 20.5]
                .iter()
                .all(|w| shipped.give(*w))
        );
        assert!(![5., 9.9, 10., 12.5, 1.].iter().any(|w| shipped.give(*w)));
        let own = Lanes::of(&json!({"settings": {"bridges": {"lane_m": 3.}}}));
        assert!(own.give(7.) && own.give(10.) && !own.give(7.5));
    }
}
