# Tasks

## 1. Branch

- [x] 1.1 Create `change/77-steady-picture` from `main`; verify that `git log -1` shows the tip of
  `main`, that it holds `viewer/paints.js` and `viewer/card-pictures.js`, and that `git status` lists
  nothing but uncommitted OpenSpec changes.

## 2. The recorder

- [x] 2.1 `viewer/tools/record.mjs`: a flight (area, view or camera, look, movement, size of a step,
  number of frames) frame by frame; the pixels that blink by the rule of the proposal; per flight the
  share, the mean and the worst squares of 40 × 40 pixels; a strip of six frames, enlarged, of each of
  the worst places. Verify with its test on made-up frames (a blink, a moving edge, a slow change of
  light) and by the four flights of the proposal, which must mark the same places.
- [x] 2.2 The same flight at the page's own speed (keys, wheel, drag, "Fly over"), about 30 frames a
  second. Verify that a flight over the border of a level of detail shows the frame of the change.
- [x] 2.3 The sweep for holes with the sky in a colour of its own. Verify with a block of the ground
  left out on purpose: it is found.
- [x] 2.4 Frames and strips go into a folder under `data/` and are deleted by the tool when the
  flights have been judged (`--clean`), also after a run that was broken off. Verify that the folder is
  empty after both.
- [x] 2.5 `docs/testing.md`: how to record, what is marked, how to look through it. Verify that the
  commands run as written.

## 3. What there is

- [x] 3.1 Record Bangkok, Kamikochi, Tokyo, Osaka and Boston in the three looks: from afar, near by
  and 50 m over the ground; forward, sideways, turning, rising, zooming. Verify that `acceptance.md`
  has a row per flight with its numbers.
- [x] 3.2 Sweep the five areas for holes, in both levels of detail. Verify that the hole of Bangkok is
  found, or that the record says where it was looked for.
- [ ] 3.3 Look at every strip and every fifth frame. Verify that `acceptance.md` lists each kind of
  fault with its place, its look and its cause as far as it is known. Open: of the flights
  before the fixes only the worst places were looked at (`acceptance.md`, "Not tested").

## 4. The causes, one at a time

Each with a test where Node can show it, `docs/viewer-drawing.md` in the same step, and the flights of
its places recorded again: the place no longer blinks and no other flight has become worse.

- [x] 4.1 Holes in the ground.
- [x] 4.2 Depth far away.
- [x] 4.3 Surfaces in one plane: walls, roofs, decks, piers.
- [x] 4.4 Crowns in one another, trees that come and go.
- [x] 4.5 Things narrower than a pixel.
- [x] 4.6 Levels, small houses and shadow maps that change in one frame.
- [x] 4.7 Patterns that shimmer.
- [x] 4.8 Whatever else 3.3 lists; what stays is named with the reason.

## 5. Checks

- [x] 5.1 The project's checks named in AGENTS.md that cover the viewer; all exit 0.
- [x] 5.2 All flights of 3.1 recorded again and looked through by someone who did not write the fixes.
  Verify that no square has a pixel that blinks in more than 2 of 40 frames, or that the record says
  why it may.
- [x] 5.3 Every named view of the five areas in the three looks, before and after, looked at; what
  differs is explained in `acceptance.md`.
- [x] 5.4 Before and after on this machine: frames a second of "Fly over" on both graphics cards, the
  time to open Tokyo and Bangkok, the time of a change of the look, memory. Verify that they are in
  `acceptance.md`.
- [x] 5.5 Delete all frames, strips and trial copies. Verify that the recorder's folder is empty and
  `git status` lists no picture.
- [x] 5.6 List in `acceptance.md` what was not tested.
