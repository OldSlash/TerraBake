# bake-land-use Specification

## Purpose

Defines how Overture's land use, the open land of `land` and the parking polygons of
`infrastructure` become the land use layer of a city file, one kind per use, so that the
ground between buildings shows what it is used for.

## Requirements

### Requirement: Kinds from land use

A land use feature SHALL get its kind by subtype, and where named by class:
residential → residential; developed commercial, retail, institutional → commercial;
developed industrial, resource_extraction → industrial; education → education; medical →
medical; religious → religious; cemetery → cemetery; recreation playground → playground;
other recreation, golf, winter_sports → sport; pedestrian → plaza.

#### Scenario: Pitch in a school

- **WHEN** a school ground and a pitch inside it are land use features
- **THEN** the school is baked with kind education and the pitch with kind sport, as two
  features

### Requirement: More kinds from land use

A land use feature SHALL further get: construction, landfill, developed brownfield →
construction; horticulture → garden; transportation → transport; military → military;
entertainment, campground → entertainment; agriculture, aquaculture → agriculture. Any
other land use feature that the green layer does not take SHALL get kind 0 and be counted
by subtype and class.

#### Scenario: Unknown subtype

- **WHEN** a land use feature has a subtype this table does not name
- **THEN** it is baked with kind 0 and the report lists its subtype and class

### Requirement: Green stays green

Land use features of subtype park and of class grass SHALL be left to the green layer and
skipped here without counting as drops.

#### Scenario: Park skipped

- **WHEN** a park is a land use feature
- **THEN** it is in the green layer and not in the land use layer

### Requirement: Open land and parking

Features of `land` with subtype shrub SHALL get kind shrub, with subtype sand kind sand,
with subtype wetland kind wetland; subtypes rock and glacier SHALL get the kinds of their
own requirement; other `land` features SHALL be skipped. Parking polygons of
`infrastructure` (subtype transit, class parking) SHALL get kind parking; other
infrastructure features SHALL be skipped. Other points and lines SHALL be dropped and
counted.

#### Scenario: Parking lot

- **WHEN** a parking polygon is in the infrastructure data
- **THEN** it is baked with kind parking

#### Scenario: Sand stays sand

- **WHEN** a `land` polygon has subtype sand
- **THEN** it is baked with kind sand

### Requirement: Merged per kind

Polygons of each kind SHALL be repaired where invalid, intersected with the box, merged
into one set per kind and split into one feature per connected polygon, keeping holes, and
then simplified with the land use tolerance (2.0 m). Different kinds SHALL NOT be merged.
A merged polygon SHALL be credited to every input inside it.

#### Scenario: Two touching schools

- **WHEN** two school grounds share an edge
- **THEN** they are baked as one feature of kind education, and the notice credits the
  sources of both

### Requirement: Failed merge kept and counted

If merging a kind fails, its polygons SHALL be baked unmerged and the failure counted.

#### Scenario: Merge fails

- **WHEN** merging the parking of an area raises a geometry error
- **THEN** the unmerged parking polygons are baked and one failed merge is counted

### Requirement: Rock and glacier kinds

Features of `land` with subtype rock SHALL get kind scree when their class is scree or
shingle and kind rock otherwise; features with subtype glacier SHALL get kind glacier.

#### Scenario: Scree slope

- **WHEN** a `land` polygon has subtype rock and class scree
- **THEN** it is baked with kind scree, not sand

#### Scenario: Bare rock

- **WHEN** a `land` polygon has subtype rock and class bare_rock
- **THEN** it is baked with kind rock

#### Scenario: Glacier

- **WHEN** a `land` polygon has subtype glacier
- **THEN** it is baked with kind glacier

### Requirement: Terrain features not counted as drops

Points and lines of `land` subtypes physical and rock SHALL be left to the terrain point and
wall layers and SHALL NOT be counted as drops of the land use layer.

#### Scenario: Peak in the land data

- **WHEN** the raw data holds a peak point
- **THEN** the land use report counts no drop for it

### Requirement: Car parks below the ground

A parking polygon that the source puts on a level below 0 SHALL keep only what lies beside the parks, the grass and the woods of its
tile. One of which nothing is left SHALL be dropped and counted as "underground". No other land use SHALL be cut or dropped for its level.

#### Scenario: Park above an underground car park

- **WHEN** a car park with level −1 lies beneath a park with ponds and paths
- **THEN** the park is drawn with its grass, and no parking covers it

#### Scenario: Car park on the ground

- **WHEN** a car park with no level, or with level 0, lies in a park
- **THEN** it is baked as it is mapped

#### Scenario: Sunken plaza

- **WHEN** a pedestrian area or a platform with level −1 lies beside a park
- **THEN** it is baked as it is mapped, for the level is only an order of drawing there
