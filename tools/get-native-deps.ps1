# Native Windows x64 dependencies. Digests from the release assets and PyPI.
$ErrorActionPreference = 'Stop'
$dir = '.tools/duckdb'
New-Item -ItemType Directory -Force $dir | Out-Null
$archive = "$dir/shared.tar.gz"
if (!(Test-Path -LiteralPath $archive)) {
    Invoke-WebRequest -Uri 'https://github.com/duckdb/duckdb/releases/download/v2.0.1/duckdb-shared-libs-windows-amd64.tar.gz' -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne 'd51f23831423b82418ee1d5bae324484f9fbe4a2c2424fa5b6be3392453c62ce') {
    throw 'Unexpected DuckDB archive digest'
}
if (!(Test-Path -LiteralPath "$dir/duckdb.dll") -or !(Test-Path -LiteralPath "$dir/duckdb.lib") -or
    (Get-FileHash -LiteralPath "$dir/duckdb.dll").Hash -ne 'b20c708edfa245f313701d2a97be5c04d4c8fa1a12ae685d0db5f354fcff665d' -or
    (Get-FileHash -LiteralPath "$dir/duckdb.lib").Hash -ne 'a71553327b6a6c6b324249d736fda8276a24dcf94647bc293b34a408ce73ad0d') {
    tar -xzf $archive -C $dir
    if ($LASTEXITCODE) { throw 'DuckDB extraction failed' }
}
if (!(Test-Path -LiteralPath "$dir/DUCKDB-LICENSE.txt")) {
    Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/duckdb/duckdb/v2.0.1/LICENSE' -OutFile "$dir/DUCKDB-LICENSE.txt"
}
if ((Get-FileHash -LiteralPath "$dir/DUCKDB-LICENSE.txt").Hash -ne '075c33400ffcb0c586dd106a029d3e733e9da3693f8fcb9cebfc651c8a2f14e3') {
    throw 'Unexpected DuckDB licence digest'
}

# Get exactly the GEOS and C++ shared libraries of the Shapely 2.2.0 wheel.
# Extract only DLLs and licences; nothing else of the wheel is used.
$dir = '.tools/geos'
New-Item -ItemType Directory -Force $dir | Out-Null
$wheel = "$dir/shapely-2.2.0-cp314-cp314-win_amd64.whl"
if (!(Test-Path -LiteralPath $wheel)) {
    Invoke-WebRequest -Uri 'https://files.pythonhosted.org/packages/0a/c1/b3acc1c764dff7e47485dd47fc7ff5fdc230257f02006fec049bf2b9449c/shapely-2.2.0-cp314-cp314-win_amd64.whl' -OutFile $wheel
}
if ((Get-FileHash -LiteralPath $wheel).Hash -ne '48dd1d961391f314ab7fa8812c86ca2a727bee2bdca1478730eacaea007da18e') {
    throw 'Unexpected GEOS archive digest'
}
tar -xf $wheel -C $dir shapely.libs shapely-2.2.0.dist-info/licenses
if ($LASTEXITCODE) { throw 'GEOS extraction failed' }

# Use the exact Arrow C++ build of the PyArrow 26.0.1 wheel. Only its C++ libraries,
# headers and licences are extracted, linked or loaded by the native application.
$dir = '.tools/arrow'
New-Item -ItemType Directory -Force $dir | Out-Null
$archive = "$dir/pyarrow-26.0.1-cp314-cp314-win_amd64.whl"
if (!(Test-Path -LiteralPath $archive)) {
    curl.exe -fSL --retry 3 -o "$archive.partial" 'https://files.pythonhosted.org/packages/1c/18/2cd453cc2e282d465e9c9b60834d6ca17601dc08e2d402751cb40af92356/pyarrow-26.0.1-cp314-cp314-win_amd64.whl'
    if ($LASTEXITCODE) { throw 'Arrow download failed' }
    Move-Item -LiteralPath "$archive.partial" -Destination $archive
}
if ((Get-FileHash -LiteralPath $archive).Hash -ne '492dc499097968e51cac46e03e0054c68dd3c5f39d75098343f5ad05ec79f7df') {
    throw 'Unexpected Arrow archive digest'
}
tar -xf $archive -C $dir pyarrow/arrow.dll pyarrow/arrow.lib pyarrow/parquet.dll pyarrow/parquet.lib pyarrow/include pyarrow.libs pyarrow-26.0.1.dist-info/licenses
if ($LASTEXITCODE) { throw 'Arrow extraction failed' }
