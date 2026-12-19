# Third-party notices

The project is built from Rust crates and a few native libraries. `licences.toml` holds the
allowed licences and the library files the package holds beside the crates; a test of
`devkit` checks the licence of every crate the Windows builds of the baker and the reader
use at run time against it, and the staging script applies the same list to every package
it stages.

## Native package

The Rust build locks dependencies in `Cargo.lock` (and `reader/Cargo.lock`,
`client/Cargo.lock` for the reader and the desktop client). The Windows staging script
writes their versions, licence expressions and repository links to
`licenses/crates.json` and copies their available licence and notice files
beside it. The two replaceable GEOS DLLs come from the Shapely 2.2.0 wheel. Their
licence is included as `licenses/LICENSE_GEOS`. The Windows package also includes the
shared DuckDB 2.0.1 library from the [official release](https://github.com/duckdb/duckdb/releases/tag/v2.0.1)
and its MIT licence in `licenses/DUCKDB-LICENSE.txt`. Apache Arrow C++ and
Parquet 26.0.1 come from the PyArrow 26.0.1 Windows wheel. Their Apache licence,
bundled third-party terms and notices are in `licenses/arrow/LICENSE.txt`
and `licenses/arrow/NOTICE.txt`. The versioned Microsoft runtime libraries
come from the Shapely and PyArrow wheels. Only these library files are taken from the
wheels; nothing else of them is extracted, linked or loaded.

## Library files beside the crates

| Inside | Component | Licence |
|---|---|---|
| native baker (`citybake.exe`, `citybake_native.dll`) | GEOS 3.14.1 | LGPL-2.1 |
| native baker | Apache Arrow C++ and Parquet 26.0.1 | Apache-2.0 |
| native baker | third-party code of Apache Arrow C++ | Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, BSL-1.0, Zlib, CC0-1.0, PSF-2.0, OpenSSL and SSLeay, public domain; listed in `licenses/arrow/LICENSE.txt` |
| native baker | DuckDB 2.0.1 | MIT |
| native baker | third-party code compiled into DuckDB | not listed in the release archive; DuckDB's source tree lists it |
| native baker | Microsoft Visual C++ runtime | Microsoft's redistributable terms |

## GEOS: what is owed when it is handed on

GEOS (https://libgeos.org) is under the GNU Lesser General Public License 2.1. The native
baker (`citybake.exe` and `citybake_native.dll`) calls GEOS 3.14.1 through its C interface,
as separate library files taken unchanged from the Shapely 2.2.0 wheel (`geos-*.dll` and
`geos_c-*.dll` beside the executable). Running the tool from its checkout hands nothing on.
Whenever GEOS goes out with the tool, for example inside a game or an installer:

1. the LGPL-2.1 text goes with it (the package holds it as `licenses/LICENSE_GEOS`);
2. the GEOS version (3.14.1) and the place of its source (https://libgeos.org) are named,
   as this file names them;
3. GEOS stays a separate library file that the receiver can replace with their own build;
4. the terms given to the receiver allow changing the work for their own use and reverse
   engineering to debug such changes.

The reader (`worldmaps_reader.dll`) holds no GEOS, and neither does a game that holds the
reader alone; the reader's package is refused when a GEOS file is found in it.

## Viewer libraries

Copied into `viewer/vendor/`, each folder with the library's own licence file and a
`source.json` naming its version, source and integrity hash.

| Library | Version | Licence | Used for |
|---|---|---|---|
| hyparquet | 1.33.1 | MIT | reading the city file (Parquet) in the browser and under Node |
| fzstd | 0.1.1 | MIT | zstd pages of the city file |
| three | 0.187.0 | MIT | drawing the city in the browser, and its map controls |
