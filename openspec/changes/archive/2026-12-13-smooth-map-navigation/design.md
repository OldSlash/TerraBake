# Design

## Context

The panel calls drawBasemap on every frame even when only a selection changes. Its loading path parses GeoJSON and projects vertices on the input thread. The region brush scans the grid for every interpolated stamp. The Three.js animation loop submits identical frames and replaces the counter text continuously.

## Goals / Non-Goals

Keep gestures fluid and coordinates accurate. Preserve full resolution, overlays, verification and the existing local data contract. Keep the renderer and window framework.

## Decisions

- Separate geographic imagery and interactive overlays because editing never changes the underlying geography. Reuse a georeferenced image during camera motion. Refresh at the final camera and discard obsolete results. Bound memory rather than accumulating a cache per zoom.
- Offload decoding and drawing where supported because the current drawing loop visits even the distant vertices of a visible continent. Keep an ordinary canvas fallback for environments without workers. Retain labels, hit testing and the selection on the UI thread.
- Reuse projected tile positions and limit repeated brush work. The current event handlers allocate projected coordinates at every sample and rewrite the sidebar even for duplicate hits.
- Schedule Three.js rendering on changes because damping is disabled and the scene is static. Keep camera input, visibility controls, new windows of tiles and resizing observable.
- Compare identical gestures with the shipped basemap in hidden WebView2. Use frame intervals, canvas work and final positions to distinguish a responsive preview from a missing repaint.

## Risks / Trade-offs

A scaled cached image may look soft during movement. Restore full detail at rest. Avoid a growing work queue on long pans and keep current camera coordinates authoritative during pending work.

## Migration Plan

Test clean copies and update the existing portable client assets and local archive while preserving the live data directory and settings.
