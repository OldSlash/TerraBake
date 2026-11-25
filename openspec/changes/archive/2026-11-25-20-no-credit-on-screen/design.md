# Design

## Context

See proposal.md for why. After changes 17 to 19 the page holds a `#strip` element (the
city file's credit line, the terrain credit when terrain is on, "Data: ODbL" with its link,
the file's SHA-256) and an "ⓘ" button that shows and hides it; `?still=1` shows the strip
without the button. The screenshot tool reads the strip's top from the page, fails a shot
whose bottom 40 rows are empty (`creditStripFilled` in `viewer/tools/png.mjs`), and with
`--compare` fails a view only for differing pixels above the strip, because the hash in
the strip changes with every bake. `shots.json` already records the SHA-256 of the city
file of each shot, and of the terrain file when terrain is on. In every 1600 × 1000 shot of
the runs of changes 17 to 19 the strip's top is row 934.

## Goals / Non-Goals

**Goals:**
- No credit, licence or hash text on the page, in any mode.
- Screenshots that show only the map and the counters, compared over the whole picture.

**Non-Goals:**
- Any change to what a baked file or its notice holds.

## Decisions

### The button goes with the strip

A button whose only job is to show the credit has no use once the credit is off the
screen, and the owner asked for the whole text to go. Alternative: keep "ⓘ" for the
interactive page and drop only the screenshot strip; rejected for that reason. The credit
can still be read in the file (`citybake dump`, the notice file).

### The hash moves to the record

The hash on screen tied a picture to its file. `shots.json` already gives the SHA-256 of
the files each shot shows (read in the record of run `17/all`), and the page keeps it in
`window.viewerState.sha256`, where the tool reads it. The general check "the right file's
hash" is judged from the record.

### The comparison covers the whole picture

The strip was the only part of a picture that changed between two bakes of the same
data. Without it nothing on screen depends on the bake run, so `--compare` compares every
pixel and fails a view on any difference. Alternative: keep a cut at a row; rejected,
there is nothing left to cut away.

### One switch from the old accepted sets

The accepted sets up to change 19 carry the strip. Once, for this change, the new plain
shots are compared with the newest accepted set above row 934 with the existing
`pixelDifference(a, b, rows)`; zero differing pixels there shows that only the strip went.
The new pictures then become `data/screens/accepted/20/`, the base for later comparisons.

## Risks / Trade-offs

- [A screenshot shared outside this machine carries no credit] → `DATA-LICENSE.md` already
  says that whoever shows a map to other people credits it where they look for credits;
  the person who shares a picture adds the credit next to it.
- [GSI's terms want the source named on processed terrain] → that applies when the map is
  shown to others; the terrain file's header and notice carry the wording.
