# Build the baker as WebAssembly modules for a browser's page, one of one thread and one with
# threads, and stage them with their licences: docs/browser-bake.md. Run
# tools/get-browser-deps.ps1 once before it, and tools/native-env.ps1 in the session (the build scripts
# of the crates run on this machine).
param([string]$Output = 'dist/browser', [string]$Tools = '.tools')
$ErrorActionPreference = 'Stop'
$dir = (Resolve-Path -LiteralPath "$Tools/browser").Path.Replace('\', '/')
$facts = rustc -vV
$rust = ($facts | Select-String '^release: (.+)$').Matches[0].Groups[1].Value
$machine = ($facts | Select-String '^host: (.+)$').Matches[0].Groups[1].Value
$zig = "$dir/zig-0.17.1/zig.exe"
# Per module: the target, the end of its folders' names, what the C compiler and the linker need for
# the memory that threads share, and the settings of rustc. The page gives that memory and may
# give less than the 4 GB named here.
$builds = @(
    @{ Target = 'wasm32-wasip1'; Suffix = ''; C = @(); Rust = @() },
    @{ Target = 'wasm32-wasip1-threads'; Suffix = '-threads'; C = @('-matomics', '-mbulk-memory',
            # zstd takes its memory from the program's allocator (native/browser/memory.rs)
            '-Dmalloc(n)=rust_zstd_wasm_shim_malloc(n)',
            '-Dcalloc(n,m)=rust_zstd_wasm_shim_calloc(n,m)', '-Dfree(p)=rust_zstd_wasm_shim_free(p)')
        Rust = @('--cfg=terrabake_threads', '-Clink-arg=--max-memory=4294967296') }
)
foreach ($build in $builds) {
    $build.Std = "$dir/rust-std-$rust$($build.Suffix)/rust-std-$($build.Target)"
}
foreach ($file in @($builds.Std) + $zig) {
    if (!(Test-Path -LiteralPath $file)) { throw "Missing ${file}: run tools/get-browser-deps.ps1 first" }
}

foreach ($build in $builds) {
$target = $build.Target
$std = $build.Std
# The C sources of zstd that the locked zstd-sys crate holds, compiled as its build script does.
$metadata = cargo metadata --locked --format-version 1 --filter-platform $target | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Cargo metadata failed' }
$crate = $metadata.packages | Where-Object name -EQ 'zstd-sys'
$source = (Split-Path $crate.manifest_path).Replace('\', '/') + '/zstd'
$zstd = "$dir/zstd-sys-$($crate.version)$($build.Suffix)"
if (!(Test-Path -LiteralPath $zstd)) {
    $partial = "$zstd.partial"
    if (Test-Path -LiteralPath $partial) { Remove-Item -Recurse -Force -LiteralPath $partial }
    New-Item -ItemType Directory $partial | Out-Null
    $env:ZIG_GLOBAL_CACHE_DIR = "$dir/zig-cache"
    $env:ZIG_LOCAL_CACHE_DIR = "$dir/zig-cache"
    $flags = @('-target', 'wasm32-wasi', '-O3', '-g0', '-fno-sanitize=undefined', '-ffunction-sections',
        '-fdata-sections', '-fvisibility=hidden', "-I$source/lib", "-I$source/lib/common",
        '-DZSTD_DISABLE_ASM', '-DZSTD_LIB_DEPRECATED=0', '-DXXH_PRIVATE_API', '-DZSTDLIB_VISIBILITY=',
        '-DZSTDERRORLIB_VISIBILITY=') + $build.C
    $objects = foreach ($file in Get-ChildItem -Path "$source/lib/common/*.c", "$source/lib/compress/*.c", "$source/lib/decompress/*.c") {
        if ($file.Name -match 'xxhash') { continue }
        $object = "$partial/$($file.BaseName).o"
        & $zig cc @flags -c $file.FullName -o $object
        if ($LASTEXITCODE) { throw "zstd does not compile: $($file.Name)" }
        $object
    }
    & $zig ar rcs "$partial/libzstd.a" @objects
    if ($LASTEXITCODE) { throw 'zstd cannot be archived' }
    Copy-Item -LiteralPath "$source/LICENSE" -Destination $partial
    Move-Item -LiteralPath $partial -Destination $zstd
}

# Cargo's settings of this build alone. The stack is that of the main thread of a program, wide
# enough for the geometry. The paths of this machine stay out of the module.
$linker = (rustc --print sysroot).Replace('\', '/') + "/lib/rustlib/$machine/bin/rust-lld.exe"
$cargo = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { "$HOME/.cargo" }
$cargo = (Resolve-Path -LiteralPath $cargo).Path
$config = "$dir/cargo$($build.Suffix).toml"
$more = -join ($build.Rust | ForEach-Object { "    '$_',`n" })
[IO.File]::WriteAllText($config, @"
[target.$target]
linker = '$linker'
rustflags = [
    '--sysroot=$std',
    '-Clink-arg=-zstack-size=16777216',
$more    '--remap-path-prefix=$((Get-Location).Path)=.',
    '--remap-path-prefix=$cargo=cargo',
]
[target.$target.zstd]
rustc-link-lib = ['static=zstd']
rustc-link-search = ['native=$zstd']
include = '$source/lib'
[profile.release]
debug = false
strip = true
"@)
cargo build --locked --release --target $target --bin terrabake --config $config --target-dir "$dir/target"
if ($LASTEXITCODE) { throw "The module for $target does not build" }
}

& "$PSScriptRoot/package-native.ps1" -Browser -Output $Output -Tools $Tools
foreach ($build in $builds) {
    $module = "$Output/terrabake$($build.Suffix).wasm"
    $bytes = [IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $module).Path)
    $packed = New-Object IO.MemoryStream
    $gzip = New-Object IO.Compression.GZipStream($packed, [IO.Compression.CompressionLevel]::Optimal)
    $gzip.Write($bytes, 0, $bytes.Length)
    $gzip.Dispose()
    Write-Output "$module, $($bytes.Length) bytes, $($packed.ToArray().Length) with gzip"
}
