# WorldMaps for Windows x64

Extract the whole WorldMaps folder somewhere writable. Open **worldmaps.exe**.
The app opens a dedicated Microsoft Edge window. Keep it open until your
run finishes. Closing the window stops the local server and cancels work.
No Python, Node, development tools or terminal are required.

For an optional windowless session use `worldmaps.exe serve --port 8000`.
The panel is at [localhost](http://127.0.0.1:8000/viewer/index.html?bake=1).
End that process after use. An automatic test can use port 0 and read
the assigned URL from redirected standard output.

## Bake an area

Click a location, then **Bake area**. The default rectangle covers 10 × 10 km.
Use **Zoom to selection** to check its boundaries. Coordinates, dimensions,
saved areas, steps, output and advanced settings are optional. The default
steps download city and elevation data, bake the tiles and join them.
Open the result with the **with terrain** link or use **View maps**.

## Paint the world grid

Select **World grid**. Click a location to zoom in. Drag to paint 4 km city
tiles. Click a selected tile again or use **Erase** to remove it from your
selection. Use **Pan** or right-drag to move. **Clear** only clears your
selection. Press the bake button and confirm any replacements.
Blue marks your selection, purple the
queue, orange the active tile and green the completed tiles. Select a green
tile to rebake it. This mode builds city tiles without elevation or joining.

## Data and space

Natural Earth overview maps are bundled. New source downloads need Internet
access and can transfer gigabytes even for a small region. Start with a
small selection. The interactive limit is 128 tiles within about 110 km.
Allow space for cached inputs under data/raw, runs under data/runs and
maps under data/baked. Open Run history to return to previous jobs.

Keep the DLLs and licences together. See DATA-LICENSE.md, THIRD-PARTY-NOTICES.md,
licenses/natural-earth.json and the notices generated alongside baked maps.
Microsoft Visual C++ runtime files are included alongside the app. The
application uses a temporary Edge profile and loopback HTTP on a free port.
