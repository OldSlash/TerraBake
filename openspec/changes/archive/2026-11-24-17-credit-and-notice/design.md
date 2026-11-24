# Design

## Context

See proposal.md for why. The viewer's `#strip` element at the bottom of the page holds the
credit line, the licence link and the hash, filled from the file's header when the file is
read. `?still=1` is screenshot mode: the screenshot tool sets it on every shot, and the
viewer then keeps changing numbers off the screen and does not show the class switches.
The screenshot tool reads the top of `#strip` to count differing pixels above it for
`--compare`, and fails a shot whose bottom 40 rows are empty.

`notice_text` in the bake command writes the notice. Its "How this file was made" part is
four fixed lines: the tool and its source, a summary of the building steps, the settings
as JSON, and the page the credits are worded after.

Read for this change: ODbL 1.0, sections 4.3 (notice for a publicly used produced work,
no place given), 4.6 (offer the whole derivative database or the method) and 4.7 (no
technical measures without an open copy beside); the OpenStreetMap Foundation's
attribution guidelines, sections 1.3, "Interactive maps" and "Computer games and
simulations"; CC BY 4.0, section 3(a)(2) (any reasonable manner for the medium).

## Goals / Non-Goals

**Goals:**
- Nothing covers the map in the viewer, and the credit and hash stay one click away.
- Every screenshot looks as now.
- The notice says nothing about the bake that the settings and the tool's source do not.

**Non-Goals:**
- A credit layout for a game; the game's own work.
- Any change to the screenshot tool or its checks.

## Decisions

### The button shows and hides the existing strip

The button toggles the same `#strip` element instead of opening a second panel, so the
credit has one place on the page and the screenshot tool's reading of the strip's top
stays as it is. The button sits in the bottom-right corner: the top-left holds the
counters and the legend, the top-right the class switches.

Alternatives:
- No credit in the viewer at all. Rejected: the hash on screen is what ties a picture to
  its file.
- Show the strip at start and collapse it after five seconds or on the first pan, as the
  guidelines describe for interactive maps. Rejected: a timer and interaction hooks for a
  page that runs only on this machine, where ODbL section 4.3 asks for no notice.
- Take the strip off the screenshots too. Rejected: the screenshot tool would need a new
  way to split the `--compare` count and the empty-strip check would go, and a screenshot
  is the picture most likely to leave the machine.

### Screenshot mode is `?still=1`

The strip shows without a click when `?still=1` is given. The screenshot tool already sets
it on every shot (read in `viewer/tools/shoot.mjs`), and it already means "a picture is
being taken". A separate parameter would need a change in the tool for the same result.

### The notice loses the summary instead of gaining one per layer

Alternative: each layer adds its own lines to the summary, so it cannot fall behind the
code. Rejected: as long as city files stay open, the file itself meets ODbL section 4.6
(the whole derivative database is offered), so the summary is not owed; a summary in
words leaves out most rules whatever its length, while the settings already list every
number the bake used and the tool's name and version say which rules ran. Read: the Tokyo
notice baked on 2026-11-23 and `notice_text`.

## Risks / Trade-offs

- [Someone later packs city files into a game archive that hides them] → `DATA-LICENSE.md`
  states that files stay open; ODbL section 4.7 then asks for an open copy beside them.
- [The notices in `data/baked/` keep the old summary until the next bake] → the tasks bake
  every area again; the city files come out byte for byte the same, only the notices
  change.
- [A map shown without its file, for example in a video, owes an offer of the file] →
  stated in `DATA-LICENSE.md`; nothing in the tool does it.

## Migration Plan

Bake every area again after the change; compare the SHA-256 of each city file with the
one before.
