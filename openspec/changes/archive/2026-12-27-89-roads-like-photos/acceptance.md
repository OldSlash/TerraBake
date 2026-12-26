# Acceptance

Begun before the work: the places, what is looked for in each, and how they look today. Everything else is filled in by the tasks.

## How a place is judged

The drawing is held beside the pictures of the real place, from about the same direction. Each feature is "yes", "partly" or "no".
The place is **like** when none is "no" and at most one is "partly", else **partly like** or **not like**. Roughly alike is enough:
no comparison by pixels, no railings, lamps or stones. A counter does not judge a place.

A feature that its pictures turn out not to show is taken out in task 2.1.

## The places

"Today" is the first look at the drawing of before, in the natural look with terrain. Task 2.4 gives the verdict in all three looks.
The pictures are listed in `docs/road-construction-rules.md`.

| Place | Where | What the pictures show | Today |
|---|---|---|---|
| Tenjinbashi, Osaka | 34.6914, 135.5118 | road and both walks are one deck; roadway of five lanes; stairs and spiral ramp end level with the walk; supports at the banks and the island, none between; parapets outside only | not like |
| Tenmabashi, Osaka | 34.6914, 135.5165 | two decks above one another; the lower one is one deck with its walks; few supports in the river | not like |
| Minatomachi, Osaka | 34.6680, 135.4957 | ramps clearly narrower than the expressway; paved wedge where a ramp leaves; decks run on in smooth curves | partly like |
| Ebisubashi, Osaka | 34.6691, 135.5013 | one broad deck; it widens to a round place in the middle; no support in the water | not like |
| Honmachi, Osaka | 34.6826, 135.5006 | wide main carriageway with a side road on either side; rows of trees between them; the crossing is one surface | partly like |
| Umeda, Osaka | 34.7019, 135.4987 | broad footbridges that branch without parapets across; the junction beneath is one wide surface | not like |
| Longfellow Bridge, Boston | 42.3616, -71.0752 | roads, rails and walks are one deck; rails in the middle; supports far apart, at the towers | partly like |
| Zakim Bridge, Boston | 42.3689, -71.0633 | one very wide deck; the connector beside it is a bridge of its own; no supports under the main span | partly like |
| Boston University Bridge | 42.3527, -71.1106 | road and walks at one height; one deck; the railway passes beneath; no support on a roadway | not like |
| Charlesgate, Boston | 42.3497, -71.0915 | ramps leave the overpass without a step; supports beneath the middle of the deck; streets below pass freely | partly like |
| Massachusetts Avenue, Boston | 42.3503, -71.0893 | crossings are one surface; rounded corners; no lane line through them; crosswalks on every arm | partly like |
| Commonwealth Avenue underpass, Boston | 42.3491, -71.0887 | the upper street and its walks are flat; the lower roads go down between walls; they come close together before the opening | not like |
| Kenmore Square, Boston | 42.3488, -71.0955 | bus station on an island between the carriageways; planted strips stay; the fork to the east is one surface | not like |
| Victory Monument, Bangkok | 13.7649, 100.5383 | one broad ring of several lanes; roads join it without edges across; elevated railway passes beside it on single columns | partly like |
| Democracy Monument, Bangkok | 13.7567, 100.5018 | one broad ring around the monument; the wide avenue joins from both sides | partly like |
| Rama VIII Bridge, Bangkok | 13.7692, 100.4967 | one deck across the river; one pylon at a bank; no supports in the river | partly like |
| Memorial and Phra Pok Klao Bridges, Bangkok | 13.7391, 100.4980 | Memorial Bridge is one deck with its walks; two supports in the river; the bridge beside it stays apart | not like |
| Asok, Bangkok | 13.7370, 100.5612 | one very wide street with a painted divider; broad crosswalks; the railway passes above | partly like |

Kept for the end of each stage and not used to tune anything, chosen before task 3.1:

| Place | Where | What the pictures show |
|---|---|---|
| Awaza junction, Osaka (interchange) | 34.6813, 135.4857 | ramps narrower than the expressways; the expressways cross above one another without touching; paved wedges where the ramps leave; smooth curves |
| Naniwabashi, Osaka (bridge with walks) | 34.6926, 135.5074 | road and both walks are one deck; roadway of six lanes; the expressway passes above the northern end; few supports in the water |
| Harvard Bridge, Boston (bridge with walks) | 42.3546, -71.0912 | road and both walks are one deck; level from bank to bank; supports at even steps, no more than some two dozen |
| Kosciuszko Circle, Boston (roundabout) | 42.3214, -71.0516 | one broad ring around a green island; roads join it without edges across; rounded corners between the arms |
| 22 July Circle, Bangkok (roundabout) | 13.7422, 100.51405 | one ring of even width around the island; the streets join without edges across; the island with its green stays |
| Taksin Bridge, Bangkok (bridge with walks) | 13.7187, 100.5130 | a roadway on either side and the railway between them; two or three supports in the river; the walks lie on the road bridges |

## Pictures

56 pictures of the 24 places lie in `data/89/photos/`, each opened; `list.json` beside them names for each its source, author,
licence and address. 39 are photographs of Wikimedia Commons (CC BY, CC BY-SA), 8 the seamless photo of the Geospatial Information
Authority of Japan, 9 the orthophotos of 2021 of MassGIS. Honmachi, Umeda, Massachusetts Avenue, Awaza and Kosciuszko Circle
have the aerial image alone; the places in Bangkok have photographs alone.

- The photograph of Honmachi named before shows an entry to the expressway and not the crossing: left out.
- Democracy Monument, Memorial Bridge and Asok got further photographs, since those named before did not show the ring, the second
  support in the river and the railway above the street.
- Tenmabashi was moved to 34.6914, 135.5175, where the bridge stands.
- The number of supports of Taksin Bridge is what the photograph from the river shows, two rows; the banks lie outside it.

## Before

Two views of each place, from straight above and from about where a photograph was taken, in three looks: 144 pictures of the files
and the viewer of before in `data/89/before/`, every one looked at beside the photographs.

| Place | Features before, natural look (another look where it differs) | Before |
|---|---|---|
| Tenjinbashi, Osaka | road and both walks are one deck: no; the roadway is as wide as five lanes: no; stairs and the spiral ramp end level with the walk: no; supports at the banks and on the island, none in the water between: no; parapets at the outside only: no | not like |
| Tenmabashi, Osaka | two decks above one another: yes; the lower bridge is one deck with its walks: no; few supports in the river: no | not like |
| Minatomachi, Osaka | the ramps are clearly narrower than the expressway: no; a paved wedge lies where a ramp leaves: partly; the decks run on in smooth curves: yes | partly like |
| Ebisubashi, Osaka | one broad deck: no; it widens to a round place in the middle: no; no support in the water: no | not like |
| Honmachi, Osaka | a wide main carriageway with a side road on either side: partly; rows of trees or strips of green between them: yes; the crossing is one surface: no (model: the crossing is one surface yes; plain: the crossing is one surface yes) | partly like |
| Umeda, Osaka | the footbridges are broad: no; they branch without parapets across: no; the junction beneath is one wide surface: partly | not like |
| Longfellow Bridge, Boston | roads, rails and walks are one deck: partly; the rails lie in the middle: yes; supports far apart, about as at the arches: no | partly like |
| Zakim Bridge, Boston | one very wide deck: no; the connector beside it is a bridge of its own: yes; no supports under the main span: no (plain: one very wide deck yes) | partly like |
| Boston University Bridge | road and walks at one height: no; one deck: no; the railway passes beneath: yes; no support stands on a roadway: no | not like |
| Charlesgate, Boston | the ramps leave the overpass without a step: partly; supports beneath the middle of the deck: partly; the streets below pass freely: yes (plain: the ramps leave the overpass without a step no, plain: the streets below pass freely partly) | partly like |
| Massachusetts Avenue, Boston | the crossings are one surface: partly; rounded corners: no; no lane line runs through them: no; crosswalks on the arms: no (model: the crossings are one surface yes, model: no lane line runs through them yes; plain: the crossings are one surface yes, plain: no lane line runs through them yes) | partly like |
| Commonwealth Avenue underpass, Boston | the upper street and its walks are flat: no; the lower roads go down between walls: yes; they come close together before the opening: yes | not like |
| Kenmore Square, Boston | a bus station on an island between the carriageways: partly; the planted strips stay: partly; the fork to the east is one surface: partly; two carriageways, each of its own width: no (plain: a bus station on an island between the carriageways no, plain: the planted strips stay no) | not like |
| Victory Monument, Bangkok | one broad ring of several lanes: no; roads join it without edges across: partly; the elevated railway passes beside it on single columns: partly | partly like |
| Democracy Monument, Bangkok | one broad ring around the monument: partly; the avenue joins from both sides without edges across: partly (model: one broad ring around the monument yes, model: the avenue joins from both sides without edges across yes; plain: one broad ring around the monument yes, plain: the avenue joins from both sides without edges across yes) | partly like |
| Rama VIII Bridge, Bangkok | one deck across the river: partly; no supports in the river: no | partly like |
| Memorial and Phra Pok Klao Bridges, Bangkok | Memorial Bridge is one deck with its walks: no; two supports in the river: no; the bridge beside it stays apart: yes | not like |
| Asok, Bangkok | one very wide street with a painted divider: no; the crossing is one surface: partly; the railway passes above on single columns: partly | partly like |
| Awaza junction, Osaka (kept for the end) | the ramps are narrower than the expressways: partly; the expressways cross above one another without touching: yes; paved wedges where the ramps leave: partly; the decks run on in smooth curves: yes (plain: the ramps are narrower than the expressways no) | partly like |
| Naniwabashi, Osaka (kept for the end) | road and both walks are one deck: no; the roadway is as wide as six lanes: no; the expressway passes above the northern end: yes; few supports in the water: no | not like |
| Harvard Bridge, Boston (kept for the end) | road and both walks are one deck: yes; it is level from bank to bank: yes; supports at even steps, no more than some two dozen: yes | like |
| Kosciuszko Circle, Boston (kept for the end) | one broad ring around a green island: yes; the roads join it without edges across: partly; corners between the arms are rounded: partly | partly like |
| 22 July Circle, Bangkok (kept for the end) | one ring of even width around the island: yes; the streets join without edges across: partly; the island with its green stays: yes | like |
| Taksin Bridge, Bangkok (kept for the end) | a roadway on either side and the railway between them: yes; the roadways are bridges with no more than two or three supports in the river: no; the walks lie on the road bridges: partly | partly like |

## Rules changed, narrowed or dropped

| Rule | Place | What was seen | Decision |
|---|---|---|---|
| Street over an underpass: the street flat, the road beneath 6.5 m down | Commonwealth Avenue underpass | with the walks at the road's height the street is flat already, and the elevation data hold the cut in which the lower roads lie; the rule found 66 crossings in Boston, all over cuts the ground has, 20 in Osaka, 2 in Bangkok, and would have lowered the roads a second time | dropped, with its code |
| Lines of one outline are one bridge, whatever their level | Naniwabashi, Tenmabashi | an outline holds what crosses above it too: a crosswalk rose to the expressway 13 m above, the lower bridge of Tenmabashi to the upper | narrowed: the level counts, but for a walk one level off where the outline holds no road of its own level (Memorial Bridge), and for carriageways beside one another none of which lies over the other |
| A walk by an outline only where it holds both | Memorial Bridge, Shinjuku | the outline ends at the banks and the walk left its road there | widened: from an outline on the walk goes by its road for 400 m |
| The nearest road beside a walk gives its height | expressways of Osaka and Tokyo | a path on a street bridge took the height of the ramp beside it and went up and down by 13 m | narrowed: an expressway gives a walk nothing without an outline, and where the roads beside a line lie at other heights one after another it goes by none |
| Of carriageways of one outline the widest of the highest level leads | Zakim Bridge, south end | the leader comes down earlier than the ramp beside it, which was drawn into the ground: a hole in the road | changed: within a level the widest leads, between two levels the higher one at every place, and none climbs from a fixed end more steeply than it can |
| Carriageways are never brought together without an outline | Zakim Bridge, Rama VIII Bridge | with one they are one deck only when their heights agree and the strip between them is closed | kept, with one height and a strip of up to 10 m closed |
| A level is an order: a short stretch takes the height of its neighbours | Tenjinbashi | holds: 26 stretches in Osaka, 63 in Tokyo, 16 in Boston, 6 in Bangkok | kept; a link to a stair is level with its bridge, a stair rises no higher than what it leads to |
| Lanes count on the bridge alone | both ends of Tenjinbashi | the deck of 17 m met a street of 7 m in a step at its end | the width goes on for 30 m on the ground, where the drawing leads one width into the other |
| The plain look draws a road as wide as the file states | Kenmore Square, Longfellow Bridge | one field of asphalt 60 m wide; walks apart from their bridge | changed: every look draws the roads by the room they have |
| Supports at a fixed step, over water at the banks with the longest span between | Longfellow, Harvard Bridge | a span of 90 m everywhere makes a river of 500 m look empty | 90 m over water up to 300 m wide, 45 m over wider; in a table |
| The steps between supports are counted for every stretch | a made-up bridge in the tests | where the width changes every 30 m a bridge lost its supports | changed: counted on along the line |
| Clusters by the rounded union of the strips | Kenmore Square, Honmachi | an arm laid out as far as the next junction joins the surfaces without it | left out |
| Rings and wide streets as cases of their own | Democracy Monument, Honmachi, Asok | the room between the lines and the surfaces at the junctions are what was missing; no ring is looked for, so none can be taken for one | left out |

## Special cases

| Case | How it is recognised | Places in the five areas | Lines of code | Better at |
|---|---|---|---|---|
| Carriageways of one bridge | on decks, parallel, in one outline, no more than 10 m apart, levels at most one apart, none over another | 332, 299, 463 and 483 lines got another width in Boston, Bangkok, Osaka and Tokyo, these among them | 200 (`one_deck`, `side_by_side`, `leads` of `native/network/bridges.rs`) | Zakim, Rama VIII |
| A level that only orders the drawing | a stretch on a bridge under 30 m whose neighbours are all lower, a deck among them, and that crosses nothing | 111 stretches | 110 (`lower_what_only_joins`) | Tenjinbashi |
| The parapet of a bridge mapped as a wall | a wall along a deck's edge over 70 % of its length and over water | 6 walls: Boston University Bridge 2, Naniwabashi 1, Osaka 3 more | 45 (`parapetWalls` of `viewer/walls.js`) | Boston University Bridge |
| A ramp that begins at a junction | an arm on the ground whose next vertex lies higher, by no more than 15 % | 1 275 junctions | 40 (`rampStarts` of `viewer/junctions.js` and its use) | Charlesgate |

Forks and ramps on viaducts (Minatomachi, Bowker Overpass), stacked decks (Tenmabashi) and footbridge networks (Umeda, Victory Monument)
were looked at after stages A to C and got no case. The first two come out right with the widths from the lanes and the joints that were
there. The footbridges are thinner than in reality, and nothing in the data says how broad they are.

## Stage A: widths and heights in the bake

Metres of bridge road by where its width comes from:

| Area | from lanes | stated and kept | stated, replaced by lanes | lanes not known |
|---|---:|---:|---:|---:|
| Osaka | 192 529 | 0 | 79 | 19 307 |
| Tokyo | 146 783 | 23 | 0 | 43 541 |
| Boston | 31 571 | 4 644 | 35 797 | 5 104 |
| Bangkok | 100 422 | 37 | 0 | 63 387 |
| Kamikōchi | 0 | 0 | 0 | 398 |

No row gives its lanes as anything but a whole number above 0. Tenjinbashi's roadway is 17.3 m wide in the file, the one-lane ramps of
Minatomachi 4.3 m.

Walks on bridges beside a road on a bridge (nearly parallel, no more than 6 m between the edges), metres by how far their height is
from the road's:

| Area | | under 0.15 m | to 0.5 | to 1.5 | to 4 | more |
|---|---|---:|---:|---:|---:|---:|
| Osaka | before | 8 449 | 324 | 862 | 2 772 | 10 002 |
| | after | 21 199 | 66 | 58 | 264 | 1 443 |
| Tokyo | before | 8 085 | 702 | 1 884 | 5 161 | 10 372 |
| | after | 25 182 | 325 | 405 | 412 | 622 |
| Boston | before | 5 969 | 536 | 1 421 | 4 683 | 5 540 |
| | after | 17 456 | 118 | 131 | 173 | 198 |
| Bangkok | before | 4 066 | 150 | 511 | 1 219 | 4 174 |
| | after | 8 742 | 70 | 25 | 50 | 1 416 |

What is left is footbridges and paths under or over a road of another level. The walks of Boston University Bridge have the road's height at
every vertex. No vertex of Tenjinbashi's stairs lies above its sidewalk (5.4 m at the most, the walk 6.5 m). Massachusetts Avenue and its walks lie at 0 over
Commonwealth Avenue but for a rise of 1.1 m over the opening.

Roads and walks on bridges, without stairs, that rise by more than 25 % somewhere: Osaka 79 lines before, 44 after; Tokyo 81 and 80; Boston 51 and 43; Bangkok 103 and
100. No road is among those that go up and down.

**The same lines however they are cut.** The five areas with a tile edge of 500 m and of 1 000 m give the same merged roads and rails (226 695 lines,
compared by a digest of every vertex, height and span); with chunks of 3 and of 16 tiles all 500 tiles are the same byte for byte.

**What differs from the files of before**: no other layer, no line missing, of another class or with other spans than widths; of the
way of a line nothing by more than 1.1 m, which is the simplification's own. Lines with another width, other heights and another number of vertices:

| Area | lines | widths | heights | vertices | joined file, bytes before | after | tile set before | after |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Osaka | 67 183 | 463 | 624 | 392 | 6 510 810 | 6 517 179 (+0.10 %) | 8 826 450 | 8 833 271 (+0.08 %) |
| Tokyo | 72 182 | 483 | 968 | 640 | 5 982 100 | 5 992 538 (+0.17 %) | 8 307 529 | 8 318 256 (+0.13 %) |
| Boston | 54 988 | 332 | 509 | 340 | 3 603 320 | 3 610 549 (+0.20 %) | 5 688 263 | 5 695 670 (+0.13 %) |
| Bangkok | 42 988 | 299 | 463 | 338 | 4 613 688 | 4 620 905 (+0.16 %) | 6 743 596 | 6 751 075 (+0.11 %) |
| Kamikōchi | 384 | 0 | 0 | 0 | 384 155 | 384 155 | 1 416 952 | 1 416 952 |

The grid strips differ in the same way: 18 of their city files, 330 roads with other widths or heights, nothing else but three terrain files, which hold the
anchors of the new vertices.

**The recorded outputs** of 13 bake cases changed in one thing: the report's new figures `bridge_road_width_m` and `bridge_rows_without_a_number_of_lanes`. No
city file among them did. The new case `bridges` has a road of five lanes with its walk, stairs of a higher level, a street that states 30.5 m and a row of "2;3" lanes. A
case for the street over an underpass was not made, as that rule was dropped.

**The ten bridges an area whose height or width changed most** (Osaka, Tokyo, Boston, Bangkok; before and after beside one another in `data/89/s-x-*.jpg`): 36
better and 2 the same at the first look, 2 worse (a path in Osaka and a street in Tokyo that went up and down). Both had one cause, repaired as the fourth line of the table
of rules says, and are better than before now. The hole at the Zakim Bridge was found in the pictures of the places and repaired the same way.

## Stage B: a bridge as one deck

What the joining that was there made of the new widths and heights, before any new code: one deck at Boston University Bridge,
Memorial Bridge, Harvard Bridge and Phra Pok Klao Bridge in the two fitted looks; not one at Tenjinbashi, Tenmabashi, Naniwabashi and
Longfellow Bridge (the drawing kept a carriageway to the width of its class and closed gaps of up to 3.5 m only), and in the plain look
at none (it drew what the file states). On terrain over half of the walks stood on ground of their own and lay up to 7 m off their
road (Boston 118 walks, Osaka 127, Bangkok 71 by more than half a metre): they now stand on what their road stands on.

The strip beside Boston University Bridge that was left after that was no walk but the bridge's parapet, mapped as a wall of 206 m and
drawn on the ground across the river; left out, the bridge is one deck. Walks that still run by themselves within 10 m of a bridge road: 36 lines and 1 465 m in
Osaka, 55 and 1 745 m in Tokyo, 45 and 930 m in Boston, 32 and 1 585 m in Bangkok. Nine of them were looked at: footbridges and paths under or over an expressway, and one walk that comes down beside a ramp.

Piers, and those that touch a drawn road, walk or railway:

| Area | | piers | on the ground's roads, walks, rails | through a lower deck |
|---|---|---:|---:|---:|
| Osaka | before | 17 151 | 1 150 | 852 |
| | after | 9 872 | 0 | 0 |
| Tokyo | before | 11 177 | 1 061 | 946 |
| | after | 6 532 | 0 | 4 |
| Boston | before | 3 704 | 311 | 483 |
| | after | 2 010 | 0 | 1 |
| Bangkok | before | 10 209 | 1 412 | 646 |
| | after | 6 493 | 0 | 1 |
| Kamikōchi | before | 28 | 0 | 0 |
| | after | 17 | 0 | 0 |

The six that are left are the count's own fault: piers of stairs, whose own slope lies over 0.3 m lower within the thickness of the pier.

Real gaps: Phra Pok Klao Bridge stays two bridges, the Leverett Connector stays apart from the Zakim Bridge. Of six pairs of expressway decks looked at, three keep
their gap (34.7167, 135.5002 in Osaka; 35.7027, 139.7450 and 35.6464, 139.7360 in Tokyo). At the other three (34.6820, 135.5107 in Osaka; 35.6980, 139.7524 in Tokyo; 13.7305,
100.5174 in Bangkok) they meet: in Osaka and Bangkok the widths from the lanes fill the gap and the two stand parapet to parapet, in Tokyo one outline holds both and
they are one deck. Whether there is a gap in reality at these three was not checked against a photograph.

**The outlines of bridges in the files** (`[infrastructure] types = ["bridge"]`), for the owner to decide; the shipped setting stays:

| Area | joined file | tile set |
|---|---:|---:|
| Osaka | +87 965 bytes (1.35 %) | +201 440 (2.28 %) |
| Tokyo | +94 772 (1.58 %) | +199 458 (2.40 %) |
| Boston | +57 348 (1.59 %) | +124 852 (2.19 %) |
| Bangkok | +78 409 (1.70 %) | +169 790 (2.52 %) |
| Kamikōchi | +61 (0.02 %) | +6 100 (0.43 %) |

With them Ebisubashi is a plaza over the canal in place of three walks (`data/89/s-ebisu.jpg`, `s-ebisu2.jpg`), by the drawing of these areas that the viewer has.

## Stage C: junctions on the ground

Junctions of three and more arms of streets, by what became of them:

| Area | all | surface of its own | joined with the next (cluster) | on a bridge | tunnel | an arm goes down | at the end of a bridge | too steep, too short, the same way twice, off the ground |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Osaka | 23 894 | 17 022 | 6 435 | 240 | 38 | 74 | 26 | 59 |
| Tokyo | 17 285 | 12 514 | 4 395 | 222 | 41 | 53 | 19 | 41 |
| Boston | 8 852 | 6 701 | 1 928 | 135 | 50 | 21 | 7 | 10 |
| Bangkok | 11 288 | 8 109 | 3 000 | 120 | 6 | 7 | 19 | 27 |

98 % get a surface. Ten an area of those that keep their lines were looked at (`data/89/s-left.jpg`): forks on viaducts, junctions under the ground and streets beside a trench. Those are
drawn right by the cuts that were there, and stay so.

Twenty rings were to be looked through to see that they are roundabouts. No rule looks for rings in the end, so there is nothing to mistake; the four rings among the places were judged.

## Stage D and the GLB export

The export draws the same: beside the viewer's own numbers every ribbon, deck, trench, pier, wall and junction surface of the five areas, flat and on
terrain, is the same triangle by triangle, within 0.4 mm, and of 11 250 000 places looked at from above none of a road differs (the tests of `glb/` with
`--include-ignored` and the baked areas). Before they passed they showed three faults of this change that no picture had: the plain look cut its bridges by
what the ways did before they had their room; a surface could depend on which thread draws it, since the next junction on a neighbour's line was not known there; and a fold
at a fork was a hole in the export. All three are mended, the second has a test of its own.

Of 52 named views compared by `viewer/tools/compare-glb.mjs` 47 lie under 0.5 %. The five over it:

| View | before | after | Cause |
|---|---:|---:|---|
| tokyo chidorigafuchi-portal | 0.818 % | 0.847 % | seams beside roads on steep banks, as before |
| tokyo palace-walls | 0.614 % | 0.613 % | the same |
| osaka castle-walls | 0.617 % | 0.610 % | the same |
| boston financial-district | 0.504 % | 0.547 % | the same |
| osaka nakanoshima-line | 0.338 % | 0.638 % | the step of 12 cm between a roadway and its walks, a line one pixel wide on Naniwabashi and Tenjinbashi that falls on other pixels; nothing is missing |

The files are larger, on terrain: Osaka 176.5 to 189.1 MB, Tokyo 185.4 to 194.9, Boston 111.1 to 134.7, Bangkok 144.7 to 150.9, Kamikōchi the same. In Boston
3 % of it are the surfaces of the junctions; the rest is ground and walks that lay under streets drawn as wide as they state and show now.

## The places after

Two views of each in three looks, 144 pictures on the final files, beside the photographs and the pictures of before. After the last changes of code all were taken again and
compared pixel by pixel: the natural and the model look are the same, the plain look was replaced by the new pictures and looked at where it differed. The features are the
same in the three looks. "Like" is no feature "no" and at most one "partly".

| Place | Features, before → after | Before | After | What is missing, and why |
|---|---|---|---|---|
| Tenjinbashi, Osaka | road and both walks are one deck: no → yes; the roadway is as wide as five lanes: no → yes; stairs and the spiral ramp end level with the walk: no → yes; supports at the banks and on the island, none in the water between: no → yes; parapets at the outside only: no → yes | not like | like | No arches: they are not drawn. |
| Tenmabashi, Osaka | two decks above one another: yes → yes; the lower bridge is one deck with its walks: no → yes; few supports in the river: no → partly | not like | like | No support stands in the river: the way over the water is shorter than the longest span. |
| Minatomachi, Osaka | the ramps are clearly narrower than the expressway: no → yes; a paved wedge lies where a ramp leaves: partly → partly; the decks run on in smooth curves: yes → yes | partly like | like | No paved wedge with hatching: the data has no outline of it. |
| Ebisubashi, Osaka | one broad deck: no → no; it widens to a round place in the middle: no → no; no support in the water: no → yes | not like | partly like | Three walks in place of the plaza: its outline is not in the file unless the infrastructure type "bridge" is baked, which the owner decides. |
| Honmachi, Osaka | a wide main carriageway with a side road on either side: partly → partly; rows of trees or strips of green between them: yes → yes; the crossing is one surface: no → yes | partly like | like | The main carriageway is narrower than its six lanes: on the ground no lanes are known. |
| Umeda, Osaka | the footbridges are broad: no → no; they branch without parapets across: no → no; the junction beneath is one wide surface: partly → yes | not like | partly like | The footbridges are as narrow as any walk and cross with their parapets: nothing in the data says that they are broad. |
| Longfellow Bridge, Boston | roads, rails and walks are one deck: partly → yes; the rails lie in the middle: yes → yes; supports far apart, about as at the arches: no → yes | partly like | like | No arches. |
| Zakim Bridge, Boston | one very wide deck: no → yes; the connector beside it is a bridge of its own: yes → yes; no supports under the main span: no → no | partly like | partly like | A support stands in the river under the middle of the main span, and there are no cables: that two pylons carry the bridge is not in the data. |
| Boston University Bridge | road and walks at one height: no → yes; one deck: no → yes; the railway passes beneath: yes → yes; no support stands on a roadway: no → yes | not like | like | No arch above the roadway. |
| Charlesgate, Boston | the ramps leave the overpass without a step: partly → yes; supports beneath the middle of the deck: partly → yes; the streets below pass freely: yes → yes | partly like | like | nothing |
| Massachusetts Avenue, Boston | the crossings are one surface: partly → yes; rounded corners: no → yes; no lane line runs through them: no → yes; crosswalks on the arms: no → partly | partly like | like | The crosswalks on the arms show with the markings switched on, which are off by default. |
| Commonwealth Avenue underpass, Boston | the upper street and its walks are flat: no → yes; the lower roads go down between walls: yes → yes; they come close together before the opening: yes → yes | not like | like | The upper street rises by a metre over the opening. |
| Kenmore Square, Boston | a bus station on an island between the carriageways: partly → yes; the planted strips stay: partly → yes; the fork to the east is one surface: partly → yes; two carriageways, each of its own width: no → partly | not like | like | Lane lines of some carriageways run on through the square. |
| Victory Monument, Bangkok | one broad ring of several lanes: no → no; roads join it without edges across: partly → yes; the elevated railway passes beside it on single columns: partly → yes | partly like | partly like | The ring has two lanes in place of five or more: no lanes are known on the ground, and the data states no width. |
| Democracy Monument, Bangkok | one broad ring around the monument: partly → yes; the avenue joins from both sides without edges across: partly → yes | partly like | like | nothing |
| Rama VIII Bridge, Bangkok | one deck across the river: partly → yes; no supports in the river: no → no | partly like | partly like | Three supports in the river: that one pylon carries the bridge is not in the data. |
| Memorial and Phra Pok Klao Bridges, Bangkok | Memorial Bridge is one deck with its walks: no → yes; two supports in the river: no → yes; the bridge beside it stays apart: yes → yes | not like | like | No truss. |
| Asok, Bangkok | one very wide street with a painted divider: no → no; the crossing is one surface: partly → yes; the railway passes above on single columns: partly → yes | partly like | partly like | Two carriageways of two lanes with ground between them in place of one wide street: neither lanes nor width are known, and the gap is as mapped. |
| Awaza junction, Osaka (kept) | the ramps are narrower than the expressways: partly → yes; the expressways cross above one another without touching: yes → yes; paved wedges where the ramps leave: partly → partly; the decks run on in smooth curves: yes → yes | partly like | like | No paved wedges where the ramps leave. |
| Naniwabashi, Osaka (kept) | road and both walks are one deck: no → yes; the roadway is as wide as six lanes: no → yes; the expressway passes above the northern end: yes → yes; few supports in the water: no → yes | not like | like | No arches. |
| Harvard Bridge, Boston (kept) | road and both walks are one deck: yes → yes; it is level from bank to bank: yes → yes; supports at even steps, no more than some two dozen: yes → yes | like | like | nothing |
| Kosciuszko Circle, Boston (kept) | one broad ring around a green island: yes → yes; the roads join it without edges across: partly → yes; corners between the arms are rounded: partly → partly | partly like | like | Some corners are sharp, where the arms are drawn as they are mapped. |
| 22 July Circle, Bangkok (kept) | one ring of even width around the island: yes → yes; the streets join without edges across: partly → yes; the island with its green stays: yes → yes | like | like | nothing |
| Taksin Bridge, Bangkok (kept) | a roadway on either side and the railway between them: yes → yes; the roadways are bridges with no more than two or three supports in the river: no → yes; the walks lie on the road bridges: partly → yes | partly like | like | nothing |

18 are like and 6 partly like; before 2 were like, 13 partly like and 9 not like. None is worse in any look.

The supports in the two rivers under cable-stayed bridges were counted from the drawing's own list, since the picture hides them at the Zakim Bridge: one 29 m wide in the
middle of its main span, and three at the Rama VIII Bridge. In reality there is none.

The page with all of them, before and after with a curtain, the photographs, the features and the verdicts: `data/89/before-after.html` (80 MB, 144 pairs, 336
pictures of the places). It was opened from the disk with the network switched off: nothing was missing and nothing was asked for.

With the markings switched on (`&markings=1`) the lane lines stop at the surface of a junction and crosswalks lie on its arms: looked at on Massachusetts Avenue, at the northern end
of Tenjinbashi and at Kenmore Square, in the natural and the plain look. On the first try the plain look did not open with them, a fault of this change that no test saw; it is
mended and has a test.

## Named views

All 52 named views of the five areas before and after, natural and plain look, 208 pictures, every one looked at. The model look of the named views was not taken; the 24 places were.

| Area | View: what changed |
|---|---|
| Bangkok | overview: same; river-bridges: better, one deck each and few piers; rama8-bridge: better, no row of piers; elevated-rail: same; markings: same, open crossings; expressway: same; canals: same; viaduct-edge: better, one row of columns; old-town: better, bridge and ring; seam-river: better |
| Tokyo | overview: same; palace-moats: same; tokyo-station: same; shuto-expressway: better, decks as wide as their lanes; marunouchi-towers: same; chidorigafuchi-portal: same; hama-rikyu-expressway: same; palace-walls: same; aoyama: same; dense-houses: better, the bridges are one deck; markings: better, crossings without lines; viaduct-edge: better, one row of columns; seam-expressway: better |
| Osaka | overview: same; nakanoshima: same; castle-moats: same; dotonbori: same; castle-walls: same; minatomachi: better, narrow ramps; yodogawa-portal: better; nakanoshima-line: better, Naniwabashi and Tenjinbashi are one deck; west-waterfront: same; markings: better; viaduct-edge: better, one row of columns; seam-river: better, the bridges are one deck |
| Kamikōchi | overview, kappa-bridge, taisho-pond, forest-trails, streams, slope-road, seam-switchback, slope-corner: same |
| Boston | overview: same; financial-district: better, the bridges over the channel; boston-common: same; charles-river: better, Longfellow Bridge; back-bay: same, walks show in the plain look; markings: better, crossings; seam-river: same; seam-harbour: same; hill-corner: same |

None is worse.

## Joined file and tile set

Ten of the places from the tile set and from the joined file, natural look (`data/89/s-set.jpg`): the same picture.

## Time and memory

Measured on this machine with nothing else running; the bake and the opening before and after in turn, the memory one after the other. For the memory "before" is
the viewer of before over the new files, which are 0.2 % larger at the most.

| | before | after |
|---|---:|---:|
| Bake of Tokyo, median of three | 4.57 s, 628 MiB | 4.75 s, 646 MiB (+4 %, +3 %) |
| Opening, natural look, median of five: Tokyo | 1.89 s | 2.04 s (+8 %) |
| Osaka | 1.80 s | 1.93 s (+7 %) |
| Bangkok | 1.65 s | 1.76 s (+6 %) |
| Boston | 1.72 s | 1.74 s (+1 %) |
| Kamikōchi | 1.13 s | 1.08 s (−4 %) |
| Opening, plain look: Tokyo, Osaka, Boston, Bangkok, Kamikōchi | 1.69, 1.64, 1.57, 1.56, 0.97 s | 1.84, 1.78, 1.62, 1.64, 0.92 s (+8, +8, +3, +5, −5 %) |
| Peak of memory while a map opens, natural look, built-in graphics, median of three: Tokyo | 1 178 MB | 1 206 MB (+2 %) |
| Osaka | 1 150 MB | 1 221 MB (+6 %) |
| Boston | 1 170 MB | 1 149 MB (−2 %) |
| Export to GLB: Tokyo | 2.05 s, 685 MiB | 2.46 s, 793 MiB |
| Osaka | 1.80 s, 552 MiB | 2.32 s, 745 MiB |

The opening was a fifth to a third slower at first. What took the time: the test whether a place lies in water, which looked through all waters, the surfaces made for three
looks that are the same, and the piers placed twice. All surfaces at once also took 100 MB more. Each is mended.

The export takes up to 29 % longer and up to 35 % more memory. The cause is the surfaces: some 150 000 pieces in Osaka that are cut into the ground with everything
else, 0.4 s. It is a program one runs once a map, so it stays.

## Checks

| Check | Result |
|---|---|
| `cargo fmt --check` of the workspace, `reader/` and `glb/` | exit 0 |
| `cargo clippy` with warnings as errors, workspace and `glb/` | exit 0; before it two tests of this change were mended, a type too complex and a closure |
| `cargo test --workspace` | exit 0 |
| `cargo test` of `reader/` | exit 0 |
| `cargo test` of `glb/` | exit 0; the four that need maps ran on the five areas and passed |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 947 passed |
| `node --test` of the two native tests | exit 0, 2 passed |
| `openspec validate 89-roads-like-photos --strict` | valid |

## Not tested

- The model look of the named views, and any look of them without terrain.
- Kobe, which was baked again but not looked at.
- Crossings of two streets that both run through one point without ending there get no surface: there is one in the four cities.
- Another browser, a telephone, the packaged desktop program and the browser bake; Linux.
- The heights of a bridge against the real ones: no source of them.
- Whether each of the 111 stretches that lost their level is one that only orders the drawing: Tenjinbashi's were looked at, and the lines whose heights changed most.
