"""Our own elementary functions (`citybake.ieeemath`): close to Python's `math`, and the same
bits on every system."""

from __future__ import annotations

import hashlib
import math
from collections.abc import Callable

import numpy as np
import pytest

from citybake import ieeemath as im

MAX_ULP = 4.0
N_CLOSE = 10_000
N_PINNED = 100_000

type Maker = Callable[[int, int], np.ndarray]


def uniform01(seed: int, n: int) -> np.ndarray:
    """n doubles in [0, 1): the top 53 bits of each word of PCG64's raw 64-bit stream, scaled
    exactly. NumPy keeps a bit generator's raw stream the same on every system and version."""
    raw = np.random.PCG64(seed).random_raw(n)
    return np.ldexp((raw >> np.uint64(11)).astype(np.float64), -53)


def flat(lo: float, hi: float) -> Maker:
    """Uniform in [lo, hi)."""
    return lambda seed, n: lo + (hi - lo) * uniform01(seed, n)


def magnitudes(seed: int, n: int, lo_exp: int, hi_exp: int) -> np.ndarray:
    """m * 2**e with m in [1, 2) and e a whole number in [lo_exp, hi_exp)."""
    m = 1.0 + uniform01(seed, n)
    raw = np.random.PCG64(seed + 1).random_raw(n)
    e = (raw % np.uint64(hi_exp - lo_exp)).astype(np.int64) + lo_exp
    return np.ldexp(m, e.astype(np.int32))


def signs(seed: int, n: int) -> np.ndarray:
    raw = np.random.PCG64(seed + 2).random_raw(n)
    return np.where((raw & np.uint64(1)) == 1, -1.0, 1.0)


def scaled(lo_exp: int, hi_exp: int, signed: bool = True) -> Maker:
    """Magnitudes spread evenly over the binary exponents [lo_exp, hi_exp), with random signs."""

    def make(seed: int, n: int) -> np.ndarray:
        m = magnitudes(seed, n, lo_exp, hi_exp)
        return m * signs(seed, n) if signed else m

    return make


def near_one(lo_exp: int, hi_exp: int) -> Maker:
    """+-(1 - m 2**e): values close to +-1 from inside."""
    return lambda seed, n: signs(seed, n) * (1.0 - magnitudes(seed, n, lo_exp, hi_exp))


def one_plus(lo_exp: int, hi_exp: int) -> Maker:
    """1 +- m 2**e: values close to 1 from both sides."""
    return lambda seed, n: 1.0 + magnitudes(seed, n, lo_exp, hi_exp) * signs(seed, n)


def inputs(seed: int, n: int, makers: list[Maker]) -> np.ndarray:
    """n inputs in equal parts from each maker, each part from its own seeds."""
    sizes = [n // len(makers)] * len(makers)
    sizes[-1] += n - sum(sizes)
    parts = zip(makers, sizes, strict=True)
    return np.concatenate([make(seed * 16 + 4 * i, size) for i, (make, size) in enumerate(parts)])


# Each function with Python's own, a seed, and the inputs over the range the bake uses it in.
UNARY: dict[
    str, tuple[Callable[[np.ndarray], np.ndarray], Callable[[float], float], int, list[Maker]]
] = {
    "sin": (im.sin, math.sin, 1, [flat(-100.0, 100.0), scaled(-30, 2)]),
    "cos": (im.cos, math.cos, 2, [flat(-100.0, 100.0), scaled(-30, 2)]),
    "tan": (im.tan, math.tan, 3, [flat(-2 * math.pi, 2 * math.pi), scaled(-30, 2)]),
    "atan": (im.atan, math.atan, 4, [flat(-4.0, 4.0), scaled(-40, 60)]),
    "asin": (im.asin, math.asin, 5, [flat(-1.0, 1.0), scaled(-40, -1), near_one(-50, -1)]),
    "exp": (im.exp, math.exp, 6, [flat(-700.0, 700.0), flat(-1.0, 1.0), scaled(-40, 0)]),
    "log": (im.log, math.log, 7, [scaled(-996, 996, False), flat(0.5, 2.0), one_plus(-40, -2)]),
    "sinh": (im.sinh, math.sinh, 8, [flat(-20.0, 20.0), flat(-2.0, 2.0), scaled(-40, 0)]),
    "cosh": (im.cosh, math.cosh, 9, [flat(-20.0, 20.0), flat(-2.0, 2.0), scaled(-40, 0)]),
    "tanh": (im.tanh, math.tanh, 10, [flat(-20.0, 20.0), flat(-2.0, 2.0), scaled(-40, 0)]),
    "asinh": (im.asinh, math.asinh, 11, [flat(-1e6, 1e6), flat(-4.0, 4.0), scaled(-40, 19)]),
    "atanh": (im.atanh, math.atanh, 12, [flat(-1.0, 1.0), scaled(-40, -3), near_one(-50, -2)]),
}
BINARY: dict[
    str,
    tuple[
        Callable[[np.ndarray, np.ndarray], np.ndarray],
        Callable[[float, float], float],
        int,
        list[Maker],
    ],
] = {
    "atan2": (im.atan2, math.atan2, 13, [flat(-1.0, 1.0), scaled(-20, 20)]),
    "norm": (im.norm, math.hypot, 14, [flat(-1e6, 1e6), scaled(-30, 30)]),
}
PINNED_OFFSET = 1000  # the pinned inputs come from other seeds than the compared ones


def unary_inputs(name: str, n: int, offset: int = 0) -> np.ndarray:
    _, _, seed, makers = UNARY[name]
    return inputs(seed + offset, n, makers)


def binary_inputs(name: str, n: int, offset: int = 0) -> tuple[np.ndarray, np.ndarray]:
    _, _, seed, makers = BINARY[name]
    return inputs(seed + offset, n, makers), inputs(seed + offset + 100, n, makers)


def worst_ulp(got: np.ndarray, want: list[float]) -> float:
    """The largest difference in units in the last place of Python's result; a result that is
    exactly 0 there must be exactly 0 here."""
    worst = 0.0
    for ours, theirs in zip(got.tolist(), want, strict=True):
        if theirs == 0.0:
            assert ours == 0.0
            continue
        worst = max(worst, abs(ours - theirs) / math.ulp(theirs))
    return worst


def bits_sha256(*arrays: np.ndarray) -> str:
    digest = hashlib.sha256()
    for a in arrays:
        digest.update(np.ascontiguousarray(a, dtype="<f8").tobytes())
    return digest.hexdigest()


@pytest.mark.parametrize("name", list(UNARY))
def test_close_to_the_systems_own(name: str) -> None:
    ours, theirs, _, _ = UNARY[name]
    x = unary_inputs(name, N_CLOSE)
    assert worst_ulp(ours(x), [theirs(v) for v in x.tolist()]) <= MAX_ULP


@pytest.mark.parametrize("name", list(BINARY))
def test_close_to_the_systems_own_two_arguments(name: str) -> None:
    ours, theirs, _, _ = BINARY[name]
    a, b = binary_inputs(name, N_CLOSE)
    want = [theirs(u, v) for u, v in zip(a.tolist(), b.tolist(), strict=True)]
    assert worst_ulp(ours(a, b), want) <= MAX_ULP


def test_exact_values_and_signed_zeros() -> None:
    for f in (im.sin, im.tan, im.atan, im.asin, im.sinh, im.tanh, im.asinh, im.atanh):
        for zero in (0.0, -0.0):
            got = f(zero)
            assert got == 0.0 and math.copysign(1.0, got) == math.copysign(1.0, zero)
    for f in (im.cos, im.exp, im.cosh):
        assert f(0.0) == 1.0 and f(-0.0) == 1.0
    assert im.log(1.0) == 0.0
    assert im.atan2(0.0, -0.0) == math.pi and im.atan2(-0.0, -0.0) == -math.pi
    assert im.atan2(1.0, 0.0) == math.pi / 2 and im.asin(1.0) == math.pi / 2
    assert im.atan(math.inf) == math.pi / 2 and im.atanh(1.0) == math.inf
    assert im.log(0.0) == -math.inf and math.isnan(im.log(-1.0)) and math.isnan(im.asin(1.5))
    assert im.norm(3.0, 4.0) == 5.0


def test_numbers_and_arrays_take_the_same_path() -> None:
    x = unary_inputs("sin", 12).reshape(3, 4)
    got = im.sin(x)
    assert isinstance(got, np.ndarray) and got.shape == (3, 4) and got.dtype == np.float64
    assert [im.sin(v) for v in x.ravel().tolist()] == got.ravel().tolist()
    assert type(im.sin(1)) is float and type(im.sin(0.5)) is float
    assert im.atan2(x, np.asarray(2.0)).shape == (3, 4)
    assert type(im.norm(3.0, 4.0)) is float


# The SHA-256 of the result bits ('<f8') of each function on N_PINNED seeded inputs, recorded
# once with this code on Windows (2026-11-25); the same on every system, or a function's last
# bits depend on it.
PINNED_INPUTS = "d596083aaaa6dff2b1bb9d1655e0f02fc5f26d023f66c8f0763c92984755eb9c"
PINNED = {
    "sin": "46f5d66e4dd38601dd2d380672388e1e9d185526dfcb9722f6a118c4b7dd6a8a",
    "cos": "9147bfdb1b39d34552285cdc7efc964a71d689f9922774ab6ecc7a2118a82141",
    "tan": "6e18d6dfeefc0c817a3157010e4d1b4602905416ab33d95217336007fdff722a",
    "atan": "7f3a0139d6ca8a82b141bff68e0a992b370a6e3ecc39ded779a7d9ffc18a9bdd",
    "asin": "feaa367cf17091f5842f2921b892703d2d2c7000b24577c2272c04e867d7d8e8",
    "exp": "1c7b087084cf83f6ad8192eb2c85df4c0d3482503fac58b987448297d2cbc73f",
    "log": "5590fa150648c1bb73164e0aace8ac8d67a65a36f381019a0452e1ba41f5083b",
    "sinh": "1af0672d6b254575f6fc2f5cbe610c48ca922ba01b3ca653894226ed97a5d488",
    "cosh": "73b10abd2f1a7c88b557316394345cb916efd8d867d24609e845558de7a04750",
    "tanh": "5c39e18d292e090d1be014f06e8064ff385a9a8ed9cc8de411e4e1aacb107706",
    "asinh": "441b11dd108edf410edddf759bef9d57002e8741da422fe2476fd82b57a0cdba",
    "atanh": "33340cb91357a74fe78784038eee6679b238cc4b13a8de02700447569a5c2fa7",
    "atan2": "78e9431ae7e4765c9119649685e6d08c0b67e5fe226647c7782f816ca8161f5b",
    "norm": "66cf67c6bf7dd1601ebc8d7f98e0535874d0ce1adcfe11fdea66cff089f181f7",
}


def pinned_results(name: str) -> np.ndarray:
    if name in UNARY:
        return UNARY[name][0](unary_inputs(name, N_PINNED, PINNED_OFFSET))
    a, b = binary_inputs(name, N_PINNED, PINNED_OFFSET)
    return BINARY[name][0](a, b)


def test_pinned_inputs() -> None:
    """The inputs themselves, so that a failure below can be told from a change of inputs."""
    arrays = [unary_inputs(name, N_PINNED, PINNED_OFFSET) for name in UNARY]
    for name in BINARY:
        arrays.extend(binary_inputs(name, N_PINNED, PINNED_OFFSET))
    assert bits_sha256(*arrays) == PINNED_INPUTS


@pytest.mark.parametrize("name", list(PINNED))
def test_pinned_bits(name: str) -> None:
    assert bits_sha256(pinned_results(name)) == PINNED[name]
