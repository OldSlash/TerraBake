# Proposal: 17 credit and notice

## Why

The viewer covers the bottom of the map with a strip holding the credit line, the licence
link and the file's hash, on every frame. A game that draws a baked file must not have to
do that, and nothing asks for it: ODbL 1.0 asks for a notice only when a map is shown to
other people (section 4.3), says nothing about where it goes, and the OpenStreetMap
Foundation's attribution guidelines (adopted 2021-06-25, section "Computer games and
simulations") accept a start screen, a credits page or a menu. The project's own statement
of the data licence still says that whoever shows a baked file shows the credit line, which
reads as "on the map".

The notice next to each city file ends with a hand-written summary of the bake's steps. It
was written for buildings and was not updated as roads, bridges, walls, land use, water and
forest were added, so it is now incomplete. The data licence statement calls that summary
the description of how the data was altered that ODbL's share-alike asks for. It is not
needed for that: a city file is handed on whole and readable, and the file itself is the
copy of the whole database that share-alike asks to be offered (section 4.6). That holds
only while files are not encrypted or locked, which nothing states yet.

Problems this solves:

- The credit covers the map in the viewer, and the licence statement suggests every
  product must do the same.
- The notice describes the bake wrongly by leaving most of it out.
- The rule that city files stay open, on which the share-alike offer rests, is not written
  down.

## What Changes

- The viewer hides the strip. A small button in the bottom-right corner shows and hides
  the credit line, "Data: ODbL" with its link and the file's SHA-256. In screenshot mode
  (`?still=1`, which the screenshot tool always sets) the strip is shown as now, without
  the button, so every screenshot still carries the credit and the hash.
- The notice drops the hand-written summary of the bake's steps. "How this file was made"
  keeps the tool's name and version, where its source is, every setting, and the page the
  credits are worded after.
- `DATA-LICENSE.md` states:
  - a city file is never encrypted or locked; whoever hands it on, a game included, hands
    it on in that open form with its notice next to it, and the file itself is then the
    copy that ODbL's share-alike asks to be offered;
  - whoever shows a map drawn from a baked file to other people credits it where those
    people look for credits: in a corner of the map, on a start or credits screen, or in
    a menu; whoever shows such a map without handing on the file (a video, a stream, a
    page drawn on a server) offers the file separately, for example by a download link.

Out of scope: the city file and its format (no field changes, no new version); the credit
line itself and how it is built; the screenshot tool, its checks and the visual acceptance
rules, which keep the strip; publishing the tool's source (the notice keeps saying "not
published yet"); how a game shows its credits.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: the credit, the licence link and the hash sit behind a corner button, and show
  in a strip in screenshot mode.
- `licensing`: the data licence statement says that city files stay open and travel with
  their notice, and where a shown map is credited.

## Impact

- Code: `viewer/index.html` (the button, the strip hidden by default),
  `viewer/main.js` (screenshot mode shows the strip, the button toggles it),
  `src/citybake_cli/bake.py` (`notice_text` without the summary).
- Tests: `tests/test_bake.py` (the notice's "How this file was made" holds the tool, the
  settings and the credits page and nothing else).
- Docs: `DATA-LICENSE.md`; the viewer, `?still=1` and notice descriptions in
  `docs/ARCHITECTURE.md`; the ODbL rule in `AGENTS.md`.
- Baked files: a new bake writes the same city files byte for byte; only the notices
  change.
