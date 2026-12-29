# Spec Delta

## ADDED Requirements

### Requirement: Apparent conflicts in map data judged against photographs

For corrections to suspected data errors, the reviewer SHALL compare matched before and after views with licensed photographs of the real places. Check relative heights, building outlines and open passages at each level where visible. Each retained rule SHALL visibly improve a documented fault without making any reviewed place worse. A missing or obstructed photograph SHALL NOT establish acceptance.

#### Scenario: A passage looks like an overlap

- **WHEN** the photograph shows a passage through a building whose footprint overlaps a street
- **THEN** a result that removes the building or blocks the opening fails regardless of the overlap count

#### Scenario: Separate offline report for suspected data errors

- **WHEN** the owner reviews this change from disk without a network or server
- **THEN** its own self-contained HTML page shows each named pair from the same camera at the same size, with a curtain controlled by mouse, touch or arrow keys, before on the left and after on the right
- **AND** each target pair has the real photograph, source, author, licence, address, visible facts, both verdicts and remaining differences beneath it

#### Scenario: Unfair comparison of suspected data errors

- **WHEN** a different viewpoint, lighting or layer setting hides a defect in the after image
- **THEN** the reviewer rejects the pair and repeats the capture under matching conditions
