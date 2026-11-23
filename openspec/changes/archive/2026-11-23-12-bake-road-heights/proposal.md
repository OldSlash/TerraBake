# Proposal: 12 bake road heights

## Why

Roads and rail have no heights today. The viewer raises a bridge stretch by 6 m per level
and ramps onto it over the one neighbouring edge, whatever its length; tunnels vanish
where their span starts. Measured on the city files of change 10 with the viewer's rules
(release `2026-11-18.0`): of 3 441 ramp edges in Tokyo, 87.1 % are steeper than 6 %,
57.5 % steeper than 25 % and 20.4 % steeper than 45° (Osaka: 2 525 edges, 84.8 %, 60.7 %,
31.3 %); a deck runs straight into a tunnel 62 times in Tokyo and 39 times in Osaka and
ends in the air there; 1 969 edges in Tokyo with a level above 0 and no bridge flag lie on
the ground. A game needs the same heights as the viewer, so they are computed once, in the
bake, and stored in the file. The owner decided this on 2026-11-23, with the size it costs.

Problems this solves:

- Ramps far too steep, or as long as whatever edge happens to lead onto a bridge.
- Decks that end in the air where they meet a tunnel.
- Elevated stretches without a bridge flag drawn on the ground.
- No height for a reader other than the viewer to use.
- Indoor and covered stretches (1 450 in Tokyo, 467 in Osaka, without a bridge or tunnel
  flag) and one-way carriageways (18 435 of Tokyo's 71 412 roads) cannot be told apart in
  the file, because the bake drops those facts.

## What Changes

- A new rule set gives every vertex of a road or rail segment a height above or below the
  ground, from its level and flags, the clearance where lines cross, and ramps no steeper
  than the class allows, following the segments' connectors. All values are settings.
- The segment layer gains the heights (`zs`, decimetres per vertex, empty when the whole
  segment lies on the ground), a one-way flag (`oneway`), and two span kinds, indoor and
  covered. Both readers, the dump and the golden files follow.
- The bake report gains height figures: ramps, grades, raised crossings, and every ramp
  that had to be steeper than allowed.
- The viewer draws decks, ramps and elevated stretches at the file's heights instead of
  6 m per level; tunnels stay hidden; stretches below the ground stay flat on it.
- New named views of Tokyo and Osaka where decks meet tunnels and where expressways stack,
  with height items to judge them by.

The format version stays as it is; the owner decides whether to raise it.

Out of scope: drawing decks as bodies, piers, trenches, portals, ghost tunnels, the order
of ground ribbons by level, and the use of the one-way and indoor facts in the picture
(change 13); terrain; clearance over water (a bridge without a level gets a fixed low
height); the road graph as data in the file.

## Capabilities

### New Capabilities

- `segment-heights`: the rules that give every vertex of a road or rail segment its height.

### Modified Capabilities

- `bake-segments`: indoor and covered spans; the one-way flag.
- `bake-pipeline`: heights are set in the step that places span boundaries.
- `city-file-format`: the `zs` and `oneway` columns and the span kinds indoor and covered.
- `bake-report`: height figures.
- `viewer`: decks and ramps at the file's heights.
- `visual-acceptance`: height items per area and the new views.

## Impact

- Code: the segment layer and the span module of the bake; a new height module; the
  format's schema, writer, Python reader, `reader.js` and both dumps; the viewer's ribbons;
  `tools/find_views.py`.
- File size, measured on an emulation (the city files of change 10 written again with the
  project's writer and the new columns): heights +50.9 KB in Tokyo (+1.0 %) and +38.2 KB in
  Osaka (+0.7 %) for a rough profile; the one-way flag and the indoor and covered spans
  +35.1 KB and +26.7 KB at most. The real rules insert ramp vertices; their size is
  measured in this change.
- Golden files change: a format change, through the spec.
- `docs/ARCHITECTURE.md` (bake, format, viewer) and `bake.toml` (`[heights]`).
- Depends on change 11 for the JSON copies of `connectors` and `access_restrictions`.
