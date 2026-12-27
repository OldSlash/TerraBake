# Design

## Context

See `proposal.md` for why, and `docs/hill-placement-rules.md` for the rules H1 to H6, the counts and the places. How it is done today:

- `buildingBases` of `viewer/drape.js` puts a house at the lowest height of the drawn mesh (20 m) under its vertices. Its height comes from
  there, whatever the ground does on the other side.
- `levelLine` puts streets at the terrain file's surface (5 m), level across. They are pulled toward the camera so that the coarser
  mesh does not hide them, and faces close the step to the mesh. The ground is not cut for them, since the viewer has no way to clip it by
  every road's outline.
- `cutToGround` lays water on the mesh as it lays parks.
- The ground has two levels of detail by blocks of 32 by 32 squares (`Levels`), with skirts between them.
- The terrain bake writes the elevation as fetched, and `glb/` has its own code for all of this.

An earlier trial with a 5 m mesh drew 37.6 million triangles for Kobe at 1 frame a second. Opening Boston took 7.6 s with 5 m and 2.5 s
with 20 m (one run each).

## Goals / Non-Goals

**Goals:** the same heights for all that touches the ground; hills that look roughly like their photographs; flat cities as they are.

**Non-Goals:** a correct elevation model; the real height of a house; a finer ground everywhere.

## Decisions

### 1. The photograph decides, the rules are a draft

Each rule is built in its plainest form and looked at beside the pictures of its places. After two repairs that did not help it is changed,
narrowed to the places it is right for, or dropped, and `acceptance.md` and `docs/hill-placement-rules.md` say so. A dropped rule is no
failure of the change; a place that is worse than before is one.

A special case is taken when it recognises its places from the data, never by a name or a coordinate, makes them clearly more like their
pictures, leaves the others as good as they were, and is small. `acceptance.md` gives its lines of code and how many places it applies
to. Large buildings on steep ground, hairpins and stairs are the ones expected.

### 2. Shape the ground when a map is opened, not in the bake

The terrain file keeps the elevation as its source gives it; other readers and later rules may want it so. Shaping needs the streets and
houses, which the terrain bake does not read. In the viewer it costs no bytes and no map has to be baked again, the hilly ones
included. It costs time and memory at opening, which task 6.3 measures.

The shaping is plain functions over arrays without three.js, so that `glb/` can do the same and it can move into a library later. Writing
a shaped terrain file was the alternative: a game would get it ready made, but it is a change of what the file means and needs its bytes
measured first. It is left for the owner to raise.

### 3. How the ground is shaped

Beneath a street the heights of the file, at its own spacing, take the street's height over its width, with a blend beside it. Water has levels of
its own on the same grid, which only the drawn mesh takes: roads and the ends of bridges read the heights of the streets, so that a river made
level moves no bridge. Beneath a house nothing is changed: ground lowered to its foot pulls the ground along its uphill wall down with it, so the
roof stands above a mound instead (tried at Rua da Bica).

The drawn mesh is laid through the streets: its points move until it lies at their height, least squares over six rounds. Because the ground then
agrees with the street, most faces and most of the pull are no longer needed; the pull stays for what the mesh cannot follow.

### 4. Finer only where it is needed

Not a third level of detail: once the mesh lies through the streets, few squares still leave one, so the first level is cut finer in single squares,
those that leave a street by more than 0.3 m and those along a bank higher than 1 m. How fine is chosen from the picture and the cost: 10 m,
since 5 m looked the same and drew a third more triangles in Porto and Kobe. Flat country never gets it, so Bangkok pays nothing. A map drawn
light does without it.

A finer mesh everywhere is ruled out by the counts above.

### 5. Houses: the foot is certain, the roof is chosen on pictures

The foot is the lowest shaped ground along the outline, looked at every 10 m. For the roof three ways were tried on the same places:

- a. the file's height above the foot, but at least a storey above the highest ground;
- b. the file's height above the middle of the outline's ground;
- c. as a, but counted from the side of the nearest street.

Taken by the photographs: (a) for a height that is known, and (b) with a storey at least above the highest ground for one that the file only
assumes. A stated height is measured from the lowest ground by the rule of the data it comes from; an assumed one nobody measured, and from the
middle the fronts show about the storeys the photographs show. (c) made towers where a street runs above a house.

A low building on ground that rises by more than 12 m climbs in steps of its own (`docs/hill-placement-rules.md`, H2).

### 6. Water

The shore is no guide, for an outline runs over quays and piers. A water no line of the file runs in takes a height that a quarter of the points
inside it lie below. Any other is followed front by front, 40 m each, from its lowest place upstream: each front is level and none lies above one
farther up. So no way down has to be known, and a harbour and a river that rises are one water and right both. Streams that are only lines stay on
the ground: most of their rises are culverts under a hill.

### 7. After the roads

`89-roads-like-photos` settles which walks belong to a street, the height at a junction and the surface of a junction. This change takes
these as they are and puts them on the hill. So its branch begins when that one is merged. If a stage of it was taken out, the walks beside
a street are found here by the same test it describes.

### 8. Acceptance

The places and features are in `acceptance.md`, written before the work. Three more places are kept for the end. The page before and after
is made with `viewer/tools/compare.mjs`, with the pictures of the real place under each pair, as the change before has it. The verdict is the
reviewer's own, by looking.

The hilly maps are kept on this machine beside the five test areas. The test areas have to stay as good in every named view.

## Risks / Trade-offs

- [Lifted roofs make towers of large buildings] → the special case for them, looked at in Porto and Positano.
- [Lifting houses hides what stands behind them, as in Alfama] → the photographs show it so; looked at from the same viewpoint.
- [The street wins over the house: a doorstep in the air or in the ground] → the house's foot is taken after the streets are shaped.
- [A smoothed street cuts through a real crest] → it is evened out over 20 m each way only, and Kamikōchi's roads are looked at.
- [Coarse elevation with roofs in it, as in Valparaíso] → judged by its general shape; no rule is tuned there.
- [Opening a hilly map takes longer] → measured before and after; over a tenth more on a test area, the cause is looked for.
- [Tiles that load one after another shape the same ground differently at their border] → the loaded tiles are shaped as one grid, and the
  tile set is compared with the joined file. A tile opened alone may differ beside its edge.
