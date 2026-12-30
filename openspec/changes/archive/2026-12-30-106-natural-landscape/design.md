# Design

## Context

- `viewer/natural-materials.js` colours the ground by slope, height and noise: bedrock on the steepest faces and ribs, scree below and in hollows, scrub, then what
  grows, snow above its line. The same file colours the water by the distance from its shore, with shallows, stones and a rim of gravel, `viewer/water.js` and
  `viewer/water-flow.js` give its shape and its current, `viewer/natural-trees.js` two shapes of trees with a flat picture of each for
  farther away and a texture on the ground beyond that.
- The forests of this look stand on grids of 4 and 2.5 m (`siteWoods`, `crownPart`). Forest is schematic: template trees are placed by a rule and never stored. Mapped
  trees are another layer and stand where the file has them.
- The template trees of `?treestep=` have a pinned rule and are not touched.
- Drawn light the look has less detail already, and memory on a telephone is the tightest limit of the viewer.

## Goals / Non-Goals

**Goals:** a landscape that looks nearer to its photographs; a pattern that holds still; no noticeable cost.

**Non-Goals:** shapes the data do not have. A crag, a ravine or a meadow is not invented; what changes is the colour, the light, and which trees of a forest stand where.

## Decisions

- **Better, not anew.** Rock, scree, shallows and kinds of trees exist. Each part begins with what its rule does now at the chosen places and changes that rule; a second one beside it is no
  repair.
- **From what is there.** Every pattern comes from the ground's height, slope and curvature, from the outlines of the file and from noise at the place in the file's coordinates.
  So it is the same on every opening, from a joined file and from its tiles, and it does not swim with the camera.
- **Scree by the ground above it.** Loose rock lies at the foot of a steep face and in its gullies, on ground that is less steep. That needs the slope of what lies above, which
  the terrain grid gives once per map; it is not worked out per pixel.
- **Clearings.** They come from noise wide enough for a clearing of some tens of metres and stay a small share of a forest, so that a forest of the data remains one.
  Edges thin out within the outline and never beyond it.
- **Trees by height and slope.** The share of conifers grows with the height above the sea and with the slope, evenly and without a line. The rule is general; no region has its own.
- **Depth of water.** The file has none. The distance from the shore stands for it, which the look has as a picture from above already.
- **Haze.** It belongs to the look and lies before the fog, which keeps its distances and its slider. It never hides what the camera looks at.
- **Cost is judged with the picture.** Each part is measured by itself: frame time on both graphics, memory, opening, and the same drawn light. What a telephone cannot
  afford is left out drawn light.

## Risks / Trade-offs

- Fine rock and ripples sparkle in motion → they fade before they are finer than a pixel, and a flight is looked at, not a still alone.
- Clearings may open where the photograph shows closed forest → their share is judged on the photographed places and lowered or dropped.
- Reflections of what stands on a bank ask for a second drawing of the scene → they are a trial, and their cost is told beside the pictures.
