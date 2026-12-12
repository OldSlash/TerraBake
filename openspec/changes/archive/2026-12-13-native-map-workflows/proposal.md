# Proposal

## Why

The native baker still depends on Python for preparing inputs, planning a grid, running the web panel and inspecting the results. A player or operator must be able to complete the whole workflow with the native distribution.

## What Changes

- Implement every remaining citybake command in Rust, including network acquisition, inspection, canonical dumps, statistics, world planning and execution, and the loopback server.
- Keep the existing browser assets, data formats and Python reference. Extend the native job interface and compare both implementations on common inputs.
- Removing the reference, changing the game's renderer and redistributing map extracts are out of scope.

## Capabilities

### New Capabilities

- `native-map-workflows` — run the complete map pipeline from a native installation.

### Modified Capabilities

None. Existing data contracts remain in force.

## Impact

Adds native HTTP, SQL and server dependencies. A staged Windows installation includes settings, reader and panel assets, examples, libraries and notices. Tests use isolated output directories.
