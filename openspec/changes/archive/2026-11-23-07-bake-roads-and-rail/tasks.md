# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/07-bake-roads-and-rail` from `main` after
  `change/06-view-buildings` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Segment rules

- [x] 2.1 Implement keep and drop rules and the flags by subtype; verify with tests that
  a ferry route is dropped and that a rail bridge in `rail_flags` gives a bridge span.
- [x] 2.2 Implement boundary placement by cumulative length, with snapping and marking;
  verify the two scenarios of the spec with tests, and the placement bound on a sample
  of real segments from each area.
- [x] 2.3 Implement spans from flag, level and width rules, including whole-segment
  rules, overlaps and the missing level; verify each scenario of the spec.
- [x] 2.4 Implement clipping with span trimming, several parts per feature and dropped
  empty spans; verify with the randomized clipping test against an independent
  computation.
- [x] 2.5 Write the class and subclass tables with the `is_link` fallback; verify every
  class counted by change 02 maps to a code.

## 3. Format and report

- [x] 3.1 Add the segment layer, span kinds and class tables to writer, Python reader,
  `reader.js` and both dumps; add golden files with overlapping spans, a negative order,
  several parts and an unknown span kind; verify both readers print their hand-written
  dumps.
- [x] 3.2 Add the segment figures to the report; verify that counts add up on a fixture
  and on every area.

## 4. Viewer

- [x] 4.1 Draw ribbons with widths, joins and draw ranges per stretch; verify with
  `node --test` on a golden segment that a width span changes the ribbon without a gap.
- [x] 4.2 Raise and tint bridge stretches by order, hide tunnel stretches, add class
  switches and `?hide=`; verify on golden segments and by looking at one Tokyo view.

## 5. Visual acceptance, roads and rail

- [x] 5.1 Bake all five areas, run the conformance check, and verify both readers agree.
- [x] 5.2 Shoot every view with buildings and segments, and the buildings-only views
  again; verify the automatic checks pass and the buildings-only images equal the
  accepted images of change 06 (or each difference is explained).
- [x] 5.3 Look at every screenshot and judge it against the general checks, the
  building items and the road and rail items of its area; verify by one row per view in
  `acceptance.md`.
- [x] 5.4 Fix failures, re-bake and re-shoot until every view passes or is a recorded
  known issue; copy the accepted images to `data/screens/accepted/07/`; verify one image
  per view.
- [x] 5.5 Update `docs/ARCHITECTURE.md` (segment layer, spans, ribbons); verify it links
  only to files in git.

## 6. Verification and acceptance

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0.
- [x] 6.2 Complete `acceptance.md`: check results; per area segments read, written,
  dropped by reason, spans by kind, boundaries snapped and inserted; the placement bound
  measured; the conformance and regression results; the view table.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux; connectors and
  the road graph; classes absent from the five areas).

## Workflow follow-up

- The owner looks at the same screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-07-bake-roads-and-rail`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/07-bake-roads-and-rail` into `main`.
