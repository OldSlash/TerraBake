# Design

## Context

- `Args::workers` (`native/lib.rs`) defaults to 1, and to 4 for `publish`. `write_grid`
  (`native/pipeline.rs`) takes that many chunks at once and encodes their tiles on a pool of
  the same size. `world run` hands its value on to the bake and to the fetch of each piece.
- `header_settings` and `report_settings` pick the settings they write key by key, so a new
  section reaches neither a tile nor `set.json` nor a report unless it is added there.
- The report and the panel's check compute the estimate from the same four constants.
- In both `fetch` and `bake` no code prints the warning (checked with a bake of Osaka: standard
  error stays empty).

## Goals / Non-Goals

**Goals:**

- The usual bake uses the machine without a flag, and the owner sets how much.
- One estimate that is near the truth on the test areas.

**Non-Goals:**

- An estimate for another machine.

## Decisions

### The default is 4, in `bake.toml`

On the four areas measured, four workers take 35 to 45 % of the time of one. Eight take 4.53 s
on Tokyo against 5.18 s, because an area of 10 × 10 km has only four chunks. Four is also what
`publish` uses.

The order is `--workers`, then `[run] workers`, then 4. A value from the file or the built-in 4
is lowered to the number of processors the system reports; a value from the flag is taken as
given, 1 to 64. The setting belongs to `bake` and to the bakes of `world run`. The fetch inside
a world run takes the flag's value or 1, as before: its sort runs under a fixed memory limit,
and more threads there were not measured.

Alternative rejected: every processor by default. Each chunk in work holds about 144 MB on
Osaka, so 24 workers would need over 3 GB on a large area.

### The estimate

Fitted on Osaka, measured with `--trace-memory`:

- Osaka's segments alone take 5.84 s for 484 km² of chunk tiles widened by the margin (four
  chunks of 11 × 11 km); the rest takes 12.55 − 5.84 = 6.71 s for 100 km².
  Seconds with one worker: **0.0671 per km² of tiles + 0.0121 per km² of widened tiles**.
- With W workers and C chunks, W' = min(W, C): **time × (0.18 + 0.82 / W')**.
- The peak grows from 264 MB with one worker to 695 MB with four, about 144 MB a chunk over a
  base of 120 MB. The segments alone peak at 180 MB, so 60 MB of a chunk are its network:
  **per chunk 3.36 MB per km² of tiles + 0.50 MB per km² of widened tiles**, and for the
  process **120 MB + W' × the largest chunk**.

| Area, workers | Estimate | Measured |
|---|---|---|
| Osaka, 1 / 2 / 4 | 12.6 / 7.4 / 4.8 s; 264 / 409 / 698 MB | 12.55 / 7.71 / 4.55 s; 264 / 397 / 695 MB |
| Tokyo, 1 / 2 / 4 | the same | 13.41 / 7.92 / 5.18 s; 319 / 503 / 716 MB |
| Bangkok, 4 | the same | 3.45 s; 506 MB |
| Boston, 4 | the same | 3.79 s; 581 MB |

Each figure is one run, so the estimate is a guide and says so. The base does not grow with the
number of chunks in this formula; no area with more than four chunks was measured for it. The
task list measures Bangkok 100 × 100 km once to see how far it is off.

The constants and the formula go into one function that the report, the panel's check and the
commands call. The report keeps its keys and adds the workers and the peak of the process.

### The warning printed by the commands

`fetch` and `bake` print the line before the first request and before the first raw row. The
panel shows the same text from the same function. `world run` bakes many pieces and prints none.

## Risks / Trade-offs

- [More memory for everyone who gives no flag] → the warning names the peak, and
  `[run] workers = 1` gives the old behaviour.
- [Recorded reports change] → only the estimate's fields; the difference is checked before the
  recordings are replaced.
