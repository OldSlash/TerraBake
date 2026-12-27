# TerraBake

**[terrabake.app](https://terrabake.app/)**: create and explore 3D maps of real places,
directly in your browser.

[![The start page of terrabake.app with a 3D map of Lake Bled](docs/terrabake-app.jpg)](https://terrabake.app/)

## What this is

Real-world map data baked into compact 3D files for games.

TerraBake bakes the open map data of an area into small binary files and draws them as a
navigable 3D map. The data is [Overture Maps](https://overturemaps.org/).
The format and the bake are libraries meant to go into a game later; the command
`terrabake` is a thin layer over them, and the browser viewer only shows the result.

## Licences

The code is under the MIT licence ([LICENSE](LICENSE)).
Every city file or tile it bakes from Overture Maps data is a database under ODbL 1.0 ([DATA-LICENSE.md](DATA-LICENSE.md)).
An optional terrain file beside it carries the licences and credits of its elevation sources.

Each baked file carries a credit line built from the sources of its own data, in this form:

```text
© Overture Maps Foundation (release <release>); <credit of each source dataset in the file,
as Overture's attribution page words it, for example "© OpenStreetMap contributors">.
Data: ODbL 1.0
```

## What it bakes

- **Areas.** An area is a small TOML file: a point and a size, a box, or a polygon
  (`areas/`). Five test areas ship with it: Bangkok, Tokyo, Osaka, Kamikōchi and Boston.
  No area is refused for its size; the bake warns what a large one costs.
- **Layers.** Buildings with heights, roads and rail with bridges, tunnels, ramps and
  per-vertex heights, water areas and lines, parks, grass and forest, mapped trees, walls
  and cliffs, land use (rock, scree and glacier among its kinds), road points (crossings,
  stops, give-ways), terrain points (summits and passes with their elevation) and,
  chosen by type in the settings, infrastructure.
- **Tiles.** Every bake works by square tiles (1 km by default). A set of tiles is the
  area's bake; the tiles can be joined into one city file of the area. Grid tiles, laid on
  a grid shared by every area, are the same bytes from every area that holds them.
- **Terrain.** Elevation tiles (GSI for Japan, Mapterhorn elsewhere) are sampled into a
  grid of heights, written as a terrain file beside the city file, one terrain tile
  beside each city tile.
- **Viewer.** `viewer/` is a static page with no build step. It reads a city file or a
  tile set with its own reader, draws it with three.js, drapes it on the terrain when
  asked, and has a panel that starts bakes on a local `terrabake serve`.
- **GLB export.** `glb/` makes a baked map into a GLB, which Blender, game engines and most 3D
  programs open without knowing the project's formats ([docs/glb.md](docs/glb.md)).

```text
native/            the bake and the command `terrabake`: fetch, bake, join, serve, ...
reader/            the city file reader, a crate of its own
glb/               a baked map as a GLB for other 3D programs, a crate of its own
devkit/            the synthetic inputs, the tests and the developer program terrabake-dev
resources/         the fetch's SQL and the tables of credits and terrain providers
viewer/            the browser viewer; viewer/tools/ takes its screenshots and flights
openspec/specs/    the specs of what the project does
```

How the parts fit is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), which links one
document per topic.

## Game data

For a standalone Windows x64 reader, C# layer selection, optional tile fields and
offline snapshots, see [prepared game maps](docs/game-map-data.md).

## Portable Windows client

The desktop archive `TerraBake-Windows-x64.zip` is not in the repository: after the release
build, `tools/package-desktop.ps1` stages it into `releases/desktop/`, as "Build and package" in
[docs/native.md](docs/native.md) gives the steps. Extract it to a writable folder and open
`TerraBake.exe`. Click a point and press **Bake area**, or use **World grid**
to brush regions, cut holes and select a tile size. **Maps** at the top opens the
Three.js viewer. The Rust client uses the system WebView2 runtime and
includes its own Natural Earth overview.
New bakes can download gigabytes of source data. See the
[quick start](native/START.md) and the [build instructions](docs/native.md).

## Native bake and Unity

The [Rust CLI and Unity plugin](docs/native.md) run the complete map workflow on
Windows x64, from fetching and planning through city and terrain tiles, joins,
inspection and the local web panel. How a snapshot is produced, verified and handed on is in
[the offline preview guide](docs/interim-release.md).

## Install and check

Windows is the supported platform for now. A Rust MSVC toolchain with the Visual C++ build
tools and Node 24 are needed ([docs/native.md](docs/native.md)).

```powershell
.\tools\get-native-deps.ps1
. .\tools\native-env.ps1
cargo build --workspace --locked --release
```

The checks, each of which must exit 0 ([docs/testing.md](docs/testing.md) says what each
covers and what the last one needs built):

```powershell
cargo fmt --check
cargo clippy --workspace --locked --release --all-targets -- -D warnings
cargo test --workspace --locked --release
cargo test --locked --release --manifest-path reader/Cargo.toml
cargo test --locked --release --manifest-path glb/Cargo.toml
node --test "viewer/**/*.test.mjs"
node --test native/tests/verification.test.mjs native/tests/observations.test.mjs
```

## Use

Fetch an area's raw data, bake it into tiles, join the tiles into one file, and open it in
the viewer (`.\target\release\terrabake.exe --help` lists every command):

```powershell
.\target\release\terrabake.exe fetch tokyo
.\target\release\terrabake.exe bake tokyo
.\target\release\terrabake.exe join tokyo
.\target\release\terrabake.exe serve --port 8000
```

Then open `http://localhost:8000/viewer/index.html`: the page lists the folder of baked
files, and `?file=/data/baked/tokyo.city.parquet` opens one. For terrain, run `fetch-terrain tokyo`
before the bake and `bake-terrain tokyo` after it, both before the join, and add
`&terrain=1`. To bake from the browser instead, open `?bake=1`. Settings are in `bake.toml`, `fetch.toml`, `terrain.toml`, `basemap.toml`,
`towns.toml` and `world.toml`. The page finds a town by its name once its list of towns (GeoNames, CC BY 4.0, 14 MB)
is there: press its button, or run `fetch-towns`.

Third-party licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
