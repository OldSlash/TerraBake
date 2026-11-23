"""The tree placement rule of the format, in Python, to check the viewer's placement: the
bake does not place trees. Integers only, as the spec states it."""

from __future__ import annotations

from collections.abc import Sequence


def mix32(h: int) -> int:
    """The 32-bit finaliser of MurmurHash3."""
    h &= 0xFFFFFFFF
    h ^= h >> 16
    h = (h * 0x85EBCA6B) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0xC2B2AE35) & 0xFFFFFFFF
    h ^= h >> 16
    return h


def tree_candidate(i: int, j: int, spacing: int) -> tuple[int, int, float]:
    """The candidate of grid cell (i, j): position in units and size factor."""
    h = mix32(((i * 73856093) & 0xFFFFFFFF) ^ ((j * 19349663) & 0xFFFFFFFF))
    x = i * spacing + ((h & 0xFFFF) * spacing) // 65536
    y = j * spacing + ((h >> 16) * spacing) // 65536
    return x, y, 0.8 + 0.4 * (mix32(h) % 1024) / 1024


def inside(px: int, py: int, rings: Sequence[Sequence[tuple[int, int]]]) -> bool:
    """The even-odd rule over all rings, in integers."""
    odd = False
    for ring in rings:
        for k, (x1, y1) in enumerate(ring):
            x2, y2 = ring[(k + 1) % len(ring)]
            if (y1 > py) != (y2 > py):
                left = (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1)
                if (left < 0) if y2 > y1 else (left > 0):
                    odd = not odd
    return odd


def trees_in(
    rings: Sequence[Sequence[tuple[int, int]]], spacing: int
) -> list[tuple[int, int, float]]:
    """The trees of one forest polygon (outer ring and holes), in cell order."""
    xs = [x for ring in rings for x, _ in ring]
    ys = [y for ring in rings for _, y in ring]
    out = []
    for j in range(min(ys) // spacing, max(ys) // spacing + 1):
        for i in range(min(xs) // spacing, max(xs) // spacing + 1):
            x, y, size = tree_candidate(i, j, spacing)
            if min(xs) <= x <= max(xs) and min(ys) <= y <= max(ys) and inside(x, y, rings):
                out.append((x, y, size))
    return out
