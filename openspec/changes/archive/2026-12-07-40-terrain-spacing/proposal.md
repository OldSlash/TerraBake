# Proposal: 40 terrain spacing

## Why

The spacing of the terrain grid, `[grid] cell_m` of `terrain.toml`, is already a setting
and the bake panel already shows it, but setting it is guesswork: nothing tells a user what
spacing the elevation data of their area can carry, and Mapterhorn's tiles are fetched at
one zoom from the settings whatever the spacing is. A user who sets 1 m in Boston gets
heights interpolated from 1.8 m pixels (zoom 15 at 42° north, computed from the tile size),
and a user who sets 1 m in Bangkok, where the only source is a 30 m surface model, gets a
file 25 times larger with nothing more in it, and in neither case is told so.

Problems it solves:

1. **The fetch zoom must be chosen by hand, and few users can choose it well.**
   `providers[].zoom` of the Mapterhorn provider decides how fine the fetched tiles are, but
   which zoom fits depends on the spacing, the latitude and the sources over the area.
2. **Nothing says what spacing an area's data carries.** The data does say it: GSI's levels
   have a known resolution (1 m, 5 m, 10 m), and Mapterhorn's coverage index lists every
   source over a region with its resolution (1 m for USGS 3DEP over Boston, 30 m for
   Copernicus GLO-30 over Bangkok, as recorded in the terrain fetches of those areas).
3. **A spacing finer than the data passes in silence.** The bake writes the finer grid and
   reports nothing about it.

## What Changes

1. **The Mapterhorn zoom is chosen by the fetch unless set by hand.** The provider's `zoom`
   becomes optional, and a new key `max_zoom` gives the finest zoom the provider serves (16
   for Mapterhorn). The shipped `terrain.toml` leaves `zoom` out: the fetch then takes the
   coarsest zoom whose pixel, at the latitude of the area nearest the equator, is at most
   half the larger of the spacing and the finest source's resolution over the area, and no
   finer than `max_zoom`. A `zoom` given by hand is used as it is. Either way the existing
   fall-back to a coarser tile where one is missing stays, and the manifest records the zoom
   used, whether it was set by hand, and the zoom the rule gives, so that every fetch can be
   repeated from what it records. With the shipped spacing of 5 m the rule gives the zoom
   the shipped settings give today over every test area (computed in the design; verified
   by the bake comparison). GSI's levels keep their own zooms. A `terrain.toml` or a preset
   that names `zoom` stays valid and keeps its meaning.
2. **A recommended spacing per area.** The terrain fetch works out the finest spacing the
   area's data carries — the finer of the sources it found, no finer than the pixel of the
   provider's finest tiles there, rounded up to a spacing that divides the tile edge — and
   prints it and writes it into the manifest with the source it comes from.
3. **The panel shows it.** The check of a run gives, per area with a terrain fetch, the
   recommended spacing and its source, and the panel shows it beside `grid.cell_m` with a
   control that takes it. A spacing finer than the recommendation is marked, never refused.
4. **A spacing finer than the data is warned about, never refused.** The terrain bake prints
   a warning and its report names every source that gave points whose resolution, or the
   pixel of whose fetched tiles, is coarser than the spacing, and says when a new terrain
   fetch (`--force`) would give finer tiles, or that the zoom was set by hand.
5. **A same-day terrain fetch made for a coarser zoom is fetched again**, as a fetch that
   does not cover the area's tiles is today.

Out of scope:

- The shipped spacing stays 5 m; this change gives the choice, it does not change the
  default or any file baked with the shipped settings.
- GSI's level list and zooms, the sampling rule, the terrain file format and the viewer's
  ground mesh (`&terrainstep=` stays the way to draw a fine grid coarser).
- A recommendation before the first terrain fetch of an area (it needs the provider's
  coverage, which only the fetch reads), and any measurement of what a finer spacing costs
  in size or time: the owner chooses the spacing, the tool only says what the data carries.
- Other providers, a choice of provider per area, and Linux.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terrain-fetch`: Mapterhorn's zoom chosen from the spacing, the latitude and the sources
  when the settings give none, and recorded with how it was set; the recommended spacing in
  the manifest and the output; a same-day fetch made for a coarser zoom fetched again.
- `bake-terrain`: the warning and the report entry for a spacing finer than the data.
- `bake-server`: the check of a run gives the recommended spacing per area, and the zoom
  the run would fetch at with how it is set.
- `bake-panel`: the recommended spacing shown beside `grid.cell_m`, with a control that
  takes it, a finer spacing marked, and a zoom set by hand shown beside the rule's.

## Impact

- Code: `src/citybake_cli/terrain_settings.py` (the provider's keys, the description of
  `grid.cell_m`), `src/citybake_cli/terrain_fetch.py` (zoom choice, recommendation,
  coverage of an existing fetch), `src/citybake_cli/terrain_bake.py` (warning and report),
  `src/citybake_cli/serve.py` and `src/citybake_cli/runs.py` (the check),
  `viewer/form.js` and `viewer/panel.js` (the field's recommendation).
- Settings: the Mapterhorn provider of the shipped `terrain.toml` gives `max_zoom` and
  leaves the now optional `zoom` out; an existing file or preset with `zoom` is read as
  before.
- Files: no format change; terrain files baked with the shipped settings keep their bytes.
  The terrain fetch manifest gains the zoom used, how it was set, the rule's zoom and the
  recommendation; the terrain report gains the warning's entry.
- Docs: `docs/terrain.md` (the terrain fetch) and `docs/configuration.md` (the terrain
  settings).
- Dependencies: none.
