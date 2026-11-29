# Spec Delta

## MODIFIED Requirements

### Requirement: Elevation sources without credit named

The check of a run SHALL name, per area with a terrain fetch, the elevation sources that
fetch names (Mapterhorn's sources over the region, or the sources of GSI's levels) and those
of them that the table of elevation credits lacks, which a terrain bake credits from the
provider's listing.

#### Scenario: Elevation source without credit

- **WHEN** an area's newest terrain fetch names the sources `glo30`, `ukengland` and one the
  table does not hold, and a run with `bake-terrain` is checked
- **THEN** the answer lists the three sources and names the third as without an entry in
  the table
