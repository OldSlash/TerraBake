# Design

## Context

See proposal.md for why. Today (`docs/ARCHITECTURE.md`): segments are stored whole with
their class, subclass, one-way flag, spans (bridge, tunnel, order, width, indoor,
covered) and per-vertex heights; the viewer draws each as a strip as wide as its width
span or its class's width (motorway 20 m down to residential 7 m, halved when one-way),
flat ribbons on the ground in one sorted buffer, decks and trenches as bodies. Segments
are simplified at 1.0 m (`bake.toml`). Piers and template trees are placed by rules in
the viewer, not stored. The camera has a vertical field of view of 45°.

Read in the release `2026-11-18.0` on 2026-11-24, inside the boxes:

- Overture's segment files have no `source_tags` column, so the crosswalk segments
  (subclass crosswalk: Tokyo 4 696, Boston 7 410) carry no marking kind.
- `infrastructure` holds points of subtype `transportation` with class `crossing`, `stop`
  and `give_way`, all with OpenStreetMap's `highway` tag of the same name (two crossings
  in Boston are also rail level crossings), and keeps their tags in `source_tags`.
- Crossing tags present (Tokyo / Osaka / Boston / Bangkok): `crossing:markings` on 6 176 /
  3 397 / 14 799 / 1 290 of 16 022 / 11 636 / 17 427 / 6 576 crossings; `crossing` on
  10 536 / 10 691 / 15 428 / 2 330. Most frequent values in Tokyo: `crossing=traffic_signals`
  5 057, `crossing:markings=yes` 3 481, `crossing=uncontrolled` 2 537, `crossing=marked`
  2 299, `crossing:markings=zebra` 1 940, `crossing:markings=no` 728; in Boston
  `crossing=marked` 4 736, `crossing:markings=ladder` 3 648, `crossing:markings=no` 3 641,
  `crossing=unmarked` 3 410, `crossing:markings=zebra` 2 717, `crossing:markings=lines`
  719.
- Stop points carry `direction` (forward or backward) on 3 426 of 3 509 in Tokyo and
  2 030 of 2 037 in Osaka.
- Boston's width spans: 14 797 values on roads, median 12.2 m and 90th percentile 24.4 m
  (40 and 80 feet), 171 above 40 m; Tokyo has width spans on 52 of 12 404 main roads.

## Goals / Non-Goals

**Goals:**
- Crossing, stop and give-way positions in the file, with the marking kind the data
  states.
- Markings that a reader draws by a rule from the file alone, as piers and trees are.

**Non-Goals:**
- Lane counts from data, turn arrows, markings at signalled junctions, national styles.

## Decisions

### A point layer of its own

Crossings, stops and give-ways are separate points in the data (OpenStreetMap nodes on
the road). A layer of points (code 9) stores them as they are, like the tree layer, and a
game can use the positions without the viewer's rules. Alternative considered: the
crosswalk segments; they have no tags, so no marking kind. Alternative considered:
attaching the points to their segments in the bake; that needs matching across clipping
and simplification for no gain in this change, since the viewer finds the road by
distance.

### Marking kind by a table over three tags

The table follows the values seen above. `crossing:markings` says the most and is read
first; `crossing` tells marked from unmarked where it is missing; `crossing_ref=zebra` is
the last resort. `crossing=traffic_signals` is taken as marked (code 2): a signalled
crossing in these four cities is painted, which the pictures check (5 057 crossings in
Tokyo depend on it). Values not in the table become 9 (other) or 0 (unknown) and are
counted in the report, so a new value shows up there.

### Markings drawn by a rule in the viewer, not stored

The lines follow the stored segments and their drawn width, so a rule over the file
places them the same on every load, as for piers; a game draws its own from the same
data. Starting values in a table of the viewer: lane width 3.25 m (a common urban lane
width), centre line from a drawn width of 5.5 m (two lanes of 2.75 m), lines 0.15 m,
dashes 5 m with 5 m gaps, crosswalks 4 m along the road with stripes 0.45 m wide and
0.45 m apart, stop lines 0.45 m. They are revisited from the pictures.

Lanes come from the drawn width because the data holds no lane counts. In Boston the
width spans look like widths between property lines (round feet, up to 61 m), so lanes
may come out too many there; the close view judges it. Alternative considered: class
widths only; it would ignore the one width the data gives in Tokyo and Bangkok.

### A crossing finds its road by distance

A crossing point lies on its road in the data; simplification at 1.0 m and rounding to
0.1 m can move the line by about 1 m from it. The viewer takes the nearest marked
stretch whose line lies within its half width plus 1 m of the point, and draws the
crosswalk square to the road at that point. Skewed crossings are drawn square in this
change.

### Stop lines across the whole street

A stop line spans the full drawn width, square to the road. The `direction` tag would
allow drawing it only across the approaching lanes, but that also needs the driving side
of each area, which neither the data nor the area files hold; left for later.

### Off unless asked, two draws when on

Markings are drawn only with `?markings=1` or the switch, so every accepted image stays
valid. Ground markings are one mesh after the ground ribbons in the flat order, without
depth; deck markings are one mesh on the deck tops with the depth buffer and polygon
offset toward the camera, so they neither flicker against the deck nor show through it.

### Close views at 250 m

At the existing views' distances of 520 to 2 600 m one pixel covers 0.43 to 2.15 m
(computed from the 45° field of view on 1 000 pixel rows), so 0.15 m lines cannot be
judged there. At 250 m a pixel covers about 0.21 m. One view `markings` per area at
250 m; Kamikōchi has too few marked roads to need one. Tokyo's looks at the Sukiyabashi
crossing on Harumi-dōri rather than at Tokyo Station: a first try at the station showed
mostly its pedestrian plaza and the tracks.

### With terrain

Ground markings go through the same cut as the other flat layers (change 18); deck
markings follow the deck's base rule. Nothing else depends on terrain.

## Risks / Trade-offs

- [Crossing points not on a drawn road, for example where two footways meet] → nothing is
  drawn there; the report counts crossings, the viewer does not need to.
- [Lane counts from width are wrong where the width is not the carriageway's] → visible
  in the close views; lanes from OpenStreetMap are the later fix.
- [Marked crossings on narrow streets cover the whole street] → that is how they are
  painted; the pictures judge it.
- [More triangles] → measured as triangles and time to ready in the close views and the
  overviews with and without markings.
