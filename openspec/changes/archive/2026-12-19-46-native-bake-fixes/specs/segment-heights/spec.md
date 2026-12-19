# Spec Delta

## ADDED Requirements

### Requirement: Edges along the same line cross

Two kept segments of different levels that share no connector and have edges lying along
the same line over a stretch SHALL be taken to cross at an end of the stretch each such
pair of edges shares, and "Clearance where lines cross" SHALL hold there. The native bake
SHALL take the same point as the reference.

#### Scenario: Road drawn on a railway

- **WHEN** a level-1 road is drawn on the coordinates of a level-0 railway over one edge
  200 m long, with nodes of its own
- **THEN** its deck is 7.5 m high at an end of that stretch (6.0 m clearance plus 1.5 m
  thickness) in both bakers, and the native tile has the bytes of the reference's

#### Scenario: Parallel lines apart

- **WHEN** a level-1 road runs parallel to a level-0 railway 5 m to its side
- **THEN** the two do not cross and no hump is added
