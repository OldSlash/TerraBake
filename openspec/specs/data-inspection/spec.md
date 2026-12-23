# data-inspection Specification

## Purpose

Measures the fetched raw data of an area and records the counts that confirm or correct
the documented facts about Overture data, so that bake rules rest on measurements.

## Requirements

### Requirement: Inspection writes counts per area

`terrabake inspect <area>` SHALL run the inspection queries over the latest fetched
release of the area and write `inspection.json` next to its manifest. It SHALL refuse an
area that has no complete fetch.

#### Scenario: Inspect after fetch

- **WHEN** an area has been fetched and `terrabake inspect <area>` is run
- **THEN** `inspection.json` is written in the release folder and names the release

#### Scenario: Inspect without fetch

- **WHEN** the area has no manifest
- **THEN** the command exits with code 1 and says that the area must be fetched first

### Requirement: Building counts

The inspection SHALL count buildings by geometry type, by height source (height, floors
only, neither) and by data source; give vertices per building as median, mean and 95th
percentile; and count buildings with parts, with holes, and by roof shape.

#### Scenario: Height sources add up

- **WHEN** the inspection of an area is read
- **THEN** the three height-source counts add up to the number of buildings

### Requirement: Segment counts

The inspection SHALL count segments by subtype, class and subclass; count segments
whose bridge or tunnel flags sit in `road_flags` and in `rail_flags`; count flag, level
and width rules with and without a range; and count segments with a width.

#### Scenario: Rail flags seen

- **WHEN** the inspection of an area with rail bridges is read
- **THEN** it shows how many rail segments carry bridge flags in `rail_flags` and how
  many in `road_flags`

### Requirement: Range measure checked

The inspection SHALL test on a sample of segments whether the position of a connector
given as a fraction along its segment matches the fraction of geodesic length or of
planar length, and record the larger error of each measure.

#### Scenario: Measure decided by data

- **WHEN** the inspection of an area is read
- **THEN** it states the median and largest difference between the stated fractions and
  the geodesic fractions, and between the stated fractions and the planar ones

### Requirement: Water, land and place counts

The inspection SHALL count water features by subtype and geometry type, and the area of
`physical` water overlapping other water; give the forest area from `land` and from
`land_cover` and the finest `land_cover` level found; give park and grass area and its
overlap with forest; count single trees; and count places by top-level category.

#### Scenario: Two forest sources compared

- **WHEN** the inspection of the mountain area is read
- **THEN** it gives the forest area of each source and of their overlap within the box

### Requirement: Fetch statistics carried over

The inspection SHALL copy the fetch time and bytes from the manifest, so that one file
holds every number the data report needs.

#### Scenario: Numbers in one place

- **WHEN** `inspection.json` is read
- **THEN** it holds the fetch time and bytes as well as the counts

### Requirement: Barrier counts

The inspection SHALL count infrastructure features of subtype barrier by class and
geometry type, with the length of the lines and of polygon outlines inside the box, and
the number and the median, 25th and 75th percentile of the heights given, per class.

#### Scenario: Wall heights seen

- **WHEN** the inspection of Tokyo is read
- **THEN** it gives, for walls, retaining walls and city walls, the count, the length in
  km inside the box, how many carry a height and the median of those heights

### Requirement: Walls along moats

The inspection SHALL give, per barrier class among wall, retaining wall and city wall,
the length that lies within 5 m of a water polygon of class moat, measured in the area's
projection (`bake-geometry`, "Transverse Mercator around the anchor").

#### Scenario: Castle walls found

- **WHEN** the inspection of an area with moats is read
- **THEN** it gives the length of each wall class within 5 m of a moat, and that length is
  not larger than the class's whole length

### Requirement: Other infrastructure counts

The inspection SHALL count infrastructure features by subtype and class, and give the
count and the area inside the box of the parking polygons and of the bridge outlines.

#### Scenario: Parking measured

- **WHEN** the inspection of Osaka is read
- **THEN** it gives the number of parking polygons and their area in km² inside the box

### Requirement: Travel and indoor counts

The inspection SHALL count road segments that are one-way (access denied for every mode
when travelling against the line's direction) by class, and segments carrying the flags
`is_indoor` and `is_covered`, by subtype and by whether they also carry a bridge or tunnel
flag.

#### Scenario: One-way motorways

- **WHEN** the inspection of Tokyo is read
- **THEN** it gives the number of one-way motorway segments and the number of all motorway
  segments

### Requirement: Castle areas

The inspection SHALL list the land use features whose source tags say `historic=castle`,
with their name, subtype, class and area inside the box.

#### Scenario: Palace grounds

- **WHEN** the inspection of Tokyo is read
- **THEN** it lists the palace grounds as a land use feature tagged as a castle

### Requirement: One projection for every measure

Every length and area the inspection gives in metres SHALL be measured in the area's
projection, the one the bake uses; the inspection SHALL keep no plane of its own.
`geographiclib` SHALL stay the reference of the range-measure check.

#### Scenario: Forest area of the mountain area

- **WHEN** the inspection of Kamikōchi gives its forest areas
- **THEN** they are measured in the transverse Mercator of Kamikōchi's anchor, within the
  box

### Requirement: Types not fetched named

The inspection of a fetch without `place`, `connector` or `building_part` SHALL finish, SHALL
name the types that were not fetched, and SHALL give no count for them rather than a count of 0.
Every other figure SHALL be the one the same fetch gives with those types present.

#### Scenario: Default fetch inspected

- **WHEN** `terrabake inspect` runs on a fetch of the seven default types
- **THEN** it exits with code 0, lists `building_part`, `connector` and `place` as not fetched,
  and leaves the building part and place counts out

#### Scenario: Full fetch inspected

- **WHEN** the same area is inspected from a fetch that also holds the three types
- **THEN** the counts of the seven types are equal in both inspections
