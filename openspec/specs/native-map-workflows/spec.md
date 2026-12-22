# native-map-workflows Specification

## Purpose

Let operators and game clients acquire source data, plan and resume large bakes, inspect files and use the local map panel with a standalone native installation.

## Requirements

### Requirement: Native acquisition and inspection
The native distribution SHALL fetch releases, elevation tiles and base maps, inspect raw data, dump files and report sizes without invoking Python.

#### Scenario: Fetch and verify
- **WHEN** an operator fetches an area and bakes the result
- **THEN** manifests and credits describe the sources, complete inputs can be reused, and independent readers can verify the output

### Requirement: Native world execution
The native implementation SHALL plan tiles from geographic selections, estimate the downloads, guard storage, execute bounded steps and resume a plan.

#### Scenario: Interrupted run
- **WHEN** an operator resumes after a completed step
- **THEN** matching published tiles are reused and pending work continues from the plan

### Requirement: Native panel and managed workflows
The native distribution SHALL provide the existing panel HTTP operations and expose map jobs through the asynchronous library without a Python runtime.

#### Scenario: Standalone operation
- **WHEN** a caller starts a workflow in the staged distribution
- **THEN** the server or managed client can observe completion or failure and read the generated map

### Requirement: Verified native world resume
Native world jobs SHALL check tile identity, stored group checksums and required source companions of every tile of a piece before marking the piece, before skipping a tile of a piece that has no marker, and before cleaning up raw input. They SHALL skip a marked piece and check it again only on request, as the world bake's resume rule says.

#### Scenario: Missing companion or damaged page
- **WHEN** a previously finished tile of a piece without a marker lacks its sources or has a corrupted stored group
- **THEN** the job rebuilds that tile or fails without removing the required raw input

#### Scenario: Marked piece
- **WHEN** a world job is started again on a plan whose first piece has its marker
- **THEN** it reads no tile of that piece, and with the recheck option it reads them all

### Requirement: Verified native fetch reuse
Native fetch SHALL verify required manifest entries and raw files before reporting a cache hit.

#### Scenario: Interrupted cache
- **WHEN** a declared raw file is absent
- **THEN** fetch repairs the cache or returns an actionable failure

### Requirement: Native world selection
The native panel SHALL return bounded visible tiles in the world's strip coordinates with published coverage from the output directory. It SHALL reject malformed, duplicate, oversized or incompatible selections and require explicit permission to replace existing tiles.

#### Scenario: Existing grid
- **WHEN** an operator requests coverage after restarting the server
- **THEN** published city squares in the requested viewport appear even without a run record

#### Scenario: Invalid or stale request
- **WHEN** a user submits an invalid address or an unconfirmed replacement
- **THEN** the service rejects it before queuing work

### Requirement: Observable selected bake
A selection SHALL run through the serialized native queue, use the chosen source and bake settings, expose the tile being baked, and publish selected city tiles incrementally. Completed work SHALL remain accessible after cancellation or failure.

#### Scenario: Sparse selection
- **WHEN** a user paints separated squares in a small region
- **THEN** the run records the requested addresses and bakes those squares, leaving the intervening ones unbaked

### Requirement: Regional and planetary jobs
The native panel SHALL accept compact edited world selections beyond the local tile limit, expand them into strip tiles in bounded pieces, respect additions and exclusions, and publish incremental progress. It SHALL protect existing outputs and separate incompatible tile sizes. A job SHALL support cancellation and continuing from verified work.

#### Scenario: Interrupted large selection
- **WHEN** a broad selection is stopped after a piece was published and then resumed
- **THEN** verified output survives, remaining selected tiles can be baked and the erased area stays excluded

#### Scenario: Other edge
- **WHEN** an operator chooses a different edge with the default output location
- **THEN** the job uses a compatible separate grid and keeps the other size available

### Requirement: Native requests bounded in time

A native request to the bucket, the catalogue, the base map or an elevation provider SHALL
have a limit on connecting and a limit on waiting for data. A setting of 0 SHALL mean the
baker's own limit, never no limit. A request that passes a limit SHALL count as a failed
attempt, SHALL be retried as the retry settings say, and SHALL be recorded with the
retries.

#### Scenario: Peer that stops answering

- **WHEN** a server accepts a range request and then sends no byte, and the fetch runs with
  the shipped `fetch.toml`
- **THEN** each attempt ends at the baker's limit on waiting for data, the manifest's
  retries record the attempts, and the fetch ends with an error naming the type instead of
  waiting on

#### Scenario: Long download

- **WHEN** a row group of 200 MB arrives steadily over more time than the limit on waiting
  for data
- **THEN** the request is not cut, because data kept arriving

### Requirement: Leftovers of a stopped native run removed

A native fetch, terrain fetch, bake, world run or publication SHALL stage under a name
fixed by what it stages, held by a lock for as long as it works, and SHALL remove a
leftover of that name before it stages again; a fetch SHALL take over the finished types of
its leftover as "Broken fetch continued" of `overture-fetch` says and SHALL remove the rest
of it. It SHALL stop, naming what is being written, when another process holds the lock.

#### Scenario: Process killed during a fetch

- **WHEN** a native fetch of an area is killed while it writes and is then run again to its
  end
- **THEN** `data/raw/<area>/` holds the release folder, with the types the killed run had
  finished, and no partial folder, record or lock file of the killed run

#### Scenario: Two at once

- **WHEN** a second native fetch of an area starts while the first still writes
- **THEN** the second stops naming the area, and the first finishes with the bytes it
  would have written alone

### Requirement: Ground anchors in native terrain work

The terrain bake, city bake and terrain join SHALL treat ground anchors so: an anchor whose
points the fetch does not cover takes its four points from the strip's terrain tile that
holds them; a terrain bake brings the strip's terrain tiles of other areas up to date,
rewriting their headers only; a city bake brings the strip's terrain tiles beside the city
tiles it wrote up to date; and a joined file samples from the fetch the anchors no tile
holds.

#### Scenario: Anchor in another area's tile

- **WHEN** an anchor of a grid tile lies in a tile of the strip that another area baked
  with its terrain, past this area's fetch, and the terrain is baked
- **THEN** the terrain tile's anchor holds the four points of the other area's terrain tile

#### Scenario: City baked again beside terrain

- **WHEN** an area is baked with its terrain into a strip, and the city alone of a
  neighbouring area is then baked
- **THEN** every terrain tile of the strip holds the anchors of the city tiles now beside it,
  and its points are unchanged

#### Scenario: Joined file after the tiles are gone

- **WHEN** an area is baked with `[output] join = true` and `keep_tiles = false`, and its
  terrain is baked and joined
- **THEN** the joined terrain file's anchors are sampled from the fetch
