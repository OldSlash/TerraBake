# 3DMap

The code is under the MIT licence ([LICENSE](LICENSE)).
Every city file or tile it bakes from Overture Maps data is a database under ODbL 1.0 ([DATA-LICENSE.md](DATA-LICENSE.md)).
An optional terrain file beside it carries the licences and credits of its elevation sources.

Each baked file carries a credit line built from the sources of its own data, in this form:

```text
© Overture Maps Foundation (release <release>); <credit of each source dataset in the file,
as Overture's attribution page words it, for example "© OpenStreetMap contributors">.
Data: ODbL 1.0
```

## Game data

For a standalone Windows x64 reader, C# layer selection, optional tile fields and
offline snapshots, see [prepared game maps](docs/game-map-data.md).

## Portable Windows client

Extract `releases/WorldMaps-Windows-x64.zip` to a writable folder and open
`WorldMaps.exe`. Click a point and press **Bake area**, or use **World grid**
to brush regions, cut holes and select a tile size. **View maps** opens the
Three.js viewer. The Rust client uses the system WebView2 runtime and
includes its own Natural Earth overview.
New bakes can download gigabytes of source data. See the
[quick start](native/START.md), [build instructions](docs/native.md) and
[release decisions and test results](docs/reports/world-studio-decisions.md).

## Native bake and Unity

The [Rust CLI and Unity plugin](docs/native.md) run the complete map workflow on
Windows x64, from fetching and planning through city and terrain tiles, joins,
inspection and the local web panel. The staged runtime works without Python.
The original Python commands remain available. See the
[byte comparison and updated timings](docs/reports/native-byte-parity.md)
and [workflow checks](docs/reports/native-workflows.md).

## What this is

3DMap (a working name) bakes the open map data of an area into small binary files and
draws them as a navigable 3D map. The data is [Overture Maps](https://overturemaps.org/).
The format and the bake are libraries meant to go into a game later; the command
`citybake` is a thin layer over them, and the browser viewer only shows the result.

- **Areas.** An area is a small TOML file: a point and a size, a box, or a polygon
  (`areas/`). Five test areas ship with it: Bangkok, Tokyo, Osaka, Kamikōchi and Boston.
  No area is refused for its size; the bake warns what a large one costs.
- **Layers.** Buildings with heights, roads and rail with bridges, tunnels, ramps and
  per-vertex heights, water areas and lines, parks, grass and forest, mapped trees, walls
  and cliffs, land use (rock, scree and glacier among its kinds), road points (crossings,
  stops, give-ways), terrain points (summits and passes with their elevation) and,
  chosen by type in the settings, infrastructure.
- **Tiles.** Every bake works by square tiles (1 km by default). A set of tiles is the
  area's bake; the tiles can be joined into one city file of the area. Tiles of the same
  place are the same bytes from every area.
- **Terrain.** Elevation tiles (GSI for Japan, Mapterhorn elsewhere) are sampled into a
  grid of heights, written as a terrain file beside the city file, one terrain tile
  beside each city tile.
- **Viewer.** `viewer/` is a static page with no build step. It reads a city file or a
  tile set with its own reader, draws it with three.js, drapes it on the terrain when
  asked, and has a panel that starts bakes on a local `citybake serve`.

```text
src/citymap/       the city and terrain file formats: types, writer, reader
src/citybake/      the bake rules, a library with no file or network access
src/citybake_cli/  the command `citybake`: fetch, bake, join, serve, ...
viewer/            the browser viewer; viewer/tools/shoot.mjs takes its screenshots
openspec/specs/    the specs of what the project does
```

How the parts fit is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), which links one
document per topic.

## Install and check

Windows is the supported platform for now; the code uses nothing Windows-only. Python 3.14
and Node 24 are needed.

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lock.txt
.\.venv\Scripts\python.exe -m pip install --no-deps -e .
npm install --prefix .tools/pyright pyright@1.1.414
```

```powershell
.\.venv\Scripts\ruff.exe format --check
.\.venv\Scripts\ruff.exe check
.\.tools\pyright\node_modules\.bin\pyright.cmd
.\.venv\Scripts\python.exe -m pytest
node --test "viewer/**/*.test.mjs"
```

## Use

Fetch an area's raw data, bake it into tiles, join the tiles into one file, and open it in
the viewer (`.\.venv\Scripts\citybake.exe --help` lists every command, and each command has
its own `--help`):

```powershell
.\.venv\Scripts\citybake.exe fetch tokyo
.\.venv\Scripts\citybake.exe bake tokyo
.\.venv\Scripts\citybake.exe join tokyo
.\.venv\Scripts\python.exe -m http.server 8000 --bind 127.0.0.1
```

Then open `http://localhost:8000/viewer/index.html`: the page lists the folder of baked
files, and `?file=/data/baked/tokyo.city.parquet` opens one. For terrain, run `fetch-terrain tokyo`
before the bake and `bake-terrain tokyo` after it, both before the join, and add
`&terrain=1`. To bake from the browser instead, run `citybake serve` in place of
`http.server` and open `?bake=1`. Settings are in `bake.toml`, `fetch.toml`, `terrain.toml` and `basemap.toml`.

Third-party licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
