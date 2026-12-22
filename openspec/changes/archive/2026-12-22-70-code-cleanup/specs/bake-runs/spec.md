# Spec Delta

## MODIFIED Requirements

### Requirement: What a stop leaves

A stop SHALL leave every finished output as it was. A step stopped before it moves its
output into place SHALL leave only its partial folder, which the next run of that step
removes, or for a fetch goes on from; a stop while a point set is moved into place SHALL
leave a set without the city part of `set.json`, which a join and the viewer refuse until the
area is baked again; in grid mode the same bake run again completes the strip.

#### Scenario: Bake stopped between chunks

- **WHEN** a bake of an area that has a set is stopped after its second chunk
- **THEN** the set is as it was before the run, and the next bake of the area runs and
  leaves no partial folder
