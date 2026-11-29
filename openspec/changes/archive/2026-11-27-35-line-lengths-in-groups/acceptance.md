# Acceptance: 35 line lengths in groups

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/35-line-lengths-in-groups` from `lean-bake` at
`e2dd785` (the merge of change 34), the raw fetches of release `2026-11-18.0` already on the
machine, the shipped `bake.toml`, `--ids`, without `--trace-memory`, one process for the
timed bakes, the machine otherwise idle.

## Branch and reference (tasks 1.1, 1.2)

`change/35-line-lengths-in-groups` was made from `lean-bake` after change 34's merge; `git
log -1` showed `e2dd785`, and `git status` listed only this OpenSpec change. The sets of the
five test areas and Kobe in `data/baked/`, baked by the code at that tip, were copied to
`data/baked-before/35-line-lengths-in-groups/`. Tokyo and Kobe were then baked twice each
with `citybake bake --ids` (Kobe with `--areas-dir data/areas-extra`); both sets equal the
copy (`tools/compare_bakes.py`: "equal").

## Rewrite (tasks 2.1, 2.2)

`src/citybake/heights.py`: `cumulative_many(coords, offsets)` and `positions_many(given,
given_offsets, coords, offsets, index)` as design decisions 1 and 2 say; `set_heights` takes
the moving lines' running lengths from one `cumulative_many` over the chunk's lines, gives
the positions of every line after its loop with one `positions_many`, and the clearance
check takes the written lines' running lengths from one `cumulative_many` (`_height_along`
takes the slice). `positions` is gone; `cumulative` stays for `insert_points`, the hump
placement and the ramp profiles of the lines that get new vertices.

`tests/test_heights.py`: `cumulative_many` gives the bits of `cumulative` on 333 random lines
of 1 to 5 000 vertices, off any grid, on five seeds, and one running sum over all lines minus
each line's start does not (so the test tells the two apart); `positions_many` gives the bits
of the per-line positions of before this change (kept in the test) on the same lines with up
to three vertices inserted per line by `insert_points`; a line whose first written vertex is
not a given one is refused. `pytest tests/test_heights.py tests/test_segments.py`: 130 passed.

## Measurement (task 3.1)

Whole bakes, `total_seconds` and the `heights` step of the report, and the process's peak
resident memory, two runs each:

| Area | Before s | heights s | Peak GB | After s | heights s | Peak GB |
|---|---|---|---|---|---|---|
| Tokyo | 39.01, 39.09 | 12.18, 12.29 | 1.25, 1.26 | 35.32, 35.18 | 8.69, 8.63 | 1.23, 1.27 |
| Kobe | 11.11, 10.76 | 3.14, 3.08 | 0.60, 0.60 | 9.72, 9.67 | 2.04, 2.04 | 0.61, 0.59 |

The heights step is 29 % shorter in Tokyo (12.23 to 8.66 s, the means) and 34 % in Kobe
(3.11 to 2.04 s); the whole bake 10 % (39.05 to 35.25 s) and 11 % (10.93 to 9.70 s). The
time saved (3.6 and 1.1 s) is close to what change 33 bounded for `positions` and
`cumulative` (about 4.0 and 1.2 s). The peak memory is unchanged within the runs' spread.

## Comparison (task 3.2)

After the timed bakes, `citybake bake --ids --workers 8 bangkok boston kamikochi osaka`.
`tools/compare_bakes.py` against `data/baked-before/35-line-lengths-in-groups/`: "equal" for
Bangkok, Boston, Kamikōchi, Osaka, Tokyo and Kobe (every tile, side file, id file, index and
notice; the reports without their run figures).

## Docs (task 4.1)

`docs/ARCHITECTURE.md`: change 33's decision row (the height rules' lengths stay one call per
line) is replaced by this change's. It names no file outside git.

## Checks (tasks 5.1, 5.2)

The five checks of `AGENTS.md` on this branch, after the bakes above, with `data/baked/` as
they left it: `ruff format --check` exit 0 (432 files already formatted), `ruff check` exit
0, `pyright` exit 0 (0 errors), `pytest` exit 0 (2 788 passed in 887 s, the conformance and
seam checks on the baked sets included), `node --test "viewer/**/*.test.mjs"` exit 0 (310
passed). `openspec validate 35-line-lengths-in-groups --strict --no-interactive`: valid.

## Grid mode (checked after the merge)

On 2026-11-27, on `lean-bake` at `93b8fed` (this change's merge), on the same machine. The
grid strips in `data/baked/grid/` (strip 135: the Osaka and Kobe test shapes; strip 139: the
Tokyo one; 1 km tiles, no ids) had been baked on 2026-11-26 by the code before change 29, so
they are a reference for changes 29 to 35 at once. They were moved to
`data/baked-before/35-line-lengths-in-groups/grid/` and baked again with
`citybake bake --all --settings data/grid-test/bake-grid.toml --areas-dir data/grid-test/areas`
(12.8 s for the three areas). `tools/compare_bakes.py` against the moved strips: "equal"
(every tile, side file, index and notice of both strips; the reports without their run
figures).

`pytest tests/test_seams.py tests/test_conformance.py -k "grid or same_tiles_from_two_areas"`:
31 passed in 102 s. This covers the borders and the buildings counted once on `grid/135` and
`grid/139`, the two readers on each of their 19 city tiles (9 and 10) and on the golden grid file, and a
grid diamond against its larger grid area on the six areas.

## Not tested (task 5.3)

- Linux, and any machine other than this one: the times are this machine's, two runs each.
- Grid mode in a joined file, and grid strips of the 100 × 100 km Bangkok area: neither is
  baked; the strips compared are the three test shapes above.
- The 100 × 100 km Bangkok area: not baked again.
- Terrain files: the change does not touch them.
- The joined files: not joined again; the tiles they are joined from did not change.
