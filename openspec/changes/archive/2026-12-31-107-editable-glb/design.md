# Design

## Context

The grouped export of Tokyo holds 221,782 buildings in 36 meshes. The writer puts together what shares a paint and a square, and the ground cutter merges neighbours of one paint even earlier.

## Goals / Non-Goals

An ordinary scene editor can move or change a single visible feature. The scene keeps the surfaces of the plain look with their cuts. Moving a road does not rebuild the surface under it.

## Decisions

- **On request only.** An editor needs far more objects than a program that draws the map. Every object is a standard node with its own mesh and an origin near its centre; an index per triangle would need a plugin in every editor.
- **Named by layer and row.** The map holds its rows in that order and no Overture ids. The network of the lines keeps the row number when it sorts them. What several features share or the drawing rules make has a name and a number of its own.
- **Owners are kept through the cut.** The cutter drops an edge with the same kind on both sides, so in an editable scene every feature is a kind of its own before the cut. The writer then puts the paints and squares of each feature together.
- **Origins in whole metres**, so that neighbours with a common edge meet after 32-bit rounding.
- **The small form keeps the step of heights of the ground's squares.** One feature may span the whole map. It does not fit into 16 bits and stays in metres, and its relief must not make the heights of everything else coarser.
- **The embedded files stay optional.** The viewer draws all looks from them, so it shows edits only with `&shapes=1` or from a file made with `--shapes-only`.

## Risks / Trade-offs

- Large scenes take more space and memory. Both forms are measured on the same inputs, the limit of 4 GiB holds, and single tiles can be exported.
- An object with the geometry of another row would look right in a picture. The tests hold every object to the place of its row and the surface of every layer to that of the grouped scene.
