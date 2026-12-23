# WorldMaps for Windows x64

Extract the entire ZIP to a writable folder. Double-click **WorldMaps.exe**
once. Keep **runtime** beside it. The Rust application opens the map in
its own window using the installed Microsoft WebView2 Runtime. It needs
no terminal or Node. Keep it open during a bake. Closing cancels
pending work and preserves published tiles.

Windows 11 includes the WebView2 Runtime; elsewhere install the Evergreen
WebView2 Runtime from Microsoft. Without it **WorldMaps.exe** shows "Cannot
create the map window. Check that Microsoft WebView2 Runtime is installed."
and closes.

## Bake an area

Click a location, then **Bake area**. The default rectangle covers 10 × 10 km.
Use **Zoom to selection** to check the outline. Coordinates, steps, output
and settings are optional. Defaults download city and elevation data, bake
the tiles and join them. Open a result, or choose it under **Maps** at the top.

## Paint the world grid

1. Choose **World grid**. **Land preset** selects land except Antarctica,
   Iran and Syria. Border and coastal cells can include neighbouring areas.
   Choose **Clear** to start empty or **All Earth** to include oceans and poles.
2. Set **Tile edge** in km (default 4). Use **Brush** to adjust the tool
   diameter. Drag **Paint** to add an area or **Erase** to cut holes.
   The camera stays in place. **Undo** restores the last edit.
3. Pan with right-drag and zoom with the wheel. Zoom in to switch from
   0.25° regions to exact tiles. **Tile** toggles a single square.
4. Start the bake and review the confirmation. Large regions can take
   days and substantial disk space and network traffic. A regional run
   skips verified matching tiles unless **Rebake matching tiles too** is on.
   Reopen a stopped selection from **Run history** to resume.

Blue marks selected areas, purple the queue, orange the active tiles
and green the completed tiles. This mode builds city tiles without terrain
or joining. Use **Point** for those steps.

## Files

Both Natural Earth map scales are bundled. New source downloads need Internet
access and may transfer gigabytes even for a small region. Maps are in
`runtime/data/baked`, jobs in `runtime/data/runs` and the private WebView
profile in `runtime/data/webview`. Back up your data before changing versions.

Keep the DLLs and licences together. See DATA-LICENSE.md, THIRD-PARTY-NOTICES.md,
licenses/natural-earth.json inside runtime and the notices beside baked maps.
For optional automation, `WorldMaps.exe serve --port 0` starts only a loopback
service and writes its address to redirected standard output.
