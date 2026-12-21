# Build a clean desktop distribution. Never copy an existing data directory.
param(
    [string]$Basemap = "data/basemap/natural-earth-5.1.2",
    [string]$Archive = "releases/WorldMaps-Windows-x64.zip",
    [string]$Runtime
)
$ErrorActionPreference = "Stop"
if (Test-Path -LiteralPath $Archive) { throw "Choose a new archive path. Already exists: $Archive" }
$manifestPath = Join-Path $Basemap "manifest.json"
# Keep dates as text: PowerShell 7.5 needs -DateKind String, Windows PowerShell 5.1 has no
# such parameter and keeps them as text anyway.
$dates = @{}
if ((Get-Command ConvertFrom-Json).Parameters.ContainsKey("DateKind")) { $dates.DateKind = "String" }
$manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json @dates
if ($manifest.source -ne "natural-earth" -or $manifest.files.Count -ne 10) {
    throw "Expected a complete Natural Earth fetch-basemap manifest"
}
if (!$Runtime) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
    $vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (!$vs) { $vs = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2019\BuildTools" }
    $Runtime = Get-ChildItem "$vs/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT" -Directory |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (!$Runtime) { throw "Specify -Runtime with the x64 Visual C++ redistributable CRT directory" }
if ([IO.Path]::GetExtension($Archive) -ne ".zip") { throw "Archive must have a .zip extension" }
$staging = $Archive.Substring(0, $Archive.Length - 4)
if (Test-Path -LiteralPath $staging) { throw "Choose a new staging path. Already exists: $staging" }
$app = Join-Path $staging "runtime"
& "$PSScriptRoot/package-native.ps1" -Output $app -Desktop
Copy-Item -LiteralPath "target/release/WorldMaps.exe" -Destination "$staging/WorldMaps.exe"
Copy-Item -LiteralPath "native/START.md" -Destination $staging
foreach ($dll in "msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll") {
    Copy-Item -LiteralPath (Join-Path $Runtime $dll) -Destination $app
}
# Keep both map scales immediately usable offline. Preserve the source manifest and
# write a separate one for the smaller on-disk representation in the application.
$map = Join-Path $app "data/basemap/overview"
New-Item -ItemType Directory -Path $map | Out-Null
Copy-Item -LiteralPath $manifestPath -Destination "$app/licenses/natural-earth.json"
foreach ($item in $manifest.files) {
    if ($item.name -cnotmatch '^ne_(10m|50m)_[a-z0-9_]+\.geojson$') { throw "Unexpected map filename" }
    $source = Join-Path $Basemap $item.name
    if ((Get-FileHash -LiteralPath $source).Hash -ne $item.sha256) { throw "Bad map digest: $source" }
    $item.name += ".gz"
    $dest = Join-Path $map $item.name
    $stream = [IO.File]::Create($dest)
    try {
        $gzip = [IO.Compression.GZipStream]::new($stream, [IO.Compression.CompressionLevel]::Optimal)
        $inputFile = [IO.File]::OpenRead($source)
        try { $inputFile.CopyTo($gzip) } finally { $inputFile.Dispose(); $gzip.Dispose() }
    } finally { $stream.Dispose() }
    $item.bytes = (Get-Item -LiteralPath $dest).Length
    $item.sha256 = (Get-FileHash -LiteralPath $dest).Hash.ToLowerInvariant()
}
# UTF-8 without a byte order mark on every PowerShell version.
$manifestOut = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath("$map/manifest.json")
[IO.File]::WriteAllText($manifestOut, ($manifest | ConvertTo-Json -Depth 30) + [Environment]::NewLine)
foreach ($asset in "world.js", "regions.js", "world-land.bin", "panel.css", "mark.svg",
        "basemap.js", "map-worker.js", "map-layer.js", "map-raster.js", "vendor/three/three.module.js") {
    if (!(Test-Path -LiteralPath "$app/viewer/$asset")) { throw "Missing viewer asset: $asset" }
}
if ((Get-Item -LiteralPath "$app/viewer/world-land.bin").Length -ne 129600) { throw "Invalid land preset" }
# Windows PowerShell 5.1 runs on .NET Framework, whose ZipFile writes backslashes in entry
# names unless this switch is off; the zip format and PowerShell 7 use forward slashes.
[AppContext]::SetSwitch("Switch.System.IO.Compression.ZipFile.UseBackslash", $false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archivePath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Archive)
[IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path $staging).Path, $archivePath, [IO.Compression.CompressionLevel]::Optimal, $true)
Get-Item -LiteralPath $archivePath | Select-Object FullName, Length
Get-FileHash -LiteralPath $archivePath
