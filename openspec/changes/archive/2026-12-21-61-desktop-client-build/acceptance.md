# Acceptance

Measured on this machine (Windows 11, x86_64-pc-windows-msvc), tree of
`change/61-desktop-client-build` branched from `feature/python-to-rust` at d1f2ba3.

## 1.1 Branch

| Check | Result |
| --- | --- |
| `git log -1` | d1f2ba3, the tip of `feature/python-to-rust` |
| `git status --short` | only the untracked OpenSpec changes 61, 62 and 63 |

## 2.1 Fetch of the client's crates

`cargo fetch --manifest-path client/Cargo.toml --locked --target x86_64-pc-windows-msvc`, after
`. .\tools\native-env.ps1`, Cargo's cache in `%USERPROFILE%\.cargo`.

| Check | Result |
| --- | --- |
| Exit code | 0, 3 s |
| `.crate` files in the cache before / after | 1470 / 1474 |
| Crates fetched | 4: `tao` 0.38.0 (315 842 B), `wry` 0.58.2 (235 667 B), `unicode-segmentation` 1.14.0 (119 150 B), `cookie` 0.18.4 (52 607 B) |
| Total size fetched | 723 266 bytes |
| `git diff --exit-code client/Cargo.lock` | exit 0 |

The other registry crates of `client/Cargo.lock` that were not in the cache serve other
targets only; none was fetched.

## 2.2 Build of the client and its launcher

After `. .\tools\native-env.ps1`.

| Step | Exit | Time | Result |
| --- | --- | --- | --- |
| `cargo build --workspace --locked --release` | 0 | 28 s | recompiled `citybake-native` and `citybake-devkit` |
| `cargo build --manifest-path client/Cargo.toml --target-dir target --locked --release` | 0 | 27 s | 38 crates compiled, no warning |
| `rustc --edition=2024 -O -C target-feature=+crt-static client/launcher.rs -o target/release/WorldMaps.exe` | 0 | 1 s | no output |
| `git diff --exit-code client/Cargo.lock` | 0 | | unchanged |

Fixes in `client/`: none was needed; the client compiles against the current
`citybake-native` (`DesktopPanel`, `Args`, `run`) as it is.

| File (`target/release/`) | Bytes | SHA-256 |
| --- | --- | --- |
| `WorldMaps.exe` | 249 856 | `7997FBC62828DC1B0B9E60A8A434FC3DCE5724E4B73CFC4997D3BF03011B4C22` |
| `worldmaps_client.dll` | 21 460 480 | `878977372D94F65C46707156F160C7F56B73225749A61A02CE4D0BE842574B45` |
| `citybake.exe`, after the workspace build and after the client build | 20 634 112 | `B0D2507B03009EF3F6FAB532441F1B52CF7D1F68E1786040128284186F5ECA9F` |
| `citybake_native.dll`, after the workspace build | 20 729 344 | `4E9C4BCEFFA763D79F268D49BACACF1C9F10552C925F5EDD1586533EDAF879E4` |
| `citybake_native.dll`, after the client build | 20 730 880 | `2007D0EAF0CB86B8168CAB8A6FE825A2A29075A74A78EB89B726FD2E3604F4E7` |

The client build, sharing `target/`, writes `citybake_native.dll` again; the desktop package
does not hold that file, but a CLI package staged after a client build takes the rebuilt one
unless the workspace is built again first.

## 3.1 Desktop package

`.\tools\package-desktop.ps1 -Archive releases/61/WorldMaps-Windows-x64.zip`, run with Windows
PowerShell 5.1 (the only PowerShell on this machine) in a fresh `powershell.exe` after
`. .\tools\native-env.ps1`.

Fixes to `tools/package-desktop.ps1`, each needed for Windows PowerShell 5.1:

| Line | Cause on 5.1 | Fix |
| --- | --- | --- |
| `ConvertFrom-Json -DateKind String` | the parameter exists from PowerShell 7.5 on; the script stopped there | the parameter is passed only when `ConvertFrom-Json` has it (5.1 keeps the dates as text anyway) |
| `Set-Content -Encoding utf8` of `manifest.json` | writes a byte order mark on 5.1 | `[IO.File]::WriteAllText`, UTF-8 without a byte order mark, same line ending at the end |
| `[IO.Compression.ZipFile]` | the type is not loaded on 5.1 | `Add-Type -AssemblyName System.IO.Compression.FileSystem` |
| `ZipFile::CreateFromDirectory` | .NET Framework wrote all 560 entry names with backslashes | `Switch.System.IO.Compression.ZipFile.UseBackslash` set to false before it |

`tools/package-native.ps1` ran unchanged under 5.1. On 5.1 it writes
`runtime/licenses/crates.json` with a byte order mark (`Set-Content -Encoding UTF8`); the
indentation of `ConvertTo-Json` differs between 5.1 and 7, and 5.1 writes `120.0` of the
base-map manifest as `120`; the values are the same. The archive's bytes differ between the
two in any case (.NET Framework and .NET compress differently). PowerShell 7 was not run.

| Check | Result |
| --- | --- |
| Exit code | 0, 8 s; the licence check of the client's runtime crates passed (the script stops on a crate outside the list) |
| Archive | 48 044 322 bytes, SHA-256 `7F2B926CB1D6697D398B61A2B77EFC12F77B9E93329C9CC806C7F6995A10BCE0` |
| Entries in the archive | 560, none with a backslash in its name |
| Staged folder | 560 files, 127 158 596 bytes |
| `geos*.dll` in the staged folder | 0 |
| `runtime/data/basemap/overview/manifest.json` | starts with `{`, no byte order mark |
| `WorldMaps.exe`, `runtime/worldmaps_client.dll` | the same SHA-256 as in `target/release/` (2.2) |

Libraries named by `dumpbin /dependents`:

| File | Libraries | Where they come from |
| --- | --- | --- |
| `WorldMaps.exe` | `KERNEL32.dll`, `USER32.dll`, `api-ms-win-core-synch-l1-2-0.dll`, `ntdll.dll` | Windows |
| `runtime/worldmaps_client.dll` | `duckdb.dll`, `arrow.dll`, `parquet.dll`, `MSVCP140.dll`, `VCRUNTIME140.dll`, `VCRUNTIME140_1.dll` | the package's `runtime/` |
| `runtime/worldmaps_client.dll` | `advapi32`, `ntdll`, `kernel32`, `ole32`, `user32`, `shlwapi`, `comctl32`, `gdi32`, `dwmapi`, `shell32`, `combase`, `imm32`, `oleaut32`, `secur32`, `crypt32`, `ws2_32`, `bcryptprimitives`, `Normaliz`, `api-ms-win-core-synch-l1-2-0` and six `api-ms-win-crt-*` (math, string, convert, runtime, stdio, heap) | Windows (the `api-ms-win-crt-*` names are the Universal CRT of Windows 10 and later) |

No library outside the package and Windows is named; the WebView2 Runtime is not linked but
loaded at run time.

## 3.2 Hidden check of the unpacked package

The archive unpacked with `Expand-Archive` into the empty `data/61/unpacked/` (560 files). The
launcher makes `runtime/` the working folder and the panel serves `/data/baked/` from
`runtime/data/baked/`, so the Tokyo tile `tiles/3_3.city.parquet` (136 131 bytes, the largest
of the point set) was copied there as `__worldmaps_check.city.parquet`. `WorldMaps.exe
--self-test` was started from `data/61/elsewhere/` with `PATH` set to
`C:\Windows\System32;C:\Windows`, standard output and error read into a file.

| Check | Result |
| --- | --- |
| Exit code | 0, after 4 s |
| Standard error | empty |
| `WorldMaps` processes before / after | 0 / 0 |
| Report | `tested: {"origin":"https://worldmaps.localhost","tiles":12,"ready":true,"point":100,"land":267179,"painted":21908,"detail":210,"edge":8000,"stableCamera":true,"triangles":66995}` |

The overview (`ready`), the grid (`tiles` 12), the point preview (`point` 100), the world modes
(`land`, `painted`, `detail` 210, `edge` 8000) and the 3D scene (`triangles` 66 995) passed.

## 3.3 `docs/native.md`

The tool list names Windows PowerShell 5.1 and PowerShell 7.5 or later for the environment
and packaging scripts; the desktop build says that the client's crates must be in Cargo's
cache and gives the fetch for the Windows target.

| Command of the desktop section | Run in this change |
| --- | --- |
| `cargo fetch --manifest-path client/Cargo.toml --locked --target x86_64-pc-windows-msvc` | 2.1, the same |
| `./target/release/citybake.exe fetch-basemap` | not run: the complete Natural Earth fetch already in `data/basemap/natural-earth-5.1.2` was used; the script checked its manifest and every file's SHA-256 |
| `cargo build --manifest-path client/Cargo.toml --target-dir target --locked --release` | 2.2, the same |
| `rustc --edition=2024 -O -C target-feature=+crt-static client/launcher.rs -o target/release/WorldMaps.exe` | 2.2, the same |
| `./tools/package-desktop.ps1` | 3.1, with `-Archive releases/61/WorldMaps-Windows-x64.zip` |

## 4.1 Checks

No file under `client/` and no file of the workspace changed (only `docs/native.md` and
`tools/package-desktop.ps1`), so no check ran.

## 4.2 Not tested

- A window opened by hand (`WorldMaps.exe` without arguments) and looked at; only the hidden
  check ran.
- A bake started from the window.
- A machine without the WebView2 Runtime, or with another Windows version than this
  Windows 11.
- A signed executable; `WorldMaps.exe` is not signed.
- Linux, postponed by the project's rules; the client is Windows-only.
- `tools/package-desktop.ps1` as edited, under PowerShell 7 (not on this machine).
- `tools/package-native.ps1` without `-Desktop` (the CLI and reader packages) and
  `tools/get-native-deps.ps1` under Windows PowerShell 5.1.
- Unpacking the archive with any tool but `Expand-Archive`.
