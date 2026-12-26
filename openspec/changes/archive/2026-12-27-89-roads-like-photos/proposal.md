# Proposal

## Why

Roads, bridges and junctions do not look like the places they stand for. Compared with photographs and aerial images of 18
places in Osaka, Boston and Bangkok:

- The sidewalks of a bridge are small bridges of their own. Tenjinbashi in Osaka (`34.6914, 135.5118`) is one deck 22 m wide
  and is drawn as three, with water between them.
- The parts of one bridge stand at different heights. On Boston University Bridge (`42.3527, -71.1106`) the walks are 19.5 m
  high and the roadway beside them 14.6 m and less, so the piers of the walks stand in the roadway.
- A one-way road gets half the width of its class whatever it carries: 7 m for the five lanes of Tenjinbashi, 10 m for a ramp
  of one lane at Minatomachi (`34.6680, 135.4957`).
- A junction is a pile of strips: lane lines and edges run through it and its corners are square. A roundabout is two roads,
  and a wide street is several narrow ones with grass between them.

`docs/road-construction-rules.md` sorts these places into cases and gives each a way to build it.

## What Changes

- **Width of bridge roads** from their number of lanes, which the fetched data holds for bridges and the bake does not read.
- **One height for all lines of a bridge**, and none for a level that only says that a stair is drawn over its bridge.
- **One deck for a bridge**: road, walks and rails on one body, with parapets at its outside and fewer, better placed piers.
- **A junction on the ground is one surface**: rounded corners, no lines through it; the same for clusters of junctions,
  roundabouts and wide streets with side roads.
- **Forks and ramps**, on the ground and on decks, stacked decks, networks of footbridges and streets over an underpass, each
  by a case of its own.
- **Acceptance by photographs.** Every place worked on is compared with photographs and aerial or satellite images from open
  sources, and is accepted when it looks roughly like them. The page before and after shows them under each pair.

**The rules are a starting point.** One that does not work when it is built is changed, narrowed to a special case or dropped,
and the document says so afterwards. No single rule has to cover every situation.

Out of scope: a likeness in detail (arches, trusses, pylons, cables, lamps, railings, traffic); any match by pixels; new
columns or layers in the files; a new fetch or another data source for the bake; the number of lanes on the ground, which the
data does not have; sidewalks invented where none are mapped; corrections of the source data; a new dependency.

## Capabilities

### New Capabilities

- `road-photo-acceptance`: how a change to roads, bridges and junctions is compared with photographs and accepted.

### Modified Capabilities

- `bake-segments`: the width of a road on a bridge comes from its lanes where they are known.
- `segment-heights`: the lines of one bridge have one height; a short stretch drawn over its bridge has none of its own; a
  street over an underpass stays on the ground.
- `viewer`: one deck for the lines of a bridge; its piers and parapets; junctions on the ground as one surface.

## Impact

- `native/raw.rs`, `native/network.rs`, a new module under `native/network/`, `native/settings.rs`, `bake.toml`; recorded
  outputs in `testdata/expected/` and new bake cases in `devkit/`.
- `viewer/road-room.js`, `viewer/meets.js`, `viewer/joints.js`, `viewer/judge.js`, `viewer/segments.js`, `viewer/roads.js`,
  `viewer/markings.js`, `viewer/prepare.js`, a new module for junctions on the ground; `viewer/tools/compare.mjs`.
- `glb/`: the export draws roads, decks and piers by its own code and has to show what the plain look shows.
- `docs/road-construction-rules.md`, `docs/bake-layers.md`, `docs/configuration.md`, `docs/viewer-drawing.md`,
  `docs/testing.md`.
- The city files change in widths and heights and in their size; the format does not. Terrain files change where anchors move.
  The five test areas are baked again.
