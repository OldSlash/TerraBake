## MODIFIED Requirements

### Requirement: Bridges raised, tunnels hidden

The viewer SHALL draw each vertex of a segment at the height the file gives it, tint
bridge stretches, and leave stretches with a tunnel span out. A stretch whose heights are
all 0, or below 0 outside a tunnel span, SHALL lie flat on the ground.

#### Scenario: Stacked expressways

- **WHEN** two bridge stretches with orders 1 and 2 cross
- **THEN** the order-2 stretch is drawn above the order-1 stretch, at the heights in the
  file

#### Scenario: Rail tunnel

- **WHEN** a rail segment has a tunnel span
- **THEN** that stretch is not drawn and the rest of the segment is

#### Scenario: Deck meets a tunnel

- **WHEN** a deck runs into a tunnel span within one segment
- **THEN** the deck comes down to the ground along its end, as its heights say, and does
  not end in the air

#### Scenario: Ramp as long as the file says

- **WHEN** a road rises onto a deck over three edges
- **THEN** the ribbon rises over the same three edges with the heights of the file, not
  over one edge
