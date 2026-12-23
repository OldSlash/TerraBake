# Proposal

## Why

A change of the look built the city again. Every look had walls, roads, ground and bridges of its own
with its colours worked into them, and pictures of the map from above that the processor drew, so the
looks were either all held ready, three times the memory, or built anew at every change: 1.0 to 1.4 s
in Tokyo in the desktop program. The page also stood still for a third of a second to send one
picture of the shore to eight threads.

Besides, a large map was heavy from afar: roads, ground and small houses were drawn in full however
far away they lay, and the wheel moved the camera in steps, one frame for each.

## What Changes

- The city lies on the graphics card **once for all looks**. A look is its shaders, a table of colours
  and what the graphics card draws for it when it is asked for. Nothing else of a look that is not
  shown is held.
- Houses are painted by a shader from what is known of each; windows and simple roofs too.
- What a look reads of the map from above, such as the shade between houses, kerbs, shores and lots, the
  graphics card draws itself.
- The threads look for trees only beside forests and single trees, and empty threads wait for the next
  change.
- While another look is made the map stands out of focus under its name and a line that fills.
- From afar the ground and what lies on it are drawn simpler, block by block, and houses that would be
  under a pixel and a half are left out.
- The wheel moves the camera in one motion, the counter shows frames a second, and the desktop program
  asks for the faster of two graphics cards.

Out of scope: blinking while the camera moves, the speed of the keyboard flight, how roads and bridges
meet; the bake and the file formats.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: what is held of the looks, the veil during a change, the simpler ground from afar, the
  motion of the wheel.

## Impact

- `viewer/`: nearly every module that prepares or draws a map; new `blocks.js`, `paints.js`,
  `roads.js`, `card-pictures.js`, `detail.js`, `smooth.js`, `grow.js`, `free.js`; `small.js` is gone.
- `client/src/lib.rs`: the arguments of its browser.
- `docs/viewer-drawing.md`.
- No file format change and no new dependency.
