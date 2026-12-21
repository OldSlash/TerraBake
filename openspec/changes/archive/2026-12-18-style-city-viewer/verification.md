# Verification

- 457 viewer tests and 70 native integration and reader tests passed. Strict OpenSpec validation passed all 52 items. The Python project and test suite referenced in AGENTS.md are absent from this Rust working tree.
- In hardware Chrome on Tokyo, reviewed the default, shadow and assembly frames. Exercised repeated shadow toggles and release of the texture pair, class changes, a 36-tile window change, cancelled and completed motion, idle frames, water only and a draped Kamikochi set. See the Tokyo viewer lighting report for measurements.
- Physical phones, other GPU families, WebGL context loss, arbitrary very large assemblies and a packaged desktop build were not tested.
