"""The lattice of `[heights] reach_m` in the simplification of segments: both vertices of every
edge crossing a lattice line are kept, so that what the simplifier keeps in one cell does not
depend on vertices kept for heights far away, and two chunks beside a border, whose heights
agree only near their tiles, simplify a line alike there."""

from __future__ import annotations

import numpy as np

from citybake.layers.segments import (
    _lattice_crossings,  # pyright: ignore[reportPrivateUsage]
    _simplify_keep,  # pyright: ignore[reportPrivateUsage]
)


def test_vertices_of_crossing_edges_marked() -> None:
    coords = np.array([[100.0, 10.0], [1300.0, 20.0], [1500.0, 30.0], [1600.0, 40.0]])
    offsets = np.array([0, 4])
    assert _lattice_crossings(coords, offsets, 1400.0).tolist() == [False, True, True, False]


def test_no_mark_inside_one_cell_or_between_parts() -> None:
    coords = np.array([[100.0, 10.0], [900.0, 20.0], [1500.0, 10.0], [1600.0, 20.0]])
    offsets = np.array([0, 2, 4])  # two parts, each within one cell
    assert not _lattice_crossings(coords, offsets, 1400.0).any()
    assert not _lattice_crossings(coords, offsets, 0.0).any()


def test_negative_coordinates_use_floor() -> None:
    coords = np.array([[-100.0, 0.0], [100.0, 0.0]])
    assert _lattice_crossings(coords, np.array([0, 2]), 1400.0).tolist() == [True, True]


def test_kept_vertices_near_a_border_do_not_depend_on_far_ones() -> None:
    """A wavy line 6 km long: a vertex protected 4 km away (a slope change one chunk sees and
    the other does not) changes what the simplifier keeps near x = 0 without the lattice,
    and nothing within the first cells with it."""
    x = np.linspace(-1000.0, 5000.0, 601)
    y = 3.0 * np.sin(x / 37.0) + 0.002 * (x + 1000.0)
    coords = np.column_stack([x, y])
    offsets = np.array([0, len(coords)])
    ends = np.zeros(len(coords), dtype=bool)
    ends[[0, -1]] = True
    far = ends.copy()
    far[np.searchsorted(x, 4000.0)] = True
    near = np.abs(x) <= 1400.0
    lattice = _lattice_crossings(coords, offsets, 1400.0)
    with_lattice = _simplify_keep(coords, offsets, ends | lattice, 1.0)
    with_lattice_far = _simplify_keep(coords, offsets, far | lattice, 1.0)
    assert (with_lattice[near] == with_lattice_far[near]).all()
    without = _simplify_keep(coords, offsets, ends, 1.0)
    without_far = _simplify_keep(coords, offsets, far, 1.0)
    assert not (without[near] == without_far[near]).all()
