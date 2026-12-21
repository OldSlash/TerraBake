# Verification

All three Rust packages passed release builds, applicable tests, formatting and Clippy with warnings denied. Node reported 70 native tests and 453 viewer tests passing. Strict OpenSpec validation passed for all 50 items. Existing base and five-field fixture hashes remain unchanged. Each single-field configuration also passed the offline fixture with partial source data.

The Tokyo comparison in docs/reports/tokyo-preview.md checked all new observations against the local extract. Individual bakes using the unpacked Windows CLI matched the combined payloads on all 100 tiles. The JavaScript and Rust readers agreed on three Tokyo tiles with both full and individual selectors. The unpacked C# wrapper and DLL passed single-field, combined and pinned reads for a Tokyo tile with known values in every new group. The desktop self-test and managed package smoke tests passed. The panel was exercised with all four toggles.

The public network test and a clean-machine installation were not run. The former Python package and tests are absent from this working tree. Rule observations were checked against the source, with routing outside scope.
