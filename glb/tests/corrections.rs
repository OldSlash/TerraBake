//! What the bake repairs in the data, each correction on a small map made up here.
use serde_json::{Value, json};
use std::collections::BTreeMap;
use terrabake_glb::{
    Cancel, City,
    corrections::{Counts, correct},
    drape::Ground,
    roads::Roads,
    rules::span,
};
use terrabake_reader::{
    OVER_HALL, OVER_WAY, Part, Q, Road, Row, SPAN_BESIDE, SPAN_NORTH, SPAN_SHIFT, SPAN_WIDTH,
};

const PRIMARY: u8 = 3;
const RESIDENTIAL: u8 = 6;
const FOOTWAY: u8 = 11;

fn header() -> Value {
    json!({"unit_m": 0.1, "extent_m": [-1000, -1000, 1000, 1000]})
}

/// The rows in the order of their layers, corrected, with what was done.
fn corrected(mut rows: Vec<Row>) -> (Vec<Row>, Counts) {
    rows.sort_by_key(|row| row.layer);
    let mut header = header();
    let out = correct(&mut header, rows, 1, &Cancel::new()).expect("the corrections");
    assert_eq!(header["data_enhancement"], true);
    out
}

fn row(layer: i8, kind: i16, pts: &[Q]) -> Row {
    Row {
        layer,
        kind,
        parts: vec![Part {
            role: 0,
            pts: pts.to_vec(),
        }],
        ..Row::default()
    }
}
/// A road through places in units, as high at each as `zs` says, on the ground where that is empty.
fn road(class: u8, pts: &[Q], zs: &[i32], spans: &[i32]) -> Row {
    Row {
        zs: zs.to_vec(),
        road: Some(Box::new(Road {
            class,
            spans: spans.to_vec(),
            ..Road::default()
        })),
        ..row(2, 1, pts)
    }
}
fn house(kind: i16, [w, s, e, n]: [i32; 4], height: u16, source: u8) -> Row {
    Row {
        height,
        source,
        ..row(1, kind, &[[w, s], [e, s], [e, n], [w, n]])
    }
}
fn own(row: &Row) -> &Road {
    row.road.as_deref().expect("a road")
}
/// The spans of a kind: value, first and last vertex.
fn spans(row: &Row, kind: i32) -> Vec<[i32; 3]> {
    let all = own(row).spans.as_chunks::<4>().0.iter();
    all.filter(|s| s[0] == kind)
        .map(|s| [s[1], s[2], s[3]])
        .collect()
}

#[test]
fn a_street_ends_at_the_walks_beside_it_and_lies_in_their_middle() {
    let stated = [span::WIDTH, 90, 0, 1];
    let street = road(RESIDENTIAL, &[[-3000, 0], [3000, 0]], &[], &stated);
    let walk = |y: i32| road(FOOTWAY, &[[-3000, y], [3000, y]], &[], &[]);
    let (rows, counts) = corrected(vec![street.clone(), walk(50), walk(-90)]);
    let [first, others @ ..] = &rows[..] else {
        panic!("no rows");
    };
    // its vertices stay where the data have them
    assert_eq!(first.parts, street.parts);
    // the walks lie 5 m to its left and 9 m to its right: it goes some 2 m to the right, all of it
    let shifts = spans(first, SPAN_SHIFT);
    assert!(
        matches!(shifts[..], [[by, 0, 0]] if (-250..=-150).contains(&by)),
        "{shifts:?}"
    );
    let widths = spans(first, SPAN_WIDTH);
    assert!(
        matches!(widths[..], [[wide, 0, 0]] if (100..=125).contains(&wide)),
        "{widths:?}"
    );
    // beside the width of the data
    assert_eq!(spans(first, span::WIDTH), [[90, 0, 1]]);
    assert!(others.iter().all(|walk| own(walk).spans.is_empty()));
    assert_eq!((counts.widened, counts.moved), (1, 1));
}

/// The roads of corrected rows as they are drawn: their places in metres and heights, by line.
fn drawn(rows: Vec<Row>) -> Roads {
    let mut header = header();
    header["data_enhancement"] = true.into();
    let city = City::of_rows(header, rows, None).expect("a map");
    Roads::new(&city, &Ground::new(&city), &Cancel::new()).expect("roads")
}

#[test]
fn a_long_deck_is_divided_and_tells_what_goes_on_beside_it() {
    let deck = |y: i32| {
        let mut deck = road(
            PRIMARY,
            &[[0, y], [1210, y + 7]],
            &[0, 65],
            &[span::BRIDGE, 0, 0, 1, span::WIDTH, 80, 0, 1],
        );
        let road = deck.road.as_mut().expect("a road");
        road.oneway = true;
        road.nodes = vec![(0, y as u64), (1, 7)];
        deck
    };
    // side by side, their edges 0.2 m apart
    let given = vec![deck(0), deck(82)];
    let (rows, _) = corrected(given.clone());
    for ((row, before), bits) in rows.iter().zip(&given).zip([1, 2]) {
        // the row holds the vertices, the spans and the nodes of the data
        assert_eq!((&row.parts, &row.zs), (&before.parts, &before.zs));
        assert_eq!(own(row).nodes, own(before).nodes);
        assert_eq!(own(row).spans[..8], own(before).spans[..]);
        assert_eq!(spans(row, SPAN_BESIDE), [[bits, 0, 0]]);
    }
    // four parts of 30 m, whose points lie on the line to the last bit
    let roads = drawn(rows);
    let line = &roads.net.lines[0];
    assert_eq!(line.vertices.len(), 5);
    let heights = &roads.net.heights[line.vertices.clone()];
    for (k, height) in heights.iter().enumerate() {
        assert!((height - 6.5 * k as f64 / 4.).abs() < 1e-12, "{heights:?}");
    }
    assert!(
        roads.net.edges[line.vertices.start..line.vertices.end - 1]
            .iter()
            .all(|e| e.joined == 1)
    );
}

#[test]
fn stretches_that_move_by_themselves_are_read_back_where_they_were() {
    // a deck beside which a walk goes for the last two thirds of the way
    let deck = road(
        PRIMARY,
        &[[0, 0], [1800, 300]],
        &[65, 65],
        &[span::BRIDGE, 0, 0, 1, span::WIDTH, 70, 0, 1],
    );
    let walk = road(
        FOOTWAY,
        &[[600, 165], [1790, 363]],
        &[65, 65],
        &[span::BRIDGE, 0, 0, 1],
    );
    let (rows, counts) = corrected(vec![deck, walk]);
    let shifts = spans(&rows[0], SPAN_SHIFT);
    let widths = spans(&rows[0], SPAN_WIDTH);
    assert!(counts.moved == 1 && !shifts.is_empty(), "{shifts:?}");
    let [by, from, to] = shifts[0];
    assert!(from > 0 && to == 6 && by > 0, "{shifts:?}");
    assert_eq!(widths[0][1..], [from, to]);
    let roads = drawn(rows);
    let line = &roads.net.lines[0];
    let places = &roads.net.places[line.vertices.clone()];
    let long = f64::hypot(180., 30.);
    for (v, [x, y]) in places.iter().enumerate() {
        let off = (y * 180. - x * 30.) / long;
        let wanted = if v as i32 >= from {
            f64::from(by) / 100.
        } else {
            0.
        };
        assert!((off - wanted).abs() < 1e-9, "{v}: {off} and not {wanted}");
    }
}

#[test]
fn carriageways_begin_at_their_half_of_the_deck_they_part_from() {
    let bridge = |pts: &[Q], width: i32, oneway: bool| {
        let last = pts.len() as i32 - 1;
        let all = [span::BRIDGE, 0, 0, last, span::WIDTH, width, 0, last];
        let mut row = road(PRIMARY, pts, &vec![65; pts.len()], &all);
        row.road.as_mut().expect("a road").oneway = oneway;
        row
    };
    let (rows, _) = corrected(vec![
        bridge(&[[2000, 0], [0, 0]], 140, false),
        bridge(&[[0, 0], [-1500, -200]], 70, true),
        bridge(&[[-1500, 200], [0, 0]], 70, true),
    ]);
    // by the vertex where they part, in centimetres
    let north = |row: &Row| spans(row, SPAN_NORTH);
    assert_eq!(north(&rows[1])[0], [-350, 0, 0]);
    assert_eq!(north(&rows[2])[0], [350, 5, 5]);
    let net = drawn(rows).net;
    let ends: Vec<_> = net
        .places
        .iter()
        .filter(|p| p[0].abs() < 1e-9)
        .map(|p| p[1])
        .collect();
    assert!(ends.contains(&-3.5) && ends.contains(&3.5), "{ends:?}");
}

/// The first and the last place of every row as it is drawn, of rows corrected and read again.
fn ends_of(rows: Vec<Row>) -> Vec<[[f64; 2]; 2]> {
    let net = drawn(rows).net;
    let mut lines: Vec<_> = net.lines.iter().collect();
    lines.sort_by_key(|line| line.number);
    let ends = |line: &terrabake_glb::net::Line| {
        [line.vertices.start, line.vertices.end - 1].map(|v| net.places[v])
    };
    lines.into_iter().map(ends).collect()
}

#[test]
fn pieces_of_a_street_meet_where_each_finds_other_room() {
    let street = |a: Q, b: Q| road(RESIDENTIAL, &[a, b], &[], &[]);
    let walk = |a: Q, b: Q| road(FOOTWAY, &[a, b], &[], &[]);
    let rows = |others: &[Row]| {
        let mut rows = vec![street([-2000, 0], [0, 0]), street([0, 0], [2000, 0])];
        rows.extend_from_slice(others);
        rows
    };
    // the walks beside the first leave it room to its left, those beside the second to its right; a street crosses between
    let (rows, counts) = corrected(rows(&[
        street([0, -900], [0, 0]),
        street([0, 0], [0, 900]),
        walk([-1900, 80], [-60, 80]),
        walk([-1900, -40], [-60, -40]),
        walk([60, 40], [1900, 40]),
        walk([60, -80], [1900, -80]),
    ]));
    assert!(counts.moved >= 2);
    let ends = ends_of(rows);
    let ([a, b], [c, d]) = (ends[0], ends[1]);
    // each lies in its own room far from there
    assert!(a[1] > 1. && d[1] < -1., "{ends:?}");
    assert!((b[1] - c[1]).abs() < 0.011, "{ends:?}");
}

#[test]
fn a_roundabout_has_one_inner_edge() {
    // eight points 30 m from its middle, cut into four pieces of two edges; walks beside two of them alone
    let at = |k: i32, far: f64| -> Q {
        let turn = f64::from(k) * std::f64::consts::FRAC_PI_4;
        [turn.cos(), turn.sin()].map(|c| (c * far * 10.).round() as i32)
    };
    let mut rows: Vec<Row> = (0..4)
        .map(|k| {
            let pts = [0, 1, 2].map(|i| at(2 * k + i, 30.));
            let mut row = road(PRIMARY, &pts, &[], &[]);
            row.road.as_mut().expect("a road").oneway = true;
            row
        })
        .collect();
    for k in [0, 1] {
        rows.push(road(FOOTWAY, &[at(k, 42.), at(k + 1, 42.)], &[], &[]));
        rows.push(road(PRIMARY, &[at(2 * k, 30.), at(2 * k, 90.)], &[], &[]));
    }
    let (rows, _) = corrected(rows);
    let net = drawn(rows).net;
    // the island is a circle, whatever room its pieces find outside
    let mut inner = vec![];
    for line in net.lines.iter().filter(|line| line.oneway) {
        let half = line.half(&net.edges[line.vertices.start]);
        let places = net.places[line.vertices.clone()].iter();
        inner.extend(places.map(|[x, y]| x.hypot(*y) - half));
    }
    assert_eq!(inner.len(), 12);
    let least = inner.iter().fold(f64::INFINITY, |a, b| a.min(*b));
    let most = inner.iter().fold(0f64, |a, b| a.max(*b));
    assert!(most - least < 0.25, "{inner:?}");
}

#[test]
fn carriageways_on_the_ground_begin_beside_one_another() {
    let one = |pts: &[Q]| {
        let mut row = road(PRIMARY, pts, &[], &[]);
        row.road.as_mut().expect("a road").oneway = true;
        row
    };
    let (rows, _) = corrected(vec![
        road(PRIMARY, &[[2000, 0], [0, 0]], &[], &[]),
        one(&[[0, 0], [-1500, -200]]),
        one(&[[-1500, 200], [0, 0]]),
    ]);
    let ends = ends_of(rows);
    let (leaves, comes) = (ends[1][0][1], ends[2][1][1]);
    // each in the middle of its half of the road
    assert!(
        leaves < -2. && comes > 2. && (leaves + comes).abs() < 0.05,
        "{ends:?}"
    );
}

#[test]
fn a_roof_a_station_and_shops_stand_by_what_runs_through_them() {
    const ROOF: i16 = 8;
    let street = road(RESIDENTIAL, &[[0, 450], [2000, 450]], &[], &[]);
    let rails = |y: i32| Row {
        kind: 2,
        ..road(1, &[[0, y], [2000, y]], &[65, 65], &[span::BRIDGE, 0, 0, 1])
    };
    let (rows, counts) = corrected(vec![
        house(ROOF, [100, 400, 600, 500], 30, 3),
        house(0, [100, 1000, 500, 1100], 120, 3),
        house(0, [600, 1000, 900, 1100], 120, 1),
        // over a street and around tracks up there
        house(0, [1000, 960, 1400, 1140], 80, 3),
        road(
            RESIDENTIAL,
            &[[1200, 800], [1200, 1300]],
            &[],
            &[span::WIDTH, 200, 0, 1],
        ),
        street,
        rails(1020),
        rails(1060),
    ]);
    let stands = |k: usize| (rows[k].min, rows[k].height, rows[k].over);
    assert_eq!(stands(0), (50, 80, OVER_WAY));
    assert_eq!(stands(1), (0, 48, OVER_WAY));
    // a height the data know stays
    assert_eq!(stands(2), (0, 120, 0));
    assert_eq!((rows[3].min, rows[3].over), (50, OVER_HALL));
    assert_eq!((counts.houses, counts.halls), (3, 1));
}

#[test]
fn a_passage_has_a_mouth_before_either_wall() {
    let house = house(0, [100, 100, 500, 300], 120, 1);
    let covered = [span::COVERED, 0, 1, 2];
    let way = road(
        FOOTWAY,
        &[[300, 0], [300, 100], [300, 300], [300, 400]],
        &[],
        &covered,
    );
    let (rows, counts) = corrected(vec![house, way]);
    assert_eq!(counts.mouths, 2);
    let mut seen = BTreeMap::new();
    let mut list = &rows[0].mouths[..];
    while let [n, z, high, class, east, north, rest @ ..] = list {
        let (places, rest) = rest.split_at(2 * *n as usize);
        assert_eq!((*z, *high, *class, *east), (0, 30, i32::from(FOOTWAY), 0));
        // from the first corner of the house, 0.1 m before the wall, in millimetres
        let ys: Vec<i32> = places.as_chunks::<2>().0.iter().map(|p| p[1]).collect();
        let xs: Vec<i32> = places.as_chunks::<2>().0.iter().map(|p| p[0]).collect();
        assert!(
            matches!(xs[..], [a, b] if a + b == 40_000 && a != b),
            "{xs:?}"
        );
        seen.insert(*north, ys);
        list = rest;
    }
    assert_eq!(
        seen,
        BTreeMap::from([(-1000, vec![20_100; 2]), (1000, vec![-100; 2])])
    );
}

#[test]
fn a_tree_on_a_road_moves_beside_it_with_its_own_shape() {
    let motorway = road(1, &[[-5000, 0], [5000, 0]], &[], &[span::WIDTH, 200, 0, 1]);
    let tree = |at: Q| row(6, 0, &[at]);
    let (rows, counts) = corrected(vec![
        motorway,
        house(0, [2000, 80, 2400, 900], 100, 1),
        tree([100, 90]),
        tree([500, 104]),
        tree([2200, 400]),
    ]);
    let trees: Vec<_> = rows.iter().filter(|row| row.layer == 6).collect();
    let at = |k: usize| trees[k].parts[0].pts[0];
    assert_eq!([at(0), at(1)], [[100, 105], [500, 104]]);
    // the way back to where it is mapped, by which it has its shape
    assert_eq!([trees[0].mapped, trees[1].mapped], [Some([0, -15]), None]);
    // in the house there is no room
    assert_eq!((counts.trees_moved, counts.trees_left_out), (1, 1));
}

#[test]
fn the_number_of_threads_changes_nothing() {
    let mut rows = vec![];
    for k in 0..700 {
        let y = 60 * (k % 40) - 1200;
        let from = 500 * (k / 40) - 4500;
        let high = if k % 3 == 0 { 65 } else { 0 };
        let spans = if high > 0 {
            vec![span::BRIDGE, 0, 0, 1]
        } else {
            vec![]
        };
        let class = [PRIMARY, RESIDENTIAL, FOOTWAY][k as usize % 3];
        rows.push(road(
            class,
            &[[from, y], [from + 480, y + k % 7]],
            &[high; 2],
            &spans,
        ));
    }
    rows.extend((0..300).map(|k| row(6, 0, &[[31 * k - 4500, 17 * (k % 120) - 1000]])));
    let of = |threads: usize| {
        correct(&mut header(), rows.clone(), threads, &Cancel::new()).expect("the corrections")
    };
    let one = of(1);
    assert!(one.1.moved > 0 && one.1.trees_moved > 0);
    assert_eq!(one, of(2));
    assert_eq!(one, of(7));
}

#[test]
fn a_cancelled_correction_ends() {
    let cancel = Cancel::new();
    cancel.cancel();
    let rows = vec![road(PRIMARY, &[[0, 0], [100, 0]], &[], &[])];
    let error = correct(&mut header(), rows, 1, &cancel).expect_err("it was cancelled");
    assert_eq!(error.to_string(), "cancelled");
}

#[test]
fn a_deck_keeps_its_width_beyond_an_outline_up_to_a_junction() {
    // 200 m in an outline and 200 m beyond it, in one line, and 100 m of the next, whose lanes are the same
    let wide = [
        span::BRIDGE,
        0,
        0,
        2,
        span::WIDTH,
        125,
        0,
        1,
        span::WIDTH,
        75,
        1,
        2,
    ];
    let mut first = road(
        PRIMARY,
        &[[0, 0], [2000, 0], [4000, 0]],
        &[60, 60, 60],
        &wide,
    );
    let next = [span::BRIDGE, 0, 0, 1, span::WIDTH, 75, 0, 1];
    let mut second = road(PRIMARY, &[[4000, 0], [5000, 0]], &[60, 60], &next);
    for row in [&mut first, &mut second] {
        row.road.as_mut().expect("a road").oneway = true;
    }
    let (rows, _) = corrected(vec![first.clone(), second.clone()]);
    // the edges are counted with the points of the deck, some 30 m apart
    assert_eq!(spans(&rows[0], SPAN_WIDTH), [[125, 7, 14]]);
    assert_eq!(spans(&rows[1], SPAN_WIDTH), [[125, 0, 0]]);
    // a third road ends where the two meet: beyond it nothing goes on
    let third = road(PRIMARY, &[[4000, 0], [4000, 3000]], &[60, 60], &next);
    let (rows, _) = corrected(vec![first, second, third]);
    assert_eq!(spans(&rows[0], SPAN_WIDTH), [[125, 7, 14]]);
    assert!(spans(&rows[1], SPAN_WIDTH).is_empty());
}
