# Acceptance

Measured on this machine (Core Ultra 9 275HX, its built-in Intel graphics, Windows 11, Edge without
a window at 1280 × 720, up to 120 frames a second), on the maps with terrain, by key events of the
browser; positions are those of the page's camera after each frame it drew.

## 2.1 The present

One key held for a second; the speed is that of the full flight, from 0.4 s after the key went down
until it goes up. "Distance" is the mean distance along the view to the drawn ground in that time.
"Low": 50 m over the ground, aimed 900 m ahead, 3° under the horizon. "Way" is all the camera went.

| Area | View | Ground over the sea (m) | Distance (m) | Speed (m/s) | Of the distance a second | Way (m) |
|---|---|---:|---:|---:|---:|---:|
| Bangkok | 50 m, 45°, W | 7 | 71 | 57 | 0.80 | 37 |
| Bangkok | 300 m, 45°, W | 7 | 428 | 307 | 0.72 | 308 |
| Bangkok | 3 km, 45°, W | 7 | 4246 | 2992 | 0.70 | 3012 |
| Bangkok | low, W | 7 | 848 | 51 | 0.06 | 31 |
| Bangkok | low, D | 7 | 764 | 51 | 0.07 | 50 |
| Tokyo | 50 m, 45°, W | 3 | 70 | 53 | 0.75 | 53 |
| Tokyo | 300 m, 45°, W | 3 | 424 | 303 | 0.71 | 305 |
| Tokyo | 3 km, 45°, W | 3 | 4243 | 3027 | 0.71 | 3004 |
| Kamikochi | 50 m, 45°, W | 1491 | 72 | 1544 | 21.48 | 1031 |
| Kamikochi | 300 m, 45°, W | 1491 | 423 | 1793 | 4.24 | 1166 |
| Kamikochi | 3 km, 45°, W | 1491 | 3194 | 4495 | 1.41 | 4505 |
| Kamikochi | low, W | 1493 | 1535 | 1593 | 1.04 | 1432 |
| Kamikochi | low, D | 1493 | 901 | 1593 | 1.77 | 1439 |
| Lake Ala-Kol | 50 m, 45°, W | 3521 | 67 | 3572 | 53.35 | 3576 |
| Lake Ala-Kol | 300 m, 45°, W | 3521 | 309 | 3821 | 12.37 | 3826 |
| Lake Ala-Kol | 3 km, 45°, W | 3952 | 4783 | 6949 | 1.45 | 6965 |

- The speed is the height over the sea: over the lake 53 times the distance in a second, in Bangkok
  less than one. Sideways 50 m over Kamikochi it is 1593 m/s, in Bangkok 51.
- Where the first frame after the key took long, the way is shorter than the speed says (37 m at
  57 m/s): of a frame over 0.1 s the rest was dropped.
- The camera stands in the very frame in which the key goes up.

## 2.2 The motion

`Flight` in `viewer/smooth.js`; `Ground.distanceAlong` in `viewer/drape.js` finds the drawn ground
along the view. Tests under Node, at 30, 60, 120 and 144 frames a second where the rate matters:

| Scenario of the spec | Test | Result |
|---|---|---|
| Speed by the distance, at least 80 m | a second at 1 km, 30 km, 100 m, 57 m and 1 m | 900, 27 000, 90, 80 and 80 m |
| Any frame rate | 2 s ahead, upward, over a ridge; also at 23 frames | apart by less than 2 % |
| Key let go | way of each frame after it | smaller every frame, over 5 frames, still within 0.4 s, no frame asked for after |
| A turn, and a turn back | direction of each frame | bends, never back; turned back within 0.4 s |
| Over a ridge | the distance leaps 1.1, 10 and 1000 times | less than 10 % from frame to frame |
| A long frame | one of 0.7 s against 84 short ones | apart by less than 0.1 % |

## 2.3 In the running page

| Case | Result |
|---|---|
| W, S, A, D from 300 m, 45° | 67.5° (the heading of the camera), 247.5°, 337.5°, 157.5°; 384 to 393 m/s each |
| E, Q | up 451 m, down 297 m in a second |
| W and D at once | 112.5°, halfway between them, 384 m/s as with one key |
| W held, S added | last frame 324 ms after S; none in the next 0.5 s with both held; S let go of, it flies on |
| Keyboard lost to a frame of the page, W held | still 316 ms after, last frame 324 ms after; none when the key went up outside |
| Another tab opened, W held | runs out; back again it stands, though the key never went up in the page |
| Without terrain, 50 m, 300 m, 3 km | 80, 382 and 3823 m/s; 1.13, 0.90 and 0.90 of the distance a second |
| Tile set of Kamikochi with terrain, window of 4 km, 4 s | 1474 m, tiles loaded again once, a frame of 492 ms among them; speed from frame to frame ±0.5 % |
| Tile set of 100 km of Bangkok, 5 s | 9559 m, tiles loaded again twice; speed from frame to frame ±0.0 % |

The first version moved the camera to the moment of the key event, which can lie after the time of
the frame that is drawn next. With real frames one frame then went 13.2 m instead of 8.7; with a clock
held by hand it did not show. A change of the keys now waits for the frame it belongs to.

## 3.1 The table again

Speed, share and way as in 2.1, by the browser's own clock.

| Area | View | Speed before (m/s) | Speed now (m/s) | Of the distance a second, before | now | Way of a second now (m) | Way of the distance |
|---|---|---:|---:|---:|---:|---:|---:|
| Bangkok | 50 m, 45°, W | 57 | 81 | 0.80 | 1.13 | 80 | 1.11 |
| Bangkok | 300 m, 45°, W | 307 | 384 | 0.72 | 0.90 | 388 | 0.91 |
| Bangkok | 3 km, 45°, W | 2992 | 3815 | 0.70 | 0.90 | 3829 | 0.90 |
| Bangkok | low, W | 51 | 761 | 0.06 | 0.95 | 729 | 0.91 |
| Bangkok | low, D | 51 | 691 | 0.07 | 0.92 | 701 | 0.93 |
| Tokyo | 50 m, 45°, W | 53 | 80 | 0.75 | 1.15 | 81 | 1.16 |
| Tokyo | 300 m, 45°, W | 303 | 381 | 0.71 | 0.90 | 386 | 0.91 |
| Tokyo | 3 km, 45°, W | 3027 | 3822 | 0.71 | 0.90 | 3855 | 0.91 |
| Kamikochi | 50 m, 45°, W | 1544 | 80 | 21.48 | 1.10 | 80 | 1.10 |
| Kamikochi | 300 m, 45°, W | 1793 | 383 | 4.24 | 0.90 | 385 | 0.91 |
| Kamikochi | 3 km, 45°, W | 4495 | 3327 | 1.41 | 0.95 | 3434 | 0.98 |
| Kamikochi | low, W | 1593 | 1258 | 1.04 | 0.80 | 1157 | 0.74 |
| Kamikochi | low, D | 1593 | 595 | 1.77 | 0.78 | 656 | 0.86 |
| Lake Ala-Kol | 50 m, 45°, W | 3572 | 80 | 53.35 | 1.13 | 80 | 1.13 |
| Lake Ala-Kol | 300 m, 45°, W | 3821 | 382 | 12.37 | 0.90 | 383 | 0.90 |
| Lake Ala-Kol | 3 km, 45°, W | 6949 | 4181 | 1.45 | 0.91 | 4235 | 0.92 |

Against the spec:

| Asked for | Measured |
|---|---|
| A second goes 0.6 to 1.2 of the distance, never less than 80 m | 0.74 to 1.16; 80 m where 0.9 of the distance is less |
| 3 s forward over Bangkok and over a ground above 2 500 m, less than 10 % apart | from 300 m: 1149.6 and 1146.8 m, 0.25 %; from 100 m: 388.2 and 383.2 m, 1.32 % (the lake, 3521 m) |
| 40 m over the street, a second forward: at least 80 m | 80.0 m, looking straight down, at 45° and at 60° |
| It stands 0.4 s after the key went up at the latest | 316 to 320 ms, the last frame 324 to 329 ms after |

One key held for 2 s, by a clock held by hand:

| Area | Key and view | 30 fps (m) | 60 fps (m) | 120 fps (m) | Places apart |
|---|---|---:|---:|---:|---:|
| Bangkok | W, 300 m | 767.9 | 767.9 | 767.9 | 0.00 % |
| Bangkok | E, 300 m | 1254.5 | 1254.5 | 1254.5 | 0.00 % |
| Bangkok | W, 50 m | 160.0 | 160.0 | 160.0 | 0.00 % |
| Kamikochi | W, 300 m | 765.4 | 765.4 | 765.4 | 0.00 % |
| Kamikochi | W, low | 1493.8 | 1493.8 | 1493.8 | 0.00 % |
| Kamikochi | D, low | 1577.7 | 1577.7 | 1577.7 | 0.00 % |
| Kamikochi | W, 3 km | 5906.5 | 5906.5 | 5906.5 | 0.00 % |
| Lake Ala-Kol | W, 300 m | 764.7 | 764.7 | 764.7 | 0.00 % |

The same with real frames, W for 2 s from 300 m, the page also slowed down on purpose (metres for
each second the key was held):

| Area | Full speed | 4 times slower | 10 times slower | 20 times slower | Apart |
|---|---:|---:|---:|---:|---:|
| Bangkok | 384.0 (120 fps) | 384.0 (120) | 383.9 (93) | 384.2 (11) | 0.08 % |
| Kamikochi | 382.7 (120 fps) | 382.7 (120) | 382.7 (103) | 383.1 (22) | 0.11 % |
| Lake Ala-Kol | 382.4 (120 fps) | 382.4 (121) | 382.4 (101) | 382.3 (53) | 0.04 % |

At 11 and 22 frames a second it stands 367 and 379 ms after the key went up.

## 3.2 Frame by frame

Bangkok from 300 m, 55°, at 60 frames a second, metres a frame:

| Part | Way of each frame |
|---|---|
| Start | 0.72 2.00 3.04 3.91 4.61 5.19 5.67 6.07 6.39 6.66 6.88 7.06 7.21 7.34 7.44 7.53 7.60 7.66 7.71 7.88 7.95, then 7.95 to 7.97 |
| Turn from W to D | 7.27 6.28 5.78 5.64 5.72 5.91 6.16 6.40 6.63 6.84 7.02 7.17 7.30 7.41 7.50 7.57 7.63 7.68 7.72 7.76 7.86 7.90, then 7.90 to 7.87 |
| Its heading | 67 73 86 100 112 122 130 136 141 144 147 149 151 152 153 154 155 155 156 156 156 157 158 |
| Stop | 7.14 5.87 4.83 3.97 3.26 2.68 2.20 1.81 1.49 1.22 1.01 0.83 0.68 0.56 0.46 0.38 0.31 0.25 0.17 0.00 |

Over the highest place of each map, 150 m above it, W for 3 s in four headings each. "Leap": the
largest change of the distance to the ground from one frame to the next.

| Area | Tilt | Leap of the distance | Way from frame to frame, 30 fps | 60 fps | 120 fps |
|---|---|---:|---:|---:|---:|
| Kamikochi (3089 m) | 45° | 421 % | 8.7 % | 4.3 % | 2.1 % |
| Kamikochi | 60° | 997 % | 8.7 % | 4.3 % | 2.1 % |
| Kamikochi | 80° | 692 % | 8.7 % | 4.3 % | 2.1 % |
| Ala-Kol (4214 m) | 45° | 3 % | 3.5 % | 3.0 % | 2.8 % |
| Ala-Kol | 60° | 449 % | 8.7 % | 4.3 % | 2.1 % |
| Ala-Kol | 80° | 509 % | 8.7 % | 4.3 % | 2.1 % |

- Low over the towers of Bangkok, 3 s: 0.23 % from frame to frame; houses do not count as ground.
- With real frames (four headings each at 60°): at most 3.2 % between frames under 20 ms and 4.3 %
  beside one of 25 ms; the speed never rises after the key went up. The limit is one of time, a change
  by the factor e^2.5 a second (2.56 measured, 2.54 with frames of up to 208 ms), so the tenth holds
  down to 26 frames a second. In another run one frame went to 13.4 %; its length was not kept, two
  frames of 50 ms on average give that.
- Behind a ridge the distance leaps at once and the speed takes up to a second to follow it: for
  that second the way is less than 0.6 of the new distance. The one without jolts goes
  first there, and the spec says so.
- Pictures of start, turn and stop (90 frames) and of a ridge in Kamikochi and at Ala-Kol (every
  fifth of the flight) were looked at: the picture moves on evenly, nothing jumps. They are deleted.
- The flight recorder's flights by keys (`--own`, Kamikochi low, forward, side and up) work, and what
  `docs/testing.md` says of them holds. It now lets a flight run out before the next one begins: the
  flight sideways gives the same numbers after another flight as alone. Its recordings are deleted.

## 3.3 The owner's judgement: outstanding

The two starting values stay in the code until the owner has flown over Bangkok and over the
mountains: 0.9 of the distance a second, at least 80 m/s. Worth a look first: low over the ground with
the view toward the horizon, where what the camera looks at is far away. 50 m over Bangkok, aimed
900 m ahead, it now goes 761 m/s where it went 51.

For other values, change all of these:

| Where | What |
|---|---|
| `viewer/smooth.js` | `FLIGHT_SHARE` (0.9) and `FLIGHT_SLOWEST_M` (80) |
| `viewer/smooth.test.mjs` | the ways and the two values in the first test of the flight, and 900 m/s in those of the start and the turn |
| The spec of `viewer`, "Same keyboard speed on every map" | the bounds 0.6 to 1.2, and 80 m there and in "Over the streets" |
| `docs/viewer.md`, "The flight by keys" | both numbers |

## 3.4 Checks

`node --test "viewer/**/*.test.mjs"`: 678 tests, exit 0. No Rust and no test of the native program is
touched, so the others were not run.

## 3.5 Not tested

- The owner's judgement of the two values (3.3).
- Another browser than Edge, a window on a real screen, a display of 144 frames a second or more
  (under Node only), Linux and macOS.
- The loss of the keyboard to another program's window: the browser without a window tells the page
  nothing of it. Tested were a frame of the page and another tab, which send the same event.
- The model look, and other areas: the motion knows neither look nor area.
- A computer that goes to sleep with a key held.
- The camera still goes through mountains, as before.
