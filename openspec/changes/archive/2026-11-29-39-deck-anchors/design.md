# Design

## Context

See `proposal.md` for why. Today the anchor rule exists only in the viewer
(`viewer/drape.js`, `segmentBases`): per part of a road or rail line, the vertices at
height 0, the tunnel mouths and the part's ends outside a tunnel; a run of vertices between
two anchors takes the ground heights at both, interpolated by length along the line, and
vertices beyond the outermost anchor hold that anchor's height; a part without any anchor is
anchored at its first and last vertex. The city bake takes every segment whole, sets its
heights on the network within the margin, simplifies and rounds it whole, and only then cuts
it at the tile borders (`src/citybake/tiles/cut.py`), chunk by chunk. Heights are exact on a
chunk's own tiles and within `margin_m` − 2 · `reach_m` of them, and estimates beyond. The
join (`src/citybake/tiles/join.py`) and the viewer (`viewer/tiles.js`) join the pieces of a
line at their cut points and drop the points the cut added (code 1).

## Goals / Non-Goals

**Goals:**
- A city tile and the terrain tile beside it hold everything the base of their pieces needs,
  so that a tile read alone gives the bases of the joined set within 1 cm.
- A tile's bytes depend only on its data and the tiles baked around it in the output folder.
- Every file without a cut end that needs an anchor keeps its bytes.

**Non-Goals:**
- Drawing a set tile by tile; the viewer keeps joining loaded pieces as it does today.
- Any change to the anchor rule or to the base between anchors.
- An anchor beyond the baked tiles.

## Decisions

### 1. The anchor rule becomes part of the city file format, on the line the tiles hold

The rule of `segmentBases` is written into the `city-file-format` spec as "Ground anchors of
a road or rail line" and the bake implements it in Python. A game reading the files must take
the same anchors, so the rule belongs to the format. The line it applies to is the line the
tiles in the output folder hold: the pieces of one key joined at their cut points, a point
the cut added between two of them not being a vertex of it (the join drops it). That line is
the same for every reader of the tiles and every bake that writes them; the whole line of the
fetch is not, because only a chunk's own tiles have exact heights.

Alternatives considered, measured on the five test areas and Kobe (the sets baked on
2026-11-28, this machine), by the vertices whose base in a tile read alone differs from the
joined set's by more than 1 cm:

| Anchor beyond a cut taken from | Vertices off | Largest, Tokyo | Largest, Kobe |
|---|---:|---:|---:|
| Nothing (the cut point as an anchor, before this change) | 20 164 | 39.5 m | 275 m |
| The chunk's network, only within 200 m | 16 134 | 39.5 m | 275 m |
| The chunk's network, within 2 km (a 4.8 km margin) | 9 411 | 39.5 m | 240 m |
| The chunk's network, within 5 km (a 7.8 km margin) | 5 951 | 39.5 m | 236 m |
| The chunk's network, anywhere (as first applied; not reproducible) | 2 310 | 18.2 m | 135 m |
| The baked tiles (this change, a model of it) | 0 | 0.9 mm | 1.0 mm |

A limit on the distance keeps a tile reproducible but leaves the largest errors where they
were: a piece whose stored anchors are both cut off falls back on its cut points. A list of
anchors beside the tiles instead of in them would keep a tile's bytes fixed when a neighbour
is baked, but a tile would then not be enough to draw itself. Computing the anchors in the
reader from the loaded tiles would change a deck each time a neighbour loads.

### 2. A cut end carries the nearest anchor beyond it, not the base

The base of a vertex depends only on the two anchors around it. A piece's vertices between
its last own anchor and a cut point take the base between that anchor and the first anchor
beyond the cut; a piece without an own anchor lies between the two anchors beyond its two
cuts. So each cut end that needs one holds exactly one anchor beyond it: its distance along
the line and its point. The base height itself is rejected: the city bake has no terrain,
and a city file's bytes would then depend on a terrain fetch.

### 3. In the header, not in a column or a file beside the tile

A Parquet column gets a chunk with its own metadata in every row group, one per layer of a
tile, so it costs about 0.5 kB a tile even where it is empty (Kamikōchi: five anchors,
+51 678 bytes as a column over 100 tiles, +136 bytes in the headers); a file beside a tile
carries its own header, about 1.7 kB. A header field is free where it is absent, readers
already skip header fields they do not know, and a header can be rewritten without touching
the bytes before the footer (decision 7). The most cut ends off the ground in one tile is 89
(Tokyo), far below the header's limit of 1 MiB.

### 4. Three integers per cut end, the distance in centimetres

`cut_anchors` holds, for each cut end that needs an anchor, in the file order of the rows and
the start before the end: the distance in centimetres from the cut point to the anchor along
the stored vertices, and the anchor's x and y less the cut point's, in units. A reader finds
the cut ends it belongs to from the cut codes and the heights alone, so no row index is
stored. The point is relative because it is shorter: absolute coordinates in a grid strip run
to millions of units (in the point sets: +12 030 bytes for the five areas). Decimetres were
measured too: 5 347 bytes fewer for the five areas, but two vertices of Kobe then lie 1.65 cm
off, where a deck runs steeply between its anchors; centimetres bring the largest difference
to 1.0 mm.

### 5. Which cut ends need an anchor, and points the cut adds at the ground

A cut end needs one when its height is not 0. A point the cut adds took the height
interpolated on its edge rounded to decimetres, so a line leaving the ground right at a
border could give it 0: the piece then took the cut point as an anchor, while the joined line,
which drops that point, has none there. Such a point now takes 1 or −1 dm whenever an end of
its edge is off the ground, and needs an anchor like any cut end off the ground. Measured in
the model: 3, 7, 0, 0 and 0 such cut ends in Bangkok, Tokyo, Osaka, Kamikōchi and Boston, 1
in Kobe; without the rule one line in Tokyo was 1.43 m off. The alternatives were a second
kind of cut end that needs an anchor at height 0 (its anchor would lie in a piece that holds
no cut end off the ground, so the seams would need every piece of every cut line) and a join
that keeps such a point (the joined line would no longer have the vertices of the uncut
one).

### 6. −1, 0, 0 where the line leaves the baked tiles before an anchor

A line that leaves the baked tiles off the ground, or runs into a tunnel to its own end,
without an anchor on that side, has none beyond the cut; the piece holds the base of its last
anchor, as the joined set does at its border. When the tiles beyond are baked later, the
seams give the anchor there (decision 7).

### 7. The seams after the chunks

A chunk finds the anchor of each cut end on the line through its own tiles. Where the line
leaves the chunk's tiles before the anchor, the chunk returns, for each piece it wrote with a
cut end off the ground, what a walk along the line needs: its key, its two ends (point,
height, cut code, whether the edge there is in a tunnel), its length, its first and last own
anchor with their distances and points, and whether it has any. A walk only ever passes
through such pieces: it stops at the first vertex at height 0, and a cut point off the ground
is off the ground in both pieces that share it. After the last chunk the bake joins these
records at their cut points into the lines the tiles hold, adds the pieces of tiles already in
the output folder that a line enters (their segment layer read, nothing else), and gives
every cut end its anchor. A tile whose `cut_anchors` or `anchorless_rows` change gets only its
header rewritten: the bytes before its footer stay and its footer is written again with the
new header, so the file has the bytes a bake writing it whole would give. Measured on Tokyo:
the 43 tiles that differ between one chunk and four had the same bytes before their footer,
and the four-chunk body with the one-chunk footer gave the one-chunk file byte for byte;
rewriting the footers of all 100 tiles in place and hashing them took 0.36 s and 0.34 s.
Measured in the model: the cut ends whose line leaves its chunk on the way to its anchor were
244, 893, 406, 0 and 146 in the five areas and 190 in Kobe, in 66, 85, 71, 0, 28 and 47
tiles. Tiles of the folder that the bake did not write are rewritten through the partial
folder like its own, and the index entries of every rewritten tile are updated.

### 8. Lines without a ground anchor

A line with no anchor in the baked tiles is anchored at its two ends there, the format's rule
for a part without anchors. The stored anchor of each cut end is then that end in its
direction, and the tile lists in `anchorless_rows` its rows of that line that have an end of
their own, so that a reader takes that end as an anchor: a piece cannot tell alone whether
the rest of its line touches the ground. Measured: 9, 274, 55, 0 and 66 rows in the five areas
and 18 in Kobe, 3 795 bytes for the five; without them Boston kept 298 vertices up to 8.4 m
off.

### 9. Grid strips

A strip folder holds tiles of every area baked into it. The seams follow a line into any of
them, so baking an area beside another completes the other's cut ends at their common
border, and two areas baked into one folder give every tile the same bytes in either order.
The check that a bake gives a tile already in its strip the same bytes compares the tiles
after the seams of both are completed over the strip's tiles.

### 10. Four grid points with their sources and cells in the terrain tile

The terrain tile beside a city tile holds per anchor the heights and sources of the four grid
points around it and the cell (i, j) they span, equal to those grid points of the terrain
tile that holds them.
- Four points, not one height: the viewer then takes the anchor's height from the same
  integers by the same bilinear rule as from a loaded grid, so a piece alone and a piece
  joined with its loaded neighbour take one height.
- Sources: a point's source must be credited.
- Cells: a terrain tile states which anchors it answers, so a city tile whose seams changed
  after its terrain was baked is caught by the viewer and the tests.
Every anchor lies in a baked city tile, so its grid points are inside the region the area's
terrain fetch covers, or, in a grid strip, inside another area's tile. The terrain bake
samples them as grid points where the fetch covers them, and otherwise takes them, with their
sources, from the strip's terrain tile that holds them. The terrain fetch and the order of
the steps stay as they are.

An anchor never stops a bake:
- A source of the other tile that this fetch does not list is listed with the header entry
  the other tile gives it and `points` 0, and credited.
- Where no terrain tile holds the anchor (that area's terrain is not baked), its four points
  are written with the source −1 and the height 0; a reader takes such an anchor as no anchor
  beyond, so the deck holds its height, as at the edge of the baked tiles. The report counts
  those cells and the log names the tiles. Source 0 would not do: it is a point the provider
  has no data for, which the grid and the joined file draw at 0 m, and an anchor there must
  stay at 0 m to match them. Kobe's terrain tiles hold 9 such anchors over the sea at its
  port, all four points of source 0, and one more with one to three; read as no anchor, they
  would have left those tiles' decks off the joined file's bases.
- Every bake ends with a pass that brings the strip's terrain tiles up to date, only their
  header written again. The terrain bake's: every other terrain tile that no longer answers
  its city tile's anchors, or holds an anchor in a tile this bake wrote, whose points it takes
  again, so that points not baked are filled in by the terrain bake of the area holding
  them, whichever is baked first. The city bake's, in a strip: every terrain tile beside a
  city tile it wrote or rewrote that no longer answers its anchors, the new anchors' points
  taken from the strip's terrain tiles or as not baked, and the terrain part of the strip's
  index brought up to date for them. A city bake of a neighbour without terrain thus never
  leaves a terrain tile that the viewer refuses.
- A point set's city bake leaves its terrain tiles as they are, as before: its own terrain
  bake follows it.

What the mark costs: 4 bytes of header text per anchor not baked ("-1" against "0" four
times), measured on the five test areas, Kobe and the grid strips as 0 bytes, since none of
their anchors lies where no terrain is baked (no anchor of a point set can, and the strips
hold no terrain); the pass changes no byte of them (see `acceptance.md`).

### 11. Joined files

A joined city file keeps, for the cut ends left at its set's border, the integers of the tile
pieces whose ends they are, and lists its rows built from listed pieces that have an end of
their own and a cut end; the joined terrain file takes the anchors' points from the terrain
tiles. With every anchor inside the baked tiles, a point set's joined file holds −1, 0, 0 at
its border but for lines without a ground anchor: 5 055 bytes for the five areas.

### 12. The viewer

`viewer/reader.js` and `viewer/terrain.js` read and check the fields; `viewer/drape.js`
treats a cut end that needs an anchor as no anchor and adds the stored anchor at its distance
beyond the part's end, and takes a listed row's own ends as anchors; `viewer/tiles.js` keeps
the stored anchor of a cut end that the merge leaves open, drops it where it joins two pieces,
and lists a merged row when one of its pieces was listed. A set loaded whole and its joined
file keep giving the same picture.

## Risks / Trade-offs

- [A tile changes when a neighbour is baked] → only its header; the index gives its new
  SHA-256, and a game that ships tiles ships those again.
- [A point set's city baked again without its terrain] → the cells check fails the page and
  the tests naming `citybake bake-terrain`; a run of all five steps does both in order.
- [Another area's tile in a strip without terrain] → its anchors' points hold the source −1
  and the deck holds its height there until that area's terrain is baked; its terrain bake
  fills them in, and the report and log say how many wait.
- [A source order that depends on the order of the bakes] → a source that only anchor points
  of another area name is listed after the tile's own, so that the grid's source numbers and
  the bytes before the footer stay; the same bakes in the same order give the same bytes.
- [A large area keeps the pieces of its cut lines for the seams] → a few numbers per piece
  of a cut line, in the main process until the last chunk.
- [An anchor where the provider has no data] → its points take source 0 and height 0, the
  rule for grid points.

## Migration Plan

Move the five test areas', Kobe's and the grid strips' files from `data/baked/` to
`data/baked-before/39-deck-anchors/` (done when the change was first applied), bake
everything again; compare every tile without a cut end that needs an anchor with its copy
byte for byte; keep the copy until the change is accepted. `format_version` stays 0, and the
spec, the golden files and every reader are updated in this change.
