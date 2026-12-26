# Acceptance

Measured on this machine (Windows 11, 24 threads, release build), Overture release `2026-11-18.0`, the five test areas of
100 km² each. "Before" is the program and the files as they stood when the change began.

## The rule in three sentences

A level without a bridge flag is no height: such a road, walk or single tram lies on the ground, unless it is held up between two
crossings or bridges at most 200 m apart, or 600 m where nothing on the ground meets it. A railway keeps the height it had, all its
tracks together. Where a road on the ground meets a stretch or a railway, it comes down to that road.

## Metres on the ground and held up (2.1)

In the areas' tiles, from the bakes' reports; "up" holds the ramps as well.

| Area | Roads down | up | Rail down | up | Walks down | up |
|---|---|---|---|---|---|---|
| bangkok | 461 | 6 | 0 | 0 | 3416 | 843 |
| tokyo | 2558 | 2989 | 4199 | 60196 | 2668 | 12759 |
| osaka | 2008 | 1078 | 1406 | 44240 | 1122 | 4505 |
| kamikochi | 0 | 0 | 0 | 0 | 0 | 0 |
| boston | 1483 | 1826 | 0 | 9 | 4827 | 1753 |
| all five | 6510 | 5899 | 5605 | 104446 | 12032 | 19860 |

`held_m` stays at 200 m, the most the margin leaves. What it decides is the Toden Arakawa line: its crossing at
`35.719803, 139.714516` lies between two streets 348 m apart, which count up to `held_m` on each side. With 100 and 150 m its two
tracks stand on a hump there, up to 6.1 m high; with 200 m they lie on the ground.

The ten longest that come down in each area (Kamikochi has none): kind, class, level, metres, extent in metres, where.

| Area | Kind | Class | Level | m | Extent | Where |
|---|---|---|---|---|---|---|
| tokyo | rail | tram | 1 | 2127 | 2063 | 35.724571, 139.718414 |
| tokyo | rail | tram | 1 | 1307 | 1276 | 35.721492, 139.715879 |
| tokyo | rail | standard_gauge | 2 | 657 | 641 | 35.726673, 139.700415 |
| tokyo | roads | service | 1 | 405 | 192 | 35.653651, 139.706507 |
| tokyo | roads | pedestrian | 1 | 299 | 111 | 35.675111, 139.713117 |
| tokyo | roads | trunk | 1 | 261 | 252 | 35.710298, 139.776688 |
| tokyo | roads | pedestrian | 1 | 248 | 229 | 35.651248, 139.760325 |
| tokyo | walks | footway | 1 | 204 | 121 | 35.721326, 139.806036 |
| tokyo | walks | footway | 1 | 184 | 184 | 35.701398, 139.790877 |
| tokyo | walks | footway | 1 | 168 | 168 | 35.660853, 139.700921 |
| osaka | rail | standard_gauge | 1 | 689 | 664 | 34.680256, 135.457368 |
| osaka | roads | trunk | 1 | 526 | 526 | 34.711716, 135.453532 |
| osaka | walks | footway, steps | 1 | 263 | 160 | 34.694735, 135.503919 |
| osaka | roads | service | 1 | 224 | 76 | 34.720937, 135.525211 |
| osaka | walks | footway | 1 | 164 | 163 | 34.708449, 135.491306 |
| osaka | roads | unclassified | 1 | 164 | 130 | 34.659378, 135.52339 |
| osaka | walks | footway | 1 | 103 | 102 | 34.646758, 135.468747 |
| osaka | roads | primary | 1 | 103 | 102 | 34.645201, 135.45455 |
| osaka | roads | primary | 1 | 78 | 77 | 34.689818, 135.517316 |
| osaka | roads | tertiary | 1 | 65 | 65 | 34.673353, 135.481019 |
| boston | walks | footway | 1 | 462 | 183 | 42.352371, -71.063621 |
| boston | walks | footway | 1 | 443 | 233 | 42.374022, -71.049745 |
| boston | walks | footway | 1 | 291 | 163 | 42.350983, -71.058528 |
| boston | roads | service | 1 | 282 | 282 | 42.34404, -71.023894 |
| boston | walks | footway | 1 | 227 | 131 | 42.364184, -71.066108 |
| boston | walks | footway | 1 | 223 | 104 | 42.348544, -71.081162 |
| boston | roads | motorway | 1 | 204 | 204 | 42.377539, -71.027396 |
| boston | roads | secondary | 1 | 201 | 201 | 42.34941, -71.074591 |
| boston | walks | footway | 1 | 192 | 186 | 42.360222, -71.065041 |
| boston | walks | footway | 1 | 190 | 88 | 42.346611, -71.082417 |
| bangkok | walks | footway | 1 | 837 | 794 | 13.734878, 100.516156 |
| bangkok | walks | footway | 1 | 601 | 418 | 13.73191, 100.552174 |
| bangkok | walks | footway | 1 | 393 | 309 | 13.730912, 100.518045 |
| bangkok | walks | footway | 1 | 315 | 196 | 13.733746, 100.526896 |
| bangkok | roads | service | 2 | 282 | 138 | 13.718551, 100.476869 |
| bangkok | walks | footway | 1 | 224 | 220 | 13.737232, 100.517252 |
| bangkok | walks | footway | 1 | 206 | 140 | 13.735076, 100.528335 |
| bangkok | walks | path | 1 | 158 | 155 | 13.734037, 100.512423 |
| bangkok | walks | footway, steps | 3/2 | 131 | 53 | 13.737713, 100.513624 |
| bangkok | walks | path | 1 | 123 | 123 | 13.748365, 100.499326 |

## The tracks of one railway (2.2)

Metres of track with another within 10 m beside it that was at most 1 m higher or lower in the files of before and is more than
1 m higher or lower now, on the final files. The counter was tried first on files whose tracks had come apart, and found the places known.

| Area | Even before, m | Not now: each track judged alone | Not now: this rule |
|---|---|---|---|
| Tokyo | 223 388 | 15 129 | 0 |
| Osaka | 277 479 | 8 331 | 0 |
| Boston | 207 318 | 0 | 0 |
| Bangkok | 117 002 | 0 | 0 |

The lines of Kamikochi did not change.

## Under the terrain and on the water (2.2)

What the new heights bring under the terrain by more than 0.3 m, or down on water, and the old ones did not. Counted before railways
of one track were judged as well; that step moved 28 lines, all back to their heights of before, among them the one of Osaka that
lay under the terrain.

| Area | Under the terrain, m | Deepest, m | Down on water, m | Free ends down on water |
|---|---|---|---|---|
| Tokyo | 66 | 2.0 | 108 | 1: `35.709989, 139.798111` |
| Osaka | 0 | | 369 | 2: `34.669190, 135.497124`, `34.694701, 135.504338` |
| Boston | 15 | 1.0 | 574 | 1: `42.373338, -71.048899` |
| Bangkok | 0 | | 0 | 0 |

On the water lie landing stages, terraces on a river bank and a pier, which stood 6.5 m over it before, and in Tokyo two walks of
24 m beside a bridge over a canal (`35.671512, 139.792318`), which stood 6.5 m high and cross the canal on its surface now. The
bake of the lines does not read water.

## How far it looks

| Step | Way |
|---|---|
| a height from a deck's height (second bound) | 1 400 m |
| that deck's height from a stretch with only a level (first bound, shortened for these alone) | 750 m |
| what holds that stretch up, 600 m along it, and the roads beside that place, 200 m along and 50 m across | 850 m |
| together, `margin_m` | 3 000 m |

The other bounds travel 1 400 m each as before, 2 800 m together. Whether 400 or 650 m come out of the first bound, the heights of
Tokyo, Osaka and Boston are the same, line by line. Shortening every bound instead moved five tunnels in Tokyo by up to 1.2 m and
two lines in Osaka by up to 1.7 m; it was left out.

## Tests (2.2, 2.3, 2.4)

| Scenario | Test |
|---|---|
| Tram in a street | `tram_in_a_street`, bake case `levels` |
| Railway on a bank; tram that nothing meets | `railway_on_a_bank`, bake case `levels` |
| Viaduct without a bridge flag | `viaduct_without_a_bridge_flag`, as one segment and as segments of 97 m; bake case `levels` |
| One street under it | `one_street_under_it` |
| Nothing meets it between two bridges | `between_two_bridges` |
| A walk that ends over a lake | `from_a_bridge_to_an_end_that_nothing_meets` |
| Streets under a railway of four tracks; tracks far apart | `the_tracks_of_one_railway` |
| A road on the ground meets one track | `a_road_on_the_ground_that_meets_a_railway` |
| Crossing without a connector between two level crossings; streets too far apart to count | `crossing_between_two_level_crossings` |
| Stairs from below | `a_walk_beside_stairs_from_below` |
| Other tiles and chunks | the bakes of 3.1 |
| Area with such stretches | Tokyo's report (3.3), bake case `levels` |
| Margin; held longer than the margin leaves | `native/settings/tests.rs`, `devkit/tests/stops.rs` |
| Held at another length | `testdata/settings/recorded.json` |
| a bridge at one end only, over several segments | `a_bridge_at_one_end` |
| walks do not count; a street between two crossings; two levels and a bridge over one; a walk over a street; a ramp at a bridge's end | `walks_that_meet_it_do_not_count`, `street_between_two_crossings`, `two_levels_alone_and_a_bridge_over_one`, `a_walk_over_a_street`, `a_ramp_at_the_end_of_a_bridge` |

The tests are in `native/network/levels/tests.rs`. The message of a refused margin: "tiles.margin_m (3000 m) must cover twice
heights.reach_m and heights.held_m (2 x 1400 m + 201 m)".

Recorded outputs that changed, 3 of 47 cases, and the new one:

| Case | The stretch with a level above 0 and no bridge flag |
|---|---|
| `along` | `s-on` over a railway along the same line keeps its 7.5 m at one end and comes down; `s-beside` crosses nothing and lies at 0 |
| `hump` | `s-long`, 5 km over one railway: 7.5 m at the crossing, on the ground elsewhere |
| `situations` | `stretches` of `s-layers`: a bridge that goes on with only a level comes down from its end |
| `levels` | new: a tram, a viaduct, a railway on a bank |

## The same lines in every tile and chunk (3.1)

The lines of the baked sets with their pieces joined, class, spans, points and heights compared exactly; the metres of the
reports are equal too. Tokyo's were baked with the final program, the tiles of 500 m and the chunks of 3 of the others before
railways of one track were judged as well.

| Area | Lines | Tiles of 500 m | Chunks of 3 tiles |
|---|---|---|---|
| Bangkok | 42 988 | the same | the same |
| Tokyo | 72 182 | the same | the same |
| Osaka | 67 183 | the same | the same |
| Kamikochi | 384 | the same | the same |
| Boston | 54 988 | the same | the same |

Against the files of before: every other layer and the settings in the header are the same.

| Area | Lines that differ in heights or vertices | Class, spans, ends | Farthest between two courses, m |
|---|---|---|---|
| Bangkok | 160 | the same | 1.02 |
| Tokyo | 526 | the same | 1.01 |
| Osaka | 316 | the same | 1.03 |
| Kamikochi | 0 | the same | 0 |
| Boston | 340 | the same | 1.00 |

1 m is the tolerance of the simplification, which keeps other vertices where the heights change elsewhere.

## Pictures (3.2)

108 places near by, each before and after, in the plain look without the houses, which hide the roads; the named ones in the
natural look with the houses as well. 58 are better, 50 the same, none is worse. The places are the ten longest stretches laid
down and held up per area when the places were chosen, with their lengths then, five raised streets of Osaka and of Boston, the
named ones, and seven that came among the ten longest while the rule was made (`-new-`). The places near a line that the last step
moved were taken again on the final files, Seibu, Ueno and Tennoji in both looks.

| Place | What | Where | Verdict |
|---|---|---|---|
| tokyo-down-01 | tram, level 1, 2127 m | 35.724571, 139.718414 | better |
| tokyo-down-02 | tram, level 1, 1307 m | 35.721492, 139.715879 | better |
| tokyo-down-03 | standard_gauge, level 2, 681 m | 35.726673, 139.700415 | better |
| tokyo-down-04 | standard_gauge, level 1, 570 m | 35.646236, 139.749275 | same: the railway keeps its height, all its tracks |
| tokyo-down-05 | service, level 1, 405 m | 35.653651, 139.706507 | better |
| tokyo-down-06 | standard_gauge, level 1, 347 m | 35.691569, 139.699981 | same: the railway keeps its height, all its tracks |
| tokyo-down-07 | standard_gauge, level 1, 314 m | 35.707172, 139.701694 | same: the railway keeps its height, all its tracks |
| tokyo-down-08 | pedestrian, level 1, 299 m | 35.675111, 139.713117 | better |
| tokyo-down-09 | standard_gauge, level 1, 275 m | 35.725107, 139.708522 | same: the railway keeps its height, all its tracks |
| tokyo-down-10 | trunk, level 1, 261 m | 35.710298, 139.776688 | same: the road under the expressway, now on the ground, is hidden by it |
| tokyo-up-01 | standard_gauge, level 1, 2962 m | 35.680228, 139.766464 | same |
| tokyo-up-02 | footway, level 1, 799 m | 35.68197, 139.767578 | same |
| tokyo-up-03 | standard_gauge, level 1, 537 m | 35.676621, 139.765193 | same |
| tokyo-up-04 | footway, level 4, 517 m | 35.644214, 139.780491 | same |
| tokyo-up-05 | standard_gauge, level 1, 476 m | 35.72801, 139.70991 | same |
| tokyo-up-06 | standard_gauge, level 1, 465 m | 35.647738, 139.752005 | same: the railway keeps its height, all its tracks |
| tokyo-up-07 | service, level 4/3, 462 m | 35.688564, 139.70074 | same |
| tokyo-up-08 | standard_gauge, level 1, 418 m | 35.68549, 139.768348 | same |
| tokyo-up-09 | footway, steps, level 3/2/1/4/5, 378 m | 35.655386, 139.756731 | same |
| tokyo-up-10 | standard_gauge, level 1, 371 m | 35.643218, 139.743664 | same |
| osaka-down-01 | standard_gauge, level 1, 1446 m | 34.724659, 135.458304 | same: the railway keeps its height, all its tracks |
| osaka-down-02 | standard_gauge, level 2, 689 m | 34.728602, 135.507969 | same: the railway keeps its height, all its tracks |
| osaka-down-03 | standard_gauge, level 1, 591 m | 34.679818, 135.455063 | better |
| osaka-down-04 | trunk, level 1, 526 m | 34.711716, 135.453532 | better |
| osaka-down-05 | footway, steps, level 1, 263 m | 34.694735, 135.503919 | better |
| osaka-down-06 | service, level 1, 224 m | 34.720937, 135.525211 | better |
| osaka-down-07 | standard_gauge, level 1, 212 m | 34.718214, 135.464023 | same: the railway keeps its height, all its tracks |
| osaka-down-08 | footway, level 1, 201 m | 34.647735, 135.466452 | same: the pier keeps its height |
| osaka-down-09 | standard_gauge, level 1, 187 m | 34.714552, 135.467459 | same: the railway keeps its height, all its tracks |
| osaka-down-10 | standard_gauge, level 2, 177 m | 34.721919, 135.463083 | same: the railway keeps its height, all its tracks |
| osaka-up-01 | standard_gauge, level 2, 2123 m | 34.646739, 135.517046 | same: a siding behind the station that no road meets keeps its height |
| osaka-up-02 | standard_gauge, level 1, 1362 m | 34.692789, 135.535418 | same |
| osaka-up-03 | standard_gauge, level 1, 442 m | 34.715919, 135.466065 | same: the railway keeps its height, all its tracks |
| osaka-up-04 | standard_gauge, level 1, 427 m | 34.720124, 135.463863 | same: the single track keeps its height |
| osaka-up-05 | standard_gauge, level 1, 423 m | 34.713658, 135.547701 | same |
| osaka-up-06 | standard_gauge, level 2, 413 m | 34.702571, 135.54111 | same |
| osaka-up-07 | standard_gauge, level 2, 399 m | 34.710084, 135.491261 | same |
| osaka-up-08 | standard_gauge, level 1, 315 m | 34.706695, 135.542904 | same |
| osaka-up-09 | footway, steps, level 1, 307 m | 34.680834, 135.530653 | same |
| osaka-up-10 | standard_gauge, level 1, 304 m | 34.716755, 135.54977 | same |
| osaka-street-1 | unclassified, level 1, 164 m | 34.659378, 135.52339 | better |
| osaka-street-2 | trunk, level 1/2, 125 m | 34.709569, 135.492871 | better |
| osaka-street-3 | service, level 1, 119 m | 34.685566, 135.479085 | better: one hump over the street it crosses is left of 160 m of deck |
| osaka-street-4 | primary, level 1, 114 m | 34.708809, 135.487969 | better |
| osaka-street-5 | primary, level 1, 103 m | 34.645201, 135.45455 | better |
| boston-down-01 | footway, level 1, 462 m | 42.352371, -71.063621 | better |
| boston-down-02 | footway, level 1, 443 m | 42.374022, -71.049745 | better: the pier lies on the water instead of 6.5 m over it |
| boston-down-03 | footway, level 1, 291 m | 42.350983, -71.058528 | better |
| boston-down-04 | service, level 1, 282 m | 42.34404, -71.023894 | better |
| boston-down-05 | footway, level 1, 227 m | 42.364184, -71.066108 | better |
| boston-down-06 | footway, level 1, 223 m | 42.348544, -71.081162 | better |
| boston-down-07 | motorway, level 1, 204 m | 42.377539, -71.027396 | same: the ramp beside the motorway lies on the ground |
| boston-down-08 | secondary, level 1, 201 m | 42.34941, -71.074591 | better |
| boston-down-09 | footway, level 1, 192 m | 42.360222, -71.065041 | better |
| boston-down-10 | footway, level 1, 190 m | 42.346611, -71.082417 | better |
| boston-up-01 | service, level 2, 503 m | 42.350202, -71.055742 | same |
| boston-up-02 | service, level 2, 477 m | 42.348113, -71.075137 | same: the car park keeps both storeys; the street at the end of the bridge lies on the ground |
| boston-up-03 | footway, level 1, 269 m | 42.362722, -71.019043 | same |
| boston-up-04 | primary, level 1, 161 m | 42.347844, -71.085889 | better: the walks beside the bridge come down with it |
| boston-up-05 | footway, level 1, 124 m | 42.371802, -71.071352 | same |
| boston-up-06 | footway, level 1, 124 m | 42.348408, -71.079842 | better: the walks round the pond lie on the ground, the ones over the street stay up |
| boston-up-07 | cycleway, level 1, 111 m | 42.349428, -71.048253 | same |
| boston-up-08 | motorway, level 2, 93 m | 42.390896, -71.082969 | same: one carriageway climbs from the ground beside the others |
| boston-up-09 | footway, level 1, 77 m | 42.342381, -71.052605 | better: only the bridge over the railway is left up |
| boston-up-10 | steps, footway, level 1, 69 m | 42.349507, -71.042193 | better: the ramps meet the street |
| boston-street-1 | service, level 1, 137 m | 42.335501, -71.085839 | better |
| boston-street-2 | primary, level 1, 107 m | 42.384231, -71.072901 | better |
| boston-street-3 | service, level 2, 93 m | 42.350938, -71.055669 | same |
| boston-street-4 | residential, level 1, 86 m | 42.374816, -71.050606 | better |
| boston-street-5 | primary, level 1, 66 m | 42.36053, -71.119799 | same |
| bangkok-down-01 | footway, level 1, 837 m | 13.734878, 100.516156 | better |
| bangkok-down-02 | footway, level 1, 601 m | 13.73191, 100.552174 | better |
| bangkok-down-03 | footway, level 1, 393 m | 13.730912, 100.518045 | better |
| bangkok-down-04 | footway, level 1, 315 m | 13.733746, 100.526896 | better |
| bangkok-down-05 | service, level 2, 282 m | 13.718551, 100.476869 | better |
| bangkok-down-06 | footway, level 1, 224 m | 13.737232, 100.517252 | better |
| bangkok-down-07 | footway, level 1, 206 m | 13.735076, 100.528335 | better |
| bangkok-down-08 | path, level 1, 158 m | 13.734037, 100.512423 | better |
| bangkok-down-09 | footway, steps, level 3/2, 131 m | 13.737713, 100.513624 | better |
| bangkok-down-10 | path, level 1, 123 m | 13.748365, 100.499326 | better |
| bangkok-up-01 | footway, level 1, 89 m | 13.730283, 100.515828 | better: only what crosses a street is up |
| bangkok-up-02 | cycleway, level 1, 88 m | 13.73296, 100.544842 | same |
| bangkok-up-03 | footway, level 1, 74 m | 13.741512, 100.524704 | better: two of the walks are left up, the others lie on the ground |
| bangkok-up-04 | footway, level 1, 49 m | 13.729312, 100.555706 | same |
| bangkok-up-05 | footway, level 1, 39 m | 13.745642, 100.534223 | better: the road under the station lies on the ground |
| bangkok-up-06 | footway, level 1, 36 m | 13.725998, 100.555026 | better: the steps meet the path |
| bangkok-up-07 | footway, level 1, 17 m | 13.737494, 100.516672 | better: the walk and four streets lie on the ground |
| bangkok-up-08 | footway, level 1, 15 m | 13.756531, 100.495074 | better: the bridge is no longer longer than the canal |
| bangkok-up-09 | steps, level 1, 13 m | 13.730493, 100.554222 | same: the walk over the lake keeps its height |
| bangkok-up-10 | steps, level 1, 13 m | 13.746541, 100.528178 | same |
| tokyo-named-arakawa | Toden Arakawa line, the place of the proposal | 35.724527, 139.718327 | better: the line and the streets that meet it lie on the ground |
| tokyo-named-arakawa-street | Toden Arakawa line, a street that crosses it without a connector | 35.719803, 139.714516 | better: the street without a connector is a level crossing |
| tokyo-named-seibu | Seibu Ikebukuro line | 35.726012, 139.702812 | better: on the ground between the houses, the street beside it no longer climbs |
| tokyo-named-station | Tokyo station, south end | 35.679038, 139.766187 | same: the railway keeps its height, all its tracks |
| tokyo-named-hamamatsucho | railways north of Hamamatsucho | 35.658174, 139.75779 | same: the railway keeps its height, all its tracks |
| tokyo-named-ueno | walks beside stairs from below, Ueno | 35.71213, 139.776552 | better: the walk lies on the ground, the bridge comes down to it by its stairs |
| osaka-named-tennoji | Tennoji station | 34.646884, 135.517092 | same: the railway keeps its height, all its tracks |
| osaka-named-kyobashi | railways south of Kyobashi | 34.690947, 135.535167 | same: the railway keeps its height, all its tracks |
| osaka-fork-1 | a street that ends at a footway of level 1 | 34.687773, 135.555603 | same |
| boston-fork-1 | motorway ramp that forks into two of level 2 | 42.390733, -71.082793 | better: one carriageway climbs from the ground instead of standing as a wall across the others |
| boston-fork-2 | streets at the end of a bridge of level 1 | 42.34788, -71.085584 | better: the street behind the bridge no longer drops from 6.5 m |
| tokyo-new-1 | pedestrian, level 1, 248 m | 35.651248, 139.760325 | better |
| tokyo-new-2 | footway, level 1, 204 m | 35.721326, 139.806036 | better |
| tokyo-new-3 | footway, level 1, 184 m | 35.701398, 139.790877 | better |
| tokyo-new-4 | footway, level 1, 168 m | 35.660853, 139.700921 | better |
| osaka-new-1 | footway, level 1, 164 m | 34.708449, 135.491306 | better |
| osaka-new-2 | standard_gauge, level 1, 86 m | 34.644891, 135.516309 | same: the railway keeps its height, all its tracks |
| osaka-new-3 | primary, level 1, 78 m | 34.689818, 135.517316 | better |

## Time and memory of Tokyo's bake (3.3)

One bake each, alone, four workers.

| | Before | After |
|---|---|---|
| seconds | 4.38 | 4.34 |
| of them the transformation | 2.36 | 2.39 |
| peak, MB resident | 644 | 656 |
| peak, MB private | 708 | 730 |

"After" was taken before the tracks of a railway were judged together; the finished rule was not timed. With it the city files of
Tokyo's set have 8 307 529 bytes (8 308 857 before), a mean of 3.273 vertices per segment (3.273) and 3 312 ramps steeper than
their class allows (3 436).

City files of the other sets, bytes: Bangkok 6 744 191 before and 6 743 596 now, Osaka 8 826 586 and 8 826 450, Boston 5 690 227 and
5 688 263.

## The files of this machine (3.4)

The files of before of the test areas are in `data/baked-before/85-road-levels/`. The new city files, sets and terrain of Bangkok,
Boston, Osaka and Tokyo are in `data/86/rail/`; Osaka's and Tokyo's were opened in the viewer for the last pictures, Bangkok's and
Boston's lines are those of the files opened before. Kamikochi does not change. Other maps, and the GLBs, get the rule when they are
made the next time.

## Checks (4.1)

| Check | Exit |
|---|---|
| `cargo fmt --check`, clippy of the workspace, final code | 0 |
| `cargo test --workspace`, final code: 165 tests | 0 |
| the tests of `reader/`, which the last step does not touch | 0 |
| `node --test` of `verification` and `observations`, before the last step | 0 |
| `viewer/form.test.mjs`, whose files have not changed since | 0 |
| the browser module and `native/tests/browser.test.mjs`, before the tracks of a railway were judged together | 0 |

## The page before and after (4.2)

`data/86/before-after.html`, 119 pairs, 22.3 MB, put together from the pictures above; its list `data/86/compare.json`.
