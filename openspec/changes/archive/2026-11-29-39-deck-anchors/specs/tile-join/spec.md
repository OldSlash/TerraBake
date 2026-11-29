# Spec Delta

## ADDED Requirements

### Requirement: Cut anchors joined

The join SHALL write into the joined file's `cut_anchors` the three integers of every cut
end that needs an anchor and is left at the set's border, taken from the tile whose piece it
is, in the joined file's order, and none for a cut it closes; and into its `anchorless_rows`
its rows built from listed pieces that have a cut end and an end of their own.

#### Scenario: Line leaving and coming back

- **WHEN** a viaduct leaves the set at its east border at height 80 and comes back across
  it farther north
- **THEN** the joined file holds two rows of its key, and `cut_anchors` holds the integers of
  the leaving end and of the returning start, in the rows' order

#### Scenario: Tunnel leaving the set

- **WHEN** a rail line in a tunnel all the way starts inside the set and leaves it at its
  border
- **THEN** the joined file lists its row in `anchorless_rows`, and its cut end holds its own
  cut point at distance 0 as its anchor

#### Scenario: Set without cut ends that need an anchor

- **WHEN** no piece of a set has a cut end that needs an anchor
- **THEN** the joined file holds neither field and has the bytes the join gave before this
  change
