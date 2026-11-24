## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`, 7 `walls`,
8 `land_use`, 9 `road_points`; 0 is unknown. The header's `layers` object and the dump
SHALL use these names. A reader SHALL return rows of a layer code it does not know as a
layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 10
- **THEN** the reader returns them as layer `layer10` and reads the rest of the file

## ADDED Requirements

### Requirement: Road point layer and kind table

When road points are baked, a city file SHALL have a layer named `road_points` holding,
per feature, one vertex and a kind code: 1 crossing, 2 stop, 3 give way; 0 is unknown.
Readers SHALL accept a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `road_points` layer
- **THEN** both readers read the file and report no road points

### Requirement: Marking column

The road point layer SHALL store its kind in the common column `kind` and add one integer
column `marking`: 0 unknown, 1 none, 2 marked without a stated kind, 3 zebra, 4 ladder,
5 lines, 6 dashes, 7 dots, 8 surface, 9 other. The dump SHALL print it as an `attr` line.

#### Scenario: Zebra in the dump

- **WHEN** a zebra crossing is dumped
- **THEN** its feature line ends with `kind 1` and its lines include `attr marking 3`

#### Scenario: Unknown marking code read

- **WHEN** a road point has marking 12
- **THEN** both readers return 12 and the dump prints `attr marking 12`
