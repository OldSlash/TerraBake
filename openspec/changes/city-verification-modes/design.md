# Design

The change covers the Rust city pipeline and standalone reader.

The city directory describes checksums over stored group bytes. The Tokyo comparison measured 545 ms for full decode and 46 ms for directory and CRC across 100 tiles. Only layer codes 2, 4 and 7 carry cut identities. Fast verification decodes these and checks seams. CRC mode skips semantic decoding. Both verify all city and optional group checksums. Source tables lack a comparable stored group directory so they retain existing structural checks. Keep public loose selective reads unchanged and validate after reconciling anchors before committing the bake.
