# Dot-source from the repository root before running Cargo on Windows.
$ErrorActionPreference = 'Stop'
$env:PATH = "$HOME\.cargo\bin;$env:PATH"
if (!$env:CARGO_HOME -and (Test-Path -LiteralPath '.tools/rust-cargo/registry')) {
    $env:CARGO_HOME = "$PWD\.tools\rust-cargo"
}
$lib = Resolve-Path '.tools/geos/shapely.libs'
$env:PATH = "$PWD\.tools\arrow\pyarrow;$PWD\.tools\arrow\pyarrow.libs;$PWD\.tools\duckdb;$lib;$env:PATH"
$env:GEOS_VERSION = '3.14.1'
$env:GEOS_LIB_DIR = "$PWD\target\geos"
New-Item -ItemType Directory -Force $env:GEOS_LIB_DIR | Out-Null
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { $vs = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2019\BuildTools" }
$bin = Get-ChildItem "$vs\VC\Tools\MSVC\*\bin\Hostx64\x64\lib.exe" | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty DirectoryName
$kit = "${env:ProgramFiles(x86)}\Windows Kits\10"
$sdk = Get-ChildItem "$kit\Lib" -Directory | Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty Name
$vc = (Resolve-Path "$bin\..\..\..").Path
$env:PATH = "$bin;$kit\bin\$sdk\x64;$env:PATH"
$env:INCLUDE = "$vc\include;$kit\Include\$sdk\ucrt;$kit\Include\$sdk\um;$kit\Include\$sdk\shared"
$env:LIB = "$PWD\.tools\duckdb;$vc\lib\x64;$kit\Lib\$sdk\ucrt\x64;$kit\Lib\$sdk\um\x64"
$dll = Get-Item "$lib/geos_c-*.dll"
$def = Join-Path $env:GEOS_LIB_DIR 'geos_c.def'
$exports = & "$bin\dumpbin.exe" /exports $dll.FullName | ForEach-Object {
    if ($_ -match '^\s*\d+\s+\w+\s+\w+\s+(GEOS\w+)') { $Matches[1] }
}
if ($exports -notcontains 'GEOS_init_r') { throw 'GEOS C exports missing' }
@("LIBRARY $($dll.Name)", 'EXPORTS') + $exports | Set-Content -Encoding ascii $def
& "$bin\lib.exe" /nologo /machine:x64 "/def:$def" "/out:$env:GEOS_LIB_DIR\geos_c.lib"
if ($LASTEXITCODE) { throw 'Failed to build the GEOS import library' }
