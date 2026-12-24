# Proposal

## Why

Roads, bridges and walks do not meet properly. Each segment of the data is drawn as a strip or a body
of its own that ends straight across, so where two of them meet at an angle there is a notch on the
outer side and an overlap on the inner one. On the ground that is a small flaw. Up on decks it breaks
the thing: in Bangkok's `expressway` view the walks over the park's lake fall into separate planks,
each with its own parapets and a gap at every bend, and some end in the air.

The picture has other seams of the same kind: a deck beside its ramp, a wide road that goes on narrow,
a walk that meets a road, a parapet that stands across an entrance.

## What Changes

- Roads, walks and bridges that share a point of the data are drawn as joined there: no notch, no gap, no
  step, one deck where decks meet. Only where that is better: where the old drawing has no fault one sees, or
  a joint would bring one, it stays, and railways stay as they are everywhere.
- Memory, the time a map takes to open and the frames stay what they are without it.
- Parapets, sides and undersides follow the outside of what is joined and leave its entrances open.
- What the data itself leaves apart stays apart: no geometry is made up over a real gap.
- A page **before and after** for the owner: two pictures of the same view, one over the other, with a
  curtain to draw across. It is made by a tool, for this and later changes.
- The joints are gone through frame by frame, as in `77-steady-picture`.

Out of scope: pavements, kerbs, islands and markings that the data does not hold; another shape of
bridges, piers or tunnels; blinking that has nothing to do with a joint (`77-steady-picture`); the
bake and the file formats.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: how strips and bodies meet.
- `visual-acceptance`: joints as items to judge, and the page before and after.

## Impact

- `viewer/`: `segments.js`, `roads.js`, `road-room.js`, `drape.js`, `markings.js`, `prepare.js`, `pool.js`, with their
  tests; new `meets.js` and `joints.js`. So that it costs no memory the threads no longer load three.js: new
  `three-of-page.js`, `triangles.js` and `vendor/three/earcut.js`, a part of the vendored three.js.
- New `viewer/tools/compare.mjs`.
- `docs/viewer-drawing.md`, `docs/testing.md`.
- No file format change, no new dependency.
