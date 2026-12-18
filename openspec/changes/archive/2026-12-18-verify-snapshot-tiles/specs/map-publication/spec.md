# Spec Delta

## Purpose

A copied publication can contain a valid city file from another location. A pinned read must identify the requested tile before returning it.

## ADDED Requirements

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
