# Proposal: 13 view bridges and tunnels

## Why

After change 12 the file holds the height of every road and rail vertex, but the viewer
still draws decks as flat sheets without thickness, sides or piers, lit by a material
that has no normals and so gets no shading; tunnels vanish without a portal; open
approaches lie on the ground over the streets; ground ribbons are ordered by class alone,
whatever their level; a one-way carriageway is drawn as wide as a whole road, so the two
carriageways of a motorway overlap; footways inside stations lie on the street. The owner
decided on 2026-11-23 that tunnels are shown in full 3D: approaches in trenches, portals,
holes in the ground, and the tunnels themselves hidden with a switch that shows them as
ghosts.

Problems this solves:

- Decks read as paper strips and blend with the roads under them.
- No support under any deck.
- A road going underground ends at a line on the map.
- Underpasses and approaches are drawn over the roads that cross above them.
- Overlapping carriageways on every motorway deck (336 of Tokyo's 339 motorway segments
  are one-way, counted in change 11).
- Indoor and covered footways drawn on the street (1 450 segments in Tokyo).

## What Changes

- Decks as bodies: top at the file's heights, sides, underside and low parapets, with the
  deck thickness the bake used; raised stretches without a bridge span (ramps,
  embankments) get sides down to the ground. Shaded like the buildings.
- Piers under bridge spans by a fixed rule from the file alone, one instanced mesh.
- The ground writes depth, with holes along open approaches, so nothing below it shows
  through; approaches drawn in trenches with walls; a dark portal where a tunnel starts.
- Tunnels hidden; a switch and `?tunnels=1` show them as translucent ribbons over the map.
- Indoor and covered stretches hidden; a switch and `?indoor=1` show them.
- One-way roads at half their class's width.
- Ground ribbons ordered by level, then by class rank, in one buffer; raised and sunken
  stretches in one more. The class switches stay.
- Draw calls with every layer no higher than after change 12.

Out of scope: any change to the bake or the format; terrain; bridge outlines from the
data; lane markings; walls and land use (changes 14 and 15).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: decks as bodies, piers, trenches and portals, the ground's depth, ghost
  tunnels, hidden indoor stretches, one-way width, order by level, a draw call budget.
- `visual-acceptance`: bridge and tunnel items per area.

## Impact

- Code: `viewer/segments.js`, `viewer/main.js`, `viewer/params.js` and their tests.
- More geometry on the GPU for decks with bodies; fewer draw calls for ribbons. Both are
  measured with the screenshot tool's counters.
- `docs/ARCHITECTURE.md` (viewer).
- Depends on change 12 for heights, spans of kinds indoor and covered, and the one-way
  flag.
