# Proposal

## Why

The native baker writes the reference's map files byte for byte, but its reports say other
things about the same bake. Compared on the grid bakes of the five test areas of
`48-terrain-on-real-data` (Overture release `2026-11-18.0`, this machine), the reports of
one area differ in up to 8 027 values with the same path, and each side holds 120 to 490
values the other lacks. Examples from Boston:

- `figures/buildings/data_source`: Esri Community Maps 1 904 (reference) against 35 047
  (native), Microsoft ML Buildings 971 against 19 523: the reference counts a whole feature
  once before tiling, the native bake counts every piece in the tiles.
- `layers/land_use`: 6 849 read against 6 790, 0 dropped for a wrong geometry type against
  151.
- `figures/segments/spans`: bridge 1 462 against 1 452, indoor 522 against 467.
- `figures/segments/heights/steeper_ramps`: other rows in another order.
- Terrain reports: the reference gives the settings, the chunks, the borders compared, the
  points by level and the elevation tiles decoded; the native report gives the anchor cells,
  the tile count and the sources instead.

A report is how a bake is checked and compared. As long as the two bakers' reports differ,
a native bake cannot be checked against the reference by its report, and every comparison
of two bakes has to set the reports apart.

## What Changes

- Every difference of the reports is first listed by field and classified.
- The native city reports (a set's `report.json`, a grid area's `<area>.report.json`, a
  joined file's report) count what the reference counts, the way it counts it, and hold the
  same keys.
- The native terrain reports (`terrain.report.json` of a set or strip, a joined terrain
  file's report) hold the reference's keys and values.
- Reports of the two bakers differ only in `tool.name` and in the run's own figures that
  `tools/compare_bakes.py` already leaves out (times, memory peaks, the geodesic check).

Out of scope: the reference's reports, which stay as they are; the map files, which are
already equal.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the native reports equal the reference's but for the tool's name
  and the run's own figures.

## Impact

- `native/report.rs`, `native/figures.rs`, `native/pipeline.rs`, `native/terrain.rs`,
  `native/join.rs`, and the layer code that counts what it reads and drops.
- `tools/compare_bakes.py` if it needs to leave `tool.name` out.
- `docs/native.md`.
- No map file changes; this is checked in both tile modes.
