//! What lies over what where the levels do not say it: two bridges of one level that cross, and
//! bridges that cross nothing.
use super::*;
use levels::Meeting;

/// The longest bridge, from end to end, that lies as low as its road where it crosses no line.
pub(super) const SHORT_M: f64 = 60.;
/// How high such a bridge lies over the ground beside it: a decimetre, so that it is a deck that spans
/// from bank to bank and not a road that follows the ground down into the brook.
pub(super) const LOW_M: f64 = 0.1;
/// Two lines that share a connector within so many metres of their crossing run into one another there.
const JOINT_M: f64 = 50.;
/// A bridge that ends this near to a crossing is one over something else beside it.
const EDGE_M: f64 = 15.;

/// Which of two bridges of one level that cross without a shared connector goes over the other. Of two
/// the one whose bridge just ends there belongs to something beside the crossing, a stream or another
/// road, and lies beneath; else the longer bridge goes over, and of two alike a walk over a road and
/// that over a railway. None where the two join near by, for two railways, whose tracks cross at one
/// height, and for two walks.
pub(super) fn above(
    lines: &[Segment],
    a: (usize, usize),
    b: (usize, usize),
    point: P,
) -> Option<Meeting> {
    let [k, m] = [a, b].map(|(i, _)| levels::kind(&lines[i]));
    if k == m && k > 0 || joined(lines, a, b, point) {
        return None;
    }
    let [p, q] = [a, b].map(|at| Span::of(lines, at, point));
    let beside = |p: &Span, q: &Span| q.reach < EDGE_M && p.reach > 2. * q.reach;
    let rank = |k: usize| [1, 0, 2][k];
    let first = if beside(&p, &q) != beside(&q, &p) {
        beside(&p, &q)
    } else if p.length > 1.5 * q.length || q.length > 1.5 * p.length {
        p.length > q.length
    } else if k != m {
        rank(k) > rank(m)
    } else {
        (p.length, b) > (q.length, a)
    };
    let (upper, lower) = if first { (a, b) } else { (b, a) };
    Some(Meeting {
        order: (lines[a.0].edges[a.1].level, true),
        upper,
        lower,
        point,
    })
}

/// The bridge of one line around a crossing: its length, and the way from there to its nearer end.
struct Span {
    length: f64,
    reach: f64,
}
impl Span {
    fn of(lines: &[Segment], (k, j): (usize, usize), point: P) -> Self {
        let l = &lines[k];
        let way = |run: &mut dyn Iterator<Item = usize>| -> f64 {
            run.take_while(|&i| l.edges[i].bridge)
                .map(|i| len(l.pts[i], l.pts[i + 1]))
                .sum()
        };
        let back = len(l.pts[j], point) + way(&mut (0..j).rev());
        let on = len(point, l.pts[j + 1]) + way(&mut (j + 1..l.edges.len()));
        Self {
            length: back + on,
            reach: back.min(on),
        }
    }
}

/// Whether two lines share a connector near a place where they cross.
pub(super) fn joined(lines: &[Segment], a: (usize, usize), b: (usize, usize), point: P) -> bool {
    let near = |(k, _): (usize, usize)| {
        let l = &lines[k];
        let at = l.connectors.iter().map(|c| c.0);
        at.filter(|&i| len(l.pts[i], point) <= JOINT_M)
            .map(|i| l.ids[i])
            .collect::<BTreeSet<_>>()
    };
    !near(a).is_disjoint(&near(b))
}

/// The nodes of a bridge that lies low.
pub(super) struct Short(Vec<usize>);

/// Lays the bridges of at most `SHORT_M` that cross no line, over a brook or a ditch, as low as the
/// road beside them: the edges of decks that hang together through connectors, taken as one. `over`
/// holds the line and edge of every deck that crosses over a line. A bridge without a road or a walk on
/// the ground at its end stays up, and so does one to which only stairs lead, as far as these climb.
pub(super) fn short_bridges(
    lines: &mut [Segment],
    nodes: usize,
    over: &std::collections::HashSet<(usize, usize)>,
) -> Vec<Short> {
    let deck = |e: &Edge| e.cat == DECK && !e.alone;
    // the decks that hang together, by the nodes they touch
    let mut at = vec![u32::MAX; nodes];
    let mut runs: Vec<(usize, usize)> = vec![];
    let mut parent: Vec<usize> = vec![];
    for (k, l) in lines.iter().enumerate() {
        for (j, _) in l.edges.iter().enumerate().filter(|(_, e)| deck(e)) {
            let r = runs.len();
            runs.push((k, j));
            parent.push(r);
            for &id in &l.ids[j..=j + 1] {
                if at[id] == u32::MAX {
                    at[id] = r as u32;
                } else {
                    let (a, b) = (root(&mut parent, at[id] as usize), root(&mut parent, r));
                    parent[a.max(b)] = a.min(b);
                }
            }
        }
    }
    struct Group {
        bounds: [P; 2],
        kept: bool,
        runs: Vec<usize>,
        /// the ends on the ground, and the highest that stairs climb to it
        ground: usize,
        stairs: f64,
    }
    let mut groups = BTreeMap::<usize, Group>::new();
    for (r, &(k, j)) in runs.iter().enumerate() {
        let g = root(&mut parent, r);
        let l = &lines[k];
        let g = groups.entry(g).or_insert(Group {
            bounds: [[f64::INFINITY; 2], [f64::NEG_INFINITY; 2]],
            kept: false,
            runs: vec![],
            ground: 0,
            stairs: 0.,
        });
        g.kept |= !l.edges[j].bridge || l.steps || over.contains(&(k, j));
        for p in &l.pts[j..=j + 1] {
            for (i, &x) in p.iter().enumerate() {
                g.bounds[0][i] = g.bounds[0][i].min(x);
                g.bounds[1][i] = g.bounds[1][i].max(x);
            }
        }
        g.kept |= len(g.bounds[0], g.bounds[1]) > SHORT_M;
        if !g.kept {
            g.runs.push(r);
        }
    }
    groups.retain(|_, g| !g.kept);
    if groups.is_empty() {
        return vec![];
    }
    // what goes on from their ends
    for l in lines.iter() {
        for (j, e) in l.edges.iter().enumerate().filter(|(_, e)| !deck(e)) {
            for &id in &l.ids[j..=j + 1] {
                if at[id] == u32::MAX {
                    continue;
                }
                let g = root(&mut parent, at[id] as usize);
                if let Some(g) = groups.get_mut(&g) {
                    if l.steps {
                        let climb =
                            l.grade * l.pts.windows(2).map(|w| len(w[0], w[1])).sum::<f64>();
                        g.stairs = g.stairs.max(climb);
                    } else if e.cat != TUNNEL {
                        g.ground += 1;
                    }
                }
            }
        }
    }
    let mut out = vec![];
    for g in groups.values().filter(|g| g.ground > 0 || g.stairs > 0.) {
        let height = if g.ground > 0 {
            LOW_M
        } else {
            g.stairs.max(LOW_M)
        };
        let mut ids = BTreeSet::new();
        for &(k, j) in g.runs.iter().map(|&r| &runs[r]) {
            ids.extend(&lines[k].ids[j..=j + 1]);
            let e = &mut lines[k].edges[j];
            (e.target, e.low) = (e.target.min(height), true);
        }
        out.push(Short(ids.into_iter().collect()));
    }
    out
}

/// Lifts a low bridge again where the line it belongs to is held up on both sides of it, as a railway on
/// a bank: to the lower of the two.
pub(super) fn between_banks(lines: &mut [Segment], bridges: &[Short]) {
    if bridges.is_empty() {
        return;
    }
    let of: HashMap<usize, usize> = (bridges.iter().enumerate())
        .flat_map(|(b, s)| s.0.iter().map(move |&id| (id, b)))
        .collect();
    let mut banks = vec![BTreeMap::<usize, f64>::new(); bridges.len()];
    for l in lines.iter() {
        for (j, e) in l.edges.iter().enumerate() {
            if e.cat == DECK && !e.low {
                for id in &l.ids[j..=j + 1] {
                    if let Some(&b) = of.get(id) {
                        let z = banks[b].entry(*id).or_insert(0.);
                        *z = z.max(e.target);
                    }
                }
            }
        }
    }
    for l in lines.iter_mut() {
        for (j, e) in l.edges.iter_mut().enumerate().filter(|(_, e)| e.low) {
            let Some(&b) = of.get(&l.ids[j]) else {
                continue;
            };
            let mut heights: Vec<f64> = banks[b].values().copied().collect();
            heights.sort_by(|a, b| b.total_cmp(a));
            if let Some(&second) = heights.get(1) {
                e.target = e.target.max(second);
            }
        }
    }
}

// ---------------------------------------------------------------- beneath a deck

/// Keeps the lines that run along the ground beneath a deck down on it there: a ramp that leads up to a
/// bridge begins behind the other it passes beneath, and the end of that bridge gives way. Where the way
/// to the line which that bridge crosses over is too short for it, it lies as high as twice its grade
/// leaves it.
pub(super) fn beneath_decks(nodes: &mut [Node], lines: &[Segment]) {
    if !nodes.iter().any(|n| n.beneath && !n.pinned) {
        return;
    }
    let mut best = vec![0f64; nodes.len()];
    let mut heap = BinaryHeap::new();
    // a deck that runs on does not give way to a ramp that leaves it
    let leaves = |n: &Node| {
        n.decks >= 2
            && (n.edges.iter()).any(|&(_, k, e)| !lines[k].light && lines[k].edges[e].cat != DECK)
    };
    for (i, n) in nodes.iter().enumerate() {
        let z = if leaves(n) { n.need.max(n.z) } else { n.need };
        if z > 0. {
            best[i] = z;
            heap.push(Step(z, i));
        }
    }
    while let Some(Step(z, i)) = heap.pop() {
        if z < best[i] {
            continue;
        }
        for &(j, k, e) in &nodes[i].edges {
            let l = &lines[k];
            let there = z - l.grade * len(l.pts[e], l.pts[e + 1]);
            if !nodes[j].pinned && there > best[j] {
                best[j] = there;
                heap.push(Step(there, j));
            }
        }
    }
    for (n, z) in nodes.iter_mut().zip(best) {
        n.most = (n.beneath && !n.pinned).then_some(z);
    }
}

// ---------------------------------------------------------------- before a tunnel

/// How steep a deck may fall at the most between the last line it crosses over and the tunnel it goes
/// into, in metres per metre.
const STEEP: f64 = 0.35;

/// The places at which a deck of a road or a railway goes into a tunnel.
pub(super) struct Portals {
    cells: HashMap<Q, Vec<P>>,
    depth: f64,
}
/// A deck comes down to a tunnel over at most so many metres: from three levels at the lowest grade.
const PORTAL_CELL_M: f64 = 800.;
impl Portals {
    pub(super) fn of(lines: &[Segment], nodes: usize, depth: f64) -> Self {
        // a tunnel and a deck of their own meet at a node
        let mut meets = vec![0u8; nodes];
        let heavy = || lines.iter().filter(|l| !l.light);
        for l in heavy() {
            for (e, ids) in l.edges.iter().zip(l.ids.windows(2)) {
                let bit = match e.cat {
                    TUNNEL => 1,
                    DECK => 2,
                    _ => continue,
                };
                ids.iter().for_each(|&id| meets[id] |= bit);
            }
        }
        let mut cells = HashMap::<Q, Vec<P>>::new();
        for l in heavy() {
            for (&id, &p) in l.ids.iter().zip(&l.pts) {
                if meets[id] == 3 {
                    let cell = p.map(|x| (x / PORTAL_CELL_M).floor() as i32);
                    cells.entry(cell).or_default().push(p);
                }
            }
        }
        Self { cells, depth }
    }
    /// Whether a deck of that height may have come down at a place on its way to one of them.
    pub(super) fn near(&self, p: P, height: f64, grade: f64) -> bool {
        if self.cells.is_empty() {
            return false;
        }
        let reach = ((height + self.depth) / grade).min(PORTAL_CELL_M);
        let cell = p.map(|x| (x / PORTAL_CELL_M).floor() as i32);
        (-1..=1).any(|x| {
            (-1..=1).any(|y| {
                let there = self.cells.get(&[cell[0] + x, cell[1] + y]);
                there.is_some_and(|all| all.iter().any(|&q| len(p, q) <= reach))
            })
        })
    }
}

/// The height that decks keep on their way to a tunnel, so that they clear the lines they cross over:
/// node and height. From the last crossing on they fall as steeply as they must, `STEEP` at the most. A
/// junction on the ground holds them down as ever.
pub(super) fn held_over(nodes: &[Node], lines: &[Segment], limit: f64) -> Vec<(usize, f64)> {
    let wanted: Vec<usize> = (0..nodes.len())
        .filter(|&i| nodes[i].over > 0. && nodes[i].deck)
        .collect();
    if wanted.is_empty() {
        return vec![];
    }
    // what the sources allow over the decks and, if `far`, over the ways that lead onto them
    let spread = |sources: Vec<(usize, f64)>, steep: bool, far: bool| -> HashMap<usize, f64> {
        let mut best = HashMap::<usize, f64>::new();
        let mut heap = BinaryHeap::new();
        for (i, z) in sources {
            heap.push((Step(z, i), 0u64));
        }
        while let Some((Step(z, i), way)) = heap.pop() {
            if best.get(&i).is_some_and(|&b| b >= z) {
                continue;
            }
            best.insert(i, z);
            for &(j, k, e) in &nodes[i].edges {
                let l = &lines[k];
                let on = l.edges[e].cat == DECK
                    || far && (l.edges[e].alone || nodes[i].decks < 2 && nodes[j].decks < 2);
                if l.light || nodes[j].pinned || !on {
                    continue;
                }
                let cost = if steep { STEEP } else { l.grade } * len(l.pts[e], l.pts[e + 1]);
                let way = way + (cost * 1e6).round() as u64;
                if way as f64 <= limit * 1e6 {
                    heap.push((Step(z - cost, j), way));
                }
            }
        }
        best
    };
    let pins = |portal: bool| {
        let pinned = nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.pinned && (n.z < 0.) == portal);
        pinned.map(|(i, n)| (i, -n.z)).collect::<Vec<_>>()
    };
    let [ground, tunnel] = [
        spread(pins(false), false, true),
        spread(pins(true), true, false),
    ];
    let most = |i: usize| {
        let of = |m: &HashMap<usize, f64>| m.get(&i).map_or(f64::INFINITY, |z| -z);
        of(&ground).min(of(&tunnel))
    };
    let from = wanted.iter().map(|&i| (i, nodes[i].over.min(most(i))));
    let mut held: Vec<(usize, f64)> = (spread(from.collect(), false, false).into_iter())
        .map(|(i, z)| (i, z.min(most(i))))
        .collect();
    held.sort_by_key(|h| h.0);
    held
}

#[cfg(test)]
mod tests;
