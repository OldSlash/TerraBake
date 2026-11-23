# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/02-probe-overture-data` from `main` after
  `change/01-workspace-skeleton` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Areas

- [x] 2.1 Write `areas/bangkok.toml`, `tokyo.toml`, `osaka.toml`, `kamikochi.toml` and
  `boston.toml` with boxes of about 10 × 10 km around the planned centres (Bangkok
  13.745 N 100.52 E; Tokyo 35.685 N 139.753 E; Osaka 34.686 N 135.505 E; Kamikōchi
  36.26 N 137.64 E; Boston 42.355 N 71.07 W); verify each file loads and passes the box
  checks of the spec.
- [x] 2.2 Check each box on openstreetmap.org: the landmarks of the area's visual
  checklist (bridges, moats, stations, ponds, parks named in change 06's views) lie
  inside it; move a box if one does not and record the move; verify by listing each
  landmark with its position inside the box.

## 3. Fetch

- [x] 3.1 Read the current release from the catalogue and build the bucket paths; verify
  with a test on a stored copy of the catalogue and once against the live catalogue.
- [x] 3.2 Write the fetch SQL per type with the four-sided overlap filter, `ST_AsWKB`
  and the JSON copies of the six nested columns; find out whether the spatial extension
  is needed and record it; verify on fixture files that an edge-crossing feature is kept
  whole and an outside feature is dropped.
- [x] 3.3 Implement `citybake fetch <area>` and `--all` with one remote read per type,
  the anonymous S3 secret, the removal of AWS variables from the process, `--source` for
  local folders and `--force`; verify with tests on fixtures and with a test that sets
  fake AWS variables.
- [x] 3.4 Write the manifest and the stored query plans, with the atomic rename; verify
  with a test that a failure after some types leaves no release folder, and that the
  manifest's row counts and hashes match the files.
- [x] 3.5 Run `citybake fetch --all` against the live bucket; verify that all five
  manifests exist with the same release and that the stored plans show skipped row
  groups.

## 4. Inspection

- [x] 4.1 Write the inspection SQL for buildings, segments, water, land, land cover,
  land use and places as the `data-inspection` spec lists; verify each query on fixture
  files with known counts.
- [x] 4.2 Implement the range-measure check with `geographiclib` on a sample of up to
  2000 segments; verify on a synthetic segment whose connector fractions are known in
  both measures.
- [x] 4.3 Implement `citybake inspect <area>` writing `inspection.json`; verify with a
  test on fixtures that the height-source counts add up to the building count.
- [x] 4.4 Run `citybake inspect` for all five areas; verify five `inspection.json` files
  exist and name the release of their manifest.

## 5. Report and facts

- [x] 5.1 Write `docs/reports/M0-data.md` from the five inspection files as design.md
  describes; verify that every fact of the `AGENTS.md` list is marked confirmed or
  corrected with its number.
- [x] 5.2 Update the Overture facts in `AGENTS.md`: confirmed ones say so with the
  release; corrected ones are rewritten; verify no fact is left as unconfirmed.
- [x] 5.3 Add the fetch and inspect commands to `AGENTS.md` and to
  `docs/ARCHITECTURE.md`; verify the commands run as written.

## 6. Verification and acceptance

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright` and `pytest`; verify all
  four exit 0, with the real-data tests run, not skipped.
- [x] 6.2 Write `acceptance.md` in this change folder: the check results, the release,
  the five manifests' row counts, the time and bytes of the fetch, and the decisions the
  report asks of the owner.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux; a release other
  than the one fetched; a fetch interrupted by a real network failure, as opposed to the
  test's simulated one).

## Workflow follow-up

- The owner answers the decisions of the report before change 03 starts.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-02-probe-overture-data`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/02-probe-overture-data` into `main`.
