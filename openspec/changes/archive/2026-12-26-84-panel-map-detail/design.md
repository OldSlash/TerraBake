# Design

## Context

See proposal.md for the problem. What shapes the approach:

- The map is a 2D canvas. `MapLayer` keeps one picture of the whole world and one sharper picture of the
  view with a margin of up to 192 px; both are drawn by a worker from Natural Earth and moved and stretched
  to the live view on every frame. Labels, the area, the squares and the point are drawn over them on the
  page at each frame.
- `MapLayer.request` puts off a drawing by 85 ms at every change of the scale and begins the wait anew at the
  next one. A wheel that turns steadily changes it at each frame, so nothing is drawn until it rests.
- The narrowest view is 2^24 px to the width of the world: 2.2 km across at Tokyo on a map 1 155 px wide.
- The panel also runs in the desktop client, from a private address, with the same files.

Every width below is that of a map of 1 155 x 945 px, which a window of 1600 x 1000 gives.

## Goals / Non-Goals

**Goals:**

- Enough on the map to recognise a place at every width.
- The viewer alone changes; nothing is installed.

**Non-Goals:**

- A general map library. The map draws what helps to choose an area.
- Detail without the network. The base map stays the part that needs none.

## Decisions

### 1. Vector tiles of OpenFreeMap

No source on this machine holds streets for a place that was never fetched, so the detail has to be
downloaded for the view. The tiles of the first two were read and drawn over Tokyo; the others were judged by
their scale, their terms or what is on this machine:

| Source | What was found |
|---|---|
| **OpenFreeMap**, vector tiles, zoom 0 to 14 | roads with their class at every zoom, names in Latin letters, buildings from zoom 13; no key and no limit on views; tiles may be read from any page and are marked to be kept for ten years; a new address for each edition |
| Overture's own tiles of the release that is baked | below zoom 14 most roads have no class (5 060 of 5 316 in one tile of Tokyo at zoom 13), so a motorway cannot be told from a footpath; 5.1 to 11.3 MB a view between 200 and 20 km |
| Natural Earth's roads and towns at 1:10 million | made for a view of a country: no street, and nothing new below some 100 km (an estimate) |
| The standard picture tiles of openstreetmap.org | every street, but pictures: blurred on a dense screen, in other colours, names in local letters only; the rules ask for modest use and a cache that is kept up |
| The raw data of fetched areas | only where something was fetched already, not where a new area is sought |

OpenFreeMap over the five test areas, the view with its margin, first request:

| Across | Bangkok | Tokyo | Osaka | Kamikochi | Boston |
|---:|---:|---:|---:|---:|---:|
| 1 000 km | 863 KB | 545 KB | 800 KB | 682 KB | 1 253 KB |
| 500 km | 596 | 734 | 1 159 | 1 002 | 1 068 |
| 200 km | 358 | 803 | 932 | 942 | 863 |
| 60 km | 445 | 984 | 844 | 333 | 1 024 |
| 20 km | 1 866 | 530 | 479 | 76 | 681 |
| 5 km | 3 219 | 583 | 1 075 | 67 | 550 |
| 2.5 km | 1 182 | 3 891 | 1 707 | 35 | 1 660 |

4 to 16 tiles a view, all there after 12 to 221 ms on this machine's connection. Without the margin, reading
a view of 1 to 9 tiles took 0 to 54 ms in Node, and drawing one of Tokyo between 200 and 5 km 12 to 221 ms in
the browser. The TileJSON is `https://tiles.openfreemap.org/planet`.

The service promises no availability and may end. So the map does not lean on it (decision 5), and its
address is a setting.

### 2. The page asks the service itself

The page fetches the tiles; the browser keeps them as their headers say. The bake server is not involved.
Passing them through the server was considered: it would answer nothing else while a tile is on its way,
since it takes one request at a time, and would need a cache with a size and an age of its own. Asking from
a page is also the use the service describes; for programs that collect tiles it has other rules.

The window that owns the page fetches and hands the bytes to the worker, as it does with Natural Earth's
files, because the desktop client's private address is not one a worker can rely on. Requests carry no
cookies (`credentials: 'omit'`) and no path of the page.

### 3. A reader of our own

A module `viewer/vector-tile.js` reads the layers and attributes the map draws and passes over the rest.
The format is a short list of numbered fields; a trial reader of a few dozen lines read the tiles of 21 views
over Tokyo, Kamikochi and Boston. A library would be a new dependency for that. A tile that ends too early or
points outside itself is refused as a whole.

### 4. Which tiles, and what is drawn of them

- Below 1 000 km across (`DETAIL_BELOW_M`) tiles are drawn over the 1:10 million files. At 1 500 km nine
  tiles over Tokyo hold 6 motorways, at 500 km motorways, trunk and primary roads: above the bound the tiles
  add little.
- The zoom is the largest whole one at which a tile is drawn at least 512 px wide, at most 14. Further in,
  tiles of zoom 14 are drawn larger; they are lines and stay sharp.
- Under a tile that is there the base map is not seen: its square is filled as land first, then with its own
  water. At 20 km Natural Earth's Tokyo Bay is a few straight edges and would show as a second shore.
- Order: land, woods and parks, water, buildings, minor streets, larger roads, railways, motorways, borders.
  Widths grow with the zoom. The colours of land, water, rivers and borders stay those of today; the
  new ones join them in `COLOURS`, light enough that the area's outline, the squares, the marks of the world
  grid and the painted region stay the strongest things on the map.
- A canvas fills many shapes at once in a time that grows much faster than their number: the 69 000 rings of
  the houses in a view of Tokyo at 2.2 km took 2.5 s as one shape, more than all else together, and 0.06 s in
  portions of 200. A portion never ends between a ring and its holes.
- Names are the tiles' places, in Latin letters where the tile has them, by class and rank, through the
  present choice that lets no two labels overlap. Where no tile is there Natural Earth's names stay. A place
  both sources name is written once.
- Read tiles are kept in the worker, the ones used last, as many as three views need: 48 by the largest view
  measured. Task 2.3 measures the memory that takes.

### 5. The base map under it

A square without its tile, because it is late, missing, damaged or the network is gone, shows part of a wider
tile that was read before, or the narrower ones in it, or the 1:10 million map. So a slow or ended service costs detail and nothing else, and the panel's promise to work
without the network holds.

The TileJSON is asked for once, when the detail is first needed. Its tiles' address names an edition. For
an edition that is gone, as for any tile it does not have, the service answers 200 without a byte (asked with
an edition of 2020 and with zoom 15), so an answer without a byte is no tile. When a view gets none at all, the
TileJSON is asked for again, and only once more in vain.

### 6. Drawing during the zoom

The wait that begins anew becomes a beat: a drawing begins as soon as the one before is done and at least
150 ms after it began, for the view of that moment, and one more follows the last change. One drawing at a
time stays the rule. A finished picture of another scale is no longer thrown away while the view moves: it
takes the place of the older one if it fits the present view better. Today it is dropped, which would leave
a steady zoom without any new picture even with the beat.

Tiles are asked for at the same beat, not at every step of the wheel, and those of views passed through are
given up. A picture remembers which tiles it was drawn with; it counts as settled when every tile of the view
is there or has failed.

Shortening the 85 ms was considered: a wheel or a touch pad sends its steps some 16 ms apart or less, so any
wait that begins anew has the same fault.

### 7. The credit

The line at the bottom keeps its three parts and gets no new one: the credit stands where "Natural Earth"
stands today, "20 km across · OpenFreeMap © OpenMapTiles Data from OpenStreetMap · Drag to pan, wheel to
zoom". Natural Earth asks for no credit. That detail is missing is not told. The credit is taken from the
TileJSON's `attribution`, so that another service brings its own; it is markup from another site, so it is taken
apart into text and links and built anew. The line lets the pointer through today; its links must not. The desktop client refuses every new
window, so there the links do nothing, like the panel's link to openstreetmap.org.

The rule that the viewer shows no credit is about baked maps, whose files carry it. Here nothing is baked and
the page is the only place where the credit can stand.

## Risks / Trade-offs

- [The service learns which places are looked at] → nothing is asked for at 1 000 km across or wider, only
  numbers of squares are sent, and one setting turns it off. Fetching an area tells Overture's store the
  same.
- [The service ends or changes its layers] → the base map stays, another
  service of the same layers is named in the settings.
- [Dense places are heavy: 3.9 MB for a view of Tokyo at 2.5 km] → each tile is loaded once and drawn as it
  comes.
- [Streets under the squares of an area make the map busy] → light colours, checked in pictures with an area
  chosen and with the world grid (task 4.2).
- [OpenStreetMap is newer than the release that is baked] → the map is for finding a place; a street may be
  on it and not yet in the bake.
