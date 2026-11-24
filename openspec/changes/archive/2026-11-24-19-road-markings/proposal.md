# Proposal: 19 road markings

## Why

Roads are drawn as plain ribbons: no centre lines, lane lines, crosswalks or stop lines.
Part of what markings need is already in the fetched data and not used. Counted in the
release `2026-11-18.0` on 2026-11-24, inside the boxes, Overture's `infrastructure` holds
crossing points (Tokyo 16 022, Osaka 11 636, Boston 17 427, Bangkok 6 576), stop points
(Tokyo 3 509, Osaka 2 037, Boston 1 091, Bangkok 20) and give-way points (Boston 108).
The crossings keep OpenStreetMap's tags in `source_tags`, among them the kind of
marking: `crossing:markings` is set on 6 176 crossings in Tokyo (1 940 `zebra`) and on
14 799 in Boston (3 648 `ladder`, 2 717 `zebra`). Lane counts are not in Overture: its
schema dropped the `lanes` field, and its draft to bring lanes back has been on hold since
2024 (read on GitHub on 2026-11-24).

The owner decided on 2026-11-24 that road markings are a change of their own, optional,
started from what the data already holds.

Problems this solves:

- Roads that read as bands rather than streets in close views.
- No crossing and stop positions in the file for a game to use.

## What Changes

- A new layer `road_points` (code 9): crossings, stop points and give-way points, one
  vertex each, with the kind of crossing marking taken from the tags.
- Road point figures in the bake report.
- The viewer draws markings only with `?markings=1` or a switch:
  - centre lines, lane lines and edge lines by a rule from the road's class, one-way
    flag and drawn width;
  - crosswalks at crossing points by their marking kind;
  - stop lines and give-way lines at their points.

  Markings are drawn on ground ribbons and on decks, never in tunnels or indoor.
  Without the switch nothing changes.
- When terrain is shown (change 18), markings on the ground lie on it like the other flat
  layers.
- `node viewer/tools/shoot.mjs --markings`, and one close named view per area where
  markings can be judged.

The format version stays as it is; the owner decides whether to raise it.

Out of scope:
- lane counts from OpenStreetMap (a join through the `record_id` of each segment's
  sources, a later change);
- turn arrows;
- stop lines at signalled junctions;
- stop lines on the approach side only (driving side and direction are not used);
- national marking styles and colours;
- the City of Boston's own marking layers (their licence is unknown);
- parking bays.

## Capabilities

### New Capabilities

- `bake-road-points`: the rules that turn Overture's crossing, stop and give-way points
  into the road point layer with marking kinds.

### Modified Capabilities

- `city-file-format`: the layer code 9 and the road point layer with its kind and marking
  tables.
- `bake-report`: road point figures.
- `viewer`: markings drawn on request.
- `visual-acceptance`: screenshots with markings, marking items per area, a close view per
  area.

## Impact

- Code: a new layer module reading `infrastructure`; the format's schema, writer, both
  readers and dumps; a markings module in the viewer; the screenshot tool;
  `tools/find_views.py`.
- File size: an estimate of +100 to +150 KB for Tokyo (about 19 500 points), not
  measured; the bake measures it against change 18.
- Draw calls with markings: two more (ground markings and markings on decks).
- `docs/ARCHITECTURE.md`, `AGENTS.md`.
- Depends on change 11 for the raw `infrastructure` files; comes after change 18, whose
  drape the ground markings use.
