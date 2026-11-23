# Spec Delta

## ADDED Requirements

### Requirement: Water items per area

With water drawn, the views SHALL show: in Bangkok, the river as one continuous surface
under its bridges and Khlong Saen Saep as a continuous line; in Tokyo, the palace moats
with islands and inner edges open; in Osaka, Nakanoshima as an island between two rivers
and the castle moats around the keep grounds; in Kamikōchi, the Azusa River, Taisho Pond
and the streams; in Boston, the Charles River under its bridges and the pond in the
Common.

#### Scenario: Seamless river

- **WHEN** the Bangkok `overview` is judged
- **THEN** the river shows no line or gap across it anywhere in the box

### Requirement: Water and banks line up

Water SHALL not cover streets or buildings, and bridges SHALL cross water where the
views show rivers and moats.

#### Scenario: Water over a street

- **WHEN** water is drawn over a street that runs along a bank
- **THEN** the view fails "layers lining up"
