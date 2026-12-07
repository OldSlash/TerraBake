# Spec Delta

## ADDED Requirements

### Requirement: Spacing finer than the data warned

The terrain bake SHALL name every source that gave grid points whose resolution, or the
pixel of the coarsest fetched tile its points were sampled from, is coarser than `cell_m`:
one warning line per source on standard error, and an entry in the report. Such a source
SHALL never stop the bake and SHALL not change a file the bake writes.

#### Scenario: Coarse source

- **WHEN** Bangkok, whose points all come from GLO-30 (30 m), is baked with `cell_m` 5 m
- **THEN** a warning names `glo30`, its 30 m and its point count, and the terrain files are
  written as without the warning

#### Scenario: Fill level of a GSI area

- **WHEN** Tokyo is baked with `cell_m` 5 m and some of its points come from DEM10B
- **THEN** the warning and the report name `gsi-dem10b` with 10 m and its point count, and
  no other source

#### Scenario: Spacing within the data

- **WHEN** Boston, fetched with `cell_m` 5 m, is baked with `cell_m` 5 m
- **THEN** no warning is printed and the report's entry is empty

### Requirement: Fetch coarser than the spacing named

When a source's tiles are coarser than `cell_m` and a Mapterhorn fetch made now with the
current settings would ask for a finer zoom than the tiles hold, the warning and the report
entry SHALL say so and name `citybake fetch-terrain <area> --force`; when the current
settings set the zoom by hand and the rule would give a finer one, they SHALL say that the
zoom is set by hand and name the rule's zoom.

#### Scenario: One metre after a fetch for five

- **WHEN** Boston, fetched with `cell_m` 5 m (zoom 15, pixel 1.77 m), is baked with
  `cell_m` 1 m and no `zoom`
- **THEN** the warning names `us1lb` with the pixel 1.77 m and says that
  `citybake fetch-terrain boston --force` would fetch zoom 16, and the terrain files are
  written

#### Scenario: Zoom set by hand

- **WHEN** Boston, fetched with `zoom = 15`, is baked with `cell_m` 1 m and `zoom = 15`
- **THEN** the warning names `us1lb` with the pixel 1.77 m and says that zoom 15 is set by
  hand and that the rule gives 16, and the terrain files are written

### Requirement: Report entry for a spacing finer than the data

The terrain report of an area and of a set SHALL hold `finer_than_data`: per source named
by the warning its key, resolution, the pixel of its coarsest tile, its point count,
whether a new fetch would give finer tiles, and whether the zoom is set by hand; an empty
list when there is none.

#### Scenario: Entry read back

- **WHEN** the report of Bangkok baked with `cell_m` 5 m is read
- **THEN** `finer_than_data` holds one entry, `glo30`, with resolution 30 m, the pixel of
  zoom 12 there, its point count equal to the report's points of `glo30`, and no new fetch
  that would help
