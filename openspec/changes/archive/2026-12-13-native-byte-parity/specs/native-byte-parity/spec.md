## ADDED Requirements

### Requirement: Cross-engine reproducibility
A native bake SHALL reproduce the Python reference's distributable files for identical inputs, settings and area definitions, including city and terrain maps, source tables, identifiers, set descriptors and notices.

#### Scenario: Paired output
- **WHEN** a reference and native set are compared
- **THEN** the relative paths and the SHA-256 of every distributable file match

#### Scenario: A different encoding
- **WHEN** a native tile decodes to the same values but has a different SHA-256
- **THEN** the byte comparison fails and identifies the tile
