# Tasks

## 1. Branch and reference

- [x] 1.1 Create the branch `change/35-line-lengths-in-groups` from `lean-bake` after change
  34's merge; verify `git log -1` shows that merge and `git status` lists nothing changed
  besides the OpenSpec changes not yet committed.
- [x] 1.2 At the tip of `lean-bake`, copy the sets of the five test areas and Kobe from
  `data/baked/` to `data/baked-before/35-line-lengths-in-groups/`; bake Tokyo and Kobe with
  `--ids`, two runs each, verify each set equals the copy with `tools/compare_bakes.py`,
  and record each report's total and `heights` step in `acceptance.md`.

## 2. Rewrite

- [x] 2.1 Add `cumulative_many` as design decision 1 says, with a test that it equals
  `cumulative` bit for bit on random lines of 1 to 5 000 vertices on fixed seeds; verify the
  test passes.
- [x] 2.2 Add `positions_many` as design decision 2 says and use it in `set_heights` after the
  loop, with a test that it equals today's per-line positions bit for bit; reuse the
  lengths as design decision 3 says; verify `pytest tests/test_heights.py
  tests/test_segments.py` passes.

## 3. Measurement and comparison

- [x] 3.1 Bake Tokyo and Kobe with `--ids`, two runs each; record each report's total and
  `heights` step in `acceptance.md` against task 1.2.
- [x] 3.2 Bake the five test areas and Kobe with `--ids`; verify every set equals the
  reference with `tools/compare_bakes.py`. On any difference: stop, record the first
  differing tile, and leave the decision to the owner.

## 4. Docs

- [x] 4.1 Update `docs/ARCHITECTURE.md` (change 33's decision row and the height rules);
  verify it names no file outside git.

## 5. Verification

- [x] 5.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 5.2 Verify `openspec validate 35-line-lengths-in-groups --strict --no-interactive`
  passes.
- [x] 5.3 List in `acceptance.md` what was not tested (at least: Linux; grid mode; the
  100 × 100 km Bangkok area; any machine other than this one).

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/35-line-lengths-in-groups/` is
  removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/35-line-lengths-in-groups` into `lean-bake`, not `main`.
