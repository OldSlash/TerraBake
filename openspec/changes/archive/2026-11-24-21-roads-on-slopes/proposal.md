# Proposal: 21 roads on slopes

## Why

With terrain shown (change 18), every road and rail ribbon on the ground is cut along the
ground mesh, whose points lie 20 m apart, and takes the slope of that mesh across its
width. On a hillside the road leans with the hill and its edges zigzag along the mesh's
triangles. The data does not cause this: the elevation data holds the level shelf a road
is built on, and the viewer loses it.

Measured on 2026-11-24 on the owner's machine, with the terrain file baked by change 18,
on three mountain roads of Kobe (a local area baked to look at terrain under a city, not
one of the test areas): 表六甲ドライブウェイ, 奥再度ドライブウェイ and 六甲有料道路, cross
sections every 10 m on their stretches on the ground, 1 035 in all, slope across the 6 m
around the centre line (median of each road):

| Surface | Slope across the road | Height at the centre line against the 1 m data |
|---|---|---|
| GSI DEM1A, 1 m (the raw tiles) | 3.5 to 3.7 % | |
| the terrain file, 5 m grid, bilinear | 4.9 to 9.3 % | 3 to 5 cm (median) |
| points 20 m apart, as the ground mesh's (bilinear in this measurement; the mesh draws two triangles per square) | 34 to 54 % | 0.9 to 1.1 m (median), 1.9 to 2.9 m (90th percentile) |

The flattest 6 m of each 1 m cross section lies within 1 to 2 m of the road's line
(median), so the lines and the elevation data agree. A ground mesh at the file's 5 m
spacing (`?terrainstep=5`) drew 37.6 million triangles at 1 frame per second in the same
view and still left the roads leaning.

The owner approved fixing it on 2026-11-24.

Problems this solves:

- Roads and rail on slopes drawn leaning with the hill instead of level across.
- Ribbon edges that zigzag along the ground mesh.
- Road heights off by about a metre on hills, so decks and markings miss them.

## What Changes

With terrain only:

- Every road and rail stretch on the ground is drawn level across its width, at the
  terrain file's surface height under its centre line. Along each edge of the line, where
  the surface or the ground mesh bends away from a straight line, points are added every
  5 m.
- The level ribbons are drawn after the ground as before, without writing depth, and are
  pulled toward the camera along the line of sight by as far as the ground mesh rises
  above them nearby, so that their own slope does not hide them while hills farther along
  the line of sight still do.
- Where a ribbon's edge lies above or below the ground mesh, a face closes the gap: a
  fill face down to the ground, a cut face up to it.
- Decks and trenches anchor at the same surface height, so they meet the level roads.
- Ground markings (change 19) lie on the level roads.
- One close named view of Kamikōchi on a road along a slope.

Without terrain nothing changes. The city file and the terrain file stay as they are:
this is a rule of the viewer, like piers and markings; a game draws its own from the same
files.

Out of scope:
- carving the ground mesh itself along the roads (it needs polygon clipping of the ground
  by every road, which the viewer has no library for);
- a finer ground mesh near the camera (levels of detail);
- road widths from the data where it has none (the class widths stay);
- retaining walls from the data at cuts and fills;
- land use, green and water areas, which stay draped on the mesh;
- changes to the bake or to either file.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: road and rail stretches on the ground drawn level across on terrain, pulled
  toward the camera, with cut and fill faces; decks anchored at the surface height;
  markings on level roads.
- `visual-acceptance`: a close view of Kamikōchi on a road along a slope, and road items
  on slopes.

## Impact

- Code: `viewer/drape.js` (the file's surface height, the level line), `viewer/segments.js`
  (level ribbons and faces), `viewer/markings.js` (markings on level roads),
  `viewer/main.js` (the pulled material), `tools/find_views.py` and `viewer/views.json`
  (one view).
- Triangles with terrain: points every 5 m only where the ground bends, two faces per
  piece only where a ribbon's edge leaves the mesh by more than 0.2 m; measured against
  change 18 per view.
- `docs/ARCHITECTURE.md`, `AGENTS.md`.
- Comes after changes 18 and 19, neither of them committed yet. Independent of change 20
  (`20-no-credit-on-screen`), which is planned and not applied: if 20 is applied first, the
  comparisons of this change's pictures follow its rules.
