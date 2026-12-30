# Tasks

Say before each measurement what counts as good, as the project's checks ask. Drawn light means `?light=1` with the screen of a telephone.

## 1. Before

- [x] 1.1 Create `change/105-tiles-on-telephone` from the base branch in the project root. Verify that `git log -1` shows the base's tip and `git status` lists only uncommitted OpenSpec changes.
- [x] 1.2 Let `viewer/tools/memory.mjs` open a set of tiles, with and without terrain, and move on to another window. Verify by its tests, and that the line of a joined map is what it was.
- [x] 1.3 Measure drawn light, in turn and at least three times each: Bangkok as a set of 10 km, as a joined map and as the set of 100 km, each set as baked and with enhanced data. Note the opening, the move to a window that shares half its tiles, the move to one that shares none, the rest, and the frame time in a flight. Verify that `acceptance.md` holds medians and spreads.
- [x] 1.4 Find what holds the peak of each phase: bytes of files, merged layers, threads, buffers, two maps at once. Verify that the shares explain at least four fifths of the peak, or name what is unexplained.

## 2. Repairs

Take them in the order of the shares found. After each one run the one measurement that shows it, keep it only if it is better by more than the spread, and update the topic document.

- [x] 2.1 Let a set give back the bytes of its tiles and read them again when a switch needs them. Verify with the terrain switched off and on, another look, a lost graphics context, and a tile that was baked anew meanwhile.
- [x] 2.2 Lower what lies in memory at once while the view moves on, and read no tile twice that is still held. Verify that the picture is never empty and that no tile outside the new window is held at rest.
- [x] 2.3 Compare windows of 10, 8, 6 and 4 km drawn light by memory, time, number of moves on one flight, and pictures from 200 m, 1 km and 3 km above the ground. Choose one and give the reason, or keep 10 km.
- [x] 2.4 Look for what the enhanced data cost a set beyond what they cost a joined map, in time and in memory. Repair what has a cause; name the rest with its numbers.

## 3. After

- [x] 3.1 Repeat 1.3. Verify that no phase of any of the maps takes more memory or time than before beyond the spread, on the joined maps of Tokyo, Osaka and Boston too.
- [x] 3.2 Shoot the named views of the test areas in full before and after. Verify that they are the same, and that the sets still give the picture of the joined file.
- [x] 3.3 Open the sets of Tokyo and Bangkok drawn light, open every picture, and judge them against the `visual-acceptance` spec. Name every view not taken.
- [x] 3.4 Run the project's checks for what changed. Verify that all pass, and list in `acceptance.md` what was dropped, what was not checked and that no real telephone was tried, if none was.
