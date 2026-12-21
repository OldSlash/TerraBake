# Spec Delta

## Purpose

Provide game clients with complete, independently identifiable local releases of prepared tiles that remain usable across subsequent publications.

## ADDED Requirements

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
