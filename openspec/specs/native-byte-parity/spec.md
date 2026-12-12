# native-byte-parity Specification

## Purpose

Make native and Python bakes interchangeable by verifying that the same inputs produce identical distributable map files, side tables, set descriptors and notices.

## Requirements

### Requirement: Cross-engine reproducibility
A native bake SHALL reproduce the Python reference's distributable files for identical inputs, settings and area definitions, including city and terrain maps, source tables, identifiers, set descriptors and notices.

#### Scenario: Paired output
- **WHEN** a reference and native set are compared
- **THEN** the relative paths and the SHA-256 of every distributable file match

#### Scenario: A different encoding
- **WHEN** a native tile decodes to the same values but has a different SHA-256
- **THEN** the byte comparison fails and identifies the tile

### Requirement: Equivalent distance settings
The native baker SHALL encode supported physical settings as the reference floating-point values regardless of integer or decimal spelling and preserve integer controls.

#### Scenario: Integral block size
- **WHEN** the same whole block distance is supplied as an integer and a decimal
- **THEN** native tile, join, notice and descriptor bytes match their Python counterparts
