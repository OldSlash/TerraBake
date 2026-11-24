## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`, 7 `walls`,
8 `land_use`; 0 is unknown. The header's `layers` object and the dump SHALL use these
names. A reader SHALL return rows of a layer code it does not know as a layer named
`layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 9
- **THEN** the reader returns them as layer `layer9` and reads the rest of the file

## ADDED Requirements

### Requirement: Land use layer and kind table

A city file SHALL have a layer named `land_use` holding, per feature, its rings with roles
and a kind code from this table: 0 other, 1 residential, 2 commercial, 3 industrial,
4 education, 5 medical, 6 religious, 7 cemetery, 8 sport, 9 playground, 10 plaza,
11 parking, 12 construction, 13 garden, 14 transport, 15 military, 16 entertainment,
17 agriculture, 18 shrub, 19 sand, 20 wetland.

#### Scenario: Cemetery read back

- **WHEN** a cemetery polygon with one hole is written and read
- **THEN** both readers return kind 7, one outer ring and one hole

### Requirement: Land use kind in the common column

The land use layer (code 8) SHALL store its kind in the common column `kind` and add no
column of its own.

#### Scenario: Land use in the dump

- **WHEN** a parking polygon is dumped
- **THEN** its feature line ends with `kind 11` and it has no `attr` lines
