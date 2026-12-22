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
