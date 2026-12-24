# Tasks

## 1. Branch

- [x] 1.1 Create `change/78-keyboard-flight` from `main`; verify that `git log -1` shows the tip of
  `main` and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The motion

- [x] 2.1 Measure the present: metres a second with W held, from 50 m, 300 m and 3 km over the ground,
  in Bangkok, Tokyo, Kamikochi and one area above 2 500 m. Verify that the table is in `acceptance.md`.
- [x] 2.2 The motion as a class of `viewer/smooth.js`: wanted speed, smooth start and stop, smooth
  distance, any frame rate. Verify with tests for every scenario of the spec that needs no map.
- [x] 2.3 `keyboardFlight` uses it, with the distance to the drawn ground along the view; two keys at
  once, opposite keys, a window that loses the focus, a map without terrain, a tile set. Verify each by
  a run in the browser.
- [x] 2.4 `docs/viewer.md`: how the camera moves with the keyboard. Verify that the numbers in it are
  those in the code.

## 3. Checks

- [x] 3.1 The table of 2.1 again, and the way at 30, 60 and 120 frames a second. Verify against the
  spec's numbers in `acceptance.md`.
- [x] 3.2 A start, a stop, a turn and a flight over a ridge, recorded frame by frame: the way per frame
  has no jump. Verify that the frames are deleted after.
- [ ] 3.3 The owner flies over Bangkok and over the mountains and says whether the two starting values
  stay. Verify that the values chosen are in the code, the spec and the document.
  (Outstanding: the owner has not flown yet. The starting values are in all three; where to change
  them is in `acceptance.md`, 3.3.)
- [x] 3.4 The project's checks named in AGENTS.md that cover the viewer; all exit 0.
- [x] 3.5 List in `acceptance.md` what was not tested.
