# Design

## Context

See proposal.md for why. Read in the code on 2026-11-24: the fetch opens one
`pyarrow.fs.S3FileSystem` (anonymous, the bucket's region) and reads the types one after
another; each type is one call that lists the type's files, reads their footers and then
the row groups that overlap the boxes (`read_type` in `src/citybake_cli/fetch.py`). Any
`OSError`, Arrow or DuckDB error anywhere in the run removes the partial folders and stops
with `fetch failed at type <name>: <error>`. The catalogue is read once with `urllib`,
60 s timeout, no retry. The fetch has no settings file; the bake reads `bake.toml` through
`--settings`, and its settings go into every city file's header.

Read in pyarrow 26.0.1 on this machine: `S3FileSystem` takes `retry_strategy`, by default
`AwsStandardS3RetryStrategy(max_attempts=3)`, plus `connect_timeout` and
`request_timeout` (default `None`: the AWS SDK's own). A request that still fails raises
`OSError` whose text holds the AWS error name, as seen: `AWS Error NETWORK_CONNECTION
during GetObject operation: Encountered network error when sending http request`.

## Goals / Non-Goals

**Goals:**
- A drop of up to about two minutes does not fail a fetch with the defaults.
- Every number of the retries can be changed in a file, without code.
- A fetch without drops writes the same data files as before.

**Non-Goals:**
- Resuming a stopped fetch from the type it stopped at.
- Telling a lasting outage from a wrong address: both end in the same error after the
  retries.

## Decisions

### Two layers: the S3 client, then the type

The S3 client's own retries cover a single failed request and back off for seconds; both
drops seen outlasted three attempts. Raising them to 10 attempts by default (the AWS
standard strategy backs off up to 20 s between attempts) covers more of a drop at no cost
when nothing fails. A drop longer than that fails a request inside a type's read, which
runs many requests (footers in parallel, then row groups), so the fetch retries the whole
type: simple, and a type is at most about a minute of reading (480 MiB of buildings in
61 s for the 78 km box on 2026-11-24). Alternative: retrying each request with our own
wrapper of the filesystem, which duplicates what the client already does and reaches into
pyarrow's threads.

### The settings in `fetch.toml`, not in `bake.toml`

The retries are settings of the fetch, a step with its own command, and `bake.toml` holds
what goes into every city file's header; mixing them would write network settings into
map files. A file of its own beside `bake.toml`, read by `citybake fetch` with
`--settings fetch.toml` as the default, follows the bake's pattern. The library of the bake
(`citybake`) does not change: the fetch lives in the command line package. Every key has a
default in the code, so a missing file or key works (tests, a checkout without the file);
the file in the repository lists every key with its default and a comment. The settings
used go into the manifest, as the bake's go into the city file.

Keys, all optional:

```toml
[retries]
client_attempts = 10        # attempts per request by the S3 client, at least 1
type_retries = 3            # reads of a type again after a network error, 0 or more
catalog_retries = 3         # reads of the release catalogue again, 0 or more
pauses_s = [10, 30, 90]     # pause before retry 1, 2, 3...; the last one repeats

[timeouts]
catalog_s = 60              # the catalogue read
s3_connect_s = 0            # 0: the S3 client's own
s3_request_s = 0            # 0: the S3 client's own
```

Checks: integers where counts are meant, numbers of 0 or more for pauses and timeouts, a
non-empty list of pauses when there are retries, no unknown key or table; a failed check
stops the fetch before any network access with a message that names the key. Read with
`tomllib`, as `bake.toml` is.

### Default pauses of 10, 30 and 90 s

Three retries after 10 s, 30 s and 90 s add up to 130 s of waiting, on top of the client's
own retries. An estimate, not measured: both drops seen were over before a person ran the
command again, under a minute later. Settings, so that a slower or flakier link can wait
longer. Tests pass a sleep function that records the pauses instead of sleeping.

### What counts as a network error

An `OSError` whose text holds one of the AWS error names of a transient failure:
`NETWORK_CONNECTION`, `REQUEST_TIMEOUT`, `SLOW_DOWN`, `SERVICE_UNAVAILABLE`, `THROTTLING`,
`INTERNAL_FAILURE`, or the text of a socket timeout or reset (`timed out`, `Connection
reset`). Everything else (a missing file, a bad schema, access denied, a DuckDB error)
stops at once. Matching the text is what pyarrow offers: it raises a plain `OSError` with
the AWS name in its message, no error code. For the catalogue, `urllib`'s `URLError` and
socket timeouts count. The list stays in the code: it describes the libraries, not a
choice a user makes.

### The retry around one type

The read of a type and the writing of its files per area happen in one step; a retry
repeats the read only, since nothing is written for a type before its read returns. The
types already done keep their files in the partial folders. The manifest's `run` gets
`retries`: a list of `{type, attempt, error, pause_seconds}`, and the manifest gets
`settings`: the retry settings used.

### Tests without a network

A `pyarrow.fs.PyFileSystem` around the local filesystem that raises the same `OSError`
text the first N times a file of a chosen type is opened, put in place of the real
filesystem by monkeypatching `filesystem_and_root`. The existing tests already fetch from a
local copy of the bucket's layout.

## Risks / Trade-offs

- [A wrong release id or a missing type also waits through the retries if it shows as a
  network error] → only the transient AWS names count; a missing file is `NOT_FOUND` or a
  local error and stops at once.
- [A fetch that will fail takes up to two minutes longer to say so with the defaults] →
  accepted; the log says each retry as it happens, and the pauses are settings.
- [The error text of a future pyarrow release may differ] → the test pins the text pyarrow
  26 gives; a change of version is the owner's decision and runs the tests.
