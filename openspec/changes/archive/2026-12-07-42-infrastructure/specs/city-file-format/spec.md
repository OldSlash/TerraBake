# Spec Delta

## ADDED Requirements

### Requirement: Infrastructure layer

When infrastructure is baked, a city file SHALL have a layer named `infrastructure` (code
11) holding, per feature, either one part of one vertex of role point, or one or more parts
of role line, or rings with roles outer and hole; its class code in the common column
`kind`; and its height in decimetres in `height_dm` (the type the building layer uses), 0
when not stated. It SHALL add no other column. Readers SHALL accept a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `infrastructure` layer
- **THEN** both readers read the file and report no infrastructure

#### Scenario: Power tower read back

- **WHEN** a power tower at (500, 700) of height 42.0 m is written and read
- **THEN** both readers return kind 88, one part of role point with the one vertex
  (500, 700), and `height_dm` 420

### Requirement: Infrastructure class table

The infrastructure class table SHALL give every code one type and one class, a type's
first code being its "other" code; its codes SHALL be those of the requirements that follow,
from 1 to 145. 0 is unknown, and a reader SHALL return a code the table does not hold as it
is.

#### Scenario: Type of a code

- **WHEN** a reader meets kind 116
- **THEN** its table names the class platform of the type transit

#### Scenario: Code past the table

- **WHEN** a reader meets kind 200 in the infrastructure layer
- **THEN** it returns 200 and reads the rest of the file

### Requirement: Aerialway and airport codes

The codes SHALL be: `aerialway` 1 other, 2 aerialway_station, 3 cable_car, 4 chair_lift,
5 pylon, 6 zip_line; `airport` 7 other, 8 airport, 9 airport_gate, 10 apron, 11 helipad,
12 heliport, 13 international_airport, 14 runway, 15 seaplane_airport, 16 stopway,
17 taxilane, 18 taxiway.

#### Scenario: Cable car

- **WHEN** a cable car line is baked
- **THEN** its kind is 3

### Requirement: Barrier codes

The codes SHALL be: `barrier` 19 other, 20 barrier, 21 block, 22 bollard, 23 bump_gate,
24 cable_barrier, 25 chain, 26 cycle_barrier, 27 ditch, 28 entrance, 29 fence,
30 full-height_turnstile, 31 gate, 32 guard_rail, 33 hampshire_gate, 34 handrail, 35 hedge,
36 height_restrictor, 37 jersey_barrier, 38 kerb, 39 lift_gate, 40 planter, 41 sally_port,
42 stile, 43 swing_gate, 44 toll_booth.

#### Scenario: Fence

- **WHEN** a fence is baked
- **THEN** its kind is 29

### Requirement: Bridge, communication, emergency and manhole codes

The codes SHALL be: `bridge` 45 other, 46 aqueduct, 47 boardwalk, 48 bridge,
49 bridge_support, 50 cantilever, 51 covered, 52 movable, 53 trestle, 54 viaduct;
`communication` 55 other, 56 communication_line, 57 communication_tower,
58 mobile_phone_tower; `emergency` 59 other, 60 fire_hydrant; `manhole` 61 other, 62 drain,
63 manhole, 64 sewer.

#### Scenario: Bridge outline

- **WHEN** a bridge outline of class bridge is baked
- **THEN** its kind is 48

### Requirement: Pedestrian, pier and power codes

The codes SHALL be: `pedestrian` 65 other, 66 artwork, 67 atm, 68 bench, 69 information,
70 pedestrian_crossing, 71 post_box, 72 toilets, 73 vending_machine, 74 viewpoint; `pier`
75 other, 76 pier; `power` 77 other, 78 cable, 79 catenary_mast, 80 connection,
81 generator, 82 insulator, 83 minor_line, 84 plant, 85 portal, 86 power_line,
87 power_pole, 88 power_tower, 89 substation, 90 switch, 91 terminal, 92 transformer.

#### Scenario: Power line

- **WHEN** a power line is baked
- **THEN** its kind is 86

### Requirement: Quay, recreation and tower codes

The codes SHALL be: `quay` 93 other, 94 quay; `recreation` 95 other, 96 camp_site,
97 roller_coaster; `tower` 98 other, 99 bell_tower, 100 defensive, 101 lighting,
102 minaret, 103 observation, 104 siren, 105 watchtower.

#### Scenario: Bell tower

- **WHEN** a bell tower is baked
- **THEN** its kind is 99

### Requirement: Transit codes

The codes SHALL be: `transit` 106 other, 107 bicycle_parking, 108 bicycle_rental,
109 bus_station, 110 bus_stop, 111 ferry_terminal, 112 motorcycle_parking, 113 parking,
114 parking_entrance, 115 parking_space, 116 platform, 117 railway_halt,
118 railway_station, 119 stop_position, 120 subway_station.

#### Scenario: Bus stop

- **WHEN** a bus stop is baked
- **THEN** its kind is 110

### Requirement: Transportation, utility, waste and water codes

The codes SHALL be: `transportation` 121 other, 122 charging_station, 123 milestone,
124 motorway_junction, 125 street_cabinet, 126 street_lamp, 127 traffic_signals; `utility`
128 other, 129 gasometer, 130 pipeline, 131 reservoir_covered, 132 silo, 133 storage_tank,
134 utility_pole, 135 water_tower; `waste_management` 136 other, 137 recycling,
138 waste_basket, 139 waste_disposal; `water` 140 other, 141 breakwater, 142 dam,
143 drinking_water, 144 fountain, 145 weir.

#### Scenario: Weir

- **WHEN** a weir line is baked
- **THEN** its kind is 145

### Requirement: One geometry per infrastructure row

Both readers SHALL refuse an infrastructure row whose parts mix roles of different
geometries (point with line or ring, line with ring), a point row with more than one part or
a point part with other than one vertex, and a line part with fewer than two vertices,
naming the row group.

#### Scenario: Point and line in one row refused

- **WHEN** an infrastructure row holds a part of role point and a part of role line
- **THEN** both readers refuse the file, naming the row group

## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`, 7 `walls`,
8 `land_use`, 9 `road_points`, 10 `terrain_points`, 11 `infrastructure`; 0 is unknown. The
header's `layers` object and the dump SHALL use these names. A reader SHALL return rows of a
layer code it does not know as a layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 99
- **THEN** the reader returns them as layer `layer99` and reads the rest of the file

### Requirement: Rings with roles

Polygon features SHALL store their rings with the outer ring counter-clockwise and holes
clockwise in the x-east, y-north frame, the closing vertex not repeated, and each ring's
role, outer or hole, stated explicitly. A feature MAY have several outer rings. The role
table SHALL be 0 outer, 1 hole, 2 line, 3 point; roles 2 and 3 SHALL occur only in the
infrastructure layer, and both readers SHALL refuse them in any other layer, naming the row
group.

#### Scenario: Reader without area arithmetic

- **WHEN** a reader reads a polygon with a hole without computing signed areas
- **THEN** it tells the hole from the outer ring by the stated role

#### Scenario: Line role in the land use layer refused

- **WHEN** a land use row holds a part of role 2
- **THEN** both readers refuse the file, naming the row group

### Requirement: Dump feature lines

After the header the dump SHALL hold, for each layer in order of code,
`layer <name> <code> <features>`; for each feature `feature <index> block <block> kind
<kind>`, then `attr <column> <value>` per layer column the reader knows, sorted by name,
then per part `part outer <n>`, `part hole <n>`, `part line <n>` or `part point <n>` by its
role, followed by n lines `vertex <x> <y>` in absolute units.

#### Scenario: One square

- **WHEN** a file holds one building with one outer ring of four vertices
- **THEN** its dump ends with `part outer 4` followed by four `vertex` lines

#### Scenario: Point part

- **WHEN** a file holds a power tower at (500, 700)
- **THEN** its dump holds `part point 1` followed by `vertex 500 700`
