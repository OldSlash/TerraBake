# Spec Delta

## ADDED Requirements

### Requirement: Screenshot tool tested without a browser

The screenshot tool's image checks (PNG decoding, blank check, credit-strip check,
pixel comparison) SHALL be tested by `node --test "viewer/**/*.test.mjs"` on stored small PNG files,
without starting a browser.

#### Scenario: Blank image recognised

- **WHEN** the tests feed a one-colour PNG to the blank check
- **THEN** the check reports it as blank
