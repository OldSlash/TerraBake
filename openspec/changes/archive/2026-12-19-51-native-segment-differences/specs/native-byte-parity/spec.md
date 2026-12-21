# Spec Delta

## ADDED Requirements

### Requirement: Native height settings as the reference's

The native baker SHALL accept and refuse the values of `[heights]` as the reference does,
and SHALL count a line as light by the thickness of its deck against `deck_thickness_m`, as
the reference does.

#### Scenario: Low bridge of 0

- **WHEN** the settings give `low_bridge_m = 0`
- **THEN** both bakers bake, and their tiles have the same bytes

#### Scenario: Light deck as thick as a road's

- **WHEN** `light_deck_thickness_m` equals `deck_thickness_m` and a footbridge crosses a
  railway
- **THEN** the footbridge has the same heights in both bakers' tiles

### Requirement: Native segments kept and dropped as the reference's

The native bake SHALL drop a segment whose geometry is not one line and a rule whose
stretch is not a pair of numbers, SHALL mark a link where the reference marks one, and
SHALL keep as it was a closed line that simplification would reduce to its two ends.

#### Scenario: Segment of two parts

- **WHEN** a raw segment holds two lines
- **THEN** neither baker writes a row for it, and their tiles have the same bytes

#### Scenario: Stretch of three numbers

- **WHEN** a width rule of a segment gives a stretch of three numbers
- **THEN** both bakers bake the segment without that rule, with the same bytes

#### Scenario: Loop of two metres

- **WHEN** a closed service road two metres across is baked with a tolerance of one metre
- **THEN** both bakers write the road with the vertices it had

### Requirement: Native knees and humps at the reference's distances

The native bake SHALL place the vertex of a knee or of a hump at the distance the reference
places it, rounded as the reference rounds it.

#### Scenario: Hump on a long deck

- **WHEN** a deck 5 km long gets a hump where it crosses a railway, on a line whose vertices
  do not lie on whole units
- **THEN** the hump's vertex and those of its knees have the same coordinates in both
  bakers' tiles
