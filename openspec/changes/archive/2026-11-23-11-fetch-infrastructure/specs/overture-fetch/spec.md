## MODIFIED Requirements

### Requirement: Types and columns kept

The fetch SHALL write ten types per area: building, building_part, segment, connector,
water, place, land, land_cover, land_use and infrastructure. It SHALL keep every column,
add the geometry as plain WKB bytes, and add a JSON text copy of each nested column the
bake reads: `road_flags`, `rail_flags`, `level_rules`, `subclass_rules`, `width_rules`,
`connectors`, `access_restrictions` and `sources` of segments, `source_tags` of land use,
and `sources` of every other type.

#### Scenario: Columns present

- **WHEN** a fetched segment file is opened
- **THEN** it has every column of the release's segment schema, a WKB geometry column, and
  one JSON text column for each of the eight nested segment columns named above

#### Scenario: Land use tags copied

- **WHEN** a fetched land use file is opened
- **THEN** it has a JSON text copy of `source_tags` beside the copy of `sources`

#### Scenario: Infrastructure present

- **WHEN** a fetch of an area has finished
- **THEN** the release folder holds `infrastructure.parquet` with every column of the
  release's infrastructure schema, a WKB geometry column and a JSON text copy of
  `sources`, and the manifest lists it with its row count and SHA-256
