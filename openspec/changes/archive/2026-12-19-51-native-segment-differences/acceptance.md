# Acceptance

Machine: the owner's Windows 11 workstation. Native release build of the change branch; the
"today" runs use a copy of the base build (`8cf5dd3`). Cases: `native/tests/offline.py`,
one synthetic area of 4 x 4 tiles of 1 km at Tokyo's anchor, shipped settings.

## 2.1 The seven cases today (base build)

| Case | Difference of the proposal | Today | Kept |
|---|---|---|---|
| `light_deck` | light lines (`light_deck_thickness_m` = `deck_thickness_m` = 1.5) | differs: tile bytes; footbridge heights already equal (`0 0 65 65 75 65 65 0 0` dm in both); the bytes differ by a knee at 987 vs 988 units (98.75 m, a tie) | yes (3.1, and the knee for 3.3) |
| `low_bridge_zero` | `[heights]` of 0 | differs: native stops, `invalid height setting low_bridge_m`; reference bakes | yes (3.1) |
| `two_parts` | segment of several parts | differs: native writes `s-two`, NOTICE and tiles differ | yes (3.2) |
| `three_numbers` | stretch `[0, 0.5, 1]` | differs: tile bytes | yes (3.2) |
| `links` | `is_link` with an unknown subclass, and with an empty stretch | differs: tile bytes | yes (3.2) |
| `long_hump` | hump on a 5 km deck, vertices off whole units | equal; the hump is there (top 75 dm in both) | the hump part dropped; the knee part of 3.3 is kept by `light_deck` |
| `small_loop` | closed service road 2 m across, tolerance 1 m | equal; both write `s-loop` | dropped (3.4) |

## 3.1–3.3 The cases after the change

| Case | Criterion | Result |
|---|---|---|
| `light_deck` | footbridge heights equal, files equal | `0 0 65 65 75 65 65 0 0` dm in both; files equal |
| `low_bridge_zero` | both bake with `low_bridge_m = 0` | both exit 0; files equal |
| `two_parts` | no row for the segment of two lines, files equal | both hold `s-one` only; files equal |
| `three_numbers` | files equal | equal |
| `links` | files equal | equal |
| `long_hump` | hump and knee vertices equal | equal; top 75 dm in both |
| `small_loop` | same row | both hold `s-loop`; files equal |

3.3, vertices moved in the five test areas by the rounding of knees and humps: 0 in point
mode and 0 in grid mode (every city tile equals 46's, see 4.1).

3.4 is dropped: the loop case does not differ today.

## 4.1 The five test areas, native, against 46's bakes

| Mode | Steps | Compared with | Differences |
|---|---|---|---|
| point | `bake` of the five areas (`bake.toml`, `--ids`), `bake-terrain`, `join kamikochi` | `data/46/after/rs-point` | 10, all `report.json` / `terrain.report.json`; every tile, ids, sources, notice, set.json and kamikochi's joined files equal |
| grid | `bake` (`data/46/settings/bake-grid.toml`), `bake-terrain` | `data/46/after/rs-grid` | 6, all reports; every other file equal |

The grid `bake-terrain` stops at Boston (the terrain fetch in `data/raw/boston` does not reach
the grid's tiles), as it did in 49; the terrain files it writes equal 46's.

## 4.2 Checks

| Check | Exit |
|---|---|
| `cargo fmt --check` | 0 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 |
| `cargo test --locked --release` | 0 |
| `cargo build --locked --release` | 0 |
| `ruff format --check` | 0 |
| `ruff check` | 0 |
| `pyright` | 0 |

pytest not run: `src/` and `tests/` are unchanged.

## 4.3 Not tested

- The Linux run (postponed for every change).
- The viewer: the change alters no drawn file of the test areas.
