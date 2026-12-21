# Proposal

## Why

Before an interim release is handed on, its notices must cover every file the packages hold,
and the documents a user reads first must describe the program that exists. Three gaps
remain:

- **The code inside DuckDB is not credited.** `duckdb.dll` goes into the baker's and the
  desktop packages with DuckDB's own MIT licence only; `licences.toml` and
  `THIRD-PARTY-NOTICES.md` say that the third-party code compiled into it is "not listed in
  the release archive" and that DuckDB's list "was not read". Permissive licences such as
  MIT and BSD ask that their notice travel with a binary.
- **The Microsoft runtime's licence rests on a file of a Python package.** The reason given
  for `msvcp140*.dll` in `licences.toml` was read in a licence file of the Shapely wheel,
  which the project no longer uses.
- **Documents point to what is not in git.** `README.md` sends a user to
  `releases/WorldMaps-Windows-x64.zip`, a folder git ignores, without saying how it is made,
  and to three dated reports that compare the baker with the removed Python baker. Ten
  reports in `docs/reports/` hold 42 lines that name Python scripts, a virtual environment or
  Python sources no longer in the repository, or commands of the program under its former
  name `citybake-rs` (counted with `git grep`). Two scenarios of the main specs are still
  named after GEOS and Shapely.

## What Changes

- The third-party code compiled into `duckdb.dll` 2.0.1 is read from DuckDB's source at that
  tag; each licence text is fetched at the tag, checked by SHA-256, and staged into the
  baker's and the desktop packages; `licences.toml` and `THIRD-PARTY-NOTICES.md` list each
  component with its licence.
- The reason for the Microsoft runtime libraries is read from Microsoft's own redistribution
  terms.
- `README.md` says how the desktop archive is made and links the current documents instead
  of dated reports.
- In the ten reports, every reference to a file, path or folder that is not in git is
  removed or replaced by a tracked command that does the same; commands of `citybake-rs` name
  `citybake`. Their measurements stay as recorded.
- The requirements "Third-party notices" (`licensing`) and "Components bundled inside
  packages are listed" (`project-checks`) are replaced by requirements that also name the code
  inside a bundled library; their scenarios "GEOS duties stated" and "GEOS inside Shapely" go
  with them.

Out of scope: where Arrow C++ and Parquet come from (the PyArrow wheel; changing their
source is a dependency change for the owner); any version of a library or crate; DuckDB
extensions loaded at run time (the baker turns off their automatic install and load,
`native/db.rs`); the facts the dated reports recorded; the desktop build
(`61-desktop-client-build`); the release check (`63-interim-release-check`); Linux,
postponed by the project's rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `licensing`: "Third-party notices" is replaced by "Notices of every bundled component",
  which covers the code compiled into a bundled library, with its licence texts in the
  package.
- `project-checks`: "Components bundled inside packages are listed" is replaced by "Bundled
  library files and their contents listed", which names the code inside each bundled library
  file and asks that a reason rest on the component's own terms.

## Impact

- `tools/get-native-deps.ps1`, `tools/package-native.ps1`, `licences.toml`,
  `THIRD-PARTY-NOTICES.md`.
- `README.md`; `docs/reports/POC-result.md`, `game-map-data.md`, `map-performance.md`,
  `native-byte-parity.md`, `native-rust-audit.md`, `native-rust-fixes.md`,
  `native-workflows.md`, `rust-bake.md`, `standalone-decisions.md`,
  `tokyo-startup-optimized.md`.
- The baker's and the desktop packages gain `licenses/duckdb/`.
