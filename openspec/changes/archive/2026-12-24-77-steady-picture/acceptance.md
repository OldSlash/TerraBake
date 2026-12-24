# Acceptance

Measured on this machine: Windows 11, NVIDIA RTX 5090 Laptop and the built-in Intel graphics, 24
threads, headless Edge, pictures of 1600 × 900 (flights) and 1600 × 1000 (named views), all with
terrain. "Before" is the page of `main` at ef03700 with one line added, the camera handed to the
recorder.

## The recorder

| Check | Result |
|---|---|
| Its test on made-up frames | 9 tests pass: a blink, a moving edge, a slow change of light, a jump, strips, moves, holes, the plan, deletion |
| The proposal's four flights, by the tool, share of the pixels that blink (the trial's), and after the fixes | Bangkok `canals` forward 0.60 % (0.64), after 0.16 %; opened and zoomed 0.95 % (3.67, with larger steps), after 0.05 %; `elevated-rail` sideways 0.10 % (0.15), after 0.07 %; Kamikochi `forest-trails` forward 0.09 % (0.11), after 0.05 %. The strips before show the same places: the wall now green, now yellow, dots of walks and decks, single edges, crowns that change which is in front |
| Flight at the page's own speed over the border of a level (Kamikochi, 6 km, wheel) | names the frames in which blocks, trees and shadow maps change; the frame of the change stands in the strip |
| A block of the ground left out (Bangkok, `--without 200`) | found from 6 of 64 slanted views, at most 46 344 pixels, and from 3 of 64 at 50 m, at most 258 |
| `--clean` after a whole run and after one killed in its middle | the folder is gone after both, no browser is left |
| The commands of `docs/testing.md` | run as written in PowerShell under a server on port 8000: two single flights, the turn of Tokyo, the sweep of Bangkok, the whole run (465 recordings, none failed, 11 minutes); `--clean` was run for 2.4 and again for 5.5 |

The slow steps are a tenth of the trial's first ones: with steps of a pixel every window that moves on
by its width is marked (20 % of the pixels in `canals`).

## What there was

225 slow flights and 240 at the page's own speed: five areas, three looks, from afar, near by and
50 m over the ground, forward, sideways, turning, rising, zooming, and "Fly over" from afar. The worst
place of every slow flight in which more than 0.03 % of the pixels blink was looked at on its strip
(175 of 225), and of the flights at the page's own speed the worst place of every one that jumps by
more than 0.6 % of the picture (57 of 240). Ranked by harm:

| # | Fault | Where, look | Cause | |
|---|---|---|---|---|
| 1 | The whole city turns darker in one frame while the camera comes nearer | cities from afar, natural: up to 14 % of the picture in one frame ("Fly over", wheel) | A point is moved off its face before it is looked up in the shadow map, by 1.4 of its texels; the map changes from 3.5 to 2 m a texel at once, and with it the shadows of all houses lower than 5 m come | put right, 4.6 |
| 2 | Black and light grains all over the city from afar | cities, model 5 to 10 % of the pixels, plain 2 to 7 %, natural 1 to 3 % | Model: a wall's foot was darkened by its height, which lies far under the ground where the middle of a pixel is beside the wall; the wall turned black. All: houses smaller than a pixel, each with its own colour, light and shade | 4.7 |
| 3 | Half a forest vanishes or appears in one frame | Kamikochi, natural, rising and zooming: 15 to 19 % of the picture | The shadow map holds the shadows of trees that are not drawn any more, until it is drawn anew | 4.4 |
| 4 | Two houses share a wall or a roof, now the one shows, now the other | Bangkok `canals` at its right and elsewhere, natural and model; rails on one bed in Tokyo | two surfaces in one plane, and depth steps of 6 cm at 1 km and 6 m at 10 km with the near plane at 1 m | 4.2, 4.3 |
| 5 | Crowns change which is in front; a crown changes its picture; a square of forest changes from pictures to models | Kamikochi, natural; Tokyo's parks | flat pictures that cut each other; the picture for the height of view changes at once; so do squares of 128 m at 190 m. Model: squares of 200 m at 420 m | 4.4 |
| 6 | Trails, streams, walks, decks, parapets and moat walls as dots | all areas from afar, all looks | narrower than a pixel | 4.5 |
| 7 | **The hole**: slits along sunken roads and railways through which the sky shows | Bangkok at its western rim (100.477° E, 13.717° N and 13.710° N) and in the north-east (100.547° E, 13.764° N), Tokyo, Osaka, Boston; natural and plain, both levels; Kamikochi has none | the opening of a trench lies on the ground, the walls of the trench end at the line's own height, and the ground beside it is higher. The model look filled the openings already | 4.1 |
| 8 | All houses up to 10 m vanish or appear at once | cities, 1.5 to 1.8 % of the picture | one bound for the whole map | 4.6 |
| 9 | A road's middle line changes between whole and dashed; dashes, louvres on roofs and stripes on row houses jump | Boston `back-bay`, Osaka, Tokyo, natural | the width and the way of a road and the hash of a house worked out from neighbouring pixels, a hair off in some | 4.7 |
| 10 | Template trees as dark dots | Kamikochi, plain, from afar | smaller than a pixel | 4.7 |
| 11 | Dark single pixels in far mountains that lie in the haze | Kamikochi, plain, 50 m over the ground | the colour of a pixel at the rim of a sliver of ground is worked out beside it, falls below nothing and comes out black | 4.8 |

Sweeps for holes before, views with a hole of all views (both levels, 50 m over the ground and from 600 m at a slant), and the largest hole in pixels:

| Look | Bangkok | Kamikochi | Tokyo | Osaka | Boston |
|---|---|---|---|---|---|
| natural | 53 of 1600, 124 | 0 of 200 | 144 of 400, 1284 | 73 of 400, 1020 | 131 of 400, 3360 |
| model | 0 of 1600 | 0 of 200 | 0 of 400 | 0 of 400 | 0 of 400 |
| plain | 61 of 1600, 151 | 0 of 200 | 154 of 400, 1284 | 76 of 400, 1104 | 112 of 400, 3090 |

## What was done, and its flights before and after

Averages over the five areas and the five moves of the slow flights, share of the pixels that ever
blink, and squares with a pixel that blinks in more than 2 of 40 frames:

| Look, height | Share before, % | after, % | Squares before, a flight | after |
|---|---|---|---|---|
| natural, from afar | 1.48 | 0.11 | 156 | 14 |
| natural, near by | 0.30 | 0.15 | 81 | 24 |
| natural, 50 m over the ground | 0.29 | 0.24 | 42 | 25 |
| model, from afar | 4.32 | 0.14 | 150 | 9 |
| model, near by | 0.08 | 0.03 | 9 | 3 |
| model, 50 m over the ground | 0.19 | 0.19 | 1 | 1 |
| plain, from afar | 2.99 | 0.30 | 168 | 53 |
| plain, near by | 0.10 | 0.08 | 19 | 14 |
| plain, 50 m over the ground | 0.02 | 0.02 | 7 | 3 |

| Task | What was done | Its flights, before → after |
|---|---|---|
| 4.1 Holes | The openings of trenches are filled, behind the trenches, with the tone of their walls, in the natural and the plain look as the model look had it | the same sweeps: 0 holes in 9600 views of the five areas, three looks and both levels |
| 4.2 Depth | The near plane goes out to the nearest thing drawn, up to a sixteenth of the way to the target (`skyline.js`): in `canals` from 1 to 56 m; a reversed depth buffer was not needed (and would bring nothing on the 24-bit buffer of a page) | with 4.3: Bangkok `canals` forward 0.60 → 0.16 %, 211 → 16 squares, turning 0.65 → 0.19 %, 245 → 21 squares, rising 0.81 → 0.39 %, 195 → 114 squares; 50 m over the ground forward 0.06 → 0.03 %, 87 → 37 squares |
| 4.3 One plane | Every house a rank no house it touches has, every line of decks one of 32; the higher rank is moved toward the eye by 6 or 2 hundred-thousandths of the distance for each rank | the green and yellow house: the same wall in all 40 frames; rails of Tokyo's station on one bed: a pixel that blinked in 8 frames does in one |
| 4.4 Crowns | A picture bulges toward the eye; between two heights of view one picture turns into the other; models and pictures stand together over 50 m; the crowns of the model look grow out of one another over 100 m; the shadows of a forest go before its trees | Kamikochi `forest-trails` forward 0.09 → 0.05 %, 56 → 34 squares, sideways 0.13 → 0.07 %, 41 → 7 squares; the largest jump while rising there 18.5 → 5.9 %, from 50 m 19.4 → 5.5 %, sideways 3.5 → 2.1 % |
| 4.5 Thinner than a pixel | Roads, walks, rails, decks, walls, power lines at least 1.5 pixels wide and paler; parapets and streams paler; a wall seen from its edge takes the colour of its roof | Kamikochi from afar forward 0.78 → 0.09 %, 105 → 22 squares, plain 0.98 → 0.42 %, 124 → 90 squares; Osaka from afar 2.29 → 0.18 %, 189 → 10 squares |
| 4.6 What comes and goes | Points are moved off their faces for the shadow maps by a distance without steps; small houses shrink before they are left out | "Fly over" Bangkok 14.0 → 2.4 %, Tokyo 11.4 → 2.5 %, Osaka 9.6 → 3.0 %; by the wheel Bangkok 13.4 → 2.3 %, Tokyo 10.7 → 2.4 %; plain Bangkok 1.5 → 0.0 % |
| 4.7 Patterns | The type and the hash of a house, the way and the width of a road are taken from a corner of the triangle; roofs a few pixels wide lose their two sides; houses, their light and the shade between them draw nearer to the mean of the city from 5 to 16 m a pixel; the black walls of the model look; template trees shrink | Bangkok from afar sideways: natural 2.46 → 0.25 %, 168 → 22 squares, model 9.66 → 0.32 %, 215 → 22 squares, plain 5.55 → 0.68 %, 202 → 100 squares; Boston `back-bay` rising 0.14 → 0.08 %, 47 → 18 squares |
| 4.8 The rest | Colours below nothing in slivers of far ground came out black: they are held at nothing | Kamikochi, plain, 50 m over the ground, turning 0.07 → 0.02 %, 10 → 1 squares |

A cause that turned out to be another one: the darkening of the city was thought to be levels of the
ground; the blocks change without being seen (at most 0.1 % of the picture). The grains of the model
look were thought to be its many small houses; most were walls darkened to black.

## Every flight

The plain look was recorded once more after its piers were put right. A whole run with the final page gave
the same numbers: 425 of 465 flights to the last digit, the others within 0.003 % of the picture and one
square. No slow flight has become worse by its share or its squares; in some a single
pixel blinks more often (Bangkok, natural, 50 m over the ground, rising: 14 → 26 of 40 frames). Of the 240 at the page's own speed six jump by 0.14 to 0.81 % of
the picture more than before: Kamikochi, model, 50 m over the ground, forward (1.56 → 2.37 %) and zooming
(0.74 → 1.27 %), Tokyo, natural, near by rising (1.20 → 1.38 %) and 50 m over the ground turning (3.66 →
4.36 %), Boston, model, near by (1.05 → 1.33 %) and 50 m over the ground (0.27 → 0.41 %), both zooming.
Most likely it is the measure: in the frame that is held for comparison the second shape of the crowns
that change is missing, while on the page both come in the same frame. This was not shown separately.

Slow flights: the share of the pixels that ever blink, the squares of 40 × 40 in which a pixel blinks
in more than 2 of 40 frames, and the most frames one blinks in. "Jump": the largest part of the
picture that changes at once at the page's own speed when levels, houses, trees or shadow maps change.

| Flight | blink before, % | squares | worst | blink after, % | squares | worst | jump before, % | after |
|---|---|---|---|---|---|---|---|---|
| bangkok natural afar forward | 1.69 | 171 | 12 | 0.16 | 17 | 5 | 0.00 | 0.00 |
| bangkok natural afar side | 2.46 | 168 | 14 | 0.25 | 22 | 5 | 0.00 | 0.00 |
| bangkok natural afar turn | 1.20 | 158 | 20 | 0.05 | 0 | 2 | 0.00 | 0.00 |
| bangkok natural afar rise | 1.41 | 160 | 16 | 0.09 | 4 | 6 | 0.00 | 0.00 |
| bangkok natural afar zoom | 0.95 | 160 | 16 | 0.05 | 9 | 3 | 13.42 | 2.32 |
| bangkok natural near forward | 0.60 | 211 | 12 | 0.16 | 16 | 7 | 0.33 | 0.23 |
| bangkok natural near side | 0.26 | 53 | 20 | 0.16 | 23 | 6 | 0.31 | 0.31 |
| bangkok natural near turn | 0.65 | 245 | 17 | 0.19 | 21 | 10 | 0.21 | 0.17 |
| bangkok natural near rise | 0.81 | 195 | 23 | 0.39 | 114 | 23 | 1.40 | 1.32 |
| bangkok natural near zoom | 0.70 | 186 | 16 | 0.28 | 46 | 7 | 0.54 | 0.48 |
| bangkok natural low forward | 0.06 | 87 | 21 | 0.03 | 37 | 19 | 0.00 | 0.00 |
| bangkok natural low side | 0.03 | 13 | 13 | 0.01 | 6 | 4 | 0.00 | 0.00 |
| bangkok natural low turn | 0.17 | 81 | 15 | 0.14 | 57 | 15 | 0.12 | 0.12 |
| bangkok natural low rise | 0.18 | 48 | 14 | 0.16 | 34 | 26 | 0.00 | 0.00 |
| bangkok natural low zoom | 0.68 | 56 | 11 | 0.67 | 43 | 9 | 0.78 | 0.86 |
| bangkok model afar forward | 7.27 | 209 | 13 | 0.34 | 22 | 4 | 0.00 | 0.00 |
| bangkok model afar side | 9.66 | 215 | 13 | 0.32 | 22 | 5 | 0.00 | 0.00 |
| bangkok model afar turn | 4.88 | 198 | 9 | 0.05 | 3 | 3 | 0.00 | 0.00 |
| bangkok model afar rise | 5.87 | 201 | 9 | 0.26 | 23 | 4 | 0.00 | 0.00 |
| bangkok model afar zoom | 3.46 | 194 | 10 | 0.07 | 6 | 4 | 1.61 | 0.40 |
| bangkok model near forward | 0.09 | 16 | 8 | 0.01 | 1 | 3 | 0.09 | 0.09 |
| bangkok model near side | 0.07 | 1 | 5 | 0.02 | 0 | 2 | 0.01 | 0.01 |
| bangkok model near turn | 0.13 | 23 | 9 | 0.02 | 2 | 4 | 0.02 | 0.02 |
| bangkok model near rise | 0.11 | 26 | 18 | 0.01 | 6 | 11 | 0.10 | 0.10 |
| bangkok model near zoom | 0.11 | 18 | 9 | 0.03 | 2 | 7 | 0.20 | 0.20 |
| bangkok model low forward | 0.00 | 3 | 4 | 0.00 | 3 | 4 | 0.00 | 0.00 |
| bangkok model low side | 0.00 | 0 | 1 | 0.00 | 0 | 1 | 0.00 | 0.00 |
| bangkok model low turn | 0.01 | 3 | 13 | 0.00 | 2 | 13 | 0.05 | 0.08 |
| bangkok model low rise | 0.00 | 0 | 1 | 0.00 | 0 | 1 | 0.00 | 0.00 |
| bangkok model low zoom | 0.24 | 1 | 3 | 0.24 | 1 | 3 | 0.15 | 0.14 |
| bangkok plain afar forward | 4.80 | 205 | 12 | 0.26 | 38 | 5 | 0.00 | 0.00 |
| bangkok plain afar side | 5.55 | 202 | 16 | 0.68 | 100 | 18 | 0.00 | 0.00 |
| bangkok plain afar turn | 2.23 | 172 | 18 | 0.23 | 45 | 17 | 0.00 | 0.00 |
| bangkok plain afar rise | 3.79 | 192 | 11 | 0.19 | 45 | 5 | 0.00 | 0.00 |
| bangkok plain afar zoom | 1.81 | 171 | 13 | 0.11 | 26 | 8 | 1.48 | 0.00 |
| bangkok plain near forward | 0.04 | 10 | 4 | 0.03 | 2 | 4 | 0.08 | 0.08 |
| bangkok plain near side | 0.06 | 5 | 4 | 0.05 | 2 | 3 | 0.00 | 0.00 |
| bangkok plain near turn | 0.06 | 7 | 7 | 0.05 | 1 | 4 | 0.03 | 0.03 |
| bangkok plain near rise | 0.05 | 22 | 23 | 0.05 | 20 | 23 | 0.07 | 0.08 |
| bangkok plain near zoom | 0.10 | 16 | 5 | 0.09 | 14 | 5 | 0.00 | 0.00 |
| bangkok plain low forward | 0.00 | 4 | 5 | 0.00 | 2 | 3 | 0.00 | 0.00 |
| bangkok plain low side | 0.00 | 0 | 2 | 0.00 | 0 | 2 | 0.00 | 0.00 |
| bangkok plain low turn | 0.02 | 12 | 8 | 0.02 | 11 | 8 | 0.00 | 0.00 |
| bangkok plain low rise | 0.01 | 7 | 15 | 0.01 | 6 | 24 | 0.00 | 0.00 |
| bangkok plain low zoom | 0.08 | 9 | 7 | 0.08 | 8 | 5 | 0.00 | 0.00 |
| kamikochi natural afar forward | 0.78 | 105 | 12 | 0.09 | 22 | 7 | 0.01 | 0.01 |
| kamikochi natural afar side | 0.72 | 96 | 13 | 0.09 | 18 | 6 | 0.01 | 0.01 |
| kamikochi natural afar turn | 0.30 | 84 | 10 | 0.05 | 26 | 6 | 0.01 | 0.01 |
| kamikochi natural afar rise | 0.68 | 97 | 11 | 0.09 | 24 | 6 | 0.01 | 0.01 |
| kamikochi natural afar zoom | 0.27 | 72 | 10 | 0.06 | 18 | 7 | 1.64 | 1.28 |
| kamikochi natural near forward | 0.09 | 56 | 10 | 0.05 | 34 | 6 | 0.19 | 0.20 |
| kamikochi natural near side | 0.13 | 41 | 8 | 0.07 | 7 | 3 | 3.46 | 2.11 |
| kamikochi natural near turn | 0.13 | 34 | 10 | 0.09 | 19 | 10 | 0.41 | 0.30 |
| kamikochi natural near rise | 0.09 | 47 | 9 | 0.04 | 22 | 8 | 18.51 | 5.94 |
| kamikochi natural near zoom | 0.14 | 54 | 10 | 0.09 | 22 | 6 | 8.81 | 0.33 |
| kamikochi natural low forward | 0.06 | 65 | 16 | 0.03 | 50 | 17 | 6.26 | 6.08 |
| kamikochi natural low side | 0.09 | 48 | 13 | 0.03 | 11 | 10 | 6.49 | 1.12 |
| kamikochi natural low turn | 0.25 | 41 | 9 | 0.18 | 22 | 6 | 3.77 | 2.65 |
| kamikochi natural low rise | 0.11 | 78 | 15 | 0.05 | 49 | 9 | 19.40 | 5.53 |
| kamikochi natural low zoom | 0.66 | 83 | 9 | 0.34 | 41 | 8 | 7.24 | 2.87 |
| kamikochi model afar forward | 0.07 | 15 | 9 | 0.04 | 8 | 8 | 0.00 | 0.00 |
| kamikochi model afar side | 0.07 | 8 | 4 | 0.05 | 5 | 5 | 0.01 | 0.00 |
| kamikochi model afar turn | 0.04 | 16 | 10 | 0.02 | 6 | 3 | 0.01 | 0.01 |
| kamikochi model afar rise | 0.06 | 9 | 6 | 0.04 | 10 | 6 | 0.01 | 0.01 |
| kamikochi model afar zoom | 0.04 | 14 | 10 | 0.01 | 6 | 5 | 1.02 | 1.04 |
| kamikochi model near forward | 0.03 | 1 | 4 | 0.03 | 1 | 4 | 3.58 | 0.67 |
| kamikochi model near side | 0.04 | 2 | 3 | 0.04 | 2 | 3 | 7.39 | 7.25 |
| kamikochi model near turn | 0.03 | 3 | 3 | 0.03 | 3 | 3 | 1.68 | 0.54 |
| kamikochi model near rise | 0.03 | 0 | 2 | 0.03 | 0 | 2 | 3.86 | 2.45 |
| kamikochi model near zoom | 0.03 | 0 | 2 | 0.03 | 0 | 2 | 2.43 | 2.00 |
| kamikochi model low forward | 0.02 | 2 | 3 | 0.01 | 1 | 3 | 1.56 | 2.37 |
| kamikochi model low side | 0.03 | 2 | 3 | 0.01 | 2 | 3 | 0.69 | 0.75 |
| kamikochi model low turn | 0.05 | 1 | 3 | 0.03 | 1 | 3 | 2.37 | 1.22 |
| kamikochi model low rise | 0.05 | 1 | 3 | 0.03 | 0 | 2 | 3.55 | 2.21 |
| kamikochi model low zoom | 0.11 | 4 | 3 | 0.08 | 5 | 3 | 0.74 | 1.27 |
| kamikochi plain afar forward | 0.98 | 124 | 10 | 0.42 | 90 | 8 | 0.03 | 0.04 |
| kamikochi plain afar side | 1.27 | 129 | 12 | 0.38 | 82 | 7 | 0.03 | 0.03 |
| kamikochi plain afar turn | 0.54 | 94 | 10 | 0.27 | 78 | 8 | 0.02 | 0.02 |
| kamikochi plain afar rise | 0.88 | 127 | 9 | 0.43 | 94 | 6 | 0.08 | 0.08 |
| kamikochi plain afar zoom | 0.41 | 79 | 7 | 0.24 | 68 | 7 | 0.07 | 0.07 |
| kamikochi plain near forward | 0.01 | 1 | 3 | 0.01 | 1 | 3 | 0.00 | 0.00 |
| kamikochi plain near side | 0.01 | 2 | 4 | 0.01 | 1 | 3 | 0.00 | 0.00 |
| kamikochi plain near turn | 0.01 | 2 | 3 | 0.01 | 2 | 3 | 0.00 | 0.00 |
| kamikochi plain near rise | 0.02 | 2 | 4 | 0.02 | 2 | 3 | 0.00 | 0.00 |
| kamikochi plain near zoom | 0.01 | 0 | 2 | 0.01 | 0 | 2 | 0.00 | 0.00 |
| kamikochi plain low forward | 0.01 | 22 | 20 | 0.00 | 3 | 9 | 0.00 | 0.00 |
| kamikochi plain low side | 0.01 | 3 | 4 | 0.01 | 2 | 4 | 0.00 | 0.00 |
| kamikochi plain low turn | 0.07 | 10 | 4 | 0.02 | 1 | 3 | 0.00 | 0.00 |
| kamikochi plain low rise | 0.03 | 10 | 8 | 0.01 | 6 | 6 | 0.01 | 0.01 |
| kamikochi plain low zoom | 0.07 | 6 | 5 | 0.06 | 2 | 3 | 0.00 | 0.00 |
| tokyo natural afar forward | 1.83 | 175 | 12 | 0.14 | 15 | 5 | 0.00 | 0.00 |
| tokyo natural afar side | 2.75 | 183 | 10 | 0.28 | 20 | 5 | 0.00 | 0.00 |
| tokyo natural afar turn | 1.43 | 183 | 18 | 0.09 | 10 | 7 | 0.00 | 0.00 |
| tokyo natural afar rise | 1.59 | 178 | 12 | 0.10 | 13 | 4 | 0.00 | 0.00 |
| tokyo natural afar zoom | 1.15 | 181 | 18 | 0.06 | 13 | 10 | 10.71 | 2.42 |
| tokyo natural near forward | 0.25 | 126 | 15 | 0.09 | 14 | 10 | 0.53 | 0.50 |
| tokyo natural near side | 0.23 | 31 | 9 | 0.15 | 14 | 7 | 0.05 | 0.05 |
| tokyo natural near turn | 0.38 | 100 | 16 | 0.19 | 27 | 12 | 0.29 | 0.28 |
| tokyo natural near rise | 0.35 | 116 | 19 | 0.15 | 55 | 19 | 1.20 | 1.38 |
| tokyo natural near zoom | 0.39 | 83 | 12 | 0.19 | 21 | 4 | 0.47 | 0.56 |
| tokyo natural low forward | 0.04 | 42 | 14 | 0.03 | 27 | 10 | 0.92 | 0.03 |
| tokyo natural low side | 0.03 | 18 | 7 | 0.02 | 18 | 7 | 0.00 | 0.01 |
| tokyo natural low turn | 0.09 | 29 | 10 | 0.04 | 11 | 9 | 3.66 | 4.36 |
| tokyo natural low rise | 0.05 | 14 | 19 | 0.03 | 6 | 8 | 0.61 | 0.01 |
| tokyo natural low zoom | 0.66 | 57 | 8 | 0.46 | 37 | 7 | 0.85 | 0.93 |
| tokyo model afar forward | 6.22 | 198 | 11 | 0.20 | 10 | 3 | 0.00 | 0.00 |
| tokyo model afar side | 8.42 | 207 | 12 | 0.23 | 7 | 3 | 0.00 | 0.00 |
| tokyo model afar turn | 5.06 | 186 | 9 | 0.04 | 2 | 3 | 0.00 | 0.00 |
| tokyo model afar rise | 5.08 | 182 | 15 | 0.18 | 5 | 4 | 0.00 | 0.00 |
| tokyo model afar zoom | 3.55 | 169 | 9 | 0.04 | 1 | 3 | 2.33 | 0.58 |
| tokyo model near forward | 0.10 | 9 | 9 | 0.03 | 2 | 3 | 0.53 | 0.39 |
| tokyo model near side | 0.07 | 4 | 14 | 0.02 | 0 | 2 | 0.01 | 0.01 |
| tokyo model near turn | 0.14 | 16 | 9 | 0.02 | 0 | 2 | 0.20 | 0.17 |
| tokyo model near rise | 0.08 | 18 | 25 | 0.01 | 9 | 25 | 1.72 | 1.70 |
| tokyo model near zoom | 0.17 | 12 | 9 | 0.04 | 3 | 3 | 0.46 | 0.37 |
| tokyo model low forward | 0.00 | 2 | 6 | 0.00 | 1 | 3 | 0.00 | 0.01 |
| tokyo model low side | 0.00 | 0 | 1 | 0.00 | 0 | 1 | 0.00 | 0.00 |
| tokyo model low turn | 0.01 | 2 | 4 | 0.01 | 1 | 3 | 2.17 | 1.88 |
| tokyo model low rise | 0.00 | 1 | 3 | 0.00 | 0 | 1 | 0.00 | 0.00 |
| tokyo model low zoom | 0.07 | 4 | 3 | 0.07 | 2 | 3 | 0.36 | 0.19 |
| tokyo plain afar forward | 5.19 | 206 | 11 | 0.32 | 43 | 7 | 0.00 | 0.00 |
| tokyo plain afar side | 6.55 | 201 | 13 | 0.79 | 108 | 11 | 0.00 | 0.00 |
| tokyo plain afar turn | 3.10 | 183 | 13 | 0.22 | 42 | 12 | 0.00 | 0.00 |
| tokyo plain afar rise | 3.97 | 198 | 17 | 0.19 | 44 | 9 | 0.00 | 0.00 |
| tokyo plain afar zoom | 2.27 | 179 | 11 | 0.16 | 38 | 10 | 2.05 | 0.51 |
| tokyo plain near forward | 0.15 | 18 | 9 | 0.09 | 7 | 4 | 0.01 | 0.01 |
| tokyo plain near side | 0.16 | 12 | 5 | 0.12 | 11 | 4 | 0.00 | 0.00 |
| tokyo plain near turn | 0.19 | 34 | 10 | 0.13 | 21 | 6 | 0.02 | 0.01 |
| tokyo plain near rise | 0.14 | 52 | 25 | 0.08 | 41 | 25 | 0.03 | 0.03 |
| tokyo plain near zoom | 0.23 | 49 | 7 | 0.18 | 28 | 4 | 0.01 | 0.00 |
| tokyo plain low forward | 0.01 | 12 | 13 | 0.01 | 2 | 7 | 0.00 | 0.00 |
| tokyo plain low side | 0.00 | 1 | 3 | 0.00 | 2 | 4 | 0.00 | 0.00 |
| tokyo plain low turn | 0.03 | 8 | 7 | 0.02 | 4 | 3 | 0.00 | 0.00 |
| tokyo plain low rise | 0.02 | 7 | 8 | 0.01 | 1 | 8 | 0.00 | 0.00 |
| tokyo plain low zoom | 0.11 | 22 | 10 | 0.10 | 12 | 10 | 0.00 | 0.00 |
| osaka natural afar forward | 2.29 | 189 | 12 | 0.18 | 10 | 5 | 0.00 | 0.00 |
| osaka natural afar side | 2.98 | 187 | 8 | 0.35 | 20 | 6 | 0.00 | 0.00 |
| osaka natural afar turn | 1.75 | 197 | 17 | 0.08 | 13 | 10 | 0.00 | 0.00 |
| osaka natural afar rise | 1.81 | 186 | 13 | 0.10 | 12 | 6 | 0.00 | 0.00 |
| osaka natural afar zoom | 1.49 | 196 | 16 | 0.06 | 14 | 6 | 9.03 | 2.96 |
| osaka natural near forward | 0.22 | 49 | 16 | 0.13 | 14 | 7 | 0.31 | 0.30 |
| osaka natural near side | 0.42 | 32 | 6 | 0.31 | 14 | 5 | 0.13 | 0.13 |
| osaka natural near turn | 0.33 | 67 | 14 | 0.17 | 12 | 4 | 0.32 | 0.33 |
| osaka natural near rise | 0.19 | 76 | 23 | 0.07 | 43 | 23 | 1.19 | 1.24 |
| osaka natural near zoom | 0.32 | 48 | 15 | 0.22 | 20 | 4 | 0.33 | 0.32 |
| osaka natural low forward | 0.01 | 6 | 4 | 0.00 | 2 | 6 | 0.00 | 0.00 |
| osaka natural low side | 0.01 | 4 | 5 | 0.00 | 3 | 4 | 0.00 | 0.00 |
| osaka natural low turn | 0.03 | 12 | 8 | 0.02 | 11 | 8 | 0.40 | 0.38 |
| osaka natural low rise | 0.01 | 32 | 13 | 0.01 | 19 | 13 | 0.00 | 0.00 |
| osaka natural low zoom | 2.83 | 16 | 5 | 2.82 | 15 | 5 | 0.23 | 0.23 |
| osaka model afar forward | 8.00 | 209 | 13 | 0.47 | 29 | 5 | 0.00 | 0.00 |
| osaka model afar side | 10.05 | 210 | 15 | 0.47 | 34 | 5 | 0.00 | 0.00 |
| osaka model afar turn | 5.47 | 202 | 10 | 0.06 | 0 | 2 | 0.00 | 0.00 |
| osaka model afar rise | 5.74 | 199 | 10 | 0.24 | 9 | 6 | 0.00 | 0.00 |
| osaka model afar zoom | 4.66 | 188 | 13 | 0.11 | 10 | 3 | 3.10 | 0.58 |
| osaka model near forward | 0.07 | 4 | 3 | 0.03 | 3 | 3 | 0.02 | 0.02 |
| osaka model near side | 0.13 | 3 | 3 | 0.04 | 0 | 2 | 0.10 | 0.10 |
| osaka model near turn | 0.06 | 6 | 4 | 0.02 | 2 | 4 | 0.04 | 0.04 |
| osaka model near rise | 0.00 | 11 | 12 | 0.00 | 11 | 12 | 0.13 | 0.13 |
| osaka model near zoom | 0.12 | 13 | 4 | 0.05 | 12 | 4 | 0.60 | 0.60 |
| osaka model low forward | 0.00 | 0 | 1 | 0.00 | 0 | 1 | 0.00 | 0.00 |
| osaka model low side | 0.00 | 0 | 0 | 0.00 | 0 | 0 | 0.00 | 0.00 |
| osaka model low turn | 0.00 | 0 | 2 | 0.00 | 0 | 1 | 0.04 | 0.04 |
| osaka model low rise | 0.00 | 3 | 14 | 0.00 | 3 | 14 | 0.00 | 0.00 |
| osaka model low zoom | 4.17 | 1 | 3 | 4.17 | 0 | 2 | 0.20 | 0.20 |
| osaka plain afar forward | 5.40 | 207 | 15 | 0.37 | 35 | 10 | 0.00 | 0.00 |
| osaka plain afar side | 7.04 | 207 | 13 | 0.95 | 113 | 14 | 0.00 | 0.00 |
| osaka plain afar turn | 2.82 | 179 | 13 | 0.26 | 47 | 12 | 0.00 | 0.00 |
| osaka plain afar rise | 3.49 | 193 | 12 | 0.16 | 37 | 8 | 0.00 | 0.00 |
| osaka plain afar zoom | 2.25 | 185 | 10 | 0.15 | 24 | 10 | 2.67 | 0.27 |
| osaka plain near forward | 0.11 | 8 | 4 | 0.10 | 7 | 4 | 0.02 | 0.02 |
| osaka plain near side | 0.15 | 5 | 3 | 0.14 | 3 | 3 | 0.00 | 0.00 |
| osaka plain near turn | 0.05 | 9 | 5 | 0.05 | 4 | 4 | 0.02 | 0.02 |
| osaka plain near rise | 0.06 | 48 | 25 | 0.06 | 48 | 25 | 0.17 | 0.16 |
| osaka plain near zoom | 0.19 | 30 | 7 | 0.17 | 28 | 7 | 0.00 | 0.00 |
| osaka plain low forward | 0.00 | 2 | 5 | 0.00 | 1 | 3 | 0.00 | 0.00 |
| osaka plain low side | 0.00 | 1 | 3 | 0.00 | 1 | 3 | 0.00 | 0.00 |
| osaka plain low turn | 0.01 | 3 | 5 | 0.01 | 2 | 5 | 0.00 | 0.00 |
| osaka plain low rise | 0.00 | 6 | 27 | 0.00 | 4 | 27 | 0.00 | 0.00 |
| osaka plain low zoom | 0.01 | 1 | 3 | 0.01 | 1 | 3 | 0.00 | 0.00 |
| boston natural afar forward | 1.60 | 154 | 13 | 0.09 | 9 | 3 | 0.00 | 0.00 |
| boston natural afar side | 1.82 | 141 | 9 | 0.16 | 14 | 9 | 0.00 | 0.00 |
| boston natural afar turn | 1.43 | 159 | 17 | 0.05 | 6 | 11 | 0.00 | 0.00 |
| boston natural afar rise | 1.54 | 156 | 14 | 0.08 | 7 | 7 | 0.00 | 0.00 |
| boston natural afar zoom | 1.18 | 162 | 18 | 0.03 | 10 | 5 | 5.01 | 2.01 |
| boston natural near forward | 0.16 | 33 | 11 | 0.07 | 4 | 5 | 0.25 | 0.24 |
| boston natural near side | 0.16 | 22 | 8 | 0.11 | 7 | 4 | 0.14 | 0.14 |
| boston natural near turn | 0.17 | 33 | 17 | 0.09 | 11 | 13 | 0.18 | 0.19 |
| boston natural near rise | 0.14 | 47 | 16 | 0.08 | 18 | 12 | 0.78 | 0.76 |
| boston natural near zoom | 0.21 | 30 | 14 | 0.12 | 10 | 9 | 0.83 | 0.39 |
| boston natural low forward | 0.04 | 37 | 13 | 0.03 | 17 | 5 | 0.00 | 0.02 |
| boston natural low side | 0.05 | 18 | 7 | 0.03 | 14 | 7 | 0.00 | 0.01 |
| boston natural low turn | 0.13 | 37 | 7 | 0.10 | 28 | 7 | 0.66 | 0.54 |
| boston natural low rise | 0.08 | 55 | 29 | 0.06 | 30 | 29 | 0.63 | 0.00 |
| boston natural low zoom | 0.87 | 63 | 16 | 0.79 | 49 | 16 | 1.12 | 0.99 |
| boston model afar forward | 2.84 | 153 | 9 | 0.07 | 5 | 3 | 0.00 | 0.00 |
| boston model afar side | 4.78 | 169 | 9 | 0.08 | 6 | 5 | 0.00 | 0.00 |
| boston model afar turn | 2.75 | 148 | 8 | 0.02 | 3 | 17 | 0.00 | 0.00 |
| boston model afar rise | 2.19 | 139 | 11 | 0.06 | 3 | 4 | 0.00 | 0.00 |
| boston model afar zoom | 1.71 | 121 | 10 | 0.01 | 1 | 3 | 0.26 | 0.20 |
| boston model near forward | 0.08 | 7 | 4 | 0.06 | 3 | 4 | 0.02 | 0.02 |
| boston model near side | 0.11 | 10 | 3 | 0.09 | 8 | 3 | 0.01 | 0.01 |
| boston model near turn | 0.07 | 3 | 4 | 0.04 | 2 | 3 | 0.08 | 0.08 |
| boston model near rise | 0.03 | 5 | 6 | 0.04 | 3 | 6 | 0.19 | 0.11 |
| boston model near zoom | 0.08 | 8 | 3 | 0.05 | 4 | 3 | 1.05 | 1.33 |
| boston model low forward | 0.00 | 1 | 6 | 0.00 | 0 | 2 | 0.00 | 0.00 |
| boston model low side | 0.00 | 0 | 1 | 0.00 | 0 | 1 | 0.00 | 0.00 |
| boston model low turn | 0.00 | 0 | 2 | 0.00 | 0 | 2 | 0.39 | 0.37 |
| boston model low rise | 0.00 | 0 | 1 | 0.00 | 0 | 2 | 0.00 | 0.01 |
| boston model low zoom | 0.07 | 2 | 3 | 0.07 | 3 | 4 | 0.27 | 0.41 |
| boston plain afar forward | 2.52 | 173 | 12 | 0.15 | 29 | 10 | 0.00 | 0.00 |
| boston plain afar side | 3.24 | 169 | 12 | 0.27 | 34 | 7 | 0.00 | 0.00 |
| boston plain afar turn | 1.46 | 139 | 13 | 0.11 | 24 | 8 | 0.00 | 0.00 |
| boston plain afar rise | 2.25 | 158 | 12 | 0.14 | 33 | 9 | 0.00 | 0.00 |
| boston plain afar zoom | 1.00 | 116 | 11 | 0.07 | 19 | 6 | 0.23 | 0.05 |
| boston plain near forward | 0.10 | 19 | 6 | 0.08 | 9 | 6 | 0.04 | 0.04 |
| boston plain near side | 0.12 | 13 | 5 | 0.11 | 11 | 7 | 0.02 | 0.02 |
| boston plain near turn | 0.08 | 31 | 17 | 0.06 | 15 | 5 | 0.03 | 0.02 |
| boston plain near rise | 0.20 | 40 | 15 | 0.16 | 39 | 24 | 0.19 | 0.19 |
| boston plain near zoom | 0.15 | 32 | 9 | 0.12 | 24 | 9 | 0.08 | 0.07 |
| boston plain low forward | 0.01 | 5 | 4 | 0.01 | 5 | 4 | 0.00 | 0.00 |
| boston plain low side | 0.01 | 1 | 3 | 0.00 | 1 | 3 | 0.00 | 0.00 |
| boston plain low turn | 0.02 | 6 | 4 | 0.02 | 2 | 4 | 0.00 | 0.00 |
| boston plain low rise | 0.01 | 1 | 3 | 0.01 | 1 | 3 | 0.00 | 0.00 |
| boston plain low zoom | 0.06 | 5 | 3 | 0.05 | 4 | 3 | 0.00 | 0.00 |
| bangkok natural afar flyover | | | | | | | 13.98 | 2.37 |
| bangkok model afar flyover | | | | | | | 1.54 | 0.14 |
| bangkok plain afar flyover | | | | | | | 1.47 | 0.01 |
| kamikochi natural afar flyover | | | | | | | 10.19 | 1.79 |
| kamikochi model afar flyover | | | | | | | 0.32 | 0.32 |
| kamikochi plain afar flyover | | | | | | | 0.06 | 0.06 |
| tokyo natural afar flyover | | | | | | | 11.43 | 2.51 |
| tokyo model afar flyover | | | | | | | 2.13 | 0.14 |
| tokyo plain afar flyover | | | | | | | 1.93 | 0.14 |
| osaka natural afar flyover | | | | | | | 9.57 | 3.03 |
| osaka model afar flyover | | | | | | | 2.96 | 0.14 |
| osaka plain afar flyover | | | | | | | 2.60 | 0.11 |
| boston natural afar flyover | | | | | | | 4.65 | 1.85 |
| boston model afar flyover | | | | | | | 0.23 | 0.06 |
| boston plain afar flyover | | | | | | | 0.22 | 0.04 |

## What stays, and why

| What | Where, how bad | Why it stays |
|---|---|---|
| Single pixels and rows of dots at slivers of wall, roof or gap narrower than a pixel between houses that partly hide each other | natural look near by and 50 m over the ground, mostly Bangkok, Osaka, Boston: up to 29 of 40 frames in one pixel, a few pixels of a square; plain and model as well | A pixel asks four points, so a sliver under a pixel comes in steps of a quarter. How much of a wall shows between two other houses is known to no vertex. More samples or an anti-aliasing over several frames would help; both cost frames everywhere and are outside this change |
| Houses from afar still glitter a little | Osaka, Tokyo, Bangkok from afar, 0.1 to 0.6 % of the pixels, few of them more than twice | They draw nearer to the mean of the city, but not all the way: at the full measure the city would be a grey field |
| Lighter dots in the forests of the plain look | Kamikochi from afar, 0.2 to 0.4 % of the pixels | The flat layers of a mountain map are cut into blocks of two levels that share no vertices, and the pale ground shows through the seams; closing them needs skirts on every flat layer, more bytes and more draws for the look that matters least |
| A dotted line in a dark facade | Osaka, plain, near by | Two walls of the data in one line with a gap between them narrower than a pixel |
| Window frames and lines marked as blinking at a wall close to the eye | Osaka, 50 m over the ground, zooming: natural 2.8 %, model 4.2 % before and after | Not a blink: close to the camera a step moves them on by more than their width |
| Trees that fill a part of the picture from one frame to the next | Kamikochi at the page's own speed, sideways and 50 m over the ground: 2 to 7 % | They enter from the side: 1500 m a second between trees 50 m away. The speed of the keys near the ground is a matter of its own |
| Trees that thin out while the camera rises or zooms | Kamikochi: 6 % of the picture in one frame at 130 m a frame, spread over five frames | The bound to which trees are drawn follows the distance; each shrinks over a tenth of it |
| The far shadows of a city still change a little while "Fly over" comes nearer | cities, natural, 2 to 3 % of the picture in one frame | The map of shadows is drawn anew with a finer grid; what is left are the edges of shadows |

**The aim of 5.2, no square with a pixel that blinks in more than 2 of 40 frames, is not reached:** 74 of
the 75 slow flights of the natural look have such a square, 55 of the model look, 73 of the plain one
(70 such squares a flight before, 16 after). They are the first five rows, and
single leaves at the rim of near crowns (Boston, 50 m over the ground).

## Looked through by someone else (5.2)

By someone who did not write the fixes, on the flights of the final code:

| Looked at | What was seen |
|---|---|
| Every fifth frame of all 465 flights, every look, on 53 sheets | No wall, road, water or tree that is there in one frame and gone in the next, no hole, nothing dark at once in "Fly over" |
| The three worst places of each of the 75 slow flights of the natural look, six frames each | Single pixels at the edges of roofs, crowns and ridges; the walls and roofs in one plane keep one colour in all frames |
| The worst place of the 84 worst flights of all looks, five frames each | The same; in the plain look from afar grains of single houses |
| The 20 pairs of standing pictures that differ most | The cities seen whole are softer and a little lighter; nothing is missing |

Passed, with what stays as listed above. The marked squares of the plain and the model look beyond those
places were not looked at. One thing seen belongs to no task of this change and was the same before: at
the page's own speed, sideways and turning 50 m over Kamikochi, the camera flies into the mountain and
shows the ground from below.

## Standing pictures

All 52 named views (Bangkok 10, Tokyo 13, Osaka 12, Kamikochi 8, Boston 9) in the three looks, 156 pairs,
were taken with both pages and looked at side by side, those of the plain look once more after its piers
were put right. Share of the pixels that differ by more than
26 of 255:

| Views | Share | What differs |
|---|---|---|
| `overview` of the four cities, all looks | 1.9 to 4.4 % | The grain of single houses is softer and 1 to 2 of 255 lighter, from 5 m a pixel on; streets stand out a little less, canals and streams are whole lines where they were dots |
| Kamikochi `slope-road`, natural | 5.8 % | Trees between 150 and 200 m from the eye are the other shape than before (a model or its picture), crowns keep their sides where they touch |
| Kamikochi `kappa-bridge`, `slope-road`, `slope-corner`, `seam-switchback`, model | 1.4 to 2.4 % | Crowns between 340 and 440 m are both shapes at once, one shrinking into the other |
| Tokyo `palace-moats`, natural | 2.3 % | Houses at the far end of the picture calmer; crowns |
| Boston `markings`, natural | 1.8 % | Which of two houses that share a wall shows its parapet; roofs in single squares lighter or darker by it |
| The other 137 | 0.0 to 1.4 %, 69 of them under 0.1 % | The same in small: the last houses before the haze, edges of decks, paths narrower than a pixel now whole and paler |

No roof, deck, road, tree or shadow is missing in the new pictures, none is there that was not. Two
pictures of Kamikochi (`kappa-bridge`, `streams`, natural) were first 3 of 255 lighter all over: the
curtain of the opening page was still fading; taken again they are not.

Every fifth frame of all 465 flights was compared as well (the camera flies the same path before and
after), in cells of 20 pixels of the page: in 14 of the 465 flights more than 0.1 % of the cells differ by more than 30 of 255 in some frame, and in none for another reason than those of this table and of 4.4 and 4.6, mostly the city that no longer turns dark (Bangkok, Tokyo, Osaka) and the forest whose shadows go before its trees (Kamikochi).

## Frames, opening, memory

Frames of "Fly over" from afar, and of a fast turn near by and 50 m over the ground, by a clock that is
held: the time from the order to draw to the finished picture, in ms, mean / 95 % of the frames, the
best of three runs in turns. Both cards of this machine, nothing else running:

| View | NVIDIA before | after | built-in before | after |
|---|---|---|---|---|
| Bangkok, natural, Fly over | 4.0 / 8.3 | 4.3 / 8.6 | 17.0 / 25.9 | 17.2 / 24.2 |
| Tokyo, natural, Fly over | 5.5 / 11.1 | 5.5 / 10.8 | 19.9 / 28.9 | 19.7 / 27.1 |
| Kamikochi, natural, Fly over | 4.2 / 9.0 | 4.6 / 9.2 | 18.5 / 27.5 | 18.7 / 26.4 |
| Tokyo, model, Fly over | 4.2 / 9.6 | 4.3 / 9.6 | 16.7 / 23.2 | 17.4 / 23.7 |
| Tokyo, plain, Fly over | 3.8 / 9.2 | 3.8 / 9.0 | 12.3 / 17.2 | 12.7 / 18.2 |
| Bangkok, natural, near by | 3.1 / 5.9 | 3.2 / 6.3 | 11.0 / 16.7 | 10.9 / 14.4 |
| Kamikochi, natural, near by | 2.4 / 3.3 | 2.5 / 3.5 | 10.6 / 15.8 | 12.0 / 17.0 |
| Kamikochi, natural, 50 m | 3.0 / 5.1 | 3.2 / 5.6 | 13.3 / 18.9 | 12.9 / 20.0 |

The same frame drawn again and again from eight headings, which leaves out what is prepared while the
camera moves (medians, mean of the headings; the runs differ by 1 to 2 %):

| View | NVIDIA before | after | built-in before | after |
|---|---|---|---|---|
| Bangkok, natural, from afar | 1.21 | 1.34 | 9.80 | 10.47 |
| Tokyo, natural, from afar | 1.41 | 1.44 | 9.66 | 10.60 |
| Kamikochi, natural, from afar | 0.81 | 0.83 | 11.33 | 11.45 |
| Tokyo, model, from afar | 1.51 | 1.54 | 11.15 | 11.39 |
| Tokyo, plain, from afar | 1.25 | 1.15 | 6.61 | 6.95 |
| Bangkok, natural, near by | 0.90 | 0.85 | 7.05 | 6.94 |
| Kamikochi, natural, near by | 0.77 | 0.82 | 7.65 | 8.00 |
| Kamikochi, natural, 50 m | 0.96 | 0.96 | 10.09 | 10.11 |

What a city costs more from afar on the built-in graphics (2 to 10 %, up to 0.9 ms) is that of its
ribbons: without them being widened Tokyo takes 9.8 ms, with it 10.4. Its 646 000 pieces of roads
and walks, most of them narrower than a pixel, cover the pixels now that they fell through before. Reading the
vertices beside is 0.2 ms of it; the calmer houses, their edges and the blending could not be measured.

The runs of the first table differ by 5 to 10 %, on the built-in graphics by more. The one value that
stands out, the fast turn near by in Kamikochi on the built-in graphics (10.6 to 12.0 ms), was measured
again with 480 frames a run: 8.6 ms before, 9.3 after (medians of four runs). The forest costs 5 to 8 % of
a frame there; neither leaving out the 50 m over which models and pictures stand together nor drawing
models only up to 175 m made it cheaper.

Opening by the address, change of the look and memory (NVIDIA, medians of five runs in turns; the
memory is that of the page and of the graphics process together):

| | Tokyo before | after | Bangkok before | after |
|---|---|---|---|---|
| Opening in a new browser, ms | 2387 | 2438 | 2282 | 2285 |
| opening again, ms | 2073 | 1974 | 1942 | 1955 |
| to the model look, ms | 201 | 198 | 132 | 125 |
| to the plain look, ms | 28 | 34 | 17 | 19 |
| to the natural look, ms | 46 | 47 | 47 | 47 |
| memory after opening, MB | 2850 | 2645 | 2500 | 2581 |
| memory after 12 changes, MB | 2127 | 2138 | 2035 | 2028 |

The first measurement of the change to the model look gave 54 ms more in Bangkok: one program of the
graphics card was made during the change and not before it. It is made before it now.

## Decisions

- The steps of a slow flight are a tenth of a pixel at the target, not a pixel: see "The recorder".
- The near plane instead of a reversed depth buffer: a page's depth buffer has 24 bits of whole
  numbers, for which reversing brings nothing; the near plane brings the same without an extension.
- Coplanar houses are told apart by a rank in the shader, not by moving their walls: no vertex moves and
  the file stays as it is. The same for decks.
- Ribbons are made wider in the vertex shader and paler, not drawn with more samples: it costs one more
  read of a buffer that is there already (a vertex more at each of its ends).
- The openings of trenches are filled in the page, not in the file.
- `viewer/index.html`, `README.md` and `docs/viewer.md` changed by a line each for the new modules and
  tools. `main.js` hands the camera and the frame to the recorder as `window.viewerRig`.
- Every fifth frame of all flights was compared before and after, which no task asks for. It found two
  faults of this change that the marks do not show, because nothing blinks: a roof or a deck that
  reached behind the camera was cut away (all looks, 50 m over the ground), and the piers of the plain
  look faded toward their feet, because they shared the material of the decks. Both are put right, the
  first with a test, and the flights and pictures they touched were taken again.

## Not tested

- Browsers other than Edge, and with them the way without `WEBGL_provoking_vertex` for those that lack
  it. Linux, macOS, telephones, touch.
- Graphics cards other than the two of this machine; pictures at another size or at a scale of 2.
- Files with single tiles and tile sets as flights (opened once in the natural and the plain look,
  without errors), areas other than the five.
- Task 3.3 is left open: it asks for every strip and every fifth frame of the flights before the fixes. Looked at were the worst place
  of the 175 slow flights with more than 0.03 % and of the 57 at the page's own speed with a jump of
  more than 0.6 %, before the fixes, and the worst places of the 84 worst flights after them. The other
  places of these strips, the strips of the calmer 233 flights and most frames of the sheets before the
  fixes were not looked at by eye; every fifth frame of all flights was compared before and after by
  numbers, and after the fixes looked at (5.2).
- Flights with the classes of roads switched off, with road markings or tunnels switched on.
- The time a flight takes with the recorder on the built-in graphics.
