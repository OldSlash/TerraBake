# Proposal

## Why

`46-native-bake-fixes` changed the staging of every native command, the world resume, the
terrain and the reader's checks. The native suites that start the packaged executable or
library were not run after it: they need a staged package, and run against
`target/release/` they stop before their first check, because the process does not find its
library files (measured: `native/tests/snapshots.py` and `abi.py`, with the build of 46 as
with the build before it).

Problems the change solves:

- `native/tests/snapshots.py`, `abi.py`, `panel.py` and `workflows.py` have not run on the
  code of 46. They cover publication, the C interface, the panel service and a fetch against
  a controlled server, all of which 46 touched.
- `native/tests/GameReaderSmoke.cs` ran without its companion and snapshot parts, and the
  header facts 46 added were never asked for through a snapshot read.
- `native/tests/leftovers.py` kills a fetch, a world run, a terrain fetch, a bake and a
  publication. A terrain bake, a join, a base map fetch and a publication killed during its
  final renames were not killed, and the suite was not run again after it was reformatted.
- The baker's package was not staged after 46; only the reader's was.

## What Changes

- The baker's and the reader's packages are staged from the release build.
- Every native suite runs on them, and its result is recorded.
- The missing kill cases and the header facts through a snapshot read get their cases.
- What fails is fixed: in the suite where it checks a behaviour 46 changed on purpose (the
  tile index, the markers, the staging names), in the code otherwise.

No requirement changes: the suites check requirements that exist.

Out of scope: a built Unity player, the public bucket and elevation services, Linux, and any
new behaviour.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

- `native/tests/*.py` and `native/tests/*.cs`; native code only where a suite finds a fault.
- Staged packages under `dist/` (ignored), nothing else written outside `data/`.
