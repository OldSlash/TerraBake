# Tasks

## 1. Branch

- [x] 1.1 Create `change/61-desktop-client-build` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. Crates and build

- [x] 2.1 With the owner's consent, given before this task starts, fetch the client's locked
  crates once for the Windows target (`cargo fetch --manifest-path client/Cargo.toml --locked
  --target x86_64-pc-windows-msvc`); verify that `git diff --exit-code client/Cargo.lock`
  exits 0, and write the number and total size of the crates fetched in `acceptance.md`.
- [x] 2.2 After `. .\tools\native-env.ps1` and the release build of the workspace, build the
  client and its launcher with the two commands of `docs/native.md`; fix in `client/` only
  what no longer compiles against `citybake-native`; verify that both builds exit 0 with
  `client/Cargo.lock` unchanged, and list each fix with its cause in `acceptance.md` (or
  that none was needed).

## 3. Package and hidden check

- [x] 3.1 Stage the desktop package with
  `.\tools\package-desktop.ps1 -Archive releases/61/WorldMaps-Windows-x64.zip`; verify that it
  exits 0 with the licence check of the client's runtime crates passed, that the staged
  folder holds no `geos*.dll`, and that `dumpbin /dependents` of `WorldMaps.exe` and
  `runtime/worldmaps_client.dll` names no library that is neither in the package nor part of
  Windows or the WebView2 Runtime; write the archive's size and SHA-256 and the libraries
  named in `acceptance.md`.
- [x] 3.2 Unpack the archive into an empty folder under `data/61/`, copy one city tile of the
  Tokyo point set into it where the program serves `/data/baked/__worldmaps_check.city.parquet`,
  and start `WorldMaps.exe --self-test` from another folder with `PATH` holding only
  `C:\Windows\System32` and `C:\Windows`, output redirected to a file; verify exit 0, a
  `tested:` line with a positive `triangles`, and no `WorldMaps.exe` process left; write the
  line in `acceptance.md`.
- [x] 3.3 Say in `docs/native.md`, beside the desktop build, that the client's crates must be
  in Cargo's cache and how they are fetched for the Windows target; verify that every command
  of that section is the one run in 2.1 to 3.1.

## 4. Verification

- [x] 4.1 If a file under `client/` changed, run once, when the code is final, after
  `. .\tools\native-env.ps1`: `cargo fmt --check --manifest-path client/Cargo.toml` and
  `cargo clippy --manifest-path client/Cargo.toml --target-dir target --locked --release
  --all-targets -- -D warnings`; both exit 0. The workspace's checks of `AGENTS.md` run only
  if a file of the workspace changed; documents and `tools/` scripts alone need none.
- [x] 4.2 List in `acceptance.md` what was not tested: at least a window opened by hand, a
  bake started from the window, a machine without the WebView2 Runtime or with another
  Windows version, a signed executable, and Linux (postponed by the project's rules).
