# Spec Delta

## ADDED Requirements

### Requirement: Bundled library files and their contents listed

Library files that a package holds beside the crates, whose licence no crate's metadata
shows, SHALL be listed by hand in the recorded dependency list, each with its licence, the
third-party code compiled into it and the reason it is accepted. A reason SHALL rest on the
component's own licence text or its publisher's terms.

#### Scenario: Every library file named

- **WHEN** the native package is staged and the recorded list is read
- **THEN** every library file of the package that no crate builds is named in the list with
  its licence, the code compiled into it, and the duties that apply when it is handed on

#### Scenario: Reason from the publisher

- **WHEN** the entry of the Microsoft runtime libraries is read
- **THEN** its reason names Microsoft's own redistribution terms, not a file of another
  project's package

## REMOVED Requirements

### Requirement: Components bundled inside packages are listed

**Reason**: Replaced by "Bundled library files and their contents listed", which also names
the code compiled into each library file and asks that a reason rest on the component's own
terms; its one scenario was named after a library the project no longer uses.
**Migration**: None; every library file a package holds beside the crates is still listed
with its licence and reason.
