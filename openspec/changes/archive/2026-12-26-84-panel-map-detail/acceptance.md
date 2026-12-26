# Acceptance

Measured on this machine in Edge without a window, a page of 1600 x 1000 (the map 1 155 x 945), against
OpenFreeMap's edition of 2026-12-20, on the final code. The pictures stay out of git:

```powershell
node viewer/tools/shoot-panel.mjs --ratio 1.5
node viewer/tools/shoot-panel.mjs --ratio 1
node viewer/tools/shoot-panel.mjs --check
```

## The two problems

| | Before | Now |
|---|---:|---:|
| Drawings during 3 s of steady wheel | 1 | 19 |
| What a view of Tokyo at 5 km across holds | 2 pieces of land, 1 name | streets, houses, parks, water, railways |

Before: 331 of 361 frames of those 3 s showed an older picture, stretched. Now the picture of the last step was
there 71 to 179 ms after it, in two runs from 1 000 to 5 km; the longest frame of 708 took 39 ms.

## The checks of the spec

All seven of `--check` passed.

| Check | Told |
|---|---|
| Nothing asked for at 1 000 km or wider | 0 requests to other machines, after zoom and drag at 1 100 km |
| A click at 5 km, then the world grid switched on | 0 requests, 0 new drawings, 4 of 4 tiles before and after |
| What the service is told | 46 requests: the TileJSON or a square's numbers, no cookie, the address of the own server as origin |
| Steady wheel | 19 drawings in 3 s |
| No network | 1 attempt, the base map, the line at the bottom as it was before the change, no message, a click sets the point |
| Network back | 6 of 6 tiles after 10 s and a move, without a reload |
| Detail turned off | 0 requests at 5 km |
| `"detail_tiles": 5` | the error names `viewer/settings.json` and `detail_tiles` |

## The pictures

Every picture was opened, at a pixel ratio of 1 and of 1.5. "More" says what is new against the view one step
wider. No view has a seam between squares, a second coast, or two names on one another; every tile of every view
was there.

| View | Tiles | Names | Judged |
|---|---:|---:|---|
| bangkok 1500 | 0 | 5 | base map alone, as before |
| bangkok 500 | 6 | 37 | more: roads, woods, the border |
| bangkok 200 | 4 | 22 | more: the motorways around the city, railways |
| bangkok 60 | 9 | 67 | more: the river's bends, villages |
| bangkok 20 | 9 | 30 | more: canals, minor streets, districts |
| bangkok 5 | 9 | 88 | more: houses, quarters; the station at Hua Lamphong is plain |
| bangkok 2.5 | 6 | 32 | 2.7 km, the narrowest there; single houses and lanes |
| tokyo 1500 | 0 | 18 | base map alone, as before |
| tokyo 500 | 9 | 34 | more: roads, woods |
| tokyo 200 | 6 | 28 | more: secondary roads, railways |
| tokyo 60 | 9 | 70 | more: rivers, cities of the west |
| tokyo 20 | 6 | 22 | more: minor streets, wards, the palace's moats |
| tokyo 5 | 4 | 1 | more: houses, all streets; but one name, the tiles of this zoom hold no more |
| tokyo 2.5 | 4 | 32 | more: paths, quarters |
| osaka 1500 | 0 | 14 | base map alone, as before |
| osaka 500 | 6 | 40 | more: roads, woods |
| osaka 200 | 6 | 32 | more: secondary roads, railways |
| osaka 60 | 6 | 29 | more: the islands of the harbour |
| osaka 20 | 6 | 22 | more: minor streets, wards |
| osaka 5 | 4 | 4 | more: houses, all streets |
| osaka 2.5 | 6 | 72 | more: quarters; many names, none on another |
| kamikochi 1500 | 0 | 15 | base map alone, as before |
| kamikochi 500 | 9 | 33 | more: roads, woods |
| kamikochi 200 | 9 | 29 | more: valleys free of wood |
| kamikochi 60 | 9 | 2 | more: rivers, mountain roads |
| kamikochi 20 | 6 | 1 | more: the valley's road; little is there |
| kamikochi 5 | 6 | 0 | more: trails, streams, the houses at the bus terminal |
| kamikochi 2.5 | 4 | 0 | more: every trail; no name, the tiles hold none here |
| boston 1500 | 0 | 11 | base map alone, as before |
| boston 500 | 9 | 22 | more: roads, woods |
| boston 200 | 6 | 33 | more: secondary roads, ponds |
| boston 60 | 6 | 76 | more: towns, islands of the harbour |
| boston 20 | 4 | 42 | more: minor streets, neighbourhoods |
| boston 5 | 4 | 12 | more: houses, piers, all streets |
| boston 2.5 | 4 | 9 | more: the paths of the Common |
| tokyo 20, 5 with an area chosen | 6, 4 | 22, 1 | outline, squares and point are the strongest things on the map |
| tokyo 200, 20, 5 with the world grid of 8 km | 6, 6, 4 | 28, 22, 1 | the grid over all; streets can be read through the blue |

Found in the pictures and mended: the sea was green, since the tiles' water had no colour of its own (a test
now wants one for everything drawn); the middle line of a river lay over its water; trails could hardly be told
from wood.

## Drawing and memory

- The first form filled all houses of a tile as one shape: a view of Tokyo at 2.2 km took 2.5 s, 2.5 of them for
  69 264 rings. In portions of 200 it takes 0.06 s.
- The worker after 20 views of Tokyo and Bangkok between 20 and 2.7 km, with 48 tiles held: 7 MB of objects and 26
  to 32 MB of arrays; with the base map alone 7 and 17.
- Reading a tile takes 1 to 11 ms.

## The desktop client

Staged with the final viewer and opened in its own window: 500, 60 and 5 km over Tokyo settled 258 to 375 ms after
the last step with all tiles, 19 requests, told as from `https://terrabake.localhost/`. A click set the point and
asked for nothing. The client opens no new window, so the links of the credit do nothing there, like the panel's
link to openstreetmap.org.

`tools/package-desktop.ps1` takes the files git knows: before the commit it stops at the new modules, as its check
should. For this trial they were copied beside it by hand; its last step, the archive, was not run.

## Checks

`node --test "viewer/**/*.test.mjs"`: 869 of 869. No Rust code was touched, so no Rust check was run.

## Not tested

- Browsers other than Edge and the client's web view; a telephone and touch.
- A real slow or broken connection: late, missing and damaged tiles, an edition that is gone and a busy service
  were tried on a made-up one, and no network by blocking the service's address.
- Another service in `detail_tiles`, and the page without a worker in a real browser (its pace is tested with a
  made-up clock).
- The world grid of 4 km, its shipped size: the strips on this machine are of 1 km tiles, and the server refuses to
  list them at another size, as it did before.
- Maps wider than 1 155 px, where a view takes more tiles than measured here.
- Linux, postponed by the project's rules.
