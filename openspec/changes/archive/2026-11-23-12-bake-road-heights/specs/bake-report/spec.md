## ADDED Requirements

### Requirement: Height figures

The report SHALL give: segments with heights by class; spans by kind including indoor and
covered; one-way segments by class; per class the highest and the 95th-percentile grade of
the edges outside tunnels; every ramp steeper than its class allows (by more than 2 %),
with its segment's Overture id and grade; crossings checked; decks raised; clearances
still short; ramp vertices inserted.

#### Scenario: Forced ramps listed

- **WHEN** the height section of a report is read
- **THEN** every edge outside a tunnel steeper than its class allows belongs to a ramp
  listed as steeper, and the count of such ramps equals the length of that list
