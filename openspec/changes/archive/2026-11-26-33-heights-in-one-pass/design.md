# Design: 33 heights in one pass

## Context

Read at `161615b` in `src/citybake/heights.py`: `set_heights` builds the graph, finds
crossings and humps, solves the node heights, then loops over every line. For every line
it calls `positions(given, coords, index)`, which calls `cumulative(given)`; for moving
lines it also calls `cumulative`, `_knees`, `insert_points` and `_profile`. After the loop
it checks every crossing's clearance with `_height_along`, which calls `cumulative` again
for each line of the crossing. `cumulative` is `[0, cumsum(norm(diff(coords)))]` with the
project's own `ieeemath.norm`.

## Goals / Non-Goals

**Goals:**

- The same floating-point results as today, bit for bit.
- Fewer Python calls per line.

**Non-Goals:**

- Moving the loop over moving lines into arrays: they are a minority and their steps
  (knees, insertions, profiles) depend on each other.

## Decisions

### 1. Running lengths per line, in the order of today

The step lengths of all lines are one `ieeemath.norm` call over the flat coordinate
differences (element by element, the same bits as per line). The running sums must be
each line's own sequential sums: a cumulative sum over the whole flat array, minus each
line's start, would round differently. So lines are grouped by their number of vertices
into buckets (lengths up to 2, 4, 8, … vertices), each bucket laid out as a 2-D array, one
line per row padded with zeros at its end, and summed with `np.add.accumulate` along the
rows. `accumulate` adds strictly one element after the other, as `np.cumsum` on one line
does today, and padding after a line's last vertex does not touch its sums. Buckets keep
the padding under half of each row.

Read to decide: NumPy's documentation and source of `add.accumulate` (sequential, unlike
`np.sum`, which sums pairwise); a test compares the bucketed sums with today's
`cumulative` bit for bit on random lines with fixed seeds.

### 2. Positions of all lines at once

`positions` maps each vertex to its given vertex's running length or, for an inserted
vertex, to the previous given vertex's length plus the distance to it. With line offsets
the image array, the running maximum (`np.maximum.accumulate`, exact on integers) and the
distances work on the flat arrays: every line's first vertex is a given vertex, so the
running maximum never reaches into the line before. The values are the same additions of
the same numbers.

### 3. The crossing check reuses the lengths

`_height_along` takes the running lengths of decision 1 (for moving lines, of their new
coordinates) instead of recomputing them; `np.interp` gets the same arrays.

### Noted while reading (not changed here)

`_graph` computes each vertex's distance along its line as the chunk-wide running sum
minus the sum at the line's first vertex (`along = running - running[offsets[:-1]][line_of]`).
That value's last bits depend on the lengths of the lines before it in the chunk, so a
line's `along` can differ between two chunks that hold it. "Tiles do not depend on the
chunks or the raw order" is tested on a synthetic area (chunks of 2 and 8 tiles) and passes;
real areas have not been checked with other chunk sizes. Change 34 measures chunk sizes on
real areas and finds out whether this shows in any tile; fixing it would change bytes and
is the owner's decision.

## Risks / Trade-offs

- [Buckets cost memory: a chunk's lines laid out in 2-D.] → At most twice the flat arrays
  by the bucket rule; measured.
- [The gain may be small once the tracer is gone.] → The gate decides; the measurement
  comes first.
