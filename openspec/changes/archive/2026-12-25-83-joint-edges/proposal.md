# Proposal

## Why

Joining the roads that share a point took away most notches, but brought faults of its own in the five test
areas: 531 m of deck edges without a parapet, and 1113 m2 of road and deck where the ground shows, counted on
the picture from straight above against the drawing before the joints.

## What Changes

- A joint that uncovers ground, leaves a deck edge open, adds steps or lays a line over itself is given up, and
  its lines are drawn as they were before the joints.
- A line is not drawn straight past a bend of its own, and one that grows wider beside another deck does so only
  at the joint, on the side where a line leaves it there.
- The stub of a parapet at the tram bridge in Amsterdam is gone.
- A thread goes on by itself with the step that follows its own, so that the judging does not make a map open later.

Out of scope: railways, which stay as they are; the bake and the file formats.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: a joint is judged by what is drawn.

## Impact

- `viewer/joints.js`, `viewer/roads.js`, `viewer/meets.js`, `viewer/road-room.js`, `viewer/drape.js`, new `viewer/judge.js`;
  `viewer/pool.js`, `viewer/prepare.js`, `viewer/prepare-worker.js`, `viewer/main.js`.
- `docs/viewer-drawing.md`.
- No file format change and no new dependency.
