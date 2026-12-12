## ADDED Requirements

### Requirement: Equivalent distance settings
The native baker SHALL encode supported physical settings as the reference floating-point values regardless of integer or decimal spelling and preserve integer controls.

#### Scenario: Integral block size
- **WHEN** the same whole block distance is supplied as an integer and a decimal
- **THEN** native tile, join, notice and descriptor bytes match their Python counterparts
