# Spec Delta

## MODIFIED Requirements

### Requirement: Screenshots with terrain

`node viewer/tools/shoot.mjs --terrain` SHALL open every requested view with `&terrain=1`
and record in `shots.json` that terrain was on and which terrain file was loaded (its
SHA-256), or, for a tile set, the set's `set.json` (its SHA-256) and the number of terrain
tiles the page loaded.

#### Scenario: All views with terrain

- **WHEN** `node viewer/tools/shoot.mjs --all --terrain --run 18/terrain` runs with every
  area's terrain baked
- **THEN** one PNG per named view is written under `data/screens/18/terrain/`, and
  `shots.json` names the terrain file of each

#### Scenario: Set with terrain shot

- **WHEN** a view of Kamikōchi's tile set is shot with `--terrain`
- **THEN** its record in `shots.json` names the set's `set.json` with its SHA-256 and the
  100 terrain tiles the page loaded

### Requirement: Screenshots of tile sets

`node viewer/tools/shoot.mjs --set` SHALL shoot each requested view on its area's tile
set, the `set` that `viewer/views.json` names for the area, skipping areas without a baked
set, under the same picture names as without it; `--tiles` SHALL open each view with
`&tiles=1`. For a set, `shots.json` SHALL record the link of `set.json`, its SHA-256 and
the tiles loaded, and `--compare` SHALL leave out the counters box as well as the credit
strip.

#### Scenario: Views of the sets

- **WHEN** `node viewer/tools/shoot.mjs --all --set --run 27/set` runs with the sets of
  the test areas baked
- **THEN** one PNG per named view is written under `data/screens/27/set/`, and
  `shots.json` names each view's `set.json`, its SHA-256 and its 100 tiles

#### Scenario: Compared with the joined file's shots

- **WHEN** the same run is given `--compare data/screens/27/joined`
- **THEN** each record counts the pixels that differ from the joined file's picture of the
  same name outside the credit strip and the counters box, and any such pixel fails the
  view
