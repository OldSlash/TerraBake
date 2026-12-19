# First load of Tokyo after optimising the viewer

18 December 2026. The full 10 × 10 km scene with relief, water, trees and shadows. All checks on. Time from the start of navigation to the nearest frame after the viewer's ready signal.

## Control measurements without timers in the code

In each mode three runs of each version were compared. The median opening time fell by about 1.4 s. The measurements on one machine show a gain in all three pairs. This is no forecast for another computer or server.

| Mode | Before, ms | After, ms | Cut in the median |
|---|---:|---:|---:|
| New profile | 8 792 | 7 435 | 1 357 ms (15.4%) |
| Reopening | 6 863 | 5 477 | 1 386 ms (20.2%) |

Single runs in milliseconds; within each pair independent profiles were used.

| Pair | New profile before | After | Reopening before | After |
|---|---:|---:|---:|---:|
| 1 | 8 491 | 7 435 | 6 542 | 5 140 |
| 2 | 8 850 | 7 141 | 6 863 | 5 501 |
| 3 | 8 792 | 7 612 | 7 276 | 5 477 |

## Where the time went

In a separate series, marks at the borders of the stages were added to temporary copies of both versions. Given here are **means** in milliseconds over three new profiles and five reopenings for each version. The columns add up to the total, allowing for rounding. The stages include waiting for their own requests, so the separate durations of file downloads cannot be added to them.

| Stage | New profile before | After | Reopening before | After |
|---|---:|---:|---:|---:|
| Page and modules | 1 332 | 1 331 | 105 | 105 |
| Views, set description and tile selection | 499 | 33 | 466 | 9 |
| Loading, decoding and checks of the city | 1 587 | 1 507 | 1 472 | 1 268 |
| Heights and building the surface | 695 | 558 | 278 | 278 |
| Merging the city layers | 1 277 | 687 | 1 256 | 677 |
| Buildings | 551 | 568 | 541 | 530 |
| Roads and rail | 936 | 735 | 1 005 | 808 |
| Other geometry | 921 | 925 | 886 | 963 |
| Culling visible objects | 228 | 218 | 222 | 233 |
| First render call | 711 | 704 | 320 | 313 |
| Creating WebGL, controls and waiting for frames | 38 | 35 | 18 | 25 |
| **Total** | **8 773** | **7 301** | **6 569** | **5 209** |

The medians of the series with timers were 8.63 and 7.35 s in a new profile, and 6.58 and 5.22 s on reopening. On reopening, merging the layers (579 ms) and the tile selection (457 ms) fell most. The differences of single stages include the spread, the work of the garbage collector and the influence of other stages. For example, in the first run before the changes the time to load heights came close to a second. The algorithm for heights did not change.

- [Merging](../../viewer/tiles.js) now subtracts the scene origin while copying coordinates. The sort compares the first point and reverses parts only when needed. On Node 24 deep equality of all 100 files read and 10 resulting layers was checked with the origins `[0,0]` and `[12345,-98765]`.
- The [native bake](../../native/pipeline.rs) adds `tile-index.json` to the folder of city tiles. For Tokyo this is 701 bytes instead of walking 400 files and sending 20 200 bytes of HTML. The new index came from a separate bake with the full check. Its coordinates were checked against the original map, and all 100 freshly baked city files were byte for byte equal to the originals. When the contents of the folder change by hand, the index has to be removed or made again. The index is not an integrity check.
- The [reader](../../viewer/reader.js) requests the selected columns of each group at once. For this set the number of Parquet calls on the city data fell from 9 750 to 846. The schema, CRC and content checks are kept. A decoding error of two damaged columns with a correct CRC was checked separately.
- [Tunnel geometry](../../viewer/segments.js) is built when first shown. The transparent mesh, the projection onto the relief and the index with class filters are deferred too. Portals and cuttings stay on the map.

## What turning on tunnels first costs

In three interactive loads with all road and rail classes, the first click took a median **174.6 ms** on the main thread (173.1–178.1 ms). Up to the second `requestAnimationFrame` call after the click 226.1 ms passed, the click itself included. Turning them on again took 0.1 ms to handle the switch (0–0.2 ms). A user may notice a short pause on the first switch in each new map window.

Before the tunnels are turned on, the geometry counter shows 169.5 instead of 182.5 MiB. The difference of 13 582 629 bytes is the buffers the viewer counts. It is no measurement of the whole memory of the process or the graphics card. Repeated switching did not raise the counter. The first frame with shadows and hidden tunnels holds, in both variants, 7 906 trees, 22 draw calls and 2 451 749 triangles.

In a 6 × 6 km window the rail classes were hidden before the tunnels were turned on. The index held 154 962 elements, and 542 283 after the classes came back. When the camera moved by 1.8 km, the old geometry got a `dispose` event, the new group held one visible tunnel mesh, and the switch stayed on.

## Further modes and reproduction

The time of repeated navigation in the series with timers. With so few runs these results serve only as a guide.

| Mode | Pairs of runs | Before, s | After, s |
|---|---:|---:|---:|
| Relief and water, no shadows | 2 | 6.90 | 5.41 |
| Flat map | 2 | 4.68 | 3.40 |
| Relief, water, shadows and tunnels visible from the first frame | 1 | 6.99 | 5.61 |
| Flat map with tunnels | 1 | 4.79 | 3.51 |

In all 20 pairs of comparisons the SHA-256 of the first frame's image (PNG from the canvas) and the counters of draw calls, triangles and trees were equal. This checks a fixed view. In the browser, opening without an index and with a wrong index was checked separately. In both cases the folder listing was used and the same frame came out. With a correct index and a missing selected file, the page reported the tile's name and HTTP 404.

Used were a snapshot of the working tree on `90495ef` before the changes and the updated viewer. Both versions ran in turn through the same local `citybake-rs serve` with copies of `data/baked/landscapes/tokyo` of release `2026-11-18.0`. They hold the same 100 city files (8 740 546 bytes) and 100 height files (675 721 bytes). Only the index was added to the new copy. The camera and the window size are the same.

```text
/viewer/index.html?file=/data/baked/tokyo/set.json&cam=139.7638,35.6811,1150,315,55&window=10000&terrain=1&water=1&relief=1&shadows=1&still=1
```

Headless Chrome, 1920 × 1080, scale 1, hardware WebGL through ANGLE D3D11 on Intel Iris Xe. First a new profile was opened, then a repeated navigation in it rebuilt the scene. The system file cache was not cleared. The time ends at the first observation of `viewerState.state === 'ready'` from `requestAnimationFrame`. It does not include starting the Chrome process and does not measure output to a physical screen. Other devices and an external network were not checked.
