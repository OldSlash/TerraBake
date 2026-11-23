# Third-party notices

The project depends on the packages below. Their licences were read from the installed
wheels on 2026-11-23 (Windows, Python 3.14.4); `licences.toml` holds the same list in the
form the licence test reads. Each package ships its full licence text in its
`*.dist-info/licenses/` folder.

## Runtime packages

| Package | Version | Licence |
|---|---|---|
| numpy | 2.5.5 | BSD-3-Clause, with parts under 0BSD, MIT, Zlib and CC0-1.0 |
| shapely | 2.2.0 | BSD-3-Clause |
| geographiclib | 2.1 | MIT |
| zstandard | 0.25.0 | BSD-3-Clause |
| pyarrow | 26.0.1 | Apache-2.0 |
| duckdb | 2.0.1 | MIT |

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
| numpy | parts of NumPy's own source | 0BSD, MIT, Zlib, CC0-1.0 |
| numpy | OpenBLAS 0.3.34 and LAPACK | BSD-3-Clause; LAPACK BSD-3-Clause-Open-MPI |
| numpy | GCC runtime library, inside the OpenBLAS DLL | GPL-3.0-or-later WITH GCC-exception-3.1 |
| numpy, shapely, pyarrow | Microsoft Visual C++ runtime (Windows wheels) | Microsoft's redistributable terms |
| pyarrow | third-party code of Apache Arrow C++ | Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, BSL-1.0, Zlib, CC0-1.0, PSF-2.0, OpenSSL and SSLeay, public domain; listed in the wheel's `LICENSE.txt` |
| duckdb | third-party code compiled into DuckDB | not listed in the wheel; DuckDB's source tree lists it |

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


## Viewer libraries

Copied into `viewer/vendor/`, each folder with the library's own licence file and a
`source.json` naming its version, source and integrity hash.

| Library | Version | Licence | Used for |
|---|---|---|---|
| hyparquet | 1.33.1 | MIT | reading the city file (Parquet) in the browser and under Node |
| fzstd | 0.1.1 | MIT | zstd pages of the city file |
| three | 0.187.0 | MIT | drawing the city in the browser, and its map controls |
