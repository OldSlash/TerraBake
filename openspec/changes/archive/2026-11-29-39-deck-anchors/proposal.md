# Proposal: 39 deck anchors

## Why

On terrain, a road or rail deck or trench stands on a base taken between the line's ground
anchors: vertices at height 0, tunnel mouths, and a part's ends outside a tunnel. The base
runs straight from one anchor to the next, so a bridge crosses a valley level instead of
following its floor. A line cut at a tile border keeps only the anchors inside its tile. Where
the cut point is off the ground, the next anchor lies beyond the border, and a reader of the
tile has nothing to go on: the viewer takes the cut point as an anchor on the ground, and the
deck bends down toward the ground at the border. Inside a loaded set the viewer hides this by
joining the pieces before drawing. A tile read alone, a cut at the edge of the loaded tiles,
and every cut at the edge of an area are drawn wrong. The tile does not hold what is needed to
draw it correctly, and that is a defect of the bake.

Measured on the five test areas (the tile sets baked on 2026-11-27 from release
2026-11-18.0, 100 tiles of 1 km each, the current build, this machine), with whole lines
from the project's own segment bake:

| Area | Cut ends off the ground | Of them at the area's edge | No anchor beyond | Farthest anchor along the line | Farthest anchor outside the area |
|---|---:|---:|---:|---:|---:|
| Bangkok | 1 128 | 95 | 46 | 30.6 km | 22.3 km |
| Tokyo | 2 686 | 217 | 399 | 32.6 km | 17.8 km |
| Osaka | 1 880 | 127 | 112 | 15.9 km | 9.5 km |
| Kamikōchi | 5 | 1 | 2 | 74 m | 64 m |
| Boston | 945 | 23 | 47 | 5.4 km | 1.1 km |

The anchor a piece needs can lie tens of kilometres away along an elevated expressway, so
neither the neighbouring tile nor a fixed margin around the area holds it. Nor can a chunk
of the bake find it alone: a chunk knows exact heights only on its own tiles and within
`margin_m` − 2 · `reach_m` (200 m with the shipped settings) of them. Measured on Tokyo
baked in one chunk and in four (2026-11-28, this machine): 43 of its 100 tiles differ, only
in the anchors beyond their cuts, at 140 cut ends, none of them with an anchor within 200 m.
An anchor taken from the chunk's own network makes a tile depend on the chunks, the margin
and the area. The anchor must come from the baked tiles themselves.

## What Changes

1. **Ground anchors in the format.** The rule that makes a vertex an anchor, used by the
   viewer today, becomes part of the city file format, applied to the line as the tiles in
   the output folder hold it, its pieces joined at their cut points.
2. **The anchor beyond each cut end, in the city tile.** For every cut end of a road or rail
   piece off the ground, the tile's header holds the nearest ground anchor of that line beyond
   the cut: its distance in centimetres along the line from the cut point and its point
   relative to the cut point, or a mark that the line leaves the baked tiles before an
   anchor. A point the cut adds where its edge leaves the ground takes a height off 0, so
   that it is such a cut end and not an anchor the joined line lacks. A tile without such a
   cut end keeps its bytes.
3. **Lines without a ground anchor.** A line that holds no ground anchor in the baked tiles
   (a line inside a tunnel all the way) is anchored at its ends there; the header lists the
   rows of its pieces that have an end of their own, so that a reader of the tile takes that
   end as an anchor.
4. **The seams completed after the chunks.** Each chunk finds the anchors on its own tiles.
   After the last chunk the bake follows every line that leaves its chunk on the way to its
   anchor through the other tiles it baked and the tiles already in the output folder, and
   rewrites only the header of a tile whose anchors change. A tile's bytes then depend only
   on its data and the tiles baked around it, not on the chunks, the margin, the workers or
   the order of the bakes.
5. **The ground at those anchors, in the terrain tile.** The terrain tile beside a city tile
   holds, for each of its city tile's anchors beyond a cut, the grid cell the anchor lies in
   and the heights and sources of its four grid points, equal to those grid points of the
   terrain tile that holds them. A reader then takes the anchor's ground height from the
   tile pair alone, by the same bilinear rule as from a loaded grid. An anchor never stops a
   bake: a point taken from another area's terrain tile keeps its source, credited; where no
   terrain is baked yet, the four points are written with the source −1 (a point the provider
   has no data for keeps source 0) and a reader takes the anchor as none. Every bake ends by
   rewriting the header of each terrain tile of the strip that no longer answers its city
   tile's anchors, and the terrain bake of an area fills in the points not baked that lie in
   its tiles. The mark costs 4 bytes of header text per such anchor, 0 bytes on the five test
   areas.
6. **Joined files.** A joined city file keeps the anchors and the rows without a ground
   anchor of the cut ends left at the set's border, and the joined terrain file their
   heights; a cut the join closes needs none.
7. **The viewer takes the stored anchors.** A cut end that needs an anchor is no longer one;
   the stored anchor beyond it is, and so is a listed row's own end. A tile drawn alone and
   the edge of the loaded tiles then give the decks and trenches of the joined set.
8. **Readers, dump, golden files.** Both city readers and both terrain readers read and
   check the new header fields; golden tiles and damaged variants cover them.
9. **Baked again.** The five test areas, Kobe and the grid strips are baked again; the files
   from before are kept until the change is accepted. The terrain fetch and the order of the
   steps stay as they are.

What storing the anchors costs, measured on the five test areas' tile sets baked on
2026-11-28 (this machine): the anchors a model of the seams gives every cut end of every
tile, written as the header text the writers write, against the city and terrain tiles
(44 551 839 bytes) and the whole sets (every file in each set's folder, 110 110 910 bytes):

| Area | City tiles | Terrain tiles | Together | Of the city and terrain tiles | Of the whole set |
|---|---:|---:|---:|---:|---:|
| Bangkok | +21 802 B | +42 671 B | +64 473 B | +0.74 % | +0.27 % |
| Tokyo | +49 803 B | +94 989 B | +144 792 B | +1.30 % | +0.48 % |
| Osaka | +35 147 B | +63 392 B | +98 539 B | +0.90 % | +0.31 % |
| Kamikōchi | +123 B | +206 B | +329 B | +0.01 % | +0.01 % |
| Boston | +18 436 B | +37 861 B | +56 297 B | +0.70 % | +0.31 % |
| Five areas | +125 311 B | +239 119 B | +364 430 B | +0.82 % | +0.33 % |

Of the city tiles' bytes, the rows without a ground anchor take 3 795 B. Options measured the
same way, for the five areas:

| Option | City and terrain tiles | Of them | Of the whole sets |
|---|---:|---:|---:|
| This change: distances in centimetres, points relative to the cut | +364 430 B | +0.82 % | +0.33 % |
| Distances in decimetres | +359 083 B | +0.81 % | +0.33 % |
| Points absolute instead of relative | +376 460 B | +0.84 % | +0.34 % |
| Anchors from each chunk's own network, as first applied | +391 020 B | +0.88 % | +0.36 % |

Decimetres leave two vertices of Kobe 1.65 cm off the base of the joined set; absolute points
would let the terrain bake read the anchors from the city headers alone, which it now takes
from their segment layer (0.63 s for Tokyo's 100 tiles). The joined city files gain 5 055 B
in all for the cut ends at their borders.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `city-file-format`: ground anchors defined on the line the baked tiles hold; the tile
  header's `cut_anchors` and `anchorless_rows`, their meaning, their checks in the readers
  and their place in joined files.
- `terrain-file-format`: the terrain tile header's `anchor_cells`, `anchor_heights` and
  `anchor_sources`, their checks, the source −1 of an anchor where no terrain is baked, the
  sources of anchor points in the credit, and their place in the joined terrain file.
- `tile-grid`: the bake finds the anchor beyond each cut end on the line through the baked
  tiles; a point the cut adds where its edge leaves the ground is not at height 0.
- `tile-bake`: the seams completed after the chunks; a grid tile the same from every area
  once its strip's tiles are the same; in a strip, the terrain tiles beside the city tiles
  the bake changed brought up to date, and their entries in the index's terrain part.
- `tile-join`: the join keeps the anchors and the rows without a ground anchor of the cut
  ends left at the set's border.
- `bake-terrain`: the four grid points around each anchor taken from the terrain tile that
  holds them, with their sources, or as not baked (source −1) where none does, never a stop;
  the terrain tiles of other areas brought up to date and their points not baked filled in.
- `viewer`: a cut end that needs an anchor is not one; the stored anchor beyond it is, and a
  listed row's own end; an anchor not baked is none; a terrain tile is checked against its
  city tile's anchors.
- `format-conformance`: golden tiles with anchors and damaged variants of them.

## Impact

- Code: `src/citybake/tiles/cut.py`, `src/citybake/tiles/tiling.py` and a new
  `src/citybake/tiles/seams.py` (anchors at a cut and the seams), the tile header and the
  chunk results in `src/citybake/pipeline.py`, `src/citybake_cli/tile_bake.py` (the seams
  after the chunks, the strip check), `src/citybake/tiles/join.py` and
  `src/citybake_cli/join.py`, `src/citymap/schema.py`, `src/citymap/reader.py`,
  `src/citymap/writer.py` and `src/citymap/terrain.py`, `src/citybake_cli/terrain_bake.py`
  and `src/citybake_cli/terrain_join.py`, `viewer/reader.js`, `viewer/terrain.js`,
  `viewer/drape.js`, `viewer/tiles.js`; tests and the golden files in `testdata/golden/`;
  `docs/ARCHITECTURE.md`.
- Files: a city tile or joined file gains `cut_anchors` only when it has a cut end off the
  ground, and `anchorless_rows` only when it has a listed row; its terrain tile or joined
  terrain file the anchor fields then; a tile holding a point the cut adds where its edge
  leaves the ground gets that point's new height; every other file keeps its bytes.
  `format_version` stays 0.
- A tile's header can change when a neighbouring tile is baked later: its SHA-256 in the
  index changes, the bytes before its footer stay.
- Fetch: no change; every anchor lies in a baked tile, inside the terrain the fetch covers.
- Order of work: change 37 (the runs and their steps) is merged before this change starts.
- The branch: `change/39-deck-anchors` from `lean-bake`, merged back into it.

## Out of scope

- Drawing a set tile by tile in the viewer; this change makes each tile carry what that
  needs, the drawing is a change of its own.
- The anchor rule itself and the base between anchors: both stay as the viewer draws them
  today.
- An anchor beyond the edge of the baked tiles: a line leaving them off the ground holds the
  height of its last anchor there until the tiles beyond are baked.
- Walls and water lines: they take no base from anchors.
- Lines that are not cut: their anchors are their own vertices.
- A bake report figure for the anchors.
- The Linux check, which stays postponed.
