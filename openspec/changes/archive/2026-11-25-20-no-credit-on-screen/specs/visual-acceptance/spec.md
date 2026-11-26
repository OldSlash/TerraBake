# Spec Delta

## MODIFIED Requirements

### Requirement: Automatic image checks

The tool SHALL fail a screenshot that is blank (too few distinct colours, or one colour
over 95 % of the pixels), or that differs from a second shot of the same view taken after
a reload. It SHALL record the SHA-256 of the file each shot was taken from.

#### Scenario: Blank frame

- **WHEN** a view renders only the background colour
- **THEN** the tool marks that screenshot as failing the blank check

#### Scenario: Same picture twice

- **WHEN** the same view is shot twice with a reload in between
- **THEN** the two images are pixel-identical, or the view fails the repeat check

#### Scenario: File of each shot

- **WHEN** a run has finished
- **THEN** `shots.json` gives for every shot the SHA-256 of the city file it shows, and of
  the terrain file when terrain was on

### Requirement: General checks

Every view SHALL be judged against these checks; a check that does not apply yet is
marked "n/a": something drawn; no text over the map besides the counters; the right
file's hash in the record; no flicker; no seams; buildings standing right; plausible
heights; holes open; clean box edges; layers lining up; continuous ribbons; drawing
order; same picture twice; landmark in place; no errors.

#### Scenario: Floating building

- **WHEN** a screenshot shows a building hovering above the ground or sunk into it
- **THEN** the view fails "buildings standing right"

#### Scenario: Filled courtyard

- **WHEN** a screenshot shows a courtyard or island filled where the data has a hole
- **THEN** the view fails "holes open"

#### Scenario: Flicker

- **WHEN** a screenshot shows striped or speckled patterns where two flat surfaces meet
- **THEN** the view fails "no flicker"

#### Scenario: Landmark off centre

- **WHEN** a named view does not show its landmark in the middle third of the frame
- **THEN** the view fails "landmark in place", which points at the projection or origin

#### Scenario: Implausible heights

- **WHEN** a needle rises far above the area's tallest known building, or a district
  with measured heights shows uniform boxes
- **THEN** the view fails "plausible heights"

#### Scenario: Credit over the map

- **WHEN** a screenshot shows a credit line, a licence link or a file hash
- **THEN** the view fails "no text over the map besides the counters"

### Requirement: Regression against accepted views

When a later change shoots views with `?layers=` limited to the layers an earlier change
drew, the images SHALL be compared pixel by pixel, over the whole picture, with that
change's accepted screenshots, and any difference SHALL be explained in the record or
counted as a failure.

#### Scenario: Unexplained difference

- **WHEN** a buildings-only view differs from its accepted image and the change did not
  touch buildings
- **THEN** the view fails regression

#### Scenario: Whole picture compared

- **WHEN** a view differs from its accepted image only in its bottom rows
- **THEN** the view fails regression like any other difference

### Requirement: Terrain does not change views without it

Every named view shot without terrain after this change SHALL be compared with the newest
accepted images, and any differing pixel of the whole picture SHALL fail the view.

#### Scenario: Flat views unchanged

- **WHEN** all views are shot without `--terrain` and compared with the newest accepted
  set
- **THEN** no view differs from its accepted image

### Requirement: Markings do not change views without them

Every named view shot without markings after this change SHALL be compared with the newest
accepted images, and any differing pixel of the whole picture SHALL fail the view.

#### Scenario: Plain views unchanged

- **WHEN** all views are shot without `--markings` and compared with the newest accepted
  set
- **THEN** no view differs from its accepted image
