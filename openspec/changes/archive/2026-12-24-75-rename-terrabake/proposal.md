# Proposal

## Why

The project goes by several names: 3DMap in its readme and architecture ("a working name"),
WorldMaps on the desktop client, the viewer, the repository and the C# code, `citybake` for the
program and the baker, `worldmaps-reader` for the reader. None of them says what it is, and
`citybake` promises cities while the project bakes mountains as well. The owner chose one name:
**TerraBake**, with the line *real-world map data baked into compact 3D files for games*.

The change is cheapest before the first public release, while no one outside builds on the names.
On 2026-12-22 the name was free on crates.io, npm and PyPI and no repository on GitHub had it.
Trade mark registers were not searched.

## What Changes

- **BREAKING** One name in the code, the programs, the packages and the documents:

  | Now | Then |
  |---|---|
  | 3DMap, WorldMaps (in text, titles and the viewer's bar) | TerraBake |
  | `citybake`, `citybake-dev` (programs) | `terrabake`, `terrabake-dev` |
  | `citybake-native`, `citybake-devkit`, `worldmaps-reader`, `worldmaps-client` (crates) | `terrabake-native`, `terrabake-devkit`, `terrabake-reader`, `terrabake-client` |
  | `citybake_native.dll`, `citybake.h`, `cb_…` | `terrabake_native.dll`, `terrabake.h`, `tb_…` |
  | `worldmaps_reader.dll`, `worldmaps_reader.h`, `wm_…` | `terrabake_reader.dll`, `terrabake_reader.h`, `tbr_…` |
  | C# `WorldMaps.CityBake`, `WorldMaps.MapReader` | `TerraBake.Baker`, `TerraBake.MapReader` |
  | `WorldMaps.exe` and the three `…-Windows-x64.zip` archives | `TerraBake.exe`, `TerraBake-Windows-x64.zip`, `terrabake-Windows-x64.zip`, `terrabake-reader-Windows-x64.zip` |
  | `CITYBAKE_…` and `CITYMAP_BROWSER` (environment) | `TERRABAKE_…` |

- **BREAKING** Baked files name their tool `terrabake`. Nothing else in them changes, and files
  baked before stay readable.
- A test that fails when an old name comes back.

Out of scope: the names of the **formats** (`citymap`, `cityterrain`, `.city.parquet`,
`.terrain.parquet`, `citymap-dump`, `citymap-v0`), which every reader looks for; a version; the
icon; finished changes in the archive and the reports, which keep the names of their time; renaming
the repository on GitHub and the project's folder, which are the owner's steps after the merge.

## Capabilities

### New Capabilities

- `project-name`: the one name of the project, where it stands, and what keeps its old name.

### Modified Capabilities

None by delta: requirements that name a program, a file or an archive are brought to the new name
in place, with no change of what they ask (see design.md).

## Impact

- 288 tracked files hold an old name: all four crates and their lock files, the C and C#
  interfaces, the scripts in `tools/`, the viewer, the settings files' comments, the documents, 21
  main specs, and the fixtures of `testdata/`, which are recorded again.
- **Baked files:** one byte more in the header of each city and terrain file. A tile set of a test
  area holds 200 of them, so 200 bytes on 5.9 to 12.0 MB, at most 0.0034 %; 2 bytes for the two
  joined files. The places were counted in the baked sets of Tokyo, Osaka, Bangkok, Boston and
  Kamikochi on this machine; the sizes after are computed.
- **Bakes kept from before** are moved aside and the areas baked again, because a grid tile that
  differs from the one it replaces stops a bake.
- A program that reads the baked files by their format needs no change. One that starts `citybake`
  or loads a library of the project has to take the new names.
- The viewer forgets the look last chosen and its kept pictures once, since their keys carry the
  old name.
