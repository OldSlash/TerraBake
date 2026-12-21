# Design

## Context

Read on the tree of `feature/python-to-rust` (this machine):

- `tools/get-native-deps.ps1` fetches DuckDB 2.0.1's shared library from its release archive
  and DuckDB's own `LICENSE` from the source at tag `v2.0.1`, each checked by SHA-256;
  `tools/package-native.ps1` copies that licence to `licenses/DUCKDB-LICENSE.txt` of the
  baker's package and, through `-Desktop`, of the desktop package. Nothing else of DuckDB's
  licences is fetched.
- `licences.toml` lists "third-party code compiled into duckdb.dll" with the licence "not
  listed in the release archive"; `THIRD-PARTY-NOTICES.md` repeats it in its table.
- The baker turns off DuckDB's automatic install and load of extensions (`native/db.rs`) and
  records `spatial_extension: false` in every fetch manifest (`native/acquire.rs`): no
  extension is downloaded at run time, so the code to credit is what `duckdb.dll` holds.
- The Microsoft runtime libraries (`msvcp140-<hash>.dll`, `msvcp140_atomic_wait-<hash>.dll`)
  come from the PyArrow 26.0.1 wheel under the names the wheel gives them; the reason in
  `licences.toml` was read in `LICENSE_win32` of the Shapely 2.2.0 wheel.
- `README.md` links `releases/WorldMaps-Windows-x64.zip` (made by
  `tools/package-desktop.ps1` into a folder git ignores) and three reports:
  `world-studio-decisions.md`, `native-byte-parity.md` and `native-workflows.md`, all dated
  12 or 13 December 2026 and measured against the Python baker.
- `git grep` over `docs/reports/*.md` finds 40 lines in nine reports naming `.py` files,
  `.venv`, `src/citybake_cli` or `PYTHONPATH`, and six lines with `citybake-rs`, 42 lines in
  ten reports in all; every `citybake-rs` is in a command or in backticks.
- `devkit/tests/licences.rs` parses `licences.toml` whole and uses its `allowed` list.

## Goals / Non-Goals

**Goals:**

- Every file of the baker's and the desktop packages credited with its licence text inside
  the package.
- No tracked document gives a command that cannot run on the current tree.

**Non-Goals:**

- Rewriting what the dated reports measured.
- Changing where Arrow C++, Parquet or the Microsoft runtime libraries come from.

## Decisions

### The code inside `duckdb.dll`, read from DuckDB's source at the tag

The list is read from DuckDB's source tree at `v2.0.1`: the `third_party/` folders the core
compiles and those of the extensions the Windows release links into the shared library, as
its build configuration names them. It is confirmed on the fetched DLL by the extensions
`duckdb_extensions()` reports as statically linked, queried through a probe kept outside git
under `data/62/`. Where it cannot be shown that a component is left out of the Windows build,
it is listed. Alternative rejected: a link to DuckDB's tree in the notices; MIT and BSD ask
for their notice to go with the binary.

### Texts fetched pinned, as DuckDB's own licence is

Each licence text is fetched from DuckDB's source at `v2.0.1` by `tools/get-native-deps.ps1`,
checked by SHA-256, into `.tools/duckdb/licenses/`, and staged into `licenses/duckdb/`.
Read: the script already fetches `DUCKDB-LICENSE.txt` this way (its lines for DuckDB's
licence). Alternative rejected: committing the texts, which would hold third-party files in
git where every other DuckDB file is fetched and pinned.

### What a licence found decides

A licence on the allowed list is listed. A licence outside it that obliges no opening of code
(as BSL-1.0 or OpenSSL in Arrow's entry) is listed with its reason and its duties. A component
offered under a copyleft licence and a permissive one is taken under the permissive one, and
the entry says so. A component offered only under a copyleft licence stops the change for the
owner.

### The Microsoft runtime from Microsoft's terms

The reason is read from Microsoft's own terms: the distributable code section of the Visual
Studio licence and its list of redistributable files, the page named with the date it was
read, and the lines that name `msvcp140.dll` and `msvcp140_atomic_wait.dll`. Alternative
rejected: keeping the Shapely wheel's file, which the project no longer fetches and a reader
cannot check from the repository.

### Dated reports keep their facts, lose dead references

In the ten reports: a command that runs a file not in git is removed, and replaced where
`citybake`, `citybake-dev` or a tracked script does the same work (`tools/check_seams.py` by
`citybake-dev seams`, `.\.venv\Scripts\citybake.exe bake --all` by
`.\target\release\citybake.exe bake --all`); a name of such a file in prose becomes a few
words on what it did; a command of `citybake-rs` names `citybake`, the same program renamed.
Facts measured at the time stay, the build of 13 December holding GEOS included. Alternatives
rejected: deleting the reports, which hold the only recorded timings of the native baker
against the earlier one; leaving them, which keeps references to what is not in git.

### README points to the current documents

The section on the desktop client says that `tools/package-desktop.ps1` stages the archive,
as `docs/native.md` gives it, and links `native/START.md` and `docs/native.md`; the section
on the native bake links `docs/native.md` and `docs/interim-release.md`. No link of
`README.md` goes to `docs/reports/`; the topic documents keep their links to measurements.

## Risks / Trade-offs

- [DuckDB's tree names more code than the DLL holds] → extra entries cost a few files of text;
  missing ones break a licence, so the list errs on the side of more.
- [A licence asks for more than its text, such as a notice in documentation] → the duty is
  written in the entry and in `THIRD-PARTY-NOTICES.md`.
- [Microsoft's terms forbid the wheel's renamed copies of the runtime] → the task stops for the
  owner; the alternative, the runtime from Visual Studio's redistributable folder, changes what
  `arrow.dll` loads and is the owner's call.
- [A report loses a recipe of a run] → the measurement stays; the tracked command that does the
  same work is given where one exists.
