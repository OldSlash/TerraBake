# Proposal

## Why

Baking a map currently needs a Python environment. A game needs to run the same work and load its results in the background, with predictable memory use and an interface that survives changes to the implementation.

## What Changes

- Add a native Rust library, command line and shared library for offline baking, joining and reading the existing city and terrain formats.
- Expose background jobs through a C ABI usable from Unity, including status, cancellation, result ownership and error reporting.
- Compare real output, time, CPU use and memory with the existing bake and check the results with independent readers.
- Keep Python and the browser viewer available. Changing formats, removing Python, changing the game, and replacing network acquisition, the web panel or world scheduling are outside this change. They remain clients or producers of the same on-disk data.

## Capabilities

### New Capabilities

- `native-map-jobs` — run the bake and load maps through a native interface.

### Modified Capabilities

None. The existing file and Python contracts remain in force.

## Impact

Adds a Rust build and native dependencies alongside the Python distribution. Retains the existing settings, raw manifests, tile layout, credit requirements, graph and identifier side files. Tests cover both implementations without replacing the user's baked maps.
