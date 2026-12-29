# Architecture

How TerraBake is built, in one page. The detail is in the topic documents listed under
"Where to read on"; a change that alters what a topic document describes updates that
document in the same change. The documents describe the current state only; what was done
when is in git and in the OpenSpec archive.

## Purpose and boundaries

TerraBake bakes open map data of one area into a small set of binary files, reads them back,
and shows them as a 3D map. The data is Overture Maps. The goal is a file that is baked
from real data and reads back correctly; the browser viewer exists only to look at the
result. The format and the bake are meant to go into a game later.

Inside: fetching the raw data of an area (and its elevation tiles), the bake rules, the
city and terrain file formats with their writers and readers, the bake server with its
panel, a minimal browser viewer, and an export of a baked map to GLB for other 3D programs.

Outside: a game or game engine, a renderer meant to last, building parts, routing on the
road graph (the graph itself is an option of the bake), partial loading and levels of
detail. Terrain is not in the city file: it is a file of its own beside it, one terrain
tile beside each city tile of a set.

## Requirements that shape it

- **Processing on the CPU.** Fetch and bake run from the command line; no GPU is needed.
  Only the browser that shows the result uses one.
- **Cross-platform code.** The checks run on Windows; nothing is tied to it: no shell
  scripts in the product, paths through `std::path`, only crates and libraries that build
  for Windows and Linux.
- **Light and easy to change.** Few dependencies, all pinned. Thresholds, tolerances and
  class lists live in configuration, not in code.
- **Usable alone or inside another project.** The format and the bake are libraries; the
  command line is a thin layer over them.
- **Reproducible, the same bytes on every system.** The same raw files and settings give
  the same bytes on every run and on every operating system; every transcendental step on
  the way to a file is our own code on IEEE 754's five operations (see
  [geometry.md](geometry.md)).
- **No reprojection on load.** A file holds coordinates ready to draw.
- **Licence duties from the first day.** Every baked file is ODbL data, with a credit line
  built from its own sources (see [DATA-LICENSE.md](../DATA-LICENSE.md) and
  [reports.md](reports.md)).

## Data flow

```text
Overture release ──fetch──▶ raw Parquet ──bake──▶ city tiles ──join──▶ joined city file ─┐
   (S3, DuckDB)             data/raw/<area>/       data/baked/<area>/    data/baked/<area>.city.parquet
                                                        │                                  ├──▶ viewer
Elevation tiles ──fetch-terrain──▶ raw tiles ──bake-terrain──▶ terrain tiles ──join──▶ joined terrain file ─┘
   (GSI, Mapterhorn)               data/raw/<area>/terrain/    beside the city tiles
```

1. **Fetch** (`terrabake fetch`). One Overture release is read for the region of an area
   (its tiles widened by a margin) and written as raw Parquet files with a manifest.
   [fetch.md](fetch.md).
2. **Bake** (`terrabake bake`). The raw files and the settings go through the geometric
   steps and the layer rules, and every tile of the area is written as a city file of its
   own with a side file of sources, and a set's `set.json`, notice and report. [bake.md](bake.md),
   [bake-layers.md](bake-layers.md), [geometry.md](geometry.md), [tiles.md](tiles.md).
3. **Terrain** (`terrabake fetch-terrain`, `terrabake bake-terrain`). Elevation tiles of one
   provider are sampled into a grid of heights, written as a terrain tile beside each
   city tile. [terrain.md](terrain.md).
4. **Join** (`terrabake join`, or the bake with `[output] join`). The tiles of a set are
   joined back into one city file (and one terrain file) of the area. [join.md](join.md).
5. **View.** A static page reads a joined file or a tile set with its own reader and draws
   it with three.js. [viewer.md](viewer.md).

On request a city file and its terrain file are made into a GLB, which other 3D programs open; it
is an output and not a file the project works with. [glb.md](glb.md).

Every bake works by tiles: a tile's content depends on its square, the fetch and the
settings alone, so grid tiles are the same from every area and one file of an area exists
only as the join of its tiles.

Large maps (`terrabake world plan`, `terrabake world run`) choose grid tiles of land, group
them into pieces of a bounded download, and fetch, bake and clear one piece at a time,
each piece in steps placed in the grid as they are done. [world.md](world.md).

## Parts

The portable Windows [launcher](../client/launcher.rs) loads a separate
[Rust client](../client/src/lib.rs) from its runtime directory. Tao owns
the window and Wry routes the embedded WebView2's private origin to the
Rust panel in-process. The native queue and Three.js viewer are shared
with the CLI. Small selections share a fetch. Regional bakes expand a
compact selection progressively through the world planner and publisher.

The Rust crate under `native/` runs acquisition, world scheduling, inspection,
city and terrain baking, joins, file analysis and the loopback panel. Its CLI and
C ABI share the same implementation. The DLL owns background workers and
transfers results to the caller on demand. The native distribution includes
DuckDB; the geometry runs on the Rust crates `geo` and `i_overlay`, and the Parquet files are
written with the Rust crate `parquet`. The Rust code links the C runtime statically.
The Rust build embeds the project SQL and attribution data from
`resources/`.
The same crate builds as a WebAssembly module, of one thread or with up to four for the bakes, with
which a page fetches, bakes and joins an area on its visitor's computer, to the same baked files.
There the page answers the network
calls and holds the files, the fetch orders its rows in Rust instead of DuckDB, and the
server, the inspection, the world plans and the publication are left out. What serves only
that build is not compiled into the program or the plugin. [browser-bake.md](browser-bake.md).
The crate `devkit/`, in one workspace with the baker, generates the inputs of the
native tests, holds the bake cases with their recorded outputs and builds the
developer program `terrabake-dev`, which the package does not hold.

| Part | Is | Depends on |
|---|---|---|
| `reader/` | the city and terrain file formats, read: layouts, checks, selective reads, snapshots | the Parquet and Arrow crates |
| `glb/` | a city file and its terrain made into a GLB for other 3D programs: a library and the program `terrabake-glb`; the corrections of the data that the join makes | `reader/` |
| `native/` | the bake and the program `terrabake`: fetch, projection, geometry, heights, tiles, layers, figures, join, terrain, world, publication, the bake server; the browser build | `reader/`, the library of `glb/`, `geo` and `i_overlay`, the Parquet and Arrow crates, DuckDB (not in the browser build) |
| `devkit/` | synthetic inputs, bake cases, tests, `terrabake-dev` | `native/`, `reader/` |
| `viewer/` | a static page that imports nothing from the crates, has no build step, and has its own reader of both file kinds | libraries copied into `viewer/vendor/` |

The modules of each crate and their public functions are in [packages.md](packages.md).

## Where to read on

| Topic | Document |
|---|---|
| Crates, modules, library functions, extension points | [packages.md](packages.md) |
| Native workflow, C ABI and Unity | [native.md](native.md) |
| The bake as a module for a page | [browser-bake.md](browser-bake.md) |
| Areas, raw data, tile sets, strips, `set.json` and side files on disk | [data-layout.md](data-layout.md) |
| The city file: layers, columns, tile files, line pieces, ground anchors | [city-file.md](city-file.md) |
| The terrain file and terrain tile files | [terrain-file.md](terrain-file.md) |
| Joined files and the join | [join.md](join.md) |
| Projection, the geometric steps, our own math | [geometry.md](geometry.md) |
| Tile grids, cutting lines, clipping polygons, seams | [tiles.md](tiles.md) |
| The bake: chunks, reading, outputs, bookkeeping | [bake.md](bake.md) |
| What each layer does | [bake-layers.md](bake-layers.md) |
| Attribution, the report, the notice, errors, the size warning | [reports.md](reports.md) |
| Fetch and inspection of raw data | [fetch.md](fetch.md) |
| The world plan and run: tiles of the world in pieces, the seams check | [world.md](world.md) |
| Elevation fetch, terrain bake, terrain tiles | [terrain.md](terrain.md) |
| Runs, the bake server, the base map, the towns | [bake-server.md](bake-server.md) |
| Settings files and the platform | [configuration.md](configuration.md) |
| The viewer: page, reader, tile sets, address parameters, screenshots | [viewer.md](viewer.md) |
| The viewer: meshes, terrain draping, markings, drawing order | [viewer-drawing.md](viewer-drawing.md) |
| The viewer: the bake panel | [viewer-panel.md](viewer-panel.md) |
| The GLB export: what the file holds, its size, its library | [glb.md](glb.md) |
| Tests and checks | [testing.md](testing.md) |

## Choices that hold across the project

- **Common file contracts.** The baker's reader and the viewer's reader share the format
  definitions; independent reader tests compare canonical dumps.
- **The reader a crate of its own.** Another project can take the format alone, without
  the baker and its native libraries.
- **Build and tools.** Cargo builds the crates from their lock files with `--locked`; the
  native libraries are fetched at pinned versions checked by SHA-256.
- **Licences that oblige nothing.** Only MIT, Apache-2.0, BSD-2/3-Clause, 0BSD, ISC, Zlib,
  CC0-1.0, PSF-2.0 and MIT-CMU are allowed; nothing may oblige the owner to
  open code, and no component is offered only under a copyleft licence.
- **Randomized tests on fixed seeds**, with no property-testing library: the widely used
  one is MPL-2.0, and fixed seeds make every run the same.
- **DuckDB's spill files and extensions** stay in `data/duckdb/`; the tool writes nothing
  into the user's home folder.
