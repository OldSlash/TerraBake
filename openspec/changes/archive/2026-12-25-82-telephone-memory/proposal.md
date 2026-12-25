# Proposal

## Why

A map drawn light, as on a telephone, still took 1061 to 1288 MB at its peak on the built-in graphics in the
five test areas, the page and the browser's graphics process together. A telephone's browser closes a page
that takes too much. The size of the map hardly matters for it: three kilometres of Tokyo took nearly as much
as ten.

## What Changes

- A map drawn light takes less memory at its peak in every test area; `acceptance.md` gives each.
- Drawn light it has fewer pixels and samples, shadow maps of 16 bits, coarser pictures from above and lighter
  roads. What that changes in the picture is named in `acceptance.md`.
- A map drawn in full takes less as well, and its picture stays the same.
- The tables of the houses no longer make the graphics driver take a block of 128 MB.

Out of scope: the bake and the file formats; how the road joints are drawn.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: what a map drawn light may leave out, and what stays as it is.

## Impact

- `viewer/`: the canvas, the shadow maps, the pictures from above, the tables of the houses, the roads'
  vertices, how the threads hand over what they worked out; new `footer.js` and `screen.js`.
- `docs/viewer-drawing.md`.
- No file format change and no new dependency.
