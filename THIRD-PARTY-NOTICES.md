# Third-party notices

The project is built from Rust crates and a few native libraries. `licences.toml` holds the
allowed licences and the library files the package holds beside the crates; a test of
`devkit` checks the licence of every crate the Windows builds of the baker, the reader and the
GLB export and the browser build of the baker use at run time against it, and the staging script
applies the same list to every package it stages.

## Native package

The Rust build locks dependencies in `Cargo.lock` (and `reader/Cargo.lock`,
`client/Cargo.lock` and `glb/Cargo.lock` for the reader, the desktop client and the GLB
export). The Windows staging script writes their versions, licence expressions and repository
links to `licenses/crates.json` and copies their available licence and notice files beside it.
The baker's geometry runs on the crates `geo` and `i_overlay`, under MIT or Apache-2.0, listed
there with the other crates. The Windows package also includes the shared DuckDB 2.0.1 library
from the [official release](https://github.com/duckdb/duckdb/releases/tag/v2.0.1)
and its MIT licence in `licenses/DUCKDB-LICENSE.txt`. The third-party code compiled into
that library was read in DuckDB's source at tag `v2.0.1`: the `third_party/` folders the core
builds, the code of the five extensions the Windows release links in (`core_functions`,
`parquet`, `json`, `icu`, `autocomplete`), and the code of the core that carries its own
notice. Each component is listed below; its licence text, fetched at that tag and checked by
SHA-256, is in `licenses/duckdb/<folder>/`. The baker writes Parquet with the `parquet` crate,
listed with the other crates. The Rust code links the C runtime statically, so no package
holds a Microsoft runtime library. No component of a package is offered only under a
copyleft licence.

## Browser package

The modules `terrabake.wasm` and `terrabake-threads.wasm`
([docs/browser-bake.md](docs/browser-bake.md)) are built from the same `Cargo.lock` and the same
sources, one without and one with threads; they hold no DuckDB. `tools/build-browser.ps1` stages
beside them `licenses/crates.json` and the licence files of their crates, and the texts of the two
libraries compiled into them beside these: Zstandard in `licenses/zstd/` and wasi-libc, the C
library of Rust's targets `wasm32-wasip1` and `wasm32-wasip1-threads`, in `licenses/wasi-libc/`.
The compiler that built Zstandard, Zig, leaves nothing of its own in a module.

## Library files beside the crates

| Inside | Component | Licence |
|---|---|---|
| native baker | DuckDB 2.0.1 | MIT |
| `duckdb.dll` | Brotli, fast_float, {fmt}, FSST, cpp-httplib, HyperLogLog (Art.sy), jaro_winkler, miniz, PCG (offered under Apache-2.0 or MIT), skiplist, utf8proc, vergesort, yyjson, ALP, ALP-RD, merge sort tree (salesforce.com), robin-hood-hashing's hash | MIT; keep each notice with every copy |
| `duckdb.dll` | LZ4, moodycamel ConcurrentQueue (offered under BSD or BSL-1.0) | BSD-2-Clause; a binary copy reproduces the notice, the conditions and the disclaimer |
| `duckdb.dll` | RE2, Snappy, Zstandard (offered under BSD or GPLv2), the Redis code of HyperLogLog | BSD-3-Clause; as BSD-2-Clause, and the holders' names do not promote the product |
| `duckdb.dll` | Mbed TLS 3.6.7 (offered under Apache-2.0 or GPL-2.0-or-later), FastPFor, Apache Parquet format types, Apache Thrift, t-digest, nanoarrow and ADBC of Apache Arrow | Apache-2.0; the licence and the NOTICE texts (t-digest's `NOTICES`, Apache Arrow's `NOTICE.txt` in `licenses/parquet-<version>/`) go with every copy |
| `duckdb.dll` | pdqsort | Zlib; no duty for a binary |
| `duckdb.dll` | ska_sort | BSL-1.0; no duty for a binary |
| `duckdb.dll` | Unicode data of the `icu` extension (CLDR 48, UCD 17.0.0, time zone dataset) and of utf8proc | Unicode-3.0; the Unicode notice goes with every copy |
| `duckdb.dll` | MD5 (Colin Plumb), IANA time zone data | public domain |
| both modules | Zstandard 1.6.0 (offered under BSD or GPLv2) | BSD-3-Clause; as above |
| both modules | wasi-libc (offered under Apache-2.0 with the LLVM exception, Apache-2.0 or MIT), musl | MIT; keep each notice with every copy |
| both modules | cloudlibc in wasi-libc | BSD-2-Clause; a binary copy reproduces the notice, the conditions and the disclaimer |
| both modules | dlmalloc in wasi-libc | CC0-1.0; no duty |

## Viewer libraries

Copied into `viewer/vendor/`, each folder with the library's own licence file and a
`source.json` naming its version, source and integrity hash.

| Library | Version | Licence | Used for |
|---|---|---|---|
| hyparquet | 1.33.1 | MIT | reading the city file (Parquet) in the browser and under Node |
| fzstd | 0.1.1 | MIT | zstd pages of the city file |
| three | 0.187.0 | MIT | drawing the city in the browser, its map controls, and opening a GLB |
| earcut, inside three | 3.0.2 | ISC (`viewer/vendor/three/LICENSE-earcut`) | dividing polygons into triangles |
