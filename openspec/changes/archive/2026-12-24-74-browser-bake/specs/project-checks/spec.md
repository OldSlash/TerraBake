# Spec Delta

## MODIFIED Requirements

### Requirement: Dependency licences stay within the allowed list

A check SHALL read the licence of every crate the Windows builds of the workspace, the
reader and the desktop client and the browser build of the baker use at run time, and fail,
naming the crate and its licence, when no choice the licence offers is one of MIT, MIT-CMU,
Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, ISC, Zlib, CC0-1.0 or PSF-2.0.

#### Scenario: A copyleft package is caught

- **WHEN** the licence check is given a crate whose only licence is MPL-2.0
- **THEN** the check fails and names that crate and its licence

#### Scenario: An unlisted package is caught

- **WHEN** a crate is given without a licence in its metadata
- **THEN** the check fails and names the crate

#### Scenario: The image decoder passes

- **WHEN** the licence check reads the `png` crate's licence, MIT OR Apache-2.0
- **THEN** the check passes for it

#### Scenario: A crate only the browser build uses

- **WHEN** a crate that only the browser build uses carries a licence outside the list
- **THEN** the check fails and names the crate, without the tools of the browser build installed
