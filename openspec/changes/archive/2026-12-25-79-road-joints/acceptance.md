# Acceptance

Measured on this machine: Windows 11, NVIDIA RTX 5090 Laptop and the built-in Intel graphics, 24
threads, headless Edge. "Before" is `main` with `81-tab-memory` merged, or the state before both where it says so; the two draw
the same picture.

## How the ends meet (2.2)

The joined files of the five test areas, tunnels and indoor ways left out of the partners. An end is
counted once, by the first of these that holds: cut at the map's border, at the place of another
end, on a vertex of another line, within 1.2 m of the middle of another line's edge, at the place of a
tunnel or an indoor way alone, alone.

| Area | Ends on the ground | with an end | on a vertex | on an edge | alone | tunnel only | border |
|---|---|---|---|---|---|---|---|
| Bangkok | 80 781 | 43 960 | 5 129 | 17 042 | 13 851 | 115 | 684 |
| Kamikochi | 705 | 464 | 73 | 62 | 75 | 0 | 31 |
| Tokyo | 127 657 | 81 944 | 9 935 | 25 472 | 8 704 | 595 | 1 007 |
| Osaka | 127 527 | 96 867 | 6 565 | 16 135 | 6 927 | 197 | 836 |
| Boston | 105 250 | 71 597 | 6 399 | 18 766 | 7 480 | 162 | 846 |

| Area | Raised ends | with an end | on a vertex | on an edge | alone | tunnel only | border |
|---|---|---|---|---|---|---|---|
| Bangkok | 4 229 | 2 788 | 318 | 677 | 346 | 16 | 84 |
| Kamikochi | 58 | 55 | 2 | 0 | 0 | 0 | 1 |
| Tokyo | 5 955 | 4 127 | 344 | 812 | 443 | 110 | 119 |
| Osaka | 4 991 | 3 892 | 206 | 456 | 309 | 23 | 105 |
| Boston | 2 349 | 1 625 | 96 | 244 | 347 | 24 | 13 |

| Area | Sunken ends | with an end | on a vertex | on an edge | alone | tunnel only | border |
|---|---|---|---|---|---|---|---|
| Bangkok | 206 | 81 | 23 | 56 | 29 | 15 | 2 |
| Kamikochi | 3 | 3 | 0 | 0 | 0 | 0 | 0 |
| Tokyo | 736 | 286 | 53 | 200 | 71 | 119 | 7 |
| Osaka | 265 | 164 | 10 | 30 | 8 | 52 | 1 |
| Boston | 506 | 334 | 23 | 58 | 65 | 16 | 10 |

Counted from every end that meets another line, two ways leave its place (an end and an end) in 12.8 %,
three (mostly an end on a line that goes on) in 59.5 %, four in 26.3 % and five or more in 1.5 %.

**Heights in the file**, a raised or sunken end against each line it meets, all areas together:

| Difference, m | 0 | up to 0.1 | 0.1 to 0.3 | 0.3 to 0.5 | 0.5 to 1 | 1 to 2 | 2 to 4 | over 4 |
|---|---|---|---|---|---|---|---|---|
| at the same place | 22 882 | 1 | 0 | 1 | 1 | 0 | 0 | 27 |
| within 1.2 m of an edge | 2 350 | 17 | 1 | 1 | 5 | 2 | 11 | 146 |

**The tolerance of heights is 0.3 m.** The file knows two cases and next to nothing between them: the
same height to the last decimetre, or a bridge's height apart. Every value from 0.1 to 2 m would
give the same joints but for a dozen; 0.3 m is what one still takes for level from near by.

**The reach to an edge is 1 m**, and an end there counts as joined. The lines are simplified to 1 m
(`tolerance_m`), which drops the vertex of a line that goes straight on through a junction. Whether
such an end is joined in the data was asked of the data's own network, in files baked for it with the
road graph:

| Distance to the nearest edge | up to 0.1 m | to 0.3 m | to 0.6 m | to 1 m | to 1.2 m | to 1.6 m | to 3 m | farther |
|---|---|---|---|---|---|---|---|---|
| joined in the data | 39 514 | 18 400 | 13 756 | 7 431 | 167 | 11 | 52 | 231 |
| not joined | 30 | 51 | 124 | 328 | 239 | 551 | 2 815 | 32 677 |

Up to 1 m 99.3 % of them are joined, beyond it hardly any.

**With terrain** ends at one place still have one height, because each stands on the ground there. But
a raised line that goes on through the place has its base from its own ends, so an end on it stood
above or under it: of 1 909 raised ends on a vertex or an edge of a raised line a third (632) agree
within 0.1 m, 900 differ by more than 0.3 m and 266 by more than 2 m. These steps the joints have to
take away as well.

## The places (2.3)

59 places, all on the joined files with `&terrain=1`, as `&cam=` with the longitude, the latitude, the
metres, the heading and the tilt; each in the natural, the model and the plain look. The first of a kind and area was
picked by a script from all joints of that kind: the widest and sharpest that no house hides. What a joint
is made of stands beside it, from the file.

| Place | Kind | Camera | What meets |
|---|---|---|---|
| bangkok-bend | end to end at an angle | `100.502380,13.757257,75,0,48` | residential 7.0 m / residential 7.0 m, turn 96 |
| bangkok-side | side street into street | `100.516861,13.755056,75,0,48` | service 5.0 m / secondary 12.0 m / secondary 12.0 m, at 51 |
| bangkok-fork | fork | `100.554929,13.749935,80,0,48` | primary 7.0 m / primary 14.0 m / primary 14.0 m, 34 150 176 |
| bangkok-width | change of width | `100.549031,13.781506,60,60,48` | residential 7.0 m / service 2.5 m |
| bangkok-deck-deck | deck into deck | `100.520083,13.742111,110,0,48` | motorway 10.0 m bridge / motorway 10.0 m bridge / motorway 10.0 m bridge, z 13 |
| bangkok-deck-ramp | deck into ramp | `100.494923,13.742808,90,0,48` | secondary 12.0 m raised / secondary 12.0 m bridge, z 0.8 |
| bangkok-walk-road | walk into road | `100.489993,13.739070,55,0,48` | path 1.5 m / service 5.0 m / service 5.0 m, at 1 |
| bangkok-walk-deck | walk into deck | `100.551757,13.733778,70,0,48` | footway 2.0 m bridge / cycleway 2.0 m bridge / cycleway 2.0 m bridge, z 19.5 |
| bangkok-rail-bridge | rail into its bridge | `100.518958,13.752527,80,0,48` | standard_gauge 4.0 m raised / standard_gauge 4.0 m bridge, z 5.9 |
| bangkok-slope | joint on a slope | `100.479720,13.707733,60,0,48` | service 5.0 m / service 5.0 m, turn 41, slope 18 % |
| bangkok-lake | walks over the lake | `100.552455,13.733080,150,330,55` | the owner's example, in the view expressway |
| bangkok-lake-near | walks over the lake | `100.552466,13.733390,55,20,55` | the same from near by |
| bangkok-lake-fork | walk into walk | `100.553077,13.733900,55,330,55` | the same, a fork |
| bangkok-rama8 | deck into ramp | `100.4965,13.7695,350,300,65` | Rama VIII Bridge |
| bangkok-ring | end to end at an angle | `100.5020,13.7560,120,20,55` | the ring about the Democracy Monument |
| kamikochi-side | side street into street | `137.634543,36.245559,70,0,48` | service 5.0 m / primary 14.0 m / primary 14.0 m, at 90 |
| kamikochi-fork | fork | `137.636947,36.249958,70,0,48` | track 3.0 m / track 3.0 m / track 3.0 m, 36 158 166 |
| kamikochi-slope | joint on a slope | `137.587111,36.279323,65,0,48` | track 3.0 m / track 3.0 m / track 3.0 m, slope 18 % |
| kamikochi-walk-road | walk into road | `137.629342,36.242399,55,0,48` | path 1.5 m / primary 14.0 m / primary 14.0 m, at 39 |
| kamikochi-deck-ramp | deck into ramp | `137.616527,36.216893,70,0,48` | primary 14.0 m bridge / primary 14.0 m raised, z 0.4 |
| kamikochi-kappa | walk into deck | `137.666353,36.252721,70,0,48` | the end of a footbridge |
| tokyo-bend | end to end at an angle | `139.774572,35.647672,80,0,48` | unclassified 7.0 m / tertiary 10.0 m, turn 90 |
| tokyo-side | side street into street | `139.714081,35.657106,80,0,48` | service 5.0 m / tertiary 10.0 m / tertiary 10.0 m, at 46 |
| tokyo-fork | fork | `139.718388,35.716728,80,0,48` | primary 14.0 m / primary 14.0 m / primary 7.0 m, 33 145 177 |
| tokyo-width | change of width | `139.743221,35.696821,60,0,48` | residential 3.5 m / tertiary 10.0 m |
| tokyo-deck-deck | deck into deck | `139.776312,35.723633,100,0,48` | primary 14.0 m bridge / primary 7.0 m bridge / primary 7.0 m bridge / primary 7.0 m bridge / primary 7.0 m bridge, z 4.1 |
| tokyo-deck-ramp | deck into ramp | `139.718959,35.664027,90,0,48` | secondary 12.0 m raised / secondary 12.0 m bridge, z 6.5 |
| tokyo-walk-road | walk into road | `139.724904,35.665174,90,0,48` | primary 7.0 m / primary 7.0 m / cycleway 1.0 m, at 9 |
| tokyo-walk-deck | walk into deck | `139.750526,35.659524,60,0,48` | steps 2.0 m bridge / pedestrian 4.0 m bridge / pedestrian 4.0 m bridge, z 6.5 |
| tokyo-rail-bridge | rail into its bridge | `139.750369,35.702242,80,0,48` | standard_gauge 4.0 m raised / standard_gauge 4.0 m bridge, z 6.5 |
| tokyo-slope | joint on a slope | `139.742334,35.681527,90,0,48` | service 5.0 m / unclassified 7.0 m / unclassified 7.0 m, slope 68 % |
| tokyo-plaza | deck into deck | `139.771940,35.671253,90,0,48` | tertiary 10.0 m bridge / secondary 6.0 m bridge / secondary 6.0 m bridge / secondary 6.0 m bridge / secondary 6.0 m bridge, z 2.3 |
| tokyo-stairs | walk into deck | `139.738654,35.666464,75,0,48` | steps 2.0 m bridge / pedestrian 4.0 m bridge / pedestrian 4.0 m bridge, z 6.5 |
| tokyo-portal | trench into tunnel | `139.745671,35.688769,150,215,60` | the view chidorigafuchi-portal |
| osaka-bend | end to end at an angle | `135.463458,34.653604,80,90,48` | unclassified 7.0 m / unclassified 7.0 m, turn 91 |
| osaka-side | side street into street | `135.525210,34.673585,80,0,48` | service 5.0 m / tertiary 10.0 m / tertiary 10.0 m, at 44 |
| osaka-fork | fork | `135.517482,34.648475,80,60,48` | primary 14.0 m / primary 14.0 m / primary 7.0 m, 27 155 178 |
| osaka-width | change of width | `135.525597,34.663111,60,0,48` | unclassified 3.5 m / tertiary 10.0 m |
| osaka-deck-deck | deck into deck | `135.455848,34.679765,110,0,48` | trunk 8.0 m bridge / trunk 16.0 m bridge / trunk 16.0 m bridge, z 13 |
| osaka-deck-ramp | deck into ramp | `135.475946,34.667364,90,0,48` | primary 14.0 m raised / primary 14.0 m bridge, z 4.7 |
| osaka-walk-road | walk into road | `135.517375,34.722471,60,0,48` | footway 2.0 m / unclassified 7.0 m / unclassified 7.0 m, at 20 |
| osaka-walk-deck | walk into deck | `135.516148,34.646921,60,0,48` | unclassified 7.0 m bridge / unclassified 7.0 m bridge / footway 2.0 m bridge, z 5.9 |
| osaka-rail-bridge | rail into its bridge | `135.498345,34.713294,60,0,48` | unknown 3.0 m bridge / unknown 3.0 m raised, z 5.1 |
| osaka-slope | joint on a slope | `135.457216,34.693084,80,90,48` | unclassified 7.0 m / service 5.0 m / service 5.0 m, slope 33 % |
| osaka-expressway | walk into deck | `135.5005,34.6945,220,340,66` | walks beside the bridge |
| osaka-four | deck into deck | `135.501872,34.702788,110,0,48` | trunk 8.0 m bridge / trunk 8.0 m bridge / trunk 8.0 m bridge / trunk 16.0 m bridge, z 15.4 |
| boston-bend | end to end at an angle | `-71.069058,42.345379,90,0,48` | residential 24.4 m / residential 24.4 m, turn 90 |
| boston-side | side street into street | `-71.068984,42.355421,80,0,48` | service 5.0 m / primary 30.2 m / primary 30.2 m, at 17 |
| boston-fork | fork | `-71.085034,42.395605,110,0,48` | trunk 45.7 m / trunk 45.7 m / motorway 15.2 m, 13 167 179 |
| boston-width | change of width | `-71.022559,42.378788,80,0,48` | residential 15.2 m / service 5.0 m |
| boston-deck-deck | deck into deck | `-71.085779,42.393466,120,0,48` | motorway 61.0 m bridge / motorway 61.0 m bridge / motorway 15.2 m bridge, z 13 |
| boston-deck-ramp | deck into ramp | `-71.041541,42.350079,80,0,48` | pedestrian 18.3 m bridge / footway 18.3 m raised, z 3.1 |
| boston-walk-road | walk into road | `-71.073015,42.386447,90,0,48` | cycleway 1.0 m / primary 45.7 m / primary 45.7 m, at 9 |
| boston-walk-deck | walk into deck | `-71.018679,42.363797,70,90,48` | footway 2.0 m bridge / secondary 6.0 m bridge / secondary 6.0 m bridge, z 6.5 |
| boston-rail-bridge | rail into its bridge | `-71.088201,42.380989,80,0,48` | light_rail 3.5 m sunken / light_rail 3.5 m bridge, z 4.1 |
| boston-slope | joint on a slope | `-71.067908,42.382888,60,0,48` | residential 7.0 m / residential 10.4 m, turn 94, slope 24 % |
| boston-longfellow | deck into deck | `-71.0745,42.36155,130,75,60` | Longfellow Bridge |
| boston-zakim | deck into deck | `-71.0635,42.3690,350,330,66` | Zakim Bridge |
| boston-fens | deck into deck | `-71.092353,42.349519,140,0,48` | motorway 33.5 m bridge / motorway 14.2 m bridge / motorway 33.5 m bridge / motorway 33.5 m bridge / trunk 16.0 m bridge, z 13 |

Kamikochi has no joint of these kinds in place of which another could stand: two streets end to end at
an angle, a change of width, deck into deck, walk into deck but for the end of a footbridge, rail.

## State

The owner looked at the page of the first version and decided: what became better stays, what was the same or worse is drawn as before the
change, and memory and frames are what they are without it. So a joint is drawn by rule only where the old drawing has a fault one sees and the
new one brings none (`docs/viewer-drawing.md`, "Where lines meet"). The change was laid over `81-tab-memory`; every number is of that code, or
says that it is of an earlier state.

## What is joined, and what stays as before

Rail, and every point where the old drawing has no fault one sees or a joint would bring one, are drawn as before. Points off the ground
where lines meet, counted before the change was laid over `81-tab-memory`; since then 19 of all 218 951 meeting points, on the ground and
off it, stay as before as well, because the lines there would have come to stand farther apart, and none is joined that was not:

| Area | points | joined | as before |
|---|---|---|---|
| Bangkok | 1 272 | 799 | 473 |
| Kamikochi | 22 | 7 | 15 |
| Tokyo | 1 819 | 1 033 | 786 |
| Osaka | 1 456 | 780 | 676 |
| Boston | 745 | 389 | 356 |
| All five | 5 314 | 3 008 | 2 306 |

**Rail**: 4 670 lines of 23 areas in three looks are number for number as before the change, 0 differ. Every road off the ground that is drawn
otherwise (Bangkok, Osaka, Boston, Kobe) has a joined point, a cut on the ground or a change of its own width; none is moved without one.

212 forks of decks of an earlier state were taken back because they broke an outer edge that had run on straight. The table by kinds of
joints was not counted again on the final code.

## The page before and after (2.1)

A page of two views was opened from the disk with the network off, 1500 x 1000 and 420 x 800: the curtain
went to 25 % by mouse, to 55 % by thirty presses of the right arrow, to 100 % and 0 % by End and Home, and
the page made no request.

## The verdict on the places (2.3, 3.3, 4.2, 4.3)

89 places were shot in the three looks before and after, 267 pairs, and every pair that differs was looked at, on this
state or, where it is the same picture, on the one before: **better 161, as
before 105, worse 1**, `amsterdam-widest` in the natural look (below). They are the 59 places above, 16 chosen by rule in seven other areas (the
widest, the sharpest, the one of most ways, the highest), 13 where the counts had found a fault, and one of the forks that had a slit. The page before and
after shows them; it lies outside git.

## Decks that cross without a vertex (2.2)

Raised edges that cross at one height without a vertex there, and how many of them the data joins: Bangkok 13
(12), Kamikochi 0, Tokyo 17 (12), Osaka 13 (10), Boston 33 (28).

## Tests

`node --test "viewer/**/*.test.mjs"`: 795 pass, 0 fail. `viewer/joints.test.mjs` has the table of meeting points (end to end, on a vertex, on an edge, at
another height, beside a tile border, a vertex that is there twice, a hook at a line's end), a test for the causes below, and tests for what stays as
it is: rail in every place, an end that lies closed under a wider road, a point off the ground without a fault, a climb, a walk beside a roadway, an
outer edge that would break, ranks. `viewer/prepare.test.mjs` holds that the bands of the tracks lie on their beds.

## Edge cases, by a separate check

A check apart from the work ran made-up junctions and all baked areas, also those the change was not made on, and gave each fault
with its smallest input. Put right at the cause, each with a test:

| Fault | Cause | Rule now |
|---|---|---|
| A deck's corner 46 m from its line | places behind or beyond a way were counted as at its ends | counted on straight ahead |
| A raised line gone | it met itself at a vertex that is there twice | that is one vertex |
| A horn of 40 m at a turn into a far wider way | both were slanted as the wider one asks | as the narrower one asks |
| A hole where two decks lie on one another | each was cut because the other was there | a line covers only as far as no other point can cut it |
| A street gone for 32 m | its edges lay on two walks, its middle on nothing | cut no farther than its middle is covered; a single road is not cut for walks |
| A walk gone that ends in a hook | it met itself | not within 10 m along it |
| A hole in the middle of a crossing | each look chose for itself who goes on | chosen once, from the file |
| A joint that hangs on the order of the lines, so on the tile set | the first of two alike was taken | their direction decides |
| A strip with its parapet 25 m beyond its end | its edge was sought far behind the point | it ends square there |
| A slit beside a deck that gets narrower | the cut did not know the taper | it does |
| The parapet missing for 25 to 46 m beyond a joint | measured along the wrong line | open only beside what comes in |
| A deck missing beside a short one, or where one climbs away | it widened slowly from there on | its whole width at once |
| The end of a ramp up to 1.4 m above its road on a slope | it took the height of the hill | the height the road is drawn at |
| The floor of a trench lifted above the ground | the climb went on past a steep piece | it ends with that |
| The same deck twice without parapets | each opened the other's | both stay whole |
| A footbridge torn into wedges, model look | the model look is made of the natural one's vertices by their number, and openings lay elsewhere in it | the same places in every look |
| A deck half see-through toward its narrow end | the fading of what is narrower than a pixel took the closed pair of a wedge for the width and spread it over the piece | every pixel fades by the width it has there |
| A bridge without parapets over a road 3 m below | the file has both at one height, the ground under them not | joined only where they are drawn at one height |
| A hole of 107 m2 in a wide crossing | the cut ran straight between two corners that were covered, over what was not | covered all along the cut |
| A slit across a crossing | ends that turn by less than a degree were left | by the gap at their edges, 1 cm |
| A deck cut to a point along two narrow ones | the straightest went on | of one class the widest before |
| A taper of 30 m over the decks beside it | 2 m for every metre | 12 m at the most |
| A walk that climbs 7 m in 5 m cut at the platform's edge, far below it | cut where it leaves the outline | a stair that climbs begins on the deck |
| A twisted sliver between two walks 20 m apart in height | joined in the file, each with a ground of its own | a line too short to climb there stays apart |
| A pier beside its deck | the deck's end was cut away over it | left out there |
| The end of a walk 5 m out behind a bend | bounded by where its edge leaves, not by where it goes | an end reaches back by 1.2 half widths in all |
| 1 585 m of parapet missing at 237 joints | open as far as an edge would have reached | as far as the deck really reaches |
| The tracks of the model look under their bridges | they had lost the height of the ground | on their beds |
| A strip of deck up to 124 m along the next bridge | a first piece of a few metres, and an edge that turns away from it was still followed | only where the edge lies beside the line |
| A step or a hook in an outer edge that ran on straight | the ends of moved carriageways were drawn together at every place, joined or not; and an edge had left the other far behind the point | together only in a joint; such a point stays as before |

## Counted over the five test areas, by a separate check

By other methods than the change uses, natural look with terrain.

| What | before | now |
|---|---|---|
| Notches at joints on the ground, m2 | 11 126 | 4 211 |
| Notches between decks, m2 | 1 555 | 1 221 |
| Parapets across a way, m | 16 434 | 10 959 |
| Faces across a way, m | 97 015 | 94 628 |
| Deck twice at one height, m2 | 108 610 | 103 566 |
| of it two lines of one rank, m2 | 947 | 893 |
| of it a line over itself, m2 | 202 | **661** |
| Steps, m2 of face | 5 028 | **5 199** |
| Wall in a road, m2 | 12 548 | **12 598** |
| Edge railed before and open now, m | | **531** |
| Road bare that was covered, m2 | | **764** |
| Deck gone, m2 | | **374** |
| Deck outside the old outline, m2 | | 1 317 |
| Road outside the old outline, m2 | | 341 |

Lines that share a point stand no farther apart there than before. An earlier state of the change, which left slits between the arms of nine forks, had
1 702 m of edges open that were railed; those slits are closed.

## Memory, opening, frames

"Without" is `main` with `81-tab-memory`, "with" the same with the joints.

**Memory at the peak**, `viewer/tools/memory.mjs` with its flights, built-in graphics, drawn light, both at the same moment, two rounds, MB:

| | without | with |
|---|---|---|
| Tokyo | 1097, 1049 | 1061, 1128 |
| Boston | 1097, 1251 | 1221, 1263 |
| Osaka | 1228, 1220 | 1112, 1119 |
| Bangkok | 1244, 1263 | 1240, 1288 |
| Kamikochi | 1226, 1239 | 1238, 1226 |
| mean of all ten | 1191 | 1190 |

In full, one round: Tokyo 1497 and 1457, Boston 1628 and 1491. The graphics process has two states some 130 MB apart over one and the same map, which is
what lies between the rounds of Boston.

Opening alone, without flights, six rounds side by side, in the mean: Boston 1209 → 1193, Tokyo 1094 → 1108.

**First opening of a new browser**, five rounds in turns, the middle, ms. "Before both" is the code before `81-tab-memory`.

| | before both | with the joints |
|---|---|---|
| Tokyo, built-in | 2149 | 2091 |
| Boston, built-in | 1903 | 1977 |
| Osaka, built-in | 2118 | 2104 |
| Bangkok, built-in | 1924 | 1983 |
| Tokyo, graphics card | 2001 | 1943 |
| Bangkok, graphics card | 1875 | 1734 |

Single rounds of one page lie 90 to 300 ms apart. The last four rows were taken before the last mending of the memory, which the first two show to
open no later. Without the joints the city opens up to 120 ms sooner in Boston and up to 60 in Bangkok.

**Frames a second** on the built-in graphics, flying over in the natural, model and plain look, then near by:

| | without | with |
|---|---|---|
| Boston | 94, 93, 157; 157, 152, 215 | 93, 92, 157; 155, 151, 212 |
| Tokyo | 75, 66, 125; 121, 125, 158 | 76, 65, 129; 117, 126, 168 |

Taken before the model look got its frames back in `81-tab-memory`, in both alike; the drawing has not changed otherwise since. On the graphics card the two
are alike within the rounds.

**The terrain switched**, Tokyo, three rounds in turns, the middle, ms:

| | off | a look at once after that | on |
|---|---|---|---|
| built-in: before both, without, with | 1487, 997, 1073 | 578, 685, 737 | 1549, 1396, 1548 |
| graphics card | 1345, 995, 1104 | 613, 643, 677 | 1454, 1300, 1497 |

## What is switched, pressed early, flown over

- Another look chosen 0 to 4 s after the map stands, at rest and in a flight, two quick choices, the terrain switched and a look chosen at once, Tokyo, on the
  built-in graphics in full and light and on the graphics card light: 42 of 42 come, no page dies.
- Shadows, trees, a road hidden, markings, tunnels, relief, the looks, the terrain off and on, assembling, a set of tiles whose window moves: 36 pictures of Tokyo,
  Kamikochi and Boston differ from those without the joints at the roads alone, by the same pixels after every switch as at the start.
- 186 slow flights over Tokyo and Kamikochi: the share of pixels that blink is 0.0573 % with and without, and 0.0402 against 0.0401 %.
- 22 baked maps with terrain open in the three looks, in full on the built-in graphics and light on the graphics card, with nothing in the console.
- In the five areas everything the threads work out but the roads and their markings is number for number what it is without the joints.
- The 52 named views in three looks differ by at most 1.07 % of the pixels; those that differ most were looked at.

## Not good yet

- **`amsterdam-widest`**, natural: a loose stub of parapet of about a metre beside the deck. Worse than before. A rule that finds such stubs would take
  good forks back as well.
- The rows in bold of the count above. One place of the bare road is a hole of about 6 m2 in a junction of Bangkok (`100.513476,13.763258`). No step tells
  these places by itself.
- `osaka-parapet-b` and the forks like it have the parapets across the way they had.
- Decks the data does not join lie in one another as before; piers stand on lower roads as before, which is not part of this change.

## Not done, not tested

- A real telephone, other browsers, Linux.
- The last step, by which a way on the ground that comes down by more than 9 m on either side keeps its ledge, came after the memory, the times, the
  frames, the flights, the early choices and the opening of all maps. The tests, the count and the pictures of the 89 places are of the final code.
- The areas besides the five were not counted again since the change was laid over `81-tab-memory`; an earlier state was counted in 18 more.
- The verdict on flights over the joints frame by frame (5.2); the flights above are counted, not looked through.
- Without terrain, at the second level of detail and with `&markings=1` the joints were not looked at place by place (3.2). No lone end per area was
  shot (4.4).
- A joined file against its tile set was compared on an earlier state, in 14 places.
- The peak in full of Bangkok, Osaka and Kamikochi, and every peak on the graphics card.
