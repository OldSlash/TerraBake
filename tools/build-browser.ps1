# Build the baker as a WebAssembly module for a browser's page and stage it with its licences:
# docs/browser-bake.md. Run tools/get-browser-deps.ps1 once before it, and tools/native-env.ps1
# in the session (the build scripts of the crates run on this machine).
param([string]$Output = 'dist/browser', [string]$Tools = '.tools')
$ErrorActionPreference = 'Stop'
$target = 'wasm32-wasip1'
$dir = (Resolve-Path -LiteralPath "$Tools/browser").Path.Replace('\', '/')
$facts = rustc -vV
$rust = ($facts | Select-String '^release: (.+)$').Matches[0].Groups[1].Value
$machine = ($facts | Select-String '^host: (.+)$').Matches[0].Groups[1].Value
$std = "$dir/rust-std-$rust/rust-std-$target"
$zig = "$dir/zig-0.17.1/zig.exe"
foreach ($file in $std, $zig) {
    if (!(Test-Path -LiteralPath $file)) { throw "Missing ${file}: run tools/get-browser-deps.ps1 first" }
}

# The C sources of zstd that the locked zstd-sys crate holds, compiled as its build script does.
$metadata = cargo metadata --locked --format-version 1 --filter-platform $target | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Cargo metadata failed' }
$crate = $metadata.packages | Where-Object name -EQ 'zstd-sys'
$source = (Split-Path $crate.manifest_path).Replace('\', '/') + '/zstd'
$zstd = "$dir/zstd-sys-$($crate.version)"
if (!(Test-Path -LiteralPath $zstd)) {
    $partial = "$zstd.partial"
    if (Test-Path -LiteralPath $partial) { Remove-Item -Recurse -Force -LiteralPath $partial }
    New-Item -ItemType Directory $partial | Out-Null
    $env:ZIG_GLOBAL_CACHE_DIR = "$dir/zig-cache"
    $env:ZIG_LOCAL_CACHE_DIR = "$dir/zig-cache"
    $flags = @('-target', 'wasm32-wasi', '-O3', '-g0', '-fno-sanitize=undefined', '-ffunction-sections',
        '-fdata-sections', '-fvisibility=hidden', "-I$source/lib", "-I$source/lib/common",
        '-DZSTD_DISABLE_ASM', '-DZSTD_LIB_DEPRECATED=0', '-DXXH_PRIVATE_API', '-DZSTDLIB_VISIBILITY=',
        '-DZSTDERRORLIB_VISIBILITY=')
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
$config = "$dir/cargo.toml"
[IO.File]::WriteAllText($config, @"
[target.$target]
linker = '$linker'
rustflags = [
    '--sysroot=$std',
    '-Clink-arg=-zstack-size=16777216',
    '--remap-path-prefix=$((Get-Location).Path)=.',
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
if ($LASTEXITCODE) { throw 'The module does not build' }

& "$PSScriptRoot/package-native.ps1" -Browser -Output $Output -Tools $Tools
$module = "$Output/terrabake.wasm"
$bytes = [IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $module).Path)
$packed = New-Object IO.MemoryStream
$gzip = New-Object IO.Compression.GZipStream($packed, [IO.Compression.CompressionLevel]::Optimal)
$gzip.Write($bytes, 0, $bytes.Length)
$gzip.Dispose()
Write-Output "$module, $($bytes.Length) bytes, $($packed.ToArray().Length) with gzip"
