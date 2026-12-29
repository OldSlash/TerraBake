//! The bake cases: each a synthetic input (a release, areas, settings, elevation tiles) and the
//! steps that bake it, checked by the tests against `testdata/expected/<case>.json`. The
//! inputs can be written into a folder (`terrabake-dev case <name> <folder>`) so that another
//! baker can be run on them.
//!
//! In a step, `@` is the case's folder and `@server` the base URL of the local server of the
//! case's elevation tiles.
use crate::{
    elevation::{self, BOSTON, JAPAN, Routes, TerrainArea},
    files::{py_json, settings_text},
    release::{
        Feature, Geom, P, Place, RELEASE, Rows, TOKYO, feature, flags, osm, rich_rows, road,
        write_release,
    },
};
use anyhow::{Context, Result};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
};

/// One step of a case.
#[derive(Clone, Debug)]
pub enum Step {
    /// a run of the baker with these arguments
    Run(Vec<String>),
    /// an edit of the files of a folder by the developer kit (`edit` names it)
    Edit(String, String),
}

impl Step {
    pub fn json(&self) -> Value {
        match self {
            Step::Run(a) => json!({"run": a}),
            Step::Edit(name, folder) => json!({"edit": name, "folder": folder}),
        }
    }
}

/// How the case is run again with four workers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Replay {
    /// the steps but the fetches, into `@/baked4/`
    Baked,
    /// every step, the data folder `@/data4/` too (a world run keeps its markers there)
    All,
}

/// A bake case.
pub struct Def {
    pub name: String,
    pub rows: Option<Rows>,
    /// (relative path, bytes): areas, settings and other inputs
    pub files: Vec<(String, Vec<u8>)>,
    pub tiles: Option<Routes>,
    pub steps: Vec<Step>,
    pub replay: Replay,
}

impl Def {
    pub(crate) fn new(name: &str) -> Self {
        Self {
            name: name.to_owned(),
            rows: None,
            files: vec![],
            tiles: None,
            steps: vec![],
            replay: Replay::Baked,
        }
    }
    pub(crate) fn file(&mut self, path: &str, text: impl Into<Vec<u8>>) -> &mut Self {
        self.files.push((path.to_owned(), text.into()));
        self
    }
    pub(crate) fn area(&mut self, key: &str, text: &str) -> &mut Self {
        self.file(
            &format!("areas/{key}.toml"),
            format!("name = \"{key}\"\n{text}"),
        )
    }
    pub(crate) fn bake_settings(
        &mut self,
        name: &str,
        changes: Vec<(&str, &str, Value)>,
    ) -> &mut Self {
        self.settings_with(name, changes, &[], "")
    }
    pub(crate) fn settings_with(
        &mut self,
        name: &str,
        changes: Vec<(&str, &str, Value)>,
        insert: &[(&str, &str)],
        tail: &str,
    ) -> &mut Self {
        // the joins hold what the tiles do, but for the case of the corrections
        let mut changes = changes;
        if changes
            .iter()
            .all(|(table, ..)| *table != "data_enhancement")
        {
            changes.push(("data_enhancement", "enabled", json!(false)));
        }
        let text = settings_text(&crate::repo().join("bake.toml"), &changes, insert, tail)
            .expect("the shipped settings take these keys");
        self.file(name, text)
    }
    pub(crate) fn run(&mut self, args: &[&str]) -> &mut Self {
        self.steps
            .push(Step::Run(args.iter().map(|s| (*s).to_owned()).collect()));
        self
    }
    /// The city fetch of `areas` from the case's release with the bake settings `settings`.
    pub(crate) fn fetch(&mut self, areas: &[&str], settings: &str) -> &mut Self {
        let mut a = vec!["fetch"];
        a.extend(areas);
        let s = format!("@/{settings}");
        a.extend([
            "--source",
            "@/bucket",
            "--release",
            RELEASE,
            "--data-dir",
            "@/data",
            "--areas-dir",
            "@/areas",
            "--bake-settings",
            &s,
        ]);
        self.run(&a)
    }
    /// A city command (`bake`, `join`) of an area with its options into `@/<out>`.
    pub(crate) fn city(
        &mut self,
        command: &str,
        area: &str,
        extra: &[&str],
        settings: &str,
        out: &str,
    ) -> &mut Self {
        let s = format!("@/{settings}");
        let o = format!("@/{out}");
        let mut a = vec![command, area];
        a.extend(extra);
        a.extend([
            "--data-dir",
            "@/data",
            "--areas-dir",
            "@/areas",
            "--settings",
            &s,
            "--baked-dir",
            &o,
        ]);
        self.run(&a)
    }
    /// A terrain command (`fetch-terrain`, `bake-terrain`) of areas into `@/<out>`.
    pub(crate) fn terrain(
        &mut self,
        command: &str,
        areas: &[&str],
        settings: &str,
        out: &str,
    ) -> &mut Self {
        let s = format!("@/{settings}");
        let o = format!("@/{out}");
        let mut a = vec![command];
        a.extend(areas);
        a.extend([
            "--settings",
            "@/terrain.toml",
            "--bake-settings",
            &s,
            "--areas-dir",
            "@/areas",
            "--data-dir",
            "@/data",
        ]);
        if command != "fetch-terrain" {
            a.extend(["--baked-dir", &o]);
        }
        self.run(&a)
    }
    pub(crate) fn edit(&mut self, name: &str, folder: &str) -> &mut Self {
        self.steps
            .push(Step::Edit(name.to_owned(), format!("@/{folder}")));
        self
    }

    /// Write the case's inputs into `folder`: the release in `bucket/`, the files, the tiles in
    /// `tiles/` and `case.json` with the steps.
    pub fn write(&self, folder: &Path) -> Result<()> {
        fs::create_dir_all(folder)?;
        if let Some(rows) = &self.rows {
            write_release(&folder.join("bucket"), RELEASE, rows, None)?;
        }
        for (rel, data) in &self.files {
            let p = folder.join(rel);
            fs::create_dir_all(p.parent().context("no parent")?)?;
            fs::write(p, data)?;
        }
        if let Some(t) = &self.tiles {
            for (path, data) in t {
                let p = folder.join("tiles").join(path.trim_start_matches('/'));
                fs::create_dir_all(p.parent().context("no parent")?)?;
                fs::write(p, data)?;
            }
        }
        let steps: Vec<Value> = self.steps.iter().map(Step::json).collect();
        fs::write(
            folder.join("case.json"),
            serde_json::to_string_pretty(&json!({"name": self.name, "steps": steps}))?,
        )?;
        Ok(())
    }
}

/// `@` and `@server` filled in.
pub fn fill(text: &str, folder: &Path, server: &str) -> String {
    let root = folder.to_string_lossy().replace('\\', "/");
    text.replace("@server", server).replace('@', &root)
}

// ------------------------------------------------------------------------- inputs

fn area_anchor(anchor: P, size: f64) -> String {
    format!(
        "anchor = {}\nsize_m = [{size}, {size}]\n",
        py_json(&json!(anchor)).unwrap()
    )
}

fn tiles_text(tiles: &[[i64; 3]]) -> String {
    format!("tiles = {}\n", py_json(&json!(tiles)).unwrap())
}

fn rows(pairs: Vec<(&'static str, Vec<Feature>)>) -> Rows {
    pairs.into_iter().collect()
}

fn src(id: &str) -> Value {
    osm(id)
}

/// The tile of strip `strip`, edge `size`, holding latitude 47° N on the strip's meridian.
fn row_at_47(strip: i64, size: f64) -> (Place, i64) {
    let place = Place::new([strip as f64 + 0.5, 0.0]);
    let y = place.forward([strip as f64 + 0.5, 47.0])[1];
    (place, (y / size).floor() as i64)
}

const SIZES: [f64; 3] = [500.0, 1000.0, 2000.0];

/// The point cases of the rich rows: 4 x 4 km around Tokyo's anchor in tiles of `size` m and
/// chunks of 2 x 2 tiles, the bake with identifiers, its join with identifiers, and a bake that
/// joins as it bakes and keeps no tile.
fn point_case(size: f64) -> Def {
    let mut d = Def::new(&format!("point-{size}"));
    d.rows = Some(rich_rows(&Place::new(TOKYO)));
    d.area("synthetic", &area_anchor(TOKYO, 4000.0));
    let common = vec![
        ("tiles", "size_m", json!(size)),
        ("tiles", "chunk", json!(2)),
        ("format", "block_m", json!(2000)),
        ("buildings", "floor_height_m", json!(3)),
        ("heights", "low_bridge_m", json!(3)),
        ("walls", "wall_m", json!(2)),
        ("tolerance_m", "segments", json!(1)),
        ("buildings.class_height_m", "house", json!(6)),
    ];
    let mut joined = common.clone();
    joined.push(("output", "join", json!(true)));
    joined.push(("output", "keep_tiles", json!(false)));
    d.bake_settings("bake.toml", common)
        .bake_settings("bake-join.toml", joined)
        .fetch(&["synthetic"], "bake.toml")
        .city("bake", "synthetic", &["--ids"], "bake.toml", "baked/tiles")
        .city("join", "synthetic", &["--ids"], "bake.toml", "baked/tiles")
        .city("bake", "synthetic", &[], "bake-join.toml", "baked/joined");
    d
}

/// What the corrections find in a town: a street between walks that lie at unequal distances from it, over the border of
/// two tiles, a tree on it and one beside it, a roof over it, and a passage for walkers through a house.
fn corrected_rows(p: &Place) -> Rows {
    let mut rows = rich_rows(p);
    let sources = || osm("w2@1");
    let mut add = |kind: &'static str, more: Vec<Feature>| {
        rows.entry(kind).or_default().extend(more);
    };
    let walk = |id: &str, y: f64| {
        let line = p.line(&[(-700.0, y), (700.0, y)]);
        road(id, line, "footway", &[])
    };
    let street = p.line(&[(-700.0, 800.0), (700.0, 800.0)]);
    let passage = p.line(&[(300.0, 900.0), (300.0, 940.0)]);
    add(
        "segment",
        vec![
            road("s-street", street, "residential", &[]),
            walk("s-walk-left", 805.0),
            walk("s-walk-right", 791.0),
            road("s-passage", passage, "footway", &[])
                .with("road_flags", flags(&["is_covered"], Some([0.2, 0.8]))),
        ],
    );
    let house = |id: &str, class: &str, at: [f64; 4]| {
        let ring = p.rect(at[0], at[1], at[2], at[3]);
        feature(id, ring, json!({"class": class, "sources": sources()}))
    };
    add(
        "building",
        vec![
            house("b-roof", "roof", [100.0, 788.0, 130.0, 812.0]),
            house("b-passage", "apartments", [280.0, 908.0, 320.0, 932.0]),
        ],
    );
    let tree = |id: &str, x: f64, y: f64| {
        feature(
            id,
            p.point(x, y),
            json!({"subtype": "tree", "sources": sources()}),
        )
    };
    add(
        "land",
        vec![tree("t-on", 200.0, 804.0), tree("t-beside", 200.0, 850.0)],
    );
    rows
}

/// The rows of `corrected_rows` around Tokyo's anchor, baked and joined in one step with the data enhanced and without, then joined again
/// from the tiles kept.
fn corrections_case() -> Def {
    let mut d = Def::new("corrections");
    d.rows = Some(corrected_rows(&Place::new(TOKYO)));
    d.area("synthetic", &area_anchor(TOKYO, 4000.0));
    let on = ("data_enhancement", "enabled", json!(true));
    let joined = vec![
        ("output", "join", json!(true)),
        ("output", "keep_tiles", json!(true)),
        on.clone(),
    ];
    let plain = vec![
        ("output", "join", json!(true)),
        ("data_enhancement", "enabled", json!(false)),
    ];
    d.bake_settings("bake.toml", vec![on])
        .bake_settings("bake-join.toml", joined)
        .bake_settings("bake-plain.toml", plain)
        .fetch(&["synthetic"], "bake.toml")
        .city("bake", "synthetic", &["--ids"], "bake-join.toml", "baked")
        .city("bake", "synthetic", &[], "bake-plain.toml", "plain")
        .city("bake", "synthetic", &["--ids"], "bake.toml", "again")
        .city("join", "synthetic", &["--ids"], "bake.toml", "again");
    d
}

/// The rich rows in grid mode, the area by its anchor.
fn grid_case() -> Def {
    let mut d = Def::new("grid");
    d.rows = Some(rich_rows(&Place::new(TOKYO)));
    d.area("synthetic", &area_anchor(TOKYO, 4000.0));
    d.bake_settings("bake.toml", vec![("tiles", "mode", json!("grid"))])
        .fetch(&["synthetic"], "bake.toml")
        .city("bake", "synthetic", &["--ids"], "bake.toml", "baked")
        .city("join", "synthetic", &["--ids"], "bake.toml", "baked");
    d
}

/// A grid set of one chunk of 8 x 8 tiles of 4 km, 32 km wide across the central meridian of
/// strip 8 at 47° N, given by its tiles, with a building, a tree and a crossing 2 to 9 m south
/// of the middle of the chunk's north edge.
fn wide_chunk() -> Def {
    let (strip, size) = (8, 4000.0);
    let (place, j) = row_at_47(strip, size);
    let j0 = j - 4;
    let north = (j0 + 8) as f64 * size;
    let tiles: Vec<[i64; 3]> = (-4..4)
        .flat_map(|i| (j0..j0 + 8).map(move |j| [strip, i, j]))
        .collect();
    let mut d = Def::new("wide-chunk");
    d.rows = Some(rows(vec![
        (
            "building",
            vec![feature(
                "b-edge",
                place.rect(-3.5, north - 9.0, 3.5, north - 2.0),
                json!({"sources": src("b-edge")}),
            )],
        ),
        (
            "land",
            vec![feature(
                "t-edge",
                place.point(10.0, north - 5.0),
                json!({"subtype": "tree", "sources": src("t-edge")}),
            )],
        ),
        (
            "infrastructure",
            vec![feature(
                "rp-edge",
                place.point(-10.0, north - 5.0),
                json!({"subtype": "transportation", "class": "crossing", "sources": src("rp-edge")}),
            )],
        ),
    ]));
    d.area("wide", &tiles_text(&tiles));
    d.bake_settings(
        "bake.toml",
        vec![
            ("tiles", "mode", json!("grid")),
            ("tiles", "size_m", json!(size)),
            ("tiles", "chunk", json!(8)),
        ],
    )
    .fetch(&["wide"], "bake.toml")
    .city("bake", "wide", &["--ids"], "bake.toml", "baked");
    d
}

/// One feature of each infrastructure type of the type table, points in a row and a power line
/// and a bridge outline among them.
fn infrastructure_rows(p: &Place) -> Vec<Feature> {
    let classes: Value = serde_json::from_str(include_str!("../../native/classes.json")).unwrap();
    let mut types: Vec<(String, String)> = vec![];
    for key in classes["infra"].as_object().unwrap().keys() {
        let (t, c) = key.split_once('/').unwrap();
        if !types.iter().any(|(x, _)| x == t) {
            types.push((t.to_owned(), c.to_owned()));
        }
    }
    types
        .into_iter()
        .enumerate()
        .map(|(n, (t, c))| {
            let x = -850.0 + 100.0 * n as f64;
            let g = match t.as_str() {
                "power" => p.line(&[(x, -1700.0), (x + 60.0, -1650.0), (x + 120.0, -1700.0)]),
                "bridge" => p.rect(x, -1720.0, x + 40.0, -1680.0),
                _ => p.point(x, -1700.0),
            };
            let class = if t == "power" { "minor_line".to_owned() } else { c };
            feature(
                &format!("i-{t}"),
                g,
                json!({"subtype": t, "class": class, "height": 12.5, "sources": src(&format!("i-{t}"))}),
            )
        })
        .collect()
}

pub(crate) fn all_infrastructure_types() -> Vec<String> {
    let classes: Value = serde_json::from_str(include_str!("../../native/classes.json")).unwrap();
    let mut types: Vec<String> = vec![];
    for key in classes["infra"].as_object().unwrap().keys() {
        let t = key.split_once('/').unwrap().0.to_owned();
        if !types.contains(&t) {
            types.push(t);
        }
    }
    types
}

/// The rich rows with the road graph and identifiers, and one feature of every
/// infrastructure type baked with every type on.
fn graph_infrastructure() -> Def {
    let p = Place::new(TOKYO);
    let mut r = rich_rows(&p);
    r.get_mut("infrastructure")
        .unwrap()
        .extend(infrastructure_rows(&p));
    let mut d = Def::new("graph-infrastructure");
    d.rows = Some(r);
    d.area("synthetic", &area_anchor(TOKYO, 4000.0));
    let types = py_json(&json!(all_infrastructure_types())).unwrap();
    d.settings_with(
        "bake.toml",
        vec![],
        &[("segments", "graph = true")],
        &format!("\n[infrastructure]\ntypes = {types}\n"),
    )
    .fetch(&["synthetic"], "bake.toml")
    .city("bake", "synthetic", &["--ids"], "bake.toml", "baked")
    .city("join", "synthetic", &["--ids"], "bake.toml", "baked");
    d
}

/// The rich rows, the segment layer alone.
fn roads_alone() -> Def {
    let mut d = Def::new("roads-alone");
    d.rows = Some(rich_rows(&Place::new(TOKYO)));
    d.area("synthetic", &area_anchor(TOKYO, 4000.0));
    d.bake_settings("bake.toml", vec![])
        .fetch(&["synthetic"], "bake.toml")
        .city(
            "bake",
            "synthetic",
            &["--layers", "segments", "--ids"],
            "bake.toml",
            "baked",
        );
    d
}

/// The optional fields of a bake.
pub const EXTRAS: [&str; 5] = [
    "street_names",
    "places",
    "roof_shape",
    "facade_material",
    "num_floors",
];

/// The rich rows with named roads, building fields and places, baked with one optional field
/// (`field`), with every one (`all`) or with none (`base`).
fn extras_case(field: &str) -> Def {
    let p = Place::new(TOKYO);
    let mut r = crate::release::demo_rows(&p);
    let road_name = "\u{6674}\u{6d77}\u{901a}\u{308a} / Harumi-d\u{14d}ri";
    {
        let b = &mut r.get_mut("building").unwrap()[1];
        b.attrs.insert("roof_shape".into(), json!(" "));
        b.attrs.insert("num_floors".into(), json!(-1));
    }
    let s = r.get_mut("segment").unwrap();
    s.push(road(
        "unnamed",
        p.line(&[(10.0, 140.0), (400.0, 140.0)]),
        "primary",
        &[],
    ));
    s.push(
        road(
            "across",
            p.line(&[(-200.0, 120.0), (300.0, 120.0)]),
            "primary",
            &[],
        )
        .with("names", json!({"primary": road_name})),
    );
    let fields: Vec<&str> = match field {
        "base" => vec![],
        "all" => EXTRAS.to_vec(),
        f => vec![f],
    };
    let mut d = Def::new(&format!("extras-{field}"));
    d.rows = Some(r);
    d.area(
        "demo",
        &format!(
            "anchor = {}\nsize_m=[2000,2000]\n",
            py_json(&json!(TOKYO)).unwrap()
        ),
    );
    let changes = fields.iter().map(|f| ("extras", *f, json!(true))).collect();
    d.bake_settings("bake.toml", changes)
        .fetch(&["demo"], "bake.toml")
        .city("bake", "demo", &[], "bake.toml", "baked");
    d
}

/// A paired case of `native/tests/offline.py`: 4 x 4 tiles of 1 km around Tokyo's anchor with
/// the shipped settings, `changes` over them and `tail` appended, baked with identifiers.
fn paired(name: &str, r: Rows, changes: Vec<(&str, &str, Value)>, tail: &str) -> Def {
    let mut d = Def::new(name);
    d.rows = Some(r);
    d.area(name, &area_anchor(TOKYO, 4000.0));
    d.settings_with("bake.toml", changes, &[], tail)
        .fetch(&[name], "bake.toml")
        .city("bake", name, &["--ids"], "bake.toml", "baked");
    d
}

fn infrastructure_order() -> Def {
    let p = Place::new(TOKYO);
    let mut r = rich_rows(&p);
    r.get_mut("infrastructure").unwrap().extend([
        feature(
            "i-power",
            p.line(&[(-600.0, 800.0), (600.0, 900.0)]),
            json!({"subtype": "power", "class": "minor_line", "sources": src("i-power")}),
        ),
        feature(
            "i-tower",
            p.point(250.0, -250.0),
            json!({"subtype": "tower", "class": "observation", "sources": src("i-tower")}),
        ),
    ]);
    paired(
        "infra",
        r,
        vec![],
        "\n[infrastructure]\ntypes = [\"tower\", \"power\", \"tower\"]\n",
    )
}

fn rail(p: &Place, id: &str, line: &[(f64, f64)]) -> Feature {
    feature(
        id,
        p.line(line),
        json!({"subtype": "rail", "class": "standard_gauge", "sources": src(id)}),
    )
}

fn level(v: i64) -> Value {
    json!([{"value": v, "between": null}])
}

fn edges_along_one_line() -> Def {
    let p = Place::new(TOKYO);
    let r = rows(vec![(
        "segment",
        vec![
            rail(&p, "r-under", &[(200.0, 300.0), (400.0, 300.0)]),
            road(
                "s-on",
                p.line(&[(200.0, 300.0), (400.0, 300.0)]),
                "primary",
                &[],
            )
            .with("level_rules", level(1)),
            rail(&p, "r-beside", &[(200.0, 600.0), (400.0, 600.0)]),
            road(
                "s-beside",
                p.line(&[(200.0, 605.0), (400.0, 605.0)]),
                "primary",
                &[],
            )
            .with("level_rules", level(1)),
        ],
    )]);
    paired("along", r, vec![], "")
}

fn light_deck() -> Def {
    let p = Place::new(TOKYO);
    let r = rows(vec![(
        "segment",
        vec![
            rail(&p, "r-under", &[(300.0, 0.0), (300.0, 600.0)]),
            road(
                "s-foot",
                p.line(&[(0.0, 300.0), (600.0, 300.0)]),
                "footway",
                &[],
            )
            .with("road_flags", flags(&["is_bridge"], Some([0.3, 0.7])))
            .with("level_rules", json!([{"value": 1, "between": [0.3, 0.7]}])),
        ],
    )]);
    paired(
        "light",
        r,
        vec![("heights", "light_deck_thickness_m", json!(1.5))],
        "",
    )
}

fn low_bridge_zero() -> Def {
    let p = Place::new(TOKYO);
    let r = rows(vec![(
        "segment",
        vec![
            road(
                "s-low",
                p.line(&[(0.0, 300.0), (600.0, 300.0)]),
                "primary",
                &[],
            )
            .with("road_flags", flags(&["is_bridge"], Some([0.3, 0.7]))),
        ],
    )]);
    paired(
        "lowbridge",
        r,
        vec![("heights", "low_bridge_m", json!(0))],
        "",
    )
}

fn two_parts() -> Def {
    let p = Place::new(TOKYO);
    let two = Geom::MultiLine(vec![
        p.path(&[(0.0, 300.0), (200.0, 300.0)]),
        p.path(&[(300.0, 300.0), (500.0, 300.0)]),
    ]);
    let r = rows(vec![(
        "segment",
        vec![
            road("s-two", two, "primary", &[]),
            road(
                "s-one",
                p.line(&[(0.0, 600.0), (500.0, 600.0)]),
                "primary",
                &[],
            ),
        ],
    )]);
    paired("parts", r, vec![], "")
}

fn three_numbers() -> Def {
    let p = Place::new(TOKYO);
    let widths =
        json!([{"value": 9.0, "between": [0.0, 0.5, 1.0]}, {"value": 4.0, "between": null}]);
    let r = rows(vec![(
        "segment",
        vec![
            road(
                "s-wide",
                p.line(&[(0.0, 300.0), (600.0, 300.0)]),
                "primary",
                &[],
            )
            .with("width_rules", widths),
        ],
    )]);
    paired("stretch", r, vec![], "")
}

fn links() -> Def {
    let p = Place::new(TOKYO);
    let r = rows(vec![(
        "segment",
        vec![
            road(
                "s-named",
                p.line(&[(0.0, 300.0), (600.0, 300.0)]),
                "motorway",
                &[],
            )
            .with("subclass", json!("no_such_subclass"))
            .with("road_flags", flags(&["is_link"], None)),
            road(
                "s-empty",
                p.line(&[(0.0, 600.0), (600.0, 600.0)]),
                "motorway",
                &[],
            )
            .with("road_flags", flags(&["is_link"], Some([0.4, 0.4]))),
        ],
    )]);
    paired("links", r, vec![], "")
}

fn long_hump() -> Def {
    let p = Place::new(TOKYO);
    let deck = p.line(&[
        (-2500.0137, -300.0291),
        (-1234.5678, -299.9817),
        (2499.9871, -300.0473),
    ]);
    let r = rows(vec![(
        "segment",
        vec![
            rail(&p, "r-cross", &[(123.4567, -800.0), (123.4567, 200.0)]),
            road("s-long", deck, "primary", &[]).with("level_rules", level(1)),
        ],
    )]);
    paired("hump", r, vec![], "")
}

/// Levels above 0 without a bridge flag: a tram that streets on the ground meet and one crosses
/// without a connector, a viaduct over five streets, a railway on a bank.
fn levels_alone() -> Def {
    let p = Place::new(TOKYO);
    let street = |id: &str, x: f64, y: f64, links: &[(&str, f64)]| {
        let line = p.line(&[(x, y - 50.0), (x, y), (x, y + 50.0)]);
        road(id, line, "residential", links)
    };
    let stops: Vec<f64> = (-5..=5).map(|k| 100.0 * f64::from(k)).collect();
    let mut line = vec![(-600.0, 300.0)];
    line.extend(stops.iter().map(|&x| (x, 300.0)));
    line.push((600.0, 300.0));
    let names: Vec<String> = (0..stops.len()).map(|k| format!("tram-{k}")).collect();
    let links: Vec<Value> = names
        .iter()
        .zip(&stops)
        .map(|(id, x)| json!({"connector_id": id, "at": (x + 600.0) / 1200.0}))
        .collect();
    let tram = feature(
        "r-tram",
        p.line(&line),
        json!({"subtype": "rail", "class": "tram", "connectors": links, "sources": src("r-tram"),
            "level_rules": level(1)}),
    );
    let mut segments = vec![
        tram,
        street("s-between", 50.0, 300.0, &[]),
        rail(&p, "r-viaduct", &[(-900.0, -300.0), (900.0, -300.0)]).with("level_rules", level(1)),
        rail(&p, "r-bank", &[(-400.0, 700.0), (400.0, 700.0)]).with("level_rules", level(1)),
    ];
    for (id, &x) in names.iter().zip(&stops) {
        segments.push(street(&format!("s-{id}"), x, 300.0, &[(id, 0.5)]));
    }
    for k in 0..5 {
        let x = -180.0 + 90.0 * f64::from(k);
        segments.push(street(&format!("s-under-{k}"), x, -300.0, &[]));
    }
    paired("levels", rows(vec![("segment", segments)]), vec![], "")
}

/// Bridges as the data give them: a road of five lanes with its walks, whose infrastructure row
/// names the record of the stretch on the bridge, in an outline; stairs drawn a level over it; a
/// street that states the width of the whole street; and a row whose lanes are no number.
fn bridges() -> Def {
    let p = Place::new(TOKYO);
    let on = |record: &str, from: f64, to: f64| {
        let mut entry = src(record)[0].clone();
        entry["between"] = json!([from, to]);
        entry
    };
    let bridge = |f: Feature, v: i64| {
        f.with("road_flags", flags(&["is_bridge"], None))
            .with("level_rules", level(v))
    };
    let deck = p.line(&[
        (-400.0, 0.0),
        (-150.0, 0.0),
        (0.0, 0.0),
        (150.0, 0.0),
        (400.0, 0.0),
    ]);
    let middle = Some([0.3125, 0.6875]);
    let segments = vec![
        road("s-deck", deck, "primary", &[("w", 0.3125), ("e", 0.6875)])
            .with("road_flags", flags(&["is_bridge"], middle))
            .with("level_rules", json!([{"value": 1, "between": middle}]))
            .with(
                "sources",
                json!([
                    on("w1@1", 0.0, 0.3125),
                    on("w2@1", 0.3125, 0.6875),
                    on("w1@1", 0.6875, 1.0)
                ]),
            ),
        bridge(
            road(
                "s-walk",
                p.line(&[(-149.0, 12.0), (0.0, 12.0), (149.0, 12.0)]),
                "footway",
                &[("top", 0.5)],
            ),
            1,
        ),
        bridge(
            road(
                "s-stairs",
                p.line(&[(0.0, 12.0), (0.0, 20.0)]),
                "steps",
                &[("top", 0.0), ("foot", 1.0)],
            ),
            2,
        ),
        road(
            "s-path",
            p.line(&[(-90.0, 20.0), (0.0, 20.0), (90.0, 20.0)]),
            "footway",
            &[("foot", 0.5)],
        ),
        // streets at both ends of the bridge, to which it comes down
        road(
            "s-west",
            p.line(&[(-150.0, -100.0), (-150.0, 0.0), (-150.0, 100.0)]),
            "residential",
            &[("w", 0.5)],
        ),
        road(
            "s-east",
            p.line(&[(150.0, -100.0), (150.0, 0.0), (150.0, 100.0)]),
            "residential",
            &[("e", 0.5)],
        ),
        // two lanes, and the 30.5 m from house to house
        bridge(
            road(
                "s-street",
                p.line(&[(-400.0, 400.0), (400.0, 400.0)]),
                "primary",
                &[],
            ),
            1,
        )
        .with("width_rules", json!([{"value": 30.5, "between": null}])),
        bridge(
            road(
                "s-odd",
                p.line(&[(-400.0, 700.0), (400.0, 700.0)]),
                "primary",
                &[],
            ),
            1,
        ),
    ];
    let row = |id: &str, record: &str, line: &[(f64, f64)], lanes: &str| {
        let tags = json!({"bridge": "yes", "highway": "primary", "lanes": lanes});
        feature(
            id,
            p.line(line),
            json!({"subtype": "bridge", "class": "bridge", "sources": src(record), "source_tags": tags}),
        )
    };
    let infrastructure = vec![
        row("i-deck", "w2@1", &[(-150.0, 0.0), (150.0, 0.0)], "5"),
        row(
            "i-street",
            "s-street",
            &[(-400.0, 400.0), (400.0, 400.0)],
            "2",
        ),
        row("i-odd", "s-odd", &[(-400.0, 700.0), (400.0, 700.0)], "2;3"),
        feature(
            "i-outline",
            p.rect(-152.0, -14.0, 152.0, 15.0),
            json!({"subtype": "bridge", "class": "bridge", "sources": src("i-outline")}),
        ),
    ];
    let r = rows(vec![
        ("segment", segments),
        ("infrastructure", infrastructure),
    ]);
    paired("bridges", r, vec![], "")
}

fn small_loop() -> Def {
    let p = Place::new(TOKYO);
    let ring = [
        (500.0, 500.0),
        (500.3, 500.67),
        (501.0, 500.95),
        (501.7, 500.67),
        (502.0, 500.0),
        (501.7, 499.33),
        (501.0, 499.05),
        (500.3, 499.33),
        (500.0, 500.0),
    ];
    let r = rows(vec![(
        "segment",
        vec![road("s-loop", p.line(&ring), "service", &[])],
    )]);
    paired("loop", r, vec![], "")
}

fn crossing_markings() -> Def {
    let p = Place::new(TOKYO);
    let crossing = |id: &str, x: f64, tags: Value| {
        feature(
            id,
            p.point(x, 300.0),
            json!({"subtype": "transportation", "class": "crossing", "source_tags": tags, "sources": src(id)}),
        )
    };
    let r = rows(vec![(
        "infrastructure",
        vec![
            crossing("c-dashes", 100.0, json!({"crossing:markings": "dashes:x"})),
            crossing("c-yes", 200.0, json!({"crossing:markings": "yes:left"})),
            crossing(
                "c-informal",
                300.0,
                json!({"crossing": "informal", "crossing_ref": "zebra"}),
            ),
        ],
    )]);
    paired("markings", r, vec![], "")
}

fn first_dataset() -> Def {
    let p = Place::new(TOKYO);
    let mut entries = src("b-first");
    entries[0]["dataset"] = Value::Null;
    entries
        .as_array_mut()
        .unwrap()
        .extend(src("b-first").as_array().unwrap().clone());
    let r = rows(vec![(
        "building",
        vec![feature(
            "b-first",
            p.rect(100.0, 100.0, 120.0, 120.0),
            json!({"sources": entries}),
        )],
    )]);
    paired("firstset", r, vec![], "")
}

fn piece_distances() -> Def {
    let p = Place::new(TOKYO);
    let three = |y: f64| {
        Geom::MultiLine(vec![
            p.path(&[(-900.0, y), (-600.0, y)]),
            p.path(&[(-500.0, y + 50.0), (-499.7, y + 50.2), (-500.0, y + 50.0)]),
            p.path(&[(-400.0, y), (400.0, y + 30.0)]),
        ])
    };
    let r = rows(vec![
        (
            "infrastructure",
            vec![feature(
                "i-wall3",
                three(-500.0),
                json!({"subtype": "barrier", "class": "wall", "sources": src("i-wall3")}),
            )],
        ),
        (
            "water",
            vec![feature(
                "w-river3",
                three(-700.0),
                json!({"subtype": "river", "class": "river", "sources": src("w-river3")}),
            )],
        ),
    ]);
    paired("pieces", r, vec![], "")
}

fn bowtie_building() -> Def {
    let p = Place::new(TOKYO);
    let ring = crate::release::ring(&[
        p.at(100.0, 100.0),
        p.at(130.0, 130.0),
        p.at(130.0, 100.0),
        p.at(100.0, 130.0),
        p.at(100.0, 100.0),
    ]);
    let r = rows(vec![(
        "building",
        vec![
            feature(
                "b-bowtie",
                Geom::Polygon(vec![ring]),
                json!({"sources": src("b-bt")}),
            ),
            feature(
                "b-plain",
                p.rect(200.0, 100.0, 220.0, 120.0),
                json!({"sources": src("w1@1")}),
            ),
        ],
    )]);
    paired(
        "bowtie",
        r,
        vec![("buildings", "min_area_m2", json!(0))],
        "",
    )
}

fn split_part() -> Def {
    let p = Place::new(TOKYO);
    let notch = [
        (100.0, 100.5),
        (115.0, 100.25),
        (130.0, 100.5),
        (130.0, 110.0),
        (115.5, 110.0),
        (115.0, 100.4),
        (114.5, 110.0),
        (100.0, 110.0),
        (100.0, 100.5),
    ];
    let shape = Geom::MultiPolygon(vec![
        vec![p.rect_ring(200.0, 100.0, 220.0, 120.0)],
        vec![crate::release::ring(&p.path(&notch))],
    ]);
    let r = rows(vec![(
        "building",
        vec![feature("b-neck", shape, json!({"sources": src("w1@1")}))],
    )]);
    paired("split", r, vec![], "")
}

/// The latitude where meridian 9 meets northing 5 207 km in strip 9's system.
pub const SLIVER_LAT: f64 = 46.996686507096115;

/// A grid area given by `ring` near meridian 9 with a building at 8.995° E, the ring's mean
/// latitude.
fn tiles_paired(key: &str, ring: &[P]) -> Def {
    let lat = ring.iter().map(|p| p[1]).sum::<f64>() / ring.len() as f64;
    let place = Place::new([8.995, lat]);
    let mut d = Def::new(&format!("outline-{key}"));
    d.rows = Some(rows(vec![(
        "building",
        vec![feature(
            &format!("b-{key}"),
            place.rect(-10.0, -10.0, 10.0, 10.0),
            json!({"sources": src(&format!("b-{key}"))}),
        )],
    )]));
    d.area(
        key,
        &format!("polygon = {}\n", py_json(&json!(ring)).unwrap()),
    );
    d.bake_settings("bake.toml", vec![("tiles", "mode", json!("grid"))])
        .fetch(&[key], "bake.toml")
        .city("bake", key, &["--ids"], "bake.toml", "baked");
    d
}

fn strip_without_tile() -> Def {
    let lat = SLIVER_LAT;
    tiles_paired(
        "sliver",
        &[[8.99, lat - 0.001], [9.0000001, lat], [8.99, lat + 0.001]],
    )
}

fn line_in_tile() -> Def {
    tiles_paired(
        "line",
        &[
            [8.99, 47.003],
            [9.0000001, 47.003],
            [9.0000001, 47.004],
            [8.99, 47.004],
        ],
    )
}

/// Tiles of 1 km around Tokyo's anchor with the road graph: a road that goes east over the
/// border x = 0 and comes back (three pieces) and a park across that border (two pieces),
/// baked; then the edit `edit` of its tiles and the join.
fn fold_case(name: &str, edit: &str) -> Def {
    let p = Place::new(TOKYO);
    let mut d = Def::new(name);
    d.rows = Some(rows(vec![
        (
            "segment",
            vec![road(
                "s-fold",
                p.line(&[
                    (-100.0, 300.0),
                    (40.0, 300.0),
                    (40.0, 320.0),
                    (-100.0, 320.0),
                ]),
                "primary",
                &[("c1", 0.0), ("c2", 1.0)],
            )],
        ),
        (
            "land_use",
            vec![feature(
                "lu-across",
                p.rect(-200.0, 500.0, 200.0, 600.0),
                json!({"subtype": "park", "class": "park", "sources": src("lu-across")}),
            )],
        ),
    ]));
    d.area("fold", &area_anchor(TOKYO, 4000.0));
    d.settings_with(
        "bake.toml",
        vec![("tiles", "size_m", json!(1000.0))],
        &[("segments", "graph = true")],
        "",
    )
    .fetch(&["fold"], "bake.toml")
    .city("bake", "fold", &["--ids"], "bake.toml", "baked")
    .edit(edit, "baked")
    .city("join", "fold", &["--ids"], "bake.toml", "baked");
    d
}

/// A grid whose `set.json` has a terrain part and an area of two tiles there without terrain
/// tiles: its city is joined alone.
fn grid_without_terrain() -> Def {
    let (strip, size) = (8, 1000.0);
    let (place, j) = row_at_47(strip, size);
    let tiles = [[strip, 0, j], [strip, 1, j]];
    let mut d = Def::new("grid-without-terrain");
    d.rows = Some(rows(vec![(
        "building",
        vec![feature(
            "b-across",
            place.rect(
                900.0,
                j as f64 * size + 400.0,
                1100.0,
                j as f64 * size + 420.0,
            ),
            json!({"sources": src("b-across")}),
        )],
    )]));
    d.area("near", &tiles_text(&tiles));
    d.bake_settings(
        "bake.toml",
        vec![
            ("tiles", "mode", json!("grid")),
            ("tiles", "size_m", json!(size)),
        ],
    )
    .fetch(&["near"], "bake.toml")
    .city("bake", "near", &[], "bake.toml", "baked")
    .edit("terrain_part", "baked")
    .city("join", "near", &[], "bake.toml", "baked");
    d
}

// ------------------------------------------------------------------------- terrain cases

fn terrain_settings_text(cell: f64) -> String {
    elevation::settings_text("@server", false, "zoom = 15", cell)
}

/// A point set of 100 m tiles of a tiny area: its city baked from a release without
/// features, its terrain fetched from the case's tiles and baked, and both joined.
fn terrain_point(name: &str, area: &TerrainArea, tiles: Routes) -> Def {
    let mut d = Def::new(name);
    d.rows = Some(Rows::new());
    d.tiles = Some(tiles);
    d.file(&format!("areas/{}.toml", area.key), area.text());
    d.file("terrain.toml", terrain_settings_text(5.0));
    d.bake_settings("bake.toml", vec![("tiles", "size_m", json!(100.0))])
        .fetch(&[area.key], "bake.toml")
        .city("bake", area.key, &["--ids"], "bake.toml", "baked")
        .terrain("fetch-terrain", &[area.key], "bake.toml", "baked")
        .edit("terrain_date", "data")
        .terrain("bake-terrain", &[area.key], "bake.toml", "baked")
        .city(
            "join",
            area.key,
            &["--ids", "--terrain-settings", "@/terrain.toml"],
            "bake.toml",
            "baked",
        );
    d
}

fn terrain_png() -> Result<Def> {
    let mut t = Routes::new();
    elevation::serve_japan(&mut t, JAPAN.bbox, Some(139.751), None)?;
    Ok(terrain_point("terrain-png", &JAPAN, t))
}

fn terrain_webp() -> Result<Def> {
    let mut t = Routes::new();
    elevation::serve_boston(&mut t, &[("us1zz", 1.0), ("glo30", 30.0)])?;
    Ok(terrain_point("terrain-webp", &BOSTON, t))
}

/// Tokyo's tiny area in grid mode, GSI's tiles over it, city and terrain baked and joined.
fn terrain_grid() -> Result<Def> {
    let mut t = Routes::new();
    elevation::serve_japan(&mut t, JAPAN.bbox, None, None)?;
    let mut d = Def::new("terrain-grid");
    d.rows = Some(Rows::new());
    d.tiles = Some(t);
    d.file(&format!("areas/{}.toml", JAPAN.key), JAPAN.text());
    d.file("terrain.toml", terrain_settings_text(5.0));
    d.bake_settings(
        "bake.toml",
        vec![
            ("tiles", "size_m", json!(100.0)),
            ("tiles", "mode", json!("grid")),
        ],
    )
    .fetch(&[JAPAN.key], "bake.toml")
    .city("bake", JAPAN.key, &[], "bake.toml", "baked")
    .terrain("fetch-terrain", &[JAPAN.key], "bake.toml", "baked")
    .edit("terrain_date", "data")
    .terrain("bake-terrain", &[JAPAN.key], "bake.toml", "baked")
    .city(
        "join",
        JAPAN.key,
        &["--terrain-settings", "@/terrain.toml"],
        "bake.toml",
        "baked",
    );
    Ok(d)
}

/// The column of zoom-15 tiles at 42.355° N whose next column is absent (`terrain_parity.py`).
const M: i64 = 4957;
const LAT: f64 = 42.355;

fn lon_of(x: i64, z: u32) -> f64 {
    x as f64 / f64::from(1u32 << z) * 360.0 - 180.0
}

/// Mapterhorn tiles over `bbox`: zoom 15 (20 m) without the column 2M + 1, zoom 14 (30 m)
/// everywhere.
fn serve_edge(t: &mut Routes, bbox: [f64; 4]) -> Result<()> {
    t.insert(
        "/mt/download_urls.json".into(),
        br#"{"version": "9.9.9"}"#.to_vec(),
    );
    let index = elevation::tiles_over(bbox, 12, 0.002)
        .into_iter()
        .map(|(x, y)| {
            (
                (12, x, y),
                elevation::coverage_json(&[("us1zz", 1.0), ("glo30", 30.0)]),
            )
        })
        .collect();
    t.insert(
        "/mt/coverage-index.pmtiles".into(),
        elevation::pmtiles(&index)?,
    );
    let fine = elevation::terrarium_webp(&vec![vec![20.0; 512]; 512])?;
    let coarse = elevation::terrarium_webp(&vec![vec![30.0; 512]; 512])?;
    for (x, y) in elevation::tiles_over(bbox, 15, 0.002) {
        if x != 2 * M + 1 {
            t.insert(format!("/mt/15/{x}/{y}.webp"), fine.clone());
        }
    }
    for (x, y) in elevation::tiles_over(bbox, 14, 0.002) {
        t.insert(format!("/mt/14/{x}/{y}.webp"), coarse.clone());
    }
    Ok(())
}

fn box_area(key: &'static str, bbox: [f64; 4], size: [f64; 2]) -> TerrainArea {
    TerrainArea {
        key,
        name: key,
        bbox,
        anchor: [(bbox[0] + bbox[2]) / 2.0, (bbox[1] + bbox[3]) / 2.0],
        size_m: size,
    }
}

/// A terrain bake on the edge of an absent column of Mapterhorn's finest zoom, at a spacing of
/// 0.5 m: the points east of it from zoom 14.
fn terrain_edge() -> Result<Def> {
    let boundary = lon_of(2 * M + 2, 15);
    let narrow = box_area(
        "edge",
        [boundary - 0.0009, LAT, boundary + 0.0009, LAT + 0.0011],
        [150.0, 120.0],
    );
    let mut t = Routes::new();
    serve_edge(
        &mut t,
        [
            narrow.bbox[0] - 0.02,
            LAT - 0.01,
            narrow.bbox[2] + 0.02,
            LAT + 0.01,
        ],
    )?;
    let mut d = Def::new("terrain-edge");
    d.rows = Some(Rows::new());
    d.tiles = Some(t);
    d.file("areas/edge.toml", narrow.text());
    d.file("terrain.toml", terrain_settings_text(0.5));
    d.bake_settings("bake.toml", vec![("tiles", "size_m", json!(100.0))])
        .fetch(&["edge"], "bake.toml")
        .city("bake", "edge", &[], "bake.toml", "baked")
        .terrain("fetch-terrain", &["edge"], "bake.toml", "baked")
        .edit("terrain_date", "data")
        .terrain("bake-terrain", &["edge"], "bake.toml", "baked");
    Ok(d)
}

/// An area 1 100 m long east of the absent column (`wide-edge`): what the terrain fetch stores
/// (zoom 14 under the absent column and its east side) and the terrain baked from it.
fn terrain_fetch_edge() -> Result<Def> {
    let wide = box_area(
        "wide-edge",
        [
            lon_of(2 * M + 1, 15) + 0.0005,
            LAT,
            lon_of(2 * M + 5, 15) - 0.0005,
            LAT + 0.0011,
        ],
        [3600.0, 120.0],
    );
    let mut t = Routes::new();
    serve_edge(
        &mut t,
        [
            wide.bbox[0] - 0.01,
            LAT - 0.01,
            wide.bbox[2] + 0.01,
            LAT + 0.01,
        ],
    )?;
    let mut d = Def::new("terrain-fetch-edge");
    d.rows = Some(Rows::new());
    d.tiles = Some(t);
    d.file("areas/wide-edge.toml", wide.text());
    d.file("terrain.toml", terrain_settings_text(5.0));
    d.bake_settings("bake.toml", vec![("tiles", "size_m", json!(100.0))])
        .fetch(&["wide-edge"], "bake.toml")
        .city("bake", "wide-edge", &[], "bake.toml", "baked")
        .terrain("fetch-terrain", &["wide-edge"], "bake.toml", "baked")
        .edit("terrain_date", "data")
        .edit("terrain_tiles", "baked")
        .terrain("bake-terrain", &["wide-edge"], "bake.toml", "baked");
    Ok(d)
}

/// The rich rows and a bridge from south to north across y = 0, its ground ends 150 m from 0.
fn bridge_rows(p: &Place) -> Rows {
    let mut r = rich_rows(p);
    r.get_mut("segment").unwrap().extend([
        road(
            "t-south",
            p.line(&[(50.0, -400.0), (50.0, -150.0)]),
            "primary",
            &[("t1", 1.0)],
        ),
        road(
            "t-bridge",
            p.line(&[(50.0, -150.0), (50.0, 150.0)]),
            "primary",
            &[("t1", 0.0), ("t2", 1.0)],
        )
        .with("road_flags", flags(&["is_bridge"], None))
        .with("level_rules", level(1)),
        road(
            "t-north",
            p.line(&[(50.0, 150.0), (50.0, 400.0)]),
            "primary",
            &[("t2", 0.0)],
        ),
    ]);
    r
}

/// An area of 200 m around Tokyo's anchor baked with `[output] join` and no tiles kept, city
/// then terrain.
fn terrain_join() -> Result<Def> {
    let p = Place::new(TOKYO);
    let w = p.at(-600.0, -600.0);
    let e = p.at(600.0, 600.0);
    let mut t = Routes::new();
    elevation::serve_japan(&mut t, [w[0], w[1], e[0], e[1]], None, None)?;
    let mut d = Def::new("terrain-join");
    d.rows = Some(bridge_rows(&p));
    d.tiles = Some(t);
    d.area(
        "joined",
        &format!(
            "anchor = {}\nsize_m = [200, 200]\n",
            py_json(&json!(TOKYO))?
        ),
    );
    d.file("terrain.toml", terrain_settings_text(5.0));
    d.bake_settings(
        "bake.toml",
        vec![
            ("tiles", "size_m", json!(100.0)),
            ("output", "join", json!(true)),
            ("output", "keep_tiles", json!(false)),
        ],
    )
    .fetch(&["joined"], "bake.toml")
    .terrain("fetch-terrain", &["joined"], "bake.toml", "baked")
    .edit("terrain_date", "data")
    .city("bake", "joined", &[], "bake.toml", "baked")
    .terrain("bake-terrain", &["joined"], "bake.toml", "baked");
    Ok(d)
}

/// Two areas of strip 139 given by tiles, south and north of Tokyo's anchor, their terrain
/// baked, then the city of the south one baked from the release with a bridge across the two.
fn terrain_city() -> Result<Def> {
    let p = Place::new(TOKYO);
    let grid = terrabake_native::dev::Grid::new([139.5, 0.0], Some(139), 100.0, 0.1)?;
    let tiles_of = |ys: &mut dyn Iterator<Item = i64>| {
        let mut found = std::collections::BTreeSet::new();
        for y in ys {
            for x in [-50.0, 50.0, 150.0] {
                let [gx, gy] = grid.forward(p.at(x, y as f64));
                found.insert([
                    139,
                    (gx / 100.0).floor() as i64,
                    (gy / 100.0).floor() as i64,
                ]);
            }
        }
        found
    };
    let south = tiles_of(&mut (-400..-40).step_by(20));
    let north: Vec<[i64; 3]> = tiles_of(&mut (40..400).step_by(20))
        .into_iter()
        .filter(|t| !south.contains(t))
        .collect();
    let south: Vec<[i64; 3]> = south.into_iter().collect();
    let w = p.at(-600.0, -600.0);
    let e = p.at(600.0, 600.0);
    let mut t = Routes::new();
    elevation::serve_japan(&mut t, [w[0], w[1], e[0], e[1]], None, None)?;
    let mut d = Def::new("terrain-city");
    d.rows = Some(bridge_rows(&p));
    d.tiles = Some(t);
    let list = |ts: &[[i64; 3]]| {
        ts.iter()
            .map(|t| format!("{t:?}"))
            .collect::<Vec<_>>()
            .join(", ")
    };
    d.file(
        "areas/south.toml",
        format!("name = \"south\"\ntiles = [{}]\n", list(&south)),
    );
    d.file(
        "areas/north.toml",
        format!("name = \"north\"\ntiles = [{}]\n", list(&north)),
    );
    d.file("terrain.toml", terrain_settings_text(5.0));
    d.bake_settings(
        "bake.toml",
        vec![
            ("tiles", "size_m", json!(100.0)),
            ("tiles", "mode", json!("grid")),
        ],
    )
    .fetch(&["south", "north"], "bake.toml")
    .city("bake", "north", &[], "bake.toml", "baked")
    .city("bake", "south", &[], "bake.toml", "baked")
    .terrain("fetch-terrain", &["south", "north"], "bake.toml", "baked")
    .edit("terrain_date", "data")
    .terrain("bake-terrain", &["south"], "bake.toml", "baked")
    .terrain("bake-terrain", &["north"], "bake.toml", "baked")
    .city("bake", "south", &[], "bake.toml", "baked");
    Ok(d)
}

/// A tiny box 3 km east of the tiny area of Tokyo, past its terrain fetch.
const FAR: TerrainArea = TerrainArea {
    key: "far-tokyo",
    name: "A tiny box 3 km east of the first",
    bbox: [139.7835, 35.6800, 139.7855, 35.6815],
    anchor: [139.7845, 35.68075],
    size_m: [150.0, 120.0],
};

/// Tokyo's tiny area and the far one in strip 139 (tiles of 100 m), the tiny area's east tile
/// holding a deck whose anchor lies in the far area's first tile, past the tiny area's fetch;
/// their terrain baked in the order `first` then the other.
fn terrain_anchors(first: &str) -> Result<Def> {
    let mut t = Routes::new();
    elevation::serve_japan(&mut t, [139.7490, 35.6795, 139.7870, 35.6820], None, None)?;
    let mut d = Def::new(&format!("terrain-anchors-{first}"));
    d.rows = Some(Rows::new());
    d.tiles = Some(t);
    d.file(&format!("areas/{}.toml", JAPAN.key), JAPAN.text());
    d.file(&format!("areas/{}.toml", FAR.key), FAR.text());
    d.file("terrain.toml", terrain_settings_text(5.0));
    let second = if first == JAPAN.key {
        FAR.key
    } else {
        JAPAN.key
    };
    d.bake_settings(
        "bake.toml",
        vec![
            ("tiles", "size_m", json!(100.0)),
            ("tiles", "mode", json!("grid")),
        ],
    )
    .fetch(&[JAPAN.key, FAR.key], "bake.toml")
    .city("bake", FAR.key, &[], "bake.toml", "baked")
    .edit("mark_tiles", "baked")
    .city("bake", JAPAN.key, &[], "bake.toml", "baked")
    .edit("deck_tile", "baked")
    .terrain("fetch-terrain", &[JAPAN.key, FAR.key], "bake.toml", "baked")
    .edit("terrain_date", "data")
    .terrain("bake-terrain", &[first], "bake.toml", "baked")
    .terrain("bake-terrain", &[second], "bake.toml", "baked");
    Ok(d)
}

// ------------------------------------------------------------------------- the world

/// The anchor of the six-tile world, and its tiles: three in a row on each side of 35° N.
pub const WORLD_ANCHOR: P = [135.3, 35.0];

pub fn six_tiles() -> Result<Vec<[i64; 3]>> {
    let g = terrabake_native::dev::Grid::new([135.5, 0.0], Some(135), 1000.0, 0.1)?;
    let [x, y] = g.forward(WORLD_ANCHOR);
    let (i0, j0) = ((x / 1000.0).floor() as i64, (y / 1000.0).floor() as i64);
    let lat = g.inverse([(i0 as f64 + 0.5) * 1000.0, (j0 as f64 + 0.5) * 1000.0])[1];
    let rows = if lat < 35.0 {
        [j0, j0 + 1]
    } else {
        [j0 - 1, j0]
    };
    let mut t: Vec<[i64; 3]> = (i0 - 1..=i0 + 1)
        .flat_map(|i| rows.map(|j| [135, i, j]))
        .collect();
    t.sort_unstable();
    Ok(t)
}

/// The settings of the world cases' runs: tiles of 1 km, pieces of one degree, one chunk per
/// step, no space kept free.
pub fn world_settings_text() -> Result<String> {
    let changes = vec![
        ("tiles", "size_m", json!(1000.0)),
        ("pieces", "download_gb", json!(100.0)),
        ("pieces", "block_deg", json!(1)),
        ("pieces", "smallest_deg", json!(1)),
        ("run", "chunks_per_step", json!(1)),
        ("run", "keep_free_gb", json!(0.0)),
    ];
    settings_text(&crate::repo().join("world.toml"), &changes, &[], "")
}

/// The rows of the world cases: the rich rows around the world's anchor and a bridge from south
/// to north across the border of the two pieces.
pub fn world_rows() -> Rows {
    let p = Place::new(WORLD_ANCHOR);
    let mut r = rich_rows(&p);
    r.get_mut("segment").unwrap().extend([
        road(
            "n-south",
            p.line(&[(600.0, -2500.0), (600.0, -1400.0)]),
            "primary",
            &[("n1", 1.0)],
        ),
        road(
            "n-bridge",
            p.line(&[(600.0, -1400.0), (600.0, 1400.0)]),
            "primary",
            &[("n1", 0.0), ("n2", 1.0)],
        )
        .with("road_flags", flags(&["is_bridge"], None))
        .with("level_rules", level(1)),
        road(
            "n-north",
            p.line(&[(600.0, 1400.0), (600.0, 2500.0)]),
            "primary",
            &[("n2", 0.0)],
        ),
    ]);
    r
}

/// The six-tile elevated world planned in two pieces and run in steps of one chunk:
/// `forward` runs one piece then the rest, `reverse` the pieces in the other order and `joint`
/// one piece of all six tiles. All three write the same tiles.
fn world_case(mode: &str) -> Result<Def> {
    let mut d = Def::new(&format!("world-{mode}"));
    d.replay = Replay::All;
    d.rows = Some(world_rows());
    let tiles: String = six_tiles()?
        .iter()
        .map(|[s, i, j]| format!("{s} {i} {j}\n"))
        .collect();
    d.file("tiles.txt", tiles);
    d.file("world.toml", world_settings_text()?);
    d.bake_settings("bake.toml", vec![("tiles", "chunk", json!(1))]);
    d.run(&[
        "world",
        "plan",
        "w",
        "--tiles",
        "@/tiles.txt",
        "--world",
        "@/world.toml",
        "--settings",
        "@/bake.toml",
        "--source",
        "@/bucket",
        "--release",
        RELEASE,
        "--data-dir",
        "@/data",
    ]);
    let run: &[&str] = &[
        "world",
        "run",
        "w",
        "--data-dir",
        "@/data",
        "--baked-dir",
        "@/baked",
    ];
    match mode {
        "joint" => {
            d.edit("world_joint", "data");
            d.run(run);
        }
        "reverse" => {
            d.edit("world_reverse", "data");
            d.run(&[run, &["--pieces", "1"]].concat());
            d.run(run);
        }
        _ => {
            d.run(&[run, &["--pieces", "1"]].concat());
            d.run(run);
        }
    }
    Ok(d)
}

/// The default world plan of the pole outline (`crate::world::pole_outline`) with XAN excluded:
/// land round the south pole whose coast and edge at −90° XAN shares, and XBE on a stretch of
/// the coast. The plan takes the six cells that hold land of XBE, from 0° to 0.75° E in the two
/// rows at the pole, and no cell of XAN's land alone; its summary and areas are the outputs.
fn plan_exclusions() -> Result<Def> {
    let mut d = Def::new("plan-exclusions");
    d.replay = Replay::All;
    d.rows = Some(world_rows());
    for data in ["data", "data4"] {
        for (file, text) in crate::world::pole_outline("ADM0_A3")? {
            d.file(&format!("{data}/world/natural-earth-5.1.2/{file}"), text);
        }
    }
    d.file(
        "world.toml",
        settings_text(
            &crate::repo().join("world.toml"),
            &[("land", "exclude", json!(["XAN"]))],
            &[],
            "",
        )?,
    );
    d.bake_settings("bake.toml", vec![]);
    d.run(&[
        "world",
        "plan",
        "w",
        "--world",
        "@/world.toml",
        "--settings",
        "@/bake.toml",
        "--source",
        "@/bucket",
        "--release",
        RELEASE,
        "--data-dir",
        "@/data",
    ]);
    d.edit("plan_choice", "baked");
    Ok(d)
}

/// Every bake case.
pub fn all() -> Result<Vec<Def>> {
    let mut out: Vec<Def> = SIZES.iter().map(|&s| point_case(s)).collect();
    out.extend([
        grid_case(),
        corrections_case(),
        wide_chunk(),
        graph_infrastructure(),
        roads_alone(),
        infrastructure_order(),
        edges_along_one_line(),
        light_deck(),
        low_bridge_zero(),
        two_parts(),
        three_numbers(),
        links(),
        long_hump(),
        levels_alone(),
        bridges(),
        small_loop(),
        crossing_markings(),
        first_dataset(),
        piece_distances(),
        bowtie_building(),
        split_part(),
        strip_without_tile(),
        line_in_tile(),
        fold_case("join-equal-distance", "equal_distance"),
        fold_case("join-part-without-area", "part_without_area"),
        grid_without_terrain(),
        terrain_png()?,
        terrain_webp()?,
        terrain_grid()?,
        terrain_edge()?,
        terrain_fetch_edge()?,
        terrain_join()?,
        terrain_city()?,
        terrain_anchors(JAPAN.key)?,
        terrain_anchors(FAR.key)?,
        world_case("forward")?,
        world_case("reverse")?,
        world_case("joint")?,
        plan_exclusions()?,
        crate::situations::case(),
    ]);
    for f in ["base", "all"].into_iter().chain(EXTRAS) {
        out.push(extras_case(f));
    }
    Ok(out)
}

/// The case named `name`.
pub fn named(name: &str) -> Result<Def> {
    all()?
        .into_iter()
        .find(|d| d.name == name)
        .with_context(|| format!("no case {name}"))
}

/// The folder of a case's step.
pub fn folder_of(arg: &str, root: &Path) -> PathBuf {
    PathBuf::from(fill(arg, root, ""))
}
