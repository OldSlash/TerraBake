# Design: 35 line lengths in groups

## Context

`src/citybake/heights.py` at the tip of `lean-bake`: `set_heights` builds the graph, finds
crossings and humps, solves the node heights, then loops over every line. For every line
it calls `positions(given, coords, index)`, which calls `cumulative(given)`; for a moving
line it also calls `cumulative(line.coords)`, `_knees`, `insert_points` and `_profile`.
After the loop it checks every crossing's clearance with `_height_along`, which calls
`cumulative` for each of the crossing's two lines. `cumulative` is
`[0, cumsum(norm(diff(coords)))]` with the project's own `ieeemath.norm`.

Change 33 measured the cost (Kobe, without the tracer, upper bounds): `positions` with its
`cumulative` 0.99 s, the other `cumulative` calls about 0.18 s, of a 6.3 s segments layer.

## Goals / Non-Goals

**Goals:**

- The same floating-point results as today, bit for bit, so the same files.
- Fewer Python calls per line, in code that reads as plain array code.

**Non-Goals:**

- The loop over the moving lines: they are a minority, and their steps (knees, insertions,
  profiles) depend on each other.
- The graph's distances along a line (proposal, Out of scope).

## Decisions

### 1. Running lengths grouped by vertex count

`cumulative_many(coords, offsets)`: the step lengths are one `ieeemath.norm` over the flat
differences (element by element, the same bits as per line; the steps across two lines
are computed and not used). Lines of the same number of vertices n are summed together:
their steps form a table of one line per row and n - 1 columns, summed with `np.cumsum`
along the rows, and written after each line's first vertex, which stays 0.

A cumulative sum over the whole flat array minus each line's start would round differently
(measured on Tokyo's and Osaka's roads: two thirds of the values differ in their last bits,
by at most about 1e-8 m). `np.cumsum` along an axis adds one element after the other, as on
one line, so the rows give each line's sums of today; a test compares them bit for bit.

Change 33's design laid lines out in buckets of up to 2, 4, 8, ... vertices, padded with
zeros. Grouping by the exact count needs no padding and no mask; the loop runs once per
distinct count (hundreds in a chunk), not once per line.

### 2. Positions after the loop, for every line

The loop collects, per line, its written coordinates and the written index of each given
vertex. After it, `positions_many` takes the given lines and the written lines as flat
arrays with offsets: each given vertex gets its running length from `cumulative_many`;
each inserted vertex the position of the given vertex before it plus its distance from it.
The given vertex before is found with one `np.maximum.accumulate` over the written vertices
of all lines. It does not reach into the line before, because every line's first written
vertex is a given vertex: ramp ends and hump points are inserted only inside an edge,
farther than the knee tolerance from its ends (`insert_points`). The function checks it.

### 3. Lengths reused

The moving lines take `along` from one `cumulative_many` over the chunk's lines (after the
humps), sliced per line. The clearance check takes the written lines' running lengths
from one `cumulative_many` over them; `_height_along` takes the slice. `cumulative` stays
for `insert_points` and the hump placement, which work on one new line at a time.

## Risks / Trade-offs

- [A grouping that adds in another order would change bits.] → A test compares
  `cumulative_many` with `cumulative` bit for bit on random lines of 1 to 5 000 vertices
  on fixed seeds, and `positions_many` with today's `positions`; every set is compared with
  the reference by SHA-256.
- [The gain is small, about a tenth of a bake at most.] → The owner's decision: applied for
  the gain it gives, measured and recorded.
