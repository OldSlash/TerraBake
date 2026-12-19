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
beside it. The baker's geometry runs on the crates `geo` and `i_overlay`, under MIT or
Apache-2.0, listed there with the other crates. The Windows package also includes the
shared DuckDB 2.0.1 library from the [official release](https://github.com/duckdb/duckdb/releases/tag/v2.0.1)
and its MIT licence in `licenses/DUCKDB-LICENSE.txt`. Apache Arrow C++ and
Parquet 26.0.1 come from the PyArrow 26.0.1 Windows wheel. Their Apache licence,
bundled third-party terms and notices are in `licenses/arrow/LICENSE.txt`
and `licenses/arrow/NOTICE.txt`. The versioned Microsoft runtime libraries
come from the same wheel. Only these library files are taken from the wheel; nothing
else of it is extracted, linked or loaded. No component of a package is offered only
under a copyleft licence.

## Library files beside the crates

| Inside | Component | Licence |
|---|---|---|
| native baker (`citybake.exe`, `citybake_native.dll`) | Apache Arrow C++ and Parquet 26.0.1 | Apache-2.0 |
| native baker | third-party code of Apache Arrow C++ | Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, BSL-1.0, Zlib, CC0-1.0, PSF-2.0, OpenSSL and SSLeay, public domain; listed in `licenses/arrow/LICENSE.txt` |
| native baker | DuckDB 2.0.1 | MIT |
| native baker | third-party code compiled into DuckDB | not listed in the release archive; DuckDB's source tree lists it |
| native baker | Microsoft Visual C++ runtime | Microsoft's redistributable terms |

## Viewer libraries

Copied into `viewer/vendor/`, each folder with the library's own licence file and a
`source.json` naming its version, source and integrity hash.

| Library | Version | Licence | Used for |
|---|---|---|---|
| hyparquet | 1.33.1 | MIT | reading the city file (Parquet) in the browser and under Node |
| fzstd | 0.1.1 | MIT | zstd pages of the city file |
| three | 0.187.0 | MIT | drawing the city in the browser, and its map controls |
