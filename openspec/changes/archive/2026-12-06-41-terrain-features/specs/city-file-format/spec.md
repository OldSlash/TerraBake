# Spec Delta

## ADDED Requirements

### Requirement: Terrain point layer and kind table

When terrain points are baked, a city file SHALL have a layer named `terrain_points`
holding, per feature, one part of one vertex and a kind code from this table: 0 other,
1 peak, 2 saddle, 3 volcano, 4 hill, 5 cliff, 6 cave entrance, 7 rock. Readers SHALL accept
a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `terrain_points` layer
- **THEN** both readers read the file and report no terrain points

#### Scenario: Peak read back

- **WHEN** a peak at (1200, −300) with the elevation 3 190 m is written and read
- **THEN** both readers return kind 1, one part of one vertex at (1200, −300) and `zs`
  [31900]

### Requirement: Terrain point columns

The terrain point layer (code 10) SHALL store its kind in the common column `kind` and the
stated elevation in the list column `zs` (the type the segment layer uses), one value in
decimetres above sea level or none, and add no other column. Both readers SHALL refuse a
terrain point row whose `zs` holds more than one value, naming the row group. The dump SHALL
print `zs` as any list column.

#### Scenario: Two elevations refused

- **WHEN** a terrain point row holds `zs` [31900, 31800]
- **THEN** both readers refuse the file, naming the row group

#### Scenario: Terrain point in the dump

- **WHEN** a saddle without an elevation is dumped
- **THEN** its feature line ends with `kind 2` and it prints an empty `zs`

### Requirement: Terrain points in the whole-map block

In a file that has a whole-map block, every terrain point SHALL lie in it, whatever block
holds its vertex; a tile file holds its terrain points in its one block.

#### Scenario: Points far apart

- **WHEN** a joined file holds two peaks in different 2 km blocks
- **THEN** both lie in the whole-map block, in one row group

## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`, 7 `walls`,
8 `land_use`, 9 `road_points`, 10 `terrain_points`; 0 is unknown. The header's `layers`
object and the dump SHALL use these names. A reader SHALL return rows of a layer code it
does not know as a layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 99
- **THEN** the reader returns them as layer `layer99` and reads the rest of the file

### Requirement: Wall layer and kind table

A city file SHALL have a layer named `walls` holding, per feature, its line parts with
their vertices, a kind code from this table: 0 unknown, 1 wall, 2 retaining wall, 3 city
wall, 4 cliff; its height in decimetres; and its height source code from the table the
buildings use. A cliff SHALL have height 0 and height source 0.

#### Scenario: Wall read back

- **WHEN** a retaining wall of height 1.0 m from its class default is written and read
- **THEN** both readers return kind 2, height 10 and height source 3

#### Scenario: Cliff read back

- **WHEN** a cliff line is written and read
- **THEN** both readers return kind 4, height 0 and height source 0

### Requirement: Land use layer and kind table

A city file SHALL have a layer named `land_use` holding, per feature, its rings with roles
and a kind code from this table: 0 other, 1 residential, 2 commercial, 3 industrial,
4 education, 5 medical, 6 religious, 7 cemetery, 8 sport, 9 playground, 10 plaza,
11 parking, 12 construction, 13 garden, 14 transport, 15 military, 16 entertainment,
17 agriculture, 18 shrub, 19 sand, 20 wetland, 21 rock, 22 scree, 23 glacier.

#### Scenario: Cemetery read back

- **WHEN** a cemetery polygon with one hole is written and read
- **THEN** both readers return kind 7, one outer ring and one hole

#### Scenario: Glacier read back

- **WHEN** a glacier polygon is written and read
- **THEN** both readers return kind 23
