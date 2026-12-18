# Verification

The Windows x64 release reader passed formatting, Clippy with warnings denied, four unit tests and two integration tests. The managed checks included a copied dataset with a swapped tile under the original name, empty and selective masks, a modified manifest and a read through an older pin. All 451 viewer tests passed. Strict OpenSpec validation passed.

The managed adapter opened 600 local tiles from six published datasets including a Tokyo variant with all optional fields. Per-layer counts matched the saved independent Parquet check. The reader rejected a neighbouring Tokyo file, a Boston file in Tokyo, changed release and tile dimensions, a damaged payload, wrong extras and an unsupported requirement.

No network, distribution build or clean machine test was run. The working tree has retired its Python project, so the former Python checks in AGENTS.md do not apply. This check does not authenticate a replacement that has the same address and metadata.
