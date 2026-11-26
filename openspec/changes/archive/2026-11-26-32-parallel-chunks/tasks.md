# Tasks

## 1. Branch

- [x] 1.1 After `31-join-through-disk` is merged into `lean-bake`, create the branch
  `change/32-parallel-chunks` from `lean-bake`; verify `git log -1` shows that merge and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Measurement

- [x] 2.1 Write `experiments/parallel-bench/bench.py` as design decision 1 says, with a
  test in the style of `tests/test_tile_bench.py` on a synthetic area that one and two
  workers give equal tiles; verify the test passes.
- [x] 2.2 Run the bench on Tokyo, Kobe and `bangkok-100km` with 1, 2, 4 and 8 workers,
  the machine otherwise idle; record in `acceptance.md` per run the time, the main
  process's peak, every worker's peak, and whether every file equals the one-worker set.

## 3. Gate

- [x] 3.1 Decide by the proposal's gate (every set byte-identical, and `bangkok-100km` at
  least 1.5 times faster at some number of workers) and write the decision and its numbers
  in `acceptance.md`. If the gate is not met: remove `specs/`, add `skip_specs: true` to
  `.openspec.yaml`, tick groups 4 and 5 as not applied with one line each, and go to
  group 6.

## 4. Figures as data (if applied)

- [x] 4.1 Make each layer's figures travel as data and be summarised in the main process,
  as design decision 2 says; verify every report of a synthetic set equals the report
  before the rewrite and `pytest` passes.

## 5. Workers (if applied)

- [x] 5.1 Add `--workers N` and the pool of design decision 3; add the delta's tests (one
  and four workers give the same set; a failing worker leaves the set as it was); verify
  they pass.
- [x] 5.2 Update `docs/ARCHITECTURE.md` and `AGENTS.md` (the flag, the bench command);
  verify neither names a file outside git besides `AGENTS.md`.

## 6. Verification

- [x] 6.1 If applied: bake every test area and Kobe with `--workers 1` and with the best
  number of workers from task 2.2; verify `tools/compare_bakes.py` finds the two folders
  equal and record both times in `acceptance.md`.
- [x] 6.2 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 6.3 Verify `openspec validate 32-parallel-chunks --strict --no-interactive` passes.
- [x] 6.4 List in `acceptance.md` what was not tested (at least: Linux, where the `spawn`
  method is forced but not run; machines with fewer cores; more than 8 workers; grid mode
  with workers on a real area; any machine other than this one).

## Workflow follow-up

- The owner reads `acceptance.md`, and the gate's decision in it, before the commit.
- When the owner says so: one commit on the branch with the code or the measurement only,
  the docs and this change archived, then `git merge --no-ff --log change/32-parallel-chunks`
  into `lean-bake`, not `main`.
