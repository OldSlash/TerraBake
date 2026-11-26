"""Our own elementary functions, the same to the last bit on every system.

IEEE 754 fixes the result of addition, subtraction, multiplication, division and square root
to the correctly rounded one; Python's float operations and NumPy's element-wise `add`,
`subtract`, `multiply`, `divide` and `sqrt` are those operations, and CPython evaluates
`a * b + c` as two of them, never fused. The functions of `math` and NumPy's transcendental
functions are not covered by that rule: their last bits depend on the C library and the CPU.
Every function here is therefore built from those five operations only, plus operations that
are exact by definition: `abs`, negation, `floor`, `where`, comparisons and sign tests,
`frexp` and `ldexp`, and integer arithmetic. No `np.dot`, `np.polyval`, reduction or other
routine that may fuse or reorder operations is used.

Constants (parts of pi / 2 and ln 2, the arctangents of the breakpoints, the polynomial
coefficients) are decimal literals, which Python parses to the same double everywhere; they
were computed with exact integer arithmetic. Polynomials are Taylor series evaluated by
Horner's rule, from the last coefficient inwards. Argument reduction is fixed:

- `sin`, `cos`, `tan`: x = k * pi/2 + r with |r| <= pi/4, pi/2 split into three parts
  (Cody and Waite; the first two of 33 bits, so k * part is exact for |k| < 2**20, that is
  |x| < 1.6e6), r carried as a sum of two doubles.
- `atan`, `atan2`, `asin`: atan(a) for a <= 1, else pi/2 - atan(1/a) (the 1/x identity),
  then atan(a) = atan(c) + atan((a - c) / (1 + a c)) for the breakpoint c of 0, 1/4, 1/2 or
  1 nearest a (the sum of angles), which leaves |u| <= 0.1875 < tan(pi/12) for the series.
  The breakpoints are powers of two, so c * a is exact. asin(x) = atan2(x, sqrt(1 - x*x)),
  with 1 - x*x formed as (1 - |x|)(1 + |x|) when |x| >= 1/2.
- `exp`: x = k ln 2 + r with |r| <= ln(2)/2, ln 2 split into two parts, the result scaled
  by `ldexp`.
- `log`: x = m * 2**e by `frexp` with m in [sqrt(1/2), sqrt(2)), and log m from the series
  of 2 atanh(s), s = (m - 1) / (m + 1), arranged as in the classic fdlibm kernel.
- `sinh`, `cosh`, `tanh`: a Taylor series for |x| < 1, `exp` above.
- `asinh`, `atanh`: a Taylor series for |x| < 1/8, the logarithm above.

Every function takes a Python number or a NumPy array; a number gives a float, an array an
array of its shape, computed by the same element-wise code. The functions aim at the ranges
the bake uses: `sin` and `cos` within +-100, `tan` within +-2 pi, `atan` and `atan2` on all
reals, `asin` on [-1, 1], `exp` on [-700, 700], `log` on (1e-300, 1e300], `sinh`, `cosh` and
`tanh` on [-20, 20], `asinh` on [-1e6, 1e6], `atanh` on (-1, 1). The tests hold them within 4
units in the last place of Python's `math` there; they do not aim at correct rounding.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import numpy as np

# pi / 2 in three parts: the first two of 33 significant bits, the third the nearest double of
# the rest (the remainder is 1.0e-37).
_PIO2_1 = 1.5707963267341256
_PIO2_2 = 6.077100506303966e-11
_PIO2_3 = 2.0222662487959506e-21
_TWO_OVER_PI = 0.6366197723675814
_PI_HI = 3.141592653589793

# ln 2 in two parts: the first of 32 significant bits, so k * _LN2_HI is exact for |k| < 2**21.
_LN2_HI = 0.6931471803691238
_LN2_LO = 1.9082149292705877e-10
_INV_LN2 = 1.4426950408889634
_LN2 = 0.6931471805599453
_SQRT_HALF = 0.7071067811865476

# The breakpoints of the arctangent and, per breakpoint c, the angle as a sum of two doubles:
# atan(c) (index 0-3), pi/2 - atan(c) (4-7), pi - atan(c) (8-11), pi/2 + atan(c) (12-15), and
# the sign the reduced arctangent takes in each.
_ATAN_C = np.array([0.0, 0.25, 0.5, 1.0])
_ATAN_HI = np.array(
    [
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
    ]
)
_ATAN_LO = np.array(
    [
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
    ]
)
_ATAN_SIGN = np.array([1.0] * 4 + [-1.0] * 8 + [1.0] * 4)

# Taylor coefficients, the nearest doubles of the exact fractions.
# sin: (-1)^k / (2k+1)!, k = 1..8
_SIN = (
    -0.16666666666666666,
    0.008333333333333333,
    -0.0001984126984126984,
    2.7557319223985893e-06,
    -2.505210838544172e-08,
    1.6059043836821613e-10,
    -7.647163731819816e-13,
    2.8114572543455206e-15,
)
# cos: (-1)^k / (2k)!, k = 2..9
_COS = (
    0.041666666666666664,
    -0.001388888888888889,
    2.48015873015873e-05,
    -2.755731922398589e-07,
    2.08767569878681e-09,
    -1.1470745597729725e-11,
    4.779477332387385e-14,
    -1.5619206968586225e-16,
)
# exp: 1 / n!, n = 2..14
_EXP = (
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
)
# atan: (-1)^k / (2k+1), k = 1..11
_ATAN = (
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
)
# log: 2 / (2k+1), k = 1..11, the series of 2 atanh(s) after its first term
_LOG = (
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
)
# sinh: 1 / (2k+1)!, k = 1..9
_SINH = (
    0.16666666666666666,
    0.008333333333333333,
    0.0001984126984126984,
    2.7557319223985893e-06,
    2.505210838544172e-08,
    1.6059043836821613e-10,
    7.647163731819816e-13,
    2.8114572543455206e-15,
    8.22063524662433e-18,
)
# cosh: 1 / (2k)!, k = 2..10
_COSH = (
    0.041666666666666664,
    0.001388888888888889,
    2.48015873015873e-05,
    2.755731922398589e-07,
    2.08767569878681e-09,
    1.1470745597729725e-11,
    4.779477332387385e-14,
    1.5619206968586225e-16,
    4.110317623312165e-19,
)
# asinh: (-1)^k (2k)! / (4^k (k!)^2 (2k+1)), k = 1..10
_ASINH = (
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
)
# atanh: 1 / (2k+1), k = 1..11
_ATANH = (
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
)


def _horner(z: Any, coeffs: tuple[float, ...]) -> Any:
    """c0 + z (c1 + z (c2 + ...)), from the last coefficient inwards."""
    p: Any = coeffs[-1]
    for c in coeffs[-2::-1]:
        p = c + z * p
    return p


def _select(n: int, cases: list[tuple[Any, Callable[[Any], Any]]]) -> np.ndarray:
    """out[m] = f(m) for each (m, f): each branch is evaluated only on the elements its
    boolean mask selects. The masks are disjoint and cover all n elements. An element takes
    the same operations as it would on the whole array, so the choice changes no bit."""
    out = np.empty(n, dtype=np.float64)
    for m, f in cases:
        if m.any():
            out[m] = f(m)
    return out


# --- sine, cosine, tangent -------------------------------------------------------------------


def _reduce_half_pi(x: np.ndarray) -> tuple[Any, Any, Any]:
    """x = k pi/2 + y0 + y1, |y0 + y1| <= about pi/4; returns k mod 4, y0 and y1."""
    k = np.floor(x * _TWO_OVER_PI + 0.5)
    k = np.where(np.isfinite(k), k, 0.0)
    t = x - k * _PIO2_1  # exact
    w = k * _PIO2_2  # exact
    r = t - w
    bb = r - t  # two-sum: err is the rounding error of t - w, exactly
    err = (t - (r - bb)) + (-w - bb)
    lo = err - k * _PIO2_3
    y0 = r + lo
    y1 = lo - (y0 - r)
    return k.astype(np.int64) & 3, y0, y1


def _sin_kernel(y0: Any, y1: Any) -> Any:
    """sin(y0 + y1) for |y0| <= about pi/4 and |y1| below half an ulp of y0."""
    z = y0 * y0
    v = z * y0
    return y0 + (v * _horner(z, _SIN) + y1 * (1.0 - 0.5 * z))


def _cos_kernel(y0: Any, y1: Any) -> Any:
    """cos(y0 + y1) for |y0| <= about pi/4; 1 - z/2 is formed with its rounding error."""
    z = y0 * y0
    hz = 0.5 * z
    w = 1.0 - hz
    return w + (((1.0 - w) - hz) + (z * (z * _horner(z, _COS)) - y0 * y1))


def _sin(x: np.ndarray) -> Any:
    q, y0, y1 = _reduce_half_pi(x)

    def even(m: Any) -> Any:  # k = 0: sin r, k = 2: -sin r
        s = _sin_kernel(y0[m], y1[m])
        return np.where(q[m] == 0, s, -s)

    def odd(m: Any) -> Any:  # k = 1: cos r, k = 3: -cos r
        c = _cos_kernel(y0[m], y1[m])
        return np.where(q[m] == 1, c, -c)

    is_even = (q & 1) == 0
    r = _select(x.size, [(is_even, even), (~is_even, odd)])
    r = np.where(x == 0.0, x, r)
    return np.where(np.isfinite(x), r, np.nan)


def _cos(x: np.ndarray) -> Any:
    q, y0, y1 = _reduce_half_pi(x)

    def even(m: Any) -> Any:  # k = 0: cos r, k = 2: -cos r
        c = _cos_kernel(y0[m], y1[m])
        return np.where(q[m] == 0, c, -c)

    def odd(m: Any) -> Any:  # k = 1: -sin r, k = 3: sin r
        s = _sin_kernel(y0[m], y1[m])
        return np.where(q[m] == 3, s, -s)

    is_even = (q & 1) == 0
    r = _select(x.size, [(is_even, even), (~is_even, odd)])
    return np.where(np.isfinite(x), r, np.nan)


def _tan(x: np.ndarray) -> Any:
    q, y0, y1 = _reduce_half_pi(x)
    s = _sin_kernel(y0, y1)
    c = _cos_kernel(y0, y1)
    r = np.where((q & 1) == 0, s / c, -c / s)
    r = np.where(x == 0.0, x, r)
    return np.where(np.isfinite(x), r, np.nan)


# --- arctangent, arcsine ---------------------------------------------------------------------


def _atan_ratio(n: Any, d: Any, negative_d: Any) -> Any:
    """The angle of the point (d, n) for n >= 0 and |d| = d, in [0, pi]: atan(n / d) when
    `negative_d` is false, pi - atan(n / d) when it is true."""
    both_inf = np.isinf(n) & np.isinf(d)
    n = np.where(both_inf, 1.0, n)
    d = np.where(both_inf, 1.0, d)
    swap = n > d
    num = np.where(swap, d, n)
    den = np.where(swap, n, d)
    a = num / den  # in [0, 1]; only chooses the breakpoint
    i = np.where(a <= 0.1875, 0, np.where(a <= 0.375, 1, np.where(a <= 0.75, 2, 3)))
    c = _ATAN_C[i]
    # u = (a - c) / (1 + a c) with a = num / den; c is a power of two, so the numerator is
    # exact (Sterbenz) and the denominator takes one rounding.
    u = np.where(i == 0, num / den, (num - c * den) / (den + c * num))
    z = u * u
    p = u + u * (z * _horner(z, _ATAN))
    j = i + 4 * swap.astype(np.int64) + 8 * np.asarray(negative_d).astype(np.int64)
    theta = _ATAN_HI[j] + (_ATAN_LO[j] + _ATAN_SIGN[j] * p)
    zero = (n == 0.0) & (d == 0.0)
    return np.where(zero, np.where(negative_d, _PI_HI, 0.0), theta)


def _atan(x: np.ndarray) -> Any:
    theta = _atan_ratio(np.abs(x), 1.0, False)
    return np.where(np.signbit(x), -theta, theta)


def _atan2(y: np.ndarray, x: np.ndarray) -> Any:
    theta = _atan_ratio(np.abs(y), np.abs(x), np.signbit(x))
    return np.where(np.signbit(y), -theta, theta)


def _asin(x: np.ndarray) -> Any:
    ax = np.abs(x)
    s2 = np.where(ax < 0.5, 1.0 - x * x, (1.0 - ax) * (1.0 + ax))
    theta = _atan_ratio(ax, np.sqrt(s2), False)  # NaN for |x| > 1
    return np.where(np.signbit(x), -theta, theta)


# --- exponent, logarithm ---------------------------------------------------------------------


def _exp(x: Any) -> Any:
    xc = np.where(x > 710.0, 710.0, np.where(x < -746.0, -746.0, x))
    k = np.floor(xc * _INV_LN2 + 0.5)
    k = np.where(np.isnan(k), 0.0, k)
    hi = xc - k * _LN2_HI  # exact
    lo = k * _LN2_LO
    r = hi - lo
    cr = (hi - r) - lo  # the rounding error of r
    em1 = r + (r * r * _horner(r, _EXP) + cr * (1.0 + r))
    return np.ldexp(1.0 + em1, k.astype(np.int32))


def _log_kernel(x: Any, corr: Any) -> Any:
    """log(x) + corr for finite x > 0 and a small correction `corr`."""
    m, e = np.frexp(x)
    low = m < _SQRT_HALF
    m = np.where(low, m + m, m)
    e = np.where(low, e - 1, e)
    f = m - 1.0  # exact
    s = f / (2.0 + f)
    z = s * s
    big_r = z * _horner(z, _LOG)
    hfsq = 0.5 * f * f
    dk = e.astype(np.float64)
    # log(1 + f) = f - (f^2/2 - s (f^2/2 + R)), with 2 atanh(s) = 2 s + s R
    return dk * _LN2_HI - ((hfsq - (s * (hfsq + big_r) + (dk * _LN2_LO + corr))) - f)


def _log(x: np.ndarray) -> Any:
    r = _log_kernel(x, 0.0)
    r = np.where(x == np.inf, np.inf, r)
    r = np.where(x == 0.0, -np.inf, r)
    return np.where((x < 0.0) | np.isnan(x), np.nan, r)


def _log1p(y: Any) -> Any:
    """log(1 + y) for y > -1, finite: log(u) of u = 1 + y, corrected by u's rounding error."""
    u = 1.0 + y
    c = np.where(u >= 2.0, 1.0 - (u - y), y - (u - 1.0))  # exact
    return _log_kernel(u, c / u)


# --- hyperbolic functions --------------------------------------------------------------------


def _sinh_series(x: Any, z: Any) -> Any:
    return x + x * (z * _horner(z, _SINH))


def _cosh_series(z: Any) -> Any:
    return 1.0 + (0.5 * z + z * (z * _horner(z, _COSH)))


def _signed(v: Any, magnitude: Any) -> Any:
    return np.where(np.signbit(v), -magnitude, magnitude)


def _sinh(x: np.ndarray) -> Any:
    def small(m: Any) -> Any:
        v = x[m]
        return _sinh_series(v, v * v)

    def big(m: Any) -> Any:
        v = x[m]
        e = _exp(np.abs(v))
        return _signed(v, 0.5 * (e - 1.0 / e))

    is_small = np.abs(x) < 1.0
    r = _select(x.size, [(is_small, small), (~is_small, big)])
    return np.where(x == 0.0, x, r)


def _cosh(x: np.ndarray) -> Any:
    def small(m: Any) -> Any:
        v = x[m]
        return _cosh_series(v * v)

    def big(m: Any) -> Any:
        e = _exp(np.abs(x[m]))
        return 0.5 * (e + 1.0 / e)

    is_small = np.abs(x) < 1.0
    return _select(x.size, [(is_small, small), (~is_small, big)])


def _tanh(x: np.ndarray) -> Any:
    def small(m: Any) -> Any:
        v = x[m]
        z = v * v
        return _sinh_series(v, z) / _cosh_series(z)

    def big(m: Any) -> Any:
        v = x[m]
        av = np.abs(v)
        return _signed(v, 1.0 - 2.0 / (_exp(av + av) + 1.0))

    is_small = np.abs(x) < 1.0
    r = _select(x.size, [(is_small, small), (~is_small, big)])
    return np.where(x == 0.0, x, r)


def _asinh(x: np.ndarray) -> Any:
    def small(m: Any) -> Any:  # |x| < 1/8: the series
        v = x[m]
        z = v * v
        return v + v * (z * _horner(z, _ASINH))

    def medium(m: Any) -> Any:  # 1/8 <= |x| < 2: log1p(|x| + x^2 / (1 + sqrt(1 + x^2)))
        v = x[m]
        av = np.abs(v)
        z = v * v
        return _signed(v, _log1p(av + z / (1.0 + np.sqrt(1.0 + z))))

    def large(m: Any) -> Any:  # 2 <= |x| < 1e300: log(2|x| + 1 / (sqrt(x^2 + 1) + |x|))
        v = x[m]
        av = np.abs(v)
        z = v * v
        return _signed(v, _log_kernel(2.0 * av + 1.0 / (np.sqrt(z + 1.0) + av), 0.0))

    def huge(m: Any) -> Any:  # above, infinite or NaN: log |x| + log 2
        v = x[m]
        av = np.abs(v)
        return _signed(v, np.where(np.isinf(av), np.inf, _log_kernel(av, 0.0) + _LN2))

    ax = np.abs(x)
    is_small = ax < 0.125
    is_medium = ~is_small & (ax < 2.0)
    is_large = ~is_small & ~is_medium & (ax < 1e300)
    is_huge = ~(is_small | is_medium | is_large)
    cases = [(is_small, small), (is_medium, medium), (is_large, large), (is_huge, huge)]
    r = _select(x.size, cases)
    return np.where(x == 0.0, x, r)


def _atanh(x: np.ndarray) -> Any:
    def small(m: Any) -> Any:  # |x| < 1/8: the series
        v = x[m]
        z = v * v
        return v + v * (z * _horner(z, _ATANH))

    def medium(m: Any) -> Any:  # 1/8 <= |x| < 1/2: log1p(t + t |x| / (1 - |x|)) / 2, t = 2|x|
        v = x[m]
        av = np.abs(v)
        t = av + av
        return _signed(v, 0.5 * _log1p(t + t * av / (1.0 - av)))

    def large(m: Any) -> Any:  # 1/2 <= |x|: log1p(2|x| / (1 - |x|)) / 2; +-inf at 1, NaN above
        v = x[m]
        av = np.abs(v)
        t = av + av
        pos = 0.5 * _log1p(t / (1.0 - av))
        return _signed(v, np.where(av == 1.0, np.inf, np.where(av > 1.0, np.nan, pos)))

    ax = np.abs(x)
    is_small = ax < 0.125
    is_medium = ~is_small & (ax < 0.5)
    is_large = ~(is_small | is_medium)
    r = _select(x.size, [(is_small, small), (is_medium, medium), (is_large, large)])
    return np.where(x == 0.0, x, r)


def _norm(x: np.ndarray, y: np.ndarray) -> Any:
    return np.sqrt(x * x + y * y)


# --- the public functions --------------------------------------------------------------------


def _call1(kernel: Callable[[np.ndarray], Any], x: Any) -> Any:
    """Run a kernel on a flat array of the input; give a float for a number, else an array
    of the input's shape."""
    scalar = isinstance(x, (int, float))
    a = np.asarray(x, dtype=np.float64)
    with np.errstate(all="ignore"):
        r = np.asarray(kernel(a.reshape(-1)), dtype=np.float64)
    if scalar:
        return float(r[0])
    return r.reshape(a.shape)


def _call2(kernel: Callable[[np.ndarray, np.ndarray], Any], x: Any, y: Any) -> Any:
    scalar = isinstance(x, (int, float)) and isinstance(y, (int, float))
    a, b = np.broadcast_arrays(np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64))
    with np.errstate(all="ignore"):
        r = np.asarray(kernel(a.reshape(-1), b.reshape(-1)), dtype=np.float64)
    if scalar:
        return float(r[0])
    return r.reshape(a.shape)


def sin[F: (float, np.ndarray)](x: F) -> F:
    """Sine of x radians."""
    return _call1(_sin, x)


def cos[F: (float, np.ndarray)](x: F) -> F:
    """Cosine of x radians."""
    return _call1(_cos, x)


def tan[F: (float, np.ndarray)](x: F) -> F:
    """Tangent of x radians."""
    return _call1(_tan, x)


def atan[F: (float, np.ndarray)](x: F) -> F:
    """Arctangent, in [-pi/2, pi/2]."""
    return _call1(_atan, x)


def atan2[F: (float, np.ndarray)](y: F, x: F) -> F:
    """The angle of the point (x, y), in [-pi, pi], with the signs of zeros as in C."""
    return _call2(_atan2, y, x)


def asin[F: (float, np.ndarray)](x: F) -> F:
    """Arcsine, in [-pi/2, pi/2]; NaN outside [-1, 1]."""
    return _call1(_asin, x)


def exp[F: (float, np.ndarray)](x: F) -> F:
    """e to the power x."""
    return _call1(_exp, x)


def log[F: (float, np.ndarray)](x: F) -> F:
    """Natural logarithm; -inf at 0, NaN below."""
    return _call1(_log, x)


def sinh[F: (float, np.ndarray)](x: F) -> F:
    """Hyperbolic sine."""
    return _call1(_sinh, x)


def cosh[F: (float, np.ndarray)](x: F) -> F:
    """Hyperbolic cosine."""
    return _call1(_cosh, x)


def tanh[F: (float, np.ndarray)](x: F) -> F:
    """Hyperbolic tangent."""
    return _call1(_tanh, x)


def asinh[F: (float, np.ndarray)](x: F) -> F:
    """Inverse hyperbolic sine."""
    return _call1(_asinh, x)


def atanh[F: (float, np.ndarray)](x: F) -> F:
    """Inverse hyperbolic tangent; +-inf at +-1, NaN outside [-1, 1]."""
    return _call1(_atanh, x)


def norm[F: (float, np.ndarray)](x: F, y: F) -> F:
    """sqrt(x*x + y*y), the sum of squares without scaling (no protection from overflow
    above 1e154)."""
    return _call2(_norm, x, y)
