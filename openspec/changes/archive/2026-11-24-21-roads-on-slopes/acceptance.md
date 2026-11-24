# Acceptance: 21 roads on slopes

Measured on 2026-11-24 on the owner's Windows 11 machine, branch
`change/21-roads-on-slopes`, release `2026-11-18.0`, terrain files of change 18, Edge in
the screenshot runs.

## Branch (task 1.1)

`change/21-roads-on-slopes` was created from `change/19-road-markings`; `git log -1` shows
the commit of change 17 (`699b24b`) and `git status` lists the files of changes 18 and 19
and the folders of the OpenSpec changes 18 to 21. Change 20 (`20-no-credit-on-screen`)
was planned in another session and is not applied; this change does not touch it.

## Level roads (tasks 2.1 to 2.6)

`node --test "viewer/**/*.test.mjs"`: 150 tests, 150 passed; new: the surface height
("the file's heights at its points, a plane's height anywhere on a plane"), "Road over a
hump", "Road on level ground", the pull of every point against the rise across its
section, "Road along a slope", "Road on an embankment", the ribbons without terrain,
"Bridge end on a level road", "Crosswalk on a sloping street" and the lines that share
the ribbon's points. The two anchor tests of change 18 compare with the surface height
now and pass.

Level lines over a whole area, computed with the viewer's functions on the 20 m ground
(points of the stretches on the ground before and after, triangles of the level buffer,
faces, pulls in metres):

| Area | Points | Level triangles | Faces | Pull median / 90th / 99th percentile / most | Building time (ms) |
|---|---|---|---|---|---|
| Bangkok | 128 224 → 662 051 (5.2×) | 1 925 928 | 342 798 | 0.42 / 0.64 / 0.94 / 2.7 | 843 |
| Boston | 166 224 → 823 358 (5.0×) | 2 663 446 | 562 713 | 0.42 / 0.83 / 2.30 / 10.0 | 1 082 |
| Kamikōchi | 6 885 → 29 253 (4.2×) | 154 168 | 48 224 | 0.72 / 2.45 / 6.69 / 23.9 | 55 |
| Osaka | 168 162 → 690 220 (4.1×) | 1 684 916 | 217 567 | 0.38 / 0.59 / 1.75 / 5.5 | 779 |
| Tokyo | 185 774 → 869 979 (4.7×) | 2 610 564 | 500 704 | 0.41 / 0.84 / 2.83 / 13.8 | 1 323 |
| Kobe (local area) | 70 417 → 335 652 (4.8×) | 1 351 832 | 362 539 | 0.55 / 2.25 / 5.81 / 14.9 | 607 |

Points are added on most edges even in the flat cities, because the ground mesh bends
away from an edge's straight line by more than 0.1 m almost everywhere; the triangles of
the whole picture still stay near change 18's (below), since the ribbons are no longer
cut along the mesh.

In the browser (2.6), the page loads with and without terrain, with and without
markings, without console errors: every shot of the runs below records none.

## Views without terrain (task 4.1)

`--all --run 21/plain --compare data/screens/accepted/19/plain` and `--all --markings
--run 21/markings --compare data/screens/accepted/19`: 41 views each; the 40 views that
existed are 0 pixels different above the credit strip ("Views without terrain
unchanged"); the new view `kamikochi-slope-road` has no accepted image yet.

## Views with terrain (tasks 4.2, 4.5)

`--all --terrain --timeout 180 --run 21/terrain --compare data/screens/accepted/18`: 41
views, every one ready, no console error, repeat shot identical. Every view differs from
change 18's (4 027 to 174 740 pixels above the strip), as every road is drawn anew. Every
picture was looked at on contact sheets, and at full size before and after where roads
could go wrong: Bangkok's close view (its surface model, GLO-30, includes buildings),
Aoyama, Taishō Pond and the new view. Columns: time to ready in ms and triangles, change
18 (after its update) / this change; pixels that differ; general and terrain items; road
items on slopes; verdict. Draw calls are the same in every view.

| View | Ready ms | Triangles | Pixels differing | General and terrain items | Road items on slopes | Verdict |
|---|---|---|---|---|---|---|
| bangkok-canals | 4213 / 3603 | 5 502 453 / 5 505 848 | 131 332 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| bangkok-elevated-rail | 4177 / 3602 | 6 805 659 / 6 809 054 | 79 271 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| bangkok-expressway | 4205 / 3589 | 6 365 967 / 6 369 362 | 133 726 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| bangkok-markings | 4184 / 3574 | 5 816 093 / 5 819 488 | 70 063 | pass | Sukhumvit Road level beside the viaduct; the view stays hidden by the viaduct (K2 of change 19) | known issue K2 (change 19) |
| bangkok-old-town | 4187 / 3743 | 5 997 176 / 6 000 571 | 153 195 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| bangkok-overview | 4281 / 3788 | 7 372 230 / 7 375 625 | 62 015 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| bangkok-rama8-bridge | 4187 / 3590 | 6 073 280 / 6 076 675 | 88 793 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| bangkok-river-bridges | 4136 / 3497 | 6 466 464 / 6 469 859 | 116 258 | pass | roads level and straight-edged as before; faces too small to see at this distance; nothing over the viaducts or the river | pass |
| boston-back-bay | 4734 / 4189 | 6 499 505 / 6 563 118 | 132 634 | pass | roads level and straight-edged; faces too small to see at this distance; ramps and portals meet their roads | pass |
| boston-boston-common | 4714 / 4113 | 6 541 209 / 6 604 822 | 140 349 | pass | roads level and straight-edged; faces too small to see at this distance; ramps and portals meet their roads | pass |
| boston-charles-river | 4800 / 4085 | 6 405 830 / 6 469 443 | 133 056 | pass | roads level and straight-edged; faces too small to see at this distance; ramps and portals meet their roads | pass |
| boston-financial-district | 4728 / 4109 | 6 702 612 / 6 766 225 | 161 261 | pass | roads level and straight-edged; faces too small to see at this distance; ramps and portals meet their roads | pass |
| boston-markings | 4643 / 4061 | 6 437 588 / 6 501 201 | 152 481 | pass | Commonwealth Avenue level, as before | pass |
| boston-overview | 4840 / 4073 | 7 021 232 / 7 084 845 | 63 520 | pass | roads level and straight-edged; faces too small to see at this distance; ramps and portals meet their roads | pass |
| kamikochi-forest-trails | 1867 / 1779 | 9 919 821 / 9 995 698 | 19 342 | pass | the road and the trails level across where they cross slopes, hidden behind ridges where the ground stands between; no road through a ridge | pass |
| kamikochi-kappa-bridge | 1897 / 1773 | 9 920 166 / 9 996 043 | 43 380 | pass | the road and the trails level across where they cross slopes, hidden behind ridges where the ground stands between; no road through a ridge | pass |
| kamikochi-overview | 1874 / 1771 | 9 921 159 / 9 997 036 | 4 027 | pass | the road and the trails level across where they cross slopes, hidden behind ridges where the ground stands between; no road through a ridge | pass |
| kamikochi-slope-road | – / 1801 | – / 9 988 860 | new view | pass | 上高地公園線 level across its whole width on the slope, a fill face along its downhill edge, the side road up the slope without faces, the road meeting the Kama tunnel's portal | pass |
| kamikochi-streams | 1908 / 1762 | 9 919 649 / 9 995 526 | 12 506 | pass | the road and the trails level across where they cross slopes, hidden behind ridges where the ground stands between; no road through a ridge | pass |
| kamikochi-taisho-pond | 1878 / 1755 | 9 919 998 / 9 995 875 | 19 474 | pass | the road and the trails level across where they cross slopes, hidden behind ridges where the ground stands between; no road through a ridge | pass |
| osaka-castle-moats | 4166 / 3503 | 6 005 153 / 5 349 722 | 144 549 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-castle-walls | 4208 / 3569 | 6 005 999 / 5 350 568 | 115 784 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-dotonbori | 4214 / 3449 | 6 491 767 / 5 836 336 | 48 842 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-markings | 4186 / 3513 | 5 504 374 / 4 848 943 | 66 048 | pass | the avenue and side streets level, as before | pass |
| osaka-minatomachi | 4208 / 3557 | 6 316 603 / 5 661 172 | 41 127 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-nakanoshima | 4245 / 3560 | 5 911 953 / 5 256 522 | 62 839 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-nakanoshima-line | 4205 / 3613 | 5 917 029 / 5 261 598 | 83 642 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-overview | 4229 / 3712 | 7 976 771 / 7 321 340 | 31 122 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-west-waterfront | 4213 / 3454 | 4 970 475 / 4 315 044 | 70 107 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| osaka-yodogawa-portal | 4203 / 3596 | 5 136 193 / 4 480 762 | 58 961 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-aoyama | 4388 / 3755 | 6 737 764 / 6 770 831 | 174 740 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-chidorigafuchi-portal | 4504 / 3790 | 5 816 023 / 5 849 090 | 164 544 | pass | roads along the moat level; the expressway's trench and portal as in change 18 | pass |
| tokyo-dense-houses | 4435 / 3785 | 5 860 075 / 5 893 142 | 75 908 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-hama-rikyu-expressway | 4299 / 3772 | 5 518 768 / 5 551 835 | 77 499 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-markings | 4365 / 3806 | 5 952 727 / 5 985 794 | 75 913 | pass | Harumi-dōri and the cross street level, as flat as before | pass |
| tokyo-marunouchi-towers | 4471 / 3789 | 6 611 313 / 6 644 380 | 88 954 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-overview | 4487 / 3801 | 7 851 694 / 7 884 761 | 51 922 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-palace-moats | 4381 / 3780 | 7 067 573 / 7 100 640 | 172 228 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-palace-walls | 4327 / 3734 | 6 333 896 / 6 366 963 | 128 731 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-shuto-expressway | 4382 / 3793 | 7 008 645 / 7 041 712 | 89 522 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |
| tokyo-tokyo-station | 4554 / 3780 | 6 708 896 / 6 741 963 | 83 238 | pass | roads level and straight-edged; faces too small to see at this distance; ramps meet their roads | pass |

Time to ready falls by 0.1 to 0.8 s in every view (the ribbons are no longer cut along the
mesh); triangles stay within 0.08 million of change 18's, except Osaka's, 0.66 million
fewer. The road items on slopes can be judged closely only in Kamikōchi's views and in
the new view; the four cities are nearly flat at their roads.

"Road cut into a slope": in the new view and on Kobe's mountain roads (below) every road
on a slope is drawn across its whole width. "Road behind a ridge": in Kamikōchi's views
and in a view of Kobe along its mountains (below) the ridges hide the roads and trails
behind them; none shows through.

The starting values were kept (task 4.5): no picture asked for a change. Copied to
`data/screens/accepted/21/`: the 41 images with terrain and their `shots.json`; the 41
without terrain in `plain/` and with markings in `markings/`; the four close views with
terrain and markings in `markings-terrain/`.

## Markings with terrain (task 4.3)

`--all --view markings --terrain --markings --timeout 180 --run 21/markings-terrain
--compare data/screens/accepted/19/terrain`: four views, every one ready, no console
error; each differs from change 19's (67 840 to 157 513 pixels). Looked at in full, the
junctions of Tokyo and Boston enlarged: crosswalks across each arm and dashed lane lines
lie on the level roads as on flat ground ("Crosswalk on a sloping street" by the test
above; the four cities have no sloping street in these views). Ready ms and triangles,
change 19 / this change: Bangkok 4848 / 3996 and 6 612 705 / 6 499 918; Boston 6750 /
4919 and 9 189 446 / 8 522 591; Osaka 5296 / 4116 and 6 982 395 / 5 894 363; Tokyo
5288 / 4290 and 7 132 173 / 6 840 448. Draw calls 24, 24, 24 and 25, as before.

## Kobe, a local area (task 4.4)

Opened in the browser pane with terrain (the page at
`/viewer/index.html?file=/data/baked/kobe.city.parquet&terrain=1` and the `cam=` below):

- Omote-Rokko Driveway, `cam=135.2235,34.7465,700,20,62`: the hairpins level across with
  straight edges and fill faces along their downhill side; where the road runs in a cut
  through a spur, the near cut face hides part of it, as a cut does.
- Kitano, `cam=135.190,34.701,900,20,70`, and Shin-Kobe, `cam=135.196,34.708,1200,300,72`:
  streets on the slope level, no faces to see at those distances, the Shinkansen viaduct at
  the foot of the mountain.
- Along the mountains, `cam=135.215,34.735,2500,350,82` (a line of sight about 8° above
  the horizon): trails on the faces toward the camera, nothing through the ridges.

As drawn, the three mountain roads measured in the proposal are level across (0 % by
construction, against 34 to 54 % on the mesh before) and lie at the terrain file's
surface under their centre line, 3 to 5 cm from the 1 m data (median).

## Checks (task 5.1)

Run on 2026-11-24 on the branch's working tree:

- `ruff format --check`: 268 files already formatted (exit 0).
- `ruff check`: all checks passed (exit 0).
- `pyright`: 0 errors, 0 warnings (exit 0).
- `pytest`: 654 passed (exit 0), the conformance check on every golden and baked file
  included.
- `node --test "viewer/**/*.test.mjs"`: 150 tests, 150 passed (exit 0).

## Not tested (task 5.2)

- Linux: everything ran on Windows 11 only.
- Areas outside Japan with fine elevation data on slopes: Boston's data is 1 m but its
  roads barely slope; Bangkok's is GLO-30 (30 m, a surface model with buildings), where a
  road takes the height of whatever the model holds under its line.
- Frame rates: the runs record time to the ready mark.
- Roads seen at grazing angles from inside a narrow valley, where the pull (up to 24 m in
  Kamikōchi) could let a road show through a spur close in front of it; one view along
  Kobe's mountains was looked at, none from inside a valley.
- The shader on other graphics hardware than the machine's NVIDIA GPU (Direct3D 11 through
  ANGLE).
- Trench walls against their openings on hills: the walls reach the file's surface, the
  openings the mesh; no trench on a hill is in the named views.
- Kobe is a local area, not a test area; its views are not named and not in the runs.
