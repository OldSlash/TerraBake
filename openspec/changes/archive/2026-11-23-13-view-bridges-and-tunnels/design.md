# Design

## Context

See proposal.md for why. Read in the viewer on 2026-11-23: the ground is a plane drawn
first without writing depth; green, water and ground ribbons follow by `renderOrder`
without writing depth; buildings and raised stretches use the depth buffer. Ground
ribbons are one mesh per class and raised stretches another per class, so the draw calls
of roads and rail grow with the classes present (Tokyo's overview: 75 draw calls in all,
measured by the screenshot tool in change 10). Raised stretches use `MeshLambertMaterial`
without a normal attribute, so they get no shading; the buildings use the same material
with `flatShading`, which needs no normals. After change 12 the file gives every vertex a
height, spans of kinds indoor and covered, a one-way flag, and the deck thickness in the
header's height settings.

## Goals / Non-Goals

**Goals:**
- Decks, ramps, trenches and portals that read as structures from any angle.
- A fixed number of draw calls for roads and rail.

**Non-Goals:**
- Lane markings, railings in detail, bridge outlines from the data, terrain.

## Decisions

### The ground writes depth, opened by a stencil mask

To hide what lies below the ground, the ground mesh writes depth (keeping its polygon
offset, so the flat layers drawn after it on the same plane pass the depth test). Where a
trench opens the ground, a mask stops it: the openings, one strip at height 0 along every
stretch below the ground outside a tunnel span, are drawn first without colour or depth,
writing 1 into the stencil buffer, and the ground is drawn only where the stencil is not 1.
The trench's floor, walls and portals are drawn later with the depth buffer and fill the
opening.

The plan was to cut holes into the ground along the merged outlines of the trenches. It
changed while applying: only the ground needs the stencil test, because it is the only
layer that writes depth before the trenches; the other flat layers write none, so the
worry that every material needs stencil settings did not hold. The mask needs no merging
of outlines and no triangulation of a box with holes, and costs one draw call. Three.js
0.187 creates no stencil buffer unless the renderer is asked for one (`stencil: true`),
read in its source after the first shots showed no trench. Alternatives: holes in the
ground (merging and triangulating at load); clipping planes, which three.js applies per
material and in a fixed small number.

### Trenches and portals

A trench is the ribbon of a sunken stretch at its heights, plus two walls from its edges
up to height 0. A portal is a quad across the ribbon at the vertex where the tunnel span
starts or ends, from the road up to 0, in a dark colour. Both go into the mesh of raised
and sunken stretches; the portal's colour is a vertex colour, so it needs no mesh of its
own.

### Decks as bodies, shaded by face

A raised stretch becomes a top (the ribbon at its heights), two sides and an underside
offset down by the deck thickness from the header's height settings, and, on a bridge span
of a road or a footway, a parapet strip of 1 m on each edge. A raised road or rail stretch
without a bridge span gets sides down to 0 instead of an underside; a raised footway, path,
cycleway or steps stretch is always a thin deck.

Changed after the owner's first review: rail decks lost their parapets, because every
track is a line of its own and the parapets of neighbouring tracks stood between and
across them where tracks run side by side or cross at a switch (229 crossings of raised
tracks at equal height in Tokyo, 270 in Osaka, counted on the baked files); and the raised
stretches of footways and steps lost their walls to the ground, which drew saw teeth under
stairs wherever the heights of a footway went up and down. The material is the buildings' (`MeshLambertMaterial` with `flatShading`):
no normal attribute is needed, and decks are lit like the buildings. Alternative:
computing vertex normals, 12 bytes more per vertex and smoothed edges where the deck
should look square.

### Piers by a rule, in the viewer

Piers stand at multiples of the spacing along each bridge span, by length on the local
plane from the span's first vertex, where the underside is above 3 m; a pier whose
position lies within a lower ground ribbon's half width is left out, using the same
ribbon pieces that keep trees off roads. One instanced box mesh, scaled per pier to the
underside's height and to 40 % of the deck width (at least 2 m). The rule uses the file
alone, so every load places the same piers. It stays in the viewer and out of the format:
a game builds its own bridge structures, and the file already gives what they need, the
deck heights and widths. The spacings (30 m roads, 12 m rail, 15 m footways) are
estimates of typical viaduct spans, to be judged from pictures.

### One buffer per draw, sorted

All ground ribbons go into one geometry, their triangles sorted by (level, class rank).
Without depth writes, the fragments of one draw call are written in the order of its
primitives (the OpenGL ES rule WebGL follows), so the sort gives the drawing order that
separate meshes gave before. Raised and sunken stretches go into one geometry with depth.
Class switches and `?hide=` rebuild the index buffers of these two geometries from a
per-triangle class index; switching is rare and interactive, so a rebuild is acceptable.
Tokyo's file holds 22 road and rail classes (its bake report), each drawn today as a ground
mesh and, where it has raised stretches, a raised mesh; the new layout gives four draw
calls for roads and rail with tunnels off: the trench openings, the ground ribbons, the
bodies (decks, ramps, trenches, portals) and the piers.

### One-way width

The class widths of the viewer's table describe a two-way road (motorway 20 m). A one-way
segment is drawn at half of it. Read in change 11's count: 336 of Tokyo's 339 motorway
segments are one-way, so two carriageways of 20 m each overlapped before.

### Ghost tunnels and hidden indoor stretches

Tunnel stretches go into their own geometry, drawn when switched on as translucent
ribbons at height 0 after the flat layers, with depth test so that buildings hide them.
Indoor and covered stretches are left out of every geometry unless `?indoor=1` or the
switch adds them; they are then drawn at their heights like other stretches.

## Risks / Trade-offs

- [A ground ribbon that crosses over a trench opening is hidden there by the trench's
  floor] → a street bridging a sunken road loses the part above the opening; the pictures
  decide whether such crossings need a deck of their own.
- [The mask needs a stencil buffer] → the renderer asks for one; a context without stencil
  would show trenches closed by the ground, which the portal views would show.
- [Sorted single buffers lose per-class `renderOrder`] → the sort reproduces it within the
  buffer; the regression shots with `?layers=segments` against change 12 show any change
  of order.
- [More vertices for bodies] → geometry bytes are recorded by the counters and compared
  with change 12.
- [A pier rule that ignores what lies below other than ribbons] → piers may stand in water
  or on a building; the pictures decide whether more exclusions are needed.
