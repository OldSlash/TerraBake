# Spec Delta

## MODIFIED Requirements

### Requirement: Answers of the API

Every answer of the API SHALL be JSON. A refused request SHALL answer with a status of 400
or above and an object holding the refusal's code, the values that belong to it and the paths
of the settings it concerns, and no sentence. A cause that has no code of its own SHALL have the
code `internal`, with the system's reason as a value. The same refusals on the command line SHALL
stay sentences.

#### Scenario: Refused setting

- **WHEN** a check asks for `bake.tiles.chunk = 0`
- **THEN** the answer is 400 with a code for a value that is not allowed and the path
  `bake.tiles.chunk`

#### Scenario: Rule between settings

- **WHEN** a check asks for `bake.tiles.margin_m = 2000` with the shipped heights
- **THEN** the answer has a code of its own, the margin, the reach and the held length as numbers, and
  the paths of all three settings

#### Scenario: Same refusal on the command line

- **WHEN** `terrabake bake` reads a settings file with that margin
- **THEN** it ends with the English sentence it had before

#### Scenario: Refusal inside an answer

- **WHEN** an area file, a preset or a terrain fetch in a list or a check cannot be used
- **THEN** its entry holds the code and the values in the place of a sentence

### Requirement: Check before a run

The API SHALL check a run without starting it, for area files or for an area given in the
request and not yet written, and answer per area: its outline, its tiles' squares and the
fetch region in degrees, its tiles per grid, its chunks, the figures of the size warning the
commands print, whether the join leaves out the extras the run bakes, whether the newest fetch
and terrain fetch cover the region and which release and date they are, and which outputs the
run would replace.

#### Scenario: Wider margin than fetched

- **WHEN** Tokyo, fetched with the shipped margin of 3000 m, is checked with
  `bake.tiles.margin_m = 6000`
- **THEN** the answer says that the newest fetch does not cover the region and that the
  fetch step needs `force`

#### Scenario: Area not yet written

- **WHEN** a check gives an area inline with the anchor -9.139, 38.722 and the size
  2000 × 2000 m, and 1 km tiles in point mode
- **THEN** the answer holds its outline, the four squares of its tiles and its fetch region
  in degrees, and no area file is written

#### Scenario: Set that would be replaced

- **WHEN** Tokyo is checked with the output folder `data/baked/` that holds its set
- **THEN** the answer names `data/baked/tokyo/` as an output the run replaces

## ADDED Requirements

### Requirement: Settings of the viewer kept by the server

The API SHALL read and write what the viewer keeps on this computer: its language, in `viewer.json` in the data
folder. Without the file, or with one that cannot be read, it SHALL answer that nothing is kept. It SHALL refuse
with status 400, and leave the file as it was, a body with any other field or a language that is not a short code of
letters, digits and hyphens.

#### Scenario: Language kept

- **WHEN** the page sends the language `ko`
- **THEN** `viewer.json` in the data folder holds it, and the next answer gives `ko`

#### Scenario: Nothing kept yet

- **WHEN** the settings are asked for before any was sent
- **THEN** the answer is 200 with no language in it, and no file is made

#### Scenario: Not a code

- **WHEN** the page sends the language `../x`
- **THEN** the answer is 400 and the file is as before

#### Scenario: Another site sends a language

- **WHEN** a page of another site in the same browser sends a language to the API
- **THEN** the server answers 403 and nothing is written

### Requirement: Figures of the size warning

The check SHALL give, per area, the figures of the size warning as numbers and no line of text: the workers, the memory
at the peak, the time, the distortion and the distance from the central meridian at which it holds.

#### Scenario: Same figures as the command's line

- **WHEN** an area is checked, and then baked by a command with the same settings
- **THEN** the numbers in the line the command prints are the figures of the check, rounded
