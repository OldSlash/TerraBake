# Spec Delta

## MODIFIED Requirements

### Requirement: Run resumed from the tiles done

A tile SHALL count as done when its release, grid, tile settings and tool match the plan and its base file, required sources and requested extras are valid and agree. A piece SHALL get its marker only when every one of its tiles is done. A restart SHALL skip a marked piece without reading its tiles, repair incomplete tiles only in the other pieces, reuse complete raw fetches, and remove no raw file outside the active piece.

#### Scenario: Stopped during a step
- **WHEN** the run is stopped while the third step of a piece bakes and started again
- **THEN** it bakes that step's tiles and the later ones only, without fetching the piece
  again, and the finished grid equals that of an uninterrupted run, file by file

#### Scenario: Stopped during a fetch
- **WHEN** the run is stopped while a piece is fetched and started again
- **THEN** the piece's fetch goes on from the types it had finished, the piece is baked, and the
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
