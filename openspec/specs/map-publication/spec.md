# map-publication Specification

## Purpose

Provide game clients with complete, independently identifiable local releases of prepared tiles that remain usable across subsequent publications.

## Requirements

### Requirement: Pin a compatible dataset
An offline publication SHALL accept an explicit area or plan and a new dataset ID. Its manifest SHALL identify the dataset, source release, grid, units, format compatibility, effective settings, available options and credit files. A reader SHALL open the selected ID, reject unsupported required capabilities and tolerate unknown optional capabilities.

#### Scenario: Old client with newer optional data
- **WHEN** a client pins a release containing an unfamiliar optional attribute alongside supported base layers
- **THEN** it can read the supported data and retains the same dataset identity

#### Scenario: Unsupported required capability
- **WHEN** a pinned release requires an unsupported format or mandatory capability
- **THEN** opening it fails with a compatibility error before returning tile data

### Requirement: Validate the complete snapshot
Publication SHALL require every selected tile, consistent source release, grid and settings, valid checksums for all stored groups, matching requested companions, notices and matching internal same-strip seams. It SHALL exclude stale disabled data. Working grids may still mix releases. The existing set descriptor SHALL remain free of tile inventories.

#### Scenario: Damaged data outside a requested layer
- **WHEN** a selected tile has a corrupt building group even though the last selective read requested roads only
- **THEN** publication fails and identifies the damaged tile and group

#### Scenario: Unfinished selection
- **WHEN** a selection includes a missing tile, an inconsistent release, an unmatched internal border or a missing required companion
- **THEN** publication reports the failing selection and no incomplete release becomes available

### Requirement: Immutable release visibility
A completed dataset SHALL appear only after successful validation. A published ID SHALL be immutable. Failure, cancellation or publication of another ID SHALL leave existing snapshots readable with their original contents. Opening standalone legacy city files SHALL remain supported.

#### Scenario: Retry after a failed publication
- **WHEN** publishing a new ID stops during staging and is retried successfully
- **THEN** the new ID is visible only after success and an old pinned ID still returns its original files by hash

#### Scenario: Repeated ID
- **WHEN** the publisher is given an already published ID
- **THEN** it refuses the operation without changing that release

### Requirement: Verify tile identity on pinned reads

A pinned reader SHALL verify the requested address, grid, units, projection, release and applicable city settings against the originally pinned manifest on every read. A mismatch SHALL fail before returning any feature or companion value. Loose reads SHALL keep their existing behavior.

#### Scenario: Swapped tile
- **WHEN** a valid file from another address or point origin replaces a published tile
- **THEN** full, selected and metadata-only reads reject it

#### Scenario: Grid read
- **WHEN** a selected file belongs to a different strip, release or settings
- **THEN** the request fails even when its checksums pass

#### Scenario: Pinned manifest
- **WHEN** a session opens a snapshot and the on-disk manifest changes
- **THEN** the session keeps its original identity and valid selective reads still succeed

### Requirement: Validate source attribution during publication

The publisher SHALL reject missing, unrelated or inconsistent working credits, verify each staged tile against its source table, and deliver the selected datasets and release with the selected Places credits. Failure SHALL leave old snapshots intact and the requested ID available.

#### Scenario: Foreign point notice
- **WHEN** the working notice belongs to another area in the same release or includes incorrect source counts
- **THEN** publication fails before publishing the new ID

#### Scenario: Grid subset
- **WHEN** the working grid includes other releases or datasets
- **THEN** the selected release and its contributing datasets appear in the snapshot notice

#### Scenario: Mismatched source table
- **WHEN** the staged sources disagree with the embedded credit
- **THEN** the job identifies the affected tile and fails

### Requirement: Reuse a pinned snapshot for selective reads

The reader SHALL reuse the parsed manifest for handle-based requests and reject a mismatched identity before decoding city row groups by default. An explicit opt-out MAY skip only the tile identity comparison. A closed handle SHALL reject new work while accepted jobs retain their snapshot.

#### Scenario: Close during a read
- **WHEN** a client closes the snapshot after a job was accepted
- **THEN** the job can finish and release its own result and a further submission fails

#### Scenario: Early rejection
- **WHEN** a tile has a different address and a corrupt payload
- **THEN** a checked read reports the identity mismatch before decoding payload bytes

#### Scenario: Trusted input
- **WHEN** a caller explicitly disables the identity comparison
- **THEN** a valid swapped tile may be read and a corrupt selected payload still fails

### Requirement: Stream staged credits with an explicit verification policy

Publication SHALL count staged sources in the source scan without storing source lists on individual city rows and SHALL verify attribution by default. A per-publication opt-out MAY bypass detailed source attribution and notice comparisons for trusted data. It SHALL retain source structure checks and deliver the required notice and selected Places credits.

#### Scenario: First listed source differs from primary
- **WHEN** the first_dataset column identifies a later listed source
- **THEN** the named primary receives the primary count and all named sources receive the occurrence count

#### Scenario: Trusted local publication
- **WHEN** the caller explicitly disables detailed credit verification
- **THEN** publication still validates source keys, requires a notice for the release and restricts grid credits to the selection

#### Scenario: Default publication
- **WHEN** the working notice contains inconsistent point counts
- **THEN** publication rejects it before committing the requested ID

### Requirement: Select verification depth at city bake and publication

The default SHALL decode all groups and check internal seams. Fast SHALL verify all city and optional group checksums and decode line layers for seam checks. CRC SHALL check envelopes and all stored group checksums without decoding geometry or optional field payloads. Publication credit policy SHALL stay independent.

#### Scenario: Default
- **WHEN** a city is baked with no explicit mode
- **THEN** the staged city and companions are decoded before commit

#### Scenario: Corrupt payload
- **WHEN** a group outside the decoded layers is damaged
- **THEN** every mode fails

#### Scenario: Client
- **WHEN** the client verifies downloaded city bytes
- **THEN** a checksum mismatch fails without decoding features

### Requirement: Document verification choices

The guide SHALL describe the default, lighter choices, independent controls and the boundary of client verification.

#### Scenario: Choosing a mode
- **WHEN** a producer reviews the release guide
- **THEN** the guide identifies the checks omitted by each lighter mode

#### Scenario: Receiving a file
- **WHEN** a client downloads a compressed distribution
- **THEN** the guide explains which bytes to verify and what passing means

### Requirement: Optional city observations

The baker SHALL let operators independently select building names, speed limits, prohibited transitions and operating status. Missing observations SHALL remain distinguishable from disabled fields. Readers SHALL verify selected groups and preserve ordering, nested rule conditions and attribution.

#### Scenario: Default bake
- **WHEN** none of the new options is enabled
- **THEN** the existing base and companion rows are unchanged

#### Scenario: Road conditions
- **WHEN** a clipped source segment has conditional restrictions
- **THEN** each corresponding row retains source identity and the original rule conditions

#### Scenario: Status without points
- **WHEN** only operating status is enabled
- **THEN** status can be read by place ID with its source credits without a Places payload

#### Scenario: Missing value
- **WHEN** a source observation is absent
- **THEN** the corresponding value is null and coverage reflects the omission

### Requirement: Verify staged files with bounded parallelism

The publisher SHALL verify the bytes of each independent staged city, source and enabled extra component using the handle used to write it. The publisher SHALL default to full decoding and four tile workers, measured by the parsed publish options and the configured local pool limit. Selected depth and credit policy SHALL remain independent. Serial and parallel runs with the same inputs and dataset ID SHALL produce identical file bytes and expose only complete snapshots.

#### Scenario: Default and explicit depth
- **WHEN** publication omits a verification flag
- **THEN** all groups are decoded and seams and sources are checked

#### Scenario: Order and worker count
- **WHEN** workers finish tiles in different orders
- **THEN** per-strip seam processing and credit reduction follow the ordered selection and agree with serial output

#### Scenario: Partial failure
- **WHEN** a component is missing or corrupt, a release differs, or cancellation is observed before commit
- **THEN** the publisher rejects the stage, closes files and leaves the ID available for a retry

#### Scenario: Trusted credit mode
- **WHEN** a caller opts out of detailed comparisons
- **THEN** source integrity checks and selected grid and Places attribution still apply

### Requirement: Numbers of a snapshot compared by value

A read through a pinned snapshot SHALL compare the numbers of a tile's header with those of
the manifest by their values, whatever their spelling in the two files.

#### Scenario: Whole number written two ways

- **WHEN** a manifest gives the tile edge as `1000` and a tile's header gives it as `1000.0`
- **THEN** the tile is read, and a tile whose edge is 2 000 m is still refused
