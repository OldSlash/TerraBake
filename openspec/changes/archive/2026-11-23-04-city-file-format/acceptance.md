# Acceptance: 04 city file format

Run on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14),
on the branch `change/04-city-file-format`, made from `change/03-format-measurement`.

## The owner's acceptance of the spec (task 2.2)

**Not obtained.** The owner asked for the ten changes to be applied without questions.
The layout of the chosen form (Parquet with our schema, chosen by the fixed rule of
change 03) was added to the spec in task 2.1 and validated strictly by OpenSpec; the code
was then written on it. Task 2.2 stays open until the owner has read the spec.

## Checks (task 8.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | all files formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 160 passed |
| `node --test "viewer/**/*.test.mjs"` | 0 | 11 passed |

`node --test viewer/`, as the plan wrote it, does not run on Node 24.14: Node takes the
folder for a file (`MODULE_NOT_FOUND`). The quoted glob is used instead, in the spec, the
tasks of this and the later changes, and `AGENTS.md`.

## Golden files and both readers (task 8.2)

| Golden file | Made by | Python dump = hand-written | JavaScript dump = hand-written |
|---|---|---|---|
| `handmade.city.parquet` (1 547 bytes) | assembled byte by byte from the spec in `tests/handmade_parquet.py`, without pyarrow or the writer | yes | yes |
| `full.city.parquet` (9 265 bytes) | the writer | yes | yes |

The conformance test compares both readers' dumps byte for byte on every golden file;
`data/baked/` holds no city file yet. A test fails if the writer's bytes for the golden
city change.

## Damaged variants (task 8.2)

| Variant | Python | JavaScript |
|---|---|---|
| Each golden file cut at every byte (1 547 + 9 265 cuts) | all `CityFileError` | all `CityFileError` |
| One changed byte at the start, middle and end of each row group | all `CityFileError` naming that row group | the same |
| Header row count 4 000 000 000 | `CityFileError` before reading | not built for JS |
| Header of 2 MiB | `CityFileError` before parsing | not built for JS |
| Format version 1 | `CityFileError` | not built for JS |
| Part sizes that do not add up | `CityFileError` naming the row group | not built for JS |
| Seeded random damage (20 seeds × 40 cases; JS 10 seeds × 40 per file) | value or `CityFileError` | value or `CityFileError` |
| Arbitrary bytes (250 Python, 200 JavaScript) | all `CityFileError` | all `CityFileError` |

Found by fuzzing while applying, and fixed:

- **pyarrow 26 aborted the Python process** (not an exception) on damaged footers: a
  changed byte in a column's `path_in_schema`, and in a column chunk's size statistics.
  The reader now parses the footer itself, checks it, and gives pyarrow a rebuilt footer
  with the checked fields only. After the fix: 41 seeds × 400 footer-heavy damaged files,
  each seed in its own process, no abort and no other exception.
- **hyparquet did not finish** on a schema with a negative child count, and left column
  reads pending when one column failed. The viewer's reader now checks the raw footer
  first and reads one column at a time. After the fix: 6 000 footer-heavy damaged files,
  no hang, no stray exception, no unhandled promise rejection.

## Departures from the plan

- `hyparquet-compressors` and `hysnappy` were not copied: the city file uses zstd only,
  and `hyparquet-compressors` imports its dependencies by bare name, which Node cannot
  resolve without a package manager. `fzstd` is called directly. hyparquet's `node.js`
  (file access through Node) was left out of the copy.
- The reader and the spec were written by the same author in one session; the
  JavaScript reader was written from the spec text and shares no code with the Python
  packages, but it was not written by someone who had never seen the Python reader.

## Not tested (task 8.3)

- Linux.
- Reading in a browser (change 06 does).
- Files larger than the golden files; the baked areas come in change 05.
- Files written by another Parquet writer with other encodings than PLAIN.
- Deliberately crafted files with valid checksums: the row group CRC-32s detect damage,
  not attacks.
