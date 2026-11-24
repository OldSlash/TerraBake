# Design

## Context

See proposal.md for why. Today (`docs/ARCHITECTURE.md`):

- The city file is Parquet with our schema: one row group per layer and 2 km block, a
  JSON header under the key `citymap` with a CRC-32 per row group, zstd at level 19,
  PLAIN encoding. Both readers check and rebuild the Parquet footer themselves before
  the Parquet library sees it. Coordinates are on a local plane fitted at the box centre
  with the WGS84 radii (an affine map, exact to invert).
- The fetch reads Overture with pyarrow and DuckDB; the release catalogue is read with
  `urllib`, retried as `[retries]` in `fetch.toml` says. Raw data is kept with a manifest
  of SHA-256 sums, and the bake checks it.
- Credits come from `attribution.toml`, a table that mirrors Overture's attribution page;
  an unknown dataset stops the bake.
- The viewer draws a flat ground plane that writes depth with polygon offset, opened over
  trenches by a stencil mask; flat layers follow it in a fixed order without writing
  depth; everything that stands uses the depth buffer.

Read on 2026-11-24:

- GSI's tile list (`https://maps.gsi.go.jp/development/ichiran.html`): the elevation
  tiles 標高タイル（基盤地図情報数値標高モデル） are listed under "■ 2. 基本測量成果以外で出典の記載のみで利用可能なもの"
  (not basic survey results, usable with a credit only, no application); PNG tiles at
  `https://cyberjapandata.gsi.go.jp/xyz/{dem1a_png|dem5a_png|dem5b_png|dem5c_png|dem_png}/{z}/{x}/{y}.png`,
  zooms 1–17 for DEM1A, 1–15 for DEM5A/5B/5C, 1–14 for DEM10B (`dem_png`).
- GSI's elevation tile spec (`https://maps.gsi.go.jp/development/demtile.html`): 256 px
  PNG; x = 2¹⁶R + 2⁸G + B; h = x · u for x < 2²³, h = (x − 2²⁴) · u for x > 2²³, no data
  for x = 2²³, that is (R, G, B) = (128, 0, 0); u = 0.01 m.
- Mapterhorn's FAQ (`https://mapterhorn.com/faq`): no licence of its own on the aggregated
  data, each source keeps its licence; the tile endpoint may be used commercially;
  offline storage and self-hosting are allowed; many sources require attribution.
- Mapterhorn's code (`github.com/mapterhorn/mapterhorn`, BSD-3-Clause):
  `pipelines/create_coverage_index.py` writes `coverage-index.pmtiles`, one JSON entry per
  zoom-12 tile (and its parents) naming every source over it with its `metadata.json`
  (name, website, licence, producer, resolution, access year); the file is served at
  `https://download.mapterhorn.com/coverage-index.pmtiles` (1 571 559 bytes, last modified
  2026-09-14). `download_urls.json` states `version` 0.0.13 and holds `planet.pmtiles`
  for zooms 0–12 of the whole world. Its Japanese sources (`jpdem*`) carry, in their
  licence field, an approval of use by the Director of GSI issued to Mapterhorn.
- PyPI: Pillow 13.0.0 (2026-10-16), licence MIT-CMU, wheels for CPython 3.14 on Windows
  and Linux x86-64; `webp` 0.4.0 has no wheel for 3.14 and itself needs Pillow.

## Goals / Non-Goals

**Goals:**
- A terrain file per area that reads back the same in both readers and lines up with the
  city file without any shared state but the area's box.
- A viewer that shows the map on real ground when asked and exactly as before otherwise.

**Non-Goals:**
- A ground model for a game (levels of detail, collision); bake rules that use terrain.

## Decisions

### A file of its own, not a layer

The owner decided on 2026-11-24 that terrain is a separate, optional file. It also keeps
apart data under different terms: the city file is an ODbL database built from Overture,
while elevation comes under GSI's terms of use, US public domain or the Copernicus
licence. A 10 × 10 km grid is large next to a city file (computed for 16-bit heights
before compression: 200 MB at 1 m, 8 MB at 5 m, 2 MB at 10 m; the city files of the five
areas are a few MB), and a game or the viewer may not want it. Alternative considered: a
layer in the city file; rejected for these three reasons.

### One provider per area, the first whose boxes hold the area's box

`terrain.toml` lists providers in order, each with coverage boxes: GSI with Japan's
extent (rounded outward from its extreme points, 122–154° E, 20–46° N), then Mapterhorn
with the whole world. This is the owner's rule (Japan from GSI, everything else from
Mapterhorn) written as data, so another national provider is one more entry. Alternative
considered: filling one provider's gaps from another, point by point; left out, since it
would fetch two providers for every area and join different vertical datums at the
seams. Points no level covers get height 0 and source 0; in the five boxes that is sea
(Tokyo Bay, Osaka's harbour).

### GSI's tiles directly for Japan

GSI's tile list puts the elevation tiles among the data usable with a credit only, so no
application under the Survey Act is needed. Mapterhorn's copies of the same data were
made under an approval of use issued to Mapterhorn, with conditions written for its
product. GSI's tiles also keep heights to 0.01 m. The cost is a second tile decoder and
more requests (computed from the Tokyo box: about 41 × 41 tiles at zoom 17, 11 × 11 at
zoom 15 per level, 6 × 6 at zoom 14, so about 2 100 requests).

### GSI's levels: all of them fetched, the finest used per point

Levels in `terrain.toml`, in this order: DEM1A at zoom 17 (1 m, laser), DEM5A, DEM5B and
DEM5C at zoom 15 (5 m), DEM10B at zoom 14 (10 m), each at its highest zoom on GSI's list.
The fetch stores every level over the box so that a change of spacing needs no new
fetch; the bake takes, per point, the first level whose four pixels around it hold data.
Earlier HEAD requests at 16 points per box (2026-11-24) found DEM1A at all 16 in Tokyo,
none in Osaka and 14 in Kamikōchi; a 404 is therefore normal and is recorded as absent.

### Mapterhorn through its tile endpoint, coarser tiles where finer are missing

Tiles from `https://tiles.mapterhorn.com/{z}/{x}/{y}.webp` (Terrarium in WebP, 512 px,
h = R · 256 + G + B / 256 − 32768) at zoom 15 by default, about 1.9 m per pixel at 35° N
and 1.8 m at 42° N (computed). Mapterhorn sets each source's highest zoom by its
resolution, so where only a coarse source exists the finer tiles do not; a 404 is
answered by the parent tile, down to zoom 12, which the world-wide archive always holds.
Alternative considered: reading the PMTiles archives by byte ranges; not needed for a
few hundred tiles per area, which the FAQ allows on the endpoint.

The coverage index is read with a small PMTiles v3 reader of our own (header, gzip
directories, variable-length integers) for this one file. Alternative considered: the
`pmtiles` package; one more dependency for about a hundred lines.

The index lists sources per zoom-12 tile but cannot say which source gave a pixel, and it
lists Copernicus GLO-30 over every box as the world's filler (probe, `acceptance.md`). So
the bake credits every source listed over the box, as Mapterhorn's own credit page does,
and gives each point the finest source listed for its zoom-12 tile, the one Mapterhorn's
merge prefers there. A point that a coarser source filled is not told apart; its kind
(bare earth or surface) may then be wrong. Alternative considered: no source per point
for Mapterhorn; it would leave the viewer and a game unable to tell Boston's lidar from
Bangkok's surface model.

### Pillow to decode the tiles

WebP cannot be decoded without a codec; PNG alone could be (the screenshot tool decodes
PNG with zlib), but one decoder for both keeps the input step small. Pillow is the only
candidate with wheels for Python 3.14 on both platforms (read on PyPI, see Context). Only
`citybake_cli` imports it, on the input side, as with pyarrow; `citybake` receives arrays.
Its licence MIT-CMU is permissive and has no copyleft, but it is not in the allowed list,
so the owner approves it before it is installed (task 2.1). The libraries inside its
wheels are read from the licence file the wheel ships and listed one by one.

### A grid on the city file's plane, sampled bilinearly

Points at i · `cell_m`, j · `cell_m` from the box's south-west corner on the same local
plane as the city file, so a reader needs no projection to put the two together. Each
point is mapped back to longitude and latitude (the plane is affine), then to the pixel
position in Web Mercator at the tile's zoom, and its height interpolated bilinearly from
the four pixel centres around it. Spacing 5 m to start with: GSI's 5 m levels are native
there, the viewer draws a coarser mesh anyway, and the sizes above. The bake measures the
stored size at 2, 5 and 10 m on every area so that the owner can change it from numbers.
Height unit 0.1 m, the unit of the segments' heights; 32-bit integers, so no range limit
in mountains.

### The city file's envelope

Parquet with a JSON header under `cityterrain`, one row group per block with its CRC-32,
zstd at level 19, PLAIN encoding: the footer checks, the CRC and the viewer's Parquet and
zstd libraries are already there and tested against damage. The header key differs from
the city file's so that no reader takes one for the other. Blocks are 2 km by default,
the city file's block edge, so a reader can load ground and map block by block. Heights
are stored as differences along each row (and the first of a row from the first of the
row before): ground changes slowly, so the stored integers stay small and compress
better. This is reasoning, not a measurement; the bake measures the stored size with and
without the differences on Tokyo and Kamikōchi, and the format spec is revised before the
commit if the differences do not pay.

### Credits from a table of elevation sources

`src/citybake_cli/terrain_sources.toml` holds, per GSI level and per Mapterhorn source id
(a trailing `*` covers a source split into parts), the credit as its producer asks for
it, its licence, its kind (bare earth or surface model), its vertical datum, and the page
it follows. GSI asks for the source to be named and, for processed data, for that to be
said; Copernicus GLO-30 asks for a fixed notice. The coverage index's own licence field
names a licence, not a credit wording, so, as for Overture, a table gives the wording.
A used source missing from the table stops the bake.

### Two subcommands and their own settings file

`fetch-terrain` and `bake-terrain` leave the Overture fetch and the city bake untouched.
Terrain has no release id, so its raw folder is named by the date of the fetch, and the
manifest records the provider's version where it states one (Mapterhorn) and each tile's
`ETag` and `Last-Modified`. `terrain.toml` holds the providers and the grid: `bake.toml`
goes into every city file's header, and `fetch.toml` holds Overture's network settings;
its `[retries]` pauses are reused for the terrain requests. Requests go out from the
standard library's HTTP client with a User-Agent of the tool's name and version, four at
a time by default.

### The viewer cuts flat layers to the ground mesh

With terrain, the ground is a mesh every 20 m by default (501 × 501 points, about 0.5
million triangles for a 10 km box, computed), heights taken bilinearly from the file.
Each flat layer's triangles are cut along that mesh's edges and diagonals, and each new
vertex takes the height of the ground triangle it lies in; so a flat layer lies exactly
on the ground, the ground still writes depth with polygon offset, and the drawing order
and the stencil openings work as before. Alternative considered: drawing the flat layers
into a texture laid on the ground; a 10 km box at 1 m per pixel is 10 000² pixels, 400 MB
as RGBA (computed), and a coarser texture blurs the roads. The cut is a pure function in
its own module, tested under Node.

The ground and the flat layers are drawn unlit, so on terrain the first pictures showed
no relief at all (2026-11-24, the first terrain run of every view). Their colours are
therefore multiplied by a shade from the slope under each vertex and the scene's sun:
1 on level ground, so flat cities look as before, darker on slopes facing away, lighter
on slopes facing the sun, within 0.45 and 1.2. Alternative considered: lit materials for
the flat layers; they would change every colour on level ground too, and the accepted
images without terrain must stay the same.

Standing things: a building stands at the lowest ground height under its outline's
vertices (standing it at one vertex, as one Blender importer does, leaves the downhill
side floating); walls and trees stand on the ground at each vertex and position; piers
reach the ground. A run of raised or sunken road or rail vertices takes as base the
ground heights at its two anchors, interpolated by length along the line, so a deck stays
straight over a valley and a trench follows a straight floor. Anchors are the vertices on
the ground (file height 0) and the tunnel mouths, where a line enters a hill at ground
level. A part's end is an anchor only outside a tunnel: the bake cuts lines at the map's
box, and a line cut inside a tunnel ends on the hill above it, not on its track. Found on
a hilly city looked at after the first pictures (Kobe, 2026-11-24): the Sanyo Shinkansen
runs tunnel, viaduct at Shin-Kobe, tunnel, never touches the ground inside the box, and
was drawn on the line between the hills at the two box edges (161 and 291 m), about 170 m
above its station. Outside the outermost anchors the base holds the anchor's height; a
part with no anchor at all keeps its two ends as anchors, as before. These rules are the
viewer's; a game may use others.

## Risks / Trade-offs

- [The owner does not approve Pillow] → no Mapterhorn tile can be decoded; the change
  stops at task 2.1 and is revised (for example GSI only, or a provider with PNG tiles).
- [About 2 100 requests per Japanese area load GSI's server] → four at a time, the
  tool's own User-Agent, raw tiles kept so a bake never fetches again; GSI's terms of use
  for the tile service are read in the probe before the first full fetch.
- [Bangkok has only a surface model, which includes buildings] → the file marks the
  source as `surface`; the pictures judge whether buildings stand in pits.
- [Mapterhorn is a young project and may change or stop] → tiles, version and tile
  dates are kept with the raw data.
- [Mapterhorn's WebP could be lossy] → the probe decodes tiles over flat water and checks
  that the heights are constant; if not, the change is revised before the bake.
- [Bilinear sampling of 1 m data at 5 m picks single pixels and can carry small-scale
  noise] → the pictures judge it; averaging over the cell is a later option.
- [Many more triangles with terrain] → the mesh step is a parameter; draw calls,
  triangles and time to ready are recorded with and without terrain.
- [GSI could still ask for an approval for some use] → their tile list says otherwise;
  if GSI answers differently, Japanese terrain files stay on this machine until it is
  settled.

## Migration Plan

Nothing to migrate: city files, their format and their readers stay as they are; terrain
files are new and can be deleted without effect on the map.
