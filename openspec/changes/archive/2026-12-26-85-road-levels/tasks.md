# Tasks

## 1. Branch

- [x] 1.1 Create `change/85-road-levels` from `main`; check that `git log -1` shows the tip of `main` and that `git status` lists
  nothing but uncommitted OpenSpec changes.

## 2. The rule

- [x] 2.1 Measure on the raw data of the five areas, by the places of the design's decisions 2 and 3, how many metres of roads,
  rail and walks are held up and how many come down with the shipped `held_m`, and list the ten longest that come down per
  area with their coordinates. Verify that the table is in `acceptance.md` and that a smaller `held_m` leaves the Arakawa line on a
  hump.
- [x] 2.2 Places that hold up, places on the ground and the targets between them in `native/network.rs`, `held_m` in
  `[heights]` of `bake.toml` with its check against `margin_m`. Verify with tests for every scenario of the spec, for a
  stretch that runs on over several segments, for a bridge at one end only, and for settings that pass the margin, which are
  refused with a message that names the values. The tracks of one railway are judged together: verify with a counter, tried
  first on files that hold the fault, that no track that was even with its neighbour in the files of before is uneven now, but
  where it leaves the railway.
- [x] 2.3 The two lengths in the report. Verify with a test on made-up lines.
- [x] 2.4 One new bake case with a tram in a street, a viaduct without flags and a railway on a bank. Verify that the recorded
  outputs of the other cases change only where a case holds a level above 0 without a bridge flag, each named in
  `acceptance.md`.
- [x] 2.5 `docs/bake-layers.md` ("Heights") and `docs/configuration.md`. Verify against the code.

## 3. On real data

- [x] 3.1 Bake the five areas into `data/86/`, with tiles of the usual edge and of another, and by chunks of another size. Verify that
  the lines are the same in all, and that against the files of today only heights, the vertices the height rules add or
  drop, and anchors differ.
- [x] 3.2 Look at the ten longest stretches laid down and the ten longest held up per area in the viewer, and at the Arakawa line,
  the Seibu Ikebukuro line (`35.726012, 139.702812`) and five raised streets of Osaka and Boston. Verify that `acceptance.md`
  has a verdict for each and none is worse than before. A kind of place that is worse is put right in the rule.
- [x] 3.3 Time and memory of Tokyo's bake, one bake before and one after. Only if they differ by more than a tenth, one more of
  each. Verify that the numbers are in `acceptance.md`.
- [x] 3.4 Keep the files of before of the test areas in `data/baked-before/85-road-levels/` and have the new ones ready to take their
  place: city files, sets and terrain. Other maps get the rule when they are baked the next time. Verify that the new files open.

## 4. Checks

- [x] 4.1 The checks of AGENTS.md that cover `native/`, `devkit/` and `reader/`; all exit 0.
- [x] 4.2 The page before and after of the places of 3.2 with `viewer/tools/compare.mjs`. Verify that every pair is in it and that its
  path is in `acceptance.md`.
