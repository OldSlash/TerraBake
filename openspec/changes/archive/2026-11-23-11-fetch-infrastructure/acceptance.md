# Acceptance: 11 fetch infrastructure

Applied on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14).

## A. Checks

| Check | Result |
|---|---|
| `ruff format --check` | 197 files already formatted |
| `ruff check` | all checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 393 passed |
| `node --test "viewer/**/*.test.mjs"` | 65 passed |

New tests: the fetch writes ten types and a manifest of ten; segment files carry eight
JSON copies, including `connectors` and `access_restrictions`, and they parse back; land
use files carry a copy of `source_tags`; the inspection counts barriers with lengths and
heights, a wall 2 m from a moat as along it and one 6 m away as not, parking and bridge
outlines, land use tagged as a castle, one-way roads (a backward restriction for bicycles
only is not one-way), and indoor and covered flags by subtype.

## B. The fetch and the inspection

`citybake fetch --all --force`: the first attempt failed at type `water` with a network
error from the bucket and left the existing raw folders as they were; the second run
succeeded. Release **2026-11-18.0** (unchanged), ten types per area, 187 s and 1.75 GiB in
all; `infrastructure` 9.6 s and 106 MiB. Rows of the new type: Bangkok 22 364, Tokyo
70 769, Osaka 60 880, Kamikōchi 159, Boston 56 473. Every other type kept its row count.

`citybake inspect --all` wrote the new sections (`infrastructure`, and the queries
`infrastructure_subtype_class`, `road_one_way_by_class`, `segment_indoor_covered`) for all
five areas. The numbers are in section 11 of `docs/reports/M0-data.md`.

Found beyond the plan: Bangkok has 3 112 walls (363 km inside the box, mostly compound
walls) and two land use areas tagged as castles (a palace garden and a royal residence
area); the wall layer of change 14 will be much larger there than in Tokyo.

## C. Bake and pictures

The release did not change, so all five areas were baked again and each city file's
SHA-256 equals the one before the fetch:

| Area | SHA-256 |
|---|---|
| Bangkok | `119920e66ddbc2f48d6517a525cb5aa7e71130308a2cee81f902a0bce6187c25` |
| Tokyo | `c029e3188e42adf59a9f87d4db7143632ab2736654bb1837fb146ec57decd31e` |
| Osaka | `c2e16dbf539cc645fe45ed6acee9450ebedc1f3fd51fb6ba39913d90282bf756` |
| Kamikōchi | `b1906d37f2b6e9d363270b818e8e811c6b2dae1faa19bd05f9c7c7dbc7b24b0d` |
| Boston | `cc9f7d53a7b0c6d93e08e9e7b9dd2cb4c1f7dd6d094cdd8e600180f24425cfe2` |

Identical files draw identical pictures; no screenshots were taken (task 5.2 applies only
when the release changes).

## D. Not tested

- Linux.
- Infrastructure classes that no planned change uses (fences, hedges, poles, crossings and
  the rest) beyond their counts.
- Whether the ids of infrastructure features are stable between releases.
- Which side of a retaining wall is higher (the direction of its line).
- A fetch with a release other than 2026-11-18.0.

## Notes

- The changes 11 to 15 are applied one after another without commits (no commit was asked
  for); each change's branch starts from the same commit as `main`, and the work of the
  earlier changes stays in the working tree for the later ones.
