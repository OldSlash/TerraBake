# Verification

Windows x64 passed Rust formatting, Clippy, 26 baker tests, 453 viewer tests, 68 local integration tests including comparison of 500 real files, and strict OpenSpec validation. All five optional settings were exercised by the warning predicate.

A local point bake with automatic joining and street names produced parseable JSON, the same warning in stderr and both reports, and a joined file without companions. Retaining the tiles produced no warning and enabled publication. Panel checks covered a city bake, fetch, independent join and retained tiles. Viewer tests covered prompt composition with and without confirmed replacements. The cancellation branch returns before saving an area or submitting a run.

The public network test was skipped. The working tree has retired the Python project so its former checks do not apply. No distribution, clean machine or interactive WebView test was run.
