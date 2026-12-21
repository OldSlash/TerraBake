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
and its MIT licence in `licenses/DUCKDB-LICENSE.txt`. The third-party code compiled into
that library was read in DuckDB's source at tag `v2.0.1`: the `third_party/` folders the core
builds, the code of the five extensions the Windows release links in (`core_functions`,
`parquet`, `json`, `icu`, `autocomplete`), and the code of the core that carries its own
notice. Each component is listed below; its licence text, fetched at that tag and checked by
SHA-256, is in `licenses/duckdb/<folder>/`. Apache Arrow C++ and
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
| `duckdb.dll` | Brotli, fast_float, {fmt}, FSST, cpp-httplib, HyperLogLog (Art.sy), jaro_winkler, miniz, PCG (offered under Apache-2.0 or MIT), skiplist, utf8proc, vergesort, yyjson, ALP, ALP-RD, merge sort tree (salesforce.com), robin-hood-hashing's hash | MIT; keep each notice with every copy |
| `duckdb.dll` | LZ4, moodycamel ConcurrentQueue (offered under BSD or BSL-1.0) | BSD-2-Clause; a binary copy reproduces the notice, the conditions and the disclaimer |
| `duckdb.dll` | RE2, Snappy, Zstandard (offered under BSD or GPLv2), the Redis code of HyperLogLog | BSD-3-Clause; as BSD-2-Clause, and the holders' names do not promote the product |
| `duckdb.dll` | Mbed TLS 3.6.7 (offered under Apache-2.0 or GPL-2.0-or-later), FastPFor, Apache Parquet format types, Apache Thrift, t-digest, nanoarrow and ADBC of Apache Arrow | Apache-2.0; the licence and the NOTICE texts (t-digest's `NOTICES`, `licenses/arrow/NOTICE.txt`) go with every copy |
| `duckdb.dll` | pdqsort | Zlib; no duty for a binary |
| `duckdb.dll` | ska_sort | BSL-1.0; no duty for a binary |
| `duckdb.dll` | Unicode data of the `icu` extension (CLDR 48, UCD 17.0.0, time zone dataset) and of utf8proc | Unicode-3.0; the Unicode notice goes with every copy |
| `duckdb.dll` | MD5 (Colin Plumb), IANA time zone data | public domain |
| native baker | Microsoft Visual C++ runtime (`msvcp140-<hash>.dll`, `msvcp140_atomic_wait-<hash>.dll`) | Microsoft's terms (Visual Studio Community 2022 licence, section 4; the [Distributable List](https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution), read 21 December 2026): the unmodified files only. `msvcp140-<hash>.dll` is Microsoft-signed and only renamed; `msvcp140_atomic_wait-<hash>.dll` is not covered, since the PyArrow package's build rewrote its import table (unsigned, it imports `msvcp140-<hash>.dll`). Both leave the packages with Arrow C++ in the next change |

## Viewer libraries

Copied into `viewer/vendor/`, each folder with the library's own licence file and a
`source.json` naming its version, source and integrity hash.

| Library | Version | Licence | Used for |
|---|---|---|---|
| hyparquet | 1.33.1 | MIT | reading the city file (Parquet) in the browser and under Node |
| fzstd | 0.1.1 | MIT | zstd pages of the city file |
| three | 0.187.0 | MIT | drawing the city in the browser, and its map controls |
