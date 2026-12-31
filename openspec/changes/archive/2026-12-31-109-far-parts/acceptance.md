# Acceptance

Measured on the owner's machine, release build, base `fb50511`. Good was said before: Hong Kong bakes, the
new tests pass, every map without a far part over it keeps its bytes.

- 1.1 The branch comes from `fb50511`, the tip of `main`.
- 2.1, 2.2 Tests: `a_part_on_the_other_side_of_the_globe_is_left_out` (`native/raw/tests.rs`) and
  `projection_sample` (`native/tests.rs`).
- 2.3 Lines: in the raw files of the 37 fetched areas no line of several parts is wider than 1°; the widest
  line, a cable of one part, spans 70° of longitude. Nothing changed for lines.
- 3.1 `an error on a helper ends the bake with its message` (`native/tests/browser.test.mjs`); with the host
  as it was the run ends with "a helper called environ_sizes_get".

## The towns

The five features of the fetched areas whose parts lie all round the globe, projected from each of the
238 033 towns of GeoNames that lies in their boxes:

| | Before | After |
|---|---|---|
| Towns whose bake stops | 7 652 (318.7 million people, 6.9 %) | 0 |
| Towns that bake with a far part within 5 km of their centre or over it | 1 067 (19.3 million people) | 0 |

The second line is by calculation; none of those towns was baked. A map of one of them changes when it is
baked again.

## Hong Kong

4 × 4 km, release 2026-12-16.0, `bake --ids` and `join --ids`. Before: the native program stops too. After:
the native program, `terrabake.wasm`, and `terrabake-threads.wasm` with 1 and with 4 workers bake it; all 53
files but the reports have the same bytes.

## The bytes of other maps

`terrabake-dev compare` of the maps by the program of `main` and by this one, reports included: equal.

- Point sets with ids: Bangkok, Boston, Kamikōchi, Osaka and Tokyo, also joined; Kobe, the centres of
  London and Amsterdam.
- Grid strips: Tokyo, Osaka and Kobe.

## Checks

`cargo fmt --check`, clippy, `cargo test --workspace` and the Node tests of the native program and the
browser build: exit 0.

## Not tested

A page in a real browser (the modules ran under Node); terrain bakes with the changed projection; a real
map of a town that had a far part over it; pictures, for no map compared changed.
