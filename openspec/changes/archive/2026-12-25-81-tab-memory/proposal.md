# Proposal

## Why

One opened map took up to three gigabytes of the machine's memory at its peak: on the built-in graphics
2384 to 3104 MB in the five test areas, the page's process and the browser's graphics process together,
and 1520 to 1848 MB drawn light, as on a telephone. That is more than many machines have free, and a
telephone's browser closes such a page. The bytes of the city itself are not the cause: Tokyo's are
about 190 MB.

## What Changes

- One opened map takes about half of that; `acceptance.md` gives every area.
- A change of the look makes nothing on the graphics card and starts no thread, and is quicker.
- One of each for all looks: the city, the shadow maps, the tables of the houses, the pictures from above.
- What is not needed any more is let go of: the threads' memory, the map's files, copies of what is on the
  graphics card.
- The picture stays the same.
- Two tools: `viewer/tools/memory.mjs` measures the memory, one number first, the peak;
  `viewer/tools/made.mjs` lists what a change of the look makes on the graphics card.

Out of scope: the bake and the file formats; what is drawn and how it looks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: what a change of the look may make, what is held once for all looks, what is let go of, and the
  tool that measures the memory.

## Impact

- `viewer/`: how the threads read and prepare a map, how its geometry and textures go to the graphics
  card, what is held of each; new `columns.js`, `lists.js`, `weld.js`, `lean.js`, `levels.js`,
  `tools/memory.mjs` and `tools/made.mjs`.
- `docs/viewer-drawing.md`, `docs/testing.md`.
- No file format change and no new dependency.
