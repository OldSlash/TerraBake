//! The roundabouts of a map: rings of one-way roads, which the data cut at every arm.
use crate::net::{Net, P, hypot};
use std::{
    collections::HashMap,
    f64::consts::{PI, TAU},
};

/// A ring has so many pieces and is so long at most.
const PIECES: usize = 32;
const LONG_M: f64 = 700.;
/// At no vertex it turns by more, and its area is so much of that of a circle as long as it at least: a block of one-way
/// streets has corners.
const TURN: f64 = 55. * PI / 180.;
const ROUND: f64 = 0.8;

/// The rings of a net, each as the numbers of its lines in the order one drives them, with the side its middle lies on, 0 the left.
pub(crate) fn rings(net: &Net) -> Vec<(Vec<usize>, usize)> {
    let key = |v: usize| net.units[v].map(|c| (c + 0.).to_bits());
    let road = |k: usize| {
        let line = &net.lines[k];
        let own = !line.rail() && !line.way.light && line.oneway && line.parts.len() == 1;
        own && line.vertices.len() > 1
    };
    let way = |v: usize| -> P {
        let (a, b) = (net.units[v], net.units[v + 1]);
        [b[0] - a[0], b[1] - a[1]]
    };
    // the angle from one way to the next, to the left more than 0
    let turn =
        |a: P, b: P| crate::math::atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
    let mut from: HashMap<[u64; 2], Vec<usize>> = HashMap::new();
    for k in (0..net.lines.len()).filter(|&k| road(k)) {
        from.entry(key(net.lines[k].vertices.start))
            .or_default()
            .push(k);
    }
    // how far a line turns to a hand, none where it turns the other way or too much at once, and how long it is
    let bend = |k: usize, hand: f64| {
        let own = net.lines[k].vertices.clone();
        let (mut all, mut long) = (0., 0.);
        for v in own.start..own.end - 1 {
            let [x, y] = way(v);
            long += hypot(x, y) * net.unit;
            if v > own.start {
                let by = hand * turn(way(v - 1), way(v));
                if !(-TURN / 4. ..=TURN).contains(&by) {
                    return None;
                }
                all += by;
            }
        }
        Some((all, long))
    };
    let mut out = vec![];
    let mut taken = vec![false; net.lines.len()];
    for hand in [1., -1.] {
        for start in (0..net.lines.len()).filter(|&k| road(k)) {
            if taken[start] {
                continue;
            }
            let (mut ring, mut all, mut long) = (vec![], 0., 0.);
            let mut on = start;
            let closed = loop {
                let Some((by, own)) = bend(on, hand) else {
                    break false;
                };
                ring.push(on);
                (all, long) = (all + by, long + own);
                let last = net.lines[on].vertices.end - 1;
                // of the ways on the one that turns most to this hand: the others leave the ring
                let next = from.get(&key(last)).into_iter().flatten().map(|&k| {
                    let by = hand * turn(way(last - 1), way(net.lines[k].vertices.start));
                    (k, by)
                });
                let next = next
                    .filter(|(_, by)| (-TURN / 4. ..=TURN).contains(by))
                    .max_by(|a, b| a.1.total_cmp(&b.1).then(b.0.cmp(&a.0)));
                let Some((k, by)) = next else {
                    break false;
                };
                all += by;
                if k == start {
                    break true;
                }
                if ring.len() == PIECES || long > LONG_M || taken[k] || ring.contains(&k) {
                    break false;
                }
                on = k;
            };
            if !closed || long > LONG_M || (all - TAU).abs() > 0.1 {
                continue;
            }
            let mut twice = 0.;
            for &k in &ring {
                let own = net.lines[k].vertices.clone();
                for v in own.start..own.end - 1 {
                    let (a, b) = (net.units[v], net.units[v + 1]);
                    let from = net.units[net.lines[start].vertices.start];
                    let [ax, ay] = [a[0] - from[0], a[1] - from[1]];
                    let [bx, by] = [b[0] - from[0], b[1] - from[1]];
                    twice += ax * by - ay * bx;
                }
            }
            let area = twice.abs() / 2. * net.unit * net.unit;
            if area < ROUND * long * long / (4. * PI) {
                continue;
            }
            ring.iter().for_each(|&k| taken[k] = true);
            out.push((ring, usize::from(hand < 0.)));
        }
    }
    out
}

/// Every ring reaches as far inwards all the way round, and outwards at least as far: by the length of its pieces as they do, but those
/// shorter than a road is wide, which have only their neighbours beside them. A longer one that has more room on its outer side, where
/// two roads have come together, keeps it. `sides`: how far each line reaches (`street_widths`).
pub(crate) fn even(net: &Net, sides: &mut [[f64; 2]]) {
    for (ring, inner) in rings(net) {
        let half = |k: usize| net.lines[k].half(&net.edges[net.lines[k].vertices.start]);
        let long = |k: usize| -> f64 {
            let own = net.lines[k].vertices.clone();
            let edge = |v: usize| {
                let (a, b) = (net.places[v], net.places[v + 1]);
                hypot(b[0] - a[0], b[1] - a[1])
            };
            (own.start..own.end - 1).map(edge).sum()
        };
        let mut sums = [0.; 3];
        for &k in &ring {
            let [l, r] = match sides[k] {
                [0., 0.] => [half(k); 2],
                own => own,
            };
            let way = long(k);
            let says = if way < l + r { way / 100. } else { way };
            for (sum, own) in sums.iter_mut().zip([l * says, r * says, says]) {
                *sum += own;
            }
        }
        for k in ring {
            // one on a bridge has its own width there
            let own = &net.edges[net.lines[k].vertices.clone()];
            if !own.iter().any(|edge| edge.bridge || edge.hidden()) {
                let own = sides[k];
                sides[k] = [sums[0] / sums[2], sums[1] / sums[2]];
                if long(k) >= own[0] + own[1] {
                    sides[k][1 - inner] = sides[k][1 - inner].max(own[1 - inner]);
                }
            }
        }
    }
}
