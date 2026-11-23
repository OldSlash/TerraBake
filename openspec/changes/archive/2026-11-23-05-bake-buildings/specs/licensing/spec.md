# Spec Delta

## ADDED Requirements

### Requirement: Licence fields built from the data

The bake SHALL set the city file's licence to `ODbL-1.0` and build its attribution line
from the datasets named in the `sources` of the features it keeps. The wording and licence
of each dataset SHALL come from one table in the tool that mirrors Overture's attribution
page, not from the data's own licence fields. No credit line SHALL be written by hand.

#### Scenario: Two datasets

- **WHEN** the kept buildings of an area come from OpenStreetMap and from a second
  dataset in the table
- **THEN** the attribution line credits both, worded as the table says

### Requirement: Unknown dataset stops the bake

When a kept feature names a dataset that the attribution table does not hold, the bake
SHALL stop before writing, naming the dataset.

#### Scenario: New source in a release

- **WHEN** a release adds a building dataset missing from the table
- **THEN** the bake exits with code 1 and names that dataset

### Requirement: Notice file next to each city file

The bake SHALL write `<area>.NOTICE.txt` next to the city file with the ODbL notice and
its link, each source with its licence and feature count, the Overture release, the map
box, and how the file was made: tool name and version, settings, and where the tool's
source is.

#### Scenario: Notice complete

- **WHEN** a notice file is read
- **THEN** it holds every item listed above, and its feature counts per source add up to
  the features in the city file
