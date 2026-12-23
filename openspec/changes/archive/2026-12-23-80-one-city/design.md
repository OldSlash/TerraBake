# Design

How it is built is in `docs/viewer-drawing.md` ("One city, three looks", "From afar"). Here is what
decided it, measured on Tokyo (10 × 10 km, terrain, this machine).

- **Kinds in place of colours.** Ground, water, green, land use, walls and roads of the three looks were
  compared triangle by triangle: the same places and the same triangles, only other colours. So a
  vertex names a kind and the look has a table of 102 colours. Roads differ in their width alone, which
  a vertex carries as the way to its place in the other looks.
- **Houses painted by the graphics card.** Going over 221 782 houses took the threads 0.9 to 1.7 s at
  every change. A shader paints all of them in 0.2 ms from 16 bytes a house; no house changed its
  colour, three of them by one of 255.
- **Pictures from above drawn by the graphics card**, instead of by the threads: kerbs 0.3 ms for 258,
  shade between houses 2.2 for 254, shore 0.4 for 273, lots 1.2 for 422. On the built-in graphics 3
  to 16 ms. Reading one back takes 45 to 115 ms, so what the trees ask of the water is worked out
  beside the trees.
- **Not kept in small form either.** Pressing the looks' own data, 20 to 50 MB for a map of 6 MB, was
  tried and dropped: what can be drawn in a millisecond need not be held.
- **Threads that wait.** A thread took half a second to wake in the desktop program. Eight empty ones
  cost about 40 MB; a telephone has none waiting.
