# Spec Delta

## ADDED Requirements

### Requirement: GLB opened

The viewer SHALL open a GLB made by the project's export, by `?file=`, from the folder list, chosen or dropped onto
the page. It SHALL draw the map from the files the GLB holds, as it draws a city file with its terrain: in every look,
on the terrain, which can be switched off, and with all that is switched or chosen on a map. Of the file it SHALL
read no more than that takes, where the server or the browser gives it in parts.

#### Scenario: Three looks

- **WHEN** Tokyo's GLB is opened from the list and the model, the plain and the natural look are chosen in turn
- **THEN** each is drawn on Tokyo's terrain as it is of Tokyo's city file

#### Scenario: Broken file

- **WHEN** a GLB cut off in the middle is opened
- **THEN** the page says that the file cannot be read and draws nothing

### Requirement: Shapes of a GLB

With `&shapes=1`, and for a GLB that does not hold the files it was made from, the viewer SHALL draw the shapes in it, as
other programs see them: in the plain look, with the camera, the named views of its area and the switches of its
layers. A layer of the ground that is switched off SHALL be painted as bare ground, since nothing lies under it. A GLB
of another origin SHALL be drawn as it is, without the views and switches it cannot give.

#### Scenario: Exported map

- **WHEN** the GLB of a test area is opened with `&shapes=1` and `&view=` naming one of the area's views
- **THEN** the page reaches the ready mark, shows that view, and its layer switches hide and show the
  layers

### Requirement: From the shapes to the map

From the shapes of a GLB the page SHALL offer to open the map itself, from the files in the GLB or else from those
beside it, with the camera where it stands.

#### Scenario: All looks

- **WHEN** Tokyo's GLB is opened with `&shapes=1` and `All looks` is pressed
- **THEN** the map is shown from the same place, with its three looks

### Requirement: GLB in the folder list

The folder list SHALL name the files that end in `.glb`: as a link on the card of the city file of the same
name, or with a card of its own where there is none.

#### Scenario: GLB beside its map

- **WHEN** the listed folder holds `tokyo.city.parquet` and `tokyo.glb`
- **THEN** the list shows one card, `tokyo`, that opens the city file and has a link to the GLB

### Requirement: Files of this computer opened

The viewer SHALL open files of the visitor's computer that are chosen on the list or dropped onto the page,
on the list as well as on an open map: a city file, on its terrain where the terrain file comes with it, or a
GLB. What cannot be opened SHALL be told, and a map that is open SHALL stay then.

#### Scenario: City file with its terrain

- **WHEN** `kamikochi.city.parquet` and `kamikochi.terrain.parquet` are dropped together onto the list
- **THEN** the map is drawn on its terrain, which can be switched off and on

#### Scenario: Dropped onto an open map

- **WHEN** a city file is dropped onto the page that shows a GLB, or a GLB onto a city's map
- **THEN** the page shows the dropped map

#### Scenario: Terrain alone

- **WHEN** a terrain file is dropped by itself onto an open map
- **THEN** the page names the city file it needs, and the map stays

### Requirement: Map drawn as it is

With `?asis=1` the viewer SHALL draw everything in its own size and colour, however small it is in the
picture: no road widened or paled, no small house left out. Without it nothing SHALL change.

#### Scenario: City from afar

- **WHEN** a city file is opened in its overview with `&asis=1`
- **THEN** its smallest houses are drawn, and its footpaths are as wide as the map has them

### Requirement: Same picture from both files

The picture of the shapes in an area's GLB SHALL be compared with that of its city file in the plain look, both with
`&asis=1`, at the screenshot tool's fixed size and both with or both without template trees, in every named
view of the five test areas. Where more than 0.5 % of the pixels differ by more than 16 of 255 in a colour
channel, the change's record SHALL name the view and the cause.

#### Scenario: All views

- **WHEN** the screenshot tool takes every named view from both files and compares them
- **THEN** each view's share is written into the change's record, and every view over the limit with its cause

## MODIFIED Requirements

### Requirement: Entries of the folder list

The list SHALL show a card for each area: a city file (a name ending in `.city.parquet`) or a tile
set, sorted by name, a city file and a set of the same name on one card that opens the file and
carries a link to the set. A card SHALL show the name, the size in MiB with one decimal when the
server gives it, and a picture of the map, drawn by the viewer itself, one map after another, and
kept in the browser until the file changes. The parent folder (none at the server's root) and each
subfolder that is not a tile set SHALL be offered apart from the cards. Names starting with a dot and
every other file, but for a GLB, SHALL be left out.

#### Scenario: Other files left out

- **WHEN** the listed folder holds `tokyo.city.parquet`, `tokyo.report.json`,
  `tokyo.NOTICE.txt`, `tokyo.terrain.parquet` and a folder `.cache`
- **THEN** the list shows one map, `tokyo`, and no folder

#### Scenario: Size of a map

- **WHEN** the server gives the size of `tokyo.city.parquet` as 5 651 036 bytes
- **THEN** its card shows 5.4 MiB

#### Scenario: Up from a folder

- **WHEN** `../data/baked/` is listed
- **THEN** the up link leads to the list of `../data/`; when the listed folder is the
  server's root, there is no up link

#### Scenario: Set beside its joined file

- **WHEN** the listed folder holds `tokyo.city.parquet`, the set folder `tokyo/` with its
  `set.json`, and the folder `other/` without one
- **THEN** the list shows one card, `tokyo`, that opens the file and has a link to the tile set, and
  the folder `other/`, and no folder `tokyo/`
