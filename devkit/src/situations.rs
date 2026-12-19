//! The input situations of the layer rules as rows of one generated release. Each group of
//! rows lies in an area of its own (point mode, tiles of 1 km), far enough from the others
//! that no rule of one group reaches another; inside a group each situation has its own spot,
//! its rows named `<situation>-<role>` and its connectors prefixed the same way, so that no
//! two situations meet. `acceptance.md` lists, per layer module of the former Python suite,
//! each situation beside the rows that hold it.
use crate::{
    cases::Def,
    files::py_json,
    release::{Geom, P, Place, Rows, feature, osm, source_of},
};
use serde_json::{Value, json};

/// A group of situations: rows in metres from its anchor, each situation shifted to its spot.
struct Group {
    key: &'static str,
    p: Place,
    size: [f64; 2],
    rows: Rows,
    at: (f64, f64),
    tag: String,
}

impl Group {
    fn new(key: &'static str, anchor: P, size: [f64; 2]) -> Self {
        Self {
            key,
            p: Place::new(anchor),
            size,
            rows: Rows::new(),
            at: (0.0, 0.0),
            tag: String::new(),
        }
    }
    /// The next situation, named `tag`, at (x, y) from the anchor.
    fn spot(&mut self, tag: &str, x: f64, y: f64) -> &mut Self {
        self.tag = tag.to_owned();
        self.at = (x, y);
        self
    }
    fn xy(&self, (x, y): (f64, f64)) -> P {
        self.p.at(self.at.0 + x, self.at.1 + y)
    }
    fn path(&self, pts: &[(f64, f64)]) -> Vec<P> {
        pts.iter().map(|&q| self.xy(q)).collect()
    }
    fn ring(&self, pts: &[(f64, f64)]) -> Vec<P> {
        crate::release::ring(&self.path(pts))
    }
    /// The geometry of a shape at the situation's spot.
    fn geom(&self, s: S) -> Geom {
        match s {
            S::Point(x, y) => Geom::Point(self.xy((x, y))),
            S::Line(l) => Geom::Line(self.path(&l)),
            S::Poly(rings) => Geom::Polygon(rings.iter().map(|r| self.ring(r)).collect()),
            S::MultiLine(lines) => Geom::MultiLine(lines.iter().map(|l| self.path(l)).collect()),
            S::MultiPoly(polys) => Geom::MultiPolygon(
                polys
                    .iter()
                    .map(|rings| rings.iter().map(|r| self.ring(r)).collect())
                    .collect(),
            ),
        }
    }
    fn id(&self, role: &str) -> String {
        format!("{}-{role}", self.tag)
    }
    /// A row of `kind` (an Overture type), its sources an OpenStreetMap record of its id.
    fn add(&mut self, kind: &'static str, role: &str, s: S, mut attrs: Value) -> &mut Self {
        let id = self.id(role);
        if attrs.get("sources").is_none() {
            attrs["sources"] = osm(&id);
        }
        let g = self.geom(s);
        self.rows
            .entry(kind)
            .or_default()
            .push(feature(&id, g, attrs));
        self
    }
    /// A segment of subtype road (or `rail` when the class is a rail class) and its connectors
    /// (connector, at), the connectors named after the situation.
    fn seg(
        &mut self,
        role: &str,
        class: &str,
        pts: &[(f64, f64)],
        links: &[(&str, f64)],
        extra: Value,
    ) -> &mut Self {
        let rail = matches!(
            class,
            "standard_gauge"
                | "narrow_gauge"
                | "subway"
                | "light_rail"
                | "monorail"
                | "tram"
                | "funicular"
        );
        let connectors = if links.is_empty() {
            Value::Null
        } else {
            Value::Array(
                links
                    .iter()
                    .map(|(c, a)| json!({"connector_id": format!("{}-{c}", self.tag), "at": a}))
                    .collect(),
            )
        };
        let mut attrs = json!({"subtype": if rail { "rail" } else { "road" }, "class": class, "connectors": connectors});
        if let Value::Object(m) = extra {
            for (k, v) in m {
                attrs[k] = v;
            }
        }
        self.add("segment", role, S::Line(pts.to_vec()), attrs)
    }
}

/// A shape in metres from a situation's spot; rings are closed when the geometry is made.
enum S {
    Point(f64, f64),
    Line(Vec<(f64, f64)>),
    Poly(Vec<Vec<(f64, f64)>>),
    MultiLine(Vec<Vec<(f64, f64)>>),
    MultiPoly(Vec<Vec<Vec<(f64, f64)>>>),
}

fn point(x: f64, y: f64) -> S {
    S::Point(x, y)
}
fn line(pts: &[(f64, f64)]) -> S {
    S::Line(pts.to_vec())
}
fn poly(pts: &[(f64, f64)]) -> S {
    S::Poly(vec![pts.to_vec()])
}
fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> S {
    poly(&[(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
}
/// An outer square counter-clockwise and its hole clockwise.
fn holed(outer: [f64; 4], hole: [f64; 4]) -> S {
    let [a, b, c, d] = outer;
    let [e, f, g, h] = hole;
    S::Poly(vec![
        vec![(a, b), (c, b), (c, d), (a, d)],
        vec![(e, f), (e, h), (g, h), (g, f)],
    ])
}

fn bridge(between: Option<[f64; 2]>) -> Value {
    json!([{"values": ["is_bridge"], "between": between}])
}
fn tunnel(between: Option<[f64; 2]>) -> Value {
    json!([{"values": ["is_tunnel"], "between": between}])
}
fn lvl(v: i64, between: Option<[f64; 2]>) -> Value {
    json!([{"value": v, "between": between}])
}
/// A line from x0 to x1 at y with a vertex every `step` metres.
fn every(x0: f64, x1: f64, y: f64, step: f64) -> Vec<(f64, f64)> {
    let n = ((x1 - x0) / step).round() as usize;
    (0..=n).map(|k| (x0 + step * k as f64, y)).collect()
}

/// Buildings: the keep and drop rules, heights and their sources, holes and courtyards, parts,
/// groups by subtype and class, datasets, simplification and validity.
fn buildings(g: &mut Group) {
    let b = "building";
    g.spot("bk", -1800.0, 1500.0)
        .add(
            b,
            "height",
            rect(0.0, 0.0, 20.0, 20.0),
            json!({"height": 12.5, "min_height": 4.0, "subtype": "commercial"}),
        )
        .add(
            b,
            "floors",
            rect(50.0, 0.0, 70.0, 20.0),
            json!({"num_floors": 4, "class": "house"}),
        )
        .add(
            b,
            "class",
            rect(100.0, 0.0, 120.0, 20.0),
            json!({"class": "office"}),
        )
        .add(
            b,
            "fallback",
            rect(150.0, 0.0, 170.0, 20.0),
            json!({"class": "bunker_of_unknown_kind"}),
        )
        .add(
            b,
            "underground",
            rect(200.0, 0.0, 220.0, 20.0),
            json!({"is_underground": true}),
        )
        .add(b, "tiny", rect(250.0, 0.0, 252.45, 2.45), json!({}))
        .add(
            b,
            "small-hole",
            holed([300.0, 0.0, 330.0, 30.0], [313.5, 13.5, 316.5, 16.5]),
            json!({}),
        )
        .add(
            b,
            "courtyard",
            holed([350.0, 0.0, 390.0, 40.0], [365.0, 15.0, 375.0, 25.0]),
            json!({}),
        )
        .add(
            b,
            "two-rings",
            S::MultiPoly(vec![vec![sq(400.0, 0.0, 10.0)], vec![sq(420.0, 0.0, 10.0)]]),
            json!({"has_parts": true}),
        )
        .add(
            b,
            "dataset",
            rect(450.0, 0.0, 470.0, 20.0),
            json!({"sources": source_of("Example Survey 2099", "s1")}),
        )
        .add(
            b,
            "ml",
            rect(500.0, 0.0, 520.0, 20.0),
            json!({"sources": source_of("Microsoft ML Buildings", "m1")}),
        )
        .add(b, "same-b2", rect(550.0, 0.0, 570.0, 20.0), json!({}))
        .add(b, "same-b1", rect(550.0, 0.0, 570.0, 20.0), json!({}))
        .add(b, "no-class", rect(600.0, 0.0, 620.0, 20.0), json!({}));
    // a group from each subtype, and from each class without a subtype
    let subtypes = [
        "residential",
        "commercial",
        "industrial",
        "civic",
        "education",
        "medical",
        "religious",
        "transportation",
        "agricultural",
        "outbuilding",
        "service",
        "entertainment",
        "military",
    ];
    g.spot("bs", -1800.0, 1300.0);
    for (n, s) in subtypes.iter().enumerate() {
        let x = 30.0 * n as f64;
        g.add(
            b,
            s,
            rect(x, 0.0, x + 15.0, 15.0),
            json!({"subtype": s, "class": "house"}),
        );
    }
    let classes = [
        "house",
        "apartments",
        "retail",
        "warehouse",
        "school",
        "temple",
        "train_station",
        "barn",
        "garage",
        "stadium",
        "allotment_house",
    ];
    g.spot("bc", -1800.0, 1100.0);
    for (n, c) in classes.iter().enumerate() {
        let x = 30.0 * n as f64;
        g.add(b, c, rect(x, 0.0, x + 15.0, 15.0), json!({"class": c}));
    }
    // building parts with a lower height and parts of a building
    g.spot("bp", -1800.0, 900.0)
        .add(
            b,
            "main",
            rect(0.0, 0.0, 40.0, 40.0),
            json!({"has_parts": true, "height": 20.0}),
        )
        .add(
            "building_part",
            "part",
            rect(0.0, 0.0, 20.0, 40.0),
            json!({"building_id": "bp-main", "height": 30.0, "num_floors": 10}),
        );
    // geometry: buildings on the area's edge, thin and self-crossing shapes, winding
    g.spot("gw", -2000.0, 600.0)
        .add(b, "in", rect(-4.0, 0.0, 10.0, 10.0), json!({}))
        .add(b, "out", rect(-10.0, 100.0, 4.0, 110.0), json!({}));
    g.spot("gs", -1500.0, 600.0)
        .add(
            b,
            "thin",
            poly(&[
                (0.0, 0.0),
                (30.0, 0.0),
                (30.0, 0.4),
                (15.0, 0.6),
                (0.0, 0.4),
            ]),
            json!({}),
        )
        .add(
            b,
            "crossing-after",
            poly(&[
                (57.95, 0.33),
                (54.61, 0.23),
                (51.42, 0.1),
                (56.4, 0.03),
                (59.59, 0.37),
                (58.33, 0.77),
                (50.88, 0.32),
            ]),
            json!({}),
        )
        .add(b, "sliver", rect(100.0, 0.0, 110.0, 0.02), json!({}))
        .add(
            b,
            "clockwise",
            S::Poly(vec![
                [(150.0, 0.0), (150.0, 20.0), (170.0, 20.0), (170.0, 0.0)].to_vec(),
                [(155.0, 5.0), (165.0, 5.0), (165.0, 15.0), (155.0, 15.0)].to_vec(),
            ]),
            json!({}),
        )
        .add(
            b,
            "repeated",
            poly(&[
                (200.0, 0.0),
                (201.0, 0.0),
                (201.0, 0.0),
                (202.0, 0.0),
                (202.0, 2.0),
                (200.0, 2.0),
            ]),
            json!({}),
        )
        .add(
            b,
            "bowtie",
            poly(&[(250.0, 0.0), (280.0, 30.0), (280.0, 0.0), (250.0, 30.0)]),
            json!({}),
        );
    // a tree mapped one by one, and a forest of land
    g.spot("bt", -1800.0, 300.0)
        .add("land", "tree", point(0.0, 0.0), json!({"subtype": "tree"}))
        .add(
            "land",
            "forest",
            rect(50.0, 0.0, 150.0, 100.0),
            json!({"subtype": "forest", "class": "forest"}),
        );
}

fn sq(x: f64, y: f64, s: f64) -> Vec<(f64, f64)> {
    vec![(x, y), (x + s, y), (x + s, y + s), (x, y + s)]
}

/// Green areas and trees: park, grass and forest from land use, land and land cover, overlaps,
/// a forest over a park, touching forests to merge, trees.
fn green(g: &mut Group) {
    g.spot("gr", -1800.0, -300.0)
        .add(
            "land_use",
            "park",
            rect(0.0, 0.0, 400.0, 400.0),
            json!({"subtype": "park", "class": "park"}),
        )
        .add(
            "land_use",
            "grass",
            rect(500.0, 0.0, 700.0, 200.0),
            json!({"subtype": "managed", "class": "grass"}),
        )
        .add(
            "land",
            "forest",
            rect(800.0, 0.0, 1200.0, 300.0),
            json!({"subtype": "forest", "class": "forest"}),
        )
        .add(
            "land_cover",
            "forest-z8",
            rect(1100.0, 0.0, 1700.0, 300.0),
            json!({"subtype": "forest", "cartography": {"min_zoom": 8, "max_zoom": 9}}),
        )
        .add(
            "land_cover",
            "forest-z5",
            rect(1800.0, 0.0, 2200.0, 300.0),
            json!({"subtype": "forest", "cartography": {"min_zoom": 5, "max_zoom": 7}}),
        )
        .add(
            "land_cover",
            "grass",
            rect(2300.0, 0.0, 2500.0, 200.0),
            json!({"subtype": "grass", "cartography": {"min_zoom": 8}}),
        )
        .add(
            "land_use",
            "school",
            rect(2600.0, 0.0, 2800.0, 200.0),
            json!({"subtype": "education", "class": "school"}),
        )
        .add(
            "land",
            "scrub",
            rect(2900.0, 0.0, 3000.0, 100.0),
            json!({"subtype": "shrub", "class": "scrub"}),
        );
    g.spot("go", -1800.0, -900.0)
        .add(
            "land_use",
            "park",
            rect(0.0, 0.0, 1000.0, 500.0),
            json!({"subtype": "park", "class": "park"}),
        )
        .add(
            "land_cover",
            "forest-in-park",
            rect(200.0, 100.0, 600.0, 400.0),
            json!({"subtype": "forest", "cartography": {"min_zoom": 8}}),
        )
        .add(
            "land_cover",
            "touch-a",
            rect(1200.0, 0.0, 1400.0, 200.0),
            json!({"subtype": "forest", "cartography": {"min_zoom": 8}}),
        )
        .add(
            "land_cover",
            "touch-b",
            rect(1400.0, 0.0, 1700.0, 200.0),
            json!({"subtype": "forest", "cartography": {"min_zoom": 8}}),
        )
        .add(
            "land",
            "tree-west",
            point(-150.0, 50.0),
            json!({"subtype": "tree"}),
        );
}

/// Water areas and lines: labels, points and lines among the polygons, overlaps merged, oceans
/// touching, a moat with its hole, U shapes meeting, a bow-tie, a polygon past the area, every
/// line class, a multipolygon.
fn water(g: &mut Group) {
    let w = "water";
    g.spot("wa", -1800.0, -1300.0)
        .add(
            w,
            "bay",
            rect(0.0, 0.0, 200.0, 200.0),
            json!({"subtype": "physical", "class": "bay"}),
        )
        .add(
            w,
            "spring",
            point(250.0, 100.0),
            json!({"subtype": "spring", "class": "spring"}),
        )
        .add(
            w,
            "pond",
            rect(300.0, 0.0, 500.0, 200.0),
            json!({"subtype": "pond", "class": "pond"}),
        )
        .add(
            w,
            "waterfall",
            point(550.0, 100.0),
            json!({"subtype": "physical", "class": "waterfall"}),
        )
        .add(
            w,
            "over-a",
            rect(600.0, 0.0, 900.0, 300.0),
            json!({"subtype": "water", "class": "water"}),
        )
        .add(
            w,
            "over-b",
            rect(750.0, 150.0, 1050.0, 450.0),
            json!({"subtype": "water", "class": "water"}),
        )
        .add(
            w,
            "moat",
            holed([1100.0, 0.0, 1400.0, 300.0], [1175.0, 75.0, 1325.0, 225.0]),
            json!({"subtype": "canal", "class": "moat"}),
        )
        .add(
            w,
            "u-north",
            poly(&[
                (1500.0, 150.0),
                (1575.0, 150.0),
                (1575.0, 225.0),
                (1725.0, 225.0),
                (1725.0, 150.0),
                (1800.0, 150.0),
                (1800.0, 300.0),
                (1500.0, 300.0),
            ]),
            json!({"subtype": "canal", "class": "moat"}),
        )
        .add(
            w,
            "u-south",
            poly(&[
                (1500.0, 150.0),
                (1500.0, 0.0),
                (1800.0, 0.0),
                (1800.0, 150.0),
                (1725.0, 150.0),
                (1725.0, 75.0),
                (1575.0, 75.0),
                (1575.0, 150.0),
            ]),
            json!({"subtype": "canal", "class": "moat"}),
        )
        .add(
            w,
            "bowtie",
            poly(&[
                (1900.0, 0.0),
                (2100.0, 200.0),
                (2100.0, 0.0),
                (1900.0, 200.0),
            ]),
            json!({"subtype": "water", "class": "water"}),
        )
        .add(
            w,
            "two",
            S::MultiPoly(vec![
                vec![sq(2200.0, 0.0, 100.0)],
                vec![sq(2400.0, 0.0, 100.0)],
            ]),
            json!({"subtype": "water", "class": "water"}),
        );
    g.spot("wo", -1800.0, -1700.0);
    for i in 0..3 {
        let x = 300.0 * f64::from(i);
        g.add(
            w,
            &format!("ocean{i}"),
            rect(x, 0.0, x + 300.0, 200.0),
            json!({"subtype": "ocean", "class": "ocean"}),
        );
    }
    g.add(
        w,
        "past",
        rect(-400.0, 0.0, -100.0, 200.0),
        json!({"subtype": "water", "class": "water"}),
    );
    let classes = [
        "canal",
        "ditch",
        "drain",
        "fish_pass",
        "river",
        "stream",
        "tidal_channel",
        "lava_flow",
    ];
    g.spot("wl", 1000.0, -1700.0);
    for (n, c) in classes.iter().enumerate() {
        let x = 60.0 * n as f64;
        g.add(
            w,
            c,
            line(&[(x, 0.0), (x + 20.0, 300.0)]),
            json!({"subtype": "river", "class": c}),
        );
    }
    g.add(
        w,
        "null",
        line(&[(500.0, 0.0), (520.0, 300.0)]),
        json!({"subtype": "stream"}),
    )
    .add(
        w,
        "across",
        line(&[(-300.0, 600.0), (300.0, 600.0)]),
        json!({"subtype": "stream", "class": "stream"}),
    )
    .add(
        w,
        "lake-line",
        line(&[(600.0, 0.0), (650.0, 300.0)]),
        json!({"subtype": "lake", "class": "lake"}),
    );
}

/// Walls: cliffs as lines and outlines, a wall as a point (dropped), each barrier class with
/// and without a measured height, a polygon wall, a city wall with a hole, a wall across a tile
/// border.
fn walls(g: &mut Group) {
    let i = "infrastructure";
    g.spot("wl", 200.0, 1500.0)
        .add(
            "land",
            "cliff",
            line(&[(0.0, 0.0), (100.0, 20.0), (200.0, 0.0)]),
            json!({"subtype": "physical", "class": "cliff"}),
        )
        .add(
            "land",
            "cliff-area",
            rect(250.0, 0.0, 290.0, 20.0),
            json!({"subtype": "physical", "class": "cliff"}),
        )
        .add(
            "land",
            "cliff-point",
            point(300.0, 0.0),
            json!({"subtype": "physical", "class": "cliff"}),
        )
        .add(
            "land",
            "valley",
            line(&[(350.0, 0.0), (450.0, 0.0)]),
            json!({"subtype": "physical", "class": "valley"}),
        )
        .add(
            i,
            "wall-point",
            point(500.0, 0.0),
            json!({"subtype": "barrier", "class": "wall"}),
        )
        .add(
            i,
            "wall",
            line(&[(550.0, 0.0), (650.0, 0.0)]),
            json!({"subtype": "barrier", "class": "wall"}),
        )
        .add(
            i,
            "fence",
            line(&[(550.0, 20.0), (650.0, 20.0)]),
            json!({"subtype": "barrier", "class": "fence"}),
        )
        .add(
            i,
            "wall-area",
            rect(700.0, 0.0, 720.0, 30.0),
            json!({"subtype": "barrier", "class": "wall"}),
        )
        .add(
            i,
            "city-wall",
            holed([750.0, 0.0, 850.0, 100.0], [770.0, 20.0, 830.0, 80.0]),
            json!({"subtype": "barrier", "class": "city_wall"}),
        )
        .add(
            i,
            "measured",
            line(&[(900.0, 0.0), (1000.0, 0.0)]),
            json!({"subtype": "barrier", "class": "wall", "height": 1.8}),
        )
        .add(
            i,
            "retaining",
            line(&[(1050.0, 0.0), (1230.0, 0.0)]),
            json!({"subtype": "barrier", "class": "retaining_wall"}),
        )
        .add(
            i,
            "retaining-zero",
            line(&[(1050.0, 30.0), (1230.0, 30.0)]),
            json!({"subtype": "barrier", "class": "retaining_wall", "height": 0.0}),
        )
        .add(
            i,
            "retaining-measured",
            line(&[(1050.0, 60.0), (1230.0, 60.0)]),
            json!({"subtype": "barrier", "class": "retaining_wall", "height": 1.5}),
        );
    // across the tile border x = 0
    g.spot("wb", -190.0, 1700.0).add(
        i,
        "across",
        line(&[(0.0, 0.0), (230.0, 0.0)]),
        json!({"subtype": "barrier", "class": "wall"}),
    );
}

/// Land use: every kind of the table, kinds of land, green left to the green layer, parking
/// lots of infrastructure, lines and points dropped, touching polygons merged per kind.
fn land_use(g: &mut Group) {
    let pairs = [
        ("residential", "garages"),
        ("developed", "retail"),
        ("developed", "institutional"),
        ("developed", "industrial"),
        ("resource_extraction", "quarry"),
        ("developed", "brownfield"),
        ("construction", "greenfield"),
        ("landfill", "landfill"),
        ("medical", "hospital"),
        ("religious", "religious"),
        ("cemetery", "cemetery"),
        ("education", "school"),
        ("recreation", "pitch"),
        ("recreation", "playground"),
        ("military", "military"),
        ("agriculture", "farmland"),
        ("protected", "nature_reserve"),
        ("pedestrian", "plaza"),
        ("campground", "camp_site"),
        ("horticulture", "allotments"),
        ("transportation", "aerodrome"),
    ];
    g.spot("lu", 200.0, 1100.0);
    for (n, (s, c)) in pairs.iter().enumerate() {
        let x = 70.0 * n as f64;
        g.add(
            "land_use",
            &format!("{s}-{c}"),
            rect(x, 0.0, x + 50.0, 50.0),
            json!({"subtype": s, "class": c}),
        );
    }
    let land = [
        ("shrub", "scrub"),
        ("rock", "bare_rock"),
        ("rock", "rock"),
        ("rock", "stone"),
        ("rock", "boulder_field"),
        ("rock", "scree"),
        ("rock", "shingle"),
        ("glacier", "glacier"),
        ("sand", "beach"),
        ("wetland", "marsh"),
        ("rock", "null"),
    ];
    g.spot("ll", 200.0, 900.0);
    for (n, (s, c)) in land.iter().enumerate() {
        let x = 70.0 * n as f64;
        let mut a = json!({"subtype": s, "class": c});
        if *c == "null" {
            a = json!({"subtype": s});
        }
        g.add("land", &format!("{s}-{c}"), rect(x, 0.0, x + 50.0, 50.0), a);
    }
    g.spot("lx", 200.0, 700.0)
        .add("infrastructure", "parking", rect(0.0, 0.0, 50.0, 40.0), json!({"subtype": "transit", "class": "parking"}))
        .add("infrastructure", "bike-parking", rect(100.0, 0.0, 110.0, 5.0), json!({"subtype": "transit", "class": "bicycle_parking"}))
        .add("infrastructure", "parking-point", point(150.0, 0.0), json!({"subtype": "transit", "class": "parking"}))
        .add("land_use", "track", line(&[(200.0, 0.0), (400.0, 0.0)]), json!({"subtype": "recreation", "class": "track"}))
        .add("land_use", "plaza-point", point(450.0, 0.0), json!({"subtype": "pedestrian", "class": "plaza"}))
        .add("land", "peak", point(500.0, 0.0), json!({"subtype": "physical", "class": "peak"}))
        .add("land", "ice-line", line(&[(550.0, 0.0), (650.0, 0.0)]), json!({"subtype": "glacier", "class": "glacier"}))
        .add("land_use", "school-a", rect(700.0, 0.0, 800.0, 100.0), json!({"subtype": "education", "class": "school"}))
        .add("land_use", "school-b", rect(800.0, 0.0, 900.0, 100.0), json!({"subtype": "education", "class": "school"}))
        .add("land_use", "hospital", rect(900.0, 0.0, 1000.0, 100.0), json!({"subtype": "medical", "class": "hospital"}))
        .add("land_use", "tagged", rect(1050.0, 0.0, 1150.0, 100.0), json!({"subtype": "developed", "class": "retail", "source_tags": {"landuse": "retail", "name": "x"}}));
}

/// Segments: ferries dropped, rail flags read and road flags of rail left out, classes not
/// baked, bridges and levels on stretches, widths, tunnels, indoor and covered stretches,
/// malformed and empty stretches, every class and subclass, one-way rules, the graph's nodes.
fn segments(g: &mut Group) {
    let n = json!({});
    g.spot("sf", 200.0, 400.0)
        .add("segment", "ferry", line(&[(0.0, 0.0), (800.0, 0.0)]), json!({"subtype": "water"}))
        .seg("rail-bridge", "standard_gauge", &[(0.0, 50.0), (800.0, 50.0)], &[], json!({"rail_flags": bridge(Some([0.25, 0.75]))}))
        .seg("rail-roadflag", "subway", &[(0.0, 100.0), (800.0, 100.0)], &[], json!({"road_flags": bridge(None)}))
        .seg("stretches", "primary", &[(0.0, 150.0), (1000.0, 150.0)], &[], json!({"road_flags": bridge(Some([0.2, 0.6])), "level_rules": lvl(1, Some([0.4, 0.9]))}))
        .seg("width", "primary", &every(0.0, 300.0, 200.0, 100.0), &[], json!({"width_rules": [{"value": 7.5, "between": null}]}))
        .seg("no-rules", "primary", &[(400.0, 200.0), (700.0, 200.0)], &[], n.clone())
        .seg("subway", "subway", &every(0.0, 300.0, 250.0, 150.0), &[], json!({"rail_flags": [{"values": ["is_tunnel", "is_under_construction"], "between": null}], "level_rules": [{"value": -3, "between": [0.0, 0.5]}, {"value": -5, "between": [0.5, 1.0]}]}))
        .seg("malformed", "primary", &[(0.0, 300.0), (300.0, 300.0)], &[], json!({"road_flags": [{"values": ["is_bridge"], "between": [0.7, 0.2]}, {"values": ["is_bridge"], "between": [0.3, 0.3]}, {"values": ["is_link"], "between": null}], "width_rules": [{"value": 2.5, "between": [0.0, 1.0]}]}))
        .seg("indoor", "footway", &[(0.0, 350.0), (200.0, 350.0)], &[], json!({"road_flags": [{"values": ["is_indoor"], "between": null}]}))
        .seg("covered", "subway", &[(0.0, 400.0), (800.0, 400.0)], &[], json!({"rail_flags": [{"values": ["is_covered"], "between": [0.1, 0.3]}]}))
        .seg("no-length", "primary", &[(900.0, 400.0), (900.04, 400.0)], &[], n.clone())
        .seg("hyperway", "hyperway", &[(0.0, 450.0), (300.0, 450.0)], &[], n.clone())
        .seg("link-flag", "primary", &[(400.0, 450.0), (700.0, 450.0)], &[], json!({"road_flags": [{"values": ["is_link"], "between": null}]}))
        .seg("sidewalk", "footway", &[(800.0, 450.0), (1000.0, 450.0)], &[], json!({"subclass": "sidewalk"}))
        .seg("one-way", "motorway", &[(0.0, 500.0), (300.0, 500.0)], &[], json!({"access_restrictions": [{"access_type": "denied", "when": {"heading": "backward"}, "between": null}]}))
        .seg("bike-way", "primary", &[(400.0, 500.0), (700.0, 500.0)], &[], json!({"access_restrictions": [{"access_type": "denied", "when": {"heading": "backward", "mode": ["bicycle"]}, "between": null}]}))
        .seg("tram-way", "tram", &[(800.0, 500.0), (1000.0, 500.0)], &[], json!({"access_restrictions": [{"access_type": "denied", "when": {"heading": "backward"}, "between": null}]}));
    let road_classes = [
        "bridleway",
        "cycleway",
        "footway",
        "living_street",
        "motorway",
        "path",
        "pedestrian",
        "primary",
        "residential",
        "secondary",
        "service",
        "steps",
        "tertiary",
        "track",
        "trunk",
        "unclassified",
        "unknown",
    ];
    g.spot("sc", 200.0, -200.0);
    for (k, c) in road_classes.iter().enumerate() {
        let y = 25.0 * k as f64;
        g.seg(
            &format!("road-{c}"),
            c,
            &[(0.0, y), (200.0, y)],
            &[],
            json!({}),
        );
    }
    let rail_classes = [
        "funicular",
        "light_rail",
        "monorail",
        "standard_gauge",
        "subway",
        "tram",
        "narrow_gauge",
    ];
    for (k, c) in rail_classes.iter().enumerate() {
        let y = 25.0 * k as f64;
        g.seg(
            &format!("rail-{c}"),
            c,
            &[(300.0, y), (500.0, y)],
            &[],
            json!({}),
        );
    }
    g.add(
        "segment",
        "rail-unknown",
        line(&[(300.0, 200.0), (500.0, 200.0)]),
        json!({"subtype": "rail", "class": "unknown"}),
    );
    let subclasses = [
        "alley",
        "crosswalk",
        "cycle_crossing",
        "driveway",
        "link",
        "parking_aisle",
        "sidewalk",
    ];
    for (k, s) in subclasses.iter().enumerate() {
        let y = 25.0 * k as f64;
        g.seg(
            &format!("sub-{s}"),
            "service",
            &[(600.0, y), (800.0, y)],
            &[],
            json!({"subclass": s}),
        );
    }
    // the graph's nodes: a node in the middle of an edge, a knee, a vertex shared by three
    g.spot("sg", 200.0, -900.0)
        .seg(
            "road",
            "primary",
            &every(0.0, 400.0, 0.0, 100.0),
            &[("a", 0.0), ("m", 0.5), ("b", 1.0)],
            json!({}),
        )
        .seg(
            "side",
            "primary",
            &[(200.0, 0.0), (200.0, 200.0)],
            &[("m", 0.0), ("s", 1.0)],
            json!({}),
        )
        .seg(
            "first",
            "primary",
            &[(500.0, 0.0), (900.0, 0.0)],
            &[("c", 0.0), ("d", 1.0)],
            json!({}),
        )
        .seg(
            "second",
            "primary",
            &[(900.0, 0.0), (1300.0, 0.0)],
            &[("d", 0.0), ("e", 1.0)],
            json!({}),
        )
        .seg(
            "third",
            "primary",
            &[(900.0, 0.0), (900.0, 400.0)],
            &[("d", 0.0)],
            json!({}),
        );
}

/// Heights: decks of each level, bridges without a level, tunnels and open cuts, crossings of
/// road and rail with their humps, ramps on approaches, junctions, decks into tunnels,
/// footbridges with stairs and sidewalks, gates, one-way rules.
fn heights(g: &mut Group) {
    let e = json!({});
    let b1 = json!({"road_flags": bridge(None), "level_rules": lvl(1, None)});
    let spots: Vec<(f64, f64)> = (0..30)
        .map(|k| {
            (
                -1900.0 + 650.0 * f64::from(k % 6),
                -1900.0 + 700.0 * f64::from(k / 6),
            )
        })
        .collect();
    let mut at = spots.into_iter();
    let mut s = |g: &mut Group, tag: &str| {
        let (x, y) = at.next().unwrap();
        g.spot(tag, x, y);
    };
    s(g, "h01");
    g.seg(
        "ground",
        "primary",
        &every(0.0, 100.0, 0.0, 10.0),
        &[],
        e.clone(),
    );
    s(g, "h02");
    g.seg(
        "deck2",
        "primary",
        &every(0.0, 100.0, 0.0, 10.0),
        &[],
        json!({"road_flags": bridge(None), "level_rules": lvl(2, None)}),
    );
    s(g, "h03");
    g.seg(
        "low",
        "footway",
        &every(0.0, 40.0, 0.0, 10.0),
        &[],
        json!({"road_flags": bridge(None)}),
    );
    s(g, "h04");
    g.seg("indoor", "footway", &every(0.0, 100.0, 0.0, 10.0), &[], json!({"road_flags": [{"values": ["is_indoor"], "between": null}], "level_rules": lvl(-1, None)}));
    s(g, "h05");
    g.seg(
        "deck",
        "primary",
        &every(0.0, 100.0, 50.0, 10.0),
        &[],
        b1.clone(),
    )
    .seg(
        "rail",
        "standard_gauge",
        &[(50.0, 0.0), (50.0, 100.0)],
        &[],
        e.clone(),
    );
    s(g, "h06");
    g.seg(
        "rail",
        "standard_gauge",
        &[(250.0, 0.0), (250.0, 500.0)],
        &[],
        e.clone(),
    );
    for (k, lvl_) in [(-150.0, 1), (0.0, 2), (150.0, 3)] {
        g.seg(
            &format!("deck{lvl_}"),
            "primary",
            &[(0.0, 250.0 + k), (500.0, 250.0 - k)],
            &[],
            json!({"road_flags": bridge(None), "level_rules": lvl(lvl_, None)}),
        );
    }
    s(g, "h08");
    g.seg(
        "foot",
        "footway",
        &every(-50.0, 50.0, 0.0, 10.0),
        &[],
        b1.clone(),
    )
    .seg(
        "rail",
        "standard_gauge",
        &[(5.0, -30.0), (5.0, 30.0)],
        &[],
        e.clone(),
    );
    s(g, "h10");
    g.seg(
        "approach",
        "primary",
        &every(-200.0, 0.0, 0.0, 10.0),
        &[("west", 0.0), ("deck", 1.0)],
        e.clone(),
    )
    .seg(
        "deck",
        "primary",
        &every(0.0, 300.0, 0.0, 10.0),
        &[("deck", 0.0), ("east", 1.0)],
        b1.clone(),
    );
    s(g, "h11");
    g.seg(
        "approach",
        "motorway",
        &every(-300.0, 0.0, 0.0, 10.0),
        &[("west", 0.0), ("deck", 1.0)],
        e.clone(),
    )
    .seg(
        "deck",
        "motorway",
        &every(0.0, 300.0, 0.0, 10.0),
        &[("deck", 0.0), ("east", 1.0)],
        b1.clone(),
    );
    s(g, "h12");
    g.seg(
        "a",
        "motorway",
        &[(-260.0, 0.0), (-60.0, 0.0)],
        &[("a", 0.0), ("b", 1.0)],
        e.clone(),
    )
    .seg(
        "b",
        "motorway",
        &[(-60.0, 0.0), (0.0, 0.0)],
        &[("b", 0.0), ("c", 1.0)],
        e.clone(),
    )
    .seg(
        "deck",
        "motorway",
        &[(0.0, 0.0), (300.0, 0.0)],
        &[("c", 0.0)],
        b1.clone(),
    );
    s(g, "h13");
    g.seg(
        "approach",
        "motorway",
        &every(-200.0, 0.0, 0.0, 10.0),
        &[("west", 0.0), ("side", 0.8), ("deck", 1.0)],
        e.clone(),
    )
    .seg(
        "deck",
        "motorway",
        &every(0.0, 300.0, 0.0, 10.0),
        &[("deck", 0.0), ("east", 1.0)],
        b1.clone(),
    )
    .seg(
        "south",
        "primary",
        &[(-40.0, 0.0), (-40.0, -80.0)],
        &[("side", 0.0)],
        e.clone(),
    )
    .seg(
        "north",
        "primary",
        &[(-40.0, 0.0), (-40.0, 80.0)],
        &[("side", 0.0)],
        e.clone(),
    );
    s(g, "h14");
    g.seg("deck-tunnel", "motorway", &every(0.0, 800.0, 0.0, 10.0), &[], json!({"road_flags": [{"values": ["is_bridge"], "between": [0.0, 0.5]}, {"values": ["is_tunnel"], "between": [0.5, 1.0]}], "level_rules": [{"value": 1, "between": [0.0, 0.5]}, {"value": -1, "between": [0.5, 1.0]}]}));
    s(g, "h15");
    g.seg(
        "west",
        "primary",
        &[(-100.0, 0.0), (0.0, 0.0)],
        &[("w", 0.0), ("a", 1.0)],
        e.clone(),
    )
    .seg(
        "cut",
        "primary",
        &every(0.0, 300.0, 0.0, 10.0),
        &[("a", 0.0), ("b", 1.0)],
        json!({"level_rules": lvl(-1, None)}),
    )
    .seg(
        "east",
        "primary",
        &[(300.0, 0.0), (400.0, 0.0)],
        &[("b", 0.0), ("e", 1.0)],
        e.clone(),
    );
    s(g, "h16");
    g.seg(
        "deck",
        "residential",
        &every(0.0, 300.0, 0.0, 10.0),
        &[("j", 1.0)],
        json!({"road_flags": bridge(None)}),
    )
    .seg(
        "east",
        "residential",
        &[(300.0, 0.0), (400.0, 0.0)],
        &[("j", 0.0)],
        e.clone(),
    )
    .seg(
        "north",
        "residential",
        &[(300.0, 0.0), (300.0, 100.0)],
        &[("j", 0.0)],
        e.clone(),
    );
    s(g, "h17");
    g.seg(
        "foot-deck",
        "footway",
        &every(0.0, 30.0, 0.0, 10.0),
        &[("f", 1.0)],
        b1.clone(),
    )
    .seg(
        "foot",
        "footway",
        &every(30.0, 60.0, 0.0, 10.0),
        &[("f", 0.0)],
        e.clone(),
    );
    s(g, "h18");
    g.seg(
        "foot-deck",
        "footway",
        &every(0.0, 30.0, 0.0, 10.0),
        &[("f", 1.0)],
        b1.clone(),
    )
    .seg(
        "steps",
        "steps",
        &every(30.0, 50.0, 0.0, 10.0),
        &[("f", 0.0), ("s", 1.0)],
        b1.clone(),
    )
    .seg(
        "sidewalk",
        "footway",
        &[(50.0, -20.0), (50.0, 0.0), (50.0, 20.0)],
        &[("s", 0.5)],
        e.clone(),
    );
    s(g, "h19");
    g.seg(
        "foot-deck",
        "footway",
        &every(0.0, 30.0, 0.0, 10.0),
        &[("e", 1.0)],
        b1.clone(),
    )
    .seg(
        "sidewalk",
        "footway",
        &[(30.0, -20.0), (30.0, 0.0), (30.0, 20.0)],
        &[("e", 0.5)],
        e.clone(),
    );
    s(g, "h20");
    g.seg(
        "foot-deck",
        "footway",
        &every(0.0, 60.0, 0.0, 10.0),
        &[("v", 0.5)],
        b1.clone(),
    )
    .seg(
        "road",
        "residential",
        &[(30.0, -50.0), (30.0, 0.0)],
        &[("v", 1.0)],
        e.clone(),
    );
    s(g, "h21");
    g.seg(
        "foot-deck",
        "footway",
        &every(0.0, 60.0, 0.0, 10.0),
        &[("v", 0.5)],
        b1.clone(),
    )
    .seg(
        "tunnel",
        "primary",
        &[(30.0, 0.0), (30.0, 50.0), (30.0, 100.0)],
        &[("v", 0.0)],
        json!({"road_flags": tunnel(None), "level_rules": lvl(-1, None)}),
    );
    s(g, "h22");
    g.seg(
        "foot-deck",
        "footway",
        &every(0.0, 30.0, 0.0, 10.0),
        &[("e", 1.0)],
        b1.clone(),
    )
    .seg(
        "foot",
        "footway",
        &every(30.0, 70.0, 0.0, 10.0),
        &[("e", 0.0), ("j", 1.0)],
        e.clone(),
    )
    .seg(
        "north",
        "footway",
        &[(70.0, 0.0), (70.0, 40.0)],
        &[("j", 0.0)],
        e.clone(),
    )
    .seg(
        "east",
        "footway",
        &[(70.0, 0.0), (110.0, 0.0)],
        &[("j", 0.0)],
        e.clone(),
    );
    s(g, "h23");
    g.seg(
        "before",
        "footway",
        &[(0.0, 0.0), (30.0, 0.0)],
        &[("a", 1.0)],
        e.clone(),
    )
    .seg(
        "gate",
        "footway",
        &[(30.0, 0.0), (50.0, 0.0)],
        &[("a", 0.0), ("b", 1.0)],
        json!({"road_flags": tunnel(None)}),
    )
    .seg(
        "after",
        "footway",
        &[(50.0, 0.0), (80.0, 0.0)],
        &[("b", 0.0)],
        e.clone(),
    );
    s(g, "h24");
    g.seg(
        "portal",
        "residential",
        &every(0.0, 600.0, 0.0, 100.0),
        &[],
        json!({"road_flags": tunnel(Some([0.5, 1.0])), "level_rules": lvl(-1, Some([0.5, 1.0]))}),
    );
    s(g, "h25");
    g.seg(
        "viaduct",
        "motorway",
        &[(0.0, 0.0), (400.0, 0.0)],
        &[("m", 0.5)],
        b1.clone(),
    )
    .seg(
        "ramp",
        "motorway",
        &[(200.0, 30.0), (200.0, 0.0)],
        &[("j", 0.0), ("m", 1.0)],
        e.clone(),
    )
    .seg(
        "street",
        "primary",
        &[(150.0, 30.0), (250.0, 30.0)],
        &[("j", 0.5)],
        e.clone(),
    );
    s(g, "h26");
    g.seg(
        "long-edge",
        "primary",
        &[(-500.0, 0.0), (0.0, 0.0)],
        &[("a", 1.0)],
        e.clone(),
    )
    .seg(
        "deck",
        "primary",
        &[(0.0, 0.0), (300.0, 0.0)],
        &[("a", 0.0)],
        b1.clone(),
    );
    s(g, "h27");
    g.seg(
        "approach",
        "primary",
        &every(-200.0, 0.0, 0.0, 10.0),
        &[("west", 0.0), ("mid", 0.9), ("deck", 1.0)],
        e.clone(),
    )
    .seg(
        "deck",
        "primary",
        &every(0.0, 300.0, 0.0, 10.0),
        &[("deck", 0.0), ("east", 1.0)],
        b1.clone(),
    );
    s(g, "h28");
    g.seg(
        "road",
        "primary",
        &every(0.0, 100.0, 0.0, 10.0),
        &[("a", 0.0), ("m", 0.5), ("b", 1.0)],
        e.clone(),
    )
    .seg(
        "side",
        "primary",
        &[(50.0, 0.0), (50.0, 80.0)],
        &[("m", 0.0), ("s", 1.0)],
        e.clone(),
    );
    s(g, "h29");
    // a wiggling line with a bridge over some of its vertices, as the random lines of the
    // Python suite give it
    let wiggle: Vec<(f64, f64)> = (0..12)
        .map(|k| {
            (
                37.0 * f64::from(k) + 3.0 * f64::from(k % 3),
                0.7 * f64::from((k * 7) % 3) - 0.7,
            )
        })
        .collect();
    g.seg(
        "free",
        "primary",
        &wiggle,
        &[],
        json!({"road_flags": bridge(Some([0.3, 0.6])), "level_rules": lvl(2, Some([0.3, 0.6]))}),
    );
    s(g, "h30");
    g.seg(
        "steep",
        "primary",
        &[(0.0, 0.0), (380.0, 0.0)],
        &[("j", 1.0)],
        e.clone(),
    )
    .seg(
        "short",
        "primary",
        &[(380.0, 0.0), (400.0, 0.0)],
        &[("j", 0.0), ("t", 1.0)],
        e.clone(),
    )
    .seg(
        "stub",
        "primary",
        &[(380.0, -100.0), (380.5, -100.0)],
        &[("j", 1.0)],
        e.clone(),
    )
    .seg(
        "tunnel",
        "primary",
        &[(400.0, 0.0), (800.0, 0.0)],
        &[("t", 0.0)],
        json!({"road_flags": tunnel(None), "level_rules": lvl(-1, None)}),
    );
}

/// Long lines: a viaduct of 5 km over one railway, and a viaduct beyond the reach of a ramp.
fn long_lines(g: &mut Group) {
    let b1 = json!({"road_flags": bridge(None), "level_rules": lvl(1, None)});
    g.spot("h07", -5000.0, 500.0)
        .seg(
            "viaduct",
            "motorway",
            &every(-2500.0, 2500.0, 0.0, 100.0),
            &[("w", 0.0), ("mid", 0.5), ("e", 1.0)],
            b1.clone(),
        )
        .seg(
            "rail",
            "standard_gauge",
            &[(50.0, -100.0), (50.0, 100.0)],
            &[],
            json!({}),
        );
    g.spot("h09", -5000.0, -500.0)
        .seg(
            "viaduct",
            "motorway",
            &every(0.0, 10000.0, 0.0, 100.0),
            &[("start", 0.0), ("end", 1.0)],
            b1,
        )
        .seg(
            "ramp",
            "primary",
            &[(-300.0, 0.0), (0.0, 0.0)],
            &[("ramp", 0.0), ("start", 1.0)],
            json!({}),
        )
        .seg(
            "rail",
            "standard_gauge",
            &[(8000.0, -100.0), (8000.0, 100.0)],
            &[],
            json!({}),
        )
        .seg(
            "tunnel",
            "primary",
            &[(10000.0, 0.0), (11000.0, 0.0)],
            &[("end", 0.0)],
            json!({"road_flags": tunnel(None), "level_rules": lvl(-2, None)}),
        )
        .seg(
            "over",
            "motorway",
            &[(4000.0, -200.0), (4000.0, 200.0)],
            &[],
            json!({"road_flags": bridge(None), "level_rules": lvl(2, None)}),
        );
}

/// The graph's situations on tile borders, infrastructure, road points and terrain points.
fn points_and_graph(g: &mut Group) {
    // the graph: a junction on the border x = 0, a vertex and a connector on it, a border
    // inside an edge, a one-way road, a footbridge's node held at two heights
    g.spot("gj", 0.0, 1500.0)
        .seg(
            "west",
            "primary",
            &[(-600.0, 0.0), (0.0, 0.0)],
            &[("w", 0.0), ("j", 1.0)],
            json!({}),
        )
        .seg(
            "east",
            "primary",
            &[(0.0, 0.0), (600.0, 0.0)],
            &[("j", 0.0), ("e", 1.0)],
            json!({}),
        )
        .seg(
            "north-east",
            "primary",
            &[(0.0, 0.0), (300.0, 300.0)],
            &[("j", 0.0), ("ne", 1.0)],
            json!({}),
        );
    g.spot("gv", 0.0, 1000.0).seg(
        "across",
        "primary",
        &[(-500.0, 0.0), (0.0, 0.0), (500.0, 0.0)],
        &[("m0", 0.0), ("mb", 0.5), ("m1", 1.0)],
        json!({}),
    );
    g.spot("gn", 300.0, 0.0).seg(
        "north",
        "primary",
        &[(0.0, -600.0), (0.0, -300.0), (0.0, 200.0), (0.0, 600.0)],
        &[("n0", 0.0), ("nm", 0.25), ("n1", 1.0)],
        json!({}),
    );
    g.spot("go", -800.0, 700.0)
        .seg("one-way", "primary", &[(0.0, 0.0), (600.0, 0.0)], &[("o0", 0.0), ("o1", 1.0)], json!({"access_restrictions": [{"access_type": "denied", "when": {"heading": "backward"}, "between": null}]}));
    g.spot("gf", 0.0, -1500.0)
        .seg(
            "footbridge",
            "footway",
            &[(-100.0, 0.0), (0.0, 0.0), (100.0, 0.0)],
            &[("fa", 0.0), ("v", 0.5), ("fe", 1.0)],
            json!({"road_flags": bridge(None), "level_rules": lvl(1, None)}),
        )
        .seg(
            "footway",
            "footway",
            &[(0.0, -100.0), (0.0, 0.0), (0.0, 100.0)],
            &[("w0", 0.0), ("v", 0.5), ("w1", 1.0)],
            json!({}),
        );
    // infrastructure of several geometries
    let i = "infrastructure";
    g.spot("in", -1800.0, -1800.0)
        .add(
            i,
            "pier",
            line(&[(0.0, 0.0), (50.0, 0.0)]),
            json!({"subtype": "pier", "class": "pier"}),
        )
        .add(
            i,
            "tower",
            point(10.0, 10.0),
            json!({"subtype": "power", "class": "power_tower", "height": 42.0}),
        )
        .add(
            i,
            "bench",
            point(20.0, 20.0),
            json!({"subtype": "pedestrian", "class": "bench"}),
        )
        .add(
            i,
            "power-line",
            S::MultiLine(vec![
                vec![(100.0, 0.0), (400.0, 0.0), (400.0, 200.0)],
                vec![(700.0, 200.0), (1000.0, 250.0)],
            ]),
            json!({"subtype": "power", "class": "power_line"}),
        )
        .add(
            i,
            "bridge-area",
            holed([0.0, 300.0, 400.0, 600.0], [100.0, 400.0, 300.0, 500.0]),
            json!({"subtype": "bridge", "class": "bridge"}),
        )
        .add(
            i,
            "bridge-line",
            line(&[(500.0, 300.0), (600.0, 300.0)]),
            json!({"subtype": "bridge", "class": "viaduct"}),
        )
        .add(
            i,
            "support",
            point(550.0, 350.0),
            json!({"subtype": "bridge", "class": "bridge_support"}),
        )
        .add(
            i,
            "quay",
            S::MultiPoly(vec![
                vec![sq(700.0, 300.0, 100.0)],
                vec![sq(900.0, 300.0, 100.0)],
            ]),
            json!({"subtype": "quay"}),
        )
        .add(
            i,
            "poles",
            S::MultiLine(vec![vec![(1100.0, 300.0), (1110.0, 310.0)]]),
            json!({"subtype": "power", "class": "power_pole"}),
        )
        .add(
            i,
            "pole",
            point(1150.0, 300.0),
            json!({"subtype": "power", "class": "power_pole"}),
        )
        .add(
            i,
            "mystery",
            point(1200.0, 300.0),
            json!({"subtype": "power", "class": "mystery"}),
        )
        .add(
            i,
            "pagoda",
            point(1250.0, 300.0),
            json!({"subtype": "tower", "class": "pagoda"}),
        )
        .add(
            i,
            "zigzag",
            line(&[
                (0.0, 700.0),
                (100.0, 700.2),
                (200.0, 700.0),
                (300.0, 700.2),
                (400.0, 700.0),
            ]),
            json!({"subtype": "power", "class": "minor_line"}),
        )
        .add(
            i,
            "lamp",
            point(500.0, 700.0),
            json!({"subtype": "transportation", "class": "street_lamp", "height": 6.0}),
        )
        .add(
            i,
            "long",
            line(&[(600.0, 800.0), (3100.0, 820.0)]),
            json!({"subtype": "power", "class": "power_line"}),
        )
        .add(
            i,
            "on-corner",
            point(1800.0, 1800.0),
            json!({"subtype": "power", "class": "power_tower", "height": 30.0}),
        );
    // road points: each marking of a crossing, stops and give-ways, a crossing as a line
    let markings: [Value; 14] = [
        json!({"crossing:markings": "zebra", "crossing": "uncontrolled"}),
        json!({"crossing": "unmarked"}),
        json!({"crossing": "marked;uncontrolled"}),
        json!(null),
        json!({"crossing:markings": "ladder:skewed"}),
        json!({"crossing:markings": "zebra:double"}),
        json!({"crossing:markings": "yes"}),
        json!({"crossing:markings": "no", "crossing": "marked"}),
        json!({"crossing:markings": "lines"}),
        json!({"crossing:markings": "dashes"}),
        json!({"crossing:markings": "dots"}),
        json!({"crossing:markings": "surface"}),
        json!({"crossing:markings": "half_ladder"}),
        json!({"crossing:markings": "pictograms"}),
    ];
    g.spot("rp", -1800.0, -1000.0);
    for (k, tags) in markings.iter().enumerate() {
        let x = 20.0 * k as f64;
        let mut a = json!({"subtype": "transportation", "class": "crossing"});
        if !tags.is_null() {
            a["source_tags"] = tags.clone();
        }
        g.add(i, &format!("crossing{k}"), point(x, 0.0), a);
    }
    g.add(i, "stop", point(0.0, 50.0), json!({"subtype": "transportation", "class": "stop", "source_tags": {"highway": "stop", "direction": "forward"}}))
        .add(i, "give-way", point(20.0, 50.0), json!({"subtype": "transportation", "class": "give_way"}))
        .add(i, "crossing-line", line(&[(40.0, 50.0), (44.0, 54.0)]), json!({"subtype": "transportation", "class": "crossing"}))
        .add(i, "bus-stop", point(60.0, 50.0), json!({"subtype": "transit", "class": "bus_stop"}))
        .add(i, "west", point(-50.0, 50.0), json!({"subtype": "transportation", "class": "crossing"}));
    // terrain points: each kind, with and without an elevation, lines and polygons left out
    let kinds = [
        ("physical", "peak"),
        ("physical", "saddle"),
        ("physical", "volcano"),
        ("physical", "hill"),
        ("physical", "cliff"),
        ("physical", "cave_entrance"),
        ("rock", "stone"),
        ("rock", "rock"),
        ("physical", "spring"),
    ];
    g.spot("tp", -1800.0, -600.0);
    for (k, (s, c)) in kinds.iter().enumerate() {
        let x = 20.0 * k as f64;
        g.add("land", c, point(x, 0.0), json!({"subtype": s, "class": c}));
    }
    g.add(
        "land",
        "rock-null",
        point(200.0, 0.0),
        json!({"subtype": "rock"}),
    )
    .add(
        "land",
        "peak-elevation",
        point(0.0, 50.0),
        json!({"subtype": "physical", "class": "peak", "elevation": 3190}),
    )
    .add(
        "land",
        "saddle-elevation",
        point(20.0, 50.0),
        json!({"subtype": "physical", "class": "saddle", "elevation": 2996}),
    )
    .add(
        "land",
        "spring-2",
        point(40.0, 50.0),
        json!({"subtype": "physical", "class": "spring"}),
    )
    .add(
        "land",
        "valley-line",
        line(&[(60.0, 50.0), (100.0, 50.0)]),
        json!({"subtype": "physical", "class": "valley"}),
    )
    .add(
        "land",
        "scree-area",
        poly(&[(120.0, 50.0), (160.0, 50.0), (160.0, 90.0)]),
        json!({"subtype": "rock", "class": "scree"}),
    )
    .add(
        "land",
        "peak-west",
        point(-60.0, 50.0),
        json!({"subtype": "physical", "class": "peak", "elevation": 120}),
    );
}

/// Tiles: lines cut at borders, at a vertex on a border, through a tile corner, back and
/// forth across a border, decks and tunnels across borders and chunks; areas clipped at
/// borders; points on borders and corners.
fn tiles(g: &mut Group) {
    let e = json!({});
    let b1 = json!({"road_flags": bridge(None), "level_rules": lvl(1, None)});
    g.spot("tc", -1000.0, 0.0)
        .seg("vertex-on-border", "primary", &[(500.0, 10.0), (1000.0, 200.0), (1500.0, 30.0)], &[], e.clone())
        .seg("corner", "primary", &[(700.0, -300.0), (1300.0, 300.0)], &[], e.clone())
        .seg("back", "primary", &[(500.0, 400.0), (1000.0, 400.0), (1000.0, 500.0), (500.0, 500.0)], &[], e.clone())
        .seg("zigzag", "path", &[(900.0, 600.0), (1100.0, 610.0), (900.0, 620.0), (1100.0, 630.0), (900.0, 640.0), (1100.0, 650.0)], &[], e.clone())
        .add("segment", "two-parts", S::MultiLine(vec![
            vec![(100.0, 700.0), (200.0, 790.0)],
            vec![(1500.0, 700.0), (2500.0, 700.0)],
        ]), json!({"subtype": "road", "class": "primary"}))
        .seg("deck-across", "primary", &every(800.0, 2200.0, -500.0, 100.0), &[], json!({"road_flags": bridge(Some([0.2, 0.8])), "level_rules": lvl(1, Some([0.2, 0.8]))}))
        .seg("tunnel-across", "primary", &[(200.0, -700.0), (600.0, -700.0), (1400.0, -700.0), (1800.0, -700.0)], &[], json!({"road_flags": tunnel(Some([0.25, 0.75])), "level_rules": lvl(-1, Some([0.25, 0.75]))}))
        .seg("tunnel-all", "primary", &[(500.0, -900.0), (1200.0, -900.0), (1800.0, -900.0), (2500.0, -900.0)], &[], json!({"road_flags": tunnel(None), "level_rules": lvl(-1, None)}))
        .seg("ramp-out", "primary", &[(500.0, -1100.0), (1500.0, -1100.0)], &[], json!({"road_flags": bridge(Some([0.5, 1.0])), "level_rules": lvl(1, Some([0.5, 1.0]))}))
        .seg("deck-three", "primary", &every(500.0, 3000.0, -1300.0, 100.0), &[], b1)
        .add("water", "river-in-tile", line(&[(100.0, -1500.0), (200.0, -1400.0)]), json!({"subtype": "river", "class": "canal"}));
    g.spot("ta", -1000.0, 1100.0)
        .add(
            "water",
            "triangle",
            poly(&[(600.0, 0.0), (1000.0, 100.0), (600.0, 200.0)]),
            json!({"subtype": "lake", "class": "lake"}),
        )
        .add(
            "land_use",
            "park-holed",
            S::Poly(vec![
                [
                    (400.0, 300.0),
                    (1600.0, 300.0),
                    (1600.0, 700.0),
                    (400.0, 700.0),
                ]
                .to_vec(),
                [
                    (800.1, 400.0),
                    (1200.3, 450.1),
                    (1199.7, 600.2),
                    (799.9, 650.3),
                ]
                .to_vec(),
            ]),
            json!({"subtype": "park", "class": "park"}),
        )
        .add(
            "water",
            "u-shape",
            poly(&[
                (200.0, 750.0),
                (1500.0, 750.0),
                (1500.0, 850.0),
                (200.0, 850.0),
                (200.0, 830.0),
                (1200.0, 830.0),
                (1200.0, 770.0),
                (200.0, 770.0),
            ]),
            json!({"subtype": "lake", "class": "lake"}),
        )
        .add(
            "land",
            "tree-corner",
            point(1000.0, -100.0 + 0.0),
            json!({"subtype": "tree"}),
        );
    g.spot("tt", 0.0, 0.0)
        .add(
            "land",
            "tree-anchor",
            point(0.0, 0.0),
            json!({"subtype": "tree"}),
        )
        .add(
            "building",
            "centre-on-border",
            rect(-100.0, -1800.0, 100.0, -1700.0),
            json!({}),
        )
        .add(
            "building",
            "wide",
            rect(-1500.0, -1600.0, 600.0, -1500.0),
            json!({}),
        )
        .add(
            "building",
            "split-parts",
            S::MultiPoly(vec![
                vec![sq(-300.0, -1400.0, 200.0)],
                vec![sq(200.0, -1400.0, 300.0)],
            ]),
            json!({}),
        );
}

/// The case of the situations: every group as an area of its own, baked with identifiers, the
/// road graph and every infrastructure type, and joined.
pub fn case() -> Def {
    type Fill = fn(&mut Group);
    let groups: Vec<(&'static str, P, [f64; 2], Fill)> = vec![
        ("s-layers", [139.30, 35.30], [4000.0, 4000.0], |g| {
            buildings(g);
            green(g);
            water(g);
            walls(g);
            land_use(g);
            segments(g);
        }),
        ("s-heights", [139.45, 35.30], [4000.0, 4000.0], heights),
        ("s-long", [139.60, 35.30], [12000.0, 2000.0], long_lines),
        (
            "s-points",
            [139.75, 35.30],
            [4000.0, 4000.0],
            points_and_graph,
        ),
        ("s-tiles", [139.90, 35.30], [4000.0, 4000.0], tiles),
    ];
    let mut d = Def::new("situations");
    let mut rows = Rows::new();
    let mut keys = vec![];
    for (key, anchor, size, fill) in groups {
        let mut g = Group::new(key, anchor, size);
        fill(&mut g);
        for (k, v) in std::mem::take(&mut g.rows) {
            rows.entry(k).or_default().extend(v);
        }
        d.area(
            g.key,
            &format!(
                "anchor = {}\nsize_m = [{}, {}]\n",
                py_json(&json!(anchor)).unwrap(),
                g.size[0],
                g.size[1]
            ),
        );
        keys.push(key);
    }
    d.rows = Some(rows);
    let types = py_json(&json!(crate::cases::all_infrastructure_types())).unwrap();
    d.settings_with(
        "bake.toml",
        vec![],
        &[("segments", "graph = true")],
        &format!("\n[infrastructure]\ntypes = {types}\n"),
    );
    d.fetch(&keys, "bake.toml");
    for k in &keys {
        d.city("bake", k, &["--ids"], "bake.toml", "baked");
        d.city("join", k, &["--ids"], "bake.toml", "baked");
    }
    d
}

/// The rows of the situations release, by type.
pub fn rows() -> Rows {
    case().rows.unwrap_or_default()
}
