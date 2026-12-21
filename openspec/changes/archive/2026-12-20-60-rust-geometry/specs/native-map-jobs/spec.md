# Spec Delta

## ADDED Requirements

### Requirement: Geometry without GEOS

The native baker SHALL compute its geometry without GEOS: its package SHALL hold no GEOS
library file, and the baker SHALL load no library file for geometry.

#### Scenario: Staged package

- **WHEN** the native package is staged
- **THEN** it holds no `geos*.dll`, and the baker bakes, joins and plans the test suite's
  cases from it

#### Scenario: Libraries loaded

- **WHEN** the baker bakes a case of the test suite
- **THEN** the only library files it loads from beside the executable, other than the
  Microsoft runtime libraries, are DuckDB's, Arrow's and Parquet's
