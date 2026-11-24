# Proposal: 15 bake land use

## Why

The green layer takes parks and grass from Overture's land use and skips everything
else: schools, cemeteries, sports grounds, playgrounds, plazas, residential, commercial
and industrial land, rail yards. Measured in the release `2026-11-18.0` inside the boxes:
Tokyo has 4.9 km² of education land, 1.3 km² of cemeteries, 1.3 km² of sports grounds and
165 playgrounds; Osaka 3.5 km², 0.2 km², 1.4 km² and 108. Parking (1.5 km² in Tokyo,
2.8 km² in Osaka) exists only in `infrastructure`, fetched since change 11. The owner
decided on 2026-11-23 that land use becomes a layer of its own, apart from the green
layer, that every kind stays separate in the data even where the viewer draws kinds alike
(residential, commercial and industrial), and that parking is included.

Problems this solves:

- A map where everything that is not a park looks the same.
- Template trees standing on pitches, playgrounds and plazas wherever land cover marks
  tree cover.
- No land use for a game to place its own objects by.

## What Changes

- A new layer `land_use` (code 8) with twenty kinds: residential, commercial, industrial,
  education, medical, religious, cemetery, sport, playground, plaza, parking,
  construction, garden, transport (rail yards, traffic islands), military, entertainment,
  agriculture, shrub, sand, wetland;
  0 for any other land use.
- Sources: every land use feature the green layer does not take (it keeps the park
  subtype and the grass class), the `land` subtypes shrub, sand, rock and wetland, and the
  parking polygons of `infrastructure`.
- Each kind repaired, clipped, merged and split on its own, like water and green; kinds
  are not merged with each other.
- Land use figures in the bake report.
- The viewer draws land use by kind: base kinds under the green, surface kinds (sport,
  playground, plaza, parking) over the green and the forest; no template tree on a
  surface kind.
- A new named view of Tokyo around Aoyama Cemetery, with land use items to judge by.

The format version stays as it is; the owner decides whether to raise it.

Out of scope: changing the green layer; drawing kinds as 3D objects (graves, goal posts,
parked cars); land cover classes other than forest; parking spaces and bicycle parking.

## Capabilities

### New Capabilities

- `bake-land-use`: the rules that turn Overture's land use, the open land of `land` and
  parking into the land use layer.

### Modified Capabilities

- `city-file-format`: the layer code and the land use layer with its kind table.
- `bake-report`: land use figures.
- `viewer`: land use drawn; no trees on surface kinds.
- `visual-acceptance`: land use items per area and the new view.

## Impact

- Code: a new layer module reading `land_use`, `land` and `infrastructure`; the format's
  schema, writer, both readers and dumps; the viewer.
- File size, measured on an emulation (the city files of change 10 written again by the
  project's writer with the layer added, merged per kind at a 2 m tolerance): +281.8 KB
  for Tokyo (8 439 polygons, 51 415 vertices), +312.2 KB for Osaka (11 086 polygons,
  58 141 vertices).
- Draw calls: two more.
- `bake.toml` (a land use tolerance), `docs/ARCHITECTURE.md`.
- Depends on change 11 for the raw `infrastructure` files.
