# Verification

- All 474 viewer tests passed under Node 24 without skips. Cases cover ordered spatial masks across word boundaries, actual vertex bounds, a changing light volume, partial buffer updates, class filtering, shader selection and restoration of uniform bindings.
- All 70 native integration tests passed, including comparison against the independent reader on real files. Strict OpenSpec validation passed all 55 items. The current working tree contains neither the Python project nor its tests described in AGENTS.md, so Ruff, Pyright and pytest were not run.
- In Chrome on Intel Iris Xe, the median of six mean frame times for Tokyo terrain with cached shadows went from 16.65 to 11.75 ms at 1920 × 1080. Median p95 went from 21.20 to 15.05 ms. Forcing an update every frame took an average of 26.10 and 21.66 ms across two runs. See docs/reports/tokyo-roads-relief.md for the method, isolated shader comparison and limitations.
- All 24 Tokyo and two Kamikochi images matched their references pixel for pixel. The fixed-style comparison preceded the fix for reactivating a cached shader. After the fix, a separate browser check reproduced the original missing texture on the previous version and confirmed exact image restoration on the updated viewer.
- Browser checks covered switching road classes, trees, relief, water and shadows, changing the tile window, the full mountain program, idle rendering, cancelling assembly and completing a flyover.

## Not tested

Other GPUs, browsers without WebGL 2, mobile devices, actual display pacing, context loss and a wider loaded window than the Tokyo test were not measured. This change does not rebuild release archives or modify baked data.
