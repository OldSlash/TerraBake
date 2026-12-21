# Spec Delta

## Purpose

Publication materializes and copies every source string into decoded city rows solely to count credits. Trusted local iterations also need a way to omit the extra comparison.

## ADDED Requirements

### Requirement: Stream staged credits with an explicit verification policy

Publication SHALL count staged sources in the source scan without storing source lists on individual city rows and SHALL verify attribution by default. A per-publication opt-out MAY bypass detailed source attribution and notice comparisons for trusted data. It SHALL retain source structure checks and deliver the required notice and selected Places credits.

#### Scenario: First listed source differs from primary
- **WHEN** the first_dataset column identifies a later listed source
- **THEN** the named primary receives the primary count and all named sources receive the occurrence count

#### Scenario: Trusted local publication
- **WHEN** the caller explicitly disables detailed credit verification
- **THEN** publication still validates source keys, requires a notice for the release and restricts grid credits to the selection

#### Scenario: Default publication
- **WHEN** the working notice contains inconsistent point counts
- **THEN** publication rejects it before committing the requested ID
