//! Where a raw row goes and what the figures say of it, by its type, subtype, class, geometry
//! and the settings that choose.
use super::*;
use std::fmt::Write;

/// Per type, subtype and class one digest per geometry over the settings of `settings()`. A
/// class like an unknown one of its subtype has no line.
const RECORDED: &str = include_str!("../../testdata/classes/recorded.txt");

const GEOMETRIES: [(&str, Option<G>); 8] = [
    ("point", Some(G::Point)),
    ("points", Some(G::MultiPoint)),
    ("line", Some(G::LineString)),
    ("lines", Some(G::MultiLineString)),
    ("polygon", Some(G::Polygon)),
    ("polygons", Some(G::MultiPolygon)),
    ("collection", Some(G::GeometryCollection)),
    ("none", None),
];
/// A name no table holds.
const UNKNOWN: &str = "elsewhere";

/// The names of a group of the class table.
fn names(group: &str) -> Vec<&'static str> {
    match &CLASSES[group] {
        Value::Array(a) => a.iter().filter_map(Value::as_str).collect(),
        Value::Object(m) => m.keys().map(String::as_str).collect(),
        _ => vec![],
    }
}
/// The subtypes and classes named for a raw type, with an empty and an unknown one.
fn named(ty: &str) -> [Vec<&'static str>; 2] {
    let infra = |n: usize| {
        names("infra")
            .into_iter()
            .filter_map(move |k| k.split('/').nth(n))
    };
    let (mut subs, mut classes): (Vec<&str>, Vec<&str>) = match ty {
        "building" => (names("subtype"), names("building")),
        "segment" => (
            vec!["road", "rail", "water"],
            [names("roads"), names("rail")].concat(),
        ),
        "water" => (
            vec!["physical"],
            vec![
                "river",
                "stream",
                "canal",
                "drain",
                "ditch",
                "fish_pass",
                "tidal_channel",
            ],
        ),
        "land_use" => (
            [vec!["park", "developed", "recreation"], names("use")].concat(),
            [vec!["grass", "playground"], names("developed")].concat(),
        ),
        "land_cover" => (vec!["forest"], vec![]),
        "land" => (
            [vec!["tree", "grass", "forest", "physical"], names("land")].concat(),
            vec![
                "peak",
                "saddle",
                "volcano",
                "hill",
                "cliff",
                "cave_entrance",
                "scree",
                "shingle",
            ],
        ),
        "infrastructure" => (
            infra(0)
                .chain(["barrier", "transportation", "transit", "bridge"])
                .collect(),
            infra(1)
                .chain([
                    "wall",
                    "retaining_wall",
                    "city_wall",
                    "crossing",
                    "stop",
                    "give_way",
                    "parking",
                    "bridge_support",
                ])
                .collect(),
        ),
        _ => (vec![], vec![]),
    };
    for v in [&mut subs, &mut classes] {
        v.sort_unstable();
        v.dedup();
        v.splice(0..0, [UNKNOWN, ""]);
    }
    [subs, classes]
}
/// The settings a class depends on: the forest's source, and no infrastructure type or each.
fn settings() -> Result<Vec<(String, Bake)>> {
    let mut out = vec![];
    for forest in [Forest::Land, Forest::LandCover, Forest::Both] {
        for all in [false, true] {
            let mut s = settings::shipped()?;
            s.green.forest_source = forest;
            s.infrastructure.types = names("infra")
                .into_iter()
                .filter(|_| all)
                .filter_map(|k| k.split('/').next().map(str::to_owned))
                .collect();
            out.push((
                format!("{forest:?} {}", if all { "all" } else { "none" }),
                s,
            ));
        }
    }
    Ok(out)
}

/// The layer, the kind and the labels of a row for a bake of every layer. A row without a
/// geometry goes nowhere and has labels alone.
fn outcome(raw: Raw, s: &Bake) -> Result<String> {
    let layers: Vec<i8> = (1..=11).collect();
    let ((layer, kind), found) = classify(raw, s, &layers);
    let mut text = match raw.geometry {
        Some(_) => format!("{layer} {kind}"),
        None => "-".into(),
    };
    for (layer, labels) in &found {
        for (name, value) in labels {
            if let Some(value) = value {
                write!(text, "; {layer} {name} {value:?}")?;
            }
        }
    }
    Ok(text)
}

/// Every case of a type, subtype and class: the settings and what comes of them, by geometry.
fn outcomes(ty: &str, sub: &str, c: &str, all: &[(String, Bake)]) -> Result<Vec<String>> {
    let of = |geometry: Option<G>| -> Result<String> {
        let mut text = String::new();
        for (name, s) in all {
            let level = s.green.land_cover_level;
            for (at, level) in [("its level", level), ("another level", level + 1)] {
                let raw = Raw {
                    ty,
                    sub,
                    c,
                    geometry,
                    zoom: Some(level),
                };
                let got = outcome(raw, s)?;
                writeln!(text, "{name}, {at}: {got}")?;
            }
        }
        Ok(text)
    };
    GEOMETRIES.iter().map(|(_, g)| of(*g)).collect()
}

#[test]
fn classes_layers_kinds_and_labels() -> Result<()> {
    let all = settings()?;
    let mut recorded = BTreeMap::new();
    for line in RECORDED.lines() {
        let (case, digests) = line.split_once(": ").context("no case")?;
        recorded.insert(case, digests.split(' ').collect::<Vec<_>>());
    }
    let (mut cases, mut lines, mut wrong) = (0, 0, vec![]);
    for ty in [
        "building",
        "segment",
        "water",
        "land_use",
        "land_cover",
        "land",
        "infrastructure",
        UNKNOWN,
    ] {
        let [subs, classes] = named(ty);
        for sub in subs {
            let unknown = format!("{ty}/{sub}/{UNKNOWN}");
            for &c in &classes {
                let found = outcomes(ty, sub, c, &all)?;
                // the class's name in a label is the same outcome as the unknown one's
                let own = format!("/{}\"", if c.is_empty() { "None" } else { c });
                let digests: Vec<String> = found
                    .iter()
                    .map(|t| {
                        let t = t.replace(&own, "/{class}\"");
                        web::sha(t.as_bytes())[..8].to_owned()
                    })
                    .collect();
                let case = format!("{ty}/{sub}/{c}");
                let own = recorded.get(case.as_str());
                lines += usize::from(own.is_some());
                let want = own
                    .or_else(|| recorded.get(unknown.as_str()))
                    .context("no recorded line")?;
                for (k, (name, _)) in GEOMETRIES.iter().enumerate() {
                    cases += 1;
                    if want.get(k) != Some(&digests[k].as_str()) {
                        let line = digests.join(" ");
                        wrong.push(format!("{case}: {line}\n{name}:\n{}", found[k]));
                    }
                }
            }
        }
    }
    println!("{cases} cases of {} outcomes", 2 * all.len());
    let shown = wrong[..wrong.len().min(20)].join("\n");
    assert!(wrong.is_empty(), "{} cases:\n{shown}", wrong.len());
    assert_eq!(lines, recorded.len(), "a recorded line without a case");
    Ok(())
}

/// A park on the western half of a tile, and four car parks in its middle: two on the ground, of
/// which the source gives one no level, and two below it, one of which lies wholly under the park.
#[test]
fn a_car_park_below_the_ground_gives_way_to_the_park_above_it() -> Result<()> {
    use arrow_schema::{DataType as D, Field, Schema};
    let s = settings::shipped()?;
    let g = Grid::new([0., 0.], None, 1000., 0.1)?;
    let square = |[w, south, e, north]: [f64; 4]| {
        let mut b = vec![1, 3, 0, 0, 0, 1, 0, 0, 0, 5, 0, 0, 0];
        for p in [[w, south], [e, south], [e, north], [w, north], [w, south]] {
            b.extend(g.inverse(p).into_iter().flat_map(f64::to_le_bytes));
        }
        b
    };
    let dataset = D::Struct(vec![Field::new("dataset", D::Utf8, true)].into());
    let sources = Arc::new(Field::new("item", dataset, true));
    let schema = Arc::new(Schema::new(vec![
        Field::new("id", D::Utf8, false),
        Field::new("geometry_wkb", D::Binary, true),
        Field::new("subtype", D::Utf8, true),
        Field::new("class", D::Utf8, true),
        Field::new("level", D::Int32, true),
        Field::new("sources", D::List(sources.clone()), true),
    ]));
    let row = |id: &str, [sub, c]: [&str; 2], level: Option<i32>, at: [f64; 4]| {
        let columns: Vec<ArrayRef> = vec![
            Arc::new(StringArray::from(vec![id])),
            Arc::new(BinaryArray::from_vec(vec![&square(at)])),
            Arc::new(StringArray::from(vec![sub])),
            Arc::new(StringArray::from(vec![c])),
            Arc::new(Int32Array::from(vec![level])),
            Arc::new(ListArray::new_null(sources.clone(), 1)),
        ];
        RecordBatch::try_new(schema.clone(), columns)
    };
    let car_park = ["transit", "parking"];
    let mut chunk = Chunk::new(&g, &s, Tiles::from([([0, 0], vec![])]), &[5, 8]);
    for (ty, batch) in [
        // a park may be drawn below level 0 and lies on the ground all the same
        (
            "land_use",
            row("park", ["park", "park"], Some(-1), [0., 0., 500., 900.])?,
        ),
        (
            "infrastructure",
            row("plain", car_park, None, [400., 100., 600., 200.])?,
        ),
        (
            "infrastructure",
            row("level", car_park, Some(0), [400., 300., 600., 400.])?,
        ),
        (
            "infrastructure",
            row("below", car_park, Some(-1), [400., 500., 600., 600.])?,
        ),
        (
            "infrastructure",
            row("hidden", car_park, Some(-1), [100., 700., 300., 800.])?,
        ),
    ] {
        chunk.row(ty, &batch, 0, &Bridges::default())?;
    }
    let mut tiles = std::mem::take(&mut chunk.tiles);
    chunk
        .areas
        .finish(&mut tiles, &g, &s.tolerance_m, &mut chunk.stats)?;
    let mut found: Vec<_> = tiles[&[0, 0]]
        .iter()
        .map(|r| {
            let xs = r.parts.iter().flat_map(|p| &p.pts).map(|q| q[0] / 10);
            let (low, high) = (xs.clone().min(), xs.max());
            (r.id.to_string(), r.kind, low.unwrap(), high.unwrap())
        })
        .collect();
    found.sort();
    let want = [
        ("below", PARKING, 500, 600),
        ("level", PARKING, 400, 600),
        ("park", 1, 0, 500),
        ("plain", PARKING, 400, 600),
    ];
    assert_eq!(found, want.map(|(id, k, a, b)| (id.to_owned(), k, a, b)));
    Ok(())
}
