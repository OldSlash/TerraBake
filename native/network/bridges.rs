//! Bridges: how wide a road on one is, and which walks lie on it.
use super::*;
use settings::Bridges as Rules;

/// What the data says of the bridges of a network beside its segments.
#[derive(Default)]
pub struct Bridges {
    /// The number of lanes of a source record.
    pub lanes: HashMap<Box<str>, u32>,
    /// What the bridge of a source record is built as, a code of the format.
    pub structures: HashMap<Box<str>, i32>,
    pub outlines: Vec<Outline>,
    /// The rows in the tiles whose lanes are no whole number above 0.
    pub no_number: usize,
}
/// The outline of a bridge on the plane, its outer ring first.
pub struct Outline {
    rings: Vec<Vec<P>>,
    bounds: [P; 2],
    /// what it is built as, 0 where the data do not say
    structure: i32,
}
impl Outline {
    pub fn new(rings: Vec<Vec<P>>, structure: i32) -> Option<Self> {
        let outer = rings.first().filter(|r| r.len() > 3)?;
        let side =
            |k: usize, pick: fn(f64, f64) -> f64, from| outer.iter().map(|p| p[k]).fold(from, pick);
        let low = [0, 1].map(|k| side(k, f64::min, f64::INFINITY));
        let high = [0, 1].map(|k| side(k, f64::max, f64::NEG_INFINITY));
        Some(Self {
            bounds: [low, high],
            rings,
            structure,
        })
    }
    fn holds(&self, p: P) -> bool {
        let [lo, hi] = self.bounds;
        if (0..2).any(|k| p[k] < lo[k] || p[k] > hi[k]) {
            return false;
        }
        let mut inside = false;
        for ring in &self.rings {
            for w in ring.windows(2) {
                let [a, b] = [w[0], w[1]];
                if (a[1] > p[1]) != (b[1] > p[1])
                    && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]
                {
                    inside = !inside;
                }
            }
        }
        inside
    }
}

/// A stretch of a segment, in shares of its length, with the lanes of the bridge it lies on.
pub type Lanes = (f64, f64, u32);

const BRIDGE: i32 = 1;
const WIDTH: i32 = 4;
pub(super) const STRUCTURE: i32 = 7;
/// A stretch shorter than this, in metres, takes the width of the one before it.
const LEAST_M: f64 = 0.5;
/// So many metres beyond a bridge its road is as wide as on it, so that it does not change at the
/// bridge's end but on the ground, where the drawing can lead one width into the other.
const BEYOND_BRIDGE_M: f64 = 30.;

type Widths = Vec<(Option<i32>, f64, f64)>;
/// The widths of a road with those of its bridges carried on over the ground beside them where the
/// data give none.
fn go_on(widths: Widths, length: f64, bridge: impl Fn(f64, f64) -> bool) -> Widths {
    let reach = BEYOND_BRIDGE_M / length.max(1e-9);
    let of = |i: Option<usize>| {
        let &(w, a, b) = widths.get(i?)?;
        w.filter(|_| bridge(a, b))
    };
    let mut out: Widths = vec![];
    for (i, &(w, a, b)) in widths.iter().enumerate() {
        let (before, after) = (of(i.checked_sub(1)), of(Some(i + 1)));
        if w.is_some() || before.is_none() && after.is_none() {
            out.push((w, a, b));
            continue;
        }
        let from = before.map_or(a, |_| (a + reach).min(b));
        let to = after.map_or(b, |_| (b - reach).max(a));
        // between two bridges near one another the way from both meets in its middle
        let (from, to) = if from > to {
            let middle = (a + b) / 2.;
            match (before, after) {
                (Some(_), Some(_)) => (middle, middle),
                _ => (from, to),
            }
        } else {
            (from, to)
        };
        let stretches = [(before, a, from), (None, from, to), (after, to, b)];
        out.extend(stretches.into_iter().filter(|s| s.2 > s.1));
    }
    out
}

/// Gives the bridge stretches of a road the width of their `lanes`: a width the data states stays
/// where it is no more than `widest_lane_m` a lane, and where no lanes are known. `length` is the
/// segment's in metres. Returns the metres of bridge with a width from lanes where the data states
/// none, with a stated width that stays, with one that was replaced, and without known lanes.
pub(super) fn widen(
    spans: &mut Vec<SpanRule>,
    lanes: &[Lanes],
    length: f64,
    rules: &Rules,
) -> [f64; 4] {
    let mut metres = [0.; 4];
    if !spans.iter().any(|r| r.0 == BRIDGE) {
        return metres;
    }
    let mut cuts = vec![0., 1.];
    let spanned = spans.iter().filter(|r| matches!(r.0, BRIDGE | WIDTH));
    cuts.extend(spanned.flat_map(|r| [r.2, r.3]));
    cuts.extend(lanes.iter().flat_map(|l| [l.0, l.1]));
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    let covers = |a: f64, b: f64, m: f64| a <= m && m <= b;
    let mut widths: Vec<(Option<i32>, f64, f64)> = vec![];
    for w in cuts.windows(2) {
        let (from, to, middle) = (w[0], w[1], (w[0] + w[1]) / 2.);
        let on = |r: &&SpanRule, kind| r.0 == kind && covers(r.2, r.3, middle);
        // of several the last counts, as in the file
        let stated = spans.iter().rfind(|r| on(r, WIDTH)).map(|r| r.1);
        let bridge = spans.iter().any(|r| on(&r, BRIDGE));
        let known = lanes.iter().find(|l| covers(l.0, l.1, middle));
        let long = (to - from) * length;
        let width = match (bridge, known) {
            (true, Some(&(_, _, n))) => {
                let n = f64::from(n);
                let own = n * rules.lane_m + 2. * rules.shoulder_m;
                match stated {
                    Some(s) if f64::from(s) / 10. <= n * rules.widest_lane_m => {
                        metres[1] += long;
                        Some(s)
                    }
                    _ => {
                        metres[if stated.is_some() { 2 } else { 0 }] += long;
                        Some((own * 10.).round() as i32)
                    }
                }
            }
            (bridge, _) => {
                metres[3] += if bridge { long } else { 0. };
                stated
            }
        };
        match widths.last_mut() {
            Some(last) if last.0 == width || long < LEAST_M => last.2 = to,
            _ => widths.push((width, from, to)),
        }
    }
    if !lanes.is_empty() {
        let widths = go_on(widths, length, |a, b| {
            let middle = (a + b) / 2.;
            spans
                .iter()
                .any(|r| r.0 == BRIDGE && covers(r.2, r.3, middle))
        });
        spans.retain(|r| r.0 != WIDTH);
        let widths = widths.into_iter();
        spans.extend(widths.filter_map(|(w, a, b)| Some((WIDTH, w?, a, b))));
    }
    metres
}

/// The widest gap between two carriageways of one bridge: a strip between them on the deck.
const STRIP_M: f64 = 10.;

/// Makes one deck of the carriageways of one bridge: side by side in one outline of a bridge, their
/// edges no more than `STRIP_M` apart, they are widened by half of the gap on either side. Without an
/// outline two roads side by side are as often two bridges.
pub(super) fn one_deck(lines: &mut [Segment], outlines: &[Outline], rules: &Rules) {
    if outlines.is_empty() {
        return;
    }
    let mut wider = BTreeMap::<usize, Vec<(usize, i32)>>::new();
    for (k, i, more) in side_by_side(lines, outlines, rules) {
        let dm = ((width(&lines[k], i) + more) * 10.).ceil() as i32;
        wider.entry(k).or_default().push((i, dm));
    }
    for (k, edges) in wider {
        let l = &mut lines[k];
        let count = l.edges.len();
        let Some(road) = l.row.road.as_mut() else {
            continue;
        };
        let mut widths = vec![0; count];
        for s in road
            .spans
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|s| s[0] == WIDTH)
        {
            widths[s[2] as usize..s[3] as usize].fill(s[1]);
        }
        for (i, dm) in edges {
            widths[i] = dm;
        }
        let others = road
            .spans
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|s| s[0] != WIDTH);
        let mut spans: Vec<i32> = others.flatten().copied().collect();
        let mut from = 0;
        for run in widths.chunk_by(|a, b| a == b) {
            if run[0] != 0 {
                spans.extend([WIDTH, run[0], from, from + run.len() as i32]);
            }
            from += run.len() as i32;
        }
        road.spans = spans;
    }
}

/// Says of the bridge edges whose own rows say nothing what the outline around their middle is built as.
pub(super) fn built_as(lines: &mut [Segment], outlines: &[Outline]) {
    let outlines: Vec<_> = outlines.iter().filter(|o| o.structure > 0).collect();
    if outlines.is_empty() {
        return;
    }
    for l in lines {
        let Some(road) = l.row.road.as_mut() else {
            continue;
        };
        let mut found = vec![0; l.edges.len()];
        let mut own = vec![];
        for s in road.spans.as_chunks::<4>().0 {
            match s[0] {
                BRIDGE => {
                    let edges = found.iter_mut().enumerate().take(s[3] as usize);
                    for (e, found) in edges.skip(s[2] as usize) {
                        let middle = lerp(l.pts[e], l.pts[e + 1], 0.5);
                        let around = outlines.iter().find(|o| o.holds(middle));
                        *found = around.map_or(0, |o| o.structure);
                    }
                }
                STRUCTURE => own.push(s[2] as usize..s[3] as usize),
                _ => (),
            }
        }
        for edges in own {
            found[edges].fill(0);
        }
        let mut from = 0;
        for run in found.chunk_by(|a, b| a == b) {
            let to = from + run.len() as i32;
            if run[0] != 0 {
                road.spans.extend([STRUCTURE, run[0], from, to]);
            }
            from = to;
        }
    }
}

/// The edges of roads on decks that run in one outline beside another road over half their length,
/// with the gap to it in metres. Their levels may differ by one, which then only says in what order
/// they are drawn.
fn side_by_side(
    lines: &[Segment],
    outlines: &[Outline],
    rules: &Rules,
) -> Vec<(usize, usize, f64)> {
    struct Way {
        line: usize,
        ends: [P; 2],
        way: P,
        length: f64,
        half: f64,
        level: i32,
    }
    let mut ways: Vec<Way> = vec![];
    // the edges to be widened: line, edge, index in `ways`
    let mut own: Vec<(usize, usize, usize)> = vec![];
    let mut index = HashMap::<Q, Vec<usize>>::new();
    for (k, l) in lines
        .iter()
        .enumerate()
        .filter(|(_, l)| levels::kind(l) == 0)
    {
        for (i, e) in l.edges.iter().enumerate() {
            let ends = [l.pts[i], l.pts[i + 1]];
            let length = len(ends[0], ends[1]);
            if e.cat != DECK || e.alone || e.level < 1 || length < 1e-6 {
                continue;
            }
            let near = |o: &&Outline| {
                (0..2).all(|k| {
                    ends[0][k].min(ends[1][k]) <= o.bounds[1][k]
                        && ends[0][k].max(ends[1][k]) >= o.bounds[0][k]
                })
            };
            if outlines.iter().find(near).is_none() {
                continue;
            }
            own.push((k, i, ways.len()));
            for cell in cells(ends[0], ends[1], ACROSS_M) {
                index.entry(cell).or_default().push(ways.len());
            }
            ways.push(Way {
                line: k,
                ends,
                way: [0, 1].map(|k| (ends[1][k] - ends[0][k]) / length),
                length,
                half: width(l, i) / 2.,
                level: e.level,
            });
        }
    }
    let least = rules.turn_deg.to_radians().cos();
    // the gap to the nearest carriageway on either side at a place of a way, 0 where there is none
    let gap = |w: &Way, p: P| -> f64 {
        let held: Vec<&Outline> = outlines.iter().filter(|o| o.holds(p)).collect();
        let mut sides = [f64::INFINITY; 2];
        for o in index.get(&cell(p)).into_iter().flatten().map(|&j| &ways[j]) {
            let along = o.way[0] * w.way[0] + o.way[1] * w.way[1];
            if o.line == w.line || (o.level - w.level).abs() > 1 || along.abs() < least {
                continue;
            }
            let v = [p[0] - o.ends[0][0], p[1] - o.ends[0][1]];
            let s = v[0] * o.way[0] + v[1] * o.way[1];
            if s < 0. || s > o.length {
                continue;
            }
            let q = lerp(o.ends[0], o.ends[1], s / o.length);
            let side = (q[0] - p[0]) * -w.way[1] + (q[1] - p[1]) * w.way[0];
            if held.iter().any(|h| h.holds(q)) {
                let gap = &mut sides[usize::from(side < 0.)];
                *gap = gap.min(side.abs() - w.half - o.half);
            }
        }
        let open = sides.into_iter().filter(|&g| g > 0. && g <= STRIP_M);
        open.fold(0., f64::max)
    };
    let mut out = vec![];
    for &(k, i, n) in &own {
        let w = &ways[n];
        let count = (w.length / STEP_M).ceil().max(1.) as usize;
        let mut gaps: Vec<f64> = (0..count)
            .map(|j| {
                gap(
                    w,
                    lerp(w.ends[0], w.ends[1], (j as f64 + 0.5) / count as f64),
                )
            })
            .collect();
        gaps.sort_by(f64::total_cmp);
        // as wide as over half of the edge needs
        let more = gaps[count / 2];
        if more > 0. {
            out.push((k, i, more));
        }
    }
    out
}

/// How wide a road is on one of its edges, in metres: as the data say, else as its class is.
fn width(l: &Segment, edge: usize) -> f64 {
    let Some(road) = l.row.road.as_ref() else {
        return 0.;
    };
    let mut spans = road.spans.as_chunks::<4>().0.iter();
    let stated = spans.rfind(|s| s[0] == WIDTH && (s[2] as usize..s[3] as usize).contains(&edge));
    let class = CLASS_WIDTH_M.get(road.class as usize).unwrap_or(&5.);
    stated.map_or(class / if road.oneway { 2. } else { 1. }, |s| {
        f64::from(s[1]) / 10.
    })
}

// ---------------------------------------------------------------- one height across a bridge

/// How far along a walk it is looked at whether it runs beside a road.
const WINDOW_M: f64 = 50.;
/// The farthest a road may lie from a walk on its bridge.
const ACROSS_M: f64 = 40.;
/// How far beyond the outline of a bridge a walk still goes by a road of another level.
const FARTHER_M: f64 = 400.;
/// How far along the walks that go on from it a bridge's height is felt, and along the roads.
const LINK_M: f64 = 80.;
const ROAD_LINK_M: f64 = 150.;
/// Between two places along a walk that are looked at.
const STEP_M: f64 = 5.;
/// How far beyond the end of a road's deck a walk still goes by it.
const BEYOND_M: f64 = 15.;
/// The width of a road in both directions whose data give none, by class, as the plain look of
/// the viewer draws it: it is only asked whether a walk runs beside the road.
const CLASS_WIDTH_M: [f64; 17] = [
    5., 20., 16., 14., 12., 10., 7., 6., 7., 5., 4., 2., 2., 1.5, 3., 2., 1.5,
];
const MOTORWAY: u8 = 1;
/// How wide the tracks of a tram are.
const TRACK_M: f64 = 3.;
/// How far the height of a walk looks beyond the road's height it takes.
pub(super) const LOOK_M: f64 = 2. * WINDOW_M + FARTHER_M + ACROSS_M + ROAD_LINK_M;

/// An edge of a road's deck, its heights settled.
struct Deck {
    edge: (usize, usize),
    ends: [P; 2],
    way: P,
    length: f64,
    half: f64,
    level: i32,
    motorway: bool,
    /// of the carriageways of one bridge and level the widest gives the height, then the first
    rank: (i64, std::cmp::Reverse<usize>),
    profile: Vec<(f64, f64)>,
}
impl Deck {
    /// The height at a place along it.
    fn at(&self, s: f64) -> f64 {
        let i = self.profile.partition_point(|p| p.0 <= s);
        let [a, b] = [i.max(1) - 1, i.min(self.profile.len() - 1)].map(|i| self.profile[i]);
        if b.0 > a.0 {
            a.1 + (b.1 - a.1) * (s - a.0) / (b.0 - a.0)
        } else {
            a.1
        }
    }
}
/// Heights along an edge from the ends' and its own target, its knees among them: metres along it
/// and the height. The same as `bake` gives the line.
fn profile(l: &Segment, i: usize, z: [f64; 2], moving: bool) -> Vec<(f64, f64)> {
    let d = len(l.pts[i], l.pts[i + 1]);
    let target = l.edges[i].target;
    let [left, right] = z.map(|z| (z - target).abs() / l.grade);
    let mut out = vec![(0., z[0])];
    if moving && left + right < d - 0.05 {
        out.extend([(left, target), (d - right, target)]);
    }
    out.push((d, z[1]));
    out
}

/// The heights inside the edges of walks that lie on the bridge of a road, by line and edge:
/// metres along the edge and the height.
pub(super) type Shared = HashMap<(usize, usize), Vec<(f64, f64)>>;

struct Decks<'a> {
    decks: Vec<Deck>,
    index: HashMap<Q, Vec<usize>>,
    outlines: &'a [Outline],
    rules: &'a Rules,
}
impl<'a> Decks<'a> {
    /// `shared`: the heights along the edges that have those of another road already.
    fn of(
        lines: &[Segment],
        nodes: &[Node],
        outlines: &'a [Outline],
        rules: &'a Rules,
        shared: &Shared,
    ) -> Self {
        let mut out = Self {
            decks: vec![],
            index: HashMap::new(),
            outlines,
            rules,
        };
        for (k, l) in lines.iter().enumerate() {
            if levels::kind(l) != 0 || l.edges.iter().all(|e| e.cat != DECK) {
                continue;
            }
            let moving = l.ids.iter().any(|&id| nodes[id].z.abs() > 1e-9);
            for (i, e) in l.edges.iter().enumerate().filter(|(_, e)| e.cat == DECK) {
                let ends = [l.pts[i], l.pts[i + 1]];
                let length = len(ends[0], ends[1]);
                if length < 1e-6 {
                    continue;
                }
                let cells = cells(ends[0], ends[1], ACROSS_M);
                for cell in cells {
                    out.index.entry(cell).or_default().push(out.decks.len());
                }
                let z = [i, i + 1].map(|v| nodes[l.ids[v]].z);
                let wide = width(l, i);
                out.decks.push(Deck {
                    edge: (k, i),
                    ends,
                    way: [0, 1].map(|k| (ends[1][k] - ends[0][k]) / length),
                    length,
                    half: wide / 2.,
                    level: e.level,
                    motorway: l.row.road.as_ref().is_some_and(|r| r.class == MOTORWAY),
                    rank: ((wide * 10.) as i64, std::cmp::Reverse(k)),
                    profile: match shared.get(&(k, i)) {
                        Some(points) => {
                            let ends = [(0., z[0]), (length, z[1])];
                            let mut all = points.clone();
                            all.insert(0, ends[0]);
                            all.push(ends[1]);
                            all
                        }
                        None => profile(l, i, z, moving),
                    },
                });
            }
        }
        out
    }
    /// The road that gives the height of the bridge at a place of a road's deck, `s` metres along it,
    /// where that is another: of those that run beside it in one outline the first of every level by its
    /// rank, and of these the one that lies highest there. None is led down by one of another level: at its
    /// end a bridge would sink into the ground.
    fn leads(&self, p: P, own: &Deck, s: f64) -> Option<(&Deck, f64, bool)> {
        let least = self.rules.turn_deg.to_radians().cos();
        let near = self.index.get(&cell(p))?;
        // the roads along it with the place on them and the way across
        let beside = near.iter().map(|&i| &self.decks[i]).filter_map(|d| {
            let along = d.way[0] * own.way[0] + d.way[1] * own.way[1];
            if d.edge.0 == own.edge.0 || (d.level - own.level).abs() > 1 || along.abs() < least {
                return None;
            }
            let v = [p[0] - d.ends[0][0], p[1] - d.ends[0][1]];
            let s = v[0] * d.way[0] + v[1] * d.way[1];
            let on = s.clamp(0., d.length);
            let across = (v[0] * d.way[1] - v[1] * d.way[0]).abs();
            ((s - on).abs() <= 1. && across <= ACROSS_M).then_some((d, on, across))
        });
        let beside: Vec<_> = beside.collect();
        let clear = |d: &Deck, across: f64| across >= d.half + own.half - 0.6;
        // where a road of another level lies over it the bridge has two storeys
        let storeys = beside
            .iter()
            .any(|&(d, _, a)| d.level != own.level && !clear(d, a));
        // of the level below, its own and the one above
        let mut best: [Option<(&Deck, f64)>; 3] = [None; 3];
        let mut around: Option<Vec<&Outline>> = None;
        for (d, on, across) in beside {
            let level = (d.level - own.level + 1) as usize;
            let same = d.level == own.level;
            let known = best[level].map(|b| b.0.rank);
            let known = known.or(same.then_some(own.rank));
            if known.is_some_and(|known| d.rank <= known) || !clear(d, across) || storeys && !same {
                continue;
            }
            let q = lerp(d.ends[0], d.ends[1], on / d.length);
            let around =
                around.get_or_insert_with(|| self.outlines.iter().filter(|o| o.holds(p)).collect());
            if around.iter().any(|o| o.holds(q)) {
                best[level] = Some((d, on));
            }
        }
        let [below, first, above] = best;
        let height = first.map_or(own.at(s), |(d, s)| d.at(s));
        let others = [below, above].into_iter().flatten();
        let others = others.filter(|(d, s)| d.at(*s) > height + 1e-6);
        let highest = others.max_by(|a, b| a.0.at(a.1).total_cmp(&b.0.at(b.1)));
        highest.or(first).map(|(d, s)| (d, s, true))
    }
    /// The road beside a place of a walk that goes `way`, with the place along its deck: one of
    /// the walk's level, or, on the outline of a bridge that holds no road of that level, one of
    /// the level next to it, since the data often draw the roadway over its own walks. The last
    /// is false for such a road without an outline: it counts where the walk comes from one.
    fn beside(&self, p: P, way: P, half: f64, level: i32) -> Option<(&Deck, f64, bool)> {
        let least = self.rules.turn_deg.to_radians().cos();
        let near = self.index.get(&cell(p))?;
        // of the walk's level, and of the next
        let mut best: [Option<(f64, &Deck, f64, bool)>; 2] = [None; 2];
        // the outlines that hold the place, looked up once one is needed
        let mut around: Option<Vec<&Outline>> = None;
        for d in near.iter().map(|&i| &self.decks[i]) {
            let other = usize::from(d.level != level);
            if (d.way[0] * way[0] + d.way[1] * way[1]).abs() < least {
                continue;
            }
            let v = [p[0] - d.ends[0][0], p[1] - d.ends[0][1]];
            let s = v[0] * d.way[0] + v[1] * d.way[1];
            let on = s.clamp(0., d.length);
            let beyond = (s - on).abs();
            let across = (v[0] * d.way[1] - v[1] * d.way[0]).abs();
            // a walk under the middle of a roadway is no walk of its bridge; near its edge it may be,
            // since the width of a road without lanes is its class's
            let under = other > 0 && across < 0.6 * d.half;
            if (d.level - level).abs() > 1 || beyond > BEYOND_M || across > ACROSS_M || under {
                continue;
            }
            let apart = across - d.half - half > self.rules.gap_m;
            let mut held = other == 0;
            if other > 0 || apart || d.motorway {
                // else one outline must hold both
                let q = lerp(d.ends[0], d.ends[1], on / d.length);
                let around = around
                    .get_or_insert_with(|| self.outlines.iter().filter(|o| o.holds(p)).collect());
                let one = around.iter().any(|o| o.holds(q));
                // an expressway has no walk but on the outline of its bridge
                if (apart || d.motorway) && !one {
                    continue;
                }
                held |= one;
            }
            let way = across.hypot(beyond);
            if best[other].is_none_or(|b| way < b.0 - 1e-9) {
                best[other] = Some((way, d, on, held));
            }
        }
        let [own, next] = best;
        let (_, d, s, held) = own.or_else(|| {
            // an outline holds what crosses above and beneath the bridge too
            let around = around?;
            let middle = |d: &Deck| lerp(d.ends[0], d.ends[1], 0.5);
            let own = near
                .iter()
                .map(|&i| &self.decks[i])
                .filter(|d| d.level == level);
            let two = own.map(middle).any(|m| around.iter().any(|o| o.holds(m)));
            next.filter(|_| !two)
        })?;
        Some((d, s, held))
    }
}
const CELL_M: f64 = 50.;
fn cell(p: P) -> Q {
    p.map(|x| (x / CELL_M).floor() as i32)
}
fn cells(a: P, b: P, around: f64) -> impl Iterator<Item = Q> {
    let lo = cell([0, 1].map(|k| a[k].min(b[k]) - around));
    let hi = cell([0, 1].map(|k| a[k].max(b[k]) + around));
    (lo[0]..=hi[0]).flat_map(move |x| (lo[1]..=hi[1]).map(move |y| [x, y]))
}

/// Gives the walks that lie on the bridge of a road the road's height at the nearest point, once
/// the heights of the roads on bridges are settled, and lets the walks that go on from them come to
/// it at their grade. Before that the carriageways of one bridge, side by side in one outline, take
/// the height of the one that lies highest at a place. A flight of steps rises no higher than what it leads to.
///
/// Whether a walk lies on a road's bridge is asked at places `STEP_M` apart, of its way within
/// `WINDOW_M`; with the way to the road and the walks that go on, a height looks `LOOK_M` farther
/// than the road's. `bake` takes that from the way a bound travels on from there.
pub(super) fn share(
    lines: &mut [Segment],
    nodes: &mut [Node],
    outlines: &[Outline],
    rules: &Rules,
) -> Shared {
    let mut shared = Shared::new();
    for walks in [false, true] {
        if !walks && outlines.is_empty() {
            continue;
        }
        let decks = Decks::of(lines, nodes, outlines, rules, &shared);
        if decks.decks.is_empty() {
            break;
        }
        // the ends of lines a height goes on from: node, height, metres to it
        let mut seeds: Vec<(usize, f64, f64)> = vec![];
        for (k, l) in lines.iter().enumerate() {
            if levels::kind(l) != 2 * usize::from(walks) || l.steps {
                continue;
            }
            for run in runs_of(&l.edges, |e| e.cat == DECK) {
                along((lines, nodes), k, run, &decks, &mut shared, &mut seeds);
            }
        }
        let joints = if walks { joints(lines, nodes) } else { vec![] };
        if !joints.is_empty() {
            let level = between(lines, nodes, &joints);
            // such a walk goes by these two roads and by no other beside it
            let own = |id: usize| {
                level.contains(&id) || joints.binary_search_by_key(&id, |j| j.0).is_ok()
            };
            shared.retain(|&(k, i), _| {
                let l: &Segment = &lines[k];
                !l.light || !l.ids[i..=i + 1].iter().all(|&id| own(id))
            });
            seeds.retain(|s| !level.contains(&s.0));
        }
        if !seeds.is_empty() || !joints.is_empty() {
            settle(lines, nodes, &seeds, &joints, walks);
        }
    }
    // the tracks of a tram or a light railway lie on the road of its bridge
    if lines.iter().any(levels::in_street) {
        let decks = Decks::of(lines, nodes, outlines, rules, &shared);
        let mut seeds = vec![];
        for k in (0..lines.len()).filter(|&k| levels::in_street(&lines[k])) {
            let edges = &lines[k].edges;
            for run in runs_of(edges, |e| e.cat == DECK) {
                // a light railway has viaducts of its own: it lies in a street where one meets it there
                let met =
                    |id: &usize| (nodes[*id].edges.iter()).any(|e| levels::kind(&lines[e.1]) != 1);
                if levels::is_tram(&lines[k]) || lines[k].ids[run.start..=run.end].iter().any(met) {
                    along((lines, nodes), k, run, &decks, &mut shared, &mut seeds);
                }
            }
        }
        for (id, z, way) in seeds {
            if way < STEP_M {
                (nodes[id].z, nodes[id].pinned, nodes[id].shared) = (z, true, true);
            }
        }
    }
    // a stair on a bridge ends where it leads to
    for l in lines.iter_mut().filter(|l| l.steps) {
        let held = l.ids.iter().filter(|&&id| nodes[id].pinned);
        let top = held
            .map(|&id| nodes[id].z)
            .fold(f64::NEG_INFINITY, f64::max);
        if top.is_finite() && l.edges.iter().any(|e| e.cat == DECK && e.target > top) {
            for e in l.edges.iter_mut().filter(|e| e.cat == DECK) {
                e.target = e.target.min(top);
            }
            for &id in &l.ids {
                if !nodes[id].pinned {
                    nodes[id].z = nodes[id].z.min(top);
                }
            }
        }
    }
    shared
}

/// The edges one after another of which all are such.
fn runs_of(edges: &[Edge], such: impl Fn(&Edge) -> bool) -> Vec<std::ops::Range<usize>> {
    let mut from = 0;
    let runs = edges.chunk_by(|a, b| such(a) == such(b)).map(|run| {
        from += run.len();
        (from - run.len()..from, such(&run[0]))
    });
    runs.filter(|r| r.1).map(|r| r.0).collect()
}

/// The part of a walk, of the tracks of a tram or of a road on decks, the edges `run` of the line `k`.
fn along(
    (lines, nodes): (&[Segment], &[Node]),
    k: usize,
    run: std::ops::Range<usize>,
    decks: &Decks,
    shared: &mut Shared,
    seeds: &mut Vec<(usize, f64, f64)>,
) {
    let l = &lines[k];
    let class = l.row.road.as_ref().map_or(0, |r| r.class as usize);
    let half = if levels::kind(l) == 1 {
        TRACK_M / 2.
    } else {
        CLASS_WIDTH_M.get(class).unwrap_or(&2.) / 2.
    };
    let own: HashMap<usize, &Deck> = if l.light {
        HashMap::new()
    } else {
        let own = decks.decks.iter().filter(|d| d.edge.0 == k);
        own.map(|d| (d.edge.1, d)).collect()
    };
    struct Place<'a> {
        edge: usize,
        /// along the edge, and along the run
        at: f64,
        way: f64,
        road: Option<(&'a Deck, f64, bool)>,
    }
    let mut places: Vec<Place> = vec![];
    // where a road keeps its height: metres along the run and the height
    let mut kept: Vec<(f64, f64)> = vec![];
    let mut way = 0.;
    for i in run {
        let (a, b) = (l.pts[i], l.pts[i + 1]);
        let d = len(a, b);
        if d < 1e-6 {
            continue;
        }
        let dir = [0, 1].map(|k| (b[k] - a[k]) / d);
        let n = (d / STEP_M).ceil().max(1.) as usize;
        for j in 0..=n {
            let at = d * j as f64 / n as f64;
            places.push(Place {
                edge: i,
                at,
                way: way + at,
                road: match own.get(&i) {
                    Some(own) => decks.leads(lerp(a, b, at / d), own, at),
                    None => decks.beside(lerp(a, b, at / d), dir, half, l.edges[i].level),
                },
            });
        }
        for (v, way) in [(i, way), (i + 1, way + d)] {
            let node = &nodes[l.ids[v]];
            if !l.light && keeps(lines, node, false) {
                kept.push((way, node.z));
            }
        }
        way += d;
    }
    // a road of another level only within reach of a place where an outline holds both
    let held: Vec<f64> = places
        .iter()
        .filter(|p| p.road.is_some_and(|r| r.2))
        .map(|p| p.way)
        .collect();
    for p in &mut places {
        let next = held.partition_point(|&w| w < p.way - FARTHER_M);
        if held.get(next).is_none_or(|&w| w > p.way + FARTHER_M) {
            p.road = None;
        }
    }
    if held.is_empty() {
        return;
    }
    // of the way within the window of each place the share that has a road beside it
    let mut sums = vec![[0.; 2]];
    for w in places.windows(2) {
        let d = w[1].way - w[0].way;
        let both = f64::from(u8::from(w[0].road.is_some()) + u8::from(w[1].road.is_some())) / 2.;
        let [all, beside] = sums[sums.len() - 1];
        sums.push([all + d, beside + d * both]);
    }
    let on: Vec<bool> = places
        .iter()
        .map(|p| {
            let first = places.partition_point(|q| q.way < p.way - WINDOW_M);
            let last = places.partition_point(|q| q.way <= p.way + WINDOW_M) - 1;
            let all = sums[last][0] - sums[first][0];
            p.road.is_some() && sums[last][1] - sums[first][1] >= decks.rules.beside * all
        })
        .collect();
    let height = |p: &Place| p.road.map_or(0., |(d, s, _)| d.at(s));
    // where the roads it runs beside lie at other heights one after another it goes by none
    let steady = |j: usize| {
        let (p, h) = (&places[j], height(&places[j]));
        let first = places.partition_point(|q| q.way < p.way - WINDOW_M);
        let near = (first..places.len()).take_while(|&q| places[q].way <= p.way + WINDOW_M);
        near.filter(|&q| on[q]).all(|q| {
            (height(&places[q]) - h).abs() <= 2. * l.grade * (places[q].way - p.way).abs() + 0.5
        })
    };
    // and none that it cannot climb to from where it keeps its height
    let in_reach = |p: &Place| {
        let level = l.edges[p.edge].level;
        if l.light || p.road.is_none_or(|(d, ..)| d.level == level) {
            return true;
        }
        let far =
            |&(way, z): &(f64, f64)| (height(p) - z).abs() - 1.5 * l.grade * (way - p.way).abs();
        kept.iter().all(|kept| far(kept) <= 0.5)
    };
    let on: Vec<bool> = (0..places.len())
        .map(|j| on[j] && steady(j) && in_reach(&places[j]))
        .collect();
    let mut from = 0;
    while from < places.len() {
        let i = places[from].edge;
        let to = places.partition_point(|p| p.edge <= i);
        let (a, b) = (l.pts[i], l.pts[i + 1]);
        let d = places[to - 1].at;
        let of: Vec<usize> = (from..to).filter(|&j| on[j]).collect();
        from = to;
        let (Some(&first), Some(&last)) = (of.first(), of.last()) else {
            continue;
        };
        seeds.push((l.ids[i], height(&places[first]), places[first].at));
        seeds.push((l.ids[i + 1], height(&places[last]), d - places[last].at));
        // where the road's height turns, and where the walk comes to it and leaves it
        let mut points: Vec<(f64, f64)> = vec![];
        for &j in &of {
            let at_edge = !on.get(j.wrapping_sub(1)).copied().unwrap_or(false)
                || !on.get(j + 1).copied().unwrap_or(false);
            if at_edge {
                points.push((places[j].at, height(&places[j])));
            }
        }
        let dir = [0, 1].map(|k| (b[k] - a[k]) / d);
        let mut seen = BTreeSet::new();
        for (deck, ..) in of.iter().filter_map(|&j| places[j].road) {
            if !seen.insert(deck.edge) {
                continue;
            }
            for &(s, h) in &deck.profile {
                let q = lerp(deck.ends[0], deck.ends[1], s / deck.length);
                let x = (q[0] - a[0]) * dir[0] + (q[1] - a[1]) * dir[1];
                // the road it goes by there, no other that is as near
                let nearest = of.iter().map(|&j| &places[j]).min_by(|p, q| {
                    let [p, q] = [p, q].map(|p| (p.at - x).abs());
                    p.total_cmp(&q)
                });
                let its = nearest.is_some_and(|p| {
                    (p.at - x).abs() <= STEP_M && p.road.is_some_and(|r| r.0.edge == deck.edge)
                });
                if x > 0. && x < d && its {
                    points.push((x, h));
                }
            }
        }
        points.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        points.dedup_by(|b, a| b.0 - a.0 < 0.5);
        shared.insert((k, i), points);
    }
}

/// Whether a node keeps its height: of a walk one of a road, or on a street or a path on the ground; of a
/// road one on the ground or of a railway.
fn keeps(lines: &[Segment], n: &Node, walks: bool) -> bool {
    let mut others = n.edges.iter().map(|&(_, j, _)| &lines[j]);
    if walks {
        others.any(|l| !l.light) || n.ground && !n.through && n.z == 0.
    } else {
        n.z == 0. || others.any(|l| levels::kind(l) == 1)
    }
}

/// The nodes at which a walk on a bridge comes to a road or a railway on a bridge of its level: the two
/// lie in one surface, and the walk goes on from its height. With that height.
fn joints(lines: &[Segment], nodes: &[Node]) -> Vec<(usize, f64)> {
    let mut found = vec![];
    for (i, n) in nodes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.heavy && n.decks >= 2)
    {
        let of = |light: bool| {
            let mine = n
                .edges
                .iter()
                .map(|&(_, k, e)| (&lines[k], &lines[k].edges[e]));
            let mine = mine
                .filter(move |(l, e)| l.light == light && !l.steps && e.bridge && e.cat == DECK);
            mine.map(|(_, e)| e.level).collect::<BTreeSet<i32>>()
        };
        if !of(true).is_disjoint(&of(false)) {
            found.push((i, n.z));
        }
    }
    found
}

/// Sets the nodes of walks on decks that lie between two such places, each at most `SHORT_M` along the
/// walk: they go evenly from the one to the other, whatever they cross over with them. Gives them.
fn between(lines: &[Segment], nodes: &mut [Node], joints: &[(usize, f64)]) -> BTreeSet<usize> {
    let fixed = |n: &Node| keeps(lines, n, true);
    let near = hanging(lines, nodes, &[], joints, &fixed);
    let mut found = BTreeSet::new();
    for (i, near) in near {
        if let [a, b] = near[..]
            && !fixed(&nodes[i])
        {
            let [x, y] = [a.way as f64, b.way as f64];
            let n = &mut nodes[i];
            n.z = (a.z * y + b.z * x) / (x + y);
            (n.pinned, n.shared) = (true, true);
            found.insert(i);
        }
    }
    found
}

/// Sets the nodes of the walks, or of the roads, that lie on the bridge of another road, and brings
/// the decks that go on from them, and from the `joints` with one, within what their grade allows from
/// there.
fn settle(
    lines: &[Segment],
    nodes: &mut [Node],
    seeds: &[(usize, f64, f64)],
    joints: &[(usize, f64)],
    walks: bool,
) {
    // what lies between two joints has its height already
    let fixed = |n: &Node| keeps(lines, n, walks) || walks && n.pinned && n.shared;
    let link = if walks { LINK_M } else { ROAD_LINK_M };
    let goes_on = |l: &Segment, e: usize| {
        l.light == walks && !l.steps && levels::kind(l) != 1 && l.edges[e].cat == DECK
    };
    // per node reached the lowest and the highest it may lie
    let mut bands: Vec<Option<[f64; 2]>> = vec![None; nodes.len()];
    let grade = |j: usize| lines[j].grade;
    let millimetres = |m: f64| (m * 1000.).round() as u64;
    let mut nearest = HashMap::new();
    for sign in [1., -1.] {
        let mut best = HashMap::<usize, f64>::new();
        let mut heap = BinaryHeap::new();
        for &(id, z, way) in seeds {
            if !fixed(&nodes[id]) {
                let j = nodes[id].edges[0].1;
                heap.push((Step(sign * z - way * grade(j), id), millimetres(way)));
            }
        }
        heap.extend((joints.iter()).map(|&(id, z)| (Step(sign * z, id), 0)));
        if sign < 0. && walks {
            nearest = hanging(lines, nodes, seeds, joints, &fixed);
        }
        while let Some((Step(v, i), way)) = heap.pop() {
            if best.get(&i).is_some_and(|&b| b >= v) {
                continue;
            }
            best.insert(i, v);
            for &(j, k, e) in &nodes[i].edges {
                let l = &lines[k];
                let d = len(l.pts[e], l.pts[e + 1]);
                let way = way + millimetres(d);
                if goes_on(l, e) && way <= millimetres(link) && !fixed(&nodes[j]) {
                    heap.push((Step(v - d * l.grade, j), way));
                }
            }
        }
        for (i, v) in best.into_iter().filter(|&(i, _)| !fixed(&nodes[i])) {
            let band = bands[i].get_or_insert([f64::NEG_INFINITY, f64::INFINITY]);
            band[if sign > 0. { 0 } else { 1 }] = sign * v;
        }
    }
    for (i, (n, band)) in nodes.iter_mut().zip(bands).enumerate() {
        if let Some([low, high]) = band {
            let level = nearest.get(&i).filter(|_| n.raise == 0.);
            n.z = if let Some(near) = level {
                // a link to a stair is level with its bridge
                near[0].z
            } else if low > high {
                (low + high) / 2.
            } else {
                n.z.clamp(low, high)
            };
            n.pinned = true;
            n.shared = true;
        }
    }
}

/// A place on a road's bridge from which a walk is reached: the way to it in millimetres, its height,
/// and its number.
#[derive(Clone, Copy)]
struct Near {
    way: u64,
    z: f64,
    from: usize,
}

/// The nodes at most `SHORT_M` along walks on decks from a place on a road's bridge, each with the two
/// nearest such places, the nearest first; of several as near the lowest.
fn hanging(
    lines: &[Segment],
    nodes: &[Node],
    seeds: &[(usize, f64, f64)],
    joints: &[(usize, f64)],
    fixed: &dyn Fn(&Node) -> bool,
) -> HashMap<usize, Vec<Near>> {
    let millimetres = |m: f64| (m * 1000.).round() as u64;
    // the nearest first, of several as near the lowest
    let order = |n: &Near| {
        (
            std::cmp::Reverse(n.way),
            std::cmp::Reverse(Height(n.z)),
            n.from,
        )
    };
    let mut open = BinaryHeap::new();
    let mut found = HashMap::<usize, Vec<Near>>::new();
    let push = |open: &mut BinaryHeap<_>, i: usize, n: Near| open.push((order(&n), i));
    for &(id, z, way) in seeds.iter().filter(|s| !fixed(&nodes[s.0])) {
        push(
            &mut open,
            id,
            Near {
                way: millimetres(way),
                z,
                from: id,
            },
        );
    }
    for &(id, z) in joints {
        push(
            &mut open,
            id,
            Near {
                way: 0,
                z,
                from: id,
            },
        );
    }
    while let Some(((way, z, from), i)) = open.pop() {
        let at = Near {
            way: way.0,
            z: z.0.0,
            from,
        };
        let start = at.way == 0 && at.from == i;
        if !start && fixed(&nodes[i]) {
            continue;
        }
        let near = found.entry(i).or_default();
        // no way goes on through another such place
        if near.len() == 2 || near.iter().any(|n| n.from == from || n.way == 0) {
            continue;
        }
        near.push(at);
        for &(j, k, e) in &nodes[i].edges {
            let l = &lines[k];
            let way = at.way + millimetres(len(l.pts[e], l.pts[e + 1]));
            if l.light && !l.steps && l.edges[e].cat == DECK && way <= millimetres(SHORT_M) {
                push(&mut open, j, Near { way, ..at });
            }
        }
    }
    found
}
/// A height in its order.
#[derive(PartialEq)]
struct Height(f64);
impl Eq for Height {}
impl PartialOrd for Height {
    fn partial_cmp(&self, b: &Self) -> Option<Cmp> {
        Some(self.cmp(b))
    }
}
impl Ord for Height {
    fn cmp(&self, b: &Self) -> Cmp {
        self.0.total_cmp(&b.0)
    }
}

// ------------------------------------------------------------ levels that only order the drawing

/// The longest stretch whose level may only say that it is drawn over what it joins.
const SHORT_M: f64 = 30.;

/// Gives a short stretch on a bridge that joins lower stretches on both sides, a deck among them,
/// and that crosses nothing, the level and height of that deck: a stair or a link is drawn over its
/// bridge and does not rise above it. `over` holds the line and edge of every deck that crosses
/// over another line. Returns how many such stretches there are.
pub(super) fn lower_what_only_joins(
    lines: &mut [Segment],
    nodes: usize,
    over: &std::collections::HashSet<(usize, usize)>,
) -> usize {
    // the short runs of deck edges of one level
    struct Run {
        line: usize,
        edges: std::ops::Range<usize>,
        level: i32,
        length: f64,
    }
    let mut runs: Vec<Run> = vec![];
    for (k, l) in lines.iter().enumerate() {
        let mut i = 0;
        while i < l.edges.len() {
            let e = l.edges[i];
            let end = (i..l.edges.len())
                .find(|&j| !l.edges[j].runs_with(&e) || l.edges[j].alone != e.alone)
                .unwrap_or(l.edges.len());
            if e.cat == DECK && !e.alone && e.level > 1 {
                let length: f64 = (i..end).map(|j| len(l.pts[j], l.pts[j + 1])).sum();
                if length < SHORT_M {
                    runs.push(Run {
                        line: k,
                        edges: i..end,
                        level: e.level,
                        length,
                    });
                }
            }
            i = end;
        }
    }
    if runs.is_empty() {
        return 0;
    }
    // the runs that hang together, by the nodes they touch
    let mut at: Vec<u32> = vec![u32::MAX; nodes];
    let mut parent: Vec<usize> = (0..runs.len()).collect();
    // two short ones of different levels that meet stay as they are
    let mut mixed = vec![];
    for (r, run) in runs.iter().enumerate() {
        for &id in &lines[run.line].ids[run.edges.start..=run.edges.end] {
            let first = at[id];
            if first == u32::MAX {
                at[id] = r as u32;
            } else if runs[first as usize].level == run.level {
                let (a, b) = (root(&mut parent, first as usize), root(&mut parent, r));
                parent[a.max(b)] = a.min(b);
            } else {
                mixed.extend([first as usize, r]);
            }
        }
    }
    let group: Vec<usize> = (0..runs.len()).map(|r| root(&mut parent, r)).collect();
    #[derive(Default)]
    struct Group {
        length: f64,
        kept: bool,
        joins: BTreeSet<usize>,
        /// the highest deck it joins
        deck: Option<(i32, f64)>,
    }
    let mut groups: BTreeMap<usize, Group> = BTreeMap::new();
    for r in mixed {
        groups.entry(group[r]).or_default().kept = true;
    }
    let mut own = std::collections::HashSet::new();
    for (r, run) in runs.iter().enumerate() {
        let g = groups.entry(group[r]).or_default();
        g.length += run.length;
        for i in run.edges.clone() {
            own.insert((run.line, i));
            g.kept |= over.contains(&(run.line, i));
        }
    }
    for (k, l) in lines.iter().enumerate() {
        for (i, e) in l.edges.iter().enumerate() {
            if own.contains(&(k, i)) {
                continue;
            }
            for &id in &l.ids[i..=i + 1] {
                let Some(run) = runs.get(at[id] as usize) else {
                    continue;
                };
                let g = groups.entry(group[at[id] as usize]).or_default();
                g.joins.insert(id);
                g.kept |= e.level >= run.level;
                if e.cat == DECK && !e.alone && g.deck.is_none_or(|d| e.target > d.1) {
                    g.deck = Some((e.level, e.target));
                }
            }
        }
    }
    let mut lowered = 0;
    for (r, run) in runs.iter().enumerate() {
        let g = &groups[&group[r]];
        if g.kept || g.length >= SHORT_M || g.joins.len() < 2 {
            continue;
        }
        if let Some((level, target)) = g.deck {
            for e in &mut lines[run.line].edges[run.edges.clone()] {
                (e.level, e.target) = (level, target);
            }
            lowered += 1;
        }
    }
    lowered
}

#[cfg(test)]
mod tests;
