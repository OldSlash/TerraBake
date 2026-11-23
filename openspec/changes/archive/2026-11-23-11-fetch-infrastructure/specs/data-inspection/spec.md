## ADDED Requirements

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
the length that lies within 5 m of a water polygon of class moat, measured on the local
plane of the box.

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
