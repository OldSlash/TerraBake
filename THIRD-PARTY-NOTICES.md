# Third-party notices

The project depends on the packages below. Their licences were read from the installed
wheels on 2026-11-23 (Windows, Python 3.14.4), Pillow's on 2026-11-24; `licences.toml`
holds the same list in the
form the licence test reads. Each package ships its full licence text in its
`*.dist-info/licenses/` folder.

## Native package

The Rust build locks dependencies in `Cargo.lock`. The Windows staging script
writes their versions, licence expressions and repository links to
`licenses/crates.json` and copies their available licence and notice files
beside it. The two replaceable GEOS DLLs come from the Shapely wheel. Their
licence is included as `licenses/LICENSE_GEOS`. The Windows package also includes the
shared DuckDB 2.0.1 library from the [official release](https://github.com/duckdb/duckdb/releases/tag/v2.0.1)
and its MIT licence in `licenses/DUCKDB-LICENSE.txt`. Apache Arrow C++ and
Parquet 26.0.1 come from the PyArrow Windows archive. Their Apache licence,
bundled third-party terms and notices are in `licenses/arrow/LICENSE.txt`
and `licenses/arrow/NOTICE.txt`. The versioned Microsoft runtime libraries
come from the Shapely and PyArrow archives.

## Runtime packages

| Package | Version | Licence |
|---|---|---|
| numpy | 2.5.5 | BSD-3-Clause, with parts under 0BSD, MIT, Zlib and CC0-1.0 |
| shapely | 2.2.0 | BSD-3-Clause |
| geographiclib | 2.1 | MIT |
| zstandard | 0.25.0 | BSD-3-Clause |
| pyarrow | 26.0.1 | Apache-2.0 |
| duckdb | 2.0.1 | MIT |
| pillow | 13.0.0 | MIT-CMU (read 2026-11-24); decodes the elevation tiles of the terrain bake |

## Development tools

Used for tests, lint, format and type checks; never handed on with the tool.

| Package | Version | Licence |
|---|---|---|
| pytest | 9.2.0 | MIT |
| ruff | 0.17.6 | MIT |
| pyright (npm) | 1.1.414 | MIT |
| colorama | 0.4.6 | BSD-3-Clause |
| iniconfig | 2.3.1 | MIT |
| packaging | 26.3 | Apache-2.0 OR BSD-2-Clause |
| pluggy | 1.7.0 | MIT |
| pygments | 2.21.0 | BSD-2-Clause |

pip, the installer that comes with Python, is not a dependency. It vendors `certifi`,
under MPL-2.0; pip is never imported by the project and never handed on.

## Components bundled inside the packages

| Inside | Component | Licence |
|---|---|---|
| shapely | GEOS 3.14.1 | LGPL-2.1 |
| native baker (`citybake-rs.exe`, `citybake_native.dll`) | GEOS 3.14.1, the same library files | LGPL-2.1 |
| numpy | parts of NumPy's own source | 0BSD, MIT, Zlib, CC0-1.0 |
| numpy | OpenBLAS 0.3.34 and LAPACK | BSD-3-Clause; LAPACK BSD-3-Clause-Open-MPI |
| numpy | GCC runtime library, inside the OpenBLAS DLL | GPL-3.0-or-later WITH GCC-exception-3.1 |
| numpy, shapely, pyarrow | Microsoft Visual C++ runtime (Windows wheels) | Microsoft's redistributable terms |
| pyarrow | third-party code of Apache Arrow C++ | Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, BSL-1.0, Zlib, CC0-1.0, PSF-2.0, OpenSSL and SSLeay, public domain; listed in the wheel's `LICENSE.txt` |
| duckdb | third-party code compiled into DuckDB | not listed in the wheel; DuckDB's source tree lists it |
| pillow | brotli 1.2.0 | MIT |
| pillow | FreeType 2.14.3 | FreeType License (taken from its dual FTL or GPL-2.0-or-later offer) |
| pillow | HarfBuzz 14.5.0 | Old MIT |
| pillow | Little CMS 2.19.1 | MIT |
| pillow | libavif 1.4.2 | BSD-2-Clause, with parts under the IJG licence and Apache-2.0 |
| pillow | libjpeg-turbo 3.2.0 | IJG, BSD-3-Clause and Zlib |
| pillow | libpng 1.6.58 | PNG Reference Library License version 2 |
| pillow | libwebp 1.6.0 | BSD-3-Clause |
| pillow | OpenJPEG 2.5.4 | BSD-2-Clause |
| pillow | LibTIFF 4.7.2 | LibTIFF licence |
| pillow | liblzma of XZ Utils 5.8.4 | 0BSD |
| pillow | zlib-ng 2.3.3 | Zlib |

Pillow's wheel holds every one of these texts in `pillow-*.dist-info/licenses/LICENSE`.
Whenever Pillow goes out with the tool, its documentation also states that portions of the
software are copyright The FreeType Project (www.freetype.org) and that the software is
based in part on the work of the Independent JPEG Group, as the FreeType and IJG licences
ask.

The GCC runtime library exception lets the runtime be combined with code under any
licence, so it places no duty on the code that uses it.

## GEOS: what is owed when it is handed on

GEOS (https://libgeos.org) is under the GNU Lesser General Public License 2.1. It comes
inside the Shapely wheel as a separate library file (`shapely.libs/geos-*.dll` on
Windows). Running the tool from its checkout hands nothing on. Whenever GEOS goes out with
the tool, for example inside a game or an installer:

1. the LGPL-2.1 text goes with it (the Shapely wheel holds it as
   `shapely-*.dist-info/licenses/LICENSE_GEOS`);
2. the GEOS version (3.14.1 with Shapely 2.2.0) and the place of its source
   (https://libgeos.org) are named;
3. GEOS stays a separate library file that the receiver can replace with their own build;
4. the terms given to the receiver allow changing the work for their own use and reverse
   engineering to debug such changes.

The native baker (`citybake-rs.exe` and `citybake_native.dll`) calls the same GEOS 3.14.1
through its C interface, as the same separate library files taken unchanged from the Shapely
wheel (`geos-*.dll` and `geos_c-*.dll` beside the executable), with the same duties when its
package is handed on: the package holds the LGPL-2.1 text as `licenses/LICENSE_GEOS` and this
file, which names the version and the place of the source, and the receiver can replace the
two files with their own build. The reader (`worldmaps_reader.dll`) holds no GEOS, and
neither does a game that holds the reader alone; the reader's package is refused when a GEOS
file is found in it.


## Viewer libraries

Copied into `viewer/vendor/`, each folder with the library's own licence file and a
`source.json` naming its version, source and integrity hash.

| Library | Version | Licence | Used for |
|---|---|---|---|
| hyparquet | 1.33.1 | MIT | reading the city file (Parquet) in the browser and under Node |
| fzstd | 0.1.1 | MIT | zstd pages of the city file |
| three | 0.187.0 | MIT | drawing the city in the browser, and its map controls |
