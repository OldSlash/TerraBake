# Acceptance

Begun before the work: the places, what is looked for in each, and how they look today. Everything else is filled in by the tasks.

## How a place is judged

The drawing is held beside the pictures of the real place, from about the same direction. Each feature is "yes", "partly" or "no".
The place is **like** when none is "no" and at most one is "partly", else **partly like** or **not like**. Roughly alike is enough:
no comparison by pixels, no garden walls, tiles or stones. A counter does not judge a place.

A feature that its pictures turn out not to show is taken out in task 2.1.

## 1. What is there

The branch begins at the tip of `main` with `89-roads-like-photos` merged (b02994b). A copy of the viewer of before opens Porto and
all other maps from the baked files; before and after read the same files, nothing was baked. The counter runs over any baked map;
on the viewer of before it gives, on the ground as it is drawn (a point every 20 m) and on the terrain file's own (every 5 m):

| Map | Ground rises under a house by, median / 1 in 10: drawn | file | Roof below the high side: drawn | file | Less than 2.5 m above it: drawn | file | Ground over a roof, houses |
|---|---|---|---|---|---|---|---|
| Positano | 5.2 / 12.7 m | 5.2 / 12.8 m | 47 % | 47 % | 72 % | 71 % | 759 |
| Monaco | 2.7 / 7.1 m | 2.8 / 7.4 m | 14.5 % | 14 % | 37.5 % | 38 % | 821 |
| Porto | 1.6 / 5.3 m | 2.1 / 6.2 m | 7 % | 9 % | 21 % | 27 % | 1 178 |
| Toledo | 2.0 / 5.5 m | 2.3 / 6.0 m | 7 % | 8 % | 24 % | 26.5 % | 253 |
| Lisbon, centre | 2.3 / 6.3 m | 2.6 / 7.2 m | 7 % | 10 % | 19 % | 23 % | 331 |
| Valparaíso | 2.3 / 4.7 m | 2.4 / 4.7 m | 3.5 % | 4 % | 23 % | 23.5 % | 631 |
| Kobe | 0.7 / 2.5 m | 0.7 / 2.4 m | 1.1 % | 1.0 % | 5 % | 4 % | 497 |
| Boston | 0.6 / 1.8 m | 0.7 / 2.0 m | 0.1 % | 0.1 % | 1.8 % | 1.9 % | 51 |
| Tokyo | 0.2 / 1.2 m | 0.3 / 1.1 m | 0.2 % | 0.2 % | 1.4 % | 1.1 % | 368 |
| Osaka | 0.1 / 0.4 m | 0.2 / 0.4 m | 0 | 0 | 0.1 % | 0.2 % | 16 |
| Bangkok | 0.4 / 1.4 m | 0.5 / 1.5 m | 0.1 % | 0.2 % | 1.0 % | 1.1 % | 225 |

The document's numbers were those of the file's ground. It now gives those of the ground as it was drawn, with which the pictures agree.
Streets against the drawn ground, one place in ten worse than: Porto 1.28 m, Lisbon 1.05, Positano 1.43, Kobe 1.26, Boston 0.36, Tokyo 0.40,
Osaka 0.20, Bangkok 0.21, Kamikōchi 2.13. Water of 1 ha or more that is level lies more than 1 m above its own level on 26 % of its surface in Porto
(up to 65 m), 51 % in Tokyo, 42 % in Osaka, 24 % in Bangkok and 20 % in Boston.

## 2. The places

"Today" is the first look, in the natural look with terrain. The pictures are listed in `docs/hill-placement-rules.md`; 48 photographs of
[Wikimedia Commons](https://commons.wikimedia.org) with author, licence and address were fetched and looked at. Every feature is shown by one of them but
"stairs are told from ramps" at Kitano, where the stairs below the houses are, and the kept places' as noted.

| Place | Where | Features | Today |
|---|---|---|---|
| Rua da Bica, Lisbon | 38.7091, -9.1467 | houses step up on both sides; every front shows storeys above the street; the street is even; no bank between street and houses | not like |
| Alfama, Lisbon | 38.7115, -9.1300 | dense roofs in steps down to the river; houses of several storeys; no house sunk to its roof | not like |
| Guindais, Porto | 41.1415, -8.6090 | houses in terraces, fronts visible on the low side; funicular on an even slope; no roof level with the ground above it | not like |
| Dom Luís I Bridge, Porto | 41.1399, -8.6094 | the river is level from bank to bank; the upper deck is level | not like |
| Positano | 40.6275, 14.4840 | houses above one another with their fronts showing; each house stands upright and level; the hillside shows between them | not like |
| Cerro Alegre, Valparaíso | -33.0425, -71.6285 | streets climb evenly; fronts are taller on the low side; houses stand at the street | partly like |
| Beacon Hill, Boston | 42.3587, -71.0675 | street and sidewalk climb together; no bank along the street; rows of houses in steps | partly like |
| Bunker Hill, Boston | 42.3763, -71.0608 | streets run down from the square; rows of houses in steps; the square lies a little above its streets | like |
| Kitano, Kobe | 34.7015, 135.1900 | stairs are told from ramps; walls and not earth banks between levels; no house sunk | not like |
| Stelvio Pass | 46.5305, 10.4560 | each turn on its own ledge; hillside visible between the turns; the road is even | partly like |
| Geiranger | 62.0950, 7.2150 | the fjord is level; the road comes down in bends on the hillside; houses stand level | partly like |

Kept for the end (task 2.2), chosen with their features before any code; they tuned nothing:

| Place | Where | Features | Before |
|---|---|---|---|
| Ribeira, Porto | 41.1412, -8.6128 | rows of houses rise behind one another from the quay to the cathedral; fronts of several storeys show to the river; the river is level and below the quay | partly like |
| Copp's Hill, Boston | 42.3668, -71.0560 | the burying ground is one smooth green rise; Hull Street is even between its fronts; rows of brick houses stand level at the street | partly like |
| Atago Hill, Tokyo | 35.6649, 139.7488 | the stairs climb in one straight even flight; the hill stands steep above the street; houses at the foot of the hill keep all their storeys | partly like |

Each place was shot in the three looks from the direction of a photograph and from above, before and after. The river below the Dom Luís I Bridge
was missing among the pictures; it is shown by `Dom Luis I bridge from Jardim do Morro (1).jpg` and three others.

## 3. Houses

**The way to the roof.** The ways a, b and c of the design were put on one page for the five places, and with them b with a storey at least above the
highest ground (b+); then a, b+ and c from near by at Rua da Bica, Alfama, Guindais and Cerro Alegre.

| Way | What the pictures showed |
|---|---|
| a, a storey at the least | mends the sunk houses everywhere; a house that comes up by it shows one row of windows on its high side, where the photographs show three to five storeys |
| b, from the middle | leaves wedges at Positano and Guindais; out |
| b+ | two rows of windows on most fronts, the rows up Rua da Bica step more evenly; nearest to the photographs with c |
| c, from the street's side | as b+ in most places, but single houses become towers where the nearest street runs above them; it needs the streets to place a house |

**Taken: a for a height that is known, b+ for one that the file only assumes** (source "class default" or "fallback": 68 to 99 % of the houses of the hilly
maps, 25 % in Toledo, 5 % in Boston). A stated height is measured from the lowest ground by the rule of the map data it comes from; of the 6 m nobody measured the middle of the slope is as
good a foot, and it is the one that looks like the pictures. Ground that rises by less than 2 m under a house counts as level (start value). A
house's windows fill its new height, its kind of front and roof stays that of its height in the file.

**A hill of its own beneath a house** (a mound of the elevation model) lifts the roof above it, instead of being lowered to the foot, as H1 had it: lowered
ground inside an outline pulls the ground along the outline down with it, a point of the grid being 5 m from the next, and tears a pit along the uphill wall.

| Map | Roof below the high side, before / after | Less than 2.5 m above it, before / after | Ground over a roof, houses before / after | Roofs lifted | by, median / 1 in 10 |
|---|---|---|---|---|---|
| Positano | 47 / 0 % | 72 / 9 % | 759 / 0 | 91 % | 3.2 / 11 m |
| Monaco | 14.5 / 0 % | 37.5 / 2.5 % | 821 / 0 | 62 % | 2.0 / 5.3 m |
| Porto | 7 / 0 % | 21 / 2 % | 1 178 / 0 | 40 % | 1.8 / 4.7 m |
| Toledo | 7 / 0 % | 24 / 3 % | 253 / 0 | 32 % | 1.7 / 4.4 m |
| Lisbon, centre | 7 / 0 % | 19 / 0.7 % | 331 / 0 | 43 % | 2.0 / 4.6 m |
| Valparaíso | 3.5 / 0 % | 23 / 0.1 % | 631 / 0 | 62 % | 1.7 / 2.9 m |
| Kobe | 1.1 / 0 % | 5 / 0.1 % | 497 / 0 | 16 % | 1.5 / 3.0 m |
| Boston | 0.1 / 0 % | 1.8 / 0.5 % | 51 / 0 | 2.3 % | 0.5 / 2.0 m |
| Tokyo | 0.2 / 0 % | 1.4 / 0.1 % | 368 / 0 | 4.9 % | 1.5 / 2.9 m |
| Osaka | 0 / 0 % | 0.1 / 0 % | 16 / 0 | 0.3 % | 1.1 / 1.9 m |
| Bangkok | 0.1 / 0 % | 1.0 / 0 % | 225 / 0 | 4.2 % | 1.4 / 2.3 m |

What is left under 2.5 m are houses the file itself makes lower. On level ground (it rises by 2 m or less) 182 447 houses of Bangkok stand; 447 of them
were lifted, by 1.5 m at most: sheds of 2 or 3 m of which the ground's 1 to 2 m would hide half. All others are as high as the file says.

**Large buildings on steep ground.** The seven with the greatest rise in each of Porto, Positano and Monaco were looked at, ground that rises by 25 to 44 m under one
outline. With one level roof 14 of the 21 became blocks of eight to twelve storeys, most of all in Positano, where one house in nine is concerned. A case of its
own is worth it (below).

## 4. Ground and streets

**One shaped ground**, from the heights of the terrain file in memory: `viewer/shape.js`. What differs from the design:

- **Water does not change the heights that streets and decks read.** It has levels of its own, which only the drawn ground takes, so that the ends of bridges
  stay where they were.
- **The mesh is laid through the streets first**, moving its points at 20 m, and only squares in which it still leaves a street by more than 0.3 m, at its middle or
  at an edge, and those along a bank higher than 1 m, are cut finer. This is no third level of detail: the first one is finer in single squares.
- **Flat country is left alone**: where 96 of 100 heights of a square of 2 km lie within 16 m, only the water is shaped. All of Bangkok is such, and 32 of
  36 squares of Osaka; its bumps come from the elevation model.

**10 m against 5 m** in the finer squares, natural look:

| | 20 m, before | 10 m | 5 m |
|---|---|---|---|
| Street line against the drawn ground, 1 place in 10 worse than: Porto | 1.28 m | 0.61 m | 0.36 m |
| Kobe | 1.26 m | 0.48 m | 0.32 m |
| Boston | 0.36 m | 0.28 m | 0.23 m |
| Triangles drawn: Porto | 1.47 M | 1.61 M | 2.20 M |
| Kobe | 4.39 M | 4.61 M | 6.29 M |
| Boston | 6.08 M | 6.24 M | 7.66 M |
| Bytes on the graphics card: Porto, Kobe, Boston | | 28, 88, 112 MB | 31, 94, 119 MB |
| Opened once: Porto, Kobe, Boston | | 1.32, 2.08, 2.53 s | 1.50, 2.26, 2.50 s |

(The street lines count stairs and paths too, which shape nothing, and quays, where a street stands on its wall.) Beside one another the pictures of
Stelvio, Guindais, Kitano and Beacon Hill show no difference between 10 m and 5 m, the hillside at Guindais is calmer with 10 m. **Taken: 10 m.**

**No gap between levels.** The camera above the squares of 2 km, looking down and slantwise, and a slow flight over the hillside of each, on the viewer of before and
on this one:

| | Views with holes, looking down, before / after | Slantwise | Pixels that blink in the flight |
|---|---|---|---|
| Porto, 64 views each | 26 / 25 | 0 / 0 | 0.34 / 0.42 % |
| Kobe, 100 views each | 66 / 67 | 2 / 2 | 0.04 / 0.10 % |

The holes are the edge of the map and of the sea in Kobe, at the same places before and after; none lies inside. What blinks are edges of roofs and rows of windows, of which there are more now.
Bangkok holds no finer square and draws 6 646 374 triangles for 6 956 680, 4 % less than before, since a step beside a road gets a face from 0.5 m on for 0.2 m.

**Streets even along.** On Beacon Hill, in Rua da Bica and on the road along the slope above the Azusa in Kamikōchi (36.2189, 137.6149; the ground beside it rises
by 1.3 m a metre) the street lies level across without its two banks of road pattern; where the slope is too steep a low wall of stone is left on the hillside.

**Between a street and the ground.** What the finer ground cannot follow is a wall: in the natural look it is drawn as courses of grey stone in place of
the road's own pattern drawn out downwards. The road above the river in Porto now stands on its wall as in the photograph.

At the lowest turns of **Stelvio** three stretches of one road lie 9 to 14 m apart and some 8 m above one another. Before, sandy banks lay over them. The ground of two streets
close together is that of the nearer one (a mean of both bent both), and a wall stands between each two. As long as the road was drawn 12 m wide these walls still stood on the road below;
that went only with the narrower road (section 7).

## 5. Water

**The shore is the wrong place to ask for the level**, as H5 had it: an outline runs over quays and piers. A quarter of the points inside an outline lie below the level
taken here; for the waters whose level the model holds itself (Douro, Chao Phraya, Boston's harbour, the bay of Valparaíso) that is the level within 0.1 m.

**One level a water is wrong too.** In Tokyo the bay, the Sumida and the Kanda River, which rises by some 15 m, are one connected water, in Osaka the rivers below and
above the weir of the Yodo, 3.5 m apart. So a water that a line of the file runs in is followed front by front, 40 m each, from its lowest place upstream: each front
is level, none lies above one farther up. A water without such a line is level as a whole.

| Water of 1 ha or more that is level | Surface over 1 m above its level, before / after | Highest point above it, before / after |
|---|---|---|
| Porto | 26 / 0 % | 65 / 0.9 m |
| Positano | 4 / 0 % | 52 / 5 m |
| Tokyo | 51 / 9 % | 8.7 / 16 m |
| Osaka | 42 / 16 % | 10.8 / 7 m |
| Bangkok | 24 / 14 % | 12.7 / 10.7 m |
| Boston | 20 / 16 % | 6.3 / 6.0 m |
| Geiranger, the fjord | 1.5 / 0.1 % | 8.7 / 5.4 m |

What is left in the flat cities is the edge of the water on a ground of 20 m, as before, and in Tokyo the rivers that are now counted as one level water
although they rise. The Tagus at Toledo falls from 452 to 438 m, the Azusa in Kamikōchi and the streams of Geiranger and Kobe fall as they did.

**Streams that are lines** stay on the ground, and some climb a little (28 of 104 in Boston, 197 of 462 in Kobe): most of the rises are culverts that pass under a hill,
where lowering the ground to the stream would dig a trench of up to 89 m. Dropped from H5.

**Looked at:** every water area of the five test areas of 0.1 ha or more whose height changed by more than 1 m on a tenth of its surface, 122 in all (Bangkok 53, Tokyo 42,
Osaka 15, Boston 7, Kamikōchi 5), before and after from the same camera. None looks worse; most look the same, and a few houses in Tokyo lost the piece of hill that stood in their roof.

**Stairs as treads** (task 5.2). Tried at Guindais, Kitano and Atago Hill: a pattern of steps across the way, in the natural look, that fades out where a step is smaller than a pixel.
**Kept**: nine lines in the shader of the roads, no geometry, and at all three places a flight is told from a path or a ramp up to some 250 m away, as in the photographs. It is
paint: the flight is as smooth from the side as before.

## 6. The named views

All 52 named views of the five areas, before and after from the same camera, in the natural, the model and the plain look: 312 pictures, all looked at. The number is the share of the
picture that changed. **None is worse**; what is said holds for all three looks.

| View | Changed: natural / model / plain, % | What is seen |
|---|---|---|
| bangkok-canals | 7.3 / 5.1 / 3.5 | better: a mound that stood in the roof of a hall is gone |
| bangkok-elevated-rail | 2.3 / 1.8 / 1.5 | as before |
| bangkok-expressway | 3.0 / 2.4 / 2.3 | as before |
| bangkok-markings | 5.7 / 4.5 / 2.8 | as before; the canal under the railway shows its whole surface |
| bangkok-old-town | 4.5 / 2.8 / 2.7 | as before |
| bangkok-overview | 0.2 / 0.1 / 0.0 | as before |
| bangkok-rama8-bridge | 3.2 / 2.4 / 2.1 | better: two halls have whole roofs |
| bangkok-river-bridges | 4.1 / 2.6 / 2.6 | as before |
| bangkok-seam-river | 4.4 / 2.9 / 2.6 | as before |
| bangkok-viaduct-edge | 3.6 / 2.2 / 0.7 | as before |
| boston-back-bay | 0.7 / 0.3 / 0.5 | as before |
| boston-boston-common | 1.4 / 0.8 / 0.9 | as before |
| boston-charles-river | 1.1 / 0.7 / 0.9 | as before |
| boston-financial-district | 2.0 / 1.1 / 1.4 | as before |
| boston-hill-corner | 2.2 / 0.8 / 0.9 | Beacon Hill: streets without banks |
| boston-markings | 0.5 / 0.3 / 0.2 | as before |
| boston-overview | 0.1 / 0.0 / 0.0 | as before |
| boston-seam-harbour | 3.8 / 1.6 / 1.4 | the shore a little calmer |
| boston-seam-river | 0.5 / 0.1 / 0.1 | as before |
| kamikochi-forest-trails | 0.5 / 0.1 / 0.3 | as before |
| kamikochi-kappa-bridge | 0.7 / 0.3 / 0.4 | as before |
| kamikochi-overview | 0.0 / 0.0 / 0.0 | as before |
| kamikochi-seam-switchback | 0.0 / 0.0 / 0.0 | as before |
| kamikochi-slope-corner | 1.3 / 0.7 / 0.8 | as before |
| kamikochi-slope-road | 8.3 / 4.1 / 2.4 | better: the road lies in the hillside, its sandy banks are gone |
| kamikochi-streams | 0.2 / 0.0 / 0.1 | as before |
| kamikochi-taisho-pond | 1.1 / 1.0 / 0.8 | as before |
| osaka-castle-moats | 2.3 / 1.3 / 1.3 | the moats lie a little lower and level |
| osaka-castle-walls | 7.2 / 4.5 / 4.3 | the moats lie a little lower and level, the castle hill as before |
| osaka-dotonbori | 1.9 / 1.0 / 0.8 | as before |
| osaka-markings | 5.5 / 2.9 / 1.5 | as before |
| osaka-minatomachi | 0.8 / 0.3 / 0.3 | as before |
| osaka-nakanoshima | 0.9 / 0.5 / 0.7 | as before |
| osaka-nakanoshima-line | 8.0 / 6.3 / 4.5 | the river lies a little lower; the road face along the quay is gone |
| osaka-overview | 0.0 / 0.0 / 0.0 | as before |
| osaka-seam-river | 1.2 / 0.5 / 0.8 | as before |
| osaka-viaduct-edge | 0.0 / 0.0 / 0.0 | as before |
| osaka-west-waterfront | 0.2 / 0.0 / 0.1 | as before |
| osaka-yodogawa-portal | 0.5 / 0.1 / 0.1 | as before |
| tokyo-aoyama | 5.7 / 3.6 / 3.4 | houses on the slopes stand a little higher, streets without banks |
| tokyo-chidorigafuchi-portal | 7.1 / 5.4 / 5.4 | some low houses on the slope show a storey more |
| tokyo-dense-houses | 1.1 / 0.8 / 0.7 | as before |
| tokyo-hama-rikyu-expressway | 1.6 / 0.8 / 0.9 | as before |
| tokyo-markings | 0.3 / 0.1 / 0.1 | as before |
| tokyo-marunouchi-towers | 2.9 / 1.6 / 1.9 | as before |
| tokyo-overview | 0.1 / 0.1 / 0.1 | as before |
| tokyo-palace-moats | 3.4 / 2.5 / 2.4 | the moats level |
| tokyo-palace-walls | 7.1 / 4.6 / 4.3 | better: a roof in the garden is whole |
| tokyo-seam-expressway | 6.6 / 3.1 / 2.2 | as before, the canal a little lower |
| tokyo-shuto-expressway | 2.0 / 1.1 / 1.2 | as before |
| tokyo-tokyo-station | 2.1 / 1.4 / 1.4 | as before |
| tokyo-viaduct-edge | 3.3 / 1.9 / 1.6 | better: the roof of the station is whole, rails and hill no longer come through it, the tracks lie even |

**Joined file and tile set.** Kitano, Beacon Hill, Atago Hill, Guindais and Geiranger, from the side and from above, out of the joined file and out of the tile set: 0.0 % of the pixels differ
in all ten pairs. (The streets come in another order out of a set. That their heights hung on it was found beside the GLB export: the sums are in 64 bits now, and a height between two units goes up.)

**The GLB export** (`glb/`) shapes the ground, places the houses and narrows the roads as the viewer does, in Rust. On the maps it was held beside the viewer (Porto, Positano, Kobe, Kamikōchi, Boston, Tokyo,
Osaka, Bangkok, Monaco, Lisbon, Toledo, Valparaíso, Stelvio, Geiranger) the drawn ground is within 0.03 mm at a million places a map, and every corner of every house has the viewer's foot and roof within
1 cm. Pictures over the 52 named views with `compare-glb.mjs --terrain --asis`: 0.17 % of the pixels differ in the mean; two views are over the limit of 0.5 %:

| View | Before | After | Cause |
|---|---|---|---|
| tokyo palace-walls | 0.61 % | 0.59 % | roads and paths in cuts: the viewer paints them over the ground before them, in a GLB the near bank hides them |
| osaka castle-walls | 0.63 % | 0.51 % | the same |

boston financial-district, over it before (0.55 %), is under it now (0.48 %).

## 7. The places, before and after

Judged from the final pictures, in the natural look beside the photographs, and looked through in the model and the plain look: 13 of 14 like, 1 partly like, none not like; before 1 like, 7 partly like,
6 not like. **None is worse.** One feature went back: in Positano the houses, which show their fronts now, hide more of the
hillside between them. The three kept places, which tuned nothing, are among them; one of them, Copp's Hill, showed a fault that was repaired (below).

| Place | Features, before / after | Before | After | What is still unlike, and why |
|---|---|---|---|---|
| Rua da Bica, Lisbon | houses step up on both sides: partly / yes; every front shows storeys above the street: no / partly; the street is even: yes / yes; no bank between street and houses: partly / yes | not like | **like** | two rows of windows where the photographs show three to five storeys: the height of most houses is not known |
| Alfama, Lisbon | dense roofs in steps down to the river: partly / yes; houses of several storeys: no / partly; no house sunk to its roof: no / yes | not like | **like** | the same; large outlines at the castle hill are low and flat |
| Guindais, Porto | houses in terraces, fronts visible on the low side: no / yes; funicular on an even slope: partly / yes; no roof level with the ground above it: no / yes | not like | **like** | garden walls and terraces the data does not have |
| Dom Luís I Bridge, Porto | the river is level from bank to bank: no / yes; the upper deck is level: yes / yes; the quay stands above the water: yes / yes | not like | **like** | the arch of the bridge, which is not in the data |
| Positano | houses above one another with their fronts showing: no / yes; each house stands upright and level: partly / yes; the hillside shows between them: yes / partly | not like | **like** | the hillside hardly shows between the houses; one outline of 92 m stands for a row of hotels, its steps are longer than any real one; the houses are not white |
| Cerro Alegre, Valparaíso | streets climb evenly: yes / yes; fronts are taller on the low side: partly / partly; houses stand at the street: partly / partly | partly like | **partly like** | most fronts show one row of windows on either side, and houses stand apart from the street: heights are assumed and the elevation model has a point every 30 m |
| Beacon Hill, Boston | street and sidewalk climb together: partly / yes; no bank along the street: partly / yes; rows of houses in steps: yes / yes | partly like | **like** | nothing of the slope; the fronts are not of brick |
| Bunker Hill, Boston | streets run down from the square: yes / yes; rows of houses in steps: yes / yes; the square lies a little above its streets: partly / partly | like | **like** | the square is paved with slabs in place of its lawn and hardly stands out above the streets |
| Kitano, Kobe | stairs are told from ramps: no / yes; walls and not earth banks between levels: no / partly; no house sunk: partly / yes | not like | **like** | the garden walls between the houses are not in the data; a meadow lies between them |
| Stelvio Pass | each turn on its own ledge: partly / yes; hillside visible between the turns: partly / partly; the road is even: partly / yes | partly like | **like** | at the lowest turn three stretches lie 9 to 14 m apart, and walls stand there with hardly any hillside between; the low parapets are missing |
| Geiranger | the fjord is level: yes / yes; the road comes down in bends on the hillside: partly / yes; houses stand level: partly / partly | partly like | **like** | the houses stand level, but the small terraces they stand on do not show |
| Ribeira, Porto (kept for the end) | rows of houses rise behind one another from the quay to the cathedral: partly / yes; fronts of several storeys show to the river: partly / partly; the river is level and below the quay: yes / yes | partly like | **like** | the fronts at the quay show two to four storeys for four to six |
| Copp's Hill, Boston (kept for the end) | the burying ground is one smooth green rise: yes / yes; Hull Street is even between its fronts: partly / yes; rows of brick houses stand level at the street: partly / partly | partly like | **like** | the houses are not of brick, the gravestones are missing |
| Atago Hill, Tokyo (kept for the end) | the stairs climb in one straight even flight: partly / yes; the hill stands steep above the street: yes / yes; houses at the foot of the hill keep all their storeys: partly / partly | partly like | **like** | the houses at the foot of the hill are low; the trees of the hill are not in the data |

**The page:** `data/90/before-after.html`, opened from the disk: every pair under a curtain in three looks, the photographs with author and licence, the features and the verdicts.

**Repaired at the last look**

- **Stelvio.** At the lowest turn tan strips lay over the asphalt of all stretches. They were the walls between the stretches: the road was drawn 12 m wide, its stretches lie 9 to
  14 m apart, so each wall stood in the middle of the road below it. Now such a road is as narrow as its turns leave it room (a case of its own, below), and its walls are of light grey
  stone that takes little of the sun's colour. Every stretch shows its asphalt with its own line, where before two of the four could hardly be told; at the narrowest places a wall still
  takes a metre or two of the road beside it.
- **Copp's Hill.** Paths across the lawn had walls of stone, since a path shapes no ground and the drawn ground beside a street lies up to 1.3 m off it. Beside paths, stairs and tracks the
  natural and the model look now draw a wall from 3 m on, beside streets from 0.5 m. The plain look and the GLB keep the low ones: without them paths in a cut were lost in the GLB.
- **Decks at two heights.** One bridge in Tokyo stood at one of two heights by turns, from one opening to the next: the thread that cuts the roads kept a list whose memory had been sent
  on, so the walks of the deck lost the ground of their road. The fault is older than this change and came to light with its order of steps. Repaired in `prepare.js` (`carriedOn`).

## 8. Time and memory

Joined files, machine idle, before and after in turn. Time from the address to the finished picture: median of 5 rounds in the natural and of 3 in the plain look. Memory: the peak of 3 rounds on the built-in graphics (`memory.mjs --still`).

| Map | Opens, natural: before / after | Plain: before / after | Triangles, natural: before / after | Peak memory: before / after |
|---|---|---|---|---|
| Tokyo | 2.00 / 2.24 s (+12 %) | 1.82 / 2.14 s (+17 %) | 7.76 / 7.64 M | 1 214 / 1 220 MB |
| Osaka | 1.95 / 2.11 s (+8 %) | 1.77 / 1.98 s (+12 %) | 7.78 / 7.73 M | 1 193 / 1 195 MB |
| Boston | 1.76 / 1.99 s (+13 %) | 1.60 / 1.90 s (+19 %) | 6.08 / 5.98 M | 1 166 / 1 129 MB |
| Bangkok | 1.76 / 1.79 s (+1 %) | 1.64 / 1.71 s (+4 %) | 6.96 / 6.65 M | 1 181 / 1 178 MB |
| Kamikōchi | 1.14 / 1.13 s (0 %) | 0.98 / 1.03 s (+5 %) | 2.15 / 2.10 M | 1 056 / 1 062 MB |
| Porto | 0.86 / 0.96 s (+12 %) | 0.76 / 0.84 s (+10 %) | 1.47 / 1.55 M | 787 / 789 MB |
| Kobe | 1.48 / 1.63 s (+10 %) | 1.35 / 1.51 s (+12 %) | 4.39 / 4.34 M | 1 106 / 1 129 MB |

**Why Tokyo, Osaka, Boston and Kobe open more than a tenth later.** All that lies on the ground waits for it, and the ground now waits for its streets: laying them takes 0.15 s in Boston, the mesh laid through them 0.1 s, both on the longest
way to the first picture (0.25 s of the 0.2 to 0.3 s). Bangkok, which is flat and skips both, shows it: +1 %. Tried without gain: other weights for the steps of the threads, a tighter inner loop. The water is worked out beside
the streets and costs nothing.

The GLB export of Tokyo takes 2.62 s for 2.48 s before, of Osaka 2.38 s for 2.30 s (best of 5), and the files on terrain are 2 to 7 % smaller.

## Rules changed, narrowed or dropped

| Rule | Place | What was seen | Decision |
|---|---|---|---|
| H1, beneath a house the ground lies no higher than its foot | Rua da Bica, a shopping centre in Gaia | lowered ground tears pits along the uphill walls; a mound is seen only where it comes through a roof | changed: the roof stands above the mound |
| H1, a finer level near the camera | Porto, Kobe, Boston | the squares that need it are single ones | changed: the first level is finer in single squares; not in flat country, not on a map drawn light |
| H2, the height counts from the lowest ground | Rua da Bica, Cerro Alegre | one row of windows where the pictures show several | narrowed to heights that are known; an assumed one counts from the middle |
| H2, looked at every 5 m along the outline | all | the finest ground has a point every 10 m | every 10 m |
| H4, a wall wherever 0.5 m is left | Copp's Hill | walls of stone beside paths in a lawn | streets only; beside paths, stairs and tracks from 3 m, but in the plain look |
| H4, a grass slope up to 2 m | Stelvio, Kitano | the ground itself is the slope now, over about 6 m beside a street | no faces for it; what is left is a wall |
| H5, the level most of the shore has | Porto, Bangkok | 2 to 4 m too high | changed: a quarter of the points inside lie below it |
| H5, one level for a lake or a harbour | Tokyo, Osaka | harbour and rising river are one connected water | changed: followed front by front where a water line runs in it |
| H5, a stream never climbs | Kobe, Boston | water lines pass under hills in culverts | dropped for lines, kept for areas |

## Special cases

| Case | How it is recognised | Places in the maps looked at | Lines of code | Better at |
|---|---|---|---|---|
| Building that climbs in steps | the ground rises by more than 12 m under one outline and the building is less than half as high as that; it is cut across the slope into two to five houses, about 6 m of rise each | Positano 234 of 2 001 houses, Porto 193 of 22 151, Monaco 140, Valparaíso 58, Kobe 73, Tokyo 56, Lisbon 44, Toledo 33, Bangkok 13, Boston 1, Osaka 0 | 88 in `viewer/houses.js`, 105 in `glb/src/buildings.rs` | Positano: terraced houses as in both photographs in place of blocks of ten storeys; the 92 m long building at 40.6287, 14.4848 is one outline in the data, where the photograph shows a row of terraced hotels, so its steps are longer than any real one |
| Road that turns back beside itself | two stretches of one road on the ground run against one another, with 60 m of road between them at least, nearer than the road is wide and 2 m; the whole road is as wide as that leaves it room, at least half its class | Stelvio 3 of 135 roads (12 m to 6.9 m over 7.7 km), Geiranger 3, Kobe 8 of 22 901, Monaco 3, Positano 2, Porto, Toledo and Valparaíso 1 each, Tokyo 9 of 72 182, Bangkok 4, Boston 3, Osaka 2, none in Kamikōchi and Lisbon | 70 in `viewer/segments.js` and `viewer/road-room.js`, 75 in `glb/` and as many of tests | Stelvio: from strips of wall over the asphalt to one road in turns, as in both photographs |

## 9. Checks

On the final code, each once: `node --test "viewer/**/*.test.mjs"` 973 passed, exit 0; `cargo fmt --check`, `cargo clippy --release --all-targets -- -D warnings` and
`cargo test --release -- --include-ignored` of `glb/` with the maps of Porto, Stelvio, Kobe, Monaco and Tokyo, 116 passed, exit 0 each; `openspec validate 90-hills-like-photos --strict`, valid.
The other Rust crates were not touched and not tested.

**Not tested**

- A real telephone. A map drawn light was looked at on the computer at Guindais, Stelvio and Kitano: as before or better. Its memory was not measured again.
- Other browsers and other graphics cards than those of this machine; Linux.
- A single tile opened alone, whose ground may differ beside its edge from that of the set.
- An area of more than 10 km a side. The shaping grows with the length of the streets and the area.
- The GLB in another program than the project's viewer.

**What stays unlike its pictures** is in the table of section 7. Most of it is not in the data: the height of most houses, garden walls, terraces, the arch of a bridge.

**For the owner to decide**

1. Opening takes 0.1 to 0.3 s longer where the ground is shaped (section 8). A terrain file that holds the shaped ground would take that away, and a game would get it ready made. It is a change of what the
   file means, needs its bytes measured first, and was left out.
2. Cerro Alegre stays partly like for want of heights and of a finer elevation model.
3. `terrabake serve`, a program of before this change, stopped answering twice while pages were shot side by side, once after a run had been broken off. It was only started again; the cause is not
   looked into.
