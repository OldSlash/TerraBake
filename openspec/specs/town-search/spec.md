# town-search Specification

## Purpose

Finds a town of any country by its name in the bake panel, from a list kept on this computer, so that a new
area can begin with a name and no other site is told what is looked for.

## Requirements

### Requirement: Town list settings

`towns.toml` SHALL name the source, its licence, the address template of its files, the file of the towns, the file of
the regions' names and the timeout. As shipped it names GeoNames with `cities500.zip` and
`admin1CodesASCII.txt`. Every key SHALL be required and checked before any network access.

#### Scenario: Unknown key

- **WHEN** `towns.toml` holds a key that is not known
- **THEN** `terrabake fetch-towns` stops before any request, naming the key

### Requirement: Town list fetch

`terrabake fetch-towns [--force] [--settings towns.toml] [--fetch-settings fetch.toml] [--data-dir DIR]`
SHALL fetch both files into `data/towns/<source>/` with User-Agent `terrabake/<version>` and nothing else
that identifies anyone, retried as `fetch.toml` says. The folder SHALL appear only when both files are
checked and the manifest is written.

#### Scenario: First fetch

- **WHEN** `terrabake fetch-towns` runs with the shipped settings and no list exists
- **THEN** `data/towns/geonames/` holds the two files and `manifest.json`

#### Scenario: Network error on the second file

- **WHEN** the second file fails after its retries
- **THEN** the command exits with code 1 and leaves no new folder, partial or whole

### Requirement: An existing town list is kept

A complete list SHALL be kept and nothing fetched when its manifest names the files of the settings with a
SHA-256 they still have, unless `--force` is given. With `--force` the list there SHALL stay in use until
the new one is complete.

#### Scenario: Second run

- **WHEN** `terrabake fetch-towns` runs again
- **THEN** it sends no request and the files stay as they are

#### Scenario: Failed renewal

- **WHEN** `terrabake fetch-towns --force` ends with a network error
- **THEN** the list fetched before is still there, whole, and the search goes on with it

### Requirement: Town list manifest

The manifest SHALL record the source, the address template, the time of the fetch, the tool, the source's
licence, and per file its name, address, bytes, SHA-256, `ETag`, `Last-Modified` and number of rows.

#### Scenario: Manifest of a fetch

- **WHEN** a fetch has ended
- **THEN** both files are listed with their bytes and SHA-256, and the bytes equal the files' sizes

### Requirement: Town list checked

Both files SHALL be checked before the folder appears: the archive holds one file whose size and CRC-32 are
those it states, every town has a name, a two-letter country, a latitude and longitude in range and a number
of people, and every region has a code and a name.

#### Scenario: Wrong file

- **WHEN** a server answers a page of HTML for the archive
- **THEN** the fetch stops naming the file, and no new folder is left

#### Scenario: Archive cut off

- **WHEN** the archive ends in the middle
- **THEN** the fetch stops naming the file, and no new folder is left

### Requirement: Towns of every country

The search SHALL know every town of the list that is lived in, in every country the list has. No country
SHALL be left out, by a setting or in the code.

#### Scenario: Every country of the list

- **WHEN** the shipped list is read
- **THEN** every country code that stands at a town lived in is found by a search for that town's name

#### Scenario: A place given up

- **WHEN** a place is marked in the list as abandoned, destroyed or historical
- **THEN** it is not offered

### Requirement: Names in every alphabet

A town SHALL be found by each name the list has for it, whatever language the page is in, codes of airports
and transcriptions made by machine excepted. Capitals, accents, hyphens, apostrophes and other signs SHALL
make no difference in Latin, Greek and Cyrillic letters.

#### Scenario: Another alphabet

- **WHEN** "bang", "банг", "バンコ" or "방콕" is typed on a page in any language
- **THEN** Bangkok is offered

#### Scenario: Without accents and hyphens

- **WHEN** "lodz" or "stoke on trent" is typed
- **THEN** Łódź or Stoke-on-Trent is the first town offered

#### Scenario: Syllable half typed

- **WHEN** the first letters of a Korean syllable are typed and the syllable is not complete
- **THEN** towns whose name goes on from them are offered

### Requirement: Suggestions while typing

From the second letter on, or the first in Chinese, Japanese or Korean, the panel SHALL offer up to eight
towns of which a name begins with the text typed. A larger town SHALL stand before a smaller one, but a town
called exactly as typed, and one found by the name it is shown with, count for more.

#### Scenario: Large town by its usual name

- **WHEN** "munch" is typed
- **THEN** Munich stands before Münchenstein

#### Scenario: Name that is not shown

- **WHEN** "san fr" is typed
- **THEN** San Francisco stands before Quito, whose full name begins with it too

#### Scenario: Small town by its whole name

- **WHEN** "bled" is typed
- **THEN** Bled is the first town offered

#### Scenario: Typing on

- **WHEN** a letter is typed before the answer to the one before has come
- **THEN** the list shows the towns of the last text alone

#### Scenario: Nothing found

- **WHEN** no town begins with the text
- **THEN** the panel says so in the language of the page, and names the other ways to set a point

### Requirement: Town with its country

A name, a comma and the beginning of a country's name, in English or in the language of the page, SHALL
offer the towns of the countries that begin so alone.

#### Scenario: Same name in two countries

- **WHEN** "boston, united k" is typed
- **THEN** the towns called Boston in the United Kingdom are offered, and none of the United States

### Requirement: What a suggestion says

A suggestion SHALL show the name the list puts first, its region where the list names one, and its country in
the language of the page. No two suggestions SHALL read the same: where they would, each SHALL show its
position too.

#### Scenario: Many towns of one name

- **WHEN** "springfield" is typed
- **THEN** the towns offered are told apart by their regions

#### Scenario: Same name in one region

- **WHEN** two towns offered have the same name, region and country
- **THEN** each shows its latitude and longitude

### Requirement: Choosing a town

A suggestion SHALL be chosen by a press, or by the arrow keys and Enter; Enter with none marked SHALL choose
the first. In Point mode the point SHALL then be at the town and the map SHALL go there. Where no point can
be set, for an area that is read only or in World grid, the map alone SHALL go there. Escape SHALL close the
list and leave the text.

#### Scenario: New area at a town

- **WHEN** "boston" is typed in Point mode and the first town chosen
- **THEN** the point fields hold its latitude and longitude, the map shows the area around it, and the
  address holds the point as after a click on the map

#### Scenario: By keyboard

- **WHEN** a name is typed, the arrow down pressed twice and then Enter
- **THEN** the second town is chosen

#### Scenario: World grid

- **WHEN** a town is chosen in World grid
- **THEN** the map goes there and the selection of tiles stays as it was

### Requirement: Suggestions for a screen reader

A screen reader SHALL be told that the field has suggestions, how many there are and which one is marked,
and the focus SHALL stay in the field.

#### Scenario: Marked by the arrow keys

- **WHEN** the arrow down is pressed in the field
- **THEN** the accessibility tree names the marked town as the active one of the list

### Requirement: Town list missing

Without a list the field SHALL say so and offer its download with its size and source, as a run of the single
step `fetch-towns` with no area, recorded as other runs. When that run has ended the search SHALL work
without the page or the server started anew.

#### Scenario: First use

- **WHEN** the panel is opened before the list is fetched and its download pressed
- **THEN** a run of `fetch-towns` starts, and after it a name typed offers towns

#### Scenario: Other ways to a point

- **WHEN** the list is missing
- **THEN** the map, the coordinates and the links set a point as before

### Requirement: Search through the server

`GET /api/towns` with the text typed, and countries where they are limited, SHALL answer up to eight towns in
their order, each with name, region, country code, latitude, longitude and people, or that there is no list.
The search SHALL send no request to another site, and neither SHALL the page for it.

#### Scenario: No request leaves

- **WHEN** a town is searched and chosen on the base map alone, without its detail
- **THEN** the browser and the server have sent no request to another site

#### Scenario: Damaged list

- **WHEN** a file of the list was changed after its fetch
- **THEN** the answer is that there is no list, and the panel offers the download

### Requirement: Source of the towns credited

The suggestions SHALL name GeoNames with a link to it and its licence, CC BY 4.0, with a link. Nothing of the
list SHALL enter a baked file, an area's name or a screenshot of a map, and no file of it SHALL be committed
or shipped in a package.

#### Scenario: Credit in the list

- **WHEN** towns are offered in any language of the page
- **THEN** the last line under them names GeoNames and CC BY 4.0

#### Scenario: After a fetch

- **WHEN** the list has been fetched
- **THEN** `git status` lists nothing new
