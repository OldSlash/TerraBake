# Rust bake audit

Reviewed commit `65f6db9` on Windows x64, 13 December 2026. This review records
the behavior of that release. See the [follow-up tests and measurements](native-rust-fixes.md)
for the status of each finding after the changes.

**Release assessment.** Keep Python as a reference. The native join can silently
produce incorrect identifiers. An accepted integer spelling of a distance also
breaks byte equality. Both need regression tests before switching the default
baker. The 2,101 matching outputs in the [earlier comparison](native-byte-parity.md)
remain valid for those inputs.

## Confirmed findings

### 1. High — joining can attach the wrong ID to a feature

[Sidecar reader](../../native/join.rs#L7) · Python checks: the ID check of the earlier Python join, since removed

On a copy of the Kamikochi graph set I swapped two consecutive rows of the
same layer with distinct IDs in `tiles/-1_-1.ids.tsv`. Python rejected the
order. Rust exited 0. The joined map kept its original SHA-256 while the ID
table changed. The unmodified control matched in both engines.

The Rust reader skips the TSV header and index, and joins by physical row.
A separate test swapped the first two records of a source table. Python
rejected it. Rust also accepted this table because it reads the dataset
columns without validating `(layer, index)`. That test demonstrated acceptance
of a damaged table. It did not demonstrate a change in the final credits.

Use one expected sequence of layer codes and zero-based indices from the
decoded rows. Validate the TSV header, field count, layer, index and total
count, and check both key columns of every source batch. Reject a mismatch
before publishing. Test that an existing joined map and ID file survive a
failed join unchanged.

### 2. High — a valid settings file breaks byte equality

[Settings validation](../../native/lib.rs#L198) · [Header construction](../../native/pipeline.rs#L4) · Reference: the settings check of the earlier Python baker, since removed

I used the controlled `demo` fetch, four tiles, IDs enabled, and changed only
`format.block_m` in a copy of the shipped configuration. Both engines accepted
all four cases. Counts exclude run diagnostics.

| Settings | Equal files | Different files |
|---|---:|---:|
| Shipped settings | 14 | 0 |
| `block_m = 2000` | 8 | 6 |
| `zstd_level = 1` | 14 | 0 |
| `chunk = 1` | 14 | 0 |

Python converts distances to floats. Rust clones the original JSON number
from the TOML input, so the two headers contain `2000.0` and `2000`.
The four city files, set descriptor and notice differed. All four tiles had
identical page bytes, row-group descriptors and CRCs. Their footers differed.

Normalize numeric types once when parsing settings. Start with typed format
and tile settings and use them for computation, metadata, notices and reuse
checks. Preserve true integer fields such as the compression level. Test
both spellings against both engines, including a joined output.

### 3. High — resume treats a broken tile as complete

[Completion predicate](../../native/world.rs#L546) · [Reuse and cleanup](../../native/world.rs#L626)

On the two-tile local world fixture, a clean resume reported two complete
tiles and zero baked. On independent copies, I moved a source sidecar
aside in one case and flipped one byte at offset 25 of a nonempty city tile
in the other. The missing source file was never restored. The native loader rejected it with a checksum mismatch. The world
runner still reported both tiles complete and zero baked.

The predicate compares footer fields. It does not read group bytes or check
the source file. A run can reach raw cleanup after this check. The test used
`--keep-raw` and did not delete any original data. The current world spec
defines completion by header identity. Stronger integrity checks would
extend that contract.

Check mandatory companions before skipping work. Verify stored group CRCs
before raw cleanup or record trustworthy content digests during publication
and check them on recovery. Measure the cost on a large warm resume. Keep independent
regression cases for missing sources and damaged pages.

### 4. Medium — join accepts a set from a different release

[Join metadata](../../native/join.rs#L249) · Reference: the release check of the earlier Python join, since removed

Changing only `set.json`'s city release to `2099-01-01.0` made Python refuse
the join. Rust returned success. The first tile becomes the reference for
its peers, so an internally consistent group can contradict its descriptor.
For a point set, check each tile against the descriptor and the supported
tool version. Keep grid handling separate because one grid may span releases.

### 5. Medium — the DLL can report success for a non-map

[Load entry point](../../native/lib.rs#L336) · [Envelope checks](../../native/codec.rs#L236)

A 367-byte Parquet file with one unrelated integer column, no row groups
and only `format`, `format_version` and `row_groups` in the city metadata
passed both the CLI and DLL load operations. The DLL returned READY and the
original bytes. The Python reader rejected the missing coordinate system.

Validate required city or terrain metadata and schema before returning READY.
Use the existing Parquet metadata reader. Keep legitimate empty tiles in
the positive fixtures. The CRC check does catch a damaged stored group.

### 6. Medium — cancellation can hold the single writer slot

[Network requests](../../native/web.rs#L169) · [Job registry](../../native/ffi.rs#L46) · [Panel stop](../../native/panel/jobs.rs#L139)

A controlled local HTTP server held the response to a listing request.
After cancellation the job was still RUNNING at 1.25 seconds. A second write
was refused. Once the server returned an empty listing the first job ended
FAILED with a missing-files error. It never reported CANCELLED.

The default S3 request limit is zero. The client disables its overall timeout,
uses a blocking request and buffers the body. The cancellation flag is checked
between attempts. Panel stop also waits on the token from the request thread.
This test measured a bounded delay, not an indefinite hang.

Give requests a bounded cancellation path, check cancellation after each
blocking operation, and avoid waiting inside the panel's HTTP handler.
Define which result wins when a network error races a cancellation. A
successful publish must remain distinguishable from a cancelled write.

### 7. Medium — a cache hit can hide a missing raw file

[Fetch reuse](../../native/acquire.rs#L425) · [Bake verification](../../native/raw.rs#L44)

After moving `building.parquet` aside in a copy of the controlled raw fetch,
`fetch` returned success and left the file missing. The next bake failed
during integrity verification. Check the required manifest entries and files
before a cache hit. When a cache is incomplete, repair it in staging or
return an actionable error. Keep full SHA-256 verification before baking.

## Memory and throughput

* **Measured result ownership.** I loaded the same 6,137,893-byte Tokyo join
  through the DLL, kept each completed job, then released all handles. The
  Windows working set belongs to the whole test host. The increase tracks
  the retained data. This run gives no evidence of a continuing leak.

  | Retained handles | 0, warm | 1 | 4 | 16 | 32 | After release |
  |---|---:|---:|---:|---:|---:|---:|
  | Working set, MiB | 46.64 | 52.52 | 70.50 | 140.85 | 234.53 | 47.16 |

  A client can hold 32 results regardless of their sizes. Keep the managed
  wrapper's release in `finally`. Consider an optional byte budget alongside
  the handle count for game hosts. Account for the managed result copy too.
* **Calculated terrain cost.** [Terrain join](../../native/terrain/join.rs)
  allocates a full rectangle. The target compiler measured 8 bytes for
  `(i32, i8)` and 1 for `bool`. At the 100-million-point limit, the sample
  and presence arrays alone occupy 900,000,000 bytes (858.3 MiB). This is a
  layout calculation, not a peak-memory measurement. Separate contiguous
  heights and source IDs with a presence bitmap would use about 488.8 MiB
  at that size. Test sparse outlines and holes before changing ownership.
* **Profile before changing.** [Terrain sampling](../../native/terrain/sample.rs)
  evicts the entire 32-entry cache on the next miss. Count decodes on a route
  that revisits adjacent tiles before introducing incremental eviction.
  [Writer finish](../../native/arrow_writer.rs#L56) copies a finished Arrow
  buffer. [Report accounting](../../native/report.rs#L58) inspects a file
  just encoded, and [seam updates](../../native/codec.rs#L413) reload files.
  Measure allocation peaks and I/O per phase. Keep the independent integrity
  check and SHA-256 tests when experimenting with buffer ownership.

## Readability

The additional Clippy review reported 24 functions over its 100-line
threshold, five above cognitive complexity 25 and one redundant `Result`.
These are triage signals. The normal project lint configuration passed.
I would refactor in this order, keeping file hashes and failure behavior in
the tests at each step.

1. [Raw row handling](../../native/raw.rs#L257) scored 62 for complexity.
   Move each layer's conversion into a named function. Keep filtering,
   conversion and accounting separate so a dropped row has a visible reason.
2. [Network parsing](../../native/network.rs#L78) scored 45. Split road
   classification, spans and node references into functions with named input
   fields. Remove the infallible result wrapper only after checking callers.
3. [Bake orchestration](../../native/pipeline.rs#L284) spans 255 Clippy
   lines. Separate preparation, chunk processing, seam reconciliation and
   publication. Keep cancellation and the final publish step visible together.
4. [Reporting](../../native/report.rs#L341) builds one estimate in a
   444-character line. Use a small serializable struct for known fields,
   including units, and leave dynamic maps for dataset and layer names.
   Normalize settings at the same boundary to prevent finding 2.

## Verification and limits

The release suite passed 15 Rust tests with one live catalogue test ignored.
Rustfmt, normal Clippy with warnings denied, the packaged ABI test and
strict OpenSpec validation passed. The ABI test checked 100 loads with four
concurrent jobs. The additional probes used disposable copies of local
fixtures. No public service was needed. The review did not rerun a full
planet bake, a Unity player or the entire Python and Node test suites.

The [earlier comparison](native-byte-parity.md) also identified 22 diagnostic
reports whose normalized fields differ. These remain a separate compatibility
gap. These results describe the baseline before the corrections.
