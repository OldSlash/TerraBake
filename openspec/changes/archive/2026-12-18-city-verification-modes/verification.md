# Verification

Release builds of the baker and reader passed formatting, Clippy with warnings denied and offline Rust tests. The reader examples built. The native workflow suite and the viewer suite (453 tests in the Node summary) passed. Strict validation passed for all OpenSpec items.

The four-tile fixture produced byte-identical components on default, full, fast and CRC bakes and publications. Each mode rejected flipped bytes in city and extra groups with detailed credit comparison off. The default report selected full verification. The independent selective read tests passed after rebuilding a stale local reader artifact.

The public download test was excluded. Managed package and live dataset timings are checked separately during release preparation. The retired Python workflow is absent from this checkout.
