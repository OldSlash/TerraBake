# Spec Delta

## ADDED Requirements

### Requirement: No credit on screen

The viewer SHALL draw no credit line, licence link or file hash on the page, in any mode
and for any file, city or terrain. The SHA-256 of the loaded city file SHALL be kept in the
page's state for tools that need it.

#### Scenario: Nothing written over the map

- **WHEN** any file is shown, with or without `?still=1` and with or without terrain
- **THEN** no attribution line, licence link or hash appears on the page, and no button
  shows them

#### Scenario: Hash for tools

- **WHEN** a file has been read
- **THEN** `window.viewerState.sha256` holds the SHA-256 of the loaded city file

## MODIFIED Requirements

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, which loads the terrain file next
to the city file (`<area>.terrain.parquet` for `<area>.city.parquet`), with
`?terrain=<path>`, or after the terrain switch is turned on. Without any of these it
SHALL draw exactly as before.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel over the
  whole picture

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

### Requirement: Markings only on request

The viewer SHALL draw road markings only with `?markings=1` or after the markings switch
is turned on. Without either it SHALL draw exactly as before.

#### Scenario: No markings asked for

- **WHEN** a view of Tokyo is shot without `?markings`
- **THEN** its image equals the accepted image of the same view pixel for pixel over the
  whole picture

### Requirement: Level roads only with terrain

Without terrain the viewer SHALL draw roads, rail and markings exactly as before this
change.

#### Scenario: Views without terrain unchanged

- **WHEN** every named view is shot without terrain, with and without markings
- **THEN** each image equals the newest accepted image of the same view over the whole
  picture

## REMOVED Requirements

### Requirement: Credit and file identity on screen

**Reason**: The owner took the credit text off the map altogether; the viewer and its
screenshots stay on this machine, where no notice is owed.
**Migration**: The credit stays in each file's header and notice; the file's SHA-256 is in
`window.viewerState.sha256` and in the screenshot record.
