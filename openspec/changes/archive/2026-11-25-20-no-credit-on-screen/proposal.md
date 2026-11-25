# Proposal: 20 no credit on screen

## Why

The owner asked for the credit text to be taken off the map altogether. Change 17 only
moved it behind a corner button and kept it in a strip on every screenshot, and change 18
added the terrain credit to that strip. Nothing asks for it on screen: the viewer and its
screenshots stay on this machine, and ODbL asks for a notice only when a map is shown to
other people (section 4.3). The credit stays where it is owed: in the header of every
baked file and in its notice, and `DATA-LICENSE.md` already says how a map shown to other
people is credited.

Problems this solves:

- A strip of credit text covers the bottom of every screenshot.
- The viewer carries a button whose only job is to show that text.
- The screenshot tool fails a picture without the strip, and splits its comparison at the
  strip, so the text cannot simply be left out.

## What Changes

- The viewer draws no credit line, no terrain credit, no "Data: ODbL" link and no file
  hash, in any mode: the strip and the "ⓘ" button go. The loaded file's SHA-256 stays in
  the page's state (`window.viewerState.sha256`), where the screenshot tool reads it.
- The screenshot tool drops its credit-strip check and compares the whole picture with
  the accepted one; any differing pixel fails the view. `shots.json` keeps the SHA-256 of
  the city file (and of the terrain file) of every shot, which is now how a picture is
  tied to its file.
- New accepted images without the strip, after a one-time check that the new pictures
  differ from the newest accepted ones only where the strip was.

Out of scope: the credit in the file headers and in the notices (unchanged); the rule in
`DATA-LICENSE.md` for maps shown to other people (unchanged); how a game shows its credits.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: no credit, licence or hash text on screen, in any mode.
- `visual-acceptance`: no credit-strip check; the file's hash is checked in `shots.json`;
  the comparison covers the whole picture.
- `project-checks`: the screenshot tool's tested checks no longer include the strip.

The requirements that changes 18 and 19 add ("Terrain only on request", "Terrain does not
change views without it", "Markings only on request", "Markings do not change views
without them") compare pictures "above the credit strip". They are not in the main specs
until those changes are archived; this change is revised to modify them before it is
applied (task 1.2).

## Impact

- Code: `viewer/index.html`, `viewer/main.js`, `viewer/params.js` (a comment),
  `viewer/tools/shoot.mjs`, `viewer/tools/png.mjs` and their tests
  (`viewer/tools/png.test.mjs`, `viewer/tools/shoot.test.mjs`).
- Docs: the viewer and screenshot parts of `docs/ARCHITECTURE.md`; the ODbL rule and the
  `--compare` note in `AGENTS.md`.
- Pictures: every new screenshot differs from the accepted sets in the bottom rows where
  the strip was; a new accepted set replaces them as the base for comparisons.
- Order: the change touches the same viewer and screenshot files as changes 18 and 19,
  which are applied but not committed. It is applied after both are committed and
  archived, on a branch from change 19's commit.
