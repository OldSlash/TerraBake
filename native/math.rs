//! The project's own transcendental functions for finite map coordinates, built from the
//! correctly rounded operations only, so that they give the same bits on every system.
//! Keep constants and evaluation order aligned, including the low terms.
#![allow(clippy::approx_constant)]
const PIO2_1: f64 = 1.5707963267341256;
const PIO2_2: f64 = 6.077100506303966e-11;
const PIO2_3: f64 = 2.0222662487959506e-21;
const TWO_OVER_PI: f64 = 0.6366197723675814;
const LN2_HI: f64 = 0.6931471803691238;
const LN2_LO: f64 = 1.9082149292705877e-10;
const INV_LN2: f64 = 1.4426950408889634;
const SQRT_HALF: f64 = 0.7071067811865476;
const ATAN_C: [f64; 4] = [0.0, 0.25, 0.5, 1.0];
const ATAN_HI: [f64; 16] = [
    0.0,
    0.24497866312686414,
    0.4636476090008061,
    0.7853981633974483,
    1.5707963267948966,
    1.3258176636680326,
    1.1071487177940904,
    0.7853981633974483,
    3.141592653589793,
    2.896613990462929,
    2.677945044588987,
    2.356194490192345,
    1.5707963267948966,
    1.8157749899217608,
    2.0344439357957027,
    2.356194490192345,
];
const ATAN_LO: [f64; 16] = [
    0.0,
    1.0698755618734451e-17,
    2.2698777452961687e-17,
    3.061616997868383e-17,
    6.123233995736766e-17,
    -8.824429373951136e-17,
    9.40447137356638e-17,
    3.061616997868383e-17,
    1.2246467991473532e-16,
    1.950326511428876e-16,
    1.5527705369303147e-16,
    9.184850993605148e-17,
    6.123233995736766e-17,
    -1.133563127078463e-17,
    2.841996617907152e-17,
    9.184850993605148e-17,
];
const ATAN_SIGN: [f64; 16] = [
    1.0, 1.0, 1.0, 1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0, 1.0, 1.0, 1.0, 1.0,
];
const SIN: [f64; 8] = [
    -0.16666666666666666,
    0.008333333333333333,
    -0.0001984126984126984,
    2.7557319223985893e-06,
    -2.505210838544172e-08,
    1.6059043836821613e-10,
    -7.647163731819816e-13,
    2.8114572543455206e-15,
];
const COS: [f64; 8] = [
    0.041666666666666664,
    -0.001388888888888889,
    2.48015873015873e-05,
    -2.755731922398589e-07,
    2.08767569878681e-09,
    -1.1470745597729725e-11,
    4.779477332387385e-14,
    -1.5619206968586225e-16,
];
const EXP: [f64; 13] = [
    0.5,
    0.16666666666666666,
    0.041666666666666664,
    0.008333333333333333,
    0.001388888888888889,
    0.0001984126984126984,
    2.48015873015873e-05,
    2.7557319223985893e-06,
    2.755731922398589e-07,
    2.505210838544172e-08,
    2.08767569878681e-09,
    1.6059043836821613e-10,
    1.1470745597729725e-11,
];
const ATAN: [f64; 11] = [
    -0.3333333333333333,
    0.2,
    -0.14285714285714285,
    0.1111111111111111,
    -0.09090909090909091,
    0.07692307692307693,
    -0.06666666666666667,
    0.058823529411764705,
    -0.05263157894736842,
    0.047619047619047616,
    -0.043478260869565216,
];
const LOG: [f64; 11] = [
    0.6666666666666666,
    0.4,
    0.2857142857142857,
    0.2222222222222222,
    0.18181818181818182,
    0.15384615384615385,
    0.13333333333333333,
    0.11764705882352941,
    0.10526315789473684,
    0.09523809523809523,
    0.08695652173913043,
];
const SINH: [f64; 9] = [
    0.16666666666666666,
    0.008333333333333333,
    0.0001984126984126984,
    2.7557319223985893e-06,
    2.505210838544172e-08,
    1.6059043836821613e-10,
    7.647163731819816e-13,
    2.8114572543455206e-15,
    8.22063524662433e-18,
];
const COSH: [f64; 9] = [
    0.041666666666666664,
    0.001388888888888889,
    2.48015873015873e-05,
    2.755731922398589e-07,
    2.08767569878681e-09,
    1.1470745597729725e-11,
    4.779477332387385e-14,
    1.5619206968586225e-16,
    4.110317623312165e-19,
];
const ASINH: [f64; 10] = [
    -0.16666666666666666,
    0.075,
    -0.044642857142857144,
    0.030381944444444444,
    -0.022372159090909092,
    0.017352764423076924,
    -0.01396484375,
    0.011551800896139705,
    -0.009761609529194078,
    0.008390335809616815,
];
const ATANH: [f64; 11] = [
    0.3333333333333333,
    0.2,
    0.14285714285714285,
    0.1111111111111111,
    0.09090909090909091,
    0.07692307692307693,
    0.06666666666666667,
    0.058823529411764705,
    0.05263157894736842,
    0.047619047619047616,
    0.043478260869565216,
];

#[inline]
fn poly<const N: usize>(z: f64, c: &[f64; N]) -> f64 {
    let mut p = c[N - 1];
    for &a in c[..N - 1].iter().rev() {
        p = a + z * p
    }
    p
}
pub fn sincos(x: f64) -> (f64, f64) {
    let k = (x * TWO_OVER_PI + 0.5).floor();
    let t = x - k * PIO2_1;
    let w = k * PIO2_2;
    let r = t - w;
    let b = r - t;
    let lo = ((t - (r - b)) + (-w - b)) - k * PIO2_3;
    let y = r + lo;
    let tail = lo - (y - r);
    let z = y * y;
    let hz = 0.5 * z;
    let w = 1. - hz;
    let s = y + (z * y * poly(z, &SIN) + tail * w);
    let c = w + (((1. - w) - hz) + (z * (z * poly(z, &COS)) - y * tail));
    match k as i32 & 3 {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}
fn ratio(n: f64, d: f64) -> f64 {
    angle(n, d, 0)
}
/// The angle whose tangent is n / d, both 0 or more; `from` 8: that angle taken from a half turn.
fn angle(n: f64, d: f64, from: usize) -> f64 {
    let swap = n > d;
    let (n, d) = if swap { (d, n) } else { (n, d) };
    let a = n / d;
    let i = if a <= 0.1875 {
        0
    } else if a <= 0.375 {
        1
    } else if a <= 0.75 {
        2
    } else {
        3
    };
    let c = ATAN_C[i];
    let u = if i == 0 { a } else { (n - c * d) / (d + c * n) };
    let z = u * u;
    let p = u + u * (z * poly(z, &ATAN));
    let j = i + 4 * usize::from(swap) + from;
    ATAN_HI[j] + (ATAN_LO[j] + ATAN_SIGN[j] * p)
}
pub fn atan(x: f64) -> f64 {
    ratio(x.abs(), 1.).copysign(x)
}
/// The angle of the way `x` east and `y` north, from -PI to PI; 0 of no way.
pub fn atan2(y: f64, x: f64) -> f64 {
    if x == 0. && y == 0. {
        return 0.;
    }
    angle(y.abs(), x.abs(), if x < 0. { 8 } else { 0 }).copysign(y)
}
pub fn sin(x: f64) -> f64 {
    sincos(x).0
}
pub fn cos(x: f64) -> f64 {
    sincos(x).1
}
pub fn tan(x: f64) -> f64 {
    let (sin, cos) = sincos(x);
    sin / cos
}
pub fn asin(x: f64) -> f64 {
    let a = x.abs();
    let s = if a < 0.5 {
        1. - x * x
    } else {
        (1. - a) * (1. + a)
    };
    ratio(a, s.sqrt()).copysign(x)
}
fn exp(x: f64) -> f64 {
    let k = (x * INV_LN2 + 0.5).floor();
    let hi = x - k * LN2_HI;
    let lo = k * LN2_LO;
    let r = hi - lo;
    let corr = hi - r - lo;
    let y = r + (r * r * poly(r, &EXP) + corr * (1. + r));
    (1. + y) * f64::from_bits(((k as i32 + 1023) as u64) << 52)
}
fn log(x: f64, corr: f64) -> f64 {
    let bits = x.to_bits();
    let mut e = (bits >> 52) as f64 - 1022.;
    let mut m = f64::from_bits((bits & ((1 << 52) - 1)) | (1022 << 52));
    if m < SQRT_HALF {
        m += m;
        e -= 1.;
    }
    let f = m - 1.;
    let s = f / (2. + f);
    let z = s * s;
    let h = 0.5 * f * f;
    e * LN2_HI - (h - (s * (h + z * poly(z, &LOG)) + (e * LN2_LO + corr)) - f)
}
fn log1p(y: f64) -> f64 {
    let u = 1. + y;
    let c = if u >= 2. { 1. - (u - y) } else { y - (u - 1.) };
    log(u, c / u)
}
pub fn sinhcosh(x: f64) -> (f64, f64) {
    if x.abs() < 1. {
        let z = x * x;
        return (
            x + x * (z * poly(z, &SINH)),
            1. + (0.5 * z + z * (z * poly(z, &COSH))),
        );
    }
    let e = exp(x.abs());
    ((0.5 * (e - 1. / e)).copysign(x), 0.5 * (e + 1. / e))
}
pub fn tanh(x: f64) -> f64 {
    if x.abs() < 1. {
        let (s, c) = sinhcosh(x);
        s / c
    } else {
        (1. - 2. / (exp(2. * x.abs()) + 1.)).copysign(x)
    }
}
pub fn asinh(x: f64) -> f64 {
    let a = x.abs();
    let z = x * x;
    if a < 0.125 {
        x + x * (z * poly(z, &ASINH))
    } else if a < 2. {
        log1p(a + z / (1. + (1. + z).sqrt())).copysign(x)
    } else {
        log(2. * a + 1. / ((z + 1.).sqrt() + a), 0.).copysign(x)
    }
}
pub fn atanh(x: f64) -> f64 {
    let a = x.abs();
    let t = a + a;
    if a < 0.125 {
        let z = x * x;
        x + x * (z * poly(z, &ATANH))
    } else {
        (0.5 * log1p(if a < 0.5 {
            t + t * a / (1. - a)
        } else {
            t / (1. - a)
        }))
        .copysign(x)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn angles_and_their_functions() {
        let near =
            |a: f64, b: f64| assert!((a - b).abs() < 1e-15 * (1. + b.abs()), "{a} is not {b}");
        for k in -720..=720 {
            let turn = f64::from(k) * std::f64::consts::PI / 720.;
            near(sin(turn), turn.sin());
            near(cos(turn), turn.cos());
            for long in [1e-3, 1., 7e4] {
                let (y, x) = (long * turn.sin(), long * turn.cos());
                near(atan2(y, x), y.atan2(x));
            }
            if turn.cos().abs() > 0.1 {
                near(tan(turn), turn.tan());
            }
        }
        assert_eq!([atan2(0., 0.), atan2(0., 2.)], [0., 0.]);
        assert_eq!(
            [atan2(0., -2.), atan2(3., 0.), atan2(-3., 0.)],
            [180f64, 90., -90.].map(f64::to_radians)
        );
    }
}
