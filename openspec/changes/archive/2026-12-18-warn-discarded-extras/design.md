# Design

## Use effective settings

A point bake with automatic join and tile retention disabled produced only the joined city and its reports. Repeating with retention enabled preserved the companions. Use the effective bake configuration for the same decision during preview and execution. The panel uses the most recent check at submission so a stale preview cannot miss the warning.

## Keep automation usable

The CLI emits machine-readable JSON and also backs native jobs. Emit the warning on standard error and return it in the report. An interactive prompt belongs only in the panel. A separate join preserves tiles and needs no warning.
