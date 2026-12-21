# WorldMaps for Windows. Decisions for review

13 December 2026 · Windows x64 · OpenSpec `standalone-world-baker`

## What to check first

1. **Dependence on Edge.** The client starts with a double click on `worldmaps.exe`. Rust starts a server on a free port of the local interface and opens the installed Microsoft Edge in app mode with a separate temporary profile. This keeps the existing Three.js viewer without shipping a second browser. On a machine without Edge, what remains is starting `worldmaps.exe serve --port 8000` and opening the [panel locally](http://127.0.0.1:8000/viewer/index.html?bake=1) in a browser with WebGL.
2. **Life cycle of a job.** Closing the window stops the server and asks to cancel the queue. Finished squares stay on disk. After a crash, the next start marks unfinished jobs as interrupted. For long runs it remains to decide whether a separate mode that keeps working after the window closes is needed.
3. **Different results of the two modes.** For a point, city, terrain and the join are on. In grid mode I kept the current scheme of the world bake of city tiles. If terrain is needed for brush painting, it has to be decided how to show partial readiness, when a square's city is ready and its heights are still loading.
4. **Download volume.** The built-in underlay works without a network. On the first bake the sources may need gigabytes of traffic even for a small area. A cost estimate of the download beforehand and automatic cache cleaning in interactive mode were not added. For large regions the world planner with its estimate and disk control remains.

## How the selection works

- **Point.** After a click it is enough to press **Bake area**. The default is a 10 × 10 km area and five steps. Coordinates, sizes, shape, steps, output folder, presets and further settings are in collapsible sections. The interface is left in English, as is the rest of the viewer.
- A new point gets a name from its coordinates and a unique key. The client saves it in a writable folder. A change of geometry gives a new key. Running a saved area again uses the same key and asks to confirm replacing the result. To reuse the data, open the saved area.
- **World grid.** It rests on the same transverse Mercator projection and the same degree strips as the planner. An address is made of the strip, the column and the row. The side is taken from `world.toml`, 4 km by default. When the size changes, use a separate output folder. The panel refuses an incompatible set.
- A click toggles a square. **Paint** adds squares, **Erase** and **Clear** change the selection only. To move there are **Pan** and the right mouse button. A blue plus marks a selection, a purple ellipsis the queue, an orange dot the active square, a green tick a finished one. An arrow marks a re-bake, a red exclamation mark a file that failed its check.
- After a restart, the coverage is found from the set, the tile header and the table of sources. This checks that a file reads and fits the grid. It does not guarantee that the data is current and does not check every geometry for damage.
- One request takes up to 128 squares within about 110 km along each axis. Source data is fetched for the enclosing area, and only the selected squares are baked. This leaves gaps in a sparse selection and lets the result be published step by step. Each further square reads part of the shared data again. For a dense large area time may be wasted.
- The cache key depends on the size and the ordered set of addresses. With the same data release, repeating this selection uses the matching cache. Another set of addresses may cause a new download. The `force` option refreshes the sources; confirming a re-bake allows finished files to be replaced. Water can be selected by hand too; no automatic land filter applies here.

## Contents of the checked build

The **WorldMaps** folder has to be moved whole. It must be writable. The Natural Earth underlay with two levels of detail is included. New maps, sources and the log are kept beside the application in `data`. Save this folder before replacing the version.

| Item | Bytes | MiB |
|---|---:|---:|
| WorldMaps-Windows-x64.zip | 49 084 428 | 46.81 |
| Folder before the first start, 455 files | 126 327 691 | 120.48 |
| Of which worldmaps.exe | 18 488 320 | 17.63 |
| duckdb.dll | 61 957 416 | 59.09 |
| arrow.dll | 19 269 120 | 18.38 |
| parquet.dll | 7 191 552 | 6.86 |

The folder size is the sum of file lengths without disk clusters. One MiB is 1 048 576 bytes. SHA-256 of this ZIP is `3CDBE53011BE8978C1CE7B80D497D675D9EF01D652D7FC7B6116D69B6E4E39E0`. A rebuild may change the hash because of timestamps.

The build holds one Rust executable, the native libraries of DuckDB, Arrow, Parquet, GEOS and Visual C++, settings, the viewer, sample areas and licence notices. Python, Node, the Unity plugin, a second CLI executable and the user's maps are not in the archive. For an external release the application signature and the set of notices for the redistributed libraries should be checked separately.

## What was checked

- An unpacked copy was started with another working folder and only the Windows system folder on `PATH`. Over loopback the following were checked: both scales of the underlay, the file list, the queue, cancelling, the history, errors, crossing a strip, negative coordinates, the selection limit, sparse baking and rewriting one square without changing its neighbour.
- For Kamikōchi on local sources of release `2026-11-18.0`, the files of all 100 city tiles and the joined file were byte for byte equal to the matching Python results. Dumps of the independent JavaScript reader were compared separately for the set and for the joined map, because the join changes how polygons are split.
- The two neighbouring squares `[137, 2, 1003]` and `[137, 3, 1003]` and their tables of sources equalled the Python group bake. In a copy of the cache the test tied the existing extract to the selection key. The original extract stayed unchanged. After a restart the server found both squares.
- Baking one square with its data in the cache took about 0.2 s. For the visible grid the polling interval was cut to 100 ms. The colours, icons and the counter from zero to two finished squares were checked on the local server's answers. A very fast step may end between two polls.
- Earlier, in a test build, five steps for a point on local test sources, the brush, opening a grid result and the joined map in Three.js were checked. After the move to windowless checks, the final build was checked through `localhost`, Node and logs. No new visual run of the final ZIP was made.

## Automatic checks

- The Rust build in release mode, formatting, Clippy with warnings denied and 17 Rust tests passed. One network test of the Overture catalogue is off by default. Ruff, Pyright and 441 Node tests passed.
- A full pytest run in an isolated copy with five sets of the current format gave 2 264 passed tests, 15 skipped for missing input data and one failure. For a POST request to a static page the Python server wrote the expected HTTP 501, but the client got `WinError 10053` while reading the answer. Without a code change this test passed three times alone and then within all 26 tests of the Python server's test file, since removed. The cause of the dropped connection was not found. No lasting fix was made to the reference Python server.

## What was not checked

A full download of a fresh Overture release and of heights from public services, work on a clean Windows installation without development tools, non-standard Edge policies, other operating systems, hours of load, very large grids already filled and baking the whole planet. The map underlay is an overview. Coordinates can be entered for exact placement.

[Client guide](../../native/START.md) · [Build and API](../native.md) · [Panel](../viewer-panel.md)
