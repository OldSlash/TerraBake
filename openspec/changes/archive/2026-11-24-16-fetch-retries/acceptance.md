# Acceptance: 16 fetch retries

Measured on 2026-11-24 on the owner's Windows 11 machine, branch `change/16-fetch-retries`
(from `main` at `262df56`), release `2026-11-18.0`.

## Checks (task 5.1)

| Check | Result |
|---|---|
| `ruff format --check` | exit 0, 221 files already formatted |
| `ruff check` | exit 0 |
| `pyright` | exit 0, 0 errors |
| `pytest` | exit 0, 551 passed |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 94 passed |

The new tests in `tests/test_fetch.py` cover the scenarios of the delta: "Defaults",
"Bad setting" (eight wrong values, each named), "Client retries", "Drop at one type",
"Drop that lasts", "Not a network error" (a missing file, and `ACCESS_DENIED`), "Retries
changed without code", "Retries in the manifest", the catalogue read after a timeout and
a catalogue 404 that is not retried. The drops are made by a filesystem that raises the
text pyarrow 26 gave on 2026-11-24 (`AWS Error NETWORK_CONNECTION during GetObject
operation`); pyarrow passes it through its reader threads unchanged.

## Fetch from the bucket (task 5.2)

Kamikōchi fetched again with `citybake fetch kamikochi --force` from the bucket: 97 s, no
retries, the manifest lists `run.retries: []` and the default settings.

Against the raw files of 2026-11-23, eight of the ten data files have the same SHA-256.
The two others, `building_part` and `land_use`, hold 0 rows for Kamikōchi and differ only
in their Parquet schema: their columns are `required` in the old files and `optional` in
the new ones, same names and types. The old files came from one run of all five areas, the
new one from a run of Kamikōchi alone; an empty result takes its nullability from what
else the run read.

To tell that apart from this change, Kamikōchi was fetched alone twice more into
temporary folders, once with the code of `main` and once with this branch: all ten data
files have the same SHA-256. This change does not alter what the fetch writes.

The raw files of 2026-11-23 were put back afterwards, so the bakes stay on the same input.

## Decisions taken while applying

- `--settings` given on the command line must name an existing file; only the default
  `fetch.toml` may be missing (then the defaults hold). A mistyped path should not
  silently fall back.
- A timeout of 0 means no limit of our own for the catalogue too, as it means the S3
  client's own for the bucket.
- For the catalogue, an HTTP 429 or 5xx counts as a network error, any other HTTP status
  (a 404) does not; `TimeoutError` and `ConnectionError` count wherever they come from.
- The seconds of a type in the manifest include the pauses of its retries.

## Not tested

- A real network drop: one cannot be made on purpose; the drops are simulated.
- Drops longer than the retries cover with the defaults (about 130 s of pauses on top of
  the client's own retries).
- The S3 client's timeouts set to values other than 0 against the real bucket.
- Linux.
