# Spec Delta

## ADDED Requirements

### Requirement: Memory of a tile set let go

Once nothing is left to work out for a set of tiles, the page SHALL let go of the bytes of its tiles, as it does for a joined map. A switch that needs them
SHALL read them again. Where a tile has been baked anew meanwhile, the set SHALL be opened anew and SHALL NOT be drawn from old and new tiles together.

#### Scenario: Set at rest

- **WHEN** the set of an area has come to rest and all its looks are worked out
- **THEN** the page holds the bytes of none of its tiles

#### Scenario: Terrain switched after that

- **WHEN** the terrain of that set is switched off and on again
- **THEN** the set is drawn as before

#### Scenario: Tile baked anew

- **WHEN** a tile of that set is baked anew and the terrain is switched
- **THEN** the set is opened anew

### Requirement: Moving on over a large set

When the tiles are chosen anew, the viewer SHALL NOT read a tile again whose rows it still holds, SHALL show the old picture until the new one is there, and
SHALL hold nothing of the tiles outside the new window once it rests.

#### Scenario: Half a window farther

- **WHEN** the target moves so that half of the tiles are in both windows
- **THEN** only the other half is read, and at no moment is the picture empty

### Requirement: Memory of a set measured

`viewer/tools/memory.mjs` SHALL take a set of tiles in place of a joined map, with terrain or without, and SHALL give for a set larger than its window the
peak of a move to another window beside those of the opening, the flight and the looks.

#### Scenario: Set without terrain

- **WHEN** the tool is run for the Bangkok set of 100 km, which has no terrain tiles
- **THEN** it gives its line, with the peak of the move

### Requirement: Window of a set drawn light

Drawn light, the viewer SHALL load the tiles of a set within a window of 6 000 m around the camera's target, unless the address gives another (`?window=`); drawn in full
the window SHALL stay 10 000 m. A set that is wider than its window SHALL open over the middle of what is loaded. Where the camera has gone beyond the last tiles of
the set, the picture SHALL stay as it is and nothing SHALL be worked out until it has moved on.

#### Scenario: Set of an area on a telephone

- **WHEN** the set of an area of 10 km is opened drawn light
- **THEN** 36 of its 100 tiles are loaded, and the next ones as the camera moves on

#### Scenario: Window asked for

- **WHEN** the same set is opened drawn light with `&window=10000`
- **THEN** all its tiles are loaded

#### Scenario: Beyond the last tiles

- **WHEN** the camera is moved 30 km away from the set
- **THEN** no thread works, and the map is there again when the camera comes back
