# project-checks Specification

## Purpose

Defines the checks every change must pass, how the project is installed reproducibly,
and how the licences of its dependencies are kept within the allowed list.

## Requirements

### Requirement: One set of checks

The project SHALL provide four checks, run from the repository root after the native
dependencies are fetched: format check, lint, the Rust tests and the Node tests. All four
SHALL pass before a change is committed.

#### Scenario: Checks pass on a clean tree

- **WHEN** `cargo fmt --check`, `cargo clippy --workspace --locked --release --all-targets
  -- -D warnings`, `cargo test --workspace --locked --release` and
  `node --test "viewer/**/*.test.mjs"` are run from the repository root
- **THEN** each of them exits with code 0

#### Scenario: A formatting fault is reported

- **WHEN** a Rust file is changed so that it no longer matches the formatter's output
- **THEN** `cargo fmt --check` exits with a non-zero code and names the file

### Requirement: Tests that need real data are skipped without it

Tests that read fetched map data SHALL pass with a printed note naming the data they need
when the data is not present, so that the checks pass on a fresh clone.

#### Scenario: Fresh clone without data

- **WHEN** `cargo test` runs and the `data/` folder holds no fetched area
- **THEN** every test that needs real data passes with a note saying which data it needs,
  and the run passes

### Requirement: Reproducible install

The project SHALL build from its lock files with `--locked`, and SHALL fetch every native
library it does not build from a pinned version checked by SHA-256. A version SHALL change
only when the owner asks for it.

#### Scenario: Re-install gives the same versions

- **WHEN** the native libraries are fetched again into an empty `.tools/` and the workspace
  is built with `--locked`
- **THEN** every fetched file has its recorded SHA-256 and every crate its locked version

### Requirement: Dependency licences stay within the allowed list

A check SHALL read the licence of every crate the Windows builds of the workspace, the
reader and the desktop client and the browser build of the baker use at run time, and fail,
naming the crate and its licence, when no choice the licence offers is one of MIT, MIT-CMU,
Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, ISC, Zlib, CC0-1.0 or PSF-2.0.

#### Scenario: A copyleft package is caught

- **WHEN** the licence check is given a crate whose only licence is MPL-2.0
- **THEN** the check fails and names that crate and its licence

#### Scenario: An unlisted package is caught

- **WHEN** a crate is given without a licence in its metadata
- **THEN** the check fails and names the crate

#### Scenario: The image decoder passes

- **WHEN** the licence check reads the `png` crate's licence, MIT OR Apache-2.0
- **THEN** the check passes for it

#### Scenario: A crate only the browser build uses

- **WHEN** a crate that only the browser build uses carries a licence outside the list
- **THEN** the check fails and names the crate, without the tools of the browser build installed

### Requirement: Viewer tests are part of the checks

The viewer's JavaScript SHALL have its own tests, run with `node --test "viewer/**/*.test.mjs"`, and that
command SHALL join the checks that must pass before a commit. No JavaScript package
manager or build step SHALL be needed to run them.

#### Scenario: Viewer tests run

- **WHEN** `node --test "viewer/**/*.test.mjs"` is run from the repository root
- **THEN** the reader's tests run and the command exits with code 0

### Requirement: Copied JavaScript libraries are licence-checked

Every library copied into `viewer/vendor/` SHALL sit in its own folder with its licence
file and a record of its name, version and source. A test SHALL fail when a copied
library's licence is outside the allowed list or its record is missing.

#### Scenario: Library without a record

- **WHEN** a folder in `viewer/vendor/` has no licence file or no record
- **THEN** the licence test fails and names the folder

### Requirement: Screenshot tool tested without a browser

The screenshot tool's image checks (PNG decoding, blank check, pixel comparison) SHALL be
tested by `node --test "viewer/**/*.test.mjs"` on small PNG files the tests build in
memory, without starting a browser.

#### Scenario: Blank image recognised

- **WHEN** the tests feed a one-colour PNG to the blank check
- **THEN** the check reports it as blank

### Requirement: Bundled library files and their contents listed

Library files that a package holds beside the crates, whose licence no crate's metadata
shows, SHALL be listed by hand in the recorded dependency list, each with its licence, the
third-party code compiled into it and the reason it is accepted. A reason SHALL rest on the
component's own licence text or its publisher's terms.

#### Scenario: Every library file named

- **WHEN** the native package is staged and the recorded list is read
- **THEN** every library file of the package that no crate builds is named in the list with
  its licence, the code compiled into it, and the duties that apply when it is handed on

#### Scenario: Reason from the publisher

- **WHEN** the entry of the Microsoft runtime libraries is read
- **THEN** its reason names Microsoft's own redistribution terms, not a file of another
  project's package

### Requirement: Packages checked before a release

Before a release is handed on, the baker's, the reader's and the desktop packages SHALL be
staged from one tree, each as an archive whose SHA-256 is recorded beside it, and the suites
that run a package SHALL run on the staged copies, not on the build folder.

#### Scenario: Suites on the staged copies

- **WHEN** the release is checked
- **THEN** the Node tests of the native program, the managed C# programs and the desktop
  client's hidden check run on files of the staged packages, with no developer tool on the
  path where the suite allows it, and all pass

#### Scenario: Reader alone

- **WHEN** the reader package is put in a folder with tile files and nothing of the baker
- **THEN** a C# host reads typed layers and a pinned snapshot through it

#### Scenario: Digests beside the archives

- **WHEN** the archives of the release are listed
- **THEN** a file beside them gives the SHA-256 of each, equal to the archive's own

### Requirement: Real data through the staged baker

Before a release is handed on, the staged baker SHALL bake the five test areas in point mode
with terrain and the grid strips, and its files SHALL equal those of the last accepted bakes,
the reports' run figures aside; every other difference SHALL be listed with its cause.

#### Scenario: Equal to the accepted bake

- **WHEN** the staged baker bakes Tokyo's point set with terrain into a fresh folder
- **THEN** `terrabake-dev compare` against the accepted set finds no file that differs but by
  the reports' times and memory figures

#### Scenario: Seams of the strips

- **WHEN** the staged baker has baked the grid strips
- **THEN** `terrabake-dev seams` finds no failing border
