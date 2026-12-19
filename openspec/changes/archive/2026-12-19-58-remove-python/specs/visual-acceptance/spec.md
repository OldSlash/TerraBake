# Spec Delta

## MODIFIED Requirements

### Requirement: Views on tile corners

Each test area SHALL have named views aimed at a corner of its 1 000 m tiles where a
landmark crosses a tile border, written by `citybake-dev views` from the fetched data:
Tokyo `seam-expressway` (the Inner Circular Route), Boston `seam-river` (the Charles
River) and `seam-harbour` (Fort Point Channel), Bangkok `seam-river` (the Chao Phraya),
Osaka `seam-river` (the Dojima River) and Kamikōchi `seam-switchback` (a switchback
trail), each recording its landmark as the other views do.

#### Scenario: Corner views exist

- **WHEN** `views.json` is read by its test
- **THEN** the target of each of these views, projected with its area's system, lies
  within 0.1 m of a corner of the area's 1 000 m tiles that is shared by four of its tiles,
  and its camera lies between 550 and 650 m from its target

#### Scenario: Landmark across a border

- **WHEN** the landmark of a corner view is read from the fetched data by its test
- **THEN** it crosses a tile border less than 500 m from the view's corner
