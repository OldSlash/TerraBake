# Stage the Windows x64 plugin with its replaceable GEOS runtime.
param([string]$Output = "dist/citybake")
$ErrorActionPreference = "Stop"
New-Item -Force -ItemType Directory $Output | Out-Null
foreach ($file in @("target/release/citybake_native.dll", "target/release/citybake-rs.exe",
    "native/citybake.h", "native/unity/CityBake.cs", "bake.toml", "terrain.toml",
    "LICENSE", "THIRD-PARTY-NOTICES.md", "DATA-LICENSE.md")) {
    Copy-Item -LiteralPath $file -Destination $Output
}
Copy-Item -Path ".venv/Lib/site-packages/shapely.libs/*.dll" -Destination $Output
New-Item -ItemType Directory -Force "$Output/licenses" | Out-Null
Copy-Item -Path ".venv/Lib/site-packages/shapely-*.dist-info/licenses/*" -Recurse -Force -Destination "$Output/licenses"

# Include notices from exactly the packages resolved for this target. This
# includes build dependencies, so a source rebuild has the same inventory.
$metadata = cargo metadata --locked --offline --format-version 1 --filter-platform x86_64-pc-windows-msvc | ConvertFrom-Json
if ($LASTEXITCODE) { throw "Cargo metadata failed. Build the release first." }
$packages = $metadata.packages | Where-Object source | Sort-Object name, version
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
    } elseif (!$texts) {
        throw "Missing license files for $($p.name)"
    }
    foreach ($file in $texts) { Copy-Item -LiteralPath $file.FullName -Destination $dest }
}
