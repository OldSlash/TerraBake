# Spec Delta

## ADDED Requirements

### Requirement: Flights looked through

A change to what the viewer draws SHALL be judged on flights as well as on pictures: each test area
in each look, with the camera moving forward, sideways, turning, rising and zooming, near the ground
and from afar. Each flight SHALL be recorded frame by frame, at the steps of slow motion and at the
speed the page itself moves.

#### Scenario: Blinking that no picture shows

- **WHEN** every screenshot of a view passes and a wall changes its colour from frame to frame while
  the camera moves
- **THEN** the flight fails "no flicker" and the place is named in the record

### Requirement: Marked places looked at

Every place the recorder marks, and every fifth frame of each flight, SHALL be looked at by someone
who did not write the fix; a flight SHALL NOT pass from the recorder's numbers alone.

#### Scenario: A place marked and judged

- **WHEN** the recorder marks a square of 40 × 40 pixels in which the same pixel blinks in more than
  2 of 40 frames
- **THEN** its enlarged strip is looked at and the record says what it shows and whether it is put
  right

### Requirement: Nothing of a recording is kept

Frames, videos and strips SHALL be deleted once they have been judged. What stays of them is the
record in `acceptance.md`: numbers and words.

#### Scenario: After the acceptance

- **WHEN** a change's flights have been judged
- **THEN** the folder of the recorder is empty and git lists no picture and no video
