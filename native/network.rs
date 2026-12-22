//! Solve heights on uncut segments. Graph node identity comes from connectors.
use super::*;
use geometry::{dense, distance};
use std::cmp::Ordering as Cmp;
use std::collections::BinaryHeap;

#[derive(Clone, Copy, Default, PartialEq)]
struct Edge {
    cat: u8,
    level: i32,
    target: f64,
}
const GROUND: u8 = 0;
const OPEN: u8 = 1;
const DECK: u8 = 2;
const TUNNEL: u8 = 3;
pub struct Segment {
    row: Row,
    pts: Vec<P>,
    edges: Vec<Edge>,
    grade: f64,
    inserted: usize,
    placed: usize,
    light: bool,
    steps: bool,
    connectors: Vec<(usize, u64)>,
    /// per connector, its distance from its vertex along the line
    offsets: Vec<f64>,
    ids: Vec<usize>,
    clearance: f64,
    thickness: f64,
    humps: Vec<(usize, f64)>,
    facts: report::SegmentFacts,
}
fn setting(s: &Value, k: &str) -> f64 {
    s["heights"][k].as_f64().unwrap_or_default()
}
fn cumulative(pts: &[P], metric: fn(P, P) -> f64) -> Vec<f64> {
    let mut out = vec![0.; pts.len()];
    for i in 1..pts.len() {
        out[i] = out[i - 1] + metric(pts[i - 1], pts[i]);
    }
    out
}
// A distance along a line rounded to six decimals, as Python's `round(x, 6)` rounds it.
fn round6(x: f64) -> f64 {
    format!("{x:.6}").parse().unwrap_or(x)
}
fn nearest(a: &[f64], v: f64) -> usize {
    let i = a.partition_point(|&x| x < v).min(a.len() - 1);
    if i > 0 && v - a[i - 1] <= a[i] - v {
        i - 1
    } else {
        i
    }
}
fn insert(
    pts: &[P],
    along: &[f64],
    mut positions: Vec<f64>,
    tol: f64,
) -> (Vec<P>, Vec<f64>, Vec<usize>) {
    // The distance of each added vertex is rounded to six decimals.
    for x in &mut positions {
        *x = round6(*x);
    }
    positions.sort_by(f64::total_cmp);
    let mut pos = positions.into_iter().peekable();
    let mut a = vec![];
    let mut d = vec![];
    let mut ids = vec![];
    for (i, &p) in pts.iter().enumerate() {
        while let Some(x) = pos.next_if(|&x| x <= along[i]) {
            if i > 0 && x - d[d.len() - 1] > tol && along[i] - x > tol {
                a.push(lerp(
                    pts[i - 1],
                    p,
                    (x - along[i - 1]) / (along[i] - along[i - 1]),
                ));
                d.push(x);
            }
        }
        ids.push(a.len());
        a.push(p);
        d.push(along[i]);
    }
    (a, d, ids)
}
pub struct Attributes<'a> {
    pub subtype: &'a str,
    pub class: &'a str,
    pub subclass: &'a str,
    pub flags: &'a str,
    pub levels: &'a str,
    pub widths: &'a str,
    pub connectors: &'a str,
    pub access: &'a str,
}

type SpanRule = (i32, i32, f64, f64);

/// The entries of a JSON column, its text parsed once.
struct Rules {
    entries: Vec<Value>,
    /// Whether the text is neither empty, `null` nor a list.
    malformed: bool,
}

impl Rules {
    fn parse(text: &str) -> Self {
        let value = if text.is_empty() {
            Ok(Value::Null)
        } else {
            serde_json::from_str(text)
        };
        let (entries, malformed) = match value {
            Ok(Value::Array(entries)) => (entries, false),
            Ok(Value::Null) => (vec![], false),
            _ => (vec![], true),
        };
        Self { entries, malformed }
    }
}

fn entries(rules: &Rules) -> impl Iterator<Item = (&Value, f64, f64)> {
    rules.entries.iter().filter_map(|entry| {
        // A stretch that is not a pair of numbers drops the rule.
        let [a, b] = match &entry["between"] {
            Value::Null => [0., 1.],
            Value::Array(v) if v.len() == 2 => [v[0].as_f64()?, v[1].as_f64()?],
            _ => return None,
        };
        (a >= 0. && b <= 1. && b > a).then_some((entry, a, b))
    })
}

// A link is marked where the subclass is not given and any flag entry lists
// `is_link`, whatever its stretch.
fn has_link(flags: &Rules) -> bool {
    flags.entries.iter().any(|e| {
        e["values"]
            .as_array()
            .is_some_and(|v| v.iter().any(|f| f == "is_link"))
    })
}

/// The rules of a segment that cannot become spans: malformed, and with a range of no
/// length.
fn rule_counts(flags: &Rules, levels: &Rules, widths: &Rules) -> (usize, usize) {
    // a text that is no list counts as one malformed rule, so does an entry that is no object
    let mut malformed = 0;
    for rules in [flags, levels, widths] {
        malformed += usize::from(rules.malformed);
        malformed += rules.entries.iter().filter(|e| !e.is_object()).count();
    }
    let mut empty = 0;
    // a rule's range: 0 usable, 1 malformed, 2 of no length
    let between = |e: &serde_json::Map<String, Value>| match e.get("between") {
        None | Some(Value::Null) => 0,
        Some(Value::Array(v)) if v.len() == 2 && v.iter().all(Value::is_number) => {
            let (a, b) = (v[0].as_f64().unwrap(), v[1].as_f64().unwrap());
            if !(0. <= a && a <= b && b <= 1.) {
                1
            } else if a == b {
                2
            } else {
                0
            }
        }
        _ => 1,
    };
    let mut count = |found: u8| match found {
        1 => malformed += 1,
        2 => empty += 1,
        _ => (),
    };
    for e in flags.entries.iter().filter_map(Value::as_object) {
        let Some(Value::Array(values)) = e.get("values") else {
            count(1);
            continue;
        };
        let spans = values.iter().any(|v| {
            matches!(
                v.as_str(),
                Some("is_bridge" | "is_tunnel" | "is_indoor" | "is_covered")
            )
        });
        if spans {
            count(between(e));
        }
    }
    for (level, rules) in [(true, levels), (false, widths)] {
        for e in rules.entries.iter().filter_map(Value::as_object) {
            match e.get("value") {
                Some(Value::Number(n)) => {
                    let v = n.as_f64().unwrap_or(f64::NAN);
                    if level && v.fract() != 0. {
                        count(1);
                        continue;
                    }
                    count(between(e));
                }
                _ => count(1),
            }
        }
    }
    (malformed, empty)
}

fn span_rules(flags: &Rules, levels: &Rules, widths: &Rules) -> Vec<SpanRule> {
    let mut rules = Vec::new();
    for (entry, a, b) in entries(flags) {
        let Some(flags) = entry["values"].as_array() else {
            continue;
        };
        for flag in flags {
            let kind = match flag.as_str().unwrap_or("") {
                "is_bridge" => 1,
                "is_tunnel" => 2,
                "is_indoor" => 5,
                "is_covered" => 6,
                _ => continue,
            };
            rules.push((kind, 0, a, b));
        }
    }
    for (entry, a, b) in entries(levels) {
        if let Some(v) = entry["value"].as_f64()
            && v.fract() == 0.
        {
            rules.push((3, v as i32, a, b));
        }
    }
    for (entry, a, b) in entries(widths) {
        if let Some(v) = entry["value"].as_f64() {
            rules.push((4, (v * 10.).round() as i32, a, b));
        }
    }
    rules
}

fn one_way(access: &Rules) -> bool {
    entries(access).any(|(e, _, _)| {
        let w = &e["when"];
        e["access_type"] == "denied"
            && e["between"].is_null()
            && w["heading"] == "backward"
            && ["mode", "vehicle", "during", "using", "recognized"]
                .iter()
                .all(|&k| w[k].is_null())
    })
}

/// The connectors of a segment, each at its nearest vertex with its key, and per connector
/// its distance in metres from that vertex along the line.
fn connectors(rules: &Rules, distances: &[f64], total: f64) -> (Vec<(usize, u64)>, Vec<f64>) {
    // Keep the segment's compact pairs separate from the temporary JSON buffer.
    let fields = entries(rules);
    let mut nodes = Vec::with_capacity(fields.size_hint().1.unwrap_or_default());
    let mut offsets = Vec::with_capacity(nodes.capacity());
    for (entry, _, _) in fields {
        if let (Some(id), Some(at)) = (entry["connector_id"].as_str(), entry["at"].as_f64()) {
            let vertex = nearest(distances, at * total);
            nodes.push((vertex, key(id)));
            offsets.push((distances[vertex] - at.clamp(0., 1.) * total).abs());
        }
    }
    (nodes, offsets)
}

fn place_spans(
    raw: &[P],
    pts: &mut Vec<P>,
    unit: f64,
    rules: Vec<SpanRule>,
    road: &mut Road,
) -> (usize, usize, usize) {
    if rules.is_empty() {
        return (0, 0, 0);
    }
    let d = cumulative(raw, distance);
    let total = *d.last().unwrap();
    // Snap in projected metres, preferring the edge's first endpoint
    // when a boundary lies within one unit of both vertices.
    let mut fractions = rules.iter().flat_map(|r| [r.2, r.3]).collect::<Vec<_>>();
    fractions.sort_by(f64::total_cmp);
    fractions.dedup();
    let mut new = vec![];
    let mut found = HashMap::new();
    let mut cursor = 0;
    for f in fractions {
        let distance = f * total;
        let i = d
            .partition_point(|&x| x <= distance)
            .saturating_sub(1)
            .min(d.len() - 2);
        while cursor <= i {
            new.push(pts[cursor]);
            cursor += 1;
        }
        let t = if d[i + 1] > d[i] {
            (distance - d[i]) / (d[i + 1] - d[i])
        } else {
            0.
        };
        let point = lerp(pts[i], pts[i + 1], t);
        let index = if f == 0. {
            0
        } else if f == 1. {
            new.len()
        } else if len(point, pts[i]) <= unit {
            new.len() - 1
        } else if len(point, pts[i + 1]) <= unit {
            new.len()
        } else {
            if len(point, *new.last().unwrap()) > unit {
                new.push(point);
            }
            new.len() - 1
        };
        found.insert(f.to_bits(), index);
    }
    new.extend_from_slice(&pts[cursor..]);
    let inserted = new.len() - pts.len();
    // The endpoints exist independently of any rule.
    let placed = found
        .keys()
        .filter(|&&bits| {
            let x = f64::from_bits(bits);
            x > 0. && x < 1.
        })
        .count()
        - inserted;
    *pts = new;
    let mut empty = 0;
    for (kind, v, a, b) in rules {
        let i = found[&a.to_bits()];
        let j = found[&b.to_bits()];
        if i < j {
            road.spans.extend([kind, v, i as i32, j as i32]);
        } else {
            empty += 1;
        }
    }

    (inserted, placed, empty)
}

fn road_edges(road: &Road, s: &Value, count: usize) -> Vec<Edge> {
    let h = |k| setting(s, k);
    let mut edges = vec![Edge::default(); count];
    for r in road.spans.as_chunks::<4>().0 {
        for e in &mut edges[r[2] as usize..r[3] as usize] {
            match r[0] {
                1 => e.cat |= 1,
                2 | 5 | 6 => e.cat |= 2,
                3 if r[1].unsigned_abs() > e.level.unsigned_abs() => e.level = r[1],
                _ => (),
            }
        }
    }
    for e in &mut edges {
        let l = e.level as f64;
        (e.cat, e.target) = if l < 0. && e.cat & 2 != 0 {
            (TUNNEL, l * h("tunnel_depth_per_level_m"))
        } else if e.cat & 1 != 0 || l > 0. {
            (
                DECK,
                if l > 0. {
                    l * h("height_per_level_m")
                } else {
                    h("low_bridge_m")
                },
            )
        } else if l < 0. {
            (OPEN, l * h("open_depth_per_level_m"))
        } else {
            (GROUND, 0.)
        };
    }

    edges
}

pub fn parse(mut row: Row, raw: &[P], g: &Grid, s: &Value, fields: &Attributes) -> Option<Segment> {
    let sub = fields.subtype;
    let rail = sub == "rail";
    if !rail && sub != "road" {
        return None;
    }
    row.kind = if rail { 2 } else { 1 };
    let group = if rail { "rail" } else { "roads" };
    let c = index(group, fields.class);
    if let Some(classes) =
        s["segments"][if rail { "rail_classes" } else { "road_classes" }].as_array()
        && !classes.contains(&CLASSES[group][c as usize])
    {
        return None;
    }
    let mut road = Road {
        class: c,
        subclass: index("subclass", fields.subclass),
        ..Road::default()
    };

    road.oneway = !rail && one_way(&Rules::parse(fields.access));
    let flags = Rules::parse(fields.flags);
    let levels = Rules::parse(fields.levels);
    let widths = Rules::parse(fields.widths);
    let link = !rail && fields.subclass.is_empty() && has_link(&flags);
    if link {
        road.subclass = 1;
    }
    let rules = span_rules(&flags, &levels, &widths);
    let raw = dense(raw);
    if raw.len() < 2 {
        return None;
    }
    let mut pts = raw.iter().map(|&p| g.forward(p)).collect::<Vec<_>>();

    let (inserted, placed, no_length) = place_spans(&raw, &mut pts, g.unit, rules, &mut road);
    let (malformed, rules_no_length) = rule_counts(&flags, &levels, &widths);
    let mut span_kinds = [0u32; 6];
    for sp in road.spans.as_chunks::<4>().0 {
        span_kinds[sp[0] as usize - 1] += 1;
    }
    let class_name = CLASSES[group][c as usize].as_str().unwrap_or("unknown");
    let facts = report::SegmentFacts {
        span_kinds,
        spans_no_length: no_length,
        malformed,
        rules_no_length,
        outside_table: c == 0 && !fields.class.is_empty() && fields.class != class_name,
        subclass_from: if !fields.subclass.is_empty() {
            let known = CLASSES["subclass"]
                .as_array()
                .is_some_and(|v| v.iter().any(|x| x == fields.subclass));
            if known {
                "subclass"
            } else {
                "outside the table"
            }
        } else if link {
            "is_link flag"
        } else {
            "none"
        },
    };
    let d = cumulative(&pts, len);
    let total = *d.last().unwrap();
    if total == 0. {
        return None;
    }

    let (connectors, offsets) = connectors(&Rules::parse(fields.connectors), &d, total);
    let edges = road_edges(&road, s, pts.len() - 1);
    let h = |k| setting(s, k);
    let steps = !rail && c == 12;
    let class_light = !rail && matches!(c, 11..=13 | 15);
    let thickness = h(if class_light {
        "light_deck_thickness_m"
    } else {
        "deck_thickness_m"
    });
    // The height rules count a line as light by its deck: thinner than `deck_thickness_m`.
    let light = thickness < h("deck_thickness_m");
    let grade = h(if rail {
        "grade_rail"
    } else {
        match c {
            1 if road.subclass == 1 => "grade_motorway_link",
            1 => "grade_motorway",
            2 | 3 => "grade_trunk_primary",
            12 => "grade_steps",
            _ if class_light => "grade_light",
            _ => "grade_road",
        }
    });
    row.road = Some(Box::new(road));
    Some(Segment {
        row,
        pts,
        edges,
        grade,
        inserted,
        placed,
        light,
        steps,
        connectors,
        offsets,
        ids: vec![],
        humps: vec![],
        facts,
        clearance: h(if rail {
            "clearance_rail_m"
        } else if class_light {
            "clearance_light_m"
        } else {
            "clearance_road_m"
        }),
        thickness,
    })
}
fn remap(l: &mut Segment, ids: &[usize]) {
    for s in l.row.road.as_mut().unwrap().spans.as_chunks_mut::<4>().0 {
        for v in &mut s[2..] {
            *v = ids[*v as usize] as i32;
        }
    }
    for (i, _) in &mut l.connectors {
        *i = ids[*i];
    }
}
fn root(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}
fn connect(lines: &mut [Segment]) -> usize {
    let n = lines.iter().map(|l| l.pts.len()).sum::<usize>();
    let mut parent: Vec<_> = (0..n).collect();
    let mut map = HashMap::new();
    let mut offset = 0;
    for l in lines.iter_mut() {
        l.ids = (offset..offset + l.pts.len()).collect();
        for &(i, key) in &l.connectors {
            if let Some(j) = map.insert(key, i + offset) {
                let a = root(&mut parent, i + offset);
                let b = root(&mut parent, j);
                parent[a.max(b)] = a.min(b);
            }
        }
        offset += l.pts.len();
    }
    let mut count = 0;
    for i in 0..n {
        parent[i] = if parent[i] == i {
            count += 1;
            count - 1
        } else {
            parent[parent[i]]
        };
    }
    for l in lines {
        for id in &mut l.ids {
            *id = parent[*id];
        }
    }
    count
}

#[derive(Default)]
struct Node {
    edges: Vec<(usize, usize, usize)>, // neighbour, segment, edge
    through: bool,
    heavy: bool,
    ground: bool,
    decks: usize,
    pinned: bool,
    deck: bool,
    z: f64,
    raise: f64,
}
fn pins(lines: &[Segment], nodes: &mut [Node], s: &Value) {
    for (j, l) in lines.iter().enumerate() {
        for (i, e) in l.edges.iter().enumerate() {
            let [a, b] = [l.ids[i], l.ids[i + 1]];
            nodes[a].edges.push((b, j, i));
            nodes[b].edges.push((a, j, i));
            if i > 0 && e.cat == l.edges[i - 1].cat {
                nodes[a].ground |= e.cat == GROUND;
                if e.cat == DECK && !l.steps {
                    nodes[a].through = true;
                    nodes[a].heavy |= !l.light;
                }
            }
        }
        for &(i, h) in &l.humps {
            let v = &mut nodes[l.ids[i]];
            v.raise = v.raise.max(h);
        }
    }
    for n in nodes {
        let mut cats = [0; 4];
        let mut light = 0;
        let mut hg = 0;
        let mut heavy = false;
        let (mut top, mut deck, mut low) = (0f64, 0f64, f64::INFINITY);
        for &(_, j, i) in &n.edges {
            let l = &lines[j];
            let e = l.edges[i];
            low = low.min(e.target);
            heavy |= !l.light;
            if e.cat == DECK {
                n.decks += 1;
            }
            let cat = if e.cat == DECK && l.steps {
                GROUND
            } else {
                e.cat
            };
            cats[cat as usize] += 1;
            if cat == DECK {
                top = top.max(e.target);
                if l.light {
                    light += 1
                } else {
                    deck = deck.max(e.target)
                }
            }
            if cat <= OPEN && !l.light {
                hg += 1;
            }
        }
        let [g, o, d, t] = cats;
        let degree = g + o + d + t;
        let lands = !n.through
            && (((d == 1 && light == 0 || t > 0 && d == 0) && hg >= 2)
                || light > 0 && light == d && hg >= 1
                || n.ground && (d > 0 || t > 0));
        let portal = t > 0 && degree > t && !lands && !n.through && light == 0;
        let zero = lands || o > 0 && g > 0 && d + t == 0 || degree >= 3 && g == degree;
        n.pinned =
            portal || zero || d > 0 && light > 0 && !n.heavy || !heavy && n.decks == 0 && t == 0;
        n.deck = d > 0 && !n.pinned;
        n.z = if zero {
            0.
        } else if portal {
            -setting(s, "portal_depth_m")
        } else if d > 0 {
            n.raise.max(if n.heavy { deck } else { top })
        } else {
            low
        };
    }
}
#[derive(PartialEq)]
struct Step(f64, usize);
impl Eq for Step {}
impl PartialOrd for Step {
    fn partial_cmp(&self, b: &Self) -> Option<Cmp> {
        Some(self.cmp(b))
    }
}
impl Ord for Step {
    fn cmp(&self, b: &Self) -> Cmp {
        self.0.total_cmp(&b.0).then_with(|| b.1.cmp(&self.1))
    }
}
fn bound(nodes: &[Node], lines: &[Segment], limit: f64, heavy: bool, sign: f64) -> Vec<(f64, f64)> {
    let mut best = vec![(f64::NEG_INFINITY, 0.); nodes.len()];
    let mut heap = BinaryHeap::new();
    for (i, n) in nodes.iter().enumerate() {
        if (n.pinned || n.deck && sign > 0.) && n.edges.iter().any(|&(j, _, _)| !nodes[j].pinned) {
            best[i] = (n.z * sign, 0.);
            heap.push(Step(n.z * sign, i));
        }
    }
    while let Some(Step(v, i)) = heap.pop() {
        if v < best[i].0 {
            continue;
        }
        for &(j, k, e) in &nodes[i].edges {
            let l = &lines[k];
            if nodes[j].pinned
                || heavy
                    && (l.light
                        || l.edges[e].cat != DECK && (nodes[i].decks >= 2 || nodes[j].decks >= 2))
            {
                continue;
            }
            let cost = l.grade * len(l.pts[e], l.pts[e + 1]);
            let used = best[i].1 + cost;
            if used <= limit && v - cost > best[j].0 {
                best[j] = (v - cost, used);
                heap.push(Step(v - cost, j));
            }
        }
    }
    best
}
/// The nodes whose ramp does not fit, counted in the solver's second pass: of the nodes not
/// pinned, those whose largest lower bound lies above their smallest upper bound, the bounds
/// running only over the nodes a height other than 0 reaches and from the pins next to them.
/// It counts and moves no height.
fn clashes(nodes: &[Node], lines: &[Segment], limit: f64) -> usize {
    use std::cmp::Reverse;
    let n = nodes.len();
    let cost = |k: usize, e: usize| lines[k].grade * len(lines[k].pts[e], lines[k].pts[e + 1]);
    // the edges a pass runs over: in the deck pass those of roads and rail only, and none
    // but deck edges at a node where a deck runs on
    let keep = |i: usize, j: usize, k: usize, e: usize, heavy: bool| {
        !heavy
            || !(lines[k].light
                || lines[k].edges[e].cat != DECK && (nodes[i].decks >= 2 || nodes[j].decks >= 2))
    };
    // the nodes a height other than 0 reaches within the budget it gives
    let active = |pinned: &[bool], value: &[f64], heavy: bool| -> Vec<bool> {
        let mut left = vec![f64::NEG_INFINITY; n];
        let mut heap = BinaryHeap::new();
        for i in 0..n {
            if value[i].abs() > 1e-9 {
                let budget = (value[i].abs() + 1.).min(limit);
                left[i] = budget;
                heap.push((Step(budget, i), ()));
            }
        }
        while let Some((Step(budget, i), ())) = heap.pop() {
            if budget < left[i] {
                continue;
            }
            if pinned[i] && value[i].abs() <= 1e-9 {
                continue;
            }
            for &(j, k, e) in &nodes[i].edges {
                if !keep(i, j, k, e, heavy) {
                    continue;
                }
                let rest = budget - cost(k, e);
                if rest > left[j] && rest > 0. {
                    left[j] = rest;
                    heap.push((Step(rest, j), ()));
                }
            }
        }
        left.iter().map(|v| v.is_finite()).collect()
    };
    // per node the source's value and the path's allowance of its bound, None where none
    let bound = |pinned: &[bool],
                 value: &[f64],
                 source: &[bool],
                 heavy: bool,
                 sign: f64|
     -> Vec<Option<(f64, f64)>> {
        #[derive(PartialEq)]
        struct Key(f64, usize, f64, f64);
        impl Eq for Key {}
        impl PartialOrd for Key {
            fn partial_cmp(&self, b: &Self) -> Option<Cmp> {
                Some(self.cmp(b))
            }
        }
        impl Ord for Key {
            fn cmp(&self, b: &Self) -> Cmp {
                self.0
                    .total_cmp(&b.0)
                    .then(self.1.cmp(&b.1))
                    .then(self.2.total_cmp(&b.2))
                    .then(self.3.total_cmp(&b.3))
            }
        }
        let active = active(pinned, value, heavy);
        let next_to_active: Vec<bool> = (0..n)
            .map(|i| {
                nodes[i]
                    .edges
                    .iter()
                    .any(|&(j, k, e)| keep(i, j, k, e, heavy) && active[j])
            })
            .collect();
        let mut best = vec![f64::INFINITY; n];
        let mut found = vec![None; n];
        let mut heap = BinaryHeap::new();
        for i in 0..n {
            let start = if sign > 0. { source[i] } else { pinned[i] };
            if start && (active[i] || next_to_active[i]) {
                heap.push(Reverse(Key(-sign * value[i], i, value[i], 0.)));
            }
        }
        while let Some(Reverse(Key(key, i, src, used))) = heap.pop() {
            if !pinned[i] {
                if key >= best[i] {
                    continue;
                }
                best[i] = key;
                found[i] = Some((src, used));
            }
            for &(j, k, e) in &nodes[i].edges {
                if !keep(i, j, k, e, heavy) || pinned[j] || !active[j] {
                    continue;
                }
                let c = cost(k, e);
                if key + c < best[j] && used + c <= limit {
                    heap.push(Reverse(Key(key + c, j, src, used + c)));
                }
            }
        }
        found
    };
    let low_of = |b: Option<(f64, f64)>| b.map_or(f64::NEG_INFINITY, |(s, u)| s - u);
    let high_of = |b: Option<(f64, f64)>| b.map_or(f64::INFINITY, |(s, u)| s + u);
    // the deck pass: the decks between their bounds over roads and rail
    let pinned: Vec<bool> = nodes.iter().map(|v| v.pinned).collect();
    let deck: Vec<bool> = nodes.iter().map(|v| v.deck).collect();
    let mut value: Vec<f64> = nodes.iter().map(|v| v.z).collect();
    let source: Vec<bool> = (0..n).map(|i| pinned[i] || deck[i]).collect();
    let low = bound(&pinned, &value, &source, true, 1.);
    let high = bound(&pinned, &value, &source, true, -1.);
    for i in 0..n {
        if deck[i] {
            value[i] = high_of(high[i]).min(value[i].max(low_of(low[i])));
        }
    }
    // the second pass, the decks pinned
    let pinned = source;
    let low = bound(&pinned, &value, &pinned, false, 1.);
    let high = bound(&pinned, &value, &pinned, false, -1.);
    (0..n)
        .filter(|&i| !pinned[i] && low_of(low[i]) > high_of(high[i]))
        .count()
}

pub fn bake(
    mut lines: Vec<Segment>,
    g: &Grid,
    s: &Value,
    tiles: &mut Tiles,
    stats: &mut report::Chunk,
) -> Result<()> {
    for l in &lines {
        check_range(l.pts.iter().copied(), g.unit.recip())?;
    }
    lines.sort_unstable_by(|a, b| a.row.id.cmp(&b.row.id));
    // the height figures of the chunk's network
    let mut counts = BTreeMap::<&'static str, usize>::new();
    let mut found = vec![];
    if lines.is_empty() {
        stats.heights = Some(counts);
        stats.joined = (s["segments"]["graph"] == true).then_some(0);
        return Ok(());
    }
    let mut count = connect(&mut lines);
    if crossings(&mut lines, &mut counts, &mut found)? {
        count = connect(&mut lines);
    }
    let mut nodes: Vec<_> = (0..count).map(|_| Node::default()).collect();
    pins(&lines, &mut nodes, s);
    let reach = setting(s, "reach_m");
    let limit = reach
        * s["heights"]
            .as_object()
            .unwrap()
            .iter()
            .filter(|(k, _)| k.starts_with("grade_"))
            .filter_map(|(_, v)| v.as_f64())
            .fold(f64::INFINITY, f64::min);
    let clash = clashes(&nodes, &lines, limit);
    for heavy in [true, false] {
        if heavy && !nodes.iter().any(|n| n.deck) {
            continue;
        }
        let lo = bound(&nodes, &lines, limit, heavy, 1.);
        let hi = bound(&nodes, &lines, limit, heavy, -1.);
        for (i, n) in nodes.iter_mut().enumerate() {
            if n.pinned || heavy && !n.deck {
                continue;
            }
            let (a, x) = lo[i];
            let (b, y) = hi[i];
            n.z = if !heavy && a > -b {
                let w = if x + y > 0. { y / (x + y) } else { 0.5 };
                (a + x) * w - (b + y) * (1. - w)
            } else {
                n.z.max(a).min(-b)
            };
            if heavy {
                n.pinned = true;
                n.deck = false;
            }
        }
    }
    let graph = s["segments"]["graph"] == true;
    let mut keys = HashMap::new();
    if graph {
        for l in &lines {
            for &(i, k) in &l.connectors {
                let v = keys.entry(l.ids[i]).or_insert(k);
                *v = (*v).min(k);
            }
        }
        // the connectors a line holds on one vertex joined
        let mut parent = HashMap::<u64, u64>::new();
        fn find(parent: &mut HashMap<u64, u64>, mut a: u64) -> u64 {
            while let Some(&p) = parent.get(&a)
                && p != a
            {
                a = p;
            }
            a
        }
        let mut joined = 0;
        for l in &lines {
            let mut at = HashMap::<usize, u64>::new();
            for &(i, k) in &l.connectors {
                let first = *at.entry(i).or_insert(k);
                if first == k {
                    continue;
                }
                let (ra, rb) = (find(&mut parent, first), find(&mut parent, k));
                if ra != rb {
                    parent.insert(ra.max(rb), ra.min(rb));
                    joined += 1;
                }
            }
        }
        stats.joined = Some(joined);
    }
    counts.insert("nodes where a ramp did not fit", clash);
    // every line's heights with the ends of its ramps inserted
    let profiles: Vec<(Vec<P>, Vec<f64>, Vec<usize>)> = lines
        .iter()
        .map(|l| {
            let mut z = vec![];
            for (i, &id) in l.ids.iter().enumerate() {
                let n = &nodes[id];
                let flat = l.light
                    && !l.steps
                    && (i == 0 || l.edges[i - 1].cat == GROUND)
                    && (i == l.edges.len() || l.edges[i].cat == GROUND)
                    && (n.decks == 0 || i > 0 && i < l.edges.len() && n.through);
                z.push(if flat { 0. } else { n.z });
            }
            let moving = z.iter().any(|v| v.abs() > 1e-9);
            let mut pts = vec![l.pts[0]];
            let mut heights = vec![z[0]];
            let mut ids = vec![0];
            let at = cumulative(&l.pts, len);
            for (i, e) in l.edges.iter().enumerate() {
                let a = l.pts[i];
                let b = l.pts[i + 1];
                let d = at[i + 1] - at[i];
                let left = (z[i] - e.target).abs() / l.grade;
                let right = (z[i + 1] - e.target).abs() / l.grade;
                if moving && e.cat != TUNNEL && left + right < d - 0.05 {
                    // Knees at distances along the line rounded to six decimals.
                    for x in [at[i] + left, at[i + 1] - right].map(round6) {
                        if x - at[i] > 0.05 && at[i + 1] - x > 0.05 {
                            pts.push(lerp(a, b, (x - at[i]) / d));
                            heights.push(e.target);
                        }
                    }
                }
                ids.push(pts.len());
                pts.push(b);
                heights.push(z[i + 1]);
            }
            (pts, heights, ids)
        })
        .collect();
    let ramps: usize = lines
        .iter()
        .zip(&profiles)
        .map(|(l, p)| p.0.len() - l.pts.len())
        .sum();
    if ramps > 0 {
        counts.insert("ramp ends inserted", ramps);
    }
    // the height between a deck and the line below it at their crossing, checked on the
    // written lines
    let height_at = |line: usize, s: f64| {
        let (pts, z, _) = &profiles[line];
        let along = cumulative(pts, len);
        let last = along.len() - 1;
        if s <= along[0] {
            return z[0];
        }
        if s >= along[last] {
            return z[last];
        }
        let j = along.partition_point(|&x| x <= s) - 1;
        let slope = (z[j + 1] - z[j]) / (along[j + 1] - along[j]);
        slope * (s - along[j]) + z[j]
    };
    let short = found
        .iter()
        .filter(|c| height_at(c.upper, c.upper_s) - height_at(c.lower, c.lower_s) < c.need - 0.05)
        .count();
    counts.insert("clearances short", short);
    stats.heights = Some(counts);
    let [min, max] = bounds(tiles.keys().copied());
    let ext = g.extent(min, max, 1.);
    let mut borders = HashMap::new();
    for (mut l, (pts, heights, ids)) in lines.into_iter().zip(profiles) {
        if (0..2)
            .any(|k| l.pts.iter().all(|p| p[k] < ext[k]) || l.pts.iter().all(|p| p[k] > ext[k + 2]))
        {
            continue;
        }
        let mut shared = 0;
        if graph {
            let road = l.row.road.as_mut().unwrap();
            for &(i, _) in &l.connectors {
                let k = keys[&l.ids[i]];
                let p = quant(l.pts[i], g.unit.recip());
                if p.iter().any(|v| v % g.n == 0) {
                    ensure!(
                        borders.insert(p, k).is_none_or(|old| old == k),
                        "two connectors on tile boundary {p:?}"
                    );
                }
                road.nodes.push((ids[i], k));
            }
            road.nodes.sort_unstable();
            // a node reference dropped because another node holds its vertex
            shared = road
                .nodes
                .windows(2)
                .filter(|w| w[0].0 == w[1].0 && w[0].1 != w[1].1)
                .count();
            road.nodes.dedup_by_key(|x| x.0);
        }
        remap(&mut l, &ids);
        let tolerance = num(&s["tolerance_m"]["segments"])?;
        let added = if graph {
            lines::vertices_added_for_nodes(&l.row, &pts, &heights, tolerance, reach)
        } else {
            0
        };
        let (along, kept) = lines::finish(&mut l.row, &pts, &heights, g, tolerance, reach);
        if !along.is_empty() {
            let mut summary = report::Segment::measure(&l.row, &kept, &heights, g.unit, l.grade);
            summary.inserted = l.inserted;
            summary.placed = l.placed;
            summary.facts = std::mem::take(&mut l.facts);
            if graph {
                summary.graph = Some(report::SegmentGraph {
                    added,
                    shared,
                    offsets: std::mem::take(&mut l.offsets),
                });
            }
            if lines::cut(tiles, g, l.row, &along) {
                stats.segments.push(summary);
            }
        } else {
            stats.input(2, &l.row.id, "no length after rounding", 0);
        }
    }
    Ok(())
}

// Index only the cells touched by decks. Dense cities have many more ground edges.
/// Where the edges a-b and p-q meet, or None where they do not: the point where they cross or
/// touch; for edges along one line, the end of their shared stretch that comes first along
/// a-b.
fn first_shared(a: P, b: P, p: P, q: P) -> Option<P> {
    use geo::line_intersection::{LineIntersection, line_intersection};
    let line = |s: P, e: P| {
        geo::Line::new(
            geo::coord! {x: s[0], y: s[1]},
            geo::coord! {x: e[0], y: e[1]},
        )
    };
    Some(match line_intersection(line(a, b), line(p, q))? {
        LineIntersection::SinglePoint { intersection, .. } => [intersection.x, intersection.y],
        LineIntersection::Collinear { intersection } => {
            let (s, e) = (intersection.start, intersection.end);
            let along = |c: geo::Coord| (c.x - a[0]) * (b[0] - a[0]) + (c.y - a[1]) * (b[1] - a[1]);
            let first = if along(s) <= along(e) { s } else { e };
            [first.x, first.y]
        }
    })
}

/// A crossing of a deck over a lower line: the two lines, the positions of the crossing
/// along each and the height between them it needs.
struct Crossing {
    upper: usize,
    lower: usize,
    upper_s: f64,
    lower_s: f64,
    need: f64,
}

fn crossings(
    lines: &mut [Segment],
    counts: &mut BTreeMap<&'static str, usize>,
    found: &mut Vec<Crossing>,
) -> Result<bool> {
    type Ref = (usize, usize);
    fn cells(a: P, b: P) -> impl Iterator<Item = Q> {
        let [lo, hi] = bounds(
            [a, b]
                .into_iter()
                .map(|p| p.map(|x| (x / 50.).floor() as i32)),
        );
        (lo[0]..=hi[0]).flat_map(move |x| (lo[1]..=hi[1]).map(move |y| [x, y]))
    }
    let mut index = HashMap::<Q, Vec<Ref>>::new();
    for (i, l) in lines.iter().enumerate() {
        for (j, e) in l.edges.iter().enumerate() {
            if e.cat == DECK {
                for cell in cells(l.pts[j], l.pts[j + 1]) {
                    index.entry(cell).or_default().push((i, j));
                }
            }
        }
    }
    if index.is_empty() {
        return Ok(false);
    }
    let mut pairs = BTreeSet::new();
    // decks of one level crossing one another, each pair once
    let mut level_pairs = BTreeSet::new();
    for (i, l) in lines.iter().enumerate() {
        for (j, e) in l.edges.iter().enumerate() {
            if e.cat == TUNNEL {
                continue;
            }
            for cell in cells(l.pts[j], l.pts[j + 1]) {
                let Some(deck) = index.get(&cell) else {
                    continue;
                };
                for &(k, m) in deck {
                    let u = &lines[k];
                    let level = u.edges[m].level;
                    if i != k
                        && level >= e.level
                        && !u.ids[m..=m + 1]
                            .iter()
                            .any(|n| l.ids[j..=j + 1].contains(n))
                    {
                        if level > e.level {
                            pairs.insert((level, k, m, i, j));
                        } else if e.cat == DECK {
                            level_pairs.insert(((k, m).min((i, j)), (k, m).max((i, j))));
                        }
                    }
                }
            }
        }
    }
    let sub = |a: P, b: P| [a[0] - b[0], a[1] - b[1]];
    let cross = |a: P, b: P| a[0] * b[1] - a[1] * b[0];
    // where the edges a-b and p-q meet: the fractions along each, the point and whether
    // the fractions found it (else the exact intersection of the edges did, which finds the
    // edges that only touch within the rounding of the fractions), or None
    let meet = |a: P, b: P, p: P, q: P| -> Option<(f64, f64, P, bool)> {
        let v = sub(b, a);
        let w = sub(q, p);
        let det = cross(v, w);
        let (t, r, x) = if det == 0. {
            // Along one line (or parallel): the end of the shared stretch first along a-b;
            // parallel edges do not meet.
            let x = first_shared(a, b, p, q)?;
            (len(a, x) / len(a, b), len(p, x) / len(p, q), x)
        } else {
            let t = cross(sub(p, a), w) / det;
            (t, cross(sub(p, a), v) / det, lerp(a, b, t))
        };
        if (0.0..=1.).contains(&t) && (0.0..=1.).contains(&r) {
            return Some((t, r, x, true));
        }
        let near = |f: f64| (-1e-6..=1. + 1e-6).contains(&f);
        if near(t)
            && near(r)
            && let Some(x) = first_shared(a, b, p, q)
        {
            return Some((t, r, x, false));
        }
        None
    };
    let mut equal = 0;
    for ((k, m), (i, j)) in level_pairs {
        let (u, l) = (&lines[k], &lines[i]);
        if meet(u.pts[m], u.pts[m + 1], l.pts[j], l.pts[j + 1]).is_some() {
            equal += 1;
        }
    }
    if equal > 0 {
        *counts
            .entry("crossings of decks at equal levels")
            .or_default() += equal;
    }
    let mut humps = BTreeMap::<usize, Vec<(usize, f64, f64)>>::new();
    let mut stretches = BTreeSet::new();
    let mut checked = 0;
    // positions along the lines as the height graph gives them
    let along = graph_along(lines);
    for (_, k, m, i, j) in pairs {
        let u = &lines[k];
        let l = &lines[i];
        let a = u.pts[m];
        let b = u.pts[m + 1];
        let p = l.pts[j];
        let q = l.pts[j + 1];
        if meet(a, b, p, q).is_none() {
            continue;
        }
        // the point: where the edges meet, the end of their shared stretch first along the
        // deck where they run along one line
        let Some(point) = first_shared(a, b, p, q) else {
            continue;
        };
        checked += 1;
        let upper_s = along[k][m] + len(a, point);
        let lower_s = along[i][j] + len(p, point);
        found.push(Crossing {
            upper: k,
            lower: i,
            upper_s,
            lower_s,
            need: l.clearance + u.thickness,
        });
        let mut below = l.edges[j].target;
        if let Some(raised) = humps.get(&i) {
            for &(edge, pos, h) in raised {
                if l.edges[edge.min(j)..=edge.max(j)]
                    .iter()
                    .all(|e| *e == l.edges[j])
                {
                    below = below.max(h - l.grade * (lower_s - pos).abs());
                }
            }
        }
        let need = below + u.thickness + l.clearance;
        if need > u.edges[m].target + 1e-9 {
            humps.entry(k).or_default().push((m, upper_s, need));
            // the deck stretch raised: its run of deck edges of one target and level
            let e = u.edges[m];
            let mut first = m;
            while first > 0 && {
                let x = u.edges[first - 1];
                x.cat == DECK && x.target == e.target && x.level == e.level
            } {
                first -= 1;
            }
            stretches.insert((k, first));
        }
    }
    *counts.entry("crossings checked").or_default() += checked;
    *counts.entry("decks raised").or_default() += stretches.len();
    if humps.is_empty() {
        return Ok(false);
    }
    // every hump's point made a vertex of its line
    let mut placed = vec![];
    for (i, hs) in humps {
        let l = &mut lines[i];
        let at = cumulative(&l.pts, len);
        let (pts, _, ids) = insert(&l.pts, &at, hs.iter().map(|x| x.1).collect(), 0.05);
        *counts.entry("crossing vertices inserted").or_default() += pts.len() - l.pts.len();
        l.pts = pts;
        remap(l, &ids);
        let at = cumulative(&l.pts, len);
        for (m, pos, h) in hs {
            let vertex = nearest(&at, pos);
            let mut a = m;
            let mut b = m;
            while a > 0 && l.edges[a - 1] == l.edges[m] {
                a -= 1
            }
            while b + 1 < l.edges.len() && l.edges[b + 1] == l.edges[m] {
                b += 1
            }
            placed.push((i, vertex, h, ids[a], ids[b + 1], l.edges[m].target));
        }
        l.edges = ids
            .windows(2)
            .zip(&l.edges)
            .flat_map(|(w, e)| std::iter::repeat_n(*e, w[1] - w[0]))
            .collect();
    }
    // each hump raises the vertices of its deck stretch, by the positions along the lines
    // with every hump in place (`_hump_raise`)
    let along = graph_along(lines);
    for (i, vertex, h, first, last, target) in placed {
        let l = &mut lines[i];
        for j in first..=last {
            let height = h - l.grade * (along[i][j] - along[i][vertex]).abs();
            if height > target + 1e-9 {
                l.humps.push((j, height));
            }
        }
    }
    Ok(true)
}

/// The position of every vertex along its line as the height graph gives it: one running sum
/// of the steps over all lines one after the other, the step between two lines included,
/// less the sum at the line's first vertex.
fn graph_along(lines: &[Segment]) -> Vec<Vec<f64>> {
    let mut running = 0.;
    let mut previous: Option<P> = None;
    let mut out = Vec::with_capacity(lines.len());
    for l in lines {
        let mut sums = Vec::with_capacity(l.pts.len());
        for &p in &l.pts {
            if let Some(q) = previous {
                running += len(q, p);
            }
            sums.push(running);
            previous = Some(p);
        }
        let start = sums.first().copied().unwrap_or(0.);
        out.push(sums.into_iter().map(|s| s - start).collect());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What `parse` makes of one JSON column of a road or rail segment 100 m long with a
    /// vertex in its middle: the spans as kind:value@first-last vertex, the rule counts, the
    /// link subclass, one way, and per connector its vertex and distance.
    fn read(subtype: &str, column: &str, text: &str) -> Result<String> {
        let s = toml::from_str(include_str!("../bake.toml"))?;
        let g = Grid::new([137.64, 36.26], None, &s)?;
        let of = |k| if k == column { text } else { "" };
        let fields = Attributes {
            subtype,
            class: "",
            subclass: "",
            flags: of("flags"),
            levels: of("levels"),
            widths: of("widths"),
            connectors: of("connectors"),
            access: of("access"),
        };
        let line = [0., 50., 100.].map(|x| g.inverse([x, 0.]));
        let l = parse(Row::default(), &line, &g, &s, &fields).context("no segment")?;
        let road = l.row.road.as_ref().context("no road")?;
        let mut out = vec![];
        for r in road.spans.as_chunks::<4>().0 {
            out.push(format!("{}:{}@{}-{}", r[0], r[1], r[2], r[3]));
        }
        for (name, n) in [
            ("malformed", l.facts.malformed),
            ("no length", l.facts.rules_no_length),
            ("empty span", l.facts.spans_no_length),
        ] {
            if n > 0 {
                out.push(format!("{name} {n}"));
            }
        }
        if road.subclass == 1 || l.facts.subclass_from != "none" {
            out.push(format!("{} {}", l.facts.subclass_from, road.subclass));
        }
        if road.oneway {
            out.push("one way".into());
        }
        for ((vertex, id), offset) in l.connectors.iter().zip(&l.offsets) {
            assert_eq!(*id, key("a"));
            out.push(format!("a at {vertex} + {offset:.1}"));
        }
        if out.is_empty() {
            out.push("nothing".into());
        }
        Ok(out.join(", "))
    }

    /// A subtype, a column, its text and what `read` gives.
    const CASES: &str = r#"
road flags => nothing
road flags null => nothing
road flags {} => malformed 1
road flags 7 => malformed 1
road flags "is_bridge" => malformed 1
road flags [ => malformed 1
road flags [] x => malformed 1
road flags [] => nothing
road flags [7,null,"is_bridge",[]] => malformed 4
road flags [{}] => malformed 1
road flags [{"values":null}] => malformed 1
road flags [{"values":"is_bridge"}] => malformed 1
road flags [{"values":{"is_bridge":true}}] => malformed 1
road flags [{"values":[]}] => nothing
road flags [{"values":["is_new"],"between":7}] => nothing
road flags [{"values":[7,null,"is_bridge"]}] => 1:0@0-2
road flags [7,{"values":["is_covered","is_indoor"]}] => 6:0@0-2, 5:0@0-2, malformed 1
road flags [{"values":["is_tunnel"],"between":null}] => 2:0@0-2
road flags [{"values":["is_bridge"],"between":[0.25,0.75]}] => 1:0@1-3
road flags [{"values":["is_bridge"],"between":[0.5]}] => malformed 1
road flags [{"values":["is_bridge"],"between":[0.25,0.5,0.75]}] => malformed 1
road flags [{"values":["is_bridge"],"between":[0.75,0.25]}] => malformed 1
road flags [{"values":["is_bridge"],"between":[0.5,0.5]}] => no length 1
road flags [{"values":["is_bridge"],"between":[-0.1,0.5]}] => malformed 1
road flags [{"values":["is_bridge"],"between":[0.5,1.1]}] => malformed 1
road flags [{"values":["is_bridge"],"between":["0","1"]}] => malformed 1
road flags [{"values":["is_bridge"],"between":{}}] => malformed 1
road flags [{"values":["is_bridge"],"between":[0.001,0.002]}] => 1:0@0-1
road flags [{"values":["is_link"]}] => is_link flag 1
road flags [{"values":["is_link"],"between":[0.5,0.5]}] => is_link flag 1
road flags [{"values":["is_link"],"between":7}] => is_link flag 1
road flags [{"values":["is_link","is_tunnel"],"between":7}] => malformed 1, is_link flag 1
road flags [{"values":"is_link"},{"values":[7,"is_link"]}] => malformed 1, is_link flag 1
rail flags [{"values":["is_link","is_bridge"],"between":[0,0.5]}] => 1:0@0-1
rail flags {} => malformed 1
road levels => nothing
road levels null => nothing
road levels {} => malformed 1
road levels 1 => malformed 1
road levels "1" => malformed 1
road levels [ => malformed 1
road levels [] => nothing
road levels [1,null] => malformed 2
road levels [{}] => malformed 1
road levels [{"value":null}] => malformed 1
road levels [{"value":"1"}] => malformed 1
road levels [{"value":true}] => malformed 1
road levels [{"value":1.5}] => malformed 1
road levels [{"value":1.5,"between":[0.5,0.5]}] => malformed 1
road levels [{"value":1.0}] => 3:1@0-2
road levels [{"value":-1,"between":[0,0.5]}] => 3:-1@0-1
road levels [{"value":0,"between":null}] => 3:0@0-2
road levels [{"value":1,"between":[0.5]}] => malformed 1
road levels [{"value":1,"between":[1,0.5]}] => malformed 1
road levels [{"value":1,"between":[0.5,0.5]}] => no length 1
road levels [{"value":1,"between":[0,2]}] => malformed 1
road widths => nothing
road widths null => nothing
road widths {} => malformed 1
road widths 3 => malformed 1
road widths "3" => malformed 1
road widths [ => malformed 1
road widths [] => nothing
road widths [3,{"value":3.25}] => 4:33@0-2, malformed 1
road widths [{}] => malformed 1
road widths [{"value":null}] => malformed 1
road widths [{"value":"3"}] => malformed 1
road widths [{"value":[3]}] => malformed 1
road widths [{"value":3,"between":[0.5,1]}] => 4:30@1-2
road widths [{"value":3,"between":[0.5]}] => malformed 1
road widths [{"value":3,"between":[1,0]}] => malformed 1
road widths [{"value":3,"between":[0,0]}] => no length 1
road widths [{"value":3,"between":[-1,1]}] => malformed 1
road access => nothing
road access null => nothing
road access {} => nothing
road access 7 => nothing
road access "denied" => nothing
road access [ => nothing
road access [7,null] => nothing
road access [{"access_type":"denied"}] => nothing
road access [{"access_type":"denied","when":"backward"}] => nothing
road access [{"access_type":"denied","when":{"heading":"backward"}}] => one way
road access {"access_type":"denied","when":{"heading":"backward"}} => nothing
road access [7,{"access_type":"denied","when":{"heading":"backward","mode":null},"between":null}] => one way
road access [{"access_type":"denied","when":{"heading":"backward","mode":["bus"]}}] => nothing
road access [{"access_type":"denied","when":{"heading":"forward"}}] => nothing
road access [{"access_type":"allowed","when":{"heading":"backward"}}] => nothing
road access [{"access_type":"denied","when":{"heading":"backward"},"between":[0,1]}] => nothing
road access [{"access_type":"denied","when":{"heading":"backward"},"between":7}] => nothing
rail access [{"access_type":"denied","when":{"heading":"backward"}}] => nothing
road connectors => nothing
road connectors null => nothing
road connectors {} => nothing
road connectors 7 => nothing
road connectors "a" => nothing
road connectors [ => nothing
road connectors ["a",null] => nothing
road connectors [{"connector_id":"a","at":0},{"connector_id":"a","at":0.6}] => a at 0 + 0.0, a at 1 + 10.0
road connectors {"connector_id":"a","at":0} => nothing
road connectors [{"connector_id":"a"}] => nothing
road connectors [{"at":0}] => nothing
road connectors [{"connector_id":7,"at":0}] => nothing
road connectors [{"connector_id":"a","at":"0"}] => nothing
road connectors [{"connector_id":"a","at":null},{"connector_id":"a","at":1}] => a at 2 + 0.0
road connectors [{"connector_id":"a","at":1.5}] => a at 2 + 0.0
road connectors [{"connector_id":"a","at":-0.5}] => a at 0 + 0.0
road connectors [{"connector_id":"a","at":1,"between":[0.5]}] => nothing
road connectors [{"connector_id":"a","at":1,"between":[1,0]}] => nothing
"#;

    #[test]
    fn odd_json_columns() -> Result<()> {
        let mut found = String::from("\n");
        for line in CASES.trim().lines() {
            let (case, _) = line.split_once(" => ").context("no result")?;
            let mut words = case.splitn(3, ' ');
            let mut word = || words.next().unwrap_or("");
            let result = read(word(), word(), word())?;
            found += &format!("{case} => {result}\n");
        }
        assert!(found == CASES, "{found}");
        Ok(())
    }
}
