# Acceptance: 65-world-plan-exclusions

Machine: this Windows machine (24 logical processors), release build of `feature/python-to-rust`
at 7c80ad7 plus this change. Outline: Natural Earth 5.1.2 kept by the release check
(`data/64/world/natural-earth-5.1.2/`), settings `data/64/world-recorded.toml` (exclude ATA,
SYR, IRQ; cells 0.25°, margin 0.05°).

## 2.1 The probe

A temporary `#[ignore]` test in `native/world.rs` (removed before the fix was final) built the
land and the mask exactly as `select` does and read, per cell (lon lat = south-west corner):
the `Cells` flags (1 closed box met, 2 open box entered, 4 centre inside), `covers`, the area
`bare` finds (deg², full precision), the largest part left (bounding box and thickness
2·area/perimeter, degrees), and which countries' land lies in the widened box. Raw output:
`data/65/probe-2.1.txt`, `data/65/probe-2.1-valid.txt`.

The cells of the release check's listing are the cells holding the centres of the tiles that
appeared or vanished, not the plan's own cells; a listed cell without land (flags 0) holds
tiles of a neighbouring cell the plan took or dropped.

### Current build (mask = `planar::union` of the excluded countries)

| cell | land flags | excl. flags | covers | `bare` area (deg²) | parts | largest part: w × h, thickness | land in box |
|---|---|---|---|---|---|---|---|
| −0.25 −90.00 | 7 | 7 | no | 4.465691746469505e-8 | 1 | 0.35 × 1.276e-7, 1.276e-7 | ATA |
| −10.00 −71.00 | 3 | 3 | no | 2.6477725167492363e-9 | 2 | 8.2e-3 × 3.9e-2, 4.4e-8 | ATA |
| 35.50 34.50 / 34.75 / 35.00 | 0 | 0 | no | 0 | 0 | none | none |
| 35.50 35.25 | 3 | 3 | no | 2.66681467856497e-9 | 3 | 2.9e-2 × 9.4e-3, 6.1e-8 | SYR |
| 35.50 35.50 | 3 | 3 | no | 9.855806340540799e-9 | 8 | 2.9e-2 × 9.4e-3, 6.1e-8 | SYR |
| 35.50 35.75 | 3 | 3 | no | 3.585792299480757e-11 | 1 | 1.4e-3 × 7.1e-5, 2.5e-8 | SYR |
| 35.75 34.50 | 3 | 3 | no | 0.018576215035665193 | 3 | 0.24 × 0.22 (Lebanon) | LBN, SYR |
| 35.75 34.75 | 3 | 3 | no | 1.210627673001001e-8 | 8 | 3.5e-2 × 8.4e-2, 5.6e-8 | SYR |
| 35.75 35.00 | 3 | 3 | no | 1.3569918861901448e-8 | 6 | 1.2e-2 × 7.8e-2, 8.8e-8 | SYR |
| 35.75 35.25 | 3 | 3 | no | 1.1441812553376852e-8 | 8 | 2.8e-2 × 5.7e-2, 7.2e-8 | SYR |
| 35.75 35.50 | 7 | 7 | no | 1.6142469644515357e-8 | 12 | 8.9e-3 × 5.2e-2, 5.7e-8 | SYR |
| 36.00 34.50 | 7 | 3 | no | 0.060146945866231365 | 2 | 0.35 × 0.23 (Lebanon) | LBN, SYR |
| 36.00 34.75 | 4 | 4 | yes | (not reached) 0 | 0 | none | SYR |
| 36.00 35.00 | 7 | 7 | no | 3.4704952845169505e-9 | 1 | 1.2e-2 × 3.2e-2, 1.0e-7 | SYR |
| 36.00 35.25 | 7 | 7 | no | 3.2481758829405565e-9 | 1 | 1.2e-2 × 3.0e-2, 1.0e-7 | SYR |
| 36.00 35.50, 36.25 34.75 / 35.00 / 35.25 | 4 | 4 | yes | (not reached) 0 | 0 | none | SYR |
| −0.25 −71.25, −0.50 −71.50, 0.00 −71.25 (vanished) | 0 | 0 | no | 0 | 0 | none | none |
| −0.25 −71.50 (vanished) | 3 | 3 | no | 0 | 0 | none | ATA |
| −0.25 −71.75 (vanished) | 7 | 7 | no | 0 | 0 | none | ATA |
| −0.50 −71.75 (vanished) | 3 | 3 | no | 0 | 0 | none | ATA |
| 0.00 −71.50 (vanished) | 3 | 3 | no | 3.101418855891089e-11 | 1 | 2.5e-3 × 2.2e-3, 9.3e-9 | ATA |
| 0.00 −71.75 (vanished) | 7 | 7 | no | 0 | 0 | none | ATA |

All outlines read are valid (ATA 179 polygons, SYR 1, IRQ 1; land 11 features, minor islands
2 795, none invalid), so `features` repairs none of them. The lowest latitude: land −90.0,
ATA as read −90.0, the mask after `planar::union` −89.99999987233682.

### The same cells with the excluded countries as read (no union)

| cell | `bare` area (deg²) |
|---|---|
| −0.25 −90.00, −10.00 −71.00 | 0 |
| the 9 Syrian cells with SYR land only that `bare` decides | 0 |
| 35.75 34.50 / 36.00 34.50 (Lebanon in the box) | 0.018576210786393845 / 0.06014694688588529 |
| −0.25 −71.50 / −0.25 −71.75 / −0.50 −71.75 / 0.00 −71.50 / 0.00 −71.75 | 4.177e-9 / 6.147e-9 / 8.1e-11 / 2.645e-9 / 2.645e-9 |

The part left at the prime meridian is one triangle of the source outlines, not of the
computation: `ne_10m_land` runs straight from (−0.226877, −71.622206) to (0.015554, −71.490411)
where ATA has a vertex at (−0.000293, −71.499026) off that line; 6.1e-9 deg², about 25 m² of
land that no country of `ne_10m_admin_0_countries` holds.

### Cause

`select` builds the mask with `planar::union` (`repair`, a floating overlay of `i_overlay`)
of the excluded countries, whose extent is the whole world. `i_overlay` maps floating points
to its integer grid with a scale of 2^(29 − ⌊log2(half extent)⌋) = 2^22 per degree for a half
extent of 180°, about its centre, and truncates: every vertex of the mask moves by up to
2^-22° = 2.38e-7° (2.6 cm). The land is not moved (valid, so not repaired). Where the land and
an excluded country follow the same line (the coast, the edge at −90°), the moved mask no
longer covers the land: slivers 2.5e-8 to 1.3e-7° thick (0.3 to 1.4 cm) are left, `bare`'s
exact comparison with 0 fails and the cell is kept: the tiles that appeared in Antarctica and
on the coast of Syria. The other way, the same move closes the 25 m² triangle at the prime
meridian, so the cells there were dropped, which the plan made with GEOS kept: the tiles that
vanished.

The probe's hypothesis (noise of the difference in `bare`) is not the cause: on the integer
grid of 1e-7° the difference with the moved mask leaves the same slivers (twice the area
7 000 000 units of 1e-14 deg² at the pole), and with the countries as read the difference in
`bare` is exactly 0 on every cell that holds excluded land alone. The cause lies in the world
planner (its mask), not in `planar`.

## 2.2 The synthetic case `plan-exclusions`

The pole outline (`devkit/src/world.rs`, `pole_outline`): land round the south pole from −180°
to 180°, from −90° up to a coast of 363 points between 89.61° and 89.589826° S (to the
millionth of a degree); XAN (excluded) holds it as two polygons, west and east of XBE, which
holds the stretch 0.112345°–0.612345° E. All three share the coast's points; the land and XAN
share the edge at −90°. Default plan with `exclude = ["XAN"]`, tiles of 4 km. The right
choice: the 6 cells that hold XBE land (lon 0, 0.25, 0.5 × lat −90, −89.75).

| build | cells | tiles | pieces | cells taken wrongly |
|---|---|---|---|---|
| base (7c80ad7) | 1 824 | 7 377 | 45 | 1 818: every other cell of the row at −90° (1 437 of 1 440) and 381 of the row at −89.75° (of 384 taken), XAN land alone |
| fixed | 6 | 30 | 8 | none |

The base build's cells were listed exactly by a temporary probe running `meeting` as `select`
does (`data/65/case-before/probe-cells.txt`); its plan files (summary and 45 areas) differ
from the recorded ones, so the case fails on it.

## 2.3 The fix

`select` passes the excluded countries to `meeting` as Natural Earth gives them (each feature
repaired only when invalid), no longer through `planar::union`; `bare` merges them inside each
cell's box under the non-zero rule, at the scale of the box, where coordinates the land and a
country share stay equal and cancel. `Cells::covers` needs no disjoint polygons (its centre
inside one polygon and no edge in the open box). Recorded with `CITYBAKE_RECORD=1`,
`CITYBAKE_CASE=plan-exclusions`.

| check | result |
|---|---|
| `plan-exclusions` recorded: `testdata/expected/plan-exclusions.json` | summary + 8 area files; the plan made by hand with the fixed baker has the same SHA-256 for all 9 |
| `CITYBAKE_CASE=plan-exclusions,world-forward,world-reverse,world-joint,outline-line,outline-sliver` | exit 0, 6 cases pass, no other expected file changed |

## 3.1 The plans

Made with the fixed `target\release\citybake.exe` by `data/65/plans-3.1.ps1` (the release
check's script, paths changed to 65) into `data/65/world/plans/`, release 2026-11-18.0,
`data/64/world-recorded.toml`; footers from the release check's cache copied into
`data/65/world/source-footers/` (961 hits, 0 footer bytes read over the network). Compared
with `data/64/cmp-plans.mjs` against the kept plans (`data/world-trial/world/plans/` for the
boxes, `data/world/plans/` for japan and world): `data/65/cmp-plans-boxes.txt`,
`data/65/cmp-plans-world.txt`.

| plan | cells kept → new | tiles kept → new | tiles vanished / appeared | pieces kept → new |
|---|---|---|---|---|
| svalbard | 6 → 6 | 75 → 75 | 0 / 0 | 1 → 1 |
| dateline | 4 → 4 | 240 → 240 | 0 / 0 | 3 → 3 |
| boston-c2, -c4, -c8s1, -stop | 6 → 6 | 255 → 255 | 0 / 0 | 4 → 1 |
| japan (`--country JPN`) | 1 082 → 1 082 | 45 436 → 45 436 | 0 / 0 | 9 → 9 |
| world (default rule) | 269 025 → 269 025 | 9 622 086 → 9 622 086 | 0 / 0 | 399 → 399 |

The release check's remade world plan had 275 667 cells and 9 715 547 tiles (93 543 tiles
appeared, 82 vanished); with the fix the world plan's tiles are the same set as the plan made
with GEOS, so no cell differs and none needs explaining. The Boston pieces differ by the
settings only: the kept trial plans were made with `download_gb = 0.9` (4 pieces of 1.11 to
1.53 GB), the recorded settings say 15 (1 piece of 1.60 GB); the release check saw the same.

No cell of excluded land alone: the cells the release check found wrongly kept (the two rows
at the pole, the coast of Syria) are gone with every tile they added; for the kept cells that
meet the excluded countries, `bare` now compares with 0 the land less the countries with no
coordinate moved, which is exactly 0 on every probed cell of ATA or SYR land alone (2.1). The
kept cells at the prime meridian (the five probed of −0.50…0.00, −71.75…−71.50, `bare`
8.1e-11 to 6.1e-9 deg² with the fix) hold parts of the 25 m² triangle of `ne_10m_land` that no
country holds, so their land is not in an excluded country alone; the plan made with GEOS kept
them too.

Time of the default plan: 37 s (run log; reading the outlines, 961 cached footers, cells,
tiles, pieces); the release check's run with the merged mask took 41 s.

## 4.1 Documents

`docs/world.md`, "The plan", Cells: how a cell is left out (an excluded country covers its
widened box, or the land in it less the excluded countries has no area), that the countries
enter as the outline gives them and why they are not merged, and the case `plan-exclusions`.
The measured figures of the world's plan stand: the plan's cells and tiles are the same.

## 5.1 Checks

| check | exit | time |
|---|---|---|
| `cargo fmt --check` | 0 | 1 s |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 4 s |
| `cargo test --workspace --locked --release` | 0 (1 ignored: `acquire::tests::public_release`, network, as before) | 68 s |

## 5.2 Not tested

- A world run (`citybake world run`) of any remade plan: only plans were made.
- The world panel's land mask (`citybake-dev mask`): its cause is not shared (it takes the
  excluded countries as read, without a union, under its own rule), so it was not run.
- Linux: postponed by the project's rules.
- Plans other than the eight the release check remade (`japan-bridges`, `japan-deleted`,
  `boston-redo`, `seam-c1` are chosen by tile files only, which the fix does not touch).
- A plan with `--box` that meets an excluded country on real data (none of the kept box plans
  does); the synthetic case covers the default rule only.
- The Node tests and the reader's tests: nothing they cover changed.
