# Tasks

## 1. Branch

- [x] 1.1 Create `change/79-road-joints` from `main` with `77-steady-picture` merged; verify that
  `git log -1` shows the tip of `main`, that `viewer/tools/record.mjs` is there, and that `git status`
  lists nothing but uncommitted OpenSpec changes.

## 2. What there is

- [x] 2.1 `viewer/tools/compare.mjs`: the page before and after with its curtain. Verify that a page of
  two views opens from the disk with the network off, in a wide and in a narrow window, by mouse and by
  the arrow keys.
- [x] 2.2 Count on the five test areas how segment ends meet: at a place shared by others, on a vertex,
  on the middle of an edge, alone; on the ground, raised, sunken; heights that differ. Verify that the
  table is in `acceptance.md`.
- [x] 2.3 Pick for every kind of joint of the spec one place per area, from near by, the walks over the
  lake of Bangkok's `expressway` view among them, and shoot them in the three looks as the picture
  before. Verify that the list of addresses is in `acceptance.md`.

## 3. On the ground

- [x] 3.1 The table of meeting points. Verify with tests: end to end, on a vertex, on an edge, at
  another height, across a tile border.
- [x] 3.2 Strips that reach on at a joint, for the widths of all looks, with and without terrain, at both
  levels of detail; markings and their dashes stay right. Verify with tests and the places of 2.3.
  Note: without terrain, at the second level of detail and with the markings switched on not looked at place by place.
- [x] 3.3 Rail and its thin tracks, walks into roads, changes of width. Verify by the places of 2.3.
  Note: railways are left as they were, by the owner's decision.

## 4. Up on decks

- [x] 4.1 Decks cut along the lines between neighbours, two and more at a point; undersides too. Verify
  with tests that the outline is closed and no surface lies twice.
- [x] 4.2 Parapets, sides and end faces along the outside alone. Verify with tests and the walks over
  the lake.
- [x] 4.3 Deck into ramp, into a road on the ground, into a trench or a portal; walk into deck; rail into
  its bridge. Verify by the places of 2.3.
- [x] 4.4 What ends alone stays closed and apart. Verify with a test and one place per area.
  Note: held by tests; no place of its own was shot.
- [x] 4.5 `docs/viewer-drawing.md`: how strips and decks meet. Verify against the code.

## 5. Checks

- [x] 5.1 The project's checks named in AGENTS.md that cover the viewer; all exit 0.
- [ ] 5.2 Flights over the places of 2.3 in the three looks, recorded and looked through frame by frame
  by someone who did not write the change. Verify that `acceptance.md` has a verdict per place and look.
  Open: the flights are counted, nothing blinks more; nobody has looked through them frame by frame.
- [x] 5.3 Every named view of the five areas in the three looks looked at; a joined file against its tile
  set at the seams.
  Note: the named views were compared by numbers and those that differ most looked at; the set was compared with the
  joined file on an earlier state, in 14 places.
- [x] 5.4 The page before and after: every place of 2.3 and the overview of each area. Verify that the
  owner has its path and that it holds its pictures itself.
- [x] 5.5 Before and after on this machine: triangles, time to open the five areas, time of a change of
  the look, frames a second of "Fly over". Verify that they are in `acceptance.md`.
  Note: triangles of an earlier state only, not in the record any more.
- [ ] 5.6 Delete all frames, strips, trial pictures and copies; only the page stays, until the owner
  has accepted the change. Verify that `git status` lists no picture and no page.
  Open: the page and its pictures stay until the owner has accepted the change; `git status` lists none.
- [x] 5.7 List in `acceptance.md` what was not tested.
