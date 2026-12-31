# browser-bake

## ADDED Requirements

### Requirement: An error on a helper reaches the page

An error that arises in the shared work of a bake SHALL end the command with exit code 1 and its message.
The document SHALL name the functions a helper needs for it.

#### Scenario: Coordinates out of range on a helper

- **WHEN** a feature whose coordinates are out of the range of the cut is baked with four workers
- **THEN** the command exits with code 1 and its message names the range
