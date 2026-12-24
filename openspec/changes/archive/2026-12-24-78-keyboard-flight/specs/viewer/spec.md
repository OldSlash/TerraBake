# Spec Delta

## MODIFIED Requirements

### Requirement: Moving around

The viewer SHALL let the user pan, zoom and tilt with the mouse, and move forward, back,
sideways, up and down with the keyboard.

#### Scenario: Keyboard flight

- **WHEN** the user holds the forward key
- **THEN** the camera moves forward over the map at a speed that grows with its distance from what it
  looks at

## ADDED Requirements

### Requirement: Same keyboard speed on every map

The speed of the keyboard flight SHALL follow the distance between the camera and the ground it looks
at, and SHALL NOT depend on how high the ground lies over the sea. A key held for a second SHALL move
the camera by 0.6 to 1.2 of that distance, but never by less than 80 m. Where the distance leaps, as
behind a ridge, the speed MAY take up to a second to follow it.

#### Scenario: City by the sea and mountain lake

- **WHEN** the forward key is held for 3 s from the same height over the ground, with the same tilt,
  over Bangkok and over an area whose ground lies above 2 500 m
- **THEN** the two ways differ by less than 10 %

#### Scenario: Over the streets

- **WHEN** the camera stands 40 m over a street and the forward key is held for a second
- **THEN** it moves at least 80 m

### Requirement: Keyboard flight without jerks

The keyboard flight SHALL gather speed when a key goes down and run out when it goes up, each within
0.4 s, and its speed SHALL NOT jump where the ground or a building under the view rises or falls.

#### Scenario: Key let go

- **WHEN** the forward key is let go in full flight
- **THEN** the camera slows down over several frames and stands still after 0.4 s at the latest

#### Scenario: Over a ridge

- **WHEN** the camera flies over a ridge with the forward key held
- **THEN** the way from one frame to the next changes by less than 10 %

#### Scenario: Window loses the keyboard

- **WHEN** the window loses the focus while a key is held
- **THEN** the camera runs out as if the key had been let go

### Requirement: Keyboard flight at any frame rate

The way the keyboard flight goes in a given time SHALL be the same at 30, 60 and 120 frames a second,
within 5 %.

#### Scenario: Slow and fast display

- **WHEN** the same key is held for 2 s at 30 and at 120 frames a second from the same place
- **THEN** the camera ends within 5 % of the same way
