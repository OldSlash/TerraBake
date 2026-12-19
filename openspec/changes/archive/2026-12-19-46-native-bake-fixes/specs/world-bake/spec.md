# Spec Delta

## ADDED Requirements

### Requirement: Marked pieces checked again on request

With `--recheck` a world run, by either baker, SHALL check the tiles of marked pieces as it
checks those of the others, SHALL remove the marker of a piece holding a tile that is not
done, and SHALL work on that piece as on one without a marker.

#### Scenario: Damaged page in a marked piece

- **WHEN** a stored group of a tile of a marked piece is damaged and the run is started
  again with `--recheck`
- **THEN** the piece's marker is removed, the tile is baked again from the piece's fetch,
  the other tiles of the piece keep their bytes, and the piece is marked again

#### Scenario: Nothing wrong

- **WHEN** a finished plan is run again with `--recheck`
- **THEN** every tile is read, none is baked, and every marker is as it was

## MODIFIED Requirements

### Requirement: Run resumed from the tiles done

A tile SHALL count as done when its release, grid, tile settings and tool match the plan and its base file, required sources and requested extras are valid and agree. A piece SHALL get its marker only when every one of its tiles is done. A restart SHALL skip a marked piece without reading its tiles, repair incomplete tiles only in the other pieces, reuse complete raw fetches, and remove no raw file outside the active piece.

#### Scenario: Stopped during a step
- **WHEN** the run is stopped while the third step of a piece bakes and started again
- **THEN** it bakes that step's tiles and the later ones only, without fetching the piece
  again, and the finished grid equals that of an uninterrupted run, file by file

#### Scenario: Stopped during a fetch
- **WHEN** the run is stopped while a piece is fetched and started again
- **THEN** the unfinished fetch is removed, the piece is fetched again and baked, and the
  finished grid equals that of an uninterrupted run, file by file

#### Scenario: Marked piece skipped
- **WHEN** a tile of a marked piece is deleted and the run is started again without
  `--recheck`
- **THEN** the piece counts as done, no file of it is read or written, and the run goes on
  with the first piece that has no marker

#### Scenario: Missing selected data after a completed piece
- **WHEN** a marked piece contains a tile with a missing or corrupt requested companion and
  the run is started again with `--recheck`
- **THEN** resume restores the incomplete output, rechecks the companion before cleanup and
  preserves complete neighbours

#### Scenario: Additional fields requested
- **WHEN** a new plan targets the same base tiles and requests building materials in addition to previously baked street names
- **THEN** a names-only companion fails the new completion check and the resulting companion advertises both requested options

#### Scenario: Existing base-only grid
- **WHEN** the matching plan requests no extras and the base tile and its sources pass validation
- **THEN** absence of optional companions causes no fetch or rebake
