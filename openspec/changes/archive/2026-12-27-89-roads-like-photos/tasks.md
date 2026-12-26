# Tasks

`docs/road-construction-rules.md` is the draft to work from, not a list to fulfil. By the design's decisions 1 and 2 a rule may be
changed, narrowed to a special case or dropped when its places say so. What counts is that a place looks roughly like its
photograph and that none gets worse.

## 1. Branch and what is there

- [x] 1.1 Create `change/89-roads-like-photos` from `main`; check that `git log -1` shows the tip of `main` and that `git status`
  lists nothing but uncommitted OpenSpec changes and the untracked documents that were there before.
- [x] 1.2 Keep what was before: the sets and joined files of the five areas and Kobe, the grid strips, and a copy of `viewer/` below
  `data/`. Verify that the copy opens Osaka from the kept files.

## 2. Places and pictures

- [x] 2.1 Collect the pictures of the 18 places of `acceptance.md` below `data/`, one or more each, with source, author, licence and
  address in a list. Look at every one. Verify that each shows what its features speak of; a feature no picture shows is taken out.
- [x] 2.2 Choose six more places, two each in Osaka, Boston and Bangkok, among them an interchange, a roundabout and a bridge with
  walks; write their pictures and features into `acceptance.md`. Verify that they are written before task 3.1 begins. They are not
  used to tune anything.
- [x] 2.3 `viewer/tools/compare.mjs`: pictures of the real place beneath a pair, with credit, features and verdict, inside the page;
  an error for a picture that cannot be read. With tests, and `docs/testing.md`. Verify that a page with three places opens from the
  disk with the network off and shows all of it.
- [x] 2.4 Shoot all 24 places before, from above and from the direction of a photograph. Verify that `acceptance.md` has the verdict
  before for each, given by looking at the pair.

## 3. Stage A: widths and heights in the bake

- [x] 3.1 Lanes of the bridge rows joined to the segments by source record and stretch, the width span from them, the settings with
  their checks, the lengths in the report. Verify with a test for every scenario of `bake-segments`, and that Tenjinbashi's
  roadway is some 17 m wide in the file and the one-lane ramps of Minatomachi 4.3 m.
- [x] 3.2 One height across a bridge. Verify with a test for every scenario, and that on Boston University Bridge the walks have the
  height of the road at every vertex, within a decimetre.
- [x] 3.3 A level that only orders the drawing, and the street over an underpass. Verify with tests, that no vertex of Tenjinbashi's
  stairs is above its sidewalk, and that Massachusetts Avenue lies flat over Commonwealth Avenue (`42.3491, -71.0887`).
  Not built: the rule for the street over an underpass was dropped. The avenue rises by 1.1 m over the opening (`acceptance.md`).
- [x] 3.4 Bake the five areas with the usual tiles, with another edge and with chunks of another size. Verify that the lines are the same
  in all, that only widths, heights, the vertices they add or drop and anchors differ from the files of before, and that the
  bytes per area, before and after, are in `acceptance.md`.
- [x] 3.5 Look at the places of D1 to D5 beside their pictures and at the ten bridges per area whose width or height changed most.
  Verify that each has a verdict and none is worse; a rule that made one worse is changed, narrowed or dropped and that is noted.
- [x] 3.6 New bake cases in `devkit/` (a bridge with lanes and walks, stairs of a higher level, a street over an underpass);
  `docs/bake-layers.md`, `docs/configuration.md`. Verify that recorded outputs of other cases change only for reasons named in
  `acceptance.md`. Not made: the case of the street over an underpass, whose rule was dropped.

## 4. Stage B: a bridge as one deck

- [x] 4.1 Look at what the joining that exists makes of the new widths and heights, before any new code. Verify that `acceptance.md`
  lists the bridges of the 24 places that are one deck now and those that are not, each with its reason.
- [x] 4.2 One deck, one underside, parapets at the outer edges for the rest, in all three looks. Verify with tests and at Tenjinbashi,
  Longfellow Bridge, Boston University Bridge and Memorial Bridge beside their pictures.
- [x] 4.3 Piers for a deck: none for a walk on it, banks and islands first over water, the longest span in a table. Verify with tests, at
  Tenjinbashi, Rama VIII Bridge and Tenmabashi, and by a count of piers standing on a drawn road, walk or railway in the five areas,
  tried first on the files of before: 0.
- [x] 4.4 Verify that real gaps stay: Phra Pok Klao Bridge, the Leverett Connector beside Zakim Bridge, and five pairs of
  expressway decks in Osaka and Tokyo, each looked at.
- [x] 4.5 Measure the bytes of `[infrastructure] types = ["bridge"]` on the five areas, per file and per set, and show Ebisubashi with
  its outline filled. Verify that both are in `acceptance.md` for the owner to decide; the shipped setting stays as it is.
- [x] 4.6 The kept places and every bridge place in the three looks; `docs/viewer-drawing.md`. Verify that no place is worse.

## 5. Stage C: junctions on the ground

- [x] 5.1 The plain junction as one surface with rounded corners, its roads ending at it, its markings ending before it, and the old
  drawing where no sound outline comes out. Verify with tests (T, cross, acute Y, skewed, two close together, input in another order)
  and at the junctions of Massachusetts Avenue and both ends of Tenjinbashi.
- [x] 5.2 Clusters as one surface with green, buildings and water kept. Verify at Kenmore Square, Asok, Honmachi and Charlesgate; where it
  does not look right, keep the old drawing for that kind and say so.
- [x] 5.3 Roundabouts and wide streets. Verify at Democracy Monument, Victory Monument, Midosuji and Asok, and by looking at twenty of the
  rings found in Bangkok, Boston and Osaka that they are roundabouts.
  Not built: neither got a case of its own, so no rings are found and the twenty were not looked at. The four rings and the wide
  streets among the places were; Victory Monument and Asok stay partly like.
- [x] 5.4 Count the junctions by case and those left in the old drawing, per area. Verify that ten of those left per area were looked at
  and that a kind that is frequent among them has a decision.
- [x] 5.5 The kept places and every junction place in the three looks; `docs/viewer-drawing.md`. Verify that no place is worse.

## 6. Stage D: special cases

- [x] 6.1 For forks and ramps (Minatomachi, Bowker Overpass), stacked decks (Tenmabashi) and footbridge networks (Umeda, Victory
  Monument) look first at what the stages before left wrong. Verify that `acceptance.md` says for each whether a case of its own is worth it.
- [x] 6.2 Build those that are, each as decision 2 of the design asks. Verify for each its places beside their pictures, its lines of
  code and how many places of the five areas it applies to; one that fails is taken out again.
- [x] 6.3 The GLB export (`glb/src/road_room.rs`, `decks.rs`, `joints.rs`, `ground.rs`) draws decks, piers and junctions as the plain
  look does. Verify with its tests and with `viewer/tools/compare-glb.mjs` over every named view of the five areas; a view over the
  limit of the spec is named in `acceptance.md` with its cause.

## 7. The whole

- [x] 7.1 Correct `docs/road-construction-rules.md` and the specs of this change to what was built: rules changed, narrowed, dropped,
  special cases, thresholds. Verify that no statement in them is untrue of the code.
- [x] 7.2 Bake the five areas with their terrain and the grid strips, and compare both tile modes with the files of before. Verify
  that the joined file and the tile set give the same picture at ten of the places, and that the new files open and stand ready.
- [x] 7.3 Shoot every named view of the five areas and look at every picture. Verify one row per view in `acceptance.md` and that none is
  worse.
- [x] 7.4 Time and memory: Tokyo's bake and the opening of the five areas, once before and once after. Verify that the numbers are in
  `acceptance.md`, and the cause of anything more than a tenth worse.
- [x] 7.5 The page before and after of all 24 places in the three looks, with the curtain, the pictures of the real places, the
  features and the verdicts. Verify that every place is in it, that it opens from the disk, and that its path is in `acceptance.md`.
- [x] 7.6 The last judgement: go through the page place by place as someone who knows only the photograph. Verify that every place is
  "like", or "partly like" with what is missing and why, that none is worse, and that a place that fails is repaired and not reported.

## 8. Checks

- [x] 8.1 The checks named in AGENTS.md for `native/`, `devkit/`, `reader/` and `viewer/`, and the tests of `glb/`; all exit 0.
- [x] 8.2 Write into `acceptance.md` what was not tested and which places stay unlike their pictures.
