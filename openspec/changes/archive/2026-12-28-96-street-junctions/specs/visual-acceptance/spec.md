# Spec Delta

## ADDED Requirements

### Requirement: Street openings and corners judged against photographs

For corrections to junctions and bends, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check street mouths, kerbs, paint and boundaries of real islands where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Island inside a junction

- **WHEN** a cleaner junction covers a planted island visible in the photograph
- **THEN** the correction fails even if stray lines have disappeared

#### Scenario: Separate offline report for junctions and bends

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of junctions and bends

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions
