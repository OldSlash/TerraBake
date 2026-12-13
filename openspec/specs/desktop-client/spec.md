# desktop-client Specification

## Purpose

Let a Windows user open the local map, bake data and view results from a portable installation without developer tools.

## Requirements

### Requirement: Portable map window
The Windows distribution SHALL open its own native window with an embedded system webview and display the local map on first launch without starting an external browser. It SHALL include its overview, credits and required native libraries in a separate client under releases. The desktop client SHALL work without a terminal, Python, Node or a Rust installation and release its queue when closed.

#### Scenario: Launch from another directory
- **WHEN** the user first opens the packaged executable from an unrelated working directory
- **THEN** the independent window offers the map and point selection without a second launch or network access

#### Scenario: Close and reopen
- **WHEN** the application is closed and started again
- **THEN** the user can return to the local run history and published maps

#### Scenario: Startup error
- **WHEN** the embedded view cannot start
- **THEN** the application reports the failure and exits without leaving a background server

### Requirement: Browsable results
The service SHALL provide the directory listings needed by the Three.js reader within the local data tree, keeping its path restrictions.

#### Scenario: View a grid or area
- **WHEN** the viewer opens a point set or grid strip
- **THEN** it can enumerate and read the published tile files without a separate server
