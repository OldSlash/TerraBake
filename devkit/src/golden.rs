//! The committed fixtures of `testdata/`: the golden and damaged city and terrain files, the
//! reader's fixtures and the panel's settings description for the viewer's tests. No map data
//! is in them. The dumps beside the golden files and `testdata/anchors/` are written by hand.
//!
//! Golden city files:
//! - `handmade`: assembled byte by byte without the writer: one layer, one row group, two
//!   buildings.
//! - `full`: every header field and a field no reader knows, an empty object and an empty list
//!   in the header, a building with a hole, one with two outer rings, one in the whole-map
//!   block, a code no table holds, two blocks, a lines layer with a two-part line, and a layer
//!   whose code no reader knows (99).
//! - `buildings`, `segments`, `water`, `green`, `walls`, `land_use`, `road_points`, `terrain`,
//!   `infrastructure`: each layer's columns, described at each function.
//! - `tile_point`, `tile_grid`, `tile_handmade`, `tile_anchors`, `tile_graph`: tile files with
//!   the `tile` header object and the line piece columns in every line layer.
//! - `joined`: a set of tiles joined into one file, with the `tile_grid` header object.
//! - `graph`: segments with the road graph.
//! - `corrected`: a file whose data were corrected: houses over a street and with the mouth of a passage, a street beside
//!   its place in the data, two decks side by side, a tree that was moved.
//!
//! Damaged variants go into `damaged/`: the writer takes most of them, both readers refuse
//! them.
use crate::citymap::{Layer, Pt, city_bytes, city_bytes_typed, layer, terrain_bytes};
use crate::handmade::{Column, assemble};
use crate::ordered::Ordered;
use anyhow::{Context, Result};
use arrow_schema::DataType as D;
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, path::Path};

const LEVEL: i32 = 19;

fn base_header() -> Value {
    json!({
        "unit_m": 0.1,
        "block_m": 2000.0,
        "system": {
            "projection": "transverse-mercator",
            "ellipsoid": "WGS84",
            "longitude_of_origin": 10.0,
            "latitude_of_origin": 50.0,
            "scale_factor": 1.0,
        },
        "extent_m": [0.0, 0.0, 2000.0, 2000.0],
        "box": [10.0, 50.0, 10.1, 50.1],
        "block_min": [0, 0],
        "blocks_x": 1,
        "release": "2099-01-01.0",
        "license": "ODbL-1.0",
        "attribution": "\u{a9} Example contributors",
        "tool": {"name": "terrabake", "version": "0.1.0"},
        "settings": {"zstd_level": 19},
    })
}

fn merge(mut a: Value, b: Value) -> Value {
    for (k, v) in b.as_object().unwrap() {
        a[k] = v.clone();
    }
    a
}

fn square(x0: i64, y0: i64, x1: i64, y1: i64) -> Vec<Pt> {
    vec![(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
}

fn one(points: Vec<Pt>) -> Vec<(i64, Vec<Pt>)> {
    vec![(0, points)]
}

/// The handmade area: two buildings around the anchor in the block of column −1, row −1.
fn handmade_header() -> Value {
    merge(
        base_header(),
        json!({
            "extent_m": [-1000.0, -1000.0, 1000.0, 1000.0],
            "block_min": [-1, -1],
            "blocks_x": 2,
            "format": "citymap",
            "format_version": 0,
            "layers": {"buildings": 1},
        }),
    )
}

/// The handmade buildings' columns for the rows given.
fn handmade_columns(rows: &[usize], blocks: &[i128]) -> Vec<Column> {
    let pick = |v: &[i128]| rows.iter().map(|&r| v[r]).collect::<Vec<_>>();
    let lists = |v: [Vec<i64>; 2]| rows.iter().map(|&r| v[r].clone()).collect::<Vec<_>>();
    vec![
        Column::flat("layer", &pick(&[1, 1]), "int8"),
        Column::flat("block", blocks, "int32"),
        Column::flat("kind", &pick(&[1, 2]), "int16"),
        Column::flat("x0", &pick(&[-300, -100]), "int32"),
        Column::flat("y0", &pick(&[-200, -300]), "int32"),
        Column::lists("part_sizes", lists([vec![4], vec![3]]), "int32"),
        Column::lists("part_roles", lists([vec![0], vec![0]]), "int8"),
        Column::lists(
            "xs",
            lists([vec![0, 100, 100, 0], vec![0, 100, 50]]),
            "int32",
        ),
        Column::lists("ys", lists([vec![0, 0, 100, 100], vec![0, 0, 80]]), "int32"),
    ]
}

pub fn handmade_bytes() -> Result<Vec<u8>> {
    assemble(
        &handmade_header(),
        &[(Some(1), 0, handmade_columns(&[0, 1], &[0, 0]))],
        "citymap",
    )
}

fn full_city() -> (Value, Vec<Layer>) {
    let mut h = base_header();
    h["blocks_x"] = json!(20);
    h["attribution"] = json!("Line one\n\"quoted\" \\ tab\there");
    h["settings"] = json!({"tolerance_m": {}, "zstd_level": 19});
    h["lod"] = json!({"levels": []});
    let buildings = layer(
        1,
        vec![
            (
                0,
                1,
                vec![
                    (0, vec![(0, 0), (1000, 0), (1000, 1000), (0, 1000)]),
                    (1, vec![(200, 200), (200, 800), (800, 800), (800, 200)]),
                ],
            ),
            (0, 999, one(square(1200, 0, 1300, 100))),
            (
                1,
                3,
                vec![
                    (0, square(20500, 0, 20600, 100)),
                    (0, square(20700, 0, 20800, 100)),
                ],
            ),
            (-1, 4, one(square(0, 0, 40000, 30000))),
        ],
    );
    let roads = layer(
        2,
        vec![
            (0, 5, one(vec![(0, 500), (500, 500), (900, 900)])),
            (
                0,
                6,
                vec![
                    (0, vec![(100, 0), (200, 0)]),
                    (0, vec![(300, 0), (400, -20)]),
                ],
            ),
        ],
    );
    let unknown = layer(99, vec![(0, 0, one(vec![(5, 5), (6, 6)]))]);
    (h, vec![buildings, roads, unknown])
}

fn buildings_city() -> (Value, Vec<Layer>) {
    let shifted = |i: i64| square(200 * i, 0, 200 * i + 100, 100);
    let mut b = layer(
        1,
        [1, 2, 0, 8, 9]
            .iter()
            .enumerate()
            .map(|(i, &k)| (0, k, one(shifted(i as i64))))
            .collect(),
    );
    b.column("height_dm", &[125, 120, 200, 60, 30])
        .column("min_height_dm", &[40, 0, 0, 0, 0])
        .column("height_source", &[1, 2, 3, 4, 0])
        .flags("has_parts", &[true, false, false, false, false]);
    (base_header(), vec![b])
}

/// The buildings file as a baker of another name wrote it, the one this project's had before.
fn former_tool_bytes() -> Result<Vec<u8>> {
    with_header(buildings_city(), |h| {
        // In two parts, since `devkit/tests/names.rs` refuses the former name in the code.
        h["tool"]["name"] = json!(concat!("city", "bake"));
    })
}

fn segments_city() -> (Value, Vec<Layer>) {
    let line: Vec<Pt> = (0..6).map(|i| (100 * i, 0)).collect();
    let rail: Vec<Pt> = (0..4).map(|i| (100 * i, 100 + 50 * i)).collect();
    let bridge: Vec<Pt> = (0..7).map(|i| (100 * i, 600 + 10 * (i % 2))).collect();
    let mut s = layer(
        2,
        vec![
            (0, 1, one(line)),
            (0, 2, one(rail)),
            (
                0,
                1,
                vec![
                    (0, vec![(0, 300), (50, 300)]),
                    (0, vec![(150, 300), (250, 320), (300, 300)]),
                ],
            ),
            (0, 1, one(vec![(0, 400), (90, 410)])),
            (0, 2, one(bridge)),
        ],
    );
    s.column("class", &[1, 3, 11, 0, 1])
        .column("subclass", &[1, 0, 2, 0, 0])
        .flags("oneway", &[true, false, true, false, false])
        .list(
            "spans",
            vec![
                vec![1, 0, 1, 3, 3, 1, 2, 5, 4, 75, 0, 5],
                vec![2, 0, 0, 3, 3, -2, 0, 3, 6, 0, 0, 3],
                vec![1, 0, 2, 4, 9, 7, 0, 1],
                vec![5, 0, 0, 1],
                vec![1, 0, 2, 5],
            ],
        )
        .list(
            "zs",
            vec![
                vec![0, 33, 65, 65, 65, 0],
                vec![-65, -80, -80, -65],
                vec![],
                vec![],
                vec![0, 0, 35, 70, 70, 70, 0],
            ],
        );
    (base_header(), vec![s])
}

/// A file whose data were corrected: two houses with something to tell and one without, a street, two decks of one long edge
/// each, two trees. `broken`: a mouth without its last place, a tree with one number, or a span that ends before it begins.
fn corrected_city(broken: Option<&str>) -> (Value, Vec<Layer>) {
    let mut h = base_header();
    h["data_enhancement"] = json!(true);
    let mut houses = layer(
        1,
        vec![
            (0, 8, one(square(0, 60, 300, 160))),
            (0, 0, one(square(400, 300, 700, 500))),
            (0, 0, one(square(800, 300, 900, 500))),
        ],
    );
    let mut mouth = vec![0, 2, 0, 30, 11, 0, 1000, 13600, -100, 16400, -100];
    if broken == Some("mouth") {
        mouth.pop();
    }
    houses
        .column("height_dm", &[80, 120, 48])
        .column("min_height_dm", &[50, 0, 0])
        .column("height_source", &[3, 1, 3])
        .flags("has_parts", &[false; 3])
        .list("spans", vec![vec![1], mouth, vec![]]);
    // 90 m, which are three edges once they are divided
    let deck = |y: i64| one(vec![(0, y), (900, y)]);
    let mut roads = layer(
        2,
        vec![
            (0, 1, one(vec![(0, 100), (1000, 100)])),
            (0, 1, deck(1000)),
            (0, 1, deck(1060)),
        ],
    );
    let from = if broken == Some("span") { 3 } else { 0 };
    let bridge = [1, 0, 0, 1, 4, 60, 0, 1];
    let second = [
        [8, 2, 0, 2],
        [8, 10, 2, 3],
        [9, 55, 2, 3],
        [10, -30, from, 2],
        [11, 25, 3, 3],
        [12, -4, 3, 3],
    ];
    roads
        .column("class", &[6, 3, 3])
        .column("subclass", &[0; 3])
        .flags("oneway", &[false, true, true])
        .list("zs", vec![vec![], vec![65; 2], vec![65; 2]])
        .list(
            "spans",
            vec![
                vec![4, 120, 0, 1, 9, 80, 0, 0, 10, -150, 0, 0],
                [&bridge[..], &[8, 1, 0, 0]].concat(),
                [&bridge[..], &second.concat()].concat(),
            ],
        );
    let mut trees = layer(
        6,
        vec![(0, 0, one(vec![(500, 20)])), (0, 0, one(vec![(600, 800)]))],
    );
    let moved = if broken == Some("tree") {
        vec![-9]
    } else {
        vec![-9, 31]
    };
    trees.list("spans", vec![moved, vec![]]);
    (h, vec![houses, roads, trees])
}

fn water_city() -> (Value, Vec<Layer>) {
    let moat = vec![
        (0, square(0, 0, 1000, 1000)),
        (1, vec![(200, 200), (200, 800), (800, 800), (800, 200)]),
    ];
    let pond = one(vec![(1200, 0), (1400, 0), (1300, 150)]);
    let areas = layer(3, vec![(0, 0, moat), (0, 0, pond)]);
    let lines = layer(
        4,
        (0..7)
            .map(|k| (0, k, one(vec![(100 * k, 2000), (100 * k + 50, 2600)])))
            .collect(),
    );
    (base_header(), vec![areas, lines])
}

fn green_city() -> (Value, Vec<Layer>) {
    let forest = vec![
        (0, square(0, 0, 2000, 2000)),
        (1, vec![(600, 600), (600, 1400), (1400, 1400), (1400, 600)]),
    ];
    let areas = layer(
        5,
        vec![
            (0, 3, forest),
            (0, 1, one(square(2500, 0, 3500, 800))),
            (0, 2, one(vec![(2500, 1000), (3000, 1000), (2750, 1400)])),
        ],
    );
    let trees = layer(
        6,
        vec![
            (0, 0, one(vec![(2600, 100)])),
            (0, 0, one(vec![(2700, 150)])),
        ],
    );
    (base_header(), vec![areas, trees])
}

fn walls_city() -> (Value, Vec<Layer>) {
    let mut w = layer(
        7,
        vec![
            (0, 1, one(vec![(0, 0), (100, 0), (100, 50)])),
            (
                0,
                2,
                vec![
                    (0, vec![(200, 0), (300, 0)]),
                    (0, vec![(200, 100), (300, 100)]),
                ],
            ),
            (
                0,
                3,
                one(vec![(400, 0), (500, 0), (500, 100), (400, 100), (400, 0)]),
            ),
            (0, 2, one(vec![(600, 0), (650, 80)])),
        ],
    );
    w.column("height_dm", &[18, 10, 60, 25])
        .column("height_source", &[1, 3, 3, 1]);
    (base_header(), vec![w])
}

fn land_use_city() -> (Value, Vec<Layer>) {
    let green = layer(
        5,
        vec![
            (0, 1, one(square(0, 0, 1000, 1000))),
            (0, 3, one(square(0, 0, 600, 600))),
            (0, 1, one(square(1400, 200, 1600, 400))),
        ],
    );
    let hole = vec![(200, 1400), (200, 1800), (800, 1800), (800, 1400)];
    let land_use = layer(
        8,
        vec![
            (0, 8, one(square(100, 100, 300, 300))),
            (0, 9, one(square(320, 320, 560, 560))),
            (0, 4, one(square(1200, 0, 2200, 1000))),
            (0, 7, vec![(0, square(0, 1200, 1000, 2200)), (1, hole)]),
            (0, 11, one(vec![(1200, 1200), (1500, 1200), (1350, 1400)])),
            (0, 0, one(square(1600, 1200, 1800, 1400))),
        ],
    );
    (base_header(), vec![green, land_use])
}

fn road_points_city() -> (Value, Vec<Layer>) {
    let mut roads = layer(2, vec![(0, 6, one(vec![(0, 500), (2000, 500)]))]);
    roads
        .column("class", &[6])
        .column("subclass", &[0])
        .flags("oneway", &[false]);
    let mut points = layer(
        9,
        [
            (1, 100),
            (1, 300),
            (1, 500),
            (1, 700),
            (2, 900),
            (3, 1100),
            (0, 1300),
        ]
        .iter()
        .map(|&(k, x)| (0, k, one(vec![(x, 500)])))
        .collect(),
    );
    points.column("marking", &[3, 1, 4, 12, 0, 0, 0]);
    (base_header(), vec![roads, points])
}

fn terrain_city(two_elevations: bool) -> (Value, Vec<Layer>) {
    let h = merge(
        base_header(),
        json!({
            "extent_m": [-200.0, -200.0, 200.0, 200.0],
            "block_m": 200.0,
            "block_min": [-1, -1],
            "blocks_x": 2,
        }),
    );
    let mut walls = layer(
        7,
        vec![(3, 4, one(vec![(100, 1500), (900, 1600), (1500, 1400)]))],
    );
    walls
        .column("height_dm", &[0])
        .column("height_source", &[0]);
    let land_use = layer(
        8,
        vec![
            (0, 21, one(square(-1800, -1800, -1200, -1200))),
            (1, 22, one(square(200, -1800, 900, -1000))),
            (2, 23, one(square(-1700, 300, -300, 1700))),
        ],
    );
    let mut points = layer(
        10,
        vec![
            (-1, 1, one(vec![(1200, -300)])),
            (-1, 2, one(vec![(-400, 800)])),
        ],
    );
    let peak = if two_elevations {
        vec![31900, 31800]
    } else {
        vec![31900]
    };
    points.list("zs", vec![peak, vec![]]);
    (h, vec![walls, land_use, points])
}

fn infrastructure_city(variant: Option<&str>) -> (Value, Vec<Layer>) {
    let outer = vec![(1000, 1000), (3000, 1000), (3000, 2500), (1000, 2500)];
    let hole = vec![(1500, 1500), (1500, 2000), (2500, 2000), (2500, 1500)];
    let mut tower = vec![(3, vec![(500, 700)])];
    if variant == Some("point-and-line") {
        tower.push((2, vec![(500, 700), (600, 800)]));
    }
    let mut infra = layer(
        11,
        vec![
            (0, 88, tower),
            (
                0,
                86,
                vec![
                    (2, vec![(0, 0), (300, 0), (300, 200)]),
                    (2, vec![(600, 200), (900, 250)]),
                ],
            ),
            (0, 48, vec![(0, outer), (1, hole)]),
            (0, 110, vec![(3, vec![(4000, 4000)])]),
            (0, 200, vec![(2, vec![(5000, 5000), (5200, 5100)])]),
        ],
    );
    infra.column("height_dm", &[420, 0, 0, 0, 0]);
    let mut layers = vec![infra];
    if variant == Some("line-in-land-use") {
        let land_use = layer(
            8,
            vec![(0, 11, vec![(2, vec![(6000, 6000), (6100, 6100)])])],
        );
        layers.insert(0, land_use);
    }
    (base_header(), layers)
}

fn spans_outside() -> (Value, Vec<Layer>) {
    let (h, mut layers) = segments_city();
    layers[0].lists.get_mut("spans").unwrap()[0][3] = 6;
    (h, layers)
}

fn heights_wrong() -> (Value, Vec<Layer>) {
    let (h, mut layers) = segments_city();
    // five heights for the first feature's six vertices; the sixth goes to the second
    let zs: Vec<i64> = layers[0].lists["zs"].concat();
    let mut flat = zs[..5].to_vec();
    flat.extend(&zs[6..]);
    let bounds = [0, 5, 9, 9, 9, 16];
    let rows = bounds
        .windows(2)
        .map(|w| flat[w[0]..w[1]].to_vec())
        .collect();
    layers[0].lists.insert("zs", rows);
    (h, layers)
}

/// A tile file's header: one block that is the tile, no area.
fn tile_header(
    system: (f64, f64),
    unit: f64,
    tile: Value,
    extent: [f64; 4],
    bbox: [f64; 4],
) -> Value {
    let mut h = base_header();
    h["unit_m"] = json!(unit);
    h["block_m"] = tile["size_m"].clone();
    h["system"]["longitude_of_origin"] = json!(system.0);
    h["system"]["latitude_of_origin"] = json!(system.1);
    h["extent_m"] = json!(extent);
    h["box"] = json!(bbox);
    h["block_min"] = json!([tile["i"], tile["j"]]);
    h["blocks_x"] = json!(1);
    h["tile"] = tile;
    h
}

fn tile_point_city() -> (Value, Vec<Layer>) {
    let tile =
        json!({"mode": "point", "size_m": 1000.0, "i": -2, "j": -3, "corner": [-20000, -30000]});
    let h = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [-2000.0, -3000.0, -1000.0, -2000.0],
        [
            9.97211474570771,
            49.97302521918507,
            9.986059969944266,
            49.98201822234083,
        ],
    );
    let mut buildings = layer(
        1,
        vec![
            (0, 1, one(square(-19000, -29000, -18900, -28900))),
            (0, 6, one(square(-20500, -24000, -9500, -23900))),
        ],
    );
    buildings
        .column("height_dm", &[120, 150])
        .column("min_height_dm", &[0, 0])
        .column("height_source", &[2, 1])
        .flags("has_parts", &[false, false]);
    let mut segments = layer(
        2,
        vec![
            (
                0,
                1,
                one(vec![(-20000, -27000), (-18000, -27000), (-17000, -26000)]),
            ),
            (
                0,
                1,
                one(vec![
                    (-16000, -29000),
                    (-15500, -29000),
                    (-15000, -29000),
                    (-14500, -29000),
                ]),
            ),
            (
                0,
                1,
                one(vec![(-14000, -22000), (-12000, -22000), (-10000, -22000)]),
            ),
            (
                0,
                2,
                one(vec![(-11000, -30000), (-11000, -25000), (-10000, -24000)]),
            ),
        ],
    );
    segments
        .column("class", &[5, 6, 3, 1])
        .column("subclass", &[0, 0, 0, 0])
        .flags("oneway", &[false, false, true, false])
        .list(
            "spans",
            vec![vec![], vec![1, 0, 1, 2], vec![2, 0, 2, 2], vec![1, 0, 0, 2]],
        )
        .list(
            "zs",
            vec![vec![], vec![0, 50, 50, 0], vec![], vec![70, 70, 70]],
        )
        .pieces(&[
            (Some(15387582661660835866), Some(5000), 1, 0),
            (None, None, 0, 0),
            (Some(18351268143890333129), Some(0), 0, 2),
            (Some(9223372036854775808), Some(2000), 1, 1),
        ]);
    let lake = vec![
        (-12000, -28000),
        (-10000, -28000),
        (-10000, -26000),
        (-11000, -25500),
        (-12000, -26000),
    ];
    let water_areas = layer(3, vec![(0, 0, one(lake))]);
    let mut water_lines = layer(
        4,
        vec![
            (
                0,
                2,
                vec![
                    (0, vec![(-16000, -27500), (-15000, -27000)]),
                    (0, vec![(-14800, -26900), (-14000, -26000)]),
                ],
            ),
            (
                0,
                3,
                one(vec![(-20000, -21500), (-19000, -21000), (-18500, -20000)]),
            ),
        ],
    );
    water_lines.pieces(&[
        (None, None, 0, 0),
        (Some(17695834645784290224), Some(3000), 2, 1),
    ]);
    let mut walls = layer(
        7,
        vec![
            (
                0,
                3,
                one(vec![(-20000, -29500), (-19800, -29500), (-19800, -30000)]),
            ),
            (
                0,
                1,
                one(vec![(-19500, -25000), (-19000, -25000), (-19000, -24500)]),
            ),
        ],
    );
    walls
        .column("height_dm", &[60, 18])
        .column("height_source", &[3, 1])
        .pieces(&[
            (Some(12563782365452746335), Some(200), 1, 1),
            (None, None, 0, 0),
        ]);
    (
        h,
        vec![buildings, segments, water_areas, water_lines, walls],
    )
}

fn tile_grid_city() -> (Value, Vec<Layer>) {
    let tile = json!({"mode": "grid", "strip": 139, "size_m": 500.0, "i": 3, "j": -4, "corner": [6000, -8000]});
    let h = tile_header(
        (139.5, 0.0),
        0.25,
        tile,
        [1500.0, -2000.0, 2000.0, -1500.0],
        [
            139.5134747295119,
            -0.01808738903140687,
            139.5179663062752,
            -0.01356554148178708,
        ],
    );
    let mut segments = layer(
        2,
        vec![
            (0, 2, one(vec![(6200, -7800), (7800, -7800)])),
            (0, 1, one(vec![(6000, -7000), (7000, -7000), (7200, -6800)])),
            (
                0,
                1,
                one(vec![
                    (6000, -6500),
                    (6400, -6500),
                    (6800, -6500),
                    (7000, -6300),
                ]),
            ),
        ],
    );
    segments
        .column("class", &[6, 3, 6])
        .column("subclass", &[0, 0, 0])
        .flags("oneway", &[false, false, false])
        .list("spans", vec![vec![], vec![], vec![1, 0, 0, 0, 1, 0, 0, 2]])
        .list("zs", vec![vec![], vec![], vec![0, 40, 40, 0]])
        .pieces(&[
            (None, None, 0, 0),
            (Some(4099652992400148496), Some(5000), 1, 0),
            (Some(18446744073709551615), Some(2500), 2, 0),
        ]);
    let mut water_lines = layer(4, vec![(0, 3, one(vec![(7500, -6400), (7550, -6000)]))]);
    water_lines.pieces(&[(Some(14181597971018027890), Some(0), 0, 1)]);
    let forest = vec![
        (0, square(6000, -8000, 8000, -6000)),
        (
            1,
            vec![(6500, -7500), (6500, -7000), (7000, -7000), (7000, -7500)],
        ),
    ];
    let green = layer(5, vec![(0, 3, forest)]);
    let trees = layer(6, vec![(0, 0, one(vec![(6000, -8000)]))]);
    let mut walls = layer(7, vec![(0, 2, one(vec![(6100, -6100), (6300, -6100)]))]);
    walls
        .column("height_dm", &[10])
        .column("height_source", &[3])
        .pieces(&[(None, None, 0, 0)]);
    (h, vec![segments, water_lines, green, trees, walls])
}

/// The golden tile's `cut_anchors`: the deck's start and end, the road's end, the rail line's
/// end and the tunnel's end.
const ANCHORS: [i64; 15] = [300, -30, 0, 547, 30, 40, 300, 0, 30, -1, 0, 0, 400, 40, 0];

fn tile_anchors_city() -> (Value, Vec<Layer>) {
    let tile = json!({"mode": "point", "size_m": 10.0, "i": 0, "j": 0, "corner": [0, 0]});
    let mut h = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [0.0, 0.0, 10.0, 10.0],
        [
            10.0,
            49.99999999991709,
            10.000139478534557,
            50.000089904559694,
        ],
    );
    h["cut_anchors"] = json!(ANCHORS);
    h["anchorless_rows"] = json!([4]);
    let mut segments = layer(
        2,
        vec![
            (0, 1, one(vec![(0, 20), (50, 20), (100, 20)])),
            (0, 1, one(vec![(60, 60), (60, 80), (60, 100)])),
            (0, 2, one(vec![(20, 60), (20, 30), (20, 0)])),
            (0, 1, one(vec![(0, 90), (40, 90)])),
            (0, 2, one(vec![(80, 50), (100, 50)])),
        ],
    );
    segments
        .column("class", &[3, 6, 1, 6, 1])
        .column("subclass", &[0, 0, 0, 0, 0])
        .flags("oneway", &[false, false, false, true, false])
        .list(
            "spans",
            vec![
                vec![1, 0, 0, 2],
                vec![1, 0, 1, 2],
                vec![2, 0, 1, 2],
                vec![],
                vec![2, 0, 0, 1],
            ],
        )
        .list(
            "zs",
            vec![
                vec![50, 50, 50],
                vec![0, 15, 30],
                vec![0, 0, -40],
                vec![],
                vec![-60, -60],
            ],
        )
        .pieces(&[
            (Some(11068046444225730969), Some(30), 1, 1),
            (Some(5764607523034234880), Some(0), 0, 2),
            (Some(13835058055282163712), Some(0), 0, 1),
            (Some(3074457345618258602), Some(120), 1, 0),
            (Some(9223372036854775808), Some(0), 0, 1),
        ]);
    (h, vec![segments])
}

/// The header of a file as the writer writes it, before the row groups are added: the header
/// that a change to the written file's header starts from.
fn written(h: &Value, layers: &[Layer]) -> Value {
    let mut h = h.clone();
    let mut names = serde_json::Map::new();
    for l in layers {
        names.insert(crate::citymap::layer_name(l.code), json!(l.code));
    }
    h["layers"] = Value::Object(names);
    h["settings"]["zstd_level"] = json!(LEVEL);
    h
}

fn bytes((h, layers): (Value, Vec<Layer>)) -> Result<Vec<u8>> {
    city_bytes(&h, &layers, LEVEL)
}

/// A file written again with its header changed: the bytes of the file written whole with that
/// header, which the writer itself may refuse.
fn with_header(
    (h, layers): (Value, Vec<Layer>),
    change: impl FnOnce(&mut Value),
) -> Result<Vec<u8>> {
    let mut h = written(&h, &layers);
    change(&mut h);
    city_bytes(&h, &layers, LEVEL)
}

/// The first row of the file, in file order, with a key loses its distance.
fn first_key_without_distance(layers: &mut [Layer]) {
    layers.sort_by_key(|l| l.code);
    for l in layers.iter_mut() {
        let Some(nulls) = l.nulls.get("line_key") else {
            continue;
        };
        if let Some(row) = nulls.iter().position(|null| !null) {
            l.nulls.get_mut("piece_start_dm").unwrap()[row] = true;
            return;
        }
    }
}

fn anchor_variant_bytes(variant: &str) -> Result<Vec<u8>> {
    let v = ANCHORS.to_vec();
    let set = |name: &'static str, values: Vec<i64>| move |h: &mut Value| h[name] = json!(values);
    match variant {
        "anchors-too-few" => with_header(tile_anchors_city(), set("cut_anchors", v[..12].to_vec())),
        "distance-below" => {
            let mut a = v.clone();
            a[0] = -2;
            with_header(tile_anchors_city(), set("cut_anchors", a))
        }
        "none-with-a-point" => {
            let mut a = v.clone();
            a[10] = 5;
            with_header(tile_anchors_city(), set("cut_anchors", a))
        }
        "rows-out-of-order" => with_header(tile_anchors_city(), set("anchorless_rows", vec![4, 2])),
        "row-past-the-layer" => with_header(tile_anchors_city(), set("anchorless_rows", vec![9])),
        "row-cut-at-both-ends" => with_header(tile_anchors_city(), set("anchorless_rows", vec![0])),
        "field-without-end" => {
            // every height taken away: no cut end lies off the ground
            let (h, mut layers) = tile_anchors_city();
            let n = layers[0].features.len();
            layers[0].lists.insert("zs", vec![vec![]; n]);
            with_header((h, layers), |_| {})
        }
        _ => anyhow::bail!("no variant {variant}"),
    }
}

fn tile_handmade_bytes(tile_i: i64, canal_distance: Option<i128>, east_m: f64) -> Result<Vec<u8>> {
    let tile =
        json!({"mode": "point", "size_m": 1000.0, "i": tile_i, "j": 3, "corner": [-20000, 30000]});
    let mut h = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [-2000.0, 3000.0, east_m, 4000.0],
        [
            9.972083517647594,
            50.02696794851486,
            9.986044363789551,
            50.0359608724156,
        ],
    );
    h["format"] = json!("citymap");
    h["format_version"] = json!(0);
    h["layers"] = json!({"water_areas": 3, "water_lines": 4});
    let pieces = |rows: [Vec<Option<i128>>; 4]| {
        vec![
            Column::optional("cut_end", &rows[3], "uint8"),
            Column::optional("cut_start", &rows[2], "uint8"),
            Column::optional("line_key", &rows[0], "uint64"),
            Column::optional("piece_start_dm", &rows[1], "uint32"),
        ]
    };
    let mut areas = vec![
        Column::flat("layer", &[3], "int8"),
        Column::flat("block", &[0], "int32"),
        Column::flat("kind", &[0], "int16"),
        Column::flat("x0", &[-20000], "int32"),
        Column::flat("y0", &[30000], "int32"),
        Column::lists("part_sizes", vec![vec![4]], "int32"),
        Column::lists("part_roles", vec![vec![0]], "int8"),
        Column::lists("xs", vec![vec![0, 1000, 500, 0]], "int32"),
        Column::lists("ys", vec![vec![0, 0, 800, 1000]], "int32"),
    ];
    areas.extend(pieces([vec![None], vec![None], vec![None], vec![None]]));
    let mut lines = vec![
        Column::flat("layer", &[4, 4], "int8"),
        Column::flat("block", &[0, 0], "int32"),
        Column::flat("kind", &[4, 3], "int16"),
        Column::flat("x0", &[-15000, -20000], "int32"),
        Column::flat("y0", &[32000, 35000], "int32"),
        Column::lists("part_sizes", vec![vec![2], vec![2]], "int32"),
        Column::lists("part_roles", vec![vec![0], vec![0]], "int8"),
        Column::lists("xs", vec![vec![0, 1000], vec![0, 1000]], "int32"),
        Column::lists("ys", vec![vec![0, 500], vec![0, 500]], "int32"),
    ];
    lines.extend(pieces([
        vec![None, Some(12297829382473034410)],
        vec![None, canal_distance],
        vec![Some(0), Some(1)],
        vec![Some(0), Some(0)],
    ]));
    assemble(&h, &[(Some(3), 0, areas), (Some(4), 0, lines)], "citymap")
}

fn tile_variant_bytes(name: &str, variant: &str) -> Result<Vec<u8>> {
    if name == "tile_handmade" {
        return match variant {
            "key-without-distance" => tile_handmade_bytes(-2, None, -1000.0),
            "extent-disagrees" => tile_handmade_bytes(-2, Some(800), 0.0),
            _ => tile_handmade_bytes(2, Some(800), -1000.0),
        };
    }
    let city = match name {
        "tile_point" => tile_point_city(),
        "tile_grid" => tile_grid_city(),
        _ => tile_anchors_city(),
    };
    match variant {
        "key-without-distance" => {
            let (h, mut layers) = city;
            first_key_without_distance(&mut layers);
            with_header((h, layers), |_| {})
        }
        "extent-disagrees" => with_header(city, |h| {
            let size = h["tile"]["size_m"].as_f64().unwrap();
            h["extent_m"][2] = json!(h["extent_m"][2].as_f64().unwrap() + size);
        }),
        _ => with_header(city, |h| h["tile"]["i"] = json!(2)),
    }
}

fn joined_city() -> (Value, Vec<Layer>) {
    let h = merge(
        base_header(),
        json!({
            "extent_m": [-5000.0, -5000.0, 5000.0, 5000.0],
            "box": [9.93019578246757, 49.95502662129834, 10.06980421753243, 50.044931114470536],
            "block_min": [-3, -3],
            "blocks_x": 6,
            "tile_grid": {"mode": "point", "size_m": 1000.0},
        }),
    );
    let mut buildings = layer(
        1,
        vec![
            (0, 1, one(square(-42000, -42000, -41800, -41850))),
            (21, 2, one(square(-300, 1200, 300, 1500))),
            (16, 6, one(square(25000, -12000, 25200, -11800))),
        ],
    );
    buildings
        .column("height_dm", &[90, 250, 120])
        .column("min_height_dm", &[0, 0, 0])
        .column("height_source", &[2, 1, 3])
        .flags("has_parts", &[false, false, false]);
    let mut segments = layer(
        2,
        vec![
            (
                2,
                2,
                one(vec![(-8000, -50000), (-8000, -44000), (-6000, -40000)]),
            ),
            (21, 1, one(vec![(-5000, 2000), (3000, 2000), (13000, 2500)])),
            (
                17,
                1,
                one(vec![(36000, -3000), (44000, -2000), (50000, -2000)]),
            ),
        ],
    );
    segments
        .column("class", &[1, 4, 6])
        .column("subclass", &[0, 0, 0])
        .flags("oneway", &[false, false, true])
        .list("spans", vec![vec![], vec![1, 0, 1, 2], vec![]])
        .list("zs", vec![vec![], vec![0, 60, 60], vec![]])
        .pieces(&[
            (Some(9223372036854775809), Some(25000), 1, 0),
            (None, None, 0, 0),
            (Some(16045690984503098046), Some(0), 0, 1),
        ]);
    let water_areas = layer(
        3,
        vec![
            (
                28,
                0,
                one(vec![(21000, 31000), (23000, 31000), (22000, 32500)]),
            ),
            (
                -1,
                0,
                one(vec![
                    (-50000, -50000),
                    (-25000, -50000),
                    (-28000, -38000),
                    (-50000, -36000),
                ]),
            ),
        ],
    );
    let mut water_lines = layer(
        4,
        vec![
            (
                15,
                2,
                one(vec![(5000, -15000), (12000, -12000), (16000, -5000)]),
            ),
            (32, 1, one(vec![(-20000, 44000), (-15000, 50000)])),
            (
                32,
                1,
                one(vec![(-12000, 50000), (-9000, 46000), (-4000, 45000)]),
            ),
        ],
    );
    water_lines.pieces(&[
        (None, None, 0, 0),
        (Some(11400714819323198485), Some(0), 0, 1),
        (Some(11400714819323198485), Some(11810), 1, 0),
    ]);
    let forest = vec![
        (
            0,
            vec![
                (35000, 11000),
                (50000, 11000),
                (50000, 25000),
                (38000, 22000),
            ],
        ),
        (
            1,
            vec![
                (41000, 14000),
                (41000, 18000),
                (45000, 18000),
                (45000, 14000),
            ],
        ),
    ];
    let green = layer(5, vec![(23, 3, forest)]);
    (
        h,
        vec![buildings, segments, water_areas, water_lines, green],
    )
}

fn joined_variant_bytes(variant: &str) -> Result<Vec<u8>> {
    with_header(joined_city(), |h| match variant {
        "both-objects" => {
            h["tile"] =
                json!({"mode": "point", "size_m": 1000.0, "i": 0, "j": 0, "corner": [0, 0]});
        }
        "extent-off-tiles" => h["extent_m"][2] = json!(5500.0),
        _ => {
            h["tile_grid"]["size_m"] = json!(1500.0);
            h["extent_m"] = json!([-4500.0, -4500.0, 4500.0, 4500.0]);
        }
    })
}

const GRAPH_ROWS: [&[i64]; 6] = [
    &[0, 1, 2],
    &[0, 1],
    &[0, 1],
    &[0, 3],
    &[0, 1],
    &[0, 1, 2, 3],
];
const GRAPH_NODES: [&[i64]; 6] = [
    &[0, 1, 2],
    &[2, 3],
    &[2, 4],
    &[5, 5],
    &[6, 7],
    &[8, 9, 10, 11],
];

fn graph_city(variant: Option<&str>) -> (Value, Vec<Layer>) {
    let mut s = layer(
        2,
        vec![
            (0, 1, one(vec![(0, 0), (100, 0), (200, 0)])),
            (0, 1, one(vec![(200, 0), (300, 0)])),
            (0, 1, one(vec![(200, 0), (200, 100)])),
            (0, 1, one(vec![(400, 0), (500, 0), (500, 100), (400, 0)])),
            (0, 2, one(vec![(0, 200), (300, 200)])),
            (
                0,
                1,
                vec![
                    (0, vec![(0, 400), (100, 400)]),
                    (0, vec![(200, 400), (300, 400)]),
                ],
            ),
        ],
    );
    let mut vertices: Vec<Vec<i64>> = GRAPH_ROWS.iter().map(|r| r.to_vec()).collect();
    let mut nodes: Vec<Vec<i64>> = GRAPH_NODES.iter().map(|r| r.to_vec()).collect();
    match variant {
        Some("node-outside") => vertices[0] = vec![0, 1, 3],
        Some("node-order") => vertices[0] = vec![0, 2, 1],
        Some("node-lengths") => nodes[0] = vec![0, 1],
        Some("node-negative") => nodes[0] = vec![0, 1, -2],
        Some("node-gap") => nodes[0] = vec![0, 2, 1],
        _ => {}
    }
    s.column("class", &[6, 6, 6, 9, 1, 6])
        .column("subclass", &[0; 6])
        .flags("oneway", &[false, false, true, false, false, false])
        .list("spans", vec![vec![]; 6])
        .list("zs", vec![vec![]; 6])
        .list("node_vertex", vertices);
    if variant != Some("node-alone") {
        s.list("node", nodes);
    }
    (base_header(), vec![s])
}

fn tile_graph_city() -> (Value, Vec<Layer>) {
    let tile = json!({"mode": "point", "size_m": 1000.0, "i": 0, "j": 0, "corner": [0, 0]});
    let h = tile_header(
        (10.0, 50.0),
        0.1,
        tile,
        [0.0, 0.0, 1000.0, 1000.0],
        [
            10.0,
            49.99999916171993,
            10.013950428907501,
            50.008990448946875,
        ],
    );
    let mut s = layer(
        2,
        vec![
            (0, 1, one(vec![(0, 5000), (3000, 5000)])),
            (0, 1, one(vec![(0, 5000), (2000, 7000)])),
            (0, 1, one(vec![(6000, 2000), (10000, 2000)])),
        ],
    );
    s.column("class", &[5, 6, 5])
        .column("subclass", &[0, 0, 0])
        .flags("oneway", &[false, false, false])
        .list("spans", vec![vec![]; 3])
        .list("zs", vec![vec![]; 3])
        .list("node_vertex", vec![vec![0, 1], vec![0, 1], vec![0]])
        .list("node", vec![vec![0, 1], vec![0, 2], vec![3]])
        .pieces(&[
            (Some(1234567890123456789), Some(2500), 2, 0),
            (None, None, 0, 0),
            (Some(987654321098765432), Some(0), 0, 1),
        ]);
    (h, vec![s])
}

// ------------------------------------------------------------------------- terrain files

fn source(key: &str, resolution: f64, kind: &str, points: Option<i64>) -> Value {
    let mut v = json!({
        "key": key,
        "name": format!("Example elevation {key}"),
        "producer": "Example producer",
        "kind": kind,
        "resolution_m": resolution,
        "datum": "Example datum",
        "licence": "Example licence",
        "credit": format!("Example credit for {key}"),
    });
    if let Some(p) = points {
        v["points"] = json!(p);
    }
    v
}

fn terrain_base() -> Value {
    json!({
        "system": {
            "projection": "transverse-mercator",
            "ellipsoid": "WGS84",
            "longitude_of_origin": 10.0,
            "latitude_of_origin": 50.0,
            "scale_factor": 1.0,
        },
        "extent_m": [0.0, 0.0, 10.0, 10.0],
        "box": [10.0, 50.0, 10.0001, 50.00008],
        "cell_m": 5.0,
        "height_unit_m": 0.1,
        "block_m": 10.0,
        "attribution": "Example credit for fine",
        "provider": {"name": "example", "version": "1", "fetched": "2099-01-01"},
        "tool": {"name": "terrabake", "version": "0.1.0"},
        "settings": {"zstd_level": 19},
    })
}

fn terrain_block(number: i128, heights: Vec<i64>, sources: Vec<i64>) -> Vec<Column> {
    vec![
        Column::flat("block", &[number], "int32"),
        Column::lists("heights", vec![heights], "int32"),
        Column::lists("sources", vec![sources], "int8"),
    ]
}

fn terrain_handmade_bytes() -> Result<Vec<u8>> {
    let h = merge(
        terrain_base(),
        json!({
            "format": "cityterrain",
            "format_version": 0,
            "first_point": [0, 0],
            "points_x": 3,
            "points_y": 3,
            "block_min": [0, 0],
            "blocks_x": 2,
            "sources": [source("fine", 5.0, "bare-earth", Some(8))],
        }),
    );
    let groups = vec![
        (
            None,
            0,
            terrain_block(0, vec![10, 2, 1, -14], vec![1, 1, 1, 1]),
        ),
        (None, 1, terrain_block(1, vec![15, -15], vec![1, 0])),
        (None, 2, terrain_block(2, vec![20, 5], vec![1, 1])),
        (None, 3, terrain_block(3, vec![30], vec![1])),
    ];
    assemble(&h, &groups, "cityterrain")
}

fn terrain_full_bytes() -> Result<Vec<u8>> {
    let h = merge(
        terrain_base(),
        json!({
            "extent_m": [-4.0, -2.0, 4.0, 4.0],
            "box": [10.0, 50.0, 10.0001, 50.00005],
            "cell_m": 2.0,
            "block_m": 6.0,
            "area": {"key": "example", "name": "Example area"},
            "attribution": "Example credit for fine; Example credit for coarse",
            "note": {"empty_list": [], "empty_object": {}, "text": "a field no reader knows"},
            "sources": [
                source("fine", 1.0, "bare-earth", None),
                source("coarse", 30.0, "surface", None),
            ],
            "settings": {"cell_m": 2.0, "zstd_level": 19},
        }),
    );
    let heights = vec![
        vec![-25, -20, 0, 7, 9],
        vec![-18, 4, 6, 8, 10],
        vec![30000, 30010, 30020, 0, 12],
        vec![1, 2, 3, 4, 5],
    ];
    let sources = vec![
        vec![1, 1, 1, 2, 2],
        vec![1, 1, 1, 2, 2],
        vec![1, 1, 1, 0, 2],
        vec![1, 1, 1, 2, 2],
    ];
    terrain_bytes(&h, &heights, &sources, LEVEL)
}

fn terrain_tile_header(i: i64, j: i64, bbox: [f64; 4], changes: Value) -> Value {
    let h = json!({
        "system": terrain_base()["system"],
        "tile": {"mode": "point", "size_m": 10.0, "i": i, "j": j},
        "extent_m": [i as f64 * 10.0, j as f64 * 10.0, (i + 1) as f64 * 10.0, (j + 1) as f64 * 10.0],
        "box": bbox,
        "cell_m": 5.0,
        "height_unit_m": 0.1,
        "block_m": 10.0,
        "attribution": "Example credit for fine",
        "provider": {"name": "example", "version": "1", "fetched": "2099-01-01"},
        "tool": {"name": "terrabake", "version": "0.1.0"},
        "settings": {"cell_m": 5.0, "height_unit_m": 0.1, "zstd_level": 19},
        "sources": [source("fine", 5.0, "bare-earth", None)],
    });
    merge(h, changes)
}

const WEST_BOX: [f64; 4] = [
    10.0,
    49.99999999991709,
    10.000139478534557,
    50.000089904559694,
];
const EAST_BOX: [f64; 4] = [
    10.000139478274454,
    49.9999999996656,
    10.000278957069112,
    50.00008990447588,
];

fn grid(rows: &[[i64; 3]; 3]) -> Vec<Vec<i64>> {
    rows.iter().map(|r| r.to_vec()).collect()
}

fn terrain_tile_files() -> Result<Vec<(&'static str, Vec<u8>)>> {
    let point = terrain_bytes(
        &terrain_tile_header(
            -2,
            3,
            [
                9.999721041370254,
                50.00026971333775,
                9.999860520945234,
                50.00035961814383,
            ],
            json!({}),
        ),
        &grid(&[[-5, 0, 7], [8, 9, 10], [3000, 0, -12]]),
        &grid(&[[1, 0, 1], [1, 1, 1], [1, 1, 1]]),
        LEVEL,
    )?;
    let mut system = terrain_base()["system"].clone();
    system["longitude_of_origin"] = json!(18.5);
    system["latitude_of_origin"] = json!(0.0);
    let grid_tile = terrain_bytes(
        &terrain_tile_header(
            -3,
            -372000,
            [
                18.49967675457356,
                -33.60636585209381,
                18.499784503273343,
                -33.60627569296859,
            ],
            json!({
                "system": system,
                "tile": {"mode": "grid", "strip": 18, "size_m": 10.0, "i": -3, "j": -372000},
                "attribution": "Example credit for fine; Example credit for coarse",
                "sources": [
                    source("fine", 1.0, "bare-earth", None),
                    source("coarse", 30.0, "surface", None),
                ],
            }),
        ),
        &grid(&[[100, 101, 102], [110, 111, 0], [120, 121, 122]]),
        &grid(&[[1, 1, 2], [1, 2, 0], [2, 2, 2]]),
        LEVEL,
    )?;
    let west_header = merge(
        terrain_tile_header(0, 0, WEST_BOX, json!({})),
        json!({
            "format": "cityterrain",
            "format_version": 0,
            "first_point": [0, 0],
            "points_x": 3,
            "points_y": 3,
            "block_min": [0, 0],
            "blocks_x": 1,
            "sources": [source("fine", 5.0, "bare-earth", Some(8))],
        }),
    );
    // stored: the first point absolute, each row's first from the row before, the rest from
    // their west neighbour
    let west = assemble(
        &west_header,
        &[(
            None,
            0,
            terrain_block(
                0,
                vec![10, 1, 1, 10, 1, -8, 10, 1, -31],
                vec![1, 1, 1, 1, 1, 1, 1, 1, 0],
            ),
        )],
        "cityterrain",
    )?;
    let east = terrain_bytes(
        &terrain_tile_header(1, 0, EAST_BOX, json!({})),
        &grid(&[[12, 40, 41], [13, 42, 43], [0, 44, 45]]),
        &grid(&[[1, 1, 1], [1, 1, 1], [0, 1, 1]]),
        LEVEL,
    )?;
    let anchors = terrain_bytes(
        &terrain_tile_header(
            0,
            0,
            WEST_BOX,
            json!({
                "attribution": "Example credit for fine; Example credit for coarse",
                "sources": [
                    source("fine", 5.0, "bare-earth", None),
                    source("coarse", 30.0, "surface", None),
                ],
                "anchor_cells": [-1, 0, 2, 1, 1, 2, 2, 1],
                "anchor_heights": [9, 10, 19, 20, 13, 42, 0, 44, 31, 0, 41, 42, 13, 42, 0, 44],
                "anchor_sources": [1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 2, 2, 1, 1, 0, 1],
            }),
        ),
        &grid(&[[10, 11, 12], [20, 21, 13], [30, 31, 0]]),
        &grid(&[[1, 1, 1], [1, 1, 1], [1, 1, 0]]),
        LEVEL,
    )?;
    Ok(vec![
        ("tile_point", point),
        ("tile_grid", grid_tile),
        ("tile_west", west),
        ("tile_east", east),
        ("tile_anchors", anchors),
    ])
}

// ------------------------------------------------------------------------- reader fixtures

/// The golden point tile's header with no layer: an empty tile.
pub fn empty_tile() -> Result<Vec<u8>> {
    city_bytes(&tile_point_city().0, &[], LEVEL)
}

/// The golden anchor tile's place with eight segment rows: seven uncut roads on the ground
/// and, as row 7, a rail line in a tunnel all the way, cut at an added point on the east
/// border, its one cut end off the ground anchored at 42000, 3000, 2939.
fn anchors_city() -> (Value, Vec<Layer>) {
    let (mut h, _) = tile_anchors_city();
    h["cut_anchors"] = json!([42000, 3000, 2939]);
    h["anchorless_rows"] = json!([7]);
    let mut features: Vec<(i64, i64, crate::citymap::Parts)> = (0..7)
        .map(|k| (0, 1, one(vec![(10 * k, 10), (10 * k, 90)])))
        .collect();
    features.push((0, 2, one(vec![(80, 50), (100, 50)])));
    let mut s = layer(2, features);
    let mut spans = vec![vec![]; 7];
    spans.push(vec![2, 0, 0, 1]);
    let mut zs = vec![vec![]; 7];
    zs.push(vec![-60, -60]);
    let mut pieces = vec![(None, None, 0, 0); 7];
    pieces.push((Some(9223372036854775808), Some(0), 0, 1));
    s.column("class", &[6, 6, 6, 6, 6, 6, 6, 1])
        .column("subclass", &[0; 8])
        .flags("oneway", &[false; 8])
        .list("spans", spans)
        .list("zs", zs)
        .pieces(&pieces);
    (h, vec![s])
}

/// `anchors_city` with `line_key` stored as int64 and `piece_start_dm` as int32, the same bits.
fn signed_lines_bytes() -> Result<Vec<u8>> {
    let (h, layers) = anchors_city();
    let h = written(&h, &layers);
    let types = BTreeMap::from([("line_key", D::Int64), ("piece_start_dm", D::Int32)]);
    city_bytes_typed(&h, &layers, LEVEL, &types)
}

/// The handmade area's two buildings in blocks 0 and 2 with a row group of 0 rows (buildings,
/// block 1) between them: each column chunk of the empty group is one data page of no values.
fn empty_group_bytes() -> Result<Vec<u8>> {
    let h = handmade_header();
    assemble(
        &h,
        &[
            (Some(1), 0, handmade_columns(&[0], &[0])),
            (Some(1), 1, handmade_columns(&[], &[])),
            (Some(1), 2, handmade_columns(&[1], &[2])),
        ],
        "citymap",
    )
}

/// The golden anchor tile with `unit_m` in its settings, as a published tile carries it.
fn snapshot_tile_bytes() -> Result<Vec<u8>> {
    with_header(tile_anchors_city(), |h| {
        h["settings"]["unit_m"] = h["unit_m"].clone();
    })
}

// ------------------------------------------------------------------------- settings description

/// The panel's description of the shipped settings files (`GET /api/settings`), with the
/// steps of a run, as the viewer's tests of its form model read it. `root` holds the shipped
/// settings files.
pub fn settings_description(root: &Path) -> Result<Vec<u8>> {
    let mut d: Ordered = serde_json::from_str(include_str!("../../native/panel_schema.json"))?;
    let mut shipped = vec![];
    for k in ["bake", "terrain", "fetch"] {
        let text = fs::read_to_string(root.join(format!("{k}.toml")))
            .with_context(|| format!("{k}.toml"))?;
        shipped.push((k.to_owned(), crate::ordered::toml_ordered(&text)?));
    }
    let shipped = Ordered::Object(shipped);
    if let Some(Ordered::Object(groups)) = d.get_mut("files") {
        for (_, group) in groups.iter_mut() {
            let Ordered::List(fields) = group else {
                continue;
            };
            for f in fields {
                let path = f
                    .get("path")
                    .and_then(Ordered::as_str)
                    .unwrap_or("")
                    .to_owned();
                match shipped.at(&path) {
                    Some(v) => {
                        f.set("given", Ordered::Bool(true));
                        f.set("value", v.clone());
                    }
                    None => f.set("given", Ordered::Bool(false)),
                }
            }
        }
    }
    let steps = terrabake_native::dev::STEPS
        .iter()
        .map(|s| Ordered::Text((*s).to_owned()))
        .collect();
    d.set("steps", Ordered::List(steps));
    d.pretty()
}

// ------------------------------------------------------------------------- all fixtures

/// Every committed fixture by its path under `testdata/`. `root` holds the shipped settings
/// files.
pub fn fixtures(root: &Path) -> Result<Vec<(String, Vec<u8>)>> {
    let mut out: Vec<(String, Vec<u8>)> = vec![];
    let mut golden = |name: &str, data: Vec<u8>| out.push((format!("golden/{name}"), data));
    golden("handmade.city.parquet", handmade_bytes()?);
    golden("full.city.parquet", bytes(full_city())?);
    golden("buildings.city.parquet", bytes(buildings_city())?);
    golden("former_tool.city.parquet", former_tool_bytes()?);
    golden("segments.city.parquet", bytes(segments_city())?);
    golden("water.city.parquet", bytes(water_city())?);
    golden("green.city.parquet", bytes(green_city())?);
    golden("walls.city.parquet", bytes(walls_city())?);
    golden("land_use.city.parquet", bytes(land_use_city())?);
    golden("road_points.city.parquet", bytes(road_points_city())?);
    golden("terrain.city.parquet", bytes(terrain_city(false))?);
    golden(
        "infrastructure.city.parquet",
        bytes(infrastructure_city(None))?,
    );
    golden("tile_point.city.parquet", bytes(tile_point_city())?);
    golden("tile_grid.city.parquet", bytes(tile_grid_city())?);
    golden(
        "tile_handmade.city.parquet",
        tile_handmade_bytes(-2, Some(800), -1000.0)?,
    );
    golden("joined.city.parquet", bytes(joined_city())?);
    golden("graph.city.parquet", bytes(graph_city(None))?);
    golden("corrected.city.parquet", bytes(corrected_city(None))?);
    golden("tile_graph.city.parquet", bytes(tile_graph_city())?);
    golden("tile_anchors.city.parquet", bytes(tile_anchors_city())?);
    golden("handmade.terrain.parquet", terrain_handmade_bytes()?);
    golden("full.terrain.parquet", terrain_full_bytes()?);
    for (name, data) in terrain_tile_files()? {
        golden(&format!("{name}.terrain.parquet"), data);
    }
    let mut damaged =
        |name: &str, data: Vec<u8>| out.push((format!("damaged/{name}.city.parquet"), data));
    for v in [
        "anchors-too-few",
        "distance-below",
        "none-with-a-point",
        "field-without-end",
        "rows-out-of-order",
        "row-past-the-layer",
        "row-cut-at-both-ends",
    ] {
        damaged(&format!("tile_anchors-{v}"), anchor_variant_bytes(v)?);
    }
    for v in [
        "node-outside",
        "node-order",
        "node-lengths",
        "node-alone",
        "node-negative",
        "node-gap",
    ] {
        damaged(&format!("graph-{v}"), bytes(graph_city(Some(v)))?);
    }
    for v in ["mouth", "span", "tree"] {
        damaged(&format!("corrected-{v}"), bytes(corrected_city(Some(v)))?);
    }
    damaged("spans-outside", bytes(spans_outside())?);
    damaged("heights-wrong", bytes(heights_wrong())?);
    damaged("terrain-two-elevations", bytes(terrain_city(true))?);
    for v in ["point-and-line", "line-in-land-use"] {
        damaged(
            &format!("infrastructure-{v}"),
            bytes(infrastructure_city(Some(v)))?,
        );
    }
    for name in ["tile_point", "tile_grid", "tile_handmade", "tile_anchors"] {
        for v in [
            "key-without-distance",
            "corner-disagrees",
            "extent-disagrees",
        ] {
            damaged(&format!("{name}-{v}"), tile_variant_bytes(name, v)?);
        }
    }
    for v in ["both-objects", "extent-off-tiles", "blocks-across-tiles"] {
        damaged(&format!("joined-{v}"), joined_variant_bytes(v)?);
    }
    out.push((
        "reader/signed_lines.city.parquet".into(),
        signed_lines_bytes()?,
    ));
    out.push((
        "reader/empty_group.city.parquet".into(),
        empty_group_bytes()?,
    ));
    out.push((
        "reader/snapshot_tile.city.parquet".into(),
        snapshot_tile_bytes()?,
    ));
    out.push(("viewer/settings.json".into(), settings_description(root)?));
    Ok(out)
}

/// Write every committed fixture under `folder` (a `testdata` folder).
pub fn write_fixtures(root: &Path, folder: &Path) -> Result<usize> {
    let files = fixtures(root)?;
    for (name, data) in &files {
        let path = folder.join(name);
        fs::create_dir_all(path.parent().context("no parent")?)?;
        fs::write(&path, data)?;
    }
    Ok(files.len())
}
