# Tasks

## 1. Branch

- [x] 1.1 Create `change/64-interim-release-check` from `feature/python-to-rust` with
  `61-desktop-client-build`, `62-release-notices-and-docs`, `63-rust-parquet-writer` and
  `65-world-plan-exclusions` merged; check that `git log -1` shows its tip and `git status`
  lists nothing but uncommitted OpenSpec changes. The baker changed with
  `65-world-plan-exclusions` after this check first ran, so 2.1, 3.1 to 3.3, 4.1, 4.2 and 4.4
  are run again on the new build; 4.3, 5.1 and 6.1 stand, since that change touched neither the
  inspection, the map files nor the document.

## 2. Packages

- [x] 2.1 After `. .\tools\native-env.ps1`, build in release mode as `docs/native.md` gives
  it, the desktop client before the workspace (the client's build writes the baker's DLL
  again), and the reader; stage the three packages as the design names them, then pack the
  baker's and the reader's folders into ZIPs and write `releases/SHA256SUMS.txt`; verify that
  each staging exits 0, that no package holds a `geos*.dll`, an `arrow.dll`, a `parquet.dll`
  or a Microsoft runtime file, that the baker's and the desktop packages hold
  `licenses/duckdb/`, that the reader's holds no DuckDB library, that `dumpbin /dependents` of
  every `.exe` and `.dll` in the three packages names only files of the same package or
  Windows, that no ZIP entry name holds a backslash, and that every digest in the file equals
  `Get-FileHash` of its archive; write the sizes and digests in `acceptance.md`.

## 3. Suites on the staged copies

- [x] 3.1 Run `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs`
  with `CITYBAKE_EXE` set to the staged `citybake.exe`; verify that it exits 0 and leaves no
  partial folder or lock.
- [x] 3.2 Compile `ManagedSmoke.cs`, `ManagedWorkflow.cs`, `GameReaderSmoke.cs` and
  `DomainReload.cs` with `csc` 4.0.30319 (`/platform:x64`) beside the wrappers of the staged
  packages and run each from a copy of its package, with `PATH` holding only Windows' folders,
  on the inputs the design names; verify that each exits 0 and prints its passed line, the
  reader's host in a folder with nothing of the baker; one row per program in `acceptance.md`
  (inputs, exit code, line, seconds).
- [x] 3.3 Unpack the desktop archive into an empty folder under `data/64/` and repeat the
  hidden check of `61-desktop-client-build` 3.2 on it; then open the window by hand from
  another folder, bake one point in the Tokyo test area at the smallest size the panel offers,
  open it with **View maps**, and take screenshots of the window and of the map; open each
  picture and verify that the overview and the 3D map are drawn, the bake finished, and no
  `WorldMaps.exe` process is left after closing; write the area's size and time and the
  judgement of each picture in `acceptance.md`.

## 4. Real data through the staged baker

- [x] 4.1 With the staged program, bake the five test areas in point mode with the flags of
  the accepted bakes' reports, bake their terrain and join both, into a fresh folder under
  `data/64/`; compare with `citybake-dev compare` against `data/baked/`; verify that no file
  differs but by the reports' run figures, else list each difference with its cause and stop
  for the owner; write the bakes' times beside those of `63-rust-parquet-writer` in
  `acceptance.md`.
- [x] 4.2 With the staged program, bake the grid strips with the grid step of
  `data/60/final.ps1` (the settings `data/46/settings/bake-grid.toml`, the five test areas) into
  a fresh folder under `data/64/`; compare with `data/63/final-grid/` and run
  `citybake-dev seams` on it; verify that the files are equal, reports' run figures aside, and
  that no border fails.
- [x] 4.3 Copy the inspection files of Bangkok, Boston, Osaka and Tokyo to
  `data/64/inspection-before/`, run `inspect` on the four areas with the staged program, and
  compare each figure; list every difference with its cause in `acceptance.md`, and stop for
  the owner on one whose cause is a fault.
- [x] 4.4 With the staged program, make again, into `data/64/world/`, the plans kept in
  `data/world/plans/` (`japan`, `world`) and `data/world-trial/world/plans/` from their
  recorded choices, release and Natural Earth folder; compare each with the kept plan cell by
  cell and tile by tile; list in `acceptance.md` the cells that appear or vanish with their
  cause, and stop for the owner if a cell holding Natural Earth land is lost.

## 5. Views

- [x] 5.1 With `citybake serve` answering, shoot the six corner views on the tile sets with
  terrain (`--area <area> --view <view> --set --terrain`): `bangkok/seam-river`,
  `tokyo/seam-expressway`, `osaka/seam-river`, `kamikochi/seam-switchback`,
  `boston/seam-river` and `boston/seam-harbour`; open each PNG and judge it against the
  `visual-acceptance` spec (its seam and terrain seam items) and the visual acceptance list,
  one row per view in `acceptance.md`.

## 6. Document

- [x] 6.1 Add to `docs/interim-release.md` a short section naming the three archives, what
  each holds, the file to read first in each (`START.md`, `USAGE.md`, the reader's
  `README.md`), the system each needs (Windows x64; the desktop client also the WebView2
  Runtime) and the digest file; verify that every name and file it gives is in the staged
  archives.

## 7. Verification

- [x] 7.1 Run once, after `. .\tools\native-env.ps1`, the reader's own tests:
  `cargo test --locked --release --manifest-path reader/Cargo.toml` (the reader's files
  changed in `58-remove-python` and these tests have not run since); it exits 0. The other
  checks of `AGENTS.md` are not run: this change touches documents only, and the code they
  cover has not changed since they last passed.
- [x] 7.2 List in `acceptance.md` what was not tested: at least Linux (postponed by the
  project's rules), another machine or Windows version, a machine without the WebView2
  Runtime, a built Unity player (the C# programs ran under .NET Framework 4 outside Unity), a
  world run, a fresh network fetch of the test areas, signed executables, and the named views
  not shot (every view but the six corner views, and the corner views in other modes).

## Workflow follow-up

- Merging `feature/python-to-rust` into `main`, a tag and handing the archives on are the
  owner's to order; nothing in this change plans them.
