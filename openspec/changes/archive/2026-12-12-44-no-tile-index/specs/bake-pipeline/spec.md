# Spec Delta

## MODIFIED Requirements

### Requirement: Bake an area from its fetch

`citybake bake <area>` SHALL read the latest complete fetch of the area, as named by its
manifest, and SHALL write the area's tile set (`tile-bake`) and, with `[output] join`, its
joined file (`tile-join`) into `data/baked/`, each with its report and notice. With
`--layers` only the named layers are baked.

#### Scenario: Bake after fetch

- **WHEN** an area has a complete fetch and `citybake bake <area>` is run
- **THEN** its tiles, `set.json`, `report.json` and `NOTICE.txt` exist in
  `data/baked/<area>/` and name the release of the manifest

#### Scenario: No fetch

- **WHEN** the area has no complete fetch
- **THEN** the command exits with code 1 and says that the area must be fetched first

### Requirement: Reproducible output

The same raw files, area file and settings SHALL give byte-identical tiles, side files,
`set.json` files, notices and joined files on every run and on every system, Windows and
Linux among them, whatever the chunk size and the order of the raw rows. Output order
SHALL NOT depend on the order of sets or on parallel work.

#### Scenario: Bake twice

- **WHEN** an area is baked twice with the same settings
- **THEN** every tile, side file and `set.json` have the same SHA-256 in both bakes

#### Scenario: Baked on Windows and on Linux

- **WHEN** Tokyo's 1 000 m point set and its joined file are baked from the same fetch,
  area file and settings on Windows and on Linux
- **THEN** every tile, side file, id file, `set.json`, the notices and the joined file
  have the same SHA-256, and the reports are equal once their step times, memory peaks and
  the geodesic check of span boundaries (`placement_error_m`) are left out
