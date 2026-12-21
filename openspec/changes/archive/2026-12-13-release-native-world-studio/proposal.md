# Proposal

## Why

A command to launch Edge can return without a usable map. The existing client mixes its files with general build outputs. The world brush currently zooms the camera at overview scale, works only on small selections and fixes the tile size.

## What Changes

- Deliver a separate Windows client in releases, with its own Rust window, a hosted webview and a first-launch diagnostic. Keep the Three.js viewer and a windowless test path.
- Allow choosing the physical tile size and brush footprint independently. Paint and erase at any scale, including the whole world, without moving the camera.
- Start with land except Antarctica, Iran and Syria. Offer whole-Earth selection, clearing, overrides and a route to actually bake edited large selections.
- Keep legacy CLI workflows, point baking and file formats. Changing the renderer, a live planet download, remote publishing and non-Windows installers are outside this change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `desktop-client` gains a native window, independent release layout and startup verification.
- `bake-panel` gains editable world-scale selections, tile size and brush controls.
- `native-map-workflows` gains execution of broad selections and output separation by size.
- `world-bake` uses the requested exclusions in the default plan.

## Impact

Changes the Windows entry point, release scripts, native panel, world planner integration, viewer tools, tests, settings and documentation.
