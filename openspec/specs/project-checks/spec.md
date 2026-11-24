# project-checks Specification

## Purpose

Defines the checks every change must pass, how the project is installed reproducibly,
and how the licences of its dependencies are kept within the allowed list.

## Requirements

### Requirement: One set of checks

The project SHALL provide four checks, run from the repository root after installation:
format check, lint, type check and tests. All four SHALL pass before a change is
committed.

#### Scenario: Checks pass on a clean tree

- **WHEN** the project is installed from the frozen list and `ruff format --check`,
  `ruff check`, `pyright` and `pytest` are run from the repository root
- **THEN** each of them exits with code 0

#### Scenario: A formatting fault is reported

- **WHEN** a Python file is changed so that it no longer matches the formatter's output
- **THEN** `ruff format --check` exits with a non-zero code and names the file

### Requirement: Tests that need real data are skipped without it

Tests that read fetched map data SHALL be marked as such and SHALL be skipped, with a
printed note, when the data is not present, so that the checks pass on a fresh clone.

#### Scenario: Fresh clone without data

- **WHEN** `pytest` runs and the `data/` folder holds no fetched area
- **THEN** every test that needs real data is reported as skipped with a note saying
  which data it needs, and the run passes

### Requirement: Reproducible install

The project SHALL keep a frozen list of every installed package with its exact version.
Installing from that list SHALL give the same versions on every run. A version in it
SHALL change only when the owner asks for it.

#### Scenario: Re-install gives the same versions

- **WHEN** a new virtual environment is created and the project is installed from the
  frozen list
- **THEN** the list of installed packages and versions equals the frozen list

### Requirement: Dependency licences stay within the allowed list

A test SHALL read the licence of every installed package and fail, naming the package and
its licence, when the licence is not one of MIT, MIT-CMU, Apache-2.0, BSD-2-Clause,
BSD-3-Clause, 0BSD, ISC, Zlib, CC0-1.0 or PSF-2.0, or when a package is installed that the
recorded dependency list does not name.

#### Scenario: A copyleft package is caught

- **WHEN** the licence check is given a package whose licence is MPL-2.0
- **THEN** the check fails and names that package and its licence

#### Scenario: An unlisted package is caught

- **WHEN** a package that the recorded dependency list does not name is installed
- **THEN** the check fails and names the package

#### Scenario: The image decoder passes

- **WHEN** the licence check reads Pillow's licence, MIT-CMU
- **THEN** the check passes for Pillow

### Requirement: Components bundled inside packages are listed

Licences of components bundled inside an installed package, which the package's own
metadata does not show, SHALL be listed by hand next to the recorded dependency list,
each with its licence and the reason it is accepted.

#### Scenario: GEOS inside Shapely

- **WHEN** the recorded list is read
- **THEN** it names GEOS, bundled in Shapely, under LGPL-2.1, accepted as a separate
  library file, and the duties that apply when it is handed on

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

The screenshot tool's image checks (PNG decoding, blank check, credit-strip check,
pixel comparison) SHALL be tested by `node --test "viewer/**/*.test.mjs"` on small PNG files
the tests build in memory, without starting a browser.

#### Scenario: Blank image recognised

- **WHEN** the tests feed a one-colour PNG to the blank check
- **THEN** the check reports it as blank

### Requirement: Libraries inside the image decoder listed

The recorded list SHALL name every library bundled in the installed Pillow wheel, read
from the licence file the wheel ships, each with its licence and why it is accepted; a
library offered only under a copyleft licence SHALL fail the check.

#### Scenario: Bundled libraries listed

- **WHEN** the recorded list is compared with the libraries named in Pillow's bundled
  licence file
- **THEN** every one of them is in the list with a licence that is allowed or accepted
  with a reason
