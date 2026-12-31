# Proposal

## Why

A bake ends with "coordinates must lie within +-536870912 units to be cut" in Hong Kong, Singapore, much
of South-East Asia and Central America. The Pacific Islands Heritage Marine National Monument
(`land_use`, `da88833d-f814-3941-900f-db9485968442`) has parts on both sides of the 180th meridian, so its
box spans the globe and every place at its latitudes reads it. The transverse Mercator does not hold for
parts that far away.

The same cause also gives wrong maps without a word: a part more than 90° of longitude away comes back
towards the anchor and is drawn over the town. Rotterdam and Utrecht get an Aleutian island as a nature
reserve, Nouakchott gets Wake Island.

## What Changes

- A part of a polygon that lies wholly on another side of the globe is left out before it is projected.
- A point exactly 90° of longitude from the anchor is projected; rounding made it no number.
- The document of the browser build and the host of its tests give a helper `environ_sizes_get` and
  `environ_get`, which an error on a helper calls.

Out of scope: lines, which the data gives in one part; a polygon in one part that reaches from the area to
the far side of the globe.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bake-geometry`: which parts of a polygon are projected.
- `browser-bake`: an error on a helper.

## Impact

- `native/geometry.rs`, `native/grid.rs`, `native/raw.rs`; tests beside them and in `native/tests/`.
- `docs/geometry.md`, `docs/browser-bake.md`, `docs/testing.md`.
- No change of a file format. Maps with a far part drawn over them change when they are baked again; all
  others keep their bytes.
