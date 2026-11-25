# Spec Delta

## ADDED Requirements

### Requirement: Folder list from a folder link

Opened without `?file=`, the viewer SHALL list the folder whose link `?dir=` gives, or
the default folder when `?dir=` is not given, read from the folder listing the server
answers with. A link that is not a full link SHALL be taken relative to the viewer page.
The page SHALL show the folder link, draw no map, and mark itself `list` once the list is
shown.

#### Scenario: Default folder

- **WHEN** `python -m http.server` serves the repository root, `data/baked/` holds
  `tokyo.city.parquet` and `osaka.city.parquet`, `viewer/settings.json` is as shipped,
  and `viewer/index.html` is opened with no parameters
- **THEN** the page shows the list of `../data/baked/` with the maps `osaka` and `tokyo`,
  draws no map, and is marked `list`

#### Scenario: Another folder

- **WHEN** `viewer/index.html?dir=../data/` is opened
- **THEN** the page shows the list of `../data/`, with `baked` among its folders

#### Scenario: Repository served under a path

- **WHEN** the repository is served under a path, so that the viewer page lies at
  `/<prefix>/viewer/index.html`, and the page is opened with no parameters
- **THEN** the list shows the city files of the repository's `data/baked/`, and each of
  them opens

### Requirement: Default folder from the settings

The viewer SHALL take the default folder's link from `default_dir` in
`viewer/settings.json`, relative to the viewer page unless it is a full link, and SHALL
ship that file with `../data/baked/`. Without the file, or without `default_dir` in it,
the default SHALL be `../data/baked/`. A file that is not a JSON object, or a
`default_dir` that is not a non-empty string, SHALL give an error naming the file, and
the page SHALL mark itself failed.

#### Scenario: Default folder changed

- **WHEN** `viewer/settings.json` holds `{"default_dir": "https://maps.example.org/baked/"}`
  and the page is opened with no parameters
- **THEN** the page lists `https://maps.example.org/baked/`

#### Scenario: No settings file

- **WHEN** `viewer/settings.json` is missing and the page is opened with no parameters
- **THEN** the page lists `../data/baked/`

#### Scenario: Broken settings file

- **WHEN** `viewer/settings.json` holds `{"default_dir": 5}` and the page is opened with
  no parameters
- **THEN** the page shows an error naming `viewer/settings.json` and `default_dir`, and is
  marked failed

### Requirement: Folder link typed on the page

The list page SHALL hold a field with the current folder link. When a link is typed into
it and confirmed, the viewer SHALL set the address's `?dir=` to that link as typed and
list that folder.

#### Scenario: Link to another folder

- **WHEN** `https://maps.example.org/baked/` is typed into the field and confirmed
- **THEN** the address holds `?dir=` with `https://maps.example.org/baked/`, and the page
  lists that folder

### Requirement: Entries of the folder list

The list SHALL hold a link up to the parent folder (none at the server's root), then
each subfolder, then each city file (a name ending in `.city.parquet`), folders and files
each sorted by name. A city file SHALL show its name without `.city.parquet` and its size
in MiB with one decimal, when the server gives the size. Names starting with a dot and
every other file SHALL be left out.

#### Scenario: Other files left out

- **WHEN** the listed folder holds `tokyo.city.parquet`, `tokyo.report.json`,
  `tokyo.NOTICE.txt`, `tokyo.terrain.parquet` and a folder `.cache`
- **THEN** the list shows one map, `tokyo`, and no folder

#### Scenario: Size of a map

- **WHEN** the server gives the size of `tokyo.city.parquet` as 5 651 036 bytes
- **THEN** its row shows 5.4 MiB

#### Scenario: Up from a folder

- **WHEN** `../data/baked/` is listed
- **THEN** the up link leads to the list of `../data/`; when the listed folder is the
  server's root, there is no up link

### Requirement: Terrain beside a map

When `<name>.terrain.parquet` lies in the same folder as `<name>.city.parquet`, the map's
row SHALL carry a second link that opens the map with terrain. A map without a terrain
file beside it SHALL have no such link.

#### Scenario: One map with terrain

- **WHEN** the listed folder holds `boston.city.parquet`, `boston.terrain.parquet` and
  `london.city.parquet`
- **THEN** the row of `boston` has a terrain link and the row of `london` has none

### Requirement: Every choice is an address

Each entry SHALL be a link to the viewer page's address for it: `?dir=` with the
subfolder's link or the parent's, `?file=` with the city file's link, and `&terrain=1`
added for a terrain link. Each link SHALL be the folder link with the name appended, in
the folder link's form: relative stays relative, full stays full. The viewer SHALL add no
host, port or path of its own.

#### Scenario: Choosing a map

- **WHEN** `tokyo` is clicked in the list of `../data/baked/`
- **THEN** the address names `?file=` with `../data/baked/tokyo.city.parquet` and no host,
  Tokyo is drawn as with that address opened directly, and the browser's back button
  returns to the list

#### Scenario: Choosing a map with terrain

- **WHEN** the terrain link of `boston` is clicked in the list of `../data/baked/`
- **THEN** the address names `?file=` with `../data/baked/boston.city.parquet` and
  `terrain=1`, and Boston is drawn on its terrain file

#### Scenario: Map on another server

- **WHEN** `boston` is clicked in the list of `https://maps.example.org/baked/`
- **THEN** the address names `?file=` with
  `https://maps.example.org/baked/boston.city.parquet`, and the file is read from there

### Requirement: Folder on another server

When the folder link points to another server, the viewer SHALL list the folder as any
other if that server lets the page read it. Otherwise it SHALL show an error naming the
link and saying that the server refused the read or could not be reached, and mark itself
failed.

#### Scenario: Server that lets the page read

- **WHEN** `?dir=` is the full link to a folder on another server that lets other sites
  read its files
- **THEN** its maps are listed with their sizes, and a map chosen from it is drawn

#### Scenario: Server that refuses

- **WHEN** `?dir=` is the full link to a folder on another server that does not let other
  sites read its files, or that cannot be reached
- **THEN** the page shows an error naming the link and saying the server refused the read
  or could not be reached, and is marked failed

### Requirement: Folder that cannot be listed

When the server answers the folder link with an error, the viewer SHALL show an error
naming the link and the HTTP status and mark itself failed. When the listing holds no
subfolder and no city file, the viewer SHALL say so, name the command `citybake bake`,
and mark itself `list`.

#### Scenario: Missing folder

- **WHEN** `viewer/index.html?dir=../no-such-folder/` is opened
- **THEN** the page shows an error naming `../no-such-folder/` and the status 404, and is
  marked failed

#### Scenario: Folder without maps

- **WHEN** the listed folder holds no subfolder and no city file
- **THEN** the page says that the folder holds no city files, names `citybake bake`, and
  is marked `list`

### Requirement: Back from a map to the list

While a map is shown, a button in the top-left corner and the Escape key SHALL open the
list of the folder the map's link points into: the `?file=` link cut after its last `/`,
in the form it was given, or `./` when it has no `/`. For a dropped file it SHALL be the
default folder. The list SHALL be opened without any of the map's view options.

#### Scenario: Back by the button

- **WHEN** Tokyo is shown from `?file=../data/baked/tokyo.city.parquet&terrain=1&markings=1`
  and the button is pressed
- **THEN** the address holds only `?dir=` with `../data/baked/`, and the list of that
  folder is shown

#### Scenario: Back from a map on another server

- **WHEN** a map is shown from `?file=https://maps.example.org/baked/boston.city.parquet`
  and the button is pressed
- **THEN** the list of `https://maps.example.org/baked/` is shown

#### Scenario: Back by the Escape key

- **WHEN** Tokyo is shown and the Escape key is pressed
- **THEN** the list of `../data/baked/` is shown

#### Scenario: Back from a dropped file

- **WHEN** a city file dropped onto the page is shown and the button is pressed
- **THEN** the list of the default folder is shown

### Requirement: No back button in screenshots

With `?still=1` the viewer SHALL not draw the back button, and every other element on the
page SHALL keep the place it had before this button existed. Without `?still=1` the
button and the counters SHALL both be fully visible and SHALL not overlap.

#### Scenario: Screenshots unchanged

- **WHEN** every named view is shot with the screenshot tool
- **THEN** each image equals the newest accepted image of the same view as `--compare`
  counts it

#### Scenario: Button beside the counters

- **WHEN** a map is shown without `?still=1`
- **THEN** the button sits in the top-left corner and the counters sit to its right,
  neither covering the other

## MODIFIED Requirements

### Requirement: Loading a file

The viewer SHALL load a city file named by `?file=`, chosen from the folder list, or
dropped onto the page, read it with the viewer's own reader, and show any read error on
the page as well as in the console.

#### Scenario: Damaged file

- **WHEN** a damaged city file is loaded
- **THEN** the page shows the reader's error message and the block it names, and draws
  nothing from that file

#### Scenario: File dropped onto the list

- **WHEN** a city file is dropped onto the folder list
- **THEN** the list is hidden and the file is drawn
