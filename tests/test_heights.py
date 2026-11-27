"""Heights of road and rail vertices (`citybake.heights`) on small synthetic graphs: targets,
clearance at crossings, decks and their approaches, portals, open approaches, junctions,
grades, inserted ramp ends, and the settings."""

from __future__ import annotations

import random

import numpy as np
import pytest

from citybake import ieeemath
from citybake.errors import CitybakeError
from citybake.heights import (
    HeightLine,
    HeightResult,
    cumulative,
    cumulative_many,
    insert_points,
    is_one_way,
    positions_many,
    set_heights,
)
from citybake.settings import BakeSettings, HeightSettings

S = HeightSettings()
BRIDGE, TUNNEL, ORDER, INDOOR = 1, 2, 3, 5


def line(
    points: list[tuple[float, float]],
    spans: list[tuple[int, int, int, int]] | None = None,
    connectors: list[tuple[str, float]] | None = None,
    grade: float = S.grade_trunk_primary,
    thickness: float = S.deck_thickness_m,
    clearance: float = S.clearance_road_m,
) -> HeightLine:
    return HeightLine(
        np.array(points, dtype=np.float64),
        list(spans or []),
        grade,
        thickness,
        clearance,
        list(connectors or []),
    )


def straight(x0: float, x1: float, step: float = 10.0, y: float = 0.0) -> list[tuple[float, float]]:
    xs = np.arange(x0, x1 + step / 2, step)
    return [(float(x), y) for x in xs]


def z_at(result: HeightResult, i: int, x: float) -> float:
    xs = result.coords[i][:, 0]
    return float(np.interp(x, xs, result.z[i]))


def max_grade(result: HeightResult, i: int) -> float:
    along = cumulative(result.coords[i])
    dz = np.abs(np.diff(result.z[i]))
    run = np.diff(along)
    return float(np.max(np.where(run > 0, dz / np.where(run > 0, run, 1), 0))) if len(run) else 0.0


# ------------------------------------------------------------------------------- targets


def test_road_on_the_ground() -> None:
    result = set_heights([line(straight(0, 100))], S)
    assert np.all(result.z[0] == 0)


def test_level_2_deck() -> None:
    # a bridge with order 2 over its whole length, crossing nothing
    result = set_heights([line(straight(0, 100), [(BRIDGE, 0, 0, 10), (ORDER, 2, 0, 10)])], S)
    assert np.allclose(result.z[0], 13.0)


def test_bridge_without_a_level() -> None:
    result = set_heights([line(straight(0, 40), [(BRIDGE, 0, 0, 4)], grade=S.grade_light)], S)
    assert np.allclose(result.z[0], 3.0)


def test_indoor_below_level_0_is_a_tunnel() -> None:
    passage = line(straight(0, 100), [(INDOOR, 0, 0, 10), (ORDER, -1, 0, 10)], grade=S.grade_light)
    result = set_heights([passage], S)
    assert np.allclose(result.z[0], -S.tunnel_depth_per_level_m)


# ----------------------------------------------------------------------------- crossings


def test_road_over_rail() -> None:
    road = line([(0, 50), (100, 50)], [(BRIDGE, 0, 0, 1), (ORDER, 1, 0, 1)])
    rail = line([(50, 0), (50, 100)], clearance=S.clearance_rail_m, grade=S.grade_rail)
    result = set_heights([road, rail], S)
    assert z_at(result, 0, 50) == pytest.approx(S.clearance_rail_m + S.deck_thickness_m)
    assert result.counts["decks raised"] == 1
    assert result.counts["clearances short"] == 0


def test_three_levels_stacked() -> None:
    rail = line([(500, 0), (500, 1000)], clearance=S.clearance_rail_m, grade=S.grade_rail)
    decks = [
        line([(0, 500 + k), (1000, 500 - k)], [(BRIDGE, 0, 0, 1), (ORDER, level, 0, 1)])
        for k, level in ((-300, 1), (0, 2), (300, 3))
    ]
    result = set_heights([rail, *decks], S)
    heights = [z_at(result, i, 500) for i in (1, 2, 3)]
    assert heights[0] == pytest.approx(7.5)  # over rail
    assert heights[1] == pytest.approx(7.5 + 6.5)  # over the level-1 road deck
    assert heights[2] == pytest.approx(14.0 + 6.5)
    assert result.counts["decks raised"] == 3
    assert result.counts["crossings checked"] == 6


def test_long_viaduct_over_one_railway() -> None:
    """Scenario: Long viaduct over one railway: a hump, not the whole deck."""
    viaduct = line(
        straight(-2500, 2500, 100.0),
        [(BRIDGE, 0, 0, 50), (ORDER, 1, 0, 50)],
        grade=S.grade_motorway,
    )
    rail = line([(50, -100), (50, 100)], clearance=S.clearance_rail_m, grade=S.grade_rail)
    result = set_heights([viaduct, rail], S)
    assert z_at(result, 0, 50) == pytest.approx(7.5)
    assert z_at(result, 0, 60) == pytest.approx(7.0)
    assert z_at(result, 0, 40) == pytest.approx(7.0)
    for x in (-2500, -1000, 0, 30, 70, 100, 2500):
        assert z_at(result, 0, x) == pytest.approx(6.5), x
    assert max_grade(result, 0) == pytest.approx(S.grade_motorway)
    assert result.counts["decks raised"] == 1
    assert result.counts["crossing vertices inserted"] == 1
    assert result.counts["clearances short"] == 0


def test_hump_on_a_footbridge() -> None:
    """Scenario: Hump on a footbridge: a footway deck holds its height, the hump included."""
    bridge = line(
        straight(-50, 50),
        [(BRIDGE, 0, 0, 10), (ORDER, 1, 0, 10)],
        grade=S.grade_light,
        thickness=S.light_deck_thickness_m,
        clearance=S.clearance_light_m,
    )
    rail = line([(5, -30), (5, 30)], clearance=S.clearance_rail_m, grade=S.grade_rail)
    result = set_heights([bridge, rail], S)
    need = S.clearance_rail_m + S.light_deck_thickness_m  # 6.6 m
    assert z_at(result, 0, 5) == pytest.approx(need)
    assert z_at(result, 0, 5.5) == pytest.approx(need - 0.5 * S.grade_light)
    for x in (-50, 0, 3.75, 6.25, 10, 50):
        assert z_at(result, 0, x) == pytest.approx(6.5), x
    assert max_grade(result, 0) == pytest.approx(S.grade_light)
    assert result.counts["clearances short"] == 0


def test_network_beyond_the_reach() -> None:
    """Scenario: Network beyond the reach: lines farther than twice the reach from every
    vertex of a ramp do not change it, not even through one long viaduct."""
    viaduct = line(
        straight(0, 10000, 100.0),
        [(BRIDGE, 0, 0, 100), (ORDER, 1, 0, 100)],
        connectors=[("c-start", 0.0), ("c-end", 1.0)],
        grade=S.grade_motorway,
    )
    ramp = line(straight(-300, 0), connectors=[("c-ramp", 0.0), ("c-start", 1.0)])
    far = [
        # a railway under the viaduct 8 km from the ramp
        line([(8000, -100), (8000, 100)], clearance=S.clearance_rail_m, grade=S.grade_rail),
        # a tunnel from the viaduct's end: its portal pulls the far end down
        line(
            straight(10000, 11000),
            [(TUNNEL, 0, 0, 100), (ORDER, -2, 0, 100)],
            connectors=[("c-end", 0.0)],
        ),
        # a deck crossing the viaduct 4 km from the ramp
        line(
            [(4000, -200), (4000, 200)],
            [(BRIDGE, 0, 0, 1), (ORDER, 2, 0, 1)],
            grade=S.grade_motorway,
        ),
    ]
    near_only = set_heights([ramp, viaduct], S)
    with_far = set_heights([ramp, viaduct, *far], S)
    for x, y in far[0].coords.tolist() + far[1].coords.tolist() + far[2].coords.tolist():
        assert min(np.hypot(x - ramp.coords[:, 0], y - ramp.coords[:, 1])) > 2 * S.reach_m
    assert np.array_equal(near_only.coords[0], with_far.coords[0])
    assert np.array_equal(near_only.z[0], with_far.z[0])
    assert z_at(with_far, 1, 8000) == pytest.approx(7.5)  # the hump is there


def test_margin_below_twice_the_reach() -> None:
    """Scenario: Margin below twice the reach."""
    with pytest.raises(CitybakeError, match=r"margin_m \(3000 m\).*reach_m \(1600 m\)"):
        BakeSettings.from_mapping(
            {
                "tolerance_m": {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0},
                "heights": {"reach_m": 1600.0},
                "tiles": {"margin_m": 3000.0},
            }
        )
    settings = BakeSettings.from_mapping(
        {
            "tolerance_m": {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0},
            "heights": {"reach_m": 1500.0},
        }
    )
    assert settings.heights.allowance_m == pytest.approx(1500.0 * S.grade_rail)


# ------------------------------------------------------------------------ decks and ramps


def approach_and_deck(
    approach_length: float, grade: float, junction_at: float | None = None
) -> list[HeightLine]:
    """A road along x from -approach_length to 0, joined end to end at 0 to a level-1 bridge
    from 0 to 300; with `junction_at`, a side road meets the approach there."""
    lines = [
        line(
            straight(-approach_length, 0),
            connectors=[("c-west", 0.0), ("c-deck", 1.0)],
            grade=grade,
        ),
        line(
            straight(0, 300),
            [(BRIDGE, 0, 0, 30), (ORDER, 1, 0, 30)],
            connectors=[("c-deck", 0.0), ("c-east", 1.0)],
            grade=grade,
        ),
    ]
    if junction_at is not None:
        at = (junction_at + approach_length) / approach_length
        lines[0].connectors.append(("c-side", at))
        lines.append(line([(junction_at, 0), (junction_at, -80)], connectors=[("c-side", 0.0)]))
        lines.append(line([(junction_at, 0), (junction_at, 80)], connectors=[("c-side", 0.0)]))
    return lines


def test_ramp_on_the_approach() -> None:
    result = set_heights(approach_and_deck(200, S.grade_trunk_primary), S)
    assert np.allclose(result.z[1], 6.5)  # the deck is flat over its span
    need = 6.5 / S.grade_trunk_primary
    assert z_at(result, 0, -need - 1) == pytest.approx(0, abs=1e-6) and z_at(
        result, 0, -need / 2
    ) == pytest.approx(3.25)
    assert max_grade(result, 0) <= S.grade_trunk_primary + 1e-9


def test_long_ramp() -> None:
    result = set_heights(approach_and_deck(300, S.grade_motorway), S)
    # the ramp is 6.5 m at 5 %: 130 m long
    assert z_at(result, 0, -130) == pytest.approx(0, abs=1e-6)
    assert z_at(result, 0, -129) > 0
    assert max_grade(result, 0) <= S.grade_motorway + 1e-9


def test_ramp_over_two_segments() -> None:
    g = S.grade_motorway
    lines = [
        line(straight(-260, -60), connectors=[("a", 0.0), ("b", 1.0)], grade=g),
        line(straight(-60, 0), connectors=[("b", 0.0), ("c", 1.0)], grade=g),
        line(
            straight(0, 300),
            [(BRIDGE, 0, 0, 30), (ORDER, 1, 0, 30)],
            connectors=[("c", 0.0)],
            grade=g,
        ),
    ]
    result = set_heights(lines, S)
    # the ramp is 130 m long: all of the 60 m segment and 70 m of the 200 m one
    assert z_at(result, 0, -130) == pytest.approx(0, abs=1e-9)
    assert z_at(result, 0, -60) == pytest.approx(6.5 - 60 * g)
    assert z_at(result, 1, -60) == pytest.approx(6.5 - 60 * g)
    assert max(max_grade(result, 0), max_grade(result, 1)) <= g + 1e-9


def test_junction_stops_a_ramp_and_the_deck_comes_down() -> None:
    # a side road meets the approach 40 m before the deck; the approach is on the ground
    # there, and the deck comes down within its end to meet it at the grade
    g = S.grade_motorway
    result = set_heights(approach_and_deck(200, g, junction_at=-40), S)
    assert z_at(result, 0, -40) == pytest.approx(0, abs=1e-6)
    assert z_at(result, 1, 0) == pytest.approx(40 * g)
    assert z_at(result, 1, 300) == pytest.approx(6.5)
    assert max(max_grade(result, 0), max_grade(result, 1)) <= g + 1e-9
    assert result.counts["nodes where a ramp did not fit"] == 0


def test_deck_into_a_tunnel() -> None:
    g = S.grade_motorway
    spans = [(BRIDGE, 0, 0, 40), (ORDER, 1, 0, 40), (TUNNEL, 0, 40, 80), (ORDER, -1, 40, 80)]
    result = set_heights([line(straight(0, 800), spans, grade=g)], S)
    assert z_at(result, 0, 400) == pytest.approx(-S.portal_depth_m)  # the portal
    assert z_at(result, 0, 100) == pytest.approx(6.5)  # the deck before its descent
    assert z_at(result, 0, 400 - 6.5 / g) == pytest.approx(0, abs=1e-6)
    visible = result.coords[0][:, 0] <= 400
    along = cumulative(result.coords[0])[visible]
    grades = np.abs(np.diff(result.z[0][visible])) / np.diff(along)
    assert grades.max() <= g + 1e-9


def test_underpass() -> None:
    lines = [
        line(straight(-100, 0), connectors=[("w", 0.0), ("a", 1.0)]),
        line(straight(0, 300), [(ORDER, -1, 0, 30)], connectors=[("a", 0.0), ("b", 1.0)]),
        line(straight(300, 400), connectors=[("b", 0.0), ("e", 1.0)]),
    ]
    result = set_heights(lines, S)
    assert z_at(result, 1, 0) == pytest.approx(0, abs=1e-6)
    assert z_at(result, 1, 300) == pytest.approx(0, abs=1e-6)
    assert z_at(result, 1, 150) == pytest.approx(-S.open_depth_per_level_m)
    assert max_grade(result, 1) <= S.grade_trunk_primary + 1e-9


def test_deck_ending_at_a_street_junction_comes_down_to_it() -> None:
    lines = [
        line(straight(0, 300), [(BRIDGE, 0, 0, 30)], connectors=[("j", 1.0)], grade=S.grade_road),
        line([(300, 0), (400, 0)], connectors=[("j", 0.0)], grade=S.grade_road),
        line([(300, 0), (300, 100)], connectors=[("j", 0.0)], grade=S.grade_road),
    ]
    result = set_heights(lines, S)
    assert z_at(result, 0, 300) == pytest.approx(0, abs=1e-6)
    assert z_at(result, 0, 300 - S.low_bridge_m / S.grade_road) == pytest.approx(S.low_bridge_m)
    assert np.all(result.z[1] == 0) and np.all(result.z[2] == 0)


def walkway(
    points: list[tuple[float, float]],
    spans: list[tuple[int, int, int, int]] | None = None,
    connectors: list[tuple[str, float]] | None = None,
    steps: bool = False,
) -> HeightLine:
    """A footway, or with `steps` a flight of steps."""
    return HeightLine(
        np.array(points, dtype=np.float64),
        list(spans or []),
        S.grade_steps if steps else S.grade_light,
        S.light_deck_thickness_m,
        S.clearance_light_m,
        list(connectors or []),
        steps,
    )


def footbridge(x1: float = 30, connectors: list[tuple[str, float]] | None = None) -> HeightLine:
    """A level-1 footbridge from x 0 to `x1` along y 0, a vertex every 10 m."""
    n = int(x1 // 10)
    return walkway(straight(0, x1), [(BRIDGE, 0, 0, n), (ORDER, 1, 0, n)], connectors)


def test_a_footway_deck_holds_its_height_and_a_footway_end_slopes_in_one_edge() -> None:
    lines = [
        footbridge(connectors=[("f", 1.0)]),
        walkway(straight(30, 60), connectors=[("f", 0.0)]),
    ]
    result = set_heights(lines, S)
    assert np.allclose(result.z[0], 6.5)
    # the footway's end at the deck holds the deck's height, the rest stays on the ground
    assert result.z[1].tolist() == pytest.approx([6.5, 0.0, 0.0, 0.0])


def test_footbridge_with_stairs() -> None:
    lines = [
        footbridge(connectors=[("f", 1.0)]),
        walkway(
            straight(30, 50),
            [(BRIDGE, 0, 0, 2), (ORDER, 1, 0, 2)],
            connectors=[("f", 0.0), ("s", 1.0)],
            steps=True,
        ),
        walkway([(50, -20), (50, 0), (50, 20)], connectors=[("s", 0.5)]),
    ]
    result = set_heights(lines, S)
    assert np.allclose(result.z[0], 6.5)
    # the steps go down at their grade from the deck to the sidewalk
    assert z_at(result, 1, 30) == pytest.approx(6.5)
    assert z_at(result, 1, 50) == pytest.approx(0, abs=1e-6)
    assert z_at(result, 1, 40) == pytest.approx(10 * S.grade_steps)
    assert np.all(result.z[2] == 0)


def test_footbridge_ending_inside_a_sidewalk() -> None:
    lines = [
        footbridge(connectors=[("e", 1.0)]),
        walkway([(30, -20), (30, 0), (30, 20)], connectors=[("e", 0.5)]),
    ]
    result = set_heights(lines, S)
    assert result.z[0].tolist() == pytest.approx([6.5, 6.5, 6.5, 0.0])
    assert np.all(result.z[1] == 0)


@pytest.mark.parametrize("other", ["road", "tunnel"])
def test_footbridge_over_a_shared_vertex(other: str) -> None:
    if other == "road":
        meeting = line([(30, -50), (30, 0)], connectors=[("v", 1.0)], grade=S.grade_road)
    else:
        meeting = line(
            [(30, 0), (30, 50), (30, 100)],
            [(TUNNEL, 0, 0, 2), (ORDER, -1, 0, 2)],
            connectors=[("v", 0.0)],
        )
    result = set_heights([footbridge(60, connectors=[("v", 0.5)]), meeting], S)
    assert np.allclose(result.z[0], 6.5)


def test_sidewalks_stay_on_the_ground() -> None:
    lines = [
        footbridge(connectors=[("e", 1.0)]),
        walkway(straight(30, 70), connectors=[("e", 0.0), ("j", 1.0)]),
        walkway([(70, 0), (70, 40)], connectors=[("j", 0.0)]),
        walkway([(70, 0), (110, 0)], connectors=[("j", 0.0)]),
    ]
    result = set_heights(lines, S)
    assert result.z[1].tolist() == pytest.approx([6.5, 0, 0, 0, 0])
    assert np.all(result.z[2] == 0) and np.all(result.z[3] == 0)


def test_passage_through_a_gate() -> None:
    lines = [
        walkway(straight(0, 30), connectors=[("a", 1.0)]),
        walkway(straight(30, 50), [(TUNNEL, 0, 0, 2)], connectors=[("a", 0.0), ("b", 1.0)]),
        walkway(straight(50, 80), connectors=[("b", 0.0)]),
    ]
    result = set_heights(lines, S)
    assert all(np.all(z == 0) for z in result.z)


def test_a_tunnel_below_level_0_still_has_its_portal() -> None:
    spans = [(TUNNEL, 0, 3, 6), (ORDER, -1, 3, 6)]
    result = set_heights([line(straight(0, 600, step=100), spans, grade=S.grade_road)], S)
    assert z_at(result, 0, 300) == pytest.approx(-S.portal_depth_m)


def test_a_ramp_joining_a_viaduct_does_not_pull_it_down() -> None:
    g = S.grade_motorway
    lines = [
        line(
            straight(0, 400),
            [(BRIDGE, 0, 0, 40), (ORDER, 1, 0, 40)],
            connectors=[("m", 0.5)],
            grade=g,
        ),
        # an on-ramp on the ground, joining the viaduct at its middle, 30 m from a junction
        line([(200, 30), (200, 0)], connectors=[("j", 0.0), ("m", 1.0)], grade=g),
        line([(150, 30), (250, 30)], connectors=[("j", 0.5)]),
    ]
    result = set_heights(lines, S)
    assert np.allclose(result.z[0], 6.5)
    assert result.counts["nodes where a ramp did not fit"] == 0 or max_grade(result, 1) > g


# ---------------------------------------------------------------------- ramp ends, random


def test_ramp_end_is_inserted_on_a_long_edge() -> None:
    lines = [
        line([(-500, 0), (0, 0)], connectors=[("a", 1.0)]),
        line([(0, 0), (300, 0)], [(BRIDGE, 0, 0, 1), (ORDER, 1, 0, 1)], connectors=[("a", 0.0)]),
    ]
    result = set_heights(lines, S)
    xs = result.coords[0][:, 0].round(6).tolist()
    start = -6.5 / S.grade_trunk_primary
    assert xs == [-500, round(start, 6), 0]
    assert result.counts["ramp ends inserted"] == 1
    assert result.new_index[0].tolist() == [0, 2]


@pytest.mark.parametrize("seed", range(20))
def test_no_ramp_on_a_free_line_is_steeper_than_its_grade(seed: int) -> None:
    rng = random.Random(seed)
    n = rng.randint(4, 30)
    xs = np.cumsum([0.0] + [rng.uniform(3, 120) for _ in range(n - 1)])
    points = [(float(x), rng.uniform(-1, 1)) for x in xs]
    a = rng.randint(0, n - 2)
    b = rng.randint(a + 1, n - 1)
    spans = [(BRIDGE, 0, a, b), (ORDER, rng.randint(0, 3), a, b)]
    result = set_heights([line(points, spans)], S)
    assert max_grade(result, 0) <= S.grade_trunk_primary + 1e-9
    assert result.counts["nodes where a ramp did not fit"] == 0


# ------------------------------------------------------- lengths and positions of many lines


def positions_per_line(given: np.ndarray, coords: np.ndarray, index: np.ndarray) -> np.ndarray:
    """The positions of one line as the bake computed them line by line before change 35."""
    along = cumulative(given)
    out = np.zeros(len(coords), dtype=np.float64)
    if len(coords) == 0:
        return out
    out[index] = along
    image = np.full(len(coords), -1, dtype=np.int64)
    image[index] = index
    before = np.maximum.accumulate(image)
    inserted = np.flatnonzero(image < 0)
    if len(inserted):
        base = before[inserted]
        dx = coords[inserted, 0] - coords[base, 0]
        dy = coords[inserted, 1] - coords[base, 1]
        out[inserted] = out[base] + ieeemath.norm(dx, dy)
    return out


def random_lines(seed: int) -> list[np.ndarray]:
    """Lines of 1 to 5 000 vertices, most of them short, in metres off any grid."""
    rng = np.random.default_rng(seed)
    sizes = np.concatenate([rng.integers(1, 12, 300), rng.integers(12, 200, 30), [5000, 2, 1]])
    rng.shuffle(sizes)
    lines: list[np.ndarray] = []
    for n in sizes.tolist():
        start = rng.uniform(-7000.0, 7000.0, 2)
        steps = rng.normal(0.0, 40.0, (n - 1, 2))
        lines.append(np.vstack([start, start + np.cumsum(steps, axis=0)]))
    return lines


def flat(lines: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    offsets = np.concatenate([[0], np.cumsum([len(x) for x in lines])]).astype(np.int64)
    return np.concatenate(lines), offsets


def bits(values: np.ndarray) -> list[int]:
    return np.ascontiguousarray(values, dtype=np.float64).view(np.uint64).tolist()


@pytest.mark.parametrize("seed", range(5))
def test_cumulative_many_has_the_bits_of_cumulative(seed: int) -> None:
    lines = random_lines(seed)
    coords, offsets = flat(lines)
    many = cumulative_many(coords, offsets)
    for i, x in enumerate(lines):
        assert bits(many[offsets[i] : offsets[i + 1]]) == bits(cumulative(x))
    # one running sum over all lines minus each line's start rounds otherwise, so this test
    # tells the two apart
    running = np.concatenate([[0.0], np.cumsum(ieeemath.norm(*np.diff(coords, axis=0).T))])
    naive = running - np.repeat(running[offsets[:-1]], np.diff(offsets))
    assert bits(naive) != bits(many)


@pytest.mark.parametrize("seed", range(5))
def test_positions_many_has_the_bits_of_each_line(seed: int) -> None:
    rng = np.random.default_rng(100 + seed)
    given = random_lines(seed)
    written: list[np.ndarray] = []
    index: list[np.ndarray] = []
    for x in given:
        wanted = rng.uniform(0.0, cumulative(x)[-1], rng.integers(0, 4)) if len(x) > 1 else []
        new, new_index = insert_points(x, list(wanted))
        written.append(new)
        index.append(new_index)
    given_flat, given_offsets = flat(given)
    written_flat, written_offsets = flat(written)
    flat_index = np.concatenate(index) + np.repeat(written_offsets[:-1], np.diff(given_offsets))
    many = positions_many(given_flat, given_offsets, written_flat, written_offsets, flat_index)
    assert len(written_flat) > len(given_flat)  # vertices were inserted
    for i in range(len(given)):
        expected = positions_per_line(given[i], written[i], index[i])
        assert bits(many[written_offsets[i] : written_offsets[i + 1]]) == bits(expected)


def test_positions_many_refuses_a_line_that_starts_with_an_inserted_vertex() -> None:
    given = np.array([[0.0, 0.0], [10.0, 0.0]])
    written = np.array([[1.0, 0.0], [0.0, 0.0], [10.0, 0.0]])
    with pytest.raises(ValueError, match="first"):
        positions_many(given, np.array([0, 2]), written, np.array([0, 3]), np.array([1, 2]))


# ------------------------------------------------------------------------------- settings


def test_height_per_level_changed() -> None:
    settings = BakeSettings.from_mapping(
        {
            "tolerance_m": {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0},
            "heights": {"height_per_level_m": 7.0},
        }
    )
    result = set_heights(
        [line(straight(0, 100), [(BRIDGE, 0, 0, 10), (ORDER, 1, 0, 10)])], settings.heights
    )
    assert np.allclose(result.z[0], 7.0)
    assert settings.as_dict()["heights"]["height_per_level_m"] == 7.0


@pytest.mark.parametrize(
    "table",
    [
        {"clearance_road_m": -1.0},
        {"grade_motorway": 0.0},
        {"no_such_key": 1.0},
        {"low_bridge_m": "3"},
    ],
)
def test_bad_height_settings_are_refused(table: dict[str, object]) -> None:
    with pytest.raises(CitybakeError, match="heights"):
        BakeSettings.from_mapping(
            {
                "tolerance_m": {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0},
                "heights": table,
            }
        )


# -------------------------------------------------------------------------------- one-way


def test_one_way_needs_an_unconditional_backward_restriction() -> None:
    backward = '[{"access_type": "denied", "when": {"heading": "backward"}, "between": null}]'
    bicycles = (
        '[{"access_type": "denied", "when": {"heading": "backward", "mode": ["bicycle"]},'
        ' "between": null}]'
    )
    assert is_one_way(backward)
    assert not is_one_way(bicycles)
    assert not is_one_way(None)
    assert not is_one_way("not json")


# ---------------------------------------------------------------- connectors handed on


def connector_vertices(result: HeightResult, i: int) -> dict[str, tuple[float, float]]:
    """Each connector of line i at the coordinates of the vertex it was given."""
    return {
        cid: (float(result.coords[i][v, 0]), float(result.coords[i][v, 1]))
        for cid, v, _ in result.connectors[i]
    }


def test_connectors_on_the_vertices_the_graph_joined() -> None:
    road = line(straight(0, 100), connectors=[("a", 0.0), ("m", 0.5), ("b", 1.0)])
    side = line([(50, 0), (50, 80)], connectors=[("m", 0.0), ("s", 1.0)])
    result = set_heights([road, side], S)
    assert [(c, v) for c, v, _ in result.connectors[0]] == [("a", 0), ("m", 5), ("b", 10)]
    assert [(c, v) for c, v, _ in result.connectors[1]] == [("m", 0), ("s", 1)]
    assert connector_vertices(result, 0)["m"] == connector_vertices(result, 1)["m"] == (50, 0)
    assert all(off < 1e-9 for i in (0, 1) for *_, off in result.connectors[i])


def test_connector_kept_through_a_hump() -> None:
    viaduct = line(
        straight(-2500, 2500, 100.0),
        [(BRIDGE, 0, 0, 50), (ORDER, 1, 0, 50)],
        connectors=[("w", 0.0), ("mid", 0.5), ("e", 1.0)],
        grade=S.grade_motorway,
    )
    rail = line([(50, -100), (50, 100)], clearance=S.clearance_rail_m, grade=S.grade_rail)
    result = set_heights([viaduct, rail], S)
    assert result.counts["crossing vertices inserted"] == 1
    found = connector_vertices(result, 0)
    assert found == {"w": (-2500, 0), "mid": (0, 0), "e": (2500, 0)}
    last = len(result.coords[0]) - 1
    assert [v for c, v, _ in result.connectors[0] if c == "e"] == [last]


def test_connector_kept_through_an_inserted_ramp_end() -> None:
    lines = approach_and_deck(200, S.grade_trunk_primary)
    lines[0].connectors.append(("c-mid", 0.9))  # a node of this line alone, at x = -20
    result = set_heights(lines, S)
    assert len(result.coords[0]) == len(lines[0].coords) + 1  # the ramp end near -108 m
    found = connector_vertices(result, 0)
    assert found["c-mid"] == (-20, 0) and found["c-deck"] == (0, 0)
    mid = next(v for c, v, _ in result.connectors[0] if c == "c-mid")
    assert mid == 19  # vertex 18 of the given line, after the ramp end before it
    assert result.z[0][mid] == pytest.approx(z_at(result, 0, -20))
