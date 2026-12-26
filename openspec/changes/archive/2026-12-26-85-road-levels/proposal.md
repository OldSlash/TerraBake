# Proposal

## Why

The data gives every road and railway a level that says what is drawn over what. The bake takes it for a height: each
stretch with a level above 0 becomes a deck of 6.5 m a level, bridge or not. So a tram that crosses streets on the
ground stands on a deck, and pulls the streets up with it: the Toden Arakawa line in Tokyo (`35.724527, 139.718327`)
meets streets on the ground at 42 places along 4.2 km and is drawn 6.5 m up.

In the raw data of Bangkok, Tokyo, Osaka and Boston, with their margins, stretches with a level above 0 and no bridge
flag make 47 km of roads, 278 km of rail, 6 km of tram and 79 km of walks. Roads or railways on the ground run into 26 km
of these roads and 56 km of this rail, and nothing crosses under them. For another 16 km of the roads, 140 km of the rail
and 20 km of the walks nothing speaks for a deck at all: no line and no water under them and no bridge that goes on from
them.

## What Changes

- A bridge stands as high as now.
- A stretch with a level above 0 that is not marked as a bridge lies on the ground, unless something holds it up: a
  road, railway or walk that crosses under it, or a bridge it goes on from. Between two such places close to
  one another it stays up as now, so that a viaduct whose bridge flag is missing stays a viaduct; and so it does
  where nothing on the ground meets it, as on a pier or in a car park.
- A railway keeps the heights it has now, all its tracks at one height, but for the places where a road on the ground
  meets one of them.
- Where a street on the ground meets it, it is on the ground.
- The report counts the length laid on the ground and the length held up.
- The five test areas are baked again; every other map gets the rule when it is baked the next time.

Out of scope: how high a bridge is, and two lines of one bridge that the data puts on different levels; levels below 0;
what is drawn over what, which goes on following the level; corrections of the source data; water as something that
holds a road up.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `segment-heights`: what a level above 0 without a bridge flag means for the height.

## Impact

- `native/network.rs` with a new module `native/network/levels`, `native/settings.rs`, `bake.toml` (one value), the recorded outputs in `testdata/expected/` of the bake
  cases that hold such a stretch, one new case in `devkit/`.
- `docs/bake-layers.md`, `docs/configuration.md`.
- The city files change in their heights; the format does not. Terrain files change where anchors move.
- No new dependency, no fetch.
