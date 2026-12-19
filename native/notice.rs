//! Attribution follows the delivered datasets and their first source per layer.
use super::*;
use std::fmt::Write;

const LICENSE: &str = "https://opendatacommons.org/licenses/odbl/1-0/
Any rights in individual contents of the database are licensed under the Database
Contents License: https://opendatacommons.org/licenses/dbcl/1-0/";
const TILE_CREDIT: &str =
    "Each tile carries its own credit line, built from the sources of its own features, in
its header (attribution). Hand the tiles on with this notice and set.json; a tile
handed on alone goes with this notice.";

#[derive(Default)]
pub struct Counts(BTreeMap<String, BTreeMap<i8, [usize; 2]>>);
impl Counts {
    pub fn observe(&mut self, layer: i8, name: &str, first: bool) {
        let layers = match self.0.get_mut(name) {
            Some(layers) => layers,
            None => self.0.entry(name.to_owned()).or_default(),
        };
        let c = layers.entry(layer).or_default();
        c[0] += usize::from(first);
        c[1] += 1;
    }

    pub fn add_tile(&mut self, header: &Value, tile: Self, release: &str) -> Result<()> {
        let names = tile.0.keys().cloned().collect();
        ensure!(
            header["license"] == "ODbL-1.0" && header["attribution"] == credit(release, &names),
            "tile credit differs from source table"
        );
        for (name, layers) in tile.0 {
            let total = self.0.entry(name).or_default();
            for (layer, [primary, all]) in layers {
                let c = total.entry(layer).or_default();
                c[0] += primary;
                c[1] += all;
            }
        }
        Ok(())
    }

    pub fn publication(
        &self,
        notice: &str,
        set: &Value,
        config: &Value,
        title: Option<&str>,
        release: &str,
    ) -> Result<String> {
        let text = notice.replace("\r\n", "\n");
        let city = &set["city"];
        let names = self.0.keys().cloned().collect::<BTreeSet<_>>();
        let all: BTreeSet<String> =
            serde_json::from_value(city["datasets"].clone()).context("missing set datasets")?;
        ensure!(names.is_subset(&all), "set omits selected datasets");
        ensure!(text.ends_with(&wording()), "missing credit reference");
        if set["mode"] == "grid" {
            let releases: BTreeSet<String> = serde_json::from_value(city["releases"].clone())?;
            ensure!(releases.contains(release), "missing release notice");
            // A working grid can have earlier releases and unrelated datasets.
            ensure!(
                text.starts_with(&grid_intro(&releases, &all)),
                "grid notice differs from declared releases or datasets"
            );
            return Ok(grid(&BTreeSet::from([release.to_owned()]), &names, config));
        }
        ensure!(
            city["release"] == release && all == names,
            "point set release or sources differ"
        );
        let title = title.context("missing point area")?;
        let intro = point_intro(title, release, &credit(release, &names));
        let expected = format!(
            "{intro}\n{}\nOverture release: {release}\n",
            sources(&names, Some(self))
        );
        ensure!(
            text.starts_with(&expected),
            "point notice differs from area, release, datasets or source counts"
        );
        Ok(text)
    }

    pub fn add(&mut self, row: &Row) {
        for (i, name) in row.sources.iter().enumerate() {
            self.observe(row.layer, name, i == 0 && !row.no_first_dataset);
        }
    }

    /// A report's `sources`: per dataset, in the attribution table's order, its credit,
    /// licence and link and, per layer, the tile features whose first source it is and the
    /// features that name it.
    pub fn report(&self) -> Value {
        let names = self.0.keys().cloned().collect::<BTreeSet<_>>();
        let mut out = serde_json::Map::new();
        for n in ordered(&names) {
            let entry = &CREDITS["datasets"][n.as_str()];
            let layers = &self.0[n];
            let count = |i: usize| {
                layers
                    .iter()
                    .map(|(&k, c)| (LAYERS[k as usize].to_owned(), json!(c[i])))
                    .collect::<serde_json::Map<_, _>>()
            };
            out.insert(
                n.clone(),
                json!({
                    "credit": dataset_credit(n),
                    "licence": entry["licence"].as_str().unwrap_or(
                        "as Overture's attribution page gives it; not in the attribution table"
                    ),
                    "url": entry["url"].as_str().unwrap_or(""),
                    "first_source": count(0),
                    "named": count(1),
                }),
            );
        }
        Value::Object(out)
    }
}

pub fn trusted_publication(
    notice: &str,
    release: &str,
    grid_names: Option<&BTreeSet<String>>,
    config: &Value,
) -> Result<String> {
    ensure!(
        !release.is_empty() && notice.contains(release),
        "missing release notice"
    );
    Ok(match grid_names {
        Some(names) => grid(&BTreeSet::from([release.to_owned()]), names, config),
        None => notice.replace("\r\n", "\n"),
    })
}

fn sources(names: &BTreeSet<String>, counts: Option<&Counts>) -> String {
    let mut text = String::new();
    for n in ordered(names) {
        let entry = &CREDITS["datasets"][n];
        let license = entry["licence"]
            .as_str()
            .unwrap_or("as Overture's attribution page gives it; not in the attribution table");
        writeln!(text, "- {n} ({license}): {}", dataset_credit(n)).unwrap();
        if let Some(counts) = counts {
            let fields = |i: usize| {
                counts.0[n]
                    .iter()
                    .map(|(&k, c)| format!("{} {}", LAYERS[k as usize], c[i]))
                    .collect::<Vec<_>>()
                    .join(", ")
            };
            writeln!(
                text,
                "  first source of: {}; named by: {}",
                fields(0),
                fields(1)
            )
            .unwrap();
        }
        if let Some(url) = entry["url"].as_str().filter(|u| !u.is_empty()) {
            writeln!(text, "  {url}").unwrap();
        }
    }
    text
}

pub fn tool_source(s: &Value) -> &str {
    s["tool"]["source"]
        .as_str()
        .filter(|x| !x.is_empty())
        .unwrap_or("not stated")
}
fn wording() -> String {
    format!(
        "- credits worded after {}, read on {}\n",
        CREDITS["page"].as_str().unwrap(),
        CREDITS["read"].as_str().unwrap()
    )
}

fn grid_intro(releases: &BTreeSet<String>, names: &BTreeSet<String>) -> String {
    let label = format!(
        "release{} {}",
        if releases.len() > 1 { "s" } else { "" },
        releases.iter().cloned().collect::<Vec<_>>().join(", ")
    );
    let mut line = format!("{} ({label})", CREDITS["overture"].as_str().unwrap());
    for n in ordered(names) {
        write!(line, "; {}", dataset_credit(n)).unwrap();
    }
    format!(
        "NOTICE for the grid tiles

These files are databases made from Overture Maps data, {label}. Each tile
(<strip>/<i>_<j>.city.parquet) is a database made available under the Open Database
License (ODbL) 1.0:
{LICENSE}

{TILE_CREDIT}

Credit line over every release and dataset baked into the grid:
{line}

Datasets baked into the grid, each with its licence and credit:
{}
Overture Maps {label}
",
        sources(names, None)
    )
}

pub fn grid(releases: &BTreeSet<String>, names: &BTreeSet<String>, s: &Value) -> String {
    format!(
        "{}How these files were made:
- tool: citybake; its source: {}
- each tile's header names the release, the settings and the tool version it was
  baked with
{}",
        grid_intro(releases, names),
        tool_source(s),
        wording()
    )
}

fn point_intro(title: &str, release: &str, line: &str) -> String {
    format!(
        "NOTICE for the tile set of {title}

These files are databases made from Overture Maps data, release {release}. Each tile
(<i>_<j>.city.parquet) is a database made available under the Open Database License
(ODbL) 1.0:
{LICENSE}

{TILE_CREDIT}

Credit line over every tile:
{line}

Sources. Tile features are counted under the dataset of their first source entry; the
counts of each layer add up to its features in the tiles. A dataset may also be named
in further source entries, for example for a height."
    )
}

pub struct City<'a> {
    pub key: &'a str,
    pub name: &'a str,
    pub release: &'a str,
    pub names: &'a BTreeSet<String>,
    pub grid: &'a Grid,
    pub report: &'a Value,
    pub settings: &'a Value,
    pub config: &'a Value,
    pub count: usize,
}
impl City<'_> {
    pub fn text(&self, counts: &Counts, join: Option<([f64; 4], bool)>) -> Result<String> {
        let Self {
            key,
            name,
            release,
            names,
            grid,
            report,
            settings,
            config,
            count,
        } = *self;
        let line = credit(release, names);
        let mut options = settings.clone();
        options["tiles"] = json!({"mode":grid.mode(),"size_m":grid.size,"margin_m":report["set"]["margin_m"],"chunk":report["set"]["chunk"]});
        let place = if let Some(strip) = grid.strip {
            format!(
                "of the world's strip {strip} (longitudes {strip} to {} degrees), in the transverse Mercator of the strip",
                strip + 1
            )
        } else {
            format!(
                "counted from the anchor {}, {} (degrees), in the transverse Mercator of the anchor",
                canonical::float(grid.anchor[0]),
                canonical::float(grid.anchor[1])
            )
        };
        let title = format!("area {key} ({name})");
        let size = canonical::general(grid.size);
        let (intro, desc, how) = if let Some((extent, ids)) = join {
            let rule = if ids {
                "the first source of its piece of smallest Overture id, from the tiles' id files"
            } else {
                "the first source of its first piece in the order of the tiles (by j, then i) and of the rows in a tile; the set has no id files, which alone name the Overture ids"
            };
            let dir = grid
                .strip
                .map_or_else(|| key.to_string(), |k| format!("grid/{k}"));
            let extent = extent
                .iter()
                .map(|v| canonical::general(*v))
                .collect::<Vec<_>>()
                .join(", ");
            (
                format!(
                    "NOTICE for {key}.city.parquet, the joined city file of {title}

This file is a database made from Overture Maps data, release {release}. It is made
available under the Open Database License (ODbL) 1.0:
{LICENSE}

Credit line (also in the file's header, attribution), built from the sources of the
joined features:
{line}

Sources. Each feature is counted under the dataset of its first source entry; a line
or polygon joined from pieces of several tiles credits every dataset its pieces credit
and is counted under {rule}. The counts of each layer add up to its features in the
file. A dataset may also be named in further source entries, for example for a height."
                ),
                format!(
                    "Joined from {count} tiles of {size} m {place} on WGS84, in {dir}/; extent (west, south, east, north, metres): {extent}"
                ),
                "this file was",
            )
        } else {
            options["output"] = config["output"].clone();
            if config["extras"]
                .as_object()
                .is_some_and(|m| m.values().any(|v| v == true))
            {
                options["extras"] = config["extras"].clone();
                // Keep the existing notice byte-for-byte when no new field is used.
                for &key in &worldmaps_reader::extras::FIELDS[5..] {
                    if options["extras"][key] == false {
                        options["extras"].as_object_mut().unwrap().remove(key);
                    }
                }
            }
            (
                point_intro(&title, release, &line),
                format!("Tiles: {count} of {size} m {place} on WGS84"),
                "these files were",
            )
        };
        let bounds = report["set"]["fetched_box"]
            .as_array()
            .map(|v| {
                v.iter()
                    .map(|v| canonical::float(v.as_f64().unwrap_or_default()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_else(|| "?, ?, ?, ?".into());
        Ok(format!(
            "{intro}
{}
Overture release: {release}
Area {key} ({name}); box of the fetched data (west, south, east, north, degrees): {bounds}
{desc}

How {how} made:
- tool: citybake {}; its source: {}
- settings: {}
{}",
            sources(names, Some(counts)),
            env!("CARGO_PKG_VERSION"),
            tool_source(config),
            canonical::header(&options)?,
            wording()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_staged_sources_and_point_notice() -> Result<()> {
        let row = Row {
            layer: 1,
            sources: vec!["OpenStreetMap".to_owned()].into(),
            ..Default::default()
        };
        let names = datasets(std::slice::from_ref(&row));
        let mut counts = Counts::default();
        let mut header = json!({"license":"ODbL-1.0","attribution":credit("r",&BTreeSet::new())});
        let tile = || {
            let mut t = Counts::default();
            t.add(&row);
            t
        };
        assert!(counts.add_tile(&header, tile(), "r").is_err());
        header["attribution"] = json!(credit("r", &names));
        counts.add_tile(&header, tile(), "r")?;
        let s: Value = toml::from_str(include_str!("../bake.toml"))?;
        let g = Grid::new([1., 1.], None, &s)?;
        let set = json!({"mode":"point","city":{"release":"r","datasets":names}});
        let original = City {
            key: "demo",
            name: "Delta",
            release: "r",
            names: &names,
            grid: &g,
            report: &json!({"set":{"chunk":1,"margin_m":0.}}),
            settings: &pipeline::header_settings(&s),
            config: &s,
            count: 1,
        }
        .text(&counts, None)?;
        let check = |v: &str| counts.publication(v, &set, &s, Some("area demo (Delta)"), "r");
        assert_eq!(check(&original.replace('\n', "\r\n"))?, original);
        assert_eq!(trusted_publication(&original, "r", None, &s)?, original);
        assert!(trusted_publication("", "r", None, &s).is_err());
        for bad in [
            original.replace("area demo", "area other"),
            original.replace("buildings 1", "buildings 2"),
            original.replace("OpenStreetMap", "Other"),
        ] {
            assert!(check(&bad).is_err());
        }
        Ok(())
    }

    #[test]
    fn merge_primary_and_all_sources() -> Result<()> {
        let mut counts = Counts::default();
        let names = BTreeSet::from(["TomTom".to_owned(), "OpenStreetMap".to_owned()]);
        let header = json!({"license":"ODbL-1.0","attribution":credit("r",&names),
            "row_groups":[{"layer":1,"rows":1},{"layer":2,"rows":1}]});
        let dir = tempfile::tempdir()?;
        let stem = dir.path().join("0_0");
        // The writer sorts the list, so the primary name is last in the second row.
        let rows = [
            Row {
                layer: 1,
                sources: vec!["TomTom".into()].into(),
                ..Default::default()
            },
            Row {
                layer: 2,
                sources: vec!["TomTom".into(), "OpenStreetMap".into()].into(),
                ..Default::default()
            },
        ];
        codec::write_sources(&rows, &stem.with_extension("sources.parquet"))?;
        for _ in 0..2 {
            let mut tile = Counts::default();
            join::scan_sources(&stem, &header, None, |layer, name, first| {
                tile.observe(layer, name, first);
            })?;
            counts.add_tile(&header, tile, "r")?;
        }
        assert_eq!(counts.0["TomTom"][&2], [2, 2]);
        assert_eq!(counts.0["TomTom"][&1], [2, 2]);
        assert_eq!(counts.0["OpenStreetMap"][&2], [0, 2]);
        Ok(())
    }

    #[test]
    fn grid_notice_is_scoped_to_selected_sources() -> Result<()> {
        let mut counts = Counts::default();
        counts.add(&Row {
            layer: 2,
            sources: vec!["OpenStreetMap".to_owned()].into(),
            ..Default::default()
        });
        let all = BTreeSet::from(["OpenStreetMap".to_owned(), "TomTom".to_owned()]);
        let releases = BTreeSet::from(["old".to_owned(), "new".to_owned()]);
        let set = json!({"mode":"grid","city":{"releases":releases,"datasets":all}});
        let config = json!({});
        let original = grid(&releases, &all, &config);
        let scoped = counts.publication(&original, &set, &config, None, "new")?;
        let names = BTreeSet::from(["OpenStreetMap".to_owned()]);
        assert_eq!(
            trusted_publication(&original, "new", Some(&names), &config)?,
            scoped
        );
        assert!(scoped.contains("OpenStreetMap") && scoped.contains("release new"));
        assert!(
            !scoped.contains("TomTom") && !scoped.contains("old,") && !scoped.contains(", old")
        );
        assert!(
            counts
                .publication(&scoped, &set, &config, None, "new")
                .is_err()
        );
        Ok(())
    }
}
