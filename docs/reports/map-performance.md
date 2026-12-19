# WorldMaps map speed

13 December 2026. Comparison of the local build `4335539` with the OpenSpec change `smooth-map-navigation`.

## Measurements

In a hidden WebView2, three runs of the previous client alternated with three runs of the updated one. Each run used a fresh copy of the application. The map was about 911 × 860 CSS pixels at a system scale of 150%. The test simulated 30 moves per gesture, waiting for the next frame between moves.

The table shows the median of the three runs. The mean and the 95th percentile of the intervals between frames were computed for each run separately. All values are in milliseconds. A lower value means more frequent updates.

| Gesture | Mean before | Mean after | 95th percentile before | 95th percentile after |
| --- | ---: | ---: | ---: | ---: |
| Brush on the world map | 76.5 | 6.5 | 98.1 | 7.1 |
| Wheel zoom | 41.1 | 6.0 | 81.9 | 6.5 |
| Panning the overview map | 19.9 | 6.0 | 28.2 | 6.2 |
| Brush on the zoomed map | 25.5 | 5.9 | 31.4 | 7.2 |
| Panning the detailed map | 6.3 | 6.0 | 8.2 | 6.3 |
| Brush over single tiles | 15.2 | 6.0 | 21.4 | 6.4 |

On the first load of the detailed map the median of the longest pause between frames fell from 118.1 to 17.2 ms. Preparing the data took 518 ms before the change and 481 ms after. The measure of the initial preparation of the overview map rose from 155 to 228 ms. The new measurement includes creating the first bitmap; the old one ended before drawing. The full time from starting the EXE to the first frame was not measured separately.

On all runs the final camera, the selection of 1 934 overview cells and 27 exact tiles on a grid of 1 440 visible squares were equal. After clearing and undoing, the full redraw equalled the result of the stroke. The test compared the colour channels with a tolerance of 4 of 255; no differences beyond the tolerance were found.

In Three.js a real Tokyo tile with 66 901 triangles was used. Over 20 ticks of still viewing the number of WebGL draw calls fell from 209 to 0. Resumed drawing on resize, camera movement from the keyboard and the available layer switches were checked. The frame rate while flying over large 3D scenes was not measured.

## Decisions and limits

- The base map is drawn in a background thread. The world image and one detailed underlay with a margin at the edges stay in memory. On a fast zoom the picture may soften briefly until the new scale is ready. The cursor, labels and selection follow the current camera.
- When Web Worker is not available, a plain canvas is used. Gestures and restoring the selection were checked in this mode too. Loading the detailed layer may block the interface. In a separate control run the longest pause reached 260.3 ms.
- The brush uses ready projections of the squares and updates the changed part of the grid. The drawing order is kept for semi-transparent edges. While panning, the previous grid stays visible. New exact edits are allowed once the current list of squares has arrived.
- The intervals between `requestAnimationFrame` calls were measured in a hidden window. The physical refresh rate of the monitor and the latency of the input device depend on the system. A visible window, other computers and long work while the whole planet bakes were not checked.
- In the installed local copy only the eight map scripts were updated. Data, profile, settings and native libraries were kept. A client already open needs a restart after the active bake ends.

## Reproduction

Run from the project root for each unpacked clean build. Give a new working folder for each run. The tool copies the application, puts the test scenario into the copy only and starts the hidden `--self-test`. The result is written to `profile.json` inside the test folder.

```powershell
.\.venv\Scripts\python.exe native/tests/map_profile.py releases/WorldMaps-Windows-x64 data/map-profile-01 data/rust-comparison/py/tokyo/tiles/3_3.city.parquet
```

Add `--fallback` for a check without the background thread. For a plain start check use `WorldMaps.exe --self-test` with its output redirected to a file.

## Project checks

451 Node tests, Ruff, Pyright and the strict OpenSpec validation passed. The pytest suite for the unchanged Python part ran in a separate copy with 500 current baked tiles. 2 217 tests passed; 63 checks that need further source data or sets were skipped. The updated interface was checked directly in the WebView2 build and by the Node tests.

The ZIP is 49 711 854 bytes. SHA-256 of the build `f3f680236116f48ce6c0b1444bfd13725461eb4d8f0a6a0795c1058583f0feee`.
