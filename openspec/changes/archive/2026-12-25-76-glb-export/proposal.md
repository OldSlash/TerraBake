# Proposal

## Why

The project's files hold outlines, lines and heights. Only a program that knows the format can show
them, and it has to build the walls, roofs, roads and ground itself. Blender, Unity, Godot, Unreal
and most 3D programs open **GLB**, the one-file form of glTF 2.0, with nothing of ours. With an
export to GLB a baked map goes straight into them, and a game can make the file itself from the maps
it has, with one library.

Such a file has to show the same map. So the viewer opens it as well, and its picture is compared
with that of the city file it was made from.

## What Changes

- A new library `terrabake_glb`, a DLL of its own with a C interface and a C# wrapper: a city file
  and, if wanted, its terrain file in, a GLB out. It needs no baker, no DuckDB and no network. A
  small program `terrabake-glb` does the same from the command line.
- The GLB holds the map as the viewer's plain look draws it: buildings, ground, water, green, land
  use, roads, rail, bridges, walls, infrastructure and mapped trees, each layer under its name, with
  the credit and the licence inside and the notice beside it.
- The ground is **one surface**: where a road lies on a park, the park is cut away under it. The
  viewer draws the layers over one another in a fixed order; other programs have no such order. On
  terrain roads and rail lie level across, as the viewer lays them, with upright faces beside them.
- The GLB holds the city file and the terrain file it was made from, which other programs pass over: from them the
  viewer draws the map in its three looks. `--shapes-only` leaves them out.
- Roads, walks and decks meet in the GLB as in the viewer's plain look.
- The viewer opens a `.glb` by `?file=`, from the list of maps, where it stands on the card of its city file, chosen
  from this computer or dropped onto the page; with `&shapes=1` it shows the shapes themselves. City files with their
  terrain can be chosen and dropped in the same way, onto an open map too.
- A comparison of both pictures in every named view, and of what both files hold. For it the viewer
  gets `&asis=1`, which draws everything in its own size and colour however small it is in the picture.
- Two ways to cut outlines into triangles were tried against each other, the crate `earcut` and code
  without a new dependency. Both cut the same outlines whole and an export is as fast with either, so the
  code without a dependency was taken.
- Positions are 32-bit numbers by default, which every program reads; `--small` writes them in 16 bits
  and saves 20 %, for programs that know the extension it needs.

The library and the viewer's part are kept apart, so that one can be taken without the other.

The city and terrain formats do not change, and the bake does not either. The GLB is an output made
from them when somebody asks for it.

Out of scope: a GLB as the project's own format; reading a GLB back into a city file; the natural and
the model look in the shapes of a GLB, which are shaders and not geometry; textures; levels of detail; 3D Tiles; a
GLB of a whole tile set in one step (each tile or the joined file is one input); an export button in
the panel; trying the file in programs other than three.js; Linux.

## Capabilities

### New Capabilities

- `glb-export`: the library and the program that make a GLB from a city file and its terrain, what
  the GLB holds, and its equality with the map it was made from.

### Modified Capabilities

- `viewer`: opens a GLB; draws a map as it is on request.
- `project-name`: the names of the new crate, its program and its archive.

## Impact

- **Size.** A GLB is much larger than the files it is made from, 12 to 24 times for a city: it holds
  every triangle.

  | Area | City and terrain file | GLB on terrain | gzipped | City file | GLB flat | gzipped |
  |---|---:|---:|---:|---:|---:|---:|
  | Tokyo | 8.0 MB | 178.0 MB | 100.3 MB | 6.0 MB | 95.7 MB | 41.3 MB |
  | Osaka | 7.9 MB | 169.5 MB | 87.9 MB | 6.5 MB | 108.4 MB | 45.5 MB |
  | Bangkok | 5.9 MB | 139.2 MB | 78.7 MB | 4.6 MB | 71.4 MB | 30.7 MB |
  | Boston | 5.4 MB | 106.2 MB | 64.4 MB | 3.6 MB | 44.5 MB | 20.3 MB |
  | Kamikochi | 4.3 MB | 15.0 MB | 9.4 MB | 0.4 MB | 1.4 MB | 0.8 MB |

  The finished export, measured on this machine on joined files of 10 x 10 km. The bake writes no GLB by
  itself, so nothing is added to a set.
- **Code:** a new crate `glb/` with its own lock file, which depends on the reader; `viewer/`
  (opening a GLB, the vendored loader of three.js 0.187.0, 171 KB in three files, MIT, `&asis=1`, the
  comparing tool); a script's staging; tests.
- **Dependencies:** none that the reader does not bring already. No version changes.
- **Documents:** a new `docs/glb.md` and `glb/README.md`; `README.md`, `docs/ARCHITECTURE.md`,
  `docs/packages.md`, `docs/viewer.md`, `docs/testing.md`, `docs/native.md`, `docs/interim-release.md`,
  `DATA-LICENSE.md`, `licences.toml`, `THIRD-PARTY-NOTICES.md`.
- The names are those after the project's renaming to TerraBake; this change is to follow it.
