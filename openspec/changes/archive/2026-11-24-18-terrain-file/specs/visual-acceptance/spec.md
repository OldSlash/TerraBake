## ADDED Requirements

### Requirement: Screenshots with terrain

`node viewer/tools/shoot.mjs --terrain` SHALL open every requested view with
`&terrain=1` and record in `shots.json` that terrain was on and which terrain file was
loaded (its SHA-256).

#### Scenario: All views with terrain

- **WHEN** `node viewer/tools/shoot.mjs --all --terrain --run 18/terrain` runs with every
  area's terrain baked
- **THEN** one PNG per named view is written under `data/screens/18/terrain/`, and
  `shots.json` names the terrain file of each

### Requirement: Terrain does not change views without it

Every named view shot without terrain after this change SHALL be compared with the newest
accepted images, and any difference above the credit strip SHALL fail the view.

#### Scenario: Flat views unchanged

- **WHEN** all views are shot without `--terrain` and compared with the newest accepted
  set
- **THEN** no view differs above the credit strip

### Requirement: General terrain items

Each view shot with terrain SHALL be judged, besides the general checks, against these
items: no flat layer hidden under the ground or floating over it; no building, wall,
tree or pier floating; every deck meeting the ground at both ends.

#### Scenario: Floating building

- **WHEN** a view with terrain shows a building whose base stands above the ground
- **THEN** the view fails and the record names the building's place

### Requirement: Terrain items per area

Each view shot with terrain SHALL also be judged against its area's item: in Kamikōchi
the valley floor with the Azusa River and Taishō Pond below the mountains on both sides;
in Tokyo the higher ground west of the palace above the low ground east of Tokyo
Station; in Osaka the plateau of Osaka Castle above the low ground to its west; in Boston
Beacon Hill above Back Bay; in Bangkok a nearly flat ground with no building in a pit.

#### Scenario: Valley in Kamikōchi

- **WHEN** the Kamikōchi overview is shot with terrain
- **THEN** the record says whether the river and the pond lie in the valley floor below
  the mountains, and the view fails if they do not

### Requirement: Terrain in the record

The change's `acceptance.md` SHALL hold one row per view shot with terrain, and per area
the provider, the sources used with their point counts, the terrain file's size, and the
time to the ready mark and the triangles drawn with and without terrain.

#### Scenario: Record complete

- **WHEN** `acceptance.md` is read after the terrain views are judged
- **THEN** it has a row for every view and the per-area figures listed above
