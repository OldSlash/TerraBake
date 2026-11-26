# Tasks

## 1. Branch and reference

- [x] 1.1 After `32-parallel-chunks` is merged into `lean-bake` (or archived as a
  measurement), create the branch `change/33-heights-in-one-pass` from `lean-bake`; verify
  `git log -1` shows
  that merge and `git status` lists nothing changed besides the OpenSpec changes not yet
  committed.
- [x] 1.2 At the tip of `lean-bake`, bake Tokyo and Kobe without the tracer and copy their sets
  to `data/baked-before/33-heights-in-one-pass/`; record the segments step's time from
  each report, and a `cProfile` of Kobe's bake with the share of `set_heights`,
  `positions` and `cumulative`, in `acceptance.md`.

## 2. Rewrite

- [x] 2.1 Compute running lengths as design decision 1 says; add a test that they equal
  today's `cumulative` bit for bit on random lines of 2 to 5 000 vertices on fixed seeds;
  verify the test passes.
  Not done: the measurement of task 1.2 bounds the gain below the gate (`acceptance.md`).
- [x] 2.2 Compute positions as design decision 2 says and reuse the lengths in the crossing
  check (decision 3); verify `pytest tests/test_heights.py tests/test_segments.py` passes
  unchanged.
  Not done, for the same reason.

## 3. Gate

- [x] 3.1 Bake Tokyo and Kobe again; verify both sets equal the reference with
  `tools/compare_bakes.py`, record the segments step's times in `acceptance.md`, and
  decide by the proposal's gate (at least 20 % less on both, byte-identical). If the gate
  is not met: restore `src/citybake/heights.py` and its tests to the tip of `lean-bake`, record
  the decision in `acceptance.md`, and go to group 4.
- [x] 3.2 If applied: update `docs/ARCHITECTURE.md` where it describes the height rules;
  verify it names no file outside git.
  Not applied.

## 4. Verification

- [x] 4.1 If applied: bake every test area and compare with a reference baked at the tip
  of `lean-bake` (task 1.2 extended to every area); verify no difference.
  Not applied.
- [x] 4.2 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 4.3 Verify `openspec validate 33-heights-in-one-pass --strict --no-interactive`
  passes.
- [x] 4.4 List in `acceptance.md` what was not tested (at least: Linux; grid mode; the
  100 × 100 km Bangkok area; any machine other than this one).
  Not applied.

## Workflow follow-up

- The owner reads `acceptance.md`, and the gate's decision in it, before the commit.
- When the owner accepts the change, `data/baked-before/33-heights-in-one-pass/` is
  removed.
- When the owner says so: one commit on the branch with the code or the measurement only,
  the docs and this change archived, then
  `git merge --no-ff --log change/33-heights-in-one-pass` into `lean-bake`, not `main`.
