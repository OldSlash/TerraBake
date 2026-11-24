# Proposal: 16 fetch retries

## Why

A short drop of the connection to Overture's public bucket stops the whole fetch and throws
away every type already read. It happened twice in two days on this machine: at type
`building` of a fetch on 2026-11-24 (after 34 s, `AWS Error NETWORK_CONNECTION during
GetObject operation`) and at type `water` of the fetch of the five areas on 2026-11-23.
Both times the same command run again passed. The S3 client already retries each request
up to three times by default, which did not cover these drops. A user of the tool should
not have to run the fetch again by hand, and should be able to change how hard the fetch
tries without changing code.

Problems this solves:

- A network drop of a few seconds to a minute or two fails the fetch.
- A failure late in a fetch loses the types already read.
- How often and how long the fetch retries cannot be changed without editing code.

## What Changes

- The S3 client retries each request more times before it gives up.
- When reading one type fails with a network error, the fetch waits and reads that type
  again, a number of times with growing pauses; the types already read stay. Any other
  error stops the fetch at once, as now.
- The read of the release catalogue is retried the same way.
- Every number of this is a setting in a new file `fetch.toml` at the repository root,
  read by `citybake fetch` (another file with `--settings`): the client's attempts per
  request, the retries of a type and of the catalogue, the pauses before the retries, and
  the timeouts of the catalogue read and of the S3 client. Every key has a default, so a
  missing file or key means the default; a wrong value stops the fetch before any network
  access. Defaults: 10 attempts per request, 3 retries after 10, 30 and 90 s, the catalogue
  read 60 s (as now), the S3 client's own timeouts (as now).
- Every retry is logged, and the manifest of the fetch lists the retries and the settings
  used.

Out of scope: resuming a fetch that has stopped (a new run starts from the first type, as
now); retries in the bake, which reads only local files; which errors count as network
errors (a fixed list in the code); the 50 km guard on area boxes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `overture-fetch`: short network drops are retried, the retries are set in `fetch.toml`,
  and the manifest lists the retries and the settings.

## Impact

- Code: `src/citybake_cli/fetch.py` (the S3 client's settings, the retry around the read of
  each type, the manifest), `src/citybake_cli/overture.py` (the catalogue read),
  `src/citybake_cli/commands.py` (the `--settings` option of `fetch`), a reader of the
  settings with its checks.
- New tracked file: `fetch.toml` with the defaults and a comment per key.
- Tests: `tests/test_fetch.py`, with a filesystem that fails a given number of times.
- Docs: the fetch and configuration sections of `docs/ARCHITECTURE.md`.
- A fetch that meets no network error writes the same data files as now; its manifest
  gains the list of retries (empty) and the settings.
