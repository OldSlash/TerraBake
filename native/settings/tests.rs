//! What the settings of a file come to: the settings a header, a report and a fetch's manifest
//! hold, as exact JSON text, and the message of a file that is refused.
use super::*;

const BAKE: &str = include_str!("../../bake.toml");
const TERRAIN: &str = include_str!("../../terrain.toml");
const FETCH: &str = include_str!("../../fetch.toml");

/// The four keys without a default; every other key is left out.
const BAKE_LEAST: &str = "tolerance_m = { buildings = 1, segments = 2.0, green = 0, water = 0.5 }";

/// Every key with a value that is not the shipped one; whole numbers where a measure may have
/// decimals, and the infrastructure types in another order and one of them twice.
const BAKE_EVERY: &str = r#"
[format]
unit_m = 0.05
block_m = 1500
zstd_level = 3
[tiles]
mode = "grid"
size_m = 500
margin_m = 4000
chunk = 4
[output]
join = true
keep_tiles = true
[run]
workers = 7
[tolerance_m]
buildings = 0
segments = 2
water = 0.25
green = 3
land_use = 1.5
[buildings]
min_area_m2 = 12
min_hole_area_m2 = 0
floor_height_m = 3.25
fallback_height_m = 7
class_height_m = { zoo = 4, house = 5.5, chapel = 0 }
[segments]
graph = true
road_classes = ["steps", "motorway", "unknown"]
rail_classes = []
[green]
forest_source = "both"
land_cover_level = 7
[heights]
height_per_level_m = 7
low_bridge_m = 0
tunnel_depth_per_level_m = 9
open_depth_per_level_m = 5.5
portal_depth_m = 6
deck_thickness_m = 1
light_deck_thickness_m = 0.5
clearance_road_m = 4.5
clearance_rail_m = 7
clearance_light_m = 3
grade_motorway = 0.04
grade_motorway_link = 0.06
grade_trunk_primary = 0.05
grade_road = 0.09
grade_rail = 0.03
grade_light = 1
grade_steps = 0.6
held_m = 0
reach_m = 2000
[bridges]
lane_m = 3
shoulder_m = 0
widest_lane_m = 6
gap_m = 4
turn_deg = 15
beside = 0.5
[walls]
tolerance_m = 0
wall_m = 3
retaining_wall_m = 1.5
city_wall_m = 8
[infrastructure]
types = ["tower", "barrier", "tower", "aerialway"]
tolerance_m = 1
[tool]
source = "https://example.org/terrabake"
[extras]
street_names = true
places = true
roof_shape = true
facade_material = true
num_floors = true
building_names = true
speed_limits = true
prohibited_transitions = true
operating_status = true
"#;

/// Both providers with every key, whole numbers where a value may have decimals.
const TERRAIN_EVERY: &str = r#"
[grid]
cell_m = 10
height_unit_m = 1
block_m = 1000
zstd_level = 1
[requests]
at_a_time = 32
timeout_s = 0.5
[[providers]]
name = "mapterhorn"
boxes = [[-180, -85, 0, 85.5], [0, -10, 20, 10]]
url = "http://127.0.0.1/{z}/{x}/{y}.webp"
zoom = 14
max_zoom = 15
min_zoom = 13
coverage_index = "http://127.0.0.1/index"
version = "http://127.0.0.1/version"
[[providers]]
name = "gsi"
boxes = [[122, 20, 154, 46]]
url = "http://127.0.0.1/{layer}/{z}/{x}/{y}.png"
levels = [{ layer = "dem_png", zoom = 14, source = "gsi-dem10b" }]
"#;

const FETCH_EVERY: &str = r#"
[types]
extra = ["place", "connector", "building_part"]
[download]
footers_at_a_time = 64
groups_at_a_time = 1
batch_mib = 1024
sort_memory_mb = 128
sort_memory_retry_mb = 128
region = "eu-west-1"
[retries]
client_attempts = 1
type_retries = 0
catalog_retries = 0
pauses_s = []
[timeouts]
catalog_s = 0.5
s3_connect_s = 5
s3_request_s = 7.25
"#;

fn read(text: &str) -> Value {
    toml::from_str(text).unwrap()
}

/// `testdata/settings/recorded.json`: per file and variant the JSON the settings come to.
#[test]
fn json_of_the_settings_is_the_recorded_one() -> Result<()> {
    let mut out = json!({});
    for (name, text) in [
        ("shipped", BAKE),
        ("least", BAKE_LEAST),
        ("every", BAKE_EVERY),
    ] {
        let s = bake(read(text))?;
        let header = pipeline::header_settings(&s);
        out["bake"][name] = json!({
            "report": pipeline::report_settings(&header, &s),
            "header": header,
            "source": notice::tool_source(&s),
        });
    }
    for (name, text) in [("shipped", TERRAIN), ("every", TERRAIN_EVERY)] {
        let t = terrain(read(text))?;
        out["terrain"][name] = json!({"header": terrain::grid_header(&t)?, "manifest": t});
    }
    for (name, text) in [("shipped", FETCH), ("least", ""), ("every", FETCH_EVERY)] {
        out["fetch"][name] = json!({"manifest": fetch(read(text))?});
    }
    let recorded = include_str!("../../testdata/settings/recorded.json");
    assert_eq!(serde_json::to_string_pretty(&out)?, recorded.trim_end());
    Ok(())
}

/// Put `value` at the dotted `path` of a file, or remove the key.
fn change(file: &mut Value, path: &str, value: Option<Value>) {
    let (parent, key) = path.rsplit_once('.').unwrap_or(("", path));
    let node = parent
        .split('.')
        .filter(|k| !k.is_empty())
        .fold(file, |v, k| match k.parse::<usize>() {
            Ok(i) => &mut v[i],
            Err(_) => &mut v[k],
        });
    match value {
        Some(value) => node[key] = value,
        None => drop(node.as_object_mut().unwrap().remove(key)),
    }
}

/// Each change alone is refused with its message.
fn refused<T>(text: &str, check: fn(Value) -> Result<T>, cases: Vec<(&str, Option<Value>, &str)>) {
    let mut wrong = vec![];
    for (path, value, message) in cases {
        let mut file = read(text);
        let what = format!("{path} = {value:?}");
        change(&mut file, path, value);
        let given = check(file).err().map(|e| format!("{e:#}"));
        if given.as_deref() != Some(message) {
            wrong.push(format!("{what}: {given:?}, expected {message:?}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn bake_settings_refused_with_their_message() {
    let set = |v: Value| Some(v);
    refused(
        BAKE,
        bake,
        vec![
            ("tolerance_m", None, "missing tolerance_m"),
            ("tolerance_m", set(json!(1)), "missing tolerance_m"),
            ("tolerance_m.water", None, "missing tolerance_m.water"),
            ("green", set(json!("both")), "bad [green]"),
            // unknown keys
            ("tiles.sise_m", set(json!(1)), "unknown tiles.sise_m"),
            ("output.joined", set(json!(true)), "unknown output.joined"),
            ("run.threads", set(json!(2)), "unknown run.threads"),
            ("extras.names", set(json!(true)), "unknown extras.names"),
            (
                "tolerance_m.walls",
                set(json!(1)),
                "unknown tolerance_m.walls",
            ),
            (
                "green.single_trees",
                set(json!(false)),
                "unknown green.single_trees",
            ),
            ("heights.reach", set(json!(1)), "unknown heights.reach"),
            (
                "walls.no_such_key",
                set(json!(1)),
                "unknown walls.no_such_key",
            ),
            (
                "infrastructure.kinds",
                set(json!([])),
                "unknown infrastructure.kinds",
            ),
            // wrong types
            (
                "format.unit_m",
                set(json!("0.1")),
                "invalid format.unit_m: expected a number",
            ),
            (
                "format.block_m",
                set(json!(true)),
                "invalid format.block_m: expected a number",
            ),
            ("format.zstd_level", set(json!(19.0)), "invalid zstd_level"),
            (
                "tiles.size_m",
                set(json!("1")),
                "invalid tiles.size_m: expected a number",
            ),
            (
                "tiles.margin_m",
                set(json!([])),
                "invalid tiles.margin_m: expected a number",
            ),
            ("tiles.chunk", set(json!(8.0)), "invalid chunk"),
            ("output.join", set(json!(1)), "invalid output.join"),
            (
                "output.keep_tiles",
                set(json!("no")),
                "invalid output.keep_tiles",
            ),
            (
                "run.workers",
                set(json!("4")),
                "run.workers must be in 1..64",
            ),
            (
                "run.workers",
                set(json!(2.0)),
                "run.workers must be in 1..64",
            ),
            (
                "tolerance_m.green",
                set(json!("2")),
                "invalid tolerance_m.green: expected a number",
            ),
            (
                "buildings.min_area_m2",
                set(json!(false)),
                "invalid buildings.min_area_m2: expected a number",
            ),
            (
                "buildings.class_height_m",
                set(json!(3)),
                "invalid building classes",
            ),
            (
                "buildings.class_height_m.house",
                set(json!("6")),
                "expected a number",
            ),
            ("segments.graph", set(json!(1)), "invalid segments.graph"),
            (
                "segments.road_classes",
                set(json!("steps")),
                "expected class list",
            ),
            (
                "segments.rail_classes",
                set(json!([1])),
                "unknown rail_classes class 1",
            ),
            (
                "green.forest_source",
                set(json!(1)),
                "invalid green settings",
            ),
            (
                "green.land_cover_level",
                set(json!(8.0)),
                "invalid green settings",
            ),
            (
                "heights.reach_m",
                set(json!("1")),
                "invalid heights.reach_m: expected a number",
            ),
            (
                "walls.wall_m",
                set(json!("2")),
                "invalid walls.wall_m: expected a number",
            ),
            (
                "infrastructure.types",
                set(json!("tower")),
                "invalid infrastructure types",
            ),
            (
                "infrastructure.types",
                set(json!([1])),
                "invalid infrastructure type",
            ),
            (
                "infrastructure.tolerance_m",
                set(json!("1")),
                "invalid infrastructure.tolerance_m: expected a number",
            ),
            ("extras.places", set(json!(1)), "invalid extras.places"),
            // out of bounds, and the rules between settings
            ("format.unit_m", set(json!(0)), "invalid format dimensions"),
            (
                "format.block_m",
                set(json!(-1)),
                "invalid format dimensions",
            ),
            ("format.zstd_level", set(json!(0)), "invalid zstd_level"),
            ("format.zstd_level", set(json!(20)), "invalid zstd_level"),
            ("tiles.chunk", set(json!(0)), "invalid chunk"),
            ("run.workers", set(json!(0)), "run.workers must be in 1..64"),
            (
                "run.workers",
                set(json!(65)),
                "run.workers must be in 1..64",
            ),
            (
                "tolerance_m.land_use",
                set(json!(-0.5)),
                "negative tolerance",
            ),
            (
                "buildings.floor_height_m",
                set(json!(-1)),
                "negative buildings.floor_height_m",
            ),
            (
                "buildings.class_height_m.house",
                set(json!(-1)),
                "negative class height",
            ),
            (
                "segments.road_classes",
                set(json!(["steps", "no way"])),
                "unknown road_classes class \"no way\"",
            ),
            (
                "green.forest_source",
                set(json!("trees")),
                "invalid green settings",
            ),
            (
                "green.land_cover_level",
                set(json!(-1)),
                "invalid green settings",
            ),
            (
                "heights.grade_rail",
                set(json!(0)),
                "invalid height setting grade_rail",
            ),
            (
                "heights.reach_m",
                set(json!(0)),
                "invalid height setting reach_m",
            ),
            (
                "heights.clearance_road_m",
                set(json!(-1)),
                "invalid height setting clearance_road_m",
            ),
            (
                "heights.reach_m",
                set(json!(1401)),
                "tiles.margin_m (3000 m) must cover twice heights.reach_m and heights.held_m \
                 (2 x 1401 m + 200 m)",
            ),
            (
                "heights.held_m",
                set(json!(201)),
                "tiles.margin_m (3000 m) must cover twice heights.reach_m and heights.held_m \
                 (2 x 1400 m + 201 m)",
            ),
            (
                "heights.held_m",
                set(json!(-1)),
                "invalid height setting held_m",
            ),
            ("bridges.lane_m", set(json!(0)), "invalid bridges.lane_m"),
            ("bridges.gap_m", set(json!(-1)), "invalid bridges.gap_m"),
            ("bridges.beside", set(json!(1.1)), "invalid bridges.beside"),
            (
                "walls.tolerance_m",
                set(json!(-1)),
                "invalid walls.tolerance_m",
            ),
            (
                "walls.city_wall_m",
                set(json!(0)),
                "invalid walls.city_wall_m",
            ),
            (
                "infrastructure.tolerance_m",
                set(json!(-1)),
                "negative infrastructure tolerance",
            ),
            (
                "infrastructure.types",
                set(json!(["tower", "no such type"])),
                "unknown infrastructure type no such type",
            ),
        ],
    );
    let text = BAKE
        .replace("join = false", "join = true")
        .replace("block_m = 2000.0", "block_m = 1500");
    assert_eq!(
        bake(read(&text)).err().unwrap().to_string(),
        "bake settings: with output.join, format.block_m (1500 m) must be a whole number of \
         tile edges, tiles.size_m (1000 m)"
    );
}

#[test]
fn terrain_settings_refused_with_their_message() {
    let set = |v: Value| Some(v);
    let grid = r#"expected settings ["cell_m", "height_unit_m", "block_m", "zstd_level"]"#;
    refused(
        TERRAIN,
        terrain,
        vec![
            // missing and unknown keys
            (
                "grid",
                None,
                r#"expected settings ["grid", "requests", "providers"]"#,
            ),
            (
                "tiles",
                set(json!({})),
                r#"expected settings ["grid", "requests", "providers"]"#,
            ),
            ("grid.cell_m", None, grid),
            ("grid.cells_m", set(json!(5)), grid),
            (
                "requests.pause_s",
                set(json!(1)),
                r#"expected settings ["at_a_time", "timeout_s"]"#,
            ),
            (
                "providers.0.version",
                set(json!("x")),
                r#"expected settings ["name", "url", "boxes", "levels"]"#,
            ),
            (
                "providers.0.levels.0.edge",
                set(json!(1)),
                r#"expected settings ["layer", "source", "zoom"]"#,
            ),
            (
                "providers.1.levels",
                set(json!([])),
                r#"expected settings ["name", "url", "boxes", "version", "coverage_index", "min_zoom", "max_zoom"]"#,
            ),
            ("providers.1.max_zoom", None, "expected zoom or max_zoom"),
            // wrong types
            ("grid", set(json!(1)), "expected table"),
            ("grid.cell_m", set(json!("5")), "expected a number"),
            ("grid.block_m", set(json!(true)), "expected a number"),
            (
                "grid.zstd_level",
                set(json!(19.0)),
                "invalid terrain.grid: invalid zstd level",
            ),
            (
                "requests.at_a_time",
                set(json!("4")),
                "invalid terrain.requests",
            ),
            ("requests.timeout_s", set(json!("60")), "expected a number"),
            ("providers", set(json!({})), "terrain.providers"),
            ("providers.0.name", set(json!(1)), "expected non-empty text"),
            ("providers.0.url", set(json!(1)), "expected non-empty text"),
            ("providers.0.boxes", set(json!(1)), "provider boxes"),
            ("providers.0.levels", set(json!(1)), "GSI levels"),
            (
                "providers.0.levels.0.zoom",
                set(json!("14")),
                "invalid zoom",
            ),
            (
                "providers.0.levels.0.source",
                set(json!("")),
                "expected non-empty text",
            ),
            (
                "providers.1.version",
                set(json!(1)),
                "expected non-empty text",
            ),
            ("providers.1.max_zoom", set(json!(16.0)), "invalid zoom"),
            // out of bounds, and the rules between settings
            (
                "grid.cell_m",
                set(json!(0)),
                "invalid terrain.grid: bad terrain cell_m",
            ),
            (
                "grid.height_unit_m",
                set(json!(-0.1)),
                "invalid terrain.grid: bad terrain height_unit_m",
            ),
            (
                "grid.block_m",
                set(json!(0)),
                "invalid terrain.grid: bad terrain block_m",
            ),
            ("grid.block_m", set(json!(12)), "invalid terrain.grid"),
            (
                "grid.zstd_level",
                set(json!(20)),
                "invalid terrain.grid: invalid zstd level",
            ),
            (
                "requests.at_a_time",
                set(json!(33)),
                "invalid terrain.requests",
            ),
            (
                "requests.timeout_s",
                set(json!(0)),
                "invalid terrain.requests",
            ),
            ("providers", set(json!([])), "terrain.providers"),
            (
                "providers.0.name",
                set(json!("other")),
                "unknown terrain provider",
            ),
            (
                "providers.0.url",
                set(json!("http://{x}/{y}")),
                "bad tile url",
            ),
            (
                "providers.0.url",
                set(json!("{x}{y}{z}")),
                "missing layer in url",
            ),
            (
                "providers.0.boxes",
                set(json!([[10, 0, 10, 5]])),
                "bad provider box",
            ),
            ("providers.0.levels", set(json!([])), "GSI levels"),
            ("providers.0.levels.0.zoom", set(json!(23)), "invalid zoom"),
            (
                "providers.1.min_zoom",
                set(json!(11)),
                "min_zoom must be at least 12",
            ),
            ("providers.1.max_zoom", set(json!(11)), "bad zoom"),
        ],
    );
}

#[test]
fn fetch_settings_refused_with_their_message() {
    let set = |v: Value| Some(v);
    refused(
        FETCH,
        fetch,
        vec![
            ("retry", set(json!({})), "unknown section retry"),
            ("types", set(json!([])), "invalid fetch section"),
            // unknown keys
            ("types.more", set(json!([])), "unknown fetch setting more"),
            (
                "download.batch_mb",
                set(json!(1)),
                "unknown fetch setting batch_mb",
            ),
            (
                "retries.type_retry",
                set(json!(1)),
                "unknown fetch setting type_retry",
            ),
            (
                "timeouts.connect_s",
                set(json!(1)),
                "unknown fetch setting connect_s",
            ),
            // wrong types
            (
                "types.extra",
                set(json!("place")),
                "types.extra must be a list of type names",
            ),
            (
                "types.extra",
                set(json!([1])),
                "types.extra: unknown type 1, it takes building_part, connector, place",
            ),
            (
                "download.batch_mib",
                set(json!(32.0)),
                "download.batch_mib must be a whole number from 1 to 1024, not 32.0",
            ),
            (
                "download.sort_memory_mb",
                set(json!("384")),
                "download.sort_memory_mb must be a whole number of 128 or more, not \"384\"",
            ),
            (
                "download.region",
                set(json!(1)),
                "download.region must be lower-case letters, digits and hyphens, not 1",
            ),
            (
                "retries.client_attempts",
                set(json!("1")),
                "invalid retries.client_attempts",
            ),
            ("retries.pauses_s", set(json!(10)), "missing pauses"),
            ("retries.pauses_s", set(json!(["10"])), "expected a number"),
            ("timeouts.catalog_s", set(json!("60")), "expected a number"),
            // out of bounds, and the rules between settings
            (
                "types.extra",
                set(json!(["place", "water"])),
                "types.extra: unknown type \"water\", it takes building_part, connector, place",
            ),
            (
                "download.footers_at_a_time",
                set(json!(65)),
                "download.footers_at_a_time must be a whole number from 1 to 64, not 65",
            ),
            (
                "download.groups_at_a_time",
                set(json!(0)),
                "download.groups_at_a_time must be a whole number from 1 to 64, not 0",
            ),
            (
                "download.sort_memory_retry_mb",
                set(json!(127)),
                "download.sort_memory_retry_mb must be a whole number of 128 or more, not 127",
            ),
            (
                "download.sort_memory_retry_mb",
                set(json!(200)),
                "download.sort_memory_retry_mb (200) must not be below sort_memory_mb (384)",
            ),
            (
                "download.region",
                set(json!("")),
                "download.region must be lower-case letters, digits and hyphens, not \"\"",
            ),
            (
                "retries.client_attempts",
                set(json!(0)),
                "invalid retries.client_attempts",
            ),
            (
                "retries.type_retries",
                set(json!(-1)),
                "invalid retries.type_retries",
            ),
            (
                "retries.catalog_retries",
                set(json!(1.0)),
                "invalid retries.catalog_retries",
            ),
            ("retries.pauses_s", set(json!([])), "missing pauses"),
            ("retries.pauses_s", set(json!([10, -1])), "invalid timeout"),
            ("timeouts.s3_connect_s", set(json!(-1)), "invalid timeout"),
        ],
    );
}
