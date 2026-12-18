# Verification

- Node 24 ran 470 viewer tests with no failures or skips. New cases cover template bounds, camera motion, shadow refresh, class changes, range updates, sparse terrain, ordering, batching and independent tile translations.
- All 54 OpenSpec items passed strict validation.
- The native integration suite passed 70 tests with no skips, including a comparison of 2,496 real files against the independent reader. The working tree no longer has the Python project or Python test suite described in AGENTS.md. Ruff, Pyright and pytest were not run.
- Hardware WebGL on Intel Iris Xe at 1920 × 1080 was measured on identical camera paths with trees enabled. The median of six run means for the Kamikochi approach fell from 24.83 to 11.00 ms. Tokyo with terrain and cached shadows changed from 78 to 17 calls and 18.91 to 18.27 ms. Its p95 rose from 20.45 to 21.85 ms. The moving tile phase on Tokyo went from 1,330 calls to 15 with multi-draw. Preparation took 250 ms longer. See docs/reports/viewer-visibility.md for timings, working buffers and the full procedure.
- Both repetitions matched nine of twelve ordinary views exactly. At most four pixels changed in each of the others. Four assembly views differed in at most 0.273% of pixels.
- Chrome checks covered restoring road classes, trees and shadows, changing the tile window, an idle camera, completing a flight, completing assembly and cancelling assembly. Renderer geometry and texture counts returned to their initial values after cancellation with multi-draw enabled and with the fallback forced.

## Not tested

Other GPUs, physical display pacing, mobile browsers, a device lacking the extension, WebGL context loss and very large sets beyond the measured windows were not tested. No release package or video was produced by this change.
