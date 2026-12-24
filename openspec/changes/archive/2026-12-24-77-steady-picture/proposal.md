# Proposal

## Why

While the camera moves, parts of the map blink. The owner saw a hole in Bangkok, textures that
blink there and behind, trees that blink in Kamikochi while the camera moves, and places that do
not fit together. Standing still the same views look right, so the screenshots of the visual
acceptance never showed it.

A trial flight was taken frame by frame on this machine (1600 × 900, natural look, terrain, 40
frames, steps small enough that little moves between two of them). A pixel blinks when it leaves its
colour by more than 26 of 255 for one frame and comes back:

| Flight | Pixels that blinked | In a frame, on average | What it was |
|---|---|---|---|
| Bangkok `canals`, forward | 0.64 % | 424 | two buildings share a wall, now the green one shows, now the yellow one |
| Bangkok opened, zoomed in | 3.67 % | 1988 | walks, decks and roads narrower than a pixel break into dots |
| Bangkok `elevated-rail`, sideways | 0.15 % | 64 | single edges |
| Kamikochi `forest-trails`, forward | 0.11 % | 65 | crowns that grow into one another change which is in front |

The hole in Bangkok was not found again in that trial: finding it is part of the change.

## What Changes

- A **flight recorder** among the viewer's tools: it moves the camera along a path, takes every frame,
  marks what blinks, looks for holes in the ground, and leaves enlarged strips of the worst places to
  look at. It deletes its frames itself.
- Every kind of blinking and every hole found on the test areas is put right at its cause: surfaces
  in one plane, crowns in one another, lines narrower than a pixel, depth that is too coarse far
  away, blocks and houses that come and go, patterns that shimmer.
- The visual acceptance looks at flights, not only at pictures that stand still.

Out of scope: how roads, bridges and walks meet (`79-road-joints`); the speed of the camera
(`78-keyboard-flight`); new things drawn; the bake and the file formats; a picture that differs when
nothing moves, but for what a fix needs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: surfaces that keep their order while the camera moves, a ground without holes, thin
  things that fade instead of breaking up.
- `visual-acceptance`: flights recorded and looked through frame by frame, and nothing of them kept.

## Impact

- `viewer/`: `blocks.js`, `natural-trees.js`, `natural-materials.js`, `model.js`, `paints.js`,
  `detail.js`, `visibility.js`, `main.js`, as far as the causes lead there.
- New `viewer/tools/record.mjs` with its test.
- `docs/viewer-drawing.md`, `docs/testing.md`.
- No file format change, no new dependency.
