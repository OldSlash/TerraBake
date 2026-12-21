# Run one engine in a fresh process. The caller chooses disjoint output directories.
param(
    [Parameter(Mandatory)][string]$Engine,
    [Parameter(Mandatory)][string]$Result,
    [Parameter(ValueFromRemainingArguments)][string[]]$Arguments
)
$ErrorActionPreference = "Stop"
$start = [System.Diagnostics.ProcessStartInfo]::new((Resolve-Path $Engine).Path)
$start.UseShellExecute = $false
if ($start.PSObject.Properties.Name -contains "ArgumentList") {
    foreach ($a in $Arguments) { $start.ArgumentList.Add($a) }
} else {
    # Windows PowerShell 5.1 has no ArgumentList: one command line, quoted as Windows parses it
    $start.Arguments = ($Arguments | ForEach-Object {
        if ($_ -match '[\s"]' -or $_ -eq "") {
            '"' + (($_ -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"'
        } else { $_ }
    }) -join " "
}
$timer = [System.Diagnostics.Stopwatch]::StartNew()
$p = [System.Diagnostics.Process]::Start($start)
# Retain the process handle to read counters after exit.
$handle = $p.Handle
$peak = 0
while (!$p.HasExited) {
    $p.Refresh()
    $peak = [Math]::Max([long]$peak, $p.PeakWorkingSet64)
    $interval = if ($timer.ElapsedMilliseconds -lt 100) { 1 } else { 20 }
    if ($p.WaitForExit($interval)) { break }
}
$timer.Stop()
if ($p.ExitCode) { throw "Exit code $($p.ExitCode)" }
[ordered]@{
    engine = $Engine
    arguments = $Arguments
    seconds = $timer.Elapsed.TotalSeconds
    cpu_seconds = $p.TotalProcessorTime.TotalSeconds
    peak_mib = $peak / 1MB
} | ConvertTo-Json | Set-Content -LiteralPath $Result
$p.Dispose()
