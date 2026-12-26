# Tasks

## 1. Branch

- [x] 1.1 Create `change/87-steady-fog` from `main`; verify that `git log -1` shows the tip of `main`
  and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. The fog

- [x] 2.1 `viewer/fog.js`: the distance of the fog, the far plane, the slider's scale, the fog of the plain
  look. Verify with tests.
- [x] 2.2 The three looks and the shapes of a GLB take it and end in the colour behind. Verify by pictures
  of a city and of mountains in every look.
- [x] 2.3 The far plane and the held views. Verify that a moving camera draws what a selection made anew
  draws.

## 3. The setting

- [x] 3.1 `?fog=` in `params.js`. Verify with tests.
- [x] 3.2 The tool and its slider, in 24 languages. Verify by the mouse in the browser and with
  `check-words.mjs`.

- [x] 3.3 The houses of the natural look without shadows. Verify by pictures before and after and with a test
  that fails without the repair.

## 4. Documents

- [x] 4.1 `docs/viewer.md` and `docs/viewer-drawing.md`. Verify that the numbers are those in the code.

## 5. Checks

- [x] 5.1 Triangles and frame time before and after on the five test areas. Verify that the table is in
  `acceptance.md`.
- [x] 5.2 Every named view taken and looked at; one row per view in `acceptance.md`.
- [x] 5.3 The project's checks named in AGENTS.md that cover the viewer; all exit 0.
- [x] 5.4 List in `acceptance.md` what was not tested.
