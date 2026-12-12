# Design

## Context

`index.json` holds common fields, a `city` part and a `terrain` part with one entry per
tile (file, bytes, SHA-256, features, overhang, credit, datasets, side file). It is read by
the city and terrain bakes, both joins, the run records and the viewer. Read in the code:
the seam step of a grid bake already finds a neighbour tile by its file name and reads
only that file; the viewer never uses the overhang the index records; everything else an
entry holds is in the tile's header, its side file or the file system.

## Goals / Non-Goals

**Goals:** nothing on disk or in memory that grows with the number of tiles of a map, other
than the tiles and their side files; one notice for the grid; the same tile bytes as now.

**Non-Goals:** a format change; dropping side files; changing what a point set's or a
joined file's notice says; the world run.

## Decisions

- **No index anywhere, point sets included.** One way to find tiles for both modes. Keeping
  the index for point sets alone would leave two paths in the join, the terrain bake and the
  viewer.
- **`set.json` instead of tile headers alone.** A file whose size does not depend on the
  number of tiles keeps the tile edge and unit, which a bake compares before reading any
  raw row, the credited datasets and the releases seen, from which the grid's notice is
  written. Datasets and releases are bounded by the providers and releases there are, not
  by tiles. A point set's also holds its release, settings, layers and tool.
- **One `set.json` and one notice per grid folder, not per strip.** The grid is one map of
  the world; only the tile edge and the unit must be the same everywhere, since tiles of
  another edge do not fit. Everything else a tile says about itself in its header.
- **Tiles of different releases, settings or tool versions may lie side by side.** The
  owner updates the world tile by tile, so a tile baked again replaces the old one. What is
  kept: tiles baked from the same release, settings and tool version are compared byte
  for byte, since a difference there is a fault, not an update. What is accepted: a road
  or outline of a newer release may not meet the old tile's across their border, and the
  seams step completes anchors only where the lines still meet.
- **The grid's notice is a union, with no counts.** A bake adds its datasets and release to
  the lists in `set.json` and writes the notice from them, so the order of bakes changes no
  byte and no tile is read. A dataset or release whose tiles were all baked again without
  it stays credited.
- **A point set is complete when `set.json` has its city part.** A bake removes the part,
  moves the files in and writes it last, so a stopped move is refused by the join and the
  viewer, as an index mismatch is now. In grid mode a stopped move can leave some new
  tiles with seams not completed in their neighbours; the same bake run again completes
  them, and the bytes check of grid tiles still stops a differing tile.
- **No stored SHA-256.** The reader already checks the CRC-32 of every row group, which
  catches damage. What is lost: a tile replaced by another valid tile of the same square
  is no longer noticed. A list of hashes would be the index again.
- **A grid join takes the area's tiles from its outline.** The strip no longer records
  which areas were baked into it. The join therefore needs the area file, and stops at a
  tile of the outline that is missing.
- **The viewer lists tiles from the folder listing.** Both `http.server` and
  `citybake serve` give one. A list written by the bake would be the index again.

## Risks / Trade-offs

- A listing of a folder with very many tiles is slow in the viewer → the viewer is
  throwaway, and a game computes names from coordinates.
- Strips baked before the change have no `set.json` → the bake refuses a grid folder that
  holds tiles and no `set.json`, saying to bake into an empty folder.
- Many tests read the index → they read the folder instead; the byte comparison of tiles
  before and after shows that only the bookkeeping changed.

## Migration Plan

Move the sets and strips of `data/baked/` to `data/baked-before/44-no-tile-index/`, bake
again, compare both tile modes file by file: only `index.json`, `set.json` and the notices
may differ. Rolling back is baking again with the earlier code.
