# Acceptance: 14 bake walls

Applied on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14,
Edge without a window for the screenshots, an NVIDIA GeForce RTX 5090 Laptop GPU).
Release 2026-11-18.0, the raw files of change 11.

The change was first applied with a castle rule (walls along a moat or inside an area
tagged as a castle raised to 10 m). At the owner's request the rule was removed before the
change was committed, through an update of this change's plan and a second apply; this
record describes the change as it stands. Heights now come from the data and the wall's
kind alone.

## A. Checks

Run on the working tree with changes 11 to 15 applied, after the removal:

| Check | Result |
|---|---|
| `ruff format --check` | all files already formatted |
| `ruff check` | all checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 523 passed in the final run of the night (change 15's record) |
| `node --test "viewer/**/*.test.mjs"` | 94 passed in the final run |

Tests: the wall layer on synthetic raw rows (`tests/test_walls.py`: every scenario of the
`bake-walls` delta, a polygon with a hole, a height of 0 read as none, a wall cut by the
box, the layer reading `infrastructure` alone, bad settings refused, among them the
removed key `castle_m`, and one run of `citybake fetch` and `citybake bake --layers walls`
on fixture files); the golden file `walls` (a measured garden wall, a retaining wall in two
parts and a closed city wall with their class defaults, a measured retaining wall) with its
dump written by hand, read by both readers, and the height source table holding codes 0 to
4 only; the wall bodies (`viewer/walls.test.mjs`).

## B. Bake figures

Per area, from the bake after the removal (one run, all layers): walls read and written;
written by kind (wall / retaining wall / city wall); by height source (measured / class
default); length in km by kind; bytes the layer stores; file bytes with the castle rule →
without it.

| Area | Read | Written | By kind | By source | Length km | Layer bytes | File bytes |
|---|---:|---:|---|---|---|---:|---|
| bangkok | 3121 | 3121 | 3112 / 0 / 9 | 4 / 3117 | 363.165 / 0.0 / 3.345 | 85 786 | 4 190 502 → 4 190 451 |
| tokyo | 904 | 904 | 537 / 352 / 15 | 135 / 769 | 28.034 / 22.251 / 1.265 | 46 710 | 5 475 269 → 5 475 191 |
| osaka | 1068 | 1068 | 680 / 388 / 0 | 33 / 1035 | 34.511 / 28.964 / 0.0 | 48 927 | 6 096 069 → 6 095 981 |
| kamikochi | 0 | 0 | 0 / 0 / 0 | 0 / 0 | 0.0 / 0.0 / 0.0 | 0 | 291 905 → 291 863 |
| boston | 677 | 677 | 432 / 245 / 0 | 122 / 555 | 25.372 / 24.509 / 0.0 | 45 032 | 3 094 367 → 3 094 325 |

Nothing was dropped and the accounting adds up in every report. Against change 13 the
wall layer adds about 81 KB to Tokyo (1.6 %) and 84 KB to Osaka; the plan's emulation gave
74.7 and 76.9 KB.

## C. Visual review

Every view shot with all layers (`node viewer/tools/shoot.mjs --all --run 14b/all --compare
data/screens/accepted/15`, against the castle-rule version), every view without walls
(`--run 14b/no-walls`) and every view without land use (`--run 14b/no-land-use`): every
automatic check passes. With walls, only the views that held castle walls changed; the
others are the same pixels. The two wall views were looked at at full size, the rest in
the earlier contact sheets plus the regression counts. Accepted images: the views without
land use in `data/screens/accepted/14/`, with every layer in `data/screens/accepted/15/`.

| Area | View | Layers | Failed checks | Regression | Verdict | Screenshot | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | 92 px differ from the castle-rule version (castle walls lower) | pass | `bangkok-overview.png` `2727bb0169fb350e…` |  |
| bangkok | river-bridges | all | none | same as with the castle rule | pass | `bangkok-river-bridges.png` `9d2d7142cbec763b…` |  |
| bangkok | rama8-bridge | all | none | same as with the castle rule | pass | `bangkok-rama8-bridge.png` `1060abc069786968…` |  |
| bangkok | elevated-rail | all | none | same as with the castle rule | pass | `bangkok-elevated-rail.png` `bf539c03c25c6a09…` |  |
| bangkok | expressway | all | none | same as with the castle rule | pass | `bangkok-expressway.png` `b6aee66642fb88b6…` |  |
| bangkok | canals | all | none | same as with the castle rule | pass | `bangkok-canals.png` `e09e376d68d37ea5…` |  |
| bangkok | old-town | all | none | same as with the castle rule | pass | `bangkok-old-town.png` `fe2fd50098dfd6bb…` | garden walls thin and low |
| tokyo | overview | all | none | 331 px differ from the castle-rule version (castle walls lower) | pass | `tokyo-overview.png` `59ae4ec5ffce2ca1…` |  |
| tokyo | palace-moats | all | none | 7143 px differ from the castle-rule version (castle walls lower) | pass | `tokyo-palace-moats.png` `7e22c7089866d50f…` |  |
| tokyo | tokyo-station | all | none | 8893 px differ from the castle-rule version (castle walls lower) | pass | `tokyo-tokyo-station.png` `e76219920fe4fe6c…` |  |
| tokyo | shuto-expressway | all | none | same as with the castle rule | pass | `tokyo-shuto-expressway.png` `48e78ed8c9f04484…` |  |
| tokyo | marunouchi-towers | all | none | 12881 px differ from the castle-rule version (castle walls lower) | pass | `tokyo-marunouchi-towers.png` `da51ab2e492784e5…` |  |
| tokyo | chidorigafuchi-portal | all | none | 17501 px differ from the castle-rule version (castle walls lower) | pass | `tokyo-chidorigafuchi-portal.png` `885c03320b67726c…` | the palace's wall along the moat 1 m |
| tokyo | hama-rikyu-expressway | all | none | same as with the castle rule | pass | `tokyo-hama-rikyu-expressway.png` `f51ebba311584446…` |  |
| tokyo | palace-walls | all | none | 50490 px differ from the castle-rule version (castle walls lower) | pass | `tokyo-palace-walls.png` `4d8484fb41e69e38…` | the walls along the moats round the East Gardens as the data maps them: retaining walls without a height, 1 m, low concrete bodies at the water's edge; garden walls 2 m |
| tokyo | aoyama | all | none | same as with the castle rule | pass | `tokyo-aoyama.png` `b7723c171131356c…` |  |
| tokyo | dense-houses | all | none | same as with the castle rule | pass | `tokyo-dense-houses.png` `b588884c56e8f5e6…` |  |
| osaka | overview | all | none | 369 px differ from the castle-rule version (castle walls lower) | pass | `osaka-overview.png` `a68287b34f4937f5…` |  |
| osaka | nakanoshima | all | none | same as with the castle rule | pass | `osaka-nakanoshima.png` `e34bb3718b8dd778…` |  |
| osaka | castle-moats | all | none | 21636 px differ from the castle-rule version (castle walls lower) | pass | `osaka-castle-moats.png` `395f5b398ef17328…` | the castle's walls low along both moats |
| osaka | dotonbori | all | none | same as with the castle rule | pass | `osaka-dotonbori.png` `0369af6ed2f22344…` |  |
| osaka | castle-walls | all | none | 63008 px differ from the castle-rule version (castle walls lower) | pass | `osaka-castle-walls.png` `9aaa778bb84ecc56…` | the walls round the keep grounds and the inner terraces all 1 m (retaining walls without a height); thin lines at this distance |
| osaka | minatomachi | all | none | same as with the castle rule | pass | `osaka-minatomachi.png` `8f122cd556fed365…` |  |
| osaka | yodogawa-portal | all | none | same as with the castle rule | pass | `osaka-yodogawa-portal.png` `54b59f4101af022f…` |  |
| osaka | nakanoshima-line | all | none | 2384 px differ from the castle-rule version (castle walls lower) | pass | `osaka-nakanoshima-line.png` `de6924c66de955d5…` |  |
| osaka | west-waterfront | all | none | same as with the castle rule | pass | `osaka-west-waterfront.png` `bb7f8eff1d5c187f…` |  |
| kamikochi | overview | all | none | same as with the castle rule | pass | `kamikochi-overview.png` `269d38bce6a20169…` |  |
| kamikochi | kappa-bridge | all | none | same as with the castle rule | pass | `kamikochi-kappa-bridge.png` `608a292759c05a30…` |  |
| kamikochi | taisho-pond | all | none | same as with the castle rule | pass | `kamikochi-taisho-pond.png` `e653ab0e6308c3fe…` |  |
| kamikochi | forest-trails | all | none | same as with the castle rule | pass | `kamikochi-forest-trails.png` `258d1b7b4dad40d3…` |  |
| kamikochi | streams | all | none | same as with the castle rule | pass | `kamikochi-streams.png` `c2e2e44f4c77bef0…` |  |
| boston | overview | all | none | same as with the castle rule | pass | `boston-overview.png` `164c3676f6921459…` |  |
| boston | financial-district | all | none | same as with the castle rule | pass | `boston-financial-district.png` `11e6b4fcc7a92377…` |  |
| boston | boston-common | all | none | same as with the castle rule | pass | `boston-boston-common.png` `26127e292cbfecd5…` |  |
| boston | charles-river | all | none | same as with the castle rule | pass | `boston-charles-river.png` `f38f59e33b5ead47…` |  |
| boston | back-bay | all | none | same as with the castle rule | pass | `boston-back-bay.png` `1cf6253f501db89c…` |  |

No wall setting was changed from the pictures. Known issue, not failing a view: the palace
and castle walls are mapped as retaining walls without a height and stand 1 m tall, far
lower than the real walls; the data gives nothing more.

## D. Not tested

- Linux.
- Real heights of walls the data gives no height for.
- Which side of a retaining wall is higher (there is no terrain).
- Every wall against water and streets: judged in the named views only.
- Bangkok, Kamikōchi and Boston judged only by the general checks.

## Notes

- Applied without a commit on the working tree of changes 11 to 15; committed per change
  at the end of the night run.
- The format version is unchanged: a new layer code; no new height source code.
