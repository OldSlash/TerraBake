# Native Windows x64 dependencies. Digests from the release assets, the sources at their tags
# and PyPI.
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

# The licences of the third-party code compiled into duckdb.dll 2.0.1, as DuckDB's source at
# the tag gives them; licences.toml names each component. A path is read in that source; two
# texts it cites but does not hold are read at their own tags. Where a notice is held only in
# a source header, the file is fetched and checked, and the lines of the notice are kept.
$source = 'https://raw.githubusercontent.com/duckdb/duckdb/v2.0.1'
$texts = @(
    # Folder, file name, path or URL, SHA-256[, first and last line of the notice]
    @('alp', 'LICENSE', 'src/include/duckdb/storage/compression/alp/algorithm/LICENSE', '905b4e0855ce0a277d19bb7c00d61e3d46598eb62446a95fd8c8c6cccad53d86'),
    @('alprd', 'LICENSE', 'src/include/duckdb/storage/compression/alprd/algorithm/LICENSE', '905b4e0855ce0a277d19bb7c00d61e3d46598eb62446a95fd8c8c6cccad53d86'),
    @('brotli', 'LICENSE', 'third_party/brotli/LICENSE', '3d180008e36922a4e8daec11c34c7af264fed5962d07924aea928c38e8663c94'),
    @('concurrentqueue', 'LICENSE', 'third_party/concurrentqueue/LICENSE', 'eaf0df40f77e929cd83cd4485de2bdf806c7908db84a52007a700588f6566331'),
    @('fast_float', 'LICENSE', 'third_party/fast_float/LICENSE', '23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3'),
    @('fastpforlib', 'LICENSE', 'third_party/fastpforlib/LICENSE', '9ff562631a04b8cb1030c53fdf461bd749c9af0655d86e4f17eb270e935a7fe2'),
    @('fmt', 'LICENSE', 'third_party/fmt/LICENSE', '825c9324e70f8c839c8ba910543dd4a7daee243b86ef960594c11381a19980b8'),
    @('fsst', 'LICENSE', 'third_party/fsst/LICENSE', '20e9c14ff437a73a6e2b105f1b5aaf9ef24a84d962741c0ab01d04b4910294ab'),
    @('httplib', 'LICENSE', 'third_party/httplib/LICENSE', '4b45cbe16d7b71b89ae6127e26e0d90a029198ca5e958ad8e3d0b8bbed364d8b'),
    @('hyperloglog', 'LICENSE', 'third_party/hyperloglog/LICENSE', '3a3fcdbaecbeb1e7dea97843961100c637766e59de4674fed809760283b716e1'),
    @('hyperloglog', 'NOTICE-hyperloglog.txt', 'third_party/hyperloglog/hyperloglog.cpp', '388bda9c3b14379c12f6a91417c03ef7fbd15d3d262a797e31182db689fb8cf5', 1, 30),
    @('hyperloglog', 'NOTICE-sds.txt', 'third_party/hyperloglog/sds.cpp', 'c1115660732bcc75cd9989fcd411de4541a9bade9e93a062af64d0d5c13074c9', 1, 31),
    @('jaro_winkler', 'LICENSE', 'third_party/jaro_winkler/LICENSE', '077815ffd10f0677d060e9d5c0059592d28c41d1e9985c848435e0ea17ea06c3'),
    @('lz4', 'LICENSE', 'third_party/lz4/LICENSE', '99b8d2d8011d1ce548c5aaf3270c6bee014507fa821c4f9a7e300a9e11015db7'),
    @('mbedtls', 'LICENSE', 'third_party/mbedtls/LICENSE', '9b405ef4c89342f5eae1dd828882f931747f71001cfba7d114801039b52ad09b'),
    @('merge_sort_tree', 'NOTICE.txt', 'src/include/duckdb/execution/merge_sort_tree.hpp', '25de6e4d76ca81a4fc918f7f81b121e96a309c3d24de0ee6609addeddadb2b86', 27, 49),
    @('miniz', 'LICENSE', 'third_party/miniz/LICENSE', '0115478d567121238cf6cc1c0c361926cf07a49d9e4c9e66da97fac6a01646b3'),
    @('nanoarrow_adbc', 'NOTICE.txt', 'src/include/duckdb/common/adbc/adbc.h', '579ea9b48c285d262a1879a3ed5c72ed266101c16070e3fa27746eee36f7fd4a', 7, 22),
    @('parquet', 'LICENSE', 'third_party/parquet/LICENSE', '70b6a7d630fae9f49643f9b16bee42a2feda68301f9c14470e7fb5ad0599bb9f'),
    @('pcg', 'LICENSE', 'third_party/pcg/LICENSE', '3febf788fd814bf1f350db169bdc51b28ff7e7596ff1f09cc0181e4fde42b480'),
    @('pdqsort', 'LICENSE', 'third_party/pdqsort/LICENSE', '323fc18e35fcf058d69d684022ef844f206cb8fefb2bac1298fa1767e0b9ae38'),
    @('re2', 'LICENSE', 'third_party/re2/LICENSE', '6040cda75d90b1738292a631d89934c411ef7ffd543c4d6a1b7edfc8edf29449'),
    @('robin_hood', 'LICENSE', 'https://raw.githubusercontent.com/martinus/robin-hood-hashing/3.11.5/LICENSE', '686cf8d62cc44fecff4be967238aba89665f9b6acf8a728987801ffc3a626bc7'),
    @('ska_sort', 'LICENSE', 'third_party/ska_sort/LICENSE', '3c3a838f6ac2201bb8255b374fad34e3e1de07940c3acdc09e661e118fb75078'),
    @('skiplist', 'LICENSE', 'third_party/skiplist/LICENSE', '3b9cac57dbb2d7ec76298cb0d33afe12f891e1d0dbb38ff17993a14f3480ee7c'),
    @('snappy', 'LICENSE', 'third_party/snappy/LICENSE', '55172044f7e241207117448a4d9d6ba1d0925c8ad66b5d4c08c70adfa9cc3de6'),
    @('tdigest', 'LICENSE', 'third_party/tdigest/LICENSE', '43070e2d4e532684de521b885f385d0841030efa2b1a20bafb76133a5e1379c1'),
    @('tdigest', 'NOTICES', 'third_party/tdigest/NOTICES', '5ded9726da6c5360c0b0ba0725455f57b367dc9b4954bed7ca8f235d26cee33b'),
    @('thrift', 'LICENSE', 'third_party/thrift/thrift/LICENSE', '23df881cec3192d1f4474633c14eb2ec30a45b84f8daeb82b9de5d2bd3ac8218'),
    @('unicode_data', 'LICENSE', 'https://raw.githubusercontent.com/unicode-org/cldr/release-48/LICENSE', 'b4c0ae8ef04f7059f96ce5bbe0467f9fe6f6d81bbe13517701dfeb961fb4d0b6'),
    @('utf8proc', 'LICENSE', 'third_party/utf8proc/LICENSE', 'fbc720fcc90fb44396985646f67e4d19be03e0c0539f7138ed9dc6efba49dc49'),
    @('vergesort', 'LICENSE', 'third_party/vergesort/LICENSE', '12dd392860ea2a3633bce5f33d7eebd4308a7e3386b4372260e5e72be7a64033'),
    @('yyjson', 'LICENSE', 'third_party/yyjson/LICENSE', '734d7fb3eb56f0a04e6b7ab0c5d3634624a8bfaa2acc87a2c03a029b20868cf8'),
    @('zstd', 'LICENSE', 'third_party/zstd/LICENSE', '8b7bc50ec3ecee27224e17d4d316a939fa2ddda9c88e0ddc2f059ce432edbfb9')
)
foreach ($text in $texts) {
    $folder = "$dir/licenses/$($text[0])"
    New-Item -ItemType Directory -Force $folder | Out-Null
    $url = if ($text[2] -match '^https://') { $text[2] } else { "$source/$($text[2])" }
    $notice = $text.Count -gt 4
    $file = if ($notice) { "$dir/notice-sources/$($text[0])-$(Split-Path -Leaf $text[2])" } else { "$folder/$($text[1])" }
    if (!(Test-Path -LiteralPath $file)) {
        New-Item -ItemType Directory -Force (Split-Path -Parent $file) | Out-Null
        Invoke-WebRequest -Uri $url -OutFile $file
    }
    if ((Get-FileHash -LiteralPath $file).Hash -ne $text[3]) { throw "Unexpected digest of $url" }
    if ($notice) {
        $lines = [IO.File]::ReadAllLines((Resolve-Path -LiteralPath $file).Path)
        [IO.File]::WriteAllLines((Join-Path (Resolve-Path -LiteralPath $folder).Path $text[1]), [string[]]$lines[($text[4] - 1)..($text[5] - 1)])
    }
}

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
