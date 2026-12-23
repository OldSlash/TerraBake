# Acceptance

Measured on this machine: Windows 11, 24 threads, 32 GB; the release build.

## The reference (1.2)

The final bakes of change 74, copied and not baked again: the code of `native/` and the crates is that
of `main`. Kamikochi baked once more with the program of before gave the same 300 tile files byte for
byte.

| | Areas | Files |
|---|---|---|
| point mode, with ids, terrain and joined files | the five test areas, 100 tiles each | 2060 |
| grid mode, city tiles and joined files | the five test areas, 121 tiles each | 1232 |
| grid mode, with terrain and joined file | Bangkok, 121 tiles | 374 |
| grid mode, with terrain and joined files | the three small shapes in strips 135 and 139, 19 tiles | 83 |

In grid mode only Bangkok's kept terrain fetch reaches the tiles of the strips; the shapes stand in for
the other four areas.

## The code (2.1 to 2.4)

| Check | Result |
|---|---|
| workspace, reader and client built with `--locked` | exit 0 |
| names and versions in the three lock files, before and after | the same 233, 388 and 86; only the project's own crates have other names |
| `client/Cargo.lock` | also lists `arrow-select` among the baker's dependencies, which change 74 left out: the client would not have built with `--locked`; the crate and its version were in the file already |
| tests of the C interfaces (4 of the baker's workspace, 3 of the reader) | pass |
| `ManagedSmoke`, `ManagedWorkflow`, `GameReaderSmoke`, `DomainReload`, compiled with the wrappers of the staged packages | exit 0, each with its line of success |
| `TerraBake.exe --self-test`, unpacked from its archive, started from another folder with only Windows on the path | exit 0, origin `https://terrabake.localhost`, no process left |
| the browser module `terrabake.wasm`, built once | 11 064 540 bytes, 2 678 870 with gzip; no old name in it |
| files that changed by more than names and the order names bring | 10 of 160 text files outside the fixtures: the fixture of 2.5 with its tests, the launcher's place (2.6), the opening of the readme, `client/Cargo.lock` |

Pictures looked at, with the pages' own server:

| Page | Seen |
|---|---|
| the page of maps | "TerraBake" in the bar and as the title, 8 previews drawn, no old name in the page |
| Tokyo joined, on its terrain | the whole map with its water, parks and buildings, the controls below |
| Tokyo, view `palace-moats` | moats, palace grounds and the towers east of them as in the accepted view |
| the bake panel | "TerraBake" in the bar, the world map with its places, the form |

The browser keeps one database, `terrabake`, and no key under an old name. The other named views were not
taken: nothing that draws has changed.

## Fixtures (2.5)

136 recorded files changed: 47 JSON, 28 dumps, 61 Parquet.

| What differs | Places |
|---|---|
| SHA-256 | 1049 |
| the name | 83 |
| numbers, all of them sizes in bytes | 413 |
| anything else | 0 |

Every Parquet fixture is one byte longer, and its bytes up to the header are the same.
`former_tool.city.parquet` has the bytes of the file of the buildings as it was committed before the
change; the reader library and the viewer's reader give its rows and its header.

## The archives (2.6)

Made by the commands of "The release archives" in `docs/native.md`, taken from the document. The search
goes over the names and the bytes of every file, in ASCII and UTF-16, and the texts for the prefixes.

| Archive | Files | Bytes | Old names found, built in a folder called TerraBake | Built in the project's folder |
|---|---|---|---|---|
| `terrabake-Windows-x64.zip` | 521 | 33 843 785 | 0 | 8 |
| `terrabake-reader-Windows-x64.zip` | 118 | 2 250 224 | 0 | 0 |
| `desktop/TerraBake-Windows-x64.zip` | 595 | 38 169 285 | 0 | 73 |

The compiler writes the path of the source files into the programs, and the project's folder still has
its old name: all 81 places are that path. So the archives were made a second time with the repository
reached through a folder link called `TerraBake`, taken away afterwards. Archives made before the owner
renames the folder hold its old path.

`TerraBake-Windows-x64.zip` and `terrabake-Windows-x64.zip` are one name on Windows, as `TerraBake.exe`
and `terrabake.exe` are. So the launcher is built as `launcher.exe` and named when it is staged, and the
desktop archive lies in a folder of its own. Whoever downloads both archives into one folder is asked to
replace one by the other; `docs/interim-release.md` says to keep them apart.

The kept base map's manifest names the tool that fetched it, the old one, and the desktop archive holds
it; the archive was made from a base map that `terrabake fetch-basemap` fetched.

## The words (3.1 to 3.4)

| Check | Result |
|---|---|
| commands of `README.md`, 10 of installing, building and use and 6 checks | exit 0; the server answered 200 for the page and both files of Tokyo |
| `openspec validate --all --strict` | 47 pass and 3 fail, before and after the same: `overture-fetch`, `tile-bake` and `viewer`, for requirements over 500 characters |
| changes 76 to 79 | hold no old name |
| the search for old names, on the tracked files and on those this change adds | passes |
| the same with an old name put into `docs/world.md` | fails and names `docs/world.md:216` |

`fetch tokyo` and what follows ran in a folder laid out as the repository, since it takes the newest
release and the bakes of this change need the kept one.

## The maps of `data/baked/` (4.1)

| Maps | What was done |
|---|---|
| the five test areas, the strips of the three shapes | baked under the new name (the files of 4.2) |
| Kobe, Ala-Kol, Lisbon, London, Providence, Oita, 10 000 km² of Bangkok | baked again from their kept fetches, as they lay |
| 13 others, which no area file of the two folders names | copied back as they were |

The old files lie whole in `data/baked-before/75-rename-terrabake/`. 92 pages were opened in the viewer:
every joined file, set and strip, flat and on its terrain.

| Result | Pages |
|---|---|
| ready at the first opening | 87 |
| three pages of Ala-Kol, among the first of four tabs opened at once | not ready in 120 s; opened alone, ready in under 2 s, from the old folder too |
| strip 135, flat and on terrain | "no tile within the window", from the old folder too: its two shapes lie apart; ready with `&window=100000` |

Maps baked under the old name open, and the page says nothing in the console but for files it looks for
that never existed: the terrain of Bay Coast and Da Nang, the `set.json` of Yerevan. The sets of Lisbon, London, Providence and the
10 000 km² of Bangkok had no `set.json` and did not open as sets before; now they do.

## Only the name differs (4.2)

The canonical dumps of 1908 pairs of files, the line `tool.name` left out: no difference. Each file is
one byte longer.

| Area | Mode | City and terrain files | Bytes before | Added | Percent |
|---|---|---|---|---|---|
| Bangkok | point | 202 | 14 194 097 | 202 | 0.0014 |
| Boston | point | 202 | 13 197 264 | 202 | 0.0015 |
| Kamikochi | point | 202 | 10 079 152 | 202 | 0.0020 |
| Osaka | point | 202 | 18 493 291 | 202 | 0.0011 |
| Tokyo | point | 202 | 18 906 361 | 202 | 0.0011 |
| Bangkok | grid, no terrain | 122 | 13 259 094 | 122 | 0.0009 |
| Boston | grid, no terrain | 122 | 10 830 030 | 122 | 0.0011 |
| Kamikochi | grid, no terrain | 122 | 2 043 949 | 122 | 0.0060 |
| Osaka | grid, no terrain | 122 | 18 162 774 | 122 | 0.0007 |
| Tokyo | grid, no terrain | 122 | 17 209 934 | 122 | 0.0007 |
| Bangkok | grid, with terrain | 244 | 16 642 633 | 244 | 0.0015 |
| the three shapes | grid, with terrain | 44 | 3 264 072 | 44 | 0.0013 |

The 1841 files beside them:

| Files | Number | Difference |
|---|---|---|
| source tables, identifiers | 1750 | none |
| notices | 38 | the name |
| `set.json` | 8 | the name, sizes and hashes; the index of a grid without terrain names no tool and is the same |
| reports, without the run's own figures | 45 | the name, sizes and hashes |

## The checks (5.1)

| Check | Result |
|---|---|
| `cargo fmt --check` | exit 0 |
| `cargo clippy` | exit 0 |
| `cargo test --workspace` and the reader's tests | exit 0, 163 tests |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 643 tests |
| `node --test` of the two tests of the native program | exit 0, 2 tests |
| `node --test native/tests/browser.test.mjs` | exit 0, 8 tests |

`target\release\citybake.exe`, `citybake-dev.exe` and the libraries of before still lie there; the two
programs start.

## Not tested (5.2)

- The libraries inside a game engine (Unity): only the C# programs under .NET Framework 4 ran.
- Trade mark registers were not searched, and whether the name is still free on the package registries
  was not looked up again.
- Linux (postponed by the project's rules).
- The desktop client's window on the screen: only its hidden check ran.
- Terrain in grid mode for Tokyo, Osaka, Kamikochi and Boston as whole areas.
- The module in a browser: its test runs under Node.
