## ADDED Requirements

### Requirement: Markings only on request

The viewer SHALL draw road markings only with `?markings=1` or after the markings switch
is turned on. Without either it SHALL draw exactly as before.

#### Scenario: No markings asked for

- **WHEN** a view of Tokyo is shot without `?markings`
- **THEN** its image equals the accepted image of the same view pixel for pixel above the
  credit strip

### Requirement: Which stretches carry markings

Markings SHALL be drawn on road stretches of the classes motorway, trunk, primary,
secondary, tertiary, residential and unclassified (links included), on the ground and on
decks, and SHALL NOT be drawn on tunnel, indoor or covered stretches, on other classes,
or on rail.

#### Scenario: Footway without lines

- **WHEN** a footway and a tertiary road are drawn with markings on
- **THEN** the tertiary road carries a centre line and the footway carries none

### Requirement: Lanes from the drawn width

The number of lanes per direction SHALL be the drawn half width divided by the lane width
(3.25 m to start with) rounded down, at least 1; on a one-way stretch, the drawn width
divided by the lane width, rounded down, at least 1.

#### Scenario: Lanes of a primary road

- **WHEN** a two-way primary road is drawn 14 m wide
- **THEN** it has 2 lanes in each direction, measured as the number of lane lines plus one
  on each side of the centre line

### Requirement: Lines along the road

A two-way stretch at least 5.5 m wide SHALL carry a centre line, solid on trunk, primary
and secondary roads and dashed on the others; lanes of one direction SHALL be separated
by dashed lines; motorway, trunk and primary stretches SHALL carry a solid line along both
edges. Lines SHALL be 0.15 m wide and dashes 5 m long with 5 m gaps (starting values),
measured on the local plane.

#### Scenario: Narrow street

- **WHEN** a two-way residential street is drawn 5 m wide
- **THEN** it carries no centre line

#### Scenario: Motorway carriageway

- **WHEN** a one-way motorway stretch is drawn 10 m wide
- **THEN** it carries solid lines along both edges and two dashed lines between its three
  lanes

### Requirement: Crosswalks at crossing points

At each crossing point with marking 2 to 8 that lies within half its width plus 1 m of a
marked stretch's line, the viewer SHALL draw a crosswalk across the stretch's full drawn
width, 4 m along the road, patterned by the marking: stripes along the road for 2
(marked), 3 (zebra) and 4 (ladder, with a bar along each side), two bars for 5 (lines),
dashed bars for 6 and 7, and a filled area for 8. Markings 0, 1 and 9 SHALL draw nothing.

#### Scenario: Zebra on a tertiary road

- **WHEN** a crossing point with marking 3 lies on the line of a tertiary road drawn 10 m
  wide
- **THEN** stripes 4 m long, parallel to the road and centred on the point, repeat across
  its whole 10 m width

#### Scenario: Unmarked crossing

- **WHEN** a crossing point has marking 1
- **THEN** nothing is drawn at it

### Requirement: Stop and give-way lines

At each stop point on a marked stretch the viewer SHALL draw a solid line 0.45 m wide
across the full drawn width, perpendicular to the road at the point; at each give-way
point a dashed line of the same width.

#### Scenario: Stop line across a street

- **WHEN** a stop point lies on a residential street drawn 7 m wide
- **THEN** a solid line 7 m long and 0.45 m wide crosses the street at the point

### Requirement: Markings in two draws

Markings on the ground SHALL be one mesh drawn after the ground ribbons without writing
depth; markings on decks SHALL be one mesh on the deck tops, drawn with the depth buffer
and pushed toward the camera by polygon offset.

#### Scenario: Draw calls

- **WHEN** the Tokyo overview is shown with markings
- **THEN** the counters show two draw calls more than without them

### Requirement: Markings on terrain

When terrain is shown, ground markings SHALL be cut and placed on the ground like the
other flat layers, and deck markings SHALL follow their deck.

#### Scenario: Street on a slope

- **WHEN** a marked street climbs a slope with terrain shown
- **THEN** its lines lie on the street over their whole length, without parts hidden under
  the ground
