# Verification

Windows x64 passed seven Rust reader tests, formatting, Clippy, the managed smoke tests, 453 viewer tests and strict OpenSpec validation. The managed test accepted two submitted reads after disposal, rejected reuse and demonstrated identity failure before payload checks. The opt-out accepted the valid neighbouring tile and rejected the same file with a corrupt group. Replacing the manifest left an earlier pin intact.

Tokyo measurements used 100 local tiles, one warm-up and six balanced orders of the original checked adapter, the new checked adapter and the opt-out. All runs returned the expected base and extended counts. Paired elapsed changes with verification enabled were +4.5% for all base layers and -4.7% with the graph and five extra fields. Elapsed time varied substantially, so there is no consistent end-to-end speedup in these process-level measurements.

No distribution, clean Windows or network check was run. Python checks from AGENTS.md do not apply to the retired Python project in the working tree.
