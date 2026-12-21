# Tasks

## 1. Branch

- [x] 1.1 Create `change/55-native-reports` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The differences

- [x] 2.1 With a script under `data/55/`, list every difference of every report pair of the
  paired bakes at hand (`data/48/py` and `data/48/rs`: `baked`, `baked-gsi`, the strip and
  edge folders; `data/49/grid48-py` and `grid48-rs`; `data/46/after/py-point` and
  `rs-point`) by field: same path with another value, only in the reference, only in the
  native report. Record in `acceptance.md` the count per report kind and the groups of
  fields, each with the place in both bakers where it is counted.

## 3. The reports

- [x] 3.1 Count the city figures as the reference does (data sources, height sources,
  features read, dropped and why, spans, heights and steeper ramps with their order) and
  give the city reports the reference's keys; verify on the five test areas in point mode
  and in grid mode that the city reports of the two bakers differ only in `tool.name` and
  the run's own figures.
- [x] 3.2 Give the terrain reports the reference's keys and values; verify on the terrain
  bakes of the five areas in point mode and in grid mode (the grid terrain fetches of
  `data/48`) that the terrain reports differ only in `tool.name` and the run's own figures.
- [x] 3.3 Give the reports of joined city and terrain files the reference's keys and values;
  verify on Kamikōchi's point join and the five areas' grid joins that they differ only in
  `tool.name` and the run's own figures.
- [x] 3.4 Verify on the two-area strip of 48 (Osaka and Kobe, both orders) and on its edge
  area (Tijuana) that every report differs only in `tool.name` and the run's own figures.
- [x] 3.5 Update `docs/native.md`; verify that it no longer says the reports differ.

## 4. Verification

- [x] 4.1 Bake the five test areas in point mode and in grid mode with the native baker;
  verify that no map file differs from the bakes before this change
  (`data/46/after/rs-point`, `rs-grid`, `data/49/grid48-rs`), only the reports.
- [x] 4.2 Run the checks of AGENTS.md for what the change touched, once, when the code is
  final; all exit 0.
- [x] 4.3 List in `acceptance.md` what was not tested.
