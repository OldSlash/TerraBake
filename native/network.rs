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
    ids: Vec<usize>,
    clearance: f64,
    thickness: f64,
    humps: Vec<(usize, f64)>,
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
    // The reference rounds the distance of each added vertex to six decimals.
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

fn entries(text: &str) -> impl Iterator<Item = (Value, f64, f64)> {
    let values = if text.is_empty() {
        Vec::new()
    } else {
        serde_json::from_str::<Vec<Value>>(text).unwrap_or_default()
    };
    values.into_iter().filter_map(|entry| {
        // A stretch that is not a pair of numbers drops the rule, as the reference does.
        let [a, b] = match &entry["between"] {
            Value::Null => [0., 1.],
            Value::Array(v) if v.len() == 2 => [v[0].as_f64()?, v[1].as_f64()?],
            _ => return None,
        };
        (a >= 0. && b <= 1. && b > a).then_some((entry, a, b))
    })
}

// The reference marks a link where the subclass is not given and any flag entry lists
// `is_link`, whatever its stretch.
fn has_link(flags: &str) -> bool {
    serde_json::from_str::<Vec<Value>>(flags)
        .unwrap_or_default()
        .iter()
        .any(|e| {
            e["values"]
                .as_array()
                .is_some_and(|v| v.iter().any(|f| f == "is_link"))
        })
}

fn span_rules(fields: &Attributes) -> Vec<SpanRule> {
    let mut rules = Vec::new();
    for (entry, a, b) in entries(fields.flags) {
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
    for (entry, a, b) in entries(fields.levels) {
        if let Some(v) = entry["value"].as_f64()
            && v.fract() == 0.
        {
            rules.push((3, v as i32, a, b));
        }
    }
    for (entry, a, b) in entries(fields.widths) {
        if let Some(v) = entry["value"].as_f64() {
            rules.push((4, (v * 10.).round() as i32, a, b));
        }
    }
    rules
}

fn one_way(access: &str) -> bool {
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

fn connectors(text: &str, distances: &[f64], total: f64) -> Vec<(usize, u64)> {
    // Keep the segment's compact pairs separate from the temporary JSON buffer.
    let fields = entries(text);
    let mut nodes = Vec::with_capacity(fields.size_hint().1.unwrap_or_default());
    for (entry, _, _) in fields {
        if let (Some(id), Some(at)) = (entry["connector_id"].as_str(), entry["at"].as_f64()) {
            nodes.push((nearest(distances, at * total), key(id)));
        }
    }
    nodes
}

fn place_spans(
    raw: &[P],
    pts: &mut Vec<P>,
    unit: f64,
    rules: Vec<SpanRule>,
    road: &mut Road,
) -> (usize, usize) {
    if rules.is_empty() {
        return (0, 0);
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
    for (kind, v, a, b) in rules {
        let i = found[&a.to_bits()];
        let j = found[&b.to_bits()];
        if i < j {
            road.spans.extend([kind, v, i as i32, j as i32]);
        }
    }

    (inserted, placed)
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

    road.oneway = !rail && one_way(fields.access);
    if !rail && fields.subclass.is_empty() && has_link(fields.flags) {
        road.subclass = 1;
    }
    let rules = span_rules(fields);
    let raw = dense(raw);
    if raw.len() < 2 {
        return None;
    }
    let mut pts = raw.iter().map(|&p| g.forward(p)).collect::<Vec<_>>();

    let (inserted, placed) = place_spans(&raw, &mut pts, g.unit, rules, &mut road);
    let d = cumulative(&pts, len);
    let total = *d.last().unwrap();
    if total == 0. {
        return None;
    }

    let connectors = connectors(fields.connectors, &d, total);
    let edges = road_edges(&road, s, pts.len() - 1);
    let h = |k| setting(s, k);
    let steps = !rail && c == 12;
    let class_light = !rail && matches!(c, 11..=13 | 15);
    let thickness = h(if class_light {
        "light_deck_thickness_m"
    } else {
        "deck_thickness_m"
    });
    // The height rules count a line as light by its deck, as the reference does.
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
        ids: vec![],
        humps: vec![],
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
    let mut count = connect(&mut lines);
    if crossings(&mut lines)? {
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
    }
    let [min, max] = bounds(tiles.keys().copied());
    let ext = g.extent(min, max, 1.);
    let mut borders = HashMap::new();
    for mut l in lines {
        if (0..2)
            .any(|k| l.pts.iter().all(|p| p[k] < ext[k]) || l.pts.iter().all(|p| p[k] > ext[k + 2]))
        {
            continue;
        }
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
                // Knees at distances along the line rounded as the reference rounds them.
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
            road.nodes.dedup_by_key(|x| x.0);
        }
        remap(&mut l, &ids);
        let (along, kept) = lines::finish(
            &mut l.row,
            &pts,
            &heights,
            g,
            num(&s["tolerance_m"]["segments"])?,
            reach,
        );
        if !along.is_empty() {
            let mut summary = report::Segment::measure(&l.row, &kept, &heights, g.unit, l.grade);
            summary.ramp_vertices = pts.len() - l.pts.len();
            summary.inserted = l.inserted;
            summary.placed = l.placed;
            if lines::cut(tiles, g, l.row, &along) {
                stats.segments.push(summary);
            }
        }
    }
    Ok(())
}

// Index only the cells touched by decks. Dense cities have many more ground edges.
/// The first coordinate of the intersection of the edges a-b and p-q as GEOS gives it (the
/// reference's `shapely.intersection` of the two edges), or None where they do not meet.
fn first_shared(a: P, b: P, p: P, q: P) -> Result<Option<P>> {
    let edge = |s: P, e: P| -> Result<geos::Geometry> {
        Ok(geos::Geometry::create_line_string(
            geos::CoordSeq::new_from_vec(&[s, e])?,
        )?)
    };
    let shared = geos::Geom::intersection(&edge(a, b)?, &edge(p, q)?)?;
    if geos::Geom::is_empty(&shared)? {
        return Ok(None);
    }
    Ok(geometry::coords(&shared)?.first().copied())
}

fn crossings(lines: &mut [Segment]) -> Result<bool> {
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
                        && level > e.level
                        && !u.ids[m..=m + 1]
                            .iter()
                            .any(|n| l.ids[j..=j + 1].contains(n))
                    {
                        pairs.insert((level, k, m, i, j));
                    }
                }
            }
        }
    }
    let mut humps = BTreeMap::<usize, Vec<(usize, f64, f64)>>::new();
    let mut d = HashMap::new();
    for (_, k, m, i, j) in pairs {
        let u = &lines[k];
        let l = &lines[i];
        let a = u.pts[m];
        let b = u.pts[m + 1];
        let p = l.pts[j];
        let q = l.pts[j + 1];
        let sub = |a: P, b: P| [a[0] - b[0], a[1] - b[1]];
        let cross = |a: P, b: P| a[0] * b[1] - a[1] * b[0];
        let v = sub(b, a);
        let w = sub(q, p);
        let det = cross(v, w);
        let (t, r) = if det == 0. {
            // Along one line (or parallel): the first coordinate of the edges' intersection
            // as GEOS gives it, as the reference takes it; parallel edges do not meet.
            let Some(x) = first_shared(a, b, p, q)? else {
                continue;
            };
            (len(a, x) / len(a, b), len(p, x) / len(p, q))
        } else {
            (cross(sub(p, a), w) / det, cross(sub(p, a), v) / det)
        };
        if !(0.0..=1.).contains(&t) || !(0.0..=1.).contains(&r) {
            continue;
        }
        let mut below = l.edges[j].target;
        if let Some(raised) = humps.get(&i) {
            let x = d.entry(i).or_insert_with(|| cumulative(&l.pts, len))[j] + len(p, q) * r;
            for &(edge, pos, h) in raised {
                if l.edges[edge.min(j)..=edge.max(j)]
                    .iter()
                    .all(|e| *e == l.edges[j])
                {
                    below = below.max(h - l.grade * (x - pos).abs());
                }
            }
        }
        let need = below + u.thickness + l.clearance;
        if need > u.edges[m].target + 1e-9 {
            let x = d.entry(k).or_insert_with(|| cumulative(&u.pts, len))[m] + len(a, b) * t;
            humps.entry(k).or_default().push((m, x, need));
        }
    }
    if humps.is_empty() {
        return Ok(false);
    }
    for (i, hs) in humps {
        let l = &mut lines[i];
        let (pts, at, ids) = insert(&l.pts, &d[&i], hs.iter().map(|x| x.1).collect(), 0.05);
        l.pts = pts;
        remap(l, &ids);
        for (m, pos, h) in hs {
            let pos = at[nearest(&at, pos)];
            let mut a = m;
            let mut b = m;
            while a > 0 && l.edges[a - 1] == l.edges[m] {
                a -= 1
            }
            while b + 1 < l.edges.len() && l.edges[b + 1] == l.edges[m] {
                b += 1
            }
            for (j, &x) in at.iter().enumerate().take(ids[b + 1] + 1).skip(ids[a]) {
                let height = h - l.grade * (x - pos).abs();
                if height > l.edges[m].target {
                    l.humps.push((j, height));
                }
            }
        }
        l.edges = ids
            .windows(2)
            .zip(&l.edges)
            .flat_map(|(w, e)| std::iter::repeat_n(*e, w[1] - w[0]))
            .collect();
    }
    Ok(true)
}
