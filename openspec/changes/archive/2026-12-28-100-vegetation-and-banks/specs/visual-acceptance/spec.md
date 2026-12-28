# Spec Delta

## ADDED Requirements

### Requirement: Planted edges and narrow banks judged against photographs

For corrections to vegetation and shorelines, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check trunk positions, planted islands and continuity of real banks and paths where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Bank visible in a still view

- **WHEN** the bank matches the photograph in a still frame but flickers or disappears during a slow pan while still resolvable
- **THEN** the correction fails the motion check and the remaining defect is recorded

#### Scenario: Separate offline report for vegetation and shorelines

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of vegetation and shorelines

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions
