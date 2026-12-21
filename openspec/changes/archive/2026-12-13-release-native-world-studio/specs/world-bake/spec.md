## ADDED Requirements

### Requirement: Default world extent
The shipped world preset SHALL select land outside Antarctica, Iran and Syria, omitting open sea. Shared coastal and border cells SHALL remain eligible when they contain included land. Explicit selections SHALL be able to override the preset.

#### Scenario: Default countries
- **WHEN** a user starts with the shipped land rule
- **THEN** inland cells in Iran, Syria and Antarctica and open ocean cells are absent, while inland cells in Iraq remain eligible
