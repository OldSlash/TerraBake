# Spec Delta

## ADDED Requirements

### Requirement: Notices of every bundled component

`THIRD-PARTY-NOTICES.md` SHALL list every runtime dependency and every bundled component
with its licence, the third-party code compiled into a bundled library file included, and
every package SHALL hold the licence texts of what it bundles. No component SHALL be offered
only under a copyleft licence.

#### Scenario: Every component of the packages listed

- **WHEN** the notices are read
- **THEN** every runtime crate and every library file of the packages is listed with its
  licence, and none is offered only under LGPL, GPL, MPL or another copyleft licence

#### Scenario: Code inside DuckDB

- **WHEN** the baker's package is staged and its `licenses/` folder and the notices are read
- **THEN** every third-party component compiled into `duckdb.dll` is named with its licence,
  and the package holds that licence's text as DuckDB's source gives it at the version the
  package holds

## REMOVED Requirements

### Requirement: Third-party notices

**Reason**: Replaced by "Notices of every bundled component", which also covers the code
compiled into a bundled library and the licence texts the packages hold; its one scenario was
named after a library the project no longer uses.
**Migration**: None; the notices still list every runtime crate and library file with its
licence, and no component offered only under a copyleft licence is allowed.
