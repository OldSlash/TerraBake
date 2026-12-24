# The GLB export

Turns a baked map into a GLB, the one-file form of glTF 2.0, which Blender, Unity, Godot, Unreal
and most 3D programs open without knowing the project's formats. The bake writes no GLB by
itself: it is made from a city file and, if wanted, the terrain file beside it when somebody asks
for it.

The crate [glb/](../glb/README.md) builds the program `terrabake-glb` and the library
`terrabake_glb.dll`. They read a map with the reader's code and need no baker, no DuckDB and no
network.

## Use

```powershell
cargo build --release --locked --manifest-path glb/Cargo.toml
.\glb\target\release\terrabake-glb.exe data/baked/tokyo.city.parquet
.\glb\target\release\terrabake-glb.exe data/baked/tokyo.city.parquet --flat --small -o data/baked/tokyo-flat.glb
```

The terrain file `<area>.terrain.parquet` is taken when it lies beside the city file. The GLB is
`<area>.glb` beside the city file, and beside the GLB lie its notices, `<area>.glb.NOTICE.txt` and
`<area>.glb.terrain.NOTICE.txt`. The report, how many features of each layer were drawn and how
many were left out for which reason, goes to the standard output as JSON.

| Option | Does |
|---|---|
| `-o`, `--output <file>` | names the GLB to write |
| `--terrain <file>` | takes a terrain file that does not lie beside the city file |
| `--flat` | makes a flat map although there is terrain |
| `--small` | writes places in 16 bits, in steps of 5 cm in the plane and of 1 to 4 cm in height. In the plane a building's corner stays exact, and a corner of a road or of a cut surface moves by up to 2.5 cm. The file is smaller, and only programs with the extension `KHR_mesh_quantization` open it |
| `--trees` | adds the template trees of forests, which no file of a map stores |
| `--shapes-only` | leaves out the city file and the terrain file that lie in the GLB for the project's own viewer |
| `--threads <n>` | works in that many threads, else in one per processor |

An input it cannot read, a terrain file of another area and a result above 4 GiB, the most a GLB
can hold, end it with a message and without a file. For a map that large, export the tiles of the
set: each is a map of its own, and `origin_m` (below) says how they lie to one another. The same
input and options give the same bytes, whatever the number of threads.

## What the file holds

The map as the viewer's plain look draws it, as triangles. In two things the viewer's own
picture of the map differs, which a file cannot carry:

- From afar the viewer widens and pales roads thinner than 1.5 pixels and leaves out small houses.
- Where a road lies in a cut of the terrain, the viewer paints it and its banks over the ground that
  stands in front of them. In a GLB the near bank hides them.

Roads, walks, decks and ramps that share a point are joined as the viewer joins them, by the same rules
([viewer-drawing.md](viewer-drawing.md#where-lines-meet)): the meeting points (`meets.rs`), who goes on
(`goes_on.rs`), the cuts (`joints.rs`), what is given up again (`breaks.rs`, `judge.rs`) and the room of the natural look's
roads, which some of those decisions read (`road_room.rs`). A change of the rules in the viewer has to be made here too;
the crate's tests hold both to one another.

What it holds:

- **The files it was made from**, the city file and the terrain file as they are, in the first views of its binary
  part, which `asset.extras.terrabake.source` numbers. The project's viewer draws the map from them, in all its
  looks; other programs pass over them. They add 4 to 5 % to a city of 10 x 10 km (Tokyo 8.0 MB to 177.2, Osaka 7.9 to 168.5,
  Bangkok 5.9 to 138.8, Boston 5.4 to 105.7) and 29 % to the mountains of Kamikochi (4.3 MB to 15.0). `--shapes-only`
  leaves them out.
- **Place and size.** Metres, y up, x to the east, z to the south. The origin is the middle of the
  map, rounded down to 10 m. `asset.extras.terrabake` holds the map's coordinate system, the
  origin in it (`origin_m`) and in degrees (`origin_lonlat`), and the extent.
- **Layers.** One node per layer, named as in the city file: `buildings`, `segments` (roads and
  rail with their bridges and trenches), `water_areas`, `water_lines`, `green_areas`, `land_use`,
  `walls`, `infrastructure`, `trees`, and `ground` for what none of them covers. Below it lies one
  mesh per square of 2 000 m, so that a program can leave out what is out of sight. The node's
  extras give the features it holds and those left out, by reason.
- **One ground.** What lies on the ground does not lie over anything: a park ends at the edge of
  the road that crosses it. The ground is open where a road or a rail line runs in a trench. On
  terrain a road lies level across, as in the plain look, and upright faces close the step beside
  it. So nothing flickers in a program that knows only a depth buffer.
- **Outlines.** Their triangles cover the outline and leave its holes open. An outline that cannot
  be cut into triangles is left out and counted, never filled roughly.
- **Colours.** Materials, and a colour per vertex for the shade of slopes. What lies on the ground
  is marked unlit (`KHR_materials_unlit`, which a program may ignore). There are no normals, so a
  program shades every face flat, as the plain look does. There are no textures.
- **Trees.** The mapped trees, which the plain look leaves out, are one mesh that many nodes share.
  The template trees are in the file only with `--trees`, as the node `template_trees`; without it
  a forest is a green surface.

## Size

A GLB is much larger than the files it is made from, since it holds every triangle: 13 to 25 times for
a city, 4 to 5 times for the mountains of Kamikōchi. Joined files of 10 x 10 km, with the mapped trees
and without the template trees; the time is that of the program with 24 threads, the memory its peak:

| Area | | City and terrain file | GLB | gzipped | `--small` | gzipped | Time | Memory |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Tokyo | on terrain | 8.0 MB | 185.2 MB | 107.2 MB | 149.8 MB | 90.5 MB | 1.97 s | 721 MB |
| | flat | 6.0 MB | 100.9 MB | 46.2 MB | 82.0 MB | 42.6 MB | 0.95 s | 351 MB |
| Osaka | on terrain | 7.9 MB | 176.4 MB | 94.7 MB | 143.4 MB | 82.0 MB | 1.66 s | 589 MB |
| | flat | 6.5 MB | 114.1 MB | 50.9 MB | 93.0 MB | 47.4 MB | 0.99 s | 387 MB |
| Bangkok | on terrain | 5.9 MB | 144.6 MB | 83.7 MB | 117.2 MB | 70.5 MB | 1.65 s | 579 MB |
| | flat | 4.6 MB | 75.6 MB | 34.4 MB | 61.8 MB | 31.7 MB | 0.72 s | 274 MB |
| Boston | on terrain | 5.4 MB | 111.0 MB | 69.0 MB | 89.9 MB | 57.0 MB | 1.60 s | 597 MB |
| | flat | 3.6 MB | 47.2 MB | 22.8 MB | 38.5 MB | 20.7 MB | 0.67 s | 188 MB |
| Kamikōchi | on terrain | 4.3 MB | 19.4 MB | 13.4 MB | 16.7 MB | 12.1 MB | 0.41 s | 127 MB |
| | flat | 0.4 MB | 1.8 MB | 0.9 MB | 1.5 MB | 0.8 MB | 0.05 s | 18 MB |

Measured on a Windows computer with 24 processors, release build, MB = 10^6 bytes. Every mapped tree
is a node of its own, which a program without instancing draws one by one: 12 807 in Boston.

## The library

`terrabake_glb.dll` does the same from bytes to bytes, for a game that makes the file from the
maps it has. The C interface is [terrabake_glb.h](../glb/terrabake_glb.h), after the reader's: a
job is started with the bytes of both files, polled or awaited by a notification, cancelled, and
gives the GLB, the report, the notices or the message why there is none. The C# wrapper is
[MapGlb.cs](../glb/csharp/MapGlb.cs) for .NET and Unity. [glb/README.md](../glb/README.md) shows
both.

`tools/package-native.ps1 -Glb` stages the library, the header, the wrapper, the program and the
licence texts of its crates into `dist/glb/`:

```powershell
. .\tools\native-env.ps1
cargo build --release --locked --manifest-path glb/Cargo.toml
.\tools\package-native.ps1 -Glb
```

## Licence

A GLB holds the city file's data in another form and is under the ODbL as the city file is; its
heights keep the licences of the elevation sources. The credit lines of both files stand in
`asset.copyright`, where a 3D program shows them, and the notices lie beside the GLB. Hand it on
with them. [DATA-LICENSE.md](../DATA-LICENSE.md) says what is due when a map is shown.
