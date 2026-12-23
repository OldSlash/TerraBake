# native-dev-tools Specification

## Purpose

Give the checks and helpers that the bake's verification and the viewer's data need, the
seams check, the comparison of baked folders, the named views and the world land mask, as
commands of a developer program that the package does not ship.

## Requirements

### Requirement: Developer program apart from the package

The repository SHALL build a developer program `terrabake-dev` beside `terrabake`. The
package of the native baker SHALL NOT hold it.

#### Scenario: Staged package

- **WHEN** the native package is staged
- **THEN** it holds no `terrabake-dev` file

### Requirement: Seams of a grid

`terrabake-dev seams <grid folder> [--json <path>]` SHALL check, strip by strip, that every cut
end of a line piece meets a cut start of the same line across the border with the same cut
code, height and spans, and that each tile's `cut_anchors` and `anchorless_rows` equal those
computed from the strip's pieces. It SHALL count a border to a missing tile as open, print
counts per strip and every failure, and exit 1 when anything fails, 0 otherwise.

#### Scenario: A deck cut apart

- **WHEN** two tiles of a strip hold the pieces of a deck whose cut points lie 0.9 m apart
- **THEN** the command names both tiles, the layer, the line key and the point, and exits 1

#### Scenario: A tile missing

- **WHEN** a tile's neighbour across a border is not in the grid
- **THEN** a cut end on that border is counted as open and the command exits 0

### Requirement: Comparison of two baked folders

`terrabake-dev compare <folder A> <folder B>` SHALL match files by their relative path,
compare every file by SHA-256 and a report as JSON without `steps_seconds`, `total_seconds`,
`memory` and `placement_error_m` at any depth, print the first differing line of the two
canonical dumps of the first differing city or terrain file, and exit 0 when all is equal, 1
otherwise.

#### Scenario: Reports of two runs

- **WHEN** two bakes of one area differ only in their run times
- **THEN** the command exits 0

#### Scenario: A file only in one folder

- **WHEN** a tile is in folder A and not in folder B
- **THEN** the command names it and exits 1

### Requirement: Named views

`terrabake-dev views` SHALL write `viewer/views.json` from the fetched data of the test areas:
each area's overview and one view per landmark of its list, found by its exact primary or
English name, and the corner views where a landmark crosses a tile border. It SHALL exit 1
and name what it did not find when a landmark is missing, and stop when an area is not
fetched.

#### Scenario: All areas fetched

- **WHEN** the five test areas are fetched and the command runs
- **THEN** it writes `viewer/views.json` with every named view and exits 0

### Requirement: World land mask

`terrabake-dev mask <Natural Earth folder>` SHALL check the three Natural Earth 5.1.2 files by
SHA-256 and write `viewer/world-land.bin`: one bit per 0.25° cell, 1 440 columns by 720 rows
from (−180, −90), least significant bit first, set for a land cell outside the excluded
countries unless it borders another country.

#### Scenario: Another version of the outlines

- **WHEN** a Natural Earth file has another SHA-256
- **THEN** the command stops naming the file, and writes nothing
