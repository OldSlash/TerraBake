# Proposal

## Why

The bake panel (`?bake=1`) cannot find a place by its name. A new area begins with coordinates, a map link
or a click on the map, so whoever wants Boston has to know where Boston is, or look it up on another site
and paste the link. The base map holds 7 342 towns, but only as labels: they cannot be searched, they have
no names in other languages, and smaller towns are missing.

## What Changes

- The panel gets a field for a town's name. While it is typed, a list offers up to eight towns that begin
  with it, each with its region and country. A town chosen by mouse, finger or keyboard takes the point
  there and moves the map to it.
- The towns are those of GeoNames with more than 500 people, and the seats of districts: 237 961 in 246
  countries and territories in the file of 2026-12-27. No country is left out.
- A town is found by any name the list has for it, in any alphabet and whatever language the page is in:
  "bang", "банг" and "バンコ" all offer Bangkok. Capitals, accents and hyphens make no difference.
- A new command, `terrabake fetch-towns`, downloads the list once (14.1 MB) into `data/towns/`. The panel
  offers the same download by a button where the list is missing, as it does for the base map.
- The search runs on this computer, in `terrabake serve` and in the desktop client. What is typed is sent
  to no other site.
- The list of suggestions names GeoNames and its licence, CC BY 4.0.
- The world grid can be painted again where the tiles of `data/baked/grid` have another edge than its own. A town
  chosen in World grid leads to the scale at which this failed: the server refused the folder, no square came,
  the brush did nothing, and the panel showed the word "true" in the place of the reason.

Out of scope: names of streets, addresses and postal codes; towns with fewer people; a guess at misspelt
names; showing a town by its name in the page's language (the list does not say which language a name is
in; the country is shown in the page's language); naming an area after the town chosen; the towns written on
the map; the base map and its detail; the bake, the fetch of map data and every file format; the desktop
package, which does not bring the list with it.

## Capabilities

### New Capabilities

- `town-search`: the list of towns kept on this computer, how it is fetched and checked, and finding a town
  by its name in the bake panel

### Modified Capabilities

- `bake-panel`: which folder the world grid takes beside a grid of another edge, and that a refusal of the
  grid is told

## Impact

- `native/`: a new command and its settings file `towns.toml`, a new module for the list and its search, one
  route of the API, one more step that runs alone, as the base map's does.
- `viewer/`: a new module for the field with its test, `panel.js`, `panel.css` and the 24 files of words.
- `tools/package-native.ps1` copies `towns.toml` into the packages.
- Documents: `docs/bake-server.md`, `docs/viewer-panel.md`, `docs/configuration.md`, `docs/packages.md`,
  `docs/data-layout.md`, `docs/native.md`, `native/USAGE.md`, `README.md`, `DATA-LICENSE.md`.
- No new dependency, no change of a version, no change of a baked file. The list is never baked and never
  committed.
- Memory of the server: 36 MB more once the first name is typed (measured on the edition of 2026-12-27).
