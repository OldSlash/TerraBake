# Acceptance: 12 bake road heights

Applied on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14,
Edge 158 without a window for the screenshots). Release 2026-11-18.0.

## A. Checks

| Check | Result |
|---|---|
| `ruff format --check` | 200 files already formatted |
| `ruff check` | all checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 452 passed |
| `node --test "viewer/**/*.test.mjs"` | 68 passed |

New tests: every scenario of the `segment-heights` delta on synthetic graphs
(`tests/test_heights.py`, 42 tests, 20 of them randomized: no ramp on a free line is
steeper than its grade); the indoor and covered spans, the one-way flag, heights set before
clipping, a ramp end kept through simplification, heights through simplification on 10
random lines, and the list of steep ramps (`tests/test_segments.py`); heights and the
one-way flag read back by both readers, and a file with heights of the wrong length refused
by both (`testdata/damaged/heights-wrong.city.parquet`); the viewer's ribbons at the file's
heights (`viewer/segments.test.mjs`).

## B. Accounting, conformance, figures

All five areas baked; the conformance check passes on every file (both readers print the
same dump). The one-way count of the bake equals the inspection's over the segments it
writes: Tokyo 18 318 of the inspection's 18 322; the four others are segments dropped
outside the box.

| Area | File bytes (change 10 → 12) | Segments with heights | One-way | Ramps steeper than allowed (roads, rail, footways) | Decks raised | Clearances short | Heights step s | Bake s (10 → 12) |
|---|---|---:|---:|---|---:|---:|---:|---|
| Bangkok | 3 746 253 → 3 822 780 (+2.0 %) | 3 929 | 7 033 | 2 217 | 99 | 219 | 4.2285 | 11.4 → 16.448 |
| Tokyo | 4 984 996 → 5 105 297 (+2.4 %) | 10 346 | 18 318 | 4 319 (384, 76, 3 859) | 138 | 1 133 | 8.6631 | 16.6 → 26.749 |
| Osaka | 5 608 179 → 5 692 717 (+1.5 %) | 4 475 | 15 878 | 2 276 | 107 | 673 | 6.097 | 17.5 → 24.096 |
| Kamikōchi | 229 629 → 248 520 (+8.2 %) | 60 | 0 | 29 | 0 | 0 | 0.1057 | 0.3 → 0.444 |
| Boston | 2 688 530 → 2 758 254 (+2.6 %) | 3 094 | 8 668 | 1 888 | 277 | 719 | 4.97 | 10.5 → 16.521 |

Ramps by group are split for the areas baked with `--ids` (Tokyo); for the others the total
is given. Sizes: the heights column stores 55 261 bytes in Tokyo, 30 186 in Osaka (the
emulation of the plan gave 50 907 and 38 153); the one-way column 9 656 and 9 428.

Grades in Tokyo (edges outside tunnels, before rounding; class: highest, 95th percentile):
the report's `grades_by_class`. Against the viewer of change 10, which ramped onto decks
over one edge (3 441 ramp edges, 87.1 % steeper than 6 %, 20.4 % steeper than 45°), the
rules leave 384 road ramps in Tokyo steeper than their grade, each listed by id with its
grade; they lie where a portal or a deck is a few metres from a junction.

## Rules changed while applying

The first rules (decks flat over their whole span, ramps only on the approaches) left 1 410
road ramps in Tokyo steeper than their grade. The spec and design of this change were
updated with the rules that brought it to 384, each measured on Tokyo: tunnels reach their
depth at the grade out of sight; an indoor or covered stretch below level 0 counts as a
tunnel; a road or rail deck, or a tunnel, ending where two or more roads or railways meet
lies at 0; decks give way within their grade's reach of a portal, a higher deck or a
junction their approach reaches first; footways do not move road or rail decks, and a road
joining a viaduct reaches it along the deck only; a footway deck holds its height but
touches a road at grade. The report lists steep ramps with their Overture id (not their
position in file order) over the edges outside tunnels.

## C. Visual review

Every view shot with all layers (`node viewer/tools/shoot.mjs --all --run 12/all --compare
data/screens/accepted/10`): every automatic check passes (not blank, credit strip, the same
picture after a reload, no console error); every existing view differs from change 10 only
where roads and rail are drawn; the five new views have no accepted image yet. Each image
was looked at (in contact sheets of four, and the new views at full size). Accepted images
are in `data/screens/accepted/12/`.

| Area | View | Layers | Failed checks | Regression | Verdict | Screenshot | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | 11943 px differ from 10 (roads and rail) | pass | `bangkok-overview.png` `7960e7cccf416f1c…` |  |
| bangkok | river-bridges | all | none | 21277 px differ from 10 (roads and rail) | pass | `bangkok-river-bridges.png` `af71a0575898cdf0…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| bangkok | rama8-bridge | all | none | 23856 px differ from 10 (roads and rail) | pass | `bangkok-rama8-bridge.png` `adb60efe2c0c1e98…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| bangkok | elevated-rail | all | none | 21644 px differ from 10 (roads and rail) | pass | `bangkok-elevated-rail.png` `d6c5cc02bedd46fe…` |  |
| bangkok | expressway | all | none | 55019 px differ from 10 (roads and rail) | pass | `bangkok-expressway.png` `08c810de655f6b84…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| bangkok | canals | all | none | 55480 px differ from 10 (roads and rail) | pass | `bangkok-canals.png` `34f190bda3900443…` |  |
| bangkok | old-town | all | none | 25838 px differ from 10 (roads and rail) | pass | `bangkok-old-town.png` `629142fdd4033d13…` |  |
| tokyo | overview | all | none | 12177 px differ from 10 (roads and rail) | pass | `tokyo-overview.png` `a547a115f493d7b6…` |  |
| tokyo | palace-moats | all | none | 49818 px differ from 10 (roads and rail) | pass | `tokyo-palace-moats.png` `34dce766b1f94d1e…` |  |
| tokyo | tokyo-station | all | none | 112645 px differ from 10 (roads and rail) | pass | `tokyo-tokyo-station.png` `20fbe73d648a7751…` |  |
| tokyo | shuto-expressway | all | none | 55195 px differ from 10 (roads and rail) | pass | `tokyo-shuto-expressway.png` `1b3e95aa0a9e1ef6…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| tokyo | marunouchi-towers | all | none | 75809 px differ from 10 (roads and rail) | pass | `tokyo-marunouchi-towers.png` `80b6bb5b68981632…` |  |
| tokyo | chidorigafuchi-portal | all | none | new view | pass | `tokyo-chidorigafuchi-portal.png` `21e888391b534c7e…` | deck comes down into the trench before the portal; no deck end in the air |
| tokyo | hama-rikyu-expressway | all | none | new view | pass | `tokyo-hama-rikyu-expressway.png` `6dfab5d0d010f020…` | deck comes down into the trench before the portal; no deck end in the air |
| tokyo | dense-houses | all | none | 29881 px differ from 10 (roads and rail) | pass | `tokyo-dense-houses.png` `49ac6e7f2875f99a…` |  |
| osaka | overview | all | none | 10180 px differ from 10 (roads and rail) | pass | `osaka-overview.png` `74eb6d9ae246cff9…` |  |
| osaka | nakanoshima | all | none | 34220 px differ from 10 (roads and rail) | pass | `osaka-nakanoshima.png` `063993b38689fea8…` |  |
| osaka | castle-moats | all | none | 48671 px differ from 10 (roads and rail) | pass | `osaka-castle-moats.png` `dc4a53a1ea1bc772…` |  |
| osaka | dotonbori | all | none | 49820 px differ from 10 (roads and rail) | pass | `osaka-dotonbori.png` `51116d40bf5a49f6…` |  |
| osaka | minatomachi | all | none | new view | pass | `osaka-minatomachi.png` `69d40db670535e09…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| osaka | yodogawa-portal | all | none | new view | pass | `osaka-yodogawa-portal.png` `96bb132c102343bf…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| osaka | nakanoshima-line | all | none | new view | pass | `osaka-nakanoshima-line.png` `cde1bfe28cc6b8d9…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| osaka | west-waterfront | all | none | 41053 px differ from 10 (roads and rail) | pass | `osaka-west-waterfront.png` `d0ce1a57517c12ab…` |  |
| kamikochi | overview | all | none | 405 px differ from 10 (roads and rail) | pass | `kamikochi-overview.png` `2042d5418f74021b…` |  |
| kamikochi | kappa-bridge | all | none | 4041 px differ from 10 (roads and rail) | pass | `kamikochi-kappa-bridge.png` `f3a5ae4d5e138725…` | decks continuous; heights hard to read on flat unshaded ribbons (bodies in change 13) |
| kamikochi | taisho-pond | all | none | 2851 px differ from 10 (roads and rail) | pass | `kamikochi-taisho-pond.png` `20020a7ee458b18b…` |  |
| kamikochi | forest-trails | all | none | 2502 px differ from 10 (roads and rail) | pass | `kamikochi-forest-trails.png` `192590dd9b5de9ab…` |  |
| kamikochi | streams | all | none | 2347 px differ from 10 (roads and rail) | pass | `kamikochi-streams.png` `0e354eda1af774b6…` |  |
| boston | overview | all | none | 6294 px differ from 10 (roads and rail) | pass | `boston-overview.png` `fb186a516d14b5cd…` |  |
| boston | financial-district | all | none | 80423 px differ from 10 (roads and rail) | pass | `boston-financial-district.png` `3f97be5acc06d52a…` |  |
| boston | boston-common | all | none | 21503 px differ from 10 (roads and rail) | pass | `boston-boston-common.png` `62711ad8294149b8…` |  |
| boston | charles-river | all | none | 32326 px differ from 10 (roads and rail) | pass | `boston-charles-river.png` `2373c55e8933cd46…` |  |
| boston | back-bay | all | none | 23213 px differ from 10 (roads and rail) | pass | `boston-back-bay.png` `b20ddf8a85655d49…` |  |

Known issue for change 13: decks are still flat sheets drawn without normals, so their
heights are hard to read from above; the tunnel approaches lie flat on the ground until
trenches exist.

No height setting was changed after the pictures.

## D. Not tested

- Linux.
- Clearance over water (a bridge without a level gets 3.0 m whatever it crosses).
- Heights against any survey of real decks, embankments or tunnels.
- The clearance and grade values against primary sources (they are estimates).
- Bangkok, Kamikōchi and Boston judged only by the existing items; their steep ramps not
  split by group.
- Ramps across the edge of the box beyond the fetched data (lines are fetched whole, but
  a line that starts outside every fetched feature has no neighbours there).

## E. Fixes after the first review

The owner's review of the pictures found entrances and gates drawn as tunnels with
trenches, and footbridges with saw teeth and spikes. Causes, all in the bake's rules (the
data was right): a tunnel flag without a negative level (a passage through a building or a
gate) was sent 8 m down; ground pins and portals fell on vertices inside footbridges where
the data shares a connector with a road or a passage; footways on the ground ramped up to
every footbridge within 81 m and were pinned back to 0 at each junction. The plan was
updated (requirements "Passages at grade", "Where lines meet the ground", "Footbridges and
their stairs", "Footways on the ground stay on it") and applied (tasks 10.1 to 10.4).

Measured with a scratch run of the heights over each whole area (vertices inside a deck or
a footway ramp more than 1 m above or below both neighbours), and from the reports:

| Area | Spikes and dips, first rules → now | Nodes where a ramp did not fit | Ramps steeper than allowed: roads / rail / footways |
|---|---|---|---|
| Tokyo | 400 → 208 | 3 007 → 949 | 449 → 302 / 76 → 40 / 3 794 → 2 847 |
| Osaka | 157 → 70 | (not recorded) | 338 → 199 / 50 → 32 / 1 888 → 1 549 |

Steep footway ramps stay many on purpose: a footway's edge at a footbridge's end now takes
the whole height (the stairs and lifts are not in the data). The spikes left are mostly
footbridges and road decks that share a vertex with each other at different levels, and
footways between two footbridge ends with a junction on the ground. Checks after the fixes:
`pytest` with 49 height tests (the five new scenarios among them), the five checks of the
final run (change 15's record). Pictures: every view of the final run is in
`data/screens/accepted/15/`; the gates of the palace and of Osaka Castle, the entrances in
Osaka Castle Park and footbridges in Tokyo were shot from low angles: no trench or portal at
a passage at grade, no saw teeth under stairs. Not tested: the shapes of the remaining
spikes one by one; Bangkok and Boston beyond the named views.

## Notes

- Applied without a commit on the branch `change/12-bake-road-heights`, which starts from
  the same commit as `main`; the work of change 11 is in the working tree.
