# Proposal: 35 line lengths in groups

## Why

Change 33 measured where the height rules spend their per-line calls: `positions` and
`cumulative` in `src/citybake/heights.py` are called once per line of a chunk (Tokyo: some
315 000 and 430 000 calls), and the lines are a few vertices long, so the time goes into the
calls. They take at most about 19 % of Kobe's segments layer and 17 % of Tokyo's, about a
tenth of a whole bake. Change 33's gate asked for 20 % of the segments layer and was not met.
The owner decided on 2026-11-26 to make the rewrite anyway, without a time threshold, if it
keeps every file byte-identical and stays plain array code: small gains add up.

## What Changes

1. **Running lengths of many lines at once.** A new `cumulative_many(coords, offsets)` gives
   `cumulative` of every line of a flat coordinate array. The step lengths are one
   `ieeemath.norm` call; the lines are grouped by their number of vertices, and each group's
   steps, one line per row of a table, are summed along the rows. Each line's sums are added
   in its own order from its first vertex, as `cumulative` adds them, so every value has the
   same bits.
2. **Positions of every line at once.** `set_heights` gives the positions along the given
   lines after its loop, for all lines in one pass on flat arrays, from `cumulative_many`.
3. **Lengths reused.** The moving lines take their running lengths from one
   `cumulative_many` over the chunk's lines, and the clearance check takes them from one
   `cumulative_many` over the lines it writes, instead of a call per line or per crossing.
4. **Measured before and after** on Tokyo and Kobe (whole bakes, two runs each), and every
   test area and Kobe baked and compared with a reference.

No time threshold: the change is applied if every set is byte-identical to the reference.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None: no behaviour changes; the change has `skip_specs: true`.

## Impact

- Code: `src/citybake/heights.py`; tests in `tests/test_heights.py`.
- Docs: `docs/ARCHITECTURE.md` (the decision row of change 33 and the height rules).
- No change to the file format, the readers or the viewer: the files stay the same bytes.

## Out of scope

- The graph's distances along a line (`_graph`), taken from one running sum over the chunk
  minus each line's start. Their last bits can depend on the other lines of the chunk;
  computing them per line would change bytes.
- The loop over the lines whose heights move (ramp ends and profiles).
