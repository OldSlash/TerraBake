# Spec Delta

## ADDED Requirements

### Requirement: Places need their source type

A bake with `places` or `operating_status` on SHALL stop before it reads any raw row when the
area's fetch does not hold the type `place`, naming the area, the setting and `place`, and saying
to fetch again with `--force`. A bake with both off SHALL NOT need the type.

#### Scenario: Places on over a fetch without them

- **WHEN** an area fetched without `place` is baked with `places` on
- **THEN** the command exits with code 1 naming the area, `extras.places` and `--force`, and the
  output folder is unchanged

#### Scenario: Both off

- **WHEN** the same area is baked with the shipped settings
- **THEN** the bake finishes and its files are those of a bake from a fetch that holds `place`
