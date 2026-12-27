# Tasks

`docs/hill-placement-rules.md` is the draft to work from, not a list to fulfil: a rule may be changed, narrowed to a special case or
dropped when its places say so. What counts is that a place looks roughly like its photograph and that none gets worse.

## 1. Branch and what is there

- [x] 1.1 Create `change/90-hills-like-photos` from `main` with `89-roads-like-photos` merged; check that `git log -1` shows the tip of
  `main` and that `git status` lists nothing but uncommitted OpenSpec changes and `docs/hill-placement-rules.md`.
- [x] 1.2 Keep a copy of `viewer/` below `data/`. Verify that it opens Porto from the baked file.
- [x] 1.3 A counter for the four faults, over any baked map: roofs less than a storey above the highest ground of their outline, ground over
  a roof, streets off the drawn ground, water that climbs. Verify that on the viewer of before it gives the numbers of
  `docs/hill-placement-rules.md`, or correct the document. It says where to look and accepts nothing.

## 2. Places and pictures

- [x] 2.1 Collect the pictures of the eleven places of `acceptance.md` below `data/` with source, author, licence and address, and find the
  view of the river in Porto that is missing. Look at every one. Verify that each shows what its features speak of; a feature no picture
  shows is taken out.
- [x] 2.2 Choose three more places on hills, one each in Tokyo or Kobe, in Lisbon or Porto and in Boston, with pictures and features, before
  any code. Verify that they are in `acceptance.md`. They tune nothing.
- [x] 2.3 Shoot all fourteen before, from the direction of a photograph and from above. Verify that each has its verdict before.

## 3. Houses

- [x] 3.1 The foot along the whole outline, and the three ways to the roof of the design's decision 5, side by side on one page for Guindais,
  Alfama, Rua da Bica, Positano and Beacon Hill. Verify that `acceptance.md` says which was taken and what the pictures showed.
- [x] 3.2 The way chosen, in all three looks, with windows and roofs that fit the new height. Verify with a test for every scenario of
  "House on a slope", and that no house on level ground in Bangkok has changed.
- [x] 3.3 Large buildings on steep ground: look at the twenty with the greatest rise in Porto, Positano and Monaco. Verify that
  `acceptance.md` says whether a case of its own is worth it, and if it is built, what it costs and helps.

## 4. Ground and streets

- [x] 4.1 The shaped ground beneath houses and streets, as plain functions. Verify with tests for every scenario of "One ground for everything"
  and "Nothing comes through a house", and with the counter: no ground over a roof in Lisbon and Porto.
- [x] 4.2 The finer level near the camera, with 10 m and with 5 m. Verify that `acceptance.md` has the picture and the cost of both and the
  choice, that no gap shows between levels in a flight over Porto and Kobe (`viewer/tools/record.mjs`), and that Bangkok draws no more
  triangles than before.
- [x] 4.3 Streets even along, walks that climb with their street. Verify with a test for every scenario of "Street on a slope", and on Beacon
  Hill, Rua da Bica and the slope road of Kamikōchi beside their pictures.
- [x] 4.4 What lies between a street and the ground: nothing, a slope, a wall. Verify with tests, at Stelvio, Geiranger, Kitano and Bunker Hill,
  and that no bank covers a road in the hairpins.

## 5. Water, and what may be a case of its own

- [x] 5.1 Level water and falling rivers. Verify with a test for every scenario, at the bridge in Porto, that the streams of Kobe, Geiranger and
  Kamikōchi still fall, and by looking at every water area of the five test areas whose height changed by more than 1 m.
- [x] 5.2 Stairs as a pattern of treads, tried at Guindais and Kitano. Verify that `acceptance.md` says whether it was kept and why.

## 6. The whole

- [x] 6.1 The same in `glb/`. Verify with its tests and with `viewer/tools/compare-glb.mjs` over the named views; a view over the limit of the
  spec is named with its cause.
- [x] 6.2 Shoot every named view of the five areas with terrain and look at every picture; compare joined file and tile set at five of the
  places. Verify one row per view in `acceptance.md` and that none is worse.
- [x] 6.3 Time to open and memory of the five areas and of Porto and Kobe, once before and once after. Verify that the numbers are in
  `acceptance.md`, and the cause of anything more than a tenth worse on a test area.
- [x] 6.4 Correct `docs/hill-placement-rules.md` and the specs of this change to what was built, and update `docs/viewer-drawing.md` and
  `docs/glb.md`. Verify that no statement in them is untrue of the code.
- [x] 6.5 The page before and after of all fourteen places in the three looks, with the curtain, the pictures of the real places, the features
  and the verdicts. Verify that every place is in it, that it opens from the disk, and that its path is in `acceptance.md`.
- [x] 6.6 The last judgement: go through the page place by place as someone who knows only the photograph. Verify that every place is "like", or
  "partly like" with what is missing and why, that none is worse, and that a place that fails is repaired and not reported.

## 7. Checks

- [x] 7.1 The checks named in AGENTS.md for `viewer/`, and the tests of `glb/`; all exit 0.
- [x] 7.2 Write into `acceptance.md` what was not tested and which places stay unlike their pictures.
