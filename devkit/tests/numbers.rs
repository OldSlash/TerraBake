//! The numbers the bake rests on: the transverse Mercator about an anchor, the elementary
//! functions of the baker's own arithmetic, and the zoom and spacing a terrain fetch chooses.
use citybake_native::dev::{
    Grid, asin, asinh, atan, atanh, choose, nearest_equator, pixel, recommendation, sincos,
    sinhcosh, tanh,
};
use geographiclib_rs::{DirectGeodesic, Geodesic, InverseGeodesic};
use serde_json::json;

/// The anchors of the test areas and of Kobe: the centres of their boxes.
const ANCHORS: [(&str, [f64; 2]); 6] = [
    ("bangkok", [100.52, 13.745]),
    ("tokyo", [139.753, 35.685]),
    ("osaka", [135.505, 34.686]),
    ("kamikochi", [137.64, 36.26]),
    ("boston", [-71.07, 42.355]),
    ("kobe", [135.205, 34.715]),
];

fn tm(anchor: [f64; 2]) -> Grid {
    Grid::new(
        anchor,
        None,
        &json!({"tiles": {"size_m": 1000.0}, "format": {"unit_m": 0.1}}),
    )
    .unwrap()
}

/// Doubles in [lo, hi) from a fixed stream (SplitMix64), the same on every system.
fn flat(seed: u64, n: usize, lo: f64, hi: f64) -> Vec<f64> {
    let mut s = seed;
    (0..n)
        .map(|_| {
            s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = s;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            z ^= z >> 31;
            lo + (hi - lo) * ((z >> 11) as f64 / (1u64 << 53) as f64)
        })
        .collect()
}

fn geodesic_m(a: [f64; 2], b: [f64; 2]) -> f64 {
    InverseGeodesic::<f64>::inverse(&Geodesic::wgs84(), a[1], a[0], b[1], b[0])
}

#[test]
fn anchor_at_zero() {
    for (name, a) in ANCHORS {
        assert_eq!(tm(a).forward(a), [0.0, 0.0], "{name}");
    }
}

#[test]
fn along_the_central_meridian() {
    for (name, a) in ANCHORS {
        let (lat2, lon2) =
            DirectGeodesic::<(f64, f64)>::direct(&Geodesic::wgs84(), a[1], a[0], 0.0, 1000.0);
        let [x, y] = tm(a).forward([lon2, lat2]);
        assert!(
            x.abs() < 1e-9 && (y - 1000.0).abs() < 0.001,
            "{name}: {x} {y}"
        );
    }
}

/// 1 000 pairs inside the 10 x 10 km square around each anchor, placed in metres and taken to
/// degrees: planar and geodesic distances within 1 um per metre.
#[test]
fn distances_agree_with_the_ellipsoid() {
    for (k, (name, a)) in ANCHORS.iter().enumerate() {
        let t = tm(*a);
        let c: Vec<Vec<f64>> = (0..4)
            .map(|i| flat(100 * k as u64 + i, 1000, -5000.0, 5000.0))
            .collect();
        let mut worst: f64 = 0.0;
        for (((&a, &b), &d), &e) in c[0].iter().zip(&c[1]).zip(&c[2]).zip(&c[3]) {
            let p = t.inverse([a, b]);
            let q = t.inverse([d, e]);
            let (x1, x2) = (t.forward(p), t.forward(q));
            let planar = (x2[0] - x1[0]).hypot(x2[1] - x1[1]);
            let geodesic = geodesic_m(p, q);
            worst = worst.max((planar - geodesic).abs() / geodesic);
        }
        assert!(worst < 1e-6, "{name}: {worst}");
    }
}

/// 50 km east of Bangkok's anchor pairs 1 km apart are stretched by up to 3.1 cm; on the
/// meridian 250 km north of it they are not.
#[test]
fn wide_area() {
    let t = tm(ANCHORS[0].1);
    for dy in [-5000.0, -2500.0, 0.0, 2500.0, 5000.0] {
        let excess = 1000.0 - geodesic_m(t.inverse([49500.0, dy]), t.inverse([50500.0, dy]));
        assert!(0.0 < excess && excess < 0.032, "{dy}: {excess}");
    }
    for y in [249000.0, 250000.0, 251000.0] {
        let g = geodesic_m(t.inverse([0.0, y - 500.0]), t.inverse([0.0, y + 500.0]));
        assert!((1000.0 - g).abs() < 0.001, "{y}: {g}");
    }
}

/// Forward then inverse within 1e-9 degrees over 10 000 points within a degree of each anchor.
#[test]
fn round_trip() {
    for (k, (name, a)) in ANCHORS.iter().enumerate() {
        let t = tm(*a);
        let lon = flat(200 + 2 * k as u64, 10_000, a[0] - 1.0, a[0] + 1.0);
        let lat = flat(201 + 2 * k as u64, 10_000, a[1] - 1.0, a[1] + 1.0);
        for n in 0..10_000 {
            let back = t.inverse(t.forward([lon[n], lat[n]]));
            assert!(
                (back[0] - lon[n]).abs() < 1e-9 && (back[1] - lat[n]).abs() < 1e-9,
                "{name}"
            );
        }
    }
}

/// The system a file's header holds.
#[test]
fn system_of_the_header() {
    let t = tm(ANCHORS[1].1);
    assert_eq!(
        t.system(),
        json!({"projection": "transverse-mercator", "ellipsoid": "WGS84", "scale_factor": 1.0,
               "longitude_of_origin": 139.753, "latitude_of_origin": 35.685})
    );
}

/// Exact values of the baker's own elementary functions (the sign of a zero aside).
#[test]
fn exact_values() {
    for z in [0.0f64, -0.0] {
        assert!(sincos(z).0 == 0.0 && sincos(z).1 == 1.0);
        assert!(atan(z) == 0.0 && asin(z) == 0.0);
        assert!(sinhcosh(z).0 == 0.0 && sinhcosh(z).1 == 1.0);
        assert!(tanh(z) == 0.0 && asinh(z) == 0.0 && atanh(z) == 0.0);
    }
    assert_eq!(asin(1.0), std::f64::consts::FRAC_PI_2);
    assert!(asin(1.5).is_nan());
}

/// The distance of `ours` from `theirs` in units in the last place of `theirs`.
fn ulps(ours: f64, theirs: f64) -> f64 {
    if theirs == 0.0 {
        return if ours == 0.0 { 0.0 } else { f64::INFINITY };
    }
    let ulp = f64::from_bits(theirs.abs().to_bits() + 1) - theirs.abs();
    (ours - theirs).abs() / ulp
}

/// The baker's functions within 4 units in the last place of the system's own, on 10 000
/// inputs each; `atanh` over the range the projection gives it (|u| up to 0.1: the
/// eccentricity times a sine, the cosine of the isometric latitude times the sine of a few
/// degrees of longitude).
#[test]
fn close_to_the_systems_own() {
    let mut worst = [0.0f64; 9];
    for x in flat(7, 10_000, -3.0, 3.0) {
        let (s, c) = sincos(x);
        let (sh, ch) = sinhcosh(x);
        let u = x / 3.1;
        let v = x / 30.0;
        for (n, (a, b)) in [
            (s, x.sin()),
            (c, x.cos()),
            (atan(x), x.atan()),
            (sh, x.sinh()),
            (ch, x.cosh()),
            (tanh(x), x.tanh()),
            (asinh(x), x.asinh()),
            (asin(u), u.asin()),
            (atanh(v), v.atanh()),
        ]
        .into_iter()
        .enumerate()
        {
            worst[n] = worst[n].max(ulps(a, b));
        }
    }
    assert!(worst.iter().all(|&w| w <= 4.0), "worst ulps {worst:?}");
}

const BOSTON: f64 = 42.299;
const LONDON: f64 = 51.4;
const LISBON: f64 = 38.6;
const BANGKOK: f64 = 13.548;

fn zoom(cell: f64, data: f64, lat: f64, min: u32, max: u32) -> u32 {
    let p = json!({"min_zoom": min, "max_zoom": max});
    choose(&p, &json!({"s": {"resolution": data}}), cell, lat)
        .unwrap()
        .0
}

fn spacing(data: f64, edge: f64) -> f64 {
    recommendation(&json!({"s": {"data_resolution_m": data}}), edge)["spacing_m"]
        .as_f64()
        .unwrap()
}

#[test]
fn pixel_of_a_zoom_and_the_latitude_nearest_the_equator() {
    let near = |a: f64, b: f64| (a - b).abs() <= 0.01;
    assert!(near(pixel(15, 42.3, 512.0), 1.77));
    assert!(near(pixel(14, 42.3, 512.0), 3.54));
    assert!(near(pixel(16, BANGKOK, 512.0), 1.16));
    assert!(
        (pixel(12, 0.0, 512.0) - std::f64::consts::TAU * 6378137.0 / (512.0 * 4096.0)).abs()
            < 1e-12
    );
    assert!(near(pixel(15, 34.5, 256.0), 3.94));
    assert_eq!(nearest_equator(42.299, 42.405), 42.299);
    assert_eq!(nearest_equator(-34.0, -33.0), 33.0);
    assert_eq!(nearest_equator(-1.0, 2.0), 0.0);
    assert_eq!(nearest_equator(0.0, 2.0), 0.0);
}

#[test]
fn chosen_zoom() {
    assert_eq!(zoom(5.0, 1.0, BOSTON, 12, 16), 15);
    assert_eq!(zoom(1.0, 1.0, BOSTON, 12, 16), 16);
    assert_eq!(zoom(5.0, 30.0, BANGKOK, 12, 16), 13);
    assert_eq!(zoom(5.0, 1.0, LONDON, 12, 16), 15);
    assert_eq!(zoom(5.0, 0.5, LISBON, 12, 16), 15);
    assert_eq!(zoom(1000.0, 1000.0, BOSTON, 12, 16), 12);
    assert_eq!(zoom(0.01, 0.01, BOSTON, 12, 16), 16);
    assert_eq!(zoom(0.01, 0.01, BOSTON, 12, 14), 14);
    // at the equator a pixel of zoom 15 is exactly half of twice its own size
    assert_eq!(zoom(2.0 * pixel(15, 0.0, 512.0), 1.0, 0.0, 12, 16), 15);
}

#[test]
fn recommended_spacing() {
    assert_eq!(spacing(1.0, 1000.0), 1.0);
    assert_eq!(spacing(30.0, 1000.0), 40.0);
    assert_eq!(spacing(5.0, 1000.0), 5.0);
    assert_eq!(spacing(0.1, 1000.0), 0.5);
    let mut found = vec![];
    let mut last = 0.0;
    while last < 50.0 {
        last = spacing(last + 0.01, 1000.0);
        found.push(last);
    }
    assert_eq!(
        found,
        [
            0.5, 1.0, 2.0, 2.5, 4.0, 5.0, 8.0, 10.0, 12.5, 20.0, 25.0, 40.0, 50.0
        ]
    );
    assert_eq!(spacing(2.5, 1000.0), 2.5);
    assert_eq!(spacing(2.5000000001, 1000.0), 2.5);
    assert_eq!(spacing(3.0, 100.0), 4.0);
    assert_eq!(spacing(0.6, 100.0), 1.0);
    assert_eq!(spacing(30.0, 997.0), 498.5);
    assert_eq!(spacing(2.0, 0.7), 0.7);
    assert_eq!(spacing(2000.0, 1000.0), 1000.0);
}

/// The tiles an outline 1 000 km long (40° to 49° N) across strips 8, 9 and 10 meets, per
/// strip: the counts the reference baker listed for it, tile for tile.
#[test]
fn outline_across_strips() {
    let text = std::fs::read_to_string(citybake_devkit::repo().join("bake.toml")).unwrap();
    let mut s: serde_json::Value = toml::from_str(&text).unwrap();
    s["tiles"]["mode"] = json!("grid");
    let area = json!({"polygon": [[8.9, 40.0], [10.1, 40.0], [10.1, 49.0], [8.9, 49.0]]});
    let counts: Vec<(i32, usize)> = citybake_native::dev::grids(&area, &s)
        .unwrap()
        .into_iter()
        .map(|(g, tiles)| (g.strip.unwrap(), tiles.len()))
        .collect();
    assert_eq!(counts, [(8, 8964), (9, 80530), (10, 8964)]);
}
