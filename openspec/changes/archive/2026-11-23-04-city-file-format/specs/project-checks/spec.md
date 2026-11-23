# Spec Delta

## ADDED Requirements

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
