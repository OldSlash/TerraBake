# Design

## Context

See proposal.md for why. Change 01 left an installable project with the `citybake`
command and pinned `duckdb` 2.0.1 and `pyarrow` 26.0.1. Overture publishes each release
as GeoParquet files on a public S3 bucket, one folder per theme and type, and keeps only
the last few releases online. The release files have no `theme` or `type` column; the
geometry is WKB bytes. The documented facts this change checks are listed in `AGENTS.md`
under "Facts that are easy to get wrong".

## Goals / Non-Goals

**Goals:**
- Raw files for five areas from one release, each with a manifest that proves what it is.
- Every documented fact that a later change relies on either confirmed or corrected.
- A fetch that can be tested without the network.

**Non-Goals:**
- Any transformation of the data beyond the column additions named in the spec.
- Caching or resuming a partly finished fetch.

## Decisions

### Remote read with pyarrow, per-area files with DuckDB

Planned: DuckDB through its Python package for the whole fetch. Applied: the remote read
of each type is done with pyarrow, and DuckDB writes each area's file from a local work
file with the SQL in `src/citybake_cli/sql/` (loaded with `importlib.resources`), so the
same SQL runs in tests and in the command. No separate DuckDB program and no shell script.

Measured while applying, on Kamikōchi's six row groups of segments, all columns: DuckDB
over the network 413 s, with its `prefetch_all_parquet_files` setting 138 s (270 MiB
read); pyarrow 21 s. DuckDB reads the same 386 rows from a local file in under a second,
so the cost is DuckDB's many small remote requests for the deeply nested columns
(`access_restrictions`, `speed_limits`, `prohibited_transitions`, `destinations`), not
decoding. The plan's own fallback, Overture's `overturemaps` tool, reads with pyarrow
too; pyarrow is already a dependency of the command line, so nothing is added.
The spatial extension is not needed: `ST_AsWKB` and the `GEOMETRY` type are in DuckDB's
core (checked with DuckDB 2.0.1).

### One remote read per type for all areas

For each type, pyarrow opens the type's files as one dataset, reads the footers in
parallel, and fetches only the row groups whose `bbox` statistics overlap at least one of
the run's boxes, the boxes joined by `OR`. Measured: segments, five areas, 57 of 16 384
row groups. (DuckDB, by contrast, skips no row group under such an `OR`: water, 4352 of
4352 row groups and 1.0 GiB read; one scan per box joined by `UNION ALL` was its
workaround.) The stored plan of each type lists the row groups fetched per file.

### The current release from the catalogue

`https://stac.overturemaps.org/catalog.json`, field `latest`, read with `urllib` from the
standard library. The bucket path is built from that id. An option `--source` points the
fetch at a local folder of the same layout; the tests use it with small fixture files.

### Anonymous S3

pyarrow's S3 filesystem with `anonymous=True` and region `us-west-2`: requests go out
unsigned and no credentials are looked up. The fetch also removes `AWS_ACCESS_KEY_ID`,
`AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` from its own process environment. The
first real fetch ran with fake values of the first two set in the shell.

### Atomic output

The fetch writes into `data/raw/<area>/.<release>.partial/` and renames it to
`<release>/` after the manifest is written. On any error the partial folder is removed.

### Inspection as SQL plus a little Python

Counting is SQL over the local files. The range-measure check needs geodesic lengths:
it takes a sample of up to 2000 segments with connectors, computes the geodesic fraction
of each connector's position with `geographiclib` and the planar fraction on the
longitude and latitude, and compares both with the stated fraction.
Alternative: trusting the documentation, rejected; the bake cuts spans on this measure.

### The report

`docs/reports/M0-data.md` is written by hand from the five `inspection.json` files: one
table per topic with a column per area, then the list of facts from `AGENTS.md`, each
marked confirmed or corrected with the number that shows it, then the decisions the
owner is asked to take: the area boxes, the forest source, whether single trees become a
layer. It states facts in its own words and links only to files in git.

## Risks / Trade-offs

- [The fetch is slow on this connection; reading PyPI was slow during planning] → the
  run prints progress per type and records time and bytes; it can run in the background.
- [The schema of the current release differs from the documentation] → that is what
  the change is for; the inspection queries fail loudly on a missing column, and the
  report records the correction.
- [The catalogue's latest release changes between two runs] → each run reads it once
  and the manifest records it; the owner's rule is to take the current release.
- [Unsigned S3 access does not work as read in the source] → fallback named above.
