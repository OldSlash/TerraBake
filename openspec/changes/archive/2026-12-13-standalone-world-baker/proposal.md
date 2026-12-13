# Proposal

## Why

The panel makes users name and save a new area before baking. The world workflow has no interactive view of tile progress, and the current archive requires a terminal and a manually opened URL.

## What Changes

- Put the map, default selection and primary action first. Automate naming, checking and saving for a new point, keeping settings, presets, history and overwrite checks available.
- Add a native world mode with real strip tiles, click and brush selection, explicit rebakes, live per-tile status and links into the Three.js viewer.
- Ship a portable Windows application that opens the panel directly, includes a local overview map and serves the folder listings required to view baked sets.
- Leave the file formats, renderer, Python reference engine, automatic land planning and non-Windows packaging out of scope.

## Capabilities

### New Capabilities

- `desktop-client` covers portable startup, shutdown and viewing on Windows.

### Modified Capabilities

- `bake-panel` gains a quick point workflow and interactive world selection.
- `native-map-workflows` gains bounded tile discovery and queued execution for explicit selections.

## Impact

Changes the static panel, native HTTP service, run snapshots, Windows packaging, tests and operator documentation. Existing CLI commands and saved areas remain usable.
