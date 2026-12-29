# hill-placement Specification

## Purpose

Makes streets, houses and water sit on hills about as they do in reality: one ground they all agree on, houses that show their
storeys on a slope, even streets, level water, and a check of all that against photographs.

## Requirements

### Requirement: One ground for everything

With terrain, streets, houses, water and the land between them SHALL be placed on one shaped ground, worked out from the terrain file.
The terrain file SHALL NOT change. The shaped ground SHALL be the same in a joined file and in its tile set, in whatever order the streets
come, and in every look. Stairs, paths and trails SHALL NOT shape it. In flat country only the water SHALL be shaped.

#### Scenario: Street and the land beside it

- **WHEN** a street on level land is looked at where the elevation has small bumps
- **THEN** the land meets both edges of the street without a bank or a ditch

#### Scenario: Flat city

- **WHEN** Bangkok is opened with terrain
- **THEN** its ground is that of the terrain file but for the water, and no part of it is drawn finer

### Requirement: Nothing comes through a house

No ground SHALL show on or above the roof of a house: where the ground has a hill of its own inside the outline, the roof SHALL stand above it.

#### Scenario: Mound beneath a house

- **WHEN** the terrain file has a mound inside the outline of a house that is higher than its roof
- **THEN** the roof stands a storey above the mound, and the ground along the outline stays as it is

### Requirement: House on a slope

A house SHALL reach down to the lowest ground along its whole outline, and its roof SHALL stand at least one storey above the highest
ground along the outline, or all of it when the house is lower than a storey. A height the file only assumes SHALL count from the middle
between the lowest and the highest ground, one that is known from the lowest. The roof SHALL be level and keep the shape it has on
level ground. On level ground a house SHALL have the height the file gives it.

#### Scenario: House lower than the slope beneath it

- **WHEN** a house of 6 m stands where the ground rises by 7 m from one side to the other
- **THEN** a whole storey shows above the ground on the high side, and its foot does not float on the low side

#### Scenario: House of an assumed height

- **WHEN** a house whose height nobody knows stands where the ground rises by 5 m
- **THEN** its roof lies as high above the middle of the slope as the assumed height says

#### Scenario: Row along a steep street

- **WHEN** houses stand wall to wall along a street that climbs
- **THEN** each has its own level foot and roof, and the row climbs in steps

#### Scenario: House on level ground

- **WHEN** a house of 12 m stands on level ground
- **THEN** it is 12 m high

### Requirement: Building that climbs in steps

Where the ground rises by more than 12 m under one outline and the building is less than half as high as that, it SHALL be drawn as two to
five houses one above another, cut across the slope, that look as the building they are of. A house too shallow for two SHALL keep one roof.

#### Scenario: Terraced building on a steep slope

- **WHEN** a building of 6 m covers 40 m up a slope that rises by 20 m
- **THEN** it is drawn as three houses, each with its own foot and roof, and not as one block of 22 m

#### Scenario: High building on the same slope

- **WHEN** a building of 30 m stands there
- **THEN** it has one level roof

### Requirement: Street on a slope

A street SHALL be level across and climb evenly: bumps that only the elevation model has SHALL NOT show, and a crest the street really
has SHALL stay. A walk beside a street SHALL climb with it, except where the data has stairs or the walk leaves the street.

#### Scenario: Sidewalk beside a climbing street

- **WHEN** a sidewalk runs along a street that climbs a hill
- **THEN** at every place it lies at the height of the street

#### Scenario: Stairs beside a street

- **WHEN** the data has stairs from a street up to a house
- **THEN** they climb by themselves and do not follow the street

### Requirement: Road that turns back beside itself

Where two stretches of one road on the ground run against one another nearer than the road is wide, with 60 m of road or more between them,
the whole road SHALL be as narrow as that leaves it room with a metre for a wall on both sides, but at least half as wide as its class.

#### Scenario: Turns of a mountain pass

- **WHEN** the stretches of a road of 12 m lie 9 m apart in a turn
- **THEN** the road is 7 m wide, and no wall of the upper stretch stands on the lower one

#### Scenario: Winding road with room

- **WHEN** no two stretches of a road lie nearer than it is wide and 2 m
- **THEN** it is as wide as its class

### Requirement: Level water

A water area that no water line runs in SHALL be level. Any other SHALL be level from bank to bank, fall along its course and never
climb. What an elevation model has kept of a bridge SHALL NOT lift the water, and a dock pumped dry SHALL NOT pull it down. A stream that is
only a line SHALL lie on the ground as it is.

#### Scenario: River under a bridge

- **WHEN** the terrain file has points tens of metres high in a river, under a bridge
- **THEN** the river is level there

#### Scenario: Mountain stream

- **WHEN** a stream falls by 30 m along 200 m
- **THEN** it is drawn falling, and not as a level surface

#### Scenario: Stream through a culvert

- **WHEN** a water line passes under a hill
- **THEN** no trench is dug through the hill

### Requirement: Stairs told from ramps

In the natural look a flight of stairs SHALL be drawn with treads across the way, near enough for a tread to be seen.

#### Scenario: Flight between two streets

- **WHEN** a flight of stairs and a sloping path are looked at from 100 m away
- **THEN** the stairs show treads and the path does not

### Requirement: Hills judged by photographs

Every place this capability is changed for SHALL be compared with photographs from open sources whose licence is known, by three to six
features written down before the work. The likeness is rough: no comparison by pixels and no detail SHALL be asked for. A change SHALL be
accepted when every place is like its photographs, or partly like them with what is missing and why, and none is worse than before.

#### Scenario: Houses that keep their storeys

- **WHEN** a photograph shows houses of several storeys in steps up a hill, and the drawing shows them in steps with a storey or more
  above the street, without the real number of storeys
- **THEN** the feature "houses step up the hill and show their fronts" is "yes"

#### Scenario: Place without a usable photograph

- **WHEN** no open photograph shows the slope of a place
- **THEN** the record says so, and the place does not count as accepted by photograph

### Requirement: Full contact at a street entrance

A side street on a slope SHALL meet the main street across the entire open mouth. The two corners and any connected walks SHALL meet at their respective surface heights without a lip, hole or strip of exposed ground.

#### Scenario: Street entering from uphill

- **WHEN** a steep side street meets a road that climbs along a hillside
- **THEN** both edges of the entrance join the main road even where one corner is higher than the other

### Requirement: Continuous approaches to a fixed deck

The ground approach SHALL meet the deck without an artificial bump or dip from the terrain beneath the bridge. The deck anchors, the recorded vertical profile and genuine changes of grade SHALL stay in place. So does a hump that another way crosses evenly, and a dip in which the deck itself ends.

#### Scenario: Raised terrain under an approach

- **WHEN** the terrain model includes part of a bridge near its end
- **THEN** the approach reaches the deck once without rising above it and dropping back at the joint

#### Scenario: A bridge kept in the terrain model over what passes beneath

- **WHEN** tracks or a street would climb into the underside of the bridge and come down again behind it
- **THEN** they run on straight from one foot of the hump to the other and the deck stays at its height

#### Scenario: A street that comes out of flat country

- **WHEN** a street has places in a square of the ground that is drawn flat and places beside it
- **THEN** its heights are evened out over all of them alike and no pit lies at the border

### Requirement: Exposed building bases on slopes

When placement adds visible height solely to reach the ground, the wall SHALL have rows of windows only for whole storeys, counted from the roof down, and what is left under the lowest one, of what was added, SHALL read as a base without windows. The base SHALL be lower than a storey and no higher than what was added. What the height counts from SHALL stay as it is, and the roof SHALL clear the ground. A look that draws no windows needs no base.

#### Scenario: Downhill wall

- **WHEN** a low building on a slope needs a deeper wall on its downhill side
- **THEN** the downhill wall reaches the ground, the extra depth appears as a base, whole rows of windows stand above it and the uphill frontage remains visible

#### Scenario: Room for a storey more on the low side

- **WHEN** the slope adds more than the height of a storey to a house
- **THEN** the low side has a row of windows more, and no blank wall as high as a storey stands under it

#### Scenario: Same building on level ground

- **WHEN** the ground is level under the outline
- **THEN** the building keeps its given height without an extra base

### Requirement: Continuous outlines on stepped buildings

Where a building climbs in steps, its parts SHALL preserve the footprint, courtyards and visible continuity of the building. There SHALL be no open seam, doubled wall or isolated sliver at a step, and no wall across a yard, closed or open to one side.

#### Scenario: Long narrow building across uneven ground

- **WHEN** adjoining sections meet at different roof heights
- **THEN** the higher wall closes the step, the lower section meets it and the original outside edge continues through the joint

#### Scenario: Building around a yard

- **WHEN** a cut runs through both wings of a building around a yard
- **THEN** it parts the wings, and the yard stays open from one side to the other
