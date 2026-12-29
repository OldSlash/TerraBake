//! The settings files `bake.toml`, `terrain.toml` and `fetch.toml` as structures: the names of
//! the keys, their defaults, their bounds and the rules between them are here alone. A file is
//! read into JSON first (`read_toml`), so that the panel's requests and the copy a world plan
//! keeps are checked the same way.
//!
//! Only `pipeline::header_settings` and `pipeline::report_settings`, `terrain::grid_header`,
//! and the manifests of the fetches turn a structure back into JSON.
use super::*;
use acquire::Box4;
use anyhow::anyhow;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Map, Number};
use std::time::Duration;

#[cfg(test)]
mod tests;

/// `bake.toml`: checked, with every key left out filled in.
#[derive(Clone, Debug)]
pub struct Bake {
    pub format: Format,
    pub tiles: Tiles,
    pub output: Output,
    pub run: Run,
    pub tolerance_m: Tolerance,
    pub buildings: Buildings,
    pub segments: Segments,
    pub green: Green,
    pub heights: Heights,
    pub bridges: Bridges,
    pub walls: Walls,
    pub infrastructure: Infrastructure,
    pub data_enhancement: DataEnhancement,
    pub tool: Tool,
    pub extras: Extras,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Format {
    pub unit_m: f64,
    pub block_m: f64,
    pub zstd_level: i32,
}
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// The tiles are counted from the area's anchor.
    Point,
    /// The tiles lie on the world's strips of 1 degree of longitude.
    Grid,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Tiles {
    pub mode: Mode,
    pub size_m: f64,
    pub margin_m: f64,
    pub chunk: usize,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Output {
    pub join: bool,
    pub keep_tiles: bool,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Run {
    pub workers: usize,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Tolerance {
    pub buildings: f64,
    pub segments: f64,
    pub water: f64,
    pub green: f64,
    pub land_use: f64,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Buildings {
    pub min_area_m2: f64,
    pub min_hole_area_m2: f64,
    pub floor_height_m: f64,
    pub fallback_height_m: f64,
    /// By the data's class of a building; any name is taken.
    pub class_height_m: BTreeMap<String, f64>,
}
/// The classes to bake; `None` for every class.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Segments {
    pub road_classes: Option<Vec<String>>,
    pub rail_classes: Option<Vec<String>>,
    graph: Option<bool>,
}
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Forest {
    Land,
    LandCover,
    Both,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Green {
    pub forest_source: Forest,
    pub land_cover_level: i64,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Heights {
    pub height_per_level_m: f64,
    pub low_bridge_m: f64,
    pub tunnel_depth_per_level_m: f64,
    pub open_depth_per_level_m: f64,
    pub portal_depth_m: f64,
    pub deck_thickness_m: f64,
    pub light_deck_thickness_m: f64,
    pub clearance_road_m: f64,
    pub clearance_rail_m: f64,
    pub clearance_light_m: f64,
    pub grade_motorway: f64,
    pub grade_motorway_link: f64,
    pub grade_trunk_primary: f64,
    pub grade_road: f64,
    pub grade_rail: f64,
    pub grade_light: f64,
    pub grade_steps: f64,
    pub held_m: f64,
    pub reach_m: f64,
}
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Bridges {
    pub lane_m: f64,
    pub shoulder_m: f64,
    pub widest_lane_m: f64,
    pub gap_m: f64,
    pub turn_deg: f64,
    pub beside: f64,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Walls {
    pub tolerance_m: f64,
    pub wall_m: f64,
    pub retaining_wall_m: f64,
    pub city_wall_m: f64,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Infrastructure {
    /// Each once, in the order of the type table, which is alphabetical.
    pub types: BTreeSet<String>,
    pub tolerance_m: f64,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DataEnhancement {
    /// Whether the joined file of an area holds the data enhanced.
    pub enabled: bool,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tool {
    pub source: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Extras {
    pub street_names: bool,
    pub places: bool,
    pub roof_shape: bool,
    pub facade_material: bool,
    pub num_floors: bool,
    pub building_names: bool,
    pub speed_limits: bool,
    pub prohibited_transitions: bool,
    pub operating_status: bool,
}

/// What is wrong with a table of a file, for the message of its file.
enum Fault<'a> {
    NoTable,
    UnknownKey(&'a str),
    /// The value has not the type the key takes.
    Type(&'a str, &'a Value),
}

/// The table `name`: its defaults with the given keys over them. Each given key is tried on
/// its own, as the errors of serde do not name the key at fault.
fn table<T: DeserializeOwned>(
    name: &str,
    defaults: &Value,
    file: &mut Map<String, Value>,
    message: fn(&str, Fault) -> anyhow::Error,
) -> Result<T> {
    let mut all = defaults[name].clone();
    match file.remove(name) {
        None | Some(Value::Null) => {}
        Some(Value::Object(given)) => {
            for (key, value) in given {
                if all.get(&key).is_none() {
                    return Err(message(name, Fault::UnknownKey(&key)));
                }
                all[&key] = value;
                if T::deserialize(&all).is_err() {
                    return Err(message(name, Fault::Type(&key, &all[&key])));
                }
            }
        }
        Some(_) => return Err(message(name, Fault::NoTable)),
    }
    Ok(T::deserialize(&all)?)
}
/// The numbers of a table with their keys.
fn numbers(table: &impl Serialize) -> Vec<(String, f64)> {
    let Value::Object(map) = json!(table) else {
        return vec![];
    };
    map.into_iter()
        .filter_map(|(k, v)| Some((k, v.as_f64()?)))
        .collect()
}

const WORKERS: &str = "run.workers must be in 1..64";
fn bake_message(table: &str, fault: Fault) -> anyhow::Error {
    let (key, value) = match fault {
        Fault::NoTable => {
            return bad_setting(format!("bake.{table}"), format!("bad [{table}]")).into();
        }
        Fault::UnknownKey(key) => {
            return unknown(
                format!("bake.{table}.{key}"),
                format!("unknown {table}.{key}"),
            );
        }
        Fault::Type(key, value) => (key, value),
    };
    let named = || format!("invalid {table}.{key}");
    let said = match (table, key) {
        ("format", "zstd_level") => "invalid zstd_level".into(),
        ("tiles", "mode") => "invalid tile mode".into(),
        ("tiles", "chunk") => "invalid chunk".into(),
        ("run", _) => WORKERS.into(),
        ("green", _) => "invalid green settings".into(),
        ("output" | "data_enhancement" | "extras" | "tool", _) | ("segments", "graph") => named(),
        ("segments", _) => match value.as_array() {
            Some(list) => {
                let class = list.iter().find(|c| !c.is_string());
                format!("unknown {key} class {}", class.unwrap_or(&Value::Null))
            }
            None => "expected class list".into(),
        },
        ("infrastructure", "types") if value.is_array() => "invalid infrastructure type".into(),
        ("infrastructure", "types") => "invalid infrastructure types".into(),
        ("buildings", "class_height_m") if value.is_object() => "expected a number".into(),
        ("buildings", "class_height_m") => "invalid building classes".into(),
        _ => {
            let refused = bad_setting(format!("bake.{table}.{key}"), named());
            return anyhow!("expected a number").context(refused);
        }
    };
    bad_setting(format!("bake.{table}.{key}"), said).into()
}
fn unknown(setting: String, said: String) -> anyhow::Error {
    refusal(Cause::SettingUnknown { setting }, said).into()
}

/// The settings of `bake.toml`. Everything but four tolerances may be left out.
pub fn bake(file: Value) -> Result<Bake> {
    let mut defaults: Value = toml::from_str(include_str!("../bake.toml"))?;
    defaults["buildings"]["class_height_m"] = json!({});
    defaults["segments"] = json!({"road_classes": null, "rail_classes": null, "graph": null});
    defaults["infrastructure"] = json!({"types": [], "tolerance_m": 0.5});
    defaults["tool"] = json!({"source": null});
    let mut file = match file {
        Value::Object(file) => file,
        _ => Map::new(),
    };
    let tolerance = file
        .get("tolerance_m")
        .and_then(Value::as_object)
        .context(bad_setting("bake.tolerance_m", "missing tolerance_m"))?;
    for k in ["buildings", "segments", "green", "water"] {
        ensure!(
            tolerance.contains_key(k),
            bad_setting(
                format!("bake.tolerance_m.{k}"),
                format!("missing tolerance_m.{k}")
            )
        );
    }
    for name in file.keys() {
        if defaults.get(name).is_none() {
            return Err(unknown(
                format!("bake.{name}"),
                format!("unknown section {name}"),
            ));
        }
    }
    let (d, f, m) = (&defaults, &mut file, bake_message);
    let s = Bake {
        format: table("format", d, f, m)?,
        tiles: table("tiles", d, f, m)?,
        output: table("output", d, f, m)?,
        run: table("run", d, f, m)?,
        tolerance_m: table("tolerance_m", d, f, m)?,
        buildings: table("buildings", d, f, m)?,
        segments: table("segments", d, f, m)?,
        green: table("green", d, f, m)?,
        heights: table("heights", d, f, m)?,
        bridges: table("bridges", d, f, m)?,
        walls: table("walls", d, f, m)?,
        infrastructure: table("infrastructure", d, f, m)?,
        data_enhancement: table("data_enhancement", d, f, m)?,
        tool: table("tool", d, f, m)?,
        extras: table("extras", d, f, m)?,
    };
    s.check()?;
    Ok(s)
}

/// The settings of the shipped `bake.toml`.
pub fn shipped() -> Result<Bake> {
    bake(toml::from_str(include_str!("../bake.toml"))?)
}

impl Bake {
    /// The bounds of the settings and the rules between them; also after a setting is changed.
    pub fn check(&self) -> Result<()> {
        let Format {
            unit_m,
            block_m,
            zstd_level,
        } = self.format;
        let bad = |key: &str, said: &str| bad_setting(format!("bake.{key}"), said);
        for (key, value) in [("block_m", block_m), ("unit_m", unit_m)] {
            let key = format!("format.{key}");
            ensure!(value > 0., bad(&key, "invalid format dimensions"));
        }
        // a joined file's blocks hold whole tiles, so that they line up with the tiles
        if self.output.join {
            let size = self.tiles.size_m;
            let units = |v: f64| v * unit_m.recip();
            let whole = |v: f64| v.is_finite() && v >= 1. && v.fract() == 0.;
            let (edge, block) = (units(size), units(block_m));
            ensure!(
                whole(edge) && whole(block) && block % edge == 0.,
                refusal(
                    Cause::JoinBlock {
                        block: block_m,
                        edge: size
                    },
                    format!(
                        "bake settings: with output.join, format.block_m ({block_m} m) must be a \
                         whole number of tile edges, tiles.size_m ({size} m)"
                    )
                )
                .on(&["bake.format.block_m", "bake.tiles.size_m"])
            );
        }
        for (key, group, classes) in [
            ("road_classes", "roads", &self.segments.road_classes),
            ("rail_classes", "rail", &self.segments.rail_classes),
        ] {
            for class in classes.iter().flatten() {
                let class = json!(class);
                ensure!(
                    CLASSES[group].as_array().unwrap().contains(&class),
                    bad(
                        &format!("segments.{key}"),
                        &format!("unknown {key} class {class}")
                    )
                );
            }
        }
        ensure!(
            self.infrastructure.tolerance_m >= 0.,
            bad(
                "infrastructure.tolerance_m",
                "negative infrastructure tolerance"
            )
        );
        for name in &self.infrastructure.types {
            ensure!(
                CLASSES["infra"]
                    .as_object()
                    .unwrap()
                    .keys()
                    .any(|k| k.split('/').next() == Some(name)),
                bad(
                    "infrastructure.types",
                    &format!("unknown infrastructure type {name}")
                )
            );
        }
        ensure!(
            self.green.land_cover_level >= 0,
            bad("green.land_cover_level", "invalid green settings")
        );
        for (key, value) in numbers(&self.tolerance_m) {
            let key = format!("tolerance_m.{key}");
            ensure!(value >= 0., bad(&key, "negative tolerance"));
        }
        for (key, value) in numbers(&self.bridges) {
            let ok = match key.as_str() {
                "shoulder_m" | "gap_m" => value >= 0.,
                "turn_deg" => value > 0. && value <= 45.,
                "beside" => value > 0. && value <= 1.,
                _ => value > 0.,
            };
            let key = format!("bridges.{key}");
            ensure!(ok, bad(&key, &format!("invalid {key}")));
        }
        for (key, value) in numbers(&self.walls) {
            let least = key == "tolerance_m" && value == 0.;
            let key = format!("walls.{key}");
            ensure!(value > 0. || least, bad(&key, &format!("invalid {key}")));
        }
        for (key, value) in numbers(&self.buildings) {
            let key = format!("buildings.{key}");
            ensure!(value >= 0., bad(&key, &format!("negative {key}")));
        }
        for value in self.buildings.class_height_m.values() {
            ensure!(
                *value >= 0.,
                bad("buildings.class_height_m", "negative class height")
            );
        }
        // what a height depends on (`network`); how far `network::levels` looks beyond
        // `held_m` comes out of the reach
        let (margin, reach, held) = (
            self.tiles.margin_m,
            self.heights.reach_m,
            self.heights.held_m,
        );
        ensure!(
            margin >= 2. * reach + held,
            refusal(
                Cause::Margin {
                    margin,
                    reach,
                    held
                },
                format!(
                    "tiles.margin_m ({margin} m) must cover twice heights.reach_m and \
                     heights.held_m (2 x {reach} m + {held} m)"
                )
            )
            .on(&[
                "bake.tiles.margin_m",
                "bake.heights.reach_m",
                "bake.heights.held_m"
            ])
        );
        ensure!(self.tiles.chunk > 0, bad("tiles.chunk", "invalid chunk"));
        ensure!(
            workers_in_range(self.run.workers),
            bad("run.workers", WORKERS)
        );
        ensure!(
            (1..=19).contains(&zstd_level),
            bad("format.zstd_level", "invalid zstd_level")
        );
        for (key, value) in numbers(&self.heights) {
            // the grades and the reach must be above 0, the other heights 0 or more
            let above = key.starts_with("grade_") || key == "reach_m";
            ensure!(
                value > 0. || !above && value == 0.,
                bad(
                    &format!("heights.{key}"),
                    &format!("invalid height setting {key}")
                )
            );
        }
        Ok(())
    }
}
impl Segments {
    /// The classes of roads or of rail to bake; `None` for every class.
    pub fn classes(&self, rail: bool) -> Option<&[String]> {
        let list = if rail {
            &self.rail_classes
        } else {
            &self.road_classes
        };
        list.as_deref()
    }
    /// Whether the bake writes the road graph.
    pub fn graph(&self) -> bool {
        self.graph == Some(true)
    }
}
impl Heights {
    /// The lowest of the grades.
    pub fn lowest_grade(&self) -> f64 {
        numbers(self)
            .into_iter()
            .filter(|(key, _)| key.starts_with("grade_"))
            .fold(f64::INFINITY, |least, (_, grade)| least.min(grade))
    }
}
impl Extras {
    /// Every optional field with whether it is on, in the order of
    /// `terrabake_reader::extras::FIELDS`.
    pub fn fields(&self) -> [(&'static str, bool); 9] {
        [
            ("street_names", self.street_names),
            ("places", self.places),
            ("roof_shape", self.roof_shape),
            ("facade_material", self.facade_material),
            ("num_floors", self.num_floors),
            ("building_names", self.building_names),
            ("speed_limits", self.speed_limits),
            ("prohibited_transitions", self.prohibited_transitions),
            ("operating_status", self.operating_status),
        ]
    }
    /// The fields that are on.
    pub fn on(&self) -> impl Iterator<Item = &'static str> {
        self.fields().into_iter().filter(|f| f.1).map(|f| f.0)
    }
    /// The fields as a header's or a report's text names them: each of the last four only
    /// when on, so that a bake without one keeps its bytes.
    pub fn named(&self) -> Value {
        let fields = self.fields().into_iter().enumerate();
        fields
            .filter(|(i, (_, on))| *on || *i < 5)
            .map(|(_, (key, on))| (key.to_owned(), json!(on)))
            .collect::<Map<_, _>>()
            .into()
    }
}

/// A number a manifest repeats as its file gives it: 60 stays 60, not 60.0.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(transparent)]
pub struct AsWritten(Number);
impl AsWritten {
    pub fn get(&self) -> f64 {
        self.0.as_f64().unwrap_or(f64::NAN)
    }
}
impl TryFrom<&Value> for AsWritten {
    type Error = anyhow::Error;
    fn try_from(v: &Value) -> Result<Self> {
        num(v)?;
        Ok(Self::deserialize(v)?)
    }
}

/// `terrain.toml`: checked.
#[derive(Clone, Debug, Serialize)]
pub struct Terrain {
    pub grid: TerrainGrid,
    pub requests: Requests,
    pub providers: Vec<Provider>,
}
#[derive(Clone, Debug, Serialize)]
pub struct TerrainGrid {
    pub cell_m: AsWritten,
    pub height_unit_m: AsWritten,
    pub block_m: AsWritten,
    pub zstd_level: i32,
}
#[derive(Clone, Debug, Serialize)]
pub struct Requests {
    pub at_a_time: usize,
    pub timeout_s: AsWritten,
}
#[derive(Clone, Debug, Serialize)]
pub struct Provider {
    pub url: String,
    boxes: Vec<[AsWritten; 4]>,
    #[serde(flatten)]
    pub service: Service,
}
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "name", rename_all = "lowercase")]
pub enum Service {
    /// Levels from the finest; each point takes the first with data around it.
    Gsi {
        levels: Vec<Level>,
    },
    Mapterhorn(Mapterhorn),
}
#[derive(Clone, Debug, Serialize)]
pub struct Level {
    pub layer: String,
    pub source: String,
    pub zoom: u32,
}
/// With `zoom` left out the fetch chooses the zoom, from `min_zoom` to `max_zoom`; one of
/// `zoom` and `max_zoom` is given.
#[derive(Clone, Debug, Serialize)]
pub struct Mapterhorn {
    pub coverage_index: String,
    pub version: String,
    pub min_zoom: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_zoom: Option<u32>,
}
impl Terrain {
    /// The first Mapterhorn provider.
    pub fn mapterhorn(&self) -> Option<&Mapterhorn> {
        self.providers.iter().find_map(|p| match &p.service {
            Service::Mapterhorn(m) => Some(m),
            Service::Gsi { .. } => None,
        })
    }
}
impl Mapterhorn {
    /// The zooms as `elevation::choose` takes them: least, most and set by hand.
    pub fn zooms(&self) -> (u32, Option<u32>, Option<u32>) {
        (self.min_zoom, self.max_zoom, self.zoom)
    }
}
impl Provider {
    pub fn name(&self) -> &'static str {
        match self.service {
            Service::Gsi { .. } => "gsi",
            Service::Mapterhorn(_) => "mapterhorn",
        }
    }
    /// The provider's boxes: west, south, east and north in degrees.
    pub fn boxes(&self) -> impl Iterator<Item = [f64; 4]> {
        self.boxes
            .iter()
            .map(|b| std::array::from_fn(|i| b[i].get()))
    }
}

fn text(v: &Value) -> Result<String> {
    Ok(web::string(v)?.to_owned())
}
fn zoom(v: &Value) -> Result<u32> {
    Ok(v.as_u64().filter(|z| *z <= 22).context("invalid zoom")? as u32)
}
/// The settings of `terrain.toml`. Every key is required.
pub fn terrain(file: Value) -> Result<Terrain> {
    web::keys(&file, &["grid", "requests", "providers"])?;
    let (grid, requests) = (&file["grid"], &file["requests"]);
    web::keys(requests, &["at_a_time", "timeout_s"])?;
    web::keys(grid, &["cell_m", "height_unit_m", "block_m", "zstd_level"])?;
    let written = |table: &Value, name: &str, key: &str| -> Result<AsWritten> {
        AsWritten::try_from(&table[key])
            .map_err(|e| bad_setting(format!("terrain.{name}.{key}"), e.to_string()).into())
    };
    let requests = Requests {
        at_a_time: requests["at_a_time"]
            .as_u64()
            .filter(|n| (1..=32).contains(n))
            .context(bad_setting(
                "terrain.requests.at_a_time",
                "invalid terrain.requests",
            ))? as usize,
        timeout_s: written(requests, "requests", "timeout_s")?,
    };
    ensure!(
        requests.timeout_s.get() > 0.,
        bad_setting("terrain.requests.timeout_s", "invalid terrain.requests")
    );
    let measure = |key: &str| -> Result<AsWritten> {
        let value = written(grid, "grid", key)?;
        ensure!(
            value.get() > 0.,
            bad_setting(
                format!("terrain.grid.{key}"),
                format!("invalid terrain.grid: bad terrain {key}")
            )
        );
        Ok(value)
    };
    let grid = TerrainGrid {
        cell_m: measure("cell_m")?,
        height_unit_m: measure("height_unit_m")?,
        block_m: measure("block_m")?,
        zstd_level: grid["zstd_level"]
            .as_u64()
            .filter(|z| (1..=19).contains(z))
            .context(bad_setting(
                "terrain.grid.zstd_level",
                "invalid terrain.grid: invalid zstd level",
            ))? as i32,
    };
    let (cell, block) = (grid.cell_m.get(), grid.block_m.get());
    ensure!(
        block >= cell && ((block / cell).round() * cell - block).abs() <= 1e-9 * block,
        refusal(Cause::TerrainBlock { block, cell }, "invalid terrain.grid")
            .on(&["terrain.grid.block_m", "terrain.grid.cell_m"])
    );
    let providers = file["providers"]
        .as_array()
        .filter(|p| !p.is_empty())
        .context(bad_setting(PROVIDERS, "terrain.providers"))?
        .iter()
        .map(|p| {
            provider(p).map_err(|e| match e.downcast::<Refusal>() {
                Ok(refused) => refused.on(&[PROVIDERS]).into(),
                Err(e) => refusal(Cause::ProviderKeys {}, e.to_string())
                    .on(&[PROVIDERS])
                    .into(),
            })
        })
        .collect::<Result<_>>()?;
    Ok(Terrain {
        grid,
        requests,
        providers,
    })
}
const PROVIDERS: &str = "terrain.providers";
/// One of the providers; what is refused without a cause of its own is a key that is missing, too
/// many or of the wrong kind.
fn provider(p: &Value) -> Result<Provider> {
    let url = text(&p["url"])?;
    let lacks = |parts: &str, said: &str| {
        let parts = parts.to_owned();
        refusal(Cause::ProviderUrl { parts }, said)
    };
    ensure!(
        ["{x}", "{y}", "{z}"].iter().all(|k| url.contains(*k)),
        lacks("{x}, {y}, {z}", "bad tile url")
    );
    let mut boxes = vec![];
    for b in p["boxes"]
        .as_array()
        .filter(|a| !a.is_empty())
        .context(refusal(Cause::ProviderBoxes {}, "provider boxes"))?
    {
        let [w, s, e, n]: Box4 = serde_json::from_value(b.clone())?;
        ensure!(
            -180. <= w && w < e && e <= 180. && -90. <= s && s < n && n <= 90.,
            refusal(Cause::ProviderBoxes {}, "bad provider box")
        );
        boxes.push(serde_json::from_value(b.clone())?);
    }
    let service = match web::string(&p["name"])? {
        "gsi" => {
            web::keys(p, &["name", "url", "boxes", "levels"])?;
            ensure!(
                url.contains("{layer}"),
                lacks("{layer}", "missing layer in url")
            );
            let mut levels = vec![];
            for l in p["levels"]
                .as_array()
                .filter(|a| !a.is_empty())
                .context(refusal(Cause::ProviderLevels {}, "GSI levels"))?
            {
                web::keys(l, &["layer", "source", "zoom"])?;
                let layer = text(&l["layer"])?;
                web::leaf(&layer)?;
                levels.push(Level {
                    layer,
                    source: text(&l["source"])?,
                    zoom: zoom(&l["zoom"])?,
                });
            }
            Service::Gsi { levels }
        }
        "mapterhorn" => {
            let mut fields = vec![
                "name",
                "url",
                "boxes",
                "version",
                "coverage_index",
                "min_zoom",
            ];
            let coverage_index = text(&p["coverage_index"])?;
            let version = text(&p["version"])?;
            let min_zoom = zoom(&p["min_zoom"])?;
            ensure!(
                min_zoom >= 12,
                refusal(
                    Cause::ProviderZoom { least: 12 },
                    "min_zoom must be at least 12"
                )
            );
            let mut finest = |key: &'static str| -> Result<Option<u32>> {
                if p[key].is_null() {
                    return Ok(None);
                }
                fields.push(key);
                let z = zoom(&p[key])?;
                ensure!(
                    z >= min_zoom,
                    refusal(Cause::ProviderZoom { least: min_zoom }, "bad zoom")
                );
                Ok(Some(z))
            };
            let (zoom, max_zoom) = (finest("zoom")?, finest("max_zoom")?);
            ensure!(
                zoom.is_some() || max_zoom.is_some(),
                "expected zoom or max_zoom"
            );
            web::keys(p, &fields)?;
            Service::Mapterhorn(Mapterhorn {
                coverage_index,
                version,
                min_zoom,
                zoom,
                max_zoom,
            })
        }
        _ => bail!(refusal(Cause::ProviderName {}, "unknown terrain provider")),
    };
    Ok(Provider {
        url,
        boxes,
        service,
    })
}

/// `fetch.toml`: checked, with every key left out filled in.
#[derive(Clone, Debug, Serialize)]
pub struct Fetch {
    pub types: Types,
    pub download: Download,
    pub retries: Retries,
    pub timeouts: Timeouts,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Types {
    pub extra: Vec<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Download {
    pub footers_at_a_time: usize,
    pub groups_at_a_time: usize,
    pub batch_mib: u64,
    pub sort_memory_mb: u64,
    pub sort_memory_retry_mb: u64,
    pub region: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Retries {
    pub client_attempts: u64,
    pub type_retries: u64,
    pub catalog_retries: u64,
    pub pauses_s: Vec<AsWritten>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Timeouts {
    pub catalog_s: AsWritten,
    pub s3_connect_s: AsWritten,
    pub s3_request_s: AsWritten,
}

/// The least and the most of the whole numbers of `[download]`.
const DOWNLOAD: [(&str, u64, Option<u64>); 5] = [
    ("footers_at_a_time", 1, Some(64)),
    ("groups_at_a_time", 1, Some(64)),
    ("batch_mib", 1, Some(1024)),
    ("sort_memory_mb", 128, None),
    ("sort_memory_retry_mb", 128, None),
];
fn fetch_message(table: &str, fault: Fault) -> anyhow::Error {
    let (key, value) = match fault {
        Fault::NoTable => {
            return bad_setting(format!("fetch.{table}"), "invalid fetch section").into();
        }
        Fault::UnknownKey(key) => {
            return unknown(
                format!("fetch.{table}.{key}"),
                format!("unknown fetch setting {key}"),
            );
        }
        Fault::Type(key, value) => (key, value),
    };
    let said = match (table, key) {
        ("types", _) => match value.as_array() {
            Some(list) => {
                let ty = list.iter().find(|t| !t.is_string());
                return unknown_type(ty.unwrap_or(&Value::Null));
            }
            None => "types.extra must be a list of type names".into(),
        },
        ("download", "region") => return bad_region(value),
        ("download", _) => return out_of_range(key, value),
        ("retries", "pauses_s") if !value.is_array() => return pauses_missing(),
        ("retries", key) if key != "pauses_s" => format!("invalid retries.{key}"),
        _ => "expected a number".into(),
    };
    bad_setting(format!("fetch.{table}.{key}"), said).into()
}
fn pauses_missing() -> anyhow::Error {
    refusal(Cause::PausesMissing {}, "missing pauses")
        .on(&["fetch.retries.pauses_s"])
        .into()
}
fn unknown_type(v: &Value) -> anyhow::Error {
    let known = acquire::OPTIONAL.join(", ");
    let said = format!("types.extra: unknown type {v}, it takes {known}");
    bad_setting("fetch.types.extra", said).into()
}
fn bad_region(v: &Value) -> anyhow::Error {
    let said = format!("download.region must be lower-case letters, digits and hyphens, not {v}");
    bad_setting("fetch.download.region", said).into()
}
fn out_of_range(key: &str, v: &Value) -> anyhow::Error {
    let bounds = DOWNLOAD.iter().find(|b| b.0 == key);
    let (least, most) = bounds.map_or((0, None), |b| (b.1, b.2));
    let range = most.map_or(format!("of {least} or more"), |most| {
        format!("from {least} to {most}")
    });
    let said = format!("download.{key} must be a whole number {range}, not {v}");
    bad_setting(format!("fetch.download.{key}"), said).into()
}

/// The settings of `fetch.toml`. Every key may be left out.
pub fn fetch(file: Value) -> Result<Fetch> {
    let defaults: Value = toml::from_str(include_str!("../fetch.toml"))?;
    let Value::Object(mut file) = file else {
        bail!("invalid fetch settings")
    };
    for name in file.keys() {
        if defaults.get(name).is_none() {
            return Err(unknown(
                format!("fetch.{name}"),
                format!("unknown section {name}"),
            ));
        }
    }
    let (d, f, m) = (&defaults, &mut file, fetch_message);
    let s = Fetch {
        types: table("types", d, f, m)?,
        download: table("download", d, f, m)?,
        retries: table("retries", d, f, m)?,
        timeouts: table("timeouts", d, f, m)?,
    };
    s.check()?;
    Ok(s)
}
impl Fetch {
    fn check(&self) -> Result<()> {
        let r = &self.retries;
        ensure!(
            r.client_attempts >= 1,
            bad_setting(
                "fetch.retries.client_attempts",
                "invalid retries.client_attempts"
            )
        );
        if r.pauses_s.is_empty() && (r.type_retries != 0 || r.catalog_retries != 0) {
            return Err(pauses_missing());
        }
        let t = &self.timeouts;
        let pauses = r.pauses_s.iter().map(|v| ("retries.pauses_s", v));
        for (key, v) in pauses.chain([
            ("timeouts.catalog_s", &t.catalog_s),
            ("timeouts.s3_connect_s", &t.s3_connect_s),
            ("timeouts.s3_request_s", &t.s3_request_s),
        ]) {
            ensure!(
                Duration::try_from_secs_f64(v.get()).is_ok(),
                bad_setting(format!("fetch.{key}"), "invalid timeout")
            )
        }
        let d = &self.download;
        let values = json!(d);
        for (key, least, most) in DOWNLOAD {
            let good = |n: u64| n >= least && most.is_none_or(|m| n <= m);
            if !values[key].as_u64().is_some_and(good) {
                return Err(out_of_range(key, &values[key]));
            }
        }
        let (retry, first) = (d.sort_memory_retry_mb, d.sort_memory_mb);
        ensure!(
            retry >= first,
            refusal(
                Cause::RetryMemory { retry, first },
                format!(
                    "download.sort_memory_retry_mb ({retry}) must not be below sort_memory_mb \
                     ({first})"
                )
            )
            .on(&[
                "fetch.download.sort_memory_retry_mb",
                "fetch.download.sort_memory_mb"
            ])
        );
        let known = |c: u8| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-';
        if d.region.is_empty() || !d.region.bytes().all(known) {
            return Err(bad_region(&json!(d.region)));
        }
        for ty in &self.types.extra {
            if !acquire::OPTIONAL.contains(&ty.as_str()) {
                return Err(unknown_type(&json!(ty)));
            }
        }
        Ok(())
    }
}
