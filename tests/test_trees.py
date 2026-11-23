"""The tree placement rule: the viewer and the Python implementation give the same trees."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from citymap import read_city
from tree_rule import inside, tree_candidate, trees_in

REPO = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")


def node(script: str) -> object:
    assert NODE is not None
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", script],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


@pytest.mark.skipif(NODE is None, reason="needs node")
def test_candidates_of_100_by_100_cells_agree() -> None:
    script = """
import { treeCandidate } from './viewer/green.js'
const out = []
for (let j = 0; j < 100; j++) for (let i = 0; i < 100; i++) {
  const c = treeCandidate(i, j, 200)
  out.push([c.x, c.y, c.size])
}
console.log(JSON.stringify(out))
"""
    viewer = node(script)
    python = [list(tree_candidate(i, j, 200)) for j in range(100) for i in range(100)]
    assert viewer == python


@pytest.mark.skipif(NODE is None, reason="needs node")
def test_trees_of_the_golden_forest_agree() -> None:
    script = """
import { readFile } from 'node:fs/promises'
import { readCity } from './viewer/reader.js'
import { placeTrees } from './viewer/green.js'
const data = await readFile('testdata/golden/green.city.parquet')
const city = await readCity(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
const layer = city.layers.find(l => l.name === 'green_areas')
const trees = placeTrees(layer, [0, 1, 2], city.header.tree_spacing)
console.log(JSON.stringify(trees.map(t => [t.x, t.y, t.size])))
"""
    viewer = node(script)
    city = read_city(REPO / "testdata" / "golden" / "green.city.parquet")
    layer = city.layers["green_areas"]
    rings = []
    for p in range(int(layer.part_offsets[0]), int(layer.part_offsets[1])):
        a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
        rings.append(list(zip(layer.x[a:b].tolist(), layer.y[a:b].tolist(), strict=True)))
    python = [list(t) for t in trees_in(rings, int(city.header["tree_spacing"]))]
    assert viewer == python
    assert len(python) > 50
    # none in the clearing (60 to 140 m)
    assert not [t for t in python if 600 < t[0] < 1400 and 600 < t[1] < 1400]


def test_even_odd_rule() -> None:
    square = [(0, 0), (10, 0), (10, 10), (0, 10)]
    hole = [(3, 3), (3, 7), (7, 7), (7, 3)]
    assert inside(1, 1, [square]) and not inside(5, 5, [square, hole])
    assert inside(5, 5, [square]) and not inside(11, 5, [square])
