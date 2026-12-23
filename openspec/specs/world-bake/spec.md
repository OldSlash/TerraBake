# world-bake Specification

## Purpose

Chooses the tiles of the world to bake and bakes them into the grid in pieces and steps,
each fetched, baked and cleared in turn, so that the raw data never has to fit on the disk
at once and a stopped run goes on where it stopped.

## Requirements

### Requirement: Plan of the land

`terrabake world plan <name>` SHALL, by default, take every cell of `world.toml`'s size that
holds land of the outline it names, widened by its coast margin, outside the excluded
countries, and the tiles that meet those cells. It SHALL write each piece as an area file of
`tiles` into the plan `<name>`, with the release, and SHALL fetch no map data.

#### Scenario: Excluded country
- **WHEN** the plan is made with a country excluded
- **THEN** no piece holds a tile of a cell whose land lies in that country alone

#### Scenario: Open sea
- **WHEN** the plan is made for a box of sea and coast
- **THEN** no tile of a cell farther from land than the coast margin is in a piece

#### Scenario: Excluded country at the pole
- **WHEN** the plan is made with a country excluded whose outline reaches the pole and the
  antimeridian
- **THEN** no cell whose land lies in that country alone is in the plan, the rows of cells at
  the pole included

#### Scenario: Coast shared with an excluded country
- **WHEN** the land outline and an excluded country's outline follow the same coast
- **THEN** a coastal cell whose land lies in that country alone is not in the plan, and a cell
  that also holds land of another country is

### Requirement: Tiles chosen on the command line

`--box` (repeatable) SHALL keep the land cells in the boxes, `--cells <file>` and
`--tiles <file>` SHALL add exactly the cells or tiles the file lists, `--skip-tiles <file>`
SHALL remove the tiles it lists from any choice, and with any of the first three the
default rule SHALL be off.

#### Scenario: Tiles from a file
- **WHEN** a plan is made with a file of three tiles
- **THEN** the plan holds exactly those three tiles, even where there is no land

#### Scenario: Skipped tiles
- **WHEN** a plan of a box is made with a skip file naming two of its tiles
- **THEN** the plan holds the box's other tiles

### Requirement: Country chosen

`--country <code>` (repeatable, ISO 3166-1 alpha-3) SHALL keep the land cells that hold land
of those countries in the outline of countries, and SHALL be refused, naming the code, when
the outline has no such country. With `--country` the excluded countries of `world.toml`
SHALL NOT apply to the countries named.

#### Scenario: One country
- **WHEN** a plan is made with `--country` naming one country
- **THEN** every cell of the plan holds land of that country, and every cell that does is in
  the plan

#### Scenario: Unknown code
- **WHEN** a plan is made with a code the outline does not have
- **THEN** the command exits with code 1 naming the code and writes no plan

### Requirement: Lines of a tile file

A line of a tile file SHALL be `strip i j`, or `longitude latitude` for the tile holding the
point (in a cell file, the cell); `#` starts a comment. A cell's corner off the cell grid, or
a line of neither form, SHALL be refused, naming the line.

#### Scenario: A point
- **WHEN** a line gives a longitude and a latitude
- **THEN** the plan holds the tile of the strip of that longitude that contains the point

#### Scenario: Bad line
- **WHEN** a line of a tile file holds neither three integers nor two numbers
- **THEN** the command exits with code 1 naming that line and writes no plan

### Requirement: Pieces of bounded download

A piece SHALL be a group of the plan's tiles whose download, computed from the release's
footers, is at most `world.toml`'s limit; a block over it SHALL be split, down to 1°, and a
1° block still over it SHALL be kept and named in the summary.

#### Scenario: Dense block split
- **WHEN** a 10° block would download more than the limit
- **THEN** it is planned as several pieces, together holding the same tiles

### Requirement: Plan summary

The plan SHALL write and print the release, the number of pieces, cells and tiles, their
km², the download per piece and in total, the outline used, and the estimated size of the
output, marked as an estimate.

#### Scenario: Summary read before running
- **WHEN** a plan has been made
- **THEN** the summary gives each value above, and no raw data has been written

### Requirement: Pieces baked in steps

`terrabake world run <name>` SHALL for each unfinished piece of the plan fetch the plan's
release once, bake the piece's missing tiles in steps of `world.toml`'s number of chunks,
each step placed in the grid as one grid bake of a list of tiles, and remove the piece's raw
data when every tile of the piece is done. `--pieces N` SHALL stop after N pieces,
`--keep-raw` SHALL keep the raw data, `--workers` SHALL be the bake's. It SHALL print how
many tiles are done and how many are left.

#### Scenario: Two neighbouring pieces
- **WHEN** two neighbouring pieces have been run
- **THEN** a road cut at their border has its anchors in both tiles, and no raw data of
  either remains

#### Scenario: A newer release appears
- **WHEN** the catalogue names a newer release than the plan's
- **THEN** the run still fetches the plan's release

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

### Requirement: Tiles baked again

A plan of chosen tiles SHALL run into a grid that already holds them, from the release the
plan names, and the grid SHALL replace each such tile with the new one. The plan's release
MAY differ from that of the tiles it replaces and of their neighbours. A plan's progress
SHALL depend only on the grid and the plan's own markers.

#### Scenario: Deleted tile
- **WHEN** one tile of a finished grid is deleted, and a plan of that tile is made and run
- **THEN** the tile is back with the bytes it had, and no other tile has changed but in a
  header at the seams

#### Scenario: Newer release
- **WHEN** a plan of ten tiles names a newer release than the grid's tiles
- **THEN** those ten tiles carry the newer release, every other tile is unchanged but in a
  header at the seams, and the grid's `set.json` lists both releases

### Requirement: Seams of the grid checked

A tool SHALL check every border between two tiles of the same strip that the grid holds: a
cut end of a line in one tile SHALL meet a cut end of the same line at the same point in the
neighbour, and the anchors stored for it (`cut_anchors`, `anchorless_rows`) SHALL equal
those computed from both tiles' lines joined. It SHALL list each failing border with both
tiles and the line, and count the borders checked.

#### Scenario: Bridge across a tile border
- **WHEN** a bridge's deck crosses the border of two tiles and both tiles are in the grid
- **THEN** both tiles hold the cut end at the same point, and the stored anchors equal those
  of the joined line

#### Scenario: Tile baked again beside its neighbour
- **WHEN** one of two such tiles is baked again, from the same release or a newer one
- **THEN** the check passes, and the neighbour's header holds the anchors of the new tile's
  line

#### Scenario: Neighbour missing
- **WHEN** a tile's neighbour is not in the grid
- **THEN** the border is reported as open, not as failing, and counted apart

### Requirement: Disk checked before a piece

Before a piece the run SHALL compare the free space with what the piece needs and the space
`world.toml` keeps free, and SHALL stop, naming both figures, when it is not enough.

#### Scenario: Disk nearly full
- **WHEN** the free space is below the need of the next piece
- **THEN** the run exits with code 1 before fetching it, and earlier pieces stay done

### Requirement: Default world extent
The shipped world preset SHALL select land outside Antarctica, Iran and Syria, omitting open sea. Shared coastal and border cells SHALL remain eligible when they contain included land. Explicit selections SHALL be able to override the preset.

#### Scenario: Default countries
- **WHEN** a user starts with the shipped land rule
- **THEN** inland cells in Iran, Syria and Antarctica and open ocean cells are absent, while inland cells in Iraq remain eligible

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
