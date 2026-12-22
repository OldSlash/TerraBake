# Spec Delta

## MODIFIED Requirements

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
