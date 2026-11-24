# Acceptance: 13 view bridges and tunnels

Applied on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14,
Edge without a window for the screenshots, an NVIDIA GeForce RTX 5090 Laptop GPU through
ANGLE and Direct3D 11). City files of change 12, release 2026-11-18.0.

## A. Checks

| Check | Result |
|---|---|
| `ruff format --check` | 201 files already formatted |
| `ruff check` | all checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 452 passed |
| `node --test "viewer/**/*.test.mjs"` | 73 passed |

New tests in `viewer/segments.test.mjs`: the width span; two one-way carriageways 12 m
apart at half width without overlap; a lower level drawn before a higher-ranked class;
hiding a class removes exactly its triangles; the vertex heights of a deck (top, parapet,
underside) and of a ramp (sides to the ground); heights of the wrong length refused; a road
into a tunnel (trench walls, an opening strip at height 0 over the trench and none over the
tunnel, one portal at the tunnel span's first vertex, the tunnel only as a ghost); a deck
running into a tunnel through a trench; indoor stretches left out unless asked for; piers
every 30 m with the one on a street left out, the same on a second run; the golden segment
file; the states of every edge. In `viewer/params.test.mjs`: `?tunnels=` and `?indoor=`.

## B. Draw calls and load

Roads and rail alone (`--layers segments`, tunnels off): Tokyo's overview
5 draw calls, 531 706 triangles, 15 236 056 bytes of geometry, ready
after 1107 ms; Osaka's 5, 535 026, 12 832 430 and 1155 ms. The five are the ground,
the trench openings, the ground ribbons, the bodies and the piers.

With every layer, the draw calls of a view fell from 12–76 (change 12) to 9–44. The
overviews against change 12 (draw calls, triangles, geometry bytes, ms to the ready mark;
one run each):

| Area | Draw calls | Triangles | Geometry bytes | Ready ms |
|---|---|---|---|---|
| bangkok | 72 → 40 | 2 566 328 → 2 771 668 | 73 193 627 → 76 759 379 | 1487 → 1573 |
| tokyo | 74 → 40 | 3 443 141 → 3 704 835 | 95 022 259 → 100 618 765 | 1609 → 1746 |
| osaka | 76 → 44 | 3 837 509 → 4 143 773 | 112 241 795 → 116 761 937 | 1770 → 1784 |
| kamikochi | 34 → 25 | 7 439 553 → 7 441 525 | 14 541 883 → 14 602 123 | 391 → 387 |
| boston | 67 → 35 | 1 805 790 → 1 904 782 | 42 434 858 → 44 707 014 | 1667 → 1719 |

The triangles grow with the sides, undersides, parapets and trench walls; the time to the
ready mark changes by −1 to +9 % (one run, not repeated).

## Design changed while applying

The ground is opened over trenches by a stencil mask instead of holes cut along the merged
outlines: only the ground writes depth before the trenches, so only it needs the stencil
test. Three.js creates no stencil buffer unless the renderer asks for one; the first portal
shots showed no trench until it did. Portals are part of the bodies' buffer (a vertex
colour), so roads and rail take four draws, not five. The design, the viewer spec delta and
task 4.1 say so.

## C. Visual review

Every view shot with all layers (`node viewer/tools/shoot.mjs --all --run 13/all --compare
data/screens/accepted/12`): every automatic check passes (not blank, credit strip, the same
picture after a reload, no console error); every view differs from change 12, which the
tool counts as a failed comparison, and the differences lie where roads and rail are drawn
(Kamikōchi 461 to 4 549 pixels, its few bridges and boardwalks). Each image was looked at in
contact sheets of four; the portal and deck views at full size, and the Osaka portals in
close shots from a low angle. Accepted images are in `data/screens/accepted/13/`.

| Area | View | Layers | Failed checks | Regression | Verdict | Screenshot | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | 30540 px differ from 12 (roads and rail) | pass | `bangkok-overview.png` `4e80b2fe6a2fa41f…` |  |
| bangkok | river-bridges | all | none | 59521 px differ from 12 (roads and rail) | pass | `bangkok-river-bridges.png` `a47d621d81b3080b…` | decks as shaded bodies on piers over the river |
| bangkok | rama8-bridge | all | none | 49719 px differ from 12 (roads and rail) | pass | `bangkok-rama8-bridge.png` `0db216e0a2d89d02…` | the bridge a body on piers; sides and underside read from the low angle |
| bangkok | elevated-rail | all | none | 58550 px differ from 12 (roads and rail) | pass | `bangkok-elevated-rail.png` `8b4976e3a4c55193…` | the elevated rail a body with piers between the towers |
| bangkok | expressway | all | none | 89529 px differ from 12 (roads and rail) | pass | `bangkok-expressway.png` `92eb6051d1e7ac07…` | expressway decks with sides; the footbridges over the park's ponds are light decks on piers |
| bangkok | canals | all | none | 120058 px differ from 12 (roads and rail) | pass | `bangkok-canals.png` `2acf850480bea10a…` |  |
| bangkok | old-town | all | none | 73529 px differ from 12 (roads and rail) | pass | `bangkok-old-town.png` `9e8099b87cd4949d…` |  |
| tokyo | overview | all | none | 47125 px differ from 12 (roads and rail) | pass | `tokyo-overview.png` `1dd352d86d224ebe…` |  |
| tokyo | palace-moats | all | none | 137737 px differ from 12 (roads and rail) | pass | `tokyo-palace-moats.png` `28c232049b03b373…` | the Inner Circular Route along the moats as decks and trenches |
| tokyo | tokyo-station | all | none | 163531 px differ from 12 (roads and rail) | pass | `tokyo-tokyo-station.png` `4f94a7ad42b5dce3…` | the station's tracks on their viaduct as bodies; no indoor footway on the streets; with `?tunnels=1` the subway lines show as translucent ribbons and the buildings hide them (separate shot) |
| tokyo | shuto-expressway | all | none | 154726 px differ from 12 (roads and rail) | pass | `tokyo-shuto-expressway.png` `de7901c1312a3ead…` | Edobashi: the decks over the river on piers, carriageways side by side with shared edges, no overlapping band |
| tokyo | marunouchi-towers | all | none | 123023 px differ from 12 (roads and rail) | pass | `tokyo-marunouchi-towers.png` `c1e81f01a383f6a0…` |  |
| tokyo | chidorigafuchi-portal | all | none | 112540 px differ from 12 (roads and rail) | pass | `tokyo-chidorigafuchi-portal.png` `8e04a49acd2cf307…` | the deck goes down along the moat into a trench with walls and two dark portal faces; nothing of the tunnel beyond; thin dark lines between the two carriageways' parapets |
| tokyo | hama-rikyu-expressway | all | none | 116430 px differ from 12 (roads and rail) | pass | `tokyo-hama-rikyu-expressway.png` `99e948a6bbbb0fd8…` | the route goes down into a trench and a portal at the bottom edge of the view |
| tokyo | dense-houses | all | none | 121903 px differ from 12 (roads and rail) | pass | `tokyo-dense-houses.png` `5d5cbb62a9264e70…` |  |
| osaka | overview | all | none | 36869 px differ from 12 (roads and rail) | pass | `osaka-overview.png` `d780c830d470527e…` |  |
| osaka | nakanoshima | all | none | 101637 px differ from 12 (roads and rail) | pass | `osaka-nakanoshima.png` `efbaa8389234f4af…` | bridges and the expressway as bodies |
| osaka | castle-moats | all | none | 75332 px differ from 12 (roads and rail) | pass | `osaka-castle-moats.png` `31da982959af9fd1…` |  |
| osaka | dotonbori | all | none | 122574 px differ from 12 (roads and rail) | pass | `osaka-dotonbori.png` `cfcc2e93083dbb44…` | the bridges over the river as bodies |
| osaka | minatomachi | all | none | 82327 px differ from 12 (roads and rail) | pass | `osaka-minatomachi.png` `df01684b029440a1…` | the Hanshin deck ends in a trench and a portal under the other decks; small in the named view, seen in a shot at 200 m and a 72° tilt |
| osaka | yodogawa-portal | all | none | 125214 px differ from 12 (roads and rail) | pass | `osaka-yodogawa-portal.png` `212e1bdbd37a7530…` | the interchange's loops as decks on piers, stacked without clipping |
| osaka | nakanoshima-line | all | none | 78079 px differ from 12 (roads and rail) | pass | `osaka-nakanoshima-line.png` `a2b947668a4189e6…` | the Keihan line's short trench and portal in the park, seen in a shot at 160 m; with `?tunnels=1` the line shows as a ghost under the island |
| osaka | west-waterfront | all | none | 103557 px differ from 12 (roads and rail) | pass | `osaka-west-waterfront.png` `c89265c1b265d4e5…` |  |
| kamikochi | overview | all | none | 461 px differ from 12 (roads and rail) | pass | `kamikochi-overview.png` `50939ecf20288a18…` |  |
| kamikochi | kappa-bridge | all | none | 4214 px differ from 12 (roads and rail) | pass | `kamikochi-kappa-bridge.png` `131f6c07d6683d65…` | the bridge and the boardwalks as light decks; few pixels differ |
| kamikochi | taisho-pond | all | none | 2013 px differ from 12 (roads and rail) | pass | `kamikochi-taisho-pond.png` `40eabc9b81cdd3ad…` |  |
| kamikochi | forest-trails | all | none | 2437 px differ from 12 (roads and rail) | pass | `kamikochi-forest-trails.png` `8f75a1a51ac57ed3…` |  |
| kamikochi | streams | all | none | 4549 px differ from 12 (roads and rail) | pass | `kamikochi-streams.png` `daf3c259df921366…` |  |
| boston | overview | all | none | 11549 px differ from 12 (roads and rail) | pass | `boston-overview.png` `c4f03b58e9c8e956…` |  |
| boston | financial-district | all | none | 83689 px differ from 12 (roads and rail) | pass | `boston-financial-district.png` `8fe4745358fbefe9…` |  |
| boston | boston-common | all | none | 36899 px differ from 12 (roads and rail) | pass | `boston-boston-common.png` `3244a2f9fc03619e…` |  |
| boston | charles-river | all | none | 35855 px differ from 12 (roads and rail) | pass | `boston-charles-river.png` `e0182efd49e0067f…` | the river crossings as bodies on piers |
| boston | back-bay | all | none | 27594 px differ from 12 (roads and rail) | pass | `boston-back-bay.png` `ff3c57c7b269dcdf…` |  |

Known issues, none failing a view:

- Thin dark lines where the parapets of two carriageways that share an edge meet
  (Chidorigafuchi).
- Piers stand wherever the rule puts them outside ribbons, in water as on land; they are
  not checked against real pier positions.
- A ground ribbon that crosses over a trench opening is hidden there by the trench's floor;
  not seen in the named views.

## D. Not tested

- Linux.
- Browsers other than the Edge the screenshot tool found.
- Frame rates on a weaker GPU (only the RTX 5090 Laptop GPU of this machine).
- A WebGL context without a stencil buffer.
- Piers against real pier positions.
- Clicking the class and tunnel switches in a browser; `?hide=`, `?tunnels=1` and
  `?indoor=1` were covered by the tests and the tunnel ghosts by shots.
- Bangkok, Kamikōchi and Boston judged only by the existing items.

## E. Fixes after the first review

The owner found tracks running into each other on rail viaducts and ugly footbridges.
Causes in the viewer: every track is a line of its own, and each was drawn with parapets,
so parapets stood between tracks side by side and across tracks at a switch (229 crossings
of raised tracks at equal height in Tokyo, 270 in Osaka, counted on the baked files); and
raised footways and steps without a bridge span got walls down to the ground, which drew
saw teeth wherever their heights went up and down (the bake's part of that is fixed in
change 12). The plan was updated (requirements "Decks as bodies", "Parapets") and applied
(tasks 7.1 to 7.3): rail decks have no parapets, raised footways and steps are thin decks,
open below. `node --test`: 94 passed with the new tests "Tracks side by side" and "Stairs
of a footbridge". Every view was shot again with the layers of this change
(`--layers buildings,segments,water,green`, in `data/screens/accepted/13/`) and with every
layer (`data/screens/accepted/15/`); all automatic checks pass; the viaducts of Tokyo
Station, Akihabara and Osaka, and footbridges in Tokyo, were looked at from low angles. Not
tested: every footbridge of the five areas; parapets at very sharp turns of short bridge
stretches.

## Notes

- Applied without a commit on the branch `change/13-view-bridges-and-tunnels`; the work of
  changes 11 and 12 is in the working tree.
