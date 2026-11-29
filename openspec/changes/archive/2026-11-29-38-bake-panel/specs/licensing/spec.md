# Spec Delta

## ADDED Requirements

### Requirement: Unknown dataset credited by its name

When a kept feature names a dataset that the attribution table does not hold, the bake
SHALL NOT stop: it SHALL credit the dataset by its name as the data gives it, through
Overture, after the table's datasets, and the notice SHALL say that the table has no entry
for it. No feature SHALL be dropped for it.

#### Scenario: New source in a release

- **WHEN** a release adds a building dataset missing from the table
- **THEN** the bake writes its files, the attribution of a tile holding such a building
  ends with that dataset's name "(through Overture Maps)", and the notice names the dataset
  as not in the attribution table

## REMOVED Requirements

### Requirement: Unknown dataset stops the bake

**Reason**: A missing entry of a credit table never stops a bake; the dataset is credited by
its name instead.
**Migration**: None; a bake that stopped on such a dataset now writes its files.
