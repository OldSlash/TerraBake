## ADDED Requirements

### Requirement: Bookkeeping between chunks

Between chunks the bake SHALL keep, of what a chunk gives for the report, only the
outcomes of raw rows and the keys of whole features that a chunk later in the baking order
reads too, and SHALL add the rest to the set's totals and release it. Per-feature values
for medians and percentiles and listed items SHALL wait on disk, not in memory. The report
SHALL give after each chunk the raw rows and whole features kept waiting.

#### Scenario: Nothing waits at the end

- **WHEN** any set is baked
- **THEN** its report gives for every chunk the rows and features kept waiting, and both
  are 0 after the last chunk

#### Scenario: Same report as before

- **WHEN** each test area and Kobe is baked by this change's code and by the code before it
- **THEN** every tile, side file, index and notice has the same SHA-256, and the reports
  are equal once their run times and memory figures are left out

#### Scenario: Bangkok 100 × 100 km

- **WHEN** the 100 × 100 km area around Bangkok's anchor is baked as a point set
- **THEN** the bake finishes on the owner's machine, and its report gives the resident
  memory and the rows and features kept waiting after each of its 169 chunks, which the
  change's record compares with the resident memory after each chunk of the bake before
  this change
