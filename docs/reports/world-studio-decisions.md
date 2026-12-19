# WorldMaps for Windows x64. Decisions for review

13 December 2026 · OpenSpec `release-native-world-studio` · branch `feature/python-to-rust`

## How to start

The local `releases` folder holds the finished folder `WorldMaps-Windows-x64`,
the archive `WorldMaps-Windows-x64.zip` and its checksum. **WorldMaps.exe** can
be opened straight from the finished folder. To move it, unpack the whole ZIP
into a writable folder. Keep the **runtime** folder beside the EXE.
The client opens the map in its own window. The `serve` command is needed only
for the separate local server mode.

The archive holds 49 706 444 bytes. The unpacked content is 127 882 648 bytes
before a profile is created and data is downloaded.

```text
SHA-256  8e072006107e18be2dbedba01574c168a68742238f5098a82984c46f8995d4f5
```

## What to check separately

| Question | Decision taken and its consequences |
| --- | --- |
| Client window | Rust, Tao and Wry. The system Microsoft WebView2 is needed for the web interface and Three.js. A separate browser copy and Python are not shipped. If the target machine has no WebView2 Runtime, the client shows an error. |
| First start | In the old version a successful start of the Edge process did not yet confirm that the map had opened. In the new version requests to the virtual address `https://worldmaps.localhost` are handled by Rust inside the process. A normal start opens no port. If loading fails there is a message and a timeout of 60 seconds. The exact cause of the old failure on the user's machine was not reproduced. |
| Data location | The new library, history and profile live in `runtime/data`. Old builds and their data in `dist` are left in place. There is no automatic import. When updating, save your data separately. |
| Size | Most of the volume is the native map processing libraries and the two scales of the underlay. A portable folder with one EXE is used. DLLs, settings and licences are in `runtime`. The release is local. Publishing on GitHub and signing the package were not done. |
| Starting mode | The fast **Point** scenario is kept. After switching to **World grid**, land is already selected without the open ocean, Antarctica, Iran and Syria. In the previous rule Iraq stood where Iran is now. The change affects the default CLI plan too. |
| Border accuracy | The preset is computed from [Natural Earth 5.1.2](https://www.naturalearthdata.com/about/terms-of-use/) with a cell of 0.25° and a coastal margin of 0.05°. A cell with land of a neighbouring included country stays whole. Border and coastal tiles may hold parts of excluded territories or water. This selects tiles; it does not cut features at a state border. After the rule is edited, the mask has to be rebuilt. |
| Drawing | **Clear** clears the selection, **All Earth** selects the whole planet with oceans and poles, **Land preset** brings the land back. The brush and the eraser work without moving the camera. The diameter is set in pixels. On the overview map cells are edited; at a manual zoom exact tiles and the **Tile** tool are available. The Mercator overview is limited to a latitude of about ±85°; the polar areas are part of the full fill. |
| Square size | 1, 2, 4, 8, 12, 16 and 20 km are available. 4 km by default. A size change keeps the areas; resetting single edits needs a confirmation. The last 12 actions can be undone. A separate grid of each extra size is kept in `data/baked/world-<metres>m` relative to `runtime`. |
| Long runs | Small selections of up to 128 close tiles go through the earlier queue. Large areas use a mask of 129 600 bytes and expand strips of 1° × 4° one after the other. Up to 20 000 single additions and as many exclusions are provided. A regional run asks to confirm the costs and the replacement of outdated files. The full planet may need a very large volume of data and time. |
| Resuming | Closing the window stops the queue. Open the stopped run from the history, check the settings and start it again. The selection and the grid size are restored. The client checks files already published. A change of the source release or of the settings may need a recomputation. A forced recomputation is turned on separately. World mode bakes city data. Terrain and the join are available in **Point**. |

## Checks

- The unpacked ZIP was byte for byte equal to the finished folder. Checked were the attribution,
  the licence texts of 219 Cargo packages and the hashes of 10 underlay files.
  The data folder of the release holds only the underlay.
- Two starts from an unrelated working folder with the system PATH and a hidden window
  through `--self-test`. The first start ran on a clean unpacking. The point preview
  built 100 tiles. Checked were the pixels of the fill and the eraser, a stroke, undo,
  a size change to 8 km, selecting one tile and the camera staying unchanged while drawing.
  On the second start Three.js drew a real Tokyo tile of 66 901
  triangles. The tile was added to the test copy only.
- The preset holds 267 179 cells. Points in Iran, Syria, Antarctica, the
  Pacific Ocean, Iraq, France, Japan and Chile were checked. The planner accepted 16 200
  strips of the full planet. The test expanded strips at both poles and at the equator.
- The window client in `serve --port 0` mode was checked on a local set.
  All seven sizes gave different paths. In two distant areas
  27 tiles were written, skipping a cut-out square. A repeated run kept the
  files, a forced one updated them, and with one missing file only that
  file was restored. Cancelling a running job and
  taking the full planet off the queue before its download started were checked.
- Rust passed the release build, formatting and Clippy. In the main suite
  18 tests passed; one network test is off. The local scenarios of the CLI,
  the queue, terrain and resuming passed separately.
- Ruff and Pyright passed. In Node all 446 tests passed. OpenSpec checked
  41 items in strict mode before archiving.
- In a copy of the project with 500 real tiles pytest showed 2 263 passed
  tests, 15 skipped for data and two failures in the Windows sandbox in
  the checks of hard links and of a child process. Both passed outside the sandbox
  alone and together with their modules (21 of 21). The whole suite was not run again
  outside the sandbox.

## What was not checked

A real download of the whole planet and a bake of several days were not run.
No visible windows were opened on the desktop; the outer window frame and work
with the mouse were not judged by hand. A clean Windows installation without
WebView2, other architectures and computers with other graphics drivers were not checked.
