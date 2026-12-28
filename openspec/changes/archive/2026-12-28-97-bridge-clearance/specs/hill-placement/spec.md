# Spec Delta

## ADDED Requirements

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
