# Proposal: 10 proof-of-concept wrap-up

## Why

The phase ends with a result the owner can judge and decide on: whether the bake and the
format work on all five areas, what they cost in size and time, what went wrong, and what
a version 1 must do. Three decisions wait on it: whether a rewrite in Rust follows, what
v1 must include, and when Linux support starts. Each of them needs numbers measured on a
clean run, not on the state left by earlier changes.

## What Changes

- A clean run of the whole chain from the raw files of all five areas: bake, conformance
  of both readers, reproducibility against the accepted bakes, screenshots of every named
  view with all layers, regression against the views accepted in change 09.
- A final visual acceptance of every view, recorded like the earlier ones.
- `docs/reports/POC-result.md`: the commands that make one screenshot per named view with
  the credit line in the picture; the measured numbers (file size per layer, bytes per building and
  per vertex, bake time per step, memory, viewer time to ready, frame rate, draw calls,
  triangles); the share of bake time spent in Python itself; what went wrong and what
  remains a known issue; the licence position for shipping baked files and the tool; the
  requirement list for v1; a recommendation on each of the three decisions with its
  reason.
- The report's screenshots kept on the owner's machine, out of git; `.gitignore` hides
  report pictures.
- `docs/ARCHITECTURE.md` and `README.md` brought up to date with the end of the phase.

Out of scope: any new behaviour, any fix beyond what the clean run shows to be broken,
the decisions themselves (the owner takes them).

## Capabilities

### New Capabilities

None. This change adds no behaviour; it measures and reports.

### Modified Capabilities

None. The change sets `skip_specs: true`.

## Impact

- New tracked file: `docs/reports/POC-result.md`.
- Updated: `docs/ARCHITECTURE.md`, `README.md`, `.gitignore`.
- Problems solved: no single, measured account of the phase; the three decisions would
  otherwise be taken without numbers.
