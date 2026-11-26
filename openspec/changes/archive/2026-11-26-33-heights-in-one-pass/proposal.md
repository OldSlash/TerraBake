# Proposal: 33 heights in one pass (optional, measured first)

## Why

After the height searches, `set_heights` (`src/citybake/heights.py`) walks every line of a
chunk in a Python loop: for each line it computes the running length along it
(`cumulative`) and the position of every vertex along the line as given (`positions`), and
for the lines whose heights move it finds the ramp ends, inserts vertices and recomputes
the profile. The arrays of one line are a few vertices long, so the time goes into calls,
not arithmetic. In the profile of Kobe's bake (`cProfile`, 61.5 s under the profiler, the
owner's machine, 2026-11-26, code at `161615b`, tracer on) `set_heights` took 20.4 s, of
which `positions` and `cumulative` took about 13 s over some 98 000 and 124 000 calls.
After change 29 the share without the tracer is not known.

**This change is optional and starts with a measurement.** It is applied only when the
measurement shows the gain stated below with every file byte-identical; otherwise the
measurement is recorded, nothing else lands, and the work goes on with the next change.

Problems this change solves:

- The per-line part of the height rules spends its time in per-line calls.

## What Changes

1. **Measurement before.** The time of the segments layer of Tokyo and Kobe without the
   tracer, from the report's steps, and a profile of Kobe's bake without the tracer, to
   know the share of `set_heights` and its parts.
2. **Rewrite.** The running lengths and vertex positions of all lines of a chunk are
   computed at once on flat arrays with line offsets, with each line's sums added in the
   same order as today so that every bit stays; the crossing check reuses them. The loop
   remains for the lines whose heights move (ramp ends and profiles), which are fewer.
3. **Gate.** Applied when the segments layer's time falls by at least 20 % on Tokyo and on
   Kobe and every set is byte-identical to the one before. The owner may set another
   threshold before the measurement.
4. **If not applied:** the numbers stay in the change's `acceptance.md`, the code is not
   merged, and the change is archived as a measurement.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None: no behaviour changes; the change has `skip_specs: true`.

## Impact

- Code (if applied): `src/citybake/heights.py`; tests in `tests/test_heights.py`.
- Docs (if applied): `docs/ARCHITECTURE.md` where it describes the height rules.
- Builds on change 29 (timing without the tracer).

## Out of scope

- Any change to the height rules or their results.
- The chunk-wide running sum noted in design.md ("Noted while reading"), which would
  change bytes.
- The crossing search (`_crossings`) and the spans' geodesic lengths, which the profile
  names as smaller costs.
