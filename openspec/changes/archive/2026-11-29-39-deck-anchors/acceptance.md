# Acceptance: 39 deck anchors

Measured on this machine (Windows 11, Python 3.14, Node 24, Edge, 8 workers) on
2026-11-28.

## Branch (task 1.1)

Changes 38 and 39 were applied one after the other in one working tree: change 38 was not
committed (nothing is committed until the owner asks), so `change/39-deck-anchors` could not
start from a `lean-bake` holding 38. Both changes are uncommitted on
`change/39-deck-anchors`, whose `git log -1` is the tip of `lean-bake` (986382e); they share
`src/citybake_cli/runs.py`, `options.py`, `serve.py`, `commands.py`, `terrain_bake.py`,
`docs/ARCHITECTURE.md` and the commands document. When the owner accepted both, change 38
was committed and merged into `lean-bake` first; `change/39-deck-anchors` was then set to
that tip (595b237) and this change's files and hunks put back on it.

## Reference (tasks 1.2 to 1.4)

The sets, joined files and terrain files of Bangkok, Tokyo, Osaka, Kamikōchi, Boston and
Kobe were copied to `data/baked-before/39-deck-anchors/`, `data/baked/grid/` moved there;
`tools/compare_bakes.py` gave "equal" for each copy.

Tokyo and Kobe baked with the code before this change (its source exported from the base
commit), two runs each; each set still equals its copy ("equal" for both):

| Run | Total (s) | Cut step (s) |
|---|---:|---:|
| Tokyo 1 | 12.961 | 3.528 |
| Tokyo 2 | 12.988 | 3.517 |
| Kobe 1 | 4.685 | 1.198 |
| Kobe 2 | 4.625 | 1.215 |

Every named view shot with terrain by the viewer before this change, on the joined files
(`data/screens/39/before/`) and on the sets (`data/screens/39/before-set/`): 49 views in each
`shots.json`, 49 passed in each.

A tile alone against its set's joined files before this change (`viewer/tools/dump.mjs
--bases` with the viewer's modules from before it, on the sets from before it): vertices
over 1 cm Bangkok 2 284 (largest 16.49 m), Tokyo 8 574 (39.48 m), Osaka 5 312 (21.90 m),
Kamikōchi 0, Boston 2 190 (11.51 m), Kobe 1 804 (275.27 m).

## The design first applied, and why it was revised

The change was first applied with the anchor taken by each chunk from the whole line of its
own network. Measured then: the vertices over 1 cm fell to Bangkok 63, Tokyo 1 558, Osaka
363, Boston 298, Kobe 28 (largest 18.17 m in Tokyo, 134.74 m in Kobe), but Tokyo baked in
one chunk against four differed in 43 of 100 tiles, only in `cut_anchors`, at 140 cut ends,
none of them with an anchor within 200 m: a chunk knows exact heights only on its tiles and
within `margin_m` − 2 · `reach_m` (200 m) of them. Five real-data seam checks failed on it,
and lines in tunnels all the way gave most of what remained over 1 cm. The proposal and the
design were revised (the anchors of the line the baked tiles hold, the seams completed after
the chunks, `anchorless_rows`, centimetres, the height of a point the cut adds at the
ground) and applied again; the record below is of the revised design. Its files of that
first bake and its grid strips are kept in `data/baked-before/39-deck-anchors/first-application/`
and `data/baked-chunk10/` until the change is accepted.

## Bakes with anchors (task 7.1)

`citybake bake --all --ids --workers 8` and Kobe's, `citybake fetch-terrain --all` and
Kobe's, `citybake bake-terrain`, `citybake join --ids`, and the grid strips' bake
(`data/grid-test/`), all exit 0 (logs in `data/baked-before/39-deck-anchors/rebake-logs/`).
The terrain fetch asked for nothing new: every area answered "terrain of 2026-11-28 already
fetched", its fetch covering the area's tiles (the fetch of that day had been taken by the
first application and holds the area's tiles and more; the bake reads the tiles it needs).
Every anchor lies in a baked tile: no elevation outside an area's tiles is needed.

## Against the files from before (task 7.2)

Every city and terrain file of `data/baked/` against its copy in
`data/baked-before/39-deck-anchors/`: a file with equal bytes, or one whose canonical dump
equals the copy's once the lines of the new fields are left out (`header cut_anchors.*` and
`header anchorless_rows.*`; for terrain `header anchor_cells.*`, `anchor_heights.*`,
`anchor_sources.*`, and the fetch's date `header provider.fetched`, the terrain having been
fetched again on 2026-11-28), or, for a city tile, once also the heights of the points the
cut adds where their edge leaves the ground are left out ("and cut heights"). No file is
missing on either side.

| Set | City: equal | City: seam fields only | City: and cut heights | Terrain: the date only | Terrain: the date and anchor points | and their sources | Joined city | Joined terrain |
|---|---:|---:|---:|---:|---:|---:|---|---|
| Bangkok | 3 | 91 | 6 | 4 | 96 | 0 | seam fields only | date and anchor points |
| Tokyo | 1 | 91 | 8 | 1 | 99 | 0 | seam fields only | date and anchor points |
| Osaka | 2 | 98 | 0 | 2 | 92 | 6 | seam fields only | date and anchor points |
| Kamikōchi | 96 | 4 | 0 | 98 | 2 | 0 | seam fields only | the date only |
| Boston | 20 | 80 | 0 | 22 | 78 | 0 | seam fields only | the date only |
| Kobe | 27 | 71 | 2 | 30 | 67 | 3 | seam fields only | date and anchor points |
| Grid strip 135 (9 tiles) | 0 | 7 | 2 | – | – | – | – | – |
| Grid strip 139 (10 tiles) | 0 | 10 | 0 | – | – | – | – | – |

In both tile modes every city tile and every joined city file without a cut end off the
ground has its bytes, and every other one differs only by the new fields and, in 16 city
tiles of the point sets and 2 of strip 135, by the height of a point the cut added (0 before,
±1 dm now). A terrain tile "and their sources" lists a source that only its anchor points use
(`points` 0) before its own in the table's order, which renumbers the values of its `sources`
column: for Kobe's three the script flags them, and checked one by one their heights and the
source key of every point equal the copy's. Kamikōchi's and Boston's joined terrain files
hold no anchor point: every cut end at their sets' borders holds −1, 0, 0.

## Sizes (task 7.3)

Bytes on this machine, before → after (added, percent):

| Area | City tiles | Terrain tiles | Whole set | Joined city | Joined terrain |
|---|---|---|---|---|---|
| Bangkok | 7 124 422 → 7 146 496 (+22 074, +0.31 %) | 1 566 186 → 1 608 857 (+42 671, +2.72 %) | 23 821 701 → 23 886 518 (+64 817, +0.27 %) | 4 747 524 → 4 748 536 (+1 012, +0.02 %) | 1 241 551 → 1 242 133 (+582, +0.05 %) |
| Tokyo | 8 624 261 → 8 674 430 (+50 169, +0.58 %) | 2 498 421 → 2 590 434 (+92 013, +3.68 %) | 30 096 366 → 30 238 619 (+142 253, +0.47 %) | 6 112 687 → 6 115 415 (+2 728, +0.04 %) | 2 035 666 → 2 039 211 (+3 545, +0.17 %) |
| Osaka | 9 163 486 → 9 198 879 (+35 393, +0.39 %) | 1 737 776 → 1 805 145 (+67 369, +3.88 %) | 32 132 382 → 32 235 350 (+102 968, +0.32 %) | 6 642 152 → 6 643 583 (+1 431, +0.02 %) | 1 365 112 → 1 365 741 (+629, +0.05 %) |
| Kamikōchi | 1 379 360 → 1 379 491 (+131, +0.01 %) | 4 364 316 → 4 364 534 (+218, +0.00 %) | 6 129 219 → 6 129 636 (+417, +0.01 %) | 369 533 → 369 580 (+47, +0.01 %) | 3 928 673 → 3 928 673 (+0) |
| Boston | 5 966 684 → 5 985 306 (+18 622, +0.31 %) | 2 126 927 → 2 165 256 (+38 329, +1.80 %) | 17 931 242 → 17 988 268 (+57 026, +0.32 %) | 3 721 240 → 3 721 507 (+267, +0.01 %) | 1 752 226 → 1 752 226 (+0) |
| Kobe | 4 115 028 → 4 130 140 (+15 112, +0.37 %) | 3 313 708 → 3 345 859 (+32 151, +0.97 %) | 13 078 090 → 13 125 485 (+47 395, +0.36 %) | 2 337 533 → 2 338 185 (+652, +0.03 %) | 2 858 491 → 2 859 243 (+752, +0.03 %) |

The five test areas: city and terrain tiles +366 989 B (+0.82 % of 44 551 839 B), the whole
sets +367 481 B (+0.33 % of 110 110 910 B); the proposal's table gave +364 430 B (+0.82 % /
+0.33 %), from a model of the seams on the sets of the first application. Per area, city and
terrain tiles against the proposal: Bangkok +64 745 B (proposal +64 473), Tokyo +142 182 B
(+144 792), Osaka +102 762 B (+98 539), Kamikōchi +349 B (+329), Boston +56 951 B (+56 297).
Tiles with `cut_anchors` / with `anchorless_rows` / terrain tiles with anchor points:
Bangkok 97 / 8 / 96, Tokyo 99 / 47 / 99, Osaka 98 / 25 / 98, Kamikōchi 4 / 0 / 2, Boston
80 / 13 / 78, Kobe 73 / 7 / 70, of 100 each.

## Timings (task 7.4)

Tokyo and Kobe baked with this change (`--ids --workers 8`, into a folder of their own,
reports in `data/baked-before/39-deck-anchors/timing-seams/`), two runs each, against task
1.3; `seams` is the per-chunk step (summed over the chunks), `seams after` the seams
completed after the last chunk:

| Run | Total before (s) | Total after (s) | Cut before (s) | Cut after (s) | Seams (s) | Seams after (s) |
|---|---:|---:|---:|---:|---:|---:|
| Tokyo 1 | 12.961 | 13.664 | 3.528 | 3.512 | 0.046 | 0.626 |
| Tokyo 2 | 12.988 | 13.673 | 3.517 | 3.514 | 0.048 | 0.685 |
| Kobe 1 | 4.685 | 4.937 | 1.198 | 1.202 | 0.014 | 0.353 |
| Kobe 2 | 4.625 | 4.874 | 1.215 | 1.188 | 0.014 | 0.340 |

The cut takes what it took before; the seams add about 0.7 s to Tokyo's bake (+5.3 %) and
0.25 s to Kobe's (+5.4 %), nearly all of it after the last chunk, where the tiles whose
anchors change get their footer written again and the index entries their new SHA-256.

## Checks on the new data (task 7.5)

`node viewer/tools/dump.mjs --bases data/baked/<area>/index.json` (each tile of a set read
alone with its terrain tile, the base of every road and rail vertex against the base the
set's joined city and terrain files give it; exit 0 for every area):

| Area | Vertices compared | Not in the joined file (points the cut added) | Over 1 cm | Largest difference | Before this change |
|---|---:|---:|---:|---:|---:|
| Bangkok | 140 598 | 8 502 | 0 | 0.1 mm | 2 284, 16.49 m |
| Tokyo | 223 443 | 12 950 | 0 | 0.9 mm | 8 574, 39.48 m |
| Osaka | 185 089 | 10 402 | 0 | 0.1 mm | 5 312, 21.90 m |
| Kamikōchi | 7 113 | 326 | 0 | 0.0 mm | 0 |
| Boston | 179 196 | 10 934 | 0 | 0.4 mm | 2 190, 11.51 m |
| Kobe | 76 841 | 4 464 | 0 | 1.0 mm | 1 804, 275.27 m |

Tokyo baked in one chunk (`[tiles] chunk = 10`, into `data/baked-chunk10/`) against its set
in four chunks: all 100 city tiles have the same SHA-256 (with the first design 43 differed).

`pytest` on the new data (the full run of task 8.1): the conformance check of every file,
the seam checks of `tests/test_seams.py` (borders, duplicates, the margins of 3 and 6 km for
every test area and Kobe, the same tiles from two areas but for their seams),
`tests/test_viewer_sets.py`, "Anchors of baked sets" and the seams of every baked set
(`tests/test_baked_anchors.py`: every city tile's `cut_anchors` and `anchorless_rows` are
those of the lines through its set's tiles) all pass. The seams check skips the five extra
sets baked before the fields existed (Bangkok 100 km, Lisbon, London, Providence, Yerevan).

## Pictures (task 7.6)

The views `viaduct-edge` of Bangkok, Tokyo and Osaka (added when the change was first
applied, in `tools/find_views.py` and `viewer/views.json`) each look at a viaduct leaving the
area above the ground. Every named view shot with terrain on the new joined files
(`data/screens/39/seams/`, 52 views) and sets (`data/screens/39/seams-set/`, 52),
`--compare` against the runs of task 1.4: every shot loaded, none blank, the same picture
after a reload, no console error; 44 views of the joined files and 27 of the sets differ
from before (the three new views have no picture from before). Each picture was opened; the
views that differ most were opened beside their picture from before with the differing
pixels marked (montages in a scratch folder, not kept).

| Views | Joined files | Sets | Judgement |
|---|---|---|---|
| Kamikōchi (8) | equal | equal | the same pictures |
| Boston back-bay, boston-common, financial-district, hill-corner, markings, seam-harbour, seam-river; Bangkok river-bridges, rama8-bridge, seam-river; Osaka dotonbori, markings, minatomachi, nakanoshima-line, seam-river; Tokyo chidorigafuchi-portal, dense-houses, aoyama, palace-walls | the counters box (49 to 251 px), Tokyo aoyama and palace-walls a few pixels more | equal, or under 50 px | the same pictures |
| Boston charles-river (114 px), overview (245 px) | differ | differ | a deck at the area's far edge and the elevated lines over the area, a few pixels higher or lower |
| Bangkok canals, elevated-rail, expressway, markings, old-town, overview | 229 to 7 005 px | the same less the counters | the BTS and MRT viaducts and the expressways leaving the area: from their last anchor inside the area to its border their decks hold that anchor's height instead of coming down toward the ground at the border, so they stand a little higher or lower there; no crack, step or dip, piers under every deck |
| Osaka castle-moats, castle-walls, nakanoshima, overview, west-waterfront, yodogawa-portal | 542 to 4 407 px | the same less the counters | the Hanshin expressways, the Loop Line and the JR viaducts, as above |
| Tokyo hama-rikyu-expressway, markings, marunouchi-towers, overview, palace-moats, seam-expressway, shuto-expressway, tokyo-station | 832 to 20 844 px | the same less the counters | the Shuto expressways and the JR and Yamanote viaducts, which leave the area off the ground and touch it only kilometres in: as above; the decks and tracks continuous, on their piers |
| bangkok, tokyo, osaka viaduct-edge (new) | – | – | each viaduct runs at its height to the area's edge on its piers, without coming down to the ground at the border |

The sets and the joined files give the same picture as before this change: per view the
pixels that differ between a set and its joined file (pieces of polygons, thousands of
pixels in most views) differ from before by at most 60 (Bangkok overview 9 909 → 9 946,
Boston overview 9 279 → 9 232, Osaka yodogawa-portal 5 626 → 5 683, all along the moved
decks). Tokyo's tile (1, 4), holding the Liner's deck cut above the ground at the set's north
border, opened alone with its terrain tile (`shoot.mjs --file`, run `39/seams-tile-alone`)
against the same view of the set: the deck, its piers and everything of the tile are the
same; 21 068 pixels differ, the counters box (1 897), the neighbour's land and streets beyond
the tile's east border at the right edge, which the tile alone does not hold (3 227 by more
than 40 levels), and single pixels of noise elsewhere.

Not taken: views with markings or with the tile borders drawn, views without terrain (the
change draws nothing differently without terrain), any other tile opened alone.

## No stops (tasks 5.7, 5.8, 6.4 and 7.7)

Measured on 2026-11-28, this machine. Before these tasks the bake files in `data/baked/` of
the five test areas, Kobe and the grid strips were copied to
`data/baked-before/39-deck-anchors/no-stops-before/`; with the final code `bake --all`,
Kobe, `bake-terrain`, `join` and the grid strips were baked again (city 56.6 s, terrain of
the five 230.7 s, of Kobe 43.7 s, join 73.6 s and 10.7 s, strips 13.6 s; logs in
`data/baked-before/39-deck-anchors/no-stops-logs/`):

- Byte for byte: 2 490 files the same (every city tile, side file, id file, terrain tile,
  joined file, notice and index, in both tile modes); 27 reports equal once their times are
  left out; none differs. The terrain reports gain `anchor_cells_without_terrain` and
  `tiles_brought_up_to_date`, 0 in every area.
- The mark −1: no anchor of these files holds it (none can in a point set; the strips hold
  no terrain), so it costs 0 bytes there; 4 bytes of header text per such anchor otherwise.
- Anchors of source 0: Kobe's terrain tiles hold 9 anchors whose four points are of source 0
  (the sea at its port, where GSI has no data) and 1 with one to three such points; the other
  areas none. They stay anchors at 0 m, as the joined file's ground gives them. Read as no
  anchor, as first written for these tasks, they would have left Kobe's tiles off the joined
  file's bases; hence the mark −1 for terrain not baked.
- `node viewer/tools/dump.mjs --bases` on the six areas: the same as under task 7.5, 0
  vertices over 1 cm, largest 1.0 mm (Kobe), exit 0 for each.
- Pictures: every named view with terrain on the joined files (run `39/no-stops`, 52 views)
  and on the sets (`39/no-stops-set`, 52) with `--compare` against the runs of task 7.6: 0
  failed, every picture the same to the pixel as the one judged there. Opened: Tokyo
  `viaduct-edge` (joined) and Osaka `overview` (set), both as judged before.
- New tests on synthetic data: an anchor 3 km past the tiny area's fetch in a tile of an area
  without terrain (written as −1, the report counting 1), filled in by that area's terrain
  bake later (only the header written again, the index's SHA-256 new); an anchor from a source
  the fetch does not list (listed with `points` 0, credited); an anchor past the fetch of a
  point set; a neighbour's city bake without terrain bringing the first area's terrain tile up
  to date (the anchor in the neighbour's tile −1, the others from the first area's terrain);
  a source added that way (in the tile, its index entry, the part's credit line and the
  terrain notice); the −1 accepted, written and dumped by both readers and refused for some
  points only, below −1 or with a height; the viewer taking −1 as no anchor and source 0 as
  0 m.

## Checks (tasks 8.1 and 8.2)

Run once, after both changes 38 and 39 were applied in this tree, on the data baked above:

| Check | Exit | Result |
|---|---:|---|
| `ruff format --check` | 0 | 505 files already formatted |
| `ruff check` | 0 | all checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 3 168 passed, 6 skipped in 1 056 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 398 passed |
| `openspec validate 39-deck-anchors --strict --no-interactive` | 0 | valid |

The six skipped: the seams check of the five sets baked before the fields existed, and a
road graph check with no graph set baked.

Run again after tasks 5.7, 5.8 and 6.4, on the data baked under "No stops":

| Check | Exit | Result |
|---|---:|---|
| `ruff format --check` | 0 | 505 files already formatted |
| `ruff check` | 0 | all checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 3 176 passed, 6 skipped (the same six) in 1 095 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 400 passed |
| `openspec validate 39-deck-anchors --strict --no-interactive` | 0 | valid |

## Other things found

- A set whose tiles were baked before `cut_anchors` existed (their cut ends off the ground
  without the field) made the join fail ("no anchor in the tiles"); the join gives such a
  set no field, as the readers read such tiles as before (a test covers it).
- The terrain report counts the points sampled around anchors (`points.around_anchors`).
- `viewer/tools/shoot.mjs` takes `--file` to shoot one tile with a view's camera, and
  `viewer/tools/dump.mjs` `--bases` compares a set's tiles alone with its joined files;
  both are described in the commands document.
- As first written here, three cases in a strip stopped the terrain bake: an anchor in
  another area's tile whose source this area's fetch does not list, an anchor in a tile
  without terrain, and the same in the step that brings other areas' tiles up to date; and a
  neighbour's city bake without terrain left terrain tiles that the viewer refuses. None
  stops a bake now (tasks 5.7, 5.8 and 6.4, recorded below under "No stops").

## Not tested (task 8.3)

- Linux, and any machine other than this one.
- The 100 × 100 km Bangkok area (`bangkok-100km`), and the other extra areas (Lisbon,
  London, Providence, Yerevan): their files in `data/baked/` were baked before this change
  and hold neither field; they read as before.
- A set drawn tile by tile, a set larger than the viewer's window (loaded around the
  camera).
- An area whose tiles lie in two strips; two neighbouring areas of one strip on real data
  (the grid strips baked hold no two areas whose tiles meet: only synthetic tests bake an
  area beside another and check the seams and the terrain tiles brought up to date).
- On real data, an anchor where no terrain is baked (source −1), a source added by an
  anchor, and the city bake's last step rewriting a terrain tile: no strip baked holds
  terrain or two areas whose tiles meet; synthetic tests only.
- A bake that fails during the seams after its last chunk (the partial folder is removed
  as on any failure; not provoked by a test).
- Any view without terrain, with markings or with the tile borders drawn; any tile opened
  alone but Tokyo's (1, 4).
