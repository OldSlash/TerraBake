# desktop-client Specification

## Purpose

Let a Windows user open the local map, bake data and view results from a portable installation without developer tools.

## Requirements

### Requirement: Portable map window
The Windows distribution SHALL open a dedicated application window from its executable, serve the panel on loopback, and release the service when the window closes. It SHALL use an installed web engine and include an overview map, credits and native runtime files without requiring a terminal, Python, Node or a Rust installation.

#### Scenario: Launch from another directory
- **WHEN** a user opens the executable in a writable unpacked folder
- **THEN** the map opens with the shipped settings and a selectable point even before any network fetch

#### Scenario: Close and reopen
- **WHEN** the application is closed and started again
- **THEN** the user can return to the local run history and published maps

### Requirement: Browsable results
The service SHALL provide the directory listings needed by the Three.js reader within the local data tree, keeping its path restrictions.

#### Scenario: View a grid or area
- **WHEN** the viewer opens a point set or grid strip
- **THEN** it can enumerate and read the published tile files without a separate server
