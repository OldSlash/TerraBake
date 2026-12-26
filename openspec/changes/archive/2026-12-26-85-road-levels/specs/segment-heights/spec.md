# Spec Delta

## ADDED Requirements

### Requirement: A level alone is no height

A stretch with a level above 0 that has neither a bridge nor a tunnel, indoor or covered flag SHALL have the target height 0,
except where it is held up and on a railway.

#### Scenario: Tram in a street

- **WHEN** a tram with level 1 and no bridge flag meets streets on the ground at connectors every 100 m
- **THEN** every vertex of the tram and of the streets has height 0

#### Scenario: Tram that nothing meets

- **WHEN** a tram of one track has level 1 over 800 m, no bridge flag, and nothing crosses it
- **THEN** every vertex has height 0

### Requirement: Stretches that are held up

Such a stretch is held up where a kept line of a lower level outside a tunnel crosses it without a shared connector, and
where it joins a bridge above the ground. Between two such places at most 200 m apart along the line (the setting `held_m`),
with none on the ground between them, it SHALL have 6.5 m per level. At a place that stands alone it SHALL clear the lower
line as a deck does and come down on both sides at its class's grade.

#### Scenario: Viaduct without a bridge flag

- **WHEN** a tram of one track with level 1 and no bridge flag crosses over five streets 90 m apart without shared connectors
- **THEN** it has 6.5 m from the first street to the last

#### Scenario: One street under it

- **WHEN** a tram of one track with level 1 and no bridge flag runs 2 km and crosses one street without a shared connector
- **THEN** it clears that street and comes down to 0 on both sides at 3.5 % or less

### Requirement: No ground to come down to

Such a stretch SHALL also have 6.5 m per level between two places that hold it up, or between one of them and an end that
nothing meets, at most three times `held_m` apart along the line, where no line on the ground or below it meets it there.

#### Scenario: Nothing meets it between two bridges

- **WHEN** a tram of one track with level 1 and no bridge flag goes on for 560 m between two bridges of level 1, and nothing
  meets it
- **THEN** it has 6.5 m all the way; over 620 m, or where a path on the ground meets it, it touches the ground in the middle

#### Scenario: A walk that ends over a lake

- **WHEN** a footway with level 1 and no bridge flag goes on for 120 m from a bridge of level 1 to an end that nothing meets
- **THEN** it has 6.5 m all the way; where a path on the ground meets that end, the end has height 0

### Requirement: A railway stands at its level

A railway with a level above 0 and no bridge flag SHALL have 6.5 m per level, whatever crosses under it, except where a road on
the ground meets it. The tracks of a tram SHALL do so only where they lie side by side.

#### Scenario: Railway on a bank

- **WHEN** a railway of one track has level 1 over 800 m, no bridge flag, and nothing meets it
- **THEN** every vertex has 6.5 m

### Requirement: The tracks of one railway stand together

Tracks of one level above 0 within 10 m of one another and at most 15 degrees apart in direction are one railway, from track to
track at most five times. Where a road on the ground meets one of them, all SHALL come down to it, each over the way it needs at
its grade, at most `held_m`; beside a track with a bridge flag they SHALL stay up.

#### Scenario: Streets under a railway of four tracks

- **WHEN** four tracks of level 1 lie 4 m apart over 2.5 km, one of them is a bridge over 500 m, and streets cross under them at
  two places 500 m apart
- **THEN** every vertex of the four has 6.5 m

#### Scenario: A road on the ground meets one track

- **WHEN** a road on the ground meets one of these tracks at a connector 1 000 m from the bridge
- **THEN** all four have height 0 there and 6.5 m again 250 m farther on

#### Scenario: Tracks far apart

- **WHEN** the tracks lie 12 m apart and a road on the ground meets one of them
- **THEN** that one has height 0 there and the others 6.5 m all along

### Requirement: Streets that meet a level on the ground

A connector at which a stretch with a level above 0 and no bridge flag goes through, and at which a road or railway on
the ground meets it, SHALL lie at height 0, beside a bridge of the same railway excepted. Where a crossing lies between two
such connectors, both within `held_m` of it, and one of them is too close for the stretch to rise to it at its class's grade, the
stretch SHALL stay at height 0 there. Footways, paths, cycleways and steps SHALL NOT count as such a road.

#### Scenario: Crossing without a connector between two level crossings

- **WHEN** a tram with level 1 meets streets on the ground 60 m before and 60 m behind a street it crosses without a connector
- **THEN** the tram has height 0 at all three

#### Scenario: Streets too far apart to count

- **WHEN** a tram with level 1 meets streets on the ground 60 m before and 205 m behind a street it crosses without a connector
- **THEN** it is 6.5 m high at that crossing and has height 0 at the other two

### Requirement: Walks stay out of the ground

Where a footway, path, cycleway or steps with a level above 0 and no bridge flag join a tunnel or an open cut, at most
their edge next to it SHALL go below the ground, as of a footway of level 0.

#### Scenario: Stairs from below

- **WHEN** a footway with level 1 and no bridge flag meets steps of level −1
- **THEN** no vertex of the footway lies below 0

### Requirement: How far a level alone looks

What a level above 0 without a bridge flag comes to SHALL depend only on the network within four times `held_m` and 50 m of the
stretch, and SHALL be the same in every chunk and at every tile edge. A deck's bound that starts at or passes such a stretch
SHALL travel that much less, `held_m` excepted, than `reach_m`.

#### Scenario: Other tiles and chunks

- **WHEN** an area is baked with tiles of 1 000 m, with tiles of 500 m and in chunks of 3 tiles
- **THEN** its merged lines are the same in all three

### Requirement: The report says what a level did

The report of an area with such stretches SHALL give for roads, rail and walks the length of the stretches with a level above
0 and no bridge flag that lie on the ground, and the length of those that are held up, their ramps included, in metres on the
local plane and within the area's tiles.

#### Scenario: Area with such stretches

- **WHEN** Tokyo is baked
- **THEN** its report holds both lengths for each of the three

## MODIFIED Requirements

### Requirement: Reach of the height rules

A bound of a node's height SHALL come from a path whose allowance, grade times length summed edge by edge, is at most
`[heights] reach_m` (1 400 m) times the lowest grade, over nodes that a height other than 0 reaches within it. A vertex's
height SHALL depend only on the network within twice `reach_m` and `held_m`. The bake SHALL refuse a `[tiles] margin_m` below
that, naming the values.

#### Scenario: Network beyond the reach

- **WHEN** segments are added to a network, every vertex of them farther than twice
  `reach_m` and `held_m` from every vertex of a given segment
- **THEN** that segment's heights do not change

#### Scenario: Margin below twice the reach

- **WHEN** `bake.toml` sets `reach_m` to 1 600 m and `margin_m` to 3 000 m
- **THEN** the bake stops before reading, naming the three values

#### Scenario: Held longer than the margin leaves

- **WHEN** `bake.toml` sets `held_m` to 201 m with `reach_m` 1 400 m and `margin_m` 3 000 m
- **THEN** the bake stops before reading, naming the three values

### Requirement: Height settings

The values of these rules SHALL be read from `[heights]` in `bake.toml`, checked by the
library, and written into the file's header with the other settings; `held_m` SHALL be written only when it is not the
shipped 200 m, so that a file without a stretch it speaks of keeps its bytes.

#### Scenario: Height per level changed

- **WHEN** `bake.toml` sets the height per level to 7.0 m
- **THEN** a level-1 deck that crosses nothing has height 70, and the header records 7.0

#### Scenario: Held at another length

- **WHEN** `bake.toml` sets `held_m` to 150 m
- **THEN** the header records 150, and with 200 m it names no `held_m`

### Requirement: Target heights from level and flags

Each stretch between span boundaries SHALL get a target height: a bridge at 6.5 m per level above 0; a bridge without a level
at 3.0 m; a stretch with a level above 0 and no bridge flag 0 or, where it is held up, 6.5 m per level; a tunnel, indoor or
covered stretch below level 0 8.0 m below the ground per level below 0; another stretch
with a level below 0 6.5 m below the ground per level; any other stretch at 0.

#### Scenario: Level 2 deck

- **WHEN** a bridge span has order 2 and crosses nothing that needs more clearance
- **THEN** its vertices have height 130 (13.0 m)

#### Scenario: Bridge without a level

- **WHEN** a footbridge has a bridge span and no order span
- **THEN** its deck vertices have height 30

#### Scenario: Passage under a station

- **WHEN** a footway has an indoor span and level −1 over its whole length
- **THEN** it is treated as a tunnel 8.0 m below the ground
