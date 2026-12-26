# road-photo-acceptance Specification

## Purpose

Makes "it looks like the real place" a repeatable check for roads, bridges and junctions: which pictures of reality count, what
is looked for in them, how a place is judged, and what the reviewer is shown.

## Requirements

### Requirement: Pictures of reality from open sources

Every place a road change works on SHALL have at least one picture of the real place: a photograph, an aerial or a satellite
image from an open source whose licence is known. The record SHALL name for each its source, author, licence and address. The
pictures SHALL stay out of git. A place without a usable picture SHALL NOT count as accepted by photograph.

#### Scenario: Place with a photograph

- **WHEN** the record of a place is read
- **THEN** it names at least one picture with its source, author, licence and address

#### Scenario: Nothing found

- **WHEN** no open picture shows what a place is about
- **THEN** the record says so, and the place is judged only against the drawing of before

### Requirement: Features written down first

Before a place is worked on, the record SHALL list three to six features seen in its pictures that a viewer of the map would
notice, each as a statement that is true or false of a drawing. They SHALL be about shape and arrangement: what is one surface,
what is separate, what is wider, what stands where. Railings, lamps, colours, traffic and texture SHALL NOT be features.

#### Scenario: Features of a bridge

- **WHEN** a bridge with sidewalks is written down
- **THEN** its features are of the kind "road and walks are one deck" or "no support stands in the river between the banks and
  the island", and not of the kind "the railing has five bars"

### Requirement: Judged by likeness

The reviewer SHALL look at the drawing of a place beside its pictures, from about the same direction, and give each feature
"yes", "partly" or "no" and the place a verdict: "like", "partly like" or "not like". A place is "like" when no feature is "no"
and at most one is "partly". The likeness is rough: no comparison by pixels, no measured outline and no detail SHALL be asked for.

#### Scenario: Rough likeness is enough

- **WHEN** a bridge is drawn as one deck of about the right width, with walks on it and supports near where they stand, and
  without its arches
- **THEN** it is "like"

#### Scenario: Walk beside its bridge

- **WHEN** a sidewalk of a bridge is drawn as a narrow bridge of its own beside the roadway
- **THEN** the feature "road and walks are one deck" is "no" and the place is not "like"

### Requirement: What is accepted

A road change SHALL be accepted when every place it works on is judged "like", or is "partly like" with what is missing and why
in the record, and no place is worse than in the drawing of before. The record SHALL give the verdict before and after.

#### Scenario: One place worse

- **WHEN** a rule makes most places better and one place worse
- **THEN** the change is not accepted until the rule is changed, narrowed or dropped, or that place is as good as before

### Requirement: Places kept for the end

At least six of the places SHALL be chosen, with their features, before the work begins and SHALL NOT be used to tune a rule.
They are looked at when a stage is finished.

#### Scenario: Rule fitted to its places

- **WHEN** a finished stage improves the places it was tuned on and makes one of the kept places worse
- **THEN** the stage is not finished

### Requirement: Page before and after with the real place

The result SHALL be shown as one HTML page with every place before and after, one picture over the other with a curtain, and
beneath each pair the pictures of the real place with author, licence and a link, the features and the verdict. The page SHALL
open from the disk without a server and without the network, and SHALL stay out of git.

#### Scenario: Place on the page

- **WHEN** the page is opened from the disk and a place is looked at
- **THEN** the curtain moves between before and after, and the photograph of the place stands beneath with its credit

#### Scenario: Picture missing

- **WHEN** a picture of reality named in the list cannot be read
- **THEN** the tool ends with an error that names the place and the file
