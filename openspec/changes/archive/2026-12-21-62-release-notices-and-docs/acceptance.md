# Acceptance

Read on this machine, 21 December 2026, from DuckDB's source at tag `v2.0.1` (the tarball of
the tag, sha256 `1deae9d4917bd069c46c25c6ddbe51a2ef06cc7c12e6a10132af4fa0fb834a14`).

## 2.1 The code inside `duckdb.dll` 2.0.1

The Windows amd64 release (`.github/workflows/Windows.yml`, job `win-release-64`) runs
`make windows_release`, which configures CMake with
`DUCKDB_EXTENSION_CONFIGS=.github/config/bundled_extensions.cmake` on top of
`extension/extension_config.cmake`, and `DUCKDB_CAPABILITIES="httplib;loadable_extensions"`
(`Makefile` lines 484-488). The shared library of the release archive is `src/duckdb.dll`
(`Windows.yml` line 139).

Probe of the fetched `.tools/duckdb/duckdb.dll` through its C API (`data/62/probe.ps1`, output
`data/62/probe-out.txt`), with extension autoinstall and autoload off:

| Query | Result |
|---|---|
| `pragma_version()` | `v2.0.1`, source id `8d78114e90` |
| `PRAGMA platform` | `windows_amd64` |
| `duckdb_extensions()` columns | extension_name, loaded, installed, install_path, description, aliases, extension_version, install_mode, installed_from, signature_key_fingerprint |
| `install_mode = 'STATICALLY_LINKED'` | autocomplete, core_functions, icu, json, parquet (all `v2.0.1`) |
| every other of the 32 rows | `NOT_INSTALLED` (tpch and tpcds included) |

Statically linked extensions and the third-party code they compile:

| Extension | Linked by | Third-party code compiled | Read from |
|---|---|---|---|
| core_functions | `extension/extension_config.cmake` | t-digest (header) | `extension/core_functions/aggregate/holistic/approximate_quantile.cpp` |
| parquet | `extension/extension_config.cmake` | parquet-format types, Thrift, Snappy, LZ4, Brotli | `extension/parquet/CMakeLists.txt` lines 9-88 |
| json | `extension/extension_config.cmake` | yyjson (built by the core) | `extension/json/CMakeLists.txt` |
| icu | `extension/extension_config.cmake` | no ICU library; Unicode data generated from CLDR 48, UCD 17.0.0 and the Unicode time zone dataset (IANA 2026f); zstd | `extension/icu/README.md`, `CMakeLists.txt`, `collation/generated/collation_data.cpp`, `datetime/generated/tz_data.cpp` |
| autocomplete | `.github/config/bundled_extensions.cmake` | none | `extension/autocomplete/CMakeLists.txt` |

Components (licence column: the licence the code is taken under; "compiled" says how the build
was shown to compile it):

| Component | Version | Licence | Read from | Compiled |
|---|---|---|---|---|
| Brotli | 1.1.0 | MIT | `third_party/brotli/LICENSE` | yes, parquet `CMakeLists.txt` |
| moodycamel ConcurrentQueue | not stated | BSD-2-Clause (offered as Simplified BSD or BSL-1.0) | `third_party/concurrentqueue/LICENSE` | yes, header in 5 core files |
| fast_float | not stated | MIT | `third_party/fast_float/LICENSE` | yes, header in 4 core files |
| FastPFor (fastpforlib) | not stated | Apache-2.0 | `third_party/fastpforlib/LICENSE` | yes, top `CMakeLists.txt` `add_third_party(fastpforlib)` |
| {fmt} | 6.1.2 | MIT | `third_party/fmt/LICENSE` | yes, `add_third_party(fmt)` |
| FSST | not stated | MIT | `third_party/fsst/LICENSE` | yes, `add_third_party(fsst)` |
| cpp-httplib | 0.53.1 | MIT | `third_party/httplib/LICENSE` | yes, `src/main/http/CMakeLists.txt` (`ENABLE_BUILTIN_HTTPLIB` on by default, capability `httplib`) |
| HyperLogLog (Art.sy; Redis code) | not stated | MIT and BSD-3-Clause | `third_party/hyperloglog/LICENSE`, header of `hyperloglog.cpp` (lines 1-30) and `sds.cpp` (lines 1-31) | yes, `add_third_party(hyperloglog)` |
| jaro_winkler (RapidFuzz) | not stated | MIT | `third_party/jaro_winkler/LICENSE` | yes, header in 2 core files |
| LZ4 | 1.9.4 | BSD-2-Clause | `third_party/lz4/LICENSE` | yes, parquet `CMakeLists.txt` |
| Mbed TLS | 3.6.7 | Apache-2.0 (offered as Apache-2.0 or GPL-2.0-or-later) | `third_party/mbedtls/LICENSE` | yes, `add_third_party(mbedtls)` |
| miniz | 10.0.3 | MIT | `third_party/miniz/LICENSE` | yes, `add_third_party(miniz)` |
| Apache Parquet format (generated types) | not stated | Apache-2.0 | `third_party/parquet/LICENSE` | yes, parquet `CMakeLists.txt` |
| PCG random | not stated | MIT (offered as Apache-2.0 or MIT) | `third_party/pcg/LICENSE` | yes, header in `src/common/random_engine.cpp` |
| pdqsort | not stated | Zlib | `third_party/pdqsort/LICENSE` | yes, header in `src/common/sort/sorted_run_merger.cpp` |
| RE2 | not stated | BSD-3-Clause | `third_party/re2/LICENSE` | yes, `add_third_party(re2)` |
| ska_sort | not stated | BSL-1.0 | `third_party/ska_sort/LICENSE` | yes, header in `src/common/sort/sorted_run.cpp` |
| skiplist | not stated | MIT | `third_party/skiplist/LICENSE` | yes, `add_third_party(skiplist)` |
| Snappy | 1.2.1 and 1.1.7 both in `snappy-stubs-public.h` | BSD-3-Clause | `third_party/snappy/LICENSE` | yes, parquet `CMakeLists.txt` |
| t-digest | not stated | Apache-2.0, with its NOTICES | `third_party/tdigest/LICENSE`, `NOTICES` | yes, header in core_functions |
| Apache Thrift | not stated | Apache-2.0 | `third_party/thrift/thrift/LICENSE` | yes, parquet `CMakeLists.txt` |
| utf8proc | 2.9.0 | MIT, its Unicode data under the Unicode data licence in the same file | `third_party/utf8proc/LICENSE` | yes, `add_third_party(utf8proc)` |
| vergesort | not stated | MIT | `third_party/vergesort/LICENSE` | yes, header in 2 core files |
| yyjson | 0.9.0 | MIT | `third_party/yyjson/LICENSE` | yes, `add_third_party(yyjson)` |
| Zstandard | 1.5.6 | BSD-3-Clause (source headers offer BSD or GPLv2) | `third_party/zstd/LICENSE` | yes, `add_third_party(zstd)` |
| ALP compression | not stated | MIT | `src/include/duckdb/storage/compression/alp/algorithm/LICENSE` | yes, core source |
| ALP-RD compression | not stated | MIT (same text as ALP) | `src/include/duckdb/storage/compression/alprd/algorithm/LICENSE` | yes, core source |
| merge sort tree (salesforce.com) | not stated | MIT | header of `src/include/duckdb/execution/merge_sort_tree.hpp` (lines 27-48) | yes, core source |
| robin-hood-hashing hash | 3.11.5 (cited) | MIT | `src/common/checksum.cpp`, `src/common/types/hash.cpp` cite the licence at robin-hood-hashing 3.11.5 | yes, core source |
| nanoarrow and ADBC headers (Apache Arrow) | not stated | Apache-2.0 | headers of `src/common/adbc/nanoarrow/*.cpp`, `src/include/duckdb/common/adbc/adbc.h` | yes, core source |
| MD5 (Colin Plumb) | not stated | public domain | header of `src/common/crypto/md5.cpp` | yes, core source |
| Unicode data (CLDR 48, UCD 17.0.0, time zone dataset) | CLDR 48, UCD 17.0.0, IANA 2026f | Unicode-3.0 (IANA data public domain) | generated file headers in `extension/icu/` | yes, icu linked (probe) |

Left out, shown not compiled: jemalloc (top `CMakeLists.txt` adds it only when `OS_NAME` is
`linux`), tpch's dbgen and tpcds (probe: `NOT_INSTALLED`), Catch, IMDB data and the shell's
linenoise (test, benchmark and command-line code, not in `src/duckdb.dll`).

Copyleft check: none of the 32 components is offered only under a copyleft licence; Mbed TLS
and Zstandard, offered also under GPL, are taken under Apache-2.0 and BSD-3-Clause.

## 2.2 Licence texts fetched and staged

| Check | Result |
|---|---|
| `tools/get-native-deps.ps1` with `.tools/duckdb/licenses/` removed | exit 0, 34 files in 31 folders, every SHA-256 matched (second run, after the notice range of `merge_sort_tree` was corrected from lines 27-48 to 27-49) |
| Texts read in DuckDB's source at `v2.0.1` | 28 files from `raw.githubusercontent.com/duckdb/duckdb/v2.0.1/...`; their bytes equal the tag's tarball |
| Notices cut from a source header fetched at the tag | 4: `hyperloglog/NOTICE-hyperloglog.txt` (lines 1-30), `hyperloglog/NOTICE-sds.txt` (1-31), `merge_sort_tree/NOTICE.txt` (27-49), `nanoarrow_adbc/NOTICE.txt` (7-22 of `adbc.h`) |
| Texts read at another project's tag | 2: `robin_hood/LICENSE` (robin-hood-hashing `3.11.5`), `unicode_data/LICENSE` (unicode-org/cldr `release-48`) |
| `tools/package-native.ps1 -Output data/62/citybake` | exit 0; `licenses/duckdb/` holds the same 34 files with the same SHA-256 |
| Component without a text | MD5 (public domain, no duty) |

## 2.3 Entries in `licences.toml` and `THIRD-PARTY-NOTICES.md`

The one entry "third-party code compiled into duckdb.dll" became eight entries, one per
licence, each with its components, duties and folders under `licenses/duckdb/`; the notices'
table got the same eight rows and its paragraph on DuckDB says where the list was read.

| Licence | Components | Allowed list |
|---|---|---|
| MIT | 17 | on it |
| BSD-2-Clause | 2 | on it |
| BSD-3-Clause | 4 (HyperLogLog's Redis code counted with its MIT part) | on it |
| Apache-2.0 | 6 | on it |
| Zlib | 1 | on it |
| BSL-1.0 | 1 | not on it; listed with reason and duties, as Arrow's entry lists it |
| Unicode-3.0 | 1 (Unicode data; utf8proc's data notice in its LICENSE) | not on it; listed with reason and duties |
| public domain | MD5, IANA data | no licence |

| Check | Result |
|---|---|
| `grep -c -F` of the 32 component names of 2.1 in both files | 32 of 32 named in each, 0 missing |

## 3.1 The Microsoft runtime

Read 21 December 2026. Visual Studio here (vswhere): Visual Studio Build Tools 2022 17.14.44
(17.14.37827.9), redistributable folder `VC\Redist\MSVC\14.44.35112\x64\Microsoft.VC143.CRT`.

| Source | Address | What it says |
|---|---|---|
| Licence of the installed product | https://visualstudio.microsoft.com/license-terms/vs2022-ga-diagnosticbuildtools/ (`.docx` linked there) | "licensed as a supplement to Visual Studio Community, Visual Studio Professional, and Visual Studio Enterprise"; "Use of the software requires a valid license to one of the Visual Studio Products"; no Distributable Code section |
| Visual Studio Community 2022 licence, section 4 | https://visualstudio.microsoft.com/license-terms/vs2022-ga-community/ (`.docx` linked there) | "You may copy and distribute the object code form of code listed on the Distributable List located at https://aka.ms/vs/17/redistribution"; requirements: add significant primary functionality, bind distributors and end users to terms that protect it |
| Distributable List, Visual Studio 2022 | https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution (page dated 11 November 2025) | "If you have a validly licensed copy of such software, you may copy and distribute with your program the unmodified form of the files listed below"; under Visual C++ Runtime Files: "any of the files within the following folder and its subfolders ... You may not modify these files. [VisualStudioFolder]\VC\redist" |

The list names the folder, not the two files; the folder of this installation holds
`msvcp140.dll` and `msvcp140_atomic_wait.dll` (14.44.35211.0, both signed by Microsoft).

The package's copies, from the PyArrow 26.0.1 wheel:

| File | Bytes | Version | Signature | Imports |
|---|---|---|---|---|
| `msvcp140-0fa7eb792d3fbcf2233e4ea47e9144b9.dll` | 557416 | 14.44.35229.0 | Valid, Microsoft | Microsoft's own (renamed only) |
| `msvcp140_atomic_wait-aa4e4b3f35a38f595be5cf8631717b66.dll` | 29696 | 14.44.35229.0 | NotSigned | `msvcp140-0fa7eb792d3fbcf2233e4ea47e9144b9.dll` (dumpbin): the import table was rewritten |

Finding: the terms allow only the unmodified form of the files, and only to a holder of a
valid Visual Studio licence for the files of that installation. The PyArrow package's
`msvcp140_atomic_wait` copy is modified (import table rewritten, signature gone), so the
terms do not cover it. The work stopped for the owner, who decided that the project takes
nothing from Python's packages: Arrow C++, Parquet and both runtime copies leave the build in
the next change.

| Check | Result |
|---|---|
| Reason in `licences.toml` | names the Community 2022 licence, section 4, the Distributable List address and the date read; `msvcp140-<hash>.dll` signed and only renamed; `msvcp140_atomic_wait-<hash>.dll` not covered (import table rewritten, unsigned, imports `msvcp140-<hash>.dll`); both leave with Arrow C++ in the next change |
| Row in `THIRD-PARTY-NOTICES.md` | the same, with the list linked |
| `git grep -n -i shapely -- licences.toml THIRD-PARTY-NOTICES.md` | finds nothing |
| Runtime files, component line, scripts | unchanged |

## 4.1 `README.md`

Only "Portable Windows client" and "Native bake and Unity" were rewritten; the top (licences
and the credit line form) is as it was.

| Check | Result |
|---|---|
| Local link targets of `README.md` | 8: `DATA-LICENSE.md`, `LICENSE`, `THIRD-PARTY-NOTICES.md`, `docs/ARCHITECTURE.md`, `docs/game-map-data.md`, `docs/interim-release.md`, `docs/native.md`, `native/START.md` |
| Listed by `git ls-files` | 8 of 8 |
| Under `docs/reports/` | 0 (were 3: `world-studio-decisions.md`, `native-byte-parity.md`, `native-workflows.md`) |

## 4.2 Dated reports

Before: `git grep -n -E '\.py\b|\.venv|src/citybake_cli|PYTHONPATH|citybake-rs' -- docs`
found 42 lines in 10 reports (list in `data/62/reports-grep-before.txt`).

| Report | Lines | What was done |
|---|---:|---|
| `POC-result.md` | 1 | `.\.venv\Scripts\citybake.exe bake --all` became `.\target\release\citybake.exe bake --all` |
| `game-map-data.md` | 5 | three test scripts named in prose became "a test script, since removed"; in the reproduction `citybake-rs.exe` became `citybake.exe` and the five-field comparison script was removed (result kept); the snapshot test's command became a sentence |
| `map-performance.md` | 1 | the profile script's command and its `--fallback` switch were removed; the procedure is told in the past; `WorldMaps.exe --self-test` stays |
| `native-byte-parity.md` | 5 | `tools/compare_bakes.py` became `citybake-dev compare <folder A> <folder B>` (it leaves out the same run figures: step times, total time, memory, placement error); the plan and five-field scripts were removed, their results kept |
| `native-rust-audit.md` | 3 | the links to the Python sources became a few words on what they checked |
| `native-rust-fixes.md` | 2 | the benchmark's name and command were removed; its table stays |
| `native-workflows.md` | 11 | the block keeps `native-env.ps1` and the fetch, now with `dist/citybake/citybake.exe`; the eight script runs became one sentence on what they checked |
| `rust-bake.md` | 12 | `tools/check_seams.py <grid>` became `.\target\release\citybake-dev.exe seams <grid>`; the other script runs became sentences; the other project's reader path became words; the `csc` lines with `native/tests/ManagedSmoke.cs` stay |
| `standalone-decisions.md` | 1 | the Python server's test file named in words |
| `tokyo-startup-optimized.md` | 1 | `citybake-rs serve` became `citybake serve` |

| Check | Result |
|---|---|
| The grep above over `docs` | finds nothing |
| Commands put in, against `citybake --help` | `bake` with `--all`, `--workers`, `--settings`, `--baked-dir`; `bake-terrain`; `fetch` with `--all`, `--data-dir`; `serve`: all listed |
| Commands put in, against `citybake-dev`'s usage | `compare <folder A> <folder B>`, `seams <grid folder>`: both listed |
| Measured facts, dates, comparisons with the earlier baker | unchanged |

## 5.1 Licence test

| Command (after `. .\tools\native-env.ps1`, through `cmd /c`) | Result |
|---|---|
| `cargo test --locked --release -p citybake-devkit --test licences` | exit 0 in 10 s; 2 passed, 0 failed (`copyleft_and_unlicensed_crates_are_caught`, `runtime_crates_have_allowed_licences`); `licences.toml` parses whole |

## 5.2 Not tested

- The desktop package staged with `licenses/duckdb/` (`tools/package-native.ps1 -Desktop`
  runs the same copy step; it is staged in `63-interim-release-check`). Only the baker's
  package was staged, into `data/62/citybake`.
- A legal review of the duties found, of the licence groups and of the reading of
  Microsoft's terms.
- Linux, postponed by the project's rules.
- That DuckDB's release build compiled exactly what its CMake files name: the list was read
  from the build configuration at the tag and the extensions confirmed on the DLL; the
  object code of `duckdb.dll` was not inspected component by component.
- Packages without the PyArrow package's files (Arrow C++, Parquet and the two runtime
  copies): they leave in the next change.
