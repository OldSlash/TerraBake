# Spec Delta

## ADDED Requirements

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
