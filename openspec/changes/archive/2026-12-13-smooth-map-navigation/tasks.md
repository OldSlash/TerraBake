# Tasks

## 1. Profile and optimize

- [x] 1.1 Measure the unmodified packaged panel and viewer in hidden WebView2 with repeatable gestures.
- [x] 1.2 Separate map work, cache aligned frames and reduce brush and grid work. Test latest-view and fallback behaviour.
- [x] 1.3 Avoid redundant Three.js rendering, verifying idle, resize and input.

## 2. Verification

- [x] 2.1 Compare both builds with the same workload, test fresh startup and update the local client and release without replacing user data.
- [x] 2.2 Run the project checks from AGENTS.md, inspect logs and record measurements, decisions and what was not tested.

## Integration

- Synchronize and archive the change, commit once and integrate into feature/python-to-rust. Keep main unchanged.
