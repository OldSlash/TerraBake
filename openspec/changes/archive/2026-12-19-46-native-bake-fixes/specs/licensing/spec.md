# Spec Delta

## ADDED Requirements

### Requirement: GEOS with the native baker

The native baker SHALL call GEOS only as a separate library file that the receiver can
replace. A package holding it SHALL hold GEOS's LGPL-2.1 text and name its version and the
place of its source, and the recorded dependency list SHALL name this use beside GEOS
inside Shapely, with the same duties. The reader's package SHALL hold no GEOS file.

#### Scenario: Baker package

- **WHEN** the native baker's package is staged
- **THEN** the GEOS libraries are files of their own beside the executable, and the
  package's licence folder holds GEOS's licence text

#### Scenario: Reader package

- **WHEN** the reader's package is staged
- **THEN** it holds no GEOS file, and the staging stops with an error if one is found in it

#### Scenario: Recorded list

- **WHEN** the recorded dependency list is read
- **THEN** it names GEOS, called by the native baker as a separate library file, under
  LGPL-2.1, and the duties that apply when it is handed on
