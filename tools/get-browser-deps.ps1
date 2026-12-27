# The tools of the browser build, for Windows x64: the Rust standard libraries for
# wasm32-wasip1 and wasm32-wasip1-threads, and Zig, which compiles the C sources of zstd; with them
# the licences of the C library that comes with both targets. Digests from static.rust-lang.org (the .sha256 beside the archive)
# and from ziglang.org/download/index.json. Nothing outside the tools folder is changed, and
# neither tool is needed for the native program.
param([string]$Tools = '.tools')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# The standard libraries belong to one version of Rust: with a new one, the version and their
# digests below change together.
$rust = '1.99.1'
$installed = (rustc -vV | Select-String '^release: (.+)$').Matches[0].Groups[1].Value
if ($installed -ne $rust) {
    throw "The installed Rust is $installed; this script holds the digests of the standard libraries of Rust $rust. Set them in tools/get-browser-deps.ps1."
}

$dir = "$Tools/browser"
New-Item -ItemType Directory -Force $dir | Out-Null
$archives = @(
    # The folder it is unpacked into, the address, SHA-256
    @("rust-std-$rust", "https://static.rust-lang.org/dist/rust-std-$rust-wasm32-wasip1.tar.xz", 'd498fbff3fd032f2f5fabc299e5cbf7bc9d64abac6e389fc1a315b69821b48c4'),
    @("rust-std-$rust-threads", "https://static.rust-lang.org/dist/rust-std-$rust-wasm32-wasip1-threads.tar.xz", '5d44556bbae559fd029f207c8c2140b63ed70f0aa29f08be1bf42bed1bf7f716'),
    @('zig-0.17.1', 'https://ziglang.org/download/0.17.1/zig-x86_64-windows-0.17.1.zip', 'b03f477a1943673e02aca0f570e8030dffd536ce1f45cbc4d3326ec31159562e')
)
foreach ($item in $archives) {
    $folder = "$dir/$($item[0])"
    $archive = "$dir/$(Split-Path -Leaf $item[1])"
    if (!(Test-Path -LiteralPath $archive)) {
        Write-Output "Fetching $($item[1])"
        Invoke-WebRequest -UseBasicParsing -Uri $item[1] -OutFile "$archive.partial"
        Move-Item -LiteralPath "$archive.partial" -Destination $archive
    }
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $item[2]) {
        throw "Unexpected digest of $archive"
    }
    if (!(Test-Path -LiteralPath $folder)) {
        # unpacked beside its place, so that a folder of this name is a whole one
        $partial = "$folder.partial"
        if (Test-Path -LiteralPath $partial) { Remove-Item -Recurse -Force -LiteralPath $partial }
        New-Item -ItemType Directory $partial | Out-Null
        & "$env:SystemRoot\System32\tar.exe" -xf $archive -C $partial --strip-components 1
        if ($LASTEXITCODE) { throw "$archive cannot be unpacked" }
        Move-Item -LiteralPath $partial -Destination $folder
        Write-Output "Unpacked $folder"
    }
}

# The C library of the target, wasi-libc, at the revision of the WASI SDK 33 that Rust 1.99.1 is
# built with (its src/ci/docker/host-x86_64/dist-various-2/Dockerfile).
$source = 'https://raw.githubusercontent.com/WebAssembly/wasi-libc/161b3195fc2558d2b1ba3eb9ffae3b2b47407623'
$texts = @(
    # File name, path, SHA-256
    @('LICENSE', 'LICENSE', '2711a8b5a5cdfef0e639f96c1aca12ae23d7d64a02d0507f1bdf14d2b27bbc3a'),
    @('LICENSE-MIT', 'LICENSE-MIT', '23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3'),
    @('musl-COPYRIGHT', 'libc-top-half/musl/COPYRIGHT', 'f9bc4423732350eb0b3f7ed7e91d530298476f8fec0c6c427a1c04ade22655af'),
    @('cloudlibc-LICENSE', 'libc-bottom-half/cloudlibc/LICENSE', 'c8b789cf5a746611e6300a0cc7750dbf92b61912a709d04e639245f7290656d0')
)
New-Item -ItemType Directory -Force "$dir/licenses/wasi-libc" | Out-Null
foreach ($text in $texts) {
    $file = "$dir/licenses/wasi-libc/$($text[0])"
    if (!(Test-Path -LiteralPath $file)) {
        Invoke-WebRequest -UseBasicParsing -Uri "$source/$($text[1])" -OutFile $file
        Write-Output "Fetched $file"
    }
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $text[2]) { throw "Unexpected digest of $file" }
}
Write-Output "The tools of the browser build are in $dir"
