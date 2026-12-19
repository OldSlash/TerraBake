//! What the baker relies on of its geometry crates, probed on small shapes: the integer
//! overlay of `i_overlay` (fill rules, coordinates near the cut's limit of 2^29 units,
//! collinear and touching edges) and `geo`'s `Relate`, `Covers`, `Buffer` and `Simplify`.
use geo::{
    Area, Buffer, Covers, LineString, MultiPolygon, Polygon, Rect, Relate, Simplify, SimplifyIdx,
    algorithm::buffer::{BufferStyle, LineCap, LineJoin},
    coord,
};
use i_overlay::core::{
    fill_rule::FillRule,
    overlay::{IntOverlayOptions, Overlay, ShapeType},
    overlay_rule::OverlayRule,
    solver::Solver,
};
use i_overlay::i_float::int::point::IntPoint;
use i_overlay::i_shape::int::shape::IntShapes;

fn contour(pts: &[[i32; 2]]) -> Vec<IntPoint> {
    pts.iter().map(|p| IntPoint::new(p[0], p[1])).collect()
}

/// Twice the area of the shapes, holes subtracted, exactly.
fn twice_area(shapes: &IntShapes) -> i128 {
    let mut sum = 0;
    for shape in shapes {
        for c in shape {
            for (a, b) in c.iter().zip(c.iter().cycle().skip(1)) {
                sum += a.x as i128 * b.y as i128 - b.x as i128 * a.y as i128;
            }
        }
    }
    sum
}

fn overlay(
    subject: &[Vec<IntPoint>],
    clip: &[Vec<IntPoint>],
    rule: OverlayRule,
    fill: FillRule,
) -> IntShapes {
    let mut o = Overlay::new_custom(16, IntOverlayOptions::ogc(), Solver::default());
    for c in subject {
        o.add_contour(c, ShapeType::Subject);
    }
    for c in clip {
        o.add_contour(c, ShapeType::Clip);
    }
    o.overlay(rule, fill)
}

/// A ring that crosses itself and two squares that overlap: the non-zero rule fills every
/// part a ring winds around, the even-odd rule leaves out the part wound twice.
#[test]
fn fill_rules() {
    let bowtie = contour(&[[0, 0], [10, 10], [10, 0], [0, 10]]);
    let both = |fill| {
        twice_area(&overlay(
            std::slice::from_ref(&bowtie),
            &[],
            OverlayRule::Subject,
            fill,
        ))
    };
    assert_eq!(both(FillRule::NonZero), 100);
    assert_eq!(both(FillRule::EvenOdd), 100);
    assert_eq!(both(FillRule::Positive), 50);
    let a = contour(&[[0, 0], [10, 0], [10, 10], [0, 10]]);
    let b = contour(&[[5, 5], [15, 5], [15, 15], [5, 15]]);
    let two = |fill| {
        twice_area(&overlay(
            &[a.clone(), b.clone()],
            &[],
            OverlayRule::Subject,
            fill,
        ))
    };
    assert_eq!(two(FillRule::NonZero), 350);
    assert_eq!(two(FillRule::EvenOdd), 300);
    // a shell minus a hole given as the clip: both lobes kept, the hole cut from one
    let hole = contour(&[[1, 4], [1, 6], [2, 6], [2, 4]]);
    let out = overlay(
        std::slice::from_ref(&bowtie),
        &[hole],
        OverlayRule::Difference,
        FillRule::NonZero,
    );
    assert_eq!(twice_area(&out), 100 - 4);
    // every output shell counter-clockwise, every hole clockwise
    for shape in &out {
        for (k, c) in shape.iter().enumerate() {
            assert_eq!(twice_area(&vec![vec![c.clone()]]) > 0, k == 0);
        }
    }
    // rings of opposite turns cancel under the non-zero rule: the bowtie's clockwise lobe
    // inside a counter-clockwise square is left empty, so shells are filled one by one
    // before their union
    let mixed = overlay(&[bowtie, a], &[], OverlayRule::Subject, FillRule::NonZero);
    assert_eq!(twice_area(&mixed), 200 - 50);
}

/// Squares and crossings at the cut's limit: no overflow, crossings rounded to the nearest
/// unit and every output coordinate within the input's range.
#[test]
fn coordinates_near_the_limit() {
    let l = (1 << 29) - 1;
    let big = contour(&[[-l, -l], [l, -l], [l, l], [-l, l]]);
    let quarter = contour(&[[0, 0], [l, 0], [l, l], [0, l]]);
    let union = overlay(
        &[big.clone(), quarter],
        &[],
        OverlayRule::Subject,
        FillRule::NonZero,
    );
    assert_eq!(twice_area(&union), 2 * (2 * l as i128) * (2 * l as i128));
    // a triangle with long edges crossing the quarter's at points between units: the
    // crossings are rounded, within a unit of the true outline
    let triangle = contour(&[[-l, -l + 3], [l, l - 8], [l, -l]]);
    let lower = contour(&[[0, -l], [l, -l], [l, 0], [0, 0]]);
    let out = overlay(
        &[lower],
        &[triangle],
        OverlayRule::Intersect,
        FillRule::NonZero,
    );
    let lf = l as f64;
    let x0 = 5. * lf / (2. * lf - 11.);
    let exact = [[0., -2.5], [x0, 0.], [lf, 0.], [lf, -lf], [0., -lf + 1.5]];
    let twice: f64 = exact
        .iter()
        .zip(exact.iter().cycle().skip(1))
        .map(|(a, b)| a[0] * b[1] - b[0] * a[1])
        .sum::<f64>()
        .abs();
    let found = twice_area(&out) as f64;
    assert!((found - twice).abs() <= 8. * lf, "{found} {twice}");
    for shape in &out {
        for c in shape {
            assert!(c.iter().all(|p| p.x.abs() <= l && p.y.abs() <= l));
        }
    }
}

/// Edges along one line merge; squares that touch at a corner stay two polygons; a spike and
/// a repeated point are dropped.
#[test]
fn collinear_and_touching_edges() {
    let a = contour(&[[0, 0], [10, 0], [10, 10], [0, 10]]);
    let b = contour(&[[10, 0], [20, 0], [20, 10], [10, 10]]);
    let out = overlay(
        &[a.clone(), b],
        &[],
        OverlayRule::Subject,
        FillRule::NonZero,
    );
    assert_eq!(out.len(), 1);
    assert_eq!(out[0].len(), 1);
    assert_eq!(out[0][0].len(), 4, "{out:?}");
    let corner = contour(&[[10, 10], [20, 10], [20, 20], [10, 20]]);
    let out = overlay(
        &[a.clone(), corner],
        &[],
        OverlayRule::Subject,
        FillRule::NonZero,
    );
    assert_eq!(out.len(), 2, "{out:?}");
    let spike = contour(&[
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 10],
        [5, 15],
        [5, 10],
        [5, 10],
        [0, 10],
    ]);
    let out = overlay(&[spike], &[], OverlayRule::Subject, FillRule::NonZero);
    assert_eq!(
        out,
        overlay(&[a], &[], OverlayRule::Subject, FillRule::NonZero)
    );
    assert_eq!(out[0][0].len(), 4);
}

/// `Relate` with the pattern `T********` (the interiors meet), and `Covers`.
#[test]
fn relate_and_covers() {
    let square = Rect::new(coord! {x: 0., y: 0.}, coord! {x: 10., y: 10.});
    let poly = |pts: &[(f64, f64)]| Polygon::new(LineString::from(pts.to_vec()), vec![]);
    let meets = |g: &Polygon| square.relate(g).matches("T********").unwrap();
    // beside the square, sharing an edge: no
    assert!(!meets(&poly(&[
        (10., 0.),
        (20., 0.),
        (20., 10.),
        (10., 10.)
    ])));
    // overlapping by a sliver: yes
    assert!(meets(&poly(&[
        (9.9, 0.),
        (20., 0.),
        (20., 10.),
        (9.9, 10.)
    ])));
    // holding the square: yes
    assert!(meets(&poly(&[
        (-5., -5.),
        (15., -5.),
        (15., 15.),
        (-5., 15.)
    ])));
    // a line through the square's interior meets it, a line along its edge does not
    let line = |pts: &[(f64, f64)]| LineString::from(pts.to_vec());
    assert!(
        square
            .relate(&line(&[(5., -1.), (5., 11.)]))
            .matches("T********")
            .unwrap()
    );
    assert!(
        !square
            .relate(&line(&[(10., -1.), (10., 11.)]))
            .matches("T********")
            .unwrap()
    );
    // covers: a polygon covers a box on its edge, not one that sticks out
    let big = poly(&[(0., 0.), (20., 0.), (20., 20.), (0., 20.)]);
    assert!(big.covers(&poly(&[(0., 0.), (10., 0.), (10., 10.), (0., 10.)])));
    assert!(!big.covers(&poly(&[(15., 15.), (25., 15.), (25., 25.), (15., 25.)])));
}

/// A buffer of 5 with round joins and caps of 8 segments a quarter (π/16 a step).
#[test]
fn buffer_round() {
    let step = std::f64::consts::PI / 16.;
    let style = BufferStyle::new(5.)
        .line_join(LineJoin::Round(step))
        .line_cap(LineCap::Round(step));
    let square = Polygon::new(
        LineString::from(vec![(0., 0.), (10., 0.), (10., 10.), (0., 10.)]),
        vec![],
    );
    let out: MultiPolygon = square.buffer_with_style(style.clone());
    assert_eq!(out.0.len(), 1);
    let area = out.unsigned_area();
    // the square, four sides of 10 by 5 and a circle of radius 5 drawn with 32 segments
    let circle = 16. * 25. * step.sin();
    assert!((area - (100. + 200. + circle)).abs() < 0.5, "{area}");
    let points = out.0[0].exterior().0.len() - 1;
    assert!((36..=40).contains(&points), "{points}");
    // a line: two round caps
    let line = LineString::from(vec![(0., 0.), (10., 0.)]);
    let area = line.buffer_with_style(style).unsigned_area();
    assert!((area - (100. + circle)).abs() < 0.5, "{area}");
}

/// Douglas–Peucker: the vertices kept and their indices; a ring keeps four coordinates.
#[test]
fn simplify() {
    let line = LineString::from(vec![
        (0., 0.),
        (5., 4.),
        (11., 5.5),
        (17.3, 3.2),
        (27.8, 0.1),
    ]);
    assert_eq!(line.simplify_idx(1.0), vec![0, 1, 2, 4]);
    assert_eq!(line.simplify(1.0).0.len(), 4);
    let ring = Polygon::new(
        LineString::from(vec![(0., 0.), (10., 0.), (10., 0.1), (0., 0.1)]),
        vec![],
    );
    assert!(ring.simplify(1.0).exterior().0.len() >= 4);
}
