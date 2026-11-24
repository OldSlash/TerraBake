## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`, 7 `walls`; 0 is
unknown. The header's `layers` object and the dump SHALL use these names. A reader SHALL
return rows of a layer code it does not know as a layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 9
- **THEN** the reader returns them as layer `layer9` and reads the rest of the file

## ADDED Requirements

### Requirement: Wall layer and kind table

A city file SHALL have a layer named `walls` holding, per feature, its line parts with
their vertices, a kind code from this table: 0 unknown, 1 wall, 2 retaining wall, 3 city
wall; its height in decimetres; and its height source code from the table the buildings
use.

#### Scenario: Wall read back

- **WHEN** a retaining wall of height 1.0 m from its class default is written and read
- **THEN** both readers return kind 2, height 10 and height source 3

### Requirement: Wall columns

The wall layer (code 7) SHALL store its lines as parts of role 0, its kind in the common
column `kind`, and SHALL use the columns `height_dm` and `height_source` with the same
types as the building layer. The dump SHALL print them as `attr` lines.

#### Scenario: Wall in the dump

- **WHEN** a city wall of height 6.0 m from its class default is dumped
- **THEN** its feature line ends with `kind 3` and its lines include `attr height_dm 60`
  and `attr height_source 3`
