# native-map-jobs Specification

## Purpose

Allow game and command-line clients to bake local extracts and read the results without blocking a game loop.

## Requirements

### Requirement: Native bake
The library SHALL provide a native path from raw extracts and settings to city and terrain tiles and joined files, preserving the existing format, source credits and optional graph and identifiers.

#### Scenario: A game requests a road graph
- **WHEN** a client bakes with the graph enabled and IDs requested
- **THEN** independent readers can find the nodes and associate each row with its ID

#### Scenario: Bad input
- **WHEN** a required raw file fails integrity checks
- **THEN** the job fails before publishing a replacement set

### Requirement: Background interface
The DLL SHALL expose a versioned C interface for submitting work, polling, cancellation, obtaining results and errors, and releasing jobs without requiring Python.

#### Scenario: Load a tile
- **WHEN** a client submits a read and polls until completion
- **THEN** the client can obtain the validated map data until it releases the handle

#### Scenario: Cancel work
- **WHEN** cancellation is observed before publication
- **THEN** the job ends as cancelled and the previous output remains available

#### Scenario: Unknown job
- **WHEN** a client polls a released job
- **THEN** the API returns an invalid handle status

### Requirement: Comparison
The project SHALL provide repeatable paired measurements and distinguish performance from fidelity.

#### Scenario: Compare a bake
- **WHEN** both engines process the same extract
- **THEN** the comparison reports time, memory, and differences in decoded output

### Requirement: Validated inputs for native joins
Native joins SHALL reject an invalid ID header, mismatched sidecar keys or counts, unsupported tool versions and point tiles that disagree with their set settings or release before publishing.

#### Scenario: Swapped keys
- **WHEN** consecutive rows of a layer in either companion table are exchanged
- **THEN** the join fails and any previous result remains intact

#### Scenario: Different point release
- **WHEN** the point set declares another release than its tiles
- **THEN** joining fails even if the tiles agree with each other

### Requirement: Validated native loads
Native loads SHALL check required coordinate and format metadata, schema, size limits and stored group ranges before returning map data. A full load SHALL verify every stored group checksum. A selective city read SHALL verify every selected group before decoding and identify its verification scope. It SHALL NOT claim that omitted payloads passed verification.

#### Scenario: Impostor
- **WHEN** a Parquet file has a map tag but lacks required columns or metadata
- **THEN** the job fails even if it has no groups

#### Scenario: Corruption in one layer
- **WHEN** a buildings payload is damaged but the directory and a requested segment layer are valid
- **THEN** reading only segments succeeds with only selected groups verified, while a buildings read and a full load fail with a group diagnostic

#### Scenario: Invalid unselected range
- **WHEN** an omitted group has an invalid range in the directory
- **THEN** a selective read fails before exposing data

### Requirement: Network cancellation
Native jobs SHALL observe cancellation during network response and body waits and free the writer slot without requiring the remote peer to finish responding.

#### Scenario: Stalled listing
- **WHEN** a client cancels a pending listing before publication
- **THEN** the job ends as cancelled and another write can start while the server still waits

### Requirement: Standalone reader completion notification
The reader DLL SHALL support optional callback submission in the C interface and preserve the original polling functions, status values and result layout. Each accepted callback job SHALL issue exactly one notification, counted from submission through release, with the caller token and the published terminal status. Rejected submissions SHALL produce no notification.

#### Scenario: Early completion
- **WHEN** a reader job finishes before its submission returns
- **THEN** the caller can observe its notification and retrieve its complete result using the returned handle

#### Scenario: Error and cancellation
- **WHEN** a worker fails or observes cancellation
- **THEN** the notification carries the corresponding terminal state and release waits for the callback to finish

#### Scenario: Existing native caller
- **WHEN** a native application submits a job through tbr_start
- **THEN** it can poll, copy the result and release the job as before

### Requirement: Unity task completion
The C# adapter SHALL call the standalone reader DLL directly and provide typed asynchronous reads without periodic polling, spinning or blocking the Unity thread on worker completion. It SHALL retain callback state through completion, prevent inline user continuations on the native callback and release jobs on success, error and cancellation.

#### Scenario: Unity consumes a tile
- **WHEN** a caller awaits a selected read from a path, supplied bytes or a pinned snapshot
- **THEN** the resulting managed tile retains its selected geometry and requested optional fields after native release

#### Scenario: Cancellation and recovery
- **WHEN** the caller cancels a pending read or a read fails
- **THEN** the task reports cancellation or failure without a partial tile and subsequent reads can use the released capacity

### Requirement: Selective city access
The reader SHALL accept a local path or supplied bytes and an explicit city layer selection. Its logical reads SHALL be limited to file framing, metadata and selected group ranges, without decoding skipped layers. Results SHALL equal the corresponding full decode in file order. A known absent base layer SHALL yield an empty result. Invalid selectors SHALL fail.

#### Scenario: Read only roads and rail
- **WHEN** the same mixed tile is opened by path and by memory for segments only
- **THEN** both results match the full segment rows and a trace at the byte source contains no requests for building payloads

#### Scenario: Empty city
- **WHEN** a reader requests a known layer in a valid empty tile
- **THEN** it returns the coordinate metadata and an empty typed layer

### Requirement: Reader distribution independent of baking
A game SHALL be able to decode prepared tiles offline using a standalone reader package without the baker, DuckDB, GEOS, C++ writer libraries, Python, web panel or a service. The full toolkit SHALL retain its established commands and managed byte-load behaviour.

#### Scenario: Clean reader installation
- **WHEN** a C# test host receives only the reader distribution and representative tile files
- **THEN** it reads typed layers without finding any baker binaries or starting a network service

#### Scenario: Legacy load
- **WHEN** an existing managed client loads a valid tile using the full toolkit
- **THEN** it still receives the original file bytes after full verification

### Requirement: Typed managed results
The Unity-compatible C# API SHALL return typed metadata, integer coordinates, part offsets and roles, layer attributes and available graph or optional data asynchronously. Applications SHALL need no Parquet parser. Completed results SHALL remain usable after the job is released. Failure and cancellation SHALL release native resources without exposing partial arrays.

#### Scenario: Building with courtyard and road crossing
- **WHEN** the managed test host reads a polygon with a hole and a cut road with spans
- **THEN** its arrays preserve the reference units, vertices, ring boundaries, roles, road identifiers where present and spans even after the job is released

#### Scenario: Cancellation and recovery
- **WHEN** reads repeatedly fail or are cancelled and the same client then reads a valid tile
- **THEN** no partial result escapes, outstanding handles return to their initial count and the valid read succeeds

### Requirement: Native reader refuses what the format's readers refuse

The native reader and the native load SHALL refuse every city file the format's readers
refuse, with an error naming what is wrong: part roles, a first vertex away from the
feature's origin, layers out of order or repeated, graph columns and node numbers, line
piece columns, the tile header, cut anchors and rows without a ground anchor. A selective
read SHALL apply the checks of the header and of the layers it returns.

#### Scenario: Damaged files of the repository

- **WHEN** each file of `testdata/damaged` is read in full by the native reader
- **THEN** it fails for every file the JavaScript reader fails for, with an error naming
  what is wrong, and reads every file the JavaScript reader reads

#### Scenario: One cut end too few

- **WHEN** a tile has four cut ends that need an anchor, its `cut_anchors` holds nine
  integers, and its segments are read
- **THEN** the read fails with an error naming `cut_anchors`

#### Scenario: Role the layer does not allow

- **WHEN** a building row holds a part of role 2 and the buildings are read
- **THEN** the read fails with an error naming the part roles, although the stored group's
  checksum matches

### Requirement: Native reader reads what the format's readers read

The native reader, dump and statistics SHALL read every city file the format's readers
read: rows of a layer code they do not know are skipped by a typed read and named
`layer<code>` in the dump, and a layer is read without the columns it does not need.

#### Scenario: Golden files of the repository

- **WHEN** each city file of `testdata/golden` is dumped by the native baker
- **THEN** the dump equals the golden dump beside the file, also for the file holding
  layer code 99 and the one whose segment rows have no height columns

### Requirement: Header facts in the reader's result

On request the reader's result SHALL end with the file's cut anchors, its rows without a
ground anchor and its header as UTF-8 JSON, and the C# adapter SHALL give them as lists of
integers and as text. Without the request the result SHALL have the layout it had, and the
interface's version SHALL stay as it is.

#### Scenario: Deck cut at a border

- **WHEN** a tile with one cut end that needs an anchor, the anchor 42000, 3000, 2939, and
  the listed row 7 is read with the request
- **THEN** the managed tile's cut anchors are 42000, 3000 and 2939, and its rows without a
  ground anchor hold 7

#### Scenario: Credit of the file

- **WHEN** a tile is read with the request
- **THEN** the header text holds the file's `attribution`, `license` and `tile` as the
  file's header does

#### Scenario: Existing caller

- **WHEN** a caller reads the same tile without the request
- **THEN** the result has the bytes the reader gave for it before this requirement

### Requirement: Reads pending when the script domain is unloaded

The C# adapter SHALL, before the application domain that holds it is unloaded, cancel every
read it has pending, wait until each has reached a terminal state, and release it, so that
the reader calls no managed code after the unload.

#### Scenario: Domain unloaded during a read

- **WHEN** a host unloads the application domain holding the adapter while three reads are
  pending
- **THEN** the unload ends without a fault, the reader holds no job of that domain, and a
  read started from a new domain succeeds

### Requirement: Commands that write nothing run beside a writer

The native job interface SHALL count as a writer only a command that writes map files or
fetches. `load`, `dump`, `stats` and `inspect` SHALL run while a writer runs, within the
limit on running jobs.

#### Scenario: Statistics during a bake

- **WHEN** a bake is running through the library and a caller starts `stats` on another file
- **THEN** the second job starts at once and ends ready while the bake still runs

#### Scenario: Two writers

- **WHEN** a bake is running and a caller starts a second bake
- **THEN** the second is refused, as before

### Requirement: Native reader reads signed line columns and empty groups

The native reader SHALL read a city file whose `line_key` or `piece_start_dm` column is
stored as signed integers of the same width, and one holding a row group of 0 rows, and
SHALL give for them the dump committed beside the fixture.

#### Scenario: Line key stored signed

- **WHEN** a tile whose `line_key` column is a signed 64-bit integer is dumped by the native
  baker
- **THEN** the dump equals `testdata/reader/signed_lines.dump`

#### Scenario: Group of no rows

- **WHEN** a city file holds a row group of 0 rows among its groups
- **THEN** the native and JavaScript readers read it, and their dumps equal
  `testdata/reader/empty_group.dump`

### Requirement: Geometry without GEOS

The native baker SHALL compute its geometry without GEOS: its package SHALL hold no GEOS
library file, and the baker SHALL load no library file for geometry.

#### Scenario: Staged package

- **WHEN** the native package is staged
- **THEN** it holds no `geos*.dll`, and the baker bakes, joins and plans the test suite's
  cases from it

#### Scenario: Libraries loaded

- **WHEN** the baker bakes a case of the test suite
- **THEN** the only library file it loads from beside the executable is DuckDB's

### Requirement: Parquet written by the baker's own code

The baker SHALL write every Parquet file it makes (city files, terrain files, source tables,
optional fields) with code built into it, loading no library file for it, with the encoding
and compression the file formats state. The decoded content of a file SHALL not depend on
which writer wrote it.

#### Scenario: No Parquet library in the package

- **WHEN** the native package is staged
- **THEN** it holds no `arrow.dll` and no `parquet.dll`

#### Scenario: Committed dumps hold

- **WHEN** the committed fixtures of `testdata/` are written again
- **THEN** the canonical dump of every city and terrain file differs from the committed dump
  only in the byte range and checksum of each row group that its header records

### Requirement: No separately installed runtime

Every program and library in the baker's, the reader's and the desktop packages SHALL load
only library files that are in the same package or part of Windows, so that a package runs on
Windows x64 with nothing else installed; the desktop client's WebView2 Runtime is the one
exception, named in its requirements.

#### Scenario: Imports of the staged files

- **WHEN** `dumpbin /dependents` reads every `.exe` and `.dll` of a staged package
- **THEN** every library it names is in that package or part of Windows

### Requirement: Native libraries from their publishers

Every native library the build fetches SHALL come from its publisher's own release, never
from a package of Python's or another language's package index.

#### Scenario: What the install fetches

- **WHEN** `tools/get-native-deps.ps1` runs into an empty `.tools/`
- **THEN** every address it fetches is a publisher's own release or source repository
  (DuckDB's, and those of the licence texts DuckDB's code cites), and none is a package index
