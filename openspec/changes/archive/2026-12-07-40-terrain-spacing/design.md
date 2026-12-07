# Design

## Context

See `proposal.md` for why. Today `terrain.toml` gives the grid spacing (`[grid] cell_m`,
5 m) and two providers. GSI's provider lists its levels, each at the zoom GSI publishes it
at (DEM1A at 17, DEM5A/B/C at 15, DEM10B at 14, 256 px tiles). Mapterhorn's provider gives
`zoom` 15 and `min_zoom` 12; the fetch (`src/citybake_cli/terrain_fetch.py`) first reads
Mapterhorn's coverage index and keeps, per zoom-12 tile of the region, the sources it lists
with their resolution, then asks for every tile at `zoom` and walks up to a coarser parent
for each 404, down to `min_zoom`. The terrain bake samples each grid point bilinearly from
the finest level whose four pixels hold data and gives a Mapterhorn point the finest source
its zoom-12 tile lists. The bake server's check (`src/citybake_cli/serve.py`) reads only
local files: the area files, the settings and the manifests of the newest fetches.

The pixel of a zoom is the circumference 2π · 6 378 137 m times cos φ over the tile's pixels
times 2^z. Computed for the areas with Mapterhorn terrain, at the latitude of each fetched
region nearest the equator (512 px tiles):

| Area | φ | finest source | z14 | z15 | z16 |
|---|---|---|---|---|---|
| Boston | 42.3° | `us1lb`, 1 m | 3.54 m | 1.77 m | 0.88 m |
| central London | 51.5° | `ukengland`, 1 m | 2.98 m | 1.49 m | 0.74 m |
| central Lisbon | 38.7° | `pt`, 0.5 m | 3.73 m | 1.86 m | 0.93 m |
| Bangkok | 13.7° | `glo30`, 30 m | 4.64 m | 2.32 m | 1.16 m |

The finest sources are those Mapterhorn's coverage index lists over each region; zoom 17
answered 404 over Boston, Tokyo and Kamikōchi when probed, and Bangkok has no tile finer
than zoom 12.

## Goals / Non-Goals

**Goals:**
- `cell_m` is the one terrain setting a user has to pick; the fetch fits itself to it, and
  a zoom set by hand stays possible.
- Every fetch records the zoom it asked for and how it was set, so it can be repeated.
- A user sees, before baking, what spacing the data of each area carries.
- A spacing finer than the data is said, in the bake's output and report, never refused.
- With the shipped settings every terrain file keeps its bytes.

**Non-Goals:**
- A recommendation before the first terrain fetch.
- Any change to GSI's levels, to the sampling, to the terrain file format or to the viewer's
  ground mesh.
- A new default spacing.

## Decisions

### 1. Zoom: half the larger of the spacing and the finest source

The fetch takes the coarsest zoom from `min_zoom` to `max_zoom` whose pixel at φ is at most
max(`cell_m`, finest resolution) / 2, else `max_zoom`.

- **Half, not the spacing itself.** A grid point is interpolated from four pixels; with a
  pixel as large as the spacing every point lies between pixels a whole spacing apart. The
  factor was decided by the table above: with half, 5 m gives zoom 15 over Boston, London
  and Lisbon, the zoom the shipped settings fetch today, so their terrain keeps its bytes;
  with the spacing itself, Boston would drop to zoom 14 (3.54 m ≤ 5 m) and change.
- **The larger of the spacing and the source.** Over Bangkok the only source is 30 m:
  asking for tiles finer than 15 m fetches more tiles with nothing in them. There the rule
  gives zoom 13 (9.3 m), the server answers 404 and the existing walk stores zoom 12 —
  the tiles stored today, with fewer requests than starting at 15.
- **φ nearest the equator**, where a pixel is largest, so that the whole region meets the
  bound. The cosine comes from `citybake.ieeemath`, the project's own functions, so the
  choice is the same on every system even at a boundary.
### 2. `zoom` optional, `max_zoom` beside it

The rule applies only when the provider gives no `zoom`; the shipped `terrain.toml` gives
none. A `zoom` set by hand is used as it is, as today.

- **Why the setting stays.** Settings are what lets a bake be repeated: a `terrain.toml` or
  preset written before this change keeps its meaning, and whoever knows better than the
  rule (a provider that starts serving zoom 17, a coarse fetch for speed) can say so. A hand
  zoom that does not fit the spacing is not refused; the bake's warning names it with the
  rule's zoom.
- **Alternative: remove `zoom`.** Rejected by the owner: settings stay, so that everything
  can be baked again from what it records.
- **`max_zoom`** is the one fact the rule cannot learn without asking for tiles that do not
  exist: the finest zoom Mapterhorn serves, 16 (zoom 17 answered 404 where probed). Asking
  for zoom 17 and walking up would cost four 404 answers per zoom-16 tile. It is required
  only when `zoom` is left out, so a file written before this change, with `zoom` and
  without `max_zoom`, is read as before.
- **Recorded.** The manifest holds the zoom asked for, whether it was set by hand, and the
  rule's zoom where `max_zoom` is given, beside the settings it already records. A manifest
  written before this change has none of these; its zoom is taken as the finest zoom of its
  stored tiles, the zoom it asked for wherever the server had tiles.

### 3. The recommendation is worked out by the fetch

The fetch is the one step that knows what is there: Mapterhorn's coverage over the region
and which GSI levels answered with tiles. It writes into the manifest the finest data
resolution (per source the larger of its resolution and the pixel of the provider's finest
tiles for it, GSI's at the level's zoom) with its source, and the recommendation for the
tile edge it fetched for. The check recomputes the rounding for the run's tile edge from the
stored resolution, so a change of tile edge needs no new fetch.

- **Alternative: read the coverage index in the check.** Rejected: the check reads only
  local files today, and the fetch downloads the whole index file for one area (its size was
  not measured); a check that downloads on every change of a field would make the panel wait
  on the network.
- **GSI's levels counted only when a tile was stored.** Osaka has no DEM1A tile; counting
  the level list would recommend 1 m there.

### 4. Rounding up to a whole multiple of 0.5 m that divides the tile edge

`cell_m` must divide the tile edge (and so the block edge, a whole multiple of it). The
recommendation is the smallest such spacing at or above the data resolution, among whole
multiples of 0.5 m. For 1 000 m tiles this gives 0.5, 1, 2, 2.5, 4, 5, 8, 10, 12.5, 20, 25,
40, 50 m and so on; Bangkok's 30 m becomes 40 m.

- **Alternative: tile edge / n exactly** (30.303 m for Bangkok). Rejected: unreadable in a
  field and in a file header.
- **Alternative: rounding down** (25 m). Rejected: it would recommend a spacing finer than
  the data, the very thing the warning names.

### 5. A warning, never a stop

The owner sets the spacing; the tool says what it costs in fidelity, not whether it is
allowed. This follows the project's rule that a missing credit or an anchor never stops a
bake. The warning is one line per source on standard error and the report's
`finer_than_data`; files are written exactly as without it. With the shipped spacing it
names Bangkok's GLO-30 and the DEM10B fill of Tokyo, Osaka and Kamikōchi: both true.

### 6. Where the bake gets a source's resolution and pixel

A source's resolution comes from the manifest (Mapterhorn's coverage) or the table of
elevation sources (`resolution_m` of GSI's levels). The pixel is that of the coarsest
stored tile a point of the source was sampled from, at φ of the terrain tile. A Mapterhorn
point's source is the finest its zoom-12 tile lists (the existing rule), so where a fine
source covers only part of a zoom-12 tile the warning may miss the coarse part; the report
says the rule it used.

## Risks / Trade-offs

- [Mapterhorn starts serving zoom 17] → the rule stays at 16 until `max_zoom` is raised in
  `terrain.toml` (or `zoom` is set by hand); the recommendation then follows by itself.
- [A zoom set by hand that does not fit the spacing] → fetched as set; the check, the panel
  and the bake's warning show it beside the rule's zoom.
- [The index lists a source finer than it delivers somewhere] → the recommendation is too
  fine there; the bake's warning, which looks at the tiles actually sampled, still names the
  pixel.
- [One spacing for several areas in one run] → the panel shows each area's recommendation;
  the user picks one value or runs the areas apart.
- [A finer spacing makes much larger files and longer bakes] → not measured by this change
  at the owner's word; the size warning of the commands is unchanged.
- [Reports and manifests change with the shipped settings] → the manifest gains the zoom
  asked for, how it was set, the rule's zoom and the recommendation, the report
  `finer_than_data` and the provider's settings lose `zoom` and gain `max_zoom`;
  terrain files, notices and indexes keep their bytes, checked by the comparison of both
  tile modes.
