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

### Requirement: Desktop package from the locked client

The desktop package SHALL be staged from one tree: the client and its launcher built from
the client's lock file unchanged, beside the baker of the same tree. Its staging SHALL
refuse a runtime crate of the client that offers no allowed licence, and the package SHALL
hold no GEOS library file.

#### Scenario: Staged from the current tree

- **WHEN** the desktop package is staged after a release build of the tree
- **THEN** the staging exits 0, `client/Cargo.lock` is unchanged, the package's crate
  inventory lists every crate of the client's Windows build, and no `geos*.dll` is in it

#### Scenario: A crate outside the allowed list

- **WHEN** a runtime crate of the client offers no allowed licence
- **THEN** the staging stops before it writes the archive and names the crate and its
  licence

### Requirement: Hidden check of the packaged client

The packaged program SHALL pass its hidden check (`WorldMaps.exe --self-test`) from an
unpacked copy of the archive, started from another working directory with no developer
tool on the path, and SHALL leave no process behind.

#### Scenario: No developer tools on the path

- **WHEN** the archive is unpacked into an empty folder and its program is started with
  `--self-test` from another folder, with a path that holds only Windows' own folders
- **THEN** it exits 0, its report gives the overview, the grid, the point preview and the
  world modes as passed, and no `WorldMaps.exe` process remains

#### Scenario: A 3D scene in the check

- **WHEN** a city tile is placed in the unpacked copy where the hidden check looks for its
  tile
- **THEN** the check also opens the viewer on that tile and reports a scene with a positive
  number of triangles
