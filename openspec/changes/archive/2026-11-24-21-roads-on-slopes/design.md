# Design

## Context

See proposal.md for why. Today (`docs/ARCHITECTURE.md`, change 18): with terrain the
viewer builds a ground mesh with points every `?terrainstep=` metres (20 by default),
bilinear in the terrain file's 5 m grid, two triangles per square. Flat layers, the road
and rail ribbons among them, are cut along the squares and diagonals and every vertex is
put on the mesh; they are drawn unlit after the ground in a fixed order without writing
depth, and the ground is drawn with depth and a polygon offset away from the camera, so
that layers lying on it pass the depth test and hills in front still hide them. Decks,
ramps and trenches take a base per vertex from anchors on the ground mesh (change 18,
tunnel mouths included). Ground markings (change 19) are cut to the mesh like the
ribbons. Segments are stored simplified at 1.0 m, so a straight road can run 100 m and
more between two vertices.

## Goals / Non-Goals

**Goals:**
- Roads and rail on slopes drawn level across, at their real height within centimetres
  where the elevation data is fine (Japan's 1 m and 5 m data).
- No change without terrain, and no change to either file.
- A cost in triangles that stays near today's on flat cities.

**Non-Goals:**
- Changing the ground mesh itself along the roads.
- Level of detail for the ground.
- Widths, retaining walls or lanes from the data.

## Decisions

### The height of the terrain file's surface, not of the ground mesh

A level ribbon takes the height of the terrain file's surface under its centre line,
bilinear in the 5 m grid. Measured on Kobe's three mountain roads (proposal): 3 to 5 cm
from the 1 m data at the centre line (median), against 0.9 to 1.1 m for points 20 m
apart. Alternative considered: the ground mesh's height; it is off by about a metre on
hills and is the cause of the problem.

### Level across, points only where the ground bends

Each edge of a stretch's line between two stored vertices is checked at points every
5 m: if the file's surface or the drawn ground at any of them departs from the straight
line between the edge's ends by more than 0.1 m, the edge is cut into equal pieces of at
most 5 m; otherwise it stays one piece. The decision is made per edge, from the edge
alone, so the ribbon and the markings along the same edge get the same points wherever
their stretches begin. On level ground nothing is added, so flat cities keep about the
number of vertices they have without terrain. The drawn ground is checked too because
the pull (below) is computed at the points. Alternatives considered: points every 5 m
everywhere (simpler, but every road in a flat city would get them); the ground mesh at
5 m (`?terrainstep=5` drew 37.6 million triangles at 1 frame per second in a Kobe view,
proposal).

### Pulled toward the camera instead of carving the ground

A level road on a slope lies partly below the drawn ground: on its uphill half by the
slope across it, plus the mesh's own error. Carving the mesh along every road needs the
ground's triangles clipped by every road outline (polygon clipping the viewer does not
have) or a mesh that follows the roads; both are larger than this change. Instead each
ribbon vertex carries a pull in metres, and the vertex shader moves the vertex toward the
camera along its line of sight by pull divided by the sine of the line of sight's angle
above the horizon (at least 0.25). A point moved along its own line of sight projects to
the same pixel, so nothing shifts on screen; only the depth test changes. The pull is the
most the drawn ground rises above the ribbon at the vertex's cross section (left edge,
centre, right edge) and at the neighbouring cross sections, plus 0.3 m. The ribbons write
no depth, so buildings, decks and everything drawn after them are tested against the
ground's depth as before; only the ground itself loses against a road within its pull.
The division by the sine covers lines of sight that cross the slope at a low angle: for
a view 20° above the horizon the pull is about three times the height. Alternatives
considered: no depth test for the ribbons (hills would no longer hide roads behind
them); a fixed polygon offset (in depth units, not metres; the needed amount changes with
the distance and the slope).

### Cut and fill faces

Where a ribbon's edge lies more than 0.2 m above the drawn ground a face reaches down to
it (fill), and where it lies more than 0.2 m below, a face reaches up to it (cut). Without
the fill face a road on an embankment floats when seen from the side; without the cut
face the hillside seems to start at the road's edge with no step. The faces take the
ground's colour darkened by 0.8, the same for both, and the ribbon's pull. Alternative
considered: no faces; the first case is visible in any view across a slope.

### Decks and trenches anchor at the same height

Anchors (change 18) take the file's surface height instead of the mesh's, so that a deck
starts where the level road ends. Piers, buildings, walls and trees stay on the drawn
ground, which is what they visibly stand on. A trench's walls reach up to its base and
its opening is cut to the drawn ground; on hills the two can differ by the mesh's error
(about a metre), which the pictures judge.

### Rail too

Rail on the ground is level across as roads are: tracks lie on a levelled bed. Ghost
tunnels and trench openings stay cut to the drawn ground.

### Markings follow their road

Ground markings on a level road take the ribbon's height and pull at their place: lines
along the road are built on the same points as the ribbon, and crosswalks and stop lines
take the height of the stretch at the point. They stay drawn after the ribbons without
depth, as in change 19.

### A view of Kamikōchi on a slope

The five areas are flat cities and a mountain valley whose named views look from 520 m
and more. Ranked on 2026-11-24 over Kamikōchi's road stretches on the ground by the slope
across them on points 20 m apart: 上高地公園線 north of the Kama tunnel leans 34 % on such
points against 21 % in the file, and unnamed roads beside it more. A named view at about
300 m looks at it. Kobe stays a local area, looked at for the record but not a test area.

## Risks / Trade-offs

- [A road shows through a spur that stands closer in front of it than its pull] → the
  pull is at most the local rise over 0.25 plus a margin, metres to tens of metres on
  steep slopes; the pictures judge it.
- [Steep gorges where the 5 m file itself leans across a narrow road] → the road still
  takes the centre line's height; the faces show the cut.
- [More triangles on hilly ground] → points only where the ground bends and faces only
  where needed; triangles and time to ready are measured per view against change 18.
- [Trench walls and their openings at different heights on hills] → looked at in the
  pictures; trenches on hills are rare in the five areas.
- [Shader code cannot be tested under Node] → the pull values are computed by pure
  functions and tested; the shader is judged in the pictures.
