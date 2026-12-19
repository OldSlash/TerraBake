# Spec Delta

## ADDED Requirements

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
leftover of that name before it stages again. It SHALL stop, naming what is being written,
when another process holds the lock.

#### Scenario: Process killed during a fetch

- **WHEN** a native fetch of an area is killed while it writes and is then run again to its
  end
- **THEN** `data/raw/<area>/` holds the release folder and no file or folder of the killed
  run

#### Scenario: Two at once

- **WHEN** a second native fetch of an area starts while the first still writes
- **THEN** the second stops naming the area, and the first finishes with the bytes it
  would have written alone

### Requirement: Ground anchors in native terrain work

The native terrain bake, city bake and terrain join SHALL treat ground anchors as the
reference does: an anchor's points taken from the strip's terrain tile that holds them
where the fetch does not cover them, terrain tiles of other areas brought up to date,
terrain tiles brought up to date by a city bake, and the joined file's anchors sampled
from the fetch where no tile holds them.

#### Scenario: Anchor in another area's tile

- **WHEN** an anchor of a grid tile lies in a tile of the strip that another area baked
  with its terrain, past this area's fetch, and the terrain is baked natively
- **THEN** the terrain tile has the bytes of the reference's, its anchor holding the four
  points of the other area's terrain tile

#### Scenario: City baked again beside terrain

- **WHEN** an area is baked with its terrain into a strip, and the city alone of a
  neighbouring area is then baked natively
- **THEN** every terrain tile of the strip has the bytes it has after the same bakes by the
  reference

#### Scenario: Joined file after the tiles are gone

- **WHEN** an area is baked with `[output] join = true` and `keep_tiles = false`, and its
  terrain is baked and joined natively
- **THEN** the joined terrain file has the bytes of the reference's, its anchors sampled
  from the fetch

## MODIFIED Requirements

### Requirement: Verified native world resume
Native world jobs SHALL check tile identity, stored group checksums and required source companions of every tile of a piece before marking the piece, before skipping a tile of a piece that has no marker, and before cleaning up raw input. They SHALL skip a marked piece and check it again only on request, as the world bake's resume rule says.

#### Scenario: Missing companion or damaged page
- **WHEN** a previously finished tile of a piece without a marker lacks its sources or has a corrupted stored group
- **THEN** the job rebuilds that tile or fails without removing the required raw input

#### Scenario: Marked piece
- **WHEN** a world job is started again on a plan whose first piece has its marker
- **THEN** it reads no tile of that piece, and with the recheck option it reads them all
