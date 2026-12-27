# Stage the Windows x64 plugin with its DuckDB library, the reader or the GLB export alone, or the
# modules of the browser build (called by tools/build-browser.ps1).
param([string]$Output = "dist/terrabake", [switch]$Desktop, [switch]$Reader, [switch]$Glb, [switch]$Browser, [string]$Tools = ".tools")
$ErrorActionPreference = "Stop"
if (@($Reader, $Glb, $Desktop, $Browser | Where-Object { $_ }).Count -gt 1) {throw "Choose one package"}
$target = if ($Browser) { "wasm32-wasip1" } else { "x86_64-pc-windows-msvc" }
if ($Reader -and !$PSBoundParameters.ContainsKey("Output")) {$Output="dist/reader"}
if ($Glb -and !$PSBoundParameters.ContainsKey("Output")) {$Output="dist/glb"}
New-Item -Force -ItemType Directory $Output | Out-Null
if ($Reader) {
    # The reader builds into its own folder: in target/ its crates clash with the baker's.
    $files=@("reader/target/release/terrabake_reader.dll","reader/terrabake_reader.h","reader/README.md","LICENSE","DATA-LICENSE.md")
    if (Test-Path native/unity/MapReader.cs) {$files+="native/unity/MapReader.cs"}
    Copy-Item -LiteralPath $files -Destination $Output
    New-Item -Force -ItemType Directory "$Output/licenses" | Out-Null
} elseif ($Glb) {
    # The GLB export builds into its own folder too.
    $files=@("glb/target/release/terrabake_glb.dll","glb/target/release/terrabake-glb.exe","glb/terrabake_glb.h",
        "glb/csharp/MapGlb.cs","glb/README.md","LICENSE","DATA-LICENSE.md","THIRD-PARTY-NOTICES.md")
    Copy-Item -LiteralPath $files -Destination $Output
    New-Item -Force -ItemType Directory "$Output/licenses" | Out-Null
} elseif ($Browser) {
    $files=@("$Tools/browser/target/$target/release/terrabake.wasm","LICENSE","DATA-LICENSE.md","THIRD-PARTY-NOTICES.md")
    Copy-Item -LiteralPath $files -Destination $Output
    # The module with threads holds the same crates and C libraries.
    Copy-Item -LiteralPath "$Tools/browser/target/$target-threads/release/terrabake.wasm" -Destination "$Output/terrabake-threads.wasm"
    # The C sources of zstd and the C library of the target, which no crate's folder holds.
    New-Item -Force -ItemType Directory "$Output/licenses/zstd" | Out-Null
    Copy-Item -Path "$Tools/browser/zstd-sys-*/LICENSE" -Destination "$Output/licenses/zstd"
    Copy-Item -Path "$Tools/browser/licenses/*" -Recurse -Force -Destination "$Output/licenses"
} else {
$product = if ($Desktop) {
    @("target/release/terrabake_client.dll")
} else {
    @("target/release/terrabake_native.dll", "target/release/terrabake.exe",
        "native/terrabake.h", "native/unity/Baker.cs", "native/USAGE.md")
}
foreach ($file in @($product) + @("bake.toml", "terrain.toml",
    "fetch.toml", "basemap.toml", "towns.toml", "world.toml", ".tools/duckdb/duckdb.dll",
    "LICENSE", "THIRD-PARTY-NOTICES.md", "DATA-LICENSE.md")) {
    Copy-Item -LiteralPath $file -Destination $Output
}
New-Item -ItemType Directory -Force "$Output/licenses" | Out-Null
Copy-Item -LiteralPath ".tools/duckdb/DUCKDB-LICENSE.txt" -Destination "$Output/licenses"
# The licences of the third-party code compiled into duckdb.dll, one folder per component.
if (!(Test-Path -LiteralPath ".tools/duckdb/licenses")) { throw "Run tools/get-native-deps.ps1 first" }
New-Item -ItemType Directory -Force "$Output/licenses/duckdb" | Out-Null
Copy-Item -Path ".tools/duckdb/licenses/*" -Recurse -Force -Destination "$Output/licenses/duckdb"
foreach ($folder in @("areas", "viewer")) {
    foreach ($name in (git ls-files -- $folder)) {
        if ($name -match '\.test\.mjs$|^viewer/tools/') { continue }
        $file = Join-Path $Output $name
        New-Item -ItemType Directory -Force (Split-Path -Parent $file) | Out-Null
        Copy-Item -LiteralPath $name -Destination $file
    }
}
}
# Include notices from exactly the packages resolved for this target. This
# includes build dependencies, so a source rebuild has the same inventory.
$manifest = if ($Reader) { "reader/Cargo.toml" } elseif ($Glb) { "glb/Cargo.toml" } elseif ($Desktop) { "client/Cargo.toml" } else { "Cargo.toml" }
$metadata = cargo metadata --manifest-path $manifest --locked --offline --format-version 1 --filter-platform $target | ConvertFrom-Json
if ($LASTEXITCODE) { throw "Cargo metadata failed. Build the release first." }
$packages = $metadata.packages | Where-Object source | Sort-Object name, version
# Verify runtime crates separately from build tools such as procedural macros.
# Accept an OR choice when at least one option is on the project list. For
# compound or unfamiliar expressions, require explicit review before staging.
$runtime = cargo tree --manifest-path $manifest --locked --offline --target $target --prefix none --edges normal,no-proc-macro --format "{p}"
if ($LASTEXITCODE) { throw "Cannot inspect runtime dependencies" }
$allowed = @('MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'Zlib', 'CC0-1.0', 'PSF-2.0', 'MIT-CMU')
foreach ($crate in ($runtime | Sort-Object -Unique)) {
    if ($crate -notmatch '^([^ ]+) v([^ ]+)') { throw "Cannot parse crate $crate" }
    $name = $Matches[1]
    $version = $Matches[2]
    if ($name -in 'terrabake-native', 'terrabake-client', 'terrabake-reader', 'terrabake-glb') { continue }
    $record = $packages | Where-Object { $_.name -eq $name -and $_.version -eq $version }
    if (!$record -or !$record.license) { throw "Missing licence for $crate" }
    foreach ($part in ($record.license -split ' AND ')) {
        if (!(($part -split ' OR |/') | Where-Object { $allowed -contains $_ })) {
            throw "Review runtime dependency $crate ($($record.license))"
        }
    }
}
$packages | Select-Object name, version, license, repository | ConvertTo-Json |
    Set-Content -LiteralPath "$Output/licenses/crates.json" -Encoding UTF8
foreach ($p in $packages) {
    $folder = Split-Path $p.manifest_path
    $dest = "$Output/licenses/$($p.name)-$($p.version)"
    New-Item -ItemType Directory -Force $dest | Out-Null
    $texts = Get-ChildItem -LiteralPath $folder -File |
        Where-Object Name -Match '^(NOTICE|LICEN[SC]E|COPYING|COPYRIGHT)'
    if ($p.name -eq 'flatbuffers') {
        # The published crate puts its Apache-2.0 notice in the source header.
        $arrow = $packages | Where-Object name -EQ 'arrow-array' | Select-Object -First 1
        Copy-Item -LiteralPath "$(Split-Path $arrow.manifest_path)/LICENSE.txt" -Destination $dest
        Get-Content -LiteralPath "$folder/src/lib.rs" -TotalCount 15 |
            Set-Content -LiteralPath "$dest/NOTICE.txt"
    } elseif ($p.name -in 'webview2-com','webview2-com-sys','webview2-com-macros' -and !$texts) {
        # The registry tarballs omit the repository-level notice. Its bytes match
        # both revisions recorded in these packages' .cargo_vcs_info.json.
        Copy-Item -LiteralPath 'client/webview2-rs-LICENSE.txt' -Destination $dest
    } elseif ($p.name -in 'geo','i_overlay','i_key_sort','rstar' -and !$texts) {
        # The registry tarballs hold no licence file. geo takes those of geo-types, from the
        # same repository; i_key_sort (MIT) the MIT text of i_float, from the same author and
        # organisation; i_overlay and rstar, offered under MIT or Apache-2.0, the Apache-2.0
        # text, which names no holder.
        $source = switch ($p.name) {
            'geo' { @('geo-types', 'LICENSE-MIT', 'LICENSE-APACHE') }
            'i_key_sort' { @('i_float', 'LICENSE') }
            default { @('geo-types', 'LICENSE-APACHE') }
        }
        $from = $packages | Where-Object name -EQ $source[0] | Select-Object -First 1
        foreach ($name in $source[1..($source.Count - 1)]) {
            Copy-Item -LiteralPath "$(Split-Path $from.manifest_path)/$name" -Destination $dest
        }
    } elseif (!$texts) {
        throw "Missing license files for $($p.name)"
    }
    foreach ($file in $texts) { Copy-Item -LiteralPath $file.FullName -Destination $dest }
}
