# Design

## Context

Read on the tree of `feature/python-to-rust` and in `data/` on this machine:

- `tools/package-native.ps1` stages the baker's package into a folder (`dist/citybake` by
  default, `-Output` another), the reader's with `-Reader`; neither makes an archive.
  `tools/package-desktop.ps1` stages the desktop folder and its ZIP
  (`releases/WorldMaps-Windows-x64.zip` by default) and refuses a path that exists.
  `releases/` and `dist/` are ignored by git.
- The Node tests of the native program take the program from `CITYBAKE_EXE` and the developer
  program from `CITYBAKE_DEV`. The managed programs take their inputs as arguments:
  `ManagedSmoke.cs` an area and a folder, `ManagedWorkflow.cs` a release folder,
  `GameReaderSmoke.cs` the reader's fixtures, a companion and a snapshot root holding
  `trial1`, `DomainReload.cs` a city file; earlier changes compiled them with `csc`
  4.0.30319 (`/platform:x64`) beside the wrappers `native/unity/CityBake.cs` and
  `native/unity/MapReader.cs`. `citybake-dev release rich|demo` writes a synthetic release and
  `citybake-dev fixtures` the reader's fixtures.
- After `63-rust-parquet-writer`, `data/baked/` holds the five test areas' point sets with
  terrain tiles and joined files written by the Rust Parquet writer, baked with `--ids` by the
  steps of `data/60/final.ps1`; that change leaves its grid strips in `data/63/final-grid/`.
  `data/baked/grid/` is older and is not a reference.
- The inspections of Bangkok, Boston, Osaka and Tokyo in `data/raw/<area>/2026-11-18.0/` date
  from 25 November 2026; `citybake inspect` writes over them.
- World plans made before GEOS left are kept in `data/world/plans/` (`japan`: the country
  `JPN`; `world`: the default rule) and `data/world-trial/world/plans/` (boxes: `svalbard`,
  `dateline`, the Boston plans and others), each with its choice, cells and tiles in its
  `plan.json`, from release `2026-11-18.0` and Natural Earth 5.1.2.
- The accepted screenshots are kept per change in `data/screens/accepted/`.

## Goals / Non-Goals

**Goals:**

- Three archives a user can unpack and use, checked as staged.
- Every item the last two changes left untested is run or named as not run.

**Non-Goals:**

- Fixing what the check finds: a fault stops this change for the owner and gets a change of
  its own.
- Measuring speed: times are written down, no target is set.

## Decisions

### Archives and their names

The baker's and the reader's packages are staged with `-Output` into
`releases/citybake-Windows-x64/` and `releases/worldmaps-reader-Windows-x64/` and packed into
ZIPs of the same names the way `tools/package-desktop.ps1` packs its archive (.NET's `ZipFile`
with the `UseBackslash` switch off, in a fresh process); the desktop archive is the staging
script's own `releases/WorldMaps-Windows-x64.zip`. `releases/SHA256SUMS.txt` gives the three
digests. Names follow the program, the reader crate and the desktop program. Alternatives
rejected: PowerShell 5.1's `Compress-Archive`, which writes entry names with backslashes as
.NET Framework's `ZipFile` does by default (seen in `61-desktop-client-build`); an archive step
in `tools/package-native.ps1`, a change to a tool that this check does not need.

### Suites on staged copies, with a reduced path

The Node tests run with `CITYBAKE_EXE` set to the staged program. Each C# program is compiled
beside the wrapper of the package it uses and run from a copy of that package with `PATH`
holding only `C:\Windows\System32` and `C:\Windows`, so that nothing is found in the build
folder or a developer tool. The reader's host runs in a folder that holds the reader's package
and its inputs only. Inputs come from `citybake-dev` (a rich release for `ManagedWorkflow`, the
reader's fixtures, a demo release with every `[extras]` key on, from which the staged baker
publishes the snapshot `trial1` and its companions), Kamikōchi's fetch for `ManagedSmoke`, and
Bangkok's joined city file for `DomainReload`.

### Real data compared with the accepted bakes

The staged baker bakes into fresh folders under `data/64/` with the settings and flags the
accepted bakes' reports name, reading the fetches without writing to them; `citybake-dev
compare` then compares with `data/baked/<area>/`, the joined files beside it and
`data/63/final-grid/`. No code that writes a map file changes after `63-rust-parquet-writer`,
so any difference beyond the reports' run figures is a fault until its cause is known.
`data/baked/` is not overwritten, so the views are shot on the accepted files. Alternative
rejected: baking over `data/baked/`, which would need the old files moved aside for a bake
that should give the same bytes.

### Inspections and plans compared, not accepted blindly

The four inspection files are copied to `data/64/inspection-before/` before the staged
program inspects again. The world plans are made again with the staged program from the same
release, the same Natural Earth folder and each kept plan's recorded choice, into a new world
folder `data/64/world/`, and compared cell by cell and tile by tile. A difference is listed
with its cause: the earlier inspections were written by the removed Python baker, and the
plans' cells along coasts may move with the new edge-and-centre test. A land cell of Natural
Earth that a plan loses stops the change for the owner.

### Six corner views, not every view in every mode

This change alters nothing that is drawn, and 4.1 shows whether the staged baker writes the
accepted bytes, so pictures of those bytes say nothing new about the release. What
`60-rust-geometry` changed that its 52 plain views could not show is how pieces of a polygon
merge at tile borders (the union leaves out the points where pieces met along a straight
edge); that is seen on a tile set, at a tile corner. The six corner views of `viewer/views.json`
(`seam-*`) are therefore shot once on the sets with terrain and judged. Alternative rejected:
every named view in the six modes `60-rust-geometry` did not take, about 360 pictures, which
look at files the comparison already checks byte for byte.

### The desktop client as a user meets it

Beyond the hidden check of `61-desktop-client-build`, run again on the release archive, the
window is opened by hand from an unpacked copy, one point in the Tokyo test area is baked
through it at the smallest size the panel offers, and the result is opened with **View maps**;
screenshots of the window and the map are judged by eye. This is the only network bake of the
check.

## Risks / Trade-offs

- [The check is long: five areas in two modes with terrain, plans of the whole world] → long
  runs go to the background and in parallel where they share nothing; times are recorded.
- [A fault drawn only in a mode or view not shot] → the views not shot are named in
  `acceptance.md`; the byte comparison of 4.1 covers the files they would draw.
- [The world plans need footers from the public bucket] → the plans read the footers the kept
  plans fetched where they are cached; any fetch is recorded in the plan.
- [A difference in the inspections comes from the earlier baker, not from a fault] → each is
  named with its cause; only a fault stops the change.
- [The bake through the window downloads data] → one small area, its size and time recorded.
