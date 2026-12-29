# Spec Delta

## ADDED Requirements

### Requirement: Hillside bases and roof steps judged against photographs

For corrections to buildings on slopes, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check ground contact, occupied floors, roof steps and continuity around courtyards where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: Downhill face hidden

- **WHEN** a roof is visible but the photograph hides the downhill wall
- **THEN** the roof can be judged but the base remains unverified until a suitable photograph is found

#### Scenario: Separate offline report for buildings on slopes

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of buildings on slopes

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions
