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
| `--editable` | gives each visible feature an independent named mesh [for editing](#editing-individual-objects) |
| `--trees` | adds the template trees of forests, which no file of a map stores |
| `--shapes-only` | leaves out the city file and the terrain file that lie in the GLB for the project's own viewer |
| `--threads <n>` | works in that many threads, else in one per processor |

An input it cannot read, a terrain file of another area and a result above 4 GiB, the most a GLB
can hold, end it with a message and without a file. For a map that large, export the tiles of the
set: each is a map of its own, and `origin_m` (below) says how they lie to one another. The same
input and options give the same bytes, whatever the number of threads.

## Editing individual objects

Use `--editable` to select a house, a piece of road or another visible feature in an editor.
For a dense city, start with one tile. A joined map can have hundreds of thousands of objects.

```powershell
.\glb\target\release\terrabake-glb.exe data/baked/tokyo/tiles/0_0.city.parquet --editable -o data/baked/tokyo-tile-editable.glb
```

- A layer has one named node and one independent mesh per visible input row. The walls, roof and
  steps of a house move together. A road or rail segment stays together across square boundaries.
  A mesh may have several primitives for different colours. The origin lies near the centre of
  the feature, or at the foot of a tree. Each tree has its own geometry. Materials are shared,
  so duplicate a material before changing it for just one object.
- `buildings_42` has `extras.layer = "buildings"` and `extras.feature_index = 42`. This is the
  zero-based row in this input layer. For an input with a matching `.ids.tsv`, look up the
  layer and index there. Row numbers can change across bakes and between a tile and a joined map.
- Common junctions, deck crossings, piers, arches, portals and template trees have their own
  nodes, such as `segments_pier_7`, with `extras.generated` and `extras.index`. Bare ground
  stays in squares. The JSON report gives `objects.<layer>.total`, `from_features` and
  `generated` after clipping. A completely covered feature has no triangles to select.
- The scene keeps the cuts in the ground. Moving a road leaves its cut in place. Edits affect
  only the scene. The embedded map remains the original input. To see the scene in the project's
  viewer, use `&shapes=1` or export with `--shapes-only`. The procedural windows, roof details,
  lane markings and atmospheric effects of the other looks require the viewer.
- With `--small`, an object more than about 3.2 km wide, such as a forest or a bay, stays in metres.
- With `--trees` every template tree has its own geometry as well: Kamikōchi has 218,005 of them and
  its GLB grows from 19,625,704 to 265,584,928 bytes.

Measured on this Windows machine, release build, joined maps with terrain and embedded inputs,
without template trees. The set is the GLB plus the two input files. The increase in bytes is
the same for the GLB and the set.

| Area | Objects | Grouped GLB, bytes | Editable GLB, bytes | Added bytes | GLB increase | Set increase |
|---|---:|---:|---:|---:|---:|---:|
| Boston | 159,853 | 129,989,956 | 238,700,304 | 108,710,348 | 83.63 % | 80.23 % |
| Tokyo | 333,138 | 192,079,348 | 413,352,464 | 221,273,116 | 115.20 % | 110.44 % |
| Osaka | 398,193 | 191,249,192 | 450,826,104 | 259,576,912 | 135.73 % | 130.19 % |
| Bangkok | 279,881 | 145,901,576 | 333,323,460 | 187,421,884 | 128.46 % | 123.34 % |
| Kamikōchi | 1,245 | 18,897,164 | 19,625,704 | 728,540 | 3.86 % | 3.14 % |

## What the file holds

The map as the viewer's plain look draws it, as triangles. In two things the viewer's own
picture of the map differs, which a file cannot carry:

- From afar the viewer widens and pales roads thinner than 1.5 pixels and leaves out small houses.
- Where a road lies in a cut of the terrain, the viewer paints it and its banks over the ground that
  stands in front of them. In a GLB the near bank hides them.

Roads, walks, decks and ramps that share a point are joined as the viewer joins them, by the same rules
([viewer-drawing.md](viewer-drawing.md#where-lines-meet)): the meeting points (`meets.rs`), who goes on (`goes_on.rs`),
the cuts (`joints.rs`) and what is given up again (`breaks.rs`, `judge.rs`). How wide each road is and where it lies, which edges of
a deck another goes on beside, what stands over a street and where the mapped trees stand is what the city file holds: the export corrects no
data, and a file without corrections is drawn as its data stand. Who goes on and on whose deck a walk lies go by the
widths and the places of the data (`Net::new`), what is drawn by the corrected ones (`corrected` of `road_room.rs`). So are the piers with their heads and the rows of frames (`piers.rs`,
`piers/seams.rs` and `piers/rows.rs`, with the water and the houses of `water.rs`; a head is closed from beneath, a beam
from above too), the bodies of the bridges the file calls arches, with the piers at mapped supports (`arches.rs`; as in
the viewer only on terrain), the surfaces of the junctions, on the ground and on decks, with the paved needles between
streets that part (`junctions.rs`), the one surface of a crossing on decks in place of its roads and the floor between its
walks (`deck_plate.rs`, `deck_floor.rs`), and the walls that are the parapet of a bridge (`parapets` of `walls.rs`).

Turns are round and the mouths of streets on a slope lean as in the viewer (`lines.rs`). An upright face stands wherever
a road lies higher or lower than what is beside it, so where a street comes in only for what is left of the step. Lane
lines are paint of the natural look, which the export has not.

The ground is open over a trench only where its floor lies under the drawn ground (`under_ground` of `decks.rs`): a line that is
below its own level may run high over a bank that falls away. The viewer draws the upright faces beside roads without depth, so
that what is drawn later shows through them; in the export they hide what is behind.

On terrain everything stands on the ground the viewer shapes for streets, houses and water
([viewer-drawing.md](viewer-drawing.md#the-shaped-ground)): `shape.rs`, `shape/humps.rs`, `shape/brinks.rs` and `shape/water.rs` do what
`shape.js` does, with the same squares cut finer, `deck_ground.rs` gives the decks over a cut one ground as `deck-ground.js` does, and `buildings.rs` gives a house the foot, the roof and the steps of
`houses.js`, for which a bridge over it is no hill; `sections.rs` cuts the steps. The mouths of passages are read from the file (`Openings` of `openings.rs`); the undersides of the roofs and stations over a street
lie in the node of the buildings. The base of a house on a slope is only a
wall without windows, and no wall has any in the plain look. The heights are the viewer's to the millimetre. A change of
the rules in the viewer has to be made here too; the crate's tests hold both to one another.

What it holds:

- **The files it was made from**, the city file and the terrain file as they are, in the first views of its binary
  part, which `asset.extras.terrabake.source` numbers. The project's viewer draws the map from them, in all its
  looks; other programs pass over them. They add 4 to 5 % to a city of 10 x 10 km (Tokyo 8.0 MB to 179.0, Osaka 7.9 to 177.7,
  Bangkok 5.9 to 134.9, Boston 5.4 to 121.7) and 30 % to the mountains of Kamikochi (4.3 MB to 14.5). `--shapes-only`
  leaves them out.
- **Place and size.** Metres, y up, x to the east, z to the south. The origin is the middle of the
  map, rounded down to 10 m. `asset.extras.terrabake` holds the map's coordinate system, the
  origin in it (`origin_m`) and in degrees (`origin_lonlat`), and the extent.
- **Layers.** One node per layer, named as in the city file: `buildings`, `segments` (roads and
  rail with their bridges and trenches), `water_areas`, `water_lines`, `green_areas`, `land_use`,
  `walls`, `infrastructure`, `trees`, and `ground` for what none of them covers. By default it holds one
  mesh per square of 2 000 m, so that a program can leave out what is out of sight. The node's
  extras give the features it holds and those left out, by reason.
- **One ground.** What lies on the ground does not lie over anything: a park ends at the edge of
  the road that crosses it. The ground is open where a road or a rail line runs in a trench. On
  terrain a road lies level across, as in the plain look, and upright faces close the step beside
  it, in a colour of their own from 0.5 m on. So nothing flickers in a program that knows only a depth buffer.
- **Outlines.** Their triangles cover the outline and leave its holes open. An outline that cannot
  be cut into triangles is left out and counted, never filled roughly.
- **Colours.** Materials, and a colour per vertex for the shade of slopes. What lies on the ground
  is marked unlit (`KHR_materials_unlit`, which a program may ignore). There are no normals, so a
  program shades every face flat, as the plain look does. There are no textures.
- **Trees.** The mapped trees, which the plain look leaves out, share one mesh by default. They stand
  where the city file has them, as in the other looks.
  The template trees are in the file only with `--trees`, as the node `template_trees`; without it
  a forest is a green surface.

## Size

A GLB is much larger than the files it is made from, since it holds every triangle: 15 to 25 times for
a city, 4 to 5 times for the mountains of Kamikōchi. Joined files of 10 x 10 km, with the mapped trees
and without the template trees; the time is that of the program with 24 threads, the memory its peak:

| Area | | City and terrain file | GLB | gzipped | `--small` | gzipped | Time | Memory |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Tokyo | on terrain | 8.0 MB | 187.0 MB | 108.0 MB | 150.9 MB | 91.3 MB | 2.79 s | 803 MB |
| | flat | 6.0 MB | 106.5 MB | 49.6 MB | 86.1 MB | 45.5 MB | 1.37 s | 402 MB |
| Osaka | on terrain | 7.9 MB | 185.6 MB | 100.5 MB | 149.6 MB | 86.2 MB | 2.43 s | 778 MB |
| | flat | 6.5 MB | 121.8 MB | 55.6 MB | 98.6 MB | 51.3 MB | 1.46 s | 496 MB |
| Bangkok | on terrain | 5.9 MB | 140.9 MB | 80.7 MB | 114.1 MB | 68.5 MB | 1.90 s | 599 MB |
| | flat | 4.6 MB | 79.4 MB | 36.6 MB | 64.5 MB | 33.6 MB | 0.98 s | 308 MB |
| Boston | on terrain | 5.4 MB | 127.1 MB | 79.4 MB | 102.6 MB | 65.4 MB | 2.06 s | 700 MB |
| | flat | 3.6 MB | 54.0 MB | 27.0 MB | 43.5 MB | 24.3 MB | 0.86 s | 304 MB |
| Kamikōchi | on terrain | 4.3 MB | 18.8 MB | 13.0 MB | 16.3 MB | 11.9 MB | 0.44 s | 114 MB |
| | flat | 0.4 MB | 1.8 MB | 0.9 MB | 1.5 MB | 0.8 MB | 0.05 s | 18 MB |

Measured on a Windows computer with 24 processors, release build, MB = 10^6 bytes. Every mapped tree
is a node of its own, which a program without instancing draws one by one: 12 807 in Boston.
The bodies of the arches of a file that names the kinds of its bridges add up to 0.5 % to the GLB (Bern 0.48, Prague 0.47, Paris
0.41, Boston 0.26, Tokyo 0.11, Osaka 0.06 %) and no time that could be measured.

## The library

`terrabake_glb.dll` does the same from bytes to bytes, for a game that makes the file from the
maps it has. The C interface is [terrabake_glb.h](../glb/terrabake_glb.h), after the reader's: a
job is started with the bytes of both files, polled or awaited by a notification, cancelled, and
gives the GLB, the report, the notices or the message why there is none. The C# wrapper is
[MapGlb.cs](../glb/csharp/MapGlb.cs) for .NET and Unity. [glb/README.md](../glb/README.md) shows
both. Use `Options.editable` in Rust, `TBG_EDITABLE` in C or `GlbOptions.Editable` in C#.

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
