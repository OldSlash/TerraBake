# Design

## Context

See proposal.md for why. The segment layer keeps every segment whole and stores what
changes along it as spans between protected vertices, placed by geodesic fraction before
clipping (`docs/ARCHITECTURE.md`, Bake, Segments). Flags come from `road_flags` and
`rail_flags`; only `is_bridge` and `is_tunnel` become spans today, and the level becomes an
order span. The viewer turns order into height (6 m per level, at least 6 m on a bridge)
and finds where lines meet by comparing line-end coordinates in file units. Every vertex
carries its index through GEOS as Z during simplification, so values per vertex survive
it. After change 11 the raw segments carry JSON copies of `connectors` (connector id and
position `at` along the segment) and `access_restrictions`.

Facts the rules rest on, read in the release `2026-11-18.0` of Tokyo and Osaka on
2026-11-23: levels range from −7 to 5; there is no elevation of any deck, embankment or
tunnel, no cutting or embankment flag, no lane count; of 3 491 bridge lines and outlines
in Tokyo's infrastructure 7 carry a height. Heights must therefore be derived.

## Goals / Non-Goals

**Goals:**
- One height per vertex, the same for every reader, with ramps a road could carry.
- Every ramp that breaks its class's grade counted and named in the report.

**Non-Goals:**
- Physical accuracy: the heights are plausible, not surveyed.
- Clearance over water, terrain, the road graph as data in the file.

## Decisions

### Heights in the bake, stored per vertex

The owner decided on 2026-11-23 that the bake computes heights and the file stores them,
so a game and the viewer use the same ones. Measured on an emulation (the city files of
change 10 written again by the project's writer with a `zs` column filled from a rough
profile of 6.5–7 m per level and linear ramps over one neighbour): a list per segment,
empty when every height is 0, adds 50 907 bytes to Tokyo and 38 153 to Osaka; one value
for every vertex of every segment adds 62 315 bytes to Tokyo. The empty list for segments
on the ground is chosen. Heights per span, like the order, were rejected: a ramp runs
across span ends and across segments, which a value per span cannot describe.

### INT32 lists in decimetres

`zs` is a list of INT32 like `spans`, `xs` and `ys`; zstd removes the unused high bytes
(the emulation stored 41 921 heights in 50.9 KB with everything around them). Decimetres
match the building heights. Rounding half away from zero matches the coordinates.

### The graph from connectors

Ramps follow the data's own topology: each segment lists its connectors with their
position along it. Two segment ends that share a connector, with no third segment at it,
continue each other; anything else is a junction. Alternative, rejected: matching line
ends by coordinates in file units, as the viewer does now. It sees neither a connector
inside a segment (a side road joining mid-segment) nor ends moved by clipping.

### The order of the rules

1. Targets per stretch from level and flags (spec, "Target heights").
2. Crossings: edges of all kept segments in a Shapely STRtree on the local plane; pairs
   that share a connector are skipped; for pairs of different levels the higher deck is
   raised as a whole to clear the lower one. Levels are processed from the lowest up, so a
   deck is raised only after everything under it is final; the data's highest level is 5,
   so at most five passes.
3. Pins: portals at the portal depth; a junction of three or more ground edges, a node
   between an open and a ground edge, and the end of a road or rail deck or of a tunnel
   where two or more roads or railways on the ground meet, at 0; footway decks at their
   height.
4. Decks: every other deck node takes its target, bounded above by every pin it reaches
   (value plus the path's allowance, grade times length) and below by every higher deck it
   reaches, over the edges of roads and rail; a line joining a deck that runs on reaches it
   along the deck only.
5. Everything else, with the decks pinned at those heights: its target within the same
   bounds over all edges; where the bounds cross, the height is interpolated between the
   two pins and the ramp is steeper than its grade.
6. Ramp ends become vertices where a ramp meets its target inside an edge, existing ones
   within 5 cm taken. Lengths are measured on the local plane, which is within 0.1 % of
   geodesic on 1000 random pairs in each of the five boxes (the measurement in
   `docs/ARCHITECTURE.md`, Geometry).

The bounds are two Dijkstra searches per pass over the node graph, limited to the nodes a
height other than 0 can reach.

### How the rules were found on Tokyo

The first form of the rules, decks flat over their whole span with ramps only on the
approaches, gave 1 410 road ramps steeper than their grade in Tokyo (and 4 449 on
footways): OpenStreetMap marks a bridge together with its own descent, and a street corner
often lies 10 to 50 m past the bridge's end. Measured on Tokyo after each step (road ramps
steeper than allowed): edges inside tunnels left out of the figures and tunnels reaching
their depth at the grade, 1 410; a road deck ending at a street corner lands there, 1 309;
decks give way to pins within their grade's reach (the two passes), 566; footways cannot
move a road deck and a joining road cannot pull a viaduct down, 517; a tunnel ending at a
street corner and a footbridge touching a road lie at 0, 384. The remaining ramps are
portals or decks a few metres from a junction, where the data leaves no room; they are
listed in the report. Footways stay steep where their stairs and lifts are missing from
the data.

All of this runs before clipping, on whole segments, because a ramp into the box may start
outside it.

### Rules changed after the first review

The owner's review of the pictures found entrances drawn as tunnels, footbridges with saw
teeth under their stairs and spikes along their decks. Measured on Tokyo's segments with
the first rules (a scratch run of the heights over the whole area, vertices inside a deck or
a footway ramp more than 1 m above or below both neighbours):

- Footways, steps and service roads with a tunnel flag and no negative level (passages
  through buildings and gates: 456 footway, 106 road and 103 rail stretches in Tokyo, most
  of them under a building) were sent 8 m down, and every line meeting them got a portal
  and a trench. The data marks underground tunnels with a negative level; a tunnel without
  one is now a passage at grade.
- 400 such spikes and dips in Tokyo, 157 in Osaka, nearly all on footways: a ground pin or
  a portal on a vertex inside a footbridge (a connector shared with a road or a passage),
  and footway ramps on the ground. Every footway on the ground within 81 m of a footbridge
  (its height over the footway grade) was raised into a ramp, and pinned back to 0 at each
  junction on the way, which drew saw teeth.

The new rules: a deck that runs on through a vertex keeps its height there; a deck or
tunnel that ends inside a line on the ground lands at 0; footways on the ground do not ramp
(only the edge next to a footway deck slopes); a footway deck holds its height where it
meets a tunnel; steps are the way down and never hold a deck height. Roads and rail keep
their ramps. Alternatives: smoothing heights after the solve, which hides the conflicts of
the data instead of resolving them by rule; dropping footway decks to the ground, which
loses the footbridges.

### Values of the rules

All are settings in `[heights]` of `bake.toml`, starting values to be judged from
pictures. Clearances (5.0 m over roads, 6.0 m over rail, 2.5 m over footways) and deck
thickness (1.5 m, 0.6 m for footways) are estimates from typical road and rail practice.
The height per level, 6.5 m, is the road clearance plus the deck. The portal depth, 6.5 m,
puts the tunnel roof at the ground where the tunnel starts. The grades (motorway 5 %,
motorway link 7 %, trunk and primary 6 %, other roads 8 %, rail 3.5 %, footways 8 %,
steps 50 %) are estimates from typical Japanese design limits by design speed, not checked
against a primary source. The low bridge height of 3.0 m is for the bridges without a level
(305 in Tokyo, 143 in Osaka), mostly small bridges over canals; clearance over water is not
computed, since it would make the segment layer read the water layer.

### Simplification and rounding

Between two protected vertices the height is linear in length along the line, so
removing an inner vertex moves a height by at most the grade times the simplification
tolerance (8 % of 1 m, under one decimetre). Grades are checked before rounding; on very
short edges rounding alone can exceed a grade, so the report measures grades before
rounding.

### One-way and indoor

The one-way rule is the pattern change 11 counted (backward denied with no condition:
336 of 339 motorway segments in Tokyo). Indoor and covered become spans like bridge and
tunnel, read from the flags of the segment's own subtype. Nothing in this change draws
them differently; change 13 does.

### Viewer

Ribbon vertices take the file's heights. Stretches above 0 use the depth buffer, as raised
bridges do now; tunnels stay hidden; stretches below 0 outside a tunnel lie flat on the
ground in the flat order, as now, until trenches exist. The viewer's own rule (6 m per
level, the one-edge ramp, the 25 m ramp at a free deck end) and its coordinate matching of
line ends are removed.

## Risks / Trade-offs

- [Levels are drawing orders, not elevations; mappers sometimes give crossing decks the
  same level] → no clearance rule applies between equal levels; the report counts
  crossings of decks at equal levels so they can be seen in pictures.
- [Dense junctions leave no room for ramps at the allowed grade] → those ramps are made
  steeper and listed; the pictures decide whether a setting must change.
- [The bake gets slower: crossings over about 220 000 edges in Tokyo, ramps in Python] →
  whole-array work where possible; the time of the new step is measured per area and
  compared with change 10 (Tokyo 16.6 s).
- [Files baked before this change have no `zs`] → they read as all heights 0 and draw
  flat; every area is baked again in this change.
- [The format changes without a version change] → nothing has been published; the owner
  decides about the version.
